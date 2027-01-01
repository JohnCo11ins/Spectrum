import { CollectionService, PathfindingService, RunService, Workspace } from '@rbxts/services';
import { arcDirection, leadPoint } from 'shared/aim';
import { ANIMALS, type AnimalDef } from 'shared/animals';
import { CARRIER_SPEED, CARRYING_ATTR, type Egg } from 'shared/flag';
import type { BadEgg } from 'shared/badegg';
import { HILL_RADIUS } from 'shared/hill';
import { cityOpen, nearestOpen } from 'shared/city';
import { eggOrder, newRole, siteNear, type Mate } from 'shared/eggplay';
import { heightAt, type FarmPlan } from 'shared/mapgen';
import { ROLL_SECONDS, STREET_RUSH, WEARS_EGG, rollReach } from 'shared/roll';
import type { Phase } from 'shared/match';
import type { ModeDef } from 'shared/modes';
import { extraAccel, GRAVITY, newJetHeat, spoolJet, updateJet } from 'shared/movement';
import { fighterFromPart, isAI, type AIPlayer, type Fighter } from 'shared/roster';
import { WEAPONS, type WeaponId } from 'shared/weapons';
import { hasShot } from 'shared/charge';
import { healOf, heals } from 'shared/kits';
import { EMOTES } from 'shared/emotes';
import { slotAttr } from 'shared/cosmetics';
import type { Combat } from '../game/combat';
import { ABILITIES, DOORS, RUSH_SPEED, CARRY_SHARE, DOOR_WALK, VANISH_UNTIL, dashEnd, dashVelocity, vanished } from 'shared/abilities';
import { inRushMud } from 'shared/patches';
import { animalOf } from '../game/characters';
import { askedOf } from '../game/asks';
import { startRoll } from '../game/roll';
import type { ZoneCircle, ZoneStage } from 'shared/zone';

/**
 * One AI animal's mind. Several times a second it looks around (who can it see, which weapon
 * suits the distance) and every second or so it decides where to go for the mode: hunt the
 * nearest enemy, hold the haystack, steal or defend the golden egg, grab loot and stay ahead of
 * the twister. Every frame it walks, jets and turns like a player would (the same jetpack
 * energy and thrust as client/controller.ts), and aims with a human's delay, wobble and lead,
 * set by the skill level. Its shots go through the same server checks as a player's.
 */
export type Skill = 'easy' | 'normal' | 'hard';
export const SKILL_IDS: readonly Skill[] = ['easy', 'normal', 'hard'];

interface SkillDef {
  /** Seconds from first seeing a target to the first shot. */
  reaction: number;
  /** Aim wobble, degrees either way. */
  aimError: number;
  /** Share of a moving target's travel it leads. */
  lead: number;
  /** How far it notices enemies, studs. */
  sight: number;
  /** How quickly its aim swings onto a target (higher is snappier). */
  track: number;
  /** How hard it weaves while fighting, 0 to 1. */
  strafe: number;
  /** Walking speed while fighting, as a share of full speed (people slow down to aim). */
  aimSlow: number;
  /** Chance per look-around of a jet hop to dodge. */
  dodge: number;
  /** Chance per look-around of using its ability when the moment suits it. */
  ability: number;
  /** Chance after each shot of a short pause (lets the aim settle, like a person). */
  pause: number;
  /** Farthest it opens fire, studs (the weapon's own reach may be shorter). */
  reach: number;
}

/** How well bots hold each weapon on target, times the skill's aim error (combat audit 11.01). */
/** Studs a plant can be heard from. */
const HEAR_PLANT = 110;
const AIM_BY_WEAPON: Partial<Record<string, number>> = { PeaRailgun: 2.2, SunflowerPip: 1.3, Haybaler: 0.8, CornPopper: 1, Thresher: 1 };

export const SKILLS: Record<Skill, SkillDef> = {
  // Slower to react, wider of the mark and less far-sighted than it was (launch phase 5, item 66):
  // new players on Easy should win most fights.
  easy: { reaction: 1.15, aimError: 14, lead: 0.15, sight: 130, track: 2, strafe: 0.3, aimSlow: 0.5, dodge: 0, ability: 0.08, pause: 0.6, reach: 55 },
  normal: { reaction: 0.55, aimError: 6, lead: 0.6, sight: 170, track: 4.5, strafe: 0.7, aimSlow: 0.7, dodge: 0.06, ability: 0.4, pause: 0.3, reach: 100 },
  hard: { reaction: 0.3, aimError: 3, lead: 0.9, sight: 330, track: 8, strafe: 1, aimSlow: 0.85, dodge: 0.18, ability: 0.75, pause: 0.12, reach: 180 },
};

/** The distances each weapon is good at, studs: [closest, farthest]. */
const BAND: Record<WeaponId, [number, number]> = {
  EggLauncher: [16, 130],
  CornPopper: [0, 150],
  Thresher: [0, 190],
  PeaRailgun: [50, 700],
  TurnipSeeker: [25, 230],
  PumpkinLobber: [20, 65],
  BigThump: [26, 100],
  ChiliSizzler: [0, 140],
  SunflowerPip: [0, 260],
  BeeZapper: [0, 28],
  PatchCan: [0, 30],
  Haybaler: [0, 45],
  StarCrossbow: [8, 90],
  DawnFlare: [0, 42],
};

/**
 * Where a weapon beats its kit partner: inside this band it scores a bonus. Without it, a tie
 * went to the first weapon in the kit, so the Pea Railgun, Pumpkin Lobber and Bee Zapper were
 * hardly ever drawn (QA, Dec 2026: 3, 1 and 0 knockouts of 219).
 */
const SWEET: Partial<Record<WeaponId, [number, number]>> = {
  PeaRailgun: [110, 700],
  PumpkinLobber: [22, 62],
  BeeZapper: [0, 26],
};

/** How far behind the teammate they keep to a healer stands, studs. */
const MATE_BEHIND = 12;

/** What the round tells every AI animal. */
export interface AIWorld {
  phase: () => Phase;
  mode: () => ModeDef;
  plan: () => FarmPlan | undefined;
  combat: Combat;
  teamOf: (f: Fighter) => number;
  canHurt: (a: Fighter, v: Fighter) => boolean;
  others: () => Fighter[];
  eggs: () => Egg[];
  badEgg: () => BadEgg | undefined;
  hillTop: () => Vector3 | undefined;
  zone: () => ZoneCircle | undefined;
  zoneNext: () => ZoneStage | undefined;
  skill: () => Skill;
  /**
   * How well the people are doing against the AI this match, as a factor on every AI animal's
   * knack (director.ts, launch phase 5, item 67): under 1 when people are being beaten, over 1
   * when they are winning easily.
   */
  ease: () => number;
}

/** Pathfinding runs off the main thread; at most this many at once across all AI animals. */
const MAX_PATHS = 4;
let pathsRunning = 0;

const UP = new Vector3(0, 1, 0);
/** Seconds of calm at the start of a royale, for looting, before the AI build up to fighting. */
const CALM_SECONDS = 45;
/** Seconds from the calm to all-out fighting (the twister has closed in by about 4.5 minutes). */
const BUILD_UP_SECONDS = 220;
/** In the calm, how close an enemy must be to start a fight. */
const LOOT_CLOSE = 18;
/** Extra seconds between bursts at the calm start, easing off over the build-up. */
const BUILD_UP_PAUSE = 1.6;
/** Seconds pinned in one spot before an AI animal steps out to open ground (see stepOut). */
const UNSTICK_SECONDS = 14;

/**
 * Personal space (playtest #80): within this many studs of another animal, an AI animal eases
 * away from it, so teammates no longer walk into one another and stand as one lump.
 */
const SPACING = 7;
/** How far a wander spot may move to sit beside cover (playtest #145). */
const COVER_SEARCH = 26;

/** How far out from the barn doors an egg carrier lines up before walking in. */
const DOOR_YARD = 12;

function flat(v: Vector3): Vector3 {
  return new Vector3(v.X, 0, v.Z);
}

/**
 * The yard just outside a home barn's doors, at the egg base's height: where an egg carrier
 * heads first, so it walks in through the doorway. Found from the barn's two door leaves (their
 * closed places), the base being inside the barn behind them.
 */
export function barnDoorYard(home: Vector3): Vector3 | undefined {
  let sum = Vector3.zero;
  let n = 0;
  for (const door of CollectionService.GetTagged('BarnDoor')) {
    if (!door.IsA('BasePart') || !door.IsDescendantOf(Workspace)) continue;
    const closed = door.GetAttribute('Closed');
    if (!typeIs(closed, 'CFrame') || flat(closed.Position.sub(home)).Magnitude > 90) continue;
    sum = sum.add(closed.Position);
    n++;
  }
  if (n === 0) return undefined;
  const doorway = sum.div(n);
  const out = flat(doorway.sub(home));
  if (out.Magnitude < 1) return undefined;
  const yard = doorway.add(out.Unit.mul(DOOR_YARD));
  return new Vector3(yard.X, home.Y, yard.Z);
}

function rootOf(f: Fighter | undefined): BasePart | undefined {
  return f?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
}

function aliveOf(f: Fighter | undefined): boolean {
  const h = f?.Character?.FindFirstChildOfClass('Humanoid');
  return h !== undefined && h.Health > 0;
}

/**
 * Each AI animal's character, set when it joins (director.ts). Bold ones fight close and stay
 * in longer, cautious ones keep their distance and back off early, show-offs celebrate.
 */
