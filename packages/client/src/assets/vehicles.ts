import {
  BoxGeometry,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Object3D,
  SphereGeometry,
  TorusGeometry,
  type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Builder, type MaterialLibrary } from './kit.js';

/**
 * Vehicles (Sprint 7). Same recipe rules as structures: primitives and named
 * swatches, team paint on the panels players read from a distance, and a
 * per-vehicle `glow` material the view drives (engine glow brightens with
 * boost, dims when the vehicle is hurt, goes dark on a wreck).
 *
 * Local space matches the simulation: origin at the bottom centre of the hull,
 * forward is -Z, right is +X. Sizes follow DT_Vehicles (length, 2 x radius,
 * height) so what you see is what collides.
 */
export interface VehicleAsset {
  root: Group;
  /** Exhaust points (thrust particles stream backwards from here). */
  exhausts: Object3D[];
  /** Hover pads (Skimmer): snow spray under these when close to the ground. */
  pads: Object3D[];
  /** Spinning parts (ducted fans). */
  spinners: Group[];
  /** Gunner turret (Ferry): yaw group and pitch group. */
  head: Group | null;
  barrel: Group | null;
  /** Height of the floating health bar. */
  barY: number;
}

const point = (name: string, x: number, y: number, z: number) => {
  const o = new Object3D();
  o.name = name;
  o.position.set(x, y, z);
  return o;
};

const group = (name: string) => {
  const g = new Group();
  g.name = name;
  return g;
};

const HALF = Math.PI / 2;

/** Skimmer: a one-seat hover bike, open saddle, two side pods and a rear thruster. */
export function skimmer(mats: MaterialLibrary, team: 0 | 1, glow: Material): VehicleAsset {
  const b = new Builder(mats);
  const paint = mats.get('teamPaint', { team });
  // Body: a long rounded hull, nose low, tail high.
  b.add(new RoundedBoxGeometry(0.9, 0.45, 2.3, 3, 0.2), mats.get('panel'), [0, 0.38, 0]);
  b.add(new RoundedBoxGeometry(0.7, 0.3, 1.0, 2, 0.14), paint, [0, 0.62, -0.55], [-0.18, 0, 0]);
  // Saddle and grips.
  b.add(new RoundedBoxGeometry(0.5, 0.16, 0.8, 2, 0.07), mats.get('trim'), [0, 0.66, 0.3]);
  b.add(
    new CylinderGeometry(0.035, 0.035, 0.9, 6),
    mats.get('metal'),
    [0, 0.92, -0.62],
    [0, 0, HALF],
  );
  b.add(new CylinderGeometry(0.04, 0.04, 0.38, 6), mats.get('metal'), [0, 0.76, -0.62]);
  // Small windscreen.
  b.add(new BoxGeometry(0.55, 0.3, 0.04), mats.get('sky'), [0, 0.92, -0.85], [-0.5, 0, 0]);
  // Side pods with team stripes.
  for (const x of [-0.82, 0.82]) {
    b.add(
      new CapsuleGeometry(0.2, 1.2, 3, 8),
      mats.get('panelShade'),
      [x, 0.3, -0.1],
      [HALF, 0, 0],
    );
    b.add(new BoxGeometry(0.06, 0.12, 1.1), paint, [x + Math.sign(x) * 0.19, 0.34, -0.1]);
    b.add(new BoxGeometry(0.42, 0.08, 0.4), mats.get('trim'), [x * 0.6, 0.3, -0.1]);
  }
  // Rear thruster housing.
  b.add(new CylinderGeometry(0.26, 0.3, 0.4, 10), mats.get('trim'), [0, 0.52, 1.18], [HALF, 0, 0]);
  const root = b.build('veh_skimmer');
  const glowParts = new Builder(mats)
    .add(new CylinderGeometry(0.2, 0.2, 0.05, 10), glow, [0, 0.52, 1.39], [HALF, 0, 0])
    .add(new BoxGeometry(0.3, 0.04, 1.0), glow, [-0.82, 0.08, -0.1])
    .add(new BoxGeometry(0.3, 0.04, 1.0), glow, [0.82, 0.08, -0.1])
    .build('glow', false);
  root.add(glowParts);
  const exhausts = [point('exhaust', 0, 0.52, 1.45)];
  const pads = [point('pad', -0.82, 0, -0.1), point('pad', 0.82, 0, -0.1)];
  root.add(...exhausts, ...pads);
  return { root, exhausts, pads, spinners: [], head: null, barrel: null, barY: 2.4 };
}

