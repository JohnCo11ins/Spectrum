import {
  ACESFilmicToneMapping,
  Mesh,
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
  mapDef,
  ARENA_LOADOUT_NAMES,
  isArenaMap,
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
  SEATS,
  SeatRole,
  VEHICLES,
  VEHICLE_ID_BASE,
  VEHICLE_NAMES,
  type ArmorClass,
  type GameEvent,
  type Loadout,
  type MoveState,
  type Shot,
  type Target,
  type NetProjectile,
  syncDeployedWorld,
} from '@spectrum/core';
import { Palette } from './render/palette.js';
import { createSky } from './render/sky.js';
import { createTerrain } from './render/terrain.js';
import { browserLocale, setLocale, t } from './i18n/index.js';
import { colorBlindFilter, crosshairSvg } from './ui/crosshair.js';
import { Announcer } from './audio/announcer.js';
import { Music } from './audio/music.js';
import { CommandMap, Pings, QuickChat, quickLine, type MapIcon } from './ui/comms.js';
import { loadBindings } from './input/bindings.js';
import { applySceneTheme, themeFor } from './render/themes.js';
import { createDressing } from './render/dressing.js';
import { chooseQuality, saveQuality, type QualityTier } from './render/quality.js';
import { createPost } from './render/post.js';
import { Flythrough, PerfRecorder } from './render/perf.js';
import { PlayerViews } from './render/players.js';
import { VehicleViews } from './render/vehicles.js';
import { VehicleHud } from './ui/vehicleHud.js';
import { Spectator } from './spectator.js';
import { Connection } from './net/connection.js';
import type { Dialer } from './net/wire.js';
import { Controls } from './input/controls.js';
import { LocalPlayer } from './player/localPlayer.js';
import { CameraRig } from './player/cameraRig.js';
import { Avatar, prewarmHandModels } from './render/avatar.js';
import { loadCreatures, setLodViewer } from './render/creature.js';
import { loadBarnyardWeapons } from './render/barnyardWeapons.js';
import { Particles } from './render/particles.js';
import { WindAudio } from './audio/wind.js';
import { AudioEngine } from './audio/engine.js';
import { FarmAmbience } from './audio/farmAmbience.js';
import { TuningConsole } from './ui/tuning.js';
import { RoutePanel } from './ui/routePanel.js';
import { TutorialPanel } from './ui/tutorialPanel.js';
import {
  installCrashReporter,
  onboarding,
  sendFeedback as postFeedback,
  setOnboardingEndpoint,
} from './online/onboarding.js';
import { DebugOverlay } from './ui/debugOverlay.js';
import { CombatFx } from './render/combatFx.js';
import { WeaponView } from './render/weaponView.js';
import { CombatHud } from './ui/combatHud.js';
import { NetOverlay } from './ui/netOverlay.js';
import { BaseViews } from './render/base.js';
import { MatchHud } from './ui/matchHud.js';
import { LoadoutMenu } from './ui/loadoutMenu.js';
import { FrontEnd } from './ui/frontEnd.js';
import { Bound, bind, h } from './ui/framework.js';
import { loadSettings, saveSettings, type Settings } from './ui/settings.js';
import { OnlineMenu } from './ui/onlineMenu.js';
import { RangeHud } from './ui/rangeHud.js';
import { ChatBox, Mutes, PlayersScreen, SpeakingStrip, VoteBanner } from './ui/social.js';
import { ServicesApi, forgetJoin, pendingJoin, rememberJoin } from './online/services.js';
import { Voice } from './online/voice.js';
import { MatchHost } from './host/host.js';
import { dialHost } from './host/dial.js';
import { CODE_RE, PUBLIC_SIGNAL_URL, newRoomCode } from './host/protocol.js';

/** State exposed for automated boot tests and the dev console. */
interface DebugHandle {
  setSlot?: (slot: number) => void;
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
  /** Benchmark flythrough results (?flythrough). */
  perf?: ReturnType<PerfRecorder['summary']> & { progress: number; done: boolean };
  /** Audio engine: started after a gesture; sounds played so far. */
  audio: { started: boolean; voices: number; played: number; byId?: ReadonlyMap<string, number> };
  /** Front end: the menu screen on top ('' while playing), DOM writes by HUD bindings. */
  ui: { screen: string; hudWrites: number };
  /** The map on screen, and how many times it was swapped in place (no reload). */
  map: string;
  mapChanges: number;
  /** Vehicles drawn, and the seat we sit in (vid -1 on foot). */
  vehicles: { count: number; vid: number; slot: number; kind: number; menuOpen: boolean };
  /** Tests: point the view at the nearest live enemy (centre of mass); its id, or -1. */
  aimAtNearest: () => number;
  /** Online play (Sprint 8): team, chat lines (text), voice peers' connection states, range. */
  online: {
    team: number;
    chat: string[];
    voice: Record<number, string>;
    voiceOn: boolean;
    range: boolean;
  };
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
  online: { team: -1, chat: [], voice: {}, voiceOn: false, range: false },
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
  audio: { started: false, voices: 0, played: 0 },
  ui: { screen: '', hudWrites: 0 },
  map: '',
  mapChanges: 0,
  vehicles: { count: 0, vid: -1, slot: 0, kind: -1, menuOpen: false },
  flags,
  aimAtNearest: () => -1,
};
window.__spectrum = debug;
/** Tests: pick a weapon slot without key events (pointer lock is not available headless). */
debug.setSlot = (slot: number) => {
  controls.slot = Math.max(0, Math.min(controls.slotCount - 1, slot));
};
addEventListener('error', (e) => debug.errors.push(String(e.message)));

const $ = (id: string) => document.getElementById(id)!;
$('hud-build').textContent = `v${BUILD_VERSION}`;
const settings = loadSettings();
// Language before any UI is built: Settings, ?lang=, else the browser's.
setLocale(params.get('lang') ?? (settings.language || browserLocale()));
// The menus own the quality choice from Sprint 5; an older saved tier still counts.
if (settings.quality) saveQuality(settings.quality);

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
renderer.toneMappingExposure = 0.9;
renderer.shadowMap.enabled = quality.shadows;
renderer.shadowMap.type = PCFSoftShadowMap;

const scene = new Scene();
const fog = new FogExp2(Palette.fog, 0.00045);
scene.fog = fog;
const camera = new PerspectiveCamera(80, innerWidth / innerHeight, 0.1, quality.viewDistance);
scene.add(camera); // parent of the first-person weapon

const sunDir = new Vector3(0.45, 0.7, 0.3).normalize();
const sky = createSky(sunDir);
scene.add(sky);
// Late-afternoon light: a peach sun and a strong blue sky fill (warm snow, blue shadows).
const fill = new HemisphereLight(Palette.skyFill, Palette.skyGround, 1.25);
scene.add(fill);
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
// ?perf records frame costs; ?flythrough=<s> flies the benchmark path (tools/perf-budget.mjs).
const perf = params.has('perf') || params.has('flythrough') ? new PerfRecorder(renderer) : null;

// ---------------------------------------------------------------- world
const TICK_RATE = 60;
// The tutorial runs offline on Proving Grounds.
const tutorialMode = params.has('tutorial');
const mapId = params.get('map') ?? (tutorialMode ? 'test_terrain' : 'ctf_cluckridge');
let map = loadMap(mapDef(mapId) ?? Maps.ctf_cluckridge!);
debug.map = map.def.id;
let world = worldFromMap(map);
let theme = themeFor(map.def.theme);
applySceneTheme(theme, { fog }, fill, sun);
let terrainView = createTerrain(
  map.terrain,
  sunDir,
  theme,
  map.def.bases.map((b) => b.center),
);
terrainView.setSlopeBands(flags.get(FLAG_SLOPE_BANDS.name));
let dressing = createDressing(map, quality.scatter, theme.scatter);
scene.add(terrainView.mesh, dressing.root);
const fx = new Particles();
scene.add(...fx.points);
fx.setViewport(innerHeight, camera.fov);
const players = new PlayerViews(TICK_RATE, fx);
scene.add(players.root);
const vehicles = new VehicleViews(fx);
scene.add(vehicles.root);
/**
 * What our shots can hit as we see it: enemy players (minus riders sealed
 * inside a vehicle: hits land on the hull) and enemy vehicles.
 */
