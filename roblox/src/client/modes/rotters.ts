import { Players, ReplicatedStorage, RunService, Workspace } from '@rbxts/services';
import { remote } from 'shared/net';
import { WAVES } from 'shared/horde';
import {
  ARM_L, ARM_L_OUT, ARM_R, ARM_R_OUT, ATTACK, BOB, CLAMBER, DEATH, HEAD_PITCH, HEAD_ROLL, JAW, LEAN, LEG_L, LEG_R, ROLL, WALK,
  blendInto, newPose, sample, type Pose,
} from 'shared/rotterclips';
import { PAD_R, TOP_Y } from 'shared/mountain';
import { C, DISPLAY, BODY, guiOf, isPhone, make, plate, screen } from '../ui/style';
import { qualityLevel } from '../fxbudget';
import { modeId, num, state } from './kit';
import { FLARES_PER_WAVE } from 'shared/nightwatch';
import { labelIn } from '../holding';
import { playerSettings } from '../settings';

/**
 * Last Chopper Out on this client: draws every Rotter from the server's snapshots, the kill bursts,
 * the rescue chopper and the wave panel. Each Rotter is the 12-piece model from Props.Rotter (plain
 * parts if the place hasn't got it), posed from the baked clips in shared/rotterclips: a shambling
 * walk, clawing, clambering up the pile, and falling over when shot.
 *
 * Each snapshot (ten a second) gives every Rotter's place; between them each one glides from
 * where it is drawn to where it was last reported, so the crowd moves smoothly. Rotters far from
 * the camera are posed every third frame. All parts move with one BulkMoveTo a frame.
 *
 * Studio: with the Workspace attribute HordeTest set, the Output gets how many are drawn and the
 * frame rate every 5 seconds.
 */
const SNAPSHOT_SECONDS = 0.1;
const FAR = 220;
/** Past this, only the body, head and glowing eyes are drawn (plan 2.03): limbs are lost at that size. */
const OUTLINE = 300;

/**
 * How many Rotters this device draws at once, nearest first (plan 2.05). The server sends them
 * all; a weaker device leaves the farthest undrawn. Phones start at 60 until one is measured.
 * Studio: Workspace HordeDrawCap overrides it.
 */
function drawCap(): number {
  const set = RunService.IsStudio() ? Workspace.GetAttribute('HordeDrawCap') : undefined;
  if (typeIs(set, 'number') && set > 0) return set;
  const level = qualityLevel();
  return isPhone() ? math.clamp(30 + level * 8, 40, 60) : math.clamp(40 + level * 16, 80, 200);
}
const HIDDEN = new CFrame(0, -5000, 0);
/** Studs a Rotter covers in one stagger (left and right step). */
const STRIDE = 4.6;
/** How fast it eases into and out of clawing or clambering (whole blends a second). */
const BLEND_RATE = 5;
/** Snapshot flag: on the pile at the fence. */
const PILED = 16;
/** At most this many falling over at once; the rest just burst. */
const MAX_DYING = 24;
/** Seconds it lies there sinking into the ground after the fall. */
const DEATH_SINK = 0.6;
/** Lift that lays it on its back on the ground: 0.8 on the flat, less as most fall back down a slope (playtest). */
const BACK_DEPTH = 0.5;

interface Dying {
  body: Body;
  pos: Vector3;
  yaw: number;
  age: number;
  from: Pose;
}

const SKINS = [Color3.fromRGB(156, 138, 124), Color3.fromRGB(138, 146, 118), Color3.fromRGB(150, 130, 132), Color3.fromRGB(128, 136, 140)];
const CLOTHES = [Color3.fromRGB(62, 78, 108), Color3.fromRGB(96, 74, 54), Color3.fromRGB(112, 58, 50), Color3.fromRGB(74, 86, 66)];
const MOSS = Color3.fromRGB(92, 120, 64);
const DARK = Color3.fromRGB(70, 58, 52);
const RAW = Color3.fromRGB(128, 70, 70);
const EYE = Color3.fromRGB(182, 240, 80);

/** What each part of a Rotter hangs from, for the pose. */
type Role = 'torso' | 'head' | 'jaw' | 'armL' | 'armR' | 'legL' | 'legR';

/** Joint pivots, from the feet, in studs (Rotter faces -Z). */
interface Joints {
  waist: Vector3;
  neck: Vector3;
  jaw: Vector3;
  shoulderL: Vector3;
  shoulderR: Vector3;
  hipL: Vector3;
  hipR: Vector3;
}

interface Body {
  model: Model;
  parts: BasePart[];
  /** Each part's place on the body, from the feet, before the pose. */
  rest: CFrame[];
  role: Role[];
  /** Kept when it is drawn as a far-off outline (body, head, glowing eyes). */
  outline: boolean[];
  joints: Joints;
}

interface Drawn {
  body: Body;
  from: Vector3;
  to: Vector3;
  yawFrom: number;
  yawTo: number;
  t0: number;
  attacking: boolean;
  /** On the pile at the fence, scrambling over the others. */
  piled: boolean;
  /** What it's doing (the server's order): 0 climbing, 1 at the fence, 2 inside, 3 chasing, 4 going back. */
  doing: number;
  /** How far each clip is blended in, easing toward the flags. */
  attackW: number;
  pileW: number;
  /** Walk cycle, 0 to 1 a stride; attack and clamber run on their own clock. */
  phase: number;
  clock: number;
  pos: Vector3;
  yaw: number;
  seen: number;
  /** How it is drawn now: 'full', 'outline' (far), or 'off' (over this device's cap). */
  look: 'full' | 'outline' | 'off';
  /** The look its parts were last placed for (a change re-places all of them). */
  hiddenLook?: 'full' | 'outline' | 'off';
}

