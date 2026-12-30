import { Players, ReplicatedStorage, RunService, Workspace } from '@rbxts/services';
import { remote } from 'shared/net';
import { CHOPPER_FLIGHT, ROTTER_KINDS, ROTTERS, WAVES, type RotterKind } from 'shared/horde';
import { EYE, MESH_LOOKS, builtBody, emptyBody, piece, placeFlyer, type Body, type Joints, type MeshLook, type Role } from './rotterlooks';
import {
  ARM_L, ARM_L_OUT, ARM_R, ARM_R_OUT, ATTACK, BOB, CLAMBER, DEATH, HEAD_PITCH, HEAD_ROLL, JAW, LEAN, LEG_L, LEG_R, ROLL, WALK,
  blendInto, newPose, sample, type Pose,
} from 'shared/rotterclips';
import { TOP_Y, onHelipad } from 'shared/mountain';
import { C, DISPLAY, BODY, guiOf, isPhone, make, plate, screen } from '../ui/style';
import { qualityLevel } from '../fxbudget';
import { modeId, num, state } from './kit';
import { Loop, play } from '../sound';
import { FLARES_PER_WAVE, searchSpot } from 'shared/nightwatch';
import { labelIn, usingPad } from '../holding';
import { touchShown } from 'shared/settings';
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
/** Snapshot flags: on the pile at the fence (or leaping it), and flinching from a hit. */
const PILED = 16;
const HURT = 32;
/** At most this many falling over at once; the rest just burst. */
const MAX_DYING = 24;
/** Seconds it lies there sinking into the ground after the fall. */
const DEATH_SINK = 0.6;
/** Lift that lays it on its back on the ground: 0.8 on the flat, less as most fall back down a slope (playtest). */
const BACK_DEPTH = 0.5;

