import type { AnimalId } from 'shared/animals';
import { CELESTE_BODY } from 'shared/celesteArt';

/**
 * Damage splats: yolk and mud blobs that stick to an animal as it takes damage and build up as
 * its health drops, then wash off as it heals.
 *
 * The anchor points were sampled on the rest-pose models in Blender, spread evenly over the body
 * and away from the face, jetpack (and the back it hides), hands and feet. Each is [bone, x, y, z, nx, ny, nz] in mesh
 * space (X right, Y up, Z back) as fractions of the mesh's height, like the eye positions.
 */
type Anchor = [string, number, number, number, number, number, number];

// art/violet, sampled the same way (hair counts as Head).
const VIOLET_SPOTS: Anchor[] = [
  ['RightUpLeg', 0.079, -0.079, 0.002, -0.31, -0.20, 0.93],
  ['Head', -0.018, 0.482, 0.038, -0.87, 0.50, -0.02],
  ['LeftArm', -0.136, 0.262, 0.016, 0.04, 0.53, 0.85],
  ['RightLeg', 0.075, -0.386, -0.029, -0.22, -0.25, -0.94],
  ['LeftLeg', -0.076, -0.285, -0.047, -0.29, 0.10, -0.95],
  ['RightUpLeg', 0.041, 0.061, -0.091, -0.84, -0.26, 0.48],
  ['Head', 0.042, 0.311, 0.064, 0.32, 0.13, -0.94],
  ['RightLeg', 0.082, -0.217, -0.073, 0.43, -0.38, -0.82],
  ['Head', 0.052, 0.404, 0.038, -0.84, 0.24, -0.48],
  ['RightLeg', 0.060, -0.310, -0.034, -0.28, -0.83, -0.47],
  ['RightUpLeg', 0.034, -0.008, -0.090, -0.39, 0.88, -0.27],
  ['RightUpLeg', 0.023, -0.074, -0.004, -0.71, -0.12, 0.69],
  ['LeftUpLeg', -0.026, 0.012, 0.014, 0.19, -0.58, 0.79],
  ['RightArm', 0.145, 0.226, -0.011, 0.22, -0.97, -0.10],
  ['RightUpLeg', 0.074, 0.097, -0.036, 0.24, 0.32, 0.92],
  ['Hips', -0.021, 0.155, -0.099, -0.14, -0.04, -0.99],
  ['LeftArm', -0.153, 0.277, -0.012, -0.87, 0.50, 0.08],
  ['Head', 0.051, 0.389, 0.096, 0.65, 0.38, 0.65],
  ['LeftLeg', -0.041, -0.184, -0.064, 0.93, -0.34, -0.12],
  ['Spine01', -0.058, 0.186, -0.062, 0.25, -0.66, -0.70],
  ['RightLeg', 0.070, -0.313, -0.046, -0.03, 0.87, -0.50],
  ['neck', -0.037, 0.301, 0.028, -0.52, 0.14, 0.84],
  ['Spine', -0.044, 0.254, -0.076, 0.65, -0.02, -0.76],
  ['RightUpLeg', 0.126, -0.031, -0.073, 0.01, -0.98, -0.20],
];

