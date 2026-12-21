import { Players, RunService } from '@rbxts/services';
import { GRAVITY } from 'shared/movement';
import { playerById } from 'shared/roster';
import {
  CREAM,
  Pool,
  SMOKE_GREY,
  type Spec,
  STREAK,
  TEX,
  billow,
  blobSquash,
  crowded,
  debris,
  detail,
  fade,
  flatRing,
  grow,
  kit,
  kp,
  lay,
  markable,
  splashPool,
  splat,
  stain,
  surfaceBits,
  surfaceColor,
} from './weaponfx';

/**
 * Each weapon's own impacts and blasts (weapon effects plan, phase 3), so you can tell what hit
 * you without the kill feed: a burst of peas and leaves, a turnip blast with a column of dirt, a
 * pumpkin bursting into chunks and seeds, a wave of milk, embers off a chili, split seed husks,
 * a burst of straw, a swarm of bees. Built from the shared pieces in weaponfx.
 */

const at0 = (hit: RaycastResult) => hit.Position.add(hit.Normal.mul(0.1));
const facing = (at: Vector3, normal: Vector3) => CFrame.lookAt(at, at.add(normal)).mul(CFrame.Angles(-math.pi / 2, 0, 0));
const chunk = (color: Color3, size: number, n: number, speed: [number, number] = [20, 42]): [Spec, number] => [
  { texture: TEX.chip, color, size: new NumberSequence([new NumberSequenceKeypoint(0, size, size * 0.4), new NumberSequenceKeypoint(1, size * 0.65, size * 0.2)]),
    transparency: fade(0, 0.2), lifetime: [0.6, 1.0], speed, spread: 75, accel: new Vector3(0, -GRAVITY * 0.55, 0), spin: [-400, 400] },
  n,
];

// ---------------------------------------------------------------- pea railgun

const BOLT = Color3.fromRGB(55, 255, 95);
const BOLT_HOT = Color3.fromRGB(240, 255, 235);

/** A blaster bolt striking: a white-green flash, a shock ring, hot green sparks and a wisp of smoke. */
const peaPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.core, color: new ColorSequence(BOLT_HOT, BOLT), size: grow(3.4, 0.8), transparency: fade(0, 1),
        lifetime: [0.07, 0.1], light: 1, zoff: 0.6 }, 1],
      [{ ...flatRing(Color3.fromRGB(120, 255, 140), 6, 0.18), light: 1 }, 1],
      [{ texture: TEX.sparks, color: new ColorSequence(BOLT_HOT, BOLT), size: grow(0.32, 0.08),
        transparency: new NumberSequence([kp(0, 0), kp(0.6, 0.15), kp(1, 1)]), lifetime: [0.25, 0.5], speed: [18, 36], spread: 70, drag: 3,
        accel: new Vector3(0, -GRAVITY * 0.3, 0), light: 1, orient: STREAK, squash: 2.4 }, 10],
      [{ texture: TEX.smoke, color: new ColorSequence(Color3.fromRGB(150, 165, 150), Color3.fromRGB(200, 200, 195)), size: grow(0.4, 1.6),
        transparency: fade(0.5), lifetime: [0.5, 0.8], speed: [1, 3], spread: 30, drag: 2, accel: new Vector3(0, 4, 0), spin: [-40, 40], wind: true }, 2],
    ]),
  6,
);

export function peaHit(hit: RaycastResult): void {
  const at = at0(hit);
  const k = detail(at, 3);
  peaPool.fire(facing(at, hit.Normal), 1, undefined, k);
  surfaceBits(hit, 1.2, k);
  // A small dark scorch where it burned in.
  if (hit.Material !== Enum.Material.Water && markable(at) && !crowded(at, 0.8))
    splat(hit, 0.9, Color3.fromRGB(28, 34, 26), 0.02, 6, false, 0);
}

// ---------------------------------------------------------------- chili sizzler

