import { YARD_ATTR } from 'shared/yard';
import { EGG_GUARD_ATTR, EGG_GUARD_SHARE } from 'shared/flag';
import { SHIELD_ATTR } from 'shared/match';
import { LEARNING_ATTR } from 'shared/onboarding';
import { rolling } from './roll';
import { tallyDamage, tallyKnockout, tallyShot } from 'shared/balance';
import { knockedOut } from './events';
import { BalanceLog } from './balance';
import { KIT_BOOST_ATTR, boostShare, kitOf } from 'shared/kits';
import { DOSE_ATTR, HEAL_BANK, SELF_HEAL, afterHit, creep, dosed, flareStop, hasShot, healRoom, mostHurt, passesFriend } from 'shared/charge';
import { FightLog } from 'shared/fights';
import { COMBAT_AT, recoverAmount } from 'shared/recovery';
import { CollectionService, Players, Workspace } from '@rbxts/services';
import { Move } from 'shared/rig';
import { ANIMALS } from 'shared/animals';
import { WIRE_TAG, bounceOff, bouncesFrom, flyStep, isSeed, shotDice, spreadDir, traceLine, wireFor, type Flight } from 'shared/ballistics';
import { fallStyle, headBox, lineMeets, rangeShare } from 'shared/hits';
import { remote } from 'shared/net';
import {
  MELEE,
  MELEE_CONE,
  WEAPONS,
  damageTo,
  isWeaponId,
  knockbackAt,
  splashAt,
  spreadFor,
  type WeaponDef,
  type WeaponId,
  throughWire,
} from 'shared/weapons';
import { Breakables } from './breakables';
import { NECK_ATTR, animalOf } from './characters';
import { QUICK_SHARE, VANISH_UNTIL, vanished } from 'shared/abilities';
import { Abilities } from './abilities';
import { Doors } from './doors';
import { shelterShare } from './sanctuary';
import { LagComp, MAX_REWIND } from './lagcomp';
import { allow, finiteVector } from './limits';
import { funnelStep } from './funnel';
/** How recent a hit must be to count as an assist when someone else finishes the animal off. */
const ASSIST_SECONDS = 8;
import { AIRemoving, asFighter, bodies, asPlayer, fighterById, fighterFromCharacter, fighterFromPart, fighters, isAI, type AIPlayer, type Fighter } from 'shared/roster';

/**
 * Server-side weapons. Clients ask to fire; the server checks the request (alive, rate, ammo,
 * a weapon they carry, a muzzle near the animal), then either flies the projectile itself with
 * raycasts or traces the hitscan line at once, and decides hits, damage, healing and knockback.
 * Clients draw the shots from the broadcasts, so everyone sees the same thing; the shooter draws
 * theirs at once and ignores its own echo.
 */
interface Shot extends Flight {
  shooter: Fighter;
  def: WeaponDef;
  id: WeaponId;
  /** The animal a homing shot is chasing. */
  target?: Fighter;
  /** A player's shot: how far in the past that player sees AI animals (see lagcomp.ts). */
  lag?: number;
  /** Where it was fired from, for damage over distance. */
  from: Vector3;
}

interface Arsenal {
  loadout: WeaponId[];
  mag: Map<WeaponId, number>;
  /** When each weapon may fire again. Each has its own clock, as on the player's screen. */
  nextFire: Map<WeaponId, number>;
  reloadingUntil: number;
  reloading?: WeaponId;
  /** Quick Draw: until when the next shot halves the wait after it. */
  quickUntil?: number;
  /** The weapon last fired: the one in hand, near enough. */
  lastUsed?: WeaponId;
  /** When each charged weapon was last used: left alone, it creeps back a little (shared/charge.ts). */
  usedAt: Map<WeaponId, number>;
}

export interface CombatRules {
  /** May `attacker` hurt `victim` right now (live phase, not a teammate)? Self is asked too. */
  canHurt: (attacker: Fighter, victim: Fighter) => boolean;
  /** Is `other` on `player`'s team (for healing)? Never true for oneself. */
  isAlly: (player: Fighter, other: Fighter) => boolean;
  /** `player` was just sent knockback. */
  knocked: (player: Fighter) => void;
  /** An AI animal was knocked back (players are sent the Knockback remote instead). */
  pushAI?: (ai: AIPlayer, velocity: Vector3) => void;
  /** `attacker` knocked `victim` out, for the moments worth replaying: to the head, or just in time for a teammate. */
  felled?: (attacker: Fighter, victim: Fighter, head: boolean, saved: boolean) => void;
  /** `attacker` landed a hit on another animal (for the end-of-round awards). */
  splat?: (attacker: Fighter) => void;
  /** Zombie survival: the Rotters, which shots hit as well as animals (server/game/horde.ts). */
  horde?: () => HordeTargets | undefined;
  /** The city (Bad Egg): on foot, one life a round. Some things hit differently there. */
  onFoot?: () => boolean;
}

/** What shots can hit in zombie survival besides animals: the Rotters, as upright capsules. */
export interface HordeTargets {
  /** Rotters along a line from `from` (unit `dir`) within `reach` studs, nearest first; `radius` fattens the line. */
  line(from: Vector3, dir: Vector3, reach: number, radius: number): { id: number; at: Vector3; dist: number; head: boolean }[];
  /** `by` hit Rotter `id`. `mark` is told whether it went down and how much was dealt. Returns whether it landed. */
  hit(by: Fighter, id: number, amount: number, def: WeaponDef, at: Vector3, crit: boolean, mark: (ko: boolean, dealt: number) => void): boolean;
  /** A blast at `at` caught whatever Rotters were in reach. Returns whether it hurt any. */
  blast(by: Fighter, at: Vector3, def: WeaponDef, mark: (ko: boolean, dealt: number, where: Vector3) => void): boolean;
}

/** 0.5 until combat audit 3.25: an egg jump cost Eggbert a quarter of their health. */
const SELF_DAMAGE = 0.35;
/** Knockback slower than this (studs/s) from a single hit isn't sent at all (2.15). */
const MIN_PUSH = 20;
/** In the city, your own blast barely moves you: no jumping off it, over the cover or up to a balcony. */
const STREET_SELF_PUSH = 0.3;
/** In the city a railgun pea to the body doesn't knock anyone out by itself; to the head it still does. */
const STREET_RAILGUN = 80;
/** How close (studs) a thrown shot must pass to an animal's hit box to hit it. */
const SHOT_RADIUS = 1.1;
/** How much bigger than the head a flying shot's target is (it is a ball, not a line). */
const SHOT_HEAD = 0.3;
/** A teammate this low, and hurt this lately by the one knocked out, was saved by it. */
const SAVE_SECONDS = 3;
const SAVE_SHARE = 0.5;
/** Seconds after a hit during which a knockout still credits the attacker. */
export const CREDIT_SECONDS = 8;

/** How far `at` is from the nearest point of a box at `cf` of `size` (0 inside it). */
function nearestGap(at: Vector3, cf: CFrame, size: Vector3): number {
  const p = cf.PointToObjectSpace(at);
  const h = size.div(2);
  const q = new Vector3(math.clamp(p.X, -h.X, h.X), math.clamp(p.Y, -h.Y, h.Y), math.clamp(p.Z, -h.Z, h.Z));
  return p.sub(q).Magnitude;
}

/** The two weapons a fighter carries: their hero's kit, main weapon first (shared/kits.ts). */
export function loadoutOf(player: Fighter): WeaponId[] {
  return [...kitOf(player.GetAttribute('Animal'))];
}

/** Mark `f` as in combat now: it took damage or fired. Recovery waits from here. */
export function inCombat(f: Fighter): void {
  const now = Workspace.GetServerTimeNow();
  const was = f.GetAttribute(COMBAT_AT);
  // Rapid fire would send this every shot; a quarter-second step is plenty.
  if (typeIs(was, 'number') && now - was < 0.25) return;
  f.SetAttribute(COMBAT_AT, now);
}

