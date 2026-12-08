import {
  BoxGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
  type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Builder, type MaterialLibrary } from './kit.js';

/**
 * Team structures. Each recipe returns the static body plus named moving
 * parts the view animates: `head` (yaw), `barrel` (pitch), `spinner`, and
 * `powerOnly` (shown only while working). Parts that show the structure's
 * state use the `glow` material the view passes in, so one structure can go
 * grey without touching the shared library materials.
 */
export interface StructureAsset {
  root: Group;
  head: Group | null;
  barrel: Group | null;
  spinner: Group | null;
  powerOnly: Group | null;
  /** Height of the floating health bar. */
  barY: number;
}

const part = (name: string) => {
  const g = new Group();
  g.name = name;
  return g;
};

export function generator(mats: MaterialLibrary, team: 0 | 1, glow: Material): StructureAsset {
  const b = new Builder(mats);
  const paint = mats.get('teamPaint', { team });
  b.add(new RoundedBoxGeometry(3.2, 0.7, 3.2, 2, 0.15), mats.get('trim'), [0, 0.35, 0]);
  b.add(new RoundedBoxGeometry(2.8, 0.25, 2.8, 1, 0.08), paint, [0, 0.82, 0]);
  for (const [x, z] of [
    [-1.2, -1.2],
    [1.2, -1.2],
    [-1.2, 1.2],
    [1.2, 1.2],
  ] as const) {
    b.add(new CylinderGeometry(0.16, 0.2, 2.6, 8), mats.get('metal'), [x, 2.0, z]);
  }
  b.add(new RoundedBoxGeometry(3.2, 0.5, 3.2, 2, 0.15), mats.get('panel'), [0, 3.35, 0]);
  b.add(new CylinderGeometry(0.9, 1.1, 0.3, 12), mats.get('trim'), [0, 3.75, 0]);
  // Vent fins on top.
  for (let i = 0; i < 4; i++)
    b.add(new BoxGeometry(2.2, 0.35, 0.12), mats.get('panelShade'), [0, 4.0, -0.75 + i * 0.5]);
  const root = b.build('struct_generator');
  const core = new Builder(mats)
    .add(new CapsuleGeometry(0.62, 1.3, 4, 12), glow, [0, 2.05, 0])
    .build('core', false);
  root.add(core);
  const spinner = part('spinner');
  spinner.position.y = 2.05;
  spinner.add(
    new Builder(mats)
      .add(new TorusGeometry(1.0, 0.11, 6, 24), glow, [0, 0, 0], [Math.PI / 2, 0, 0])
      .add(new TorusGeometry(1.0, 0.11, 6, 24), glow, [0, 0, 0], [Math.PI / 2, 0.9, 0])
      .build('rings', false),
  );
  root.add(spinner);
  return { root, head: null, barrel: null, spinner, powerOnly: null, barY: 4.8 };
}

export function station(
  mats: MaterialLibrary,
  team: 0 | 1,
  glow: Material,
  holo: Material,
): StructureAsset {
  const b = new Builder(mats);
  b.add(new CylinderGeometry(1.7, 1.9, 0.35, 20), mats.get('panel'), [0, 0.18, 0]);
  b.add(new CylinderGeometry(1.45, 1.45, 0.06, 20), mats.get('trim'), [0, 0.38, 0]);
  // Back console with a team panel and a screen.
  b.add(new RoundedBoxGeometry(0.7, 2.6, 1.8, 2, 0.12), mats.get('panel'), [-1.55, 1.3, 0]);
  b.add(new BoxGeometry(0.08, 0.9, 1.4), mats.get('teamPaint', { team }), [-1.17, 1.9, 0]);
  b.add(new BoxGeometry(0.06, 0.55, 1.1), mats.get('sky', {}), [-1.12, 1.3, 0]);
  b.add(new CylinderGeometry(0.12, 0.12, 2.8, 6), mats.get('metal'), [-1.55, 1.4, 1.0]);
  b.add(new CylinderGeometry(0.12, 0.12, 2.8, 6), mats.get('metal'), [-1.55, 1.4, -1.0]);
  const root = b.build('struct_station');
  const spinner = part('spinner');
  spinner.position.y = 0.48;
  spinner.add(
    new Builder(mats)
      .add(new TorusGeometry(1.25, 0.07, 6, 32), glow, [0, 0, 0], [Math.PI / 2, 0, 0])
      .add(new BoxGeometry(0.25, 0.08, 0.5), glow, [1.25, 0, 0])
      .add(new BoxGeometry(0.25, 0.08, 0.5), glow, [-1.25, 0, 0])
      .build('ring', false),
  );
  root.add(spinner);
  const powerOnly = part('powerOnly');
  const h = new Mesh(new CylinderGeometry(1.1, 1.1, 2.2, 20, 1, true), holo);
  h.name = 'holo';
  h.position.y = 1.55;
  powerOnly.add(h);
  root.add(powerOnly);
  return { root, head: null, barrel: null, spinner, powerOnly, barY: 3.2 };
}

