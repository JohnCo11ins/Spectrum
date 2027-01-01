import { KICK_PATTERN } from 'shared/recoil';
import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { GRAVITY } from 'shared/movement';
import { rotterSpots } from './modes/rotters';
import { SEED_MAX, bounceOff, bouncesFrom, characterOf, flyStep, shotDice, spreadDir, traceLine, wireFor, type Flight } from 'shared/ballistics';
import { moveStatus } from './controller';
import { nextShotAt } from 'shared/firing';
import { remote } from 'shared/net';
import { sideColor } from './ui/style';
import { DEFAULT_LOADOUT, MELEE, WEAPONS, isWeaponId, spreadFor, type WeaponDef, type WeaponId } from 'shared/weapons';
import { aimZoom, scopeStatus } from './scopeState';
import { blast, bounced, flareLight, lightThread, placeShot, releaseShot, shotHit, shotPart, shotPose, shotTick, tintShot, tracer, wakeShot } from './arsenalfx';
import { hitFx, lockMarker } from './weaponhits';
import { pickerStatus } from './pickerStage';
import { emptyPuff, muzzleFlash, muzzlePoint, spinGlow, warnLanding } from './weaponfx';
import { startle } from './worldfx';
import { impulses, shake } from './camshake';
import { cursorStatus, inputGate, inputKind, isAction, onAction } from './binds';
import { playerSettings } from './settings';
import { boardStatus } from './ui/menus';
import { SHAKE } from 'shared/camerafeel';
import { Loop, carry, play, sustain, type CueName } from './sound';
import { everyone, playerById, playerFromCharacter } from 'shared/roster';
import { QUICK_SHARE } from 'shared/abilities';
import { hiddenFromMe, isVanished, openDoors } from './vanish';
import { track } from './fxstats';
import { lastRounds } from 'shared/arsenal';
import { passesBy } from 'shared/mix';
import { flareStop, type FlareMark } from 'shared/charge';
import { throwFlare } from './flares';
import { healOf } from 'shared/kits';
import { sideOfId } from './whose';
import { stirFight } from './sound';
import { reloadOver, reloadStarted } from './reloadsounds';

/** Each weapon's shot, and the burst of the ones that explode. */
const FIRE: Record<WeaponId, CueName> = {
  EggLauncher: 'fireEgg',
  CornPopper: 'fireCorn',
  Thresher: 'fireThresher',
  PeaRailgun: 'fireRail',
  TurnipSeeker: 'fireTurnip',
  PumpkinLobber: 'fireLob',
  BigThump: 'fireThump',
  ChiliSizzler: 'fireChili',
  SunflowerPip: 'firePip',
  BeeZapper: 'fireZap',
  PatchCan: 'firePatch',
  Haybaler: 'fireHay',
  StarCrossbow: 'fireStar',
  DawnFlare: 'castLight',
};
const BURST: Partial<Record<WeaponId, CueName>> = {
  EggLauncher: 'splatEgg',
  TurnipSeeker: 'boomTurnip',
  PumpkinLobber: 'boomPumpkin',
  BigThump: 'boomBig',
};

/** A weapon's handling sounds' pitch from its size: the Thresher low, the Pip high (combat audit 7.14, 7.15). */
function handPitch(def: WeaponDef): number {
  return math.clamp(1.25 - def.kick * 0.18, 0.7, 1.3);
}

/** A shot going off: at the barrel, or the animal if there's no gun to see. */
function fireSound(shooter: Player | undefined, id: WeaponId, origin?: Vector3): void {
  const at = muzzlePoint(shooter, id) ?? (shooter?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined)?.Position ?? origin;
  if (!at) return;
  const side = shooter ? sideOfId(shooter.UserId, shooter.GetAttribute('Team')) : undefined;
  const body = shooter?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  // The Thresher fires 14 times a second: one running burst for as long as it goes on, not 14 shots.
  if (id === 'Thresher' && shooter && body) sustain(shooter, 'burstThresher', 'tailThresher', WEAPONS.Thresher.fireInterval * 2 + 0.06, { at: body, side });
  else play(FIRE[id], { at, side });
}

/** An enemy's shot went from `a` to `b`: if that took it close past your ear, it whizzes there (AAA audit 11.19). */
function whizBy(a: Vector3, b: Vector3, shooterId: number): boolean {
  const ear = Workspace.CurrentCamera?.CFrame.Position;
  if (!ear || !hostile(shooterId) || player.GetAttribute('InLobby') === true) return false;
  const at = passesBy(a, b, ear);
  if (!at) return false;
  play('whiz', { at, side: 'foe' });
  stirFight(0.1);
  return true;
}

/** The air a shot pushes through as it flies, carried on the shot itself. */
const whoosh = new Map<BasePart, Sound>();
/** How near a shot in the air starts to be heard: just inside the quietest one's range. */
const IN_EARSHOT = 68;
function flying(part: BasePart, def: WeaponDef): void {
  // You can tell what's coming: a rocket burns, a lobbed shot tumbles, a small one hisses.
  const s = def.homing !== undefined ? carry('flightRocket', part, 1.4)
    : def.splashRadius > 0 ? carry('flightLob', part, def.splashRadius > 14 ? 0.75 : 1.1)
    : carry('flight', part, 1.5);
  if (s) whoosh.set(part, s);
}
function landed(part: BasePart): void {
  whoosh.get(part)?.Destroy();
  whoosh.delete(part);
}

/** A pellet, seed or rail striking the ground. */
function impactAt(at: Vector3, material?: Enum.Material, vol = 1): void {
  play(material !== undefined ? (SURFACE.get(material) ?? 'impact') : 'impact', { at, vol });
}

/** Which impact each surface makes (combat audit 7.06); anything else is earth. */
const SURFACE = new Map<Enum.Material, CueName>([
  [Enum.Material.Water, 'impactWater'],
  [Enum.Material.Wood, 'impactWood'],
  [Enum.Material.WoodPlanks, 'impactWood'],
  [Enum.Material.Slate, 'impactStone'],
  [Enum.Material.Rock, 'impactStone'],
  [Enum.Material.Cobblestone, 'impactStone'],
  [Enum.Material.Brick, 'impactStone'],
  [Enum.Material.Concrete, 'impactStone'],
  [Enum.Material.Basalt, 'impactStone'],
  [Enum.Material.Metal, 'impactMetal'],
  [Enum.Material.CorrodedMetal, 'impactMetal'],
  [Enum.Material.DiamondPlate, 'impactMetal'],
  [Enum.Material.Foil, 'impactMetal'],
  [Enum.Material.Fabric, 'impactHay'],
  [Enum.Material.LeafyGrass, 'impactHay'],
  [Enum.Material.Glass, 'impactGlass'],
]);

