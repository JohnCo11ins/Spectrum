import { RunService, Workspace } from '@rbxts/services';
import { STREET_SPEED, cityAllowed } from 'shared/city';
import { plausibleMove } from 'shared/movement';
import { remote } from 'shared/net';

const snapped = remote('Slowed');

/**
 * Movement check for client-simulated animals. Each heartbeat the server compares where an
 * animal is with the last position it accepted, against the time since then (client positions
 * arrive in bursts, so a single frame's dt would flag honest fast movers). A move past the speed
 * limit puts the animal back. Knockback the server sent, spawns and respawns get a grace window.
 */
interface Seen {
  pos: Vector3;
  at: number;
  graceUntil: number;
}

export class MoveGuard {
  private last = new Map<Player, Seen>();
  private strikes = new Map<Player, number>();

  /** Allow any move for `seconds` (spawn, knockback, teleport). */
  grace(player: Player, seconds: number): void {
    const graceEnd = os.clock() + seconds;
    const e = this.last.get(player);
    if (e) e.graceUntil = math.max(e.graceUntil, graceEnd);
    else this.last.set(player, { pos: Vector3.zero, at: os.clock(), graceUntil: graceEnd });
  }

  forget(player: Player): void {
    this.last.delete(player);
    this.strikes.delete(player);
  }

  /** `streets`: in the city, where nobody flies and nobody may be inside a building. */
  check(player: Player, root: BasePart, streets = false): void {
    // Studio camera tours (Workspace attribute DevFly) move animals about freely.
    if (RunService.IsStudio() && Workspace.GetAttribute('DevFly') === true) return;
    const now = os.clock();
    const pos = root.Position;
    const e = this.last.get(player);
    if (!e || now < e.graceUntil) {
      this.last.set(player, { pos, at: now, graceUntil: e ? e.graceUntil : 0 });
      return;
    }
    if (pos === e.pos) {
      // Standing still (or no update yet): don't let idle time bank a teleport.
      e.at = math.max(e.at, now - 0.25);
      return;
    }
    const elapsed = math.min(now - e.at, 0.5);
    const from = { x: e.pos.X, y: e.pos.Y, z: e.pos.Z };
    const to = { x: pos.X, y: pos.Y, z: pos.Z };
    // Falling is gravity's business: only judge the sideways part of a downward move.
    const judged = pos.Y < e.pos.Y ? { x: to.x, y: from.y, z: to.z } : to;
    if (plausibleMove(from, judged, elapsed, 0, streets ? STREET_SPEED : undefined) && (!streets || cityAllowed(pos.X, pos.Y, pos.Z) || !cityAllowed(e.pos.X, e.pos.Y, e.pos.Z))) {
      e.pos = pos;
      e.at = now;
      return;
    }
    const n = (this.strikes.get(player) ?? 0) + 1;
    this.strikes.set(player, n);
    root.AssemblyLinearVelocity = Vector3.zero;
    root.CFrame = new CFrame(e.pos).mul(root.CFrame.Rotation);
    e.at = now;
    // Say why (UX audit R12); the client shows it at most now and then.
    snapped.FireClient(player, 'snap');
    if (n % 20 === 0) warn(`[guard] ${player.Name} snapped back ${n} times`);
  }
}
