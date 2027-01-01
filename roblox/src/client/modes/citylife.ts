import { Players, RunService, Workspace } from '@rbxts/services';
import { FLOCKS, FLOCK_BACK, SCARE_REACH, SCARE_SPEED, TRAFFIC, VENTS, airshipAt, flockAt, onMap, perch, trafficLight } from 'shared/citylife';
import { cityHeight } from 'shared/city';
import { everyone } from 'shared/roster';
import { budget, fxScale } from '../fxbudget';
import { captionHook } from '../sound';
import { currentPrecip } from '../sky';
import { TEX, emitter, grow } from '../weaponfx';
import { keepFlock, type KeptFlock } from '../worldfx';
import { deco, serverNow, state } from './kit';

/**
 * New Yolk City comes alive (Bad Egg, plan phase 6), all on this screen and none of it in the way:
 * pigeons that peck about at the same spots for everyone and go up when somebody runs or shoots
 * by them, thin steam over the grates, a few papers along the ground, traffic lights, and the
 * airship with the score on its side. What and where is in shared/citylife.ts.
 */
const IRON = Color3.fromRGB(58, 66, 68);
const DARK = Color3.fromRGB(40, 40, 44);
const LENS = [Color3.fromRGB(220, 60, 50), Color3.fromRGB(240, 180, 60), Color3.fromRGB(80, 200, 110)];
/** Over the street, above the lowest thing anybody could hit their head on. */
const LIGHTS_UP = 19;

interface Town {
  folder: Folder;
  flocks: (KeptFlock | undefined)[];
  /** When each flock left, by this screen's clock. */
  left: number[];
  /** The flock that last went up from each spot. */
  up: (KeptFlock | undefined)[];
  steam: ParticleEmitter[];
  papers: ParticleEmitter;
  paperBox: Part;
  lights: Part[][];
  ship: [Part, CFrame][];
  scores: TextLabel[];
}

/** How many birds sit at flock `i`, of `n` in all. */
const seatsAt = (i: number, n: number) => math.floor(n / FLOCKS.size()) + (i < n % FLOCKS.size() ? 1 : 0);

function spotsOf(i: number): [Vector3, Vector3[]] {
  const [x, z] = flockAt(i);
  const y = cityHeight(x, z);
  const spots: Vector3[] = [];
  for (let b = 0; b < seatsAt(i, budget(30, 10)); b++) {
    const [dx, dz] = perch(i, b);
    spots.push(new Vector3(x + dx, cityHeight(x + dx, z + dz), z + dz));
  }
  return [new Vector3(x, y, z), spots];
}

function airship(folder: Instance): { ship: [Part, CFrame][]; scores: TextLabel[] } {
  const ship: [Part, CFrame][] = [];
  const cream = Color3.fromRGB(236, 226, 204);
  const add = (size: Vector3, at: CFrame, color: Color3, round = false) => {
    const p = deco(folder, size, color);
    if (round) {
      const m = new Instance('SpecialMesh');
      m.MeshType = Enum.MeshType.Sphere;
      m.Parent = p;
    }
    ship.push([p, at]);
    return p;
  };
  add(new Vector3(17, 17, 52), new CFrame(), cream, true);
  add(new Vector3(17.3, 4, 48), new CFrame(0, -1, 0), Color3.fromRGB(214, 108, 70), true);
  add(new Vector3(5, 4, 13), new CFrame(0, -9.5, 2), IRON);
  add(new Vector3(1, 15, 9), new CFrame(0, 0, 23), Color3.fromRGB(214, 108, 70));
  add(new Vector3(15, 1, 9), new CFrame(0, 0, 23), Color3.fromRGB(214, 108, 70));
  const scores: TextLabel[] = [];
  for (const side of [-1, 1]) {
    const board = add(new Vector3(0.4, 8, 22), new CFrame(side * 8.6, 1, 0), DARK);
    const gui = new Instance('SurfaceGui');
    gui.Face = side > 0 ? Enum.NormalId.Right : Enum.NormalId.Left;
    gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
    gui.PixelsPerStud = 12;
    gui.LightInfluence = 0.2;
    gui.MaxDistance = 1200;
    const label = new Instance('TextLabel');
    label.BackgroundTransparency = 1;
    label.Size = UDim2.fromScale(1, 1);
    label.Font = Enum.Font.GothamBlack;
    label.TextScaled = true;
    label.RichText = true;
    label.TextColor3 = Color3.fromRGB(255, 244, 220);
    label.Text = '';
    label.Parent = gui;
    gui.Parent = board;
    scores.push(label);
  }
  return { ship, scores };
}