/** Keep the biggest of a number on an animal for the match. */
function keepMost(f: Fighter, key: string, n: number): void {
  if (n > ((f.GetAttribute(key) as number | undefined) ?? 0)) f.SetAttribute(key, math.floor(n));
}

/** Add to a number kept on an animal for the match (damage, shots, shots that landed). */
function bump(f: Fighter, key: string, n: number): void {
  f.SetAttribute(key, ((f.GetAttribute(key) as number | undefined) ?? 0) + n);
}

/** Half the width of a single hitscan shot (railgun, pistols): a zero-width line was too fussy (Dec 21). */
const HITSCAN_RADIUS = 0.2;
/** Seconds added to a player's rewind, in the order tried (see rewindFor). */
const REWIND_TRIES = [0, 0.05, 0.1, 0.15, 0.2, -0.05, 0.25];

export class Combat {
  /** This match's weapon and animal numbers (launch phase 5, item 62). */
  readonly balance = new BalanceLog();
  private shots: Shot[] = [];
  private readonly lagComp = new LagComp();
  /** Who has hurt each animal lately, by UserId, and when: for assists (launch phase 4, item 79). */
  private readonly recentHits = new Map<Fighter, Map<number, number>>();
  /** Who did what to whom since they last came back, for the damage summary (AAA audit 8.10). */
  readonly fights = new FightLog();
  /** Players out of the match, and who each is watching, to be told what they carry (8.12). */
  private readonly watchers = new Map<Player, Fighter>();
  private readonly watchRemote = remote('Watch');
  /** Who has healed each animal lately, by UserId, and when: their patient's knockout is an assist for them (AAA audit 6.16). */
  private readonly recentHeals = new Map<Fighter, Map<number, number>>();
  private readonly reloadCount = new Map<Fighter, number>();
  /** When each animal may bonk again, and how many times it has (stamped on the body for everyone to see). */
  private readonly bonks = new Map<Fighter, { next: number; n: number }>();
  private arsenals = new Map<Fighter, Arsenal>();
  private readonly projectileRemote = remote('Projectile');
  private readonly tracerRemote = remote('Tracer');
  private readonly explosionRemote = remote('Explosion');
  private readonly hitRemote = remote('Hit');
  private readonly knockRemote = remote('Knockback');
  private readonly ammoRemote = remote('Ammo');
  /** Crates, glass, hay and beehives that react to shots; bee stings count as Bee Zapper hits. */
  private readonly props = new Breakables((attacker, victim, amount, at) =>
    this.hurt(attacker, victim, amount, WEAPONS.BeeZapper, undefined, at),
  );

  /** The doors being held up, and the heroes' abilities (AAA audit phase 5). */
  readonly doors: Doors;
  readonly abilities: Abilities;

  constructor(private readonly rules: CombatRules) {
    this.doors = new Doors(rules.isAlly, (who) => this.abilities.ended(who));
    this.abilities = new Abilities(this);
    remote('Fire').OnServerEvent.Connect((player, weapon, origin, direction, seed, how) => {
      // The fastest weapon fires about 14 times a second; anything far past that is junk.
      if (allow(player, 'Fire', 30, 40)) this.onFire(asFighter(player), weapon, origin, direction, seed, how);
    });
    // Scoped in with the railgun or not, for the glint others see on the scope (weapon effects plan 3.12).
    remote('Scope').OnServerEvent.Connect((player, on) => {
      if (!allow(player, 'Scope', 6, 10)) return;
      player.Character?.SetAttribute('Scoped', on === true ? true : undefined);
    });
    remote('Melee').OnServerEvent.Connect((player, direction) => {
      if (typeIs(direction, 'Vector3') && allow(player, 'Melee', 3, 4)) this.melee(asFighter(player), direction);
    });
    remote('Reload').OnServerEvent.Connect((player, weapon) => {
      if (isWeaponId(weapon) && allow(player, 'Reload', 4)) this.reload(asFighter(player), weapon);
    });
    this.watchRemote.OnServerEvent.Connect((player, id) => {
      if (!typeIs(id, 'number') || !allow(player, 'Watch', 6, 10)) return;
      // Only for someone who is out: a living player has no business knowing.
      const up = (player.Character?.FindFirstChildOfClass('Humanoid')?.Health ?? 0) > 0;
      const who = id === 0 || up || player.GetAttribute('InLobby') === true ? undefined : fighterById(id);
      if (!who || who.UserId === player.UserId) {
        this.watchers.delete(player);
        return;
      }
      this.watchers.set(player, who);
      this.showArms(player, who);
    });
    Players.PlayerRemoving.Connect((p) => this.watchers.delete(p));
    const forget = (f: Fighter) => {
      for (const [w, who] of this.watchers) if (who === f) this.watchers.delete(w);
      this.fights.forget(f.UserId);
      this.arsenals.delete(f);
      this.reloadCount.delete(f);
      this.bonks.delete(f);
      this.lastFire.delete(f);
      this.recentHits.delete(f);
      this.recentHeals.delete(f);
    };
    Players.PlayerRemoving.Connect((p) => forget(asFighter(p)));
    AIRemoving.Connect((ai) => forget(ai));
  }

  /** Fire for an AI animal: the same checks and shots as a player's request. */
  fire(who: Fighter, weapon: WeaponId, origin: Vector3, direction: Vector3): void {
    this.onFire(who, weapon, origin, direction);
  }

  /** No jetpacks in this mode (Bad Egg). */
  onFoot(): boolean {
    return this.rules.onFoot?.() === true;
  }

  private readonly lastFire = new Map<Fighter, number>();
  /** When an animal last pulled the trigger (os.clock). */
  firedAt(who: Fighter): number {
    return this.lastFire.get(who) ?? -math.huge;
  }

  reload(who: Fighter, weapon: WeaponId): void {
    const a = this.arsenals.get(who);
    if (a && a.loadout.includes(weapon)) this.startReload(who, weapon);
  }

  /** What an animal carries: its two weapons, shots left in each, and the one reloading. */
  arsenal(
    who: Fighter,
    weapon?: WeaponId,
  ): { loadout: WeaponId[]; mag: ReadonlyMap<WeaponId, number>; reloading?: WeaponId; ready: boolean } | undefined {
    const a = this.arsenals.get(who);
    if (!a) return undefined;
    const id = weapon ?? a.lastUsed ?? a.loadout[0];
    return { loadout: a.loadout, mag: a.mag, reloading: a.reloading, ready: os.clock() >= (a.nextFire.get(id) ?? 0) };
  }

  /** The Ammo remote, to real players only. */
  private ammo(who: Fighter, id: WeaponId, left: number, reloading: boolean): void {
    const p = asPlayer(who);
    if (p) this.ammoRemote.FireClient(p, id, left, reloading);
    for (const [w, f] of this.watchers) if (f === who) this.showArms(w, who);
  }

  /** What `who` carries, for someone watching them. */
  private showArms(watcher: Player, who: Fighter): void {
    const a = this.arsenals.get(who);
    if (a) this.watchRemote.FireClient(watcher, who.UserId, a.loadout, a.loadout.map((id) => a.mag.get(id) ?? 0), a.reloading ?? '');
  }

  private tellHit(who: Fighter, ...args: unknown[]): void {
    const p = asPlayer(who);
    if (p) this.hitRemote.FireClient(p, ...args);
  }

  /** Knock an animal back: players move their own, the server moves AI animals. */
  private push(who: Fighter, v: Vector3): void {
    this.rules.knocked(who);
    const p = asPlayer(who);
    if (p) this.knockRemote.FireClient(p, v);
    else if (isAI(who)) this.rules.pushAI?.(who, v);
  }

  /** The chosen loadout with full magazines, e.g. on spawn. */
  rearm(player: Fighter): void {
    const loadout = loadoutOf(player);
    const mag = new Map<WeaponId, number>();
    for (const id of loadout) mag.set(id, WEAPONS[id].magazine);
    // A new life: no scores to settle, and nobody to watch.
    this.fights.forget(player.UserId);
    const real = asPlayer(player);
    if (real) this.watchers.delete(real);
    this.arsenals.set(player, { loadout, mag, nextFire: new Map(), usedAt: new Map(), reloadingUntil: 0 });
    player.SetAttribute('Armed', loadout.join(','));
    // Royale crate upgrades last one life.
    player.SetAttribute(KIT_BOOST_ATTR, undefined);
    for (const id of loadout) this.ammo(player, id, WEAPONS[id].magazine, false);
    for (const [w, f] of this.watchers) if (f === player) this.showArms(w, player);
  }