const ANCHORS: Record<AnimalId, Anchor[]> = {
  Chicken: [
    ['LeftUpLeg', -0.203, -0.292, -0.115, -0.71, -0.54, -0.45],
    ['Head', 0.086, 0.432, 0.030, 0.85, 0.12, 0.52],
    ['Spine', 0.330, -0.208, 0.105, 0.88, 0.02, -0.47],
    ['Spine', -0.346, 0.153, 0.119, -0.69, -0.57, -0.43],
    ['Spine02', 0.102, 0.004, -0.207, 0.36, 0.39, -0.85],
    ['Spine', 0.342, 0.150, 0.118, 0.96, -0.12, -0.25],
    ['RightUpLeg', 0.171, -0.301, -0.153, 0.55, -0.55, -0.63],
    ['Spine', -0.342, -0.131, 0.115, -0.96, -0.03, -0.28],
    ['Spine02', -0.144, -0.053, -0.190, -0.41, 0.46, -0.79],
    ['Head', -0.143, 0.355, -0.014, -0.58, 0.80, 0.15],
    ['Head', 0.032, 0.413, -0.192, 0.98, -0.20, -0.06],
    ['Hips', -0.031, -0.235, -0.254, -0.20, -0.35, -0.92],
    ['Spine', -0.193, -0.289, 0.102, -0.72, -0.60, 0.36],
    ['Spine', 0.222, -0.019, 0.076, 0.83, 0.30, 0.48],
    ['RightUpLeg', 0.169, -0.338, 0.046, 0.38, -0.45, -0.81],
    ['RightUpLeg', 0.228, -0.118, -0.122, 0.90, 0.35, -0.25],
    ['Spine', -0.161, 0.107, 0.093, -0.73, 0.50, 0.46],
    ['LeftUpLeg', -0.264, -0.136, -0.059, -0.91, 0.42, -0.07],
    ['Spine', -0.241, 0.286, 0.118, 0.43, 0.77, -0.47],
    ['Spine', 0.255, 0.289, 0.117, -0.01, 0.81, -0.58],
    ['RightUpLeg', 0.119, -0.175, -0.236, 0.28, -0.00, -0.96],
    ['RightUpLeg', 0.260, -0.225, -0.025, 0.98, -0.20, -0.02],
    ['Head', -0.014, 0.350, 0.102, -0.06, 0.84, 0.54],
    ['Spine02', -0.008, -0.083, -0.246, 0.10, 0.44, -0.89],
    ['Spine', -0.232, -0.047, 0.072, -0.80, 0.24, 0.55],
    ['LeftUpLeg', -0.168, -0.189, -0.206, -0.65, -0.05, -0.76],
    ['Head', -0.028, 0.403, -0.075, 0.26, 0.96, 0.10],
    ['Spine', 0.171, 0.097, 0.098, -0.22, 0.86, 0.47],
    ['Spine01', -0.046, 0.025, -0.188, -0.07, 0.74, -0.67],
    ['LeftUpLeg', -0.253, -0.196, 0.053, -0.97, -0.18, 0.17],
    ['Spine', 0.215, -0.246, 0.106, 0.82, -0.26, 0.51],
    ['RightUpLeg', 0.079, -0.285, -0.223, 0.21, -0.49, -0.84],
  ],
  Pig: [
    ['LeftUpLeg', -0.266, -0.204, 0.004, -0.98, -0.14, 0.13],
    ['Head', 0.196, 0.482, -0.051, 0.57, 0.81, 0.13],
    ['Spine', 0.270, -0.078, 0.018, 0.60, 0.68, 0.42],
    ['Head', -0.223, 0.456, -0.020, -0.46, 0.84, 0.28],
    ['Hips', 0.045, -0.287, -0.246, 0.17, -0.47, -0.86],
    ['Spine01', -0.028, 0.079, -0.149, -0.03, 0.66, -0.75],
    ['Spine', -0.299, 0.115, 0.078, -0.66, 0.12, -0.74],
    ['Spine', 0.237, 0.194, 0.105, -0.13, 0.96, -0.23],
    ['RightUpLeg', 0.215, -0.322, -0.055, 0.93, -0.18, -0.31],
    ['Spine02', -0.165, -0.141, -0.222, -0.58, 0.14, -0.80],
    ['Spine02', 0.160, -0.076, -0.204, 0.56, 0.40, -0.72],
    ['Head', -0.009, 0.459, 0.077, -0.06, 0.84, 0.54],
    ['LeftUpLeg', -0.105, -0.377, -0.090, 0.27, -0.50, -0.82],
    ['Spine', -0.094, 0.160, 0.117, -0.33, 0.85, 0.40],
    ['Spine', -0.231, -0.052, 0.079, -0.97, -0.19, -0.16],
    ['Spine02', -0.013, -0.061, -0.247, -0.05, 0.42, -0.91],
    ['Spine', 0.225, -0.236, 0.092, 0.82, -0.31, 0.48],
    ['Head', 0.159, 0.368, 0.071, 0.76, 0.38, 0.53],
    ['LeftUpLeg', -0.178, -0.291, 0.108, -0.62, -0.57, 0.54],
    ['RightUpLeg', 0.254, -0.171, -0.116, 0.93, 0.05, -0.37],
    ['LeftUpLeg', -0.118, -0.287, -0.221, -0.40, -0.50, -0.77],
    ['Spine02', -0.240, -0.093, -0.100, -0.86, 0.43, -0.28],
    ['LeftUpLeg', -0.225, -0.281, -0.112, -0.80, -0.51, -0.31],
    ['RightUpLeg', 0.177, -0.276, -0.187, 0.62, -0.46, -0.64],
    ['Head', 0.047, 0.485, -0.053, 0.20, 0.97, -0.09],
    ['Spine', 0.298, 0.048, 0.082, 0.86, -0.06, -0.50],
    ['Head', -0.163, 0.364, 0.068, -0.80, 0.37, 0.48],
    ['Head', -0.089, 0.473, -0.030, -0.41, 0.91, -0.01],
    ['Spine02', 0.075, 0.026, -0.200, 0.23, 0.56, -0.80],
    ['Spine02', 0.085, -0.156, -0.262, 0.29, 0.08, -0.96],
    ['Spine02', -0.037, -0.199, -0.272, -0.11, -0.08, -0.99],
    ['Spine', 0.219, -0.122, 0.114, 0.96, -0.17, 0.22],
  ],
  Cow: [
    ['LeftUpLeg', -0.196, -0.211, -0.188, -0.73, -0.37, -0.58],
    ['Head', 0.111, 0.479, -0.049, 0.86, 0.50, -0.07],
    ['Spine', 0.259, -0.026, 0.119, 0.50, -0.16, -0.85],
    ['Spine', -0.267, 0.207, 0.055, -0.36, 0.76, 0.54],
    ['Spine02', 0.049, 0.109, -0.190, 0.01, 0.54, -0.84],
    ['RightUpLeg', 0.179, -0.250, -0.178, 0.66, -0.56, -0.51],
    ['Spine', -0.198, -0.158, 0.113, 0.11, 0.96, 0.24],
    ['Spine', 0.113, 0.227, 0.110, -0.59, 0.71, -0.40],
    ['Spine02', -0.210, 0.041, -0.147, -0.90, 0.36, -0.24],
    ['RightUpLeg', 0.248, -0.021, -0.135, 0.88, -0.15, -0.46],
    ['Head', -0.086, 0.374, 0.027, -0.79, 0.44, 0.43],
    ['Hips', 0.006, -0.100, -0.288, 0.01, 0.16, -0.99],
    ['Spine', 0.237, -0.249, 0.050, 0.83, -0.23, 0.51],
    ['LeftUpLeg', -0.020, -0.288, -0.232, -0.96, -0.26, -0.07],
    ['Spine', -0.207, 0.032, 0.094, -0.70, 0.30, -0.64],
    ['LeftUpLeg', -0.267, -0.095, -0.044, -0.99, 0.11, 0.05],
    ['LeftUpLeg', -0.257, -0.260, -0.015, -0.96, -0.24, 0.15],
    ['Spine', -0.116, 0.230, 0.104, 0.67, 0.72, -0.18],
    ['RightUpLeg', 0.159, -0.100, -0.235, 0.58, 0.13, -0.80],
    ['Spine02', -0.085, 0.024, -0.235, -0.27, 0.44, -0.85],
    ['Spine', 0.265, 0.234, 0.120, 0.55, 0.03, -0.83],
    ['RightUpLeg', 0.257, -0.111, -0.003, -0.19, 0.88, 0.44],
    ['Head', -0.029, 0.460, -0.086, -0.91, 0.42, -0.02],
    ['LeftUpLeg', -0.143, -0.096, -0.245, -0.55, 0.14, -0.82],
    ['Spine', 0.018, 0.330, 0.093, 0.02, 0.85, -0.53],
    ['RightUpLeg', 0.255, -0.254, -0.076, 0.91, -0.31, -0.27],
    ['RightUpLeg', 0.092, -0.209, -0.261, 0.37, -0.30, -0.88],
    ['Spine02', 0.072, 0.000, -0.250, 0.23, 0.56, -0.79],
    ['Spine02', -0.087, 0.130, -0.169, -0.18, 0.67, -0.72],
    ['RightUpLeg', 0.238, -0.149, -0.140, 0.92, 0.01, -0.38],
    ['Spine', 0.191, -0.160, 0.120, -0.11, 0.98, 0.14],
    ['Spine02', 0.170, 0.067, -0.165, 0.66, 0.30, -0.69],
  ],
  Violet: VIOLET_SPOTS,
  // art/rival/measure.py; the coat's panels carry their own.
  Flint: [
    ['Head', -0.034, 0.394, -0.003, -0.78, -0.24, 0.58],
    ['LeftUpLeg', -0.093, -0.151, -0.086, -0.22, -0.09, -0.97],
    ['LeftArm', -0.249, 0.281, 0.008, 0.04, -0.90, 0.44],
    ['RightLeg', 0.054, -0.408, 0.025, -0.59, 0.33, 0.74],
    ['LeftLeg', -0.100, -0.230, 0.027, -0.22, 0.01, 0.98],
    ['RightLeg', 0.093, -0.259, -0.022, 0.73, -0.59, -0.35],
    ['Spine01', -0.019, 0.206, -0.107, -0.11, 0.06, -0.99],
    ['LeftLeg', -0.057, -0.257, -0.053, 0.59, -0.34, -0.73],
    ['Head', -0.034, 0.384, -0.007, -0.91, 0.05, -0.41],
    ['LeftForeArm', -0.272, 0.347, -0.009, 0.10, 0.98, -0.16],
    ['LeftUpLeg', -0.089, 0.110, -0.012, -0.66, 0.71, 0.25],
    ['RightArm', 0.138, 0.255, 0.015, 0.26, -0.60, 0.76],
    ['LeftForeArm', -0.336, 0.288, -0.013, -0.40, -0.89, -0.23],
    ['RightUpLeg', 0.071, -0.077, -0.010, 0.73, 0.24, 0.63],
    ['LeftArm', -0.226, 0.274, -0.004, 0.01, -0.98, 0.18],
    ['Spine02', 0.030, 0.136, -0.106, 0.35, -0.03, -0.94],
    ['RightForeArm', 0.299, 0.296, 0.021, 0.99, -0.01, -0.12],
    ['RightForeArm', 0.270, 0.298, 0.016, -0.17, -0.60, 0.78],
    ['Spine02', 0.007, 0.143, -0.106, -0.02, 0.99, -0.17],
    ['RightUpLeg', 0.072, 0.102, -0.022, 0.92, 0.09, 0.37],
    ['RightArm', 0.178, 0.324, -0.046, -0.43, 0.70, -0.56],
    ['Hips', -0.100, 0.074, -0.030, -0.57, -0.05, 0.82],
    ['Hips', -0.114, 0.020, -0.003, -0.99, 0.07, 0.12],
    ['Spine01', -0.025, 0.215, -0.107, -0.03, 0.00, -1.00],
    ['CoatFL', -0.115, -0.052, -0.078, -0.66, 0.21, -0.72],
    ['CoatFL', -0.122, -0.037, -0.061, -0.87, 0.29, -0.40],
  ],
  // art/rival/measure.py on her own body; the skirt's panels carry their own.
  Celeste: CELESTE_BODY
    ? [
        ['Head', -0.032, 0.448, -0.000, -0.25, 0.45, 0.86],
        ['Spine', 0.057, 0.239, -0.040, -0.36, -0.47, -0.81],
        ['Spine01', 0.031, 0.204, -0.079, 0.52, 0.14, -0.84],
        ['Spine01', 0.049, 0.205, -0.036, 0.93, -0.36, -0.05],
        ['Hips', -0.078, 0.017, -0.083, -0.36, 0.11, -0.93],
        ['Hips', -0.097, 0.061, -0.065, -0.37, -0.91, -0.18],
        ['LeftArm', -0.169, 0.274, -0.035, 0.00, -0.01, -1.00],
        ['RightArm', 0.118, 0.262, -0.035, 0.02, -0.76, -0.65],
        ['RightArm', 0.155, 0.256, -0.019, 0.35, -0.92, 0.15],
        ['LeftForeArm', -0.263, 0.302, -0.020, -0.48, -0.28, 0.83],
        ['LeftForeArm', -0.262, 0.267, -0.025, -0.12, -0.80, 0.59],
        ['RightForeArm', 0.333, 0.297, -0.030, -0.17, 0.93, -0.33],
        ['RightForeArm', 0.296, 0.298, -0.023, 0.10, 0.99, 0.11],
        ['LeftLeg', -0.069, -0.377, -0.030, -0.98, 0.17, 0.03],
        ['RightLeg', 0.069, -0.222, -0.050, 0.91, -0.37, -0.16],
        ['CoatFL', -0.100, -0.061, -0.080, -0.30, 0.03, -0.95],
        ['CoatFR', 0.133, -0.120, -0.070, 0.10, 0.26, -0.96],
        ['CoatBL', -0.047, -0.119, 0.078, -0.04, 0.18, 0.98],
        ['CoatBR', 0.026, -0.091, 0.073, 0.26, -0.54, 0.80],
      ]
    : VIOLET_SPOTS,
};

