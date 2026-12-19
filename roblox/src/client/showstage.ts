import { Lighting, ReplicatedStorage, RunService, Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { matchState } from 'shared/net';
import { AnimalRig, Move } from 'shared/rig';
import { isAnimalId } from './animalid';
import { Wear } from './cosmetics/wear';
import { EyeLids } from './eyes';
import { pickerStatus } from './pickerStage';
import { pauseSky, setCinematic } from './sky';
import { playerSettings } from './settings';
import { isPhone } from './ui/style';

/**
 * A little farm set high over the real one, where the real heroes stand up in their outfits for the
 * lineup before a match (AAA audit 8.5, 8.6) and on the winners' podium after it (8.15). Both look
 * down -Z at the same barn. Only this screen sees it, and only while a show is on.
 */
export const SHOW_AT = new Vector3(0, 3400, 0);
const BIND = 'ShowStage';
const rgb = Color3.fromRGB;

interface Season {
  grass: Color3;
  hills: Color3;
  sky: [Color3, Color3];
}
const SEASONS: Record<string, Season> = {
  summer: { grass: rgb(134, 138, 88), hills: rgb(116, 122, 80), sky: [rgb(96, 168, 226), rgb(255, 214, 150)] },
  autumn: { grass: rgb(152, 134, 88), hills: rgb(168, 104, 52), sky: [rgb(112, 130, 178), rgb(255, 188, 112)] },
  winter: { grass: rgb(232, 238, 246), hills: rgb(206, 218, 234), sky: [rgb(120, 158, 206), rgb(250, 222, 206)] },
  spring: { grass: rgb(144, 154, 104), hills: rgb(130, 142, 98), sky: [rgb(118, 188, 240), rgb(255, 224, 196)] },
};

function part(parent: Instance, size: Vector3, at: CFrame, color: Color3, material: Enum.Material = Enum.Material.SmoothPlastic): Part {
  const p = new Instance('Part');
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.TopSurface = Enum.SurfaceType.Smooth;
  p.BottomSurface = Enum.SurfaceType.Smooth;
  p.Size = size;
  p.CFrame = new CFrame(SHOW_AT).mul(at);
  p.Color = color;
  p.Material = material;
  p.Parent = parent;
  return p;
}

const RED = rgb(168, 56, 44);
const WHITE = rgb(242, 234, 216);
const STRAW = rgb(226, 190, 96);

function bale(parent: Instance, x: number, y: number, z: number, turn = 0, w = 4.4): void {
  const at = new CFrame(x, y + 1.15, z).mul(CFrame.Angles(0, turn, 0));
  part(parent, new Vector3(w, 2.3, 2.4), at, STRAW, Enum.Material.Fabric);
  for (const s of [-1, 1]) part(parent, new Vector3(0.16, 2.36, 2.46), at.mul(new CFrame(s * w * 0.28, 0, 0)), rgb(150, 60, 44), Enum.Material.Fabric);
}

/** The scenery: lawn, hills, a barn, fences and a painted evening sky. */
function buildFarm(season: Season, calm: boolean): Model {
  const m = new Instance('Model');
  m.Name = 'ShowStage';
  part(m, new Vector3(260, 2, 160), new CFrame(0, -1, -20), season.grass, Enum.Material.Grass);
  for (const [x, z, w, h] of [[-70, -62, 110, 34], [64, -66, 130, 40], [0, -74, 120, 26]]) {
    const hill = part(m, new Vector3(w, h, 46), new CFrame(x, 0, z), season.hills, Enum.Material.Grass);
    const mesh = new Instance('SpecialMesh');
    mesh.MeshType = Enum.MeshType.Sphere;
    mesh.Parent = hill;
  }
  // The barn, off to the back, its doors open on lamplight.
  const z = -34;
  part(m, new Vector3(34, 15, 18), new CFrame(0, 7.5, z), RED, Enum.Material.WoodPlanks);
  for (const s of [-1, 1]) {
    // Two wedges back to back make the gable.
    const wedge = new Instance('WedgePart');
    wedge.Anchored = true;
    wedge.CanCollide = false;
    wedge.CanQuery = false;
    wedge.CanTouch = false;
    wedge.Size = new Vector3(18, 9, 17);
    wedge.CFrame = new CFrame(SHOW_AT).mul(new CFrame(s * 8.5, 19.5, z)).mul(CFrame.Angles(0, (-s * math.pi) / 2, 0));
    wedge.Color = RED;
    wedge.Material = Enum.Material.WoodPlanks;
    wedge.Parent = m;
    part(m, new Vector3(21, 0.8, 21), new CFrame(s * 8.9, 20.2, z).mul(CFrame.Angles(0, 0, -s * math.atan(9 / 17))), rgb(92, 78, 74), Enum.Material.Slate);
    part(m, new Vector3(1, 15, 0.5), new CFrame(s * 16.6, 7.5, z + 9.1), WHITE, Enum.Material.WoodPlanks);
    part(m, new Vector3(0.8, 10.4, 0.5), new CFrame(s * 5.6, 5.2, z + 9.2), WHITE, Enum.Material.WoodPlanks);
    // A door swung back against the wall.
    part(m, new Vector3(5.4, 9.8, 0.5), new CFrame(s * 8.9, 5, z + 9.5), rgb(146, 46, 36), Enum.Material.WoodPlanks);
    for (const t of [-1, 1]) part(m, new Vector3(0.5, 10.6, 0.2), new CFrame(s * 8.9, 5, z + 9.85).mul(CFrame.Angles(0, 0, t * 0.48)), WHITE, Enum.Material.WoodPlanks);
    for (let i = 0; i < 6; i++) {
      part(m, new Vector3(0.8, 4, 0.8), new CFrame(s * (21 + i * 6), 2, -27), WHITE, Enum.Material.WoodPlanks);
      if (i < 5) for (const y of [1.6, 3]) part(m, new Vector3(6, 0.6, 0.3), new CFrame(s * (24 + i * 6), y, -27), WHITE, Enum.Material.WoodPlanks);
    }
    bale(m, s * 25, 0, -22, s * 0.2);
    bale(m, s * 29.5, 0, -22.5, -s * 0.15);
    bale(m, s * 27, 2.3, -22.3, s * 0.1);
  }
  const inside = part(m, new Vector3(10.6, 10, 0.4), new CFrame(0, 5, z + 9), rgb(214, 138, 62), Enum.Material.SmoothPlastic);
  inside.CastShadow = false;
  part(m, new Vector3(12.4, 0.8, 0.5), new CFrame(0, 10.4, z + 9.2), WHITE, Enum.Material.WoodPlanks);
  part(m, new Vector3(4, 4, 0.5), new CFrame(0, 18, z + 9.1), WHITE, Enum.Material.WoodPlanks);
  part(m, new Vector3(3, 3, 0.6), new CFrame(0, 18, z + 9.15), rgb(70, 40, 30), Enum.Material.WoodPlanks);

  // The sky: a gradient on a wall far behind, with a low sun. A match lost has the hour after sunset.
  const wall = part(m, new Vector3(420, 170, 1), new CFrame(0, 60, -100), season.sky[0]);
  wall.CastShadow = false;
  const gui = new Instance('SurfaceGui');
  gui.Face = Enum.NormalId.Back;
  gui.LightInfluence = 0;
  gui.SizingMode = Enum.SurfaceGuiSizingMode.FixedSize;
  gui.CanvasSize = new Vector2(840, 340);
  gui.Parent = wall;
  const paint = new Instance('Frame');
  paint.Size = UDim2.fromScale(1, 1);
  paint.BorderSizePixel = 0;
  paint.BackgroundColor3 = new Color3(1, 1, 1);
  paint.Parent = gui;
  const g = new Instance('UIGradient');
  g.Rotation = 90;
  const [high, low] = calm ? [season.sky[0].Lerp(rgb(34, 46, 92), 0.7), season.sky[1].Lerp(rgb(124, 140, 196), 0.75)] : season.sky;
  g.Color = new ColorSequence([new ColorSequenceKeypoint(0, high), new ColorSequenceKeypoint(0.5, high), new ColorSequenceKeypoint(0.76, low), new ColorSequenceKeypoint(1, low)]);
  g.Parent = paint;
  const sun = new Instance('Frame');
  sun.AnchorPoint = new Vector2(0.5, 0.5);
  sun.Position = UDim2.fromScale(0.6, 0.63);
  sun.Size = UDim2.fromOffset(calm ? 16 : 24, calm ? 16 : 24);
  sun.BorderSizePixel = 0;
  sun.BackgroundColor3 = calm ? rgb(232, 240, 255) : rgb(255, 248, 214);
  sun.Parent = paint;
  const round = new Instance('UICorner');
  round.CornerRadius = new UDim(1, 0);
  round.Parent = sun;
  return m;
}

function lamp(parent: Instance, at: Vector3, aim: Vector3, color: Color3, brightness: number, angle = 70): void {
  const holder = part(parent, new Vector3(0.5, 0.5, 0.5), CFrame.lookAt(at, aim), color);
  holder.Transparency = 1;
  const spot = new Instance('SpotLight');
  spot.Face = Enum.NormalId.Front;
  spot.Angle = angle;
  spot.Range = 60;
  spot.Brightness = brightness;
  spot.Color = color;
  spot.Parent = holder;
}

export interface StandSpec {
  who: Player;
  /** Their feet, on the stage. */
  at: Vector3;
  /** Radians: 0 faces the camera, more turns to the viewer's right. */
  face: number;
  /** Straps and trim in their side's colour, in a team match. */
  side?: Color3;
  /** Seconds after the show starts that they strike their pose. */
  poseAt?: number;
  /** Their own moment to appear, dropped in from above. */
  inAt?: number;
}

interface Stand {
  spec: StandSpec;
  body: Model;
  mesh: BasePart;
  rig: AnimalRig;
  wear: Wear;
  eyes?: EyeLids;
  height: number;
  posed: boolean;
  landed: boolean;
}

/** The victory pose someone chose in the Locker, or their hero's own. */
export function poseOf(p: Player): string {
  const id = p.GetAttribute('Cos_pose');
  if (typeIs(id, 'string') && id !== '') return id;
  const a = p.GetAttribute('Animal');
  return a === 'Cow' ? 'po_flex' : a === 'Pig' ? 'po_hips' : a === 'Violet' ? 'po_vi_smug' : a === 'Flint' ? 'po_fl_back' : 'po_cheer';
}

export function heroOf(p: Player): AnimalId {
  const a = p.GetAttribute('Animal');
  return isAnimalId(a) ? a : 'Chicken';
}

/** Where the show's camera is, `t` seconds in, for a screen this wide for its height. */
export type ShowCamera = (t: number, aspect: number) => { at: Vector3; look: Vector3; fov: number };

export class ShowStage {
  private model?: Model;
  private readonly stands: Stand[] = [];
  private on = false;
  private t = 0;
  private camera: ShowCamera = () => ({ at: new Vector3(0, 6, 30), look: new Vector3(0, 4, 0), fov: 45 });
  private saved?: { clock: number; exposure: number; brightness: number; ambient: Color3; outdoor: Color3; fov: number; effects: Map<PostEffect, boolean>; air: Map<Atmosphere, number> };
  private serial = 0;

  /** Put the farm up and dress everyone, a hero or two a frame, out of sight until `open`. */
  prepare(specs: StandSpec[], camera: ShowCamera, opts: { calm?: boolean; extras?: (parent: Instance) => void } = {}): void {
    this.close();
    const mine = ++this.serial;
    const biome = matchState().GetAttribute('biome');
    const season = SEASONS[typeIs(biome, 'string') ? biome : 'summer'] ?? SEASONS.summer;
    const model = buildFarm(season, opts.calm === true);
    opts.extras?.(model);
    const key = opts.calm ? rgb(196, 212, 255) : rgb(255, 232, 196);
    lamp(model, new Vector3(16, 20, 26), new Vector3(0, 3, 0), key, opts.calm ? 0.5 : 0.65);
    lamp(model, new Vector3(-20, 14, 22), new Vector3(0, 3, 0), key, opts.calm ? 0.4 : 0.5);
    lamp(model, new Vector3(0, 17, -22), new Vector3(0, 3, 0), opts.calm ? rgb(140, 170, 255) : rgb(255, 196, 120), 0.9, 110);
    this.model = model;
    this.camera = camera;
    this.t = 0;
    task.spawn(() => {
      let n = 0;
      for (const s of specs) {
        if (this.serial !== mine) return;
        this.stand(model, s);
        n++;
        if (n % 2 === 0) RunService.RenderStepped.Wait();
      }
    });
  }

  private stand(model: Model, spec: StandSpec): void {
    const id = heroOf(spec.who);
    const template = ReplicatedStorage.FindFirstChild('AnimalBodies')?.FindFirstChild(id);
    if (!template || !template.IsA('Model')) return;
    const body = template.Clone();
    const mesh = body.FindFirstChild('AnimalPart');
    if (!mesh || !mesh.IsA('BasePart')) return;
    for (const d of body.GetDescendants()) if (d.IsA('BasePart')) d.Anchored = true;
    body.PrimaryPart = mesh;
    body.PivotTo(new CFrame(SHOW_AT.add(spec.at).add(new Vector3(0, mesh.Size.Y / 2, 0))));
    body.Parent = model;
    if (spec.side)
      for (const d of mesh.GetDescendants()) if (d.IsA('SurfaceAppearance') && d.Parent?.Name.sub(1, 5) !== 'Face_') d.Color = spec.side;
    const rig = new AnimalRig(id, mesh, new CFrame(), 0);
    const head = mesh.FindFirstChild('Head', true);
    this.stands.push({
      spec, body, mesh, rig, height: mesh.Size.Y, posed: false, landed: spec.inAt === undefined,
      wear: Wear.forPlayer(mesh as MeshPart, id, spec.who),
      eyes: head && head.IsA('Bone') ? new EyeLids(mesh as MeshPart, head, id) : undefined,
    });
  }

  /** A long stack of straw to stand on: its middle, and its size. */
  straw(parent: Instance, x: number, y: number, z: number, w: number, h: number, d: number): void {
    const n = math.floor(w / 4.4);
    const each = w / n;
    for (let i = 0; i < n; i++) {
      const at = new CFrame(x - w / 2 + each * (i + 0.5), y, z);
      part(parent, new Vector3(each - 0.1, h, d), at, STRAW, Enum.Material.Fabric);
      for (const s of [-1, 1]) part(parent, new Vector3(0.16, h + 0.06, d + 0.06), at.mul(new CFrame(s * each * 0.28, 0, 0)), rgb(150, 60, 44), Enum.Material.Fabric);
    }
  }

  isOpen(): boolean {
    return this.on;
  }

  ready(): boolean {
    return this.model !== undefined;
  }

  open(): void {
    const model = this.model;
    const cam = Workspace.CurrentCamera;
    if (!model || !cam || this.on) return;
    this.on = true;
    this.t = 0;
    model.Parent = Workspace;
    const effects = new Map<PostEffect, boolean>();
    const air = new Map<Atmosphere, number>();
    for (const e of Lighting.GetChildren()) {
      if (e.IsA('PostEffect')) {
        effects.set(e, e.Enabled);
        e.Enabled = false;
      } else if (e.IsA('Atmosphere')) {
        air.set(e, e.Density);
        e.Density = 0;
      }
    }
    this.saved = { clock: Lighting.ClockTime, exposure: Lighting.ExposureCompensation, brightness: Lighting.Brightness, ambient: Lighting.Ambient, outdoor: Lighting.OutdoorAmbient, fov: cam.FieldOfView, effects, air };
    pauseSky(true);
    setCinematic(false);
    RunService.BindToRenderStep(BIND, Enum.RenderPriority.Camera.Value + 4, (dt) => this.step(dt));
  }

  /** Take it all down. The camera is left to whoever comes next (`handBack` in cinema.ts). */
  close(): void {
    this.serial++;
    if (this.on) {
      RunService.UnbindFromRenderStep(BIND);
      const s = this.saved;
      const cam = Workspace.CurrentCamera;
      if (s) {
        pauseSky(false);
        Lighting.ClockTime = s.clock;
        Lighting.ExposureCompensation = s.exposure;
        Lighting.Brightness = s.brightness;
        Lighting.Ambient = s.ambient;
        Lighting.OutdoorAmbient = s.outdoor;
        for (const [e, on] of s.effects) if (e.Parent) e.Enabled = on;
        for (const [a, d] of s.air) if (a.Parent) a.Density = d;
        if (cam) cam.FieldOfView = s.fov;
      }
      this.saved = undefined;
      this.on = false;
    }
    for (const s of this.stands) {
      s.wear.destroy();
      s.eyes?.destroy();
    }
    this.stands.clear();
    this.model?.Destroy();
    this.model = undefined;
  }

  /** Just over someone's head, in the world, for a name. */
  headOf(who: Player): Vector3 | undefined {
    const s = this.stands.find((x) => x.spec.who === who);
    return s ? SHOW_AT.add(s.spec.at).add(new Vector3(0, s.height + 1.3, 0)) : undefined;
  }

  private step(dt: number): void {
    const cam = Workspace.CurrentCamera;
    if (!cam || pickerStatus.open) return;
    this.t += dt;
    const t = this.t;
    // Late afternoon whatever the farm's clock says; kept there, since the sky's own loop is paused.
    Lighting.ClockTime = 15.4;
    // The farm's own night is lifted a good deal, which would burn this white.
    Lighting.ExposureCompensation = 0;
    Lighting.Brightness = 1.1;
    Lighting.Ambient = rgb(70, 64, 64);
    Lighting.OutdoorAmbient = rgb(104, 102, 108);
    // Reduced motion: one still view (UX audit C22).
    const still = playerSettings().motion !== 'full';
    const shot = this.camera(still ? 99 : t, cam.ViewportSize.X / math.max(1, cam.ViewportSize.Y));
    cam.CameraType = Enum.CameraType.Scriptable;
    cam.CFrame = CFrame.lookAt(SHOW_AT.add(shot.at), SHOW_AT.add(shot.look));
    cam.Focus = cam.CFrame;
    cam.FieldOfView = shot.fov;
    for (const s of this.stands) {
      const since = s.spec.inAt !== undefined ? t - s.spec.inAt : 1;
      const out = since < 0;
      const k = math.clamp(since / 0.35, 0, 1);
      const lift = s.spec.inAt === undefined ? 0 : (1 - k * k) * 9;
      if (!s.landed && k >= 1) {
        s.landed = true;
        s.rig.heroLand();
      }
      if (!s.posed && t >= (s.spec.poseAt ?? 0.3) && s.landed) {
        s.posed = true;
        s.rig.victoryPose(poseOf(s.spec.who));
        s.eyes?.laugh(3);
      }
      s.rig.step({ dt, velocity: Vector3.zero, move: k < 1 ? Move.Jet : Move.Walk, grounded: k >= 1, aimYaw: 0, aimPitch: 0, rootYaw: 0, dead: false });
      const base = SHOW_AT.add(s.spec.at).add(new Vector3(0, s.height / 2 + lift + (out ? 400 : 0), 0));
      s.mesh.CFrame = new CFrame(base).mul(CFrame.Angles(0, math.pi + s.spec.face, 0)).mul(s.rig.body);
      s.wear.step(dt);
      if (s.eyes) {
        s.eyes.mood = s.rig.mood();
        s.eyes.step(dt, 1, false, false);
      }
    }
  }
}

/** One stage for the lineup and the podium: they are never on together. */
export const showStage = new ShowStage();

// ---------------------------------------------------------------- the podium

const METAL: [Color3, Color3][] = [
  [rgb(226, 166, 52), rgb(186, 120, 28)],
  [rgb(164, 174, 190), rgb(118, 130, 152)],
  [rgb(176, 108, 62), rgb(132, 74, 38)],
];
/** Where the three stand, first to third: across, and how high. */
const STEPS: [number, number][] = [[0, 4.2], [-7.4, 2.9], [7.4, 2]];
const BLOCK_W = 6.6;
const BLOCK_D = 6;

/** The winners' steps: gold, silver and bronze, straw underneath, each with its number (8.15). */
export function podiumBlocks(parent: Instance): void {
  STEPS.forEach(([x, h], i) => {
    const [face, edge] = METAL[i];
    const block = part(parent, new Vector3(BLOCK_W, h, BLOCK_D), new CFrame(x, h / 2, 0), face, Enum.Material.SmoothPlastic);
    block.Reflectance = 0.03;
    part(parent, new Vector3(BLOCK_W + 0.5, 0.5, BLOCK_D + 0.5), new CFrame(x, h - 0.1, 0), edge, Enum.Material.SmoothPlastic);
    part(parent, new Vector3(BLOCK_W + 0.3, 0.5, BLOCK_D + 0.3), new CFrame(x, 0.25, 0), rgb(112, 74, 46), Enum.Material.WoodPlanks);
    const gui = new Instance('SurfaceGui');
    gui.Face = Enum.NormalId.Back;
    gui.LightInfluence = 0.4;
    gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
    gui.PixelsPerStud = 40;
    gui.Parent = block;
    const n = new Instance('TextLabel');
    n.BackgroundTransparency = 1;
    n.Size = UDim2.fromScale(1, 1);
    n.Font = Enum.Font.FredokaOne;
    n.Text = `${i + 1}`;
    n.TextSize = math.min(110, h * 30);
    n.TextColor3 = rgb(255, 250, 240);
    n.TextStrokeColor3 = edge.Lerp(new Color3(0, 0, 0), 0.5);
    n.TextStrokeTransparency = 0.1;
    n.Parent = gui;
  });
  for (const s of [-1, 1]) bale(parent, s * 13.4, 0, -1.5, s * 0.35);
}

export function podiumSpots(top: Player[]): StandSpec[] {
  const out: StandSpec[] = [];
  STEPS.forEach(([x, h], i) => {
    const who = top[i];
    // Third first, the winner last.
    const inAt = 0.25 + (2 - i) * 0.35;
    if (who) out.push({ who, at: new Vector3(x, h + 0.15, 0), face: -x * 0.03, inAt, poseAt: inAt + 0.5 });
  });
  return out;
}

/** The front of a step, for the score on it. */
export function podiumFront(i: number): Vector3 {
  const [x, h] = STEPS[i];
  return SHOW_AT.add(new Vector3(x, h, BLOCK_D / 2));
}

/** Framed so the three stand between the results' side panels, above the vote cards. */
export const podiumCamera: ShowCamera = (t, aspect) => {
  const fov = 36;
  const tan = math.tan(math.rad(fov / 2));
  // 24 studs across has to fit the middle 45% of a wide screen; a narrow one has them on the right only.
  const share = aspect > 1.5 ? 0.46 : 0.6;
  const d = math.max(30, 24 / (2 * tan * aspect * share));
  const k = 1 - math.min(1, t / 2.2);
  const ease = k * k * k;
  const sway = math.sin(t * 0.25) * 1.2;
  // A tablet has the results down its right side only: the three stand left of the middle.
  const side = aspect > 1.5 || !isPhone() ? 0 : 6;
  return { at: new Vector3(side + ease * 16 + sway, 7 + ease * 5, d + ease * 14), look: new Vector3(side, d * 0.15, 0), fov };
};