  /**
   * The battle royales: each weapon starts a third full (the Egg Launcher with 2 of its 6), so
   * the first loot matters; a reload still fills it (John's call on playtest #91, Dec 2026).
   */
  lightStart(player: Fighter): void {
    const a = this.arsenals.get(player);
    if (!a) return;
    for (const id of a.loadout) {
      const n = math.max(1, math.floor(WEAPONS[id].magazine / 3));
      a.mag.set(id, n);
      this.ammo(player, id, n, false);
    }
  }

  /**
   * Loot (battle royale): a crate makes the kit hit harder for the rest of this life, the best
   * crate taken counting, and fills every magazine. Returns the share of extra damage now.
   */
  upgrade(player: Fighter, boost: number): number {
    const was = player.GetAttribute(KIT_BOOST_ATTR);
    const now = math.max(typeIs(was, 'number') ? was : 0, boost);
    player.SetAttribute(KIT_BOOST_ATTR, now);
    this.refill(player);
    return now;
  }

  /** Loot: fill every magazine. */
  refill(player: Fighter): void {
    const a = this.arsenals.get(player);
    if (!a) return;
    a.reloading = undefined;
    for (const id of a.loadout) {
      a.mag.set(id, WEAPONS[id].magazine);
      this.ammo(player, id, WEAPONS[id].magazine, false);
    }
  }

  // ---- what the abilities need (abilities.ts) ----

  sameSide(a: Fighter, b: Fighter): boolean {
    return a === b || this.rules.isAlly(a, b);
  }

  mayHurt(a: Fighter, v: Fighter): boolean {
    return this.rules.canHurt(a, v);
  }

  /** Is there a wall, or the other side's door, between the two spots? */
  blocked(who: Fighter, from: Vector3, to: Vector3): boolean {
    return this.walled(from, to) || this.doors.between(who, from, to);
  }

  /** Knock `victim` aside: `def`'s damage, and thrown at `v`. */
  shove(who: Fighter, victim: Fighter, def: WeaponDef, dir: Vector3, v: Vector3): void {
    this.dropShield(who);
    inCombat(who);
    const at = (victim.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined)?.Position;
    if (this.hurt(who, victim, def.directDamage, def, dir, at) > 0) this.push(victim, v);
  }

  /** Quick Draw: `weapon` is full again now, and the next shot within `seconds` halves the wait after it. */
  quickDraw(who: Fighter, weapon: WeaponId, seconds: number): boolean {
    const a = this.arsenals.get(who);
    if (!a || !a.loadout.includes(weapon)) return false;
    if (a.reloading === weapon) this.stopReload(who, a);
    a.mag.set(weapon, WEAPONS[weapon].magazine);
    a.quickUntil = os.clock() + seconds;
    this.ammo(who, weapon, WEAPONS[weapon].magazine, false);
    return true;
  }

  /** The stink egg went off (Bad Egg): windows and stalls near it go with it. */
  wreck(at: Vector3, radius: number): void {
    this.props.wreck(at, radius);
  }

  clear(): void {
    this.fights.clear();
    this.watchers.clear();
    this.doors.clear();
    this.abilities.clear();
    this.shots = [];
    this.props.clear();
  }

  private startReload(player: Fighter, id: WeaponId): void {
    const a = this.arsenals.get(player);
    if (!a || a.reloading !== undefined) return;
    const def = WEAPONS[id];
    if (def.charge || (a.mag.get(id) ?? 0) >= def.magazine) return;
    a.reloading = id;
    a.reloadingUntil = os.clock() + def.reloadSeconds;
    this.ammo(player, id, a.mag.get(id) ?? 0, true);
    // Everyone else sees the reload too (launch phase 4, item 85): `weapon:n`, stamped on the body.
    const n = (this.reloadCount.get(player) ?? 0) + 1;
    this.reloadCount.set(player, n);
    player.Character?.SetAttribute('Reload', `${id}:${n}`);
  }

  private stopReload(player: Fighter, a: Arsenal): void {
    a.reloading = undefined;
    const n = (this.reloadCount.get(player) ?? 0) + 1;
    this.reloadCount.set(player, n);
    player.Character?.SetAttribute('Reload', `none:${n}`);
  }

  /** Anything that hurts ends the attacker's own spawn protection (item 60): not against Rotters, who can't complain. */
  private dropShield(player: Fighter): void {
    if (this.rules.horde?.()) return;
    if (player.Character?.GetAttribute(SHIELD_ATTR) !== undefined) player.Character.SetAttribute(SHIELD_ATTR, undefined);
  }

  /**
   * A quick bonk at close range (AAA audit 2.16): the nearest enemy in front takes it. Players' bonks
   * meet animals where the player saw them, like their shots.
   */
  melee(who: Fighter, direction: Vector3): void {
    if (!finiteVector(direction) || direction.Magnitude < 0.5 || direction.Magnitude > 1.5) return;
    const root = who.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const hum = who.Character?.FindFirstChildOfClass('Humanoid');
    if (!root || !hum || hum.Health <= 0 || !this.arsenals.has(who)) return;
    const now = os.clock();
    const b = this.bonks.get(who) ?? { next: 0, n: 0 };
    if (now < b.next - 0.05) return;
    b.next = math.max(now, b.next) + MELEE.fireInterval;
    b.n++;
    this.bonks.set(who, b);
    this.doors.drop(who);
    who.Character!.SetAttribute('Melee', b.n);
    inCombat(who);
    this.dropShield(who);
    const human = asPlayer(who);
    const lag = human ? this.lagComp.lagOf(human) : undefined;
    const dir = direction.Unit;
    let best: Fighter | undefined;
    let bestAt: Vector3 | undefined;
    let bestD = MELEE.range!;
    for (const f of fighters()) {
      if (f === who || !this.rules.canHurt(who, f)) continue;
      const box = f.Character?.FindFirstChild('Hitbox');
      if (!box || !box.IsA('BasePart')) continue;
      const at = (lag !== undefined ? this.lagComp.pastPosition(f, lag) : undefined) ?? box.Position;
      const to = at.sub(root.Position);
      // Measured to their side rather than their middle, so a cow is no harder to reach than a chicken.
      const d = to.Magnitude - box.Size.X / 2;
      if (d >= bestD) continue;
      if (to.Magnitude > 2 && math.acos(math.clamp(to.Unit.Dot(dir), -1, 1)) > math.rad(MELEE_CONE)) continue;
      if (to.Magnitude > 1 && this.blocked(who, root.Position, at)) continue;
      best = f;
      bestAt = at;
      bestD = d;
    }
    if (best && bestAt) {
      this.hurt(who, best, MELEE.directDamage, MELEE, dir, bestAt.add(new Vector3(0, 1, 0)));
      return;
    }
    // Zombie survival: a bonk lands on the nearest Rotter in front.
    const horde = this.rules.horde?.();
    const z = horde?.line(root.Position, dir, MELEE.range!, 1.5)[0];
    if (horde && z) horde.hit(who, z.id, MELEE.directDamage, MELEE, z.at, false, this.rotterMark(who, MELEE, z.at, false, 'direct'));
  }

  /** Does a shot from `from` along `dir` go through `victim`'s head? `seen`: where the shooter saw its hit box. */
  private headshot(victim: Fighter, def: WeaponDef, from: Vector3, dir: Vector3, seen?: CFrame, grow = 0): boolean {
    if (def.crit === undefined) return false;
    const box = victim.Character?.FindFirstChild('Hitbox');
    if (!box || !box.IsA('BasePart')) return false;
    const neck = box.GetAttribute(NECK_ATTR);
    if (!typeIs(neck, 'Vector3')) return false;
    const cf = seen ?? box.CFrame;
    return lineMeets(cf.PointToObjectSpace(from), cf.VectorToObjectSpace(dir), headBox(animalOf(victim), neck, box.Size), grow);
  }

