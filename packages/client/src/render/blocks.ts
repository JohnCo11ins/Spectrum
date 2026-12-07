import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import type { ResolvedBlock } from '@spectrum/core';
import { Palette } from './palette.js';

/** Placeholder base blocks: neutral grey with a team-coloured trim band so bases read instantly. */
export function createBlocks(blocks: ResolvedBlock[]): Group {
  const group = new Group();
  const grey = new MeshStandardMaterial({ color: Palette.block, roughness: 0.8 });
  const trims = Palette.team.map(
    (c) =>
      new MeshStandardMaterial({ color: c, roughness: 0.5, emissive: c, emissiveIntensity: 0.25 }),
  );
  for (const b of blocks) {
    const [w, h, d] = b.size;
    const box = new Mesh(new BoxGeometry(w, h, d), grey);
    box.position.set(...b.center);
    box.rotation.y = b.yaw;
    box.castShadow = true;
    box.receiveShadow = true;
    group.add(box);
    if (b.team !== null && h > 3) {
      const trim = new Mesh(
        new BoxGeometry(w + 0.3, Math.min(1.2, h * 0.08), d + 0.3),
        trims[b.team],
      );
      trim.position.set(b.center[0], b.center[1] + h / 2 - Math.min(1.2, h * 0.08), b.center[2]);
      trim.rotation.y = b.yaw;
      group.add(trim);
    }
  }
  return group;
}
