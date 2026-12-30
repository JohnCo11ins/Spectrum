import { CollectionService, Lighting, Players, RunService, Workspace } from '@rbxts/services';
import { perf } from './perf';
import { fxScale, flashScale } from './fxbudget';
import { counted, track } from './fxstats';
import { GRAVITY } from 'shared/movement';
import { WIRE_TAG } from 'shared/ballistics';
import { WEAPONS, WEAPON_ART, WEAPON_HOLD, holdOf, type WeaponId } from 'shared/weapons';
import { everyone } from 'shared/roster';

/**
 * Weapon effects, in the farmyard style of the guns: the Egg Launcher goes off with a soft
 * flour-white poof and a couple of loose feathers; the Corn Popper pops with a butter-yellow
 * starburst, a wisp of steam and spent kernel husks flicked out of the side. Shots land as a
 * yolk splat (shell shards, a yolk puddle left on the ground) or a little burst of popcorn and dust.
 *
 * Particles use the game's own painted textures (TEX), and the impact emitters are pooled: a
 * handful of holders moved to each hit rather than built per shot. Every effect asks `detail()`
 * how much of it is worth drawing (weapon effects plan 1.01, 1.02): the device's effects budget,
 * less far away, and nothing off screen.
 */

export const TEX = {
  // The game's own painted set (object overhaul 11, art/fx/fxtex.py), replacing Roblox's stock
  // particles: soft lit puffs, a warm flash, a broken-up shockwave, a twinkle, and embers drawn as
  // tiny flashes. The plain square stays for chips, straw bits and confetti.
  smoke: 'rbxassetid://95699298649893',
  core: 'rbxassetid://105545767452699',
  ring: 'rbxassetid://140302127564419',
  sparks: 'rbxassetid://105545767452699',
  glint: 'rbxassetid://107452601866554',
  streak: 'rbxassetid://110516867133009', // painted rain streak (11.02)
  /** A torn, folded chip: confetti, eggshell, straw, splinters, leaves (overhaul 13). */
  chip: 'rbxassetid://71220460372446',
  feather: 'rbxassetid://126720404699177',
  dust: 'rbxassetid://89840777116820',
  drop: 'rbxassetid://137352966072611',
  flake: 'rbxassetid://76595681946452',
};

export const CREAM = Color3.fromRGB(255, 249, 232);
export const YOLK = Color3.fromRGB(255, 186, 28);
export const BUTTER = Color3.fromRGB(255, 214, 90);
const HUSK = Color3.fromRGB(214, 150, 52);

const player = Players.LocalPlayer;

/** Flash colours for the guns that use the plain starburst. */
const FLASH: Partial<Record<WeaponId, Color3>> = {
  Thresher: Color3.fromRGB(255, 190, 80),
  PeaRailgun: Color3.fromRGB(70, 255, 110),
  TurnipSeeker: Color3.fromRGB(230, 150, 255),
  PumpkinLobber: Color3.fromRGB(255, 150, 50),
  BigThump: Color3.fromRGB(235, 245, 255),
  ChiliSizzler: Color3.fromRGB(255, 90, 40),
  SunflowerPip: Color3.fromRGB(255, 220, 60),
  BeeZapper: Color3.fromRGB(255, 235, 80),
  PatchCan: Color3.fromRGB(150, 210, 255),
  Haybaler: Color3.fromRGB(255, 215, 120),
  StarCrossbow: Color3.fromRGB(255, 232, 160),
  DawnFlare: Color3.fromRGB(255, 224, 170),
};

export interface Spec {
  texture: string;
  color: ColorSequence | Color3;
  size: NumberSequence | number;
  transparency?: NumberSequence | number;
  lifetime: [number, number];
  speed?: [number, number];
  spread?: number;
  drag?: number;
  accel?: Vector3;
  rot?: [number, number];
  spin?: [number, number];
  light?: number;
  locked?: boolean;
  zoff?: number;
  direction?: Enum.NormalId;
  /** How each particle faces: FLAT lies across its path (rings on the ground), STREAK along it. */
  orient?: Enum.ParticleOrientation;
  /** Stretch along the particle's height (with STREAK: along its path); 0 is round. */
  squash?: NumberSequence | number;
  /** Smoke and dust that drift with the game's wind (needs some drag). */
  wind?: boolean;
  /** When a burst tints this emitter, it starts in the tint and cools to this colour. */
  fadeTo?: Color3;
}

/** Particles that lie flat across their path: with a tiny push along a surface's normal, flat on it. */
export const FLAT = Enum.ParticleOrientation.VelocityPerpendicular;
/** Particles stretched along their path, so sparks and blobs read as fast streaks (plan 2.03). */
export const STREAK = Enum.ParticleOrientation.VelocityParallel;
export const kp = (t: number, v: number) => new NumberSequenceKeypoint(t, v);

export function emitter(parent: Instance, spec: Spec, scale = 1): ParticleEmitter {
  const e = new Instance('ParticleEmitter');
  e.Texture = spec.texture;
  e.Color = typeIs(spec.color, 'Color3') ? new ColorSequence(spec.color) : spec.color;
  const size = typeIs(spec.size, 'number') ? new NumberSequence(spec.size) : spec.size;
  e.Size = new NumberSequence(
    size.Keypoints.map((k) => new NumberSequenceKeypoint(k.Time, k.Value * scale, k.Envelope * scale)),
  );
  const tr = spec.transparency ?? new NumberSequence(0, 1);
  e.Transparency = typeIs(tr, 'number') ? new NumberSequence(tr) : tr;
  e.Lifetime = new NumberRange(spec.lifetime[0], spec.lifetime[1]);
  const sp = spec.speed ?? [0, 0];
  e.Speed = new NumberRange(sp[0] * scale, sp[1] * scale);
  const spread = spec.spread ?? 0;
  e.SpreadAngle = new Vector2(spread, spread);
  e.Drag = spec.drag ?? 0;
  e.Acceleration = (spec.accel ?? Vector3.zero).mul(scale);
  const rot = spec.rot ?? [0, 360];
  e.Rotation = new NumberRange(rot[0], rot[1]);
  const spin = spec.spin ?? [0, 0];
  e.RotSpeed = new NumberRange(spin[0], spin[1]);
  e.LightEmission = spec.light ?? 0;
  e.LockedToPart = spec.locked ?? false;
  e.ZOffset = spec.zoff ?? 0;
  e.EmissionDirection = spec.direction ?? Enum.NormalId.Top;
  if (spec.orient) e.Orientation = spec.orient;
  if (spec.squash !== undefined) e.Squash = typeIs(spec.squash, 'number') ? new NumberSequence(spec.squash) : spec.squash;
  if (spec.wind) e.WindAffectsDrag = true;
  e.Rate = 0;
  e.Parent = parent;
  return e;
}

/**
 * How much of an effect at `at` is worth drawing, 0 to 1 (weapon effects plan 1.01, 1.02): the
 * device's effects budget, less with distance, and nothing off screen. `size` is the effect's
 * reach in studs, so a big blast just past the edge of the screen still counts (its debris flies
 * into view) and one close by always does.
 */
export function detail(at: Vector3, size = 2): number {
  const scale = fxScale();
  const cam = Workspace.CurrentCamera;
  if (!cam) return scale;
  const d = at.sub(cam.CFrame.Position).Magnitude;
  if (d < size * 2 + 12) return scale;
  const near = 90 + size * 4;
  const far = 650 + size * 20;
  if (d > far) return 0;
  const [p] = cam.WorldToViewportPoint(at);
  if (p.Z <= 0) return 0; // behind the camera
  const vp = cam.ViewportSize;
  const margin = (size * 1.5 * vp.Y) / (2 * math.tan(math.rad(cam.FieldOfView) / 2) * p.Z);
  if (p.X < -margin || p.X > vp.X + margin || p.Y < -margin || p.Y > vp.Y + margin) return 0;
  return scale * math.clamp(1 - (d - near) / (far - near), 0.3, 1);
}

/** How many of `n` particles to emit at detail `k`: flashes and rings (1 or 2) always go off whole. */
export function share(n: number, k: number): number {
  return counted(n <= 2 ? n : math.max(1, math.floor(n * k + 0.5)));
}

/** A raycast filter that skips every animal and the camera, rebuilt twice a second. */
let skipAt = -1;
let skipParams = new RaycastParams();
export function fxParams(): RaycastParams {
  if (os.clock() - skipAt < 0.5) return skipParams;
  skipAt = os.clock();
  skipParams = new RaycastParams();
  skipParams.FilterType = Enum.RaycastFilterType.Exclude;
  const skip: Instance[] = [];
  for (const p of everyone()) if (p.Character) skip.push(p.Character);
  const cam = Workspace.CurrentCamera;
  if (cam) skip.push(cam);
  // No scorch hanging in the air on a fence's wire.
  for (const w of CollectionService.GetTagged(WIRE_TAG)) skip.push(w);
  skipParams.FilterDescendantsInstances = skip;
  return skipParams;
}

// ---------------------------------------------------------------- lights

/**
 * Flash lights fade on the render step (weapon effects plan 1.08). A light switched off after a
 * fixed 0.035 s could miss a whole frame on a 30 fps phone and never show; a fade over a few
 * frames always shows, and looks softer.
 */
interface Glow {
  light: PointLight;
  peak: number;
  life: number;
  t: number;
  muzzle: boolean;
  /** Skips the first step, so the frame it was lit shows it at full brightness. */
  fresh: boolean;
}

const glows: Glow[] = [];

function glow(light: PointLight, full: number, life: number, muzzle: boolean): void {
  const peak = full * flashScale();
  let g = glows.find((x) => x.light === light);
  if (!g) {
    g = { light, peak, life, t: 0, muzzle, fresh: true };
    glows.push(g);
  }
  g.peak = peak;
  g.life = life;
  g.t = 0;
  g.fresh = true;
  light.Brightness = peak;
  light.Enabled = true;
}

function muzzleLights(): number {
  let n = 0;
  for (const g of glows) if (g.muzzle) n++;
  return n;
}

RunService.RenderStepped.Connect((dt) => {
  for (let i = glows.size() - 1; i >= 0; i--) {
    const g = glows[i];
    if (g.fresh) {
      g.fresh = false;
      continue;
    }
    g.t += dt;
    const k = g.t / g.life;
    if (k >= 1 || !g.light.Parent) {
      g.light.Enabled = false;
      glows.remove(i);
    } else g.light.Brightness = g.peak * (1 - k) * (1 - k);
  }
});

