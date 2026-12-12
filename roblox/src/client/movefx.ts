import { Debris, RunService, Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { Move } from 'shared/rig';
import { budget, fxScale } from './fxbudget';
import { TEX, emitter, fade, grow, splashPool, sparkPool, stain, surfaceColor } from './weaponfx';
import { Loop, play, type CueName } from './sound';
import { knockoutCry } from './sfx';

/**
 * Movement effects for one animal (plan 4.05 to 4.09, 4.11, 4.12, 4.18), drawn on this client:
 * - a ribbon trailing behind at very high speed, in the team's colour,
 * - dirt and grass sprayed from the belly while sliding, sparks on rock, a wake on water,
 * - a dust ring on landing, bigger the harder the fall, and a splash landing in water,
 * - a puff at each footstep, and prints left in mud, sand, snow and bare ground,
 * - a burst on being knocked out in the animal's own style (feathers, a pink poof, a bell
 *   clang) with stars circling where the head was,
 * - a shimmer of sparkles when it spawns in.
 *
 * The ribbon fades in and out with speed and the slide spray swells and dies away over a few
 * frames instead of switching on and off; everything follows the device's effects budget.
 */

const SOFT = new Set<Enum.Material>([Enum.Material.Mud, Enum.Material.Sand, Enum.Material.Snow, Enum.Material.Ground]);
const ROCK = new Set<Enum.Material>([
  Enum.Material.Rock,
  Enum.Material.Slate,
  Enum.Material.Basalt,
  Enum.Material.Concrete,
  Enum.Material.Cobblestone,
  Enum.Material.Pavement,
  Enum.Material.Granite,
  Enum.Material.Limestone,
  Enum.Material.Metal,
]);

/** Footsteps by ground and animal: light feet for chickens, hooves for the rest. */
function stepCue(m: Enum.Material, animal: AnimalId): CueName {
  if (m === Enum.Material.Water || m === Enum.Material.Mud) return 'stepWater';
  if (m === Enum.Material.Snow || m === Enum.Material.Glacier) return 'stepSnow';
  return animal === 'Chicken' ? 'stepSoft' : 'stepHoof';
}

/** Distance from the camera past which nothing here is drawn. */
const NEAR = 140;
/** Speeds (studs per second) over which the speed ribbon fades in. */
const RIBBON_FROM = 50;
const RIBBON_FULL = 70;

/** Frame-rate independent ease of `current` toward `target`. */
function approach(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - math.exp(-rate * dt));
}

/** Turns an attachment so emitters (which fire along its up axis) point along `dir`. */
function aim(at: Attachment, pos: Vector3, dir: Vector3): void {
  const d = dir.Magnitude > 1e-3 ? dir.Unit : new Vector3(0, 1, 0);
  const side = math.abs(d.Y) > 0.95 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  at.WorldCFrame = CFrame.lookAt(pos, pos.add(d), side).mul(CFrame.Angles(-math.pi / 2, 0, 0));
}

/** A flat ring that grows out along the ground. */
function groundRing(parent: Attachment, color: Color3, size: number, life: number): void {
  const e = emitter(parent, { texture: TEX.ring, color, size: grow(size * 0.2, size), transparency: fade(0.25, 1),
    lifetime: [life, life], speed: [0.01, 0.01] });
  e.Orientation = Enum.ParticleOrientation.VelocityPerpendicular;
  e.Emit(1);
  Debris.AddItem(e, life + 0.1);
}

function holder(pos: Vector3, life: number): Attachment {
  const at = new Instance('Attachment');
  at.WorldPosition = pos;
  at.Parent = Workspace.Terrain;
  Debris.AddItem(at, life);
  return at;
}

export class MoveFx {
  private readonly ribbon: Trail;
  private readonly slide: Attachment;
  private readonly dirt: ParticleEmitter;
  private readonly grass: ParticleEmitter;
  private readonly sparks: ParticleEmitter;
  private readonly wake: ParticleEmitter;
  private air = 0;
  private fall = 0;
  private lastStride = 0;
  private lastStep = 0;
  private dead = false;
  private dist = 0;
  /** Ribbon strength (0..1) and the strength its transparency was last drawn at. */
  private streak = 0;
  private streakShown = -1;
  /** Slide spray strengths by kind, easing toward their targets. */
  private readonly spray = { dirt: 0, grass: 0, sparks: 0, wake: 0 };
  private dirtColor?: Color3;
  /** The slide's scrape on ground and its rush through water. */
  private readonly scrape: Loop;
  private readonly swish: Loop;
  private wasSliding = false;

