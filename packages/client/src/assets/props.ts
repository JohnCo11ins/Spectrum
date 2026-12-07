import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Group,
  IcosahedronGeometry,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Builder, recipeRng, type MaterialLibrary } from './kit.js';

/**
 * Environment props for Frostline (and every snow map after it): chunky,
 * faceted, pastel. Each is sized in metres and sits on y = 0.
 */

/** Displace a geometry's vertices a little, deterministically (organic rocks). */
function lumpy(geo: BufferGeometry, seed: number, amount: number): BufferGeometry {
  const rnd = recipeRng(seed);
  const pos = geo.attributes.position!;
  // Same displacement for vertices at the same position, so faces stay closed.
  const seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let d = seen.get(key);
    if (!d)
      seen.set(key, (d = [(rnd() - 0.5) * amount, (rnd() - 0.5) * amount, (rnd() - 0.5) * amount]));
    pos.setXYZ(i, pos.getX(i) + d[0], pos.getY(i) + d[1], pos.getZ(i) + d[2]);
  }
  geo.computeVertexNormals();
  return geo;
}

export function pineTree(mats: MaterialLibrary, variant = 0): Group {
  const b = new Builder(mats);
  const rnd = recipeRng(101 + variant * 7);
  const h = 9 + variant * 2.5;
  b.add(new CylinderGeometry(0.28, 0.42, h * 0.35, 6), mats.get('bark'), [0, h * 0.17, 0]);
  const tiers = 4 + (variant % 2);
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const r = (1 - t * 0.75) * (2.6 + variant * 0.3);
    const y = h * 0.22 + t * h * 0.68;
    const tier = new ConeGeometry(r, h * 0.32, 7, 1);
    b.add(tier, mats.get(i % 2 ? 'pine' : 'pineDark'), [0, y + h * 0.12, 0], [0, rnd() * 3, 0]);
    // Snow cap on each tier's shoulders.
    b.add(
      new ConeGeometry(r * 0.72, h * 0.1, 7, 1),
      mats.get('snow'),
      [0, y + h * 0.2, 0],
      [0, rnd() * 3, 0],
    );
  }
  return b.build(`prop_pine_${variant}`);
}

export function boulder(mats: MaterialLibrary, variant = 0): Group {
  const b = new Builder(mats);
  const rnd = recipeRng(301 + variant * 13);
  const s = 2.2 + variant * 1.1;
  b.add(
    lumpy(new DodecahedronGeometry(s, 1), 31 + variant, s * 0.35),
    mats.get(variant % 2 ? 'rockWarm' : 'rock'),
    [0, s * 0.55, 0],
    [rnd(), rnd() * 6, rnd()],
    [1.25, 0.8, 1],
  );
  b.add(
    lumpy(new DodecahedronGeometry(s * 0.55, 0), 41 + variant, s * 0.2),
    mats.get('rockDark'),
    [s * 0.9, s * 0.25, s * 0.3],
    [rnd(), rnd() * 6, 0],
  );
  // Snow blanket on top.
  b.add(
    lumpy(
      new SphereGeometry(s * 0.95, 9, 4, 0, Math.PI * 2, 0, Math.PI * 0.32),
      51 + variant,
      s * 0.1,
    ),
    mats.get('snow'),
    [0, s * 0.62, 0],
    [0, 0, 0],
    [1.25, 0.9, 1],
  );
  return b.build(`prop_boulder_${variant}`);
}

/** Lavender crystal outcrop on a dark rock base (Duskreach): the ice cluster's sibling. */
export function crystalShards(mats: MaterialLibrary, variant = 0): Group {
  const b = new Builder(mats);
  const rnd = recipeRng(911 + variant * 23);
  const n = 4 + variant * 3;
  for (let i = 0; i < n; i++) {
    const h = 2.5 + rnd() * 4.5;
    const a = rnd() * Math.PI * 2;
    const r = i === 0 ? 0 : 0.8 + rnd() * 1.4;
    b.add(
      new OctahedronGeometry(0.65, 0),
      mats.get(i % 4 === 0 ? 'sky' : 'crystal', { emissive: 0.14 }),
      [Math.cos(a) * r, h * 0.45, Math.sin(a) * r],
      [(rnd() - 0.5) * 0.5, rnd() * 3, (rnd() - 0.5) * 0.5],
      [0.7 + rnd() * 0.5, h, 0.7 + rnd() * 0.5],
    );
  }
  b.add(
    lumpy(new SphereGeometry(2.6, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), 77 + variant, 0.45),
    mats.get('rockDark'),
    [0, -0.2, 0],
    [0, 0, 0],
    [1, 0.4, 1],
  );
  return b.build(`prop_crystal_shards_${variant}`);
}

