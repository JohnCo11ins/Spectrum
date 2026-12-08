import {
  AdditiveBlending,
  Box3,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  SphereGeometry,
  Vector3,
  type PerspectiveCamera,
} from 'three';
import { WEAPON_NAMES, WEAPONS, WeaponKind, type ArmorClass } from '@spectrum/core';
import { gameMaterials } from '../assets/shared.js';
import { barnyardGrip, barnyardWeapon, onBarnyardWeaponsLoaded } from './barnyardWeapons.js';
import { CREATURES, armPiece, onCreatureLoaded } from './creature.js';
import {
  WEAPON_MODEL_FOR,
  WEAPON_MODEL_IDS,
  weaponModel,
  type WeaponModelId,
} from '../assets/weapons.js';

const FALLBACK = { projectile: 'ringer', hitscan: 'buzzline' } as const;
/** Tallest a barnyard weapon may stand in view (model metres, before the view's own scale). */
const VIEW_HEIGHT = 0.6;
/** The arm in view: size (times the animal's scale), direction from the hand, roll about it. */
const ARM_SCALE = 1.35;
const ARM_DIR = new Vector3(0.45, -0.75, 0.5).normalize();
const ARM_ROLL = 0;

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
  private armor: ArmorClass | null = null;
  /** Front of each model along Z (where the flash goes). */
  private readonly muzzle = new Map<WeaponModelId, number>();

  constructor(camera: PerspectiveCamera) {
    this.buildModels();
    onBarnyardWeaponsLoaded(() => this.buildModels());
    onCreatureLoaded(() => this.buildModels());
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
    this.muzzle.clear();
    for (const id of WEAPON_MODEL_IDS) {
      const m = this.viewModel(id);
      m.visible = false;
      // Muzzle flash at the front of whatever model this is.
      this.muzzle.set(id, new Box3().setFromObject(m).min.z);
      this.models.set(id, m);
      this.root.add(m);
    }
  }

  /**
   * The model held in view. Barnyard models are taller and chunkier than the
   * recipes, so they are scaled to a common height and centred on the sight line.
   */
  private viewModel(id: WeaponModelId): Group {
    const loaded = barnyardWeapon(id);
    if (!loaded) return weaponModel(gameMaterials, id, this.team);
    const inner = loaded.clone();
    const box = new Box3().setFromObject(inner);
    const height = box.max.y - box.min.y;
    const k = Math.min(1, VIEW_HEIGHT / height);
    inner.scale.setScalar(k);
    inner.position.y = -((box.min.y + box.max.y) / 2) * k - 0.04;
    // Turned in toward the crosshair and tipped down a little, so the side and
    // top of the gun show instead of only its back.
    inner.rotation.set(-0.08, 0.32, 0, 'YXZ');
    inner.position.x = -0.05;
    const g = new Group();
    g.add(inner);
    this.addArm(id, inner, k);
    return g;
  }

  /**
   * The animal's own arm (cut from its mesh) with the hand on the grip,
   * reaching back toward the bottom-right corner of the screen. Being a child
   * of the weapon, it kicks and dips with it.
   */
  private addArm(id: WeaponModelId, inner: Group, k: number): void {
    const piece = this.armor ? armPiece(this.armor) : null;
    const grip = barnyardGrip(id);
    const spec = this.armor ? CREATURES[this.armor] : undefined;
    if (!piece || !grip || !spec) return;
    const arm = new Mesh(piece.geometry, piece.material);
    arm.name = 'arm';
    // Size in the view's space, independent of how much the weapon was scaled.
    arm.scale.setScalar((ARM_SCALE * spec.scale) / k);
    arm.position.copy(grip);
    // toShoulder (model space) -> toward the screen corner (outer space), then into inner space.
    inner.updateMatrix();
    const want = ARM_DIR.clone().applyQuaternion(inner.quaternion.clone().invert());
    arm.quaternion.setFromUnitVectors(piece.toShoulder, want);
    arm.rotateOnWorldAxis(want, ARM_ROLL);
    inner.add(arm);
  }

  /** Our class: whose arm holds the weapon in view. */
  setArmor(armor: ArmorClass): void {
    if (armor === this.armor) return;
    this.armor = armor;
    this.buildModels();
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
    const mz = this.muzzle.get(showId) ?? -0.6;
    this.flash.position.set(0, 0.04, mz);
    this.flash.scale.setScalar(on ? 1 + Math.random() * 0.6 : 1);
    this.light.intensity = on ? 3 : 0;
    this.light.position.set(0, 0.04, mz);
  }
}