/**
 * Firing and weapon effects on the client. The shot is drawn the moment you click and the
 * request goes to the server, which decides what it hits; other players' shots arrive by
 * broadcast. Homing rockets are the exception: only the server knows what they locked onto, so
 * even the shooter draws theirs from the broadcast.
 *
 * Controls: left mouse fire (hold for automatic weapons), 1/2 or wheel to switch, R reload.
 * Gamepad: R2 fire, Y switch, X reload.
 */
export interface WeaponStatus {
  current: WeaponId;
  /** The two weapons carried (the server's Armed attribute). */
  slots: WeaponId[];
  ammo: Map<WeaponId, number>;
  reloading: Map<WeaponId, boolean>;
  /** When each reload began, for the ring round the crosshair and the bar in the corner (AAA audit 4.2). */
  reloadAt: Map<WeaponId, number>;
  /** When the weapon in hand last changed (4.3). */
  swapAt: number;
  /** How far a spin-up weapon has spun, 0 to 1. */
  spin: number;
  /** When the inspect key was pressed (AAA audit 6.14), or undefined when the weapon isn't being looked over. */
  inspectAt?: number;
  /** Seconds left on the hitmarker, and the last damage dealt. */
  hitmarker: number;
  lastDamage: number;
  /** Seconds left on the hurt flash. */
  hurt: number;
  /** Called on each of our own shots (the crosshair kicks). */
  onFire?: (id: WeaponId) => void;
  /** Called on each of our own shots for the weapon's kick, at once rather than on the server's echo. */
  onKick?: (id: WeaponId) => void;
  /** Called as we draw the flare pistol to heal. */
  onHeal?: (id: WeaponId) => void;
  /** Our own screen saw a shot land on an enemy; the server hasn't said yet (AAA audit 2.4). */
  onSeen?: () => void;
  /** What the player has asked of their weapons, counting up, for the coach's steps (12.15). */
  fires: number;
  reloads: number;
  /** Presses of the heal button, for the coach. */
  heals: number;
  swaps: number;
  /** In the practice yard (client/yard.ts): where each of our shots lands, and on what. */
  onLand?: (at: Vector3, def: WeaponDef, struck?: Instance) => void;
  /** Called as we bonk. */
  onMelee?: () => void;
}

export const weaponStatus: WeaponStatus = {
  current: DEFAULT_LOADOUT[0],
  slots: [...DEFAULT_LOADOUT],
  ammo: new Map(DEFAULT_LOADOUT.map((id) => [id, WEAPONS[id].magazine] as [WeaponId, number])),
  reloading: new Map(),
  reloadAt: new Map(),
  swapAt: -10,
  spin: 0,
  hitmarker: 0,
  lastDamage: 0,
  hurt: 0,
  fires: 0,
  reloads: 0,
  heals: 0,
  swaps: 0,
};

const player = Players.LocalPlayer;
const fireRemote = remote('Fire');
const reloadRemote = remote('Reload');
const meleeRemote = remote('Melee');

/**
 * A shot as this screen drew it, for the replays (client/replay.ts, AAA audit 8.8): one in flight, a
 * line of fire, or a burst.
 */
export type ShotNote =
  | { kind: 'launch'; id: WeaponId; shooter: number; origin: Vector3; dir: Vector3; target?: number }
  | { kind: 'trace'; id: WeaponId; shooter: number; origin: Vector3; stops: Vector3[] }
  | { kind: 'burst'; id: WeaponId; shooter: number; at: Vector3 };
/** `note` hears of every shot; while `quiet`, the match's own shots are noted but not drawn. */
export const shotTap: { note?: (s: ShotNote) => void; quiet: boolean } = { quiet: false };

interface Visual extends Flight {
  part: BasePart;
  def: WeaponDef;
  ignore?: Instance;
  target?: Player;
  /** Drawn from the barrel: the gap to the true path, closed over the first moments of flight. */
  offset: Vector3;
  spin: number;
  /** Its trail is switched on after it is first placed (pooled shots). */
  awake?: boolean;
  /** Who fired it (UserId or AI id), and from where, to match it with its burst. */
  shooterId: number;
  from: Vector3;
  /** Its collision filter, built once rather than every frame (weapon effects plan 1.06). */
  params: RaycastParams;
  /** It has gone past your ear already. */
  whizzed?: boolean;
  /** Its whoosh has been started. */
  sounding?: boolean;
  /** Takes away its landing warning, if it has one (plan 2.13). */
  unwarn?: () => void;
  /** Takes away its lock-on marker, if it has one (plan 3.17). */
  unlock?: () => void;
}

/**
 * The team colour of `id`'s shots if they are an enemy in a team mode, for the thin edge on their
 * trails and tracers (plan 2.14); nothing for our own team, in free-for-all, or for ourselves.
 */
function enemyColor(id: number): Color3 | undefined {
  if (id === player.UserId) return undefined;
  const mine = player.GetAttribute('Team');
  const theirs = playerById(id)?.GetAttribute('Team');
  if (!typeIs(mine, 'number') || !typeIs(theirs, 'number') || mine < 0 || theirs < 0 || mine === theirs) return undefined;
  return sideColor(false);
}

/** Whether `id` is someone who can hurt us: anyone but ourselves and our team. */
export function hostile(id: number): boolean {
  if (id === player.UserId) return false;
  const mine = player.GetAttribute('Team');
  return !(typeIs(mine, 'number') && mine >= 0 && playerById(id)?.GetAttribute('Team') === mine);
}

/**
 * For a big lobbed shot from someone who can hurt us (pumpkins, milk churns): fly a copy of it
 * ahead to where it will burst, and if we are standing inside the blast, ring the spot (plan 2.13).
 */
