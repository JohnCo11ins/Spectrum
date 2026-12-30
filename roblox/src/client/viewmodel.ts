import { KICK_PATTERN } from 'shared/recoil';
import { ContentProvider, Players, ReplicatedStorage, Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { AnimalRig, type RigInput } from 'shared/rig';
import { holdOf, type WeaponId } from 'shared/weapons';
import { moveStatus } from './controller';
import { INSPECT_SECONDS, SWAP_SECONDS, stopInspect, weaponStatus } from './weapons';
import { HeldProp } from './held';
import { scopeStatus } from './scopeState';
import { calmUi } from './ui/style';

/**
 * First-person arms: in first person the real body is hidden, so this poses an invisible copy of
 * your own animal with its own rig and draws only its forearms and wingtips or hooves (pieces
 * cut from each animal, in ReplicatedStorage.Arms) and the weapon. It hangs in front of
 * the camera so the wings or hooves and the weapon sit in the lower right of the view, and it
 * runs the same recoil, reload and weapon-switch moves as the body everyone else sees.
 *
 * The copy is drawn small and close (SCALE) so it pokes through walls less; it looks the same
 * size on screen.
 */
const SCALE = 0.35;

/**
 * Where the weapon sits in front of the camera, in arm-lengths (x right, y up, z back), and how
 * much bigger than normal it is drawn: big and close, so only a little wing shows at the bottom.
 */
const VIEW = {
  pistol: { at: new Vector3(0.6, -0.45, -1.6), scale: 1.5, wingDrop: 0 },
  rifle: { at: new Vector3(0.8, -0.8, -2.0), scale: 1.8, wingDrop: 1 },
};
/**
 * Heroes with real hands on screen (Arms_<hero>): the same picture, but nearer and smaller, so the
 * weapon is the right size for the hands that hold it.
 */
const HANDS_VIEW = {
  pistol: { at: new Vector3(0.4, -0.3, -1.07), scale: 1, wingDrop: 0 },
  rifle: { at: new Vector3(0.44, -0.44, -1.1), scale: 1, wingDrop: 0 },
};

/**
 * The animals' closed hands (Grip_<animal>_<side>, art/grips/build.py), modelled round the thing they
 * hold and set straight on the weapon: the origin is the grip, +Z the barrel, one unit a hand. The
 * middles are where each piece's own centre lies from there, as build.py prints them.
 */
const GRIP_MIDDLE: Partial<Record<AnimalId, { Right: Vector3; Left: Vector3 }>> = {
  Chicken: { Right: new Vector3(-0.5929, -0.9338, -1.697), Left: new Vector3(0.9873, -1.0737, -1.2414) },
  Pig: { Right: new Vector3(-0.5794, -0.9296, -1.6472), Left: new Vector3(0.914, -1.0703, -1.2407) },
  Cow: { Right: new Vector3(-0.6191, -0.9569, -1.7103), Left: new Vector3(0.9798, -1.0986, -1.2675) },
};
/** With them, the weapon sits a little nearer the middle and smaller, so the hands holding it show. */
const GRIP_VIEW = {
  pistol: { at: new Vector3(0.55, -0.38, -1.6), scale: 1.12, wingDrop: 0 },
  rifle: { at: new Vector3(0.68, -0.56, -1.75), scale: 1.35, wingDrop: 0 },
};
/** A hand's size, in arm-lengths at the weapon's scale. */
const GRIP_SIZE = 0.3;

/** Where the railgun is held when it's brought up to the scope: centred, high and close. */
const SCOPE_AT = new Vector3(0, -0.42, -1.25);

/**
 * Looking the weapon over (AAA audit 6.14), `p` from 0 to 1: it comes up to the middle, shows one
 * side, rolls over to show the other, and goes back.
 */
function lookOver(p: number): CFrame {
  const up = math.clamp(math.min(p, 1 - p) * 6, 0, 1);
  const ease = up * up * (3 - 2 * up);
  const over = math.clamp((p - 0.42) / 0.2, 0, 1);
  const side = 1 - 2 * over * over * (3 - 2 * over);
  return new CFrame(new Vector3(-0.35, 0.22, 0.15).mul(ease)).mul(CFrame.fromEulerAnglesYXZ(0.12 * ease, side * 0.95 * ease, side * -0.4 * ease));
}

/** A value that chases a target like a damped spring. */
class Spring {
  value = Vector3.zero;
  private speed = Vector3.zero;
  constructor(
    private readonly stiffness: number,
    private readonly damping: number,
  ) {}
  step(target: Vector3, dt: number): Vector3 {
    const accel = target.sub(this.value).mul(this.stiffness).sub(this.speed.mul(this.damping));
    this.speed = this.speed.add(accel.mul(dt));
    this.value = this.value.add(this.speed.mul(dt));
    return this.value;
  }
  kick(by: Vector3): void {
    this.speed = this.speed.add(by);
  }
}

/** Seconds a shot's climb takes to come back down: a heavy one settles slower. */
const SETTLE = { light: 0.06, heavy: 0.28 };

/**
 * Each hero's own carriage in first person (combat audit 1.20): how big and how quick the walking
 * bob is, how hard a landing dips the weapon, and the little weapon check they do when nothing is
 * happening (1.21). Eggbert is quick and light, Big Moo slow and heavy, Flint barely moves.
 */
interface HeroFeel {
  bob: number;
  rate: number;
  land: number;
  /** The idle weapon check: a roll (radians), a turn toward the face, and how long it takes. */
  check: { roll: number; turn: number; lift: number; seconds: number };
}
const HERO_FEEL: Record<AnimalId, HeroFeel> = {
  Chicken: { bob: 1.25, rate: 1.2, land: 0.8, check: { roll: 0.32, turn: 0.18, lift: 0.04, seconds: 1.3 } },
  Pig: { bob: 1.1, rate: 1, land: 1, check: { roll: -0.22, turn: 0.12, lift: 0.03, seconds: 1.6 } },
  Cow: { bob: 1.3, rate: 0.82, land: 1.35, check: { roll: 0.16, turn: 0.1, lift: 0.02, seconds: 2 } },
  Violet: { bob: 0.9, rate: 1.05, land: 0.9, check: { roll: 0.42, turn: 0.22, lift: 0.05, seconds: 1.4 } },
  Flint: { bob: 0.65, rate: 0.95, land: 0.75, check: { roll: 0.24, turn: 0.4, lift: 0.04, seconds: 1.9 } },
  Celeste: { bob: 0.6, rate: 0.95, land: 0.7, check: { roll: 0.2, turn: 0.3, lift: 0.06, seconds: 2 } },
};

/** Seconds off the ground before the weapon counts as in the air. */
const AIR_GRACE = 0.12;
/** How long a hit's jolt lasts. */
const JOLT_SECONDS = 0.35;

/** Out of a fight this long (no shot fired or taken) before the idle weapon check can play. */
const CALM_SECONDS = 5;

/**
 * How the weapon moves in view (in arm-lengths and radians, camera space): it lags behind quick
 * looks (sway), bobs while walking, lifts and shakes while jetting, tilts while sliding and
 * dips on landing.
 */
class ViewFeel {
  private readonly move = new Spring(120, 16);
  private readonly turn = new Spring(90, 13);
  private lastLook?: CFrame;
  private phase = 0;
  private wasGrounded = true;
  private fallSpeed = 0;
  private readonly hero: HeroFeel;
  private yawRate = 0;
  private airTime = 0;
  private inAir = false;
  /** A hit's jolt (1.13): when, how hard and from which side. Played straight, not through the springs, so it always shows. */
  private hitAt = -10;
  private hitK = 0;
  private hitSide = 0;
  private pitchRate = 0;
  /** Seconds since our last shot, and since we were last hit. */
  private sinceFire = 99;
  private sinceHurt = 99;
  /** Weapon lowered on the run (1.16), and pulled back from a wall in front (1.19), 0..1. */
  private lowered = 0;
  private walled = 0;
  /** A reload in view (1.14): when it began and how long it lasts. */
  private reloadAt?: number;
  private reloadLen = 1;
  /** How much of the dip to play: little when the hands themselves are seen loading it. */
  private reloadShare = 1;
  /** The weapon coming up after a switch (1.15), from when. */
  private drawAt = -10;
  /** The idle weapon check (1.21): when the current one began, and when the next may start. */
  private checkAt?: number;
  private nextCheck = 8;
  private checkSide = 1;

  constructor(animal: AnimalId) {
    this.hero = HERO_FEEL[animal];
  }

  /** Extra climb from a heavy shot, eased back down (radians, and arm-lengths back). */
  private climb = 0;
  private climbSettle = SETTLE.light;

  /**
   * A shot, `kick` from about 0.2 (a sprayer's tick) to 3.6 (the railgun). Light shots tap the
   * weapon back and jitter it; heavy ones shove it back into the wing, throw the muzzle up and
   * roll it, then let it settle: a sniper's jolt rather than a buzz.
   */
  private shot = 0;
  fire(kick: number): void {
    // A set sideways pattern a spray walks through, with only a little chance in it, so it can be
    // learned (combat audit 4.08). A pause of 0.4 s starts it again.
    this.shot = this.sinceFire > 0.4 ? 0 : this.shot + 1;
    this.sinceFire = 0;
    this.checkAt = undefined;
    const heavy = math.clamp((kick - 1) / 2.5, 0, 1);
    const side = KICK_PATTERN[this.shot % KICK_PATTERN.size()] + (math.random() - 0.5) * 0.3;
    this.move.kick(new Vector3(side * 0.12 * kick, 0.35 * kick, 1.1 * kick));
    this.turn.kick(new Vector3(0.6 * kick, side * 0.25 * kick, (0.15 + 0.6 * heavy) * kick * (side < 0 ? -1 : 1)));
    this.climb = math.max(this.climb, 0.07 * heavy * kick);
    this.climbSettle = SETTLE.light + (SETTLE.heavy - SETTLE.light) * heavy;
  }

  /**
   * Took a hit (1.13). `side` is where it came from across the view (-1 left to 1 right, 0 for
   * unknown): the weapon is knocked away from it and the muzzle dips. A big hit knocks harder.
   */
  hurt(side: number, big: boolean): void {
    this.sinceHurt = 0;
    this.checkAt = undefined;
    // A sharp shove played straight onto the weapon: through the springs alone a 40-damage hit
    // only moved it about 4 degrees, the same as firing.
    this.hitAt = os.clock();
    this.hitK = big ? 1 : 0.45;
    this.hitSide = side !== 0 ? side : math.random() < 0.5 ? -1 : 1;
    this.turn.kick(new Vector3(-0.6 * this.hitK, 0, 0));
  }

  /** A reload of `seconds` began (or was called off with undefined). */
  reload(seconds: number | undefined, share = 1): void {
    this.reloadShare = share;
    this.reloadAt = seconds !== undefined ? os.clock() : undefined;
    this.reloadLen = math.max(seconds ?? 1, 0.3);
    this.checkAt = undefined;
  }

  /** A different weapon was taken out: it comes up from below the view. */
  draw(): void {
    this.drawAt = os.clock();
    this.checkAt = undefined;
  }

  /** Something solid this close in front of the eye (studs), or undefined, as a share of `reach`. */
  wall(share: number | undefined, dt: number): void {
    this.walled += ((share !== undefined ? 1 - share : 0) - this.walled) * math.min(1, dt * 12);
  }

  step(cam: CFrame, input: RigInput): CFrame {
    const dt = math.clamp(input.dt, 1 / 240, 1 / 20);
    this.sinceFire += dt;
    this.sinceHurt += dt;
    this.climb = math.max(0, this.climb - (this.climb / this.climbSettle) * dt);
    // Sway: the weapon trails a little behind the turn of the camera.
    let lookYaw = 0;
    let lookPitch = 0;
    if (this.lastLook) {
      const [pitch, yaw] = this.lastLook.Rotation.ToObjectSpace(cam.Rotation).ToEulerAnglesYXZ();
      // Smoothed over a few frames: uneven frame times made the raw turn rate jump frame to frame.
      const k = math.min(1, dt * 20);
      this.yawRate += (math.clamp(yaw / dt, -8, 8) - this.yawRate) * k;
      this.pitchRate += (math.clamp(pitch / dt, -8, 8) - this.pitchRate) * k;
      lookYaw = this.yawRate;
      lookPitch = this.pitchRate;
    }
    this.lastLook = cam;

    // On the ground unless off it for a moment: the ground check can miss for a single frame
    // mid-stride, which counted as a tiny landing on every step and popped the weapon.
    this.airTime = input.grounded ? 0 : this.airTime + dt;
    const grounded = this.airTime < AIR_GRACE;
    const flat = new Vector3(input.velocity.X, 0, input.velocity.Z).Magnitude;
    const walking = grounded && !moveStatus.sliding ? math.clamp(flat / 16, 0, 1.4) : 0;
    // About one and a half bob cycles a second at full speed: slow enough to read as walking,
    // never a buzz.
    const hero = this.hero;
    this.phase += dt * (3 + flat * 0.28) * hero.rate;
    // Bob: a small figure-eight as the feet fall, eased (no sharp dip where the curve turns).
    const dipCurve = 0.5 - 0.5 * math.cos(this.phase * 2);
    let target = new Vector3(math.sin(this.phase) * 0.025, -dipCurve * 0.03, 0).mul(walking * hero.bob);
    let tilt = new Vector3(0, 0, math.sin(this.phase) * 0.012 * walking * hero.bob);
    target = target.add(new Vector3(-lookYaw * 0.012, -lookPitch * 0.012, 0));
    tilt = tilt.add(new Vector3(lookPitch * 0.01, lookYaw * 0.012, lookYaw * 0.02));
    // "Reduce motion" calms the gun in your hands too (launch audit).
    const still = calmUi() ? 0.25 : 1;
    target = target.mul(still);
    tilt = tilt.mul(still);
    if (moveStatus.thrusting) {
      // Jetting: lifted a little and buzzing.
      const t = os.clock();
      target = target.add(new Vector3(math.noise(t * 9, 1) * 0.02 * still, 0.06 + math.noise(t * 9, 2) * 0.02 * still, 0));
      tilt = tilt.add(new Vector3(-0.06, 0, math.noise(t * 7, 3) * 0.02 * still));
    }
    if (moveStatus.sliding) {
      // Sliding: tipped over to the side and pulled in a touch.
      target = target.add(new Vector3(-0.08, -0.05, 0.08));
      tilt = tilt.add(new Vector3(0, 0, 0.35));
    }
    // Landing: a dip that grows with how fast the animal came down.
    if (!input.grounded) this.fallSpeed = math.max(this.fallSpeed, -input.velocity.Y);
    if (!grounded) this.inAir = true;
    else if (!this.wasGrounded && this.inAir) {
      this.inAir = false;
      const hard = math.clamp(this.fallSpeed / 60, 0.15, 1) * hero.land * still;
      this.move.kick(new Vector3(0, -1.4 * hard, 0));
      this.turn.kick(new Vector3(-1.1 * hard, 0, 0));
    }
    if (grounded && input.grounded) this.fallSpeed = 0;
    this.wasGrounded = grounded;

    // On the run, and not shooting lately: the muzzle dips and the weapon rolls in a touch (1.16).
    // Any shot brings it straight back up.
    const running = grounded && !moveStatus.sliding && flat > 14 && this.sinceFire > 1.2 && this.reloadAt === undefined;
    this.lowered += ((running ? 1 : 0) - this.lowered) * math.min(1, dt * (running ? 4 : 18));
    target = target.add(new Vector3(-0.05, -0.07, 0.04).mul(this.lowered));
    tilt = tilt.add(new Vector3(-0.2, 0.12, 0.22).mul(this.lowered));

    // Up against a wall: pulled back and tipped up instead of poking through it (1.19).
    target = target.add(new Vector3(0, -0.06, 0.35).mul(this.walled));
    tilt = tilt.add(new Vector3(0.55, 0, 0.1).mul(this.walled));

    // Reloading in view (1.14): the weapon dips and rolls in toward the middle where the hands
    // work on it, gets a firm shove home near the end, and comes back up ready.
    if (this.reloadAt !== undefined) {
      const p = (os.clock() - this.reloadAt) / this.reloadLen;
      if (p >= 1) this.reloadAt = undefined;
      else {
        const on = (a: number, b: number) => math.clamp((p - a) / (b - a), 0, 1);
        const sm = (x: number) => x * x * (3 - 2 * x);
        const down = sm(on(0, 0.18)) * (1 - sm(on(0.82, 1))) * this.reloadShare;
        const shove = math.sin(on(0.62, 0.72) * math.pi) * this.reloadShare;
        target = target.add(new Vector3(-0.12 * down, -0.16 * down + 0.03 * shove, 0.05 * down - 0.05 * shove));
        tilt = tilt.add(new Vector3(-0.35 * down - 0.12 * shove, 0.22 * down, 0.55 * down));
      }
    }

    // Taking out a weapon (1.15) is played straight onto the result below, not through the
    // springs, which lagged it: it sank further before rising and was up only after 0.6 s.
    const drawn = math.clamp((os.clock() - this.drawAt) / SWAP_SECONDS, 0, 1);

    // Nothing happening for a while, standing still: a short look at the weapon now and then,
    // hands staying on it, in the hero's own manner (1.21). Any shot or hit ends it.
    const calm = this.sinceFire > CALM_SECONDS && this.sinceHurt > CALM_SECONDS && walking < 0.05 && grounded &&
      this.reloadAt === undefined && drawn >= 1 && weaponStatus.inspectAt === undefined && scopeStatus.raise < 0.05;
    if (!calm) this.checkAt = undefined;
    else if (this.checkAt === undefined) {
      this.nextCheck -= dt;
      if (this.nextCheck <= 0) {
        this.checkAt = os.clock();
        this.checkSide = math.random() < 0.5 ? -1 : 1;
        this.nextCheck = 7 + math.random() * 5;
      }
    }
    if (this.checkAt !== undefined) {
      const c = hero.check;
      const p = (os.clock() - this.checkAt) / c.seconds;
      if (p >= 1) this.checkAt = undefined;
      else {
        const e = math.sin(p * math.pi) ** 2;
        target = target.add(new Vector3(-0.06 * e, c.lift * e, 0));
        tilt = tilt.add(new Vector3(0.05 * e, c.turn * e, c.roll * this.checkSide * e));
      }
    }

    // A heavy shot holds the muzzle up and the weapon back for a moment before it settles.
    target = target.add(new Vector3(0, this.climb * 0.6, this.climb * 1.5));
    tilt = tilt.add(new Vector3(this.climb * 1.0, 0, 0));
    let at = this.move.step(target, dt);
    const r = this.turn.step(tilt, dt);
    let rot = new Vector3(r.X, r.Y, r.Z);
    // The switch: up from below, eased to rest exactly when the weapon can fire.
    if (drawn < 1) {
      const low = (1 - drawn) ** 3;
      at = at.add(new Vector3(0.05 * low, -0.45 * low, 0.1 * low));
      rot = rot.add(new Vector3(-0.7 * low, 0, -0.25 * low));
    }
    // A hit: knocked away from the side it came from and down, snapping out fast and easing back.
    const jt = (os.clock() - this.hitAt) / JOLT_SECONDS;
    if (jt < 1) {
      const e = this.hitK * math.min(1, jt * 8) * (1 - jt) ** 2;
      at = at.add(new Vector3(-this.hitSide * 0.1 * e, -0.12 * e, 0.08 * e));
      rot = rot.add(new Vector3(-0.22 * e, -this.hitSide * 0.1 * e, this.hitSide * 0.3 * e));
    }
    return new CFrame(at).mul(CFrame.fromEulerAnglesYXZ(rot.X, rot.Y, rot.Z));
  }
}

export class ViewModel {
  readonly rig: AnimalRig;
  private readonly model: Model;
  private readonly mesh: MeshPart;
  private readonly held: HeldProp;
  private readonly arms: { part: MeshPart; bone: Bone; rest: CFrame }[] = [];
  private readonly grips: { part: MeshPart; side: 'Left' | 'Right'; size: Vector3; middle: Vector3 }[] = [];
  private armsAdded = false;
  private readonly source: MeshPart;
  private readonly animal: AnimalId;
  private anchor?: Vector3;
  private look = new CFrame();

  constructor(source: MeshPart, animal: AnimalId) {
    const model = new Instance('Model');
    model.Name = 'ViewModel';
    const mesh = source.Clone();
    for (const d of mesh.GetDescendants())
      if (d.IsA('JointInstance') || d.IsA('WeldConstraint') || d.IsA('Light') || d.IsA('ParticleEmitter')) d.Destroy();
    mesh.Anchored = true;
    mesh.CanCollide = false;
    mesh.CanQuery = false;
    mesh.CanTouch = false;
    mesh.CastShadow = false;
    // The copy only carries the skeleton for the rig; just its forearm pieces are drawn.
    mesh.Transparency = 1;
    for (const d of mesh.GetDescendants()) if (d.IsA('SurfaceAppearance')) d.Parent = undefined;
    mesh.Parent = model;
    model.PrimaryPart = mesh;
    model.ScaleTo(model.GetScale() * SCALE);
    this.model = model;
    this.mesh = mesh;
    this.rig = new AnimalRig(animal, mesh, new CFrame(), 0);
    this.rig.viewmodel = true;
    this.held = new HeldProp(model, this.rig, Players.LocalPlayer);
    this.source = source;
    this.animal = animal;
    this.feel = new ViewFeel(animal);
    this.wallParams.FilterType = Enum.RaycastFilterType.Exclude;
    this.wallParams.RespectCanCollide = true;
  }

  /** Paints a first-person piece like the body, and keeps it so. */
  private wear(part: MeshPart): void {
    const paint = this.source.FindFirstChildOfClass('SurfaceAppearance');
    if (paint) paint.Clone().Parent = part;
    // In a colourway (cosmetics/patterns.ts) the body wears a picture instead: the arms follow it.
    const from = this.source as unknown as { TextureContent: Content };
    const to = part as unknown as { TextureContent: Content };
    const follow = () => {
      const worn = part.FindFirstChildOfClass('SurfaceAppearance');
      const now = this.source.FindFirstChildOfClass('SurfaceAppearance');
      to.TextureContent = from.TextureContent;
      if (from.TextureContent.SourceType !== Enum.ContentSourceType.None) worn?.Destroy();
      else if (!worn && now) now.Clone().Parent = part;
    };
    follow();
    const link = (this.source as Instance).GetPropertyChangedSignal('TextureContent' as never).Connect(follow);
    part.Destroying.Connect(() => link.Disconnect());
  }

  /** Real hands on screen, rather than a pair of forearm pieces. */
  private hands = false;

  /** Adds the forearm pieces once the server has loaded them. */
  private addArms(): void {
    const folder = ReplicatedStorage.FindFirstChild('Arms');
    if (!folder || folder.GetAttribute('Ready') !== true) return;
    this.armsAdded = true;
    const { mesh, model, animal } = this;
    const whole = folder.FindFirstChild(`Arms_${animal}`);
    if (whole && whole.IsA('MeshPart') && whole.MeshId !== '') {
      // Her own hands and sleeves, on the skeleton this copy already has: every finger moves.
      const size = mesh.Size;
      mesh.ApplyMesh(whole);
      mesh.Size = size;
      mesh.Transparency = 0;
      this.hands = true;
      // Hands with maps of their own keep them; the others are laid out like the body and follow its paint.
      const own = whole.FindFirstChildOfClass('SurfaceAppearance');
      if (own) {
        const paint = own.Clone();
        paint.Parent = mesh;
        // Fetched now, at the spawn, so the hands aren't plain white the first time they are seen.
        task.spawn(() => pcall(() => ContentProvider.PreloadAsync([paint])));
      } else this.wear(mesh);
      // The weapon again, at its size for real hands.
      this.anchor = undefined;
      this.held.set(undefined);
      this.setView();
      return;
    }
    // The animals' closed hands, once uploaded.
    const middle = GRIP_MIDDLE[animal];
    const closed = (['Right', 'Left'] as const).map((side) => ({ side, part: folder.FindFirstChild(`Grip_${animal}_${side}`) }));
    if (middle && closed.every((g) => g.part !== undefined && g.part.IsA('MeshPart') && g.part.MeshId !== '')) {
      for (const g of closed) {
        const part = (g.part as MeshPart).Clone();
        part.Anchored = true;
        part.CanCollide = false;
        part.CanQuery = false;
        part.CanTouch = false;
        part.CastShadow = false;
        this.wear(part);
        part.Parent = model;
        this.grips.push({ part, side: g.side, size: part.Size, middle: middle[g.side] });
      }
      this.anchor = undefined;
      this.held.set(undefined);
      this.setView();
      return;
    }
    for (const side of ['Left', 'Right']) {
      const template = folder?.FindFirstChild(`Arm_${animal}_${side}`);
      const bone = mesh.FindFirstChild(`${side}ForeArm`, true);
      if (!template || !template.IsA('MeshPart') || !bone || !bone.IsA('Bone')) continue;
      const part = template.Clone();
      // Cut from the whole body with its bounding box kept, so it lines up at the body's size.
      part.Size = mesh.Size;
      part.Anchored = true;
      part.CanCollide = false;
      part.CanQuery = false;
      part.CanTouch = false;
      part.CastShadow = false;
      this.wear(part);
      part.Parent = model;
      // The bone's resting frame in the body's own space (its CFrame chain up to the mesh).
      let rest = bone.CFrame;
      let up = bone.Parent;
      while (up && up.IsA('Bone')) {
        rest = up.CFrame.mul(rest);
        up = up.Parent;
      }
      this.arms.push({ part, bone, rest: rest.Inverse() });
    }
  }

  private view = VIEW.pistol;
  private readonly feel: ViewFeel;
  private readonly wallParams = new RaycastParams();

  /** A shot's kick in view (the rig's own recoil runs alongside, in `rig.fire`). */
  kick(kick: number): void {
    this.feel.fire(kick);
  }
  /** We were hit: the weapon jolts away from where it came from (`from` is a world direction toward the attacker). */
  hurt(from: Vector3 | undefined, big: boolean): void {
    const cam = Workspace.CurrentCamera;
    const side = from && cam && from.Magnitude > 1e-3 ? math.clamp(cam.CFrame.RightVector.Dot(from.Unit), -1, 1) : 0;
    this.feel.hurt(side, big);
  }
  /** A reload began (`seconds` long), or was called off (undefined). */
  reload(seconds: number | undefined): void {
    this.feel.reload(seconds, this.hands ? 0.25 : 1);
    this.reloadFrom = os.clock();
    this.reloadUntil = seconds !== undefined ? this.reloadFrom + math.max(seconds, 0.3) : undefined;
    // Real hands do the loading themselves: the bolt from the quiver, the flare from the bag.
    if (!this.hands) return;
    if (seconds !== undefined) this.rig.reload(seconds);
    else this.rig.stopReload();
  }
  /** The reload in hand: from when to when. */
  private reloadFrom = 0;
  private reloadUntil?: number;
  private weaponId?: WeaponId;
  setWeapon(id: WeaponId): void {
    if (this.weaponId !== undefined && id !== this.weaponId) {
      this.feel.draw();
      // The new weapon's own resting spot at once: easing over from the old one's made it appear
      // high and sink, a drop rather than a rise from below.
      this.anchor = undefined;
    }
    this.weaponId = id;
    this.setView();
  }

  private setView(): void {
    const id = this.weaponId;
    if (id === undefined) return;
    const views = this.hands ? HANDS_VIEW : this.grips.size() > 0 ? GRIP_VIEW : VIEW;
    this.view = holdOf(id)?.style === 'rifle' ? views.rifle : views.pistol;
    this.rig.propScale = this.view.scale;
    this.held.set(id);
  }

  step(input: RigInput, shown: boolean): void {
    const cam = Workspace.CurrentCamera;
    if (!shown || !cam) {
      this.model.Parent = undefined;
      this.anchor = undefined;
      return;
    }
    this.model.Parent = cam;
    if (!this.armsAdded) this.addArms();
    // Posed facing straight ahead, aiming level: the camera supplies the turn and the pitch.
    // Standing still, too: the walk cycle belongs to the body others see. The copy is drawn at a
    // third of the size, so its legs would step three times as fast and shake the weapon; the
    // view's own gentle bob (ViewFeel) shows the walking instead.
    this.rig.step({
      ...input,
      velocity: Vector3.zero,
      aimYaw: 0,
      rootYaw: 0,
      aimPitch: 0,
      groundY: undefined,
      groundAt: undefined,
    });
    const weapon = this.rig.weapon;
    if (!weapon) {
      this.model.Parent = undefined;
      return;
    }
    // Keep the weapon's resting spot fixed in view, following it only slowly so quick moves
    // (recoil, reload, the switch) still show. The arms reach back from it to the hidden body.
    this.anchor = this.anchor ? this.anchor.Lerp(weapon.Position, math.min(1, input.dt * 3)) : weapon.Position;
    const reach = this.rig.armReach;
    // How near a wall is in front of the weapon (1.19), as a share of the weapon's reach.
    const reachOut = reach * 2.6;
    const character = Players.LocalPlayer.Character;
    this.wallParams.FilterDescendantsInstances = character ? [character, this.model] : [this.model];
    const wall = Workspace.Raycast(cam.CFrame.Position, cam.CFrame.LookVector.mul(reachOut), this.wallParams);
    this.feel.wall(wall ? wall.Distance / reachOut : undefined, input.dt);
    const feel = this.feel.step(cam.CFrame, input);
    const sway = new CFrame().Lerp(this.rig.body.Rotation, 0.25);
    const shake = new CFrame(feel.Position.mul(reach)).mul(feel.Rotation);
    // Scoping (the railgun): the gun comes up to the middle of the view and in toward the eye,
    // levelled, before the lens covers it; hidden once the lens is up.
    const up = scopeStatus.raise;
    const began = weaponStatus.inspectAt;
    if (began !== undefined && (up > 0.05 || moveStatus.thrusting || moveStatus.sliding)) stopInspect();
    const want = weaponStatus.inspectAt !== undefined ? lookOver(math.clamp((os.clock() - weaponStatus.inspectAt) / INSPECT_SECONDS, 0, 1)) : new CFrame();
    // Eased, so one cut short still comes back smoothly.
    this.look = this.look.Lerp(want, math.min(1, input.dt * 18));
    const look = new CFrame(this.look.Position.mul(reach)).mul(this.look.Rotation);
    const at = this.view.at.Lerp(SCOPE_AT, up);
    this.model.Parent = scopeStatus.lens > 0.6 ? undefined : cam;
    this.mesh.CFrame = cam.CFrame.mul(new CFrame(at.mul(reach))).mul(look).mul(new CFrame().Lerp(shake, 1 - up * 0.7)).mul(new CFrame().Lerp(sway, 1 - up)).mul(new CFrame(this.anchor.mul(-1)));
    this.held.spin = weaponStatus.spin;
    this.held.step(this.mesh.CFrame);
    // Closed hands ride on the weapon itself. Reloading, the left one goes down for more and comes back.
    const held = this.held.where();
    const points = this.held.points;
    if (held && points) {
      const unit = reach * this.rig.propScale * GRIP_SIZE;
      const away = this.reloadUntil !== undefined ? math.sin(math.clamp((os.clock() - this.reloadFrom) / (this.reloadUntil - this.reloadFrom), 0, 1) * math.pi) : 0;
      for (const { part, side, size, middle } of this.grips) {
        part.Size = size.mul(unit);
        // The left cups the right round a pistol, and comes up snug under a long gun.
        const on = side === 'Right' ? points.grip : this.view === GRIP_VIEW.pistol ? points.grip.add(new Vector3(0.3, -0.24, 0.1).mul(unit)) : points.support.add(new Vector3(0, 0.14 * unit, 0));
        const shift = side === 'Left' ? new Vector3(0.5, -1.6, -0.6).mul(unit * away) : Vector3.zero;
        part.CFrame = held.mul(new CFrame(on.add(shift).add(middle.mul(unit))));
      }
    }
    // Each forearm piece turns with its bone, about the body's frame.
    // Dropped below the weapon (in view): the Corn Popper hides its wings off the bottom edge.
    const drop = cam.CFrame.UpVector.mul(-this.view.wingDrop * reach);
    // Loading by hand, the hand with the bolt or the flare comes up to where it can be seen.
    for (const { part, bone, rest } of this.arms) part.CFrame = bone.TransformedWorldCFrame.mul(rest).add(drop.mul(1 - (bone.Name === 'RightForeArm' ? this.rig.handOff : this.rig.leftOff)));
  }

  destroy(): void {
    this.held.destroy();
    this.model.Destroy();
  }
}
