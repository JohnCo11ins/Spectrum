import type { AnimalId } from 'shared/animals';

/**
 * Eyelids: the eyes are painted on, so each one gets a small skin-coloured lid that drops over
 * it to blink. Lids also half-close when the animal is badly hurt or scowling into a jetpack
 * burn, close when it's knocked out, and pop wide for a moment when it's hit.
 *
 * Eye positions were measured on the rest-pose models in Blender, in mesh space (X the animal's
 * right, Y up, Z back) as fractions of the mesh's height, so they follow the model's size.
 */

interface Eye {
  at: Vector3;
  normal: Vector3;
}

interface Face {
  eyes: Eye[];
  /** Lid width and height as fractions of mesh height. */
  w: number;
  h: number;
  skin: Color3;
  /** Blink: how long one takes, and the shortest and longest wait between them. */
  blink: number;
  every: [number, number];
}

/** A mirrored pair of eyes, measured on a mesh `height` studs tall. */
function pair(x: number, y: number, z: number, nx: number, ny: number, nz: number, height: number): Eye[] {
  return [1, -1].map((s) => ({
    at: new Vector3(x * s, y, z).div(height),
    normal: new Vector3(nx * s, ny, nz).Unit,
  }));
}

const FACES: Record<AnimalId, Face> = {
  Chicken: {
    eyes: pair(0.476, 1.207, -1.19, 0.2, 0.03, -0.97, 5.4),
    w: 0.54 / 5.4,
    h: 0.508 / 5.4,
    skin: Color3.fromRGB(232, 232, 230),
    blink: 0.11,
    every: [1.2, 3.5],
  },
  Pig: {
    eyes: pair(0.584, 1.83, -1.22, 0.21, 0.12, -0.97, 6),
    w: 0.54 / 6,
    h: 0.56 / 6,
    skin: Color3.fromRGB(240, 182, 176),
    blink: 0.16,
    every: [2, 6],
  },
  Cow: {
    eyes: pair(0.397, 2.38, -1.04, 0.44, 0.12, -0.88, 6.8),
    w: 0.5 / 6.8,
    h: 0.43 / 6.8,
    skin: Color3.fromRGB(232, 234, 234),
    blink: 0.24,
    every: [3, 7],
  },
};

interface Lid {
  part: Part;
  mesh: SpecialMesh;
  /** Lid pose relative to the Head bone, at the top of the eye. */
  top: CFrame;
}

export class EyeLids {
  private readonly lids: Lid[] = [];
  private readonly w: number;
  private readonly h: number;
  private readonly depth: number;
  private closed = 0;
  private nextBlink = 1 + math.random() * 3;
  private blinkT = -1;
  private doubleBlink = false;
  private startle = 0;
  private readonly face: Face;

  private readonly meshPart: BasePart;

  constructor(
    mesh: BasePart,
    private readonly head: Bone,
    animal: AnimalId,
  ) {
    this.meshPart = mesh;
    const face = FACES[animal];
    this.face = face;
    const size = mesh.Size.Y;
    // Bodies stretched sideways (server characters.ts) carry the stretch as an attribute.
    const stretch = mesh.GetAttribute('Shape');
    const shape = typeIs(stretch, 'Vector3') ? stretch : Vector3.one;
    this.w = face.w * size * 1.1 * shape.X;
    this.h = face.h * size * 1.1;
    this.depth = this.w * 0.3;
    for (const e of face.eyes) {
      const n = e.normal.div(shape).Unit;
      const at = e.at.mul(size).mul(shape).add(n.mul(this.depth * 0.15));
      // Lid frame: Z out of the face, Y up, origin at the top of the eye; stored relative to
      // the Head bone's rest pose so it rides on the head.
      const frame = CFrame.lookAt(at, at.sub(n), new Vector3(0, 1, 0)).mul(new CFrame(0, this.h / 2, 0));
      const rel = head.WorldCFrame.ToObjectSpace(mesh.CFrame.mul(frame));
      const part = new Instance('Part');
      part.Name = 'EyeLid';
      part.Anchored = true;
      part.CanCollide = false;
      part.CanQuery = false;
      part.CanTouch = false;
      part.CastShadow = false;
      part.Material = Enum.Material.SmoothPlastic;
      part.Color = face.skin;
      part.Size = new Vector3(1, 1, 1);
      part.Transparency = 1;
      const m = new Instance('SpecialMesh');
      m.MeshType = Enum.MeshType.Sphere;
      m.Parent = part;
      part.Parent = mesh;
      this.lids.push({ part, mesh: m, top: rel });
    }
  }

  /** Blink now (animals blink as the head snaps round), unless already blinking. */
  blink(): void {
    if (this.blinkT < 0 && this.nextBlink > 0.3) this.nextBlink = 0;
  }

  /** Hide the lids (too far away to see); the next step shows them again. */
  hide(): void {
    for (const lid of this.lids) lid.part.Transparency = 1;
  }

  /** A hit: eyes pop wide for a moment, then squeeze shut. */
  hit(): void {
    this.startle = 1;
  }

  step(dt: number, hurt: number, dead: boolean, straining: boolean): void {
    // Blink timer.
    this.nextBlink -= dt;
    if (this.blinkT < 0 && this.nextBlink <= 0) {
      this.blinkT = 0;
      this.doubleBlink = math.random() < 0.2;
      const [lo, hi] = this.face.every;
      this.nextBlink = lo + math.random() * (hi - lo);
    }
    let blink = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      const len = this.face.blink;
      const t = this.blinkT / len;
      blink = math.sin(math.clamp(t, 0, 1) * math.pi);
      if (t >= 1) {
        this.blinkT = -1;
        if (this.doubleBlink) {
          // A quick second blink after a short gap.
          this.doubleBlink = false;
          this.nextBlink = 0.08;
        }
      }
    }
    this.startle = math.max(0, this.startle - dt * 2.5);
    // Rest level: half shut when badly hurt, a scowl while burning the jetpack, shut when out.
    let rest = math.max(math.clamp((0.5 - hurt) * 0.9, 0, 0.45), straining ? 0.3 : 0);
    if (this.startle > 0.6) rest = 0; // wide-eyed for the first instant of a hit
    else if (this.startle > 0) rest = math.max(rest, 0.7 * this.startle);
    let target = dead ? 1 : math.max(rest, blink);
    // Studio testing: set a number attribute EyesClosed (0..1) on the mesh to hold the lids.
    const held = this.meshPart.GetAttribute('EyesClosed');
    if (typeIs(held, 'number')) target = held;
    // Lids close fast and open a little slower.
    const rate = target > this.closed ? 40 : 18;
    this.closed += (target - this.closed) * (1 - math.exp(-rate * dt));

    const k = this.closed;
    const headCf = this.head.TransformedWorldCFrame;
    for (const lid of this.lids) {
      if (k < 0.02) {
        lid.part.Transparency = 1;
        continue;
      }
      const hh = this.h * k;
      lid.part.Transparency = 0;
      lid.mesh.Scale = new Vector3(this.w, hh, this.depth);
      lid.part.CFrame = headCf.mul(lid.top).mul(new CFrame(0, -hh / 2, 0));
    }
  }

  destroy(): void {
    for (const lid of this.lids) lid.part.Destroy();
  }
}