export function sensor(mats: MaterialLibrary, team: 0 | 1, glow: Material): StructureAsset {
  const b = new Builder(mats);
  b.add(new CylinderGeometry(0.5, 0.7, 0.5, 8), mats.get('trim'), [0, 0.25, 0]);
  b.add(new CylinderGeometry(0.16, 0.22, 3.4, 6), mats.get('metal'), [0, 2.1, 0]);
  b.add(new BoxGeometry(0.5, 0.5, 0.06), mats.get('teamPaint', { team }), [0, 1.4, 0.2]);
  const root = b.build('struct_sensor');
  const spinner = part('spinner');
  spinner.position.y = 3.9;
  spinner.add(
    new Builder(mats)
      .add(
        new SphereGeometry(0.85, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2),
        mats.get('panel'),
        [0, 0, 0],
        [Math.PI * 0.6, 0, 0],
        [1, 0.4, 1],
      )
      .add(new SphereGeometry(0.22, 8, 6), glow, [0, 0.1, -0.2])
      .build('dish'),
  );
  root.add(spinner);
  return { root, head: null, barrel: null, spinner, powerOnly: null, barY: 5.0 };
}

export function turret(
  mats: MaterialLibrary,
  team: 0 | 1,
  glow: Material,
  mini = false,
): StructureAsset {
  const sc = mini ? 0.55 : 1;
  const b = new Builder(mats);
  b.add(new CylinderGeometry(0.9 * sc, 1.1 * sc, 0.5 * sc, 10), mats.get('trim'), [
    0,
    0.25 * sc,
    0,
  ]);
  b.add(new CylinderGeometry(0.55 * sc, 0.7 * sc, 0.6 * sc, 10), mats.get('panelShade'), [
    0,
    0.8 * sc,
    0,
  ]);
  const root = b.build(mini ? 'struct_mini_turret' : 'struct_turret');
  const head = part('head');
  head.position.y = 1.4 * sc;
  head.add(
    new Builder(mats)
      .add(
        new SphereGeometry(0.78 * sc, 14, 10),
        mats.get('panel'),
        [0, 0, 0],
        [0, 0, 0],
        [1, 0.72, 1.1],
      )
      .add(new BoxGeometry(1.7 * sc, 0.14 * sc, 0.5 * sc), mats.get('teamPaint', { team }), [
        0,
        0.15 * sc,
        0,
      ])
      .build('dome'),
  );
  head.add(
    new Builder(mats)
      .add(new SphereGeometry(0.2 * sc, 8, 6), glow, [0, 0.2 * sc, -0.62 * sc])
      .build('eye', false),
  );
  const barrel = part('barrel');
  barrel.add(
    new Builder(mats)
      .add(
        new CylinderGeometry(0.11 * sc, 0.13 * sc, 1.5 * sc, 8),
        mats.get('metal'),
        [-0.22 * sc, 0, -0.9 * sc],
        [Math.PI / 2, 0, 0],
      )
      .add(
        new CylinderGeometry(0.11 * sc, 0.13 * sc, 1.5 * sc, 8),
        mats.get('metal'),
        [0.22 * sc, 0, -0.9 * sc],
        [Math.PI / 2, 0, 0],
      )
      .add(new BoxGeometry(0.7 * sc, 0.3 * sc, 0.4 * sc), mats.get('trim'), [0, 0, -0.35 * sc])
      .build('guns'),
  );
  head.add(barrel);
  root.add(head);
  return { root, head, barrel, spinner: null, powerOnly: null, barY: 2.7 * sc };
}