/** A chili round striking (plan 3.29): a flash, embers that glow a second, wisps of smoke, a scorch. */
const chiliPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 235, 150), Color3.fromRGB(255, 80, 30)), size: grow(2.2, 0.5),
        transparency: fade(0, 1), lifetime: [0.07, 0.1], light: 1, zoff: 0.6 }, 1],
      [{ texture: TEX.sparks, color: new ColorSequence(Color3.fromRGB(255, 220, 120), Color3.fromRGB(255, 70, 20)), size: grow(0.25, 0.1),
        transparency: new NumberSequence([kp(0, 0), kp(0.7, 0.2), kp(1, 1)]), lifetime: [0.8, 1.3], speed: [4, 10], spread: 60, drag: 2.5,
        accel: new Vector3(0, -4, 0), light: 1 }, 6],
      [{ texture: TEX.smoke, color: new ColorSequence(Color3.fromRGB(120, 100, 90), Color3.fromRGB(190, 185, 180)), size: grow(0.4, 1.8),
        transparency: fade(0.45), lifetime: [0.7, 1.1], speed: [1, 3], spread: 30, drag: 2, accel: new Vector3(0, 5, 0), spin: [-40, 40], wind: true }, 2],
    ]),
  8,
);

export function chiliHit(hit: RaycastResult): void {
  const at = at0(hit);
  const k = detail(at, 1.5);
  chiliPool.fire(facing(at, hit.Normal), 1, undefined, k);
  surfaceBits(hit, 1, k);
  if (hit.Material !== Enum.Material.Water && markable(at) && !crowded(at, 0.5)) {
    const spin = math.random() * math.pi * 2;
    stain(hit, 1.1, Color3.fromRGB(40, 30, 26), 0.02, Vector2.zero, spin, 5, false);
    stain(hit, 0.45, Color3.fromRGB(255, 110, 40), 0.03, Vector2.zero, spin, 0.4, true); // still glowing a moment
  }
}

/** A little flame licking up off an animal hit by a chili. */
const flamePool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 225, 120), Color3.fromRGB(255, 60, 20)), size: grow(1.1, 0.2),
        transparency: fade(0.05, 1), lifetime: [0.35, 0.55], speed: [2, 4], spread: 20, accel: new Vector3(0, 9, 0), light: 1, zoff: 0.5 }, 6],
    ]),
  6,
);

// ---------------------------------------------------------------- sunflower pip

const dustPuff = new Pool(
  (at) =>
    kit(
      at,
      [
        [{ texture: TEX.smoke, color: Color3.fromRGB(170, 150, 120), size: grow(0.4, 1.4), transparency: fade(0.5),
          lifetime: [0.35, 0.6], speed: [3, 6], spread: 50, drag: 3, spin: [-40, 40], wind: true }, 2],
      ],
      [0],
    ),
  8,
);

/** A seed striking: a little dust, and its husk splitting in two halves that bounce away (plan 3.31). */
export function seedHit(hit: RaycastResult): void {
  const at = at0(hit);
  const k = detail(at, 0.8);
  dustPuff.fire(facing(at, hit.Normal), 0.7, surfaceColor(hit).Lerp(CREAM, 0.3), k);
  surfaceBits(hit, 0.7, k);
  if (k > 0) {
    const side = hit.Normal.Cross(new Vector3(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5)).Unit;
    for (const s of [-1, 1]) debris('seed', at.add(hit.Normal.mul(0.2)), hit.Normal.mul(6).add(side.mul(5 * s)), 25);
  }
  if (hit.Material !== Enum.Material.Water && markable(at) && !crowded(at, 0.3))
    stain(hit, 0.42, Color3.fromRGB(60, 45, 30), 0.02, Vector2.zero, math.random() * math.pi * 2, 5, false);
}

// ---------------------------------------------------------------- haybaler

const STRAW = Color3.fromRGB(235, 205, 120);

/** A hay pellet striking (plan 3.39): a burst of straw, and a stalk or two stuck in the ground a moment. */
const hayPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.chip, color: new ColorSequence(Color3.fromRGB(245, 218, 130), Color3.fromRGB(205, 165, 80)), size: 0.24,
        transparency: fade(0, 0.3), lifetime: [0.6, 1.0], speed: [8, 15], spread: 60, drag: 2.5, accel: new Vector3(0, -9, 0),
        spin: [-300, 300], squash: 1, wind: true }, 4],
      [{ texture: TEX.smoke, color: STRAW, size: grow(0.4, 1.4), transparency: fade(0.6), lifetime: [0.4, 0.7], speed: [2, 4],
        spread: 50, drag: 3, spin: [-30, 30], wind: true }, 1],
    ]),
  10,
);