function piece(model: Model, size: Vector3, color: Color3, material: Enum.Material = Enum.Material.SmoothPlastic, shape?: Enum.PartType): BasePart {
  const p = new Instance('Part');
  p.Size = size;
  p.Color = color;
  p.Material = material;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.TopSurface = Enum.SurfaceType.Smooth;
  p.BottomSurface = Enum.SurfaceType.Smooth;
  if (shape) p.Shape = shape;
  p.CFrame = HIDDEN;
  p.Parent = model;
  return p;
}

/**
 * The model (plan 2.01): 12 pieces, about 1,500 triangles, made in Blender (art/rotter) and kept in
 * ReplicatedStorage.Props.Rotter. Each entry: piece name, what it hangs from, its centre from the
 * feet in studs as built, material, and whether it stays in the far outline. Colours come from the
 * game so a crowd isn't all one Rotter.
 */
const MESH_PIECES: [string, Role, Vector3, Enum.Material, boolean][] = [
  ['Torso', 'torso', new Vector3(0.012, 3.247, -0.215), Enum.Material.SmoothPlastic, true],
  ['Overalls', 'torso', new Vector3(0, 3.337, -0.291), Enum.Material.Fabric, false],
  ['Moss', 'torso', new Vector3(0.665, 4.528, 0.21), Enum.Material.Grass, false],
  ['Gash', 'torso', new Vector3(1.198, 3.343, -0.438), Enum.Material.SmoothPlastic, false],
  ['Head', 'head', new Vector3(-0.117, 4.873, -1.327), Enum.Material.SmoothPlastic, true],
  ['Snout', 'head', new Vector3(0.001, 4.609, -2.297), Enum.Material.SmoothPlastic, false],
  ['Eyes', 'head', new Vector3(-0.018, 5.03, -2.12), Enum.Material.Neon, true],
  ['Jaw', 'jaw', new Vector3(0, 4.049, -2.05), Enum.Material.SmoothPlastic, false],
  ['ArmL', 'armL', new Vector3(-1.375, 4.02, -2.039), Enum.Material.SmoothPlastic, false],
  ['ArmR', 'armR', new Vector3(1.403, 4.121, -2.05), Enum.Material.SmoothPlastic, false],
  ['LegL', 'legL', new Vector3(-0.734, 1.094, -0.159), Enum.Material.Fabric, false],
  ['LegR', 'legR', new Vector3(0.735, 1.094, -0.1), Enum.Material.Fabric, false],
];
/** The torso's height as built, to read the import's scale from. */
const MESH_TORSO_HEIGHT = 2.836;
const MESH_JOINTS: Joints = {
  waist: new Vector3(0, 2.2, 0),
  neck: new Vector3(0, 4.4, -0.85),
  jaw: new Vector3(0, 4.25, -1.6),
  shoulderL: new Vector3(-1.25, 4.25, -0.75),
  shoulderR: new Vector3(1.25, 4.25, -0.75),
  hipL: new Vector3(-0.72, 2, 0),
  hipR: new Vector3(0.72, 2, 0),
};

/** The imported model, if this place has it. */
function meshTemplate(): Model | undefined {
  const m = ReplicatedStorage.FindFirstChild('Props')?.FindFirstChild('Rotter');
  if (!m || !m.IsA('Model')) return undefined;
  for (const [name] of MESH_PIECES) if (!m.FindFirstChild(name, true)?.IsA('BasePart')) return undefined;
  return m;
}

function colours(): { skin: Color3; arm: Color3; clothes: Color3 } {
  const skin = SKINS[math.random(0, SKINS.size() - 1)];
  // One arm often rotted further than the rest of it.
  const arm = math.random() < 0.5 ? skin.Lerp(MOSS, 0.45) : skin;
  return { skin, arm, clothes: CLOTHES[math.random(0, CLOTHES.size() - 1)] };
}

function meshBody(folder: Instance, template: Model): Body {
  const model = new Instance('Model');
  model.Name = 'Rotter';
  const torso = template.FindFirstChild('Torso', true) as BasePart;
  const scale = torso.Size.Y / MESH_TORSO_HEIGHT;
  const c = colours();
  const body: Body = { model, parts: [], rest: [], role: [], outline: [], joints: MESH_JOINTS };
  for (const [name, role, centre, material, outline] of MESH_PIECES) {
    const p = (template.FindFirstChild(name, true) as BasePart).Clone();
    for (const k of p.GetChildren()) if (!k.IsA('SpecialMesh')) k.Destroy();
    if (p.IsA('MeshPart')) p.TextureID = '';
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    p.Material = material;
    p.Color =
      name === 'Eyes' ? EYE
      : name === 'Moss' ? MOSS
      : name === 'Gash' || name === 'Snout' ? RAW
      : name === 'Overalls' || name === 'LegL' || name === 'LegR' ? c.clothes
      : name === 'ArmR' ? c.arm
      : name === 'Jaw' ? c.skin.Lerp(DARK, 0.25)
      : c.skin;
    p.CFrame = HIDDEN;
    p.Parent = model;
    body.parts.push(p);
    // Studio's Import 3D turns each mesh half round, so turn it back.
    body.rest.push(new CFrame(centre.mul(scale)).mul(CFrame.Angles(0, math.pi, 0)));
    body.role.push(role);
    body.outline.push(outline);
  }
  if (scale !== 1) {
    const j = MESH_JOINTS;
    body.joints = {
      waist: j.waist.mul(scale),
      neck: j.neck.mul(scale),
      jaw: j.jaw.mul(scale),
      shoulderL: j.shoulderL.mul(scale),
      shoulderR: j.shoulderR.mul(scale),
      hipL: j.hipL.mul(scale),
      hipR: j.hipR.mul(scale),
    };
  }
  model.Parent = folder;
  return body;
}

