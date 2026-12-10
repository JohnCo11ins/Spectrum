import { CollectionService, Debris, RunService, TweenService, Workspace } from '@rbxts/services';
import { remote } from 'shared/net';
import { fxScale } from './fxbudget';
import { perf } from './perf';
import { currentLook } from './sky';
import { Pool, TEX, fade, grow, kit } from './weaponfx';

/**
 * The farm's props coming alive on this screen (plan 6.10, 6.16, 6.20, 6.21):
 *   breaks and cracks from the server: flying splinters, shards or pumpkin chunks;
 *   straw flying off hay that is shot;
 *   lamps switching on at dusk and windows glowing at night;
 *   sheep, goats and ducks grazing round each "Pasture" marker, scattering from gunfire.
 */

const STRAW = Color3.fromRGB(236, 200, 110);

// ---------------------------------------------------------------- breaks

const straw = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.square, color: STRAW, size: grow(0.5, 0.3), transparency: fade(0, 1), lifetime: [0.8, 1.4], speed: [8, 18], spread: 70, spin: [-300, 300], accel: new Vector3(0, -20, 0), drag: 1.5 }, 14],
      [{ texture: TEX.smoke, color: STRAW, size: grow(1.5, 4), transparency: fade(0.5, 1), lifetime: [0.6, 0.9], speed: [1, 3], spread: 180 }, 3],
    ]),
  6,
);
const dust = new Pool(
  (at) =>
    kit(at, [[{ texture: TEX.smoke, color: new Color3(0.8, 0.75, 0.65), size: grow(2, 6), transparency: fade(0.4, 1), lifetime: [0.6, 1], speed: [2, 6], spread: 180 }, 6]], [0]),
  4,
);

function chunks(at: Vector3, size: Vector3, color: Color3, kind: string): void {
  const glass = kind === 'glass';
  const pumpkin = kind === 'pumpkin';
  const n = math.floor((glass ? 10 : 7) * math.max(0.4, fxScale()));
  const reach = math.max(size.X, size.Y, size.Z);
  for (let i = 0; i < n; i++) {
    const p = new Instance('Part');
    const s = glass ? math.random() * 0.8 + 0.3 : (reach / 4) * (0.5 + math.random() * 0.6);
    p.Size = glass ? new Vector3(s, s * 1.4, 0.1) : pumpkin ? new Vector3(s, s * 0.6, s) : new Vector3(s * 0.4, s * 0.25, s * 1.4);
    p.CFrame = new CFrame(at.add(new Vector3(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5).mul(reach * 0.5))).mul(
      CFrame.Angles(math.random() * 6, math.random() * 6, math.random() * 6),
    );
    p.Color = pumpkin && i % 3 === 0 ? Color3.fromRGB(250, 220, 120) : color;
    p.Material = glass ? Enum.Material.Glass : pumpkin ? Enum.Material.SmoothPlastic : Enum.Material.WoodPlanks;
    p.Transparency = glass ? 0.3 : 0;
    p.CanTouch = false;
    p.CanQuery = false;
    p.Massless = true;
    p.Parent = Workspace;
    const out = new Vector3(math.random() - 0.5, math.random() * 0.8 + 0.4, math.random() - 0.5).Unit;
    p.AssemblyLinearVelocity = out.mul(18 + math.random() * 16);
    p.AssemblyAngularVelocity = new Vector3(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5).mul(20);
    TweenService.Create(p, new TweenInfo(1, Enum.EasingStyle.Linear, Enum.EasingDirection.In, 0, false, 1.6), { Transparency: 1 }).Play();
    Debris.AddItem(p, 2.8);
  }
  dust.fire(new CFrame(at), math.max(0.5, reach / 4), pumpkin ? Color3.fromRGB(240, 150, 50) : glass ? new Color3(0.9, 0.95, 1) : undefined);
}

// ---------------------------------------------------------------- lamps and windows

interface Look {
  color: Color3;
  material: Enum.Material;
  transparency: number;
}
const dayLook = new Map<BasePart, Look>();
let lit: boolean | undefined;

