import {
  AdditiveBlending,
  NormalBlending,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
  type Material,
} from 'three';
import {
  StructureKind,
  FlagState,
  dequantizePitch,
  dequantizeYaw,
  type NetFlag,
  type NetStructure,
} from '@spectrum/core';
import { Palette } from './palette.js';
import { gameMaterials } from '../assets/shared.js';
import {
  flag as flagAsset,
  generator,
  beacon,
  forceField,
  jumpPad,
  launchPad,
  motionSensor,
  remoteStation,
  sensor,
  station,
  turret,
  type StructureAsset,
} from '../assets/structures.js';

const BAR_GEO = new PlaneGeometry(1.6, 0.16);
const BAR_FILL_GEO = new PlaneGeometry(1.6, 0.16).translate(0.8, 0, 0);

const INK = new Color('#1b1f3b');
const DEAD = new Color('#3a3d4f');
const UNPOWERED = new Color('#7a7f99');

interface StructureView {
  root: Group;
  kind: number;
  team: 0 | 1;
  /** Parts tinted by state (team colour when working, grey when off). */
  glow: MeshStandardMaterial;
  /** Turret head (yaw) and barrel (pitch). */
  head: Group | null;
  barrel: Group | null;
  spinner: Group | null;
  /** Parts shown only while working (station hologram). */
  powerOnly: Group | null;
  /** Floating health bar. */
  bar: Mesh;
  barBack: Mesh;
  smoke: number;
  seen: number;
  target: { yaw: number; pitch: number };
  net: NetStructure;
}

interface FlagView {
  root: Group;
  /** The egg (bobs and turns) and the nest it sits over (left at home when carried). */
  cloth: Group;
  nest: Group;
  beacon: Mesh;
  state: number;
}

/**
 * Base structures and flags, driven by snapshots: generators (spinning core),
 * inventory stations (pads with a hologram ring), base turrets and deployed
 * mini-turrets (aim follows the server), sensors, and the two flags. A working
 * structure glows in its team colour; unpowered ones go grey and stop moving,
 * destroyed ones go dark and smoke. Models come from assets/structures.ts.
 */
export class BaseViews {
  readonly root = new Group();
  private structures = new Map<number, StructureView>();
  private flags: FlagView[] = [];
  private flagData: NetFlag[] = [];
  private readonly mats: Material[] = [];
  private t = 0;
  private readonly tmp = new Vector3();
  /** Emits smoke puffs at a position (jet particle system). */
  onSmoke: (at: Vector3) => void = () => {};

  constructor() {
    for (const team of [0, 1] as const) this.flags.push(this.buildFlag(team));
  }

  /** Drop everything (new map). */
  clear(): void {
    for (const v of this.structures.values()) this.root.remove(v.root);
    this.structures.clear();
    this.flagData = [];
    for (const f of this.flags) f.root.visible = false;
  }

  apply(structures: readonly NetStructure[], flags: readonly NetFlag[]): void {
    const now = performance.now();
    for (const s of structures) {
      let v = this.structures.get(s.id);
      if (!v || v.kind !== s.kind || v.team !== s.team) {
        if (v) this.root.remove(v.root);
        v = this.build(s);
        this.structures.set(s.id, v);
        this.root.add(v.root);
      }
      v.net = s;
      v.seen = now;
      v.target.yaw = dequantizeYaw(s.yaw);
      v.target.pitch = dequantizePitch(s.pitch);
      v.root.position.set(s.x, s.y, s.z);
      const on = s.online && s.powered;
      v.glow.color.copy(!s.online ? DEAD : on ? Palette.team[s.team] : UNPOWERED);
      v.glow.emissive.copy(on ? Palette.team[s.team] : INK);
      v.glow.emissiveIntensity = on ? 0.55 : 0.05;
      if (v.powerOnly) v.powerOnly.visible = on;
      v.bar.scale.x = Math.max(0.001, s.health);
      (v.bar.material as MeshBasicMaterial).color.set(
        !s.online ? '#ff3b3b' : s.health < 0.4 ? '#ffb02e' : '#7dff8a',
      );
    }
    // Structures that vanish (a destroyed mini-turret, a new map) are removed.
    for (const [id, v] of this.structures) {
      if (now - v.seen > 1500) {
        this.root.remove(v.root);
        this.structures.delete(id);
      }
    }
    this.flagData = [...flags];
  }

  /** Structures for the HUD (generator status). */
  list(): NetStructure[] {
    return [...this.structures.values()].map((v) => v.net);
  }

  flagStates(): readonly NetFlag[] {
    return this.flagData;
  }