interface Temper {
  /** Back off below this share of health. */
  flee: number;
  /** Preferred fighting distance, as a share of the weapon's usual. */
  range: number;
  /** Chance of a little show after knocking someone out. */
  cheer: number;
}
const TEMPERS: Record<string, Temper> = {
  bold: { flee: 0.15, range: 0.75, cheer: 0.4 },
  cautious: { flee: 0.45, range: 1.25, cheer: 0.15 },
  showoff: { flee: 0.3, range: 1, cheer: 0.85 },
  steady: { flee: 0.3, range: 1, cheer: 0.3 },
};
/** What an animal does to celebrate when it has no emote of its own. */
const CHEERS: Record<string, string[]> = {
  Chicken: ['em_strut', 'em_laugh', 'em_flex', 'em_taunt'],
  Pig: ['em_laugh', 'em_shuffle', 'em_flex', 'em_taunt'],
  Cow: ['em_moo', 'em_laugh', 'em_flex', 'em_taunt'],
  Violet: ['vi_scoff', 'vi_dismiss', 'vi_flip', 'vi_eyeroll', 'em_pound'],
  Flint: ['fl_salute', 'fl_dust', 'fl_leave', 'fl_yawn'],
  Celeste: ['ce_wave', 'ce_sway', 'ce_bow'],
};

/** How quickly an AI animal turns to face where it's going or aiming, on foot. */
const WALK_TURN = 14;

export class Brain {
  readonly root: BasePart;
  readonly hum: Humanoid;
  private readonly def: AnimalDef;
  private readonly params = new RaycastParams();
  private readonly sight = new RaycastParams();
  private readonly align: AlignOrientation;
  /** Each animal is a little better or worse than the level (0.8 to 1.2). */
  private readonly knack = 0.8 + math.random() * 0.4;
  /** Heist: goes for their egg, or guards ours. */
  readonly role: 'attack' | 'defend';

  private energy: number;
  private thrusting = false;
  private heat = newJetHeat();
  /** Jetpack build-up, 0 to 1 (shared/movement spoolJet). */
  private spool = 0;
  private jetHold = 0;
  private freeFor = 0;
  private free = false;
  private readonly temper: Temper;
  /** Knockouts so far (to notice a new one), when to celebrate, and until when it's busy doing so. */
  private kos = 0;
  private showAt = 0;
  private showUntil = 0;
  private waved = false;

  private goal?: Vector3;
  /** How close counts as there. */
  private arrive = 6;
  /** Fighting doesn't pull it off this goal (carrying the egg, running from the twister). */
  private urgent = false;
  private path: Vector3[] = [];
  private jumps: boolean[] = [];
  private pathIndex = 0;
  private pathFor?: Vector3;
  private pathAt = 0;
  private pathPending = false;
  private detour?: Vector3;
  private detourUntil = 0;

  private checkAt = 0;
  private checkPos: Vector3;
  private stuck = 0;
  /** Seconds in a row it has hardly moved while trying to; logged once at 10 (item 72). */
  private stuckFor = 0;
  /** Carrying the enemy's golden egg home (it jets when it can, item 63). */
  private carrying = false;
  /** Bad Egg: its job this round, standing still to plant or defuse, and where to look from its post. */
  private readonly eggRole = newRole();
  private still = false;
  private watch?: Vector3;
  /** Carrying the egg: past the barn doors, walking in to the base. */
  private inDoor = false;
  /** Low on health: where it is taking cover, and until when (item 69). */
  private cover?: Vector3;
  private hideUntil = 0;
  /** The last hit it noticed, to react to one from behind (item 70). */
  private hitAt = 0;

  target?: Fighter;
  private healing = false;
  private targetSince = 0;
  private seenAt = -math.huge;
  private lastSeen?: Vector3;
  private weapon: WeaponId;
  private aim: Vector3;
  private errYaw = 0;
  private errPitch = 0;
  private bonkAt = 0;
  private errAt = 0;
  /** The last hit taken that already threw the aim off (combat audit 11.08). */
  private flinchedAt = 0;
  private pauseUntil = 0;
  /** Bursts: it fires for a second or so, then lets go briefly, like a person on the trigger. */
  private burstUntil = 0;
  private strafeSign = 1;
  private strafeUntil = 0;
  private wander?: Vector3;
  private wanderUntil = 0;
  /** The push away from animals too close by, worked out a few times a second. */
  private spread = Vector3.zero;
  private spreadAt = 0;
  private pitchAt = 0;
  private nextThink: number;
  private nextPlan: number;
  private readonly born = os.clock();

  constructor(
    readonly ai: AIPlayer,
    readonly model: Model,
    private readonly world: AIWorld,
  ) {
    this.root = model.FindFirstChild('HumanoidRootPart') as BasePart;
    this.hum = model.FindFirstChildOfClass('Humanoid')!;
    this.def = ANIMALS[animalOf(ai)];
    this.energy = this.def.jetEnergy;
    this.heat = newJetHeat();
    this.params.FilterType = Enum.RaycastFilterType.Exclude;
    this.params.FilterDescendantsInstances = [model];
    this.sight.FilterType = Enum.RaycastFilterType.Exclude;
    // Doors hide people but stop nobody, so feet ignore them.
    const doors = Workspace.FindFirstChild(DOORS);
    if (doors) this.params.AddToFilter(doors);
    this.checkPos = this.root.Position;
    const now = os.clock();
    this.nextThink = now + math.random() * 0.3;
    this.nextPlan = now + math.random() * 0.5;
    this.role = math.random() < 0.55 ? 'attack' : 'defend';
    const loadout = world.combat.arsenal(ai)?.loadout;
    this.weapon = loadout?.[0] ?? 'EggLauncher';
    this.aim = this.root.CFrame.LookVector;
    model.SetAttribute('Weapon', this.weapon);
    // Held upright and turned while flying or knocked about, like a player's animal.
    const att = new Instance('Attachment');
    att.Name = 'MoveAlign';
    att.Parent = this.root;
    this.align = new Instance('AlignOrientation');
    this.align.Mode = Enum.OrientationAlignmentMode.OneAttachment;
    this.align.Attachment0 = att;
    this.align.MaxTorque = 1e7;
    this.align.Responsiveness = WALK_TURN;
    this.align.Enabled = true;
    this.align.CFrame = CFrame.Angles(0, this.root.CFrame.ToOrientation()[1], 0);
    this.align.Parent = this.root;
    this.hum.AutoRotate = false;
    const t = ai.GetAttribute('Temper');
    this.temper = TEMPERS[typeIs(t, 'string') ? t : 'steady'] ?? TEMPERS.steady;
    const k = ai.GetAttribute('Knockouts');
    this.kos = typeIs(k, 'number') ? k : 0;
  }

  alive(): boolean {
    return this.model.Parent !== undefined && this.root.Parent !== undefined && this.hum.Health > 0;
  }

  /** Knocked back by a blast or a hit. */
  knock(v: Vector3): void {
    if (!this.alive()) return;
    this.setFree(true);
    this.freeFor = 0.4;
    this.burst = undefined;
    this.root.AssemblyLinearVelocity = this.root.AssemblyLinearVelocity.add(v);
  }

  private skill(): SkillDef {
    return SKILLS[this.world.skill()];
  }

  /** This animal's knack, eased to how the people in the match are doing. */
  private k(): number {
    return this.knack * this.world.ease();
  }

  step(dt: number, now: number): void {
    // Held at its start until GO (round.ts), it only has to stand there.
    if (!this.alive() || this.root.Anchored) return;
    const live = this.world.phase() === 'live';
    if (now >= this.nextThink) {
      this.nextThink = now + 0.16 + math.random() * 0.1;
      if (live) this.look(now);
      else this.target = undefined;
    }
    if (now >= this.nextPlan) {
      this.nextPlan = now + 0.7 + math.random() * 0.5;
      if (live) this.decide(now);
      else {
        this.goal = undefined;
        this.urgent = false;
      }
    }
    // (No dancing in the street while a round is on.)
    if (!this.round()) this.mood(now, live);
    if (now < this.showUntil) {
      // Busy celebrating: stand and enjoy it (the emote plays on every screen).
      this.hum.Move(Vector3.zero, false);
      return;
    }
    this.move(dt, now, live);
    this.stepBurst(now);
    if (live && !this.still) this.shoot(dt, now);
  }

  /** A round of Bad Egg being played. */
  private round(): BadEgg | undefined {
    const r = this.world.badEgg();
    return r && (r.stage === 'live' || r.stage === 'planted') ? r : undefined;
  }

  /** Bad Egg: where to be and what to do there (shared/eggplay.ts). */
  private playEgg(rules: BadEgg, now: number): void {
    this.still = false;
    this.watch = undefined;
    const team = this.world.teamOf(this.ai);
    const mates: Mate[] = [];
    for (const f of this.world.others()) {
      if (this.world.teamOf(f) !== team || !aliveOf(f)) continue;
      const r = rootOf(f);
      if (r) mates.push({ id: f.UserId, person: !isAI(f), x: r.Position.X, z: r.Position.Z });
    }
    const hit = this.ai.GetAttribute('LastAttackedAt');
    const attacking = rules.attacking(team);
    // A plant can be heard from anywhere on the site.
    if (!attacking && rules.work?.kind === 'plant' && mates.some((m) => math.sqrt((m.x - rules.egg.x) ** 2 + (m.z - rules.egg.z) ** 2) < HEAR_PLANT))
      rules.sighted = { at: now, x: rules.egg.x, z: rules.egg.z };
    // A person's word goes: "Going B!", or a ping near a site, and the whole side means that one.
    const asked = askedOf(team);
    if (asked && attacking && asked.ago < 14) {
      const [site, far] = siteNear(asked.x, asked.z);
      if (far < 60) rules.call = site;
    }
    const sight = rules.sighted;
    const order = eggOrder({
      id: this.ai.UserId, attacking, asked, round: rules.round, stage: rules.stage, timeLeft: rules.timeLeft,
      egg: rules.egg, call: rules.call, mates, now, defusing: rules.work?.kind === 'defuse', luck: math.random(),
      seen: sight && !attacking ? { x: sight.x, z: sight.z, ago: now - sight.at } : undefined,
      foes: attacking ? 0 : rules.foesNear(this.root.Position.X, this.root.Position.Z, now),
      calm: now - this.seenAt > 1.2 && !(typeIs(hit, 'number') && now - hit < 1.5),
    }, this.eggRole);
    if (!order) return this.setGoal(undefined);
    this.still = order.still === true;
    if (order.watch) this.watch = new Vector3(order.watch.x, this.root.Position.Y, order.watch.z);
    // Nearly out and being shot at: behind something first, unless the egg can't wait.
    const hp = this.hum.Health / math.max(this.hum.MaxHealth, 1);
    if (!this.still && !order.urgent && this.takeCover(now, hp)) return;
    const [x, z] = nearestOpen(order.x, order.z, 1.5);
    this.setGoal(order.urgent && order.arrive < 4 ? this.spot(order.x, order.z) : this.spot(x, z), order.arrive, order.urgent);
  }