/** The plain-part stand-in, for a place without the model (a rotten pig, arms out, glowing eyes). */
function blockBody(folder: Instance): Body {
  const model = new Instance('Model');
  model.Name = 'Rotter';
  const c = colours();
  const body: Body = {
    model,
    parts: [],
    rest: [],
    role: [],
    outline: [],
    joints: {
      waist: new Vector3(0, 2, 0),
      neck: new Vector3(0, 4.4, -0.3),
      jaw: new Vector3(0, 4.9, -1.2),
      shoulderL: new Vector3(-1.6, 4, 0),
      shoulderR: new Vector3(1.6, 3.9, 0),
      hipL: new Vector3(-0.7, 1.9, 0),
      hipR: new Vector3(0.7, 1.9, 0),
    },
  };
  const add = (p: BasePart, at: CFrame, role: Role, outline = false) => {
    body.parts.push(p);
    body.rest.push(at);
    body.role.push(role);
    body.outline.push(outline);
  };
  // Forward is -Z. Feet at 0.
  add(piece(model, new Vector3(2.7, 2.8, 1.9), c.skin), new CFrame(0, 3.1, 0).mul(CFrame.Angles(math.rad(-12), 0, 0)), 'torso', true);
  add(piece(model, new Vector3(1.8, 1.6, 0.4), MOSS, Enum.Material.Grass), new CFrame(0.3, 2.8, -0.95), 'torso');
  add(piece(model, new Vector3(2.2, 2, 2.1), c.skin, Enum.Material.SmoothPlastic, Enum.PartType.Ball), new CFrame(0, 5.1, -0.5), 'head', true);
  add(piece(model, new Vector3(0.5, 1, 1), DARK, Enum.Material.SmoothPlastic, Enum.PartType.Cylinder), new CFrame(0, 4.9, -1.65).mul(CFrame.Angles(0, math.rad(90), 0)), 'jaw');
  add(piece(model, new Vector3(0.25, 0.9, 0.7), DARK), new CFrame(-0.85, 6.1, -0.3).mul(CFrame.Angles(0, 0, math.rad(30))), 'head');
  add(piece(model, new Vector3(0.25, 0.9, 0.7), DARK), new CFrame(0.85, 5.95, -0.3).mul(CFrame.Angles(0, 0, math.rad(-55))), 'head');
  add(piece(model, new Vector3(0.38, 0.38, 0.38), EYE, Enum.Material.Neon, Enum.PartType.Ball), new CFrame(-0.5, 5.45, -1.45), 'head', true);
  add(piece(model, new Vector3(0.32, 0.32, 0.32), EYE, Enum.Material.Neon, Enum.PartType.Ball), new CFrame(0.5, 5.4, -1.45), 'head', true);
  add(piece(model, new Vector3(0.6, 0.6, 2.4), c.skin), new CFrame(-1.6, 4, -1.1), 'armL');
  add(piece(model, new Vector3(0.6, 0.6, 2.4), c.arm, Enum.Material.Grass), new CFrame(1.6, 3.9, -1.1), 'armR');
  add(piece(model, new Vector3(0.85, 1.9, 0.85), c.clothes), new CFrame(-0.7, 0.95, 0), 'legL');
  add(piece(model, new Vector3(0.85, 1.9, 0.85), c.clothes), new CFrame(0.7, 0.95, 0), 'legR');
  model.Parent = folder;
  return body;
}

function newBody(folder: Instance): Body {
  const t = meshTemplate();
  return t ? meshBody(folder, t) : blockBody(folder);
}

/** A turn about a joint. */
function about(at: Vector3, rx: number, ry: number, rz: number): CFrame {
  return new CFrame(at).mul(CFrame.Angles(rx, ry, rz)).mul(new CFrame(at.mul(-1)));
}

const walkPose = newPose();
const clipPose = newPose();
const fallPose = newPose();

/** This frame's pose for one Rotter, from its baked clips (plan 2.02). */
function poseOf(d: Drawn, out: Pose): Pose {
  sample(WALK, d.phase, out);
  if (d.attackW > 0.01) blendInto(out, sample(ATTACK, d.clock / ATTACK.seconds, clipPose), d.attackW);
  if (d.pileW > 0.01) blendInto(out, sample(CLAMBER, d.clock / CLAMBER.seconds, clipPose), d.pileW);
  return out;
}