function warnIfComing(v: Visual): void {
  // Pumpkins too, not only churns (combat audit 8.15); eggs stay a read of the arc.
  if (v.def.splashRadius < 10 || !hostile(v.shooterId)) return;
  const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  if (!root || root.Position.sub(v.pos).Magnitude > 300) return;
  const f: Flight = { pos: v.pos, vel: v.vel, t: v.t };
  let land: RaycastResult | undefined;
  while (f.t < v.def.lifetime) {
    const hit = flyStep(f, v.def, 1 / 20, v.params);
    if (!hit) continue;
    if (bouncesFrom(f, hit, v.def)) bounceOff(f, hit, v.def);
    else {
      land = hit;
      break;
    }
  }
  const burst = land ? land.Position : f.pos;
  if (root.Position.sub(burst).Magnitude > v.def.splashRadius * 1.1) return;
  // The ground under a burst in the air.
  const ground = land ?? Workspace.Raycast(burst.add(new Vector3(0, 1, 0)), new Vector3(0, -40, 0), v.params);
  if (ground) v.unwarn = warnLanding(ground, v.def.splashRadius, f.t - v.t);
}

/** A collision filter for one of `def`'s shots: skips the shooter's own body, the camera, and any fence it goes through. */
function flightParams(def: WeaponDef, ignore?: Instance): RaycastParams {
  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Exclude;
  const cam = Workspace.CurrentCamera;
  const skip: Instance[] = [];
  if (ignore) skip.push(ignore);
  if (cam) skip.push(cam);
  for (const d of openDoors(ignore)) skip.push(d);
  for (const w of wireFor(def)) skip.push(w);
  params.FilterDescendantsInstances = skip;
  return params;
}

/** Seconds a weapon is turned over for a look. */
export const INSPECT_SECONDS = 2;
/** Anything else you do ends the look. */
export function stopInspect(): void {
  weaponStatus.inspectAt = undefined;
}

const visuals: Visual[] = [];

/** Where the nearest homing shot chasing us is, if there is one (6.18). */
export function chasingUs(): Vector3 | undefined {
  const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  let best: Vector3 | undefined;
  let bestD = math.huge;
  if (root)
    for (const v of visuals) {
      if (v.target !== player) continue;
      const d = v.pos.sub(root.Position).Magnitude;
      if (d < bestD) {
        best = v.pos;
        bestD = d;
      }
    }
  return best;
}
let nextFire = 0;
let lastHurtShake = -math.huge;
/** Shots into the current spray, for the sideways pattern. */
let sprayShot = 0;

/** When the held weapon can fire again: the crosshair pulses for the slow pistols (combat audit 4.09). */
export function fireReadyAt(): number {
  return nextFire;
}
/** Quick Draw: until when the next shot halves the wait after it. */
let quickUntil = 0;
/** Flint's Quick Draw on this screen, the moment it's pressed: `id` full, any reload over. The server does the same. */
export function quickDraw(id: WeaponId, seconds: number): void {
  weaponStatus.reloading.set(id, false);
  weaponStatus.ammo.set(id, WEAPONS[id].magazine);
  quickUntil = os.clock() + seconds;
}
let triggerHeld = false;

/** For the touch fire button: hold the trigger down or let go. */
export function setTrigger(on: boolean, pressed = true): void {
  triggerHeld = on;
  if (!on) return;
  if (pressed) press();
  else tryFire();
}

/** A click a touch too early still counts: it is kept this long and fires when the weapon is ready (AAA audit 2.6). */
const REMEMBER = 0.15;
let clickUntil = 0;
function press(): void {
  clickUntil = tryFire(true) ? 0 : os.clock() + REMEMBER;
}

/** Held fire on single-shot weapons (2.7): a little slower than a good clicker. */
const HELD_PACE = 0.15;
function keepsFiring(def: WeaponDef): boolean {
  if (def.auto || def.spinUp !== undefined) return true;
  const want = playerSettings().holdFire;
  if (want === 'off' || (want === 'auto' && inputKind() !== 'touch')) return false;
  return os.clock() >= nextFire + def.fireInterval * HELD_PACE;
}

let askedReload = 0;
function askReload(id: WeaponId): void {
  if (os.clock() - askedReload < 0.3) return;
  askedReload = os.clock();
  reloadRemote.FireServer(id);
}

/** Our shot went into `model` on this screen: a faint marker now, if it's a living enemy. */
function sawHit(model: Model, def: WeaponDef): void {
  if (def.directDamage <= 0) return;
  const who = playerFromCharacter(model);
  const hum = model.FindFirstChildOfClass('Humanoid');
  if (who && hum && hum.Health > 0 && !hiddenFromMe(model) && hostile(who.UserId)) weaponStatus.onSeen?.();
}

/** A quick bonk with whatever is in hand (2.16): the server finds who it lands on. */
let nextMelee = 0;
function melee(): void {
  const cam = Workspace.CurrentCamera;
  const hum = player.Character?.FindFirstChildOfClass('Humanoid');
  const now = os.clock();
  if (!cam || !hum || hum.Health <= 0 || now < nextMelee || pickerStatus.open || cursorStatus.free) return;
  stopInspect();
  nextMelee = now + MELEE.fireInterval;
  // The weapon is busy being swung.
  nextFire = math.max(nextFire, now + 0.35);
  meleeRemote.FireServer(cam.CFrame.LookVector);
  play('bonkSwing');
  weaponStatus.onMelee?.();
}

/**
 * Others' shots reach us a moment after the server fired them, so they would fly behind where
 * the server has them and burst before they are drawn landing. They start `ahead` seconds along
 * their path instead (weapon effects plan 1.11).
 */
function launch(id: WeaponId, origin: Vector3, dir: Vector3, shooter?: Player, target?: Player, shooterId = 0, ahead = 0): void {
  shotTap.note?.({ kind: 'launch', id, shooter: shooter?.UserId ?? shooterId, origin, dir, target: target?.UserId });
  if (shotTap.quiet) return;
  const def = WEAPONS[id];
  // The server fires from the animal's shoulder; the shot is drawn leaving the gun's barrel.
  const barrel = muzzlePoint(shooter, id);
  const offset = barrel && barrel.sub(origin).Magnitude < 12 ? barrel.sub(origin) : Vector3.zero;
  muzzleFlash(shooter, id);
  fireSound(shooter, id, origin);
  const part = shotPart(def, shooter);
  tintShot(part, def, enemyColor(shooter?.UserId ?? shooterId));
  const v: Visual = {
    part,
    def,
    pos: origin,
    vel: dir.mul(def.projectileSpeed),
    t: 0,
    ignore: shooter?.Character,
    target,
    offset,
    spin: math.random() * 6,
    shooterId: shooter?.UserId ?? shooterId,
    from: origin,
    params: flightParams(def, shooter?.Character),
  };
  visuals.push(v);
  if (ahead > 0) catchUp(v, ahead);
  if (visuals.includes(v)) {
    warnIfComing(v);
    // A turnip coming for us: a warning ring on it (plan 3.17).
    if (target === player) v.unlock = lockMarker(part, true);
  }
}

