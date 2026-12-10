import type { AnimalId } from 'shared/animals';

/**
 * Damage splats: yolk and mud blobs that stick to an animal as it takes damage and build up as
 * its health drops, then wash off as it heals.
 *
 * The anchor points were sampled on the rest-pose models in Blender, spread evenly over the body
 * and away from the face, jetpack (and the back it hides), hands and feet. Each is [bone, x, y, z, nx, ny, nz] in mesh
 * space (X right, Y up, Z back) as fractions of the mesh's height, like the eye positions.
 */
type Anchor = [string, number, number, number, number, number, number];

const ANCHORS: Record<AnimalId, Anchor[]> = {
  Chicken: [
    ['LeftUpLeg', -0.121, -0.203, -0.234, -0.54, -0.08, -0.84],
    ['Head', 0.008, 0.427, 0.114, 0.35, 0.84, 0.40],
    ['Spine', 0.318, -0.200, 0.183, 0.87, 0.16, 0.47],
    ['Spine', -0.196, -0.071, 0.229, -0.54, 0.77, 0.35],
    ['RightShoulder', 0.200, 0.117, -0.164, 0.86, -0.20, -0.47],
    ['LeftShoulder', -0.225, 0.178, -0.117, -0.88, 0.18, -0.44],
    ['Spine', 0.273, 0.173, 0.214, 0.64, 0.55, 0.54],
    ['RightUpLeg', 0.208, -0.266, -0.139, 0.87, -0.43, -0.24],
    ['Head', 0.026, 0.397, -0.209, 0.93, -0.24, -0.30],
    ['LeftUpLeg', -0.110, -0.382, 0.016, -0.90, -0.29, -0.31],
    ['Spine', -0.340, 0.170, 0.161, -0.95, 0.01, 0.30],
    ['Spine', -0.066, 0.163, 0.178, 0.12, 0.94, -0.32],
    ['LeftUpLeg', -0.267, -0.100, -0.034, -0.90, 0.43, -0.02],
    ['Head', 0.190, 0.294, 0.008, 0.77, 0.58, 0.28],
    ['RightArm', 0.232, -0.012, 0.048, 0.82, 0.33, 0.46],
    ['Spine01', -0.030, 0.020, -0.196, -0.07, 0.73, -0.68],
    ['Head', -0.129, 0.368, -0.051, -0.82, 0.55, -0.18],
    ['Spine', -0.337, -0.211, 0.131, -0.99, -0.07, -0.08],
    ['Spine02', 0.088, -0.136, -0.246, 0.27, 0.23, -0.93],
    ['Head', 0.022, 0.203, -0.261, -0.13, 0.99, 0.04],
    ['RightUpLeg', 0.162, -0.351, 0.031, 0.76, -0.39, 0.52],
    ['LeftShoulder', -0.198, 0.106, 0.058, -0.60, 0.69, 0.41],
    ['LeftUpLeg', -0.222, -0.277, -0.098, -0.81, -0.48, -0.34],
    ['RightShoulder', 0.228, -0.074, -0.127, 0.80, 0.14, -0.59],
    ['RightUpLeg', 0.265, -0.189, 0.010, 0.92, -0.09, 0.39],
    ['LeftShoulder', -0.194, -0.021, -0.170, -0.36, -0.53, -0.77],
    ['RightUpLeg', 0.051, -0.300, -0.219, 0.09, -0.58, -0.81],
    ['Head', 0.066, 0.397, -0.045, 0.98, 0.17, -0.13],
    ['Head', -0.154, 0.281, 0.090, -0.75, 0.40, 0.53],
    ['Head', -0.107, 0.297, -0.202, 0.56, 0.79, 0.25],
    ['Spine', 0.209, -0.071, 0.201, 0.52, 0.85, 0.10],
    ['RightShoulder', 0.235, 0.144, 0.007, 0.83, -0.54, -0.16],
  ],
  Pig: [
    ['Spine02', -0.079, -0.100, -0.252, -0.26, 0.30, -0.92],
    ['Spine', 0.290, 0.284, 0.190, 0.63, 0.73, 0.25],
    ['Head', -0.218, 0.461, -0.062, -0.62, 0.75, -0.21],
    ['RightUpLeg', 0.300, -0.269, 0.146, -0.22, 0.89, -0.41],
    ['Spine', -0.318, -0.117, 0.205, -0.91, 0.11, 0.39],
    ['Head', 0.064, 0.271, -0.258, 0.79, 0.60, -0.15],
    ['Spine', -0.073, 0.161, 0.142, -0.23, 0.93, 0.29],
    ['LeftUpLeg', -0.207, -0.371, -0.046, -0.91, -0.30, -0.30],
    ['RightArm', 0.266, 0.030, -0.069, 0.03, -0.43, -0.90],
    ['RightUpLeg', 0.186, -0.288, -0.168, 0.64, -0.53, -0.56],
    ['LeftArm', -0.328, 0.088, -0.055, -0.31, 0.49, -0.82],
    ['Head', 0.177, 0.490, -0.040, 0.39, 0.88, 0.27],
    ['Spine', -0.293, 0.282, 0.175, -0.68, 0.72, -0.11],
    ['LeftUpLeg', -0.263, -0.144, -0.075, -0.97, 0.18, -0.19],
    ['Spine', 0.357, 0.059, 0.199, 0.98, -0.01, 0.21],
    ['Head', 0.228, 0.258, -0.071, 0.95, 0.29, -0.11],
    ['Spine01', 0.015, 0.078, -0.150, 0.01, 0.66, -0.75],
    ['Head', -0.027, 0.470, 0.054, -0.11, 0.89, 0.44],
    ['Spine', 0.141, 0.149, 0.098, 0.08, 0.95, -0.29],
    ['Hips', -0.009, -0.297, -0.242, 0.02, -0.40, -0.91],
    ['Spine02', 0.129, -0.074, -0.222, 0.43, 0.37, -0.82],
    ['Head', -0.221, 0.264, -0.095, -0.89, 0.39, -0.22],
    ['RightUpLeg', 0.203, -0.384, 0.015, 0.89, -0.30, 0.33],
    ['Spine', 0.228, -0.098, 0.085, 0.85, 0.20, 0.48],
    ['LeftShoulder', -0.189, 0.017, -0.154, 0.27, 0.09, -0.96],
    ['Spine', -0.234, -0.227, 0.084, -0.85, -0.25, 0.46],
    ['Spine', -0.235, -0.018, 0.079, -0.90, -0.07, -0.43],
    ['RightUpLeg', 0.261, -0.147, -0.089, 0.95, 0.13, -0.27],
    ['LeftUpLeg', -0.185, -0.248, -0.194, -0.65, -0.32, -0.69],
    ['Head', -0.163, 0.364, 0.068, -0.80, 0.37, 0.48],
    ['Head', 0.173, 0.338, 0.069, 0.81, 0.31, 0.50],
    ['LeftShoulder', -0.208, 0.161, 0.042, -0.15, 0.94, 0.29],
  ],
  Cow: [
    ['Spine02', 0.229, 0.004, -0.125, -0.01, 0.88, 0.47],
    ['Spine', -0.284, 0.365, 0.236, -0.82, 0.32, 0.48],
    ['LeftUpLeg', -0.228, -0.327, 0.012, -0.90, -0.28, 0.33],
    ['Spine', 0.245, 0.419, 0.203, 0.89, 0.35, 0.28],
    ['Head', -0.089, 0.324, -0.174, -0.71, 0.67, -0.22],
    ['Spine', 0.264, 0.010, 0.276, 0.23, 0.89, 0.40],
    ['Spine', -0.146, -0.016, 0.250, 0.70, 0.47, 0.54],
    ['Hips', -0.129, -0.050, -0.240, -0.47, 0.39, -0.79],
    ['RightUpLeg', 0.224, -0.345, 0.009, 0.90, -0.26, 0.34],
    ['Spine', 0.019, 0.226, 0.140, 0.04, 0.93, -0.37],
    ['LeftArm', -0.308, 0.141, -0.076, 0.14, 0.16, -0.98],
    ['RightUpLeg', 0.103, -0.231, -0.247, 0.39, -0.44, -0.81],
    ['Head', 0.107, 0.480, -0.039, 0.71, 0.48, 0.52],
    ['RightArm', 0.334, 0.199, 0.042, 0.26, 0.89, 0.38],
    ['Spine', 0.081, -0.177, 0.176, -0.03, 0.96, 0.28],
    ['RightShoulder', 0.126, 0.229, -0.086, 0.44, 0.71, -0.55],
    ['LeftUpLeg', -0.248, -0.083, -0.005, -0.98, 0.15, 0.11],
    ['LeftShoulder', -0.173, 0.271, 0.037, -0.29, 0.92, -0.28],
    ['Spine', 0.254, -0.131, 0.043, 0.57, 0.66, 0.49],
    ['LeftUpLeg', -0.176, -0.251, -0.181, -0.65, -0.56, -0.51],
    ['Bell', -0.019, 0.124, -0.195, 0.82, 0.17, -0.54],
    ['Hips', 0.083, -0.033, -0.252, 0.29, 0.47, -0.83],
    ['Spine', 0.204, 0.054, 0.100, 0.67, 0.26, -0.70],
    ['Head', -0.118, 0.461, -0.051, -0.97, 0.24, -0.07],
    ['Spine', -0.165, -0.166, 0.139, 0.07, 0.98, 0.21],
    ['RightUpLeg', 0.239, -0.210, -0.125, 0.73, -0.20, -0.65],
    ['Spine', -0.296, 0.011, 0.149, -0.48, 0.81, -0.34],
    ['RightUpLeg', 0.099, -0.335, -0.109, -0.59, -0.11, -0.80],
    ['Spine', 0.314, 0.260, 0.199, 1.00, -0.00, 0.03],
    ['Spine', 0.179, 0.260, 0.073, 0.23, 0.82, 0.53],
    ['Hips', -0.059, -0.188, -0.279, -0.22, -0.22, -0.95],
    ['LeftShoulder', -0.164, 0.155, -0.139, -0.39, 0.51, -0.76],
  ],
};

