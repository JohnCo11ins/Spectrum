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
  /** A short streak sliding from `a` to `b` (travelling tracers), rather than a still line. */
  run?: { a: Vector3; dir: Vector3; dist: number; speed: number; len: number };
  comet: boolean;
  softHead: boolean;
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
  /** A travelling streak that tapers and fades toward its tail, like a blaster bolt. */
  comet?: boolean;
  /** With comet: the head is rounded off too, fading out over its last stretch (a soft glow). */
  softHead?: boolean;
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
  return { a0, a1, beam, t: 0, life: 1, width: 0.1, from: 0, thin: 0.7, comet: false, softHead: false };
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
  l.run = undefined;
  l.comet = look.comet === true;
  l.softHead = look.softHead === true;
  if (l.comet) beam.Width0 = look.width * 0.3;
  beam.Enabled = true;
  live.push(l);
}

/**
 * A short bright streak, `len` studs long, that races from `a` to `b` at `speed` studs a second
 * and fades as it arrives, like a real tracer round (plan 3.09) rather than a whole line blinking.
 */
export function travel(a: Vector3, b: Vector3, look: LineLook, speed: number, len: number): void {
  const d = b.sub(a);
  const dist = d.Magnitude;
  if (dist < 0.5) return;
  const dir = d.Unit;
  const tail = a;
  const head = a.add(dir.mul(math.min(len, dist)));
  line(tail, head, { ...look, life: math.max(dist / speed + 0.03, 0.04), thin: look.thin ?? 0 });
  live[live.size() - 1].run = { a, dir, dist, speed, len };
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
    if (l.run) {
      // Slide the streak along; it fades only over its last stretch.
      const r = l.run;
      const head = math.min(r.dist, l.t * r.speed + r.len);
      const tail = math.max(0, head - r.len);
      l.a0.WorldPosition = r.a.add(r.dir.mul(tail));
      l.a1.WorldPosition = r.a.add(r.dir.mul(head));
      const arrive = math.clamp((k - 0.7) / 0.3, 0, 1);
      const base = l.from + (1 - l.from) * arrive;
      l.beam.Transparency = l.comet
        ? new NumberSequence(
            l.softHead
              ? [new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.45, base), new NumberSequenceKeypoint(0.85, base), new NumberSequenceKeypoint(1, 0.4 + 0.6 * base)]
              : [new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.45, base), new NumberSequenceKeypoint(1, base)],
          )
        : new NumberSequence(base);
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
