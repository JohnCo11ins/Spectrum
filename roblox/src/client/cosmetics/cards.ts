/**
 * Player cards (plan 11.12): a painted banner behind a player's name on the scoreboard, the
 * kill feed and the locker. Each is a gradient with a few simple shapes drawn on it.
 */

const rgb = (r: number, g: number, b: number) => Color3.fromRGB(r, g, b);

interface Card {
  colors: Color3[];
  /** Gradient angle. */
  angle?: number;
  draw?: (f: Frame) => void;
}

function shape(f: Frame, x: number, y: number, w: number, h: number, color: Color3, round = 0, alpha = 0, rot = 0): Frame {
  const s = new Instance('Frame');
  s.BorderSizePixel = 0;
  s.BackgroundColor3 = color;
  s.BackgroundTransparency = alpha;
  s.AnchorPoint = new Vector2(0.5, 0.5);
  s.Position = UDim2.fromScale(x, y);
  s.Size = UDim2.fromScale(w, h);
  s.Rotation = rot;
  s.ZIndex = f.ZIndex;
  if (round > 0) {
    const c = new Instance('UICorner');
    c.CornerRadius = new UDim(round, 0);
    c.Parent = s;
  }
  s.Parent = f;
  return s;
}

/** A small shape kept square (sized off the card's height). */
function dot(f: Frame, x: number, y: number, h: number, color: Color3, alpha = 0, round = 0.5, rot = 0): Frame {
  const s = shape(f, x, y, h, h, color, round, alpha, rot);
  s.SizeConstraint = Enum.SizeConstraint.RelativeYY;
  return s;
}