  private onFire(player: Fighter, weapon: unknown, origin: unknown, direction: unknown, seed?: unknown, how?: unknown): void {
    if (!isWeaponId(weapon) || !typeIs(origin, 'Vector3') || !typeIs(direction, 'Vector3')) return;
    if (!finiteVector(origin) || !finiteVector(direction)) return;
    const real = asPlayer(player);
    if (real && real.GetAttribute(YARD_ATTR) === undefined) funnelStep(real, 'fired');
    const id = weapon;
    const def = WEAPONS[id];
    const a = this.arsenals.get(player);
    const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const hum = player.Character?.FindFirstChildOfClass('Humanoid');
    if (!a || !root || !hum || hum.Health <= 0 || !a.loadout.includes(id)) return;
    if (direction.Magnitude < 0.5 || direction.Magnitude > 1.5) return;
    // From the eye or the shoulder, never from round a corner (combat audit 2.14).
    if (origin.sub(root.Position).Magnitude > 9) return;
    let from: Vector3 = origin;
    let redirect: Vector3 | undefined;
    // Something between the body and where the shot says it left (a wall hugged on the shooting
    // side, a low beam): the shot leaves from the body's own eye line instead of being thrown away.
    // Swallowing it silently looked exactly like a miss with the crosshair dead on (John, Dec 21).
    if (origin.sub(root.Position).Magnitude > 1 && this.walled(root.Position, origin, WEAPONS[id].splashRadius > 0)) {
      from = root.Position.add(new Vector3(0, 1.4, 0));
      // Still at what the player aimed at: the point their shoulder line reaches, from the eye.
      const params = new RaycastParams();
      params.FilterType = Enum.RaycastFilterType.Exclude;
      params.FilterDescendantsInstances = [...(player.Character ? [player.Character] : []), ...wireFor(WEAPONS[id])];
      const far = Workspace.Raycast(origin, direction.Unit.mul(1500), params);
      const aimed = far ? far.Position : origin.add(direction.Unit.mul(1500));
      if (aimed.sub(from).Magnitude > 1) redirect = aimed.sub(from).Unit;
    }
    // Rolling: no shooting until it's over (Bad Egg).
    if (rolling(player.Character)) return;
    inCombat(player);
    const now = os.clock();
    this.lastFire.set(player, now);
    // A little slack for network jitter, and shots that arrive bunched together are still taken
    // (combat audit 2.05): the clock runs on from when this one was due, so sustained fire still
    // can't beat the rate.
    const ready = a.nextFire.get(id) ?? 0;
    // 0.06 s refused several shots of every sprayed burst over a phone's connection (Dec 21 test).
    if (now < ready - 0.15) return;
    // Only the weapon being reloaded is out of action: the other one in hand still fires
    // (the player's screen lets it, so refusing here would swallow shots they saw leave).
    const left = a.mag.get(id) ?? 0;
    if (a.reloading === id) {
      // Shots still in it: firing calls the reload off (AAA audit 2.8).
      if (left <= 0) return;
      this.stopReload(player, a);
    }
    if (def.charge) {
      // Never reloaded: with less than a whole shot there is nothing to do but earn one.
      if (!hasShot(left)) return;
      a.usedAt.set(id, now);
    }
    if (left <= 0) {
      this.startReload(player, id);
      return;
    }
    const quick = a.quickUntil !== undefined && now < a.quickUntil;
    a.quickUntil = undefined;
    a.nextFire.set(id, math.max(now - math.min(0.05, def.fireInterval * 0.25), ready) + def.fireInterval * (quick ? QUICK_SHARE : 1));
    // You can't hold up a door and shoot.
    this.doors.drop(player);
    if (def.healBurst === undefined) a.lastUsed = id;
    const dir = redirect ?? direction.Unit;
    if (def.healBurst !== undefined) {
      this.flare(player, a, def, from, dir);
      return;
    }
    const shots = math.min(def.burst ?? 1, left);
    this.spend(player, a, id, shots);
    // The player's screen threw its spread from this seed: the server throws the same (2.01).
    const dice = (i: number) => (isSeed(seed) ? shotDice(seed, i) : undefined);
    // Scoped in only if the server has heard so too; jetting if either side says so (3.05, 3.18).
    const flags = typeIs(how, 'number') ? how : 0;
    const scoped = flags % 2 === 1 && player.Character?.GetAttribute('Scoped') === true;
    const jetting = math.floor(flags / 2) % 2 === 1 || player.Character?.GetAttribute('Move') === Move.Jet;
    // Aimed is taken on trust: at worst two fifths tighter, and the zoom is the price paid.
    const aimed = math.floor(flags / 4) % 2 === 1;
    const spread = spreadFor(def, scoped, jetting, aimed);
    for (let i = 0; i < shots; i++) {
      if (i === 0) this.shoot(player, def, from, dir, dice(0), spread);
      else
        task.delay(i * (def.burstGap ?? 0.1), () => {
          // Later rounds of a burst leave from wherever the animal is by then.
          const r = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
          const h = player.Character?.FindFirstChildOfClass('Humanoid');
          if (r && h && h.Health > 0) this.shoot(player, def, from.add(r.Position.sub(root.Position)), dir, dice(i), spread);
        });
    }
  }

  private spend(player: Fighter, a: Arsenal, id: WeaponId, n: number): void {
    const left = (a.mag.get(id) ?? 0) - n;
    a.mag.set(id, left);
    // The shooter's screen counts its own shots; a sprayer only needs the server's count now and
    // then, and every shot near the end (combat audit 10.04: 14 messages a second for the Thresher).
    const charged = WEAPONS[id].charge === true;
    if (charged || !WEAPONS[id].auto || left <= 5 || left % 4 === 0) this.ammo(player, id, left, false);
    if (left <= 0 && !charged) this.startReload(player, id);
  }