function build(): Town {
  const folder = new Instance('Folder');
  folder.Name = 'CityLife';
  const steam = VENTS.map(([px, py]) => {
    const [x, z] = onMap(px, py);
    const p = deco(folder, new Vector3(1.6, 0.2, 1.6), DARK);
    p.Transparency = 1;
    p.CFrame = new CFrame(x, cityHeight(x, z) + 0.2, z);
    const e = emitter(p, {
      texture: TEX.smoke, color: new Color3(0.92, 0.94, 0.96), size: grow(0.8, 2.6), lifetime: [1.6, 2.4], speed: [2, 3.2], spread: 8, spin: [-30, 30], wind: true, drag: 0.4,
      // Thin enough to see anyone through.
      transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.2, 0.84), new NumberSequenceKeypoint(1, 1)]),
    });
    return e;
  });
  const paperBox = deco(folder, new Vector3(60, 1, 60), DARK);
  paperBox.Transparency = 1;
  const papers = emitter(paperBox, {
    texture: TEX.chip, color: new Color3(0.9, 0.88, 0.8), size: 0.4, lifetime: [3, 4.5], speed: [0, 2], spread: 180, spin: [-200, 200], drag: 1.4,
    transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.15, 0.1), new NumberSequenceKeypoint(0.85, 0.1), new NumberSequenceKeypoint(1, 1)]),
  });
  papers.Shape = Enum.ParticleEmitterShape.Box;
  papers.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
  const lights = TRAFFIC.map(([px, py, wide]) => {
    const [x, z] = onMap(px, py);
    const y = cityHeight(x, z) + LIGHTS_UP;
    deco(folder, new Vector3(wide, 0.2, 0.2), IRON).CFrame = new CFrame(x, y + 2.6, z);
    deco(folder, new Vector3(1.5, 4.4, 1.2), DARK).CFrame = new CFrame(x, y, z);
    return LENS.map((c, i) => {
      const p = deco(folder, new Vector3(1.4, 1, 1), c, Enum.Material.SmoothPlastic, Enum.PartType.Cylinder);
      p.CFrame = new CFrame(x, y + 1.4 - i * 1.4, z).mul(CFrame.Angles(0, math.pi / 2, 0));
      return p;
    });
  });
  const { ship, scores } = airship(folder);
  const flocks = FLOCKS.map((_, i) => {
    const [at, spots] = spotsOf(i);
    return keepFlock(spots, at, false) as KeptFlock | undefined;
  });
  folder.Parent = Workspace;
  return { folder, flocks, left: FLOCKS.map(() => 0), up: [], steam, papers, paperBox, lights, ship, scores };
}

function clear(t: Town): void {
  for (const f of t.flocks) f?.clear();
  t.folder.Destroy();
}

/** Anyone hurrying past this spot, and from where? */
function runnerBy(at: Vector3): Vector3 | undefined {
  for (const f of everyone()) {
    const root = f.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    if (!root) continue;
    const off = root.Position.sub(at);
    if (math.abs(off.Y) > 9 || new Vector2(off.X, off.Z).Magnitude > SCARE_REACH) continue;
    const v = root.AssemblyLinearVelocity;
    if (new Vector2(v.X, v.Z).Magnitude > SCARE_SPEED) return root.Position;
  }
  return undefined;
}

function stepFlocks(t: Town): void {
  for (let i = 0; i < t.flocks.size(); i++) {
    const [x, z] = flockAt(i);
    const at = new Vector3(x, cityHeight(x, z), z);
    const f = t.flocks[i];
    if (!f) {
      if (os.clock() - t.left[i] < FLOCK_BACK || runnerBy(at)) continue;
      t.flocks[i] = keepFlock(spotsOf(i)[1], at, true);
      continue;
    }
    if (!f.flying()) {
      // (Shots send them up by themselves: startle in client/worldfx.ts.)
      const from = runnerBy(at);
      if (from) f.scare(from);
    }
    if (!f.flying()) continue;
    if (t.up[i] !== f) {
      t.up[i] = f;
      t.left[i] = os.clock();
      captionHook.fn?.('Pigeons taking off', at);
    }
    if (f.gone()) t.flocks[i] = undefined;
  }
}

function scoreText(): string {
  const s = tostring(state.GetAttribute('scores') ?? '').split(',').map((v) => tonumber(v) ?? 0);
  const team = Players.LocalPlayer.GetAttribute('Team');
  const [a, b] = [s[0] ?? 0, s[1] ?? 0];
  return team === 0 ? `US ${a} - ${b} THEM` : team === 1 ? `US ${b} - ${a} THEM` : `RED ${a} - ${b} BLUE`;
}

export function startCityLife(): void {
  let town: Town | undefined;
  let slow = 0;
  RunService.Heartbeat.Connect((dt) => {
    const on = state.GetAttribute('cityMood') !== undefined && state.GetAttribute('building') === undefined && Workspace.FindFirstChild('Farm') !== undefined;
    if (on !== (town !== undefined)) {
      if (town) clear(town);
      town = on ? build() : undefined;
    }
    if (!town) return;
    const now = serverNow();
    const s = airshipAt(now % 210000);
    const at = new CFrame(s.x, s.y, s.z).mul(CFrame.Angles(0, s.yaw, 0));
    for (const [p, off] of town.ship) p.CFrame = at.mul(off);
    slow -= dt;
    if (slow > 0) return;
    slow = 0.15;
    stepFlocks(town);
    const text = scoreText();
    for (const l of town.scores) if (l.Text !== text) l.Text = text;
    for (let i = 0; i < town.lights.size(); i++) {
      const say = trafficLight(i, now % 24000);
      town.lights[i].forEach((p, k) => {
        p.Material = k === say ? Enum.Material.Neon : Enum.Material.SmoothPlastic;
        p.Color = k === say ? LENS[k] : LENS[k].Lerp(DARK, 0.75);
      });
    }
    const rich = fxScale();
    for (const e of town.steam) e.Rate = 5 * rich;
    const cam = Workspace.CurrentCamera?.CFrame.Position;
    if (cam) {
      // A few papers along the street, on better devices, in the dry and only out of doors.
      const y = cityHeight(cam.X, cam.Z);
      town.paperBox.CFrame = new CFrame(cam.X, y + 0.8, cam.Z);
      const wind = Workspace.GlobalWind;
      town.papers.Acceleration = new Vector3(wind.X * 0.5, -0.4, wind.Z * 0.5);
      town.papers.Rate = rich >= 0.5 && currentPrecip() < 0.1 ? 1.2 * rich : 0;
    }
  });
}
