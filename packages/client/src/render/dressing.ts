import { themeFor, type Theme } from './themes.js';
import {
  BoxGeometry,
  ConeGeometry,
  SphereGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { LoadedMap, ResolvedBlock } from '@spectrum/core';
import { Builder, instance, recipeRng } from '../assets/kit.js';
import { gameMaterials as mats } from '../assets/shared.js';
import * as props from '../assets/props.js';
import * as farmProps from '../assets/farmProps.js';
import { Swatches, TEAM_COLORS } from '../assets/swatches.js';

/**
 * World dressing for a loaded map: base buildings in the structure style,
 * neutral blocks as rock formations, the Spire, and decorative scatter
 * (pines, boulders, ice, drifts, lamps, clouds), instanced so the whole map
 * costs a few dozen draw calls.
 *
 * Blocks keep their exact collision boxes (the server's); only their look
 * changes. Scatter is decorative and has no collision, so it stays away from
 * routes, bases and flight lines (docs/ART_PIPELINE.md, "Scatter rules").
 */
export interface Dressing {
  root: Group;
  /** Counts for the asset report and budgets. */
  stats: { blocks: number; scatter: Record<string, number> };
}

type T = [number, number, number, number, number];

/** Distance from (x, z) to a polyline. */
function distToLine(x: number, z: number, pts: readonly (readonly [number, number])[]): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i]!;
    const [bx, bz] = pts[i + 1]!;
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
}

function baseBlocks(blocks: readonly ResolvedBlock[], farm = false): Group {
  const b = new Builder(mats);
  // Farm bases are red barns with white trim and team-painted roofs (same collision boxes).
  const panel = mats.get(farm ? 'barnRed' : 'panel');
  const shade = mats.get(farm ? 'wood' : 'panelShade');
  const trim = mats.get(farm ? 'rockWarm' : 'trim');
  const white = mats.get('paintWhite');
  const paint = [mats.get('teamPaint', { team: 0 }), mats.get('teamPaint', { team: 1 })];
  const glow = [
    mats.get('teamGlow', { team: 0, emissive: 0.8 }),
    mats.get('teamGlow', { team: 1, emissive: 0.8 }),
  ];
  for (const k of blocks) {
    if (k.team === null) continue;
    const [w, h, d] = k.size;
    const [cx, cy, cz] = k.center;
    const rot: [number, number, number] = [0, k.yaw, 0];
    const r = Math.min(0.35, Math.min(w, h, d) * 0.2);
    b.add(new RoundedBoxGeometry(w, h, d, 2, r), h > 1.5 ? panel : shade, [cx, cy, cz], rot);
    const local = (x: number, y: number, z: number): [number, number, number] => {
      const c = Math.cos(k.yaw);
      const s = Math.sin(k.yaw);
      return [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    };
    if (h > 3 && w > 3 && d > 3) {
      // Team roof (bases read by colour from across the map), band under the roof line,
      // dark plinth, glowing strip.
      b.add(
        new RoundedBoxGeometry(w + 0.3, 0.45, d + 0.3, 1, 0.15),
        paint[k.team]!,
        local(0, h / 2 + 0.1, 0),
        rot,
      );
      b.add(
        new BoxGeometry(w + 0.12, Math.min(1, h * 0.08), d + 0.12),
        paint[k.team]!,
        local(0, h / 2 - Math.min(1.4, h * 0.12), 0),
        rot,
      );
      b.add(new BoxGeometry(w + 0.2, 0.5, d + 0.2), trim, local(0, -h / 2 + 0.25, 0), rot);
      b.add(
        new BoxGeometry(w + 0.14, 0.12, d + 0.14),
        glow[k.team]!,
        local(0, h / 2 - Math.min(2, h * 0.18), 0),
        rot,
      );
      // Team-painted corner posts: buildings read as Sunflare or Tidewave from any side.
      for (const [sx, sz] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ] as const) {
        b.add(
          new BoxGeometry(0.7, h - 0.6, 0.7),
          farm ? white : paint[k.team]!,
          local(sx * (w / 2 - 0.2), 0.05, sz * (d / 2 - 0.2)),
          rot,
        );
      }
      // Recessed panels along the long faces, every other one in team paint.
      const along = w >= d;
      const len = along ? w : d;
      const n = Math.max(1, Math.floor(len / 4.5));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n - 0.5;
        for (const side of [-1, 1]) {
          const off = (along ? d : w) / 2 + 0.03;
          const p = along ? local(t * len, -0.4, side * off) : local(side * off, -0.4, t * len);
          if (farm) {
            // Barn-door cross bracing over each panel.
            const pw = len / n - 0.8;
            const ph = h * 0.45;
            const diag = Math.hypot(pw, ph);
            for (const s2 of [-1, 1])
              b.add(
                new BoxGeometry(diag, 0.35, 0.1),
                white,
                along
                  ? local(t * len, -0.4, side * (off + 0.05))
                  : local(side * (off + 0.05), -0.4, t * len),
                [0, k.yaw + (along ? 0 : Math.PI / 2), s2 * Math.atan2(ph, pw)],
              );
          }
          b.add(
            new BoxGeometry(along ? len / n - 0.8 : 0.06, h * 0.45, along ? 0.06 : len / n - 0.8),
            i % 2 === 1 && n > 2 ? paint[k.team]! : shade,
            p,
            rot,
          );
        }
      }
    } else if (h > 1.5 && Math.max(w, d) > 1.5) {
      b.add(
        new BoxGeometry(w + 0.08, 0.3, d + 0.08),
        paint[k.team]!,
        local(0, h / 2 - 0.4, 0),
        rot,
      );
    } else if (w < 2 && d < 2 && h > 3) {
      // Pillars: dark caps.
      b.add(new BoxGeometry(w + 0.2, 0.3, d + 0.2), trim, local(0, h / 2 - 0.15, 0), rot);
      b.add(new BoxGeometry(w + 0.2, 0.3, d + 0.2), trim, local(0, -h / 2 + 0.15, 0), rot);
    }
  }
  return b.build('bases');
}