/** Fly a shot `ahead` seconds along its path at once, in small steps. */
function catchUp(v: Visual, ahead: number): void {
  let left = ahead;
  while (left > 0) {
    const step = math.min(left, 1 / 30);
    left -= step;
    if (flight(v, step)) {
      finish(v);
      return;
    }
  }
}

/** How long ago the server fired a shot it stamped `sent`, up to a third of a second. */
function lateBy(sent: unknown): number {
  return typeIs(sent, 'number') ? math.clamp(Workspace.GetServerTimeNow() - sent, 0, 0.33) : 0;
}

/** Take a shot out of the air: its trail, its whoosh and its place in the list. */
function finish(v: Visual): void {
  const i = visuals.indexOf(v);
  if (i < 0) return;
  v.unwarn?.();
  v.unlock?.();
  landed(v.part);
  releaseShot(v.part);
  visuals.remove(i);
}

/**
 * The server's burst for an exploding shot has arrived: take that shot out of the air, so an egg
 * never flies on for a moment past its own burst (weapon effects plan 1.10).
 */
function burstLanded(at: Vector3, id: WeaponId, shooterId: unknown): void {
  let best: Visual | undefined;
  let bestD = 40 + WEAPONS[id].splashRadius;
  for (const v of visuals) {
    if (v.def.id !== id || (typeIs(shooterId, 'number') && v.shooterId !== shooterId)) continue;
    // Only a shot that has been flying long enough to reach the burst (not the next one fired).
    if (at.sub(v.from).Magnitude > v.t * v.def.projectileSpeed * 1.2 + 12) continue;
    const d = v.pos.sub(at).Magnitude;
    if (d < bestD) {
      best = v;
      bestD = d;
    }
  }
  if (best) finish(best);
}

/** A healing flare: first its flight (our own left as the button went down), then its burst, with a thread to everyone it found. */
function drawHeal(id: WeaponId, origin: Vector3, stops: Vector3[], shooter?: Player): void {
  if (shotTap.quiet || stops.size() === 0) return;
  if (stops[0].sub(origin).Magnitude < 0.1) {
    burstNow(origin, stops);
    return;
  }
  if (shooter === player) return;
  // The pistol has to be in hand first (client/animals.ts draws it on the same message).
  task.delay(DRAW_FLARE, () => {
    const barrel = muzzlePoint(shooter, id) ?? origin;
    muzzleFlash(shooter, id);
    fireSound(shooter, id, origin);
    throwFlare(id, barrel, stops[0]);
  });
}

/** Seconds from the heal button to the flare leaving: long enough for the pistol to be seen in hand. */
const DRAW_FLARE = 0.06;

function burstNow(at: Vector3, stops: Vector3[]): void {
  flareLight(at);
  play('starChime', { at });
  for (let i = 1; i < stops.size(); i++) lightThread(at, stops[i]);
}

/** A hitscan shot: lines from the barrel to where each pellet stopped. */
function drawTrace(id: WeaponId, origin: Vector3, stops: Vector3[], shooter?: Player): void {
  shotTap.note?.({ kind: 'trace', id, shooter: shooter?.UserId ?? 0, origin, stops });
  if (shotTap.quiet) return;
  const barrel = muzzlePoint(shooter, id) ?? origin;
  muzzleFlash(shooter, id);
  fireSound(shooter, id, origin);
  tracer(id, barrel, stops, shooter ? enemyColor(shooter.UserId) : undefined, shooter);
  startle(barrel, 25);
  for (const s of stops) startle(s, 20);
  if (shooter && shooter !== player) for (const s of stops) if (whizBy(barrel, s, shooter.UserId)) break;
}

function splat(at: Vector3, id: WeaponId, shooter = 0): void {
  shotTap.note?.({ kind: 'burst', id, shooter, at });
  if (shotTap.quiet) return;
  const def = WEAPONS[id];
  const r = def.splashRadius > 0 ? def.splashRadius : 2;
  blast(at, id, r);
  play(BURST[id] ?? 'boomSmall', { at });
  startle(at, r * 3 + 20);
  const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  if (root) {
    const d = root.Position.sub(at).Magnitude;
    if (d < r * 4) shake((1 - d / (r * 4)) * (r > 14 ? SHAKE.bigSplat : SHAKE.nearSplat));
  }
}

/** Out of the air with everything in flight: a replay is starting, or over. */
export function clearShots(): void {
  while (visuals.size() > 0) finish(visuals[visuals.size() - 1]);
}

/**
 * Draw a noted shot again, from `barrel` (the stand-in's gun), with its sound. It hurts nobody and
 * shakes nothing.
 */
export function replayShot(s: ShotNote, barrel: Vector3 | undefined, skip: Instance[]): void {
  const def = WEAPONS[s.id];
  if (s.kind === 'burst') {
    burstLanded(s.at, s.id, undefined);
    blast(s.at, s.id, def.splashRadius > 0 ? def.splashRadius : 2);
    play(BURST[s.id] ?? 'boomSmall', { at: s.at });
    return;
  }
  const from = barrel ?? s.origin;
  play(FIRE[s.id], { at: from });
  if (s.kind === 'trace') {
    tracer(s.id, from, s.stops, undefined, undefined);
    if (s.stops.size() > 0) impactAt(s.stops[0], undefined, 0.7);
    return;
  }
  const part = shotPart(def, playerById(s.shooter));
  tintShot(part, def, enemyColor(s.shooter));
  const params = flightParams(def);
  params.AddToFilter(skip);
  visuals.push({
    part, def, pos: s.origin, vel: s.dir.mul(def.projectileSpeed), t: 0, offset: from.sub(s.origin).Magnitude < 14 ? from.sub(s.origin) : Vector3.zero,
    spin: math.random() * 6, shooterId: -1, from: s.origin, params,
  });
}

