// Plays Flint through whole sequences at 24 frames a second for film.py: idle or combat.
import { CF, FakeBone, V3 } from './roblox';
import { readFileSync, writeFileSync } from 'fs';
import { WEAPON_HOLD } from '../../../roblox/src/shared/weapons';
import { AnimalRig, Move } from '../../../roblox/src/shared/rig';
const [, , dir, which, hero = 'Flint'] = process.argv;
const calm = hero === 'Flint';
const H = calm ? 6.5 : 6.2;
const bones = JSON.parse(readFileSync(`${dir}/bones.json`, 'utf8')) as Record<string, { p: string | null; at: number[] }>;
const at = (n: string) => new V3(...(bones[n].at.map((x) => x * H) as [number, number, number]));
const mesh = new FakeBone('Mesh_0', new CF()) as FakeBone & { Size: V3 };
mesh.Size = new V3(6.6, H, 1.6);
const made = new Map<string, FakeBone>();
for (const n of Object.keys(bones)) made.set(n, new FakeBone(n, new CF()));
for (const [n, b] of made) {
  const p = bones[n].p;
  b.CFrame = new CF(p ? at(n).sub(at(p)) : at(n));
  const up = p ? made.get(p)! : mesh;
  b.Parent = up;
  up.kids.push(b);
}
const rig = new AnimalRig(hero as 'Flint', mesh as never, new CF() as never, 0);
rig.setWeapon({ style: 'rifle', grip: new V3(0, -0.25, -0.5), support: new V3(0, -0.05, 1.0), length: 2.4 } as never);
// Celeste's flare pistol, held as in the game. In first person (fp...) as client/viewmodel.ts draws it.
const fp = which.startsWith('fp');
const FP_VIEW = JSON.parse(process.env.VIEW ?? '{"at":[0.44,-0.44,-1.1],"scale":1.0}') as { at: [number, number, number]; scale: number };
if (hero === 'Celeste') rig.propScale = fp ? FP_VIEW.scale : 1.25;
rig.viewmodel = fp;
let anchor: V3 | undefined;
const FP = WEAPON_HOLD.FlarePistol!;
const flareLen = rig.armReach * FP.length * rig.propScale;
const v3 = (a: readonly number[]) => new V3(...(a.map((x) => x * flareLen) as [number, number, number]));
const flarePistol = () => rig.setWeapon({ style: 'pistol', grip: v3(FP.grip), support: v3(FP.support), length: flareLen, hinge: { pin: v3(FP.hinge!.pin), seat: v3(FP.hinge!.seat) } } as never);
// ...and her crossbow.
const XB = WEAPON_HOLD.StarBow!;
const bowLen = rig.armReach * XB.length * rig.propScale;
const b3 = (a: readonly number[]) => new V3(...(a.map((x) => x * bowLen) as [number, number, number]));
if (hero === 'Celeste') rig.setWeapon({ style: 'rifle', grip: b3(XB.grip), support: b3(XB.support), length: bowLen, nock: b3(XB.nock!), slack: b3(XB.string!.slack) } as never);
interface Part { label: string; s: number; on?: (t: number) => Record<string, unknown>; at?: Record<number, () => void>; free?: boolean }
const V = (x: number, y: number, z: number) => ({ velocity: new V3(x, y, z) });
const LEN: Record<string, number> = { listen: 4.8, stars: 5.2, grace: 3.4, skirt: 2.6, hip: 4.5, nails: 4, eyeroll: 3, tap: 3.4, flip: 1.8, scan: 4.5, sigh: 2.6, pocket: 5.5, scarf: 3, dust: 2.8, horizon: 5, crick: 3, stifle: 3.2 };
const idle = (id: string): Part => ({ label: id, s: LEN[id] + 0.7, at: { 0: () => Object.assign(rig, { idle: id, idleT: 0, idleLen: LEN[id], wIdle: 1 }) } });
const emote = (id: string, s: number): Part => ({ label: id.slice(3), s: s + 0.4, at: { 0: () => rig.emote(id) } });
const shots = (from: number, n: number, gap: number, kick: number) => Object.fromEntries([...Array(n)].map((_, i) => [from + i * gap, () => rig.fire(kick)]));
const air = { move: Move.Jet, grounded: false };
const gaits: Part[] = [
  { label: 'ready', s: 0.6 },
  { label: 'walk', s: 3, on: () => V(0, 0, -4) },
  { label: 'jog', s: 2, on: () => V(0, 0, -12) },
  { label: 'run and shoot', s: 2.4, on: () => V(0, 0, -20.5), at: shots(0.1, 10, 0.22, 1) },
  { label: 'run, then sprint', s: 5, on: () => V(0, 0, -20.5) },
  { label: 'strafe', s: 2.4, on: (t) => V(t < 1.2 ? 17 : -17, 0, 0) },
  { label: 'back', s: 1.5, on: () => V(0, 0, 15) },
  { label: 'diagonal', s: 1.5, on: () => V(13, 0, -13) },
  { label: 'stop', s: 0.8 },
];
const dances: Part[] = hero === 'Celeste' ? [{ label: 'standing', s: 0.6 }, ...([['ce_sway', 6.6], ['ce_bow', 7.7], ['ce_wave', 5.4], ['ce_look', 11.3], ['ce_cherish', 15.7]] as const).map(([a, b]) => emote(a, b))] : [
  { label: 'standing', s: 0.6 },
  ...([['vi_catwalk', 4.2], ['em_allnight', 8.2], ['em_crystal', 6.2], ['em_denim', 8.4], ['em_pound', 2.4]] as const).filter(([a]) => !calm || a !== 'vi_catwalk').map(([a, b]) => emote(a, b)),
];
const combat: Part[] = [
  { label: 'ready', s: 1.2 },
  { label: 'single shots', s: 2.4, at: shots(0.3, 3, 0.65, 1.6) },
  { label: 'rapid fire', s: 2, at: shots(0.1, 14, 0.12, 0.6), on: (t) => ({ aimYaw: 0.35 * Math.sin(t * 2.5), aimPitch: 0.12 * Math.sin(t * 2) }) },
  { label: 'reload', s: 2.5, at: { 0.1: () => rig.reload(2) } },
  { label: 'swap weapon', s: 1.1, at: { 0.2: () => rig.swap() } },
  { label: 'run', s: 2, on: () => V(0, 0, -19.5) },
  { label: 'run and shoot', s: 2, on: () => V(0, 0, -19.5), at: shots(0.1, 8, 0.22, 1) },
  { label: 'strafe and shoot', s: 2.2, on: (t) => V(t < 1.1 ? 17 : -17, 0, 0), at: shots(0.1, 9, 0.22, 1) },
  { label: 'jetpack hover', s: 1.8, on: () => ({ ...V(0, 2, 0), ...air }), at: shots(0.6, 5, 0.22, 1) },
  { label: 'jetpack fast', s: 1.8, on: (t) => ({ ...V(0, 2, -60 * Math.min(1, t * 2)), ...air }) },
  { label: 'drop and land', s: 2.2, on: (t) => (t < 0.6 ? { ...V(0, -30 - 90 * t, -10), grounded: false } : V(0, 0, 0)) },
  { label: 'slide', s: 1.8, on: () => ({ ...V(0, 0, -45), move: Move.Slide }), at: shots(0.6, 3, 0.35, 1.2) },
  { label: 'hard hit', s: 2.5, at: { 0.5: () => rig.hit(new V3(1, 0, -0.4) as never, true) } },
  { label: calm ? 'knockout nod' : 'taunt', s: 2.6, at: { 0.1: () => rig.cheer() } },
  { label: 'knocked out', s: 2.2, on: (t) => ({ dead: t > 0.3 }) },
];
// Celeste: fire and load by hand, standing, walking and in the air.
const shoot = (first: number, n: number) => Object.fromEntries([...Array(n)].flatMap((_, i) => [[first + i * 1.05, () => rig.fire(1)], [first + i * 1.05 + 0.15, () => rig.reload(0.9)]]));
const load: Part[] = [
  { label: 'fire and load', s: 3.6, at: shoot(0.4, 3) },
  { label: 'walking', s: 2.4, on: () => V(0, 0, -14), at: shoot(0.2, 2) },
  { label: 'strafing', s: 2.4, on: () => V(15, 0, 0), at: shoot(0.2, 2) },
  { label: 'jetpack hover', s: 2.4, on: () => ({ ...V(0, 2, 0), ...air }), at: shoot(0.2, 2) },
];
const flare: Part[] = [
  { label: 'flare pistol', s: 0.8, at: { 0: flarePistol } },
  { label: 'fire and load', s: 3, at: shots(0.2, 2, 1.4, 1.2) },
  { label: 'walking', s: 1.8, on: () => V(0, 0, -14), at: shots(0.2, 1, 1, 1.2) },
  { label: 'jetpack hover', s: 2, on: () => ({ ...V(0, 2, 0), ...air }), at: shots(0.4, 1, 1, 1.2) },
];
const jet: Part[] = [
  { label: 'standing', s: 0.8 },
  { label: 'jetpack take-off', s: 2.6, on: (t) => ({ ...V(0, 22 * Math.min(1, t * 3), 0), ...air }) },
  { label: 'jetpack fast', s: 2, on: (t) => ({ ...V(0, 3, -60 * Math.min(1, t * 1.6)), ...air }) },
  { label: 'jetpack slow again', s: 1.5, on: () => ({ ...V(0, 0, 0), ...air }) },
  { label: 'landing', s: 1.4, on: (t) => (t < 0.35 ? { ...V(0, -25, 0), grounded: false } : V(0, 0, 0)) },
  { label: 'running', s: 1.2, on: () => V(0, 0, -20) },
  { label: 'jetpack off a run', s: 2, on: (t) => ({ ...V(0, 14, -20 - 25 * Math.min(1, t)), ...air }) },
  { label: 'landing again', s: 3.4, on: (t) => (t < 0.35 ? { ...V(0, -25, 0), grounded: false } : V(0, 0, 0)) },
  { label: 'jetpack, then shoots', s: 2.4, on: (t) => ({ ...V(0, 22 * Math.min(1, t * 3), 0), ...air }), at: { 0.45: () => rig.fire(1), 0.6: () => rig.reload(0.9) } },
];
const violet: Part[] = [{ label: 'standing', s: 1 }, ...['hip', 'nails', 'eyeroll', 'tap', 'flip', 'scan', 'sigh'].map(idle), ...([['vi_eyeroll', 2.6], ['vi_nails', 3.4], ['vi_tap', 3], ['vi_flip', 2.2], ['vi_dismiss', 2.4], ['vi_scoff', 2.6]] as const).map(([a, b]) => emote(a, b))];
const celeste: Part[] = [{ label: 'standing', s: 1 }, ...['listen', 'stars', 'grace', 'skirt'].map(idle),
  { label: 'sanctuary', s: 2, at: { 0.2: () => rig.sanctuary() } },
  { label: 'sanctuary, walking', s: 1.8, on: () => V(0, 0, -14), at: { 0.3: () => rig.sanctuary() } }];
