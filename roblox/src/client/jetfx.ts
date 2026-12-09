import { Debris, Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { piece } from './gear';

/**
 * Jetpack effects for one animal, drawn on this client and following the animated body:
 * - glowing nozzles with a halo that heat up white-hot and cool through blue,
 * - plasma jets: a white-hot core inside an electric-blue plume fading to violet, with
 *   pulsing shock rings down the exhaust and blue sparks,
 * - exhaust streaks that trail behind the animal as it flies,
 * - smoke that thickens while hovering,
 * - an ignition bang and a cough of smoke at cut-off,
 * - dust and straw blasted off the ground beneath a low-flying animal,
 * - sputtering flames and black puffs when fuel runs low (own animal only),
 * - a roaring engine loop and a light that washes over the ground.
 */

/** Bottom of the right-hand jetpack tank relative to the spine bone (the left mirrors it), in studs. */
const NOZZLE: Record<AnimalId, Vector3> = {
  Chicken: new Vector3(1.57, -0.99, 0.6),
  Pig: new Vector3(1.19, -0.98, 1.17),
  Cow: new Vector3(1.5, -1.4, 1.36),
};
// Plasma palette: white-hot core, electric blue, fading to violet.
const WHITE_HOT = Color3.fromRGB(235, 250, 255);
const CORE = Color3.fromRGB(110, 210, 255);
const FLAME_HOT = Color3.fromRGB(30, 130, 255);
const FLAME_COOL = Color3.fromRGB(110, 50, 255);
const FLAME_TAIL = Color3.fromRGB(120, 80, 255);
/** Shock rings down the exhaust, as a fraction of the plume length. */
const RINGS = [0.22, 0.45, 0.68];
const COLD_METAL = Color3.fromRGB(60, 55, 52);
const DUST_REACH = 16;

const FIRE = 'rbxasset://textures/particles/fire_main.dds';
const SMOKE = 'rbxasset://textures/particles/smoke_main.dds';
const SPARK = 'rbxasset://textures/particles/sparkles_main.dds';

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
  glow: Part;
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
  halo: Part;
  rings: Part[];
}

export class JetFx {
  private readonly folder: Folder;
  private readonly nozzles: Nozzle[] = [];
  private readonly at: Vector3;
  private readonly light: PointLight;
  private readonly dust: Part;
  private readonly dustCloud: ParticleEmitter;
  private readonly dustStraw: ParticleEmitter;
  private readonly launch: ParticleEmitter;
  private readonly roar: Sound;
  private readonly params = new RaycastParams();
  private heat = 0;
  private wasOn = false;
  private sputter = 0;
  private flicker = 0;

  constructor(
    private readonly mesh: BasePart,
    private readonly spine: Bone,
    animal: AnimalId,
    character: Model,
  ) {
    this.at = NOZZLE[animal];
    this.folder = new Instance('Folder');
    this.folder.Name = 'JetFx';
    for (const side of [1, -1]) this.nozzles.push(this.nozzle(side));

    // One light between the nozzles, so the ground and body glow while flying.
    this.light = new Instance('PointLight');
    this.light.Color = CORE;
    this.light.Range = 13;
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
    // A wind rush pitched down and driven hard makes a decent rocket roar.
    this.roar = new Instance('Sound');
    this.roar.SoundId = 'rbxasset://sounds/action_falling.ogg';
    this.roar.Looped = true;
    this.roar.Volume = 0;
    this.roar.PlaybackSpeed = 0.55;
    this.roar.RollOffMaxDistance = 140;
    this.roar.RollOffMinDistance = 8;
    const grit = new Instance('DistortionSoundEffect');
    grit.Level = 0.55;
    grit.Parent = this.roar;
    const eq = new Instance('EqualizerSoundEffect');
    eq.LowGain = 6;
    eq.MidGain = 0;
    eq.HighGain = -12;
    eq.Parent = this.roar;
    this.roar.Parent = this.nozzles[0].glow;

    this.params.FilterType = Enum.RaycastFilterType.Exclude;
    this.params.FilterDescendantsInstances = [character, this.folder];
    this.folder.Parent = character;
  }

