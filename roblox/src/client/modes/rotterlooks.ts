import type { RotterKind } from 'shared/horde';

/**
 * How each kind of Rotter looks (zombie plan phase 5), apart from the everyday Shambler (the
 * rotten pig in overalls, in rotters.ts). The Brute, the Bloater and the Old Boar are the pig
 * model again, bigger, recoloured and with horns, boils or tusks added; the rest are built from
 * plain parts for now: a rotten chicken (Runner), a scarecrow (Climber), a crow, a goose (Honker)
 * and a rotten hen (Spitter). Proper models come with the art pass.
 *
 * Every body has the same joints, so the baked clips (shared/rotterclips) pose them all; a crow
 * is flown instead (placeFlyer).
 */

/** What each part of a Rotter hangs from, for the pose. */
export type Role = 'torso' | 'head' | 'jaw' | 'armL' | 'armR' | 'legL' | 'legR';

/** Joint pivots, from the feet, in studs (Rotter faces -Z). */
export interface Joints {
  waist: Vector3;
  neck: Vector3;
  jaw: Vector3;
  shoulderL: Vector3;
  shoulderR: Vector3;
  hipL: Vector3;
  hipR: Vector3;
}

export interface Body {
  model: Model;
  parts: BasePart[];
  /** Each part's place on the body, from the feet, before the pose. */
  rest: CFrame[];
  role: Role[];
  /** Kept when it is drawn as a far-off outline (body, head, glowing eyes). */
  outline: boolean[];
  joints: Joints;
  kind: RotterKind;
  /** Studs a stride: smaller ones take quicker steps. */
  stride: number;
}

export const EYE = Color3.fromRGB(182, 240, 80);
const RED_EYE = Color3.fromRGB(255, 70, 40);
const RAW = Color3.fromRGB(128, 70, 70);

/** Where its eyes are above its feet and ahead of its middle (for the glints in the trees). */
export const EYES_AT: Record<RotterKind, [number, number]> = {
  shambler: [4.95, 2.1],
  runner: [2.8, 1.1],
  brute: [7.2, 3],
  climber: [5.45, 0.66],
  crow: [0, 0],
  bloater: [5.7, 2.4],
  honker: [3.95, 1.3],
  spitter: [3.35, 1.3],
  boar: [10.4, 4.4],
};

export function piece(model: Model, size: Vector3, color: Color3, material: Enum.Material = Enum.Material.SmoothPlastic, shape?: Enum.PartType): BasePart {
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
  p.CFrame = new CFrame(0, -5000, 0);
  p.Parent = model;
  return p;
}

/** A body to fill with parts. */
export function emptyBody(kind: RotterKind, joints: Joints, stride: number): Body {
  const model = new Instance('Model');
  model.Name = kind;
  return { model, parts: [], rest: [], role: [], outline: [], joints, kind, stride };
}

type Add = (size: Vector3, at: CFrame, role: Role, color: Color3, material?: Enum.Material, shape?: Enum.PartType, outline?: boolean) => void;

function adder(body: Body): Add {
  return (size, at, role, color, material = Enum.Material.SmoothPlastic, shape, outline = false) => {
    body.parts.push(piece(body.model, size, color, material, shape));
    body.rest.push(at);
    body.role.push(role);
    body.outline.push(outline);
  };
}

const BALL = Enum.PartType.Ball;
const CYL = Enum.PartType.Cylinder;
const NEON = Enum.Material.Neon;
const FABRIC = Enum.Material.Fabric;
const GRASS = Enum.Material.Grass;
const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => new CFrame(x, y, z).mul(CFrame.Angles(math.rad(rx), math.rad(ry), math.rad(rz)));