interface Dying {
  body: Body;
  kind: RotterKind;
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

interface Drawn {
  body: Body;
  kind: RotterKind;
  /** Flinching from a hit (5.10), and how far the flinch is blended in. */
  hurt: boolean;
  hurtW: number;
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

function meshBody(folder: Instance, template: Model, kind: RotterKind = 'shambler', look?: MeshLook): Body {
  const torso = template.FindFirstChild('Torso', true) as BasePart;
  const size = look?.scale ?? 1;
  const scale = (torso.Size.Y / MESH_TORSO_HEIGHT) * size;
  const c = look ? { skin: look.skin, arm: look.skin.Lerp(MOSS, 0.3), clothes: look.clothes } : colours();
  const body = emptyBody(kind, MESH_JOINTS, STRIDE * size);
  const model = body.model;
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
    if (size !== 1) p.Size = p.Size.mul(size);
    if (name === 'Torso' && look?.wide !== undefined) p.Size = new Vector3(p.Size.X * look.wide, p.Size.Y * 1.1, p.Size.Z * look.wide);
    p.Color =
      name === 'Eyes' ? look?.eyes ?? EYE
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
  // What this kind adds: horns, boils, tusks (in the pig's own studs, before its scale).
  for (const [sz, cf, role, color, material, shape] of look?.extra ?? []) {
    body.parts.push(piece(model, sz.mul(scale), color, material, shape));
    body.rest.push(new CFrame(cf.Position.mul(scale)).mul(cf.Rotation));
    body.role.push(role);
    body.outline.push(false);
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
function blockBody(folder: Instance, kind: RotterKind = 'shambler'): Body {
  const c = colours();
  const body = emptyBody(kind, {
    waist: new Vector3(0, 2, 0),
    neck: new Vector3(0, 4.4, -0.3),
    jaw: new Vector3(0, 4.9, -1.2),
    shoulderL: new Vector3(-1.6, 4, 0),
    shoulderR: new Vector3(1.6, 3.9, 0),
    hipL: new Vector3(-0.7, 1.9, 0),
    hipR: new Vector3(0.7, 1.9, 0),
  }, STRIDE);
  const model = body.model;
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

function newBody(folder: Instance, kind: RotterKind): Body {
  const built = builtBody(kind);
  if (built) {
    built.model.Parent = folder;
    return built;
  }
  const t = meshTemplate();
  const look = MESH_LOOKS[kind];
  return t ? meshBody(folder, t, kind, look) : blockBody(folder, kind);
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
  // A hit (5.10): rocked back, head snapped up, arms thrown wide.
  if (d.hurtW > 0.01) {
    out[LEAN] -= 0.45 * d.hurtW;
    out[HEAD_PITCH] -= 0.5 * d.hurtW;
    out[ARM_L_OUT] += 0.5 * d.hurtW;
    out[ARM_R_OUT] += 0.5 * d.hurtW;
  }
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
  /** A feather or a wisp of straw: floats down instead of dropping. */
  drift?: boolean;
}

const bits: Bit[] = [];

/** What each kind leaves as it goes (5.11): its bits, the spores' colour, how many and how big. */
const BURSTS: Record<RotterKind, { bits: [Color3, Enum.Material][]; spore: Color3; n: number; size: number }> = {
  shambler: { bits: [[Color3.fromRGB(86, 64, 44), Enum.Material.Ground], [Color3.fromRGB(96, 116, 60), Enum.Material.Ground]], spore: Color3.fromRGB(150, 210, 70), n: 9, size: 1 },
  runner: { bits: [[Color3.fromRGB(214, 206, 186), Enum.Material.Fabric], [Color3.fromRGB(170, 40, 34), Enum.Material.Fabric]], spore: Color3.fromRGB(150, 210, 70), n: 8, size: 0.6 },
  brute: { bits: [[Color3.fromRGB(206, 198, 186), Enum.Material.Ground], [Color3.fromRGB(40, 34, 32), Enum.Material.Ground], [Color3.fromRGB(86, 64, 44), Enum.Material.Ground]], spore: Color3.fromRGB(150, 210, 70), n: 16, size: 1.5 },
  climber: { bits: [[Color3.fromRGB(214, 182, 96), Enum.Material.Grass], [Color3.fromRGB(150, 62, 50), Enum.Material.Fabric]], spore: Color3.fromRGB(230, 200, 120), n: 12, size: 0.8 },
  crow: { bits: [[Color3.fromRGB(34, 32, 38), Enum.Material.Fabric]], spore: Color3.fromRGB(60, 56, 64), n: 8, size: 0.5 },
  bloater: { bits: [[Color3.fromRGB(146, 164, 104), Enum.Material.Ground], [Color3.fromRGB(170, 240, 70), Enum.Material.Neon]], spore: Color3.fromRGB(170, 230, 70), n: 14, size: 1.3 },
  honker: { bits: [[Color3.fromRGB(214, 210, 196), Enum.Material.Fabric], [Color3.fromRGB(226, 128, 40), Enum.Material.Fabric]], spore: Color3.fromRGB(150, 210, 70), n: 10, size: 0.7 },
  spitter: { bits: [[Color3.fromRGB(140, 94, 62), Enum.Material.Fabric], [Color3.fromRGB(150, 230, 60), Enum.Material.Neon]], spore: Color3.fromRGB(150, 230, 60), n: 10, size: 0.7 },
  boar: { bits: [[Color3.fromRGB(92, 70, 56), Enum.Material.Ground], [Color3.fromRGB(40, 30, 26), Enum.Material.Ground], [Color3.fromRGB(236, 228, 200), Enum.Material.SmoothPlastic]], spore: Color3.fromRGB(150, 210, 70), n: 28, size: 2.2 },
};

/** A Rotter goes down in a puff of spores and bits of whatever it was: compost, feathers, straw (5.11). */
function burst(folder: Instance, at: Vector3, kind: RotterKind = 'shambler'): void {
  const look = BURSTS[kind];
  for (let i = 0; i < look.n; i++) {
    const spore = i < math.ceil(look.n * 0.4);
    const [color, material] = look.bits[i % look.bits.size()];
    const p = new Instance('Part');
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    p.Material = spore ? Enum.Material.Neon : material;
    p.Color = spore ? look.spore : color;
    p.Shape = spore ? Enum.PartType.Ball : Enum.PartType.Block;
    const feather = material === Enum.Material.Fabric && !spore;
    const s = (spore ? math.random() * 0.8 + 0.6 : math.random() * 0.6 + 0.35) * look.size;
    p.Size = feather ? new Vector3(s * 0.5, s * 0.06 + 0.05, s) : new Vector3(s, s, s);
    p.Transparency = spore ? 0.35 : 0;
    p.CFrame = new CFrame(at.add(new Vector3(math.random() - 0.5, math.random() * 2 - 1, math.random() - 0.5).mul(look.size)));
    p.Parent = folder;
    const a = math.random() * math.pi * 2;
    const out = (spore ? 6 : 14) * math.sqrt(look.size);
    bits.push({
      part: p,
      v: new Vector3(math.cos(a) * out * math.random(), spore ? 4 + math.random() * 4 : (feather ? 6 : 12) + math.random() * 10, math.sin(a) * out * math.random()),
      spin: new Vector3(math.random() * 8, math.random() * 8, math.random() * 8),
      age: 0,
      life: spore ? 1.1 : feather ? 1.6 : 0.9,
      drift: feather,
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
    b.v = b.drift ? b.v.mul(math.exp(-dt * 3)).add(new Vector3(0, -6, 0).mul(dt)) : b.v.add(new Vector3(0, spore ? 2 : -70, 0).mul(dt));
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
/** What its blades turn about, from between its skids. */
const ROTOR_HUB = new CFrame(0, 8.6, 0);
const TAIL_HUB = new CFrame(0.45, 7.4, 20);
const CHOPPER_PAINT: Record<string, Color3> = { body: Color3.fromRGB(236, 236, 230), hub: Color3.fromRGB(200, 44, 36), paint: C.hay };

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
  const library = ReplicatedStorage.FindFirstChild('Props');
  const art = library?.FindFirstChild('chopper');
  const made = art !== undefined && art.IsA('Model');
  // The sculpted chopper (art/props/hilltop.py), its blades their own models so they can turn.
  const sculpted = (name: string, at: CFrame, turning?: number[]) => {
    const src = library?.FindFirstChild(name);
    if (!src || !src.IsA('Model')) return;
    const zero = src.GetPivot();
    for (const c of src.GetChildren()) {
      if (!c.IsA('BasePart')) continue;
      const p = c.Clone();
      p.Anchored = true;
      p.CanCollide = false;
      p.CanQuery = false;
      p.CanTouch = false;
      const sa = p.FindFirstChildOfClass('SurfaceAppearance');
      const tint = CHOPPER_PAINT[p.Name];
      if (sa && tint) sa.Color = tint;
      p.Parent = model;
      const i = add(p, at.mul(zero.ToObjectSpace(c.CFrame)));
      if (turning) turning.push(i);
    }
  };
  // A rescue chopper: white with a red band, so it reads at night (playtest: olive was a black shape).
  const olive = Color3.fromRGB(232, 232, 226);
  const steel = Color3.fromRGB(120, 124, 128);
  // Forward is -Z; the skids' bottom at 0.
  // The first part carries the sound and the cabin's light.
  const cab = piece(model, new Vector3(6.4, 5.6, 13), olive);
  add(cab, new CFrame(0, 4.6, 0));
  if (made) {
    cab.Transparency = 1;
    sculpted('chopper', new CFrame());
    sculpted('chopperrotor', ROTOR_HUB, rotor);
    sculpted('choppertail', TAIL_HUB, tail);
  } else {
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
    for (const side of [-1, 1]) add(piece(model, new Vector3(0.1, 2.2, 3.4), C.hay), new CFrame(side * 3.25, 5.4, 1));
    for (const angle of [0, math.pi / 2]) rotor.push(add(piece(model, new Vector3(1, 0.2, 34), steel, Enum.Material.Metal), ROTOR_HUB.mul(CFrame.Angles(0, angle, 0))));
    for (const angle of [0, math.pi / 2]) tail.push(add(piece(model, new Vector3(0.2, 5, 0.6), steel, Enum.Material.Metal), TAIL_HUB.mul(CFrame.Angles(angle, 0, 0))));
  }
  // Green and red running lights.
  add(piece(model, new Vector3(0.5, 0.5, 0.5), Color3.fromRGB(80, 255, 110), Enum.Material.Neon, Enum.PartType.Ball), new CFrame(3.3, 3.2, -5.6));
  add(piece(model, new Vector3(0.5, 0.5, 0.5), Color3.fromRGB(255, 70, 60), Enum.Material.Neon, Enum.PartType.Ball), new CFrame(-3.3, 3.2, -5.6));
  const blink = piece(model, new Vector3(0.6, 0.6, 0.6), Color3.fromRGB(255, 60, 40), Enum.Material.Neon, Enum.PartType.Ball);
  add(blink, made ? new CFrame(0, 10.8, 21.1) : new CFrame(0, 9.6, 20.4));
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
  if (left > CHOPPER_FLIGHT) return undefined;
  if (left > 8) return [far.Lerp(hover, smooth(1 - (left - 8) / (CHOPPER_FLIGHT - 8))), toPad];
  if (left > 0) return [hover.Lerp(pad, smooth(1 - left / 8)), toPad];
  return [pad, toPad];
}

/** Seconds it takes to fly off as the round opens (pacing plan phase 5). */
const FLY_OFF = 9;
/**
 * As the round counts down, the chopper that will come back for you leaves: from behind you, low
 * overhead and away the way you're looking. Each screen flies its own, and the camera is left alone.
 */
function flyOff(): () => [Vector3, Vector3] | undefined {
  let t0: number | undefined;
  let from = Vector3.zero;
  let way = Vector3.zero;
  let gone = false;
  return () => {
    const phase = state.GetAttribute('phase');
    if (modeId() !== 'zombie_survival' || state.GetAttribute('hordePhase') !== 'setup' || (phase !== 'countdown' && phase !== 'live') || Players.LocalPlayer.GetAttribute('InLobby') === true) {
      t0 = undefined;
      gone = false;
      return undefined;
    }
    if (gone) return undefined;
    if (t0 === undefined) {
      // Not for someone who joins once it's over.
      if (phase !== 'countdown') return undefined;
      const me = Players.LocalPlayer.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      const look = Workspace.CurrentCamera?.CFrame.LookVector;
      if (!me || !look || math.abs(look.Y) > 0.95) return undefined;
      t0 = os.clock();
      way = new Vector3(look.X, 0, look.Z).Unit;
      from = new Vector3(me.Position.X, TOP_Y + 36, me.Position.Z).sub(way.mul(70));
    }
    const t = os.clock() - t0;
    if (t > FLY_OFF) {
      gone = true;
      return undefined;
    }
    return [from.add(way.mul(t * 30 + t * t * 6)).add(new Vector3(0, t * t * 1.3, 0)), way];
  };
}

/** The chopper's searchlight as it comes in: a pale shaft, and the pool it throws on the hilltop. */
function searchlight(folder: Instance): (from: Vector3 | undefined, left: number) => void {
  const spot = (name: string) => {
    const a = new Instance('Attachment');
    a.Name = name;
    a.Parent = Workspace.Terrain;
    return a;
  };
  let shaft: Beam | undefined;
  let a0: Attachment | undefined;
  let a1: Attachment | undefined;
  let pool: BasePart | undefined;
  return (from, left) => {
    if (!from) {
      // (The shaft hangs from its near end.)
      for (const x of [a0, a1, pool?.Parent]) x?.Destroy();
      shaft = undefined;
      return;
    }
    if (!shaft) {
      a0 = spot('SearchFrom');
      a1 = spot('SearchTo');
      // One inside another, so its edges fall away softly.
      for (const [wide, clear] of [[1, 0.84], [0.68, 0.88], [0.36, 0.9]]) {
        const b = new Instance('Beam');
        b.Attachment0 = a0;
        b.Attachment1 = a1;
        b.FaceCamera = true;
        b.Segments = 1;
        b.Width0 = 2.4 * wide;
        b.Width1 = 34 * wide;
        b.LightInfluence = 0;
        b.LightEmission = 1;
        b.Color = new ColorSequence(Color3.fromRGB(255, 246, 220));
        b.Transparency = new NumberSequence(clear, 0.97);
        b.Parent = a0;
        shaft = b;
      }
      // Its light can't reach from up there, so the pool has a lamp of its own over it.
      const rig = new Instance('Model');
      rig.Name = 'Searchlight';
      rig.Parent = folder;
      const over = piece(rig, new Vector3(1, 1, 1), Color3.fromRGB(255, 246, 220));
      over.Transparency = 1;
      pool = over;
      const lamp = new Instance('SpotLight');
      lamp.Face = Enum.NormalId.Bottom;
      lamp.Angle = 44;
      lamp.Range = 60;
      lamp.Brightness = 7;
      lamp.Shadows = false;
      lamp.Color = Color3.fromRGB(255, 246, 220);
      lamp.Parent = over;
    }
    const at = searchSpot(left);
    a0!.WorldPosition = from;
    a1!.WorldPosition = new Vector3(at.x, TOP_Y, at.z);
    pool!.CFrame = new CFrame(at.x, TOP_Y + 42, at.z);
  };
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
  // The phone's panel is narrower: short words that fit whole (launch audit).
  // Chances count this one: with none spare it's the last.
  const chances = lives <= 0 ? 'last chance' : isPhone() ? `${lives + 1} chances` : `${lives + 1} chances left`;
  p.fence.Text = isPhone() ? `Fence ${num('fenceUp')}/20  ·  ${chances}` : `Fence ${num('fenceUp')} of 20 standing  ·  ${chances}`;
  p.fence.TextColor3 = lives <= 0 ? C.bad.Lerp(C.light, 0.35) : C.muted;
  const held = Players.LocalPlayer.GetAttribute('Flares');
  const flares = typeIs(held, 'number') ? held : FLARES_PER_WAVE;
  const key = labelIn(playerSettings(), 'flare');
  const flare = isPhone() && !usingPad() ? `tap ${touchShown('flare', playerSettings().touch.flare) ? 'FLARE' : 'MORE'}` : `${key} throws one`;
  const some = `${flares} ${flares === 1 ? 'flare' : 'flares'}`;
  p.flares.Text = flares <= 0 ? 'No flares left this wave' : isPhone() ? `${some}: ${usingPad() ? key : flare}` : `${some} left  ·  ${flare}`;
  if (phase === 'setup') {
    p.head.Text = 'Get ready';
    p.line.Text = inTime('First wave', ends);
  } else if (phase === 'wave') {
    p.head.Text = `Wave ${wave} of ${waves}`;
    p.line.Text = `${left} Rotters left`;
  } else if (phase === 'break') {
    // Only "held" when it was beaten (playtest: "held" with 16 still climbing).
    p.head.Text = state.GetAttribute('hordeHeld') === false ? `Wave ${wave} over` : `Wave ${wave} held`;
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
  return at !== undefined && onHelipad(at.X, at.Y, at.Z);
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

/** What a Rotter is doing, as the server last said: see Drawn.doing. Up in a tree, calling: */
export const PERCHED = 6;
export const CLIMBING = 0;
export const AT_FENCE = 1;

/** Each Rotter this client knows of: where it's drawn, which way it faces, what it's doing, and whether it's clawing. */
export function eachRotter(fn: (id: number, pos: Vector3, yaw: number, doing: number, attacking: boolean) => void): void {
  if (!shown) return;
  for (const [id, d] of shown) fn(id, d.pos, d.yaw, d.doing, d.attacking);
}

/** Where Rotter `id` is drawn and which way it faces, while it's on the hill. */
export function rotterAt(id: number): [Vector3, number, RotterKind] | undefined {
  const d = shown?.get(id);
  return d ? [d.pos, d.yaw, d.kind] : undefined;
}

/** Each Rotter this client draws of a special kind (not the everyday Shamblers): for the cries (5.12). */
export function eachSpecial(fn: (id: number, pos: Vector3, kind: RotterKind, attacking: boolean) => void): void {
  if (!shown) return;
  for (const [id, d] of shown) if (d.kind !== 'shambler' && d.look !== 'off') fn(id, d.pos, d.kind, d.attacking);
}

/** What each kind sounds like as it drops: the big ones lower, the crow and the boss in their own voices. */
function deathCry(at: Vector3, kind: RotterKind): void {
  if (kind === 'crow') play('crowCry', { at, pitch: 1.2 });
  else if (kind === 'boar') play('boarCry', { at, pitch: 0.62 });
  else if (kind !== 'bloater') play('rotterDie', { at, tune: kind === 'brute' ? 0.7 : kind === 'runner' ? 1.25 : 1 });
}

export function startRotters(): void {
  const folder = new Instance('Folder');
  folder.Name = 'Rotters';
  folder.Parent = Workspace;
  const drawn = new Map<number, Drawn>();
  shown = drawn;
  /** Bodies put by for reuse, a shelf for each kind. */
  const pools = new Map<RotterKind, Body[]>();
  const shelf = (kind: RotterKind) => {
    let list = pools.get(kind);
    if (!list) {
      list = [];
      pools.set(kind, list);
    }
    return list;
  };
  let panel: Panel | undefined;
  let chopper: Chopper | undefined;
  const leaving = flyOff();
  const shine = searchlight(folder);
  let blades: Loop | undefined;
  let lifted = false;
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
    shelf(d.kind).push(d.body);
  };

  remote('Horde').OnClientEvent.Connect((b: unknown) => {
    if (!typeIs(b, 'buffer') || buffer.len(b) < 2) return;
    const n = buffer.readu16(b, 0);
    if (buffer.len(b) < 2 + n * 12) return;
    const now = os.clock();
    const stamp = now;
    for (let i = 0; i < n; i++) {
      const o = 2 + i * 12;
      const id = buffer.readu16(b, o);
      const at = new Vector3(buffer.readi16(b, o + 2) / 4, buffer.readi16(b, o + 4) / 4, buffer.readi16(b, o + 6) / 4);
      const yaw = (buffer.readu8(b, o + 8) / 256) * math.pi * 2;
      const flags = buffer.readu8(b, o + 9);
      const kind = ROTTER_KINDS[buffer.readu8(b, o + 11)] ?? 'shambler';
      let d = drawn.get(id);
      if (d && d.kind !== kind) {
        // An id reused for another kind: start it afresh.
        release(id);
        d = undefined;
      }
      if (!d) {
        const body = shelf(kind).pop() ?? newBody(folder, kind);
        d = {
          body, kind, hurt: false, hurtW: 0, from: at, to: at, yawFrom: yaw, yawTo: yaw, t0: now, attacking: false, piled: false, attackW: 0, pileW: 0,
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
      d.hurt = flags >= HURT;
      d.piled = flags % HURT >= PILED;
      d.doing = math.floor((flags % PILED) / 2);
      d.seen = stamp;
    }
    // Anything not in this snapshot has gone (killed, or the round ended).
    const gone: number[] = [];
    for (const [id, d] of drawn) if (d.seen !== stamp) gone.push(id);
    for (const id of gone) release(id);
  });

  remote('HordeDie').OnClientEvent.Connect((id: unknown, at: unknown, _weapon: unknown, kindName: unknown) => {
    const kind = ROTTER_KINDS.find((k) => k === kindName) ?? drawn.get(id as number)?.kind ?? 'shambler';
    if (typeIs(id, 'number')) {
      const d = drawn.get(id);
      // A drawn one falls over before it goes; past the limit, or far off, it just goes (a crow just bursts).
      if (d && d.look === 'full' && dying.size() < MAX_DYING && d.kind !== 'crow' && d.kind !== 'bloater') {
        drawn.delete(id);
        dying.push({ body: d.body, kind: d.kind, pos: d.pos, yaw: d.yaw, age: 0, from: poseOf(d, newPose()) });
      } else release(id);
    }
    if (typeIs(at, 'Vector3')) {
      burst(folder, at, kind);
      deathCry(at, kind);
    }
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
      // The boss is always drawn.
      for (const [, d] of drawn) all.push([ROTTERS[d.kind].boss ? 0 : d.pos.sub(cam).Magnitude, d]);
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
      d.phase = (d.phase + moved / d.body.stride) % 1;
      d.hurtW = math.clamp(d.hurtW + (d.hurt ? dt * 12 : -dt * 5), 0, 1);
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
      if (d.kind === 'crow') placeFlyer(d.body, d.pos, d.yaw, d.clock, d.attacking || d.pos.Y < d.to.Y - 0.5, scratch);
      else placeBody(d.body, d.pos, d.yaw, poseOf(d, walkPose), scratch);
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
        shelf(f.kind).push(f.body);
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
    const place = typeIs(land, 'number') ? chopperPlace(Workspace.GetServerTimeNow(), land, typeIs(lift, 'number') ? lift : undefined, approach()) : leaving();
    const comingIn = typeIs(land, 'number') ? land - Workspace.GetServerTimeNow() : -1;
    shine(place && comingIn > 0 ? place[0].add(new Vector3(0, 1.5, 0)) : undefined, comingIn);
    if (place) {
      chopper = chopper ?? newChopper(folder);
      const [pos, facing] = place;
      // Heard from across the valley, easing down once it sits on the pad and working hard as it lifts.
      if (!blades) blades = new Loop('chopperFly', chopper.parts[0], 1.5);
      const serverNow = Workspace.GetServerTimeNow();
      const lifting = typeIs(lift, 'number') && serverNow >= lift;
      const down = typeIs(land, 'number') && serverNow >= land && !lifting;
      blades.set(down ? 0.6 : 1, dt, down ? 0.88 : lifting ? 1.06 : 1);
      if (lifting && !lifted) {
        lifted = true;
        if (serverNow - (lift as number) < 2) play('chopperLift', { at: chopper.parts[0] });
      }
      const base = CFrame.lookAt(pos, pos.add(facing));
      const spin = now * 26;
      const out: CFrame[] = [];
      chopper.parts.forEach((_, i) => {
        let at = base.mul(chopper!.rest[i]);
        if (chopper!.rotor.includes(i)) at = base.mul(ROTOR_HUB).mul(CFrame.Angles(0, spin, 0)).mul(ROTOR_HUB.ToObjectSpace(chopper!.rest[i]));
        if (chopper!.tail.includes(i)) at = base.mul(TAIL_HUB).mul(CFrame.Angles(spin * 1.6, 0, 0)).mul(TAIL_HUB.ToObjectSpace(chopper!.rest[i]));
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
      blades?.destroy();
      blades = undefined;
      lifted = false;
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