function enemyTargets(team: number = myTeam): Target[] {
  const out = players.targets(team).filter((t) => {
    const s = vehicles.seat(t.id, seatTmp);
    return !s || s.exposed;
  });
  for (const t of vehicles.targets(team, VEHICLE_ID_BASE)) out.push(t);
  return out;
}
const seatTmp = new Vector3();
const combatFx = new CombatFx(fx, world);
scene.add(combatFx.root);
combatFx.onExplosion = (at, r, w) => {
  const gain = Math.min(1.3, 0.6 + r / 10);
  const name = WEAPON_NAMES[w];
  // Eggs splat, pumpkins squelch (the splat pitched down), the rest go boom.
  if (name === 'Ringer' || name === 'HandGrenade') void sound.play('sfx_egg_splat', at, { gain });
  else if (name === 'Bouncer') void sound.play('sfx_egg_splat', at, { gain, rate: 0.62 });
  else void sound.play('sfx_explosion', at, { gain });
};
combatFx.onRemoteFire = (w, at) => void sound.play(fireSound(w), at);
const weaponView = new WeaponView(camera);
const crosshair = $('crosshair');
// Someone's homing shot steers toward everyone not on their team, ourselves included.
combatFx.homingTargets = (owner) => {
  const team = owner === conn?.welcome?.playerId ? myTeam : players.teamOf(owner);
  const out = enemyTargets(team);
  if (player && team !== myTeam && player.predictor.sim.combat.alive) {
    const st = player.state;
    const p = player.params;
    out.push({
      id: -2,
      x: st.px,
      y: st.py,
      z: st.pz,
      radius: p.radius,
      height: p.height,
      alive: true,
      mass: p.mass,
    });
  }
  return out;
};
const hud = new CombatHud();
const bases = new BaseViews();
scene.add(bases.root);
bases.onSmoke = (at) => fx.smoke(at);
const matchHud = new MatchHud();
matchHud.arena = isArenaMap(map) ? { round: 0, state: 'freeze' } : null;
const vehicleHud = new VehicleHud(
  document.body,
  (kind) => {
    conn?.send({ t: 'vehicle', kind });
    vehicleHud.note(`Requesting a ${VEHICLE_NAMES[kind]}…`);
  },
  () => void sound.play('sfx_ui_lock_warning'),
);
/** Vehicles the server has switched off (welcome). */
let disabledVehicles: string[] = [];
/** An enemy missile is homing on us (last snapshot). */
let lockedOn = false;
const menu = new LoadoutMenu();
// Third-person weapon models are built now, not mid-match when someone switches.
prewarmHandModels();
// The animals load in the background; avatars swap from the pilot as each arrives.
void loadCreatures();
void loadBarnyardWeapons();
const teamNames = () => [
  map.def.bases.find((b) => b.team === 0)?.name ?? 'Sunflare',
  map.def.bases.find((b) => b.team === 1)?.name ?? 'Tidewave',
];
let TEAM_NAMES = teamNames();
const STATION_REACH = StructureTable.rows.Station!.range;
const netOverlay = new NetOverlay();
netOverlay.setVisible(flags.get(FLAG_NET_OVERLAY.name));
let myTeam: 0 | 1 = 0;
let killerName = '';

// ---------------------------------------------------------------- player
const useController = flags.get(FLAG_NEW_SKI.name);
const offline = params.has('offline') || tutorialMode;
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
controls.bindings = loadBindings();
const spectator = new Spectator(camera, map.terrain, canvas);
const rig = new CameraRig(camera, map.terrain);
if (params.get('view') === 'third') rig.mode = 'third';
const audio = new WindAudio();
const sound = new AudioEngine();
const farmAmbience = new FarmAmbience((id, at, opts) => sound.play(id, at, opts));
farmAmbience.enabled = !!theme.scatter.farm;
debug.audio.byId = sound.played;
const music = new Music(
  () => sound.ctx,
  () => sound.output,
);
const announcer = new Announcer();
/** Our kills in a row within 3 s (double kill), and the last-alive line once per round. */
let lastKillAt = -1e9;
let lastAliveSaid = false;
let lastPhase = '';
function startAudio(): void {
  queueMicrotask(() => {
    if (frontEnd.stack.has('main') && conn?.state !== 'connected') music.startMenu();
  });
  audio.start(sound.start(), sound.bus('ambience'));
}
/** Fire sound per weapon (by name; unknown weapons use the disc launcher's). */
const FIRE_SOUND: Record<string, string> = {
  Ringer: 'sfx_ringer_fire',
  Buzzline: 'sfx_buzzline_fire',
  Bouncer: 'sfx_bouncer_fire',
  BigThump: 'sfx_big_thump_fire',
  PatchBeam: 'sfx_patch_beam',
  Sizzler: 'sfx_sizzler_fire',
  Longshot: 'sfx_longshot_fire',
  Seeker: 'sfx_seeker_fire',
  Pip: 'sfx_pip_fire',
  Zapper: 'sfx_zapper_fire',
  Grinder: 'sfx_grinder_fire',
};
/** Each animal's hurt and knocked-out calls. */
const VOICE: Record<ArmorClass, { hurt: string; death: string }> = {
  Light: { hurt: 'sfx_cluck', death: 'sfx_chicken_death' },
  Medium: { hurt: 'sfx_oink', death: 'sfx_pig_death' },
  Heavy: { hurt: 'sfx_moo_hurt', death: 'sfx_moo' },
};
/** When each player last yelped, so a chaingun stream doesn't become one long squawk. */
const lastYelp = new Map<number, number>();
/** A player's call: ours plays in 2D, others' at where they are drawn. */
function animalCall(id: number, kind: 'hurt' | 'death', me: number, gain = 1): void {
  const now = performance.now();
  if (kind === 'hurt' && now - (lastYelp.get(id) ?? -1e9) < 450) return;
  lastYelp.set(id, now);
  const cls = id === me ? armor : players.armorOf(id);
  if (!cls) return;
  const at = id === me ? null : players.position(id, eventPos);
  if (id !== me && !at) return;
  if (at) at.y += 1.2;
  sound.play(VOICE[cls][kind], at, { gain });
}
const fireSound = (w: number) => FIRE_SOUND[WEAPON_NAMES[w] ?? ''] ?? 'sfx_ringer_fire';
let stepClock = 0;
const debugOverlay = new DebugOverlay($('hud-debug'));
scene.add(debugOverlay.root);
debugOverlay.setVisible(flags.get(FLAG_MOVEMENT_DEBUG.name));
const routePanel = map.def.checkpoints?.length ? new RoutePanel(map, world, TICK_RATE) : null;
let spectating = !useController;
let player: LocalPlayer | null = null;
let selfAvatar: Avatar | null = null;
let ghostAvatar: Avatar | null = null;
let conn: Connection | null = null;
/** Key of the deployed walls and pads last applied to the world (syncDeployedWorld). */
let deployedKey = '';
/** Enemies our sensors spot (last snapshot). */
let spottedCount = 0;
let offlineSpawn = map.spawns.find((s) => s.team === 0)!.position;
const TUTORIAL_DONE_KEY = 'spectrum.tutorialDone';
const tutorial = tutorialMode
  ? new TutorialPanel(
      scene,
      offlineSpawn,
      (x, z) => world.terrain.sampleSmooth(x, z),
      () => ({ keys: 'W A S D', ski: 'Space', jet: 'Right mouse / Shift' }),
    )
  : null;
if (tutorial) {
  onboarding('tutorial_start');
  combatFx.onPredictedImpact = (x, y, z, direct) => tutorial.noteImpact(x, y, z, direct);
  tutorial.onStep = (step, i) => onboarding('tutorial_step', `${i + 1}:${step}`);
  tutorial.onDone = () => {
    onboarding('tutorial_done');
    try {
      localStorage.setItem(TUTORIAL_DONE_KEY, '1');
    } catch {
      /* storage blocked */
    }
  };
  tutorial.onSkip = () => {
    onboarding('tutorial_skip', tutorial.logic.step ?? 'done');
    params.delete('tutorial');
    params.delete('map');
    location.search = params.toString();
  };
}

function createPlayer(
  spawn: readonly [number, number, number],
  team: 0 | 1,
  online: boolean,
): void {
  weaponView.setTeam(team);
  players.myTeam = team;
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
        tutorial?.tick(state, 1 / TICK_RATE);
        const drone = tutorial?.target();
        combatFx.stepPredicted(drone ? [...enemyTargets(), drone] : enemyTargets(), 1 / TICK_RATE);
      },
      onShots: (shots) => onShots(shots),
      onTeleport: (state) => startAttempt(state),
      onLoadout: (l) => setLoadout(l),
    },
    online ? !!conn?.welcome?.selfSplash : true,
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
  weaponView.setArmor(l.armor);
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
    sound.play(fireSound(s.weapon), null);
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
      enemyTargets(),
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
const dmgAt = new Vector3();
/** Float a damage number over the player we hit (if they're on screen). */
function showDamage(victim: number, dmg: number, direct: boolean, kill: boolean): void {
  if (!players.position(victim, dmgAt)) return;
  dmgAt.y += 2.2;
  dmgAt.project(camera);
  if (dmgAt.z > 1 || Math.abs(dmgAt.x) > 1 || Math.abs(dmgAt.y) > 1) return;
  const x = (dmgAt.x * 0.5 + 0.5) * innerWidth + (Math.random() - 0.5) * 24;
  const y = (-dmgAt.y * 0.5 + 0.5) * innerHeight;
  hud.damageNumber(dmg, x, y, direct, kill);
}
const eventPos = new Vector3();