export function aimRay(): { origin: Vector3; dir: Vector3 } | undefined {
  const cam = Workspace.CurrentCamera;
  const character = player.Character;
  const root = character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  if (!cam || !character || !root) return undefined;
  // What's under the crosshair, ignoring our own animal and teammates (shots pass through them,
  // so aiming at one would only angle the shot off the real target: combat audit 2.13).
  const params = new RaycastParams();
  const friends: Instance[] = [];
  for (const p of Players.GetPlayers()) if (p.Character && p !== player && !hostile(p.UserId)) friends.push(p.Character);
  params.FilterDescendantsInstances = [character, ...openDoors(character), ...friends, ...wireFor(WEAPONS[weaponStatus.current])];
  params.FilterType = Enum.RaycastFilterType.Exclude;
  const camRay = Workspace.Raycast(cam.CFrame.Position, cam.CFrame.LookVector.mul(2000), params);
  const target = camRay
    ? camRay.Position
    : cam.CFrame.Position.add(cam.CFrame.LookVector.mul(2000));
  // In first person the shot leaves from the eye, so what the crosshair clears the shot clears
  // too (combat audit 2.12); in third person, from the shoulder beside the camera's view.
  let muzzle = moveStatus.firstPerson
    ? cam.CFrame.Position.add(cam.CFrame.LookVector.mul(0.6))
    : root.Position.add(root.CFrame.RightVector.mul(1.6)).add(new Vector3(0, 1.4, 0));
  // A wall or tree tight against the shooting shoulder: shoot from the eye line instead, still at
  // what the crosshair is on (Dec 21 test: hugging a wall on the right lost shots).
  if (!moveStatus.firstPerson && Workspace.Raycast(root.Position, muzzle.sub(root.Position), params))
    muzzle = root.Position.add(new Vector3(0, 1.4, 0));
  const dir = target.sub(muzzle);
  if (dir.Magnitude < 1) return { origin: muzzle, dir: cam.CFrame.LookVector };
  return { origin: muzzle, dir: dir.Unit };
}

/**
 * One shot of the current weapon, drawn here at once (the server decides what it does). `dir` is
 * the direction sent to the server (later rounds of a burst keep it, as the server does), and
 * `dice` the spread it will throw too.
 */
function shootLocal(def: WeaponDef, dir: Vector3, dice: Random, spread: number): void {
  const fresh = aimRay();
  if (!fresh) return;
  const aim = { origin: fresh.origin, dir };
  if (def.mode === 'projectile') {
    // Homing shots come back from the server with their target; draw them from there.
    if (def.homing === undefined) launch(def.id, aim.origin, spreadDir(aim.dir, spread, dice), player);
    else {
      muzzleFlash(player, def.id);
      fireSound(player, def.id);
    }
  } else {
    const skip: Instance[] = player.Character ? [player.Character, ...openDoors(player.Character)] : [];
    for (const w of wireFor(def)) skip.push(w);
    const stops: Vector3[] = [];
    for (let i = 0; i < (def.pellets ?? 1); i++) {
      const tr = traceLine(aim.origin, spreadDir(aim.dir, spread, dice), def, skip);
      stops.push(tr.stop);
      for (const h of tr.hits) sawHit(h.model, def);
      if (tr.surface) {
        shotHit(def.id, tr.surface);
        impactAt(tr.surface.Position, tr.surface.Material, 1 / math.sqrt(def.pellets ?? 1));
        weaponStatus.onLand?.(tr.surface.Position, def, tr.surface.Instance);
      }
    }
    drawTrace(def.id, aim.origin, stops, player);
  }
}

/** Pull the trigger. `fresh`: an actual press, not the trigger still being held. False if the weapon wasn't ready. */
/** Studio's test pilot is holding the trigger (DevAutoFire). */
let autoFiring = false;
/** How far the test pilot looks for a Rotter, in studs. */
const AUTO_REACH = 190;

function tryFire(fresh = false): boolean {
  const id = weaponStatus.current;
  const def = WEAPONS[id];
  const hum = player.Character?.FindFirstChildOfClass('Humanoid');
  if (!hum || hum.Health <= 0) return false;
  const now = os.clock();
  if (now < nextFire) return false;
  // The flare pistol in hand: the trigger throws a flare, the same as the heal button.
  if (def.healBurst !== undefined) {
    heal(fresh);
    return true;
  }
  const left = weaponStatus.ammo.get(id) ?? 0;
  if (weaponStatus.reloading.get(id)) {
    // Shots still in it: a press calls the reload off (2.8), here and on the server. Holding doesn't,
    // or reloading with the trigger down would never finish.
    if (!fresh || left <= 0) return false;
    weaponStatus.reloading.set(id, false);
    reloadOver(id, false);
  }
  if (def.spinUp !== undefined && weaponStatus.spin < 1) return false;
  // Rolling: the server wouldn't take it either (Bad Egg).
  if (moveStatus.rolling) return false;
  if (def.charge && left < 1) {
    // Nothing to reload: her healing fills it (shared/charge.ts).
    if (fresh) play('dryFire', { tune: handPitch(def) });
    return true;
  }
  if (left <= 0) {
    // Each weapon clicks at its own pitch: heavy guns low, pistols high (combat audit 7.14).
    if (fresh || def.auto) play('dryFire', { tune: handPitch(def) });
    askReload(id);
    return true;
  }
  const aim = aimRay();
  if (!aim) return false;
  // The clock runs on from when this shot was due, not from this frame, so automatic weapons fire
  // at their real rate whatever the frame rate (combat audit 2.04: at 60 fps the Thresher fired 12
  // a second, not 14.3). After a pause it starts afresh.
  const interval = def.fireInterval * (now < quickUntil ? QUICK_SHARE : 1);
  nextFire = nextShotAt(now, nextFire, def.fireInterval, interval);
  quickUntil = 0;
  const shots = math.min(def.burst ?? 1, left);
  weaponStatus.ammo.set(id, left - shots);
  // A beep as the magazine runs low (UX audit M7), and a reload by itself once it's empty (M6).
  const low = math.max(1, math.floor(def.magazine / 4));
  if (!def.charge && left > low && left - shots <= low && left - shots > 0) play('lowAmmo');
  // Then a click over each of the last shots, rising to the last one (AAA audit 6.11).
  const near = def.charge ? undefined : lastRounds(left - shots, def.magazine);
  if (near !== undefined) play('lastRound', { pitch: 1 + near * 0.7 });
  stopInspect();
  // Run dry: a puff of smoke out of the barrel after the last shot (plan 4.06).
  if (!def.charge && left - shots <= 0) task.delay((shots - 1) * (def.burstGap ?? 0.1) + 0.06, () => emptyPuff(player, id));
  if (!def.charge && left - shots <= 0)
    task.delay(def.fireInterval + 0.05, () => {
      if (weaponStatus.current === id && (weaponStatus.ammo.get(id) ?? 0) <= 0 && !weaponStatus.reloading.get(id)) reloadRemote.FireServer(id);
    });
  // One seed for the shot's spread, so the server throws the same pellets this screen draws (2.01).
  const seed = math.random(1, SEED_MAX);
  // Scoped in (the railgun) and jetting change the spread (combat audit 3.05, 3.18); the server is
  // told, and checks what it can.
  const scoped = scopeStatus.lens > 0.5;
  const jetting = moveStatus.thrusting;
  const aimed = aimZoom.amount > 0.5;
  const spread = spreadFor(def, scoped, jetting, aimed);
  fireRemote.FireServer(id, aim.origin, aim.dir, seed, (scoped ? 1 : 0) + (jetting ? 2 : 0) + (aimed ? 4 : 0));
  weaponStatus.fires++;
  shake(SHAKE.ownShot * math.clamp(def.kick, 0.3, 2.6));
  impulses.climb += def.climb ?? 0;
  // The sprayers' view also walks the sideways pattern, about as far as it climbs (combat audit 4.08).
  if (def.climb !== undefined) {
    sprayShot = os.clock() - impulses.firedAt > 0.4 ? 0 : sprayShot + 1;
    impulses.sway += KICK_PATTERN[sprayShot % KICK_PATTERN.size()] * def.climb * 1.2;
  }
  impulses.firedAt = os.clock();
  for (let i = 0; i < shots; i++) {
    if (i === 0) {
      shootLocal(def, aim.dir, shotDice(seed, 0), spread);
      weaponStatus.onFire?.(id);
      weaponStatus.onKick?.(id);
    } else
      task.delay(i * (def.burstGap ?? 0.1), () => {
        if (weaponStatus.current !== id) return;
        shootLocal(def, aim.dir, shotDice(seed, i), spread);
        weaponStatus.onFire?.(id);
        weaponStatus.onKick?.(id);
      });
  }
  return true;
}

