import { ContentProvider, Lighting, ReplicatedStorage, RunService, Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { matchState } from 'shared/net';
import { AnimalRig, Move } from 'shared/rig';
import type { WeaponId } from 'shared/weapons';
import { isAnimalId } from './animalid';
import { Wear } from './cosmetics/wear';
import { EyeLids } from './eyes';
import { HeldProp } from './held';
import { perf } from './perf';
import { pickerStatus } from './pickerStage';
import { filmSky, setCinematic } from './sky';
import { playerSettings } from './settings';
import { cinemaStatus } from './showstatus';
import { buildSet, groundUp, layGround, SET, STEPS } from './showfarm';
import { isPhone } from './ui/style';

/**
 * The shows on the film set (client/showfarm.ts): the real heroes in their outfits for the lineup
 * before a match (AAA audit 8.5, 8.6), on the winners' podium after it (8.15), and posed with their
 * weapons behind the loading screens. Only this screen sees it, and only while a show is on.
 */
const BIND = 'ShowStage';
const rgb = Color3.fromRGB;
/** The hour of each show: low golden sun, or the rose dusk after a match lost. */
const GOLDEN = 17;
const DUSK = 17.75;
/** The sky's own effects (client/sky.ts); any other, such as the twister's grade, is off during a show. */
const SKY_FX = new Set(['CluckBloom', 'CluckSunRays', 'CluckGrade', 'CluckFocus']);

/** A soft lamp for the faces, from the camera's side. */
function lamp(parent: Instance, from: Vector3, aim: Vector3, color: Color3, brightness: number, angle = 70): void {
  const holder = new Instance('Part');
  holder.Anchored = true;
  holder.CanCollide = false;
  holder.CanQuery = false;
  holder.CanTouch = false;
  holder.CastShadow = false;
  holder.Transparency = 1;
  holder.Size = Vector3.one;
  holder.CFrame = SET.mul(CFrame.lookAt(from, aim));
  const spot = new Instance('SpotLight');
  spot.Face = Enum.NormalId.Front;
  spot.Angle = angle;
  spot.Range = 60;
  spot.Brightness = brightness;
  spot.Color = color;
  spot.Shadows = false;
  spot.Parent = holder;
  holder.Parent = parent;
}

export interface StandSpec {
  who?: Player;
  /** Which hero, when it's nobody's in particular (the loading pictures). */
  hero?: AnimalId;
  gun?: WeaponId;
  move?: Move;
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
  wear?: Wear;
  held?: HeldProp;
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
  private saved?: { clock: number; exposure: number; brightness: number; ambient: Color3; outdoor: Color3; fov: number; effects: Map<PostEffect, boolean> };
  private serial = 0;
  /** Over everything, the hero picker too: the first loading screen. */
  private over = false;
  private season = 'summer';
  private calm = false;
  private groundAt = 0;
  private sails?: Model;
  private dressed = false;

  /** Put the farm up and dress everyone, a hero or two a frame, out of sight until `open`. */
  prepare(specs: StandSpec[], camera: ShowCamera, opts: { calm?: boolean; season?: string; over?: boolean; sides?: [Color3, Color3]; extras?: (parent: Instance) => void } = {}): void {
    this.close();
    const mine = ++this.serial;
    const biome = opts.season ?? matchState().GetAttribute('biome');
    this.season = typeIs(biome, 'string') ? biome : 'summer';
    this.calm = opts.calm === true;
    this.over = opts.over === true;
    layGround(this.season);
    const model = buildSet({ season: this.season, sides: opts.sides, plain: perf().lights <= 6 });
    opts.extras?.(model);
    // Cool from the shadow side and warm from behind, as a photographer would: the sun does the rest.
    lamp(model, new Vector3(20, 12, 24), new Vector3(0, 4, 0), rgb(206, 220, 255), 0.55, 80);
    lamp(model, new Vector3(0, 17, -24), new Vector3(0, 4, 0), this.calm ? rgb(255, 170, 120) : rgb(255, 206, 140), 1.2, 110);
    this.sails = model.FindFirstChild('Sails') as Model | undefined;
    this.model = model;
    this.camera = camera;
    this.t = 0;
    this.dressed = false;
    task.spawn(() => {
      let n = 0;
      for (const s of specs) {
        if (this.serial !== mine) return;
        this.stand(model, s);
        n++;
        if (n % 2 === 0) RunService.RenderStepped.Wait();
      }
      if (this.serial === mine) this.dressed = true;
    });
  }

  /** Wait (at most `most` seconds) until the set's models and pictures have arrived. False if nobody is standing on it by then. */
  settle(most: number): boolean {
    const mine = this.serial;
    const until_ = os.clock() + most;
    while (!this.dressed && os.clock() < until_ && this.serial === mine) task.wait();
    const model = this.model;
    if (!model || this.serial !== mine) return false;
    let got = false;
    task.spawn(() => {
      pcall(() => ContentProvider.PreloadAsync([model]));
      got = true;
    });
    while (!got && os.clock() < until_ && this.serial === mine) task.wait();
    return this.serial === mine && this.dressed;
  }

  private stand(model: Model, spec: StandSpec): void {
    const who = spec.who;
    const id = spec.hero ?? (who ? heroOf(who) : 'Chicken');
    // On the first loading screen the heroes' own models may still be on their way.
    const template = ReplicatedStorage.WaitForChild('AnimalBodies', 8)?.WaitForChild(id, 8);
    template?.WaitForChild('AnimalPart', 8);
    if (!template || !template.IsA('Model') || this.model !== model) return;
    const body = template.Clone();
    const mesh = body.FindFirstChild('AnimalPart');
    if (!mesh || !mesh.IsA('BasePart')) return;
    for (const d of body.GetDescendants()) if (d.IsA('BasePart')) d.Anchored = true;
    body.PrimaryPart = mesh;
    body.PivotTo(SET.mul(new CFrame(spec.at.add(new Vector3(0, mesh.Size.Y / 2, 0)))));
    body.Parent = model;
    if (spec.side)
      for (const d of mesh.GetDescendants()) if (d.IsA('SurfaceAppearance') && d.Parent?.Name.sub(1, 5) !== 'Face_') d.Color = spec.side;
    const rig = new AnimalRig(id, mesh, new CFrame(), 0);
    const head = mesh.FindFirstChild('Head', true);
    this.stands.push({
      spec, body, mesh, rig, height: mesh.Size.Y, posed: false, landed: spec.inAt === undefined,
      wear: who ? Wear.forPlayer(mesh as MeshPart, id, who) : undefined,
      held: spec.gun !== undefined ? new HeldProp(body, rig) : undefined,
      eyes: head && head.IsA('Bone') ? new EyeLids(mesh as MeshPart, head, id) : undefined,
    });
  }

  isOpen(): boolean {
    return this.on;
  }

  isPoster(): boolean {
    return this.on && this.over;
  }

  ready(): boolean {
    return this.model !== undefined;
  }

  open(): void {
    const model = this.model;
    const cam = Workspace.CurrentCamera;
    if (!model || !cam || this.on) return;
    this.on = true;
    cinemaStatus.stage = true;
    this.t = 0;
    model.Parent = Workspace;
    const effects = new Map<PostEffect, boolean>();
    for (const e of Lighting.GetChildren())
      if (e.IsA('PostEffect')) {
        effects.set(e, e.Enabled);
        if (!SKY_FX.has(e.Name)) e.Enabled = false;
      }
    this.saved = { clock: Lighting.ClockTime, exposure: Lighting.ExposureCompensation, brightness: Lighting.Brightness, ambient: Lighting.Ambient, outdoor: Lighting.OutdoorAmbient, fov: cam.FieldOfView, effects };
    setCinematic(false);
    this.step(0);
    RunService.BindToRenderStep(BIND, Enum.RenderPriority.Camera.Value + 6, (dt) => this.step(dt));
  }

  /** Take it all down. The camera is left to whoever comes next (`handBack` in cinema.ts). */
  close(): void {
    this.serial++;
    if (this.on) {
      RunService.UnbindFromRenderStep(BIND);
      const s = this.saved;
      const cam = Workspace.CurrentCamera;
      if (s) {
        Lighting.ClockTime = s.clock;
        Lighting.ExposureCompensation = s.exposure;
        Lighting.Brightness = s.brightness;
        Lighting.Ambient = s.ambient;
        Lighting.OutdoorAmbient = s.outdoor;
        for (const [e, on] of s.effects) if (e.Parent) e.Enabled = on;
        if (cam) cam.FieldOfView = s.fov;
        // Last, so a running sky lights the farm again at once.
        filmSky(undefined);
      }
      this.saved = undefined;
      this.on = false;
      cinemaStatus.stage = false;
    }
    for (const s of this.stands) {
      s.wear?.destroy();
      s.eyes?.destroy();
    }
    this.stands.clear();
    this.model?.Destroy();
    this.model = undefined;
  }

  /** Just over someone's head, in the world, for a name. */
  headOf(who: Player): Vector3 | undefined {
    const s = this.stands.find((x) => x.spec.who === who);
    return s ? SET.mul(s.spec.at.add(new Vector3(0, s.height + 1.3, 0))) : undefined;
  }

  private step(dt: number): void {
    const cam = Workspace.CurrentCamera;
    // The hero picker opened over a show takes the camera, unless the show is a loading screen.
    if (!cam || (pickerStatus.open && !this.over)) return filmSky(undefined);
    this.t += dt;
    const t = this.t;
    this.groundAt -= dt;
    if (this.groundAt <= 0) {
      this.groundAt = 0.2;
      if (!groundUp()) layGround(this.season);
    }
    this.sails?.PivotTo(this.sails.GetPivot().mul(CFrame.Angles(0, 0, dt * 0.35)));
    // Reduced motion: one still view (UX audit C22).
    const still = playerSettings().tilt !== 'full';
    const shot = this.camera(still ? 99 : t, cam.ViewportSize.X / math.max(1, cam.ViewportSize.Y));
    filmSky({ hour: this.calm ? DUSK : GOLDEN, focus: shot.at.sub(shot.look).Magnitude });
    cam.CameraType = Enum.CameraType.Scriptable;
    cam.CFrame = SET.mul(CFrame.lookAt(shot.at, shot.look));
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
        if (s.spec.who) {
          s.rig.victoryPose(poseOf(s.spec.who));
          s.eyes?.laugh(3);
        }
      }
      s.rig.step({ dt, velocity: Vector3.zero, move: k < 1 ? Move.Jet : (s.spec.move ?? Move.Walk), grounded: k >= 1 && s.spec.move !== Move.Jet, aimYaw: 0, aimPitch: 0, rootYaw: 0, dead: false });
      const base = s.spec.at.add(new Vector3(0, s.height / 2 + lift + (out ? 400 : 0), 0));
      s.mesh.CFrame = SET.mul(new CFrame(base)).mul(CFrame.Angles(0, math.pi + s.spec.face, 0)).mul(s.rig.body);
      s.wear?.step(dt);
      if (s.held) {
        s.held.set(s.spec.gun);
        s.held.step(s.mesh.CFrame);
      }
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

export function podiumSpots(top: Player[]): StandSpec[] {
  const out: StandSpec[] = [];
  STEPS.forEach(([x, h], i) => {
    const who = top[i];
    // Third first, the winner last.
    const inAt = 0.25 + (2 - i) * 0.35;
    if (who) out.push({ who, at: new Vector3(x, h, 0), face: -x * 0.03, inAt, poseAt: inAt + 0.5 });
  });
  return out;
}

/** Framed so the three stand between the results' side panels, above the vote cards. */
export const podiumCamera: ShowCamera = (t, aspect) => {
  const fov = 36;
  const tan = math.tan(math.rad(fov / 2));
  // 26 studs across has to fit the middle 45% of a wide screen; a narrow one has them on both sides too, a phone on the right only.
  const share = aspect > 1.5 ? 0.46 : isPhone() ? 0.6 : 0.5;
  const d = math.max(30, 26 / (2 * tan * aspect * share));
  const k = 1 - math.min(1, t / 2.2);
  const ease = k * k * k;
  const sway = math.sin(t * 0.25) * 1.2;
  // A tablet has the results down its right side only: the three stand left of the middle.
  const side = aspect > 1.5 || !isPhone() ? 0 : 6;
  return { at: new Vector3(side + ease * 16 + sway, 7.4 + ease * 5, d + ease * 14), look: new Vector3(side, 1.4 + d * 0.15, 0), fov };
};

// ---------------------------------------------------------------- the loading pictures

/** Who stands where behind the loading screens: ready for a fight, weapons up, all with their feet on the ground. */
const CAST: StandSpec[] = [
  { hero: 'Chicken', gun: 'EggLauncher', at: new Vector3(0.4, 0, 3.5), face: 0.35 },
  { hero: 'Cow', gun: 'CornPopper', at: new Vector3(7.6, 0, -1), face: -0.35 },
  { hero: 'Pig', gun: 'PumpkinLobber', at: new Vector3(-7, 0, 0), face: 0.4 },
  { hero: 'Violet', gun: 'PeaRailgun', at: new Vector3(-13, 0, -3), face: 0.5 },
  { hero: 'Flint', gun: 'ChiliSizzler', at: new Vector3(13.6, 0, -3), face: -0.5 },
];

const posterCamera: ShowCamera = (t, aspect) => {
  const fov = 36;
  const d = math.max(27, 17.5 / (math.tan(math.rad(fov / 2)) * math.max(1, aspect)));
  // A slow push in from the side.
  const k = math.exp(-t / 5);
  return { at: new Vector3(-2 + k * 5, 2.6 + k * 1.2, d * (1 + k * 0.12)), look: new Vector3(0, 2.6 + d * 0.075, 0), fov };
};

/** The heroes on the farm of `season`, for a loading screen: prepare it here, then open it. */
export function preparePoster(season?: string, over = false): void {
  showStage.prepare(CAST, posterCamera, { season, over });
}
