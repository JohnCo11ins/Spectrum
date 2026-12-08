import { Group, Vector3 } from 'three';
import {
  MoveMode,
  RemoteBuffer,
  WEAPON_NAMES,
  ServerClock,
  armorMovement,
  dequantizeYaw,
  type NetPlayer,
  type ArmorClass,
  type RemoteView,
  type RosterEntry,
  type Target,
} from '@spectrum/core';
import { Avatar } from './avatar.js';
import { WEAPON_MODEL_FOR } from '../assets/weapons.js';
import type { Particles } from './particles.js';

const ZERO = new Vector3();

interface Remote {
  avatar: Avatar;
  buffer: RemoteBuffer;
  seen: number;
  /** Latest interpolated view (this frame). */
  view: RemoteView | null;
}

/**
 * Remote players, drawn 100 ms in the past (core RemoteBuffer: Hermite
 * interpolation through velocities, brief extrapolation, no blending across a
 * respawn). The bots in the network suite use the same buffer, so what they
 * measure is what players see. Also provides the hitboxes our predicted discs
 * fly against, at the same render time.
 */
export class PlayerViews {
  readonly root = new Group();
  readonly clock: ServerClock;
  private remotes = new Map<number, Remote>();
  private roster = new Map<number, RosterEntry>();
  private readonly tmp = new Vector3();
  private readonly nozzle = new Vector3();
  /** Our team: enemies our sensors spot get a marker (-1 spectating: none). */
  myTeam = -1;

  constructor(
    tickRate: number,
    private readonly fx: Particles,
  ) {
    this.clock = new ServerClock(tickRate);
  }

  setRoster(roster: ReadonlyMap<number, RosterEntry>): void {
    this.roster = new Map(roster);
    for (const [id, r] of this.remotes) {
      if (!roster.has(id)) this.drop(id, r);
    }
  }

  apply(tick: number, players: readonly NetPlayer[]): void {
    const now = performance.now();
    this.clock.observe(tick, now);
    for (const p of players) {
      let r = this.remotes.get(p.id);
      if (!r) {
        const info = this.roster.get(p.id);
        const avatar = new Avatar(p.team, p.armor, info?.name ?? `#${p.id}`);
        this.root.add(avatar.root);
        r = { avatar, buffer: new RemoteBuffer(), seen: now, view: null };
        this.remotes.set(p.id, r);
      }
      r.buffer.push(tick, p);
      r.seen = now;
    }
    for (const [id, r] of this.remotes) if (now - r.seen > 2000) this.drop(id, r);
  }

  private drop(id: number, r: Remote): void {
    this.root.remove(r.avatar.root);
    r.avatar.dispose();
    this.remotes.delete(id);
  }

  /** Current interpolation render tick (what we see, and what we tell the server we see). */
  renderTick(): number {
    return this.clock.renderTick(performance.now());
  }

  update(dt: number): void {
    if (!this.clock.ready) return;
    const t = this.renderTick();
    for (const r of this.remotes.values()) {
      const v = r.buffer.sample(t, r.view ?? undefined);
      r.view = v;
      if (!v) continue;
      const p = v.p;
      r.avatar.root.visible = p.alive;
      r.avatar.setSpotted(!!p.spotted && this.myTeam >= 0 && p.team !== this.myTeam);
      const model = WEAPON_MODEL_FOR[WEAPON_NAMES[p.weapon] ?? ''];
      if (model) r.avatar.setWeapon(model);
      r.avatar.root.position.set(v.x, v.y, v.z);
      const ya = dequantizeYaw(v.yaw);
      let dy = dequantizeYaw(v.yawNext) - ya;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      const jetting = p.mode === MoveMode.Jetting;
      this.tmp.set(v.vx, v.vy, v.vz);
      r.avatar.pose(ya + dy * v.k, p.mode, this.tmp, dt);
      if (p.alive && p.mode === MoveMode.Skiing)
        this.fx.spray(r.avatar.root.position, this.tmp, this.tmp.length());
      if (jetting && p.alive) {
        for (const n of r.avatar.nozzles) {
          n.getWorldPosition(this.nozzle);
          this.fx.emit(this.nozzle, this.tmp, 2, p.team);
        }
      }
    }
  }

  /**
   * Riders: draw each seated remote at its seat on the vehicle as drawn this
   * frame (so they never lag behind the hull), seated still, and hide those
   * sealed inside a cockpit.
   */
  placeSeated(
    seatOf: (id: number, out: Vector3) => { yaw: number; exposed: boolean } | null,
  ): void {
    for (const [id, r] of this.remotes) {
      if (!r.view?.p.alive) continue;
      const s = seatOf(id, this.tmp);
      if (!s) continue;
      r.avatar.root.position.copy(this.tmp);
      r.avatar.root.visible = s.exposed;
      r.avatar.pose(s.yaw, MoveMode.Walking, ZERO, 0);
    }
  }

  /** Team of a player in the roster (-1 unknown). */
  teamOf(id: number): number {
    return this.roster.get(id)?.team ?? -1;
  }

  /** Enemy hitboxes as we see them this frame (for predicted projectiles). */
  targets(myTeam: number): Target[] {
    const out: Target[] = [];
    for (const r of this.remotes.values()) {
      const v = r.view;
      if (!v || v.p.team === myTeam) continue;
      const a = armorMovement(v.p.armor);
      out.push({
        id: v.p.id,
        x: v.x,
        y: v.y,
        z: v.z,
        radius: a.radius,
        height: a.height,
        alive: v.p.alive,
        mass: a.mass,
      });
    }
    return out;
  }

  /** Live players on a team as drawn this frame (command map). */
  team(team: number): { id: number; x: number; z: number }[] {
    const out: { id: number; x: number; z: number }[] = [];
    for (const r of this.remotes.values()) {
      const v = r.view;
      if (v && v.p.team === team && v.p.alive) out.push({ id: v.p.id, x: v.x, z: v.z });
    }
    return out;
  }

  /** Where a player is drawn this frame (effects, kill cam). */
  position(id: number, out: Vector3): Vector3 | null {
    const v = this.remotes.get(id)?.view;
    return v ? out.set(v.x, v.y, v.z) : null;
  }

  /** Armor class of a player as drawn this frame (null when not in view). */
  armorOf(id: number): ArmorClass | null {
    return this.remotes.get(id)?.view?.p.armor ?? null;
  }

  name(id: number): string {
    return this.roster.get(id)?.name ?? `#${id}`;
  }

  get count(): number {
    return this.remotes.size;
  }
}
