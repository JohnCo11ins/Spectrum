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
  BUILD_VERSION,
  FLAG_NET_STATS,
  FLAG_SLOPE_BANDS,
  Flags,
  Maps,
  dmath,
  loadMap,
  toHex,
} from '@spectrum/core';
import { Palette } from './render/palette.js';
import { createSky } from './render/sky.js';
import { createTerrain } from './render/terrain.js';
import { createBlocks } from './render/blocks.js';
import { PlayerViews } from './render/players.js';
import { Spectator } from './spectator.js';
import { Connection } from './net/connection.js';

/** State exposed for automated boot tests and the dev console. */
interface DebugHandle {
  ready: boolean;
  connected: boolean;
  checksumOk: boolean | null;
  fps: number;
  frames: number;
  remotePlayers: number;
  connState: string;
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
  rejectReason: '',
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
const map = loadMap(Maps.test_terrain!);
const terrainView = createTerrain(map.terrain);
terrainView.setSlopeBands(flags.get(FLAG_SLOPE_BANDS.name));
scene.add(terrainView.mesh, createBlocks(map.blocks));
const players = new PlayerViews();
scene.add(players.root);

const spectator = new Spectator(camera, map.terrain, canvas);
const firstSpawn = map.spawns[0]!.position;
camera.position.set(firstSpawn[0] + 60, firstSpawn[1] + 45, firstSpawn[2] - 90);
spectator.yaw = Math.PI * 0.85;
spectator.pitch = -0.32;
// ?cam=x,y,z,yawDeg,pitchDeg opens a fixed viewpoint (screenshots, bug reports, design reviews).
const cam = params.get('cam')?.split(',').map(Number);
if (cam && cam.length === 5 && cam.every(Number.isFinite)) {
  camera.position.set(cam[0]!, cam[1]!, cam[2]!);
  spectator.yaw = cam[3]! * dmath.DEG2RAD;
  spectator.pitch = cam[4]! * dmath.DEG2RAD;
}

// ---------------------------------------------------------------- network
const serverUrl = params.get('server') ?? `ws://${location.hostname || 'localhost'}:7777`;
const playerName = params.get('name') ?? `Pilot${Math.floor(Math.random() * 900 + 100)}`;
const netConditions = {
  latencyMs: Number(params.get('lag') ?? 0),
  jitterMs: Number(params.get('jitter') ?? 0),
  loss: Number(params.get('loss') ?? 0),
};
const offline = params.has('offline');
let conn: Connection | null = null;

/**
 * Connect only after shaders are compiled and the first frame is drawn. On slow
 * GPUs the first frame can block the main thread for seconds; connecting first
 * would let the server's silence timeout expire before we can say hello.
 */
function connect(): void {
  const c = new Connection(serverUrl, playerName, netConditions);
  c.onWelcome = (w) => {
    debug.checksumOk = w.terrainChecksum === map.checksum;
    if (!debug.checksumOk) {
      const msg = `Map mismatch: server ${toHex(w.terrainChecksum)} vs client ${toHex(map.checksum)}. Update your client.`;
      debug.errors.push(msg);
      $('overlay-error').textContent = msg;
    }
  };
  c.onSnapshot = (s) => players.apply(s.players, c.welcome?.playerId ?? null);
  conn = c;
}
let poseSeq = 0;
setInterval(() => {
  if (!conn || conn.state !== 'connected') return;
  const p = camera.position;
  conn.send({
    t: 'pose',
    seq: ++poseSeq,
    pos: [Math.fround(p.x), Math.fround(p.y), Math.fround(p.z)],
    yaw: spectator.yaw,
    pitch: spectator.pitch,
  });
}, 1000 / 30);

// ---------------------------------------------------------------- input / UI
const overlay = $('overlay');
if (params.has('nooverlay')) overlay.classList.add('hidden');
overlay.addEventListener('click', () => void canvas.requestPointerLock());
document.addEventListener('pointerlockchange', () =>
  overlay.classList.toggle('hidden', spectator.locked || params.has('nooverlay')),
);
addEventListener('keydown', (e) => {
  if (e.code === 'F1') {
    e.preventDefault();
    flags.set(FLAG_SLOPE_BANDS.name, !flags.get(FLAG_SLOPE_BANDS.name));
    terrainView.setSlopeBands(flags.get(FLAG_SLOPE_BANDS.name));
  }
  if (e.code === 'F2') {
    e.preventDefault();
    flags.set(FLAG_NET_STATS.name, !flags.get(FLAG_NET_STATS.name));
  }
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

function updateHud(): void {
  const p = camera.position;
  const slope = map.terrain.slope(p.x, p.z) * dmath.RAD2DEG;
  const ground = p.y - map.terrain.sample(p.x, p.z);
  $('hud-stats').textContent =
    `${debug.fps} fps · pos ${p.x.toFixed(0)}, ${p.y.toFixed(0)}, ${p.z.toFixed(0)} · ` +
    `${ground.toFixed(0)} m above ground · slope ${slope.toFixed(0)}° · fly ${spectator.speed.toFixed(0)} m/s`;
  let net: string;
  if (offline) {
    net = 'offline mode';
  } else if (!conn) {
    net = 'loading…';
  } else {
    net =
      conn.state === 'connected'
        ? `connected · ${players.count + 1} players · ${conn.rttMs.toFixed(0)} ms` +
          (netConditions.latencyMs || netConditions.loss
            ? ` (emulating ${netConditions.latencyMs} ms, ${(netConditions.loss * 100).toFixed(0)}% loss)`
            : '')
        : conn.state === 'rejected'
          ? `<span class="bad">rejected: ${conn.rejectReason}</span>`
          : `<span class="bad">${conn.state} to ${serverUrl}…</span>`;
    if (flags.get(FLAG_NET_STATS.name) && conn.state === 'connected') {
      net += `<br>snapshots ${conn.snapshotsPerSec}/s · server tick ${conn.lastServerTick} · map ${toHex(map.checksum)}`;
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
}, 250);

// ---------------------------------------------------------------- loop
const clock = new Clock();
let fpsFrames = 0;
let fpsTime = 0;
function frame(): void {
  const dt = Math.min(clock.getDelta(), 0.1);
  spectator.update(dt);
  players.update(dt);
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