export function hayHit(hit: RaycastResult): void {
  const at = at0(hit);
  const k = detail(at, 0.8);
  hayPool.fire(facing(at, hit.Normal), 0.8, undefined, k);
  surfaceBits(hit, 0.6, k * 0.5);
  if (k > 0 && hit.Normal.Y > 0.5 && hit.Material !== Enum.Material.Water && !crowded(at, 1.2)) {
    // Stuck in at a slant, half buried.
    const tilt = CFrame.Angles(math.rad(25 + math.random() * 30), math.random() * math.pi * 2, 0);
    lay('stalk', facing(hit.Position, hit.Normal).mul(CFrame.Angles(0, math.random() * math.pi * 2, 0)).mul(tilt).mul(new CFrame(0, 0, -0.25)).mul(CFrame.Angles(math.pi / 2, 0, 0)));
  }
}

// ---------------------------------------------------------------- patch can

/** Water landing: droplets thrown off (plan 3.36); the wet patch is left by arsenalfx. */
export function waterHit(hit: RaycastResult): void {
  const at = at0(hit);
  splashPool.fire(facing(at, hit.Normal), 0.45, undefined, detail(at, 1) * 0.5);
}

/** A teammate being watered back to health: green sparkles and little leaves sprouting off them (plan 3.37). */
const healPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.glint, color: Color3.fromRGB(170, 255, 140), size: new NumberSequence([kp(0, 0), kp(0.3, 0.6), kp(1, 0)]),
        transparency: new NumberSequence(0.1), lifetime: [0.5, 0.8], speed: [2, 5], spread: 70, accel: new Vector3(0, 4, 0), light: 1,
        spin: [-90, 90] }, 4],
      [{ texture: TEX.chip, color: Color3.fromRGB(120, 200, 80), size: new NumberSequence([kp(0, 0.05), kp(0.3, 0.3), kp(1, 0.25)]),
        transparency: fade(0, 0.6), lifetime: [0.6, 0.9], speed: [4, 7], spread: 50, drag: 3, accel: new Vector3(0, -3, 0), spin: [-200, 200] }, 2],
    ]),
  6,
);

/** An enemy hit by the water hissing: a puff of steam. */
const steamPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.smoke, color: Color3.fromRGB(240, 240, 240), size: grow(0.4, 2), transparency: fade(0.45), lifetime: [0.5, 0.8],
        speed: [3, 6], spread: 40, drag: 2, accel: new Vector3(0, 8, 0), spin: [-50, 50], wind: true }, 2],
    ]),
  6,
);

// ---------------------------------------------------------------- bee zapper

/**
 * A little swarm of bees (plan 3.33): bright yellow motes and dark ones, zipping in along the
 * zap and buzzing round where it landed before scattering.
 */
const beePool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.glint, color: Color3.fromRGB(255, 220, 50), size: 0.4, transparency: fade(0, 0.6), lifetime: [0.6, 1.0],
        speed: [3, 9], spread: 180, drag: 2.5, accel: new Vector3(0, 1.5, 0), light: 0.5, spin: [-400, 400] }, 4],
      [{ texture: TEX.smoke, color: Color3.fromRGB(45, 35, 20), size: 0.2, transparency: fade(0, 0.6), lifetime: [0.6, 1.0],
        speed: [3, 9], spread: 180, drag: 2.5, accel: new Vector3(0, 1.5, 0) }, 3],
    ]),
  6,
);
const beeZipPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.glint, color: Color3.fromRGB(255, 225, 60), size: 0.35, transparency: fade(0, 0.7), lifetime: [0.25, 0.4],
        speed: [30, 45], spread: 10, light: 0.6, orient: STREAK, squash: 0.6 }, 3],
    ]),
  4,
);

/** Bees along a zap from `from` to `to`. */
export function bees(from: Vector3, to: Vector3): void {
  const k = detail(to, 2);
  if (k <= 0) return;
  const dir = to.sub(from);
  if (dir.Magnitude < 1) return;
  const up = CFrame.lookAt(from, to).mul(CFrame.Angles(-math.pi / 2, 0, 0));
  beeZipPool.fire(up, 1, undefined, k);
  beePool.fire(new CFrame(to), 1, undefined, k);
}