/** A bird on two legs: the Runner (a rotten chicken) and the Spitter (a rotten hen), `s` times chicken size. */
function fowl(kind: RotterKind, s: number, feathers: Color3, comb: Color3, drool: boolean): Body {
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z).mul(s);
  const body = emptyBody(kind, {
    waist: v(0, 1.4, 0), neck: v(0, 2.2, -0.5), jaw: v(0, 2.55, -1.15),
    shoulderL: v(-0.75, 1.9, 0), shoulderR: v(0.75, 1.9, 0), hipL: v(-0.35, 1.1, 0), hipR: v(0.35, 1.1, 0),
  }, 2.4 * s);
  const add = adder(body);
  const A = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => at(x * s, y * s, z * s, rx, ry, rz);
  const yellow = Color3.fromRGB(214, 170, 60);
  add(v(1.7, 1.5, 2), A(0, 1.75, 0.1), 'torso', feathers, FABRIC, BALL, true);
  add(v(0.9, 1, 0.4), A(0, 2.15, 1, -30), 'torso', feathers.Lerp(Color3.fromRGB(60, 50, 40), 0.3), FABRIC);
  add(v(0.1, 0.6, 0.8), A(0.86, 1.7, 0.1), 'torso', RAW);
  add(v(1, 1, 1), A(0, 2.7, -0.75), 'head', feathers, FABRIC, BALL, true);
  add(v(0.22, 0.55, 0.7), A(0, 3.2, -0.75), 'head', comb);
  add(v(0.32, 0.24, 0.5), A(0, 2.66, -1.35), 'head', yellow);
  add(v(0.28, 0.14, 0.4), A(0, 2.5, -1.3), 'jaw', yellow.Lerp(RAW, 0.4));
  for (const x of [-0.32, 0.32]) add(v(0.22, 0.22, 0.22), A(x, 2.82, -1.12), 'head', EYE, NEON, BALL, true);
  if (drool) add(v(0.18, 0.5, 0.18), A(0, 2.2, -1.35), 'jaw', Color3.fromRGB(150, 230, 60), NEON, BALL);
  add(v(0.25, 0.9, 1.3), A(-0.85, 1.8, -0.4), 'armL', feathers, FABRIC);
  add(v(0.25, 0.9, 1.3), A(0.85, 1.8, -0.4), 'armR', feathers.Lerp(RAW, 0.25), FABRIC);
  for (const [x, role] of [[-0.35, 'legL'], [0.35, 'legR']] as const) {
    add(v(0.2, 1.1, 0.2), A(x, 0.55, 0), role, yellow);
    add(v(0.5, 0.1, 0.6), A(x, 0.05, -0.15), role, yellow);
  }
  return body;
}

/** The Climber: a scarecrow, burlap head, straw hands, long legs. */
function scarecrow(): Body {
  const body = emptyBody('climber', {
    waist: new Vector3(0, 2.7, 0), neck: new Vector3(0, 4.7, 0), jaw: new Vector3(0, 4.95, -0.6),
    shoulderL: new Vector3(-0.9, 4.4, 0), shoulderR: new Vector3(0.9, 4.4, 0), hipL: new Vector3(-0.4, 2.6, 0), hipR: new Vector3(0.4, 2.6, 0),
  }, 5.2);
  const add = adder(body);
  const plaid = Color3.fromRGB(150, 62, 50);
  const straw = Color3.fromRGB(214, 182, 96);
  const burlap = Color3.fromRGB(178, 150, 104);
  const hat = Color3.fromRGB(78, 58, 40);
  add(new Vector3(1.7, 2, 0.9), at(0, 3.6, 0), 'torso', plaid, FABRIC, undefined, true);
  add(new Vector3(0.7, 0.5, 0.3), at(0, 2.7, -0.4), 'torso', straw, GRASS);
  add(new Vector3(0.4, 0.4, 0.3), at(0.5, 4.55, -0.35, 0, 0, 20), 'torso', straw, GRASS);
  add(new Vector3(1.4, 1.5, 1.4), at(0, 5.3, 0), 'head', burlap, FABRIC, BALL, true);
  add(new Vector3(2.3, 0.15, 2.3), at(0, 6, 0, 0, 0, 4), 'head', hat, FABRIC, undefined, true);
  add(new Vector3(1.1, 0.8, 1.1), at(0, 6.45, 0, 0, 0, 4), 'head', hat, FABRIC);
  add(new Vector3(0.8, 0.1, 0.1), at(0, 5, -0.68), 'jaw', Color3.fromRGB(40, 30, 24));
  for (const x of [-0.3, 0.3]) add(new Vector3(0.24, 0.24, 0.24), at(x, 5.45, -0.66), 'head', EYE, NEON, BALL, true);
  for (const [x, role] of [[-1.2, 'armL'], [1.2, 'armR']] as const) {
    add(new Vector3(0.45, 0.45, 2.2), at(x, 4.3, -0.9), role, plaid, FABRIC);
    add(new Vector3(0.45, 0.6, 0.45), at(x, 4.3, -2.1), role, straw, GRASS);
  }
  for (const [x, role] of [[-0.4, 'legL'], [0.4, 'legR']] as const) {
    add(new Vector3(0.5, 2.6, 0.5), at(x, 1.3, 0), role, Color3.fromRGB(62, 72, 102), FABRIC);
    add(new Vector3(0.6, 0.3, 0.5), at(x, 0.15, 0), role, straw, GRASS);
  }
  return body;
}

