import { ServerStorage } from '@rbxts/services';
import { fighters, type Fighter } from 'shared/roster';

/**
 * Lag compensation for players' shots, at AI animals and (launch phase 3, item 83) at other
 * players' animals too.
 *
 * AI animals live on the server, and each player sees them a little in the past: Roblox
 * smooths their movement over about a tenth of a second, plus the trip across the network.
 * A player who aims dead on an AI they see is aiming where it was, so without this, shots
 * that look like hits pass just behind it. Other players' animals reach the shooter's screen
 * through the server the same way, so they are put back by the same amount: the shot lands
 * where the shooter saw it, up to MAX_REWIND.
 *
 * So the server keeps the last second of where each AI's hit box was, and tests a player's
 * shot against copies of the hit boxes ("ghosts") put back to where that player saw them.
 * The ghosts live in a WorldModel in ServerStorage: players never see or hit them.
 */

/** How long to keep, in seconds. */
const KEEP = 1;
/** Roblox's smoothing of other animals' movement on each screen, in seconds. */
const SMOOTHING = 0.1;
/** Never put AI back further than this, so a very laggy player can't hit them round corners. */
export const MAX_REWIND = 0.5;

interface Sample {
  t: number;
  cf: CFrame;
}

interface Ghost {
  ai: Fighter;
  box: Part;
  samples: Sample[];
}

export class LagComp {
  private readonly world = new Instance('WorldModel');
  private readonly ghosts = new Map<Fighter, Ghost>();
  private readonly owners = new Map<Instance, Fighter>();
  private rewoundTo = -1;

  constructor() {
    this.world.Name = 'AIHitHistory';
    this.world.Parent = ServerStorage;
  }

  /** Note where every living AI's hit box is now. Call once a frame. */
  record(): void {
    const now = os.clock();
    const alive = new Map<Fighter, boolean>();
    for (const ai of fighters()) {
      const box = ai.Character?.FindFirstChild('Hitbox');
      const hum = ai.Character?.FindFirstChildOfClass('Humanoid');
      if (!box || !box.IsA('BasePart') || !hum || hum.Health <= 0) continue;
      alive.set(ai, true);
      let g = this.ghosts.get(ai);
      if (g && g.box.Size !== box.Size) {
        // Crouching: the same animal, a different height. Its history stays, so ducking can't shake off a shot.
        g.box.Size = box.Size;
      }
      if (!g) {
        const part = new Instance('Part');
        part.Name = ai.Name;
        part.Size = box.Size;
        part.Anchored = true;
        part.CanCollide = false;
        part.CanTouch = false;
        part.CanQuery = true;
        part.Parent = this.world;
        g = { ai, box: part, samples: [] };
        this.ghosts.set(ai, g);
        this.owners.set(part, ai);
      }
      g.samples.push({ t: now, cf: box.CFrame });
      while (g.samples.size() > 2 && now - g.samples[0].t > KEEP) g.samples.shift();
    }
    // Knocked out or gone: nothing to hit, and a fresh history after respawning.
    for (const [ai, g] of this.ghosts) if (!alive.has(ai)) this.drop(g);
    this.rewoundTo = -1;
  }

  private drop(g: Ghost): void {
    this.owners.delete(g.box);
    this.ghosts.delete(g.ai);
    g.box.Destroy();
  }

  /** How far in the past `player` sees AI animals, in seconds. */
  lagOf(player: Player): number {
    return math.clamp(player.GetNetworkPing() + SMOOTHING, 0, MAX_REWIND);
  }

  /** Where `g` was `ago` seconds back, between the two nearest notes. */
  private past(g: Ghost, ago: number): CFrame | undefined {
    const s = g.samples;
    const n = s.size();
    if (n === 0) return undefined;
    const t = os.clock() - ago;
    if (t >= s[n - 1].t) return s[n - 1].cf;
    for (let i = n - 1; i > 0; i--) {
      const a = s[i - 1];
      if (a.t <= t) {
        const b = s[i];
        return a.cf.Lerp(b.cf, math.clamp((t - a.t) / math.max(b.t - a.t, 1e-3), 0, 1));
      }
    }
    return s[0].cf;
  }

  /** Put every ghost where its AI was `ago` seconds back. */
  rewind(ago: number): void {
    // Shots from one player share a lag; skip the work when it hasn't changed.
    const key = math.floor(ago * 50 + 0.5);
    if (key === this.rewoundTo) return;
    this.rewoundTo = key;
    for (const [, g] of this.ghosts) {
      const cf = this.past(g, ago);
      if (cf) g.box.CFrame = cf;
    }
  }

  /** Where `ai`'s body was `ago` seconds back (its hit box centre), for splash damage. */
  pastPosition(ai: Fighter, ago: number): Vector3 | undefined {
    const g = this.ghosts.get(ai);
    return g ? this.past(g, ago)?.Position : undefined;
  }

  /**
   * The first ghost along a line (radius 0) or a ball's path (radius > 0), after `rewind`.
   * `skip` leaves out ghosts already struck by a piercing shot.
   */
  cast(
    origin: Vector3,
    path: Vector3,
    radius = 0,
    skip: Instance[] = [],
  ): { ai: Fighter; at: Vector3; part: Instance } | undefined {
    if (path.Magnitude < 1e-3) return undefined;
    const params = new RaycastParams();
    params.FilterType = Enum.RaycastFilterType.Exclude;
    params.FilterDescendantsInstances = skip;
    const hit = radius > 0 ? this.world.Spherecast(origin, radius, path, params) : this.world.Raycast(origin, path, params);
    if (!hit) return undefined;
    const ai = this.owners.get(hit.Instance);
    return ai ? { ai, at: hit.Position, part: hit.Instance } : undefined;
  }

  /** The copies standing in for `who` (teammates a shot should pass through). */
  ghostsOf(who: readonly unknown[]): Instance[] {
    const out: Instance[] = [];
    for (const f of who) {
      const g = this.ghosts.get(f as Fighter);
      if (g) out.push(g.box);
    }
    return out;
  }

  /** Every animal's body, to leave out of a player's shot in the real world (the copies stand in). */
  bodies(): Instance[] {
    const out: Instance[] = [];
    for (const f of fighters()) if (f.Character) out.push(f.Character);
    return out;
  }
}