  private shoot(player: Fighter, def: WeaponDef, origin: Vector3, dir: Vector3, dice?: Random, spread = def.spread): void {
    // Accuracy counts shots meant to hurt (healing ones aren't misses).
    if (def.heal === undefined && player.GetAttribute(YARD_ATTR) === undefined) {
      bump(player, 'Shots', 1);
      tallyShot(this.balance.tally, def.id, isAI(player));
      // Firing ends spawn protection (item 60).
      this.dropShield(player);
    }
    if (def.mode === 'projectile') {
      const d = spreadDir(dir, spread, dice);
      const target = def.homing !== undefined ? this.lockOn(player, def, origin, d) : undefined;
      const human = asPlayer(player);
      const lag = human ? this.lagComp.lagOf(human) : undefined;
      this.shots.push({ shooter: player, def, id: def.id, pos: origin, vel: d.mul(def.projectileSpeed), t: 0, target, lag, from: origin });
      this.projectileRemote.FireAllClients(player.UserId, def.id, origin, d, target?.UserId ?? 0, Workspace.GetServerTimeNow());
      return;
    }
    // Hitscan and beams: trace every pellet now, then deal each animal its share at once.
    const skip: Instance[] = player.Character ? [player.Character] : [];
    // Shots pass through teammates (except healing ones, which are meant for them).
    const friends = def.heal === undefined ? this.friendsOf(player) : [];
    for (const f of friends) if (f.Character) skip.push(f.Character);
    for (const d of this.doors.openTo(player)) skip.push(d);
    for (const w of wireFor(def)) skip.push(w);
    // A player's shot meets other animals where that player saw them (lagcomp.ts), so the real
    // bodies are left out of the line and the rewound copies are tested instead.
    const human = asPlayer(player);
    if (human) {
      for (const b of this.lagComp.bodies()) skip.push(b);
      this.rewindFor(human, player, friends, origin, dir, def, skip);
    }
    const stops: Vector3[] = [];
    const struck = new Map<Fighter, { n: number; at: Vector3; crit: boolean }>();
    const rotterHits = new Map<number, { n: number; at: Vector3; crit: boolean }>();
    const count = (victim: Fighter, at: Vector3, crit: boolean) => {
      const prev = struck.get(victim);
      struck.set(victim, { n: (prev?.n ?? 0) + 1, at: prev?.at ?? at, crit: crit || prev?.crit === true });
    };
    // Our side's own copies, worked out once for every pellet (combat audit 10.03).
    const ownGhosts = human ? this.lagComp.ghostsOf([...friends, player]) : [];
    for (let i = 0; i < (def.pellets ?? 1); i++) {
      const d = spreadDir(dir, spread, dice);
      const tr = traceLine(origin, d, def, skip);
      let stop = tr.stop;
      let surface = tr.surface;
      let hits: { victim: Fighter | undefined; at: Vector3; seen?: CFrame }[] = tr.hits.map((h) => ({ victim: fighterFromCharacter(h.model), at: h.at }));
      if (human) {
        // Animal copies along the line, up to where it stopped (a wall).
        const reach = tr.stop.sub(origin).Magnitude;
        const ghostHits: { victim: Fighter; at: Vector3; seen: CFrame }[] = [];
        const done: Instance[] = [...ownGhosts];
        for (let k = 0; k < 7; k++) {
          const g = this.lagComp.cast(origin, d.mul(reach), (def.pellets ?? 1) <= 1 ? HITSCAN_RADIUS : 0, done);
          if (!g) break;
          ghostHits.push({ victim: g.ai, at: g.at, seen: (g.part as BasePart).CFrame });
          done.push(g.part);
          if (!def.pierce) break;
        }
        if (ghostHits.size() > 0 && !def.pierce) {
          // The animal was nearer than the wall the line stopped at: it takes the shot.
          hits = ghostHits;
          stop = ghostHits[0].at;
          surface = undefined;
        } else for (const g of ghostHits) hits.push(g);
      }
      // Zombie survival: a Rotter in front of where the line stopped takes the pellet.
      const horde = def.heal === undefined ? this.rules.horde?.() : undefined;
      if (horde) {
        const along = horde.line(origin, d, stop.sub(origin).Magnitude, 0);
        for (const z of along) {
          const prev = rotterHits.get(z.id);
          rotterHits.set(z.id, { n: (prev?.n ?? 0) + 1, at: prev?.at ?? z.at, crit: z.head || prev?.crit === true });
          if (!def.pierce) break;
        }
        if (along.size() > 0 && !def.pierce) {
          stop = along[0].at;
          surface = undefined;
        }
      }
      stops.push(stop);
      if (surface && !this.doors.strike(surface.Instance, def.directDamage * rangeShare(def, stop.sub(origin).Magnitude)))
        this.props.strike(surface.Instance, surface.Position, player);
      for (const h of hits) if (h.victim) count(h.victim, h.at, this.headshot(h.victim, def, origin, d, h.seen));
    }
    this.tracerRemote.FireAllClients(player.UserId, def.id, origin, stops);
    let landed = false;
    for (const [victim, s] of struck) {
      if (def.heal !== undefined && this.rules.isAlly(player, victim)) {
        this.healOne(player, victim, def.heal * s.n, s.at, def.id);
        continue;
      }
      const amount = def.directDamage * (def.once ? 1 : s.n) * rangeShare(def, s.at.sub(origin).Magnitude) * (s.crit ? def.crit! : 1);
      if (amount > 0 && this.hurt(player, victim, amount, def, dir, s.at, s.crit) > 0) landed = true;
    }
    const horde = this.rules.horde?.();
    if (horde)
      for (const [id, s] of rotterHits) {
        const crit = s.crit && def.crit !== undefined;
        const amount = def.directDamage * (def.once ? 1 : s.n) * rangeShare(def, s.at.sub(origin).Magnitude) * (crit ? def.crit! : 1);
        if (amount > 0 && horde.hit(player, id, amount, def, s.at, crit, this.rotterMark(player, def, s.at, crit, 'direct'))) landed = true;
      }
    if (landed) bump(player, 'ShotsHit', 1);
  }

  /** Hit feedback for a shot that struck a Rotter: the same marker and number as hitting an animal. */
  private rotterMark(attacker: Fighter, def: WeaponDef, at: Vector3, crit: boolean, kind: 'direct' | 'splash'): (ko: boolean, dealt: number) => void {
    return (ko, dealt) => {
      if (dealt > 0) {
        bump(attacker, 'Damage', dealt);
        this.earnFlare(attacker, def, 'cure');
      }
      this.tellHit(attacker, attacker.UserId, 0, math.floor(dealt + 0.5), kind, ko, at, def.damageType, def.id, crit, 1);
    };
  }

  /**
   * The animals that helped knock out `victim`: everyone but the knocker-out who hurt it in the
   * last ASSIST_SECONDS, and whoever healed the knocker-out in that time. Clears the list, so each
   * knockout counts once.
   */
  assistsOn(victim: Fighter, killer: number): number[] {
    const hits = this.recentHits.get(victim);
    this.recentHits.delete(victim);
    const out: number[] = [];
    const now = os.clock();
    if (hits) for (const [id, at] of hits) if (id !== killer && id !== victim.UserId && now - at < ASSIST_SECONDS) out.push(id);
    const by = fighterById(killer);
    const healers = by && by !== victim ? this.recentHeals.get(by) : undefined;
    if (healers) for (const [id, at] of healers) if (id !== victim.UserId && now - at < ASSIST_SECONDS && !out.includes(id)) out.push(id);
    return out;
  }

  /** Was `victim` about to finish off one of `by`'s teammates? A teammate hurt by them in the last moments and low on health. */
  private savedSomeone(by: Fighter, victim: Fighter): boolean {
    const now = os.clock();
    for (const [f, hits] of this.recentHits) {
      const at = hits.get(victim.UserId);
      if (f === by || at === undefined || now - at > SAVE_SECONDS || !this.rules.isAlly(by, f)) continue;
      const hum = f.Character?.FindFirstChildOfClass('Humanoid');
      if (hum && hum.Health > 0 && hum.Health < hum.MaxHealth * SAVE_SHARE) return true;
    }
    return false;
  }

  /** The enemy a homing shot locks onto: the one nearest the aim, inside the cone and reach. */
  private lockOn(player: Fighter, def: WeaponDef, origin: Vector3, dir: Vector3): Fighter | undefined {
    let best: Fighter | undefined;
    let bestAngle = math.rad(def.lockCone ?? 15);
    for (const p of fighters()) {
      if (p === player || !this.rules.canHurt(player, p)) continue;
      const root = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      const hum = p.Character?.FindFirstChildOfClass('Humanoid');
      if (!root || !hum || hum.Health <= 0 || this.unseen(p)) continue;
      const to = root.Position.sub(origin);
      if (to.Magnitude > (def.lockRange ?? 200)) continue;
      const angle = math.acos(math.clamp(to.Unit.Dot(dir), -1, 1));
      if (angle < bestAngle) {
        best = p;
        bestAngle = angle;
      }
    }
    return best;
  }

  /** Vanished: nothing can lock on, or keep chasing. */
  private unseen(f: Fighter): boolean {
    return vanished(Workspace.GetServerTimeNow(), f.Character?.GetAttribute(VANISH_UNTIL));
  }

  // ---- Celeste's bolts and flares (shared/charge.ts) ----

  /** A bolt of hers landed, on an enemy or a teammate: part of another flare, and the next bolt of the other kind is stronger. */
  private earnFlare(who: Fighter, def: WeaponDef, dose: 'sleep' | 'cure'): void {
    if (def.mends === undefined) return;
    who.Character?.SetAttribute(DOSE_ATTR, dose);
    const a = this.arsenals.get(who);
    const id = a?.loadout.find((w) => WEAPONS[w].healBurst !== undefined);
    if (a && id) this.setCharge(who, a, id, afterHit(a.mag.get(id) ?? 0, WEAPONS[id]));
  }