/** Reused lights for blasts (weapon effects plan 1.04), rather than a new one built for each. */
const blastLights: PointLight[] = [];
let nextBlastLight = 0;
const BLAST_LIGHTS = 6;

export function blastLight(at: Vector3, color: Color3, range: number, peak: number, life: number): void {
  let light: PointLight;
  if (blastLights.size() < BLAST_LIGHTS) {
    const holder = new Instance('Attachment');
    holder.Name = 'BlastLight';
    holder.Parent = Workspace.Terrain;
    light = new Instance('PointLight');
    light.Shadows = false;
    light.Enabled = false;
    light.Parent = holder;
    blastLights.push(light);
  } else light = blastLights[nextBlastLight++ % BLAST_LIGHTS];
  (light.Parent as Attachment).WorldPosition = at;
  light.Color = color;
  light.Range = math.min(range, 60);
  glow(light, peak, life, false);
}

track('lights', () => glows.size());

/** A size from `a` to `b` that differs a little each time (plan 4.02: no two flashes alike). */
const vary = (a: number, b: number) => new NumberSequence([new NumberSequenceKeypoint(0, a, a * 0.18), new NumberSequenceKeypoint(1, b, b * 0.18)]);

export const fade = (a: number, b = 1) => new NumberSequence([new NumberSequenceKeypoint(0, a), new NumberSequenceKeypoint(1, b)]);
export const grow = (a: number, b: number) => new NumberSequence([new NumberSequenceKeypoint(0, a), new NumberSequenceKeypoint(1, b)]);

// ---------------------------------------------------------------- muzzle flashes

interface Muzzle {
  part: BasePart;
  at: Attachment;
  bursts: [ParticleEmitter, number][];
  light: PointLight;
  /** The Chili Sizzler's flash for each shot of a burst, growing a step each time (plan 3.28). */
  steps?: ParticleEmitter[];
  step: number;
  /** When it last fired. */
  last: number;
  /** The Thresher's barrel glow and the steam off it when it stops (plan 3.07, 3.08). */
  hot?: ParticleEmitter;
  steam?: ParticleEmitter;
  heat: number;
  shade: number;
  steamed: boolean;
  /** The railgun's glow gathering for the next shot (plan 3.11). */
  charge?: ParticleEmitter;
  /** The railgun scope's twinkle while its holder is scoped in (plan 3.12). */
  glint?: ParticleEmitter;
  /** Chaff and straw thrown out of the side, instead of corn husks (plan 3.10). */
  /** How bright its flash was last drawn, and each emitter at full (see soften). */
  see?: number;
  full?: Map<ParticleEmitter, NumberSequence>;
  chaff?: ParticleEmitter;
}

const muzzles = new Map<BasePart, Muzzle>();

/** The weapon model this shooter is drawn holding: in first person our own is the camera's copy. */
export function weaponPart(shooter: Player | undefined): BasePart | undefined {
  if (!shooter) return undefined;
  if (shooter === player) {
    const vm = Workspace.CurrentCamera?.FindFirstChild('ViewModel');
    const p = vm?.FindFirstChild('HeldWeapon');
    if (p && p.IsA('BasePart')) return p;
  }
  const p = shooter.Character?.FindFirstChild('HeldWeapon');
  return p && p.IsA('BasePart') ? p : undefined;
}

