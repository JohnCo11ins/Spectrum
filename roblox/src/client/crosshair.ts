import type { CrossColor, PlayerSettings } from 'shared/settings';

/**
 * The crosshair's own drawing: the dot, the four spread ticks and the lobbers' ring. In a file of its
 * own so the match (feedback.ts) and the preview in Settings (ui/crosspreview.ts) draw the very same one.
 */
export const CROSS_LIGHT = Color3.fromRGB(255, 250, 240);
const SHADOW = Color3.fromRGB(40, 30, 20);

/** The crosshair colours a player can pick (UX audit C8). */
export const CROSS_INK: Record<CrossColor, Color3> = {
  white: CROSS_LIGHT,
  yellow: Color3.fromRGB(255, 230, 60),
  green: Color3.fromRGB(90, 255, 110),
  pink: Color3.fromRGB(255, 110, 220),
  cyan: Color3.fromRGB(80, 235, 255),
};

export interface CrossState {
  /** Pixels from the middle to each tick, before the player's own extra gap. */
  gap: number;
  /** A lobbed or exploding weapon: the ring in place of the ticks. */
  ring: boolean;
  ringSize: number;
  /** 0 solid, more while a weapon can't fire yet. */
  dim: number;
  /** A hit's colour on the dot, for a moment. */
  hit?: Color3;
}

function frame(parent: Instance, w: number, h: number): Frame {
  const f = new Instance('Frame');
  f.BorderSizePixel = 0;
  f.AnchorPoint = new Vector2(0.5, 0.5);
  f.Size = UDim2.fromOffset(w, h);
  f.Parent = parent;
  return f;
}

function edge(parent: Instance): UIStroke {
  const s = new Instance('UIStroke');
  s.Color = SHADOW;
  s.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
  s.Parent = parent;
  return s;
}

function round(parent: Instance): void {
  const c = new Instance('UICorner');
  c.CornerRadius = new UDim(0.5, 0);
  c.Parent = parent;
}

const WAYS = [new Vector2(0, -1), new Vector2(1, 0), new Vector2(0, 1), new Vector2(-1, 0)];

export class Crosshair {
  private readonly dot: Frame;
  private readonly dotEdge: UIStroke;
  private readonly ring: Frame;
  private readonly ringEdge: UIStroke;
  private readonly ticks: { f: Frame; edge: UIStroke }[] = [];

  /** `root` is a point: everything is drawn round it. */
  constructor(root: Frame) {
    this.dot = frame(root, 5, 5);
    round(this.dot);
    this.dotEdge = edge(this.dot);
    this.ring = frame(root, 30, 30);
    this.ring.BackgroundTransparency = 1;
    round(this.ring);
    this.ringEdge = edge(this.ring);
    for (const _ of WAYS) {
      const f = frame(root, 3, 9);
      this.ticks.push({ f, edge: edge(f) });
    }
  }

  draw(s: PlayerSettings, at: CrossState): void {
    const ink = CROSS_INK[s.crossColor];
    const thin = s.crossThick;
    const clear = (dim: number) => 1 - (1 - dim) * s.crossOpacity;
    const faint = clear(at.dim);
    this.ring.Visible = at.ring && s.crossShape === 'standard';
    this.ringEdge.Color = ink;
    this.ringEdge.Thickness = (2 * thin) / 3;
    this.ringEdge.Transparency = clear(math.max(0.15, at.dim));
    const size = at.ringSize + s.crossGap * 2;
    this.ring.Size = UDim2.fromOffset(size, size);
    // Plus: the ticks close in round the dot, fixed. Dot: the dot alone.
    const plus = s.crossShape === 'plus';
    // Closer in than the game draws it, the ticks still stop short of the dot.
    const out = math.max(s.crossGap < 0 ? 5.5 : 0, (plus ? 7 : at.gap) + s.crossGap);
    this.ticks.forEach((t, i) => {
      t.f.Visible = plus || (!at.ring && s.crossShape === 'standard');
      t.f.Size = i % 2 === 0 ? UDim2.fromOffset(thin, 9) : UDim2.fromOffset(9, thin);
      t.f.Position = UDim2.fromOffset(WAYS[i].X * out, WAYS[i].Y * out);
      t.f.BackgroundColor3 = ink;
      t.f.BackgroundTransparency = faint;
      t.edge.Enabled = s.crossOutline > 0;
      t.edge.Thickness = s.crossOutline;
      t.edge.Transparency = faint;
    });
    // "Dot only" with no dot would be no crosshair at all.
    this.dot.Visible = s.crossDot || s.crossShape === 'dot' || at.hit !== undefined;
    this.dot.Size = UDim2.fromOffset(thin + 2, thin + 2);
    this.dot.BackgroundColor3 = at.hit ?? ink;
    this.dot.BackgroundTransparency = at.hit ? 0 : faint;
    this.dotEdge.Enabled = s.crossOutline > 0;
    this.dotEdge.Thickness = s.crossOutline * 1.5;
    this.dotEdge.Transparency = at.hit ? 0 : faint;
  }
}
