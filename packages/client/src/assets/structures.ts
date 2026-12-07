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
export function flag(mats: MaterialLibrary, team: 0 | 1): { root: Group; cloth: Group } {
  const b = new Builder(mats);
  b.add(new CylinderGeometry(0.06, 0.08, 2.9, 6), mats.get('panel'), [0, 1.45, 0]);
  b.add(
    new OctahedronGeometry(0.2, 0),
    mats.get('teamGlow', { team, emissive: 0.8 }),
    [0, 3.05, 0],
  );
  const root = b.build('struct_flag');
  const cloth = part('cloth');
  cloth.position.y = 2.35;
  cloth.add(
    new Builder(mats)
      .add(
        new BoxGeometry(1.3, 0.85, 0.05),
        mats.get('teamPaint', { team, emissive: 0.45 }),
        [0.68, 0, 0],
      )
      .add(new BoxGeometry(0.4, 0.4, 0.06), mats.get('panel'), [0.7, 0, 0], [0, 0, Math.PI / 4])
      .build('banner', false),
  );
  root.add(cloth);
  return { root, cloth };
}