function buildMuzzle(part: BasePart, id: WeaponId): Muzzle {
  const hold = holdOf(id);
  const [mx, my, mz] = hold?.muzzle ?? [0, 0, 0.5];
  const at = new Instance('Attachment');
  at.Name = 'Muzzle';
  // Points in WEAPON_HOLD are fractions of the model's length, measured from its centre.
  const L = part.Size.Z;
  at.Position = new Vector3(mx * L, my * L, mz * L);
  // Emitters fire along the attachment's up axis: turn it to point down the barrel (+Z).
  at.Orientation = new Vector3(90, 0, 0);
  at.Parent = part;
  const s = L / 2.5; // effects sized to the gun, so the small first-person copy gets small ones
  const bursts: [ParticleEmitter, number][] = [];
  let steps: ParticleEmitter[] | undefined;
  let hot: ParticleEmitter | undefined;
  let steam: ParticleEmitter | undefined;
  let charge: ParticleEmitter | undefined;
  let chaff: ParticleEmitter | undefined;
  const light = new Instance('PointLight');
  light.Shadows = false;
  light.Enabled = false;
  light.Parent = at;
  if (id === 'EggLauncher') {
    light.Color = Color3.fromRGB(255, 230, 180);
    light.Range = 10 * s;
    // A soft flour-white poof that rolls forward and hangs for a moment.
    bursts.push([emitter(at, { texture: TEX.smoke, color: CREAM, size: grow(0.5, 2.4), transparency: fade(0.25),
      lifetime: [0.45, 0.8], speed: [5, 10], spread: 22, drag: 6, accel: new Vector3(0, 1.5, 0), spin: [-40, 40], wind: true }, s), 6]);
    // The pop itself: a warm white core, gone in a blink.
    bursts.push([emitter(at, { texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 250, 225), Color3.fromRGB(255, 196, 90)), size: vary(2, 0.4),
      transparency: fade(0.1), lifetime: [0.07, 0.1], light: 1, locked: true, zoff: 0.5 }, s), 1]);
    // A couple of feathers knocked loose, fluttering down.
    bursts.push([emitter(at, { texture: TEX.feather, color: Color3.fromRGB(255, 255, 250), size: 0.3,
      transparency: fade(0, 0.6), lifetime: [0.9, 1.4], speed: [5, 9], spread: 55, drag: 3.5,
      accel: new Vector3(0, -6, 0), spin: [-260, 260] }, s), 2]);
  } else if (id !== 'CornPopper') {
    // The other guns: a starburst in the weapon's own colour and a little smoke.
    const c = FLASH[id] ?? BUTTER;
    light.Color = c;
    light.Range = 8 * s;
    // Each gun's own flash (plan 4.01): a starburst for most, none for the watering can (its
    // spray is the flash), sparks only where something hot comes out.
    if (id !== 'PatchCan')
      bursts.push([emitter(at, { texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 252, 235), c),
        size: vary(id === 'Haybaler' ? 0.8 : 1.2, 0.4), transparency: fade(0, 1), lifetime: [0.06, 0.09], light: 1, locked: true, zoff: 0.3 }, s), 1]);
    if (id !== 'PatchCan' && id !== 'Haybaler' && id !== 'SunflowerPip' && id !== 'Thresher')
      bursts.push([emitter(at, { texture: TEX.sparks, color: c, size: 0.22, transparency: fade(0, 1),
        lifetime: [0.08, 0.16], speed: [14, 26], spread: 22, light: 1, orient: STREAK, squash: 1.6 }, s), 2]);
    if (id !== 'PatchCan')
      bursts.push([emitter(at, { texture: TEX.smoke, color: Color3.fromRGB(240, 236, 228), size: grow(0.3, 1.2),
        transparency: fade(0.6), lifetime: [0.4, 0.7], speed: [1, 3], spread: 30, drag: 2,
        accel: new Vector3(0, 3, 0), spin: [-30, 30], wind: true }, s), 1]);
    if (id === 'Thresher')
      // Three hot prongs flaring out of the barrels.
      bursts.push([emitter(at, { texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 245, 210), c), size: 0.5,
        transparency: fade(0, 1), lifetime: [0.04, 0.06], speed: [22, 30], spread: 32, light: 1, orient: STREAK, squash: 3.2, zoff: 0.3 }, s), 3]);
    else if (id === 'PeaRailgun')
      // A white-hot lance of green fire jabbing forward out of the barrel as the bolt leaves.
      bursts.push([emitter(at, { texture: TEX.core, color: new ColorSequence(Color3.fromRGB(240, 255, 235), Color3.fromRGB(55, 255, 95)),
        size: grow(0.9, 0.3), transparency: fade(0, 1), lifetime: [0.05, 0.08], speed: [34, 44], spread: 3, light: 1, orient: STREAK, squash: 3.5, zoff: 0.3 }, s), 2]);
    else if (id === 'ChiliSizzler')
      // A tongue of flame licking forward.
      bursts.push([emitter(at, { texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 225, 130), Color3.fromRGB(255, 70, 20)),
        size: grow(0.7, 0.2), transparency: fade(0.05, 1), lifetime: [0.1, 0.16], speed: [9, 15], spread: 8, light: 1, orient: STREAK, squash: 1.4 }, s), 3]);
    else if (id === 'BeeZapper')
      // A crackle of yellow glints round the barrel.
      bursts.push([emitter(at, { texture: TEX.glint, color: Color3.fromRGB(255, 240, 120), size: vary(0.8, 0), transparency: fade(0, 1),
        lifetime: [0.08, 0.12], speed: [4, 8], spread: 60, light: 1, spin: [-300, 300] }, s), 3]);
    if (id === 'ChiliSizzler') {
      // Three flashes, each a size up, so a burst's rhythm reads (plan 3.28).
      bursts.shift()?.[0].Destroy();
      steps = [1, 1.3, 1.65].map((g) =>
        emitter(at, { texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 240, 170), c), size: grow(1.2 * g, 0.4 * g),
          transparency: fade(0, 1), lifetime: [0.06, 0.09], light: 1, locked: true, zoff: 0.3 }, s),
      );
    } else if (id === 'PeaRailgun') {
      // A green glow that gathers in the barrel while the next pea goes in, brightest just as
      // it's ready to fire again (plan 3.11).
      const def = WEAPONS[id];
      const cycle = math.max(0.3, (def.magazine === 1 ? def.fireInterval + def.reloadSeconds : def.fireInterval) - 0.1);
      charge = emitter(at, { texture: TEX.core, color: new ColorSequence(Color3.fromRGB(90, 200, 60), Color3.fromRGB(200, 255, 160)),
        size: new NumberSequence([kp(0, 0.05), kp(0.8, 0.7), kp(0.94, 1.2), kp(1, 0.3)]),
        transparency: new NumberSequence([kp(0, 1), kp(0.5, 0.75), kp(0.92, 0.1), kp(1, 1)]),
        lifetime: [cycle, cycle], light: 1, locked: true, zoff: 0.2 }, s);
    } else if (id === 'Thresher') {
      // A glow at the barrels that climbs from dull red to hot orange as it spins and fires,
      // and steam when it stops after a long burst (plan 3.07, 3.08).
      hot = emitter(at, { texture: TEX.core, color: Color3.fromRGB(120, 30, 20), size: grow(0.8, 0.35), transparency: fade(0.7, 1),
        lifetime: [0.12, 0.18], light: 1, locked: true, zoff: 0.15 }, s);
      steam = emitter(at, { texture: TEX.smoke, color: Color3.fromRGB(236, 236, 236), size: grow(0.3, 1.7), transparency: fade(0.5),
        lifetime: [0.8, 1.3], speed: [1, 3], spread: 25, drag: 2, accel: new Vector3(0, 4, 0), spin: [-40, 40], wind: true }, s);
    } else if (id === 'SunflowerPip') {
      // A ring of petals blown off the barrel.
      bursts.push([emitter(at, { texture: TEX.chip, color: new ColorSequence(Color3.fromRGB(255, 226, 60), Color3.fromRGB(245, 180, 30)),
        size: 0.22, transparency: fade(0, 0.4), lifetime: [0.3, 0.45], speed: [8, 12], spread: 80, drag: 8, spin: [-300, 300] }, s), 5]);
    } else if (id === 'PatchCan') {
      // A fine spray and a few drops off the spout (plan 3.36).
      bursts.push([emitter(at, { texture: TEX.smoke, color: Color3.fromRGB(215, 236, 255), size: grow(0.2, 1.1), transparency: fade(0.45),
        lifetime: [0.25, 0.4], speed: [10, 16], spread: 14, drag: 5, accel: new Vector3(0, -6, 0) }, s), 1]);
      bursts.push([emitter(at, { texture: TEX.drop, color: Color3.fromRGB(200, 230, 255), size: 0.14, transparency: fade(0.1, 0.5),
        lifetime: [0.3, 0.5], speed: [14, 22], spread: 10, accel: new Vector3(0, -GRAVITY * 0.5, 0), orient: STREAK, squash: 1 }, s), 2]);
    } else if (id === 'Haybaler') {
      // A puff of hay dust and loose stalks blown out with the pellets (plan 3.38).
      bursts.push([emitter(at, { texture: TEX.smoke, color: Color3.fromRGB(236, 205, 120), size: grow(0.4, 1.8), transparency: fade(0.45),
        lifetime: [0.5, 0.8], speed: [4, 8], spread: 30, drag: 4, spin: [-40, 40], wind: true }, s), 2]);
      bursts.push([emitter(at, { texture: TEX.chip, color: new ColorSequence(Color3.fromRGB(240, 212, 125), Color3.fromRGB(205, 165, 80)),
        size: 0.2, transparency: fade(0, 0.3), lifetime: [0.5, 0.8], speed: [10, 18], spread: 25, accel: new Vector3(0, -GRAVITY * 0.5, 0),
        spin: [-400, 400], squash: 1.2 }, s), 4]);
    }
    if (id === 'Thresher' || id === 'Haybaler') {
      const eject = new Instance('Attachment');
      eject.Name = 'Eject';
      eject.Position = new Vector3(-0.1 * L, 0.04 * L, -0.05 * L);
      eject.Orientation = new Vector3(0, 0, 70);
      eject.Parent = part;
      // Chaff and straw shreds out of the Thresher (plan 3.10); bits of baling twine out of the Haybaler (4.04).
      chaff =
        id === 'Thresher'
          ? emitter(eject, { texture: TEX.chip, color: new ColorSequence(Color3.fromRGB(228, 198, 122), Color3.fromRGB(170, 135, 75)),
              size: 0.16, transparency: fade(0, 0.3), lifetime: [0.5, 0.8], speed: [7, 11], spread: 30, drag: 1.5,
              accel: new Vector3(0, -GRAVITY * 0.35, 0), spin: [-500, 500] }, s)
          : emitter(eject, { texture: TEX.chip, color: new ColorSequence(Color3.fromRGB(205, 130, 70), Color3.fromRGB(160, 95, 50)),
              size: 0.14, transparency: fade(0, 0.3), lifetime: [0.6, 0.9], speed: [6, 9], spread: 25, drag: 1.5,
              accel: new Vector3(0, -GRAVITY * 0.35, 0), spin: [-400, 400], squash: 2 }, s);
    } else if (id === 'SunflowerPip') {
      // Split seed husks flicked out of the side (4.04).
      const eject = new Instance('Attachment');
      eject.Name = 'Eject';
      eject.Position = new Vector3(-0.1 * L, 0.04 * L, -0.05 * L);
      eject.Orientation = new Vector3(0, 0, 70);
      eject.Parent = part;
    }
  } else {
    light.Color = Color3.fromRGB(255, 205, 110);
    light.Range = 8 * s;
    // A butter-yellow starburst, a different turn every shot.
    bursts.push([emitter(at, { texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 250, 220), BUTTER),
      size: vary(1.3, 0.5), transparency: fade(0, 1), lifetime: [0.06, 0.08], light: 1, locked: true, zoff: 0.3 }, s), 1]);
    // A bright four-point glint on top, like a kernel bursting open.
    bursts.push([emitter(at, { texture: TEX.glint, color: Color3.fromRGB(255, 252, 230), size: vary(1, 0.2),
      transparency: fade(0, 1), lifetime: [0.05, 0.07], light: 1, locked: true, zoff: 0.35 }, s), 1]);
    bursts.push([emitter(at, { texture: TEX.sparks, color: BUTTER, size: 0.25, transparency: fade(0, 1),
      lifetime: [0.08, 0.16], speed: [18, 30], spread: 18, light: 1, orient: STREAK, squash: 1.6 }, s), 2]);
    // A thin wisp of steam off the hot barrel.
    bursts.push([emitter(at, { texture: TEX.smoke, color: Color3.fromRGB(245, 240, 230), size: grow(0.3, 1.4),
      transparency: fade(0.5), lifetime: [0.5, 0.8], speed: [1, 3], spread: 30, drag: 2,
      accel: new Vector3(0, 3, 0), spin: [-30, 30], wind: true }, s), 1]);
    // Spent husks flicked out to the right side and tumbling down.
    const eject = new Instance('Attachment');
    eject.Name = 'Eject';
    eject.Position = new Vector3(-0.08 * L, 0.04 * L, 0.05 * L);
    eject.Orientation = new Vector3(0, 0, 70); // up axis tipped to the holder's right
    eject.Parent = part;
  }
  // Smoke curling off the barrel once it stops after sustained fire (plan 4.03); the Thresher's is steam.
  if (!steam && id !== 'PatchCan')
    steam = emitter(at, { texture: TEX.smoke, color: new ColorSequence(Color3.fromRGB(225, 220, 212), Color3.fromRGB(190, 186, 180)),
      size: grow(0.25, 1.4), transparency: fade(0.55), lifetime: [0.9, 1.4], speed: [0.5, 2], spread: 25, drag: 2,
      accel: new Vector3(0, 3.5, 0), spin: [-50, 50], wind: true }, s);
  // Our own gun in first person: its flash kept small, so it never covers the crosshair (plan 4.05).
  if (part.Parent?.Name === 'ViewModel') {
    const shrink = (e: ParticleEmitter) => {
      if (e.Texture !== TEX.core && e.Texture !== TEX.glint && e.Texture !== TEX.ring) return;
      e.Size = new NumberSequence(e.Size.Keypoints.map((k) => new NumberSequenceKeypoint(k.Time, k.Value * 0.6, k.Envelope * 0.6)));
    };
    for (const [e] of bursts) shrink(e);
    for (const e of steps ?? []) shrink(e);
    light.Range *= 0.7;
  }
  const m: Muzzle = { part, at, bursts, light, steps, step: 0, last: 0, hot, steam, heat: 0, shade: -1, steamed: true, charge, chaff };
  muzzles.set(part, m);
  part.Destroying.Connect(() => muzzles.delete(part));
  return m;
}

/** Where a shot leaves this shooter's barrel, if their weapon is on screen. */
export function muzzlePoint(shooter: Player | undefined, id: WeaponId): Vector3 | undefined {
  const part = weaponPart(shooter);
  if (!part) return undefined;
  const m = muzzles.get(part) ?? buildMuzzle(part, id);
  return m.at.WorldPosition;
}

/** The flash at the barrel when this shooter fires. */
/** "Reduce flashes" dims the bright shapes at the muzzle, not only the light they throw (launch audit). */
function soften(m: Muzzle): void {
  const see = flashScale();
  if (m.see === see) return;
  m.see = see;
  const all = m.bursts.map(([e]) => e);
  for (const e of m.steps ?? []) all.push(e);
  for (const e of all) {
    if (e.LightEmission < 0.5) continue;
    m.full ??= new Map();
    const full = m.full.get(e) ?? e.Transparency;
    m.full.set(e, full);
    e.Transparency = new NumberSequence(full.Keypoints.map((q) => new NumberSequenceKeypoint(q.Time, 1 - (1 - q.Value) * see, q.Envelope * see)));
  }
}

export function muzzleFlash(shooter: Player | undefined, id: WeaponId): void {
  const part = weaponPart(shooter);
  if (!part) return;
  const m = muzzles.get(part) ?? buildMuzzle(part, id);
  const own = shooter === player;
  const at = m.at.WorldPosition;
  // Our own flash always shows; others' are trimmed with distance and skipped off screen.
  const k = own ? fxScale() : detail(at, 1.5);
  const now = os.clock();
  m.step = now - m.last < 0.35 ? math.min(m.step + 1, 3) : 1;
  m.last = now;
  if (m.steam) {
    m.heat = math.min(1, m.heat + (m.hot ? 0.035 : 0.05));
    m.steamed = false;
  }
  if (k <= 0) return;
  soften(m);
  for (const [e, n] of m.bursts) e.Emit(share(n, k));
  m.steps?.[m.step - 1].Emit(1);
  if (m.charge) {
    m.charge.Clear();
    m.charge.Emit(1);
  }
  // A spent husk flicked out of the Corn Popper, or chaff out of the Thresher, if it's near enough to see.
  const eject = part.FindFirstChild('Eject');
  const cam = Workspace.CurrentCamera;
  const d = cam ? at.sub(cam.CFrame.Position).Magnitude : 0;
  // The Haybaler has twine chaff and drops a hay wad too (the wad was never reached before).
  if (m.chaff && d < 60) m.chaff.Emit(share(2, k));
  if (m.chaff && id !== 'Haybaler') {
    // The chaff is all this weapon throws out.
  } else if (id === 'Haybaler') {
    // A spent hay wad, out of its eject port if it has one, else off its side (combat audit 8.04).
    if (d < 60) {
      const from = eject && eject.IsA('Attachment') ? eject.WorldPosition : part.Position;
      const side = part.CFrame.RightVector.mul(5 + math.random() * 2).add(new Vector3(0, 5, 0));
      debris('stalk', from, side, 25);
    }
  } else if (eject && eject.IsA('Attachment') && d < 60) {
    if (id === 'SunflowerPip') {
      const out = eject.WorldCFrame.UpVector.mul(6 + math.random() * 3).add(new Vector3(0, 4, 0));
      debris('seed', eject.WorldPosition, out);
    } else husk(eject.WorldCFrame);
  } else if (d < 60 && id === 'PeaRailgun') {
    // No eject port: an empty pea pod drops from the weapon's side (combat audit 8.04).
    const side = part.CFrame.RightVector.mul(5 + math.random() * 2).add(new Vector3(0, 5, 0));
    debris('pea', part.Position, side, 25);
  }
  // A light only for the nearest few shooters: dozens of lights in a big fight cost frames.
  const cap = math.max(2, math.floor(perf().lights / 4));
  if (own || (d < 150 && muzzleLights() < cap))
    glow(m.light, id === 'EggLauncher' || id === 'BigThump' ? 3 : id === 'PatchCan' ? 0.5 : 2.2,
      id === 'EggLauncher' ? 0.11 : 0.065, true);
}

