import { CollectionService, Workspace } from '@rbxts/services';
import { GRAVITY } from './movement';
import { throughWire, type WeaponDef } from './weapons';

/**
 * Shot paths shared by the server (which decides hits) and the clients (which draw them), so a
 * bouncing pumpkin or a turnip chasing its target is drawn along the same path the server flies.
 */

/**
 * `dir` turned by a random amount within `spreadDeg` (edge to edge). With `rng`, the turn comes
 * from it, so a screen and the server given the same seed throw the same pattern (combat audit 2.01).
 */
export function spreadDir(dir: Vector3, spreadDeg: number, rng?: Random): Vector3 {
  if (spreadDeg <= 0) return dir;
  const s = math.rad(spreadDeg);
  const roll = () => (rng ? rng.NextNumber() : math.random());
  // Uniform over a disc, so pellets fill the cone rather than bunching in a square.
  const r = math.sqrt(roll()) * 0.5 * s;
  const a = roll() * math.pi * 2;
  return CFrame.lookAt(Vector3.zero, dir).mul(CFrame.Angles(math.sin(a) * r, math.cos(a) * r, 0)).LookVector;
}

/**
 * Chain-link fence (Chopper Hill's), by tag. Anything solid stops a ray whatever its CanQuery says,
 * so shots that should slip through have to leave it out of their filter.
 */
export const WIRE_TAG = 'Wire';

/** The fence to leave out of a shot's filter: all of it, or none for one that bursts on it. */
export function wireFor(def: WeaponDef): Instance[] {
  return throughWire(def) ? CollectionService.GetTagged(WIRE_TAG) : [];
}

export function isWire(part: Instance): boolean {
  return CollectionService.GetTagged(WIRE_TAG).some((w) => part.IsDescendantOf(w));
}

/** Whether a flight that struck `hit` bounces on: never off an animal, nor off a fence, where it bursts. */
export function bouncesFrom(f: Flight, hit: RaycastResult, def: WeaponDef): boolean {
  return def.bounce !== undefined && f.t < def.lifetime && !characterOf(hit.Instance) && !isWire(hit.Instance);
}

/** The largest shot seed: one a Random takes, and one that survives the trip as a number. */
export const SEED_MAX = 2147483646;

/** A valid shot seed from a request, if it is one. */
export function isSeed(x: unknown): x is number {
  return typeIs(x, 'number') && x >= 1 && x <= SEED_MAX && x % 1 === 0;
}

/** The spread dice for round `round` of the shot with `seed`: the same on every machine. */
export function shotDice(seed: number, round: number): Random {
  return new Random(seed + round * 7919);
}

/** The character model a part belongs to, if any. */
export function characterOf(part: Instance): Model | undefined {
  let node: Instance | undefined = part;
  while (node && node !== Workspace) {
    if (node.IsA('Model') && node.FindFirstChildOfClass('Humanoid')) return node;
    node = node.Parent;
  }
  return undefined;
}

export interface Flight {
  pos: Vector3;
  vel: Vector3;
  t: number;
}

/**
 * Moves a projectile one step: gravity, a turn towards `target` for homing shots, and a raycast
 * along the way. Returns what it struck (the flight is left at the start of the step then).
 */
export function flyStep(
  f: Flight,
  def: WeaponDef,
  dt: number,
  params: RaycastParams,
  target?: Vector3,
): RaycastResult | undefined {
  const g = GRAVITY * def.gravityScale;
  if (def.homing !== undefined && target && f.t < (def.homingTime ?? math.huge)) {
    const want = target.sub(f.pos);
    if (want.Magnitude > 0.5) {
      const speed = f.vel.Magnitude;
      const now = f.vel.Unit;
      const to = want.Unit;
      const angle = math.acos(math.clamp(now.Dot(to), -1, 1));
      const turn = math.rad(def.homing) * dt;
      if (angle > 1e-3) {
        const k = math.min(1, turn / angle);
        // Turn part way along the arc between the two directions.
        f.vel = now.Lerp(to, k).Unit.mul(speed);
      }
    }
  }
  const ahead = f.pos.add(f.vel.mul(dt)).sub(new Vector3(0, 0.5 * g * dt * dt, 0));
  const hit = Workspace.Raycast(f.pos, ahead.sub(f.pos), params);
  f.t += dt;
  if (hit) return hit;
  f.pos = ahead;
  f.vel = f.vel.sub(new Vector3(0, g * dt, 0));
  return undefined;
}

/** Bounces a flight off a surface it struck, keeping `def.bounce` of its speed. */
export function bounceOff(f: Flight, hit: RaycastResult, def: WeaponDef): void {
  const n = hit.Normal;
  f.vel = f.vel.sub(n.mul(2 * f.vel.Dot(n))).mul(def.bounce ?? 0);
  f.pos = hit.Position.add(n.mul(0.3));
}

export interface Trace {
  /** Where the line stopped. */
  stop: Vector3;
  /** Animals the line went into, in order, with where it struck each. */
  hits: { model: Model; at: Vector3 }[];
  /** The surface it ended on, if any. */
  surface?: RaycastResult;
}

/**
 * A hitscan line. Stops at the first animal unless `def.pierce`, in which case it carries on
 * through up to six. `skip` is left as it was.
 */
export function traceLine(origin: Vector3, dir: Vector3, def: WeaponDef, skip: Instance[]): Trace {
  const range = def.range ?? 300;
  const hits: Trace['hits'] = [];
  const ignore = [...skip];
  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Exclude;
  let from = origin;
  let left = range;
  for (let i = 0; i < 7; i++) {
    params.FilterDescendantsInstances = ignore;
    const hit = Workspace.Raycast(from, dir.mul(left), params);
    if (!hit) return { stop: from.add(dir.mul(left)), hits };
    const model = characterOf(hit.Instance);
    if (!model) return { stop: hit.Position, hits, surface: hit };
    hits.push({ model, at: hit.Position });
    if (!def.pierce) return { stop: hit.Position, hits };
    ignore.push(model);
    left -= hit.Position.sub(from).Magnitude;
    from = hit.Position;
    if (left <= 0) break;
  }
  return { stop: from, hits };
}
