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
  DEFAULT_LOADOUT,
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
  armorCombat,
  dequantizeYaw,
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
  type ArmorClass,
  type GameEvent,
  type MoveState,
  type Shot,
} from '@spectrum/core';
import { Palette } from './render/palette.js';
import { createSky } from './render/sky.js';
import { createTerrain } from './render/terrain.js';
import { createBlocks } from './render/blocks.js';
import { PlayerViews } from './render/players.js';
import { Spectator } from './spectator.js';
import { Connection } from './net/connection.js';
import { Controls } from './input/controls.js';
import { LocalPlayer } from './player/localPlayer.js';
import { CameraRig } from './player/cameraRig.js';
import { Avatar } from './render/avatar.js';
import { JetFx } from './render/jetFx.js';
import { WindAudio } from './audio/wind.js';
import { TuningConsole } from './ui/tuning.js';
import { RoutePanel } from './ui/routePanel.js';
import { DebugOverlay } from './ui/debugOverlay.js';
import { CombatFx } from './render/combatFx.js';
import { WeaponView } from './render/weaponView.js';
import { CombatHud } from './ui/combatHud.js';
import { NetOverlay } from './ui/netOverlay.js';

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
  errors: [],
  flags,
};
window.__spectrum = debug;
addEventListener('error', (e) => debug.errors.push(String(e.message)));

const $ = (id: string) => document.getElementById(id)!;
$('hud-build').textContent = `v${BUILD_VERSION}`;

// ---------------------------------------------------------------- renderer
// Scalability preset (?quality=low|high). Sprint 5 expands this to Low/Medium/High/Epic.
const lowQuality = params.get('quality') === 'low';
const canvas = $('game') as HTMLCanvasElement;
const renderer = new WebGLRenderer({
  canvas,
  antialias: !lowQuality,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(lowQuality ? 1 : Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = !lowQuality;
renderer.shadowMap.type = PCFSoftShadowMap;

const scene = new Scene();
scene.fog = new FogExp2(Palette.fog, 0.00055);
const camera = new PerspectiveCamera(80, innerWidth / innerHeight, 0.1, 6000);
scene.add(camera); // parent of the first-person weapon

const sunDir = new Vector3(0.45, 0.7, 0.3).normalize();
const sky = createSky(sunDir);
scene.add(sky);
scene.add(new HemisphereLight(Palette.skyHorizon, Palette.skyGround, 1.1));
const sun = new DirectionalLight(Palette.sun, 2.6);
sun.castShadow = !lowQuality;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera;
sc.left = sc.bottom = -160;
sc.right = sc.top = 160;
sc.near = 10;
sc.far = 1200;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);

// ---------------------------------------------------------------- world
const TICK_RATE = 60;
const mapId = params.get('map') ?? 'test_terrain';
const map = loadMap(Maps[mapId] ?? Maps.test_terrain!);
const world = worldFromMap(map);
const terrainView = createTerrain(map.terrain);
terrainView.setSlopeBands(flags.get(FLAG_SLOPE_BANDS.name));
scene.add(terrainView.mesh, createBlocks(map.blocks));
const jetFx = new JetFx();
scene.add(jetFx.points);
const players = new PlayerViews(TICK_RATE, jetFx);
scene.add(players.root);
const combatFx = new CombatFx(jetFx, world);
scene.add(combatFx.root);
const weaponView = new WeaponView(camera);
const hud = new CombatHud(DEFAULT_LOADOUT);
const netOverlay = new NetOverlay();
netOverlay.setVisible(flags.get(FLAG_NET_OVERLAY.name));
let myTeam: 0 | 1 = 0;
let killerName = '';

// ---------------------------------------------------------------- player
const useController = flags.get(FLAG_NEW_SKI.name);
const offline = params.has('offline');
const armorParam = params.get('armor') as ArmorClass | null;
let armor: ArmorClass = armorParam && ARMOR_CLASSES.includes(armorParam) ? armorParam : 'Medium';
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
    armorMovement(armor),
    world,
    spawn,
    TICK_RATE,
    armorCombat(armor).health,
    conn?.welcome?.playerId ?? 0,
    online ? (frames) => conn?.sendInputs(frames, players.renderTick()) : null,
    {
      onTick: (input, state) => {
        routePanel?.tick(input, state, speedOf(state), armor, tuned);
        combatFx.stepPredicted(players.targets(myTeam), 1 / TICK_RATE);
      },
      onShots: (shots) => onShots(shots),
      onTeleport: (state) => startAttempt(state),
    },
  );
  myTeam = team;
  hud.setVisible(true);
  if (selfAvatar) scene.remove(selfAvatar.root);
  selfAvatar = new Avatar(team, armor, null);
  scene.add(selfAvatar.root);
  startAttempt(player.state);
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
        combatFx.tracer(eventPos, traceEnd.set(e.x, e.y, e.z));
      }
      break;
    case 'hit':
      if (e.a === me && e.v !== me) {
        hud.hit(false, e.direct);
        debug.combat.hits++;
      }
      if (e.v === me) hud.damaged(e.dmg);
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
  }
}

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
  const f = controls.sample(spectating || (tuning?.visible ?? false));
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
  const c = new Connection(serverUrl, playerName, armor, netConditions);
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
    if (useController) createPlayer(w.spawn, w.team, true);
  };
  c.onSnapshot = (s) => {
    players.apply(s.tick, s.players);
    if (s.self && player) player.onServerState(s.self);
    combatFx.applySnapshot(s.tick, s.projectiles, c.welcome?.playerId ?? -1);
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
    controls.locked || params.has('nooverlay') || (tuning?.visible ?? false),
  ),
);
canvas.addEventListener('click', () => {
  if (!controls.locked && !params.has('nooverlay')) return;
  audio.start();
  void canvas.requestPointerLock();
});

function handleKeys(): void {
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
  if (e.code.startsWith('F') && e.code.length <= 3) e.preventDefault();
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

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
    hud.update(dt, cb, armorCombat(armor).health, TICK_RATE, killerName);
    if (selfAvatar) {
      selfAvatar.root.visible = showSelf;
      selfAvatar.root.position.copy(feet);
      selfAvatar.pose(controls.yaw, jetting, st.mode === MoveMode.Skiing, dt);
      if (jetting && showSelf) {
        for (const n of selfAvatar.nozzles) {
          n.getWorldPosition(nozzle);
          jetFx.emit(nozzle, vel, 2);
        }
      }
    }
    if (ghostAvatar && routePanel?.ghost) {
      const g = routePanel.ghost.state;
      ghostAvatar.root.visible = !routePanel.ghost.done;
      ghostAvatar.root.position.set(g.px, g.py, g.pz);
      ghostAvatar.pose(
        Math.atan2(-g.vx, -g.vz),
        g.mode === MoveMode.Jetting,
        g.mode === MoveMode.Skiing,
        dt,
      );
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
  routePanel?.update(dt);
  players.update(dt);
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
  jetFx.update(dt);
  // Keep the shadow frustum centred on the camera for crisp nearby shadows.
  sun.target.position.copy(camera.position);
  sun.position.copy(camera.position).addScaledVector(sunDir, 500);
  sky.position.copy(camera.position);
  (sky.material as unknown as { uniforms: { uTime: { value: number } } }).uniforms.uTime.value +=
    dt;
  renderer.render(scene, camera);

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