/** When the heal beside the main weapon may be thrown again. */
let nextHeal = 0;

/** Has a hero of ours a heal on a button of its own (Celeste)? */
export function healSlot(): WeaponId | undefined {
  return healOf(weaponStatus.slots);
}

/** Our teammates on their feet, from `origin`. */
function friendMarks(origin: Vector3): FlareMark[] {
  const out: FlareMark[] = [];
  for (const p of everyone()) {
    if (p === player || hostile(p.UserId)) continue;
    const h = p.Character?.FindFirstChildOfClass('Humanoid');
    const r = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    if (!h || !r || h.Health <= 0) continue;
    const to = r.Position.sub(origin);
    out.push({ x: to.X, y: to.Y, z: to.Z, share: h.Health / math.max(1, h.MaxHealth) });
  }
  return out;
}

/** Is there any use in healing now: ourselves hurt, or somebody hurt within reach of a flare? */
function worthHealing(def: WeaponDef, marks: readonly FlareMark[]): boolean {
  const hum = player.Character?.FindFirstChildOfClass('Humanoid');
  if (hum && hum.Health < hum.MaxHealth) return true;
  return marks.some((m) => m.share < 1 && math.sqrt(m.x * m.x + m.y * m.y + m.z * m.z) < def.range! + def.healBurst!);
}

/**
 * Fire a flare the way we are looking: with the pistol in hand, or drawn for the shot and put away. `fresh`: an
 * actual press, not the button still being held. The server decides where it bursts and who it finds.
 */
export function heal(fresh: boolean): void {
  const id = healSlot();
  const hum = player.Character?.FindFirstChildOfClass('Humanoid');
  const now = os.clock();
  if (fresh) weaponStatus.heals++;
  if (id === undefined || !hum || hum.Health <= 0 || now < nextHeal || moveStatus.rolling || pickerStatus.open || cursorStatus.free) return;
  const def = WEAPONS[id];
  const left = weaponStatus.ammo.get(id) ?? 0;
  const aim = aimRay();
  if (!aim) return;
  const marks = friendMarks(aim.origin);
  // A press always fires one (the server gives it back if it healed nobody); a held button waits for somebody hurt.
  if (left < 1 || (!fresh && !worthHealing(def, marks))) {
    if (fresh) play('cant');
    return;
  }
  stopInspect();
  nextHeal = now + def.fireInterval;
  // Her hands are full for a moment: no bolts until the crossbow is up again.
  nextFire = math.max(nextFire, now + 0.45);
  weaponStatus.ammo.set(id, left - 1);
  fireRemote.FireServer(id, aim.origin, aim.dir, 0, 0);
  weaponStatus.onHeal?.(id);
  const d = aim.dir;
  const wall = Workspace.Raycast(aim.origin, d.mul(def.range!), flightParams(def, player.Character));
  const burstAt = aim.origin.add(d.mul(flareStop(def, marks, d.X, d.Y, d.Z, wall?.Distance)));
  task.delay(DRAW_FLARE, () => {
    muzzleFlash(player, id);
    fireSound(player, id);
    throwFlare(id, muzzlePoint(player, id) ?? aim.origin, burstAt);
    weaponStatus.onKick?.(id);
  });
}

/** A weapon just swapped to can't fire for this long. */
export const SWAP_SECONDS = 0.25;

/** The weapon held before this one, for the swap key (UX audit M8). */
let previous: WeaponId | undefined;

function selectWeapon(id: WeaponId): void {
  if (!weaponStatus.slots.includes(id)) return;
  if (id !== weaponStatus.current) {
    // The barrels keep turning and wind down by themselves (combat audit 4.14).
    stopInspect();
    play('swap', { tune: handPitch(WEAPONS[id]) });
    previous = weaponStatus.current;
    weaponStatus.swaps++;
    weaponStatus.swapAt = os.clock();
  }
  weaponStatus.current = id;
  nextFire = math.max(nextFire, os.clock() + SWAP_SECONDS); // a short swap delay
}

function cycle(step: number): void {
  const slots = weaponStatus.slots;
  if (slots.size() < 2) return;
  const i = slots.indexOf(weaponStatus.current);
  selectWeapon(slots[(i + step + slots.size()) % slots.size()]);
}

/** Take up the loadout the server armed us with. */
function readArmed(): void {
  const raw = player.GetAttribute('Armed');
  if (!typeIs(raw, 'string')) return;
  const slots: WeaponId[] = [];
  for (const part of raw.split(',')) if (isWeaponId(part)) slots.push(part);
  if (slots.size() === 0) return;
  weaponStatus.slots = slots;
  if (!slots.includes(weaponStatus.current)) {
    weaponStatus.current = slots[0];
    weaponStatus.spin = 0;
  }
}

