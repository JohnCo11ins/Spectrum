/**
 * Seed browser (plan 5.22): draws the farm for a run of seeds as a top-down map sheet, so the
 * generator can be checked at a glance without building each farm in Studio.
 *
 *   npm run seeds                  20 seeds from 1, all seasons, to seeds.png
 *   npm run seeds -- 500 12 winter 12 seeds from 500, winter only
 *
 * Colours: ground by surface with hill shading; water blue; fields by crop; paths tan; slide
 * lanes pale green; red barns, white silos, dark green trees, grey rocks; spawns are white dots,
 * ringed red if they can't see a landmark.
 */
import '../test/setup';
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import {
  heightAt,
  planFarm,
  seesLandmark,
  slopeOf,
  surfaceAt,
  waterLevel,
  fieldPoint,
  type Biome,
  type FarmPlan,
  type Surface,
} from '../src/shared/mapgen';

const [startArg, countArg, biomeArg, ctfArg] = process.argv.slice(2);
const start = Number(startArg ?? 1);
const count = Number(countArg ?? 20);
const biome = biomeArg as Biome | undefined;
const SIZE = 240;
const COLS = 5;

const SURFACE: Record<Surface, [number, number, number]> = {
  grass: [106, 150, 62],
  lush: [80, 140, 60],
  worn: [128, 120, 78],
  soil: [96, 68, 46],
  path: [190, 160, 112],
  gravel: [140, 136, 128],
  mud: [86, 66, 48],
  rock: [120, 118, 112],
  slide: [168, 200, 96],
};
const CROP: Record<string, [number, number, number]> = {
  wheat: [225, 190, 90],
  corn: [90, 150, 50],
  sunflower: [250, 210, 40],
  pumpkin: [235, 120, 30],
};

function render(plan: FarmPlan, img: Uint8Array, ox: number, oy: number, width: number): void {
  const ext = plan.half * 1.25;
  const set = (px: number, py: number, c: [number, number, number]) => {
    if (px < 0 || py < 0 || px >= SIZE || py >= SIZE) return;
    const i = ((oy + py) * width + ox + px) * 3;
    img[i] = c[0];
    img[i + 1] = c[1];
    img[i + 2] = c[2];
  };
  const toPx = (x: number, z: number) => [Math.round(((x + ext) / (2 * ext)) * SIZE), Math.round(((z + ext) / (2 * ext)) * SIZE)];
  const step = (2 * ext) / SIZE;
  for (let py = 0; py < SIZE; py++)
    for (let px = 0; px < SIZE; px++) {
      const x = -ext + (px + 0.5) * step;
      const z = -ext + (py + 0.5) * step;
      const h = heightAt(plan, x, z);
      const dx = (heightAt(plan, x + step, z) - heightAt(plan, x - step, z)) / (2 * step);
      const dz = (heightAt(plan, x, z + step) - heightAt(plan, x, z - step)) / (2 * step);
      let c = SURFACE[surfaceAt(plan, x, z, h, slopeOf(dx, dz))];
      if (plan.biome === 'winter' && (c === SURFACE.grass || c === SURFACE.lush || c === SURFACE.slide)) c = [235, 240, 245];
      if (plan.biome === 'autumn' && c === SURFACE.grass) c = [150, 140, 60];
      const w = waterLevel(plan, x, z);
      if (w !== undefined && w > h) c = plan.biome === 'winter' ? [190, 220, 235] : [60, 110, 150];
      // Light from the north-west.
      const shade = Math.max(0.55, Math.min(1.3, 1 - dx * 1.2 - dz * 1.2 + (h - 30) * 0.003));
      set(px, py, [Math.min(255, c[0] * shade), Math.min(255, c[1] * shade), Math.min(255, c[2] * shade)]);
    }
  const dot = (x: number, z: number, r: number, c: [number, number, number]) => {
    const [cx, cy] = toPx(x, z);
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (a * a + b * b <= r * r) set(cx + a, cy + b, c);
  };
  for (const f of plan.fields)
    for (let lx = -f.w / 2; lx <= f.w / 2; lx += 4)
      for (let lz = -f.d / 2; lz <= f.d / 2; lz += 3) {
        const p = fieldPoint(f, lx, lz);
        dot(p.x, p.z, 0, CROP[f.crop]);
      }
  for (const b of plan.borders)
    for (let t = 0; t <= 1; t += 0.02) dot(b.x1 + (b.x2 - b.x1) * t, b.z1 + (b.z2 - b.z1) * t, 0, b.kind === 'hedge' ? [40, 90, 30] : [170, 170, 165]);
  for (const r of plan.rocks) dot(r.x, r.z, r.size - 1, [150, 150, 150]);
  for (const f of plan.flowers) dot(f.x, f.z, 0, plan.biome === 'autumn' ? [210, 110, 40] : [240, 120, 190]);
  for (const t of plan.rimTrees) dot(t.x, t.z, 1, [30, 80, 30]);
  for (const p of plan.props) {
    if (p.kind === 'tree') dot(p.x, p.z, 1, p.variant === 2 ? [110, 170, 80] : [30, 90, 30]);
    else if (p.kind === 'barn' || p.kind === 'homeBarn') dot(p.x, p.z, 4, [180, 40, 30]);
    else if (p.kind === 'silo') dot(p.x, p.z, 2, [240, 240, 240]);
    else if (p.kind === 'windmill') dot(p.x, p.z, 3, [250, 250, 200]);
    else if (p.kind === 'coop') dot(p.x, p.z, 3, [255, 200, 0]);
    else if (p.kind === 'haystack') dot(p.x, p.z, p.scale > 2 ? 3 : 1, [230, 190, 90]);
    else if (p.kind === 'tractor') dot(p.x, p.z, 1, [40, 150, 60]);
    else if (p.kind === 'fence') dot(p.x, p.z, 1, [130, 90, 60]);
  }
  for (const b of plan.bridges) dot(b.x, b.z, 2, [140, 95, 60]);
  for (const list of plan.spawns)
    for (const s of list) {
      if (s.y === undefined && !seesLandmark(plan, s.x, s.z)) dot(s.x, s.z, 3, [255, 0, 0]);
      dot(s.x, s.z, 1, [255, 255, 255]);
    }
}

function png(width: number, height: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    Buffer.from(rgb.buffer, y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1);
  }
  const table = new Int32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
  });
  const crc = (buf: Buffer) => {
    let c = -1;
    for (const b of buf) c = table[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const rows = Math.ceil(count / COLS);
const gap = 6;
const width = COLS * (SIZE + gap);
const height = rows * (SIZE + gap);
const img = new Uint8Array(width * height * 3).fill(30);
let blind = 0;
for (let i = 0; i < count; i++) {
  const seed = start + i;
  const plan = planFarm(seed, { biome, homeBarns: ctfArg === 'ctf', teams: ctfArg === 'br' ? 24 : 2, spawnsPerTeam: ctfArg === 'br' ? 1 : 8 });
  render(plan, img, (i % COLS) * (SIZE + gap), Math.floor(i / COLS) * (SIZE + gap), width);
  for (const list of plan.spawns) for (const s of list) if (s.y === undefined && !seesLandmark(plan, s.x, s.z)) blind++;
  console.log(`seed ${seed}: ${plan.biome}, ${plan.fields.length} fields, ${plan.lanes.length} lanes, ${plan.rocks.length} rocks, ${plan.props.length} props, ${plan.rimTrees.length} rim trees`);
}
writeFileSync('seeds.png', png(width, height, img));
console.log(`wrote seeds.png; spawns with no landmark in view: ${blind}`);