/** The Honker: a big grey-white goose, long neck, orange beak. */
function goose(): Body {
  const body = emptyBody('honker', {
    waist: new Vector3(0, 1.5, 0), neck: new Vector3(0, 2.4, -0.9), jaw: new Vector3(0, 3.75, -1.6),
    shoulderL: new Vector3(-0.9, 2.2, 0), shoulderR: new Vector3(0.9, 2.2, 0), hipL: new Vector3(-0.4, 1.2, 0), hipR: new Vector3(0.4, 1.2, 0),
  }, 3);
  const add = adder(body);
  const white = Color3.fromRGB(214, 210, 196);
  const orange = Color3.fromRGB(226, 128, 40);
  add(new Vector3(1.8, 1.6, 2.6), at(0, 1.95, 0.2), 'torso', white, FABRIC, BALL, true);
  add(new Vector3(0.12, 0.7, 1), at(0.92, 1.95, 0.3), 'torso', RAW);
  add(new Vector3(0.45, 1.7, 0.45), at(0, 3, -1, 10), 'head', white, FABRIC, undefined, true);
  add(new Vector3(0.8, 0.8, 0.9), at(0, 3.85, -1.15), 'head', white, FABRIC, BALL, true);
  add(new Vector3(0.36, 0.28, 0.7), at(0, 3.82, -1.75), 'head', orange);
  add(new Vector3(0.3, 0.14, 0.55), at(0, 3.62, -1.7), 'jaw', orange.Lerp(RAW, 0.4));
  for (const x of [-0.28, 0.28]) add(new Vector3(0.18, 0.18, 0.18), at(x, 3.98, -1.45), 'head', EYE, NEON, BALL, true);
  add(new Vector3(0.3, 1, 2), at(-0.95, 2.1, 0.2), 'armL', Color3.fromRGB(150, 146, 140), FABRIC);
  add(new Vector3(0.3, 1, 2), at(0.95, 2.1, 0.2), 'armR', Color3.fromRGB(150, 146, 140), FABRIC);
  for (const [x, role] of [[-0.4, 'legL'], [0.4, 'legR']] as const) {
    add(new Vector3(0.22, 1.2, 0.22), at(x, 0.6, 0), role, orange);
    add(new Vector3(0.7, 0.1, 0.8), at(x, 0.05, -0.2), role, orange);
  }
  return body;
}

/** A crow: black body, two long wings (the arms), a tail; flown by placeFlyer. */
function crow(): Body {
  const body = emptyBody('crow', {
    waist: Vector3.zero, neck: new Vector3(0, 0.1, -0.7), jaw: new Vector3(0, 0.1, -1.1),
    shoulderL: new Vector3(-0.4, 0.15, 0), shoulderR: new Vector3(0.4, 0.15, 0), hipL: Vector3.zero, hipR: Vector3.zero,
  }, 1);
  const add = adder(body);
  const black = Color3.fromRGB(34, 32, 38);
  add(new Vector3(0.9, 0.8, 1.6), at(0, 0, 0), 'torso', black, FABRIC, BALL, true);
  add(new Vector3(0.7, 0.1, 0.9), at(0, 0.05, 1.1, -8), 'torso', black, FABRIC);
  add(new Vector3(0.7, 0.7, 0.7), at(0, 0.2, -0.95), 'head', black, FABRIC, BALL, true);
  add(new Vector3(0.22, 0.2, 0.6), at(0, 0.15, -1.45), 'jaw', Color3.fromRGB(70, 66, 70));
  for (const x of [-0.22, 0.22]) add(new Vector3(0.16, 0.16, 0.16), at(x, 0.32, -1.18), 'head', RED_EYE, NEON, BALL, true);
  add(new Vector3(2.4, 0.08, 1), at(-1.6, 0.15, 0), 'armL', black, FABRIC, undefined, true);
  add(new Vector3(2.4, 0.08, 1), at(1.6, 0.15, 0), 'armR', black, FABRIC, undefined, true);
  return body;
}

/** The pig model re-dressed: how big, what colours, and what's added (in the pig's own studs). */
export interface MeshLook {
  scale: number;
  skin: Color3;
  clothes: Color3;
  eyes: Color3;
  /** The torso this much wider and deeper (the Bloater's belly). */
  wide?: number;
  extra: [Vector3, CFrame, Role, Color3, Enum.Material, Enum.PartType | undefined][];
}

