import { RunService, Workspace } from '@rbxts/services';
import { track } from './fxstats';

/**
 * Straight glowing lines for tracers, rails and bolts (weapon effects plan 1.03). Each is a Beam
 * between two attachments on the terrain, kept on a shelf and handed out again, rather than a
 * new glowing block built, tweened and thrown away for every shot. A beam is a flat ribbon that
 * always faces the camera, so it never catches the light as a hard white slab the way a thin
 * Neon block does.
 */

interface Line {
  a0: Attachment;
  a1: Attachment;
  beam: Beam;
  t: number;
  life: number;
  width: number;
  /** Transparency at the start of its life. */
  from: number;
  /** How much thinner it gets as it fades, 0 to 1. */
  thin: number;
}

export interface LineLook {
  width: number;
  color: Color3;
  /** Seconds to fade out. */
  life: number;
  transparency?: number;
  /** LightEmission: 1 glows, 0 is flat colour (water, smoke). */
  glow?: number;
  /** Above 1 it blooms like Neon. */
  brightness?: number;
  thin?: number;
}

const spare: Line[] = [];
const live: Line[] = [];
/** The most lines at once; past it the oldest is taken over. */
const MAX = 260;

function make(): Line {
  const a0 = new Instance('Attachment');
  a0.Name = 'LineA';
  a0.Parent = Workspace.Terrain;
  const a1 = new Instance('Attachment');
  a1.Name = 'LineB';
  a1.Parent = Workspace.Terrain;
  const beam = new Instance('Beam');
  beam.Attachment0 = a0;
  beam.Attachment1 = a1;
  beam.FaceCamera = true;
  beam.Segments = 1;
  beam.LightInfluence = 0;
  beam.Enabled = false;
  beam.Parent = a0;
  return { a0, a1, beam, t: 0, life: 1, width: 0.1, from: 0, thin: 0.7 };
}

/** A line from `a` to `b` that fades out (and thins) over `look.life` seconds. */
export function line(a: Vector3, b: Vector3, look: LineLook): void {
  let l = spare.pop();
  if (!l) l = live.size() >= MAX ? live.shift() : undefined;
  if (!l) l = make();
  l.a0.WorldPosition = a;
  l.a1.WorldPosition = b;
  const beam = l.beam;
  beam.Color = new ColorSequence(look.color);
  beam.LightEmission = look.glow ?? 1;
  beam.Brightness = look.brightness ?? 1;
  beam.Width0 = look.width;
  beam.Width1 = look.width;
  l.from = look.transparency ?? 0;
  beam.Transparency = new NumberSequence(l.from);
  l.t = 0;
  l.life = math.max(look.life, 0.02);
  l.width = look.width;
  l.thin = look.thin ?? 0.7;
  beam.Enabled = true;
  live.push(l);
}

RunService.RenderStepped.Connect((dt) => {
  for (let i = live.size() - 1; i >= 0; i--) {
    const l = live[i];
    l.t += dt;
    const k = l.t / l.life;
    if (k >= 1) {
      l.beam.Enabled = false;
      live.remove(i);
      spare.push(l);
      continue;
    }
    const e = 1 - (1 - k) * (1 - k); // eases out, like the old Quad Out tween
    l.beam.Transparency = new NumberSequence(l.from + (1 - l.from) * e);
    const w = l.width * (1 - l.thin * e);
    l.beam.Width0 = w;
    l.beam.Width1 = w;
  }
});

track('lines', () => live.size());