/** The part frames for a Rotter in a pose, at pos facing yaw. `fall` tips the whole body over from the feet. */
function placeBody(body: Body, pos: Vector3, yaw: number, p: Pose, out: CFrame[], fall = 0, sink = 0): void {
  const j = body.joints;
  const base = new CFrame(pos.sub(new Vector3(0, sink, 0))).mul(CFrame.Angles(0, -yaw - math.pi / 2, 0)).mul(CFrame.Angles(fall, 0, 0));
  const root = base.mul(new CFrame(0, p[BOB], 0));
  const torso = root.mul(about(j.waist, p[LEAN], 0, p[ROLL]));
  const head = torso.mul(about(j.neck, p[HEAD_PITCH], 0, p[HEAD_ROLL]));
  const jaw = head.mul(about(j.jaw, p[JAW], 0, 0));
  const armL = torso.mul(about(j.shoulderL, p[ARM_L], 0, -p[ARM_L_OUT]));
  const armR = torso.mul(about(j.shoulderR, p[ARM_R], 0, -p[ARM_R_OUT]));
  const legL = root.mul(about(j.hipL, p[LEG_L], 0, 0));
  const legR = root.mul(about(j.hipR, p[LEG_R], 0, 0));
  const frames: Record<Role, CFrame> = { torso, head, jaw, armL, armR, legL, legR };
  body.rest.forEach((r, i) => (out[i] = frames[body.role[i]].mul(r)));
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (math.pi * 2);
  if (d > math.pi) d -= math.pi * 2;
  if (d < -math.pi) d += math.pi * 2;
  return a + d * t;
}

// ---------------------------------------------------------------- kill bursts

interface Bit {
  part: BasePart;
  v: Vector3;
  spin: Vector3;
  age: number;
  life: number;
}

const bits: Bit[] = [];

/** A Rotter goes down in a puff of green spores and clods of compost. */
function burst(folder: Instance, at: Vector3): void {
  for (let i = 0; i < 9; i++) {
    const spore = i < 4;
    const p = new Instance('Part');
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    p.Material = spore ? Enum.Material.Neon : Enum.Material.Ground;
    p.Color = spore ? Color3.fromRGB(150, 210, 70) : i % 2 === 0 ? Color3.fromRGB(86, 64, 44) : Color3.fromRGB(96, 116, 60);
    p.Shape = spore ? Enum.PartType.Ball : Enum.PartType.Block;
    const s = spore ? math.random() * 0.8 + 0.6 : math.random() * 0.6 + 0.35;
    p.Size = new Vector3(s, s, s);
    p.Transparency = spore ? 0.35 : 0;
    p.CFrame = new CFrame(at.add(new Vector3(math.random() - 0.5, math.random() * 2 - 1, math.random() - 0.5)));
    p.Parent = folder;
    const a = math.random() * math.pi * 2;
    const out = spore ? 6 : 14;
    bits.push({
      part: p,
      v: new Vector3(math.cos(a) * out * math.random(), spore ? 4 + math.random() * 4 : 12 + math.random() * 10, math.sin(a) * out * math.random()),
      spin: new Vector3(math.random() * 8, math.random() * 8, math.random() * 8),
      age: 0,
      life: spore ? 1.1 : 0.9,
    });
  }
}

function stepBits(dt: number): void {
  for (let i = bits.size() - 1; i >= 0; i--) {
    const b = bits[i];
    b.age += dt;
    if (b.age >= b.life) {
      b.part.Destroy();
      bits.remove(i);
      continue;
    }
    const spore = b.part.Material === Enum.Material.Neon;
    b.v = b.v.add(new Vector3(0, spore ? 2 : -70, 0).mul(dt));
    b.part.CFrame = b.part.CFrame.add(b.v.mul(dt)).mul(CFrame.Angles(b.spin.X * dt, b.spin.Y * dt, b.spin.Z * dt));
    if (spore) {
      b.part.Size = b.part.Size.mul(1 + dt * 1.6);
      b.part.Transparency = 0.35 + 0.65 * (b.age / b.life);
    }
  }
}

// ---------------------------------------------------------------- the rescue chopper

interface Chopper {
  model: Model;
  parts: BasePart[];
  rest: CFrame[];
  rotor: number[];
  tail: number[];
  blink: BasePart;
}

/** Within this many studs of the chopper (across the ground), it turns see-through. */
const CHOPPER_SEE_THROUGH = 24;
let chopperFade = 0;