/** The last shot of a magazine: a little puff of smoke out of the barrel (plan 4.06). */
export function emptyPuff(shooter: Player | undefined, id: WeaponId): void {
  const part = weaponPart(shooter);
  if (!part) return;
  const m = muzzles.get(part) ?? buildMuzzle(part, id);
  m.steam?.Emit(share(3, fxScale()));
}

/** How far our own spin-up weapon has wound up, for its barrel glow (weapons.ts sets it). */
let ownSpin = 0;

/** Our Thresher is `spin` (0 to 1) wound up: its barrels glow as it winds (plan 3.07). */
export function spinGlow(spin: number, id: WeaponId): void {
  ownSpin = spin;
  if (spin <= 0) return;
  const part = weaponPart(player);
  if (part && !muzzles.has(part)) buildMuzzle(part, id);
}

const HOT_FROM = Color3.fromRGB(120, 30, 20);
const HOT_TO = Color3.fromRGB(255, 175, 70);

RunService.RenderStepped.Connect((dt) => {
  const mine = ownSpin > 0 ? weaponPart(player) : undefined;
  muzzles.forEach((m, part) => {
    if (!m.steam || (m.heat <= 0 && m.steamed && !m.hot)) return;
    m.heat = math.max(0, m.heat - dt * 0.3);
    // The longer it fires, the hotter the barrels glow; winding up warms them a little.
    const level = math.max(m.heat, part === mine ? ownSpin * 0.45 : 0);
    if (!m.hot) {
      // Other guns: no glow, only the smoke below.
    } else if (level < 0.04) {
      if (m.hot.Rate !== 0) m.hot.Rate = 0;
    } else {
      m.hot.Rate = 10 + 30 * level;
      const q = math.floor(level * 10) / 10;
      if (q !== m.shade) {
        m.shade = q;
        m.hot.Color = new ColorSequence(HOT_FROM.Lerp(HOT_TO, q));
        m.hot.Transparency = fade(0.75 - 0.5 * q, 1);
      }
    }
    // Let go after a long burst: the barrels steam, more the hotter they got.
    if (!m.steamed && m.heat > 0.3 && os.clock() - m.last > 0.25 + (m.hot ? 0 : 0.1)) {
      m.steamed = true;
      m.steam?.Emit(share(math.floor(2 + m.heat * 5), fxScale()));
    }
  });
});

/**
 * A green twinkle on the scope of anyone scoped in with the railgun (the server sets their
 * character's Scoped attribute), so the animal it's aimed at gets fair warning (plan 3.12).
 */
let glintCheck = 0;
RunService.Heartbeat.Connect(() => {
  const now = os.clock();
  if (now - glintCheck < 0.25) return;
  glintCheck = now;
  for (const p of Players.GetPlayers()) {
    if (p === player) continue;
    const on = p.Character?.GetAttribute('Scoped') === true;
    const part = weaponPart(p);
    if (!part) continue;
    let m = muzzles.get(part);
    if (!m && !on) continue;
    m = m ?? buildMuzzle(part, 'PeaRailgun');
    if (on && !m.glint) {
      const at = new Instance('Attachment');
      at.Name = 'Glint';
      at.Position = m.at.Position.mul(0.45).add(new Vector3(0, 0.06 * part.Size.Z, 0));
      at.Parent = part;
      m.glint = emitter(at, { texture: TEX.glint, color: Color3.fromRGB(200, 255, 160),
        size: new NumberSequence([kp(0, 0), kp(0.45, 2.4), kp(1, 0)]), transparency: new NumberSequence(0.05),
        lifetime: [0.35, 0.35], light: 1, locked: true, zoff: 1, spin: [80, 120] });
    }
    if (m.glint) m.glint.Rate = on ? 2.2 : 0;
  }
});

// ---------------------------------------------------------------- debris

/**
 * Small solid bits that fly, bounce, lie a moment and fade: spent kernel husks, peas dropped by
 * the railgun (plan 3.14), popped popcorn (3.05), split sunflower husks (3.31), the milk churn's
 * lid (3.26) and straw stalks stuck in the ground (3.39). One shared pool of parts, restyled as
 * each is handed out, capped by the device's budget.
 */
export type DebrisKind = 'husk' | 'pea' | 'popcorn' | 'seed' | 'lid' | 'stalk';

interface DebrisLook {
  size: Vector3;
  color: Color3;
  material: Enum.Material;
  mesh: Enum.MeshType;
  /** Share of speed kept on a bounce. */
  bounce: number;
  /** Seconds it lies before fading. */
  rest: number;
  /** Share of gravity. */
  fall: number;
}

const DEBRIS: Record<DebrisKind, DebrisLook> = {
  husk: { size: new Vector3(0.22, 0.1, 0.18), color: HUSK, material: Enum.Material.SmoothPlastic, mesh: Enum.MeshType.Sphere, bounce: 0.3, rest: 3, fall: 0.6 },
  pea: { size: new Vector3(0.36, 0.36, 0.36), color: Color3.fromRGB(120, 205, 70), material: Enum.Material.SmoothPlastic, mesh: Enum.MeshType.Sphere, bounce: 0.45, rest: 1.6, fall: 0.8 },
  popcorn: { size: new Vector3(0.42, 0.34, 0.4), color: Color3.fromRGB(255, 248, 225), material: Enum.Material.SmoothPlastic, mesh: Enum.MeshType.Sphere, bounce: 0.35, rest: 4, fall: 0.7 },
  seed: { size: new Vector3(0.16, 0.06, 0.3), color: Color3.fromRGB(70, 55, 40), material: Enum.Material.SmoothPlastic, mesh: Enum.MeshType.Sphere, bounce: 0.35, rest: 2, fall: 0.7 },
  lid: { size: new Vector3(1.9, 0.28, 1.9), color: Color3.fromRGB(176, 186, 196), material: Enum.Material.Metal, mesh: Enum.MeshType.Sphere, bounce: 0.3, rest: 4, fall: 0.8 },
  stalk: { size: new Vector3(0.07, 0.07, 0.9), color: Color3.fromRGB(226, 190, 100), material: Enum.Material.SmoothPlastic, mesh: Enum.MeshType.Brick, bounce: 0.2, rest: 1.4, fall: 0.6 },
};

interface Debris {
  part: Part;
  mesh: SpecialMesh;
  look: DebrisLook;
  vel: Vector3;
  spin: Vector3;
  rest: number; // seconds lying on the ground so far, or -1 while flying
}

const bits: Debris[] = [];
let nextBit = 0;

function bitPart(): [Part, SpecialMesh] {
  const p = new Instance('Part');
  p.Name = 'Debris';
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  const mesh = new Instance('SpecialMesh');
  mesh.Parent = p;
  return [p, mesh];
}

/** A bit of `kind` to hand out: a spare one, or the oldest once the budget is used up. */
function takeBit(kind: DebrisKind): Debris {
  let h: Debris;
  const cap = math.floor(perf().husks * 1.5);
  if (bits.size() < cap) {
    const [part, mesh] = bitPart();
    h = { part, mesh, look: DEBRIS[kind], vel: Vector3.zero, spin: Vector3.zero, rest: -1 };
    bits.push(h);
  } else {
    h = bits[nextBit % bits.size()];
    nextBit++;
  }
  const look = DEBRIS[kind];
  h.look = look;
  h.part.Size = look.size;
  h.part.Color = look.color;
  h.part.Material = look.material;
  h.part.Reflectance = kind === 'lid' ? 0.2 : 0;
  h.mesh.MeshType = look.mesh;
  h.part.Transparency = 0;
  return h;
}

/** Whether a bit at `at` is near enough, and on screen, to be worth throwing. */
function bitWorth(at: Vector3): boolean {
  const cam = Workspace.CurrentCamera;
  return cam !== undefined && at.sub(cam.CFrame.Position).Magnitude < 90 && detail(at, 2) > 0;
}

/** Throw a bit of `kind` from `at` at `vel`: it tumbles, bounces, lies a moment and fades. */
export function debris(kind: DebrisKind, at: Vector3, vel: Vector3, spin = 30): void {
  if (!bitWorth(at)) return;
  const h = takeBit(kind);
  h.vel = vel;
  h.spin = new Vector3(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5).mul(spin);
  h.rest = -1;
  h.part.CFrame = new CFrame(at).mul(CFrame.Angles(math.random() * 6, math.random() * 6, math.random() * 6));
  h.part.Parent = Workspace;
}

/** Leave a bit of `kind` lying (or stuck) at `cf` at once: straw stalks poking out of the ground. */
export function lay(kind: DebrisKind, cf: CFrame): void {
  if (!bitWorth(cf.Position)) return;
  const h = takeBit(kind);
  h.rest = 0;
  h.part.CFrame = cf;
  h.part.Parent = Workspace;
}

/** Throw a husk out of the ejector: out to the holder's right and up a bit, with some scatter. */
function husk(from: CFrame): void {
  const out = from.UpVector.mul(7 + math.random() * 4)
    .add(new Vector3(0, 4 + math.random() * 3, 0))
    .add(new Vector3(math.random() - 0.5, 0, math.random() - 0.5).mul(3));
  debris('husk', from.Position, out);
}