/** Flag: pole, banner and a team crystal on top. */
/** Deployable motion sensor: a short tripod with a pulsing eye (the spinner). */
export function motionSensor(mats: MaterialLibrary, team: 0 | 1, glow: Material): StructureAsset {
  const b = new Builder(mats);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    b.add(
      new CylinderGeometry(0.05, 0.07, 1.2, 5),
      mats.get('trim'),
      [Math.sin(a) * 0.32, 0.55, Math.cos(a) * 0.32],
      [Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35],
    );
  }
  b.add(new CylinderGeometry(0.22, 0.28, 0.3, 8), mats.get('panel'), [0, 1.2, 0]);
  b.add(new CylinderGeometry(0.29, 0.29, 0.06, 8), mats.get('teamPaint', { team }), [0, 1.08, 0]);
  const root = b.build('struct_motion_sensor');
  const spinner = part('spinner');
  spinner.position.y = 1.45;
  spinner.add(
    new Builder(mats)
      .add(new SphereGeometry(0.18, 10, 8), glow, [0, 0, 0])
      .add(new TorusGeometry(0.26, 0.03, 5, 16), mats.get('metal'), [0, 0, 0], [Math.PI / 2, 0, 0])
      .build('eye', false),
  );
  root.add(spinner);
  return { root, head: null, barrel: null, spinner, powerOnly: null, barY: 2.1 };
}

/** Inventory beacon: a squat post with a hovering team crystal (respawn point). */
export function beacon(mats: MaterialLibrary, team: 0 | 1, glow: Material): StructureAsset {
  const b = new Builder(mats);
  b.add(new CylinderGeometry(0.55, 0.65, 0.25, 8), mats.get('trim'), [0, 0.12, 0]);
  b.add(new RoundedBoxGeometry(0.4, 0.7, 0.4, 2, 0.06), mats.get('panel'), [0, 0.6, 0]);
  b.add(new BoxGeometry(0.42, 0.12, 0.42), mats.get('teamPaint', { team }), [0, 0.85, 0]);
  const root = b.build('struct_beacon');
  const spinner = part('spinner');
  spinner.position.y = 1.35;
  spinner.add(
    new Builder(mats).add(new OctahedronGeometry(0.22, 0), glow, [0, 0, 0]).build('gem', false),
  );
  root.add(spinner);
  return { root, head: null, barrel: null, spinner, powerOnly: null, barY: 1.9 };
}

/** Remote inventory station: a fold-out console and a small pad, no power needed. */
export function remoteStation(
  mats: MaterialLibrary,
  team: 0 | 1,
  glow: Material,
  holo: Material,
): StructureAsset {
  const b = new Builder(mats);
  b.add(new CylinderGeometry(1.0, 1.1, 0.2, 14), mats.get('panel'), [0, 0.1, 0]);
  b.add(new RoundedBoxGeometry(0.45, 1.5, 1.0, 2, 0.08), mats.get('panel'), [-0.9, 0.75, 0]);
  b.add(new BoxGeometry(0.06, 0.5, 0.75), mats.get('teamPaint', { team }), [-0.66, 1.1, 0]);
  b.add(new BoxGeometry(0.05, 0.3, 0.6), mats.get('sky', {}), [-0.64, 0.65, 0]);
  const root = b.build('struct_remote_station');
  const spinner = part('spinner');
  spinner.position.y = 0.24;
  spinner.add(
    new Builder(mats)
      .add(new TorusGeometry(0.8, 0.05, 5, 24), glow, [0, 0, 0], [Math.PI / 2, 0, 0])
      .build('ring', false),
  );
  root.add(spinner);
  const powerOnly = part('powerOnly');
  const h = new Mesh(new CylinderGeometry(0.7, 0.7, 1.6, 16, 1, true), holo);
  h.name = 'holo';
  h.position.y = 1.0;
  powerOnly.add(h);
  root.add(powerOnly);
  return { root, head: null, barrel: null, spinner, powerOnly, barY: 2.0 };
}

