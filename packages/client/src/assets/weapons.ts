import {
  CylinderGeometry,
  Group,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
  BoxGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Builder, type MaterialLibrary } from './kit.js';

/**
 * Weapon models (first person, and in the pilot's hand at 1:1 scale). Toy-like
 * and chunky, each with its own silhouette and a team-coloured accent. A part
 * named `spin` rotates while firing.
 */
export const WEAPON_MODEL_IDS = [
  'ringer',
  'buzzline',
  'bouncer',
  'big_thump',
  'patch_beam',
] as const;
export type WeaponModelId = (typeof WEAPON_MODEL_IDS)[number];

const HALF = Math.PI / 2;

export function weaponModel(mats: MaterialLibrary, id: WeaponModelId, team: 0 | 1): Group {
  const b = new Builder(mats);
  const panel = mats.get('panel');
  const trim = mats.get('trim');
  const paint = mats.get('teamPaint', { team });
  const glow = mats.get('teamGlow', { team, emissive: 1.1 });
  const grip = (z: number) =>
    b.add(new RoundedBoxGeometry(0.08, 0.2, 0.11, 1, 0.025), trim, [0, -0.15, z], [-0.25, 0, 0]);
  let spin: Group | null = null;
  switch (id) {
    case 'ringer': {
      b.add(new RoundedBoxGeometry(0.17, 0.17, 0.5, 2, 0.05), panel, [0, 0, 0]);
      b.add(new CylinderGeometry(0.115, 0.125, 0.42, 16), paint, [0, 0.04, -0.34], [HALF, 0, 0]);
      b.add(new TorusGeometry(0.125, 0.028, 8, 24), glow, [0, 0.04, -0.56]);
      b.add(new BoxGeometry(0.05, 0.05, 0.3), trim, [0, 0.12, -0.05]);
      grip(0.08);
      break;
    }
    case 'buzzline': {
      b.add(new RoundedBoxGeometry(0.16, 0.18, 0.42, 2, 0.05), trim, [0, 0, 0]);
      b.add(new RoundedBoxGeometry(0.1, 0.08, 0.2, 1, 0.03), paint, [0, 0.11, 0.02]);
      grip(0.06);
      const s = new Builder(mats);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        s.add(
          new CylinderGeometry(0.022, 0.022, 0.42, 8),
          mats.get('metal'),
          [Math.cos(a) * 0.05, Math.sin(a) * 0.05, -0.1],
          [HALF, 0, 0],
        );
      }
      s.add(new TorusGeometry(0.075, 0.018, 6, 18), glow, [0, 0, -0.25]);
      spin = s.build('spin', false);
      spin.name = 'spin';
      spin.position.set(0, 0.02, -0.3);
      break;
    }
    case 'bouncer': {
      b.add(new RoundedBoxGeometry(0.17, 0.15, 0.4, 2, 0.05), trim, [0, 0, 0]);
      b.add(new CylinderGeometry(0.125, 0.125, 0.17, 8), paint, [0, 0, -0.1], [HALF, 0, 0]);
      b.add(new CylinderGeometry(0.09, 0.07, 0.3, 12), panel, [0, 0.05, -0.4], [HALF, 0, 0]);
      b.add(new TorusGeometry(0.09, 0.02, 6, 16), glow, [0, 0.05, -0.55]);
      grip(0.08);
      break;
    }
    case 'big_thump': {
      b.add(new CylinderGeometry(0.17, 0.2, 0.75, 14), paint, [0, 0.06, -0.25], [HALF, 0, 0]);
      b.add(new TorusGeometry(0.19, 0.035, 8, 24), trim, [0, 0.06, -0.55]);
      b.add(new TorusGeometry(0.2, 0.02, 8, 24), glow, [0, 0.06, -0.05]);
      b.add(new RoundedBoxGeometry(0.16, 0.2, 0.3, 2, 0.05), trim, [0, -0.08, 0.15]);
      break;
    }
    case 'patch_beam': {
      b.add(new RoundedBoxGeometry(0.13, 0.14, 0.38, 2, 0.04), panel, [0, 0, 0]);
      for (const x of [-0.07, 0.07])
        b.add(new BoxGeometry(0.03, 0.03, 0.25), paint, [x, 0.04, -0.32]);
      grip(0.06);
      spin = new Builder(mats)
        .add(new OctahedronGeometry(0.07, 0), mats.get('mint', { emissive: 1.2 }), [0, 0, 0])
        .add(new SphereGeometry(0.03, 6, 4), glow, [0, 0, 0.08])
        .build('spin', false);
      spin.name = 'spin';
      spin.position.set(0, 0.04, -0.4);
      break;
    }
  }
  const g = b.build(`weapon_${id}`, false);
  if (spin) g.add(spin);
  return g;
}
