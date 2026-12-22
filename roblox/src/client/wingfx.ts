import { Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { JETS } from 'shared/mix';
import { budget, fxScale } from './fxbudget';
import { piece } from './gear';
import { NOZZLE } from './jetfx';
import { play } from './sound';
import { TEX, emitter } from './weaponfx';
import { sideOf } from './whose';

/**
 * Wings in place of a jetpack (Celeste): a fan of feathers each side of the spine that lies folded
 * down her back on the ground, snaps open on lift-off and beats slowly while she climbs, with a
 * little gold dust off the tips and no flame, smoke or roar. The same calls as JetFx, so whoever
 * draws the body needn't know which it has. The feathers are plain stand-ins until her model is made.
 */
const FEATHERS = 6;
const WHITE = Color3.fromRGB(255, 250, 236);
const GOLD = Color3.fromRGB(255, 220, 140);
const FAR = 120;
/** Seconds for a slow beat while hovering, and for a quick one while climbing hard. */
const BEAT_SLOW = 0.85;
const BEAT_FAST = 0.5;

interface Feather {
  part: Part;
  weld: Weld;
  side: number;
  /** 0 the inner one, 1 the outermost. */
  out: number;
  long: number;
}

export class WingFx {
  private readonly folder: Folder;
  private readonly feathers: Feather[] = [];
  private readonly dust: ParticleEmitter[] = [];
  private readonly at: Vector3;
  private readonly bind: CFrame;
  /** Folded 0, open 1, on a spring so they overshoot a touch as they snap out. */
  private open = 0;
  private openV = 0;
  private beat = 0;
  private wasOn = false;

  constructor(private readonly mesh: BasePart, private readonly spine: Bone, animal: AnimalId, private readonly character: Model) {
    this.at = NOZZLE[animal];
    this.folder = new Instance('Folder');
    this.folder.Name = 'WingFx';
    this.bind = spine.WorldCFrame.ToObjectSpace(new CFrame(spine.WorldPosition).mul(mesh.CFrame.Rotation));
    for (const side of [1, -1])
      for (let i = 0; i < FEATHERS; i++) {
        const out = i / (FEATHERS - 1);
        const long = 1.9 + out * 1.5;
        const part = piece(new Vector3(0.46, long, 0.06), WHITE.Lerp(GOLD, 0.15 + out * 0.45), Enum.Material.Neon, this.folder);
        part.Name = 'Feather';
        part.Transparency = 0.25;
        part.Anchored = false;
        part.Massless = true;
        const weld = new Instance('Weld');
        weld.Part0 = mesh;
        weld.Part1 = part;
        weld.Parent = part;
        this.feathers.push({ part, weld, side, out, long });
        if (i === FEATHERS - 1)
          this.dust.push(
            emitter(part, {
              texture: TEX.glint, color: GOLD, size: new NumberSequence(0.35, 0), transparency: new NumberSequence(0.1, 1), lifetime: [0.6, 1.1], speed: [0.5, 2],
              spread: 180, accel: new Vector3(0, -3, 0), light: 0.8,
            }),
          );
      }
    this.place();
    this.folder.Parent = character;
  }

  /** @param jetting climbing this frame */
  step(dt: number, jetting: boolean, velocity: Vector3, _fuel?: number): void {
    // Open while climbing, and half open while falling fast, so she glides down rather than drops.
    const goal = jetting ? 1 : velocity.Y < -18 ? 0.7 : 0;
    const steps = math.max(1, math.ceil(dt * 120));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.openV += (130 * (goal - this.open) - 15 * this.openV) * h;
      this.open += this.openV * h;
    }
    const was = this.beat;
    if (jetting) this.beat = (this.beat + dt / (velocity.Y > 20 ? BEAT_FAST : BEAT_SLOW)) % 1;
    else this.beat = 0;
    const cam = Workspace.CurrentCamera;
    const near = cam !== undefined && cam.CFrame.Position.sub(this.mesh.Position).Magnitude < FAR;
    if (jetting && (!this.wasOn || this.beat < was)) {
      const side = sideOf(this.character);
      const j = side ? JETS[side] : JETS.mate;
      // The snap of them opening is the loud one; each beat after it is soft.
      play(this.wasOn ? 'wingBeat' : 'wingOpen', { at: this.feathers[0].part, side, vol: j.vol, range: j.range, tune: j.pitch });
      if (near) for (const d of this.dust) d.Emit(budget(this.wasOn ? 2 : 10, 1));
    }
    for (const d of this.dust) {
      d.Enabled = jetting && near;
      d.Rate = 9 * fxScale();
    }
    if (near || jetting !== this.wasOn) this.place();
    this.wasOn = jetting;
  }

  /** Fan the feathers from the shoulder: down the back when folded, out and up when open, the tips lagging the beat. */
  private place(): void {
    const spine = this.mesh.CFrame.ToObjectSpace(this.spine.TransformedWorldCFrame).mul(this.bind);
    const open = this.open;
    for (const f of this.feathers) {
      const swing = math.sin((this.beat - f.out * 0.12) * math.pi * 2) * 0.32 * math.max(0, open);
      const fan = math.rad(12 + f.out * 8) * (1 - open) + math.rad(35 + f.out * 85) * open + swing;
      const root = spine.mul(new CFrame(this.at.X * 0.5 * f.side, 0.55, this.at.Z));
      f.weld.C0 = root
        // Swept back a little, more when folded.
        .mul(CFrame.Angles(0, f.side * math.rad(-10 - 25 * (1 - open)), 0))
        .mul(CFrame.Angles(0, 0, f.side * fan))
        .mul(new CFrame(0, -f.long / 2, 0.04 * f.out));
    }
  }

  destroy(): void {
    this.folder.Destroy();
  }
}