function setNight(night: boolean): void {
  if (night === lit) return;
  lit = night;
  for (const p of CollectionService.GetTagged('Lamp')) {
    if (!p.IsA('BasePart')) continue;
    // Lanterns inside barns stay on all day, dimmer, so the inside isn't pitch black (7.17).
    const indoor = p.GetAttribute('Indoor') === true;
    const on = night || indoor;
    p.Material = on ? Enum.Material.Neon : Enum.Material.Glass;
    for (const l of p.GetChildren())
      if (l.IsA('Light')) {
        l.Enabled = on;
        if (indoor) l.Brightness = night ? 1.2 : 0.8;
      }
  }
  nearestLights();
  for (const p of CollectionService.GetTagged('Window')) {
    if (!p.IsA('BasePart') || p.Material === Enum.Material.Ice) continue;
    if (!dayLook.has(p)) dayLook.set(p, { color: p.Color, material: p.Material, transparency: p.Transparency });
    const day = dayLook.get(p)!;
    p.Color = night ? Color3.fromRGB(255, 168, 76) : day.color;
    p.Material = night ? Enum.Material.Neon : day.material;
    p.Transparency = night ? 0.25 : day.transparency;
  }
}

/**
 * Real lights cost a lot, so only the lamps nearest the camera cast light, up to the device's
 * budget (12.01); the rest still glow, they just don't light their surroundings.
 */
function nearestLights(): void {
  const cam = Workspace.CurrentCamera;
  if (!cam) return;
  const eye = cam.CFrame.Position;
  const lamps: [number, Light[]][] = [];
  for (const p of CollectionService.GetTagged('Lamp')) {
    if (!p.IsA('BasePart')) continue;
    const on = lit === true || p.GetAttribute('Indoor') === true;
    const lights = p.GetChildren().filter((l): l is Light => l.IsA('Light'));
    if (lights.size() === 0) continue;
    if (!on) {
      for (const l of lights) l.Enabled = false;
      continue;
    }
    lamps.push([p.Position.sub(eye).Magnitude, lights]);
  }
  lamps.sort((a, b) => a[0] < b[0]);
  const cap = perf().lights;
  lamps.forEach(([, lights], i) => {
    for (const l of lights) l.Enabled = i < cap;
  });
}

// ---------------------------------------------------------------- grazing animals

type CritterKind = 'sheep' | 'goat' | 'duck';
interface Critter {
  model: Model;
  kind: CritterKind;
  home: Vector3;
  pos: Vector3;
  yaw: number;
  goal: Vector3;
  wait: number;
  fleeFrom?: Vector3;
  fleeLeft: number;
  phase: number;
}

const COUNT: Record<CritterKind, number> = { sheep: 6, goat: 4, duck: 5 };
const SPEED: Record<CritterKind, number> = { sheep: 3, goat: 3.6, duck: 2.4 };
const critters = new Map<BasePart, Critter[]>();
const holder = new Instance('Folder');
holder.Name = 'Critters';

function bit(m: Model, size: Vector3, at: CFrame, color: Color3, material: Enum.Material, shape: Enum.PartType = Enum.PartType.Block): void {
  const p = new Instance('Part');
  p.Shape = shape;
  p.Size = size;
  p.CFrame = at;
  p.Color = color;
  p.Material = material;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.Parent = m;
}

