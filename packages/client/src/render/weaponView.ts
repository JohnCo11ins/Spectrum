import {
  AdditiveBlending,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  SphereGeometry,
  type PerspectiveCamera,
} from 'three';
import { WEAPON_NAMES, WEAPONS, WeaponKind } from '@spectrum/core';
import { gameMaterials } from '../assets/shared.js';
import {
  WEAPON_MODEL_FOR,
  WEAPON_MODEL_IDS,
  weaponModel,
  type WeaponModelId,
} from '../assets/weapons.js';

const FALLBACK = { projectile: 'ringer', hitscan: 'buzzline' } as const;

/**
 * First-person weapon models, parented to the camera: bob with speed, kick on
 * every shot, dip down and back up on a weapon switch, muzzle flash.
 */
export class WeaponView {
  readonly root = new Group();
  private models = new Map<WeaponModelId, Group>();
  private team: 0 | 1 = 0;
  private flash: Mesh;
  private light: PointLight;
  private current = -1;
  private kick = 0;
  private switchT = 1;
  private bob = 0;
  private flashT = 0;
  private spinSpeed = 0;

  constructor(camera: PerspectiveCamera) {
    this.buildModels();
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

  /** The recipe models for a team (team-coloured accents). */
  private buildModels(): void {
    for (const m of this.models.values()) this.root.remove(m);
    this.models.clear();
    for (const id of WEAPON_MODEL_IDS) {
      const m = weaponModel(gameMaterials, id, this.team);
      m.visible = false;
      this.models.set(id, m);
      this.root.add(m);
    }
  }

  /** Re-tint for the local player's team. */
  setTeam(team: 0 | 1): void {
    if (team === this.team) return;
    this.team = team;
    this.buildModels();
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

  /** Spin-up guns turn their barrels while the trigger winds them up (0..1). */
  spinning(fraction: number): void {
    this.spinSpeed = Math.max(this.spinSpeed, fraction * 40);
  }

  update(dt: number, weapon: number, switching: boolean, speed: number, grounded: boolean): void {
    if (weapon !== this.current) {
      this.current = weapon;
      this.switchT = 0;
    }
    this.switchT = switching ? Math.min(this.switchT, 0.5) : Math.min(1, this.switchT + dt * 4);
    const showId: WeaponModelId =
      WEAPON_MODEL_FOR[WEAPON_NAMES[weapon] ?? ''] ??
      (WEAPONS[weapon]?.kind === WeaponKind.Projectile ? FALLBACK.projectile : FALLBACK.hitscan);
    for (const [id, m] of this.models) m.visible = id === showId;
    const model = this.models.get(showId)!;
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