export const MESH_LOOKS: Partial<Record<RotterKind, MeshLook>> = {
  // A rotten cow: pale hide with dark patches, horns.
  brute: {
    scale: 1.45, skin: Color3.fromRGB(206, 198, 186), clothes: Color3.fromRGB(70, 52, 40), eyes: EYE,
    extra: [
      [new Vector3(0.28, 1.2, 0.28), at(-0.95, 6, -1.2, 0, 0, 35), 'head', Color3.fromRGB(232, 222, 196), Enum.Material.SmoothPlastic, undefined],
      [new Vector3(0.28, 1.2, 0.28), at(0.95, 6, -1.2, 0, 0, -35), 'head', Color3.fromRGB(232, 222, 196), Enum.Material.SmoothPlastic, undefined],
      [new Vector3(0.1, 0.9, 1.1), at(-1.25, 3.5, -0.2), 'torso', Color3.fromRGB(40, 34, 32), Enum.Material.SmoothPlastic, undefined],
      [new Vector3(0.1, 0.8, 0.8), at(1.22, 3.9, 0.1), 'torso', Color3.fromRGB(40, 34, 32), Enum.Material.SmoothPlastic, undefined],
      [new Vector3(0.5, 0.6, 0.5), at(0, 3.85, -1.9), 'head', Color3.fromRGB(190, 160, 60), Enum.Material.Metal, CYL],
    ],
  },
  // Swollen and sickly green, boils glowing (on the skin of the widened belly, not inside it).
  bloater: {
    scale: 1.15, skin: Color3.fromRGB(146, 164, 104), clothes: Color3.fromRGB(84, 92, 60), eyes: EYE, wide: 1.55,
    extra: [
      [new Vector3(0.6, 0.6, 0.6), at(0.89, 3.51, -1.48), 'torso', Color3.fromRGB(170, 240, 70), NEON, BALL],
      [new Vector3(0.45, 0.45, 0.45), at(-1.04, 2.98, -1.38), 'torso', Color3.fromRGB(170, 240, 70), NEON, BALL],
      [new Vector3(0.5, 0.5, 0.5), at(-0.6, 4.1, 1.17), 'torso', Color3.fromRGB(170, 240, 70), NEON, BALL],
      [new Vector3(0.35, 0.35, 0.35), at(1.95, 3, 0.28), 'torso', Color3.fromRGB(170, 240, 70), NEON, BALL],
    ],
  },
  // The Old Boar: barn-sized, dark and bristly, tusks, red eyes.
  boar: {
    scale: 2.1, skin: Color3.fromRGB(92, 70, 56), clothes: Color3.fromRGB(56, 46, 38), eyes: RED_EYE,
    extra: [
      [new Vector3(0.2, 0.2, 0.9), at(-0.35, 4.5, -2.45, 50, 0, 0), 'jaw', Color3.fromRGB(236, 228, 200), Enum.Material.SmoothPlastic, undefined],
      [new Vector3(0.2, 0.2, 0.9), at(0.35, 4.5, -2.45, 50, 0, 0), 'jaw', Color3.fromRGB(236, 228, 200), Enum.Material.SmoothPlastic, undefined],
      [new Vector3(0.35, 0.6, 2.4), at(0, 4.6, -0.3, -10, 0, 0), 'torso', Color3.fromRGB(40, 30, 26), GRASS, undefined],
      [new Vector3(0.3, 0.5, 0.9), at(0, 5.5, -1.1), 'head', Color3.fromRGB(40, 30, 26), GRASS, undefined],
    ],
  },
};

/** A part-built kind's body, or undefined for the pig-model kinds (rotters.ts builds those). */
export function builtBody(kind: RotterKind): Body | undefined {
  if (kind === 'runner') return fowl('runner', 1, Color3.fromRGB(204, 196, 176), Color3.fromRGB(170, 40, 34), false);
  if (kind === 'spitter') return fowl('spitter', 1.2, Color3.fromRGB(140, 94, 62), Color3.fromRGB(130, 50, 40), true);
  if (kind === 'climber') return scarecrow();
  if (kind === 'honker') return goose();
  if (kind === 'crow') return crow();
  return undefined;
}

/**
 * A crow's frames: tilted into its turn and its dive, wings beating (`clock` in seconds), faster
 * and swept back as it dives at someone.
 */
export function placeFlyer(body: Body, pos: Vector3, yaw: number, clock: number, diving: boolean, out: CFrame[]): void {
  const pitch = diving ? -0.5 : 0;
  const base = new CFrame(pos).mul(CFrame.Angles(0, -yaw - math.pi / 2, 0)).mul(CFrame.Angles(pitch, 0, 0));
  const beat = math.sin(clock * (diving ? 22 : 12)) * (diving ? 0.35 : 0.8);
  const j = body.joints;
  const wingL = base.mul(new CFrame(j.shoulderL)).mul(CFrame.Angles(0, diving ? 0.5 : 0, beat)).mul(new CFrame(j.shoulderL.mul(-1)));
  const wingR = base.mul(new CFrame(j.shoulderR)).mul(CFrame.Angles(0, diving ? -0.5 : 0, -beat)).mul(new CFrame(j.shoulderR.mul(-1)));
  body.rest.forEach((r, i) => {
    const role = body.role[i];
    out[i] = (role === 'armL' ? wingL : role === 'armR' ? wingR : base).mul(r);
  });
}
