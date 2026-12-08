import { Box3, Group, Mesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { WeaponModelId } from '../assets/weapons.js';

/**
 * Cluckstorm weapons (ADR-0003): Meshy models packed by tools/prop-import.ts,
 * barrel along -Z, grip near the origin, in metres, the same convention as
 * the recipe models in assets/weapons.ts. They load in the background; until
 * then (or if one fails) the recipe model stands in.
 */
const URLS: Record<WeaponModelId, string> = {
  ringer: new URL('../../../../art/import/weapon_ringer.glb', import.meta.url).href,
  buzzline: new URL('../../../../art/import/weapon_buzzline.glb', import.meta.url).href,
  bouncer: new URL('../../../../art/import/weapon_bouncer.glb', import.meta.url).href,
  big_thump: new URL('../../../../art/import/weapon_big_thump.glb', import.meta.url).href,
  patch_beam: new URL('../../../../art/import/weapon_patch_beam.glb', import.meta.url).href,
  sizzler: new URL('../../../../art/import/weapon_sizzler.glb', import.meta.url).href,
  longshot: new URL('../../../../art/import/weapon_longshot.glb', import.meta.url).href,
  seeker: new URL('../../../../art/import/weapon_seeker.glb', import.meta.url).href,
  pip: new URL('../../../../art/import/weapon_pip.glb', import.meta.url).href,
  zapper: new URL('../../../../art/import/weapon_zapper.glb', import.meta.url).href,
  grinder: new URL('../../../../art/import/weapon_grinder.glb', import.meta.url).href,
};

const templates = new Map<WeaponModelId, Group>();
const grips = new Map<WeaponModelId, Vector3>();
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

/** The loaded model for a weapon, or null (use the recipe). Clone before adding to a scene. */
export function barnyardWeapon(id: WeaponModelId): Group | null {
  return templates.get(id) ?? null;
}

/**
 * Where the hand goes on a loaded weapon (model space): the middle of its
 * lowest part, which on these chunky toy guns is the grip.
 */
export function barnyardGrip(id: WeaponModelId): Vector3 | null {
  return grips.get(id) ?? null;
}

function findGrip(g: Group): Vector3 {
  g.updateMatrixWorld(true);
  const box = new Box3().setFromObject(g);
  const h = box.max.y - box.min.y;
  const top = box.min.y + 0.3 * h;
  const v = new Vector3();
  const sum = new Vector3();
  let n = 0;
  g.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const pos = o.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      if (v.y > top) continue;
      sum.add(v);
      n++;
    }
  });
  const grip = n > 0 ? sum.divideScalar(n) : new Vector3(0, box.min.y, 0);
  // Hold it in the middle of the grip's height, not at the very bottom.
  grip.y = box.min.y + 0.22 * h;
  return grip;
}

/** Called once when the weapons have loaded (views rebuild their models). */
export function onBarnyardWeaponsLoaded(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function loadBarnyardWeapons(): Promise<void> {
  loading ??= (async () => {
    const loader = new GLTFLoader();
    await Promise.all(
      (Object.entries(URLS) as [WeaponModelId, string][]).map(async ([id, url]) => {
        try {
          const gltf = await loader.loadAsync(url);
          const g = new Group();
          g.name = `weapon_${id}`;
          g.add(gltf.scene);
          g.traverse((o) => {
            if (o instanceof Mesh) o.castShadow = true;
          });
          templates.set(id, g);
          grips.set(id, findGrip(g));
        } catch (err) {
          console.warn(`weapon ${id} failed to load`, err);
        }
      }),
    );
    if (templates.size > 0) for (const fn of listeners) fn();
  })();
  return loading;
}
