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
  'sizzler',
  'longshot',
  'seeker',
  'pip',
  'zapper',
  'grinder',
] as const;

/** Recipe id for each carried weapon (DT_Weapons row name). */
export const WEAPON_MODEL_FOR: Record<string, WeaponModelId> = {
  Ringer: 'ringer',
  Buzzline: 'buzzline',
  Bouncer: 'bouncer',
  BigThump: 'big_thump',
  PatchBeam: 'patch_beam',
  Sizzler: 'sizzler',
  Longshot: 'longshot',
  Seeker: 'seeker',
  Pip: 'pip',
  Zapper: 'zapper',
  Grinder: 'grinder',
};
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
    case 'sizzler': {
      // Burst rifle: long slim body, three stacked emitter rings.
      b.add(new RoundedBoxGeometry(0.13, 0.15, 0.6, 2, 0.04), panel, [0, 0, -0.05]);
      b.add(new RoundedBoxGeometry(0.06, 0.06, 0.32, 1, 0.02), paint, [0, 0.1, -0.05]);
      for (const z of [-0.38, -0.46, -0.54])
        b.add(new TorusGeometry(0.05, 0.016, 6, 14), glow, [0, 0.01, z]);
      b.add(
        new CylinderGeometry(0.03, 0.03, 0.3, 8),
        mats.get('metal'),
        [0, 0.01, -0.45],
        [HALF, 0, 0],
      );
      grip(0.08);
      break;
    }
    case 'longshot': {
      // Energy sniper: very long barrel, scope, glowing capacitor cells.
      b.add(new RoundedBoxGeometry(0.12, 0.14, 0.42, 2, 0.04), trim, [0, 0, 0.05]);
      b.add(
        new CylinderGeometry(0.035, 0.04, 0.75, 10),
        mats.get('metal'),
        [0, 0.02, -0.5],
        [HALF, 0, 0],
      );
      b.add(new CylinderGeometry(0.045, 0.045, 0.22, 10), paint, [0, 0.12, -0.02], [HALF, 0, 0]);
      for (const z of [0.1, 0.0, -0.1])
        b.add(new BoxGeometry(0.135, 0.04, 0.05), glow, [0, -0.02, z]);
      b.add(new TorusGeometry(0.05, 0.012, 6, 14), glow, [0, 0.02, -0.86]);
      grip(0.14);
      break;
    }
    case 'seeker': {
      // Missile launcher: boxy twin tube with a sensor dome.
      b.add(new RoundedBoxGeometry(0.24, 0.2, 0.62, 2, 0.05), paint, [0, 0.04, -0.15]);
      for (const x of [-0.055, 0.055])
        b.add(new CylinderGeometry(0.045, 0.045, 0.05, 10), trim, [x, 0.04, -0.47], [HALF, 0, 0]);
      b.add(new SphereGeometry(0.06, 10, 6, 0, Math.PI * 2, 0, HALF), glow, [0, 0.14, -0.3]);
      b.add(new RoundedBoxGeometry(0.1, 0.1, 0.18, 1, 0.03), trim, [0, -0.06, 0.18]);
      grip(0.1);
      break;
    }
    case 'pip': {
      // Sidearm: small and round, a single glowing muzzle.
      b.add(new RoundedBoxGeometry(0.11, 0.12, 0.26, 2, 0.04), panel, [0, 0, -0.05]);
      b.add(new CylinderGeometry(0.035, 0.04, 0.12, 10), paint, [0, 0.02, -0.22], [HALF, 0, 0]);
      b.add(new SphereGeometry(0.03, 8, 6), glow, [0, 0.02, -0.29]);
      grip(0.04);
      break;
    }
    case 'zapper': {
      // Melee shock: stubby body with two prongs and an arc gem between them.
      b.add(new RoundedBoxGeometry(0.14, 0.15, 0.3, 2, 0.05), trim, [0, 0, 0]);
      for (const x of [-0.06, 0.06])
        b.add(new BoxGeometry(0.035, 0.035, 0.22), paint, [x, 0.02, -0.25]);
      grip(0.05);
      spin = new Builder(mats)
        .add(new OctahedronGeometry(0.05, 0), glow, [0, 0, 0])
        .build('spin', false);
      spin.name = 'spin';
      spin.position.set(0, 0.02, -0.33);
      break;
    }
    case 'grinder': {
      // Heavy chaingun: a big drum and a wide spinning barrel cluster.
      b.add(new RoundedBoxGeometry(0.22, 0.22, 0.46, 2, 0.06), trim, [0, 0, 0]);
      b.add(new CylinderGeometry(0.12, 0.12, 0.14, 12), paint, [0.14, -0.04, 0.05], [0, 0, HALF]);
      grip(0.1);
      const s = new Builder(mats);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        s.add(
          new CylinderGeometry(0.026, 0.026, 0.5, 8),
          mats.get('metal'),
          [Math.cos(a) * 0.075, Math.sin(a) * 0.075, -0.1],
          [HALF, 0, 0],
        );
      }
      s.add(new TorusGeometry(0.1, 0.022, 6, 18), glow, [0, 0, -0.32]);
      spin = s.build('spin', false);
      spin.name = 'spin';
      spin.position.set(0, 0.02, -0.32);
      break;
    }
  }
  const g = b.build(`weapon_${id}`, false);
  if (spin) g.add(spin);
  return g;
}
