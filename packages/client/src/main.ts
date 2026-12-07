import {
  ACESFilmicToneMapping,
  Clock,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  PCFSoftShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import {
  ARMOR_CLASSES,
  Autopilot,
  Btn,
  BUILD_VERSION,
  FlagState,
  StructureKind,
  StructureTable,
  WEAPON_NAMES,
  FLAG_MOVEMENT_DEBUG,
  FLAG_NET_OVERLAY,
  FLAG_NET_STATS,
  FLAG_RECONCILE_SMOOTHING,
  FLAG_NEW_SKI,
  FLAG_SLOPE_BANDS,
  Flags,
  MODE_NAMES,
  MoveMode,
  Maps,
  armorMovement,
  armorDef,
  defaultLoadout,
  dequantizeYaw,
  quantizePitch,
  quantizeYaw,
  viewDir,
  dmath,
  loadMap,
  movementChecksum,
  speedOf,
  toHex,
  traceHitscan,
  WEAPONS,
  WeaponKind,
  withSlot,
  worldFromMap,
  STRUCTURE_ID_BASE,
  type ArmorClass,
  type GameEvent,
  type Loadout,
  type MoveState,
  type Shot,
} from '@spectrum/core';
import { Palette } from './render/palette.js';
import { createSky } from './render/sky.js';
import { createTerrain } from './render/terrain.js';
import { createDressing } from './render/dressing.js';
import { chooseQuality } from './render/quality.js';
import { createPost } from './render/post.js';
import { PlayerViews } from './render/players.js';
import { Spectator } from './spectator.js';
import { Connection } from './net/connection.js';
import { Controls } from './input/controls.js';
import { LocalPlayer } from './player/localPlayer.js';
import { CameraRig } from './player/cameraRig.js';
import { Avatar } from './render/avatar.js';
import { Particles } from './render/particles.js';
import { WindAudio } from './audio/wind.js';
import { TuningConsole } from './ui/tuning.js';
import { RoutePanel } from './ui/routePanel.js';
import { DebugOverlay } from './ui/debugOverlay.js';
import { CombatFx } from './render/combatFx.js';
import { WeaponView } from './render/weaponView.js';
import { CombatHud } from './ui/combatHud.js';
import { NetOverlay } from './ui/netOverlay.js';
import { BaseViews } from './render/base.js';
import { MatchHud } from './ui/matchHud.js';
import { LoadoutMenu } from './ui/loadoutMenu.js';

/** State exposed for automated boot tests and the dev console. */
interface DebugHandle {
  ready: boolean;
  connected: boolean;
  checksumOk: boolean | null;
  fps: number;
  frames: number;
  remotePlayers: number;
  connState: string;
  /** Player controller state (null in spectator-only mode). */
  player: {
    pos: [number, number, number];
    speedKmh: number;
    mode: string;
    energy: number;
    armor: ArmorClass;
    predictionChecks: number;
    corrections: number;
    maxCorrectionM: number;
    health: number;
    alive: boolean;
    weapon: number;
    shots: number;
  } | null;
  combat: { kills: number; deaths: number; hits: number; projectiles: number };
  /** Match state as the client sees it (boot test, video capture). */
  match: {
    phase: string;
    captures: [number, number];
    power: [boolean, boolean];
    structures: number;
    flags: number;
    loadout: Loadout | null;
    menuOpen: boolean;
  };
  view: string;
  rejectReason: string;
  errors: string[];
  flags: Flags;
}
declare global {
  interface Window {
    __spectrum: DebugHandle;
  }
}

const params = new URLSearchParams(location.search);
const flags = new Flags();
flags.applySearchParams(params);
const debug: DebugHandle = {
  ready: false,
  connected: false,
  checksumOk: null,
  fps: 0,
  frames: 0,
  remotePlayers: 0,
  connState: 'none',
  player: null,
  view: 'first',
  rejectReason: '',
  combat: { kills: 0, deaths: 0, hits: 0, projectiles: 0 },
  match: {
    phase: '',
    captures: [0, 0],
    power: [true, true],
    structures: 0,
    flags: 0,
    loadout: null,
    menuOpen: false,
  },
  errors: [],
  flags,
};
window.__spectrum = debug;
addEventListener('error', (e) => debug.errors.push(String(e.message)));

const $ = (id: string) => document.getElementById(id)!;
$('hud-build').textContent = `v${BUILD_VERSION}`;

// ---------------------------------------------------------------- renderer
// Quality tier: Settings, or ?quality=low|medium|high|epic (render/quality.ts).
const quality = chooseQuality(params);
const lowQuality = quality.tier === 'low';
const canvas = $('game') as HTMLCanvasElement;
const renderer = new WebGLRenderer({
  canvas,
  antialias: quality.antialias && !quality.bloom, // the composer path does its own resolve
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(devicePixelRatio, quality.pixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = quality.shadows;
renderer.shadowMap.type = PCFSoftShadowMap;

const scene = new Scene();
scene.fog = new FogExp2(Palette.fog, 0.00055);
const camera = new PerspectiveCamera(80, innerWidth / innerHeight, 0.1, quality.viewDistance);
scene.add(camera); // parent of the first-person weapon

const sunDir = new Vector3(0.45, 0.7, 0.3).normalize();
const sky = createSky(sunDir);
scene.add(sky);
// Late-afternoon light: a peach sun and a strong blue sky fill (warm snow, blue shadows).
scene.add(new HemisphereLight(Palette.skyFill, Palette.skyGround, 1.25));
const sun = new DirectionalLight(Palette.sunLight, 3.0);
sun.castShadow = quality.shadows;
sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
const sc = sun.shadow.camera;
sc.left = sc.bottom = -160;
sc.right = sc.top = 160;
sc.near = 10;
sc.far = 1200;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);
const post = createPost(renderer, scene, camera, quality);

// ---------------------------------------------------------------- world
const TICK_RATE = 60;
const mapId = params.get('map') ?? 'ctf_frostline';
const map = loadMap(Maps[mapId] ?? Maps.ctf_frostline!);
const world = worldFromMap(map);
const terrainView = createTerrain(map.terrain, sunDir);
terrainView.setSlopeBands(flags.get(FLAG_SLOPE_BANDS.name));
const dressing = createDressing(map, quality.scatter);
scene.add(terrainView.mesh, dressing.root);
const fx = new Particles();
scene.add(...fx.points);
fx.setViewport(innerHeight, camera.fov);
const players = new PlayerViews(TICK_RATE, fx);
scene.add(players.root);
const combatFx = new CombatFx(fx, world);
scene.add(combatFx.root);
const weaponView = new WeaponView(camera);
const hud = new CombatHud();
const bases = new BaseViews();
scene.add(bases.root);
bases.onSmoke = (at) => fx.smoke(at);
const matchHud = new MatchHud();
const menu = new LoadoutMenu();
const TEAM_NAMES = [
  map.def.bases.find((b) => b.team === 0)?.name ?? 'Sunflare',
  map.def.bases.find((b) => b.team === 1)?.name ?? 'Tidewave',
];
const STATION_REACH = StructureTable.rows.Station!.range;
const netOverlay = new NetOverlay();
netOverlay.setVisible(flags.get(FLAG_NET_OVERLAY.name));
let myTeam: 0 | 1 = 0;
let killerName = '';

// ---------------------------------------------------------------- player
const useController = flags.get(FLAG_NEW_SKI.name);
const offline = params.has('offline');
const armorParam = params.get('armor') as ArmorClass | null;
let armor: ArmorClass = armorParam && ARMOR_CLASSES.includes(armorParam) ? armorParam : 'Medium';
/**
 * Offline (route timer, tuning console) moves on the plain armor row: route times and ghosts are
 * recorded without packs. Online, the server's loadout wins.
 */
const offlineLoadout = (a: ArmorClass): Loadout => ({ ...defaultLoadout(a), pack: 0 });
let loadout: Loadout = offline ? offlineLoadout(armor) : defaultLoadout(armor);
let tuned = false;
const controls = new Controls(canvas);
const spectator = new Spectator(camera, map.terrain, canvas);
const rig = new CameraRig(camera, map.terrain);
if (params.get('view') === 'third') rig.mode = 'third';
const audio = new WindAudio();
const debugOverlay = new DebugOverlay($('hud-debug'));
scene.add(debugOverlay.root);
debugOverlay.setVisible(flags.get(FLAG_MOVEMENT_DEBUG.name));
const routePanel = map.def.checkpoints?.length ? new RoutePanel(map, world, TICK_RATE) : null;
let spectating = !useController;
let player: LocalPlayer | null = null;
let selfAvatar: Avatar | null = null;
let ghostAvatar: Avatar | null = null;
let conn: Connection | null = null;
const offlineSpawn = map.spawns.find((s) => s.team === 0)!.position;

function createPlayer(
  spawn: readonly [number, number, number],
  team: 0 | 1,
  online: boolean,
): void {
  player = new LocalPlayer(
    loadout,
    world,
    spawn,
    TICK_RATE,
    conn?.welcome?.playerId ?? 0,
    online ? (frames) => conn?.sendInputs(frames, players.renderTick()) : null,
    {
      onTick: (input, state) => {
        routePanel?.tick(input, state, speedOf(state), armor, tuned);
        combatFx.stepPredicted(players.targets(myTeam), 1 / TICK_RATE);
      },
      onShots: (shots) => onShots(shots),
      onTeleport: (state) => startAttempt(state),
      onLoadout: (l) => setLoadout(l),
    },
  );
  myTeam = team;
  hud.setVisible(true);
  matchHud.setVisible(online);
  setLoadout(loadout);
  if (selfAvatar) scene.remove(selfAvatar.root);
  selfAvatar = new Avatar(team, armor, null);
  scene.add(selfAvatar.root);
  startAttempt(player.state);
}

/** Our class or loadout changed: HUD slots, weapon keys, avatar. */
function setLoadout(l: Loadout): void {
  const classChanged = l.armor !== armor;
  loadout = l;
  armor = l.armor;
  debug.match.loadout = l;
  hud.setLoadout(l.weapons, l.grenade);
  hud.grenadeMax = l.grenade >= 0 ? armorDef(l.armor).grenades : 0;
  controls.slotCount = l.weapons.length;
  controls.slot = Math.min(controls.slot, l.weapons.length - 1);
  if (classChanged && selfAvatar) {
    scene.remove(selfAvatar.root);
    selfAvatar = new Avatar(myTeam, armor, null);
    scene.add(selfAvatar.root);
  }
}

/** Our inputs fired: predicted discs, an instant local tracer for hitscan, recoil. */
function onShots(shots: readonly Shot[]): void {
  combatFx.fire(shots);
  for (const s of shots) {
    weaponView.fired(s.weapon);
    const def = WEAPONS[s.weapon]!;
    if (def.kind !== WeaponKind.Hitscan) continue;
    const r = traceHitscan(
      s.ox,
      s.oy,
      s.oz,
      s.dx,
      s.dy,
      s.dz,
      def.range,
      s.owner,
      world,
      players.targets(myTeam),
    );
    // Start the tracer at the gun, not the eye, so it reads in first person.
    const from = muzzle.set(0.24, -0.2, -0.9).applyMatrix4(camera.matrixWorld);
    combatFx.tracer(
      from,
      traceEnd.set(s.ox + s.dx * r.dist, s.oy + s.dy * r.dist, s.oz + s.dz * r.dist),
      s.weapon,
    );
  }
}
const muzzle = new Vector3();
const traceEnd = new Vector3();
const eventPos = new Vector3();

function onGameEvent(e: GameEvent): void {
  const me = conn?.welcome?.playerId ?? -1;
  switch (e.k) {
    case 'boom':
      combatFx.boom(e.id, e.x, e.y, e.z, e.w);
      break;
    case 'trace':
      if (e.a === me) break; // drawn when we fired
      if (players.position(e.a, eventPos)) {
        eventPos.y += 1.5;
        combatFx.tracer(eventPos, traceEnd.set(e.x, e.y, e.z), e.w);
      }
      break;
    case 'hit':
      if (e.a === me && e.v !== me) {
        hud.hit(false, e.direct);
        debug.combat.hits++;
      }
      if (e.v === me) {
        hud.damaged(e.dmg);
        // Damage direction: toward the attacker (players or turrets), unknown for our own splash.
        const at = e.a === me ? null : attackerPosition(e.a, eventPos);
        matchHud.damagedFrom(
          at && player ? Math.atan2(-(at.x - player.state.px), -(at.z - player.state.pz)) : null,
        );
      }
      break;
    case 'kill': {
      const mine = e.a === me || e.v === me;
      const name = (id: number) => (id === me ? playerName : players.name(id));
      hud.killFeed(name(e.a), name(e.v), e.w, e.midair, mine);
      if (e.a === me && e.v !== me) {
        hud.hit(true, true);
        debug.combat.kills++;
      }
      if (e.v === me) {
        killerName = e.a === me ? '' : players.name(e.a);
        debug.combat.deaths++;
      }
      break;
    }
    case 'spawn':
      break;
    case 'flag': {
      const mine = e.team === myTeam;
      const who = e.by === me ? 'You' : players.name(e.by);
      const flag = mine ? 'your flag' : `the ${TEAM_NAMES[e.team]} flag`;
      const text: Record<typeof e.action, string> = {
        take: `<b>${esc(who)}</b> took ${flag}!`,
        drop: `<b>${esc(who)}</b> dropped ${flag}`,
        return: `${mine ? 'Your' : `The ${TEAM_NAMES[e.team]}`} flag was returned`,
        capture: `<b>${esc(who)}</b> captured ${flag}!`,
      };
      matchHud.toast(
        text[e.action],
        mine === (e.action === 'take' || e.action === 'capture') ? 'bad' : 'good',
      );
      break;
    }
    case 'structure': {
      const s = bases.list().find((x) => x.id === e.id);
      if (!s || s.kind === StructureKind.MiniTurret) break;
      const kind = ['Generator', 'Inventory station', 'Sensor', 'Turret', 'Mini turret'][s.kind];
      const mine = s.team === myTeam;
      matchHud.toast(
        `${mine ? 'Our' : 'Enemy'} ${kind} ${e.online ? 'repaired' : 'destroyed'}${e.by === me ? ' by you' : ''}`,
        mine !== e.online ? 'bad' : 'good',
      );
      break;
    }
    case 'power':
      matchHud.toast(
        `${e.team === myTeam ? 'Our' : 'Enemy'} base power ${e.on ? 'restored' : 'is DOWN: turrets and stations offline'}`,
        (e.team === myTeam) !== e.on ? 'bad' : 'good',
      );
      break;
    case 'repair':
      if (e.a === me) hud.hit(false, false);
      break;
    case 'deploy':
      if (e.by === me) matchHud.toast('Mini turret deployed', 'good');
      break;
    case 'station':
      break;
  }
}

/** Where an attacker is drawn: a player, or a turret (structure target ids). */
function attackerPosition(id: number, out: Vector3): Vector3 | null {
  if (players.position(id, out)) return out;
  const s = bases.list().find((x) => x.id + STRUCTURE_ID_BASE === id);
  return s ? out.set(s.x, s.y, s.z) : null;
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** A powered friendly inventory station within reach, if any. */
function stationInReach(): boolean {
  if (!player) return false;
  const st = player.state;
  return bases
    .list()
    .some(
      (s) =>
        s.kind === StructureKind.Station &&
        s.team === myTeam &&
        s.online &&
        s.powered &&
        Math.hypot(s.x - st.px, s.y - st.py, s.z - st.pz) <= STATION_REACH + 1.8,
    );
}

function openMenu(atStation: boolean): void {
  if (!conn || conn.state !== 'connected') return;
  menu.open(conn.loadout, atStation);
  debug.match.menuOpen = true;
  if (document.pointerLockElement) document.exitPointerLock();
}
menu.onApply = (l, station) => conn?.send({ t: 'loadout', loadout: l, station });
menu.onClose = () => {
  debug.match.menuOpen = false;
};
matchHud.onVote = (mapId) => conn?.send({ t: 'vote', mapId });

function startAttempt(state: MoveState): void {
  if (!player || !routePanel) return;
  routePanel.begin(armor, player.params, state);
  if (ghostAvatar) scene.remove(ghostAvatar.root);
  ghostAvatar = null;
  if (routePanel.ghost) {
    ghostAvatar = new Avatar(
      0,
      routePanel.ghost.ghost.armor,
      routePanel.ghost.ghost.label ?? 'ghost',
      true,
    );
    scene.add(ghostAvatar.root);
  }
}

function respawn(): void {
  if (!player) return;
  if (conn && conn.state === 'connected') conn.send({ t: 'respawn' });
  else if (offline) player.resetTo(offlineSpawn);
}

const tuning = offline
  ? new TuningConsole(armor, (a, p) => {
      const changedArmor = a !== armor;
      armor = a;
      tuned = movementChecksum(p) !== movementChecksum(armorMovement(a));
      if (!player) return;
      if (changedArmor) {
        loadout = offlineLoadout(a);
        createPlayer([player.state.px, player.state.py, player.state.pz], 0, false);
      }
      player.setParams(p);
    })
  : null;

const firstSpawn = map.spawns[0]!.position;
camera.position.set(firstSpawn[0] + 60, firstSpawn[1] + 45, firstSpawn[2] - 90);
spectator.yaw = Math.PI * 0.85;
spectator.pitch = -0.32;
controls.yaw = spectator.yaw;
// ?cam=x,y,z,yawDeg,pitchDeg opens a fixed free-cam viewpoint (screenshots, bug reports, design reviews).
const cam = params.get('cam')?.split(',').map(Number);
if (cam && cam.length === 5 && cam.every(Number.isFinite)) {
  camera.position.set(cam[0]!, cam[1]!, cam[2]!);
  spectator.yaw = cam[3]! * dmath.DEG2RAD;
  spectator.pitch = cam[4]! * dmath.DEG2RAD;
  spectating = true;
}
// ?look=yawDeg,pitchDeg sets the starting view direction (screenshots, demos).
const look = params.get('look')?.split(',').map(Number);
if (look && look.length === 2 && look.every(Number.isFinite)) {
  controls.yaw = look[0]! * dmath.DEG2RAD;
  controls.pitch = look[1]! * dmath.DEG2RAD;
}
if (offline && useController) createPlayer(offlineSpawn, 0, false);
// ?autopilot=<line> drives the player down a route map line (demos, screenshots, boot test).
const autoRoute = map.def.routes?.find((r) => r.name === params.get('autopilot'));
const autopilot = autoRoute ? new Autopilot(autoRoute.waypoints) : null;
const ground = (x: number, z: number) => map.terrain.sampleSmooth(x, z);
function sampleInput() {
  if (autopilot && player) {
    const f = autopilot.next(player.state, player.params, ground);
    controls.yaw = dequantizeYaw(f.yaw);
    controls.pitch = -0.12;
    return f;
  }
  const f = controls.sample(spectating || (tuning?.visible ?? false) || menu.visible);
  // ?autofire=<slot> holds the trigger (boot test, demos): headless browsers have no pointer lock.
  if (autofire !== null) f.buttons = withSlot(f.buttons | Btn.Fire, Number(autofire) || 0);
  return f;
}
const autofire = params.get('autofire');

// ---------------------------------------------------------------- network
const serverUrl = params.get('server') ?? `ws://${location.hostname || 'localhost'}:7777`;
const playerName = params.get('name') ?? `Pilot${Math.floor(Math.random() * 900 + 100)}`;
const netConditions = {
  latencyMs: Number(params.get('lag') ?? 0),
  jitterMs: Number(params.get('jitter') ?? 0),
  loss: Number(params.get('loss') ?? 0),
};

/**
 * Connect only after shaders are compiled and the first frame is drawn. On slow
 * GPUs the first frame can block the main thread for seconds; connecting first
 * would let the server's silence timeout expire before we can say hello.
 */
function connect(): void {
  const c = new Connection(serverUrl, playerName, loadout, netConditions);
  c.onWelcome = (w) => {
    if (w.mapId !== map.def.id && Maps[w.mapId] && params.get('map') !== w.mapId) {
      // The server runs another map: reload on it.
      params.set('map', w.mapId);
      location.replace(`${location.pathname}?${params.toString()}`);
      return;
    }
    debug.checksumOk = w.terrainChecksum === map.checksum;
    if (!debug.checksumOk) {
      const msg = `Map mismatch: server ${toHex(w.terrainChecksum)} vs client ${toHex(map.checksum)}. Update your client.`;
      debug.errors.push(msg);
      $('overlay-error').textContent = msg;
    }
    armor = w.armor;
    loadout = w.loadout;
    if (useController) createPlayer(w.spawn, w.team, true);
  };
  c.onSnapshot = (s) => {
    players.apply(s.tick, s.players);
    if (s.self && player) player.onServerState(s.self);
    bases.apply(s.structures, s.flags);
    combatFx.applySnapshot(s.tick, s.newProjectiles, s.projectiles, c.welcome?.playerId ?? -1);
  };
  c.onLoadoutState = (m) => player?.expectLoadout(m.loadout, m.life);
  c.onResult = (r) => {
    if (r.action === 'loadout') {
      const text = r.ok
        ? r.when === 'now'
          ? 'Loadout applied'
          : 'Loadout set: applies when you respawn'
        : `Loadout refused: ${r.reason ?? ''}`;
      menu.result(r.ok, text);
      matchHud.toast(esc(text), r.ok ? 'good' : 'bad');
    } else if (!r.ok) {
      matchHud.toast(
        esc(`${r.action === 'deploy' ? 'Cannot deploy' : 'Vote refused'}: ${r.reason ?? ''}`),
        'bad',
      );
    }
  };
  c.onMap = (m) => {
    // The match moved to another map: reload on it and rejoin (same name).
    params.set('map', m.mapId);
    params.set('name', playerName);
    location.replace(`${location.pathname}?${params.toString()}`);
  };
  c.onRoster = () => players.setRoster(c.roster);
  c.onEvent = (e) => onGameEvent(e);
  conn = c;
}

// ---------------------------------------------------------------- input / UI
const overlay = $('overlay');
if (params.has('nooverlay')) overlay.classList.add('hidden');
overlay.addEventListener('click', () => {
  audio.start();
  void canvas.requestPointerLock();
});
document.addEventListener('pointerlockchange', () =>
  overlay.classList.toggle(
    'hidden',
    controls.locked || params.has('nooverlay') || (tuning?.visible ?? false) || menu.visible,
  ),
);
canvas.addEventListener('click', () => {
  if (!controls.locked && !params.has('nooverlay')) return;
  audio.start();
  void canvas.requestPointerLock();
});

function handleKeys(): void {
  // Menus take their keys first (keyboard and controller).
  for (const code of [...controls.pressed]) {
    if (menu.key(code) || matchHud.voteKey(code, conn?.welcome?.mapPool ?? []))
      controls.pressed.delete(code);
  }
  if (!menu.visible && player && conn) {
    if (controls.take('KeyB') || controls.take('Pad9')) openMenu(stationInReach());
    if ((controls.take('KeyE') || controls.take('Pad2')) && stationInReach()) openMenu(true);
    if (controls.take('KeyQ') || controls.take('Pad4')) conn.send({ t: 'deploy' });
  }
  if (controls.take('F1')) {
    flags.set(FLAG_SLOPE_BANDS.name, !flags.get(FLAG_SLOPE_BANDS.name));
    terrainView.setSlopeBands(flags.get(FLAG_SLOPE_BANDS.name));
  }
  if (controls.take('F2')) flags.set(FLAG_NET_STATS.name, !flags.get(FLAG_NET_STATS.name));
  if (controls.take('F6')) {
    flags.set(FLAG_NET_OVERLAY.name, !flags.get(FLAG_NET_OVERLAY.name));
    netOverlay.setVisible(flags.get(FLAG_NET_OVERLAY.name));
  }
  if (controls.take('F3')) {
    flags.set(FLAG_MOVEMENT_DEBUG.name, !flags.get(FLAG_MOVEMENT_DEBUG.name));
    debugOverlay.setVisible(flags.get(FLAG_MOVEMENT_DEBUG.name));
  }
  if (controls.take('F4') && player) {
    spectating = !spectating;
    if (spectating) {
      spectator.yaw = controls.yaw;
      spectator.pitch = controls.pitch;
    } else {
      controls.yaw = spectator.yaw;
      controls.pitch = spectator.pitch;
    }
  }
  if (controls.take('KeyV')) rig.toggle();
  if (controls.take('KeyR')) respawn();
  if (controls.take('KeyG') && routePanel) routePanel.ghostEnabled = !routePanel.ghostEnabled;
  if (controls.take('KeyT') && tuning) {
    tuning.toggle();
    if (tuning.visible) document.exitPointerLock();
  }
  controls.pressed.clear();
}
addEventListener('keydown', (e) => {
  if ((e.code.startsWith('F') && e.code.length <= 3) || e.code === 'Tab') e.preventDefault();
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  post.setSize(innerWidth, innerHeight);
  fx.setViewport(innerHeight, camera.fov);
});

function updateMatchHud(dt: number): void {
  const m = conn?.match ?? null;
  const online = conn?.state === 'connected' && !!player;
  if (!online || !player) return;
  const st = player.state;
  const serverNow = players.clock.ready ? players.clock.now(performance.now()) : (m?.tick ?? 0);
  const secondsLeft = m ? (m.ticksLeft - (serverNow - m.tick)) / TICK_RATE : 0;
  matchHud.updateBar(m, secondsLeft, bases.flagStates(), myTeam, TEAM_NAMES);
  const yaw = spectating ? spectator.yaw : controls.yaw;
  matchHud.updateCompass(
    yaw,
    spectating ? camera.position.x : st.px,
    spectating ? camera.position.z : st.pz,
    MatchHud.markers(bases.flagStates(), bases.list(), myTeam),
  );
  matchHud.updateDamage(dt, yaw);
  const carrying = bases
    .flagStates()
    .some((f) => f.state === FlagState.Carried && f.carrier === conn!.welcome!.playerId);
  matchHud.setPrompt(
    menu.visible
      ? ''
      : stationInReach()
        ? '<span class="key">E</span> change loadout here'
        : carrying
          ? 'You have the flag: get it home!'
          : '',
  );
  const showBoard = controls.held('Tab') || controls.padHeld(8) || m?.phase === 'ended';
  const pool = conn!.welcome!.mapPool;
  matchHud.showScoreboard(
    showBoard,
    conn!.scores?.rows ?? [],
    conn!.roster,
    conn!.welcome!.playerId,
    TEAM_NAMES,
    m?.captures ?? [0, 0],
  );
  matchHud.showVote(m, pool, (id) => (Maps[id]?.name as string | undefined) ?? id);
  debug.match.phase = m?.phase ?? '';
  debug.match.captures = m?.captures ?? [0, 0];
  debug.match.power = m?.power ?? [true, true];
  debug.match.structures = bases.list().length;
  debug.match.flags = bases.flagStates().length;
}

const speedEl = $('hud-speed');
const energyEl = $('hud-energy-fill');
const modeEl = $('hud-mode');
function updateHud(): void {
  const p = camera.position;
  const slope = map.terrain.slope(p.x, p.z) * dmath.RAD2DEG;
  const ground = p.y - map.terrain.sample(p.x, p.z);
  $('hud-stats').textContent =
    `${debug.fps} fps · ${map.def.name} · pos ${p.x.toFixed(0)}, ${p.y.toFixed(0)}, ${p.z.toFixed(0)} · ` +
    `${ground.toFixed(0)} m above ground · slope ${slope.toFixed(0)}°` +
    (spectating
      ? ` · free cam ${spectator.speed.toFixed(0)} m/s`
      : ` · ${armor}${tuned ? ' (tuned)' : ''}`);
  let net: string;
  if (offline) {
    net = 'offline mode';
  } else if (!conn) {
    net = 'loading…';
  } else {
    net =
      conn.state === 'connected'
        ? `connected · ${players.count + 1} players · ${conn.rttMs.toFixed(0)} ms` +
          (player ? ` · ${player.predictor.stats.corrections} corrections` : '') +
          (netConditions.latencyMs || netConditions.loss
            ? ` (emulating ${netConditions.latencyMs} ms, ${(netConditions.loss * 100).toFixed(0)}% loss)`
            : '')
        : conn.state === 'rejected'
          ? `<span class="bad">rejected: ${conn.rejectReason}</span>`
          : `<span class="bad">${conn.state} to ${serverUrl}…</span>`;
    if (flags.get(FLAG_NET_STATS.name) && conn.state === 'connected') {
      net += `<br>snapshots ${conn.counters.snapshotsPerSec}/s · server tick ${conn.lastServerTick} · map ${toHex(map.checksum)}`;
    }
  }
  $('hud-net').innerHTML = net;
}

// Network-facing debug state updates on a timer too, because browsers pause
// requestAnimationFrame in background tabs.
setInterval(() => {
  debug.connected = conn?.state === 'connected';
  debug.remotePlayers = players.count;
  debug.connState = conn?.state ?? (offline ? 'offline' : 'loading');
  debug.rejectReason = conn?.rejectReason ?? '';
  debug.view = spectating ? 'spectator' : rig.mode;
  debug.combat.projectiles = combatFx.count;
  if (player) {
    const st = player.state;
    const ps = player.predictor.stats;
    debug.player = {
      pos: [st.px, st.py, st.pz],
      speedKmh: speedOf(st) * 3.6,
      mode: MODE_NAMES[st.mode],
      energy: st.energy,
      armor,
      predictionChecks: ps.checks,
      corrections: ps.corrections,
      maxCorrectionM: ps.maxError,
      health: player.predictor.sim.combat.health,
      alive: player.predictor.sim.combat.alive,
      weapon: player.predictor.sim.combat.weapon,
      shots: player.predictor.sim.combat.shots,
    };
  }
}, 250);

// ---------------------------------------------------------------- loop
const clock = new Clock();
const feet = new Vector3();
const vel = new Vector3();
const nozzle = new Vector3();
let fpsFrames = 0;
let fpsTime = 0;
function frame(): void {
  const dt = Math.min(clock.getDelta(), 0.1);
  controls.pollPad(dt, menu.visible || (tuning?.visible ?? false));
  handleKeys();
  if (player) {
    player.smoothing = flags.get(FLAG_RECONCILE_SMOOTHING.name);
    player.update(dt, sampleInput);
    if (offline && player.state.py < -50) player.resetTo(offlineSpawn);
    const st = player.state;
    player.renderPosition(feet);
    player.renderVelocity(vel);
    const ev = player.frameEvents;
    if (ev.landed) {
      rig.kick(ev.impactSpeed);
      audio.land(ev.impactSpeed);
    }
    const jetting = st.mode === MoveMode.Jetting;
    if (!spectating) {
      rig.update(
        dt,
        feet,
        vel,
        player.params.eyeHeight,
        controls.yaw,
        controls.pitch,
        player.lastInput ? player.lastInput.moveX / 127 : 0,
      );
    }
    audio.update(vel.length(), jetting);
    const cb = player.predictor.sim.combat;
    const showSelf = (spectating || rig.mode === 'third') && cb.alive;
    weaponView.visible = !spectating && rig.mode === 'first' && cb.alive;
    weaponView.update(dt, cb.weapon, cb.switchTicks > 0, vel.length(), st.grounded);
    hud.update(dt, cb, player.maxHealth, TICK_RATE, killerName);
    // Big Thump: show where a shot fired now would land.
    const aiming = cb.alive && !spectating && WEAPON_NAMES[cb.weapon] === 'BigThump';
    if (aiming && player.lastInput) {
      const yq = quantizeYaw(controls.yaw);
      const pq = quantizePitch(controls.pitch);
      const [dx, dy, dz] = viewDir(yq, pq);
      const def = WEAPONS[cb.weapon]!;
      const k = def.inheritance;
      combatFx.aim({
        owner: -1,
        counter: 0,
        weapon: cb.weapon,
        ox: st.px + dx * 0.5,
        oy: st.py + player.params.eyeHeight + dy * 0.5,
        oz: st.pz + dz * 0.5,
        dx,
        dy,
        dz,
        vx: dx * def.projectileSpeed + st.vx * k,
        vy: dy * def.projectileSpeed + st.vy * k,
        vz: dz * def.projectileSpeed + st.vz * k,
      });
    } else combatFx.aim(null);
    if (selfAvatar) {
      selfAvatar.root.visible = showSelf;
      selfAvatar.root.position.copy(feet);
      selfAvatar.pose(controls.yaw, st.mode, vel, dt);
      if (showSelf && st.mode === MoveMode.Skiing) fx.spray(feet, vel, vel.length());
      if (jetting && showSelf) {
        for (const n of selfAvatar.nozzles) {
          n.getWorldPosition(nozzle);
          fx.emit(nozzle, vel, 2, myTeam);
        }
      }
    }
    if (ghostAvatar && routePanel?.ghost) {
      const g = routePanel.ghost.state;
      ghostAvatar.root.visible = !routePanel.ghost.done;
      ghostAvatar.root.position.set(g.px, g.py, g.pz);
      ghostAvatar.pose(Math.atan2(-g.vx, -g.vz), g.mode, { x: g.vx, y: g.vy, z: g.vz }, dt);
    }
    const kmh = vel.length() * 3.6;
    speedEl.textContent = kmh.toFixed(0);
    energyEl.style.width = `${(100 * st.energy) / player.params.energyMax}%`;
    energyEl.classList.toggle('low', st.energy < player.params.energyMax * 0.2);
    modeEl.textContent = MODE_NAMES[st.mode];
    debugOverlay.update(
      feet,
      st,
      conn ? player.predictor.stats : null,
      player.predictor.pending,
      routePanel
        ? `route ${routePanel.timer.phase} · ghost ${routePanel.ghostEnabled ? 'on' : 'off'} (G)`
        : '',
    );
  }
  if (spectating) spectator.update(dt);
  updateMatchHud(dt);
  routePanel?.update(dt);
  players.update(dt);
  bases.update(dt, (id, out) => {
    if (player && id === (conn?.welcome?.playerId ?? -2)) return player.renderPosition(out);
    return players.position(id, out);
  });
  bases.face(camera);
  combatFx.update(dt, players.renderTick(), player?.clock.alpha ?? 0, TICK_RATE);
  netOverlay.update(conn, conn && player ? player.predictor.stats : null, {
    interpTicks: players.clock.ready
      ? players.clock.now(performance.now()) - players.renderTick()
      : 0,
    projectiles: combatFx.count,
    smoothing: flags.get(FLAG_RECONCILE_SMOOTHING.name),
    emulated:
      netConditions.latencyMs || netConditions.loss || netConditions.jitterMs
        ? `${netConditions.latencyMs} ms, ±${netConditions.jitterMs} ms, ${(netConditions.loss * 100).toFixed(0)}% loss`
        : '',
  });
  fx.update(dt);
  // Keep the shadow frustum centred on the camera for crisp nearby shadows.
  sun.target.position.copy(camera.position);
  sun.position.copy(camera.position).addScaledVector(sunDir, 500);
  sky.position.copy(camera.position);
  (sky.material as unknown as { uniforms: { uTime: { value: number } } }).uniforms.uTime.value +=
    dt;
  post.render();

  fpsFrames++;
  fpsTime += dt;
  if (fpsTime >= 0.5) {
    debug.fps = Math.round(fpsFrames / fpsTime);
    fpsFrames = 0;
    fpsTime = 0;
    updateHud();
  }
  debug.frames++;
  debug.ready = true;
  requestAnimationFrame(frame);
}

// Warm up: compile every shader, draw the first frame, then connect.
void renderer.compileAsync(scene, camera).then(() => {
  requestAnimationFrame(() => {
    frame();
    if (!offline) requestAnimationFrame(() => connect());
  });
});