  /** What a bolt does to an enemy: more after she has healed somebody. */
  private sting(who: Fighter, def: WeaponDef): number {
    return def.mends === undefined ? def.directDamage : dosed(def.directDamage, 'sleep', who.Character?.GetAttribute(DOSE_ATTR));
  }

  /** The nearest hurt teammate a bolt reaches on its way from `from` to `to`, if any. */
  private friendOnTheWay(friends: Fighter[], from: Vector3, to: Vector3): { f: Fighter; at: Vector3 } | undefined {
    const way = to.sub(from);
    let best: { f: Fighter; at: Vector3 } | undefined;
    let first = math.huge;
    for (const f of friends) {
      const root = f.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      const hum = f.Character?.FindFirstChildOfClass('Humanoid');
      if (!root || !hum || hum.Health <= 0 || hum.Health >= hum.MaxHealth) continue;
      const o = root.Position.sub(from);
      const k = passesFriend(way.X, way.Y, way.Z, o.X, o.Y, o.Z);
      if (k === undefined || k >= first || this.walled(from.add(way.mul(k)), root.Position)) continue;
      first = k;
      best = { f, at: root.Position };
    }
    return best;
  }

  private setCharge(who: Fighter, a: Arsenal, id: WeaponId, left: number): void {
    if (left === a.mag.get(id)) return;
    a.mag.set(id, left);
    this.ammo(who, id, left, false);
  }

  /** Teammates of `who` on their feet, and where each is. */
  private friends(who: Fighter): { f: Fighter; at: Vector3; share: number }[] {
    const out: { f: Fighter; at: Vector3; share: number }[] = [];
    for (const f of fighters()) {
      if (!this.rules.isAlly(who, f)) continue;
      const root = f.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      const hum = f.Character?.FindFirstChildOfClass('Humanoid');
      if (root && hum && hum.Health > 0) out.push({ f, at: root.Position, share: hum.Health / math.max(1, hum.MaxHealth) });
    }
    return out;
  }

  /** A healing flare leaves the pistol. It bursts beside a hurt teammate on its way, or where its flight ends (flareStop). */
  private flare(who: Fighter, a: Arsenal, def: WeaponDef, from: Vector3, dir: Vector3): void {
    const id = def.id as WeaponId;
    const marks = this.friends(who)
      .filter((n) => n.at.sub(from).Magnitude < def.range! + def.healBurst! && !this.blocked(who, from, n.at))
      .map((n) => {
        const to = n.at.sub(from);
        return { x: to.X, y: to.Y, z: to.Z, share: n.share };
      });
    const params = new RaycastParams();
    params.FilterType = Enum.RaycastFilterType.Exclude;
    params.FilterDescendantsInstances = [...bodies(), ...wireFor(def)];
    params.RespectCanCollide = true;
    const wall = Workspace.Raycast(from, dir.mul(def.range!), params);
    const far = flareStop(def, marks, dir.X, dir.Y, dir.Z, wall?.Distance);
    const at = from.add(dir.mul(far));
    this.spend(who, a, id, 1);
    // Off it goes (one stop, away from where it left), and later the burst (its first stop is where it is).
    this.tracerRemote.FireAllClients(who.UserId, id, from, [at]);
    task.delay(far / def.projectileSpeed, () => this.flareBurst(who, a, def, at));
  }

  /**
   * The flare bursts: the most hurt teammates near it, with nothing solid in between, are healed.
   * Nobody hurt there, and she mends herself by half as much; nobody hurt at all, and she has the flare back.
   */
  private flareBurst(who: Fighter, a: Arsenal, def: WeaponDef, at: Vector3): void {
    const id = def.id as WeaponId;
    const near = this.friends(who).filter((n) => {
      const d = n.at.sub(at).Magnitude;
      return d <= def.healBurst! && (d < 2 || !this.blocked(who, at, n.at));
    });
    const lit = mostHurt(near);
    let given = 0;
    for (const n of lit) given += this.healOne(who, n.f, def.heal!, n.at, id);
    this.tracerRemote.FireAllClients(who.UserId, id, at, [at, ...lit.map((n) => n.at)]);
    // Gone, or out and back with a fresh kit, while it was in the air: there is nothing to fill.
    const hum = who.Character?.FindFirstChildOfClass('Humanoid');
    if (this.arsenals.get(who) !== a || !hum || hum.Health <= 0) return;
    if (given <= 0) {
      const root = who.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (root) given = this.healOne(who, who, SELF_HEAL, root.Position, id);
    }
    if (given <= 0) this.setCharge(who, a, id, math.min(def.magazine, (a.mag.get(id) ?? 0) + 1));
  }

  /** A charged weapon left alone creeps back a little, so nobody is stuck with nothing. In the practice yard, all the way. */
  private creepBack(who: Fighter, a: Arsenal, now: number, dt: number): void {
    for (const id of a.loadout) {
      const def = WEAPONS[id];
      if (!def.charge) continue;
      const left = a.mag.get(id) ?? 0;
      const idle = now - (a.usedAt.get(id) ?? 0);
      const filled = who.GetAttribute(YARD_ATTR) !== undefined && idle > 1 ? math.min(def.magazine, left + (def.magazine / 3) * dt) : creep(left, idle, dt);
      if (filled <= left) continue;
      a.mag.set(id, filled);
      // Told a few times a second at most: every whole shot, and when it stops.
      if (math.floor(filled * (def.magazine > 8 ? 1 : 4)) > math.floor(left * (def.magazine > 8 ? 1 : 4))) this.ammo(who, id, filled, false);
    }
  }

  /** How much each healer may still give each teammate for now (healRoom). */
  private readonly healBanks = new WeakMap<Fighter, Map<Fighter, { left: number; at: number }>>();

  /** Returns how much health it gave. */
  private healOne(healer: Fighter, ally: Fighter, amount: number, at: Vector3, weapon: WeaponId): number {
    const hum = ally.Character?.FindFirstChildOfClass('Humanoid');
    if (!hum || hum.Health <= 0 || hum.Health >= hum.MaxHealth) return 0;
    let gain = math.min(amount, hum.MaxHealth - hum.Health);
    // One healer can only keep up so much on one teammate, whatever they heal with.
    if (healer !== ally) {
      const banks = this.healBanks.get(healer) ?? new Map<Fighter, { left: number; at: number }>();
      this.healBanks.set(healer, banks);
      const now = os.clock();
      const bank = banks.get(ally);
      const room = healRoom(bank?.left ?? HEAL_BANK, bank ? now - bank.at : 0);
      gain = math.min(gain, room);
      banks.set(ally, { left: room - gain, at: now });
      if (gain <= 0) return 0;
    }
    hum.Health += gain;
    bump(healer, 'Healed', gain);
    if (healer !== ally) {
      const list = this.recentHeals.get(ally) ?? new Map<number, number>();
      list.set(healer.UserId, os.clock());
      this.recentHeals.set(ally, list);
    }
    const args = [healer.UserId, ally.UserId, math.floor(gain + 0.5), 'heal', false, at, 'energy', weapon] as const;
    this.tellHit(healer, ...args);
    if (healer !== ally) this.tellHit(ally, ...args);
    return gain;
  }