  constructor(
    private readonly root: BasePart,
    private readonly animal: AnimalId,
    /** Studs from the root down to the feet, and up to the top of the head. */
    private readonly down: number,
    private readonly up: number,
    team: Color3 | undefined,
    fresh: boolean,
  ) {
    // Speed ribbon: two points either side of the body, a soft tapering band behind.
    const w = down * 0.9;
    const a0 = new Instance('Attachment');
    a0.Name = 'RibbonL';
    a0.Position = new Vector3(-w, 0, 0.5);
    a0.Parent = root;
    const a1 = new Instance('Attachment');
    a1.Name = 'RibbonR';
    a1.Position = new Vector3(w, 0, 0.5);
    a1.Parent = root;
    const r = new Instance('Trail');
    r.Attachment0 = a0;
    r.Attachment1 = a1;
    r.Lifetime = 0.45;
    r.MinLength = 0.2;
    const c = team ?? Color3.fromRGB(255, 244, 222);
    r.Color = new ColorSequence(c.Lerp(new Color3(1, 1, 1), 0.45), c);
    r.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.45), new NumberSequenceKeypoint(1, 1)]);
    r.WidthScale = new NumberSequence([new NumberSequenceKeypoint(0, 0.7), new NumberSequenceKeypoint(1, 0.05)]);
    r.LightEmission = 0.35;
    r.Enabled = false;
    r.Parent = root;
    this.ribbon = r;

    this.scrape = new Loop('slideRock', root, 10);
    this.swish = new Loop('slideWater', root, 10);

    // Slide spray, moved under the belly each frame.
    this.slide = new Instance('Attachment');
    this.slide.Parent = Workspace.Terrain;
    this.dirt = emitter(this.slide, { texture: TEX.dust, color: Color3.fromRGB(140, 115, 80), size: grow(0.6, 2.2),
      transparency: fade(0.35), lifetime: [0.4, 0.8], speed: [6, 14], spread: 35, drag: 3,
      accel: new Vector3(0, -12, 0), spin: [-60, 60] });
    this.grass = emitter(this.slide, { texture: TEX.chip, color: Color3.fromRGB(110, 160, 70), size: 0.18,
      transparency: fade(0, 0.4), lifetime: [0.4, 0.7], speed: [10, 18], spread: 40,
      accel: new Vector3(0, -60, 0), spin: [-400, 400] });
    this.sparks = emitter(this.slide, { texture: TEX.sparks, color: new ColorSequence(Color3.fromRGB(255, 245, 210), Color3.fromRGB(255, 160, 50)),
      size: grow(0.3, 0.05), transparency: fade(0, 1), lifetime: [0.12, 0.3], speed: [18, 34], spread: 30,
      accel: new Vector3(0, -80, 0), light: 1 });
    this.wake = emitter(this.slide, { texture: TEX.smoke, color: Color3.fromRGB(225, 240, 255), size: grow(0.4, 1.6),
      transparency: fade(0.2, 1), lifetime: [0.4, 0.7], speed: [8, 14], spread: 30, accel: new Vector3(0, -50, 0) });

    if (fresh) this.shimmer();
  }

  step(dt: number, vel: Vector3, move: Move, ground: RaycastResult | undefined, dist: number, stride: number, dead: boolean): void {
    this.dist = dist;
    if (dead && !this.dead) this.knockout();
    this.dead = dead;
    const flat = new Vector3(vel.X, 0, vel.Z);
    const speed = flat.Magnitude;
    const near = dist < NEAR && !dead;
    const scale = fxScale();

    // Speed ribbon: eases in over a band of speeds and fades with the trail's own lifetime when
    // it stops, rather than popping on at one speed.
    const want = near && scale >= 0.5 ? math.clamp((speed - RIBBON_FROM) / (RIBBON_FULL - RIBBON_FROM), 0, 1) : 0;
    this.streak = approach(this.streak, want, want > this.streak ? 6 : 10, dt);
    this.ribbon.Enabled = this.streak > 0.03;
    const shown = math.floor(this.streak * 10 + 0.5) / 10;
    if (this.ribbon.Enabled && shown !== this.streakShown) {
      this.streakShown = shown;
      this.ribbon.Transparency = new NumberSequence([
        new NumberSequenceKeypoint(0, 1 - 0.55 * shown),
        new NumberSequenceKeypoint(1, 1),
      ]);
    }

    // Slide spray, by surface: dirt and grass on soil, sparks on rock, a wake on water. Each
    // swells in quickly and dies away over a few frames.
    const sliding = near && move === Move.Slide && ground !== undefined && speed > 8;
    const water = ground?.Material === Enum.Material.Water;
    const rock = ground !== undefined && ROCK.has(ground.Material);
    let dirt = 0;
    let grass = 0;
    let sparks = 0;
    let wake = 0;
    if (sliding && ground) {
      const back = flat.Unit.mul(-1).add(new Vector3(0, 0.6, 0));
      aim(this.slide, ground.Position.add(new Vector3(0, 0.3, 0)), back);
      const k = math.clamp(speed / 40, 0.3, 1.5) * scale;
      const c = surfaceColor(ground);
      if (c !== this.dirtColor) {
        this.dirtColor = c;
        this.dirt.Color = new ColorSequence(c);
      }
      dirt = water ? 0 : 30 * k;
      grass = water || rock ? 0 : 40 * k;
      sparks = rock ? 50 * k : 0;
      wake = water ? 50 * k : 0;
    } else if (near && ground && water && speed > 6) {
      // Wading or skimming across water leaves a wake too.
      aim(this.slide, ground.Position.add(new Vector3(0, 0.2, 0)), flat.Unit.mul(-1).add(new Vector3(0, 0.8, 0)));
      wake = 25 * scale;
    }
    // The scrape follows the spray: gritty on rock, softer and lower on soil, a rush on water.
    const loud = sliding ? math.clamp(speed / 45, 0.3, 1) : 0;
    this.scrape.set(water ? 0 : loud * (rock ? 1 : 0.7), dt, rock ? 1.05 + speed / 200 : 0.75 + speed / 300);
    this.swish.set(sliding && water ? loud : near && water && speed > 6 ? 0.4 : 0, dt);
    if (sliding && !this.wasSliding && !water) play('slideDirt', { at: this.root, vol: loud });
    this.wasSliding = sliding;

    const sp = this.spray;
    sp.dirt = approach(sp.dirt, dirt, dirt > sp.dirt ? 18 : 12, dt);
    sp.grass = approach(sp.grass, grass, grass > sp.grass ? 18 : 12, dt);
    sp.sparks = approach(sp.sparks, sparks, sparks > sp.sparks ? 25 : 16, dt);
    sp.wake = approach(sp.wake, wake, wake > sp.wake ? 12 : 8, dt);
    this.dirt.Rate = sp.dirt > 0.5 ? sp.dirt : 0;
    this.grass.Rate = sp.grass > 0.5 ? sp.grass : 0;
    this.sparks.Rate = sp.sparks > 0.5 ? sp.sparks : 0;
    this.wake.Rate = sp.wake > 0.5 ? sp.wake : 0;

    // Landing: remember how fast it was falling while in the air.
    if (!ground) {
      this.air += dt;
      this.fall = math.max(this.fall, -vel.Y);
    } else {
      if (near && this.air > 0.2 && this.fall > 28) this.land(ground, this.fall);
      this.air = 0;
      this.fall = 0;
    }

    // Footsteps: a foot comes down as the walk cycle passes 0 and π.
    const crossed =
      stride < this.lastStride - 1 || (this.lastStride < math.pi && stride >= math.pi);
    this.lastStride = stride;
    if (crossed && near && dist < 70 && ground && move === Move.Walk && speed > 5 && os.clock() - this.lastStep > 0.12) {
      this.lastStep = os.clock();
      this.footstep(ground, stride >= math.pi ? 1 : -1, flat);
    }
  }

  private land(ground: RaycastResult, fall: number): void {
    const at = holder(ground.Position.add(new Vector3(0, 0.15, 0)), 2);
    const k = math.clamp(fall / 60, 0.5, 2.5);
    play(ground.Material === Enum.Material.Water ? 'landWater' : 'land', { at: ground.Position, vol: math.clamp(k * 0.6, 0.4, 1.3), pitch: 1.15 - k * 0.12 });
    if (ground.Material === Enum.Material.Water) {
      splashPool.fire(new CFrame(ground.Position), k * 1.6);
      groundRing(at, Color3.fromRGB(235, 245, 255), 6 * k, 0.7);
      return;
    }
    const color = surfaceColor(ground);
    groundRing(at, color.Lerp(new Color3(1, 1, 1), 0.4), 7 * k, 0.45);
    const puffs = emitter(at, { texture: TEX.dust, color: color.Lerp(Color3.fromRGB(230, 215, 190), 0.4), size: grow(1, 3 * k),
      transparency: fade(0.4), lifetime: [0.5, 0.9], speed: [8 * k, 16 * k], spread: 90, drag: 4,
      accel: new Vector3(0, 2, 0), spin: [-40, 40] });
    // Spread out flat along the ground rather than up.
    puffs.SpreadAngle = new Vector2(80, 80);
    puffs.Emit(budget(10 * k, 3));
    if (ROCK.has(ground.Material) && fall > 60) sparkPool.fire(new CFrame(ground.Position), k);
  }

  private footstep(ground: RaycastResult, side: number, flat: Vector3): void {
    const right = flat.Magnitude > 0.1 ? flat.Unit.Cross(new Vector3(0, 1, 0)) : new Vector3(1, 0, 0);
    const foot = this.root.Position.add(right.mul(side * this.down * 0.35));
    const params = new RaycastParams();
    params.FilterType = Enum.RaycastFilterType.Exclude;
    params.FilterDescendantsInstances = this.root.Parent ? [this.root.Parent] : [];
    const hit = Workspace.Raycast(foot, new Vector3(0, -this.down - 2, 0), params) ?? ground;
    const at = holder(hit.Position.add(new Vector3(0, 0.1, 0)), 1.2);
    play(stepCue(hit.Material, this.animal), { at: hit.Position, vol: this.animal === 'Cow' ? 1.2 : this.animal === 'Pig' ? 1 : 0.8 });
    if (hit.Material === Enum.Material.Water) {
      groundRing(at, Color3.fromRGB(235, 245, 255), 2.5, 0.6);
      return;
    }
    const e = emitter(at, { texture: TEX.dust, color: surfaceColor(hit).Lerp(Color3.fromRGB(230, 215, 190), 0.35), size: grow(0.4, 1.3),
      transparency: fade(0.55), lifetime: [0.35, 0.6], speed: [2, 4], spread: 70, drag: 3 });
    e.Emit(budget(2, 1));
    if (SOFT.has(hit.Material)) {
      const c = surfaceColor(hit);
      stain(hit, this.down * 0.35, new Color3(c.R * 0.6, c.G * 0.6, c.B * 0.6), 0.02, Vector2.zero, math.random() * 6, 6, false);
    }
  }

  /** Knocked out: a burst in the animal's own style, then stars circling where its head was. */
  private knockout(): void {
    if (this.dist > NEAR) return;
    knockoutCry(this.animal, this.root.Position);
    const at = holder(this.root.Position, 3);
    if (this.animal === 'Chicken') {
      emitter(at, { texture: TEX.feather, color: Color3.fromRGB(255, 255, 250), size: new NumberSequence([new NumberSequenceKeypoint(0, 0.7, 0.2), new NumberSequenceKeypoint(1, 0.5)]),
        transparency: fade(0, 0.5), lifetime: [1.2, 2], speed: [10, 22], spread: 180, drag: 2.5,
        accel: new Vector3(0, -8, 0), spin: [-300, 300] }).Emit(budget(30, 8));
      emitter(at, { texture: TEX.smoke, color: Color3.fromRGB(255, 252, 240), size: grow(2, 5), transparency: fade(0.3),
        lifetime: [0.5, 0.8], speed: [3, 8], spread: 180, drag: 3 }).Emit(budget(6, 2));
    } else if (this.animal === 'Pig') {
      emitter(at, { texture: TEX.smoke, color: new ColorSequence(Color3.fromRGB(255, 190, 210), Color3.fromRGB(255, 150, 185)), size: grow(2.5, 7),
        transparency: fade(0.15), lifetime: [0.6, 1], speed: [6, 14], spread: 180, drag: 3, spin: [-60, 60] }).Emit(budget(14, 4));
      emitter(at, { texture: TEX.glint, color: Color3.fromRGB(255, 220, 235), size: grow(1.2, 0), transparency: fade(0, 1),
        lifetime: [0.5, 0.8], speed: [8, 16], spread: 180, light: 0.6 }).Emit(budget(8, 3));
    } else {
      // A cow bell's clang: gold rings ringing out, and a dusty thump.
      for (let i = 0; i < 3; i++)
        task.delay(i * 0.12, () => {
          if (at.Parent) groundRing(at, Color3.fromRGB(255, 210, 80), 14 + i * 4, 0.45);
        });
      emitter(at, { texture: TEX.smoke, color: Color3.fromRGB(235, 225, 210), size: grow(2.5, 7), transparency: fade(0.3),
        lifetime: [0.6, 1], speed: [6, 12], spread: 180, drag: 3 }).Emit(budget(10, 3));
    }
    this.stars();
  }

  /**
   * Little stars circling the head for a couple of seconds, on a tilted wobbling ring that
   * follows the body down as it falls; they pop in with a bounce and shrink away at the end.
   */
  private stars(): void {
    const parts: Part[] = [];
    const count = fxScale() < 0.6 ? 3 : 5;
    const size = 0.45;
    for (let i = 0; i < count; i++) {
      const p = new Instance('Part');
      p.Anchored = true;
      p.CanCollide = false;
      p.CanQuery = false;
      p.CanTouch = false;
      p.CastShadow = false;
      p.Material = Enum.Material.Neon;
      p.Color = Color3.fromRGB(255, 225, 90);
      p.Shape = Enum.PartType.Ball;
      p.Size = Vector3.zero;
      p.Parent = Workspace;
      parts.push(p);
    }
    const start = os.clock();
    let centre = this.root.Position;
    const conn = RunService.RenderStepped.Connect(() => {
      const t = os.clock() - start;
      if (t > 2.2) {
        conn.Disconnect();
        for (const p of parts) p.Destroy();
        return;
      }
      // Follow the body (it may be flung), settling lower as it topples over.
      if (this.root.Parent) centre = this.root.Position;
      const top = centre.add(new Vector3(0, this.up * (1 - 0.35 * math.min(t / 0.5, 1)) + 0.6, 0));
      // Pop in with an overshoot, one after another; shrink and fade at the end.
      const out = math.clamp((t - 1.7) / 0.5, 0, 1);
      const tilt = CFrame.Angles(0.35 * math.sin(t * 2.3), 0, 0.3 * math.cos(t * 1.7));
      parts.forEach((p, i) => {
        const u = math.clamp((t - i * 0.05) / 0.3, 0, 1);
        const pop = u < 1 ? 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2 : 1;
        const s = size * math.max(0, pop) * (1 - out * out);
        p.Size = new Vector3(s, s, s);
        const a = t * 5 + (i / parts.size()) * math.pi * 2;
        const ring = tilt.mul(new Vector3(math.cos(a) * 1.6, math.sin(t * 6 + i) * 0.2, math.sin(a) * 1.6));
        p.Position = top.add(ring);
        p.Transparency = out;
      });
    });
  }

  /** Spawning in: a column of sparkles and a soft ring. */
  private shimmer(): void {
    play('spawn', { at: this.root.Position });
    const at = holder(this.root.Position.sub(new Vector3(0, this.down, 0)), 3);
    const e = emitter(at, { texture: TEX.glint, color: new ColorSequence(Color3.fromRGB(255, 250, 220), Color3.fromRGB(255, 210, 110)),
      size: grow(0.9, 0), transparency: fade(0, 1), lifetime: [0.7, 1.2], speed: [4, 9], spread: 15, light: 0.8,
      accel: new Vector3(0, 3, 0) });
    e.Rate = 30 * fxScale();
    task.delay(1.4, () => (e.Rate = 0));
    groundRing(at, Color3.fromRGB(255, 235, 170), 9, 0.8);
  }

  destroy(): void {
    this.scrape.destroy();
    this.swish.destroy();
    this.ribbon.Destroy();
    this.slide.Destroy();
  }
}
