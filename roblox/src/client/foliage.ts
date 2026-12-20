import { CollectionService, Players, RunService, Workspace } from '@rbxts/services';
import { fxScale } from './fxbudget';
import { perf } from './perf';
import { everyone } from 'shared/roster';

/**
 * Crops and leaves that move (plan 5.07, 5.10). The server tags crop rows "Crop" and tree
 * canopies "Leaves", each with a "Root" attribute: the point it bends at. Here, near the
 * camera, crops sway with the wind and lean away from any animal pushing through them, and
 * leaves rock gently. Everything is moved locally with one BulkMoveTo per frame.
 *
 * The motion is a damped spring per plant chasing a wind target made of layers: gusts that roll
 * downwind across the field as patches, a slower primary wave, a quicker flutter and a little
 * cross-wind drift, so stalks trace loose ellipses instead of marching in step. Every random
 * choice comes from the plant's root, so the parts that share a root (a stalk and its flower,
 * a corn row and its tassel, a tree's crown) always move as one. Hanging parts (willow strands)
 * swing like pendulums, downwind of their root.
 */
interface Plant {
  part: BasePart;
  base: CFrame;
  root: Vector3;
  /** The root as a frame, and the part relative to it, worked out once. */
  pivot: CFrame;
  rel: CFrame;
  crop: boolean;
  /** Below its root (willow strands): leans the other way so it trails downwind. */
  hang: boolean;
  /** Lean (radians, as a flat vector: X and Z) and its rate of change. */
  lx: number;
  lz: number;
  vx: number;
  vz: number;
  /** Spring stiffness and damping, and the wind's size for this plant. */
  k: number;
  d: number;
  base0: number;
  amp: number;
  freq: number;
  phase: number;
  /** Updates every (band + 1) frames, offset by slot; acc is the time since the last update. */
  band: number;
  slot: number;
  acc: number;
  moved: boolean;
}

const PUSH = 7;
const MAX_LEAN = 0.8;
const STEP = 1 / 30;

/** A repeatable 0..1 number from a point, so plants sharing a root share every choice. */
function hash(x: number, z: number, salt: number): number {
  const s = math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453;
  return s - math.floor(s);
}

function spring(freq: number, ratio: number): [number, number] {
  const w = math.pi * 2 * freq;
  return [w * w, 2 * ratio * w];
}

/** Set by startFoliage: shake the leaves within `radius` of `at` (something pushing through the trees). */
let kick: ((at: Vector3, radius: number, power: number) => void) | undefined;

/**
 * Shake the trees within `radius` of `at`, as if something were climbing through them (zombie plan
 * 4.03). The shaken ones move at full rate for a few seconds wherever they are, then settle.
 */
export function shakeLeaves(at: Vector3, radius: number, power = 1): void {
  kick?.(at, radius, power);
}