function newChopper(folder: Instance): Chopper {
  const model = new Instance('Model');
  model.Name = 'RescueChopper';
  const parts: BasePart[] = [];
  const rest: CFrame[] = [];
  const rotor: number[] = [];
  const tail: number[] = [];
  const add = (p: BasePart, at: CFrame) => {
    parts.push(p);
    rest.push(at);
    return parts.size() - 1;
  };
  // A rescue chopper: white with a red band, so it reads at night (playtest: olive was a black shape).
  const olive = Color3.fromRGB(232, 232, 226);
  const steel = Color3.fromRGB(120, 124, 128);
  // Forward is -Z; the skids' bottom at 0.
  add(piece(model, new Vector3(6.4, 5.6, 13), olive), new CFrame(0, 4.6, 0));
  add(piece(model, new Vector3(6, 4, 4), Color3.fromRGB(40, 54, 62), Enum.Material.Glass), new CFrame(0, 5.2, -7.4));
  add(piece(model, new Vector3(1.6, 1.8, 14), olive), new CFrame(0, 5.8, 13));
  add(piece(model, new Vector3(0.5, 4, 2.4), Color3.fromRGB(200, 44, 36)), new CFrame(0, 7.4, 19.6));
  add(piece(model, new Vector3(6.5, 1.2, 13.1), Color3.fromRGB(200, 44, 36)), new CFrame(0, 3.4, 0));
  add(piece(model, new Vector3(1.2, 1.2, 1.2), steel, Enum.Material.Metal), new CFrame(0, 7.9, 0));
  for (const side of [-1, 1]) {
    add(piece(model, new Vector3(0.4, 0.4, 14), steel, Enum.Material.Metal), new CFrame(side * 3.2, 0.2, -0.5));
    add(piece(model, new Vector3(0.3, 2, 0.3), steel, Enum.Material.Metal), new CFrame(side * 3.2, 1.2, -3.5));
    add(piece(model, new Vector3(0.3, 2, 0.3), steel, Enum.Material.Metal), new CFrame(side * 3.2, 1.2, 3));
  }
  // A hay-yellow panel on each side, and green and red running lights.
  for (const side of [-1, 1]) add(piece(model, new Vector3(0.1, 2.2, 3.4), C.hay), new CFrame(side * 3.25, 5.4, 1));
  add(piece(model, new Vector3(0.5, 0.5, 0.5), Color3.fromRGB(80, 255, 110), Enum.Material.Neon, Enum.PartType.Ball), new CFrame(3.3, 3.2, -5.6));
  add(piece(model, new Vector3(0.5, 0.5, 0.5), Color3.fromRGB(255, 70, 60), Enum.Material.Neon, Enum.PartType.Ball), new CFrame(-3.3, 3.2, -5.6));
  for (const angle of [0, math.pi / 2]) rotor.push(add(piece(model, new Vector3(1, 0.2, 34), steel, Enum.Material.Metal), new CFrame(0, 8.6, 0).mul(CFrame.Angles(0, angle, 0))));
  for (const angle of [0, math.pi / 2]) tail.push(add(piece(model, new Vector3(0.2, 5, 0.6), steel, Enum.Material.Metal), new CFrame(0.45, 7.4, 20).mul(CFrame.Angles(angle, 0, 0))));
  const blink = piece(model, new Vector3(0.6, 0.6, 0.6), Color3.fromRGB(255, 60, 40), Enum.Material.Neon, Enum.PartType.Ball);
  add(blink, new CFrame(0, 9.6, 20.4));
  const lamp = piece(model, new Vector3(1.2, 0.6, 1.2), Color3.fromRGB(255, 248, 220), Enum.Material.Neon);
  add(lamp, new CFrame(0, 1.6, -5));
  const search = new Instance('SpotLight');
  search.Face = Enum.NormalId.Bottom;
  search.Angle = 40;
  search.Range = 120;
  search.Brightness = 8;
  search.Shadows = false;
  search.Color = Color3.fromRGB(255, 246, 220);
  search.Parent = lamp;
  const cabin = new Instance('PointLight');
  cabin.Range = 18;
  cabin.Brightness = 1.2;
  cabin.Color = Color3.fromRGB(255, 230, 190);
  cabin.Parent = parts[0];
  model.Parent = folder;
  return { model, parts, rest, rotor, tail, blink };
}