/** Swift: a one-seat light fighter: closed canopy, swept wings, twin engines, nose guns. */
export function swift(mats: MaterialLibrary, team: 0 | 1, glow: Material): VehicleAsset {
  const b = new Builder(mats);
  const paint = mats.get('teamPaint', { team });
  // Fuselage: a capsule lying along Z, a cone nose.
  b.add(new CapsuleGeometry(0.55, 2.6, 4, 12), mats.get('panel'), [0, 0.75, 0.2], [HALF, 0, 0]);
  b.add(new ConeGeometry(0.55, 1.1, 12), mats.get('panel'), [0, 0.75, -1.95], [-HALF, 0, 0]);
  b.add(new CylinderGeometry(0.57, 0.57, 0.5, 12), paint, [0, 0.75, -1.0], [HALF, 0, 0]);
  // Canopy and cockpit rim.
  b.add(
    new SphereGeometry(0.46, 12, 8, 0, Math.PI * 2, 0, HALF),
    mats.get('sky'),
    [0, 1.12, -0.55],
    [0, 0, 0],
    [1, 0.85, 1.9],
  );
  b.add(
    new TorusGeometry(0.47, 0.05, 4, 16),
    mats.get('trim'),
    [0, 1.12, -0.55],
    [HALF, 0, 0],
    [1, 1.9, 1],
  );
  // Swept wings with team tips.
  for (const s of [-1, 1]) {
    b.add(
      new BoxGeometry(1.35, 0.1, 1.2),
      mats.get('panelShade'),
      [s * 0.95, 0.62, 0.65],
      [0, s * 0.42, 0],
    );
    b.add(new BoxGeometry(0.22, 0.12, 0.8), paint, [s * 1.55, 0.62, 1.05], [0, s * 0.42, 0]);
    // Engines under the wing roots.
    b.add(
      new CylinderGeometry(0.24, 0.28, 1.3, 10),
      mats.get('trim'),
      [s * 0.62, 0.48, 1.35],
      [HALF, 0, 0],
    );
    // Nose guns.
    b.add(
      new CylinderGeometry(0.05, 0.05, 0.8, 6),
      mats.get('metal'),
      [s * 0.35, 0.5, -1.7],
      [HALF, 0, 0],
    );
  }
  // Tail fins.
  for (const s of [-1, 1])
    b.add(new BoxGeometry(0.08, 0.7, 0.75), paint, [s * 0.3, 1.25, 1.7], [0, 0, s * -0.35]);
  // Landing skids.
  for (const x of [-0.45, 0.45])
    b.add(new BoxGeometry(0.08, 0.08, 1.8), mats.get('trim'), [x, 0.05, 0.2]);
  const root = b.build('veh_swift');
  const glowParts = new Builder(mats)
    .add(new CylinderGeometry(0.2, 0.2, 0.05, 10), glow, [-0.62, 0.48, 2.01], [HALF, 0, 0])
    .add(new CylinderGeometry(0.2, 0.2, 0.05, 10), glow, [0.62, 0.48, 2.01], [HALF, 0, 0])
    .build('glow', false);
  root.add(glowParts);
  const exhausts = [point('exhaust', -0.62, 0.48, 2.1), point('exhaust', 0.62, 0.48, 2.1)];
  root.add(...exhausts);
  return { root, exhausts, pads: [], spinners: [], head: null, barrel: null, barY: 3 };
}