export function iceShards(mats: MaterialLibrary, variant = 0): Group {
  const b = new Builder(mats);
  const rnd = recipeRng(501 + variant * 17);
  const n = 5 + variant * 2;
  for (let i = 0; i < n; i++) {
    const h = 2 + rnd() * 5;
    const a = rnd() * Math.PI * 2;
    const r = i === 0 ? 0 : 0.8 + rnd() * 1.6;
    b.add(
      new OctahedronGeometry(0.7, 0),
      mats.get(i % 3 === 0 ? 'crystal' : 'ice', { emissive: 0.08 }),
      [Math.cos(a) * r, h * 0.45, Math.sin(a) * r],
      [(rnd() - 0.5) * 0.6, rnd() * 3, (rnd() - 0.5) * 0.6],
      [0.6 + rnd() * 0.4, h, 0.6 + rnd() * 0.4],
    );
  }
  b.add(
    lumpy(new SphereGeometry(2.4, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), 61 + variant, 0.4),
    mats.get('snowShade'),
    [0, -0.2, 0],
    [0, 0, 0],
    [1, 0.35, 1],
  );
  return b.build(`prop_ice_shards_${variant}`);
}

export function snowDrift(mats: MaterialLibrary, variant = 0): Group {
  const b = new Builder(mats);
  b.add(
    lumpy(new SphereGeometry(4, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), 71 + variant, 0.8),
    mats.get('snow'),
    [0, -0.3, 0],
    [0, variant, 0],
    [1.6, 0.35, 1],
  );
  return b.build(`prop_snow_drift_${variant}`, false);
}

/** Stacked-stone trail marker: a landmark you can steer by. */
export function cairn(mats: MaterialLibrary): Group {
  const b = new Builder(mats);
  const rnd = recipeRng(901);
  let y = 0;
  for (let i = 0; i < 6; i++) {
    const s = 2.2 - i * 0.28;
    const h = s * 0.55;
    b.add(
      lumpy(new DodecahedronGeometry(1, 0), 91 + i, 0.25),
      mats.get(i % 2 ? 'rockWarm' : 'rock'),
      [(rnd() - 0.5) * 0.4, y + h * 0.5, (rnd() - 0.5) * 0.4],
      [0, rnd() * 6, 0],
      [s, h, s],
    );
    y += h * 0.85;
  }
  b.add(new CylinderGeometry(0.08, 0.08, 3, 5), mats.get('bark'), [0, y + 1.4, 0]);
  b.add(new BoxGeometry(1.4, 0.8, 0.05), mats.get('peach'), [0.72, y + 2.4, 0]);
  return b.build('prop_cairn');
}

/** Lamp post with a warm glow: lines the base approaches. */
export function lampPost(mats: MaterialLibrary): Group {
  const b = new Builder(mats);
  b.add(new CylinderGeometry(0.12, 0.18, 4.5, 6), mats.get('trim'), [0, 2.25, 0]);
  b.add(new RoundedBoxGeometry(0.9, 0.3, 0.9, 1, 0.08), mats.get('trim'), [0, 4.6, 0]);
  b.add(new SphereGeometry(0.32, 8, 6), mats.get('glow', { emissive: 1.4 }), [0, 4.35, 0]);
  return b.build('prop_lamp_post');
}

/** The Spire's crystal crown: the map's centre landmark, visible from both bases. */
export function spireCrown(mats: MaterialLibrary): Group {
  const b = new Builder(mats);
  b.add(
    new OctahedronGeometry(4, 0),
    mats.get('crystal', { emissive: 0.35 }),
    [0, 6, 0],
    [0, 0, 0],
    [1, 2.2, 1],
  );
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    b.add(
      new OctahedronGeometry(1.4, 0),
      mats.get('ice', { emissive: 0.2 }),
      [Math.cos(a) * 4, 2.5, Math.sin(a) * 4],
      [Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5],
      [1, 2.4, 1],
    );
  }
  b.add(
    new TorusGeometry(6, 0.35, 6, 24),
    mats.get('mint', { emissive: 0.5 }),
    [0, 4, 0],
    [Math.PI / 2, 0, 0],
  );
  return b.build('prop_spire_crown');
}

/** Low-poly stylized cloud puff for the skybox layer (far away, no shadows). */
export function cloudPuff(mats: MaterialLibrary, variant = 0): Group {
  const b = new Builder(mats);
  const rnd = recipeRng(1101 + variant);
  for (let i = 0; i < 5; i++) {
    const r = 18 + rnd() * 16;
    b.add(
      new IcosahedronGeometry(r, 1),
      mats.get('snow'),
      [(i - 2) * 22, rnd() * 10, (rnd() - 0.5) * 20],
      [0, 0, 0],
      [1, 0.6, 1],
    );
  }
  return b.build(`prop_cloud_${variant}`, false);
}