  // ---- personality -----------------------------------------------------------------------

  /** A little show after a knockout, or a wave or strut while waiting for the start. */
  private mood(now: number, live: boolean): void {
    const k = this.ai.GetAttribute('Knockouts');
    const kos = typeIs(k, 'number') ? k : 0;
    if (kos > this.kos) {
      this.kos = kos;
      if (math.random() < this.temper.cheer) this.showAt = now + 0.4 + math.random() * 0.8;
    }
    if (!live && !this.waved) {
      this.waved = true;
      if (math.random() < 0.35) this.showAt = now + 0.5 + math.random() * 4;
    }
    if (this.showAt === 0 || now < this.showAt) return;
    this.showAt = 0;
    // Only when it's safe: on its feet, nobody shooting at it, nobody in its sights.
    const hit = this.ai.GetAttribute('LastAttackedAt');
    const underFire = typeIs(hit, 'number') && os.clock() - hit < 1.5;
    const close = live && now - this.seenAt < 1 && this.lastSeen !== undefined && this.lastSeen.sub(this.root.Position).Magnitude < 30;
    if (this.free || underFire || close) return;
    const own = this.ai.GetAttribute(slotAttr('emote'));
    const choices = CHEERS[animalOf(this.ai)] ?? CHEERS.Chicken;
    const id = typeIs(own, 'string') && math.random() < 0.6 ? own : choices[math.random(0, choices.size() - 1)];
    const em = EMOTES[id];
    if (!em) return;
    this.model.SetAttribute('Emote', `${id}:${math.floor(os.clock() * 10) % 100000}`);
    this.showUntil = now + math.min(em.seconds, 3);
  }

  // ---- looking -------------------------------------------------------------------------

  private eye(): Vector3 {
    return this.root.Position.add(new Vector3(0, 1.6, 0));
  }

  private canSee(f: Fighter, at: Vector3): boolean {
    const from = this.eye();
    // Its own side's doors are no wall to it; the other side's are.
    this.sight.FilterDescendantsInstances = [this.model, ...this.world.combat.doors.openTo(this.ai)];
    const hit = Workspace.Raycast(from, at.sub(from), this.sight);
    if (!hit) return true;
    return fighterFromPart(hit.Instance) === f;
  }

  private look(now: number): void {
    const me = this.root.Position;
    const sk = this.skill();
    const sight = sk.sight * this.k();
    const myTeam = this.world.teamOf(this.ai);
    const attackerId = this.ai.GetAttribute('LastAttacker');
    const attackedAt = this.ai.GetAttribute('LastAttackedAt');
    const recentlyHit = typeIs(attackedAt, 'number') && os.clock() - attackedAt < 3;
    const eggThief = this.thiefId();

    type Seen = { f: Fighter; d: number; at: Vector3; score: number };
    const near: Seen[] = [];
    for (const f of this.world.others()) {
      if (f === this.ai || !aliveOf(f)) continue;
      if (!this.world.canHurt(this.ai, f)) continue;
      // Vanished: out of sight, out of mind, however close.
      if (vanished(Workspace.GetServerTimeNow(), f.Character?.GetAttribute(VANISH_UNTIL))) continue;
      const r = rootOf(f);
      if (!r) continue;
      const d = r.Position.sub(me).Magnitude;
      const hitMe = recentlyHit && attackerId === f.UserId;
      if (d > sight && !hitMe && f.UserId !== eggThief) continue;
      // Eyes in front: an enemy off to the side or behind goes unnoticed unless it is close,
      // already being fought, or just hit us (so animals can be snuck up on).
      if (d > 25 && f !== this.target && !hitMe && f.UserId !== eggThief) {
        const to = flat(r.Position.sub(me));
        const facing = flat(this.root.CFrame.LookVector);
        if (to.Magnitude > 0.1 && facing.Magnitude > 0.1 && to.Unit.Dot(facing.Unit) < 0.45) continue;
      }
      let score = d;
      if (f === this.target) score -= 45;
      if (hitMe) score -= 80;
      if (f.UserId === eggThief) score -= 250;
      // Finish the hurt ones first (combat audit 11.05).
      const fh = f.Character?.FindFirstChildOfClass('Humanoid');
      if (fh && fh.MaxHealth > 0) score -= (1 - fh.Health / fh.MaxHealth) * 40;
      near.push({ f, d, at: r.Position, score });
    }
    near.sort((a, b) => a.score < b.score);

    let best: Seen | undefined;
    let checks = 0;
    for (const s of near) {
      if (checks >= 4) break;
      checks++;
      if (this.canSee(s.f, s.at.add(new Vector3(0, 0.5, 0)))) {
        best = s;
        break;
      }
    }

    if (best) {
      if (best.f !== this.target || now - this.seenAt > 1.5) this.targetSince = now;
      this.target = best.f;
      this.healing = false;
      this.seenAt = now;
      this.lastSeen = best.at;
      // Calls out the egg to its own side.
      const rules = this.round();
      if (rules && !rules.attacking(this.world.teamOf(this.ai))) rules.spot(best.f.UserId, now, best.at.X, best.at.Z);
    } else if (this.target && (now - this.seenAt > 2.5 || !aliveOf(this.target))) this.target = undefined;

    this.lookForHurt(now);

    // A teammate to water back to health (Patch Can) when there's no one to fight.
    const arsenal = this.world.combat.arsenal(this.ai);
    if (!this.target && arsenal?.loadout.includes('PatchCan') && this.world.mode().teams > 0) {
      for (const f of this.world.others()) {
        if (f === this.ai || this.world.teamOf(f) !== myTeam) continue;
        const h = f.Character?.FindFirstChildOfClass('Humanoid');
        const r = rootOf(f);
        if (!h || !r || h.Health <= 0 || h.Health > h.MaxHealth * 0.75) continue;
        if (r.Position.sub(me).Magnitude > 28) continue;
        this.target = f;
        this.healing = true;
        this.targetSince = now - 1;
        this.seenAt = now;
        this.lastSeen = r.Position;
        break;
      }
    }
    if (!this.target) this.healing = false;

    // Shot from behind (launch phase 5, item 70): a new hit from an enemy it wasn't facing makes
    // it hop aside and turn at once, rather than finish what it was doing first.
    if (recentlyHit && typeIs(attackedAt, 'number') && attackedAt !== this.hitAt) {
      this.hitAt = attackedAt;
      const by = best?.f.UserId === attackerId ? best : undefined;
      if (by) {
        const to = flat(by.at.sub(me));
        const facing = flat(this.root.CFrame.LookVector);
        if (to.Magnitude > 0.1 && facing.Magnitude > 0.1 && to.Unit.Dot(facing.Unit) < 0.2) {
          if (this.energy > this.def.jetEnergy * 0.3) this.jetHold = math.max(this.jetHold, 0.3);
          this.strafeSign = -this.strafeSign;
          this.strafeUntil = now + 1;
          this.targetSince = math.min(this.targetSince, now - sk.reaction * 0.4);
        }
      }
    }

    this.pickWeapon();
    const shotAt = typeIs(attackedAt, 'number') && os.clock() - attackedAt < 1;
    if (!this.still) this.tryAbility(now, shotAt);
    // On foot: a roll aside when shot at, now and then.
    if (!this.still && shotAt && this.target && this.world.badEgg() && math.random() < sk.dodge * 2) this.rollAside(now);
    // A quick jet hop now and then mid-fight, harder to hit.
    if (this.target && !this.healing && math.random() < sk.dodge && this.energy > this.def.jetEnergy * 0.5) this.jetHold = 0.35;
  }

  /** A hurt teammate this healer means to help, and since when it has meant to: a heal thrown out in front (her flares). */
  private mend?: { f: Fighter; since: number };

  /** With a heal of their own beside the weapon (Celeste), they look after the team while they fight: the most hurt one near. */
  private lookForHurt(now: number): void {
    const a = this.world.combat.arsenal(this.ai);
    const heal = a ? healOf(a.loadout) : undefined;
    const was = this.mend;
    this.mend = undefined;
    if (!a || !heal) return;
    const me = this.root.Position;
    const reach = WEAPONS[heal].range! * 0.9;
    const flares = hasShot(a.mag.get(heal) ?? 0);
    // Medicine bolts are for topping people up as well.
    let worst = 0.8;
    let best: Fighter | undefined;
    for (const f of this.world.others()) {
      if (f === this.ai || !aliveOf(f) || !this.world.combat.sameSide(this.ai, f)) continue;
      const h = f.Character?.FindFirstChildOfClass('Humanoid');
      const r = rootOf(f);
      if (!h || !r || r.Position.sub(me).Magnitude > reach) continue;
      const share = h.Health / math.max(1, h.MaxHealth);
      if (share < worst && this.canSee(f, r.Position.add(new Vector3(0, 0.5, 0)))) {
        best = f;
        worst = share;
      }
    }
    const h = this.hum.Health / math.max(1, this.hum.MaxHealth);
    // Nobody else, and hurt themselves: it works on them too.
    if (!best && flares && h < 0.5) best = this.ai;
    if (best) this.mend = { f: best, since: was?.f === best ? was.since : now };
  }

