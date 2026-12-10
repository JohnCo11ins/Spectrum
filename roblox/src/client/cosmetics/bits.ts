import { RunService, Workspace } from '@rbxts/services';
import { fxScale } from '../fxbudget';

/**
 * Little shaped bits for cosmetic trails and bursts (hearts, feathers, petals, stars, coins and
 * so on), made of a few small parts each because the game has no custom particle textures yet.
 * They fly, spin, fall and fade together in one loop, drawn from a shared pool.
 */

export type BitKind =
  | 'heart' | 'feather' | 'petal' | 'star' | 'sparkle' | 'bubble' | 'leaf' | 'snow' | 'confetti'
  | 'coin' | 'popcorn' | 'hay' | 'mud' | 'glitter' | 'spark' | 'drop';

interface Bit {
  model: BasePart[];
  offsets: CFrame[];
  pos: Vector3;
  vel: Vector3;
  rot: CFrame;
  spin: Vector3;
  t: number;
  life: number;
  grav: number;
  drag: number;
  size: number;
  base: number[];
  kind: BitKind;
}

const folder = new Instance('Folder');
folder.Name = 'CosmeticBits';
folder.Parent = Workspace;

const MAX = 260;
const live: Bit[] = [];
const pool = new Map<BitKind, Bit[]>();

function part(shape: 'ball' | 'block' | 'cyl', size: Vector3, color: Color3, material: Enum.Material = Enum.Material.SmoothPlastic, alpha = 0): BasePart {
  const p = new Instance('Part');
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.Size = size;
  p.Color = color;
  p.Material = material;
  p.Transparency = alpha;
  if (shape === 'ball') {
    // A sphere mesh, so balls can be squashed into petals, feathers and leaves.
    const m = new Instance('SpecialMesh');
    m.MeshType = Enum.MeshType.Sphere;
    m.Parent = p;
  }  else if (shape === 'cyl') p.Shape = Enum.PartType.Cylinder;
  p.Parent = folder;
  return p;
}

/** Build a bit one stud across; parts and their offsets from its centre. */
function make(kind: BitKind, color: Color3): [BasePart[], CFrame[]] {
  const M = Enum.Material;
  const id = new CFrame();
  switch (kind) {
    case 'heart':
      return [
        [part('ball', new Vector3(0.6, 0.6, 0.6), color), part('ball', new Vector3(0.6, 0.6, 0.6), color), part('block', new Vector3(0.6, 0.6, 0.3), color)],
        [new CFrame(-0.2, 0.12, 0), new CFrame(0.2, 0.12, 0), new CFrame(0, -0.12, 0).mul(CFrame.Angles(0, 0, math.pi / 4))],
      ];
    case 'feather':
      return [
        [part('ball', new Vector3(0.28, 1, 0.08), color, M.Fabric), part('block', new Vector3(0.03, 1.1, 0.03), color.Lerp(new Color3(0, 0, 0), 0.25))],
        [id, new CFrame(0, -0.05, 0)],
      ];
    case 'petal':
      return [[part('ball', new Vector3(0.45, 0.9, 0.06), color, M.Fabric)], [id]];
    case 'leaf':
      return [
        [part('ball', new Vector3(0.6, 0.9, 0.05), color, M.Grass), part('block', new Vector3(0.03, 0.8, 0.06), color.Lerp(new Color3(0, 0, 0), 0.3))],
        [id, id],
      ];
    case 'star': {
      const parts: BasePart[] = [];
      const offs: CFrame[] = [];
      for (let i = 0; i < 5; i++) {
        parts.push(part('block', new Vector3(0.22, 0.55, 0.1), color, M.Neon));
        offs.push(CFrame.Angles(0, 0, (i / 5) * math.pi * 2).mul(new CFrame(0, 0.22, 0)));
      }
      return [parts, offs];
    }
    case 'sparkle':
      return [
        [part('block', new Vector3(0.12, 1, 0.05), color, M.Neon), part('block', new Vector3(1, 0.12, 0.05), color, M.Neon)],
        [id, id],
      ];
    case 'snow':
      return [
        [part('block', new Vector3(0.08, 1, 0.04), color, M.Neon), part('block', new Vector3(0.08, 1, 0.04), color, M.Neon), part('block', new Vector3(0.08, 1, 0.04), color, M.Neon)],
        [id, CFrame.Angles(0, 0, math.pi / 3), CFrame.Angles(0, 0, -math.pi / 3)],
      ];
    case 'bubble':
      return [[part('ball', new Vector3(1, 1, 1), color, M.Glass, 0.55)], [id]];
    case 'confetti':
      return [[part('block', new Vector3(0.5, 0.3, 0.04), color)], [id]];
    case 'coin':
      return [[part('cyl', new Vector3(0.12, 0.8, 0.8), color, M.Metal)], [id]];
    case 'popcorn':
      return [
        [part('ball', new Vector3(0.6, 0.6, 0.6), color, M.Fabric), part('ball', new Vector3(0.5, 0.5, 0.5), color, M.Fabric), part('ball', new Vector3(0.45, 0.45, 0.45), Color3.fromRGB(250, 214, 120), M.Fabric)],
        [new CFrame(-0.15, 0, 0), new CFrame(0.18, 0.12, 0.05), new CFrame(0.05, -0.18, -0.05)],
      ];
    case 'hay':
      return [[part('block', new Vector3(0.08, 1, 0.08), color, M.Fabric)], [id]];
    case 'mud':
      return [[part('ball', new Vector3(0.8, 0.5, 0.8), color, M.SmoothPlastic)], [id]];
    case 'glitter':
      return [[part('block', new Vector3(0.35, 0.35, 0.05), color, M.Neon)], [id]];
    case 'spark':
      return [[part('block', new Vector3(0.1, 0.1, 0.6), color, M.Neon)], [id]];
    default:
      return [[part('ball', new Vector3(0.5, 0.7, 0.5), color, M.Glass, 0.2)], [id]];
  }
}

