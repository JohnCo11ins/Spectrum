import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  PointLight,
  SphereGeometry,
  TorusGeometry,
  type PerspectiveCamera,
} from 'three';
import { WEAPONS, WeaponKind } from '@spectrum/core';

const toon = (hex: string) => new MeshToonMaterial({ color: new Color(hex) });

/** Chunky, toy-like disc launcher: a fat barrel with a glowing disc ring at the muzzle. */
function ringerModel(): Group {
  const g = new Group();
  const body = new Mesh(new BoxGeometry(0.16, 0.16, 0.5), toon('#f4f1ea'));
  const barrel = new Mesh(new CylinderGeometry(0.11, 0.12, 0.42, 16), toon('#ff7a2f'));
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.04, -0.34);
  const ring = new Mesh(
    new TorusGeometry(0.12, 0.025, 8, 24),
    new MeshBasicMaterial({ color: new Color('#3ff2e0') }),
  );
  ring.position.set(0, 0.04, -0.56);
  const grip = new Mesh(new BoxGeometry(0.08, 0.2, 0.1), toon('#3a3f58'));
  grip.position.set(0, -0.15, 0.08);
  grip.rotation.x = -0.25;
  g.add(body, barrel, ring, grip);
  return g;
}

/** Chaingun: a cluster of thin barrels that spin while firing. */
function buzzlineModel(): Group {
  const g = new Group();
  const body = new Mesh(new BoxGeometry(0.15, 0.17, 0.42), toon('#2f3550'));
  const spin = new Group();
  spin.name = 'spin';
  spin.position.set(0, 0.02, -0.3);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const b = new Mesh(new CylinderGeometry(0.022, 0.022, 0.42, 8), toon('#c9d2ff'));
    b.rotation.x = Math.PI / 2;
    b.position.set(Math.cos(a) * 0.05, Math.sin(a) * 0.05, -0.1);
    spin.add(b);
  }
  const band = new Mesh(new TorusGeometry(0.075, 0.018, 6, 18), toon('#ffd23f'));
  band.position.z = -0.25;
  spin.add(band);
  const grip = new Mesh(new BoxGeometry(0.08, 0.2, 0.1), toon('#ffd23f'));
  grip.position.set(0, -0.15, 0.06);
  grip.rotation.x = -0.25;
  g.add(body, spin, grip);
  return g;
}

/**
 * First-person weapon models, parented to the camera: bob with speed, kick on
 * every shot, dip down and back up on a weapon switch, muzzle flash.
 */
export class WeaponView {
  readonly root = new Group();
  private models: Group[];
  private flash: Mesh;
  private light: PointLight;
  private current = -1;
  private kick = 0;
  private switchT = 1;
  private bob = 0;
  private flashT = 0;
  private spinSpeed = 0;

  constructor(camera: PerspectiveCamera) {
    this.models = [ringerModel(), buzzlineModel()];
    for (const m of this.models) {
      m.visible = false;
      this.root.add(m);
    }
    this.flash = new Mesh(
      new SphereGeometry(0.09, 10, 8),
      new MeshBasicMaterial({
        color: new Color('#fff3b0'),
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.light = new PointLight(new Color('#ffd58a'), 0, 8);
    this.root.add(this.flash, this.light);
    this.root.position.set(0.26, -0.24, -0.62);
    this.root.scale.setScalar(0.55);
    camera.add(this.root);
  }

  set visible(v: boolean) {
    this.root.visible = v;
  }

  /** Called on every shot we fire. */
  fired(weapon: number): void {
    const def = WEAPONS[weapon]!;
    this.kick = Math.min(1, this.kick + (def.kind === WeaponKind.Projectile ? 1 : 0.25));
    this.flashT = def.kind === WeaponKind.Projectile ? 0.07 : 0.04;
    if (def.kind === WeaponKind.Hitscan) this.spinSpeed = 40;
  }

  update(dt: number, weapon: number, switching: boolean, speed: number, grounded: boolean): void {
    if (weapon !== this.current) {
      this.current = weapon;
      this.switchT = 0;
    }
    this.switchT = switching ? Math.min(this.switchT, 0.5) : Math.min(1, this.switchT + dt * 4);
    const showIdx = WEAPONS[weapon]?.kind === WeaponKind.Projectile ? 0 : 1;
    this.models.forEach((m, i) => (m.visible = i === showIdx));
    const model = this.models[showIdx]!;
    this.kick *= Math.pow(0.5, dt / 0.06);
    this.bob += dt * (grounded ? Math.min(speed, 12) * 0.9 : 0);
    const dip = (1 - this.switchT) * 0.35;
    model.position.set(
      Math.sin(this.bob) * 0.012,
      -dip + Math.abs(Math.cos(this.bob)) * 0.01,
      this.kick * 0.09,
    );
    model.rotation.x = this.kick * 0.25 - dip;
    const spin = model.getObjectByName('spin');
    if (spin) spin.rotation.z += this.spinSpeed * dt;
    this.spinSpeed *= Math.pow(0.5, dt / 0.25);
    this.flashT = Math.max(0, this.flashT - dt);
    const on = this.flashT > 0;
    this.flash.visible = on;
    this.flash.position.set(0, 0.04, -0.6);
    this.flash.scale.setScalar(on ? 1 + Math.random() * 0.6 : 1);
    this.light.intensity = on ? 3 : 0;
    this.light.position.set(0, 0.04, -0.6);
  }
}