const idles: Part[] = hero === 'Celeste' ? celeste : !calm ? violet : [{ label: 'standing', s: 1 }, ...['pocket', 'scarf', 'dust', 'horizon', 'crick', 'stifle'].map(idle), ...([['fl_leave', 4.2], ['fl_wait', 4], ['fl_salute', 2.4]] as const).map(([a, b]) => emote(a, b))];
const dt = 1 / 72;
const frames: unknown[] = [];
const f = (c: CF) => [...c.R, c.X / H, c.Y / H, c.Z / H].map((x) => +x.toFixed(5));
let floor = new V3();
let up = 0;
let vel = new V3();
let worst = { v: 0, what: '' };
const last = new Map<string, number[]>();
const still = { velocity: new V3(), move: Move.Walk, grounded: true, aimYaw: 0, aimPitch: 0, rootYaw: 0, dead: false };
Object.assign(rig, { time: 10, nextIdle: 99 });
for (let i = 0; i < 72; i++) rig.step({ dt, ...still } as never);
let n = 0;
for (const p of { idle: idles, combat, gait: gaits, dance: dances, load, jet, flare, fpload: load.slice(0, 1), fpflare: flare.slice(0, 2) }[which as 'idle']) {
  const todo = Object.entries(p.at ?? {}).map(([k, fn]) => [+k, fn] as const).sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < Math.round(p.s * 72); i++, n++) {
    const t = i * dt;
    while (todo.length && todo[0][0] <= t + 1e-6) todo.shift()![1]();
    Object.assign(rig, { nextIdle: 99 });
    const input = { dt, ...still, ...(p.on?.(t) ?? {}) };
    // Speeds build up over a tenth of a second or so, as a Roblox character's do.
    vel = vel.add(input.velocity.sub(vel).mul(1 - Math.exp(-16 * dt)));
    input.velocity = vel;
    rig.step(input as never);
    const v = input.velocity;
    floor = floor.add(v.mul(dt / H));
    const want = p.label.startsWith('jetpack') ? 0.35 : p.label.startsWith('drop') ? Math.max(0, 0.35 * (1 - t / 0.6)) : 0;
    up = p.label.startsWith('drop') ? want : up + (want - up) * 0.06;
    for (const [name, b] of made) {
      const R = [...b.Transform.R];
      if (!R.every(Number.isFinite)) throw new Error(`${p.label}: ${name} is not finite`);
      const was = last.get(name);
      if (was) {
        const tr = R.reduce((a, x, k) => a + x * was[k], 0);
        const deg = (Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2))) * 180) / Math.PI;
        if (deg > worst.v) worst = { v: deg, what: `${p.label} ${t.toFixed(2)} ${name}` };
        if (deg > 18) console.log('JUMP', p.label, t.toFixed(2), name, deg.toFixed(0));
      }
      last.set(name, R);
    }
    const wat = rig.weapon as unknown as { X: number; Y: number; Z: number } | undefined;
    if (fp && wat) anchor = anchor ? anchor.Lerp(new V3(wat.X, wat.Y, wat.Z) as never, dt * 3) : new V3(wat.X, wat.Y, wat.Z);
    const eye = fp && anchor ? anchor.sub(new V3(...FP_VIEW.at).mul(rig.armReach)) : undefined;
    if (n % 3 === 0) frames.push({ eye: eye && [eye.X / H, eye.Y / H, eye.Z / H], label: p.label, floor: [floor.X, floor.Z], up, body: f(rig.body as never), weapon: rig.weapon && !rig.stowed && f(rig.weapon as never), bolt: rig.bolt && f(rig.bolt as never), gun: rig.held?.hinge ? 'flare' : rig.held?.slack ? 'bow' : 'rifle', gunLen: flareLen / H, bowLen: bowLen / H, string: rig.string && [rig.string.X / bowLen, rig.string.Y / bowLen, rig.string.Z / bowLen], open: rig.broken?.open ?? 0, shells: [rig.broken?.fresh, rig.broken?.spent].map((s) => s && f(s as never)), bones: Object.fromEntries([...made].map(([k, b]) => [k, b.Transform.R.map((x) => +x.toFixed(5))])) });
  }
}
writeFileSync(`${dir}/clip_${which}.json`, JSON.stringify(frames));
console.log(which, frames.length, 'frames; fastest turn in one step', worst.v.toFixed(1), worst.what);