  /** Turn to whoever needs it and fire: a flare if they are badly off, or else a medicine bolt. True while busy with that rather than the enemy. */
  private tend(dt: number, now: number): boolean {
    const m = this.mend;
    if (!m) return false;
    const sk = this.skill();
    // It takes them a moment to notice, as an enemy does.
    if (now - m.since < sk.reaction / this.k()) return false;
    const a = this.world.combat.arsenal(this.ai);
    const flare = a ? healOf(a.loadout) : undefined;
    const r = rootOf(m.f);
    if (!a || !flare || !r || !aliveOf(m.f)) return false;
    const hum = m.f.Character?.FindFirstChildOfClass('Humanoid');
    const low = m.f === this.ai || (hum !== undefined && hum.Health / math.max(1, hum.MaxHealth) < 0.55);
    const canFlare = hasShot(a.mag.get(flare) ?? 0) && this.world.combat.arsenal(this.ai, flare)?.ready === true;
    const bow = m.f !== this.ai ? a.loadout.find((w) => WEAPONS[w].mends !== undefined) : undefined;
    const canBolt = bow !== undefined && a.reloading !== bow && (a.mag.get(bow) ?? 0) >= 1 && this.world.combat.arsenal(this.ai, bow)?.ready === true;
    const heal = low && canFlare ? flare : canBolt ? bow : undefined;
    if (!heal) return false;
    const origin = this.eye();
    const to = m.f === this.ai ? this.aim : r.Position.sub(origin);
    if (to.Magnitude < 0.1) return false;
    const want = to.Unit;
    this.aim = this.aim.Lerp(want, 1 - math.exp(-sk.track * 1.5 * this.k() * dt));
    this.aim = this.aim.Magnitude > 0.01 ? this.aim.Unit : want;
    if (math.acos(math.clamp(this.aim.Dot(want), -1, 1)) < math.rad(10)) {
      this.world.combat.fire(this.ai, heal, origin, this.aim);
      this.mend = undefined;
    }
    return true;
  }

  /** The enemy carrying our golden egg, if any. */
  private thiefId(): number {
    for (const e of this.world.eggs())
      if (e.team === this.world.teamOf(this.ai) && e.status === 'carried') return e.carrier;
    return -1;
  }

  private pickWeapon(): void {
    const arsenal = this.world.combat.arsenal(this.ai);
    if (!arsenal) return;
    if (this.healing) {
      if (arsenal.loadout.includes('PatchCan')) this.setWeapon('PatchCan');
      return;
    }
    const d = this.target && this.lastSeen ? this.lastSeen.sub(this.root.Position).Magnitude : 60;
    let best = this.weapon;
    let bestScore = -math.huge;
    for (const id of arsenal.loadout) {
      const def = WEAPONS[id];
      // Not one to hold: she draws it, fires and puts it away (see tend).
      if (def.healBurst !== undefined) continue;
      const [lo, hi] = BAND[id];
      let score = d < lo ? 10 - (lo - d) / 6 : d > hi ? 10 - (d - hi) / 12 : 10;
      const sweet = SWEET[id];
      if (sweet && d >= sweet[0] && d <= sweet[1]) score += 3;
      if (id === 'PatchCan') score -= 30;
      if (def.splashRadius > 0 && d < def.splashRadius * 0.9) score -= 40;
      const left = arsenal.mag.get(id) ?? 0;
      if (left <= 0) score -= 15;
      if (id === this.weapon) score += 1.5; // don't flick back and forth
      if (score > bestScore) {
        best = id;
        bestScore = score;
      }
    }
    this.setWeapon(best);
  }

  private setWeapon(id: WeaponId): void {
    if (id === this.weapon) return;
    this.weapon = id;
    this.model.SetAttribute('Weapon', id);
  }

  // ---- deciding where to go ------------------------------------------------------------

  private ground(x: number, z: number): number {
    const plan = this.world.plan();
    return plan ? heightAt(plan, x, z) : this.root.Position.Y;
  }

  private spot(x: number, z: number): Vector3 {
    return new Vector3(x, this.ground(x, z) + 3, z);
  }

  /** Somewhere to wander to: a random point near `around`, inside the farm and the twister. */
  private roam(around: Vector3, reach: number): Vector3 {
    const plan = this.world.plan();
    const lim = (plan?.half ?? 600) * 0.85;
    let x = around.X;
    let z = around.Z;
    for (let i = 0; i < 6; i++) {
      const a = math.random() * math.pi * 2;
      const r = reach * (0.3 + math.random() * 0.7);
      x = math.clamp(around.X + math.cos(a) * r, -lim, lim);
      z = math.clamp(around.Z + math.sin(a) * r, -lim, lim);
      if (this.safe(x, z, 0.8)) break;
    }
    return this.besideCover(this.spot(x, z)) ?? this.spot(x, z);
  }

  /**
   * A spot near `at` with something solid beside it to put between itself and the fight: a
   * wall, a bale, a tree, a rock (playtest #145: groups of three or four stood out in the open
   * mid-field). Tries a few points round about and takes the first with cover within reach at
   * chest height; undefined if there's none.
   */
  private besideCover(at: Vector3): Vector3 | undefined {
    const probe = (p: Vector3) => this.hasCover(p);
    if (probe(at)) return at;
    for (let i = 0; i < 8; i++) {
      const a = math.random() * math.pi * 2;
      const d = 8 + math.random() * (COVER_SEARCH - 8);
      const x = at.X + math.cos(a) * d;
      const z = at.Z + math.sin(a) * d;
      if (!this.safe(x, z, 0.8)) continue;
      const p = this.spot(x, z);
      if (probe(p)) return p;
    }
    return undefined;
  }