RunService.RenderStepped.Connect((dt) => {
  if (bits.size() === 0) return;
  for (const h of bits) {
    if (!h.part.Parent) continue;
    if (h.rest >= 0) {
      h.rest += dt;
      const r = h.look.rest;
      if (h.rest > r) h.part.Transparency = math.min(1, h.rest - r);
      if (h.rest > r + 1) h.part.Parent = undefined;
      continue;
    }
    const params = fxParams();
    h.vel = h.vel.add(new Vector3(0, -GRAVITY * h.look.fall * dt, 0));
    const from = h.part.Position;
    const step = h.vel.mul(dt);
    const hit = Workspace.Raycast(from, step, params);
    if (hit) {
      const lift = h.look.size.Y * 0.5;
      if (h.vel.Y < -6 && h.vel.Magnitude > 8) {
        // A bounce off the touch, losing most of its speed, then it settles.
        h.vel = h.vel.sub(hit.Normal.mul(2 * h.vel.Dot(hit.Normal))).mul(h.look.bounce);
        h.part.Position = hit.Position.add(hit.Normal.mul(lift + 0.02));
      } else {
        // Lie flat on the surface at a random turn.
        const flat = CFrame.lookAt(hit.Position, hit.Position.add(hit.Normal)).mul(CFrame.Angles(-math.pi / 2, 0, 0));
        h.part.CFrame = flat.mul(new CFrame(0, lift, 0)).mul(CFrame.Angles(0, math.random() * math.pi * 2, 0));
        h.rest = 0;
      }
      continue;
    }
    h.part.CFrame = new CFrame(from.add(step)).mul(h.part.CFrame.Rotation).mul(
      CFrame.Angles(h.spin.X * dt, h.spin.Y * dt, h.spin.Z * dt),
    );
    // Give up on one that falls out of the world.
    if (from.Y < -500) h.part.Parent = undefined;
  }
});

track('bits', () => {
  let n = 0;
  for (const h of bits) if (h.part.Parent) n++;
  return n;
});

// ---------------------------------------------------------------- impacts

interface Burst {
  at: Attachment;
  emit: (scale: number, color?: Color3, k?: number) => void;
}

/**
 * A few holders for one kind of impact, reused round-robin. `size` may follow the device tier
 * (weapon effects plan 1.09): a strong computer keeps more bursts going at once in a big fight.
 */
export class Pool {
  private readonly items: Burst[] = [];
  private next = 0;
  constructor(
    private readonly make: (at: Attachment) => Burst['emit'],
    private readonly size: number | (() => number),
  ) {}
  /** `k` is how much of it to draw (see `detail`); nothing at 0. */
  fire(where: CFrame, scale: number, color?: Color3, k = 1): void {
    if (k <= 0) return;
    const cap = math.max(1, typeIs(this.size, 'number') ? this.size : this.size());
    if (this.items.size() < cap) {
      const at = new Instance('Attachment');
      at.Parent = Workspace.Terrain;
      this.items.push({ at, emit: this.make(at) });
    }
    const b = this.items[this.next % math.min(cap, this.items.size())];
    this.next++;
    b.at.WorldCFrame = where;
    b.emit(scale, color, k);
  }
}

/** Builds a set of emitters once and returns how to fire them at a scale. */
export function kit(at: Attachment, specs: [Spec, number][], tinted?: number[]): Burst['emit'] {
  const built = specs.map(([spec, n]) => [emitter(at, spec), n, spec] as const);
  let lastScale = 1;
  return (scale, color, k = 1) => {
    // Sizes and speeds are only rebuilt when the scale changes (most hits reuse the last one).
    const rescale = scale !== lastScale;
    lastScale = scale;
    built.forEach(([e, n, spec], i) => {
      if (rescale) {
        e.Size = new NumberSequence(
          (typeIs(spec.size, 'number') ? new NumberSequence(spec.size) : spec.size).Keypoints.map(
            (p) => new NumberSequenceKeypoint(p.Time, p.Value * scale, p.Envelope * scale),
          ),
        );
        const sp = spec.speed ?? [0, 0];
        e.Speed = new NumberRange(sp[0] * scale, sp[1] * scale);
      }
      if (color && tinted?.includes(i)) e.Color = spec.fadeTo ? new ColorSequence(color, spec.fadeTo) : new ColorSequence(color);
      e.Emit(share(n, k));
    });
  };
}

/** A shockwave ring lying flat on the surface (its holder's up axis) and racing outward (plan 2.01). */
export const flatRing = (color: Color3, to: number, life = 0.38): Spec => ({
  texture: TEX.ring, color, size: grow(2, to), transparency: new NumberSequence([kp(0, 0.1), kp(0.55, 0.5), kp(1, 1)]),
  lifetime: [life, life], speed: [0.05, 0.05], orient: FLAT, light: 0.3,
});

/**
 * A billowing puff (plan 2.02, until painted flipbooks are uploaded): it swells fast then slows,
 * turning as it goes, and blasts stack two of them turning opposite ways, so the cloud seems to
 * roll rather than just grow. `fadeTo` is the colour it cools to.
 */
export const billow = (from: Color3, fadeTo: Color3, big: number, spin: [number, number], life: [number, number], light = 0): Spec => ({
  texture: TEX.smoke, color: new ColorSequence(from, fadeTo), fadeTo,
  size: new NumberSequence([kp(0, big * 0.25), kp(0.25, big * 0.75), kp(1, big)]),
  transparency: new NumberSequence([kp(0, 0.15), kp(0.5, 0.4), kp(1, 1)]),
  lifetime: life, speed: [3, 8], spread: 80, drag: 3, accel: new Vector3(0, 2.5, 0), spin, light, wind: true,
});

/** Blobs (yolk, pumpkin) stretched along their path as they fly, rounding off as they slow (plan 2.03). */
export const blobSquash = new NumberSequence([kp(0, 0.9), kp(1, 0.1)]);

export const SMOKE_GREY = Color3.fromRGB(205, 198, 186);

const eggPool = new Pool(
  (at) =>
    kit(at, [
      // Yolk-gold flash at the heart of it.
      [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 245, 200), YOLK), size: grow(5, 13),
        transparency: fade(0, 1), lifetime: [0.18, 0.22], light: 0.8, zoff: 1 }, 2],
      // A soft ring of air facing the camera, and a ring of egg white racing out along the ground.
      [{ texture: TEX.ring, color: CREAM, size: grow(2, 16), transparency: fade(0.55, 1), lifetime: [0.25, 0.25], light: 0.3 }, 1],
      [flatRing(CREAM, 26), 1],
      // Shell shards: bright white chips that tumble and fall.
      [{ texture: TEX.chip, color: Color3.fromRGB(255, 253, 245), size: new NumberSequence([new NumberSequenceKeypoint(0, 0.5, 0.2), new NumberSequenceKeypoint(1, 0.3, 0.1)]), transparency: fade(0, 0.2),
        lifetime: [0.6, 1.0], speed: [22, 45], spread: 75, accel: new Vector3(0, -GRAVITY * 0.55, 0),
        spin: [-400, 400] }, 22],
      // Yolk blobs, heavier and slower, stretched as they fly.
      [{ texture: TEX.smoke, color: new ColorSequence(Color3.fromRGB(255, 205, 40), Color3.fromRGB(240, 150, 10)), size: grow(1.6, 0.7),
        transparency: new NumberSequence(0), lifetime: [0.45, 0.75], speed: [12, 26], spread: 70,
        accel: new Vector3(0, -GRAVITY * 0.55, 0), orient: STREAK, squash: blobSquash }, 18],
      // A cloud of cream dust that rolls and lingers, two layers turning opposite ways.
      [billow(Color3.fromRGB(252, 244, 222), SMOKE_GREY, 10, [20, 50], [0.7, 1.1]), 6],
      [billow(Color3.fromRGB(250, 238, 210), SMOKE_GREY, 8, [-50, -20], [0.6, 0.95]), 5],
    ]),
  () => perf().bursts,
);

export const popPool = new Pool(
  (at) =>
    kit(
      at,
      [
        // Popped kernels: soft cream puffs flung off the surface.
        [{ texture: TEX.smoke, color: new ColorSequence(CREAM, Color3.fromRGB(255, 236, 170)), size: grow(0.8, 0.5),
          transparency: fade(0, 0.3), lifetime: [0.4, 0.7], speed: [10, 18], spread: 55,
          accel: new Vector3(0, -GRAVITY * 0.45, 0), spin: [-200, 200] }, 4],
        // A butter glint where it struck.
        [{ texture: TEX.glint, color: BUTTER, size: grow(1.1, 0), transparency: fade(0, 1), lifetime: [0.08, 0.12],
          light: 1, zoff: 0.5 }, 1],
        // Dust in the colour of whatever was hit.
        [{ texture: TEX.smoke, color: Color3.fromRGB(160, 140, 110), size: grow(0.5, 1.5), transparency: fade(0.7),
          lifetime: [0.4, 0.7], speed: [3, 6], spread: 40, drag: 3, spin: [-30, 30], wind: true }, 2],
        // The hit itself: a one-frame hot pop, sized with the round (plan 2.04).
        [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 252, 235), BUTTER), size: grow(1.4, 0.3),
          transparency: fade(0, 1), lifetime: [0.05, 0.07], light: 1, zoff: 0.6 }, 1],
      ],
      [2],
    ),
  () => perf().bursts * 2 + 4,
);

/** A blast seen from far away (plan 2.11): a flash, a ring and three big puffs that read across the map. */
const farPool = new Pool(
  (at) =>
    kit(
      at,
      [
        [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 245, 210), YOLK), size: grow(8, 16),
          transparency: fade(0, 1), lifetime: [0.2, 0.25], light: 0.8, zoff: 1 }, 1],
        [flatRing(CREAM, 26, 0.45), 1],
        [billow(Color3.fromRGB(250, 238, 210), SMOKE_GREY, 14, [20, 40], [0.9, 1.3]), 3],
      ],
      [0, 2],
    ),
  4,
);

const WOOD = new Set<Enum.Material>([Enum.Material.Wood, Enum.Material.WoodPlanks]);
const METAL = new Set<Enum.Material>([
  Enum.Material.Metal,
  Enum.Material.CorrodedMetal,
  Enum.Material.DiamondPlate,
  Enum.Material.Foil,
]);
const GRASS = new Set<Enum.Material>([Enum.Material.Grass, Enum.Material.LeafyGrass]);
const SOIL = new Set<Enum.Material>([Enum.Material.Ground, Enum.Material.Mud]);
const STONE = new Set<Enum.Material>([
  Enum.Material.Rock, Enum.Material.Slate, Enum.Material.Cobblestone, Enum.Material.Brick, Enum.Material.Concrete,
  Enum.Material.Granite, Enum.Material.Basalt, Enum.Material.Pavement, Enum.Material.Limestone, Enum.Material.Sandstone,
  Enum.Material.Marble, Enum.Material.Asphalt, Enum.Material.Sand, Enum.Material.Salt, Enum.Material.Pebble,
]);
const SNOW = new Set<Enum.Material>([Enum.Material.Snow, Enum.Material.Glacier, Enum.Material.Ice]);