/** Neutral blocks: rock formations that fill the collision box (Spire: crystal tower). */
function neutralBlocks(blocks: readonly ResolvedBlock[], farm = false): Group {
  const b = new Builder(mats);
  const g = new Group();
  for (const k of blocks) {
    if (k.team !== null) continue;
    const [w, h, d] = k.size;
    const [cx, cy, cz] = k.center;
    const rnd = recipeRng(Math.round(cx * 7 + cz * 13));
    if (farm) {
      farmBlock(b, k);
      continue;
    }
    if (k.name === 'Spire') {
      b.add(
        new CylinderGeometry(w * 0.42, w * 0.62, h, 6),
        mats.get('rock'),
        [cx, cy, cz],
        [0, k.yaw, 0],
      );
      for (let i = 0; i < 5; i++)
        b.add(
          new CylinderGeometry(w * 0.66, w * 0.66, 0.6, 6),
          mats.get('rockWarm'),
          [cx, cy - h / 2 + 6 + i * 11, cz],
          [0, k.yaw, 0],
        );
      const crown = props.spireCrown(mats);
      crown.position.set(cx, cy + h / 2, cz);
      g.add(crown);
      continue;
    }
    if (h < 6 && Math.max(w, d) > h * 2) {
      // Walls and gates: stacked slabs with a snow top.
      b.add(
        new RoundedBoxGeometry(w, h, d, 2, Math.min(0.6, h * 0.2)),
        mats.get('rockWarm'),
        [cx, cy, cz],
        [0, k.yaw, 0],
      );
      b.add(
        new RoundedBoxGeometry(w * 1.02, 0.5, d * 1.1, 1, 0.2),
        mats.get('snow'),
        [cx, cy + h / 2 + 0.1, cz],
        [0, k.yaw, 0],
      );
      continue;
    }
    // Rock pillar: a faceted core filling the box, plus a few chunks and a snow cap.
    b.add(
      new DodecahedronGeometry(0.5, 0),
      mats.get('rock'),
      [cx, cy, cz],
      [0, k.yaw + rnd(), 0],
      [w * 1.15, h * 1.02, d * 1.15],
    );
    for (let i = 0; i < 3; i++) {
      const a = rnd() * Math.PI * 2;
      const s = Math.min(w, d) * (0.4 + rnd() * 0.3);
      b.add(
        new DodecahedronGeometry(0.5, 0),
        mats.get(i % 2 ? 'rockDark' : 'rockWarm'),
        [
          cx + Math.cos(a) * w * 0.5,
          cy - h / 2 + s * 0.4 + rnd() * h * 0.5,
          cz + Math.sin(a) * d * 0.5,
        ],
        [rnd(), rnd() * 6, rnd()],
        s,
      );
    }
    b.add(
      new DodecahedronGeometry(0.5, 0),
      mats.get('snow'),
      [cx, cy + h / 2, cz],
      [0, rnd() * 6, 0],
      [w * 0.9, Math.min(2, h * 0.15), d * 0.9],
    );
  }
  g.add(b.build('neutral'));
  return g;
}