export function startFoliage(): void {
  // Short grass, so it doesn't hide feet and pickups (plan 5.04).
  pcall(() => (Workspace.Terrain.GrassLength = 0.35));
  const plants = new Map<BasePart, Plant>();
  const add = (inst: Instance, crop: boolean) => {
    if (!inst.IsA('BasePart')) return;
    const root = inst.GetAttribute('Root');
    if (!typeIs(root, 'Vector3')) return;
    const h1 = hash(root.X, root.Z, 1);
    const h2 = hash(root.X, root.Z, 2);
    const hang = !crop && inst.Position.Y < root.Y;
    const freq = 0.88 + h1 * 0.24;
    const [k, d] = crop ? spring(1.15 * freq, 0.28) : hang ? spring(0.7 * freq, 0.22) : spring(0.5 * freq, 0.5);
    plants.set(inst, {
      part: inst,
      base: inst.CFrame,
      root,
      pivot: new CFrame(root),
      rel: new CFrame(root).Inverse().mul(inst.CFrame),
      crop,
      hang,
      lx: 0,
      lz: 0,
      vx: 0,
      vz: 0,
      k,
      d,
      base0: crop ? 0.035 : hang ? 0.03 : 0.006,
      amp: (crop ? 0.08 : hang ? 0.07 : 0.018) * (0.85 + h2 * 0.3),
      freq,
      phase: h2 * math.pi * 2,
      band: 0,
      slot: math.floor(h1 * 12),
      acc: 0,
      moved: false,
    });
  };
  for (const [tag, crop] of [['Crop', true], ['Leaves', false]] as const) {
    for (const p of CollectionService.GetTagged(tag)) add(p, crop);
    CollectionService.GetInstanceAddedSignal(tag).Connect((p) => add(p, crop));
    CollectionService.GetInstanceRemovedSignal(tag).Connect((p) => {
      if (p.IsA('BasePart')) plants.delete(p);
    });
  }

  // Only plants near the camera move. Which ones are near is worked out a few times a second,
  // not every frame, so a farm with thousands of crop rows costs little (12.01). Far ones and
  // ones behind the camera update every few frames (their spring takes the time they missed).
  let clock = 0;
  let frame = 0;
  let near: Plant[] = [];
  /** Plants shaken recently, and until when they keep moving at full rate. */
  const shaken = new Map<Plant, number>();
  kick = (at, radius, power) => {
    for (const [, p] of plants) {
      const dx = p.root.X - at.X;
      const dz = p.root.Z - at.Z;
      if (p.crop || dx * dx + dz * dz > radius * radius || math.abs(p.root.Y - at.Y) > 40) continue;
      // A shove in a random direction, more for the nearest.
      const a = math.random() * math.pi * 2;
      const k = power * (1 - math.sqrt(dx * dx + dz * dz) / radius) * 0.9;
      p.vx += math.cos(a) * k;
      p.vz += math.sin(a) * k;
      if (!shaken.has(p) && !near.includes(p)) near.push(p);
      p.band = 0;
      shaken.set(p, clock + 5);
    }
  };
  let sorted = -1;
  const parts: BasePart[] = [];
  const frames: CFrame[] = [];
  const pushX: number[] = [];
  const pushY: number[] = [];
  const pushZ: number[] = [];
  RunService.RenderStepped.Connect((dt) => {
    clock += dt;
    frame++;
    const cam = Workspace.CurrentCamera;
    if (!cam || fxScale() < 0.4) return;
    const eye = cam.CFrame.Position;
    parts.clear();
    frames.clear();

    pushX.clear();
    pushY.clear();
    pushZ.clear();
    for (const pl of everyone()) {
      const r = pl.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (!r) continue;
      const at = r.Position;
      pushX.push(at.X);
      pushY.push(at.Y);
      pushZ.push(at.Z);
    }

    if (clock - sorted > 0.4) {
      sorted = clock;
      for (const [p, endsAt] of shaken) if (endsAt <= clock) shaken.delete(p);
      const range = perf().sway;
      const look = cam.CFrame.LookVector;
      near = [];
      for (const [, p] of plants) {
        const ox = p.root.X - eye.X;
        const oz = p.root.Z - eye.Z;
        const d2 = ox * ox + oz * oz;
        if (d2 <= range * range) {
          let band = d2 < range * range * 0.2 ? 0 : d2 < range * range * 0.56 ? 1 : 2;
          if (band > 0 && ox * look.X + oz * look.Z < 0 && d2 > 625) band++;
          // Anyone close enough to push it through soon: full rate, so the shove reads.
          if (p.crop && band > 0)
            for (let i = 0; i < pushX.size(); i++) {
              const dx = p.root.X - pushX[i];
              const dz = p.root.Z - pushZ[i];
              if (dx * dx + dz * dz < 625) {
                band = 0;
                break;
              }
            }
          p.band = band;
          near.push(p);
        } else if ((shaken.get(p) ?? 0) > clock) {
          p.band = 0;
          near.push(p);
        } else if (p.moved) {
          // Out of range: put it back upright once.
          parts.push(p.part);
          frames.push(p.base);
          p.moved = false;
          p.lx = 0;
          p.lz = 0;
          p.vx = 0;
          p.vz = 0;
          p.acc = 0;
        }
      }
    }

    const wind = Workspace.GlobalWind;
    const flat = math.sqrt(wind.X * wind.X + wind.Z * wind.Z);
    const wx = flat > 0.1 ? wind.X / flat : 1;
    const wz = flat > 0.1 ? wind.Z / flat : 0;
    const strength = math.clamp(flat / 16, 0.4, 1.8);
    const nPush = pushX.size();
    for (const p of near) {
      p.acc += dt;
      if ((frame + p.slot) % (p.band + 1) !== 0) continue;
      if (!p.part.Parent) continue;
      let h = math.min(p.acc, 0.25);
      p.acc = 0;
      const along = p.root.X * wx + p.root.Z * wz;
      const across = p.root.Z * wx - p.root.X * wz;
      // Gusts: soft patches of stronger wind travelling downwind (about 30 studs a second).
      const gust = math.clamp(0.6 + math.noise(along * 0.011 - clock * 0.33, across * 0.011, 3.7) * 1.4, 0.1, 1.3);
      const wave = math.sin(clock * 1.6 * p.freq - along * 0.06 + p.phase * 0.35);
      const flutter = math.sin(clock * 3.9 * p.freq + p.phase * 2.3);
      const drift = math.sin(clock * 1.07 * p.freq + p.phase);
      let down = (p.base0 + p.amp * gust * (0.65 + 0.35 * wave) + p.amp * 0.2 * flutter) * strength;
      let side = p.amp * 0.3 * drift * gust * strength;
      if (p.hang) {
        down = -down;
        side = -side;
      }
      let tx = wx * down - wz * side;
      let tz = wz * down + wx * side;
      if (p.crop)
        for (let i = 0; i < nPush; i++) {
          const dx = p.root.X - pushX[i];
          const dz = p.root.Z - pushZ[i];
          const d = math.sqrt(dx * dx + dz * dz);
          if (d < PUSH && d > 0.01 && math.abs(pushY[i] - p.root.Y) < 12) {
            const s = ((1 - d / PUSH) * 0.75) / d;
            tx += dx * s;
            tz += dz * s;
          }
        }
      // The spring, in fixed small steps so it behaves the same at any frame rate.
      while (h > 1e-6) {
        const s = math.min(h, STEP);
        p.vx += (p.k * (tx - p.lx) - p.d * p.vx) * s;
        p.vz += (p.k * (tz - p.lz) - p.d * p.vz) * s;
        p.lx += p.vx * s;
        p.lz += p.vz * s;
        h -= s;
      }
      let angle = math.sqrt(p.lx * p.lx + p.lz * p.lz);
      if (angle > MAX_LEAN) {
        p.lx *= MAX_LEAN / angle;
        p.lz *= MAX_LEAN / angle;
        angle = MAX_LEAN;
      }
      if (angle < 1e-4) continue;
      // Tip it over about the horizontal axis at right angles to the lean.
      const axis = new Vector3(p.lz / angle, 0, -p.lx / angle);
      parts.push(p.part);
      frames.push(p.pivot.mul(CFrame.fromAxisAngle(axis, angle)).mul(p.rel));
      p.moved = true;
    }
    if (parts.size() > 0) Workspace.BulkMoveTo(parts, frames, Enum.BulkMoveMode.FireCFrameChanged);
  });
}