function onGameEvent(e: GameEvent): void {
  const me = conn?.welcome?.playerId ?? -1;
  switch (e.k) {
    case 'boom':
      combatFx.boom(e.id, e.x, e.y, e.z, e.w);
      break;
    case 'trace':
      if (e.a === me) break; // drawn when we fired
      if (e.a >= STRUCTURE_ID_BASE) {
        if (attackerPosition(e.a, eventPos)) sound.play('sfx_turret_fire', eventPos);
      } else if (players.position(e.a, eventPos)) sound.play(fireSound(e.w), eventPos);
      if (players.position(e.a, eventPos)) {
        eventPos.y += 1.5;
        combatFx.tracer(eventPos, traceEnd.set(e.x, e.y, e.z), e.w);
      }
      break;
    case 'hit':
      if (e.a === me && e.v !== me) {
        sound.play('sfx_ui_hit');
        hud.hit(false, e.direct);
        if (e.v < VEHICLE_ID_BASE) showDamage(e.v, e.dmg, e.direct, false);
        debug.combat.hits++;
        rangeHud.hit(
          e.dmg,
          e.w,
          e.v >= VEHICLE_ID_BASE ? 'a vehicle' : players.name(e.v),
          e.direct,
          e.midair,
        );
      }
      if (player && e.v === VEHICLE_ID_BASE + player.predictor.sim.seat.vid) {
        sound.play('sfx_vehicle_impact', null, { gain: Math.min(1, 0.4 + e.dmg / 80) });
        hud.damaged(e.dmg * 0.5);
      }
      if (e.v !== me && e.v < VEHICLE_ID_BASE && e.dmg > 0) animalCall(e.v, 'hurt', me);
      if (e.v === me) {
        sound.play('sfx_hurt', null, { gain: Math.min(0.8, 0.3 + e.dmg / 80) });
        animalCall(me, 'hurt', me, Math.min(1, 0.6 + e.dmg / 60));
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
      animalCall(e.v, 'death', me);
      const name = (id: number) => (id === me ? playerName : players.name(id));
      hud.killFeed(name(e.a), name(e.v), e.w, e.midair, mine);
      if (e.a === me && e.v !== me) {
        const now = performance.now();
        if (now - lastKillAt < 3000) announcer.say('announcer.doubleKill');
        else if (e.midair) announcer.say('announcer.midair');
        lastKillAt = now;
        rangeHud.kill();
        sound.play('sfx_ui_kill');
        hud.hit(true, true);
        debug.combat.kills++;
      }
      // Arena: the last of our team alive hears it once a round.
      if (
        matchHud.arena?.state === 'live' &&
        !lastAliveSaid &&
        e.v !== me &&
        player?.predictor.sim.combat.alive &&
        players.teamOf(e.v) === myTeam &&
        players.team(myTeam).length === 0
      ) {
        lastAliveSaid = true;
        announcer.say('announcer.lastAlive');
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
      const flag = mine ? 'your golden egg' : `the ${TEAM_NAMES[e.team]} golden egg`;
      const text: Record<typeof e.action, string> = {
        take: `<b>${esc(who)}</b> took ${flag}!`,
        drop: `<b>${esc(who)}</b> dropped ${flag}`,
        return: `${mine ? 'Your' : `The ${TEAM_NAMES[e.team]}`} golden egg was returned`,
        capture: `<b>${esc(who)}</b> captured ${flag}!`,
      };
      const bad = mine === (e.action === 'take' || e.action === 'capture');
      matchHud.toast(text[e.action], bad ? 'bad' : 'good');
      if (e.action !== 'drop') sound.play(bad ? 'sfx_ui_flag_bad' : 'sfx_ui_flag_good');
      announcer.say(
        (
          {
            take: 'announcer.flagTaken',
            drop: 'announcer.flagDropped',
            return: 'announcer.flagReturned',
            capture: 'announcer.flagCaptured',
          } as const
        )[e.action],
      );
      if (e.action === 'take') {
        const home = bases.flagStates()[e.team];
        if (home) sound.play('sfx_rooster', eventPos.set(home.x, home.y, home.z));
      }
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
    case 'round': {
      matchHud.arena = { round: e.round, state: e.state };
      if (e.state === 'freeze') {
        matchHud.toast(
          esc(t('arena.round', { n: e.round, loadout: ARENA_LOADOUT_NAMES[e.loadout] ?? '' })),
          'good',
        );
        sound.play('sfx_ui_flag_good');
        lastAliveSaid = false;
        announcer.say('announcer.roundStart', { n: e.round });
      } else if (e.state === 'live') {
        matchHud.toast(`<b>${esc(t('arena.fight'))}</b>`, 'good');
      } else {
        const won = e.winner === myTeam;
        matchHud.toast(
          esc(
            e.winner === -1
              ? t('arena.draw')
              : won
                ? t('arena.won')
                : t('arena.lost', { team: TEAM_NAMES[e.winner] ?? '' }),
          ),
          e.winner === -1 ? '' : won ? 'good' : 'bad',
        );
        if (e.winner !== -1) sound.play(won ? 'sfx_ui_flag_good' : 'sfx_ui_flag_bad');
        announcer.say(
          e.winner === -1 ? 'announcer.draw' : won ? 'announcer.roundWon' : 'announcer.roundLost',
        );
      }
      break;
    }
    case 'power':
      if (e.team === myTeam) sound.play(e.on ? 'sfx_ui_power_up' : 'sfx_ui_power_down');
      announcer.say(e.on ? 'announcer.generatorUp' : 'announcer.generatorDown');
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
    case 'vehicle': {
      const name = VEHICLE_NAMES[e.kind] ?? 'Vehicle';
      const pose = vehicles.pose(e.id);
      if (e.action === 'spawn') {
        if (e.by === me) {
          matchHud.toast(
            `${name} launched: <span class="key">Shift</span> boost, <span class="key">E</span> exit`,
            'good',
          );
          vehicleHud.showMenu(false);
        }
        if (pose) sound.play('sfx_vehicle_boost', eventPos.set(pose.x, pose.y, pose.z));
      } else {
        const v = vehicles.get(e.id);
        if (pose) {
          eventPos.set(pose.x, pose.y + 1, pose.z);
          fx.explosion(eventPos, 9, v ? v.team : null);
          sound.play('sfx_vehicle_explosion', eventPos);
          if (player && eventPos.distanceTo(camera.position) < 40) rig.kick(18);
        }
        if (v && (v.team === myTeam || e.by === me))
          matchHud.toast(
            v.team === myTeam
              ? `Our ${name} was destroyed`
              : `Enemy ${name} destroyed${e.by === me ? ' by you' : ''}`,
            v.team === myTeam ? 'bad' : 'good',
          );
      }
      break;
    }
    case 'seat':
      if (e.id === me) sound.play('sfx_ui_click');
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

/**
 * Lock warning: an enemy-looking homing missile within 220 m flying at us (or
 * at the vehicle we sit in). The server knows the real target; this is what a
 * pilot can see coming, and it is enough to time a flare.
 */
function missileIncoming(list: readonly NetProjectile[]): boolean {
  if (!player || !player.predictor.sim.combat.alive) return false;
  const st = player.state;
  for (const p of list) {
    if (!(WEAPONS[p.weapon]?.homingDegPerSec ?? 0)) continue;
    const dx = st.px - p.x;
    const dy = st.py + 1 - p.y;
    const dz = st.pz - p.z;
    const d = Math.hypot(dx, dy, dz);
    const sp = Math.hypot(p.vx, p.vy, p.vz);
    if (d < 4 || d > 220 || sp < 1) continue;
    if ((dx * p.vx + dy * p.vy + dz * p.vz) / (d * sp) > 0.9) return true;
  }
  return false;
}

/** Our powered Launch Pad, when we stand on it on foot. */
function padInReach(): boolean {
  if (!player || player.predictor.sim.seat.vid >= 0) return false;
  const st = player.state;
  const pad = StructureTable.rows.LaunchPad!;
  return bases
    .list()
    .some(
      (s) =>
        s.kind === StructureKind.LaunchPad &&
        s.team === myTeam &&
        Math.hypot(s.x - st.px, s.y - st.py, s.z - st.pz) <= pad.range + pad.radius,
    );
}

/** A friendly vehicle with a free seat close enough to get in (for the prompt). */
function vehicleInReach(): string | null {
  if (!player || player.predictor.sim.seat.vid >= 0) return null;
  const st = player.state;
  for (const { net, pose } of vehicles.list()) {
    if (net.team !== myTeam || net.wreck) continue;
    const d = VEHICLES[net.kind]!;
    if (Math.hypot(pose.x - st.px, pose.y - st.py, pose.z - st.pz) > d.length * 0.5 + 4) continue;
    if (net.seats.slice(0, d.seats).some((x) => x < 0)) return VEHICLE_NAMES[net.kind] ?? null;
  }
  return null;
}

/** Vehicles of each kind our team has out (Launch Pad menu shows the limits). */
function teamVehicleCounts(): number[] {
  const out = VEHICLE_NAMES.map(() => 0);
  for (const { net } of vehicles.list()) if (net.team === myTeam && !net.wreck) out[net.kind]!++;
  return out;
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
  if (!controls.locked && !controls.usingPad && !noOverlay) showPause();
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
const flySeconds = Number(params.get('flythrough'));
const flythrough = flySeconds > 0 ? new Flythrough(map, flySeconds) : null;
if (flythrough) spectating = true;
// ?look=yawDeg,pitchDeg sets the starting view direction (screenshots, demos).
const look = params.get('look')?.split(',').map(Number);
if (look && look.length === 2 && look.every(Number.isFinite)) {
  controls.yaw = look[0]! * dmath.DEG2RAD;
  controls.pitch = look[1]! * dmath.DEG2RAD;
}
if (offline && useController) createPlayer(offlineSpawn, 0, false);
debug.aimAtNearest = () => {
  let best = -1;
  let bestD = Infinity;
  let yaw = 0;
  let pitch = 0;
  const eye = camera.position;
  for (const t of players.targets(myTeam)) {
    if (!t.alive) continue;
    const dx = t.x - eye.x;
    const dy = t.y + t.height * 0.5 - eye.y;
    const dz = t.z - eye.z;
    const flat = Math.hypot(dx, dz);
    const d = Math.hypot(flat, dy);
    if (d >= bestD) continue;
    bestD = d;
    best = t.id;
    yaw = Math.atan2(-dx, -dz);
    pitch = Math.atan2(dy, flat);
  }
  if (best >= 0) {
    controls.yaw = yaw;
    controls.pitch = pitch;
  }
  return best;
};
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
  const f = controls.sample(
    spectating ||
      (tuning?.visible ?? false) ||
      menu.visible ||
      vehicleHud.menuOpen ||
      frontEnd.stack.open,
  );
  // ?autofire=<slot> holds the trigger (boot test, demos): headless browsers have no pointer lock.
  if (autofire !== null) f.buttons = withSlot(f.buttons | Btn.Fire, Number(autofire) || 0);
  return f;
}
const autofire = params.get('autofire');

// ---------------------------------------------------------------- network
const defaultServer = `ws://${location.hostname || 'localhost'}:7777`;
/**
 * Online services (Sprint 8): ?services=<url> or VITE_SERVICES_URL at build time. With them the
 * main menu offers sign-in, the server browser and quick play; picking a server reloads the page
 * with ?server=<address>, and every (re)connect fetches a fresh join ticket.
 */
const servicesUrl =
  params.get('services') ??
  ((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SERVICES_URL || '');
const services = servicesUrl ? new ServicesApi(servicesUrl) : null;
/**
 * Browser-hosted matches (Sprint 10): ?host=<code> runs the game server in this tab and
 * invites friends with ?join=<code>; ?host=1 picks a fresh code. Friends connect over WebRTC,
 * introduced by the signalling relay: ?signal=<url> or VITE_SIGNAL_URL at build time.
 */
const signalUrl =
  params.get('signal') ??
  ((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SIGNAL_URL ||
    (isLocalHost(location.hostname)
      ? `ws://${location.hostname || 'localhost'}:8788`
      : PUBLIC_SIGNAL_URL));
function isLocalHost(h: string): boolean {
  return (
    !h ||
    h === 'localhost' ||
    h.startsWith('127.') ||
    h.startsWith('192.168.') ||
    h.startsWith('10.')
  );
}
const joinCode = (() => {
  const c = (params.get('join') ?? '').toUpperCase();
  return CODE_RE.test(c) ? c : '';
})();
const hostCode = (() => {
  if (!params.has('host') || joinCode || offline) return '';
  let c = (params.get('host') ?? '').toUpperCase();
  if (!CODE_RE.test(c)) {
    // A fresh code, kept in the address bar so a reload keeps friends' links working.
    c = newRoomCode();
    params.set('host', c);
    history.replaceState(null, '', `${location.pathname}?${params.toString()}`);
  }
  return c;
})();
let matchHost: MatchHost | null = null;
const inviteUrl = hostCode ? `${location.origin}${location.pathname}?join=${hostCode}` : '';
if (servicesUrl) {
  setOnboardingEndpoint(servicesUrl);
  installCrashReporter(BUILD_VERSION);
}
const sendFeedback = (text: string) =>
  postFeedback(text, {
    build: BUILD_VERSION,
    map: debug.map,
    tier: quality.tier,
    online: conn?.state === 'connected',
    ua: navigator.userAgent.slice(0, 160),
  });
onboarding('session_start', offline ? 'offline' : 'online');
if (routePanel) {
  routePanel.services = services;
  routePanel.refreshBoard();
}
const signInError = services?.takeRedirect() ?? null;
/**
 * The public site (HTTPS, not a local or LAN address) has no dedicated server of its own, and
 * HTTPS pages may not open ws:// sockets: there, play is hosting a match or practice, unless a
 * wss:// server is given.
 */
const publicSite = location.protocol === 'https:' && !isLocalHost(location.hostname);
const savedServer = publicSite
  ? settings.server?.startsWith('wss://')
    ? settings.server
    : ''
  : settings.server || defaultServer;
const serverUrl = params.get('server') ?? (services ? '' : savedServer);
const joining = (() => {
  const p = pendingJoin();
  return services && p && p.address === serverUrl ? p : null;
})();
const playerName =
  params.get('name') ?? (settings.name || `Chick${Math.floor(Math.random() * 900 + 100)}`);
const netConditions = {
  latencyMs: Number(params.get('lag') ?? 0),
  jitterMs: Number(params.get('jitter') ?? 0),
  loss: Number(params.get('loss') ?? 0),
};

/**
 * Swap the world for another map without reloading the page: terrain, dressing,
 * base views, effects in flight, the player's collision world and the cameras.
 */
function setMap(id: string): void {
  if (id === map.def.id) return;
  const t0 = performance.now();
  scene.remove(terrainView.mesh, dressing.root);
  terrainView.mesh.geometry.dispose();
  dressing.root.traverse((o) => {
    if ((o as { geometry?: { dispose(): void } }).geometry) (o as Mesh).geometry.dispose();
  });
  map = loadMap(mapDef(id)!);
  world = worldFromMap(map);
  commandMap.setTerrain(world.terrain.size, (x, z) => world.terrain.sampleSmooth(x, z));
  deployedKey = '';
  theme = themeFor(map.def.theme);
  farmAmbience.enabled = !!theme.scatter.farm;
  applySceneTheme(theme, { fog }, fill, sun);
  matchHud.arena = isArenaMap(map) ? { round: 0, state: 'freeze' } : null;
  terrainView = createTerrain(
    map.terrain,
    sunDir,
    theme,
    map.def.bases.map((b) => b.center),
  );
  terrainView.setSlopeBands(flags.get(FLAG_SLOPE_BANDS.name));
  dressing = createDressing(map, quality.scatter, theme.scatter);
  scene.add(terrainView.mesh, dressing.root);
  bases.clear();
  vehicles.clear();
  combatFx.setWorld(world);
  player?.setWorld(world);
  spectator.terrain = map.terrain;
  rig.terrain = map.terrain;
  TEAM_NAMES = teamNames();
  offlineSpawn = map.spawns.find((s) => s.team === 0)!.position;
  params.set('map', id);
  history.replaceState(null, '', `${location.pathname}?${params.toString()}`);
  debug.map = id;
  debug.mapChanges++;
  matchHud.toast(`Now playing <b>${esc(map.def.name)}</b>`, 'good');
  console.info(`map ${id} loaded in ${(performance.now() - t0).toFixed(0)} ms`);
}

/**
 * Connect only after shaders are compiled and the first frame is drawn. On slow
 * GPUs the first frame can block the main thread for seconds; connecting first
 * would let the server's silence timeout expire before we can say hello.
 */
function connect(): void {
  // Online and not picked through the services: wait in the menu (no server to talk to yet).
  // No server to talk to (online and not picked yet, or the public site): wait in the menu.
  if (!serverUrl && !hostCode && !joinCode) return;
  const ticketFor = joining && !hostCode && !joinCode ? joining : null;
  let dial: Dialer | undefined;
  if (hostCode) {
    const bots = Number(params.get('bots') ?? 8);
    matchHost ??= new MatchHost(
      hostCode,
      {
        mapId: map.def.id,
        bots: Number.isFinite(bots) ? bots : 8,
        maxPlayers: 16,
        // ?range=1: a weapon test range in the browser (dummies to shoot, no match end).
        range: params.has('range'),
      },
      signalUrl,
    );
    const host = matchHost;
    const showHost = () => {
      const s = host.status;
      if (s === 'failed') frontEnd.setHostStatus(`Hosting failed: ${host.error}`, true);
      else if (s === 'signal-down')
        frontEnd.setHostStatus("Can't reach the invite relay: friends can't join right now.", true);
      else if (s === 'starting') frontEnd.setHostStatus('Starting the match...');
      else
        frontEnd.setHostStatus(
          host.peerCount === 0
            ? 'Waiting for friends...'
            : `${host.peerCount} friend${host.peerCount === 1 ? '' : 's'} connected`,
        );
    };
    host.onStatus = showHost;
    showHost();
    dial = () => host.dialLocal();
  } else if (joinCode) {
    dial = () => dialHost(signalUrl, joinCode, (reason) => frontEnd.setError(reason));
  }
  const c = new Connection(
    hostCode ? `host:${hostCode}` : joinCode ? `join:${joinCode}` : serverUrl,
    playerName,
    loadout,
    netConditions,
    ticketFor && services ? async () => (await services.join(ticketFor.server)).ticket : undefined,
    dial,
  );
  c.onWelcome = (w) => {
    menu.disabled = new Set(w.disabledWeapons ?? []);
    disabledVehicles = (w.disabledVehicles ?? []).map((k) => VEHICLE_NAMES[k] ?? '');
    // The server runs another map: switch to it before spawning.
    if (w.mapId !== map.def.id && mapDef(w.mapId)) setMap(w.mapId);
    debug.checksumOk = w.terrainChecksum === map.checksum;
    if (!debug.checksumOk) {
      const msg = `Map mismatch: server ${toHex(w.terrainChecksum)} vs client ${toHex(map.checksum)}. Update your client.`;
      debug.errors.push(msg);
      frontEnd.setError(msg);
    }
    armor = w.armor;
    loadout = w.loadout;
    if (useController) createPlayer(w.spawn, w.team, true);
    // A reconnect starts a new session on the server: say again that voice is on.
    if (voice.enabled) c.send({ t: 'voice', on: true });
    rangeHud.show(!!w.range);
  };
  c.onSnapshot = (s) => {
    players.apply(s.tick, s.players);
    // Deployed walls and pads are part of the movement world: update it before reconciling.
    deployedKey = syncDeployedWorld(world, s.structures, deployedKey);
    // First contact on our sensors: a soft ping.
    const spotted = s.players.filter((p) => p.spotted && p.team !== myTeam).length;
    if (spotted > 0 && spottedCount === 0 && useController) void sound.play('sfx_ui_spotted', null);
    spottedCount = spotted;
    if (s.self && player) player.onServerState(s.self);
    bases.apply(s.structures, s.flags);
    vehicles.apply(s.tick, s.vehicles);
    lockedOn = missileIncoming(s.projectiles);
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
    } else if (r.action === 'vehicle') {
      if (r.ok) vehicleHud.showMenu(false);
      else {
        vehicleHud.note(`Refused: ${r.reason ?? ''}`);
        matchHud.toast(esc(`No vehicle: ${r.reason ?? ''}`), 'bad');
      }
    } else if (r.action === 'chat' || r.action === 'report' || r.action === 'votekick') {
      const text =
        r.action === 'report'
          ? r.ok
            ? 'Report sent to the moderators. Thank you.'
            : `Report not sent: ${r.reason ?? ''}`
          : `${r.action === 'chat' ? 'Chat' : 'Vote kick'}: ${r.reason ?? ''}`;
      if (r.ok && r.action !== 'report') return;
      playersScreen.note(text, !r.ok);
      chat.note(`<i class="${r.ok ? '' : 'bad'}">${esc(text)}</i>`);
    } else if (!r.ok) {
      matchHud.toast(
        esc(`${r.action === 'deploy' ? 'Cannot deploy' : 'Vote refused'}: ${r.reason ?? ''}`),
        'bad',
      );
    }
  };
  c.onMap = (m) => {
    // The match moved to another map: rebuild the world in place. The server keeps us
    // connected and respawns us there; our next state teleports the player.
    if (!mapDef(m.mapId)) {
      debug.errors.push(`Unknown map ${m.mapId}: update your client`);
      return;
    }
    setMap(m.mapId);
    myTeam = m.team;
    debug.checksumOk = m.terrainChecksum === map.checksum;
  };
  c.onRoster = () => players.setRoster(c.roster);
  c.onSocial = (m) => {
    if (m.t === 'chat') chat.add(m);
    else if (m.t === 'quick')
      chat.add({ t: 'chat', from: m.from, text: quickLine(m.key), team: true });
    else if (m.t === 'mark') {
      pings.add(m.x, m.y, m.z, m.kind, players.name(m.from));
      void sound.play('sfx_ui_click', null, { rate: 1.5, gain: 0.7 });
    } else if (m.t === 'votekick') {
      const before = voteBanner.open;
      voteBanner.set(m);
      if (!before && m.target >= 0) {
        const name = c.roster.get(m.target)?.name ?? `#${m.target}`;
        chat.note(`<i>A vote to remove <b>${esc(name)}</b> has started.</i>`);
      }
    } else if (m.t === 'voicePeers') voice.setPeers(m.peers, m.iceServers);
    else void voice.onSignal(m.from, m.kind, m.data);
  };
  c.onEvent = (e) => onGameEvent(e);
  conn = c;
}

// ---------------------------------------------------------------- input / UI
// Front end: main menu at start, pause when the mouse is released mid-game.
const noOverlay = params.has('nooverlay');
const frontEnd = new FrontEnd(settings, {
  offline,
  tier: quality.tier,
  name: playerName,
  server: serverUrl,
  build: `v${BUILD_VERSION}`,
  online: !!services,
  tutorial: tutorialMode,
  hostOnly: publicSite && !serverUrl && !services && !hostCode && !joinCode,
  invite: inviteUrl || undefined,
  joining: joinCode || undefined,
  bindings: controls.bindings,
  tutorialDone: localStorage.getItem(TUTORIAL_DONE_KEY) === '1',
});
frontEnd.onBindings = (b) => (controls.bindings = b);
frontEnd.onLanguage = () => location.reload();
frontEnd.onFeedback = (text) => sendFeedback(text);

// ---------------------------------------------------------------- online and social
const people = {
  me: () => conn?.welcome?.playerId ?? -1,
  roster: () => conn?.roster ?? new Map(),
};
const mutes = new Mutes();
const chat = new ChatBox(people, mutes);
const voteBanner = new VoteBanner(people);
const speaking = new SpeakingStrip(people);
const playersScreen = new PlayersScreen(people, mutes);
const rangeHud = new RangeHud();
document.body.append(chat.root, voteBanner.el.el, speaking.el.el, rangeHud.el.el);
const voice = new Voice(people.me, (to, kind, data) => conn?.send({ t: 'rtc', to, kind, data }));
voice.setVolume(settings.voiceVolume);
mutes.onChange = (id, on) => voice.mute(id, on);
chat.onSend = (text, team) => conn?.send({ t: 'chat', text, team });
// Sprint 9 comms: quick chat (Z), pings (F), command map (M).
const quickChat = new QuickChat();
const pings = new Pings();
const commandMap = new CommandMap();
commandMap.setTerrain(world.terrain.size, (x, z) => world.terrain.sampleSmooth(x, z));
quickChat.onSend = (key) => conn?.send({ t: 'quick', key });
commandMap.onPing = (x, z, danger) =>
  conn?.send({
    t: 'mark',
    x,
    y: world.terrain.sampleSmooth(x, z),
    z,
    kind: danger ? 'danger' : 'here',
  });
// Quick chat takes the number keys while open (before the game sees them).
addEventListener(
  'keydown',
  (e) => {
    if (quickChat.key(e.code)) {
      e.preventDefault();
      e.stopPropagation();
    } else if (commandMap.open && e.code === 'Escape') {
      commandMap.toggle(false);
      e.stopPropagation();
    }
  },
  true,
);
/** Ping where we aim: an enemy within 4 degrees, else the ground (800 m at most). */
function pingAim(): void {
  if (!player || !conn?.welcome) return;
  const st = player.state;
  const [lx, ly, lz] = viewDir(controls.yaw, controls.pitch);
  const ey = st.py + player.params.eyeHeight;
  for (const p of players.targets(players.myTeam)) {
    const dx = p.x - st.px;
    const dy = p.y + p.height * 0.5 - ey;
    const dz = p.z - st.pz;
    const d = Math.hypot(dx, dy, dz);
    if (p.alive && d > 1 && d < 400 && (dx * lx + dy * ly + dz * lz) / d >= ASSIST_CONE) {
      conn.send({ t: 'mark', x: p.x, y: p.y, z: p.z, kind: 'enemy' });
      return;
    }
  }
  for (let d = 2; d < 800; d += 2) {
    const x = st.px + lx * d;
    const y = ey + ly * d;
    const z = st.pz + lz * d;
    const g = world.terrain.sampleSmooth(x, z);
    if (y <= g) {
      conn.send({ t: 'mark', x, y: g, z, kind: 'here' });
      return;
    }
  }
}
chat.onClose = () => {
  if (!document.pointerLockElement && !frontEnd.stack.open && !controls.usingPad)
    void canvas.requestPointerLock();
};
playersScreen.onReport = (target, reason) => conn?.send({ t: 'report', target, reason });
playersScreen.onVoteKick = (target) => conn?.send({ t: 'votekick', target, yes: true });
playersScreen.onBack = () => frontEnd.stack.pop();
frontEnd.onPlayers = () => frontEnd.stack.push(playersScreen.screen);

/** Voice follows the setting: ask for the microphone, then tell the server. */
async function syncVoice(): Promise<void> {
  if (settings.voice && !voice.enabled) {
    try {
      await voice.enable();
      conn?.send({ t: 'voice', on: true });
    } catch {
      settings.voice = false;
      saveSettings(settings);
      matchHud.toast('Team voice needs the microphone: allow it in the browser to talk', 'bad');
    }
  } else if (!settings.voice && voice.enabled) {
    voice.disable();
    conn?.send({ t: 'voice', on: false });
  }
}

const onlineMenu = services ? new OnlineMenu(services, playerName) : null;
if (onlineMenu) {
  onlineMenu.onJoin = (p) => {
    rememberJoin(p);
    params.set('server', p.address);
    location.search = params.toString();
  };
  onlineMenu.usingPad = () => controls.usingPad;
  frontEnd.onOnline = () => frontEnd.stack.push(onlineMenu.screen);
  // Back from a provider's sign-in page: straight to the online screen.
  if (signInError !== null || services!.signedIn) {
    if (signInError) frontEnd.setError(`Sign-in failed: ${signInError}`);
    if (!joining) frontEnd.stack.push(onlineMenu.screen);
  }
}
if (services && serverUrl && !joining) forgetJoin();

// Chat, vote and push-to-talk keys: straight from the keyboard, never while typing in a field.
const typingInField = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.isContentEditable);
addEventListener('keydown', (e) => {
  if (e.repeat || typingInField(e.target) || conn?.state !== 'connected') return;
  if (e.code === 'F8') rangeHud.reset();
  if (e.code === settings.pushToTalk && voice.enabled) {
    voice.setTalking(true);
    e.preventDefault();
    return;
  }
  if (frontEnd.stack.open || menu.visible) return;
  if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'KeyY') {
    chat.open(e.code === 'KeyY');
    e.preventDefault();
  } else if ((e.code === 'F9' || e.code === 'F10') && voteBanner.open && !voteBanner.voted) {
    const v = voteBanner.open;
    if (v.target !== people.me()) {
      conn.send({ t: 'votekick', target: v.target, yes: e.code === 'F9' });
      voteBanner.voted = true;
      voteBanner.update();
    }
  }
});
addEventListener('keyup', (e) => {
  if (e.code === settings.pushToTalk) voice.setTalking(false);
});
addEventListener('blur', () => voice.setTalking(false));
setInterval(() => {
  chat.update();
  voteBanner.update();
  rangeHud.update();
  voice.update();
  speaking.update(voice.speaking, voice.enabled && voice.talking);
  debug.online = {
    team: conn?.welcome ? myTeam : -1,
    chat: chat.lines.map((l) => l.html.replace(/<[^>]+>/g, '')),
    voice: voice.states(),
    voiceOn: voice.enabled,
    range: !!conn?.welcome?.range,
  };
}, 200);
frontEnd.stack.onSound = (kind) =>
  void sound.play('sfx_ui_click', null, {
    rate: kind === 'move' ? 1.25 : kind === 'back' ? 0.8 : 1,
    gain: kind === 'move' ? 0.5 : 1,
  });
frontEnd.stack.onChange = (top) => {
  // Menu music on the main menu (and screens above it) while not in a match.
  if (frontEnd.stack.has('main') && conn?.state !== 'connected') music.startMenu();
  else if (!top) music.stop();
  debug.ui.screen = top?.name ?? '';
  document.body.classList.toggle('in-menu', frontEnd.stack.has('main'));
};
debug.ui.screen = frontEnd.stack.top?.name ?? '';
document.body.classList.toggle('in-menu', true);
if (noOverlay) frontEnd.stack.clear();
/** Leave the menus and take the mouse (call from a click or key: pointer lock wants a gesture). */
function play(): void {
  frontEnd.stack.clear();
  startAudio();
  if (!controls.usingPad) void canvas.requestPointerLock();
}
frontEnd.onPlay = () => {
  const name = frontEnd.name;
  const server = offline ? serverUrl : frontEnd.server || defaultServer;
  // Hosting or joining a friend: the name applies from the next connection; stay put.
  if (hostCode || joinCode) {
    if (name && name !== playerName) {
      params.set('name', name);
      history.replaceState(null, '', `${location.pathname}?${params.toString()}`);
    }
    play();
    return;
  }
  // A new name or server needs a new connection: reload with them (the map changes in place).
  if (!offline && ((name && name !== playerName) || server !== serverUrl)) {
    if (name) params.set('name', name);
    params.set('server', server);
    location.search = params.toString();
    return;
  }
  play();
};
frontEnd.onTutorial = () => {
  params.set('tutorial', '1');
  params.delete('map');
  location.search = params.toString();
};
frontEnd.onTrials = (course) => {
  params.delete('tutorial');
  params.set('offline', '1');
  params.set('map', course);
  location.search = params.toString();
};
frontEnd.onHost = () => {
  params.delete('offline');
  params.delete('tutorial');
  params.delete('server');
  params.delete('join');
  params.set('host', '1');
  location.search = params.toString();
};
frontEnd.onInvite = () => {
  void navigator.clipboard?.writeText(inviteUrl).then(
    () => matchHud.toast('Invite link copied: send it to your friends', 'good'),
    () => matchHud.toast(`Invite link: ${esc(inviteUrl)}`, 'good'),
  );
};
frontEnd.onPractice = () => {
  if (offline) params.delete('offline');
  else params.set('offline', '1');
  location.search = params.toString();
};
frontEnd.onResume = play;
frontEnd.onLoadout = () => {
  frontEnd.stack.clear();
  openMenu(stationInReach());
};
frontEnd.onMainMenu = () => frontEnd.showMain();
frontEnd.onRestart = () => location.reload();
frontEnd.onSetting = (s, key) => applySettings(s, key);
function applySettings(s: Settings, key?: keyof Settings): void {
  controls.sensitivity = spectator.sensitivity = 0.0022 * s.sensitivity;
  controls.invertY = spectator.invertY = s.invertY;
  rig.baseFov = s.fov;
  if (spectating || !player) {
    camera.fov = s.fov;
    camera.updateProjectionMatrix();
  }
  sound.settings = { master: s.master, sfx: s.sfx, ui: s.ui, ambience: s.ambience };
  sound.applySettings();
  hints.show(s.hints && !offline);
  if (key === 'quality' && s.quality) saveQuality(s.quality as QualityTier);
  if (key === 'voice') void syncVoice();
  if (key === 'voiceVolume') voice.setVolume(s.voiceVolume);
  // Sprint 9: accessibility and HUD.
  music.setVolume(s.music); // through the master bus
  announcer.volume = s.announcer * s.master;
  announcer.subtitles = s.subtitles;
  rig.reducedMotion = s.reducedMotion;
  document.body.classList.toggle('reduced-motion', s.reducedMotion);
  canvas.style.filter = colorBlindFilter(s.colorBlind);
  crosshair.innerHTML = crosshairSvg(s.crosshair);
  const root = document.documentElement.style;
  root.setProperty('--hud-scale', String(s.hudScale));
  root.setProperty('--hud-opacity', String(s.hudOpacity));
  document.body.classList.toggle('no-killfeed', !s.hudKillFeed);
  document.body.classList.toggle('no-compass', !s.hudCompass);
  document.body.classList.toggle('no-speed', !s.hudSpeed);
}
/**
 * Aim assist (controller only, controller-pool servers only): the right stick slows by up to
 * 60% while an enemy is within 4 degrees of the crosshair. Never on mouse.
 */
const ASSIST_CONE = Math.cos((4 * Math.PI) / 180);
controls.aimFriction = () => {
  if (!settings.aimAssist || !controls.usingPad || conn?.welcome?.inputPool !== 'controller')
    return 0;
  const st = player?.state;
  if (!st || spectating) return 0;
  const [lx, ly, lz] = viewDir(controls.yaw, controls.pitch);
  const ey = st.py + player!.params.eyeHeight;
  let best = 0;
  for (const p of players.targets(players.myTeam)) {
    if (!p.alive) continue;
    const dx = p.x - st.px;
    const dy = p.y + p.height * 0.5 - ey;
    const dz = p.z - st.pz;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1 || d > 150) continue;
    const c = (dx * lx + dy * ly + dz * lz) / d;
    if (c >= ASSIST_CONE) best = Math.max(best, (c - ASSIST_CONE) / (1 - ASSIST_CONE));
  }
  return 0.6 * best;
};
const hints = bind(
  h('div', {
    id: 'hud-hints',
    html: '<span class="key">B</span> loadout · <span class="key">Tab</span> scores · <span class="key">Q</span> deploy · <span class="key">Esc</span> pause',
  }),
);
document.body.appendChild(hints.el);
applySettings(settings);
document.addEventListener('pointerdown', () => startAudio());
document.addEventListener('pointerlockchange', () => {
  if (controls.locked) frontEnd.stack.clear();
  else if (!noOverlay && !frontEnd.stack.open && !menu.visible && !(tuning?.visible ?? false))
    showPause();
});
function showPause(): void {
  const online = conn?.state === 'connected';
  frontEnd.showPause(
    online
      ? `${esc(map.def.name)} · ${players.count + 1} players`
      : offline
        ? `Practice · ${esc(map.def.name)}`
        : esc(conn?.state ?? 'loading'),
    online && !!player,
  );
}
canvas.addEventListener('click', () => {
  if (frontEnd.stack.open || menu.visible || (tuning?.visible ?? false)) return;
  startAudio();
  void canvas.requestPointerLock();
});

function handleKeys(): void {
  // The front end takes every key while a screen is up.
  if (frontEnd.stack.open) {
    // Keyboard reaches the menus directly; controllers come from the pad poll.
    for (const code of controls.pressed) if (code.startsWith('Pad')) frontEnd.stack.key(code);
    controls.pressed.clear();
    return;
  }
  // Controller Start pauses (the pause screen has the loadout).
  if (controls.take('Pad9') && !menu.visible) {
    showPause();
    controls.pressed.clear();
    return;
  }
  // Menus take their keys first (keyboard and controller).
  for (const code of [...controls.pressed]) {
    if (menu.key(code) || matchHud.voteKey(code, conn?.welcome?.mapPool ?? []))
      controls.pressed.delete(code);
  }
  if (vehicleHud.menuOpen) {
    for (let k = 0; k < VEHICLE_NAMES.length; k++)
      if (controls.take(`Digit${k + 1}`)) {
        conn?.send({ t: 'vehicle', kind: k });
        vehicleHud.note(`Requesting a ${VEHICLE_NAMES[k]}…`);
      }
    if (controls.take('Escape') || controls.takeAction('use') || !padInReach())
      vehicleHud.showMenu(false);
  } else if (
    !menu.visible &&
    player &&
    conn &&
    padInReach() &&
    (controls.takeAction('use') || controls.take('Pad2'))
  ) {
    vehicleHud.showMenu(true, disabledVehicles, teamVehicleCounts());
  }
  debug.vehicles.menuOpen = vehicleHud.menuOpen;
  if (!menu.visible && player && conn) {
    if (controls.takeAction('loadout')) openMenu(stationInReach());
    if ((controls.takeAction('use') || controls.take('Pad2')) && stationInReach()) openMenu(true);
    if (controls.takeAction('deploy') || controls.take('Pad4')) conn.send({ t: 'deploy' });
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
  if (controls.takeAction('view')) rig.toggle();
  if (quickChat.open && controls.usingPad) {
    // Controller: D-pad up cycles the lines, D-pad down sends.
    if (controls.take('Pad12')) quickChat.next();
    if (controls.take('Pad13')) quickChat.sendSelected();
  } else if (controls.takeAction('quickChat') && conn?.welcome) quickChat.toggle();
  if (controls.takeAction('ping')) pingAim();
  if (controls.takeAction('map')) {
    commandMap.toggle();
    if (commandMap.open) document.exitPointerLock();
  }
  if (controls.takeAction('respawn')) respawn();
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
  const phase = m?.phase ?? '';
  if (phase !== lastPhase) {
    if (phase === 'playing' && lastPhase === 'warmup') {
      music.sting();
      announcer.say('announcer.matchStart');
    } else if (phase === 'ended' && lastPhase) {
      const w = m?.winner ?? -1;
      announcer.say(
        w === -1 ? 'announcer.draw' : w === myTeam ? 'announcer.victory' : 'announcer.defeat',
      );
    }
    lastPhase = phase;
  }
  const yaw = spectating ? spectator.yaw : controls.yaw;
  matchHud.updateCompass(
    yaw,
    spectating ? camera.position.x : st.px,
    spectating ? camera.position.z : st.pz,
    [...MatchHud.markers(bases.flagStates(), bases.list(), myTeam), ...pings.compass()],
  );
  pings.update(camera, camera.position, innerWidth, innerHeight);
  if (commandMap.open) {
    const icons: MapIcon[] = [];
    for (const s of bases.list())
      icons.push({ x: s.x, z: s.z, color: s.team === myTeam ? '#19c8ff' : '#ff8a1f', r: 3 });
    for (const p of players.team(myTeam)) icons.push({ x: p.x, z: p.z, color: '#19c8ff', r: 5 });
    for (const f of bases.flagStates())
      icons.push({ x: f.x, z: f.z, color: f.team === myTeam ? '#19c8ff' : '#ff8a1f', glyph: '⚑' });
    for (const p of pings.compass()) icons.push({ x: p.x, z: p.z, color: p.color, glyph: p.glyph });
    commandMap.draw(icons, { x: st.px, z: st.pz, yaw: controls.yaw });
  }
  matchHud.updateDamage(dt, yaw);
  const carrying = bases
    .flagStates()
    .some((f) => f.state === FlagState.Carried && f.carrier === conn!.welcome!.playerId);
  matchHud.setPrompt(
    menu.visible
      ? ''
      : vehicleHud.menuOpen
        ? ''
        : padInReach()
          ? '<span class="key">E</span> Launch Pad: pick a vehicle'
          : vehicleInReach()
            ? `<span class="key">E</span> get in the ${vehicleInReach()}`
            : stationInReach()
              ? '<span class="key">E</span> change loadout here'
              : carrying
                ? 'You have the golden egg: get it home!'
                : '',
  );
  const showBoard = controls.down('scores') || controls.padHeld(8) || m?.phase === 'ended';
  const pool = conn!.welcome!.mapPool;
  matchHud.showScoreboard(
    showBoard,
    conn!.scores?.rows ?? [],
    conn!.roster,
    conn!.welcome!.playerId,
    TEAM_NAMES,
    m?.captures ?? [0, 0],
  );
  matchHud.showVote(m, pool, (id) => mapDef(id)?.name ?? id);
  debug.match.phase = m?.phase ?? '';
  debug.match.captures = m?.captures ?? [0, 0];
  debug.match.power = m?.power ?? [true, true];
  debug.match.structures = bases.list().length;
  debug.match.flags = bases.flagStates().length;
}

const speedEl = bind($('hud-speed'));
const energyEl = bind($('hud-energy-fill'));
const modeEl = bind($('hud-mode'));
const statsEl = bind($('hud-stats'));
const netEl = bind($('hud-net'));
function updateHud(): void {
  const p = camera.position;
  const slope = map.terrain.slope(p.x, p.z) * dmath.RAD2DEG;
  const ground = p.y - map.terrain.sample(p.x, p.z);
  statsEl.text(
    `${debug.fps} fps · ${map.def.name} · pos ${p.x.toFixed(0)}, ${p.y.toFixed(0)}, ${p.z.toFixed(0)} · ` +
      `${ground.toFixed(0)} m above ground · slope ${slope.toFixed(0)}°` +
      (spectating
        ? ` · free cam ${spectator.speed.toFixed(0)} m/s`
        : ` · ${armor}${tuned ? ' (tuned)' : ''}`),
  );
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
  netEl.html(net);
  // Developer readouts: on the public site only with net stats on (F2) or when something's wrong.
  const dev = !publicSite || flags.get(FLAG_NET_STATS.name);
  statsEl.show(dev);
  netEl.show(dev || (!!conn && conn.state !== 'connected'));
  frontEnd.setStatus(
    offline
      ? `Practice offline · ${map.def.name}`
      : conn?.state === 'connected'
        ? `Connected to ${serverUrl} · ${map.def.name} · ${players.count + 1} players`
        : conn?.state === 'rejected'
          ? `Rejected: ${conn.rejectReason}`
          : services && !serverUrl
            ? 'Play online to sign in and pick a match'
            : `Connecting to ${serverUrl}…`,
    conn?.state === 'rejected' || conn?.state === 'offline',
  );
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
const ZERO = new Vector3();
const vel = new Vector3();
const nozzle = new Vector3();
let fpsFrames = 0;
let backdropSkip = 0;
let fpsTime = 0;
function frame(): void {
  setLodViewer(camera.position, camera);
  const dt = Math.min(clock.getDelta(), 0.1);
  perf?.beginFrame();
  controls.pollPad(dt, menu.visible || (tuning?.visible ?? false) || frontEnd.stack.open);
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
    if (ev.jumped) {
      sound.play('sfx_jump', feet);
      if (armor === 'Light') sound.play('sfx_wing_flap', feet);
    }
    // A launch while standing on a jump pad: the pad's boing.
    if (
      ev.launched &&
      world.pads?.some((p) => Math.hypot(p.x - st.px, p.z - st.pz) < p.r + 1 && st.py < p.y + 4)
    )
      sound.play('sfx_jump_pad', feet);
    // Footsteps while walking, faster with speed.
    if (st.mode === MoveMode.Walking && vel.length() > 1.5) {
      stepClock -= dt * Math.min(3.2, 1 + vel.length() * 0.25);
      if (stepClock <= 0) {
        stepClock = 0.5;
        sound.play(theme.scatter.farm ? 'sfx_footstep_grass' : 'sfx_footstep', feet);
        if (armor === 'Heavy') sound.play('sfx_hoof_clop', feet);
      }
    }
    const jetting = st.mode === MoveMode.Jetting;
    // Seated: the vehicle we drive comes from our prediction; other seats ride the drawn vehicle.
    const seat = player.predictor.sim.seat;
    const ownVeh = player.renderVehicle();
    vehicles.ownId = ownVeh ? seat.vid : -1;
    const seatedIn = seat.vid >= 0 ? vehicles.get(seat.vid) : null;
    const seatedPose = seat.vid >= 0 ? (ownVeh ? null : vehicles.pose(seat.vid)) : null;
    if (seat.vid >= 0 && (ownVeh || seatedPose)) {
      const vp = ownVeh
        ? { x: ownVeh.px, y: ownVeh.py, z: ownVeh.pz, vx: ownVeh.vx, vy: ownVeh.vy, vz: ownVeh.vz }
        : seatedPose!;
      const kind = ownVeh ? ownVeh.kind : (seatedIn?.kind ?? 0);
      const d = VEHICLES[kind]!;
      feet.set(vp.x, vp.y + d.height * 0.6, vp.z);
      vel.set(vp.vx, vp.vy, vp.vz);
      if (!spectating)
        rig.updateVehicle(
          dt,
          feet,
          vel,
          controls.yaw,
          controls.pitch,
          4 + d.length * 1.2,
          1.2 + d.height,
        );
      if (!ownVeh) vehicles.seat(conn?.welcome?.playerId ?? -2, feet);
    } else if (!spectating) {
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
    audio.update(vel.length(), jetting && seat.vid < 0);
    // Engines: ours (load = throttle) and the nearest other vehicle.
    let near: { kind: number; speed: number; distance: number } | null = null;
    for (const { net, pose } of vehicles.list()) {
      if (net.id === seat.vid || net.wreck) continue;
      const dist = Math.hypot(
        pose.x - camera.position.x,
        pose.y - camera.position.y,
        pose.z - camera.position.z,
      );
      if (!near || dist < near.distance)
        near = { kind: net.kind, speed: Math.hypot(pose.vx, pose.vy, pose.vz), distance: dist };
    }
    audio.vehicles(
      seat.vid >= 0 && seatedIn
        ? {
            kind: seatedIn.kind,
            speed: vel.length(),
            load: ownVeh && player.lastInput ? Math.abs(player.lastInput.moveY) / 127 : 0.4,
            boost: seatedIn.boosting,
          }
        : null,
      near,
    );
    const myId = conn?.welcome?.playerId ?? -2;
    vehicleHud.update(
      dt,
      seat.vid >= 0 ? seatedIn : null,
      seat.slot,
      myId,
      (id) => players.name(id),
      ownVeh ? { energy: ownVeh.energy, health: ownVeh.health, flares: ownVeh.flares } : null,
      vel.length(),
      lockedOn,
    );
    hud.setSeated(seat.vid >= 0);
    debug.vehicles.count = vehicles.count;
    debug.vehicles.vid = seat.vid;
    debug.vehicles.slot = seat.slot;
    debug.vehicles.kind = seatedIn?.kind ?? -1;
    const cb = player.predictor.sim.combat;
    const mySeat = seat.vid >= 0 && seatedIn ? SEATS[seatedIn.kind]![seat.slot] : null;
    const showSelf =
      (spectating || rig.mode === 'third' || seat.vid >= 0) &&
      cb.alive &&
      (seat.vid < 0 || !!mySeat?.exposed);
    weaponView.visible = !spectating && rig.mode === 'first' && cb.alive && seat.vid < 0;
    const spinUp = WEAPONS[cb.weapon]?.spinUpTicks ?? 0;
    if (spinUp > 0) weaponView.spinning(cb.spin / spinUp);
    weaponView.update(dt, cb.weapon, cb.switchTicks > 0, vel.length(), st.grounded);
    hud.update(dt, cb, player.maxHealth, TICK_RATE, killerName);
    // Seeker: the crosshair locks when an enemy is inside the missile's cone and range.
    const seeker = WEAPONS[cb.weapon]!;
    let locked = false;
    if (cb.alive && !spectating && seeker.homingDegPerSec > 0) {
      const [lx, ly, lz] = viewDir(quantizeYaw(controls.yaw), quantizePitch(controls.pitch));
      const ex = st.px;
      const ey = st.py + player.params.eyeHeight;
      const ez = st.pz;
      const cone = Math.cos((seeker.lockConeDeg * Math.PI) / 180);
      for (const t of players.targets(players.myTeam)) {
        if (!t.alive) continue;
        const dx = t.x - ex;
        const dy = t.y + t.height * 0.5 - ey;
        const dz = t.z - ez;
        const d = Math.hypot(dx, dy, dz);
        if (d > 1 && d < seeker.lockRange && (dx * lx + dy * ly + dz * lz) / d >= cone) {
          locked = true;
          break;
        }
      }
    }
    crosshair.classList.toggle('locked', locked);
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
      selfAvatar.pose(
        seat.vid >= 0 ? (ownVeh?.yaw ?? seatedPose?.yaw ?? controls.yaw) : controls.yaw,
        seat.vid >= 0 ? MoveMode.Walking : st.mode,
        seat.vid >= 0 ? ZERO : vel,
        dt,
      );
      if (showSelf && seat.vid < 0 && st.mode === MoveMode.Skiing)
        fx.spray(feet, vel, vel.length());
      if (jetting && showSelf && seat.vid < 0) {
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
    speedEl.text(kmh.toFixed(0));
    energyEl
      .style('width', `${((100 * st.energy) / player.params.energyMax).toFixed(1)}%`)
      .cls('low', st.energy < player.params.energyMax * 0.2);
    modeEl.text(
      seatedIn
        ? mySeat?.role === SeatRole.Driver
          ? 'Driving'
          : 'Riding'
        : (MODE_NAMES[st.mode] ?? ''),
    );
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
  if (spectating && !flythrough) spectator.update(dt);
  updateMatchHud(dt);
  routePanel?.update(dt);
  tutorial?.update(dt);
  players.update(dt);
  vehicles.update(dt, players.renderTick(), player ? player.renderVehicle() : null);
  players.placeSeated((id, out) => vehicles.seat(id, out));
  vehicles.face(camera);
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
  if (flythrough) {
    flythrough.update(camera);
    debug.perf = { ...perf!.summary(), progress: flythrough.progress, done: flythrough.done };
  }
  sound.updateListener(camera);
  if (conn?.state === 'connected' || offline) farmAmbience.update(dt, camera.position);
  // Before a match, the menus sit over a still backdrop: draw it at a quarter of the frame
  // rate. Saves power on menu screens and keeps the menus responsive on slow GPUs (a busy
  // main thread delays every click and request). Menus over a running match stay full rate.
  const backdrop = frontEnd.stack.open && conn?.state !== 'connected' && !flythrough;
  if (!backdrop || ++backdropSkip % 4 === 0) {
    perf?.beginRender();
    post.render();
  }
  perf?.endFrame();

  fpsFrames++;
  fpsTime += dt;
  if (fpsTime >= 0.5) {
    debug.fps = Math.round(fpsFrames / fpsTime);
    fpsFrames = 0;
    fpsTime = 0;
    updateHud();
  }
  debug.frames++;
  debug.audio.started = sound.ctx !== null;
  debug.audio.voices = sound.activeVoices;
  debug.audio.played = [...sound.played.values()].reduce((x, y) => x + y, 0);
  debug.ui.hudWrites = Bound.writes;
  debug.ready = true;
  requestAnimationFrame(frame);
}

// Warm up: compile every shader, draw the first frame, then connect.
void renderer.compileAsync(scene, camera).then(() => {
  requestAnimationFrame(() => {
    frame();
    if (!offline) requestAnimationFrame(() => connect());
    if (!offline && settings.voice) void syncVoice();
  });
});