  /**
   * Per frame. `carrierPos` gives where a carrier is drawn (remote players at
   * their delayed render time, ourselves at our predicted position).
   */
  update(dt: number, carrierPos: (id: number, out: Vector3) => Vector3 | null): void {
    this.t += dt;
    const k = 1 - Math.pow(0.001, dt);
    for (const v of this.structures.values()) {
      const s = v.net;
      const working = s.online && s.powered;
      if (v.head) {
        let dy = v.target.yaw - v.head.rotation.y;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        v.head.rotation.y += dy * k;
        if (v.barrel) v.barrel.rotation.x += (v.target.pitch - v.barrel.rotation.x) * k;
      }
      if (v.spinner && working) v.spinner.rotation.y += dt * 2.5;
      if (!s.online) {
        v.smoke -= dt;
        if (v.smoke <= 0) {
          v.smoke = 0.25;
          this.onSmoke(this.tmp.set(s.x, s.y + 2.5, s.z));
        }
      }
    }
    for (let i = 0; i < this.flags.length; i++) {
      const f = this.flags[i]!;
      const d = this.flagData[i];
      f.root.visible = !!d;
      if (!d) continue;
      let at: Vector3 | null = null;
      if (d.state === FlagState.Carried) {
        at = carrierPos(d.carrier, this.tmp);
        if (at) at.y += 1.1; // on the carrier's back
      }
      if (!at) at = this.tmp.set(d.x, d.y, d.z);
      f.root.position.copy(at);
      const carried = d.state === FlagState.Carried;
      f.root.scale.setScalar(carried ? 0.8 : 1);
      // The egg turns and bobs over its nest; carried, it rides snug on the back.
      f.nest.visible = !carried;
      f.cloth.rotation.y = this.t * 1.4 + i;
      f.cloth.position.y = carried ? -0.2 : 0.55 + Math.sin(this.t * 2.2 + i) * 0.12;
      f.cloth.rotation.z = carried ? 0 : Math.sin(this.t * 1.7 + i) * 0.08;
      f.beacon.visible = d.state !== FlagState.Carried;
      (f.beacon.material as MeshBasicMaterial).opacity =
        d.state === FlagState.Dropped ? 0.35 + 0.25 * Math.sin(this.t * 8) : 0.22;
    }
  }

  /** A translucent team hologram material (station holograms, force field panes). */
  private holo(color: Color, opacity = 0.18, additive = true): MeshBasicMaterial {
    const m = new MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: DoubleSide,
      // Additive glows on dark interiors; a wall over bright snow needs normal blending to show.
      blending: additive ? AdditiveBlending : NormalBlending,
      depthWrite: false,
    });
    this.mats.push(m);
    return m;
  }

  private material(color: Color, emissive = 0): MeshStandardMaterial {
    const m = new MeshStandardMaterial({
      color,
      roughness: 0.55,
      emissive: color,
      emissiveIntensity: emissive,
    });
    this.mats.push(m);
    return m;
  }

  private build(s: NetStructure): StructureView {
    const team = Palette.team[s.team];
    // Per-structure state material: team glow when working, grey when off, dark when destroyed.
    const glow = this.material(team.clone(), 0.55);
    let a: StructureAsset;
    switch (s.kind) {
      case StructureKind.Generator:
        a = generator(gameMaterials, s.team, glow);
        break;
      case StructureKind.Station:
        a = station(gameMaterials, s.team, glow, this.holo(team));
        break;
      case StructureKind.Sensor:
        a = sensor(gameMaterials, s.team, glow);
        break;
      case StructureKind.MotionSensor:
        a = motionSensor(gameMaterials, s.team, glow);
        break;
      case StructureKind.Beacon:
        a = beacon(gameMaterials, s.team, glow);
        break;
      case StructureKind.RemoteStation:
        a = remoteStation(gameMaterials, s.team, glow, this.holo(team));
        break;
      case StructureKind.ForceField:
        a = forceField(gameMaterials, s.team, glow, this.holo(team, 0.35, false));
        // Walls face the way they were placed (the yaw arrives quantised).
        a.root.rotation.y = dequantizeYaw(s.yaw);
        break;
      case StructureKind.JumpPad:
        a = jumpPad(gameMaterials, s.team, glow);
        break;
      case StructureKind.LaunchPad:
        a = launchPad(gameMaterials, s.team, glow);
        a.root.rotation.y = dequantizeYaw(s.yaw);
        break;
      default:
        a = turret(gameMaterials, s.team, glow, s.kind === StructureKind.MiniTurret);
    }
    const root = a.root;
    const barBack = new Mesh(
      BAR_GEO,
      new MeshBasicMaterial({ color: INK, depthTest: false, transparent: true, opacity: 0.6 }),
    );
    const bar = new Mesh(
      BAR_FILL_GEO,
      new MeshBasicMaterial({ color: '#7dff8a', depthTest: false }),
    );
    bar.position.set(-0.8, a.barY, 0.01);
    barBack.position.set(0, a.barY, 0);
    bar.renderOrder = barBack.renderOrder = 5;
    root.add(barBack, bar);
    return {
      root,
      kind: s.kind,
      team: s.team,
      glow,
      head: a.head,
      barrel: a.barrel,
      spinner: a.spinner,
      powerOnly: a.powerOnly,
      bar,
      barBack,
      smoke: 0,
      seen: 0,
      target: { yaw: 0, pitch: 0 },
      net: s,
    };
  }

  /** Billboard the health bars toward the camera. */
  face(camera: { quaternion: import('three').Quaternion }): void {
    for (const v of this.structures.values()) {
      // Undo the structure's own yaw (force field walls are rotated).
      v.bar.quaternion.copy(v.root.quaternion).invert().multiply(camera.quaternion);
      v.barBack.quaternion.copy(v.bar.quaternion);
    }
  }

  private buildFlag(team: 0 | 1): FlagView {
    const color = Palette.team[team];
    const { root, cloth, nest } = flagAsset(gameMaterials, team);
    const beacon = new Mesh(
      new CylinderGeometry(0.5, 0.5, 60, 10, 1, true),
      new MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.22,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
      }),
    );
    beacon.position.y = 30;
    root.add(beacon);
    root.visible = false;
    this.root.add(root);
    return { root, cloth, nest, beacon, state: FlagState.Home };
  }
}