/** The pollen-gold streak behind an animal thrown by the Bee Zapper (plan 3.34). */
const streaks = new Map<Model, [Trail, number]>();
function pollenStreak(character: Model): void {
  const root = character.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  if (!root) return;
  let s = streaks.get(character);
  if (!s) {
    const a0 = new Instance('Attachment');
    a0.Name = 'PollenA';
    a0.Position = new Vector3(0, 0.8, 0);
    a0.Parent = root;
    const a1 = new Instance('Attachment');
    a1.Name = 'PollenB';
    a1.Position = new Vector3(0, -0.8, 0);
    a1.Parent = root;
    const t = new Instance('Trail');
    t.Attachment0 = a0;
    t.Attachment1 = a1;
    t.Color = new ColorSequence(Color3.fromRGB(255, 235, 110), Color3.fromRGB(255, 190, 40));
    t.Transparency = new NumberSequence([kp(0, 0.35), kp(1, 1)]);
    t.WidthScale = new NumberSequence([kp(0, 1), kp(1, 0.2)]);
    t.Lifetime = 0.35;
    t.LightEmission = 0.6;
    t.FaceCamera = true;
    t.Enabled = false;
    t.Parent = root;
    s = [t, 0];
    streaks.set(character, s);
    character.Destroying.Connect(() => streaks.delete(character));
  }
  const trail = s[0];
  const stamp = os.clock();
  s[1] = stamp;
  trail.Clear();
  trail.Enabled = true;
  task.delay(0.9, () => {
    if (s && s[1] === stamp) trail.Enabled = false;
  });
}

// ---------------------------------------------------------------- hits on animals

/** A hit on the head (AAA audit 2.2): a small gold burst. */
const critPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.glint, color: new ColorSequence(Color3.fromRGB(255, 245, 190), Color3.fromRGB(255, 200, 50)), size: grow(1.5, 0),
        transparency: fade(0, 1), lifetime: [0.22, 0.38], speed: [9, 17], spread: 180, drag: 3, light: 1, zoff: 1, spin: [-200, 200] }, 9],
      [{ texture: TEX.ring, color: Color3.fromRGB(255, 220, 90), size: grow(0.6, 4), transparency: fade(0.1, 1), lifetime: [0.2, 0.2], light: 0.8, zoff: 1 }, 1],
    ]),
  6,
);

/** Energy landing (2.13): quick aqua sparks, against the popcorn of a pellet and the burst of a blast. */
const zapPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.sparks, color: new ColorSequence(Color3.fromRGB(220, 255, 255), Color3.fromRGB(70, 200, 230)), size: grow(0.35, 0.1),
        transparency: fade(0, 1), lifetime: [0.15, 0.3], speed: [12, 22], spread: 180, drag: 4, light: 1, zoff: 0.6, orient: STREAK, squash: 1.5 }, 6],
    ]),
  8,
);

/**
 * What a hit by `weapon` does to the animal (plan 3.29, 3.34, 3.37): a chili leaves a little flame,
 * the Bee Zapper a pollen streak behind the throw, the Patch Can sparkles on a teammate it heals
 * and steam off an enemy it stings.
 */
export function hitFx(victim: unknown, kind: unknown, at: unknown, weapon: unknown, dtype?: unknown, crit = false): void {
  if (!typeIs(at, 'Vector3')) return;
  const k = detail(at, 2);
  const char = typeIs(victim, 'number') ? playerById(victim)?.Character : undefined;
  if (crit) critPool.fire(new CFrame(at), 1, undefined, k);
  else if (dtype === 'energy' && kind === 'direct') zapPool.fire(new CFrame(at), 1, undefined, k);
  if (kind === 'heal') healPool.fire(new CFrame(at), 1, undefined, k);
  else if (weapon === 'PatchCan') steamPool.fire(new CFrame(at), 1, undefined, k);
  else if (weapon === 'ChiliSizzler' && kind === 'direct') flamePool.fire(new CFrame(at), 1, undefined, k);
  else if (weapon === 'BeeZapper' && kind === 'direct' && char) pollenStreak(char);
  // Each bullet weapon's own mark on a body (combat audit 8.01): shredded straw off the Thresher,
  // a puff of hay off the Haybaler, sunflower seeds glancing off a Pip hit.
  else if (k > 0 && kind === 'direct') {
    const up = new Vector3(0, 1, 0);
    if (weapon === 'Thresher') {
      hayPool.fire(new CFrame(at), 0.5, undefined, k);
      if (math.random() < 0.3) debris('stalk', at, up.mul(6).add(new Vector3(math.random() - 0.5, 0, math.random() - 0.5).mul(10)), 40);
    } else if (weapon === 'Haybaler') hayPool.fire(new CFrame(at), 0.7, undefined, k);
    else if (weapon === 'SunflowerPip') debris('seed', at, up.mul(7).add(new Vector3(math.random() - 0.5, 0, math.random() - 0.5).mul(8)), 30);
  }
}