function smooth(t: number): number {
  const c = math.clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/** Where the chopper is at server time `now`, and which way it faces, from the rescue times. */
function chopperPlace(now: number, land: number, lift: number | undefined, from: Vector3): [Vector3, Vector3] | undefined {
  const pad = new Vector3(0, TOP_Y + 0.6, 0);
  const hover = new Vector3(0, TOP_Y + 36, 0);
  const far = from.Unit.mul(1500).add(new Vector3(0, TOP_Y + 280, 0));
  const toPad = new Vector3(-from.X, 0, -from.Z).Unit;
  if (lift !== undefined && now >= lift) {
    const t = now - lift;
    if (t > 16) return undefined;
    // Straight up, then away and climbing, the way it came in reverse.
    const up = pad.Lerp(hover, smooth(t / 4));
    const away = math.max(0, t - 3);
    return [up.add(toPad.mul(away * away * 4)).add(new Vector3(0, away * 6, 0)), toPad];
  }
  const left = land - now;
  if (left > 40) return undefined;
  if (left > 8) return [far.Lerp(hover, smooth(1 - (left - 8) / 32)), toPad];
  if (left > 0) return [hover.Lerp(pad, smooth(1 - left / 8)), toPad];
  return [pad, toPad];
}

// ---------------------------------------------------------------- the wave panel

interface Panel {
  gui: ScreenGui;
  head: TextLabel;
  line: TextLabel;
  fence: TextLabel;
  /** Flares left this wave, and the key (plan 4.06). */
  flares: TextLabel;
}

function newPanel(): Panel {
  // Laid out and scaled like the rest of the HUD, so it lines up with the round map.
  const canvas = screen('HordeHud', 4);
  const gui = guiOf(canvas);
  gui.Enabled = false;
  // To the right of the round map, level with its top (playtest: it covered the map).
  const phone = isPhone();
  const f = plate(canvas, { AnchorPoint: new Vector2(0, 0), Position: phone ? UDim2.fromOffset(134, 112) : UDim2.fromOffset(180, 60), Size: UDim2.fromOffset(phone ? 210 : 260, 90) }, Color3.fromRGB(150, 210, 70));
  const label = (y: number, h: number, font: Enum.Font, size: number, color: Color3) =>
    make('TextLabel', {
      BackgroundTransparency: 1, Font: font, TextSize: size, TextColor3: color, Text: '',
      Position: UDim2.fromOffset(14, y), Size: new UDim2(1, -24, 0, h), TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 3,
      // Never past the plate's edge (playtest): shrink to fit, then cut short.
      TextScaled: false, TextTruncate: Enum.TextTruncate.AtEnd,
    }, f);
  const head = label(5, 24, DISPLAY, phone ? 18 : 20, C.light);
  const line = label(29, 18, BODY, phone ? 13 : 15, C.light);
  const fence = label(48, 18, BODY, phone ? 13 : 14, C.muted);
  const flares = label(66, 18, BODY, phone ? 13 : 14, Color3.fromRGB(255, 150, 120));
  for (const l of [head, line, fence, flares]) make('UITextSizeConstraint', { MinTextSize: 10, MaxTextSize: l.TextSize }, l);
  return { gui, head, line, fence, flares };
}

/** "First wave in 0:12"; at the very end the server is a moment behind, so it reads "any second". */
function inTime(what: string, seconds: number): string {
  return seconds <= 0.5 ? `${what} any second` : `${what} in ${clock(seconds)}`;
}

function clock(seconds: number): string {
  const s = math.max(0, math.ceil(seconds));
  return `${math.floor(s / 60)}:${'%02d'.format(s % 60)}`;
}

function showPanel(p: Panel): void {
  const on = modeId() === 'zombie_survival' && state.GetAttribute('phase') === 'live' && state.GetAttribute('hordePhase') !== undefined;
  p.gui.Enabled = on;
  if (!on) return;
  const phase = tostring(state.GetAttribute('hordePhase'));
  const now = Workspace.GetServerTimeNow();
  const ends = num('hordeEnds') - now;
  const wave = num('hordeWave');
  const waves = num('hordeWaves', WAVES.size());
  const left = num('hordeLeft');
  const lives = num('lives');
  // Not before the server has said (playtest: "0:00" and "0 lives" flashed as the match began).
  if (state.GetAttribute('lives') === undefined || state.GetAttribute('hordeEnds') === undefined) {
    p.gui.Enabled = false;
    return;
  }
  p.fence.Text = `Fence ${num('fenceUp')} of 20 standing  ·  ${lives} ${lives === 1 ? 'life' : 'lives'} left`;
  const held = Players.LocalPlayer.GetAttribute('Flares');
  const flares = typeIs(held, 'number') ? held : FLARES_PER_WAVE;
  const key = isPhone() ? 'FLARE button' : labelIn(playerSettings(), 'flare');
  p.flares.Text = flares > 0 ? `${flares} ${flares === 1 ? 'flare' : 'flares'} left  ·  ${key} throws one` : 'No flares left this wave';
  if (phase === 'setup') {
    p.head.Text = 'Get ready';
    p.line.Text = inTime('First wave', ends);
  } else if (phase === 'wave') {
    p.head.Text = `Wave ${wave} of ${waves}`;
    p.line.Text = `${left} Rotters left`;
  } else if (phase === 'break') {
    // Only "held" when they're all down (playtest: "held" with 16 still climbing).
    p.head.Text = left > 0 ? `Wave ${wave} over` : `Wave ${wave} held`;
    p.line.Text = inTime('Next wave', ends);
  } else if (phase === 'inbound') {
    p.head.Text = 'Chopper inbound';
    p.line.Text = `${inTime('Lands', num('chopperLand') - now)}: hold on!`;
  } else if (phase === 'landed') {
    p.head.Text = onPad() ? "You're on the pad!" : 'Get on the pad!';
    p.line.Text = inTime('Lifting off', num('chopperLift') - now);
  } else if (phase === 'test') {
    p.head.Text = 'Rotter test';
    p.line.Text = `${left} on the hill`;
  } else {
    // Your own result, not the team's (playtest: "Rescued!" when left behind).
    const mine = Players.LocalPlayer.GetAttribute('Rescued');
    p.head.Text = mine === true ? 'Rescued!' : mine === false ? 'Left behind!' : 'The chopper has gone';
    p.line.Text = mine === true ? 'You made it off the hill' : mine === false ? 'You missed the chopper' : '';
  }
}

/** Whether you're standing on the helipad, where the chopper takes you. */
export function onPad(): boolean {
  const at = (Players.LocalPlayer.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined)?.Position;
  return at !== undefined && at.X * at.X + at.Z * at.Z < (PAD_R + 4) ** 2 && math.abs(at.Y - TOP_Y) < 14;
}

// ---------------------------------------------------------------- start

/** The Rotters this client is drawing, for the minimap. */
let shown: Map<number, Drawn> | undefined;

/** Where each drawn Rotter is now. */
export function rotterSpots(): Vector3[] {
  const out: Vector3[] = [];
  if (shown) for (const [, d] of shown) out.push(d.pos);
  return out;
}

/** What a Rotter is doing, as the server last said: see Drawn.doing. */
export const CLIMBING = 0;
export const AT_FENCE = 1;

/** Each Rotter this client knows of: where it's drawn, which way it faces, what it's doing, and whether it's clawing. */
export function eachRotter(fn: (id: number, pos: Vector3, yaw: number, doing: number, attacking: boolean) => void): void {
  if (!shown) return;
  for (const [id, d] of shown) fn(id, d.pos, d.yaw, d.doing, d.attacking);
}

/** Where Rotter `id` is drawn and which way it faces, while it's on the hill. */
export function rotterAt(id: number): [Vector3, number] | undefined {
  const d = shown?.get(id);
  return d ? [d.pos, d.yaw] : undefined;
}

export function startRotters(): void {
  const folder = new Instance('Folder');
  folder.Name = 'Rotters';
  folder.Parent = Workspace;
  const drawn = new Map<number, Drawn>();
  shown = drawn;
  const pool: Body[] = [];
  let panel: Panel | undefined;
  let chopper: Chopper | undefined;
  let frame = 0;
  let statClock = 0;
  let frames = 0;
  let drawCost = 0;

  const dying: Dying[] = [];
  const release = (id: number) => {
    const d = drawn.get(id);
    if (!d) return;
    drawn.delete(id);
    for (const p of d.body.parts) p.CFrame = HIDDEN;
    pool.push(d.body);
  };

  remote('Horde').OnClientEvent.Connect((b: unknown) => {
    if (!typeIs(b, 'buffer') || buffer.len(b) < 2) return;
    const n = buffer.readu16(b, 0);
    if (buffer.len(b) < 2 + n * 11) return;
    const now = os.clock();
    const stamp = now;
    for (let i = 0; i < n; i++) {
      const o = 2 + i * 11;
      const id = buffer.readu16(b, o);
      const at = new Vector3(buffer.readi16(b, o + 2) / 4, buffer.readi16(b, o + 4) / 4, buffer.readi16(b, o + 6) / 4);
      const yaw = (buffer.readu8(b, o + 8) / 256) * math.pi * 2;
      const flags = buffer.readu8(b, o + 9);
      let d = drawn.get(id);
      if (!d) {
        const body = pool.pop() ?? newBody(folder);
        d = {
          body, from: at, to: at, yawFrom: yaw, yawTo: yaw, t0: now, attacking: false, piled: false, attackW: 0, pileW: 0,
          phase: math.random(), clock: math.random() * 2, pos: at, yaw, seen: stamp, look: 'full', doing: 0,
        };
        drawn.set(id, d);
      } else {
        d.from = d.pos;
        d.yawFrom = d.yaw;
        d.to = at;
        d.yawTo = yaw;
        d.t0 = now;
      }
      d.attacking = flags % 2 === 1;
      d.piled = flags >= PILED;
      d.doing = math.floor((flags % PILED) / 2);
      d.seen = stamp;
    }
    // Anything not in this snapshot has gone (killed, or the round ended).
    const gone: number[] = [];
    for (const [id, d] of drawn) if (d.seen !== stamp) gone.push(id);
    for (const id of gone) release(id);
  });

  remote('HordeDie').OnClientEvent.Connect((id: unknown, at: unknown) => {
    if (typeIs(id, 'number')) {
      const d = drawn.get(id);
      // A drawn one falls over before it goes; past the limit, or far off, it just goes.
      if (d && d.look === 'full' && dying.size() < MAX_DYING) {
        drawn.delete(id);
        dying.push({ body: d.body, pos: d.pos, yaw: d.yaw, age: 0, from: poseOf(d, newPose()) });
      } else release(id);
    }
    if (typeIs(at, 'Vector3')) burst(folder, at);
  });

  const parts: BasePart[] = [];
  const frames_: CFrame[] = [];
  const scratch: CFrame[] = [];
  RunService.RenderStepped.Connect((dt) => {
    const t0 = os.clock();
    frame++;
    const cam = Workspace.CurrentCamera?.CFrame.Position ?? Vector3.zero;
    parts.clear();
    frames_.clear();
    const now = os.clock();
    // Every half second: which are near enough to draw at all on this device.
    if (frame % 30 === 0) {
      const cap = drawCap();
      const all: [number, Drawn][] = [];
      for (const [, d] of drawn) all.push([d.pos.sub(cam).Magnitude, d]);
      if (all.size() > cap) {
        all.sort((a, b) => a[0] < b[0]);
        for (let i = 0; i < all.size(); i++) if (i >= cap) all[i][1].look = 'off';
          else if (all[i][1].look === 'off') all[i][1].look = 'full';
      } else for (const [, d] of all) if (d.look === 'off') d.look = 'full';
    }
    for (const [id, d] of drawn) {
      const t = math.min((now - d.t0) / SNAPSHOT_SECONDS, 1.25);
      const was = d.pos;
      d.pos = d.from.Lerp(d.to, t);
      d.yaw = lerpAngle(d.yawFrom, d.yawTo, math.min(t, 1));
      const moved = new Vector2(d.pos.X - was.X, d.pos.Z - was.Z).Magnitude;
      d.phase = (d.phase + moved / STRIDE) % 1;
      d.clock += dt;
      d.attackW = math.clamp(d.attackW + (d.attacking ? dt : -dt) * BLEND_RATE, 0, 1);
      d.pileW = math.clamp(d.pileW + (d.piled ? dt : -dt) * BLEND_RATE, 0, 1);
      const away = d.pos.sub(cam).Magnitude;
      const want = d.look === 'off' ? 'off' : away > OUTLINE ? 'outline' : 'full';
      const changed = want !== d.look || d.hiddenLook !== want;
      d.look = want;
      if (want === 'off') {
        // Parked out of sight once, then left alone.
        if (changed) {
          d.hiddenLook = want;
          for (const p of d.body.parts) {
            parts.push(p);
            frames_.push(HIDDEN);
          }
        }
        continue;
      }
      // Far ones are posed every third frame.
      if (!changed && away > FAR && (frame + id) % 3 !== 0) continue;
      d.hiddenLook = want;
      placeBody(d.body, d.pos, d.yaw, poseOf(d, walkPose), scratch);
      d.body.parts.forEach((p, i) => {
        if (want === 'outline' && !d.body.outline[i]) {
          // Limbs park out of sight when it turns to an outline, and stay there.
          if (changed) {
            parts.push(p);
            frames_.push(HIDDEN);
          }
          return;
        }
        parts.push(p);
        frames_.push(scratch[i]);
      });
    }
    for (let i = dying.size() - 1; i >= 0; i--) {
      const f = dying[i];
      f.age += dt;
      const done = f.age >= DEATH.seconds + DEATH_SINK;
      if (done) {
        for (const p of f.body.parts) {
          parts.push(p);
          frames_.push(HIDDEN);
        }
        pool.push(f.body);
        dying.remove(i);
        continue;
      }
      const t = f.age / DEATH.seconds;
      const p = sample(DEATH, t, clipPose);
      // Starts from wherever it was mid-stride, so it doesn't snap.
      blendInto(f.from, p, math.min(1, t * 4));
      const sink = math.max(0, f.age - DEATH.seconds) / DEATH_SINK;
      // The lean tips the whole body over from the feet; the knees buckle under it.
      const fall = math.max(0, f.from[LEAN]);
      for (let k = 0; k < f.from.size(); k++) fallPose[k] = f.from[k];
      fallPose[LEAN] = f.from[LEAN] - fall;
      fallPose[BOB] = 0;
      // Lying back, it rests on its round back rather than sinking into the ground (playtest).
      placeBody(f.body, f.pos, f.yaw, fallPose, scratch, fall, sink * 3 - math.sin(fall) * BACK_DEPTH);
      f.body.parts.forEach((part, k) => {
        parts.push(part);
        frames_.push(scratch[k]);
      });
    }
    if (parts.size() > 0) Workspace.BulkMoveTo(parts, frames_, Enum.BulkMoveMode.FireCFrameChanged);
    stepBits(dt);

    // The chopper, from the rescue times.
    const land = state.GetAttribute('chopperLand');
    const lift = state.GetAttribute('chopperLift');
    const place = typeIs(land, 'number') ? chopperPlace(Workspace.GetServerTimeNow(), land, typeIs(lift, 'number') ? lift : undefined, approach()) : undefined;
    if (place) {
      chopper = chopper ?? newChopper(folder);
      const [pos, facing] = place;
      const base = CFrame.lookAt(pos, pos.add(facing));
      const spin = now * 26;
      const out: CFrame[] = [];
      chopper.parts.forEach((_, i) => {
        let at = base.mul(chopper!.rest[i]);
        if (chopper!.rotor.includes(i)) at = base.mul(new CFrame(0, 8.6, 0)).mul(CFrame.Angles(0, spin + (i === chopper!.rotor[0] ? 0 : math.pi / 2), 0));
        if (chopper!.tail.includes(i)) at = base.mul(new CFrame(0.45, 7.4, 20)).mul(CFrame.Angles(spin * 1.6 + (i === chopper!.tail[0] ? 0 : math.pi / 2), 0, 0));
        out.push(at);
      });
      Workspace.BulkMoveTo(chopper.parts, out, Enum.BulkMoveMode.FireCFrameChanged);
      chopper.blink.Transparency = now % 1 < 0.15 ? 0 : 0.85;
      // See-through while you stand under or beside it, so your own hero stays in view (playtest).
      const me = (Players.LocalPlayer.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined)?.Position;
      const close = me !== undefined && new Vector2(me.X - pos.X, me.Z - pos.Z).Magnitude < CHOPPER_SEE_THROUGH && math.abs(me.Y - pos.Y) < 20;
      const fade = close ? 0.7 : 0;
      if (fade !== chopperFade) {
        chopperFade = fade;
        chopper.parts.forEach((p, i) => {
          if (!chopper!.rotor.includes(i) && p !== chopper!.blink) p.LocalTransparencyModifier = fade;
        });
      }
    } else if (chopper) {
      chopper.model.Destroy();
      chopper = undefined;
      chopperFade = 0;
    }

    panel = panel ?? newPanel();
    if (frame % 6 === 0) showPanel(panel);

    drawCost += os.clock() - t0;
    frames++;
    statClock += dt;
    if (statClock >= 5) {
      if (Workspace.GetAttribute('HordeTest') !== undefined && modeId() === 'zombie_survival') {
        let n = 0;
        // Drawn, not just known: those over this device's cap don't count.
        for (const [, d] of drawn) if (d.look !== 'off') n++;
        print(`[rotters] ${n} drawn, ${math.floor(frames / statClock + 0.5)} fps, drawing them ${math.floor((drawCost / frames) * 100000) / 100} ms a frame`);
      }
      statClock = 0;
      frames = 0;
      drawCost = 0;
    }
  });
}

/** The way the chopper comes in from, the same on every screen (from the round's seed). */
function approach(): Vector3 {
  const a = (num('seed') % 360) * (math.pi / 180);
  return new Vector3(math.cos(a), 0, math.sin(a));
}
