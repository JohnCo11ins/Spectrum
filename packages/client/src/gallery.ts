import {
  ACESFilmicToneMapping,
  Box3,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ASSETS } from './assets/manifest.js';
import { MaterialLibrary } from './assets/kit.js';
import { Palette } from './render/palette.js';
import { createSky } from './render/sky.js';

/**
 * Asset gallery (art review): every manifest asset in a row, lit like the
 * game, with its id. Filter with ?filter=<prefix>; screenshots for docs come
 * from here (tools/gallery-shots.mts).
 */
const params = new URLSearchParams(location.search);
const filter = params.get('filter') ?? '';
/** Show every asset this many times bigger (?scale=4 for the weapon models). */
const scale = Number(params.get('scale') ?? 1) || 1;
const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new Scene();
const sunDir = new Vector3(-0.5, 0.8, 0.35).normalize();
scene.add(createSky(sunDir));
scene.add(new HemisphereLight(Palette.skyHorizon, Palette.skyGround, 1.1));
const sun = new DirectionalLight(Palette.sun, 2.6);
sun.position.copy(sunDir).multiplyScalar(80);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, far: 300 });
sun.shadow.bias = -0.0004;
scene.add(sun);
const ground = new Mesh(
  new PlaneGeometry(2000, 2000),
  new MeshStandardMaterial({ color: '#f4f6ff', roughness: 0.9 }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const mats = new MaterialLibrary();
const items: { obj: Object3D; id: string; label: HTMLSpanElement; top: Vector3 }[] = [];
const labels = document.getElementById('labels')!;
let x = 0;
const list = ASSETS.filter((a) => a.id.startsWith(filter) && !a.id.startsWith('prop_cloud'));
for (const def of list) {
  const obj = def.build(mats);
  obj.scale.setScalar(scale);
  obj.rotation.y = Math.PI - 0.5; // assets face -Z; show the front (measured as shown)
  obj.updateMatrixWorld(true);
  const box = new Box3().setFromObject(obj);
  const w = Math.max(box.max.x - box.min.x, 1.2);
  x += w / 2 + 1;
  obj.position.x = x - (box.min.x + box.max.x) / 2;
  x += w / 2 + 1;
  scene.add(obj);
  const label = document.createElement('span');
  label.textContent = def.id;
  labels.appendChild(label);
  items.push({ obj, id: def.id, label, top: new Vector3(obj.position.x, box.max.y + 0.4, 0) });
}
const centre = x / 2;
for (const it of items) {
  it.obj.position.x -= centre;
  it.top.x -= centre;
}
const camera = new PerspectiveCamera(35, innerWidth / innerHeight, 0.1, 6000);
const span = Math.max(x, 4);
const maxH = Math.max(...items.map((i) => i.top.y), 2);
camera.position.set(0, maxH * 0.9 + span * 0.12, span * 0.62 + maxH * 1.3);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, maxH * 0.35, 0);
controls.update();
sun.target.position.set(0, 0, 0);
scene.add(sun.target);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});
const v = new Vector3();
const spin = params.has('spin');
let last = performance.now();
(window as unknown as { __gallery: { ready: boolean; count: number } }).__gallery = {
  ready: false,
  count: items.length,
};
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = (now - last) / 1000;
  last = now;
  if (spin) for (const it of items) it.obj.rotation.y += dt * 0.4;
  renderer.render(scene, camera);
  for (const it of items) {
    v.copy(it.top).project(camera);
    it.label.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`;
    it.label.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight - 18}px`;
  }
  (window as unknown as { __gallery: { ready: boolean } }).__gallery.ready = true;
});