/** Extra bits that depend on what was hit: splinters, sparks, a splash, grass, mud, stone, snow, straw (plan 2.06). */
const splinterPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.chip, color: new ColorSequence(Color3.fromRGB(196, 150, 96), Color3.fromRGB(150, 100, 60)),
        size: new NumberSequence([new NumberSequenceKeypoint(0, 0.22, 0.08), new NumberSequenceKeypoint(1, 0.15, 0.05)]),
        transparency: fade(0, 0.2), lifetime: [0.5, 0.8], speed: [12, 22], spread: 50,
        accel: new Vector3(0, -GRAVITY * 0.5, 0), spin: [-600, 600] }, 5],
    ]),
  8,
);
export const sparkPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.sparks, color: new ColorSequence(Color3.fromRGB(255, 250, 220), Color3.fromRGB(255, 170, 60)),
        size: grow(0.35, 0.1), transparency: fade(0, 1), lifetime: [0.15, 0.35], speed: [25, 45], spread: 60,
        accel: new Vector3(0, -GRAVITY * 0.6, 0), light: 1, orient: STREAK, squash: new NumberSequence([kp(0, 2), kp(1, 0.5)]) }, 7],
    ]),
  8,
);
export const splashPool = new Pool(
  (at) =>
    kit(at, [
      // Droplets thrown up and falling back.
      [{ texture: TEX.smoke, color: Color3.fromRGB(225, 240, 255), size: grow(0.5, 0.25), transparency: fade(0.1, 0.6),
        lifetime: [0.5, 0.8], speed: [14, 24], spread: 25, accel: new Vector3(0, -GRAVITY * 0.6, 0), orient: STREAK, squash: 0.5 }, 10],
      // A ripple ring lying on the water.
      [{ ...flatRing(Color3.fromRGB(235, 245, 255), 6, 0.6), transparency: fade(0.3, 1) }, 1],
    ]),
  6,
);
const grassPool = new Pool(
  (at) =>
    kit(at, [
      // Torn blades and a couple of clods of earth.
      [{ texture: TEX.chip, color: new ColorSequence(Color3.fromRGB(120, 170, 75), Color3.fromRGB(85, 125, 55)), size: 0.24,
        transparency: fade(0, 0.3), lifetime: [0.5, 0.9], speed: [10, 18], spread: 45, drag: 1.5,
        accel: new Vector3(0, -GRAVITY * 0.4, 0), spin: [-500, 500] }, 5],
      [{ texture: TEX.chip, color: Color3.fromRGB(105, 80, 55), size: 0.3, transparency: fade(0, 0.2), lifetime: [0.4, 0.7],
        speed: [10, 16], spread: 40, accel: new Vector3(0, -GRAVITY * 0.6, 0), spin: [-300, 300] }, 3],
    ]),
  8,
);
const mudPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.smoke, color: new ColorSequence(Color3.fromRGB(105, 78, 55), Color3.fromRGB(75, 55, 38)), size: grow(0.6, 0.3),
        transparency: new NumberSequence(0), lifetime: [0.4, 0.7], speed: [10, 20], spread: 50,
        accel: new Vector3(0, -GRAVITY * 0.6, 0), orient: STREAK, squash: 0.6 }, 6],
    ]),
  8,
);
const stonePool = new Pool(
  (at) =>
    kit(
      at,
      [
        [{ texture: TEX.chip, color: Color3.fromRGB(150, 145, 135), size: 0.2, transparency: fade(0, 0.2), lifetime: [0.4, 0.7],
          speed: [14, 26], spread: 55, accel: new Vector3(0, -GRAVITY * 0.6, 0), spin: [-600, 600] }, 6],
        [{ texture: TEX.smoke, color: Color3.fromRGB(170, 165, 155), size: grow(0.6, 2), transparency: fade(0.6),
          lifetime: [0.5, 0.8], speed: [2, 5], spread: 50, drag: 3, spin: [-30, 30], wind: true }, 2],
      ],
      [0, 1],
    ),
  8,
);
const snowPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.smoke, color: Color3.fromRGB(245, 250, 255), size: grow(0.8, 2.5), transparency: fade(0.3),
        lifetime: [0.6, 1.0], speed: [4, 10], spread: 70, drag: 3, accel: new Vector3(0, -2, 0), spin: [-40, 40], wind: true }, 5],
      [{ texture: TEX.flake, color: Color3.fromRGB(255, 255, 255), size: 0.2, transparency: fade(0, 0.4), lifetime: [0.7, 1.2],
        speed: [6, 12], spread: 60, drag: 2, accel: new Vector3(0, -GRAVITY * 0.15, 0), spin: [-200, 200], wind: true }, 6],
    ]),
  6,
);
const strawPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.chip, color: new ColorSequence(Color3.fromRGB(240, 210, 125), Color3.fromRGB(214, 170, 80)), size: 0.3,
        transparency: fade(0, 0.3), lifetime: [0.8, 1.3], speed: [8, 16], spread: 70, drag: 2.5,
        accel: new Vector3(0, -8, 0), spin: [-300, 300], wind: true }, 7],
      [{ texture: TEX.smoke, color: Color3.fromRGB(236, 205, 120), size: grow(0.6, 2), transparency: fade(0.65),
        lifetime: [0.5, 0.8], speed: [2, 5], spread: 60, drag: 3, spin: [-30, 30], wind: true }, 2],
    ]),
  6,
);

/** What a hit on an animal throws off (plan 2.05): feathers, or tufts of hair in its colours, and a pop. */
const featherPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.feather, color: Color3.fromRGB(255, 253, 245), size: 0.35, transparency: fade(0, 0.5),
        lifetime: [0.9, 1.5], speed: [8, 16], spread: 80, drag: 4, accel: new Vector3(0, -5, 0), spin: [-260, 260], wind: true }, 6],
      [{ texture: TEX.smoke, color: Color3.fromRGB(255, 252, 240), size: grow(0.6, 1.8), transparency: fade(0.5),
        lifetime: [0.3, 0.5], speed: [2, 4], spread: 80, drag: 3 }, 2],
    ]),
  6,
);
const hairPool = new Pool(
  (at) =>
    kit(
      at,
      [
        [{ texture: TEX.chip, color: Color3.fromRGB(240, 170, 165), size: 0.18, transparency: fade(0, 0.3), lifetime: [0.5, 0.9],
          speed: [8, 14], spread: 70, drag: 3, accel: new Vector3(0, -10, 0), spin: [-400, 400] }, 5],
        [{ texture: TEX.smoke, color: Color3.fromRGB(240, 170, 165), size: grow(0.5, 1.6), transparency: fade(0.55),
          lifetime: [0.3, 0.5], speed: [2, 4], spread: 80, drag: 3 }, 2],
      ],
      [0, 1],
    ),
  8,
);
const clothPool = new Pool(
  (at) =>
    kit(
      at,
      [
        [{ texture: TEX.chip, color: Color3.fromRGB(240, 240, 240), size: 0.24, transparency: fade(0, 0.5), lifetime: [0.7, 1.1],
          speed: [8, 14], spread: 70, drag: 4, accel: new Vector3(0, -7, 0), spin: [-300, 300], wind: true }, 5],
        [{ texture: TEX.smoke, color: Color3.fromRGB(240, 240, 240), size: grow(0.4, 1.3), transparency: fade(0.65),
          lifetime: [0.3, 0.5], speed: [2, 4], spread: 80, drag: 3 }, 1],
      ],
      [0, 1],
    ),
  8,
);
const bodyFlashPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 252, 240), Color3.fromRGB(255, 205, 110)), size: grow(2, 0.4),
        transparency: fade(0, 1), lifetime: [0.06, 0.08], light: 1, zoff: 1 }, 1],
    ]),
  6,
);

/** Hay bales and straw props (tagged by the farm builder), which throw straw when hit. */
function isHay(inst: Instance): boolean {
  return CollectionService.HasTag(inst, 'Hay') || (inst.Parent !== undefined && CollectionService.HasTag(inst.Parent, 'Hay'));
}

/** The bits that suit the surface. `scale` is bigger for an egg than a kernel. */
export function surfaceBits(hit: RaycastResult, scale: number, k = 1): void {
  if (k <= 0) return;
  const at = hit.Position.add(hit.Normal.mul(0.1));
  const facing = CFrame.lookAt(at, at.add(hit.Normal)).mul(CFrame.Angles(-math.pi / 2, 0, 0));
  const m = hit.Material;
  if (m === Enum.Material.Water) splashPool.fire(facing, scale, undefined, k);
  else if (isHay(hit.Instance)) strawPool.fire(facing, scale, undefined, k);
  else if (WOOD.has(m)) splinterPool.fire(facing, scale, undefined, k);
  else if (METAL.has(m)) sparkPool.fire(facing, scale, undefined, k);
  else if (GRASS.has(m)) grassPool.fire(facing, scale, undefined, k);
  else if (SOIL.has(m)) mudPool.fire(facing, scale, undefined, k);
  else if (SNOW.has(m)) snowPool.fire(facing, scale, undefined, k);
  else if (STONE.has(m)) {
    const c = surfaceColor(hit);
    stonePool.fire(facing, scale, new Color3(math.min(1, c.R * 1.1), math.min(1, c.G * 1.1), math.min(1, c.B * 1.1)), k);
  }
}

/** The colour of the surface a shot hit, for its dust. */
export function surfaceColor(hit: RaycastResult): Color3 {
  const inst = hit.Instance;
  if (inst.IsA('Terrain')) {
    const ok = pcall(() => Workspace.Terrain.GetMaterialColor(hit.Material));
    return ok[0] ? (ok[1] as Color3) : Color3.fromRGB(140, 120, 90);
  }
  return inst.IsA('BasePart') ? inst.Color : Color3.fromRGB(140, 120, 90);
}

const SEARCH = [
  new Vector3(0, -1, 0),
  new Vector3(1, 0, 0),
  new Vector3(-1, 0, 0),
  new Vector3(0, 0, 1),
  new Vector3(0, 0, -1),
  new Vector3(0, 1, 0),
];