const YOLK = [Color3.fromRGB(250, 196, 40), Color3.fromRGB(255, 222, 90)];
const MUD = [Color3.fromRGB(92, 66, 42), Color3.fromRGB(120, 88, 56)];
/** Health lost per splat. */
const PER_SPLAT = 12;
/** How big a splat Celeste's slim body and slimmer limbs can carry. */
const SLIM = { body: 0.42, limb: 0.26 };
const LIMBS = ['Arm', 'ForeArm', 'Leg'];

interface Spot {
  bone: Bone;
  /** Splat frame relative to the bone's rest pose: Y out of the surface. */
  rel: CFrame;
  parts: Part[];
  used: boolean;
  /** Its size next to the animals' own: a full-size splat is wider than a slim arm, and hung in the air. */
  fit: number;
  fade: number;
  spin: number;
  /** Droplet offsets on the surface plane. */
  drops: Vector3[];
}

/** A flattened ellipsoid, so it hugs a curved body better than a flat disc. */
function blob(size: Vector3, color: Color3, parent: Instance): Part {
  const p = new Instance('Part');
  p.Name = 'Splat';
  const m = new Instance('SpecialMesh');
  m.MeshType = Enum.MeshType.Sphere;
  m.Scale = size;
  m.Parent = p;
  p.Size = Vector3.one;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.Material = Enum.Material.SmoothPlastic;
  p.Color = color;
  p.Transparency = 1;
  p.Parent = parent;
  return p;
}

