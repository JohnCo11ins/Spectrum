import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  SphereGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Builder, recipeRng, type MaterialLibrary } from './kit.js';

/**
 * Farm props for Cluckstorm maps (ADR-0003): orchard trees, hay, scarecrows
 * and lantern posts, in the same chunky low-poly style as the snow props.
 * Each is sized in metres and sits on y = 0.
 */

/** Round orchard tree with apples: the farm's forest clusters. */
export function orchardTree(mats: MaterialLibrary, variant = 0): Group {
  const b = new Builder(mats);
  const rnd = recipeRng(1301 + variant * 17);
  const h = 4.5 + variant * 1.2;
  b.add(new CylinderGeometry(0.28, 0.42, h, 6), mats.get('bark'), [0, h / 2, 0]);
  const r = 2.6 + variant * 0.5;
  const puffs = 4 + variant;
  for (let i = 0; i < puffs; i++) {
    const a = (i / puffs) * Math.PI * 2 + rnd();
    const pr = r * (0.55 + rnd() * 0.3);
    b.add(
      new IcosahedronGeometry(pr, 0),
      mats.get(i % 2 ? 'leaf' : 'grassShade'),
      [Math.cos(a) * r * 0.45, h + rnd() * 1.2, Math.sin(a) * r * 0.45],
      [rnd(), rnd() * 6, rnd()],
    );
  }
  b.add(new IcosahedronGeometry(r * 0.8, 0), mats.get('leaf'), [0, h + r * 0.5, 0]);
  for (let i = 0; i < 7; i++) {
    const a = rnd() * Math.PI * 2;
    const y = h - 0.2 + rnd() * r * 0.9;
    b.add(new SphereGeometry(0.22, 5, 4), mats.get('apple'), [
      Math.cos(a) * r * 0.85,
      y,
      Math.sin(a) * r * 0.85,
    ]);
  }
  return b.build(`prop_orchard_${variant}`);
}

/** Hay: a round bale (variant 0) or a stack of square bales (variant 1). */
export function hayBale(mats: MaterialLibrary, variant = 0): Group {
  const b = new Builder(mats);
  if (variant === 0) {
    b.add(
      new CylinderGeometry(1.1, 1.1, 1.5, 10),
      mats.get('hay'),
      [0, 1.1, 0],
      [Math.PI / 2, 0, 0],
    );
    // Wrapped faces: slightly darker discs.
    for (const s of [-1, 1])
      b.add(
        new CylinderGeometry(0.85, 0.85, 0.06, 10),
        mats.get('wheat'),
        [0, 1.1, s * 0.76],
        [Math.PI / 2, 0, 0],
      );
  } else {
    const rnd = recipeRng(1401);
    const put = (x: number, y: number, z: number, yaw: number) => {
      b.add(new RoundedBoxGeometry(1.8, 0.9, 1, 1, 0.12), mats.get('hay'), [x, y, z], [0, yaw, 0]);
      b.add(new BoxGeometry(1.84, 0.08, 1.04), mats.get('bark'), [x - 0.4, y, z], [0, yaw, 0]);
    };
    put(-0.95, 0.45, 0, rnd() * 0.2);
    put(0.95, 0.45, 0.1, rnd() * 0.2);
    put(0, 1.35, 0.05, 0.1 + rnd() * 0.2);
  }
  return b.build(`prop_hay_${variant}`);
}

/** Scarecrow: the farm's landmark marker (replaces the cairn). */
export function scarecrow(mats: MaterialLibrary): Group {
  const b = new Builder(mats);
  b.add(new CylinderGeometry(0.1, 0.12, 3.6, 5), mats.get('bark'), [0, 1.8, 0]);
  b.add(
    new CylinderGeometry(0.08, 0.08, 2.6, 5),
    mats.get('bark'),
    [0, 2.7, 0],
    [0, 0, Math.PI / 2],
  );
  // Patched shirt and straw cuffs.
  b.add(new RoundedBoxGeometry(1.0, 1.1, 0.5, 1, 0.12), mats.get('sky'), [0, 2.4, 0]);
  b.add(new BoxGeometry(0.3, 0.3, 0.52), mats.get('apple'), [0.22, 2.2, 0.01]);
  for (const s of [-1, 1])
    b.add(new ConeGeometry(0.2, 0.4, 5), mats.get('hay'), [s * 1.35, 2.7, 0], [0, 0, s * 1.57]);
  // Sack head and a wide straw hat.
  b.add(new SphereGeometry(0.42, 7, 5), mats.get('wheat'), [0, 3.3, 0]);
  b.add(new CylinderGeometry(0.75, 0.75, 0.08, 9), mats.get('hay'), [0, 3.62, 0]);
  b.add(new CylinderGeometry(0.35, 0.42, 0.4, 9), mats.get('hay'), [0, 3.82, 0]);
  return b.build('prop_scarecrow');
}

/** Wooden post with a hanging lantern: lines the farmyard approaches (the farm's lamp post). */
export function lanternPost(mats: MaterialLibrary): Group {
  const b = new Builder(mats);
  b.add(new BoxGeometry(0.3, 4, 0.3), mats.get('wood'), [0, 2, 0]);
  b.add(new BoxGeometry(1.1, 0.22, 0.22), mats.get('wood'), [0.4, 3.9, 0]);
  b.add(new BoxGeometry(0.4, 0.5, 0.4), mats.get('trim'), [0.8, 3.4, 0]);
  b.add(new SphereGeometry(0.17, 6, 5), mats.get('glow', { emissive: 1.4 }), [0.8, 3.4, 0]);
  return b.build('prop_lantern_post');
}
