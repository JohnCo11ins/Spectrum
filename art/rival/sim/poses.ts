// Runs the game's own AnimalRig on Flint's skeleton and writes the poses for render.py.
import { CF, FakeBone, V3 } from './roblox';
import { readFileSync, writeFileSync } from 'fs';
import { AnimalRig, Move } from '../../../roblox/src/shared/rig';
const dir = process.argv[2];
const H = 6.5;
const bones = JSON.parse(readFileSync(`${dir}/bones.json`, 'utf8')) as Record<string, { p: string | null; at: number[] }>;
const at = (n: string) => new V3(...(bones[n].at.map((x) => x * H) as [number, number, number]));
function build() {
  const mesh = new FakeBone('Mesh_0', new CF()) as FakeBone & { Size: V3 };
  mesh.Size = new V3(6.6, H, 1.6);
  const made = new Map<string, FakeBone>();
  for (const n of Object.keys(bones)) made.set(n, new FakeBone(n, new CF()));
  for (const [n, b] of made) {
    const p = bones[n].p;
    b.CFrame = new CF(p ? at(n).sub(at(p)) : at(n));
    const up = p ? made.get(p)! : mesh;
    b.Parent = up; up.kids.push(b);
  }
  const rig = new AnimalRig('Flint', mesh as never, new CF(0, 0, 0) as never, 0);
  return { rig, made };
}
interface Shot { name: string; t: number[]; run: (rig: AnimalRig, t: number) => Partial<Record<string, unknown>> }
const still = { velocity: new V3(), move: Move.Walk, grounded: true };
const rifle = { style: 'rifle', grip: new V3(0, -0.25, -0.5), support: new V3(0, -0.05, 1.0), length: 2.4 };
const shots: Shot[] = [];
const emote = (id: string, t: number[]) => shots.push({ name: id, t, run: (r, now) => { if (now === 0) r.emote(id); return still; } });
const idle = (id: string, t: number[]) => shots.push({ name: `idle ${id}`, t, run: (r, now) => {
  if (now === 0) Object.assign(r, { idle: id, idleT: 0, idleLen: { pocket: 5.5, scarf: 3, dust: 2.8, horizon: 5, crick: 3, stifle: 3.2 }[id], wIdle: 1 });
  return still;
} });
shots.push({ name: 'stand', t: [1.5], run: () => still });
const pistol = { style: 'pistol', grip: new V3(0, -0.3, -0.45), support: new V3(0.15, -0.35, -0.35), length: 2.2 };
shots.push({ name: 'pistol', t: [1.5], run: (r, n) => { if (n === 0) r.setWeapon(pistol as never); return still; } });
shots.push({ name: 'run', t: [2, 2.13, 2.26, 2.39], run: () => ({ ...still, velocity: new V3(0, 0, -19.5) }) });
shots.push({ name: 'strafe', t: [2, 2.2], run: () => ({ ...still, velocity: new V3(17, 0, 0) }) });
shots.push({ name: 'jet hover', t: [2], run: () => ({ ...still, move: Move.Jet, grounded: false }) });
shots.push({ name: 'jet fast', t: [2], run: () => ({ velocity: new V3(0, 8, -70), move: Move.Jet, grounded: false }) });
shots.push({ name: 'fall', t: [1.5], run: (_r, n) => (n < 0.5 ? still : { velocity: new V3(0, -45, -14), move: Move.Walk, grounded: false }) });
shots.push({ name: 'slide', t: [1.5], run: () => ({ ...still, velocity: new V3(0, 0, -45), move: Move.Slide }) });
shots.push({ name: 'land', t: [1.2, 1.5, 2.0], run: (r, n) => { if (Math.abs(n - 1) < 0.005) r.heroLand(); return still; } });
shots.push({ name: 'nod', t: [1.8, 2.25], run: (r, n) => { if (Math.abs(n - 1) < 0.005) { r.cheer(); } return still; } });
shots.push({ name: 'stare', t: [1.15, 2.1], run: (r, n) => { if (Math.abs(n - 1) < 0.005) r.hit(new V3(1, 0, -0.4) as never, true); return still; } });
shots.push({ name: 'dead', t: [1.25, 2.2], run: (_r, n) => ({ ...still, dead: n > 1 }) });
idle('pocket', [2]); idle('scarf', [1.3]); idle('dust', [1.2]); idle('crick', [0.7]); idle('stifle', [1.6]);
emote('fl_scarf', [1.2]); emote('fl_dust', [1.0, 1.3]); emote('fl_yawn', [1.5]); emote('fl_leave', [0.5, 2.2]); emote('fl_salute', [0.8, 1.25]); emote('fl_wait', [1.6]);
shots.push({ name: 'po_fl_back', t: [2.2], run: (r, n) => { if (n === 0) r.victoryPose('po_fl_back'); return still; } });
const out: unknown[] = [];
const pick = process.argv[3]?.split(',');
for (const s of shots) {
  if (pick && !pick.some((p) => s.name.startsWith(p))) continue;
  const { rig, made } = build();
  rig.setWeapon(rifle as never);
  Object.assign(rig, { time: 10, nextIdle: 99, glanceT: 99 });
  const dt = 1 / 60;
  for (let i = 0; i < 60; i++) rig.step({ dt, aimYaw: 0, aimPitch: 0, rootYaw: 0, dead: false, ...still } as never);
  let next = 0;
  for (let i = 0; next < s.t.length; i++) {
    const now = i * dt;
    if (i > 0) Object.assign(rig, { glanceT: 99 });
    const input = { dt, aimYaw: 0, aimPitch: 0, rootYaw: 0, dead: false, ...s.run(rig, now) };
    rig.step(input as never);
    for (const [n, b] of made) if (![...b.Transform.R].every(Number.isFinite)) throw new Error(`${s.name}: ${n} is not finite`);
    if (now >= s.t[next] - 1e-6) {
      const f = (c: CF) => [...c.R, c.X / H, c.Y / H, c.Z / H];
      const weapon = rig.weapon as unknown as CF | undefined;
      out.push({ name: `${s.name} ${s.t[next]}`, body: f(rig.body as never), weapon: weapon && f(weapon), bones: Object.fromEntries([...made].map(([n, b]) => [n, b.Transform.R])) });
      next++;
    }
  }
}
writeFileSync(`${dir}/poses.json`, JSON.stringify(out));
console.log(out.length, 'poses');