export class Splats {
  private readonly spots: Spot[] = [];
  private readonly scale: number;
  private owed = 0;

  constructor(
    private readonly mesh: MeshPart,
    animal: AnimalId,
  ) {
    const size = mesh.Size.Y;
    this.scale = size / 6;
    const stretch = mesh.GetAttribute('Shape');
    const shape = typeIs(stretch, 'Vector3') ? stretch : Vector3.one;
    for (const [name, x, y, z, nx, ny, nz] of ANCHORS[animal]) {
      const bone = mesh.FindFirstChild(name, true);
      if (!bone || !bone.IsA('Bone')) continue;
      const n = new Vector3(nx, ny, nz).div(shape).Unit;
      const at = new Vector3(x, y, z).mul(size).mul(shape);
      // Any direction not parallel to the normal will do for the splat's spin.
      const side = math.abs(n.Y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
      const frame = CFrame.fromMatrix(at, n.Cross(side).Unit, n);
      const fit = animal !== 'Celeste' || !CELESTE_BODY ? 1 : LIMBS.some((l) => name === `Left${l}` || name === `Right${l}`) ? SLIM.limb : SLIM.body;
      this.spots.push({ fit, bone, rel: bone.WorldCFrame.ToObjectSpace(mesh.CFrame.mul(frame)), parts: [], used: false, fade: 0, spin: 0, drops: [] });
    }
  }

  /** Health lost: one splat per chunk of damage, mostly yolk from eggs, some mud. */
  hit(lost: number): void {
    this.owed += lost;
    while (this.owed >= PER_SPLAT) {
      this.owed -= PER_SPLAT;
      const free = this.spots.filter((s) => !s.used);
      if (free.size() === 0) return;
      this.stick(free[math.random(0, free.size() - 1)]);
    }
  }

  private stick(s: Spot): void {
    for (const p of s.parts) p.Destroy();
    s.parts = [];
    const palette = math.random() < 0.65 ? YOLK : MUD;
    const k = this.scale * s.fit * (0.75 + math.random() * 0.5);
    // A main blob with a few droplets thrown out round it, thin along the surface normal (Y).
    s.parts.push(blob(new Vector3(0.75 * k, 0.16 * k, 0.62 * k), palette[0], this.mesh));
    for (let i = 0; i < 3; i++) s.parts.push(blob(new Vector3(0.2 * k, 0.1 * k, 0.2 * k), palette[1], this.mesh));
    const spin = math.random() * math.pi * 2;
    s.drops = [0, 0, 0].map((_, i) => {
      const a = spin + i * 2.1 + math.random() * 0.6;
      return new Vector3(math.cos(a), 0, math.sin(a)).mul((0.55 + math.random() * 0.25) * k);
    });
    s.spin = spin;
    s.used = true;
    s.fade = 1;
  }

  /** @param health 0..1; splats wash off once the animal heals back near full. */
  step(dt: number, health: number, near = true): void {
    // Far animals: follow the body 8 times a second, not every frame (QA, Dec 2026: splats
    // were the most-moved parts in a 64-animal match). Too small to see the lag from there.
    if (!near) {
      this.wait += dt;
      if (this.wait < 0.125) return;
      dt = this.wait;
    }
    this.wait = 0;
    const washing = health > 0.97;
    for (const s of this.spots) {
      if (!s.used) continue;
      if (washing) {
        s.fade -= dt * 0.8;
        if (s.fade <= 0) {
          for (const p of s.parts) p.Destroy();
          s.parts = [];
          s.used = false;
          continue;
        }
      }
      // Centred on the skin so the rim sinks into the curve and only the middle shows.
      const cf = s.bone.TransformedWorldCFrame.mul(s.rel).mul(CFrame.Angles(0, s.spin, 0));
      const t = 1 - s.fade;
      s.parts.forEach((p, i) => {
        p.Transparency = 0.08 + t * 0.92;
        if (i === 0) p.CFrame = cf;
        else {
          const d = s.drops[i - 1];
          p.CFrame = cf.mul(new CFrame(d.X, s.fit < 1 ? -0.05 * s.fit : -0.02, d.Z));
        }
      });
    }
  }

  private wait = 0;

  destroy(): void {
    for (const s of this.spots) for (const p of s.parts) p.Destroy();
  }
}