/** Ferry: a five-seat transport: glass nose, open side benches, two ducted fans, a belly gun. */
export function ferry(mats: MaterialLibrary, team: 0 | 1, glow: Material): VehicleAsset {
  const b = new Builder(mats);
  const paint = mats.get('teamPaint', { team });
  // Main hull.
  b.add(new RoundedBoxGeometry(2.6, 1.6, 5.6, 3, 0.4), mats.get('panel'), [0, 1.2, 0.3]);
  b.add(new RoundedBoxGeometry(2.4, 1.2, 1.6, 3, 0.35), mats.get('panel'), [0, 1.35, -2.6]);
  b.add(new RoundedBoxGeometry(2.2, 0.8, 1.2, 2, 0.3), mats.get('sky'), [0, 1.85, -2.8]);
  // Team bands.
  b.add(new BoxGeometry(2.66, 0.28, 0.7), paint, [0, 1.35, -1.2]);
  b.add(new BoxGeometry(2.66, 0.28, 0.7), paint, [0, 1.35, 2.4]);
  // Roof spine and tail.
  b.add(new RoundedBoxGeometry(0.8, 0.3, 4.2, 2, 0.12), mats.get('trim'), [0, 2.1, 0.6]);
  b.add(new BoxGeometry(0.12, 1.1, 1.0), paint, [0, 2.5, 2.8]);
  // Open benches on the sides and the tail step.
  for (const s of [-1, 1]) {
    b.add(new BoxGeometry(0.7, 0.12, 1.6), mats.get('trim'), [s * 1.75, 0.95, 0.4]);
    b.add(
      new CylinderGeometry(0.04, 0.04, 1.6, 6),
      mats.get('metal'),
      [s * 2.08, 1.5, 0.4],
      [HALF, 0, 0],
    );
    b.add(new CylinderGeometry(0.04, 0.04, 0.6, 6), mats.get('metal'), [s * 2.08, 1.2, -0.38]);
    b.add(new CylinderGeometry(0.04, 0.04, 0.6, 6), mats.get('metal'), [s * 2.08, 1.2, 1.18]);
  }
  b.add(new BoxGeometry(1.4, 0.12, 0.9), mats.get('trim'), [0, 1.25, 3.3]);
  // Engine pylons and nacelle rings (the fans spin inside).
  for (const s of [-1, 1]) {
    b.add(new BoxGeometry(0.9, 0.25, 0.6), mats.get('trim'), [s * 1.6, 1.9, 1.4]);
    b.add(
      new TorusGeometry(0.75, 0.16, 6, 20),
      mats.get('panelShade'),
      [s * 2.4, 1.9, 1.4],
      [HALF, 0, 0],
    );
  }
  // Skids.
  for (const x of [-0.95, 0.95]) {
    b.add(new BoxGeometry(0.14, 0.14, 4.6), mats.get('trim'), [x, 0.07, 0.3]);
    b.add(new BoxGeometry(0.1, 0.4, 0.1), mats.get('metal'), [x, 0.3, -1.4]);
    b.add(new BoxGeometry(0.1, 0.4, 0.1), mats.get('metal'), [x, 0.3, 2.0]);
  }
  const root = b.build('veh_ferry');
  const spinners: Group[] = [];
  const exhausts: Object3D[] = [];
  for (const s of [-1, 1]) {
    const fan = group('fan');
    fan.position.set(s * 2.4, 1.9, 1.4);
    fan.add(
      new Builder(mats)
        .add(new BoxGeometry(1.3, 0.05, 0.2), mats.get('metal'))
        .add(new BoxGeometry(1.3, 0.05, 0.2), mats.get('metal'), [0, 0, 0], [0, HALF, 0])
        .add(new CylinderGeometry(0.62, 0.62, 0.04, 16), glow, [0, -0.15, 0])
        .build('blades', false),
    );
    root.add(fan);
    spinners.push(fan);
    exhausts.push(point('exhaust', s * 2.4, 1.6, 1.6));
  }
  root.add(...exhausts);
  // Belly gun: yaw head under the hull, pitching twin barrel.
  const head = group('head');
  head.position.set(0, 0.3, -0.6);
  head.add(
    new Builder(mats)
      .add(new SphereGeometry(0.45, 12, 8), mats.get('trim'), [0, 0, 0], [0, 0, 0], [1, 0.7, 1])
      .add(new BoxGeometry(0.2, 0.12, 0.2), glow, [0, 0.05, -0.36])
      .build('dome'),
  );
  const barrel = group('barrel');
  barrel.add(
    new Builder(mats)
      .add(
        new CylinderGeometry(0.07, 0.07, 1.1, 6),
        mats.get('metal'),
        [-0.14, 0, -0.75],
        [HALF, 0, 0],
      )
      .add(
        new CylinderGeometry(0.07, 0.07, 1.1, 6),
        mats.get('metal'),
        [0.14, 0, -0.75],
        [HALF, 0, 0],
      )
      .build('barrels'),
  );
  head.add(barrel);
  root.add(head);
  return { root, exhausts, pads: [], spinners, head, barrel, barY: 3.6 };
}

/** Recipe per vehicle kind (DT_Vehicles order: Skimmer, Swift, Ferry). */
export const VEHICLE_RECIPES = [skimmer, swift, ferry] as const;