/** The Thresher's rounds striking the ground: a scuff with straw shredded out of it (combat audit 8.02). */
export function shredHit(hit: RaycastResult): void {
  const at = at0(hit);
  const k = detail(at, 0.8);
  hayPool.fire(facing(at, hit.Normal), 0.55, undefined, k);
}

// ---------------------------------------------------------------- blasts

/** A turnip blast (plan 3.19): purple and white chunks, a column of dirt, a purple-tinted cloud. */
export const turnipPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 235, 255), Color3.fromRGB(200, 110, 225)), size: grow(5, 13),
        transparency: fade(0, 1), lifetime: [0.18, 0.22], light: 0.8, zoff: 1 }, 2],
      [flatRing(Color3.fromRGB(235, 200, 245), 26), 1],
      chunk(Color3.fromRGB(190, 95, 210), 0.75, 12),
      chunk(Color3.fromRGB(250, 245, 240), 0.6, 8),
      // A column of earth thrown straight up, falling back.
      [{ texture: TEX.smoke, color: new ColorSequence(Color3.fromRGB(125, 98, 72), Color3.fromRGB(150, 130, 105)), size: grow(1.4, 3.2),
        transparency: fade(0.1, 1), lifetime: [0.7, 1.0], speed: [24, 40], spread: 12, accel: new Vector3(0, -GRAVITY * 0.35, 0),
        drag: 0.5, spin: [-60, 60] }, 7],
      chunk(Color3.fromRGB(100, 78, 55), 0.35, 8, [18, 34]),
      [billow(Color3.fromRGB(215, 175, 225), SMOKE_GREY, 9, [30, 70], [0.5, 0.8], 0.1), 5],
      [billow(Color3.fromRGB(225, 215, 205), SMOKE_GREY, 10, [-60, -25], [0.7, 1.1]), 5],
    ]),
  4,
);

const PUMPKIN = Color3.fromRGB(245, 135, 35);

/** A pumpkin bursting (plan 3.22): chunks of rind and flesh, seeds, goo and a warm cloud. */
export const pumpkinPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 240, 200), PUMPKIN), size: grow(5, 13),
        transparency: fade(0, 1), lifetime: [0.18, 0.22], light: 0.8, zoff: 1 }, 2],
      [flatRing(Color3.fromRGB(255, 215, 160), 26), 1],
      chunk(PUMPKIN, 0.85, 14),
      chunk(Color3.fromRGB(110, 150, 60), 0.4, 3), // bits of green stalk
      // Pale seeds scattered wide.
      [{ texture: TEX.chip, color: Color3.fromRGB(252, 240, 205), size: 0.2, transparency: fade(0, 0.2), lifetime: [0.6, 1.0],
        speed: [16, 32], spread: 80, accel: new Vector3(0, -GRAVITY * 0.55, 0), spin: [-500, 500], squash: 0.6 }, 12],
      [{ texture: TEX.smoke, color: new ColorSequence(Color3.fromRGB(255, 160, 50), Color3.fromRGB(230, 110, 20)), size: grow(1.6, 0.7),
        transparency: new NumberSequence(0), lifetime: [0.45, 0.75], speed: [12, 26], spread: 70, accel: new Vector3(0, -GRAVITY * 0.55, 0),
        orient: STREAK, squash: blobSquash }, 10],
      [billow(Color3.fromRGB(255, 200, 120), SMOKE_GREY, 9, [30, 70], [0.5, 0.8], 0.15), 5],
      [billow(Color3.fromRGB(238, 228, 208), SMOKE_GREY, 10, [-60, -25], [0.7, 1.1]), 5],
    ]),
  4,
);

const MILK = Color3.fromRGB(252, 252, 248);

/** A milk churn bursting (plan 3.25): a tall splash column, a white wave racing out, spray and mist. */
export const milkPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 255, 255), Color3.fromRGB(215, 235, 255)), size: grow(4, 10),
        transparency: fade(0.2, 1), lifetime: [0.15, 0.2], light: 0.5, zoff: 1 }, 1],
      // The column: heavy streaks of milk thrown straight up and falling back.
      [{ texture: TEX.smoke, color: new ColorSequence(MILK, Color3.fromRGB(235, 240, 245)), size: grow(0.9, 0.55), transparency: fade(0, 0.3),
        lifetime: [0.7, 1.0], speed: [26, 40], spread: 9, accel: new Vector3(0, -GRAVITY * 0.6, 0), orient: STREAK, squash: 0.8 }, 18],
      // The wave: two rings of milk racing out across the ground.
      [{ ...flatRing(MILK, 36, 0.6), light: 0.1 }, 1],
      [{ ...flatRing(Color3.fromRGB(235, 245, 255), 24, 0.45), light: 0 }, 1],
      // Spray flung wide.
      [{ texture: TEX.smoke, color: MILK, size: grow(0.8, 0.4), transparency: new NumberSequence(0), lifetime: [0.5, 0.8], speed: [16, 30],
        spread: 75, accel: new Vector3(0, -GRAVITY * 0.6, 0), orient: STREAK, squash: blobSquash }, 14],
      // A low white mist rolling out.
      [{ ...billow(Color3.fromRGB(255, 255, 255), Color3.fromRGB(235, 240, 245), 11, [20, 50], [0.8, 1.2]), speed: [8, 14], spread: 85 }, 6],
    ]),
  4,
);