export interface Throw {
  kind: BitKind;
  color: Color3;
  at: Vector3;
  vel: Vector3;
  size?: number;
  life?: number;
  grav?: number;
  drag?: number;
  spin?: number;
}

/** Throw one bit into the world. */
export function bit(o: Throw): void {
  if (live.size() >= MAX * math.max(0.25, fxScale())) return;
  const free = pool.get(o.kind);
  let b = free?.pop();
  if (!b) {
    const [model, offsets] = make(o.kind, o.color);
    b = {
      model, offsets, pos: o.at, vel: o.vel, rot: new CFrame(), spin: Vector3.zero, t: 0, life: 1, grav: 0, drag: 0, size: 1,
      base: model.map((p) => p.Transparency), kind: o.kind,
    };
  }
  for (const p of b.model) {
    if (o.kind !== 'popcorn' && o.kind !== 'feather' && o.kind !== 'leaf') p.Color = o.color;
    p.Parent = folder;
  }
  b.pos = o.at;
  b.vel = o.vel;
  const s = o.spin ?? 6;
  b.rot = CFrame.Angles(math.random() * 6.3, math.random() * 6.3, math.random() * 6.3);
  b.spin = new Vector3((math.random() - 0.5) * s, (math.random() - 0.5) * s, (math.random() - 0.5) * s);
  b.t = 0;
  b.life = o.life ?? 1;
  b.grav = o.grav ?? 20;
  b.drag = o.drag ?? 1.5;
  b.size = o.size ?? 0.5;
  live.push(b);
}

/** A ring of bits flung out from a point. */
export function burst(kind: BitKind, colors: Color3[], at: Vector3, n: number, speed: number, o?: Partial<Throw>): void {
  const count = math.max(4, math.floor(n * math.max(0.3, fxScale())));
  for (let i = 0; i < count; i++) {
    const dir = new Vector3(math.random() - 0.5, math.random() * 0.8 + 0.2, math.random() - 0.5).Unit;
    bit({ kind, color: colors[i % colors.size()], at, vel: dir.mul(speed * (0.5 + math.random() * 0.7)), life: 1.4 + math.random() * 0.6, ...o });
  }
}

const sizes = new Map<BasePart, Vector3>();

RunService.RenderStepped.Connect((dt) => {
  for (let i = live.size() - 1; i >= 0; i--) {
    const b = live[i];
    b.t += dt;
    if (b.t >= b.life) {
      for (const p of b.model) p.Parent = undefined;
      live.remove(i);
      const list = pool.get(b.kind) ?? [];
      list.push(b);
      pool.set(b.kind, list);
      continue;
    }
    b.vel = b.vel.mul(math.exp(-b.drag * dt)).add(new Vector3(0, -b.grav * dt, 0));
    b.pos = b.pos.add(b.vel.mul(dt));
    b.rot = b.rot.mul(CFrame.Angles(b.spin.X * dt, b.spin.Y * dt, b.spin.Z * dt));
    const k = b.t / b.life;
    // Pop in, then shrink and fade away at the end.
    const grow = math.min(1, b.t * 10) * (k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1);
    const cf = new CFrame(b.pos).mul(b.rot);
    for (let j = 0; j < b.model.size(); j++) {
      const p = b.model[j];
      let full = sizes.get(p);
      if (!full) {
        full = p.Size;
        sizes.set(p, full);
      }
      p.Size = full.mul(math.max(0.01, b.size * grow));
      const o = b.offsets[j];
      p.CFrame = cf.mul(new CFrame(o.Position.mul(b.size * grow))).mul(o.Rotation);
    }
  }
});

/** A bit's parts and offsets, for showing one still (locker icons). The caller parents them. */
export function bitShape(kind: BitKind, color: Color3): [BasePart[], CFrame[]] {
  return make(kind, color);
}