/** One step of a shot's flight; true once it has landed or run out of time. */
function flight(v: Visual, dt: number): boolean {
  const lost = v.target !== undefined && isVanished(v.target.Character);
  if (lost && v.unlock && v.target !== player) {
    v.unlock();
    v.unlock = undefined;
  }
  const chase = lost ? undefined : (v.target?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined);
  const hit = flyStep(v, v.def, dt, v.params, chase?.Position);
  let stop = v.t >= v.def.lifetime;
  if (hit) {
    if (bouncesFrom(v, hit, v.def)) {
      bounceOff(v, hit, v.def);
      play('bounceLob', { at: v.pos, vol: math.clamp(v.vel.Magnitude / 60, 0.2, 1) });
      bounced(v.def.id, hit);
      // Lose the barrel offset once it has bounced: it's on its true path now.
      v.offset = Vector3.zero;
    } else {
      stop = true;
      const body = v.shooterId === player.UserId ? characterOf(hit.Instance) : undefined;
      if (body) sawHit(body, v.def);
      // Exploding shots burst where the server says; the others mark where they land.
      if (v.def.splashRadius <= 0) {
        shotHit(v.def.id, hit);
        impactAt(hit.Position, hit.Material);
      }
    }
  }
  // In the practice yard nothing is on the server to hit: shots land, and burst, here.
  if (stop && weaponStatus.onLand && v.shooterId === player.UserId) {
    if (v.def.splashRadius > 0) {
      blast(v.pos, v.def.id, v.def.splashRadius);
      play(BURST[v.def.id] ?? 'boomSmall', { at: v.pos });
    }
    weaponStatus.onLand(v.pos, v.def, hit?.Instance);
  }
  return stop;
}

function stepVisuals(dt: number): void {
  const ear = Workspace.CurrentCamera?.CFrame.Position;
  for (let i = visuals.size() - 1; i >= 0; i--) {
    const v = visuals[i];
    const was = v.pos;
    const over = flight(v, dt);
    if (!v.whizzed && v.shooterId > 0 && v.def.bounce === undefined) v.whizzed = whizBy(was, v.pos, v.shooterId);
    if (over) {
      finish(v);
      continue;
    }
    const settle = math.max(0, 1 - v.t / 0.12);
    const pos = v.pos.add(v.offset.mul(settle * settle));
    v.spin += dt * (v.def.splashRadius > 0 ? 9 : 25);
    // Lobbed shots wobble, the turnip spirals, the churn tumbles end over end; small rounds tumble.
    placeShot(v.part, CFrame.lookAt(pos, pos.add(v.vel)).mul(shotPose(v.def.id, v.spin)));
    shotTick(v.part, v.def.id, v.t, v.def.lifetime);
    if (!v.awake) {
      wakeShot(v.part);
      v.awake = true;
    }
    // It sounds once it is placed and near enough to hear: at once for a shot fired here, on the way
    // in for one fired from far off.
    if (!v.sounding && ear && ear.sub(pos).Magnitude < IN_EARSHOT) {
      v.sounding = true;
      flying(v.part, v.def);
    }
  }
}

track('shots', () => visuals.size());

