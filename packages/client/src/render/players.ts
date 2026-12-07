import {
  CanvasTexture,
  CapsuleGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Sprite,
  SpriteMaterial,
  Vector3,
  Color,
} from 'three';
import type { PlayerState } from '@spectrum/core';

interface Avatar {
  group: Group;
  target: Vector3;
  seen: number;
}

const COLORS = ['#ff5f6d', '#ffc371', '#47e891', '#19c8ff', '#a77bff', '#ff7ad9'];

function nameSprite(name: string): Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.font = 'bold 34px Trebuchet MS, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(27,31,59,0.8)';
  ctx.strokeText(name, 128, 32);
  ctx.fillStyle = '#fff';
  ctx.fillText(name, 128, 32);
  const sprite = new Sprite(
    new SpriteMaterial({ map: new CanvasTexture(canvas), depthTest: false }),
  );
  sprite.scale.set(4, 1, 1);
  sprite.position.y = 2.4;
  return sprite;
}

/**
 * Remote players as placeholder capsules. Sprint 1 just eases toward the
 * latest snapshot; Sprint 3 replaces this with a proper interpolation buffer.
 */
export class PlayerViews {
  readonly root = new Group();
  private avatars = new Map<number, Avatar>();

  apply(players: PlayerState[], selfId: number | null): void {
    const now = performance.now();
    for (const p of players) {
      if (p.id === selfId) continue;
      let a = this.avatars.get(p.id);
      if (!a) {
        const group = new Group();
        const color = new Color(COLORS[p.id % COLORS.length]);
        const body = new Mesh(
          new CapsuleGeometry(0.5, 1, 6, 12),
          new MeshStandardMaterial({
            color,
            roughness: 0.45,
            emissive: color,
            emissiveIntensity: 0.15,
          }),
        );
        body.castShadow = true;
        group.add(body, nameSprite(p.name));
        group.position.set(...p.pos);
        this.root.add(group);
        a = { group, target: new Vector3(...p.pos), seen: now };
        this.avatars.set(p.id, a);
      }
      a.target.set(...p.pos);
      a.group.rotation.y = -p.yaw;
      a.seen = now;
    }
    for (const [id, a] of this.avatars) {
      if (now - a.seen > 2000) {
        this.root.remove(a.group);
        this.avatars.delete(id);
      }
    }
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-dt * 12);
    for (const a of this.avatars.values()) a.group.position.lerp(a.target, k);
  }

  get count(): number {
    return this.avatars.size;
  }
}