/** The nearest surface to a point (ground first, then walls), ignoring animals. */
export function surfaceNear(at: Vector3, reach: number): RaycastResult | undefined {
  const params = fxParams();
  let best: RaycastResult | undefined;
  for (const d of SEARCH) {
    const r = Workspace.Raycast(at.sub(d.mul(0.5)), d.mul(reach), params);
    if (r && (!best || r.Distance < best.Distance)) best = r;
    // Ground right underneath is as near as it gets: no need to look at the walls.
    if (best && best.Distance < 1) break;
  }
  return best;
}

// ---------------------------------------------------------------- marks

/**
 * Lasting marks (splats, scorches, kernel marks) are pooled discs faded on the render step
 * (weapon effects plan 1.07), rather than a new part, tween and Debris timer for every hit:
 * the Corn Popper alone used to build 22 parts a second.
 */
interface Mark {
  part: Part;
  t: number;
  /** Seconds before it starts to fade, and how long the fade takes. */
  hold: number;
  fadeFor: number;
  /** Its transparency before fading. */
  base: number;
  /** Counts against the device's budget (not yet sent off early). */
  counted: boolean;
}

const marks: Mark[] = [];
const spareMarks: Part[] = [];
let countedMarks = 0;

function markPart(): Part {
  const spare = spareMarks.pop();
  if (spare) return spare;
  const p = new Instance('Part');
  p.Name = 'Mark';
  p.Shape = Enum.PartType.Cylinder;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  return p;
}

RunService.RenderStepped.Connect((dt) => {
  for (let i = marks.size() - 1; i >= 0; i--) {
    const m = marks[i];
    m.t += dt;
    if (m.t <= m.hold) continue;
    const k = (m.t - m.hold) / m.fadeFor;
    if (k < 1) {
      m.part.Transparency = m.base + (1 - m.base) * k * k; // eases in, like the old Quad In tween
      continue;
    }
    m.part.Parent = undefined;
    if (spareMarks.size() < 64) spareMarks.push(m.part);
    else m.part.Destroy();
    if (m.counted) countedMarks--;
    marks.remove(i);
  }
});

track('marks', () => marks.size());

/** A flat mark lying on a surface that stays a while, then fades. */
export function stain(hit: RaycastResult, d: number, color: Color3, lift: number, off: Vector2, spin: number, hold: number, glossy: boolean): void {
  const flat = CFrame.lookAt(hit.Position, hit.Position.add(hit.Normal)).mul(CFrame.Angles(0, math.pi / 2, 0));
  const p = markPart();
  p.Material = glossy ? Enum.Material.Glass : Enum.Material.SmoothPlastic;
  p.Reflectance = glossy ? 0.15 : 0;
  p.Color = color;
  // Matt marks a little see-through, so a dark one on grass reads as a mark, not a hole
  // in the ground (playtest #51).
  p.Transparency = glossy ? 0 : 0.3;
  p.Size = new Vector3(0.05, d, d);
  p.CFrame = flat.mul(CFrame.Angles(spin, 0, 0)).mul(new CFrame(lift, off.X, off.Y));
  p.Parent = Workspace;
  marks.push({ part: p, t: 0, hold, fadeFor: 2, base: p.Transparency, counted: true });
  countedMarks++;
  // Keep the count to the device's budget in long fights (12.07): the oldest marks fade out first.
  const cap = perf().stains;
  for (const m of marks) {
    if (countedMarks <= cap) break;
    if (!m.counted) continue;
    m.counted = false;
    countedMarks--;
    // Fade out over 0.4 s from where it is now.
    m.base = m.t > m.hold ? m.part.Transparency : m.base;
    m.hold = m.t;
    m.fadeFor = 0.4;
  }
}

/**
 * Marks that would land on top of a recent one are skipped (weapon effects plan 1.07): a spray
 * of popcorn at one wall used to stack dozens of identical discs in the same spot.
 */
const recentMarks: [Vector3, number][] = [];
export function crowded(at: Vector3, gap: number): boolean {
  const now = os.clock();
  for (const [p, t] of recentMarks) if (now - t < 5 && p.sub(at).Magnitude < gap) return true;
  recentMarks.push([at, now]);
  if (recentMarks.size() > 24) recentMarks.shift();
  return false;
}

/** Whether a mark at `at` is near enough to the camera to be worth leaving. */
export function markable(at: Vector3): boolean {
  const cam = Workspace.CurrentCamera;
  return !cam || at.sub(cam.CFrame.Position).Magnitude < 220;
}

/**
 * A splat: one main disc and a few smaller ones scattered round its edge at random, so it reads
 * as a splash rather than a coin (plan 2.08, until painted splat pictures are uploaded).
 */
export function splat(hit: RaycastResult, d: number, color: Color3, lift: number, hold: number, glossy: boolean, bits = 3): void {
  const spin = math.random() * math.pi * 2;
  stain(hit, d, color, lift, Vector2.zero, spin, hold, glossy);
  const n = math.max(1, math.floor(bits * fxScale() + 0.5));
  for (let i = 1; i <= n; i++) {
    const a = math.random() * math.pi * 2;
    const r = d * (0.42 + math.random() * 0.3);
    stain(hit, d * (0.15 + math.random() * 0.22), color, lift + 0.004 * i, new Vector2(math.cos(a) * r, math.sin(a) * r), spin, hold, glossy);
  }
}

/** A yolk splat left on the ground or wall `hit`, where an egg burst. */
function yolkSplat(hit: RaycastResult): void {
  if (hit.Material === Enum.Material.Water) return;
  // Egg white in a lumpy spill, the yolk sitting off-centre on top.
  splat(hit, 4.2, Color3.fromRGB(250, 248, 240), 0.03, 12, true, 4);
  const a = math.random() * math.pi * 2;
  stain(hit, 1.6, YOLK, 0.07, new Vector2(math.cos(a) * 0.5, math.sin(a) * 0.5), 0, 12, true);
  // A gloss of runny yolk at its edge, and broken shell lying on top (plan 3.03).
  stain(hit, 0.9, Color3.fromRGB(255, 200, 60), 0.075, new Vector2(math.cos(a) * 1.1, math.sin(a) * 1.1), 0, 12, true);
  for (let i = 0; i < math.max(1, math.floor(4 * fxScale() + 0.5)); i++) {
    const b = math.random() * math.pi * 2;
    const r = 0.6 + math.random() * 1.4;
    stain(hit, 0.28 + math.random() * 0.2, Color3.fromRGB(255, 253, 246), 0.09 + i * 0.003, new Vector2(math.cos(b) * r, math.sin(b) * r), b, 12, false);
  }
}

/** Yolk running down a wall: a few drops slide off the splat, one after another (plan 3.02). */
let dripAt: Attachment | undefined;
let dripper: ParticleEmitter | undefined;
function drips(hit: RaycastResult, width: number): void {
  if (!dripAt || !dripper) {
    dripAt = new Instance('Attachment');
    dripAt.Name = 'Drips';
    dripAt.Parent = Workspace.Terrain;
    dripper = emitter(dripAt, { texture: TEX.drop, color: new ColorSequence(Color3.fromRGB(255, 205, 50), Color3.fromRGB(240, 160, 20)),
      size: grow(0.35, 0.25), transparency: new NumberSequence([kp(0, 0), kp(0.8, 0), kp(1, 1)]), lifetime: [1.2, 1.8],
      accel: new Vector3(0, -2.5, 0), orient: STREAK, squash: new NumberSequence([kp(0, 0), kp(1, 1.4)]), speed: [0.02, 0.05], zoff: 0.3 });
  }
  const e = dripper;
  const a = dripAt;
  // Down the wall from somewhere along the splat's lower edge.
  const across = hit.Normal.Cross(new Vector3(0, 1, 0)).Unit;
  for (const t of [0.15, 0.6, 1.2, 1.9]) {
    task.delay(t, () => {
      a.WorldPosition = hit.Position.add(hit.Normal.mul(0.12)).add(across.mul((math.random() - 0.5) * width)).add(new Vector3(0, -width * 0.3, 0));
      e.Emit(1);
    });
  }
}

/** How bright a blast's light should be here (plan 2.10): stronger at night, softer under a roof. */
export function lightFor(at: Vector3): number {
  const t = Lighting.ClockTime;
  const time = t < 6 || t > 18.5 ? 1.4 : t < 7.5 || t > 17 ? 1.15 : 0.85;
  const up = Workspace.Raycast(at.add(new Vector3(0, 1, 0)), new Vector3(0, 30, 0), fxParams());
  return time * (up && !up.Instance.IsA('Terrain') ? 0.6 : 1);
}

/** Past this a blast swaps to its far version (plan 2.11). */
const FAR = 220;

/** Whether `at` is far enough from the camera for the far version of a blast. */
export function farOff(at: Vector3): boolean {
  const cam = Workspace.CurrentCamera;
  return cam !== undefined && at.sub(cam.CFrame.Position).Magnitude > FAR;
}

/**
 * Where a blast's burst sits: at `at`, turned so its up axis is the nearest surface's normal, so
 * the shockwave lies on the ground or wall it went off against and debris flies off it.
 */
export function blastFrame(at: Vector3, near: RaycastResult | undefined): CFrame {
  if (!near || near.Distance > 4) return new CFrame(at);
  return CFrame.lookAt(at, at.add(near.Normal)).mul(CFrame.Angles(-math.pi / 2, 0, 0));
}

/** An egg bursting: flash, ring, shards, yolk, dust, and a puddle if it was near the ground. */
export function eggBurst(at: Vector3, radius: number): void {
  const k = detail(at, radius);
  const near = surfaceNear(at, 5);
  if (k > 0 && farOff(at)) farPool.fire(new CFrame(at), radius / 11, YOLK, k);
  else {
    eggPool.fire(blastFrame(at, near), radius / 11, undefined, k);
    if (near) surfaceBits(near, 2, k);
  }
  if (near && markable(at)) {
    yolkSplat(near);
    if (math.abs(near.Normal.Y) < 0.6 && k > 0) drips(near, 3);
  }
  if (k > 0) blastLight(at, Color3.fromRGB(255, 210, 120), radius * 2.2, 5 * lightFor(at), 0.4);
}

/** A popcorn round striking a surface. */
export function popHit(hit: RaycastResult): void {
  const at = hit.Position.add(hit.Normal.mul(0.1));
  const k = detail(at, 1);
  popPool.fire(CFrame.lookAt(at, at.add(hit.Normal)).mul(CFrame.Angles(-math.pi / 2, 0, 0)), 1, surfaceColor(hit), k);
  surfaceBits(hit, 1, k);
  // A buttery smudge, and a popped piece bounced off where it struck (plan 3.05), on anything but water.
  if (hit.Material !== Enum.Material.Water && markable(at) && !crowded(at, 0.45)) {
    stain(hit, 0.6, Color3.fromRGB(235, 190, 80), 0.02, Vector2.zero, math.random() * math.pi * 2, 6, false);
    const out = hit.Normal.mul(5 + math.random() * 4).add(new Vector3(math.random() - 0.5, 0.6, math.random() - 0.5).mul(5));
    debris('popcorn', at.add(hit.Normal.mul(0.3)), out, 20);
  }
}