/**
 * Force field wall: two emitter posts and a translucent team pane between
 * them, 8 x 4 m (FORCE_FIELD_SIZE). The pane is the powerOnly part: it goes
 * when the wall is destroyed, like the collision box.
 */
export function forceField(
  mats: MaterialLibrary,
  team: 0 | 1,
  glow: Material,
  holo: Material,
): StructureAsset {
  const b = new Builder(mats);
  for (const x of [-4.1, 4.1]) {
    b.add(new RoundedBoxGeometry(0.4, 4.4, 0.6, 2, 0.08), mats.get('trim'), [x, 2.2, 0]);
    b.add(new BoxGeometry(0.42, 0.4, 0.62), mats.get('teamPaint', { team }), [x, 3.6, 0]);
    b.add(new CylinderGeometry(0.3, 0.4, 0.3, 8), mats.get('panelShade'), [x, 0.15, 0]);
  }
  b.add(new BoxGeometry(0.12, 3.8, 0.12), glow, [-3.85, 2.0, 0]);
  b.add(new BoxGeometry(0.12, 3.8, 0.12), glow, [3.85, 2.0, 0]);
  const root = b.build('struct_force_field');
  const powerOnly = part('powerOnly');
  const pane = new Mesh(new BoxGeometry(7.6, 3.8, 0.1), holo);
  pane.name = 'pane';
  pane.position.y = 2.0;
  powerOnly.add(pane);
  root.add(powerOnly);
  return { root, head: null, barrel: null, spinner: null, powerOnly, barY: 4.8 };
}

/** Jump pad: a low round pad with chevrons and a glowing ring (the spinner). */
export function jumpPad(mats: MaterialLibrary, team: 0 | 1, glow: Material): StructureAsset {
  const b = new Builder(mats);
  b.add(new CylinderGeometry(1.6, 1.75, 0.25, 20), mats.get('trim'), [0, 0.12, 0]);
  b.add(new CylinderGeometry(1.35, 1.35, 0.06, 20), mats.get('panel'), [0, 0.27, 0]);
  for (const z of [-0.45, 0.05, 0.55])
    b.add(
      new BoxGeometry(0.9, 0.04, 0.18),
      mats.get('teamPaint', { team }),
      [0, 0.31, z],
      [0, 0, 0],
    );
  const root = b.build('struct_jump_pad');
  const spinner = part('spinner');
  spinner.position.y = 0.32;
  spinner.add(
    new Builder(mats)
      .add(new TorusGeometry(1.2, 0.06, 5, 28), glow, [0, 0, 0], [Math.PI / 2, 0, 0])
      .build('ring', false),
  );
  root.add(spinner);
  return { root, head: null, barrel: null, spinner, powerOnly: null, barY: 1.2 };
}