/** The churn's lid popping off and clattering down nearby (plan 3.26). */
export function lidOff(at: Vector3): void {
  const a = math.random() * math.pi * 2;
  debris('lid', at.add(new Vector3(0, 1.5, 0)), new Vector3(math.cos(a) * 10, 32 + math.random() * 10, math.sin(a) * 10), 14);
}

// ---------------------------------------------------------------- lock-on markers

const LOCK = Color3.fromRGB(215, 130, 230);
const INCOMING = Color3.fromRGB(255, 95, 55);

/**
 * The Turnip Seeker's lock-on (plan 3.17): the shooter sees purple brackets on the animal it's
 * chasing, and the animal being chased sees a pulsing warning ring on the turnip coming for it.
 * Drawn over everything, so a turnip behind a wall still shows. Returns how to take it away.
 */
export function lockMarker(on: BasePart, incoming: boolean): () => void {
  const gui = new Instance('BillboardGui');
  gui.Name = incoming ? 'IncomingTurnip' : 'TurnipLock';
  gui.Adornee = on;
  gui.AlwaysOnTop = true;
  gui.LightInfluence = 0;
  gui.Size = UDim2.fromOffset(incoming ? 50 : 72, incoming ? 50 : 72);
  gui.ResetOnSpawn = false;
  const box = new Instance('Frame');
  box.AnchorPoint = new Vector2(0.5, 0.5);
  box.Position = UDim2.fromScale(0.5, 0.5);
  box.Size = UDim2.fromScale(1, 1);
  box.BackgroundTransparency = 1;
  box.Parent = gui;
  const color = incoming ? INCOMING : LOCK;
  if (incoming) {
    const ring = new Instance('Frame');
    ring.Size = UDim2.fromScale(1, 1);
    ring.BackgroundTransparency = 1;
    ring.Parent = box;
    const corner = new Instance('UICorner');
    corner.CornerRadius = new UDim(1, 0);
    corner.Parent = ring;
    const stroke = new Instance('UIStroke');
    stroke.Color = color;
    stroke.Thickness = 3;
    stroke.Parent = ring;
    const mark = new Instance('TextLabel');
    mark.BackgroundTransparency = 1;
    mark.Size = UDim2.fromScale(1, 1);
    mark.Font = Enum.Font.GothamBlack;
    mark.Text = '!';
    mark.TextScaled = true;
    mark.TextColor3 = color;
    mark.Parent = ring;
    const pad = new Instance('UIPadding');
    pad.PaddingTop = new UDim(0.2, 0);
    pad.PaddingBottom = new UDim(0.2, 0);
    pad.Parent = ring;
  } else {
    // Four corner brackets.
    for (const [ax, ay] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      for (const long of [true, false]) {
        const f = new Instance('Frame');
        f.BorderSizePixel = 0;
        f.BackgroundColor3 = color;
        f.AnchorPoint = new Vector2(ax, ay);
        f.Position = UDim2.fromScale(ax, ay);
        f.Size = long ? new UDim2(0.3, 0, 0, 3) : new UDim2(0, 3, 0.3, 0);
        f.Parent = box;
      }
    }
  }
  gui.Parent = Players.LocalPlayer.FindFirstChildOfClass('PlayerGui');
  // A slow pulse: brackets close in, the warning ring throbs.
  const t0 = os.clock();
  const beat = RunService.RenderStepped.Connect(() => {
    const t = os.clock() - t0;
    const k = incoming ? 0.85 + 0.15 * math.sin(t * 14) : math.max(0.8, 1.3 - t * 2);
    box.Size = UDim2.fromScale(k, k);
  });
  return () => {
    beat.Disconnect();
    gui.Destroy();
  };
}