  step(dt: number): void {
    const now = os.clock();
    // Out of combat for a while: heal (shared/recovery).
    const serverNow = Workspace.GetServerTimeNow();
    for (const f of fighters()) {
      const hum = f.Character?.FindFirstChildOfClass('Humanoid');
      if (!hum || hum.Health <= 0 || hum.Health >= hum.MaxHealth) continue;
      const at = f.GetAttribute(COMBAT_AT);
      const add = recoverAmount(hum.MaxHealth, typeIs(at, 'number') ? serverNow - at : math.huge, dt);
      if (add > 0) hum.Health = math.min(hum.MaxHealth, hum.Health + add);
    }
    for (const [player, a] of this.arsenals) {
      this.creepBack(player, a, now, dt);
      if (a.reloading !== undefined && now >= a.reloadingUntil) {
        const id = a.reloading;
        a.mag.set(id, WEAPONS[id].magazine);
        a.reloading = undefined;
        this.ammo(player, id, WEAPONS[id].magazine, false);
      }
    }

    this.doors.step(now);
    this.abilities.step();
    this.props.step(dt);
    const keep: Shot[] = [];
    // Every animal's hit box, for the near-miss check below.
    this.lagComp.record();
    const boxes: BasePart[] = [];
    for (const f of fighters()) {
      const b = f.Character?.FindFirstChild('Hitbox');
      if (!b || !b.IsA('BasePart')) continue;
      boxes.push(b);
    }
    const aiBodies = this.lagComp.bodies();
    // One filter per shooter per step, not one per shot (combat audit 10.01): a Corn Popper's
    // stream of shots all share it.
    const filters = new Map<string, { params: RaycastParams; friends: Fighter[] }>();
    for (const s of this.shots) {
      const key = `${s.shooter.UserId}:${s.lag !== undefined}:${throughWire(s.def)}`;
      let filter = filters.get(key);
      if (!filter) {
        const params = new RaycastParams();
        const skip: Instance[] = s.shooter.Character ? [s.shooter.Character] : [];
        // Shots fly through teammates.
        const friends = this.friendsOf(s.shooter);
        for (const f of friends) if (f.Character) skip.push(f.Character);
        for (const d of this.doors.openTo(s.shooter)) skip.push(d);
        for (const w of wireFor(s.def)) skip.push(w);
        // A player's shot meets other animals where that player saw them (lagcomp.ts).
        if (s.lag !== undefined) for (const b of aiBodies) skip.push(b);
        params.FilterDescendantsInstances = skip;
        params.FilterType = Enum.RaycastFilterType.Exclude;
        filter = { params, friends };
        filters.set(key, filter);
      }
      const { params, friends } = filter;
      const chase = s.target && !this.unseen(s.target) ? (s.target.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined) : undefined;
      const from = s.pos;
      let hit: RaycastResult | undefined = flyStep(s, s.def, dt, params, chase?.Position);
      let victim = hit ? this.playerFromPart(hit.Instance) : undefined;
      let at = hit?.Position;
      let seen: CFrame | undefined;
      // Eggs, pumpkins and turnips are big and round, not thin lines: one that passes within
      // SHOT_RADIUS of an animal's hit box hits it, as it looks like it did on screen.
      if (!victim) {
        const to = (hit ? hit.Position : s.pos).sub(from);
        if (s.lag !== undefined) {
          this.lagComp.rewind(s.lag);
          const g = this.lagComp.cast(from, to, SHOT_RADIUS, this.lagComp.ghostsOf([...friends, s.shooter]));
          if (g) {
            victim = g.ai;
            at = g.at;
            seen = (g.part as BasePart).CFrame;
          }
        }
        // Other animals' copies were already tested for a player's shot: only AI shots graze the real ones.
        if (!victim && s.lag === undefined && to.Magnitude > 0.01) {
          const near = new RaycastParams();
          near.FilterType = Enum.RaycastFilterType.Include;
          near.FilterDescendantsInstances = boxes.filter(
            (b) => b.Parent !== s.shooter.Character && !friends.some((f) => f.Character === b.Parent),
          );
          const graze = Workspace.Spherecast(from, SHOT_RADIUS, to, near);
          if (graze) {
            victim = this.playerFromPart(graze.Instance);
            at = graze.Position;
          }
        }
      }
      // Her medicine: a hurt teammate the bolt reaches before anything else.
      if (s.def.mends !== undefined) {
        const m = this.friendOnTheWay(friends, from, at ?? s.pos);
        if (m) {
          if (this.healOne(s.shooter, m.f, dosed(s.def.mends, 'cure', s.shooter.Character?.GetAttribute(DOSE_ATTR)), m.at, s.id) > 0) this.earnFlare(s.shooter, s.def, 'sleep');
          continue;
        }
      }
      // Zombie survival: a Rotter before whatever it hit (or where it got to) stops it.
      const horde = this.rules.horde?.();
      if (!victim && horde) {
        const to = (hit ? hit.Position : s.pos).sub(from);
        const z = to.Magnitude > 0.01 ? horde.line(from, to.Unit, to.Magnitude, SHOT_RADIUS)[0] : undefined;
        if (z) {
          const crit = z.head && s.def.crit !== undefined;
          const direct = this.sting(s.shooter, s.def) * rangeShare(s.def, z.at.sub(s.from).Magnitude) * (crit ? s.def.crit! : 1);
          let landed = direct > 0 && horde.hit(s.shooter, z.id, direct, s.def, z.at, crit, this.rotterMark(s.shooter, s.def, z.at, crit, 'direct'));
          if (s.def.splashRadius > 0 && this.explode(z.at, s)) landed = true;
          if (landed) bump(s.shooter, 'ShotsHit', 1);
          continue;
        }
      }
      if (hit || victim) {
        const where = at ?? s.pos;
        if (!victim && hit && bouncesFrom(s, hit, s.def)) {
          bounceOff(s, hit, s.def);
          keep.push(s);
          continue;
        }
        if (!victim && hit && !this.doors.strike(hit.Instance, s.def.directDamage + s.def.splashDamage)) this.props.strike(hit.Instance, hit.Position, s.shooter);
        const crit = victim !== undefined && this.headshot(victim, s.def, from, s.vel, seen, SHOT_HEAD);
        const direct = this.sting(s.shooter, s.def) * rangeShare(s.def, where.sub(s.from).Magnitude) * (crit ? s.def.crit! : 1);
        let landed = victim !== undefined && direct > 0 && this.hurt(s.shooter, victim, direct, s.def, s.vel.Unit, where, crit) > 0;
        if (s.def.splashRadius > 0 && this.explode(where, s)) landed = true;
        if (landed) bump(s.shooter, 'ShotsHit', 1);
        continue;
      }
      if (s.t >= s.def.lifetime) {
        if (s.def.splashRadius > 0 && this.explode(s.pos, s)) bump(s.shooter, 'ShotsHit', 1);
        continue;
      }
      keep.push(s);
    }
    this.shots = keep;
  }

  /**
   * Put the copies of other animals back to where `human` saw them. A single rewind of ping plus
   * a tenth missed moving targets over real connections (Dec 21 test: 2 of 8 railgun hits on a
   * strafing target at 0.15 s lag), because the delay a screen sees is more than the ping. So a
   * few rewinds around it are tried along the shot's own line, and the first where it meets an
   * enemy wins, never further back than MAX_REWIND: the shooter gets what they saw.
   */
  private rewindFor(human: Player, player: Fighter, friends: Fighter[], origin: Vector3, dir: Vector3, def: WeaponDef, skip: Instance[]): void {
    const base = this.lagComp.lagOf(human);
    const own = this.lagComp.ghostsOf([...friends, player]);
    const reach = traceLine(origin, dir, def, skip).stop.sub(origin).Magnitude;
    const radius = (def.pellets ?? 1) <= 1 ? HITSCAN_RADIUS : 0.6;
    for (const extra of REWIND_TRIES) {
      const ago = math.clamp(base + extra, 0, MAX_REWIND);
      this.lagComp.rewind(ago);
      if (this.lagComp.cast(origin, dir.mul(reach), radius, own)) return;
    }
    this.lagComp.rewind(base);
  }

  /** `shooter`'s teammates: shots fly through them instead of stopping on them. */
  private friendsOf(shooter: Fighter): Fighter[] {
    const out: Fighter[] = [];
    for (const f of fighters()) if (this.rules.isAlly(shooter, f)) out.push(f);
    return out;
  }

  private playerFromPart(part: Instance): Fighter | undefined {
    return fighterFromPart(part);
  }