  /** Something solid within a few studs of `p` at chest height (not another animal). */
  private hasCover(p: Vector3): boolean {
    const chest = p.add(new Vector3(0, 1.5, 0));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * math.pi * 2;
      const hit = Workspace.Raycast(chest, new Vector3(math.cos(a) * 7, 0, math.sin(a) * 7), this.params);
      if (hit && hit.Normal.Y < 0.5 && fighterFromPart(hit.Instance) === undefined) return true;
    }
    return false;
  }

  /** A push away from any animal closer than SPACING, stronger the closer it is. */
  private spacing(me: Vector3, now: number): Vector3 {
    if (now < this.spreadAt) return this.spread;
    this.spreadAt = now + 0.2 + math.random() * 0.1;
    let push = Vector3.zero;
    for (const f of this.world.others()) {
      if (f === this.ai || !aliveOf(f)) continue;
      const r = rootOf(f);
      if (!r) continue;
      const away = flat(me.sub(r.Position));
      const d = away.Magnitude;
      if (d >= SPACING || math.abs(me.Y - r.Position.Y) > 6) continue;
      // Exactly on top of each other: split by id so the two go opposite ways.
      const dir = d > 0.2 ? away.Unit : new Vector3(this.ai.UserId % 2 === 0 ? 1 : -1, 0, 0);
      push = push.add(dir.mul((SPACING - d) / SPACING));
    }
    this.spread = push;
    return push;
  }

  /** Inside the twister's circle (and the one it is closing to), with `margin` of its radius spare. */
  private safe(x: number, z: number, margin: number): boolean {
    // In the city, somewhere with a street under it.
    if (this.world.plan()?.city) return cityOpen(x, z, 2);
    const zone = this.world.zone();
    if (!zone) return true;
    const inNow = new Vector2(x - zone.x, z - zone.z).Magnitude < zone.radius * margin;
    const coming = this.world.zoneNext();
    if (!coming || !zone.closing) return inNow;
    return inNow && new Vector2(x - coming.x, z - coming.z).Magnitude < coming.radius * math.max(margin, 0.9);
  }

  private setGoal(at: Vector3 | undefined, arrive = 6, urgent = false): void {
    // Studio: what it's up to, for checking the AI (DevAIDebug on Workspace).
    if (RunService.IsStudio() && Workspace.GetAttribute('DevAIDebug') === true)
      this.model.SetAttribute('AIDebug', `${this.role} goal=${at ? `${math.floor(at.X)},${math.floor(at.Z)}` : '-'} path=${this.path.size()}/${this.pathIndex} stuck=${this.stuck} target=${this.target?.DisplayName ?? '-'}`);
    this.goal = at;
    this.arrive = arrive;
    this.urgent = urgent;
  }

  private decide(now: number): void {
    const mode = this.world.mode();
    const me = this.root.Position;
    const hp = this.hum.Health / math.max(this.hum.MaxHealth, 1);
    const myTeam = this.world.teamOf(this.ai);
    this.carrying = false;
    const rules = this.world.badEgg();
    if (rules) return this.playEgg(rules, now);
    this.still = false;
    this.watch = undefined;

    // The twister comes first: get inside the circle it is closing to.
    const zone = this.world.zone();
    if (zone && !this.safe(me.X, me.Z, 0.92)) {
      const coming = zone.closing ? this.world.zoneNext() : undefined;
      const cx = coming?.x ?? zone.x;
      const cz = coming?.z ?? zone.z;
      // Just inside, on their own side of it: in QA, all heading for the middle packed the whole
      // farm into one spot as the twister closed, and most were knocked out within 15 seconds.
      const r = (coming?.radius ?? zone.radius) * (0.55 + math.random() * 0.25);
      const out = new Vector2(me.X - cx, me.Z - cz);
      const a = (out.Magnitude > 1 ? math.atan2(out.Y, out.X) : math.random() * math.pi * 2) + (math.random() - 0.5) * 0.6;
      this.setGoal(this.spot(cx + math.cos(a) * r, cz + math.sin(a) * r), 12, true);
      return;
    }

    if (mode.objective === 'flag') {
      const eggs = this.world.eggs();
      const mine = eggs.find((e) => e.team === myTeam);
      const theirs = eggs.find((e) => e.team !== myTeam);
      if (mine && theirs) {
        // Carrying their egg: run it home.
        if (theirs.status === 'carried' && theirs.carrier === this.ai.UserId) {
          this.carrying = true;
          // In through the doors: straight for the base, its jet hops landed it on the barn
          // roof, right over the base and "there", for the rest of the match (playtest, Dec 14
          // 2026). So it lines up in the yard first, and goes back there if it ends up above.
          const home = new Vector3(mine.homeX, mine.homeY, mine.homeZ);
          const yard = barnDoorYard(home);
          if (yard) {
            const above = me.Y - home.Y > 8;
            if (above || flat(home.sub(me)).Magnitude > 60) this.inDoor = false;
            if (!this.inDoor && flat(yard.sub(me)).Magnitude < 6 && math.abs(me.Y - yard.Y) < 8) this.inDoor = true;
            if (!this.inDoor) {
              this.setGoal(yard, 4, true);
              return;
            }
          }
          this.setGoal(home, 3, true);
          return;
        }
        // Our egg on the ground: touch it to send it home.
        if (mine.status === 'dropped' && new Vector3(mine.x, mine.y, mine.z).sub(me).Magnitude < 260) {
          this.setGoal(new Vector3(mine.x, mine.y, mine.z), 3, true);
          return;
        }
        // Our egg stolen: chase the thief.
        if (mine.status === 'carried') {
          const thief = this.world.others().find((f) => f.UserId === mine.carrier);
          const r = rootOf(thief);
          // Only guards and those close by: with everyone within 200 studs piling on, a thief
          // never got clear of the base (QA, Dec 2026: one capture in nine minutes).
          if (r && (this.role === 'defend' || r.Position.sub(me).Magnitude < 90)) {
            this.setGoal(r.Position, 4, true);
            return;
          }
        }
        // Most go after their egg: with half the team at home, matches stalled (QA, Dec 2026:
        // one capture in six minutes). About a quarter stay back to guard.
        if (this.role === 'attack' || this.ai.UserId % 2 === 0) {
          if (theirs.status !== 'carried') this.setGoal(new Vector3(theirs.x, theirs.y, theirs.z), 3, hp > 0.4);
          else {
            // A teammate has it: escort them home as a group, a little ahead and to either side,
            // between the carrier and whatever is waiting on the way (launch phase 5, item 64).
            const carrier = this.world.others().find((f) => f.UserId === theirs.carrier);
            const r = rootOf(carrier);
            const home = new Vector3(mine.homeX, mine.homeY, mine.homeZ);
            if (r) {
              const way = flat(home.sub(r.Position));
              const ahead = way.Magnitude > 1 ? way.Unit : Vector3.zero;
              const side = ahead.Cross(UP).mul(((this.ai.UserId % 3) - 1) * 11);
              this.setGoal(r.Position.add(ahead.mul(way.Magnitude > 30 ? 14 : 4)).add(side), 6);
            } else this.setGoal(home, 12);
          }
          return;
        }
        // Defenders patrol around our egg.
        const home = new Vector3(mine.homeX, mine.homeY, mine.homeZ);
        if (!this.wander || now > this.wanderUntil || this.wander.sub(home).Magnitude > 70) {
          this.wander = this.roam(home, 55);
          this.wanderUntil = now + 5 + math.random() * 5;
        }
        this.setGoal(this.target && this.lastSeen && this.lastSeen.sub(home).Magnitude < 120 ? this.lastSeen : this.wander, 6);
        return;
      }
    }

    if (mode.objective === 'hill') {
      const top = this.world.hillTop();
      if (top) {
        // Most go for the haystack; a few hunt around it.
        const hunting = this.role === 'attack' && this.ai.UserId % 4 === 0;
        if (!hunting || me.sub(top).Magnitude > 120) {
          if (!this.wander || now > this.wanderUntil || flat(this.wander.sub(top)).Magnitude > HILL_RADIUS * 0.7) {
            const a = math.random() * math.pi * 2;
            const r = math.random() * HILL_RADIUS * 0.55;
            this.wander = top.add(new Vector3(math.cos(a) * r, 3, math.sin(a) * r));
            this.wanderUntil = now + 3 + math.random() * 3;
          }
          this.setGoal(this.wander, 4, flat(me.sub(top)).Magnitude > HILL_RADIUS && hp > 0.35);
          return;
        }
      }
    }

    // Nearly out with someone shooting: break off and get behind something until health comes
    // back (launch phase 5, item 69), rather than trading shots to the end. Not on the haystack,
    // which only counts while you stand on it.
    if (mode.objective !== 'hill' && this.takeCover(now, hp)) return;

    // Hurt, nobody in sight: a feed sack if one is near.
    if (hp < 0.6 && !this.target) {
      const sack = this.nearestLoot(me, 140, (kind) => kind === 'sack');
      if (sack) {
        this.setGoal(sack, 2);
        return;
      }
    }

    // Battle royale: the start is for looting, not hunting (see buildUp).
    const looting = this.looting(now);
    if (mode.objective === 'survival') {
      // Supply drops and upgrade crates are worth a detour.
      const crate = this.nearestLoot(me, this.target ? 40 : looting ? 260 : 110, (kind) => kind === 'crate' || kind === 'drop');
      if (crate) {
        this.setGoal(crate, 2);
        return;
      }
    }

    // A healer is worth most beside somebody: they go where a teammate goes, a few steps behind, and fight from there.
    const mate = mode.teams > 0 && heals(this.ai.GetAttribute('Animal')) ? this.escort(me) : undefined;
    if (mate) {
      const back = this.target && this.lastSeen ? flat(mate.sub(this.lastSeen)) : flat(me.sub(mate));
      const post = back.Magnitude > 1 ? mate.add(back.Unit.mul(MATE_BEHIND)) : mate;
      if (this.safe(post.X, post.Z, 0.95)) {
        this.setGoal(post, 7, !this.target && flat(mate.sub(me)).Magnitude > 70);
        return;
      }
    }

    // Otherwise: after the last enemy seen, or toward the nearest one (they can be heard).
    // While looting, only after someone who started it (else one shot pulled in the whole farm).
    if (this.target && this.lastSeen && !this.healing && (!looting || this.hitRecently(now))) {
      this.setGoal(this.lastSeen, 8);
      return;
    }
    // Battle royale is about outlasting: they fight what they meet rather than hunt it down.
    const ramp = this.buildUp(now);
    const hunt = this.nearestEnemy(me, mode.objective === 'survival' ? (ramp < 0.4 ? 0 : 90 * ramp) : 900);
    if (hunt && this.safe(hunt.X, hunt.Z, 0.95)) {
      // Each comes at it from its own side (launch phase 5, item 68): a pack heading for one
      // enemy fans out to flank instead of all piling onto the same spot.
      const to = flat(hunt.sub(me));
      const lane = ((this.ai.UserId % 5) - 2) * 14;
      const flank = to.Magnitude > 40 && lane !== 0 ? to.Unit.Cross(UP).mul(lane) : Vector3.zero;
      this.setGoal(hunt.add(flank), 20);
      return;
    }
    // Battle royale: on reaching a spot, hold it a while and watch (others come to them).
    // Only where it has cover: holding out in the open made it a free target (playtest #145).
    if (mode.objective === 'survival' && this.wander && this.wander.sub(me).Magnitude < 10 && now < this.wanderUntil && this.hasCover(me)) {
      // Not for long: in QA whole groups stood still for 20 seconds and more.
      this.wanderUntil = math.min(this.wanderUntil, now + 8);
      this.setGoal(undefined);
      return;
    }
    if (!this.wander || now > this.wanderUntil || this.wander.sub(me).Magnitude < 8) {
      const circle = this.world.zone();
      // Teammates stick together, roaming around the middle of their group.
      const pack = mode.teams > 0 ? this.packCentre(me) : undefined;
      const centre = pack ?? (circle ? this.spot(circle.x, circle.z) : me);
      this.wander = this.roam(centre, pack ? 50 : circle ? math.min(circle.radius * 0.5, 160) : 160);
      this.wanderUntil = now + 14 + math.random() * 12;
    }
    this.setGoal(this.wander, 8);
  }

  /** The teammate a healer is keeping close to. */
  private ward?: Fighter;

  /** Where that teammate is: the nearest who isn't a healer too (or two healers would only follow each other), and the same one until somebody is far nearer. */
  private escort(me: Vector3): Vector3 | undefined {
    let best: Fighter | undefined;
    let at: Vector3 | undefined;
    let score = math.huge;
    for (const f of this.world.others()) {
      if (f === this.ai || !aliveOf(f) || !this.world.combat.sameSide(this.ai, f) || heals(f.GetAttribute('Animal'))) continue;
      const r = rootOf(f);
      if (!r) continue;
      const away = r.Position.sub(me).Magnitude;
      const d = away * (f === this.ward ? 0.5 : 1);
      if (away < 900 && d < score) {
        best = f;
        at = r.Position;
        score = d;
      }
    }
    this.ward = best;
    return at;
  }

  /** Move to open ground within about 20 studs: the first spot round about with terrain under it. */
  private stepOut(me: Vector3): void {
    if (this.world.plan()?.city) {
      const a = math.random() * math.pi * 2;
      const [x, z] = nearestOpen(me.X + math.cos(a) * 9, me.Z + math.sin(a) * 9, 3);
      this.model.PivotTo(new CFrame(x, this.ground(x, z) + 4, z).mul(this.root.CFrame.Rotation));
      this.root.AssemblyLinearVelocity = Vector3.zero;
      this.stuck = 0;
      this.stuckFor = 0;
      this.pathFor = undefined;
      return;
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * math.pi * 2;
      const d = 14 + (i % 3) * 6;
      const from = me.add(new Vector3(math.cos(a) * d, 40, math.sin(a) * d));
      const hit = Workspace.Raycast(from, new Vector3(0, -120, 0), this.params);
      if (!hit || !hit.Instance.IsA('Terrain') || hit.Position.Y > me.Y + 6) continue;
      this.model.PivotTo(new CFrame(hit.Position.add(new Vector3(0, 3.5, 0))).mul(this.root.CFrame.Rotation));
      this.root.AssemblyLinearVelocity = Vector3.zero;
      this.stuck = 0;
      this.stuckFor = 0;
      this.wander = undefined;
      this.pathFor = undefined;
      return;
    }
  }

  /**
   * How far into a royale's build-up, 0 to 1: from a calm start for looting to all-out fighting
   * once the twister has closed in. In QA, AI fighting from the first minute ended royales in
   * 2 or 3 minutes, before the twister mattered; and holding them back then letting go all at
   * once knocked out most of the farm in 15 seconds. So the ramp is gradual. 1 in other modes.
   */
  private buildUp(now: number): number {
    if (this.world.mode().objective !== 'survival') return 1;
    return math.clamp((now - this.born - CALM_SECONDS) / BUILD_UP_SECONDS, 0, 1);
  }

  private looting(now: number): boolean {
    return this.buildUp(now) < 0.5;
  }

  private hitRecently(now: number): boolean {
    const at = this.ai.GetAttribute('LastAttackedAt');
    return typeIs(at, 'number') && now - at < 6;
  }

  /**
   * Low on health with an enemy about: pick a spot the enemy can't see (a raycast from them to
   * it hits something that isn't an animal) and stay there until health is back to 75% or a few
   * seconds pass with nobody about. Returns whether it is hiding.
   */
  private takeCover(now: number, hp: number): boolean {
    if (this.carrying) return false;
    const threat = this.lastSeen !== undefined && now - this.seenAt < 4 ? this.lastSeen : undefined;
    if (this.cover && now < this.hideUntil && hp < 0.75) {
      this.setGoal(this.cover, 3);
      return true;
    }
    this.cover = undefined;
    if (!threat || hp >= math.max(this.temper.flee, 0.3)) return false;
    const me = this.root.Position;
    const away = flat(me.sub(threat));
    const back = away.Magnitude > 0.1 ? away.Unit : flat(this.root.CFrame.LookVector).mul(-1);
    const eye = threat.add(new Vector3(0, 2, 0));
    let pick: Vector3 | undefined;
    for (let i = 0; i < 8 && !pick; i++) {
      // Fan out behind it, away from the threat, 15 to 35 studs off.
      const a = (i - 3.5) * 0.35;
      const dir = new CFrame(Vector3.zero, back).mul(CFrame.Angles(0, a, 0)).LookVector;
      const at = me.add(dir.mul(15 + math.random() * 20));
      if (!this.safe(at.X, at.Z, 0.9)) continue;
      const spot = this.spot(at.X, at.Z);
      const hit = Workspace.Raycast(eye, spot.add(new Vector3(0, 0.5, 0)).sub(eye), this.params);
      if (hit && fighterFromPart(hit.Instance) === undefined && hit.Position.sub(spot).Magnitude > 4) pick = spot;
    }
    const [bx, bz] = this.world.plan()?.city ? nearestOpen(me.X + back.X * 20, me.Z + back.Z * 20) : [me.X + back.X * 30, me.Z + back.Z * 30];
    this.cover = pick ?? this.spot(bx, bz);
    this.hideUntil = now + 6 + math.random() * 3;
    this.setGoal(this.cover, 3);
    return true;
  }

  /** The middle of the nearest few teammates (within 200 studs), if any. */
  private packCentre(me: Vector3): Vector3 | undefined {
    const team = this.world.teamOf(this.ai);
    let sum = Vector3.zero;
    let n = 0;
    for (const f of this.world.others()) {
      if (f === this.ai || this.world.teamOf(f) !== team || !aliveOf(f)) continue;
      const r = rootOf(f);
      if (!r || r.Position.sub(me).Magnitude > 200) continue;
      sum = sum.add(r.Position);
      n++;
      if (n >= 5) break;
    }
    if (n === 0) return undefined;
    const c = sum.div(n);
    return this.safe(c.X, c.Z, 0.9) ? c : undefined;
  }

  private nearestEnemy(me: Vector3, reach: number): Vector3 | undefined {
    let best: Vector3 | undefined;
    let bestD = reach;
    for (const f of this.world.others()) {
      if (f === this.ai || !aliveOf(f) || !this.world.canHurt(this.ai, f)) continue;
      const r = rootOf(f);
      if (!r) continue;
      const d = r.Position.sub(me).Magnitude;
      if (d < bestD) {
        best = r.Position;
        bestD = d;
      }
    }
    return best;
  }

  private nearestLoot(me: Vector3, reach: number, want: (kind: string) => boolean): Vector3 | undefined {
    let best: Vector3 | undefined;
    let bestD = reach;
    for (const m of CollectionService.GetTagged('Loot')) {
      if (!m.IsA('Model') || !m.Parent) continue;
      const kind = m.GetAttribute('Kind');
      if (!typeIs(kind, 'string') || !want(kind)) continue;
      if (kind === 'drop' && m.GetAttribute('Landed') !== true) continue;
      const at = m.GetPivot().Position;
      const d = at.sub(me).Magnitude;
      if (d < bestD && this.safe(at.X, at.Z, 0.9)) {
        best = at;
        bestD = d;
      }
    }
    return best;
  }

  // ---- moving ----------------------------------------------------------------------------

  // ---- abilities -------------------------------------------------------------------------

  /** A dash or a rush under way: its velocity, held until it ends. */
  private burst?: { v: Vector3; until: number; ground: boolean };

  /** Use the hero's ability when the moment suits it, as often as the skill level would think of it. */
  private tryAbility(now: number, hitLately: boolean): void {
    const abilities = this.world.combat.abilities;
    if (math.random() >= this.skill().ability || !abilities.ready(this.ai)) return;
    const me = this.root.Position;
    const to = this.target && this.lastSeen && !this.healing ? flat(this.lastSeen.sub(me)) : undefined;
    const d = to ? to.Magnitude : math.huge;
    const seen = now - this.seenAt < 0.6;
    const hp = this.hum.Health / math.max(this.hum.MaxHealth, 1);
    const carry = this.ai.GetAttribute(CARRYING_ATTR) === true ? CARRY_SHARE : 1;
    const id = ABILITIES[animalOf(this.ai)].id;
    if (id === 'flapDash') {
      // Aside when shot at in a fight; onward with the egg.
      const onward = this.carrying && this.goal ? flat(this.goal.sub(me)) : undefined;
      const way = onward && onward.Magnitude > 30 ? onward.Unit : to && hitLately && d > 4 && d < 90 ? to.Unit.Cross(UP).mul(this.strafeSign) : undefined;
      if (!way || Workspace.Raycast(me, way.mul(16), this.params) || !abilities.use(this.ai, way)) return;
      const [x, y, z] = dashVelocity(way.X, 0, way.Z, this.grounded(), carry);
      this.burst = { v: new Vector3(x, y, z), until: now + ABILITIES.Chicken.seconds, ground: false };
    } else if (id === 'mudRush') {
      if (!to || !seen || d < 9 || d > 42 || !this.grounded() || math.abs(this.lastSeen!.Y - me.Y) > 6) return;
      if (!abilities.use(this.ai, to.Unit)) return;
      this.burst = { v: to.Unit.mul(RUSH_SPEED * carry), until: now + ABILITIES.Pig.seconds * carry * (this.world.badEgg() ? STREET_RUSH : 1), ground: true };
    } else if (id === 'barnDoor') {
      if (to && seen && hitLately && d > 14 && hp < 0.85) abilities.use(this.ai);
    } else if (id === 'vanish') {
      if (to && seen && d < 70 && (hitLately || hp < 0.6)) abilities.use(this.ai);
    } else if (id === 'sanctuary') {
      // With a fight on and someone feeling it: under herself, or a friend right by her.
      const pressed = hitLately || (this.mend !== undefined && this.mend.f !== this.ai && (rootOf(this.mend.f)?.Position.sub(me).Magnitude ?? 99) < 12);
      if (to && seen && d < 90 && pressed && me.Y - this.ground(me.X, me.Z) < 10) abilities.use(this.ai);
    } else if (to && seen && (this.world.combat.arsenal(this.ai)?.mag.get(this.weapon) ?? 9) <= 1) abilities.use(this.ai, undefined, this.weapon);
  }

  /** A roll to one side of whoever it is fighting, where there is room. */
  private rollAside(now: number): void {
    if (this.burst || !this.lastSeen || !this.grounded()) return;
    const me = this.root.Position;
    const to = flat(this.lastSeen.sub(me));
    if (to.Magnitude < 1) return;
    const way = to.Unit.Cross(UP).mul(this.strafeSign);
    const far = rollReach(this.ai.GetAttribute(CARRYING_ATTR) === true);
    if (!cityOpen(me.X + way.X * far, me.Z + way.Z * far, 1.5) || Workspace.Raycast(me, way.mul(far + 2), this.params)) return;
    if (startRoll(this.model)) this.burst = { v: way.mul(far / ROLL_SECONDS), until: now + ROLL_SECONDS, ground: true };
  }

  /** One frame of a dash or a rush. */
  private stepBurst(now: number): void {
    const b = this.burst;
    if (!b) return;
    this.setFree(true);
    this.freeFor = math.max(this.freeFor, 0.1);
    const v = this.root.AssemblyLinearVelocity;
    if (now < b.until) {
      // A rush follows the ground down; a dash goes where it points.
      this.root.AssemblyLinearVelocity = new Vector3(b.v.X, b.ground ? math.min(v.Y, 8) : b.v.Y, b.v.Z);
      return;
    }
    this.root.AssemblyLinearVelocity = new Vector3(dashEnd(b.v.X), v.Y, dashEnd(b.v.Z));
    this.burst = undefined;
  }

  private setFree(on: boolean): void {
    if (this.free === on) return;
    this.free = on;
    this.hum.PlatformStand = on;
    this.align.Responsiveness = on ? 40 : WALK_TURN;
    if (!on) this.hum.ChangeState(Enum.HumanoidStateType.GettingUp);
  }

  /** On the other side's Mud Rush mud, checked a few times a second. */
  private mudAt = 0;
  private inMud = false;
  private muddy(now: number): boolean {
    if (now >= this.mudAt) {
      this.mudAt = now + 0.2;
      this.inMud = inRushMud(this.root.Position, this.ai.UserId, this.ai.GetAttribute('Team'));
    }
    return this.inMud;
  }

  private grounded(): boolean {
    if (!this.free && this.hum.FloorMaterial !== Enum.Material.Air) return true;
    return Workspace.Raycast(this.root.Position, new Vector3(0, -3.6, 0), this.params) !== undefined;
  }

  private requestPath(goal: Vector3, now: number): void {
    if (this.pathPending || pathsRunning >= MAX_PATHS) return;
    this.pathPending = true;
    this.pathFor = goal;
    this.pathAt = now;
    pathsRunning++;
    const from = this.root.Position;
    task.spawn(() => {
      const path = PathfindingService.CreatePath({
        AgentRadius: 2.5,
        AgentHeight: 6,
        AgentCanJump: true,
        AgentCanClimb: false,
        WaypointSpacing: 9,
        Costs: { Water: 6 },
      });
      const [ok] = pcall(() => path.ComputeAsync(from, goal));
      pathsRunning--;
      this.pathPending = false;
      if (!ok || path.Status !== Enum.PathStatus.Success) {
        this.path = [];
        this.jumps = [];
        return;
      }
      const points: Vector3[] = [];
      const jumps: boolean[] = [];
      for (const w of path.GetWaypoints()) {
        points.push(w.Position);
        jumps.push(w.Action === Enum.PathWaypointAction.Jump);
      }
      this.path = points;
      this.jumps = jumps;
      this.pathIndex = math.min(1, points.size() - 1);
    });
  }

  /** Which way to walk to reach the goal: along the path if there is one, else straight. */
  private heading(now: number): Vector3 | undefined {
    const goal = this.goal;
    if (!goal) return undefined;
    const me = this.root.Position;
    const toGoal = flat(goal.sub(me));
    if (toGoal.Magnitude <= this.arrive) return undefined;
    if (this.detour && now < this.detourUntil) {
      const d = flat(this.detour.sub(me));
      if (d.Magnitude > 3) return d.Unit;
    }
    // Paths for longer trips; recomputed when the goal moves or the path goes stale.
    // (In the city there is a corner between most places, so short trips get one too.)
    const city = this.world.plan()?.city !== undefined;
    if (toGoal.Magnitude > (city ? 9 : 30)) {
      const stale = !this.pathFor || this.pathFor.sub(goal).Magnitude > (city ? 6 : 25) || now - this.pathAt > 8;
      if (stale) this.requestPath(goal, now);
    } else if (this.path.size() > 0) {
      this.path = [];
    }
    while (this.pathIndex < this.path.size()) {
      const w = this.path[this.pathIndex];
      if (flat(w.sub(me)).Magnitude > 4) break;
      if (this.jumps[this.pathIndex]) this.hum.Jump = true;
      this.pathIndex++;
    }
    if (this.pathIndex < this.path.size()) {
      const w = this.path[this.pathIndex];
      if (this.jumps[this.pathIndex] && flat(w.sub(me)).Magnitude < 7) this.hum.Jump = true;
      // A long way off the path (knocked about): go straight and let it be recomputed.
      const off = flat(w.sub(me));
      if (off.Magnitude < 60) return off.Magnitude > 0.1 ? off.Unit : undefined;
    }
    return toGoal.Unit;
  }

  private move(dt: number, now: number, live: boolean): void {
    const me = this.root.Position;
    const v = this.root.AssemblyLinearVelocity;
    const sk = this.skill();
    let dir = live && !this.still ? this.heading(now) : undefined;
    const fighting = !this.still && this.target !== undefined && now - this.seenAt < 0.6 && this.lastSeen !== undefined;

    if (fighting && this.lastSeen && !this.healing) {
      const to = flat(this.lastSeen.sub(me));
      const d = to.Magnitude;
      const radial = d > 0.1 ? to.Unit : Vector3.zero;
      const side = radial.Cross(UP);
      // Change sides now and then, not every moment, so a player can track them.
      if (now > this.strafeUntil) {
        this.strafeSign = math.random() < 0.5 ? -1 : 1;
        this.strafeUntil = now + 1 + math.random() * 1.4;
      }
      const [lo, hi] = BAND[this.weapon];
      const ideal = math.clamp((lo + hi) / 2, lo + 6, math.min(hi * 0.7, 90)) * this.temper.range;
      const hp = this.hum.Health / math.max(this.hum.MaxHealth, 1);
      let push = d > ideal * 1.35 ? 1 : d < ideal * 0.6 ? -0.8 : 0;
      // Back off when nearly out (how soon depends on its character).
      if (hp < this.temper.flee && this.world.mode().objective !== 'hill') push = -1;
      const fight = radial.mul(push).add(side.mul(this.strafeSign * sk.strafe));
      const hiding = this.cover !== undefined && now < this.hideUntil;
      if (dir && (this.urgent || hiding)) dir = dir.add(side.mul(this.strafeSign * sk.strafe * 0.4));
      else if (dir && push >= 0) dir = fight.add(dir.mul(0.35));
      else dir = fight;
    } else if (!dir && this.goal && this.world.mode().objective === 'hill' && live) {
      // On the haystack: keep shuffling so it's harder to pick off.
      if (now > this.strafeUntil) {
        this.strafeSign = -this.strafeSign;
        this.strafeUntil = now + 0.6 + math.random();
      }
      dir = flat(this.goal.sub(me)).add(this.root.CFrame.RightVector.mul(this.strafeSign * 2));
      dir = dir.Magnitude > 0.1 ? dir.Unit.mul(0.5) : undefined;
    }
    // Personal space: ease away from animals too close, moving or standing (playtest #80). Not
    // while carrying the egg or pushing onto the haystack, where being in the spot matters most.
    if (live && !this.carrying && !this.still && this.world.mode().objective !== 'hill') {
      const push = this.spacing(me, now);
      if (push.Magnitude > 0.05) dir = (dir ?? Vector3.zero).add(push.mul(1.2));
    }
    if (dir && dir.Magnitude > 1) dir = dir.Unit;

    // Stuck against something: hop, then jet, then step around it.
    if (dir && dir.Magnitude > 0.2) {
      if (now - this.checkAt > 1) {
        const moved = flat(me.sub(this.checkPos)).Magnitude;
        this.stuck = moved < 2.5 ? this.stuck + 1 : 0;
        // Pinned for 10 seconds despite every trick: say where, so the spot on the map can be
        // fixed (launch phase 5, item 72). Once per pinning.
        this.stuckFor = moved < 2.5 ? this.stuckFor + 1 : 0;
        if (this.stuckFor === 10) {
          const plan = this.world.plan();
          warn(`[ai-stuck] ${this.ai.DisplayName} stuck 10s at ${math.floor(me.X)}, ${math.floor(me.Y)}, ${math.floor(me.Z)} on ${plan?.name ?? '?'} (seed ${plan?.seed ?? '?'}), heading for ${this.goal ? `${math.floor(this.goal.X)}, ${math.floor(this.goal.Z)}` : '-'}`);
        }
        // Still pinned after 14 seconds (in QA: inside a barn's loft, wedged by a coop): step out
        // to open ground close by, the last resort, so it never stands there for the match.
        if (this.stuckFor === UNSTICK_SECONDS) this.stepOut(me);
        this.checkAt = now;
        this.checkPos = me;
        if (this.stuck === 1) this.hum.Jump = true;
        else if (this.stuck === 2 || this.stuck === 4) this.jetHold = 0.9;
        else if (this.stuck === 3 || this.stuck >= 5) {
          const side = dir.Cross(UP).mul(math.random() < 0.5 ? -1 : 1);
          this.detour = me.add(side.mul(14)).add(dir.mul(-4));
          this.detourUntil = now + 1.6;
          this.pathFor = undefined; // fresh path afterwards
          if (this.stuck >= 6) {
            // Still pinned after every trick: give up on this spot and pick a new one
            // (QA, Dec 2026: two egg guards stood against their own barn for minutes).
            this.stuck = 0;
            this.wander = undefined;
          }
        }
      }
      // Something knee-high just ahead: hop it. Taller: jet over.
      const ahead = dir.Unit.mul(4.5);
      const knee = Workspace.Raycast(me.sub(new Vector3(0, 1.6, 0)), ahead, this.params);
      if (knee && knee.Normal.Y < 0.6) {
        const chest = Workspace.Raycast(me.add(new Vector3(0, 2.5, 0)), ahead, this.params);
        if (!chest) this.hum.Jump = true;
        else if (chest.Normal.Y < 0.6 && fighterFromPart(chest.Instance) === undefined) this.jetHold = math.max(this.jetHold, 0.5);
      }
    } else {
      this.checkAt = now;
      this.checkPos = me;
      this.stuck = 0;
      this.stuckFor = 0;
    }

    // Jetpack: held hops, up to a goal well above us, and a cushion when dropping from the plane.
    const foot = this.world.badEgg() !== undefined;
    const grounded = this.grounded();
    this.jetHold = math.max(0, this.jetHold - dt);
    let wantJet = this.jetHold > 0;
    if (this.goal && live) {
      const rise = this.goal.Y - me.Y;
      if (rise > 10 && flat(this.goal.sub(me)).Magnitude < 50) wantJet = true;
      // Carrying the egg: jet for home in long hops whenever the tank allows (launch phase 5,
      // item 63), walking the last stretch into the barn.
      if (this.carrying && flat(this.goal.sub(me)).Magnitude > 45 && !this.heat.overheated && (this.thrusting ? this.energy > this.def.jetEnergy * 0.15 : this.energy > this.def.jetEnergy * 0.6))
        wantJet = true;
    }
    if (!grounded && v.Y < -70) {
      const below = Workspace.Raycast(me, new Vector3(0, -(math.abs(v.Y) * 0.45 + 10), 0), this.params);
      if (below) wantJet = true;
    }
    // (No jetpacks in the city.)
    if (foot) wantJet = false;
    const jet = updateJet(this.energy, wantJet, grounded, this.thrusting, this.def, dt, this.heat);
    this.energy = jet.energy;
    this.thrusting = jet.thrusting && (!grounded || this.free || this.hum.GetState() === Enum.HumanoidStateType.Jumping);
    if (jet.thrusting && grounded && !this.free) this.hum.ChangeState(Enum.HumanoidStateType.Jumping);
    this.spool = spoolJet(this.spool, this.thrusting, dt);

    const flatSpeed = flat(v).Magnitude;
    this.freeFor = math.max(0, this.freeFor - dt);
    const wantFree = this.thrusting || this.freeFor > 0 || (!grounded && flatSpeed > this.def.walkSpeed * 1.6);
    if (wantFree) this.setFree(true);
    else if (grounded && this.free) this.setFree(false);

    // Face the aim while fighting, else where it's going.
    const lookDir = fighting ? flat(this.aim) : dir ? flat(dir) : this.watch && !this.still ? flat(this.watch.sub(me)) : flat(this.root.CFrame.LookVector);
    const yaw = lookDir.Magnitude > 0.05 ? math.atan2(-lookDir.X, -lookDir.Z) : undefined;
    const input = dir ?? Vector3.zero;
    if (this.free) {
      if (yaw !== undefined) this.align.CFrame = CFrame.Angles(0, yaw, 0);
      const a = extraAccel({ x: v.X, y: v.Y, z: v.Z }, { x: input.X, z: input.Z }, this.thrusting ? this.spool : 0, true, this.def);
      this.root.AssemblyLinearVelocity = v.add(new Vector3(a.x, a.y, a.z).mul(dt));
    } else {
      this.hum.Move(input, false);
      if (yaw !== undefined) {
        // Turned by the physics (the AlignOrientation), never by setting its CFrame: a CFrame
        // set every frame reaches players as jumps, so the animal stuttered along at half the
        // frame rate on their screens.
        this.align.CFrame = CFrame.Angles(0, yaw, 0);
      }
    }
    // Like a player, an animal slows down to aim while it fights (harder on Hard).
    const aiming = fighting && !this.healing && !this.urgent ? this.skill().aimSlow : 1;
    const carrier = this.ai.GetAttribute(CARRYING_ATTR) === true && !foot ? CARRIER_SPEED : 1;
    this.hum.WalkSpeed = this.def.walkSpeed * aiming * carrier * (this.hum.FloorMaterial === Enum.Material.Mud || this.muddy(now) ? 0.6 : 1) * (this.world.combat.doors.holding(this.ai) ? DOOR_WALK : 1);
    const move = this.thrusting ? 1 : this.burst?.ground ? 2 : grounded ? 0 : 3;
    if (this.model.GetAttribute('Move') !== move) this.model.SetAttribute('Move', move);
  }

  // ---- aiming and shooting ---------------------------------------------------------------

  private shoot(dt: number, now: number): void {
    if (this.tend(dt, now)) return;
    const sk = this.skill();
    const target = this.target;
    const r = rootOf(target);
    const seen = target !== undefined && r !== undefined && now - this.seenAt < 0.35;
    const origin = this.eye().add(flat(this.aim).mul(1.2));
    let want: Vector3;
    let def = WEAPONS[this.weapon];
    let outOfReach = false;
    if (seen && r) {
      const at = r.Position.add(new Vector3(0, 0.4, 0));
      const vel = r.AssemblyLinearVelocity;
      const speed = def.mode === 'projectile' && def.homing === undefined ? def.projectileSpeed : 0;
      const lead = leadPoint(
        { x: origin.X, y: origin.Y, z: origin.Z },
        { x: at.X, y: at.Y, z: at.Z },
        { x: vel.X, y: vel.Y * 0.5, z: vel.Z },
        speed,
        sk.lead * math.min(this.k(), 1),
      );
      const aimAt = new Vector3(lead.x, lead.y, lead.z);
      const g = def.mode === 'projectile' ? GRAVITY * def.gravityScale : 0;
      const arc = arcDirection({ x: origin.X, y: origin.Y, z: origin.Z }, lead, def.projectileSpeed || 1, g);
      want = arc ? new Vector3(arc.x, arc.y, arc.z) : aimAt.sub(origin).Unit;
      outOfReach = g > 0 && arc === undefined;
      // Wobble: a fresh offset every so often, bigger against fast movers and while moving.
      if (now > this.errAt) {
        this.errAt = now + 0.25 + math.random() * 0.35;
        const moving = math.clamp(flat(vel).Magnitude / 40, 0, 1.5) + math.clamp(flat(this.root.AssemblyLinearVelocity).Magnitude / 60, 0, 0.6);
        // Each weapon has its own steadiness (combat audit 11.01): a railgun pea is one shot, so
        // bots hold it less well than a sprayer.
        const spread = math.rad(sk.aimError / this.k()) * (1 + moving) * (AIM_BY_WEAPON[this.weapon] ?? 1);
        this.errYaw = (math.random() + math.random() - 1) * spread;
        this.errPitch = (math.random() + math.random() - 1) * spread * 0.6;
        // Easy bots miss in a way you can read (11.07): lobbed shots fall short rather than anywhere.
        if (this.world.skill() === 'easy' && def.mode === 'projectile') this.errPitch = -math.abs(this.errPitch) * 1.3;
      }
      // Being shot throws the aim off for a moment, as it would a player (11.08).
      const struck = this.ai.GetAttribute('LastAttackedAt');
      if (typeIs(struck, 'number') && struck > this.flinchedAt && now - struck < 0.3) {
        this.flinchedAt = struck;
        this.errYaw += (math.random() - 0.5) * math.rad(10) / this.k();
        this.errPitch += (math.random() - 0.5) * math.rad(6) / this.k();
        this.errAt = now + 0.35;
      }
      if (!this.healing) want = CFrame.lookAt(Vector3.zero, want).mul(CFrame.Angles(this.errPitch, this.errYaw, 0)).LookVector;
    } else {
      const ahead = flat(this.root.CFrame.LookVector);
      want = ahead.Magnitude > 0.1 ? ahead.Unit : this.aim;
      // Nobody in sight: top up a half-empty magazine now rather than mid-duel (combat audit 11.03).
      if (!target || now - this.seenAt > 1.5) {
        const a = this.world.combat.arsenal(this.ai, this.weapon);
        if (a && a.reloading === undefined && (a.mag.get(this.weapon) ?? 0) < WEAPONS[this.weapon].magazine * 0.5) this.world.combat.reload(this.ai, this.weapon);
      }
    }
    // Swing the aim toward where it wants to point, not instantly.
    const k = 1 - math.exp(-sk.track * this.k() * dt);
    const turned = this.aim.Lerp(want, k);
    this.aim = turned.Magnitude > 0.01 ? turned.Unit : want;
    const pitch = math.asin(math.clamp(this.aim.Y, -1, 1));
    // Sent to every player for each AI animal: only a real change, at most 5 times a second
    // (launch phase 6, item 113: 63 animals sending tiny tilts added up in Barnyard War).
    const last = this.model.GetAttribute('AimPitch');
    if (now >= this.pitchAt && (!typeIs(last, 'number') || math.abs(last - pitch) > 0.06)) {
      this.pitchAt = now + 0.2;
      this.model.SetAttribute('AimPitch', math.floor(pitch * 50) / 50);
    }

    if (!seen || !r || outOfReach) return;
    // Behind its own door, unless they are right on top of it: shooting would put the door away.
    if (this.world.combat.doors.holding(this.ai) && r.Position.sub(origin).Magnitude > 12) return;
    // A one-shot railgun takes a moment longer to line up (11.01).
    if (now - this.targetSince < (sk.reaction + (this.weapon === 'PeaRailgun' ? 0.45 : 0)) / this.k()) return;
    if (now < this.pauseUntil) return;
    // Right on top of them: a bonk now and then, as a person would, and the only answer up close
    // for an animal holding something that would blow it up too.
    if (now >= this.bonkAt && r.Position.sub(origin).Magnitude < 7) {
      this.bonkAt = now + 1.2 + math.random() * 2;
      this.world.combat.melee(this.ai, r.Position.sub(this.root.Position).Unit);
      return;
    }
    const arsenal = this.world.combat.arsenal(this.ai, this.weapon);
    if (!arsenal || !arsenal.ready || arsenal.reloading === this.weapon) return;
    if ((arsenal.mag.get(this.weapon) ?? 0) <= 0) {
      this.world.combat.reload(this.ai, this.weapon);
      return;
    }
    def = WEAPONS[this.weapon];
    const d = r.Position.sub(origin).Magnitude;
    const [, hi] = BAND[this.weapon];
    if (d > hi * 1.4) return;
    // Like a person: no long-range sniping on lower levels (the rail gun excepted), and while
    // still dropping from the crop-duster, eyes on the landing, not on fighting.
    if (d > sk.reach * this.k() && this.weapon !== 'PeaRailgun') return;
    if (this.root.AssemblyLinearVelocity.Y < -40 && !this.grounded()) return;
    // Battle royale builds up (see buildUp): early on, only fight back or up close.
    const attacked = this.ai.GetAttribute('LastAttacker') === target!.UserId;
    const ramp = this.buildUp(now);
    // Fighting back reaches twice as far, but not across the farm (a shot from afar would set
    // off a chain of fights).
    const engage = LOOT_CLOSE + (hi * 1.4 - LOOT_CLOSE) * ramp;
    if (ramp < 1 && d > engage * (attacked ? 2 : 1)) return;
    // Running from the twister early on: eyes on the circle, not on picking fights.
    if (ramp < 0.6 && this.urgent && !attacked && this.world.mode().objective === 'survival') return;
    // Homing turnips find their own way: only worth it when close enough to see where they land.
    if (this.weapon === 'TurnipSeeker' && d > sk.reach * 0.8 && !attacked) return;
    if (def.splashRadius > 0 && d < def.splashRadius * 0.7) return; // would catch itself
    // Only once the aim is near enough on.
    if (math.acos(math.clamp(this.aim.Dot(want), -1, 1)) > math.rad(def.mode === 'beam' ? 12 : 6)) return;
    if (this.burstUntil === 0) this.burstUntil = now + 0.5 + math.random() * 0.9;
    if (now > this.burstUntil) {
      this.burstUntil = 0;
      this.pauseUntil = now + 0.25 + math.random() * 0.5 * (sk.pause * 3) + (1 - ramp) * BUILD_UP_PAUSE;
      return;
    }
    this.world.combat.fire(this.ai, this.weapon, origin, this.aim);
    if (math.random() < sk.pause * (def.fireInterval > 0.3 ? 1 : 0.15)) this.pauseUntil = now + 0.25 + math.random() * 0.5;
  }

  destroy(): void {
    this.align.Destroy();
  }
}