/**
 * Farm look for a neutral block, filling its collision box: a windmill (tall
 * and thin, or named so), a silo (tall), a wall of square hay bales (low and
 * long), or a haystack.
 */
function farmBlock(b: Builder, k: ResolvedBlock): void {
  const [w, h, d] = k.size;
  const [cx, cy, cz] = k.center;
  const rot: [number, number, number] = [0, k.yaw, 0];
  const r = Math.min(w, d) / 2;
  const local = (x: number, y: number, z: number): [number, number, number] => {
    const c = Math.cos(k.yaw);
    const s = Math.sin(k.yaw);
    return [cx + x * c + z * s, cy + y, cz - x * s + z * c];
  };
  const name = k.name.toLowerCase();
  if (name.includes('windmill') || (h > 2 * Math.max(w, d) && h > 20)) {
    b.add(
      new CylinderGeometry(r * 0.72, r * 1.05, h, 8),
      mats.get('paintWhite'),
      [cx, cy, cz],
      rot,
    );
    for (const y of [-0.3, 0.1])
      b.add(
        new CylinderGeometry(r * (0.9 - y * 0.3), r * (0.92 - y * 0.3), 0.6, 8),
        mats.get('barnRed'),
        [cx, cy + y * h, cz],
        rot,
      );
    b.add(
      new ConeGeometry(r * 0.95, r * 1.2, 8),
      mats.get('barnRed'),
      [cx, cy + h / 2 + r * 0.6, cz],
      rot,
    );
    // Sails on the side facing the map centre (decorative, outside the box).
    const toward = Math.atan2(-cx, -cz) - k.yaw;
    const fx = Math.sin(toward);
    const fz = Math.cos(toward);
    const hub = local(fx * (r + 0.8), h * 0.38, fz * (r + 0.8));
    const yaw = k.yaw + toward;
    b.add(new CylinderGeometry(0.7, 0.7, 1.4, 8), mats.get('trim'), hub, [Math.PI / 2, yaw, 0]);
    const len = h * 0.42;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const ox = Math.cos(a) * len * 0.5;
      const oy = Math.sin(a) * len * 0.5;
      const p: [number, number, number] = [
        hub[0] + Math.cos(yaw) * ox,
        hub[1] + oy,
        hub[2] - Math.sin(yaw) * ox,
      ];
      b.add(new BoxGeometry(len, 0.35, 0.3), mats.get('wood'), p, [0, yaw, a], [1, 1, 1]);
      b.add(new BoxGeometry(len * 0.8, 2.2, 0.15), mats.get('paintWhite'), p, [0, yaw, a]);
    }
    return;
  }
  if (name.includes('silo') || h > 1.4 * Math.max(w, d)) {
    b.add(new CylinderGeometry(r, r, h, 12), mats.get('metal'), [cx, cy, cz], rot);
    for (let i = 1; i < 4; i++)
      b.add(
        new CylinderGeometry(r * 1.03, r * 1.03, 0.5, 12),
        mats.get('barnRed'),
        [cx, cy - h / 2 + (i / 4) * h, cz],
        rot,
      );
    b.add(
      new SphereGeometry(r, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      mats.get('metal'),
      [cx, cy + h / 2, cz],
      rot,
    );
    return;
  }
  if (h < 6 && Math.max(w, d) > h * 2) {
    // Wall of square hay bales: straw block, twine bands, layers.
    b.add(
      new RoundedBoxGeometry(w, h, d, 2, Math.min(0.3, h * 0.1)),
      mats.get('hay'),
      [cx, cy, cz],
      rot,
    );
    const along = w >= d;
    const len = along ? w : d;
    for (let i = 1; i < Math.round(len / 2); i++) {
      const t = (i / Math.round(len / 2) - 0.5) * len;
      b.add(
        new BoxGeometry(along ? 0.1 : w + 0.06, h + 0.04, along ? d + 0.06 : 0.1),
        mats.get('wheat'),
        along ? local(t, 0, 0) : local(0, 0, t),
        rot,
      );
    }
    for (let y = 1; y < Math.floor(h); y++)
      b.add(
        new BoxGeometry(w + 0.05, 0.08, d + 0.05),
        mats.get('bark'),
        local(0, -h / 2 + y, 0),
        rot,
      );
    return;
  }
  // Haystack: a squat straw drum with a rounded top.
  b.add(
    new CylinderGeometry(r * 1.05, r * 1.15, h * 0.6, 10),
    mats.get('hay'),
    [cx, cy - h * 0.2, cz],
    rot,
  );
  b.add(
    new SphereGeometry(r * 1.05, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    mats.get('wheat'),
    [cx, cy + h * 0.1, cz],
    rot,
    [1, (h * 0.4) / (r * 1.05), 1],
  );
}

/**
 * Paved plaza under each base: a terrain-hugging grid mesh, panel-grey with a
 * team border and a path from the flag pad outwards.
 */
function plazas(map: LoadedMap, farm = false): Group {
  const g = new Group();
  const hf = map.terrain;
  for (const base of map.def.bases) {
    const [bx, bz] = base.center;
    const r = 78;
    const n = 40;
    const pts: number[] = [];
    const idx: number[] = [];
    // Rounded square in polar steps: radius shrinks toward the corners less than a circle.
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const u = (i / n) * 2 - 1;
        const v = (j / n) * 2 - 1;
        const x = bx + u * r;
        const z = bz + v * r * 0.75;
        pts.push(x, hf.sample(x, z) + 0.06, z);
      }
    }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
      }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pts, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const team = base.team;
    const mat = new MeshStandardMaterial({
      roughness: 0.7,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const panel = new Color(farm ? Swatches.soil.color : Swatches.panelShade.color).multiplyScalar(
      farm ? 0.75 : 1,
    );
    const stripe = new Color(TEAM_COLORS[team]);
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uCentre = { value: [bx, bz] };
      sh.uniforms.uPanel = { value: panel };
      sh.uniforms.uStripe = { value: stripe };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vXZ;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvXZ = (modelMatrix * vec4(transformed, 1.0)).xz;',
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec2 vXZ;\nuniform vec2 uCentre;\nuniform vec3 uPanel, uStripe;',
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           vec2 q = (vXZ - uCentre) / vec2(${r.toFixed(1)}, ${(r * 0.75).toFixed(1)});
           float edge = max(abs(q.x), abs(q.y));
           // Tiles: 4 m grid of thin seams.
           vec2 t = abs(fract(vXZ / 4.0) - 0.5);
           float seam = smoothstep(0.47, 0.5, max(t.x, t.y)) * ${farm ? '0.0' : '1.0'};
           vec3 c = uPanel * (0.96 - seam * 0.12);
           // Team border band and a centre path along z.
           c = mix(c, uStripe, smoothstep(0.86, 0.88, edge) * (1.0 - smoothstep(0.93, 0.95, edge)));
           c = mix(c, uStripe * 0.9 + 0.1, step(abs(vXZ.x - uCentre.x), 1.2) * 0.75);
           diffuseColor.rgb = c;
           // Fade the outer rim into the snow.
           if (edge > 0.985) discard;`,
        );
    };
    const mesh = new Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = `plaza_${team}`;
    g.add(mesh);
  }
  return g;
}

export function createDressing(
  map: LoadedMap,
  density = 1,
  scatterTheme: Theme['scatter'] = themeFor('frost').scatter,
): Dressing {
  const root = new Group();
  root.name = 'dressing';
  const farm = !!scatterTheme.farm;
  root.add(baseBlocks(map.blocks, farm), neutralBlocks(map.blocks, farm));
  if (map.def.modes?.includes('ctf')) root.add(plazas(map, farm));
  const hf = map.terrain;
  const half = map.def.terrain.size / 2;
  const border = map.def.terrain.border?.width ?? 0;
  // Keep-out lines: bot routes (the main flight lines), ski runs, trenches.
  const lines: (readonly (readonly [number, number])[])[] = [];
  for (const r of map.def.botRoutes ?? []) lines.push(r.points);
  for (const f of map.def.terrain.features)
    if ('points' in f && Array.isArray(f.points)) lines.push(f.points as [number, number][]);
  const bases = map.def.bases.map((b) => b.center);
  const marks = (map.def.landmarks ?? []).map((l) => [l.x, l.z] as const);
  const rnd = recipeRng(map.checksum >>> 0);
  const slope = (x: number, z: number) => {
    const e = 2;
    const dx = (hf.sample(x + e, z) - hf.sample(x - e, z)) / (2 * e);
    const dz = (hf.sample(x, z + e) - hf.sample(x, z - e)) / (2 * e);
    return Math.atan(Math.hypot(dx, dz)) * (180 / Math.PI);
  };
  const clear = (x: number, z: number, route: number, base: number) =>
    lines.every((l) => distToLine(x, z, l) > route) &&
    bases.every(([bx, bz]) => Math.hypot(x - bx, z - bz) > base) &&
    marks.every(([lx, lz]) => Math.hypot(x - lx, z - lz) > 25);
  const scatter: Record<string, T[]> = {};
  const put = (id: string, t: T) => (scatter[id] ??= []).push(t);
  // Clustered forests: pick cluster centres, then trees around each.
  const clusters = Math.round(110 * density * scatterTheme.forest);
  for (let c = 0; c < clusters; c++) {
    const cx = (rnd() * 2 - 1) * (half - 40);
    const cz = (rnd() * 2 - 1) * (half - 40);
    const n = 10 + Math.floor(rnd() * 18);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * 45;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (Math.abs(x) > half - 10 || Math.abs(z) > half - 10) continue;
      const inBorder = Math.max(Math.abs(x), Math.abs(z)) > half - border;
      if (slope(x, z) > 30 || !clear(x, z, inBorder ? 20 : 55, 140)) continue;
      put(`prop_${farm ? 'orchard' : 'pine'}_${Math.floor(rnd() * 3)}`, [
        x,
        hf.sample(x, z) - 0.4,
        z,
        rnd() * 6.28,
        0.8 + rnd() * 0.6,
      ]);
    }
  }
  // Boulders and ice: singles, on slopes and in the open.
  for (let i = 0; i < 260 * density; i++) {
    const x = (rnd() * 2 - 1) * (half - 20);
    const z = (rnd() * 2 - 1) * (half - 20);
    const s = slope(x, z);
    if (!clear(x, z, 35, 110)) continue;
    const y = hf.sample(x, z);
    if (farm) {
      // Hay bales in the open fields; no snowy boulders on a farm.
      if (s < 12 && rnd() < 0.55)
        put(`prop_hay_${rnd() < 0.7 ? 0 : 1}`, [x, y - 0.05, z, rnd() * 6.28, 0.9 + rnd() * 0.4]);
      continue;
    }
    if (s > 18 && s < 45)
      put(`prop_boulder_${Math.floor(rnd() * 3)}`, [
        x,
        y - 0.8,
        z,
        rnd() * 6.28,
        0.7 + rnd() * 0.8,
      ]);
    else if (s < 10 && rnd() < scatterTheme.shards)
      put(`prop_${scatterTheme.shardSwatch}_shards_${Math.floor(rnd() * 2)}`, [
        x,
        y,
        z,
        rnd() * 6.28,
        0.8 + rnd() * 0.6,
      ]);
    else if (s < 14 && rnd() < scatterTheme.drifts)
      put(`prop_snow_drift_${Math.floor(rnd() * 2)}`, [x, y, z, rnd() * 6.28, 0.8 + rnd() * 0.7]);
  }
  // Lamps along each base's approach (both sides of the line from the flag outwards).
  for (const [bx, bz] of bases) {
    // Toward the map centre, whichever way the bases face.
    const len = Math.hypot(bx, bz) || 1;
    const ux = -bx / len;
    const uz = -bz / len;
    for (let i = 0; i < 6; i++) {
      for (const side of [-1, 1]) {
        const along = 70 + i * 22;
        const x = bx + ux * along - uz * side * 14;
        const z = bz + uz * along + ux * side * 14;
        put(farm ? 'prop_lantern_post' : 'prop_lamp_post', [x, hf.sample(x, z), z, 0, 1]);
      }
    }
  }
  // Cairns at landmarks without a block.
  for (const [lx, lz] of marks) {
    const near = map.blocks.some((k) => Math.hypot(k.center[0] - lx, k.center[2] - lz) < 30);
    if (!near)
      put(farm ? 'prop_scarecrow' : 'prop_cairn', [
        lx + 8,
        hf.sample(lx + 8, lz),
        lz,
        rnd() * 6.28,
        1.2,
      ]);
  }
  // Clouds: a ring of big low-poly puffs over the map.
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rnd() * 0.2;
    const r = half * (0.7 + rnd() * 0.9);
    put(`prop_cloud_${i % 2}`, [
      Math.cos(a) * r,
      380 + rnd() * 160,
      Math.sin(a) * r,
      rnd() * 6.28,
      1 + rnd() * 1.2,
    ]);
  }
  const counts: Record<string, number> = {};
  const builders: Record<string, () => Object3D> = {
    prop_pine_0: () => props.pineTree(mats, 0),
    prop_pine_1: () => props.pineTree(mats, 1),
    prop_pine_2: () => props.pineTree(mats, 2),
    prop_boulder_0: () => props.boulder(mats, 0),
    prop_boulder_1: () => props.boulder(mats, 1),
    prop_boulder_2: () => props.boulder(mats, 2),
    prop_ice_shards_0: () => props.iceShards(mats, 0),
    prop_ice_shards_1: () => props.iceShards(mats, 1),
    prop_crystal_shards_0: () => props.crystalShards(mats, 0),
    prop_crystal_shards_1: () => props.crystalShards(mats, 1),
    prop_snow_drift_0: () => props.snowDrift(mats, 0),
    prop_snow_drift_1: () => props.snowDrift(mats, 1),
    prop_lamp_post: () => props.lampPost(mats),
    prop_cairn: () => props.cairn(mats),
    prop_cloud_0: () => props.cloudPuff(mats, 0),
    prop_cloud_1: () => props.cloudPuff(mats, 1),
    prop_orchard_0: () => farmProps.orchardTree(mats, 0),
    prop_orchard_1: () => farmProps.orchardTree(mats, 1),
    prop_orchard_2: () => farmProps.orchardTree(mats, 2),
    prop_hay_0: () => farmProps.hayBale(mats, 0),
    prop_hay_1: () => farmProps.hayBale(mats, 1),
    prop_scarecrow: () => farmProps.scarecrow(mats),
    prop_lantern_post: () => farmProps.lanternPost(mats),
  };
  for (const [id, list] of Object.entries(scatter)) {
    const asset = builders[id]!() as Group;
    const inst = instance(asset, list);
    if (id.startsWith('prop_cloud')) inst.traverse((o) => (o.castShadow = false));
    root.add(inst);
    counts[id] = list.length;
  }
  return { root, stats: { blocks: map.blocks.length, scatter: counts } };
}