const YOLK = [Color3.fromRGB(250, 196, 40), Color3.fromRGB(255, 222, 90)];
const MUD = [Color3.fromRGB(92, 66, 42), Color3.fromRGB(120, 88, 56)];
/** Health lost per splat. */
const PER_SPLAT = 12;

interface Spot {
  bone: Bone;
  /** Splat frame relative to the bone's rest pose: Y out of the surface. */
  rel: CFrame;
  parts: Part[];
  used: boolean;
  fade: number;
  spin: number;
  /** Droplet offsets on the surface plane. */
  drops: Vector3[];
}

function blob(size: Vector3, color: Color3, parent: Instance): Part {
  const p = new Instance('Part');
  p.Name = 'Splat';
  p.Shape = Enum.PartType.Cylinder;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.Material = Enum.Material.SmoothPlastic;
  p.Size = size;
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
      this.spots.push({ bone, rel: bone.WorldCFrame.ToObjectSpace(mesh.CFrame.mul(frame)), parts: [], used: false, fade: 0, spin: 0, drops: [] });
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
    const k = this.scale * (0.75 + math.random() * 0.5);
    // A main blob with a few droplets thrown out round it. A cylinder's axis is its X.
    s.parts.push(blob(new Vector3(0.06, 0.95 * k, 0.8 * k), palette[0], this.mesh));
    for (let i = 0; i < 3; i++) s.parts.push(blob(new Vector3(0.05, 0.28 * k, 0.28 * k), palette[1], this.mesh));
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
  step(dt: number, health: number): void {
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
      // Sit just proud of the skin, the cylinder turned to lie flat on it.
      const cf = s.bone.TransformedWorldCFrame.mul(s.rel)
        .mul(CFrame.Angles(0, s.spin, 0))
        .mul(new CFrame(0, 0.03, 0))
        .mul(CFrame.Angles(0, 0, math.pi / 2));
      const t = 1 - s.fade;
      s.parts.forEach((p, i) => {
        p.Transparency = 0.08 + t * 0.92;
        if (i === 0) p.CFrame = cf;
        else {
          const d = s.drops[i - 1];
          // In the turned frame the surface plane is Y/Z.
          p.CFrame = cf.mul(new CFrame(0, d.X, d.Z));
        }
      });
    }
  }

  destroy(): void {
    for (const s of this.spots) for (const p of s.parts) p.Destroy();
  }
}
