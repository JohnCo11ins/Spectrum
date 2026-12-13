import { Players } from '@rbxts/services';

/**
 * Per-player limits on how often a remote is acted on (launch phase 1, Dec 2026). A client
 * that sends faster is simply ignored, so a cheat or a stuck key can't flood the server with
 * work or replication. Each remote gets a small burst and a steady rate.
 */
interface Bucket {
  tokens: number;
  at: number;
}

const buckets = new Map<Player, Map<string, Bucket>>();
Players.PlayerRemoving.Connect((p) => buckets.delete(p));

/** May `player` use remote `name` now? Allows `burst` at once, refilling `perSecond`. */
export function allow(player: Player, name: string, perSecond: number, burst = perSecond): boolean {
  let mine = buckets.get(player);
  if (!mine) {
    mine = new Map();
    buckets.set(player, mine);
  }
  const now = os.clock();
  const b = mine.get(name) ?? { tokens: burst, at: now };
  b.tokens = math.min(burst, b.tokens + (now - b.at) * perSecond);
  b.at = now;
  mine.set(name, b);
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}

/** A real, finite number (not NaN or infinity). */
export function finite(n: number): boolean {
  return n === n && n !== math.huge && n !== -math.huge;
}

/** A Vector3 whose parts are all finite. */
export function finiteVector(v: Vector3): boolean {
  return finite(v.X) && finite(v.Y) && finite(v.Z);
}