const PIG_HAIR = Color3.fromRGB(240, 170, 165);
const COW_LIGHT = Color3.fromRGB(245, 243, 236);
const COW_DARK = Color3.fromRGB(45, 40, 38);
/** What flies off the people instead of feathers: scraps in their own clothes' colours. */
export const CLOTH: Record<string, [Color3, Color3]> = {
  Violet: [Color3.fromRGB(150, 92, 206), Color3.fromRGB(226, 176, 240)],
  Flint: [Color3.fromRGB(92, 66, 52), Color3.fromRGB(236, 110, 50)],
  Celeste: [Color3.fromRGB(246, 240, 226), Color3.fromRGB(250, 214, 120)],
};

/**
 * A shot striking an animal (plan 2.05): a hot pop, and feathers off a chicken or tufts of hair
 * off a pig or cow in its own colours. `popcorn` adds the Corn Popper's burst of popcorn.
 */
export function bodyHit(at: Vector3, animal?: unknown, popcorn = false): void {
  const k = detail(at, 1.5);
  if (k <= 0) return;
  const cam = Workspace.CurrentCamera;
  const toward = cam ? cam.CFrame.Position.sub(at).Unit : new Vector3(0, 1, 0);
  const cf = CFrame.lookAt(at, at.add(toward)).mul(CFrame.Angles(-math.pi / 2, 0, 0));
  bodyFlashPool.fire(cf, 1, undefined, k);
  if (animal === 'Pig') hairPool.fire(cf, 1, PIG_HAIR, k);
  else if (animal === 'Cow') {
    hairPool.fire(cf, 1, COW_LIGHT, k * 0.6);
    hairPool.fire(cf, 1, COW_DARK, k * 0.5);
  } else if (typeIs(animal, 'string') && CLOTH[animal]) {
    for (const c of CLOTH[animal]) clothPool.fire(cf, 1, c, k * 0.6);
  } else featherPool.fire(cf, 1, undefined, k);
  if (popcorn) popPool.fire(cf, 1.3, Color3.fromRGB(255, 220, 120), k);
}

/**
 * A blast for the other exploding weapons, in their own colours: a flash, rings, chunks of
 * whatever it was (pumpkin, turnip, milk churn) and a rolling cloud.
 */
const blastPool = new Pool(
  (at) =>
    kit(
      at,
      [
        [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 245, 210), YOLK), size: grow(5, 13),
          transparency: fade(0, 1), lifetime: [0.18, 0.22], light: 0.8, zoff: 1 }, 2],
        [{ texture: TEX.ring, color: CREAM, size: grow(2, 16), transparency: fade(0.55, 1), lifetime: [0.25, 0.25], light: 0.3 }, 1],
        [flatRing(CREAM, 26), 1],
        [{ texture: TEX.chip, color: Color3.fromRGB(255, 150, 50), size: new NumberSequence([new NumberSequenceKeypoint(0, 0.7, 0.3), new NumberSequenceKeypoint(1, 0.45, 0.15)]),
          transparency: fade(0, 0.2), lifetime: [0.6, 1.0], speed: [20, 42], spread: 75,
          accel: new Vector3(0, -GRAVITY * 0.55, 0), spin: [-400, 400] }, 20],
        [{ texture: TEX.smoke, color: Color3.fromRGB(255, 150, 50), size: grow(1.6, 0.7), transparency: new NumberSequence(0),
          lifetime: [0.45, 0.75], speed: [12, 26], spread: 70, accel: new Vector3(0, -GRAVITY * 0.55, 0),
          orient: STREAK, squash: blobSquash }, 12],
        // A warm billow in the blast's colour, cooling to grey, and a cooler one turning the other way.
        [billow(Color3.fromRGB(255, 200, 120), SMOKE_GREY, 9, [30, 70], [0.5, 0.8], 0.15), 5],
        [billow(Color3.fromRGB(238, 228, 208), SMOKE_GREY, 10, [-60, -25], [0.7, 1.1]), 6],
      ],
      [0, 3, 4, 5],
    ),
  () => perf().bursts,
);

/**
 * One of the other weapons going off: `color` tints the flash, chunks and blobs. `mark` is the
 * splat it leaves (pumpkin goo, a milk puddle, a turnip scorch) and whether it is glossy (plan 2.07).
 */
export function farmBlast(at: Vector3, radius: number, color: Color3, mark?: [Color3, boolean], own?: Pool): void {
  const k = detail(at, radius);
  const near = surfaceNear(at, 5);
  if (near && mark && markable(at) && near.Material !== Enum.Material.Water)
    splat(near, math.clamp(radius * 0.3, 2.5, 7.5), mark[0], 0.03, 12, mark[1], 4);
  if (k <= 0) return;
  if (farOff(at)) farPool.fire(new CFrame(at), radius / 11, color, k);
  else {
    (own ?? blastPool).fire(blastFrame(at, near), radius / 11, color, k);
    if (near) surfaceBits(near, 2, k);
  }
  blastLight(at, color, radius * 2.2, 5 * lightFor(at), 0.4);
}

/** A small round striking a surface: a puff tinted like the surface, and a mark if `mark` is given. */
export function smallHit(hit: RaycastResult, scale: number, mark?: Color3): void {
  const at = hit.Position.add(hit.Normal.mul(0.1));
  const k = detail(at, scale);
  popPool.fire(CFrame.lookAt(at, at.add(hit.Normal)).mul(CFrame.Angles(-math.pi / 2, 0, 0)), scale, surfaceColor(hit), k);
  surfaceBits(hit, scale, k);
  if (mark && hit.Material !== Enum.Material.Water && markable(at) && !crowded(at, 0.4 * scale)) {
    // Bigger rounds splash a little; small ones leave a neat mark.
    if (scale >= 1.2) splat(hit, 0.6 * scale, mark, 0.02, 5, false, 2);
    else stain(hit, 0.6 * scale, mark, 0.02, Vector2.zero, math.random() * math.pi * 2, 5, false);
  }
}

/** A dust puff in the colour of the ground, and the ring it kicks up. */
const dustPool = new Pool(
  (at) =>
    kit(
      at,
      [
        [{ texture: TEX.smoke, color: Color3.fromRGB(170, 150, 120), size: grow(0.8, 2.6), transparency: fade(0.45),
          lifetime: [0.5, 0.8], speed: [3, 7], spread: 70, drag: 3, spin: [-40, 40], wind: true }, 3],
        [{ ...flatRing(Color3.fromRGB(170, 150, 120), 7, 0.35), transparency: fade(0.5, 1), light: 0 }, 1],
      ],
      [0, 1],
    ),
  6,
);

/** A shot touching down and bouncing on (plan 3.21): a puff of dust and a scuff on the ground. */
export function scuff(hit: RaycastResult, scale = 1): void {
  const at = hit.Position.add(hit.Normal.mul(0.1));
  const k = detail(at, 2 * scale);
  const c = surfaceColor(hit);
  dustPool.fire(CFrame.lookAt(at, at.add(hit.Normal)).mul(CFrame.Angles(-math.pi / 2, 0, 0)), scale, c.Lerp(CREAM, 0.25), k);
  surfaceBits(hit, scale, k * 0.6);
  if (hit.Material !== Enum.Material.Water && markable(at) && !crowded(at, 1))
    stain(hit, 1.1 * scale, new Color3(c.R * 0.6, c.G * 0.55, c.B * 0.5), 0.02, Vector2.zero, math.random() * math.pi * 2, 5, false);
}

// ---------------------------------------------------------------- landing warnings

/**
 * A pulsing ring on the ground where a big lobbed shot (a pumpkin, a milk churn) is going to burst,
 * shown to the players standing inside it (plan 2.13). Each warning has its own holder, so it can
 * be cleared the moment the shot bursts.
 */
interface Warning {
  at: Attachment;
  ring: ParticleEmitter;
  glow: ParticleEmitter;
}
const warnings: Warning[] = [];
let nextWarning = 0;
const WARN = Color3.fromRGB(255, 95, 55);

/** Transparency that pulses about every third of a second over a life of `life` seconds. */
function pulse(life: number): NumberSequence {
  const n = math.clamp(math.floor(life / 0.33), 1, 8);
  const keys = [kp(0, 1)];
  for (let i = 0; i < n; i++) {
    keys.push(kp((i + 0.2) / n, 0.05));
    keys.push(kp((i + 0.7) / n, 0.45));
  }
  keys.push(kp(1, 1));
  return new NumberSequence(keys);
}

/** Show a warning of `radius` on the surface `hit` for `seconds`; returns how to take it away. */
export function warnLanding(hit: RaycastResult, radius: number, seconds: number): () => void {
  if (warnings.size() < 4) {
    const at = new Instance('Attachment');
    at.Name = 'LandingWarning';
    at.Parent = Workspace.Terrain;
    const ring = emitter(at, { texture: TEX.ring, color: WARN, size: 1, lifetime: [1, 1], speed: [0.02, 0.02], orient: FLAT, light: 0.9 });
    const glow = emitter(at, { texture: TEX.core, color: WARN, size: 1, lifetime: [1, 1], speed: [0.02, 0.02], orient: FLAT, light: 0.4 });
    warnings.push({ at, ring, glow });
  }
  const w = warnings[nextWarning++ % warnings.size()];
  const life = math.clamp(seconds, 0.3, 4);
  w.ring.Clear();
  w.glow.Clear();
  w.at.WorldCFrame = CFrame.lookAt(hit.Position.add(hit.Normal.mul(0.9)), hit.Position.add(hit.Normal.mul(2))).mul(CFrame.Angles(-math.pi / 2, 0, 0));
  w.ring.Size = new NumberSequence(radius * 2.1);
  w.glow.Size = new NumberSequence(radius * 1.7);
  w.ring.Lifetime = new NumberRange(life, life);
  w.glow.Lifetime = new NumberRange(life, life);
  w.ring.Transparency = pulse(life);
  w.glow.Transparency = new NumberSequence([kp(0, 1), kp(0.2, 0.82), kp(0.85, 0.7), kp(1, 1)]);
  w.ring.Emit(1);
  w.glow.Emit(1);
  return () => {
    w.ring.Clear();
    w.glow.Clear();
  };
}