const CARDS: Record<string, Card> = {
  card_barn: {
    colors: [rgb(176, 58, 44), rgb(120, 34, 26)],
    draw: (f) => {
      // Barn boards with a gold trim top and bottom (the old white cross braces read as a big X).
      for (let i = 0; i < 6; i++) shape(f, (i + 0.5) / 6, 0.5, 0.004, 1, rgb(90, 24, 18), 0, 0.55);
      shape(f, 0.5, 0.06, 1, 0.06, rgb(255, 206, 96), 0, 0.25);
      shape(f, 0.5, 0.94, 1, 0.06, rgb(255, 206, 96), 0, 0.25);
    },
  },
  card_meadow: {
    colors: [rgb(140, 200, 240), rgb(120, 190, 90)],
    angle: 90,
    draw: (f) => {
      shape(f, 0.5, 0.92, 1, 0.3, rgb(96, 168, 70));
      for (let i = 0; i < 9; i++) dot(f, 0.06 + i * 0.11, 0.78 + (i % 2) * 0.08, 0.12, i % 3 === 0 ? rgb(255, 240, 120) : rgb(255, 255, 255));
    },
  },
  card_hay: {
    colors: [rgb(250, 214, 110), rgb(214, 160, 60)],
    angle: 90,
    draw: (f) => {
      for (let i = 0; i < 14; i++) shape(f, (i + 0.5) / 14, 0.5, 0.006, 1.3, rgb(190, 138, 48), 0, 0.3, (i % 2 === 0 ? 1 : -1) * 18);
    },
  },
  card_pond: {
    colors: [rgb(90, 170, 220), rgb(50, 120, 180)],
    angle: 90,
    draw: (f) => {
      for (let i = 0; i < 4; i++) shape(f, 0.2 + i * 0.22, 0.4 + (i % 2) * 0.25, 0.16, 0.12, rgb(255, 255, 255), 1, 0.65);
      dot(f, 0.85, 0.35, 0.3, rgb(255, 220, 60));
      dot(f, 0.9, 0.3, 0.12, rgb(255, 150, 40));
    },
  },
  card_sunrise: {
    colors: [rgb(255, 120, 90), rgb(255, 200, 110)],
    angle: 90,
    draw: (f) => {
      dot(f, 0.5, 1, 0.9, rgb(255, 236, 140));
      for (let i = 0; i < 7; i++) shape(f, 0.5, 1, 0.012, 2.2, rgb(255, 245, 200), 0, 0.5, -60 + i * 20);
    },
  },
  card_corn: {
    colors: [rgb(120, 180, 70), rgb(70, 130, 50)],
    draw: (f) => {
      for (let i = 0; i < 8; i++) {
        shape(f, (i + 0.5) / 8, 0.6, 0.012, 0.9, rgb(60, 110, 40));
        shape(f, (i + 0.5) / 8, 0.4, 0.035, 0.4, rgb(255, 214, 80), 1);
      }
    },
  },
  card_pumpkin: {
    colors: [rgb(110, 60, 120), rgb(60, 30, 70)],
    draw: (f) => {
      for (let i = 0; i < 4; i++) {
        dot(f, 0.15 + i * 0.24, 0.72, 0.42, rgb(240, 130, 30));
        shape(f, 0.15 + i * 0.24, 0.45, 0.01, 0.16, rgb(80, 120, 40));
      }
    },
  },
  card_night: {
    colors: [rgb(30, 30, 80), rgb(70, 50, 130)],
    draw: (f) => {
      for (let i = 0; i < 18; i++) dot(f, ((i * 37) % 100) / 100, ((i * 53) % 90) / 100 + 0.05, 0.05 + (i % 3) * 0.03, rgb(255, 250, 220), 0.1);
      dot(f, 0.86, 0.3, 0.42, rgb(255, 246, 210));
      dot(f, 0.89, 0.24, 0.38, rgb(36, 32, 90));
    },
  },
  card_storm: {
    colors: [rgb(70, 76, 96), rgb(40, 44, 60)],
    draw: (f) => {
      for (let i = 0; i < 5; i++) shape(f, 0.12 + i * 0.2, 0.18, 0.2, 0.3, rgb(110, 116, 136), 1, 0.2);
      shape(f, 0.7, 0.45, 0.012, 0.5, rgb(255, 240, 140), 0, 0, 20);
      shape(f, 0.72, 0.75, 0.012, 0.4, rgb(255, 240, 140), 0, 0, -25);
    },
  },
  card_golden: {
    colors: [rgb(255, 214, 90), rgb(214, 150, 30)],
    angle: 30,
    draw: (f) => {
      for (let i = 0; i < 8; i++) shape(f, 0.3, 0.5, 0.02, 2.6, rgb(255, 250, 210), 0, 0.55, i * 22.5);
      shape(f, 0.3, 0.5, 0.1, 0.62, rgb(255, 250, 236), 1);
    },
  },
  card_rainbow: {
    colors: [rgb(232, 70, 70), rgb(245, 160, 40), rgb(240, 220, 60), rgb(80, 190, 90), rgb(60, 140, 230), rgb(150, 90, 220)],
    draw: (f) => {
      for (let i = 0; i < 6; i++) dot(f, 0.1 + i * 0.16, 0.25 + (i % 2) * 0.5, 0.14, rgb(255, 255, 255), 0.3);
    },
  },
};

/**
 * Paint a card into a frame (filling it). Shapes inherit the frame's ZIndex, so build the card
 * first and put text above it.
 */
export function paintCard(f: Frame, id: string | undefined): void {
  const card = CARDS[id ?? 'card_barn'] ?? CARDS.card_barn;
  f.BackgroundColor3 = new Color3(1, 1, 1);
  f.BackgroundTransparency = 0;
  f.ClipsDescendants = true;
  const g = new Instance('UIGradient');
  const n = card.colors.size();
  g.Color = new ColorSequence(card.colors.map((c, i) => new ColorSequenceKeypoint(n === 1 ? i : i / (n - 1), c)));
  g.Rotation = card.angle ?? 0;
  g.Parent = f;
  card.draw?.(f);
}

/** A new card frame inside a parent. */
export function cardFrame(parent: Instance, id: string | undefined, props: Partial<WritableInstanceProperties<Frame>>): Frame {
  const f = new Instance('Frame');
  f.BorderSizePixel = 0;
  for (const [k, v] of pairs(props as object)) (f as unknown as Record<string, unknown>)[k as string] = v;
  paintCard(f, id);
  f.Parent = parent;
  return f;
}