/** An egg shape: a sphere drawn in at the top (radius r, height about 2.6 r, base at y = 0). */
function eggGeometry(r: number): SphereGeometry {
  const g = new SphereGeometry(r, 16, 12);
  const pos = g.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / r; // -1..1
    const k = y > 0 ? 1 - 0.22 * y : 1 + 0.04 * y;
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * 1.3 + r * 1.3, pos.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * The flag, Cluckstorm style (ADR-0003): a golden egg floating over a straw
 * nest, wrapped in a team-coloured ribbon with a team gem on top. `cloth` is
 * the egg (it bobs and turns); `nest` stays home when the egg is carried.
 */
export function flag(
  mats: MaterialLibrary,
  team: 0 | 1,
): { root: Group; cloth: Group; nest: Group } {
  const root = new Group();
  root.name = 'struct_flag';
  const nest = new Builder(mats);
  nest.add(
    new TorusGeometry(0.62, 0.22, 6, 14),
    mats.get('hay'),
    [0, 0.22, 0],
    [Math.PI / 2, 0, 0],
  );
  nest.add(new CylinderGeometry(0.5, 0.42, 0.18, 12), mats.get('wheat'), [0, 0.12, 0]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    nest.add(
      new BoxGeometry(0.5, 0.05, 0.08),
      mats.get('wood'),
      [Math.cos(a) * 0.66, 0.36, Math.sin(a) * 0.66],
      [0.3, -a, 0.25],
    );
  }
  nest.add(
    new TorusGeometry(0.95, 0.05, 4, 24),
    mats.get('teamGlow', { team, emissive: 0.8 }),
    [0, 0.06, 0],
    [Math.PI / 2, 0, 0],
  );
  const nestRoot = nest.build('nest');
  root.add(nestRoot);
  const cloth = part('cloth');
  cloth.position.y = 0.55;
  cloth.add(
    new Builder(mats)
      .add(eggGeometry(0.42), mats.get('gold', { emissive: 0.35 }), [0, 0, 0])
      .add(
        new TorusGeometry(0.44, 0.06, 5, 20),
        mats.get('teamPaint', { team, emissive: 0.45 }),
        [0, 0.52, 0],
        [Math.PI / 2, 0, 0],
      )
      .add(
        new OctahedronGeometry(0.12, 0),
        mats.get('teamGlow', { team, emissive: 0.8 }),
        [0, 1.18, 0],
      )
      .build('egg', false),
  );
  root.add(cloth);
  return { root, cloth, nest: nestRoot };
}

/** Launch Pad: a 7 m vehicle platform with chevrons, corner lamps and a console. */
export function launchPad(mats: MaterialLibrary, team: 0 | 1, glow: Material): StructureAsset {
  const b = new Builder(mats);
  const paint = mats.get('teamPaint', { team });
  b.add(new RoundedBoxGeometry(7, 0.35, 7, 2, 0.1), mats.get('trim'), [0, 0.175, 0]);
  b.add(new BoxGeometry(6.4, 0.04, 6.4), mats.get('panel'), [0, 0.37, 0]);
  // Chevrons pointing the launch direction (-Z).
  for (const z of [-1.6, -0.4, 0.8])
    for (const s of [-1, 1])
      b.add(new BoxGeometry(1.5, 0.03, 0.32), paint, [s * 0.62, 0.4, z], [0, s * -0.6, 0]);
  // Corner posts.
  for (const [x, z] of [
    [-3.2, -3.2],
    [3.2, -3.2],
    [-3.2, 3.2],
    [3.2, 3.2],
  ] as const)
    b.add(new CylinderGeometry(0.12, 0.16, 1.2, 6), mats.get('metal'), [x, 0.95, z]);
  // Console at the back edge.
  b.add(new RoundedBoxGeometry(1.4, 1.2, 0.5, 2, 0.1), mats.get('panel'), [0, 0.95, 3.75]);
  b.add(new BoxGeometry(1.1, 0.5, 0.05), mats.get('sky'), [0, 1.2, 3.48]);
  const root = b.build('struct_launch_pad');
  const lamps = new Builder(mats);
  for (const [x, z] of [
    [-3.2, -3.2],
    [3.2, -3.2],
    [-3.2, 3.2],
    [3.2, 3.2],
  ] as const)
    lamps.add(new SphereGeometry(0.2, 8, 6), glow, [x, 1.65, z]);
  root.add(lamps.build('lamps', false));
  const spinner = part('spinner');
  spinner.position.y = 0.42;
  spinner.add(
    new Builder(mats)
      .add(new TorusGeometry(2.6, 0.07, 5, 40), glow, [0, 0, 0], [Math.PI / 2, 0, 0])
      .build('ring', false),
  );
  root.add(spinner);
  return { root, head: null, barrel: null, spinner, powerOnly: null, barY: 2.4 };
}
