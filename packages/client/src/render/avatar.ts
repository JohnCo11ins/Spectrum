import {
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  AdditiveBlending,
  type Material,
} from 'three';
import type { ArmorClass } from '@spectrum/core';
import { Palette } from './palette.js';

const INK = 0x1b1f3b;

/** Body scale per armor class (Heavy reads bigger at a glance). */
const ARMOR_SCALE: Record<ArmorClass, number> = { Light: 0.9, Medium: 1, Heavy: 1.18 };

export function nameSprite(name: string): Sprite {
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
  sprite.position.y = 2.6;
  return sprite;
}

/**
 * Placeholder cartoon pilot: chunky capsule body, glossy helmet with a visor,
 * a jetpack with two nozzles and flames, and skis that show while skiing.
 * Sprint 4 replaces it with the real character art; the parts stay named so
 * animation code can find them.
 */
export class Avatar {
  readonly root = new Group();
  readonly nozzles: Group[] = [];
  private readonly flames: Mesh[] = [];
  private readonly skis: Group;
  private readonly materials: Material[] = [];
  private flame = 0;

  constructor(team: 0 | 1, armor: ArmorClass, name: string | null, ghost = false) {
    const color = new Color(Palette.team[team]);
    const mat = (m: MeshStandardMaterial) => {
      if (ghost) {
        m.transparent = true;
        m.opacity = 0.45;
        m.depthWrite = false;
      }
      this.materials.push(m);
      return m;
    };
    const suit = mat(
      new MeshStandardMaterial({
        color,
        roughness: 0.42,
        emissive: color,
        emissiveIntensity: 0.12,
      }),
    );
    const dark = mat(new MeshStandardMaterial({ color: INK, roughness: 0.5 }));
    const visor = mat(
      new MeshStandardMaterial({
        color: 0x9ff3ff,
        roughness: 0.08,
        metalness: 0.3,
        emissive: 0x2bd6ff,
        emissiveIntensity: 0.35,
      }),
    );
    const body = new Group();
    body.scale.setScalar(ARMOR_SCALE[armor]);
    this.root.add(body);

    const torso = new Mesh(new CapsuleGeometry(0.42, 0.85, 6, 14), suit);
    torso.position.y = 0.95;
    const helmet = new Mesh(new SphereGeometry(0.34, 20, 14), suit);
    helmet.position.y = 1.78;
    const visorMesh = new Mesh(
      new SphereGeometry(0.27, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2.4),
      visor,
    );
    visorMesh.rotation.x = Math.PI / 2;
    visorMesh.position.set(0, 1.8, -0.14);
    const pack = new Mesh(new BoxGeometry(0.62, 0.7, 0.32), dark);
    pack.position.set(0, 1.12, 0.42);
    body.add(torso, helmet, visorMesh, pack);
    for (const side of [-1, 1]) {
      const n = new Group();
      n.position.set(side * 0.2, 0.74, 0.46);
      const can = new Mesh(new CylinderGeometry(0.1, 0.13, 0.22, 12), dark);
      const flame = new Mesh(
        new ConeGeometry(0.12, 0.9, 12, 1, true),
        new MeshBasicMaterial({
          color: 0xffb347,
          transparent: true,
          opacity: 0.85,
          blending: AdditiveBlending,
          depthWrite: false,
        }),
      );
      flame.rotation.x = Math.PI;
      flame.position.y = -0.55;
      flame.visible = false;
      n.add(can, flame);
      body.add(n);
      this.nozzles.push(n);
      this.flames.push(flame);
    }
    this.skis = new Group();
    for (const side of [-1, 1]) {
      const ski = new Mesh(new BoxGeometry(0.16, 0.05, 1.9), dark);
      ski.position.set(side * 0.22, 0.03, -0.1);
      this.skis.add(ski);
    }
    this.skis.visible = false;
    body.add(this.skis);
    body.traverse((o) => {
      if (o instanceof Mesh && !ghost) o.castShadow = true;
    });
    if (name) this.root.add(nameSprite(name));
  }

  /** Pose the avatar for this frame. */
  pose(yaw: number, jetting: boolean, skiing: boolean, dt: number): void {
    this.root.rotation.y = yaw;
    this.flame += dt * 40;
    for (const f of this.flames) {
      f.visible = jetting;
      if (jetting) f.scale.set(1, 0.8 + 0.25 * Math.sin(this.flame + f.id), 1);
    }
    this.skis.visible = skiing;
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
    for (const m of this.materials) m.dispose();
  }
}
