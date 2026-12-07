import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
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
  spinner: Mesh | null;
  /** Parts shown only while working (station hologram). */
  powerOnly: Mesh | null;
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
  cloth: Mesh;
  beacon: Mesh;
  state: number;
}

/**
 * Base structures and flags, driven by snapshots: generators (spinning core),
 * inventory stations (pads with a hologram ring), base turrets and deployed
 * mini-turrets (aim follows the server), sensors, and the two flags. A working
 * structure glows in its team colour; unpowered ones go grey and stop moving,
 * destroyed ones go dark and smoke. Grey-box shapes: Sprint 5 replaces them.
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
      f.root.scale.setScalar(d.state === FlagState.Carried ? 0.7 : 1);
      // Cloth flutter.
      f.cloth.rotation.y = Math.sin(this.t * 3 + i) * 0.35;
      f.beacon.visible = d.state !== FlagState.Carried;
      (f.beacon.material as MeshBasicMaterial).opacity =
        d.state === FlagState.Dropped ? 0.35 + 0.25 * Math.sin(this.t * 8) : 0.22;
    }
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
    const root = new Group();
    const team = Palette.team[s.team];
    const glow = this.material(team.clone(), 0.55);
    const body = this.material(new Color('#e3e1ea'));
    const dark = this.material(new Color('#2b2f4a'));
    const box = (w: number, h: number, d: number, m: Material, y: number) => {
      const mesh = new Mesh(new BoxGeometry(w, h, d), m);
      mesh.position.y = y;
      mesh.castShadow = true;
      root.add(mesh);
      return mesh;
    };
    let head: Group | null = null;
    let barrel: Group | null = null;
    let spinner: Mesh | null = null;
    let powerOnly: Mesh | null = null;
    let barY = 3.2;
    switch (s.kind) {
      case StructureKind.Generator: {
        box(2.6, 0.6, 2.6, dark, 0.3);
        const core = new Mesh(new CylinderGeometry(0.7, 0.7, 2.2, 8), glow);
        core.position.y = 1.7;
        root.add(core);
        spinner = new Mesh(new TorusGeometry(1.15, 0.16, 8, 24), glow);
        spinner.position.y = 1.7;
        spinner.rotation.x = Math.PI / 2;
        const tilt = new Group();
        tilt.add(spinner);
        root.add(tilt);
        box(2.6, 0.4, 2.6, body, 3.0);
        barY = 3.8;
        break;
      }
      case StructureKind.Station: {
        const pad = new Mesh(new CylinderGeometry(1.6, 1.8, 0.35, 20), body);
        pad.position.y = 0.18;
        root.add(pad);
        const ring = new Mesh(new TorusGeometry(1.25, 0.08, 6, 32), glow);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.45;
        root.add(ring);
        box(0.5, 2.4, 0.5, dark, 1.2).position.x = -1.4;
        const holo = new Mesh(
          new CylinderGeometry(1.1, 1.1, 2.2, 20, 1, true),
          new MeshBasicMaterial({
            color: team,
            transparent: true,
            opacity: 0.18,
            side: DoubleSide,
            blending: AdditiveBlending,
            depthWrite: false,
          }),
        );
        holo.position.y = 1.5;
        root.add(holo);
        powerOnly = holo;
        spinner = ring;
        barY = 3.0;
        break;
      }
      case StructureKind.Sensor: {
        box(0.4, 3.5, 0.4, dark, 1.75);
        spinner = new Mesh(new SphereGeometry(0.6, 12, 8), glow);
        spinner.position.y = 3.8;
        spinner.scale.y = 0.4;
        root.add(spinner);
        barY = 4.8;
        break;
      }
      case StructureKind.Turret:
      case StructureKind.MiniTurret: {
        const mini = s.kind === StructureKind.MiniTurret;
        const sc = mini ? 0.55 : 1;
        box(1.4 * sc, 1.0 * sc, 1.4 * sc, dark, 0.5 * sc);
        head = new Group();
        head.position.y = 1.4 * sc;
        const dome = new Mesh(new SphereGeometry(0.75 * sc, 14, 10), glow);
        dome.scale.y = 0.75;
        head.add(dome);
        barrel = new Group();
        const gun = new Mesh(new BoxGeometry(0.22 * sc, 0.22 * sc, 1.6 * sc), body);
        gun.position.z = -0.9 * sc;
        barrel.add(gun);
        head.add(barrel);
        root.add(head);
        barY = 2.6 * sc;
        break;
      }
    }
    const barBack = new Mesh(
      new PlaneGeometry(1.6, 0.16),
      new MeshBasicMaterial({ color: INK, depthTest: false, transparent: true, opacity: 0.6 }),
    );
    const bar = new Mesh(
      new PlaneGeometry(1.6, 0.16),
      new MeshBasicMaterial({ color: '#7dff8a', depthTest: false }),
    );
    bar.geometry.translate(0.8, 0, 0);
    bar.position.set(-0.8, barY, 0.01);
    barBack.position.set(0, barY, 0);
    bar.renderOrder = barBack.renderOrder = 5;
    root.add(barBack, bar);
    root.rotation.y = 0;
    return {
      root,
      kind: s.kind,
      team: s.team,
      glow,
      head,
      barrel,
      spinner,
      powerOnly,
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
      v.bar.quaternion.copy(camera.quaternion);
      v.barBack.quaternion.copy(camera.quaternion);
      // Undo the parent's yaw is unnecessary: structures are never rotated.
    }
  }

  private buildFlag(team: 0 | 1): FlagView {
    const root = new Group();
    const color = Palette.team[team];
    const pole = new Mesh(
      new CylinderGeometry(0.06, 0.06, 2.8, 6),
      this.material(new Color('#f4f1ea')),
    );
    pole.position.y = 1.4;
    root.add(pole);
    const clothGeo = new BoxGeometry(1.3, 0.85, 0.05);
    clothGeo.translate(0.65, 0, 0);
    const cloth = new Mesh(clothGeo, this.material(color.clone(), 0.6));
    cloth.position.y = 2.3;
    root.add(cloth);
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
    return { root, cloth, beacon, state: FlagState.Home };
  }
}