function makeCritter(kind: CritterKind, seed: number): Model {
  const m = new Instance('Model');
  m.Name = kind;
  const o = new CFrame();
  if (kind === 'sheep') {
    const wool = seed % 5 === 0 ? Color3.fromRGB(70, 64, 60) : Color3.fromRGB(240, 238, 230);
    bit(m, new Vector3(3.4, 2.8, 4.4), o.mul(new CFrame(0, 2.8, 0)), wool, Enum.Material.Fabric, Enum.PartType.Ball);
    bit(m, new Vector3(1.4, 1.6, 1.8), o.mul(new CFrame(0, 3.3, -2.5)), Color3.fromRGB(40, 36, 34), Enum.Material.SmoothPlastic);
    bit(m, new Vector3(1.6, 1, 1.4), o.mul(new CFrame(0, 4, -2.3)), wool, Enum.Material.Fabric, Enum.PartType.Ball);
    for (const x of [-0.9, 0.9]) for (const z of [-1.3, 1.3]) bit(m, new Vector3(0.45, 1.8, 0.45), o.mul(new CFrame(x, 0.9, z)), Color3.fromRGB(40, 36, 34), Enum.Material.SmoothPlastic);
  } else if (kind === 'goat') {
    const coat = seed % 2 === 0 ? Color3.fromRGB(150, 110, 70) : Color3.fromRGB(230, 226, 214);
    bit(m, new Vector3(2.2, 2, 3.8), o.mul(new CFrame(0, 3, 0)), coat, Enum.Material.Fabric);
    bit(m, new Vector3(1.2, 1.4, 1.8), o.mul(new CFrame(0, 4.2, -2.4)).mul(CFrame.Angles(0.4, 0, 0)), coat, Enum.Material.Fabric);
    for (const x of [-0.35, 0.35]) bit(m, new Vector3(0.25, 1.2, 0.25), o.mul(new CFrame(x, 5.3, -2.1)).mul(CFrame.Angles(-0.6, 0, x)), Color3.fromRGB(90, 80, 70), Enum.Material.SmoothPlastic);
    bit(m, new Vector3(0.4, 0.8, 0.3), o.mul(new CFrame(0, 3.2, -3.2)), Color3.fromRGB(90, 80, 70), Enum.Material.Fabric);
    for (const x of [-0.7, 0.7]) for (const z of [-1.3, 1.3]) bit(m, new Vector3(0.4, 2, 0.4), o.mul(new CFrame(x, 1, z)), coat.Lerp(new Color3(), 0.3), Enum.Material.SmoothPlastic);
  } else {
    const feathers = seed % 3 === 0 ? Color3.fromRGB(120, 90, 60) : Color3.fromRGB(245, 245, 240);
    bit(m, new Vector3(1.4, 1.1, 2), o.mul(new CFrame(0, 0.8, 0)), feathers, Enum.Material.SmoothPlastic, Enum.PartType.Ball);
    bit(m, new Vector3(0.8, 0.8, 0.8), o.mul(new CFrame(0, 1.6, -0.8)), seed % 3 === 0 ? Color3.fromRGB(40, 110, 60) : feathers, Enum.Material.SmoothPlastic, Enum.PartType.Ball);
    bit(m, new Vector3(0.4, 0.2, 0.6), o.mul(new CFrame(0, 1.5, -1.3)), Color3.fromRGB(250, 160, 40), Enum.Material.SmoothPlastic);
  }
  m.PrimaryPart = m.FindFirstChildWhichIsA('BasePart');
  // Pivot at the feet, so placing it on the ground stands it on the ground.
  m.WorldPivot = new CFrame();
  return m;
}

function groundAt(x: number, z: number, from: number): number | undefined {
  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Exclude;
  params.FilterDescendantsInstances = [holder];
  params.IgnoreWater = false;
  const hit = Workspace.Raycast(new Vector3(x, from + 30, z), new Vector3(0, -80, 0), params);
  return hit?.Position.Y;
}

function spawnFlock(marker: BasePart): Critter[] {
  const kind = (marker.GetAttribute('Kind') as CritterKind | undefined) ?? 'sheep';
  const out: Critter[] = [];
  for (let i = 0; i < COUNT[kind]; i++) {
    const a = (i / COUNT[kind]) * math.pi * 2;
    const pos = marker.Position.add(new Vector3(math.cos(a) * 6, 0, math.sin(a) * 6));
    const model = makeCritter(kind, i + math.floor(marker.Position.X));
    model.Parent = holder;
    out.push({ model, kind, home: marker.Position, pos, yaw: a, goal: pos, wait: math.random() * 4, fleeLeft: 0, phase: math.random() * 6 });
  }
  return out;
}

/** Gunfire or a blast at `at`: animals within `radius` bolt away from it. */
export function scareCritters(at: Vector3, radius: number): void {
  for (const [, flock] of critters)
    for (const c of flock)
      if (c.pos.sub(at).Magnitude < radius * 1.5) {
        c.fleeFrom = at;
        c.fleeLeft = 2 + math.random();
      }
}