  /** Returns whether the blast hurt any animal but the shooter. */
  private explode(at: Vector3, s: Shot): boolean {
    let landed = false;
    this.explosionRemote.FireAllClients(at, s.id, s.shooter.UserId);
    this.props.blast(at, s.def.splashRadius * 0.8, s.shooter);
    const horde = this.rules.horde?.();
    if (horde && horde.blast(s.shooter, at, s.def, (ko, dealt, where) => this.rotterMark(s.shooter, s.def, where, false, 'splash')(ko, dealt))) landed = true;
    for (const p of fighters()) {
      const root = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (!root) continue;
      // A player's blast meets other animals where that player saw them.
      const seen = s.lag !== undefined && p !== s.shooter ? this.lagComp.pastPosition(p, s.lag) : undefined;
      const box = p.Character?.FindFirstChild('Hitbox');
      const middle = seen ?? (box?.IsA('BasePart') ? box.Position : root.Position);
      const offset = middle.sub(at);
      // Measured to the nearest point of the body, not its middle (combat audit 2.09): a blast
      // against Big Moo's flank counts as close as it looks.
      const dist = box?.IsA('BasePart') ? nearestGap(at, new CFrame(middle).mul(box.CFrame.Rotation), box.Size) : offset.Magnitude;
      if (dist >= s.def.splashRadius) continue;
      if (dist > 1 && this.blocked(s.shooter, at, at.add(offset))) continue;
      // A direct hit takes the direct damage and the splash, as in the browser game.
      let dmg = splashAt(s.def, dist);
      if (p === s.shooter) dmg *= SELF_DAMAGE;
      if (dmg > 0 && this.hurt(s.shooter, p, dmg, s.def, undefined, root.Position) > 0) landed = true;
      const push = knockbackAt(s.def, ANIMALS[animalOf(p)], dist);
      if (push > 0 && (p === s.shooter || this.rules.canHurt(s.shooter, p))) {
        const away = dist > 0.1 ? offset.Unit : new Vector3(0, 1, 0);
        // Lift a little so knockback launches rather than shoves into the ground.
        const v = away.add(new Vector3(0, 0.45, 0)).Unit.mul(p === s.shooter && this.rules.onFoot?.() ? push * STREET_SELF_PUSH : push);
        this.push(p, v);
      }
    }
    return landed;
  }

  /** Is there solid ground or wall between a blast at `from` and a body at `to`? Chain-link only counts if `wire`. */
  private walled(from: Vector3, to: Vector3, wire = false): boolean {
    const params = new RaycastParams();
    params.FilterType = Enum.RaycastFilterType.Exclude;
    params.FilterDescendantsInstances = wire ? bodies() : [...bodies(), ...CollectionService.GetTagged(WIRE_TAG)];
    params.RespectCanCollide = true;
    const way = to.sub(from);
    // Start a touch off the surface the shot burst on, so that surface doesn't count.
    const start = from.add(way.Unit.mul(0.4));
    return Workspace.Raycast(start, to.sub(start), params) !== undefined;
  }

  /** Apply `amount` of `def`'s damage type to `victim`, credited to `attacker`. */
  hurt(
    attacker: Fighter,
    victim: Fighter,
    amount: number,
    def: WeaponDef,
    dir: Vector3 | undefined,
    at?: Vector3,
    crit = false,
  ): number {
    if (!this.rules.canHurt(attacker, victim)) return 0;
    const hum = victim.Character?.FindFirstChildOfClass('Humanoid');
    if (!hum || hum.Health <= 0) return 0;
    // Learning the controls in a first match (UX audit O6): safe, and no danger to other people.
    // Not in the city, where somebody who can't be knocked out could walk the egg in.
    const learning = this.rules.onFoot?.() !== true;
    if (learning && attacker !== victim && victim.GetAttribute(LEARNING_ATTR) === true) return 0;
    if (learning && attacker !== victim && attacker.GetAttribute(LEARNING_ATTR) === true && !isAI(victim)) return 0;
    // Just spawned (item 60): nothing gets through until the shield runs out or they fire.
    const shield = victim.Character?.GetAttribute(SHIELD_ATTR);
    if (attacker !== victim && typeIs(shield, 'number') && Workspace.GetServerTimeNow() < shield) {
      // Say so, rather than nothing at all, which looks like a miss (AAA audit 2.19).
      const body = victim.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      this.tellHit(attacker, attacker.UserId, victim.UserId, 0, 'shield', false, at ?? body?.Position, def.damageType, def.id, false, 1);
      return 0;
    }
    const before = hum.Health;
    if (def.id === 'PeaRailgun' && this.rules.onFoot?.()) amount *= STREET_RAILGUN / WEAPONS.PeaRailgun.directDamage;
    let dmg = damageTo(ANIMALS[animalOf(victim)], def.damageType, amount);
    // A royale crate's upgrade: never on yourself.
    if (attacker !== victim) dmg *= boostShare(attacker.GetAttribute(KIT_BOOST_ATTR));
    const guard = victim.GetAttribute(EGG_GUARD_ATTR);
    if (typeIs(guard, 'number') && os.clock() < guard) dmg *= EGG_GUARD_SHARE;
    if (attacker !== victim) dmg *= shelterShare(victim);
    // How they go down (shared/hits.ts), on the body before the health runs out so every screen has it in time.
    if (dmg >= hum.Health) victim.Character?.SetAttribute('KnockedHow', fallStyle(def));
    hum.Health = math.max(0, hum.Health - dmg);
    if (dmg > 0) inCombat(victim);
    const dealt = before - hum.Health;
    // Your own blast finished you (UX audit K14).
    if (attacker === victim && before > 0 && hum.Health <= 0) victim.SetAttribute('FellHow', 'self');
    if (attacker !== victim) {
      this.rules.splat?.(attacker);
      // For the match result screen (launch phase 4, item 147).
      if (dealt > 0) {
        bump(attacker, 'Damage', dealt);
        this.earnFlare(attacker, def, 'cure');
        this.fights.note(attacker.UserId, victim.UserId, def.id, dealt);
        if (crit) bump(attacker, 'HeadHits', 1);
        // How far a shot that landed had come, for the awards (splash doesn't count).
        const here = (attacker.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined)?.Position;
        if (dir && at && here && isWeaponId(def.id)) keepMost(attacker, 'LongestShot', at.sub(here).Magnitude);
      }
      tallyDamage(this.balance.tally, def.id, isAI(attacker), dealt);
      if (before > 0 && hum.Health <= 0) {
        tallyKnockout(this.balance.tally, def.id, animalOf(attacker), isAI(attacker), animalOf(victim), isAI(victim));
        if (!isAI(attacker)) knockedOut(attacker.UserId, def.id);
        const saved = this.savedSomeone(attacker, victim);
        if (saved) bump(attacker, 'Saves', 1);
        this.rules.felled?.(attacker, victim, crit, saved);
      }
      victim.SetAttribute('LastWeapon', def.id);
      victim.SetAttribute('LastAttacker', attacker.UserId);
      victim.SetAttribute('LastAttackedAt', os.clock());
      if (dmg > 0) {
        const hits = this.recentHits.get(victim) ?? new Map<number, number>();
        hits.set(attacker.UserId, os.clock());
        this.recentHits.set(victim, hits);
      }
      // Only a real shove moves them: a patter of popcorn or seeds used to take the animal off
      // its controls for a moment on every hit, so being sprayed felt like lag (combat audit 2.15).
      if (dir && def.knockback > 0 && def.splashRadius <= 0) {
        const push = knockbackAt(def, ANIMALS[animalOf(victim)], 0);
        if (push >= MIN_PUSH) this.push(victim, dir.mul(push));
      }
    }
    const rounded = math.floor(dmg + 0.5);
    // For the hit feedback: a direct hit (it has a travel direction) or splash, whether it
    // knocked them out, and where, so the number can pop up on the spot.
    const kind = dir ? 'direct' : 'splash';
    const ko = hum.Health <= 0;
    const where = at ?? (victim.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined)?.Position;
    const args = [attacker.UserId, victim.UserId, rounded, kind, ko, where, def.damageType, def.id, crit, hum.Health / math.max(1, hum.MaxHealth)] as const;
    this.tellHit(attacker, ...args);
    if (attacker !== victim) this.tellHit(victim, ...args);
    return attacker !== victim ? dealt : 0;
  }
}
