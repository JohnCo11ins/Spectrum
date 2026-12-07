/**
 * Asset validator (Sprint 5 art pipeline).
 *
 * Builds every asset in the manifest (packages/client/src/assets/manifest.ts)
 * in Node and checks it against its budget and the art rules:
 *   - naming: `<category>_<snake_case>`, unique, matching the built object's name
 *   - triangles, draw calls, materials and size within the asset's budget
 *   - palette: every material comes from a swatch; team colours only on team assets
 *   - the hazard colour only on hazard assets
 * It also checks any imported files under art/import (glTF, KTX2, audio) for
 * naming and size. Writes art/report.md; `check` fails if the report is stale.
 *
 *   npm run assets:report   # write art/report.md
 *   npm run assets:check    # CI: fail on any violation or a stale report
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Color, Mesh, MeshStandardMaterial, type Material } from 'three';
import { ASSETS } from '../packages/client/src/assets/manifest.js';
import { MaterialLibrary, measure } from '../packages/client/src/assets/kit.js';
import { HAZARD_COLOR, Swatches, TEAM_COLORS } from '../packages/client/src/assets/swatches.js';
import { SOUNDS } from '../packages/client/src/audio/sounds.js';

const ROOT = new URL('..', import.meta.url).pathname;
const ART = join(ROOT, 'art');
const IMPORT = join(ART, 'import');
const mode = process.argv[2] ?? 'report';

/** Imported file rules: extension -> max bytes. */
const IMPORT_RULES: Record<string, number> = {
  '.glb': 2_000_000,
  '.ktx2': 4_000_000,
  '.ogg': 400_000,
  '.webm': 1_000_000,
};
const NAME = /^(prop|struct|char|weapon|veh|fx|sfx|tex)_[a-z0-9]+(_[a-z0-9]+)*$/;

const errors: string[] = [];
const fail = (id: string, msg: string) => errors.push(`${id}: ${msg}`);

const hexOf = (c: Color) => `#${c.getHexString()}`;
/** Colour distance in linear RGB (enough to catch "this is team orange"). */
const near = (a: Color, hex: string, tol = 0.06) => {
  const b = new Color(hex);
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b) < tol;
};

const swatchHexes = new Set<string>();
for (const s of Object.values(Swatches)) {
  swatchHexes.add(new Color(s.color).getHexString());
  if ('team' in s && s.team) for (const t of s.team) swatchHexes.add(new Color(t).getHexString());
}

interface Row {
  id: string;
  category: string;
  tris: number;
  dc: number;
  mats: number;
  size: number;
  budget: (typeof ASSETS)[number]['budget'];
  team: boolean;
  description: string;
}
const rows: Row[] = [];
const ids = new Set<string>();

for (const def of ASSETS) {
  if (!NAME.test(def.id)) fail(def.id, 'name must be <category>_<snake_case>');
  if (!def.id.startsWith(`${def.category}_`))
    fail(def.id, `name must start with "${def.category}_"`);
  if (ids.has(def.id)) fail(def.id, 'duplicate id');
  ids.add(def.id);
  const mats = new MaterialLibrary();
  let obj;
  try {
    obj = def.build(mats);
  } catch (e) {
    fail(def.id, `recipe threw: ${(e as Error).message}`);
    continue;
  }
  if (obj.name !== def.id) fail(def.id, `built object is named "${obj.name}"`);
  const m = measure(obj);
  const size = Math.max(m.size.x, m.size.y, m.size.z);
  const b = def.budget;
  if (m.triangles > b.triangles) fail(def.id, `${m.triangles} triangles (budget ${b.triangles})`);
  if (m.drawCalls > b.drawCalls) fail(def.id, `${m.drawCalls} draw calls (budget ${b.drawCalls})`);
  if (m.materials.size > b.materials)
    fail(def.id, `${m.materials.size} materials (budget ${b.materials})`);
  if (size > b.maxSize)
    fail(def.id, `${size.toFixed(1)} m across (max ${b.maxSize} m): check units`);
  if (size < 0.05) fail(def.id, 'empty or microscopic');
  // Palette.
  obj.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const list: Material[] = Array.isArray(o.material) ? o.material : [o.material];
    for (const mat of list) {
      if (!(mat instanceof MeshStandardMaterial)) continue; // effects (holograms) are tinted at runtime
      const c = mat.color;
      if (!mat.userData.swatch) fail(def.id, `material "${mat.name}" is not from a swatch`);
      if (!swatchHexes.has(c.getHexString())) fail(def.id, `colour ${hexOf(c)} is off palette`);
      if (!def.team && TEAM_COLORS.some((t) => near(c, t)))
        fail(def.id, `uses a reserved team colour (${hexOf(c)}) but is not a team asset`);
      if (!def.id.includes('hazard') && near(c, HAZARD_COLOR))
        fail(def.id, 'uses the reserved hazard colour');
    }
  });
  rows.push({
    id: def.id,
    category: def.category,
    tris: Math.round(m.triangles),
    dc: m.drawCalls,
    mats: m.materials.size,
    size,
    budget: b,
    team: def.team,
    description: def.description,
  });
  mats.dispose();
}