export function startWeapons(): void {
  remote('Projectile').OnClientEvent.Connect(
    (shooter: unknown, id: unknown, origin: unknown, dir: unknown, target: unknown, sent: unknown) => {
      if (!typeIs(origin, 'Vector3') || !typeIs(dir, 'Vector3') || !isWeaponId(id)) return;
      const homing = WEAPONS[id].homing !== undefined;
      if (shooter === player.UserId && !homing) return;
      const who = typeIs(shooter, 'number') ? playerById(shooter) : undefined;
      const chasing = typeIs(target, 'number') && target !== 0 ? playerById(target) : undefined;
      if (shooter === player.UserId) {
        // Our own flash already went off when we pulled the trigger.
        shotTap.note?.({ kind: 'launch', id, shooter: player.UserId, origin, dir, target: chasing?.UserId });
        const def = WEAPONS[id];
        const part = shotPart(def, player);
        tintShot(part, def);
        const v: Visual = { part, def, pos: origin, vel: dir.mul(def.projectileSpeed), t: 0,
          ignore: player.Character, target: chasing, offset: Vector3.zero, spin: 0,
          shooterId: player.UserId, from: origin, params: flightParams(def, player.Character) };
        visuals.push(v);
        // Brackets on the animal our turnip is chasing (plan 3.17).
        const chased = chasing?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
        if (chased) v.unlock = lockMarker(chased, false);
        catchUp(v, lateBy(sent));
      } else launch(id, origin, dir, who, chasing, typeIs(shooter, 'number') ? shooter : 0, lateBy(sent));
    },
  );
  remote('Tracer').OnClientEvent.Connect((shooter: unknown, id: unknown, origin: unknown, stops: unknown) => {
    if (!isWeaponId(id) || !typeIs(origin, 'Vector3') || !typeIs(stops, 'table')) return;
    const ends: Vector3[] = [];
    for (const s of stops as unknown[]) if (typeIs(s, 'Vector3')) ends.push(s);
    const who = typeIs(shooter, 'number') ? playerById(shooter) : undefined;
    if (WEAPONS[id].healBurst !== undefined) {
      drawHeal(id, origin, ends, who);
      return;
    }
    if (shooter === player.UserId) return;
    drawTrace(id, origin, ends, who);
    if (ends.size() > 0 && !shotTap.quiet) impactAt(ends[0], undefined, 0.7);
  });
  remote('Explosion').OnClientEvent.Connect((at: unknown, id: unknown, shooterId: unknown) => {
    if (!typeIs(at, 'Vector3') || !isWeaponId(id)) return;
    if (weaponStatus.onLand && shooterId === player.UserId) return;
    burstLanded(at, id, shooterId);
    splat(at, id, typeIs(shooterId, 'number') ? shooterId : 0);
  });
  remote('Ammo').OnClientEvent.Connect((id: unknown, left: unknown, reloading: unknown) => {
    if (!isWeaponId(id) || !typeIs(left, 'number')) return;
    const was = weaponStatus.reloading.get(id) === true;
    if (reloading === true && !was) {
      weaponStatus.reloadAt.set(id, os.clock());
      stopInspect();
      reloadStarted(id);
    }
    // No ready click for one called off part way.
    else if (reloading !== true && was) reloadOver(id, left >= WEAPONS[id].magazine);
    weaponStatus.ammo.set(id, left);
    weaponStatus.reloading.set(id, reloading === true);
  });
  remote('Hit').OnClientEvent.Connect((attacker: unknown, victim: unknown, damage: unknown, kind: unknown, _ko: unknown, at: unknown, dtype: unknown, weapon: unknown, crit: unknown) => {
    if (typeIs(damage, 'number') && damage > 0) hitFx(victim, kind, at, weapon, dtype, crit === true);
    if (!typeIs(damage, 'number') || kind === 'heal' || kind === 'shield') return;
    if (attacker === player.UserId && victim !== player.UserId) {
      weaponStatus.hitmarker = 0.25;
      weaponStatus.lastDamage = damage;
    }
    if (victim === player.UserId) {
      weaponStatus.hurt = 0.4;
      // Scaled by the hit and spaced out, so a Thresher landing 14 times a second doesn't shake
      // the screen to pieces and the victim can still aim back (combat audit 4.05).
      const now = os.clock();
      if (now - lastHurtShake > 0.2 || damage >= 25) {
        lastHurtShake = now;
        shake(SHAKE.hurt * math.clamp(damage / 25, 0.35, 1));
      }
    }
  });

  UserInputService.InputBegan.Connect((input, processed) => {
    // Clicks in the animal picker are for its buttons, not the trigger.
    if (processed || pickerStatus.open || inputGate.blocked || cursorStatus.free) return;
    if (!isAction(input, 'fire')) return;
    triggerHeld = true;
    press();
  });
  const slot = (i: number) => {
    if (!pickerStatus.open && !cursorStatus.free && weaponStatus.slots.size() > i) selectWeapon(weaponStatus.slots[i]);
  };
  onAction('slot1', () => slot(0));
  onAction('slot2', () => slot(1));
  // The swap key goes back to the last weapon held; the mouse wheel still steps through them all.
  onAction('cycle', () => {
    if (previous !== undefined && previous !== weaponStatus.current && weaponStatus.slots.includes(previous)) selectWeapon(previous);
    else cycle(1);
  });
  onAction('melee', melee);
  onAction('inspect', () => {
    const hum = player.Character?.FindFirstChildOfClass('Humanoid');
    if (!hum || hum.Health <= 0 || pickerStatus.open || weaponStatus.reloading.get(weaponStatus.current)) return;
    if (weaponStatus.inspectAt !== undefined) stopInspect();
    else weaponStatus.inspectAt = os.clock();
  });
  onAction('ability', stopInspect);
  onAction('reload', () => {
    const id = weaponStatus.current;
    if (WEAPONS[id].charge) return;
    if ((weaponStatus.ammo.get(id) ?? 0) < WEAPONS[id].magazine) weaponStatus.reloads++;
    reloadRemote.FireServer(id);
  });
  UserInputService.InputEnded.Connect((input) => {
    if (isAction(input, 'fire')) triggerHeld = false;
  });
  UserInputService.InputChanged.Connect((input, processed) => {
    // With the scoreboard up the wheel scrolls it (AAA audit 4.21).
    if (!processed && !boardStatus.open && input.UserInputType === Enum.UserInputType.MouseWheel)
      cycle(input.Position.Z > 0 ? -1 : 1);
  });
  readArmed();
  player.GetAttributeChangedSignal('Armed').Connect(readArmed);
  player.CharacterAdded.Connect(() => {
    weaponStatus.current = weaponStatus.slots[0];
    weaponStatus.spin = 0;
  });

  // Studio test pilot (Workspace DevAutoFire): turns the camera onto the nearest Rotter and holds
  // the real trigger, so a test round fires like a player, flash, sound and recoil included
  // (playtest: a helper that skipped the trigger made the guns look and sound wrong).
  if (RunService.IsStudio()) {
    RunService.BindToRenderStep('DevAutoFire', Enum.RenderPriority.Camera.Value + 1, () => {
      if (Workspace.GetAttribute('DevAutoFire') !== true) {
        if (autoFiring) triggerHeld = autoFiring = false;
        return;
      }
      const cam = Workspace.CurrentCamera;
      const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (!cam || !root) return;
      let best: Vector3 | undefined;
      let bestD = AUTO_REACH;
      for (const r of rotterSpots()) {
        const d = r.sub(root.Position).Magnitude;
        if (d < bestD) {
          best = r;
          bestD = d;
        }
      }
      autoFiring = best !== undefined;
      triggerHeld = autoFiring;
      if (best) {
        // Lobbed shots aim high by the drop on the way (playtest: eggs fell short across the hilltop).
        const def = WEAPONS[weaponStatus.current];
        let lift = 2.6;
        if (def.mode === 'projectile' && def.gravityScale > 0 && def.projectileSpeed > 0) {
          const t = best.sub(cam.CFrame.Position).Magnitude / def.projectileSpeed;
          lift += 0.5 * GRAVITY * def.gravityScale * t * t;
        }
        cam.CFrame = CFrame.lookAt(cam.CFrame.Position, best.add(new Vector3(0, lift, 0)));
      }
    });
  }

  const spinLoop = new Loop('spinThresher');
  RunService.RenderStepped.Connect((dt) => {
    const def = WEAPONS[weaponStatus.current];
    spinLoop.set(def.spinUp !== undefined ? weaponStatus.spin : 0, dt, 0.6 + weaponStatus.spin * 0.7);
    spinGlow(def.spinUp !== undefined ? weaponStatus.spin : 0, def.id);
    // Spin-up weapons wind up while the trigger is held and wind down when it's let go.
    if (def.spinUp !== undefined) {
      const holding = triggerHeld && !pickerStatus.open;
      weaponStatus.spin = math.clamp(weaponStatus.spin + (holding ? dt / def.spinUp : -dt / (def.spinUp * 1.5)), 0, 1);
    } else weaponStatus.spin = math.max(0, weaponStatus.spin - dt / 0.9);
    if (weaponStatus.inspectAt !== undefined && (triggerHeld || weaponStatus.hurt > 0 || os.clock() - weaponStatus.inspectAt > INSPECT_SECONDS)) stopInspect();
    if (clickUntil > os.clock()) {
      if (tryFire(true)) clickUntil = 0;
    } else if (triggerHeld && keepsFiring(def)) tryFire();
    // The test pilot also works guns that take a click a shot (playtest: it couldn't fire the Egg Launcher).
    else if (autoFiring && !keepsFiring(def)) tryFire();
    stepVisuals(dt);
    weaponStatus.hitmarker = math.max(0, weaponStatus.hitmarker - dt);
    weaponStatus.hurt = math.max(0, weaponStatus.hurt - dt);
  });
}