  private nozzle(side: number): Nozzle {
    // The visible hot ring at the bottom of the tank.
    const glow = piece(new Vector3(0.14, 0.5, 0.5), COLD_METAL, Enum.Material.Neon, this.folder);
    glow.Shape = Enum.PartType.Cylinder;
    glow.Transparency = 1;
    // Emitters hang off an attachment that undoes the cylinder's turn, so "Bottom" points down.
    const exhaust = new Instance('Attachment');
    exhaust.Name = 'Exhaust';
    exhaust.CFrame = CFrame.Angles(0, 0, -math.pi / 2);
    exhaust.Parent = glow;
    const core = emitter(exhaust, {
      Texture: FIRE,
      Color: new ColorSequence(WHITE_HOT, CORE),
      LightEmission: 0.7,
      LightInfluence: 0,
      Size: seq([0, 0.6], [0.5, 0.45], [1, 0.05]),
      Transparency: seq([0, 0], [1, 0.7]),
      Lifetime: new NumberRange(0.08, 0.12),
      Speed: new NumberRange(22, 28),
      SpreadAngle: new Vector2(3, 3),
      Rate: 140,
      ZOffset: 1,
    });
    const flame = emitter(exhaust, {
      Texture: FIRE,
      Color: new ColorSequence([
        new ColorSequenceKeypoint(0, FLAME_HOT),
        new ColorSequenceKeypoint(0.5, FLAME_COOL),
        new ColorSequenceKeypoint(1, FLAME_TAIL),
      ]),
      LightEmission: 0.85,
      LightInfluence: 0,
      Size: seq([0, 0.9], [0.4, 1.3], [1, 0.3]),
      Transparency: seq([0, 0], [0.6, 0.35], [1, 1]),
      Lifetime: new NumberRange(0.18, 0.3),
      Speed: new NumberRange(14, 20),
      SpreadAngle: new Vector2(9, 9),
      Rotation: new NumberRange(0, 360),
      RotSpeed: new NumberRange(-200, 200),
      Rate: 120,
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
      Size: seq([0, 1], [0.3, 3.2], [1, 6.5]),
      Transparency: seq([0, 0.12], [0.5, 0.45], [1, 1]),
      Lifetime: new NumberRange(2.2, 3.2),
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
    // A soft halo around the nozzle; Neon blooms into a glow.
    const halo = piece(new Vector3(1.1, 1.1, 1.1), FLAME_HOT, Enum.Material.Neon, this.folder);
    halo.Shape = Enum.PartType.Ball;
    halo.Transparency = 1;
    const rings = RINGS.map(() => {
      const r = piece(new Vector3(0.36, 0.36, 0.36), WHITE_HOT, Enum.Material.Neon, this.folder);
      r.Shape = Enum.PartType.Ball;
      r.Transparency = 1;
      return r;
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
    plume.LightEmission = 0.75;
    plume.LightInfluence = 0;
    plume.FaceCamera = true;
    plume.Width0 = 0.8;
    plume.Width1 = 0.15;
    plume.Segments = 4;
    plume.Enabled = false;
    plume.Parent = glow;
    const inner = plume.Clone();
    inner.Color = new ColorSequence(WHITE_HOT, CORE);
    inner.Width0 = 0.26;
    inner.LightEmission = 0.8;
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
    trail.Color = new ColorSequence(CORE, FLAME_COOL);
    trail.Transparency = seq([0, 0.35], [0.3, 0.75], [1, 1]);
    trail.WidthScale = seq([0, 1], [1, 3]);
    trail.LightEmission = 0.6;
    trail.Lifetime = 0.45;
    trail.MinLength = 0.2;
    trail.FaceCamera = true;
    trail.Enabled = false;
    trail.Parent = glow;
    return { side, glow, exhaust, core, flame, sparks, smoke, soot, trail, plume, inner, tip, halo, rings };
  }

  /**
   * @param jetting thrusting this frame
   * @param fuel jetpack energy 0..1 when known (own animal), to sputter when nearly empty
   */
  step(dt: number, jetting: boolean, velocity: Vector3, fuel?: number): void {
    const body = this.mesh.CFrame.Rotation;
    const base = new CFrame(this.spine.WorldPosition).mul(body);
    const n = this.at;

    // Running low: the flame chokes in and out.
    const low = fuel !== undefined && fuel < 0.18;
    let burning = jetting;
    if (jetting && low) {
      this.sputter -= dt;
      if (this.sputter <= 0) this.sputter = 0.05 + math.random() * 0.12;
      burning = this.sputter > 0.06;
    }

    this.heat = math.clamp(this.heat + (burning ? dt * 7 : -dt * 1.6), 0, 1);
    this.flicker = 0.85 + math.noise(os.clock() * 9, n.X) * 0.3;
    const heat = this.heat;
    const glowColor = COLD_METAL.Lerp(FLAME_HOT, math.min(heat * 2, 1)).Lerp(WHITE_HOT, math.max(heat * 2 - 1, 0));
    const speed = velocity.Magnitude;
    const hovering = speed < 12;

    for (const z of this.nozzles) {
      // A cylinder's axis is its X, so stand it on end.
      z.glow.CFrame = base.mul(new CFrame(n.X * z.side, n.Y, n.Z)).mul(CFrame.Angles(0, 0, math.pi / 2));
      z.glow.Color = glowColor;
      z.glow.Transparency = heat > 0.02 ? 0.15 + (1 - heat) * 0.6 : 1;
      z.core.Enabled = burning;
      z.flame.Enabled = burning;
      z.sparks.Enabled = burning;
      z.smoke.Enabled = burning;
      // Thicker, lazier smoke while hovering; a thinner streak when moving fast.
      // Denser when moving so the trail stays unbroken.
      z.smoke.Rate = hovering ? 24 : 40;
      z.flame.Size = seq([0, 0.9 * this.flicker], [0.4, 1.3 * this.flicker], [1, 0.3]);
      // The solid plume stretches with heat and flickers.
      const len = burning ? (2.2 + heat * 2.3) * this.flicker : 0;
      z.tip.Position = new Vector3(0, -len, 0);
      z.plume.Enabled = len > 0.05;
      z.plume.Width0 = 0.8 * this.flicker;
      z.inner.Enabled = len > 0.05;
      const down = z.exhaust.WorldCFrame;
      z.halo.CFrame = down;
      z.halo.Transparency = heat > 0.02 ? 1 - heat * 0.45 * this.flicker : 1;
      const pulse = os.clock() * 14;
      RINGS.forEach((f, i) => {
        const ring = z.rings[i];
        const size = (0.42 - f * 0.3) * (0.85 + math.sin(pulse + i * 1.7) * 0.15);
        ring.Size = new Vector3(size, size, size);
        ring.CFrame = down.mul(new CFrame(0, -len * f, 0));
        ring.Color = WHITE_HOT.Lerp(CORE, f);
        ring.Transparency = len > 0.05 ? 0.15 + f * 0.5 : 1;
      });
      z.trail.Enabled = burning && speed > 8;
      if (jetting && !this.wasOn) {
        // Ignition: a bang of flame and a puff of soot.
        z.flame.Emit(14);
        z.sparks.Emit(20);
        z.soot.Emit(6);
      } else if (!jetting && this.wasOn) {
        z.soot.Emit(4);
      } else if (jetting && low && !burning && math.random() < dt * 25) {
        z.soot.Emit(1);
      }
    }
    this.light.Brightness = heat * 2.4 * this.flicker;

    // Dust kicked up off the ground under a low-flying animal.
    const from = this.mesh.Position;
    const hit = burning ? Workspace.Raycast(from, new Vector3(0, -DUST_REACH, 0), this.params) : undefined;
    if (hit) {
      const close = 1 - (from.Y - hit.Position.Y) / DUST_REACH;
      this.dust.CFrame = new CFrame(hit.Position);
      if (jetting && !this.wasOn) this.launch.Emit(math.floor(14 + close * 26));
      this.dustCloud.Rate = 10 + close * 40;
      this.dustStraw.Rate = hit.Material === Enum.Material.Grass || hit.Material === Enum.Material.LeafyGrass ? close * 30 : 0;
      this.dustCloud.Enabled = true;
      this.dustStraw.Enabled = true;
    } else {
      this.dustCloud.Enabled = false;
      this.dustStraw.Enabled = false;
    }

    // Engine roar rises with heat; a lift in pitch on ignition settles back.
    if (heat > 0.01 && !this.roar.IsPlaying) this.roar.Play();
    else if (heat <= 0.01 && this.roar.IsPlaying) this.roar.Stop();
    this.roar.Volume = heat * 0.7 * (burning ? 1 : 0.5);
    this.roar.PlaybackSpeed = 0.5 + heat * 0.12 + (burning ? 0 : -0.08);

    if (jetting && !this.wasOn) this.ignite();
    this.wasOn = jetting;
  }

  private ignite(): void {
    const s = new Instance('Sound');
    s.SoundId = 'rbxasset://sounds/impact_explosion_03.mp3';
    s.Volume = 0.25;
    s.PlaybackSpeed = 1.6;
    s.RollOffMaxDistance = 90;
    s.Parent = this.nozzles[0].glow;
    s.Play();
    Debris.AddItem(s, 2);
  }

  destroy(): void {
    this.folder.Destroy();
  }
}