function stepCritters(dt: number, eye: Vector3): void {
  for (const marker of CollectionService.GetTagged('Pasture')) {
    if (!marker.IsA('BasePart')) continue;
    const d = marker.Position.sub(eye).Magnitude;
    const flock = critters.get(marker);
    if (!flock && d < 320) critters.set(marker, spawnFlock(marker));
    else if (flock && d > 420) {
      for (const c of flock) c.model.Destroy();
      critters.delete(marker);
    }
  }
  for (const [marker, flock] of critters) {
    if (!marker.Parent) {
      for (const c of flock) c.model.Destroy();
      critters.delete(marker);
      continue;
    }
    for (const c of flock) {
      c.phase += dt;
      let speed = 0;
      let dir = Vector3.zero;
      if (c.fleeLeft > 0 && c.fleeFrom) {
        c.fleeLeft -= dt;
        const away = c.pos.sub(c.fleeFrom).mul(new Vector3(1, 0, 1));
        dir = away.Magnitude > 0.1 ? away.Unit : new Vector3(1, 0, 0);
        speed = SPEED[c.kind] * 4.5;
        c.goal = c.pos;
      } else {
        const to = c.goal.sub(c.pos).mul(new Vector3(1, 0, 1));
        if (to.Magnitude < 1) {
          c.wait -= dt;
          if (c.wait <= 0) {
            // Wander to somewhere new near home, or back toward it if it strayed.
            const a = math.random() * math.pi * 2;
            const r = math.random() * 22;
            c.goal = c.home.add(new Vector3(math.cos(a) * r, 0, math.sin(a) * r));
            c.wait = 2 + math.random() * 6;
          }
        } else {
          dir = to.Unit;
          speed = SPEED[c.kind];
        }
      }
      if (speed > 0) {
        c.pos = c.pos.add(dir.mul(speed * dt));
        const want = math.atan2(-dir.X, -dir.Z);
        let diff = want - c.yaw;
        while (diff > math.pi) diff -= math.pi * 2;
        while (diff < -math.pi) diff += math.pi * 2;
        c.yaw += diff * math.min(1, dt * 6);
      }
      const g = groundAt(c.pos.X, c.pos.Z, c.pos.Y);
      if (g !== undefined) c.pos = new Vector3(c.pos.X, g, c.pos.Z);
      // A trotting bob when moving, a grazing dip when still.
      const bob = speed > 0 ? math.abs(math.sin(c.phase * speed * 2.2)) * 0.35 : 0;
      const graze = speed === 0 && c.kind !== 'duck' ? math.max(0, math.sin(c.phase * 0.7)) * 0.25 : 0;
      c.model.PivotTo(new CFrame(c.pos.add(new Vector3(0, bob, 0))).mul(CFrame.Angles(0, c.yaw, 0)).mul(CFrame.Angles(-graze, 0, 0)));
    }
  }
}

// ---------------------------------------------------------------- start

export function startPropFx(): void {
  holder.Parent = Workspace;
  remote('Prop').OnClientEvent.Connect((what: unknown, at: unknown, size: unknown, color: unknown, kind: unknown) => {
    if (!typeIs(at, 'Vector3') || !typeIs(size, 'Vector3') || !typeIs(color, 'Color3')) return;
    if (what === 'straw') straw.fire(new CFrame(at), 1);
    else if (what === 'break') chunks(at, size, color, tostring(kind));
    else if (what === 'crack') dust.fire(new CFrame(at), 0.4, new Color3(0.9, 0.95, 1));
  });
  let check = 0;
  RunService.RenderStepped.Connect((dt) => {
    check -= dt;
    if (check <= 0) {
      check = 1;
      setNight(currentLook().night);
      nearestLights();
    }
    const cam = Workspace.CurrentCamera;
    if (cam) stepCritters(dt, cam.CFrame.Position);
  });
  // New lamps and windows (a fresh farm each round) pick up the current state.
  for (const tag of ['Lamp', 'Window'])
    CollectionService.GetInstanceAddedSignal(tag).Connect(() => {
      lit = undefined;
      check = 0;
    });
}