// Sounds: render each recipe and check it.
const RATE = 48000;
interface SoundRow {
  id: string;
  bus: string;
  seconds: number;
  peak: number;
  rms: number;
  description: string;
}
const soundRows: SoundRow[] = [];
for (const def of SOUNDS) {
  if (!/^sfx_[a-z0-9]+(_[a-z0-9]+)*$/.test(def.id))
    fail(def.id, 'sound ids must be sfx_<snake_case>');
  if (ids.has(def.id)) fail(def.id, 'duplicate id');
  ids.add(def.id);
  let data: Float32Array;
  try {
    data = def.render(RATE);
  } catch (e) {
    fail(def.id, `recipe threw: ${(e as Error).message}`);
    continue;
  }
  let peak = 0;
  let sum = 0;
  let bad = false;
  for (const v of data) {
    if (!Number.isFinite(v)) bad = true;
    peak = Math.max(peak, Math.abs(v));
    sum += v * v;
  }
  const seconds = data.length / RATE;
  const rms = Math.sqrt(sum / Math.max(1, data.length));
  if (bad) fail(def.id, 'produces NaN or infinite samples');
  if (peak > 1) fail(def.id, `peaks at ${peak.toFixed(2)} (clips above 1.0)`);
  if (peak < 0.05) fail(def.id, `nearly silent (peak ${peak.toFixed(3)})`);
  if (seconds > def.maxSeconds)
    fail(def.id, `${seconds.toFixed(2)} s long (max ${def.maxSeconds} s)`);
  soundRows.push({ id: def.id, bus: def.bus, seconds, peak, rms, description: def.description });
}

// Imported files (none yet: the art pipeline accepts them from Sprint 6).
const imported: string[] = [];
if (existsSync(IMPORT)) {
  for (const f of readdirSync(IMPORT)) {
    if (f.startsWith('.') || f === 'README.md') continue;
    const ext = f.slice(f.lastIndexOf('.'));
    const base = f.slice(0, f.lastIndexOf('.'));
    const max = IMPORT_RULES[ext];
    if (!max) fail(f, `file type ${ext} is not accepted (${Object.keys(IMPORT_RULES).join(', ')})`);
    else if (statSync(join(IMPORT, f)).size > max) fail(f, `over ${max / 1e6} MB`);
    if (!NAME.test(base)) fail(f, 'name must be <category>_<snake_case>');
    imported.push(f);
  }
}

// Report.
const pct = (v: number, b: number) => `${Math.round((v / b) * 100)}%`;
const lines = [
  '# Asset report',
  '',
  'Generated by `npm run assets:report` from `packages/client/src/assets/manifest.ts`. Do not edit.',
  'Each asset is built from its recipe and measured; CI fails when one breaks its budget, its name',
  'or the palette (docs/ART_PIPELINE.md).',
  '',
  '| Asset | Triangles | Draw calls | Materials | Size (m) | Team | Description |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  ...rows.map(
    (r) =>
      `| \`${r.id}\` | ${r.tris} / ${r.budget.triangles} (${pct(r.tris, r.budget.triangles)}) | ${r.dc} / ${r.budget.drawCalls} | ${r.mats} / ${r.budget.materials} | ${r.size.toFixed(1)} | ${r.team ? 'yes' : ''} | ${r.description} |`,
  ),
  '',
  `${rows.length} assets, ${rows.reduce((s, r) => s + r.tris, 0)} triangles in total (one of each).`,
  '',
  '## Sounds',
  '',
  `Rendered at ${RATE / 1000} kHz from the recipes in \`packages/client/src/audio/sounds.ts\`.`,
  '',
  '| Sound | Bus | Length (s) | Peak | RMS | Description |',
  '| --- | --- | --- | --- | --- | --- |',
  ...soundRows.map(
    (r) =>
      `| \`${r.id}\` | ${r.bus} | ${r.seconds.toFixed(2)} | ${r.peak.toFixed(2)} | ${r.rms.toFixed(3)} | ${r.description} |`,
  ),
  '',
  '## Palette',
  '',
  '| Swatch | Colour | Team variants | Use |',
  '| --- | --- | --- | --- |',
  ...Object.entries(Swatches).map(
    ([n, s]) =>
      `| \`${n}\` | \`${s.color}\` | ${'team' in s && s.team ? s.team.map((t) => `\`${t}\``).join(' / ') : ''} | ${s.use} |`,
  ),
  '',
  `Imported files: ${imported.length ? imported.join(', ') : 'none'}.`,
  '',
];
const report = lines.join('\n');
const reportPath = join(ART, 'report.md');

for (const e of errors) console.error(`FAIL  ${e}`);
console.log(
  `${rows.length} assets and ${soundRows.length} sounds checked, ${errors.length} problem(s)`,
);
if (mode === 'check') {
  if (!existsSync(reportPath) || readFileSync(reportPath, 'utf8') !== report) {
    console.error('STALE art/report.md: run `npm run assets:report` and commit it');
    errors.push('stale report');
  }
} else {
  mkdirSync(ART, { recursive: true });
  writeFileSync(reportPath, report);
  console.log('wrote art/report.md');
}
if (errors.length) process.exit(1);
