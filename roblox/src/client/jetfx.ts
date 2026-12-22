import { Debris, Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { budget, fxScale } from './fxbudget';
import { piece } from './gear';
import { sideOf } from './whose';
import { JETS } from 'shared/mix';
import { Loop, play } from './sound';
import { CELESTE_BODY } from 'shared/celesteArt';

/**
 * Jetpack effects for one animal, drawn on this client and following the animated body:
 * - glowing nozzles that heat up white-hot and cool through orange,
 * - a ring of metal flaps round each nozzle that close when cold and flare open on ignition,
 * - a tight blue-white core flame inside a bigger orange flame, with sparks,
 * - exhaust streaks that trail behind the animal as it flies,
 * - smoke that thickens while hovering,
 * - an ignition bang and a cough of smoke at cut-off,
 * - dust and straw blasted off the ground beneath a low-flying animal,
 * - sputtering flames and black puffs when fuel runs low (own animal only),
 * - a roaring engine loop and a light that washes over the ground.
 *
 * The nozzles ride on the spine bone as it bends (aiming, leaning), like the tanks painted on
 * the back, and are welded to the body so they keep up between animation updates on distant
 * animals. The flame swells and dies over a few frames instead of switching on and off, the flaps
 * spring open with a little overshoot, and rates follow the device's effects budget.
 */

/** Bottom of the right-hand jetpack tank relative to the spine bone (the left mirrors it), in studs. */
export const NOZZLE: Record<AnimalId, Vector3> = {
  Chicken: new Vector3(1.57, -0.99, 0.6),
  Pig: new Vector3(1.19, -0.98, 1.17),
  Cow: new Vector3(1.5, -1.4, 1.36),
  // art/violet: right tank's nozzle 0.068 m right, 0.33 m down and 0.132 m back of the spine bone, at 3.26 studs a metre.
  Violet: new Vector3(0.22, -1.08, 0.43),
  // art/rival: right silo's nozzle 0.078 m right, 0.365 m down and 0.208 m back, at 3.39 studs a metre.
  Flint: new Vector3(0.26, -1.24, 0.71),
  // art/celeste/build.py: right tank's nozzle 0.109 m right, 0.126 m down and 0.145 m back, at 3.26 studs a metre.
  Celeste: CELESTE_BODY ? new Vector3(0.355, -0.41, 0.47) : new Vector3(0.22, -1.08, 0.43),
};
const WHITE_HOT = Color3.fromRGB(255, 250, 225);
const CORE = Color3.fromRGB(170, 215, 255);
const FLAME_HOT = Color3.fromRGB(255, 215, 110);
const FLAME_COOL = Color3.fromRGB(255, 95, 25);
const COLD_METAL = Color3.fromRGB(60, 55, 52);
const FLAP_METAL = Color3.fromRGB(118, 112, 104);
/** Flaps per nozzle, their hinge radius and length in studs, and closed/open angles in radians. */
const FLAPS = 5;
/** Heroes whose pack is modelled with nozzles of its own: flaps on top would only hide them. */
const OWN_NOZZLES = new Set<AnimalId>(CELESTE_BODY ? ['Celeste'] : []);
/** How thick the flame is next to the others': Celeste's slim tanks sit high, and a full-size one hid her back. */
const FLAME_SIZE: Partial<Record<AnimalId, number>> = { Celeste: CELESTE_BODY ? 0.5 : 1 };
const FLAP_RING = 0.24;
// Shorter and narrower: from behind, the longer flaps hung below the pack like two loose
// boxes (playtest #25).
const FLAP_LEN = 0.3;
const FLAP_SHUT = -0.32;
const FLAP_OPEN = 0.6;
const DUST_REACH = 16;
/** Past this distance from the camera: no ground dust or light, and thinner smoke. */
const FAR = 120;

const FIRE = 'rbxassetid://93612994219752'; // painted flame tongue (11.01)
const SMOKE = 'rbxassetid://95699298649893'; // painted puff (11)
const SPARK = 'rbxassetid://107452601866554'; // painted twinkle (11)

function seq(...pts: [number, number][]): NumberSequence {
  return new NumberSequence(pts.map(([t, v]) => new NumberSequenceKeypoint(t, v)));
}

function emitter(parent: Instance, props: Partial<WritableInstanceProperties<ParticleEmitter>>): ParticleEmitter {
  const e = new Instance('ParticleEmitter');
  e.Enabled = false;
  e.EmissionDirection = Enum.NormalId.Bottom;
  for (const [k, v] of pairs(props as object)) (e as unknown as Record<string, unknown>)[k as string] = v;
  e.Parent = parent;
  return e;
}

interface Nozzle {
  side: number;
  /** Where the nozzle sits relative to the spine bone. */
  rest: CFrame;
  glow: Part;
  glowWeld: Weld;
  flaps: Part[];
  flapWelds: Weld[];
  exhaust: Attachment;
  core: ParticleEmitter;
  flame: ParticleEmitter;
  sparks: ParticleEmitter;
  smoke: ParticleEmitter;
  soot: ParticleEmitter;
  trail: Trail;
  plume: Beam;
  inner: Beam;
  tip: Attachment;
}

export class JetFx {
  private readonly folder: Folder;
  private readonly nozzles: Nozzle[] = [];
  private readonly flaps: number;
  private readonly thick: number;
  private readonly at: Vector3;
  private readonly light: PointLight;
  private readonly dust: Part;
  private readonly dustCloud: ParticleEmitter;
  private readonly dustStraw: ParticleEmitter;
  private readonly launch: ParticleEmitter;
  private readonly roar: Loop;
  private readonly flame: Loop;
  private readonly params = new RaycastParams();
  private heat = 0;
  /** How much flame there is (0 to 1), easing in and out so it doesn't pop. */
  private fire = 0;
  private wasOn = false;
  private sputter = 0;
  private flicker = 0;
  /** The flaps' angle and swing, sprung toward open or shut. */
  private flap = FLAP_SHUT;
  private flapV = 0;
  /** What the welds were last set to, so a resting jetpack isn't re-posed every frame. */
  private placedAt?: Vector3;
  private placedFlap = math.huge;
  private shownHeat = -1;
  private readonly seed = math.random() * 100;

  constructor(
    private readonly mesh: BasePart,
    private readonly spine: Bone,
    animal: AnimalId,
    private readonly character: Model,
  ) {
    this.at = NOZZLE[animal];
    this.thick = FLAME_SIZE[animal] ?? 1;
    this.flaps = OWN_NOZZLES.has(animal) ? 0 : FLAPS;
    this.folder = new Instance('Folder');
    this.folder.Name = 'JetFx';
    // Before the rig has posed anything, the bone's bind frame and its animated frame agree.
    const bind = new CFrame(spine.WorldPosition).mul(mesh.CFrame.Rotation);
    for (const side of [1, -1]) {
      const rest = spine.WorldCFrame.ToObjectSpace(bind.mul(new CFrame(this.at.X * side, this.at.Y, this.at.Z)));
      this.nozzles.push(this.nozzle(side, rest));
    }

    // One light between the nozzles, so the ground and body glow while flying.
    this.light = new Instance('PointLight');
    this.light.Color = FLAME_HOT;
    this.light.Range = 10;
    this.light.Brightness = 0;
    this.light.Shadows = false;
    this.light.Parent = this.nozzles[0].exhaust;

    this.dust = piece(new Vector3(2, 0.4, 2), COLD_METAL, Enum.Material.SmoothPlastic, this.folder);
    this.dust.Transparency = 1;
    this.dustCloud = emitter(this.dust, {
      Texture: SMOKE,
      Color: new ColorSequence(Color3.fromRGB(215, 190, 145), Color3.fromRGB(180, 160, 125)),
      Size: seq([0, 1.2], [1, 4.5]),
      Transparency: seq([0, 0.45], [1, 1]),
      Lifetime: new NumberRange(0.6, 1.1),
      Speed: new NumberRange(14, 22),
      SpreadAngle: new Vector2(10, 180),
      EmissionDirection: Enum.NormalId.Top,
      Drag: 3.5,
      RotSpeed: new NumberRange(-60, 60),
      Rotation: new NumberRange(0, 360),
    });
    this.dustStraw = emitter(this.dust, {
      Texture: SPARK,
      Color: new ColorSequence(Color3.fromRGB(245, 215, 110)),
      Size: seq([0, 0.3], [1, 0.2]),
      Lifetime: new NumberRange(0.5, 0.9),
      Speed: new NumberRange(18, 28),
      SpreadAngle: new Vector2(20, 180),
      EmissionDirection: Enum.NormalId.Top,
      Acceleration: new Vector3(0, -50, 0),
      Drag: 1,
      RotSpeed: new NumberRange(-400, 400),
    });

    // Liftoff: a ring of smoke rolling out along the ground.
    this.launch = emitter(this.dust, {
      Texture: SMOKE,
      Color: new ColorSequence(Color3.fromRGB(240, 236, 230), Color3.fromRGB(200, 190, 175)),
      Size: seq([0, 2], [1, 7]),
      Transparency: seq([0, 0.25], [0.6, 0.6], [1, 1]),
      Lifetime: new NumberRange(1.4, 2.2),
      Speed: new NumberRange(18, 26),
      // A cylinder emitting outward throws the smoke out flat in every direction.
      Shape: Enum.ParticleEmitterShape.Cylinder,
      ShapeInOut: Enum.ParticleEmitterShapeInOut.Outward,
      ShapeStyle: Enum.ParticleEmitterShapeStyle.Surface,
      Drag: 3,
      Acceleration: new Vector3(0, 2, 0),
      Rotation: new NumberRange(0, 360),
      RotSpeed: new NumberRange(-30, 30),
    });
    // A rocket engine's roar with burning flame over it, both rising with the heat.
    this.roar = new Loop('jetRoar', this.nozzles[0].glow, 12, () => sideOf(character));
    this.flame = new Loop('jetFire', this.nozzles[0].glow, 12, () => sideOf(character));

    this.params.FilterType = Enum.RaycastFilterType.Exclude;
    this.params.FilterDescendantsInstances = [character, this.folder];
    this.folder.Parent = character;
  }

  /** Welds a display part to the body; its place is set through the weld's C0 (mesh space). */
  private weld(part: Part): Weld {
    part.Anchored = false;
    part.Massless = true;
    const w = new Instance('Weld');
    w.Part0 = this.mesh;
    w.Part1 = part;
    w.Parent = part;
    return w;
  }

  private nozzle(side: number, rest: CFrame): Nozzle {
    const n = this.thick;
    // The visible hot ring at the bottom of the tank.
    const glow = piece(new Vector3(0.14, 0.5 * n, 0.5 * n), COLD_METAL, Enum.Material.Neon, this.folder);
    glow.Shape = Enum.PartType.Cylinder;
    glow.Transparency = 1;
    const glowWeld = this.weld(glow);
    // Emitters hang off an attachment that undoes the cylinder's turn, so "Bottom" points down.
    const exhaust = new Instance('Attachment');
    exhaust.Name = 'Exhaust';
    exhaust.CFrame = CFrame.Angles(0, 0, -math.pi / 2);
    exhaust.Parent = glow;
    const core = emitter(exhaust, {
      Texture: FIRE,
      Orientation: Enum.ParticleOrientation.VelocityParallel,
      Color: new ColorSequence(WHITE_HOT, CORE),
      LightEmission: 1,
      LightInfluence: 0,
      Size: seq([0, 0.6 * n], [0.5, 0.45 * n], [1, 0.05]),
      Transparency: seq([0, 0], [1, 0.7]),
      Lifetime: new NumberRange(0.08, 0.12),
      Speed: new NumberRange(22, 28),
      SpreadAngle: new Vector2(3, 3),
      Rate: 140,
      ZOffset: 1,
      // Flame rides with the nozzle: loose, it hung in the air behind a climbing animal and left a
      // row of fireballs along the ground behind a jetting one (playtest #48, #99).
      LockedToPart: true,
    });
    const flame = emitter(exhaust, {
      Texture: FIRE,
      Orientation: Enum.ParticleOrientation.VelocityParallel,
      Color: new ColorSequence([
        new ColorSequenceKeypoint(0, FLAME_HOT),
        new ColorSequenceKeypoint(0.5, FLAME_COOL),
        new ColorSequenceKeypoint(1, Color3.fromRGB(120, 40, 20)),
      ]),
      LightEmission: 0.9,
      LightInfluence: 0,
      Size: seq([0, 0.9 * n], [0.4, 1.3 * n], [1, 0.3 * n]),
      Transparency: seq([0, 0], [0.6, 0.35], [1, 1]),
      Lifetime: new NumberRange(0.18, 0.3),
      Speed: new NumberRange(14, 20),
      SpreadAngle: new Vector2(9, 9),
      Rotation: new NumberRange(0, 360),
      RotSpeed: new NumberRange(-200, 200),
      Rate: 120,
      LockedToPart: true,
    });
    const sparks = emitter(exhaust, {
      Texture: SPARK,
      Color: new ColorSequence(FLAME_HOT, FLAME_COOL),
      LightEmission: 1,
      Size: seq([0, 0.18], [1, 0]),
      Lifetime: new NumberRange(0.25, 0.5),
      Speed: new NumberRange(16, 30),
      SpreadAngle: new Vector2(25, 25),
      Acceleration: new Vector3(0, -30, 0),
      Rate: 18,
    });
    const smoke = emitter(exhaust, {
      Texture: SMOKE,
      // Rocket-launch smoke: billows out, slows, and hangs in the air as a trail.
      Color: new ColorSequence(Color3.fromRGB(245, 243, 240), Color3.fromRGB(190, 188, 185)),
      // Shorter-lived than it was (2 to 3 s): with 64 jetting animals the trails piled into a
      // fog bank over the fight and columns over every hover (playtest #58, #78, #140).
      Size: seq([0, n], [0.3, 2.8 * n], [1, 5 * n]),
      Transparency: seq([0, 0.12], [0.5, 0.5], [1, 1]),
      Lifetime: new NumberRange(1.1, 1.7),
      Speed: new NumberRange(9, 13),
      SpreadAngle: new Vector2(10, 10),
      Drag: 2.4,
      Acceleration: new Vector3(0, 1.2, 0),
      Rotation: new NumberRange(0, 360),
      RotSpeed: new NumberRange(-25, 25),
      Rate: 30,
    });
    // Black puffs for ignition, cut-off and running out of fuel.
    const soot = emitter(exhaust, {
      Texture: SMOKE,
      Color: new ColorSequence(Color3.fromRGB(55, 50, 48)),
      Size: seq([0, 0.6], [1, 2.4]),
      Transparency: seq([0, 0.25], [1, 1]),
      Lifetime: new NumberRange(0.5, 0.9),
      Speed: new NumberRange(4, 9),
      SpreadAngle: new Vector2(40, 40),
      Drag: 3,
      Rotation: new NumberRange(0, 360),
    });
    // A solid flame plume: two beams from the nozzle to a tip below it, orange outside, white inside.
    const tip = new Instance('Attachment');
    tip.Name = 'PlumeTip';
    tip.Parent = exhaust;
    const plume = new Instance('Beam');
    plume.Attachment0 = exhaust;
    plume.Attachment1 = tip;
    plume.Color = new ColorSequence(FLAME_HOT, FLAME_COOL);
    plume.Transparency = seq([0, 0], [0.6, 0.15], [1, 1]);
    plume.LightEmission = 1;
    plume.LightInfluence = 0;
    plume.FaceCamera = true;
    plume.Width0 = 0.8 * n;
    plume.Width1 = 0.15 * n;
    plume.Segments = 4;
    plume.Enabled = false;
    plume.Parent = glow;
    const inner = plume.Clone();
    inner.Color = new ColorSequence(WHITE_HOT, CORE);
    inner.Width0 = 0.38 * n;
    inner.Width1 = 0.02;
    inner.Transparency = seq([0, 0], [0.5, 0.4], [1, 1]);
    inner.Parent = glow;
    // Exhaust streak behind the animal: a Trail between two points across the nozzle.
    const a0 = new Instance('Attachment');
    a0.Position = new Vector3(0, 0, 0.18);
    a0.Parent = glow;
    const a1 = new Instance('Attachment');
    a1.Position = new Vector3(0, 0, -0.18);
    a1.Parent = glow;
    const trail = new Instance('Trail');
    trail.Attachment0 = a0;
    trail.Attachment1 = a1;
    trail.Color = new ColorSequence(FLAME_HOT, Color3.fromRGB(230, 225, 220));
    trail.Transparency = seq([0, 0.35], [0.3, 0.75], [1, 1]);
    trail.WidthScale = seq([0, 1], [1, 3]);
    trail.LightEmission = 0.6;
    trail.Lifetime = 0.45;
    trail.MinLength = 0.2;
    trail.FaceCamera = true;
    trail.Enabled = false;
    trail.Parent = glow;
    const flaps: Part[] = [];
    const flapWelds: Weld[] = [];
    for (let k = 0; k < this.flaps; k++) {
      const f = piece(new Vector3(0.05, FLAP_LEN, 0.2), FLAP_METAL, Enum.Material.Metal, this.folder);
      f.Name = 'Flap';
      flaps.push(f);
      flapWelds.push(this.weld(f));
    }
    return { side, rest, glow, glowWeld, flaps, flapWelds, exhaust, core, flame, sparks, smoke, soot, trail, plume, inner, tip };
  }

  /**
   * @param jetting thrusting this frame
   * @param fuel jetpack energy 0..1 when known (own animal), to sputter when nearly empty
   */
  step(dt: number, jetting: boolean, velocity: Vector3, fuel?: number): void {
    // Running low: the flame chokes in and out.
    const low = fuel !== undefined && fuel < 0.18;
    let burning = jetting;
    if (jetting && low) {
      this.sputter -= dt;
      if (this.sputter <= 0) this.sputter = 0.05 + math.random() * 0.12;
      burning = this.sputter > 0.06;
    }

    this.heat = math.clamp(this.heat + (burning ? dt * 7 : -dt * 1.6), 0, 1);
    this.fire += ((burning ? 1 : 0) - this.fire) * (1 - math.exp(-(burning ? 22 : 12) * dt));
    if (!burning && this.fire < 0.02) this.fire = 0;
    const heat = this.heat;
    const fire = this.fire;
    const lit = fire > 0;
    this.flicker = lit ? 0.85 + math.noise(os.clock() * 9, this.seed) * 0.3 : 1;
    const cam = Workspace.CurrentCamera;
    const dist = cam ? cam.CFrame.Position.sub(this.mesh.Position).Magnitude : 0;
    const near = dist < FAR;
    const scale = fxScale() * (near ? 1 : 0.5);
    const speed = velocity.Magnitude;
    const hovering = speed < 12;

    // Flaps spring toward open with the heat (overshooting a little), trembling while burning.
    const target = FLAP_SHUT + (FLAP_OPEN - FLAP_SHUT) * heat;
    const steps = math.max(1, math.ceil(dt * 120));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.flapV += (180 * (target - this.flap) - 13 * this.flapV) * h;
      this.flap += this.flapV * h;
    }
    const shake = burning ? math.noise(os.clock() * 23, this.seed + 7) * 0.08 : 0;
    const open = this.flap + shake;

    // Place the nozzles on the spine bone in the body's space (the welds carry them from there).
    // At rest that rarely changes, so the welds are only touched when something moved.
    const spine = this.mesh.CFrame.ToObjectSpace(this.spine.TransformedWorldCFrame);
    const anchor = spine.mul(this.nozzles[0].rest).Position;
    const moved = !this.placedAt || anchor.sub(this.placedAt).Magnitude > 0.01 || math.abs(open - this.placedFlap) > 0.004;
    if (moved) {
      this.placedAt = anchor;
      this.placedFlap = open;
    }

    const warmed = heat !== this.shownHeat;
    this.shownHeat = heat;
    const glowColor = COLD_METAL.Lerp(FLAME_COOL, math.min(heat * 2, 1)).Lerp(WHITE_HOT, math.max(heat * 2 - 1, 0));
    const flapColor = FLAP_METAL.Lerp(FLAME_COOL, heat * 0.25);
    for (const z of this.nozzles) {
      if (moved) {
        const at = spine.mul(z.rest);
        // A cylinder's axis is its X, so stand it on end.
        z.glowWeld.C0 = at.mul(CFrame.Angles(0, 0, math.pi / 2));
        const centre = at.mul(new CFrame(0, 0.05, 0));
        z.flapWelds.forEach((w, k) => {
          const a = (k / FLAPS) * math.pi * 2;
          w.C0 = centre
            .mul(CFrame.Angles(0, -a, 0))
            .mul(new CFrame(FLAP_RING, 0, 0))
            .mul(CFrame.Angles(0, 0, open))
            .mul(new CFrame(0, -FLAP_LEN / 2, 0));
        });
      }
      if (warmed) {
        z.glow.Color = glowColor;
        // Fades in from fully clear as it warms (no pop at the first flicker of heat).
        z.glow.Transparency = 1 - heat * 0.85;
        for (const f of z.flaps) f.Color = flapColor;
      }
      z.core.Enabled = lit;
      z.flame.Enabled = lit;
      z.sparks.Enabled = burning;
      z.smoke.Enabled = lit;
      if (lit) {
        z.core.Rate = 140 * fire * scale;
        z.flame.Rate = 120 * fire * scale;
        z.sparks.Rate = 18 * scale;
        // Thicker, lazier smoke while hovering; denser when moving so the trail stays unbroken.
        z.smoke.Rate = (hovering ? 16 : 30) * fire * scale;
        z.flame.Size = seq([0, 0.9 * this.thick * this.flicker * (0.5 + 0.5 * fire)], [0.4, 1.3 * this.thick * this.flicker], [1, 0.3 * this.thick]);
      }
      // The solid plume grows out of the nozzle with the flame, stretches with heat and flickers.
      const len = fire * (2.2 + heat * 2.3) * this.flicker;
      z.tip.Position = new Vector3(0, -len, 0);
      z.plume.Enabled = len > 0.05;
      z.inner.Enabled = len > 0.05;
      if (len > 0.05) {
        z.plume.Width0 = 0.8 * this.thick * this.flicker * (0.35 + 0.65 * fire);
        z.inner.Width0 = 0.38 * this.thick * (0.35 + 0.65 * fire);
      }
      z.trail.Enabled = burning && speed > 8 && scale >= 0.5;
      if (jetting && !this.wasOn) {
        // Ignition: a bang of flame and a puff of soot.
        z.flame.Emit(budget(6, 2));
        z.sparks.Emit(budget(20, 5));
        z.soot.Emit(budget(6, 2));
      } else if (!jetting && this.wasOn) {
        z.soot.Emit(budget(4, 1));
      } else if (jetting && low && !burning && math.random() < dt * 25) {
        z.soot.Emit(1);
      }
    }
    this.light.Enabled = near && heat > 0.01;
    this.light.Brightness = heat * 1.2 * this.flicker;

    // Dust kicked up off the ground under a low-flying animal.
    const from = this.mesh.Position;
    const hit = lit && near ? Workspace.Raycast(from, new Vector3(0, -DUST_REACH, 0), this.params) : undefined;
    if (hit) {
      const close = 1 - (from.Y - hit.Position.Y) / DUST_REACH;
      this.dust.CFrame = new CFrame(hit.Position);
      if (jetting && !this.wasOn) this.launch.Emit(budget(14 + close * 26, 6));
      this.dustCloud.Rate = (10 + close * 40) * fire * scale;
      this.dustStraw.Rate = hit.Material === Enum.Material.Grass || hit.Material === Enum.Material.LeafyGrass ? close * 30 * fire * scale : 0;
      this.dustCloud.Enabled = true;
      this.dustStraw.Enabled = true;
    } else {
      this.dustCloud.Enabled = false;
      this.dustStraw.Enabled = false;
    }

    // Engine roar rises with heat; a lift in pitch on ignition settles back.
    this.roar.set(heat > 0.01 ? heat * (0.5 + 0.5 * fire) : 0, dt, 0.85 + heat * 0.15 + fire * 0.1);
    this.flame.set(heat > 0.01 ? heat * fire : 0, dt, 0.9 + fire * 0.2);

    if (jetting && !this.wasOn) this.ignite();
    this.wasOn = jetting;
  }

  private ignite(): void {
    const side = sideOf(this.character);
    const j = side ? JETS[side] : JETS.mate;
    play('jetIgnite', { at: this.nozzles[0].glow, side, vol: j.vol, range: j.range, tune: j.pitch });
  }

  destroy(): void {
    this.roar.destroy();
    this.flame.destroy();
    this.folder.Destroy();
  }
}
