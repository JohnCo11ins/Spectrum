import { Players, Workspace } from '@rbxts/services';
import { remote } from 'shared/net';
import { WEAPONS, type WeaponId } from 'shared/weapons';
import { moveStatus } from './controller';
import { bodyHit } from './weaponfx';
import { playerById } from 'shared/roster';
import { playerSettings } from './settings';
import type { CrossColor } from 'shared/settings';

/**
 * Combat feedback on screen: the crosshair, the hitmarker and floating damage numbers.
 *
 * The crosshair changes with the weapon. The Egg Launcher shows a ring around a dot (it lobs a
 * single shot); the Corn Popper shows four ticks set at its real spread, which open up while you
 * move and kick out a little with every shot. Hits flash an X over the crosshair: small and cream
 * for splash, larger and gold for a direct hit, red with a pop for a knockout. Damage pops up
 * where it landed, yolk-orange for eggs and butter-yellow for popcorn, bigger on direct hits.
 */

const INK = Color3.fromRGB(255, 250, 240);
const SHADOW = Color3.fromRGB(40, 30, 20);
const GOLD = Color3.fromRGB(255, 214, 70);
const KO_RED = Color3.fromRGB(255, 70, 50);
const EGG_ORANGE = Color3.fromRGB(255, 170, 40);
const POP_YELLOW = Color3.fromRGB(255, 232, 120);

const player = Players.LocalPlayer;

/** The crosshair colours a player can pick (UX audit C8). */
const CROSS_INK: Record<CrossColor, Color3> = {
  white: INK,
  yellow: Color3.fromRGB(255, 230, 60),
  green: Color3.fromRGB(90, 255, 110),
  pink: Color3.fromRGB(255, 110, 220),
  cyan: Color3.fromRGB(80, 235, 255),
};

function frame(parent: Instance, props: Partial<WritableInstanceProperties<Frame>>): Frame {
  const f = new Instance('Frame');
  f.BorderSizePixel = 0;
  f.BackgroundColor3 = INK;
  for (const [k, v] of pairs(props)) (f as unknown as Record<string, unknown>)[k as string] = v;
  f.Parent = parent;
  return f;
}

function stroke(parent: Instance, thickness = 1.5): UIStroke {
  const s = new Instance('UIStroke');
  s.Color = SHADOW;
  s.Thickness = thickness;
  s.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
  s.Parent = parent;
  return s;
}

function round(parent: Instance, r: number): void {
  const c = new Instance('UICorner');
  c.CornerRadius = new UDim(r, 0);
  c.Parent = parent;
}

interface FloatNumber {
  text: TextLabel;
  t: number;
  life: number;
  rise: number;
  drift: number;
  base: Vector3;
  scale: number;
  /** Whose hit it was on, and the running total, so quick hits on one animal add up (UX audit M25). */
  victim: number;
  total: number;
}

export class CombatFeedback {
  private readonly root: Frame;
  private readonly dot: Frame;
  private readonly ring: Frame;
  private readonly ticks: Frame[] = [];
  private readonly marks: Frame[] = [];
  private readonly markHolder: Frame;
  private mark = 0;
  private markScale = 1;
  private markColor = INK;
  private kick = 0;
  private readonly numbers: FloatNumber[] = [];
  private readonly pool: FloatNumber[] = [];
  private readonly layer: ScreenGui;
  /** A small jet fuel gauge beside the crosshair (launch phase 3, item 90). */
  private readonly fuel: Frame;
  private readonly fuelFill: Frame;
  private fuelShow = 0;
  private readonly size: UIScale;
  /** A ring that bursts out on a direct hit, so it reads apart from splash (UX audit M9). */
  private readonly burst: Frame;
  private burstT = 1;

  constructor(private readonly gui: ScreenGui) {
    // The crosshair and the numbers go in a layer covering the whole view, edge to edge: its
    // middle is the camera's own centre, where shots go, and projected points line up. (In the
    // HUD, which keeps clear of the top bar and any notch, the middle sat below and beside it.)
    const layer = new Instance('ScreenGui');
    layer.Name = 'CluckstormDamage';
    layer.IgnoreGuiInset = true;
    layer.ScreenInsets = Enum.ScreenInsets.None;
    layer.ResetOnSpawn = false;
    layer.DisplayOrder = 2;
    layer.Parent = gui.Parent;
    this.layer = layer;
    const root = frame(layer, {
      AnchorPoint: new Vector2(0.5, 0.5),
      Position: new UDim2(0.5, 0, 0.5, 0),
      Size: new UDim2(0, 0, 0, 0),
      BackgroundTransparency: 1,
    });
    this.root = root;
    this.size = new Instance('UIScale');
    this.size.Parent = root;
    this.burst = frame(root, { AnchorPoint: new Vector2(0.5, 0.5), Size: UDim2.fromOffset(20, 20), BackgroundTransparency: 1, Visible: false });
    round(this.burst, 0.5);
    const bs = new Instance('UIStroke');
    bs.Color = GOLD;
    bs.Thickness = 2.5;
    bs.Parent = this.burst;
    // Jet fuel: a short upright bar right of the crosshair, there only while it isn't full.
    this.fuel = frame(root, {
      AnchorPoint: new Vector2(0, 0.5),
      Position: UDim2.fromOffset(34, 0),
      Size: UDim2.fromOffset(5, 34),
      BackgroundColor3: Color3.fromRGB(40, 30, 24),
      BackgroundTransparency: 0.5,
    });
    round(this.fuel, 0.5);
    this.fuelFill = frame(this.fuel, { AnchorPoint: new Vector2(0, 1), Position: UDim2.fromScale(0, 1), Size: UDim2.fromScale(1, 1), BackgroundColor3: Color3.fromRGB(255, 196, 64) });
    round(this.fuelFill, 0.5);
    // Centre dot.
    this.dot = frame(root, { AnchorPoint: new Vector2(0.5, 0.5), Size: new UDim2(0, 5, 0, 5) });
    round(this.dot, 0.5);
    stroke(this.dot);
    // The egg ring: a thin open circle.
    this.ring = frame(root, {
      AnchorPoint: new Vector2(0.5, 0.5),
      Size: new UDim2(0, 30, 0, 30),
      BackgroundTransparency: 1,
    });
    round(this.ring, 0.5);
    const rs = new Instance('UIStroke');
    rs.Color = INK;
    rs.Thickness = 2;
    rs.Transparency = 0.15;
    rs.Parent = this.ring;
    // The popper ticks: up, right, down, left.
    for (let i = 0; i < 4; i++) {
      const vertical = i % 2 === 0;
      const t = frame(root, {
        AnchorPoint: new Vector2(0.5, 0.5),
        Size: vertical ? new UDim2(0, 3, 0, 9) : new UDim2(0, 9, 0, 3),
      });
      stroke(t, 1);
      this.ticks.push(t);
    }
    // Hitmarker: four short bars pointing in at 45 degrees.
    this.markHolder = frame(root, {
      AnchorPoint: new Vector2(0.5, 0.5),
      Size: new UDim2(0, 0, 0, 0),
      BackgroundTransparency: 1,
      Rotation: 45,
    });
    for (let i = 0; i < 4; i++) {
      const vertical = i % 2 === 0;
      const m = frame(this.markHolder, {
        AnchorPoint: new Vector2(0.5, 0.5),
        Size: vertical ? new UDim2(0, 3, 0, 10) : new UDim2(0, 10, 0, 3),
        Visible: false,
      });
      stroke(m, 1);
      this.marks.push(m);
    }

    remote('Hit').OnClientEvent.Connect(
      (attacker: unknown, victim: unknown, damage: unknown, kind: unknown, ko: unknown, at: unknown, dtype: unknown) => {
        if (attacker !== player.UserId || victim === player.UserId || !typeIs(damage, 'number')) return;
        if (kind === 'heal') {
          if (typeIs(at, 'Vector3') && damage > 0) this.float(at, damage, false, false, false, -1, true);
          return;
        }
        const direct = kind === 'direct';
        this.hit(direct, ko === true);
        if (typeIs(at, 'Vector3') && damage > 0) this.float(at, damage, direct, ko === true, dtype === 'explosive', typeIs(victim, 'number') ? victim : -1);
        // Every direct hit shows on the body: feathers or hair, and popcorn for bullets (plan 2.05).
        if (typeIs(at, 'Vector3') && direct)
          bodyHit(at, typeIs(victim, 'number') ? playerById(victim)?.Character?.GetAttribute('Animal') : undefined, dtype === 'bullet');
      },
    );
  }

  /** Flash the hitmarker. */
  private hit(direct: boolean, ko: boolean): void {
    this.mark = ko ? 0.45 : 0.22;
    this.markScale = ko ? 1.7 : direct ? 1.25 : 0.85;
    this.markColor = ko ? KO_RED : direct ? GOLD : INK;
    if (direct && !ko) this.burstT = 0;
  }

  /** A damage number popping up where the hit landed. */
  private float(at: Vector3, damage: number, direct: boolean, ko: boolean, egg: boolean, victim: number, heal = false): void {
    // Settings can turn them off (launch phase 4, item 75); the hitmarker and its sound stay.
    if (!playerSettings().damageNumbers) return;
    // Another hit on the same animal while its number is still fresh: add to it (UX audit M25).
    const fresh = !heal && victim >= 0 ? this.numbers.find((x) => x.victim === victim && x.t < 0.45) : undefined;
    if (fresh) {
      fresh.total += damage;
      fresh.text.Text = ko ? `${fresh.total}  KO!` : `${fresh.total}`;
      if (ko) fresh.text.TextColor3 = KO_RED;
      fresh.t = 0;
      fresh.life = ko ? 1.3 : 0.9;
      fresh.scale = math.min(1.5, fresh.scale + 0.08);
      return;
    }
    let n = this.pool.pop();
    if (!n) {
      // Drawn on the screen layer at the hit's projected spot, so it stays crisp at any range.
      const text = new Instance('TextLabel');
      text.AnchorPoint = new Vector2(0.5, 0.5);
      text.BackgroundTransparency = 1;
      text.Font = Enum.Font.FredokaOne;
      text.TextScaled = true;
      text.TextStrokeColor3 = SHADOW;
      text.TextStrokeTransparency = 0;
      text.ZIndex = 5;
      text.Parent = this.layer;
      n = { text, t: 0, life: 0.9, rise: 0, drift: 0, base: at, scale: 1, victim: -1, total: 0 };
    }
    n.victim = heal ? -1 : victim;
    n.total = damage;
    n.text.Text = heal ? `+${damage}` : ko ? `${damage}  KO!` : `${damage}`;
    n.text.TextColor3 = heal ? Color3.fromRGB(120, 230, 110) : ko ? KO_RED : egg ? EGG_ORANGE : POP_YELLOW;
    n.scale = ko ? 1.3 : direct ? 1.1 : 0.8;
    n.t = 0;
    n.life = ko ? 1.3 : 0.9;
    n.rise = 3 + math.random() * 1.5;
    n.drift = (math.random() - 0.5) * 2.5;
    n.base = at.add(new Vector3(0, 2, 0));
    n.text.Visible = false;
    this.numbers.push(n);
  }

  /** The Corn Popper kicks its ticks out a little each shot. */
  fired(id: WeaponId): void {
    if (WEAPONS[id].auto) this.kick = math.min(1, this.kick + 0.25);
    else this.kick = 1;
  }

  step(dt: number, weapon: WeaponId, visible: boolean): void {
    this.root.Visible = visible;
    const fuel = math.clamp(moveStatus.energy / math.max(1, moveStatus.maxEnergy), 0, 1);
    // Only when it matters (UI audit D10): the bar in the corner shows fuel the rest of the time.
    const wantFuel = fuel < 0.35 || moveStatus.overheated ? 1 : 0;
    this.fuelShow += (wantFuel - this.fuelShow) * math.min(1, dt * (wantFuel > 0 ? 12 : 3));
    this.fuel.Visible = this.fuelShow > 0.02;
    this.fuel.BackgroundTransparency = 1 - 0.5 * this.fuelShow;
    this.fuelFill.BackgroundTransparency = 1 - this.fuelShow;
    this.fuelFill.Size = UDim2.fromScale(1, fuel);
    // Red and pulsing while overheated, like the bar in the corner.
    this.fuelFill.BackgroundColor3 = moveStatus.overheated
      ? Color3.fromRGB(230, 70, 50).Lerp(Color3.fromRGB(255, 150, 120), (math.sin(os.clock() * 10) + 1) / 2)
      : fuel < 0.25
        ? Color3.fromRGB(240, 120, 50)
        : Color3.fromRGB(255, 196, 64);
    this.layer.Enabled = this.gui.Enabled;
    // The player's crosshair: colour, shape and size (UX audit C8).
    const s = playerSettings();
    const ink = CROSS_INK[s.crossColor];
    this.size.Scale = s.crossSize;
    this.burstT = math.min(1, this.burstT + dt * 3.5);
    this.burst.Visible = this.burstT < 1;
    if (this.burst.Visible) {
      const r = 18 + this.burstT * 34;
      this.burst.Size = UDim2.fromOffset(r, r);
      (this.burst.FindFirstChildOfClass('UIStroke') as UIStroke).Transparency = this.burstT;
    }
    const def = WEAPONS[weapon];
    // Lobbed and exploding shots get the ring; everything else the spread ticks.
    const egg = def.mode === 'projectile' && def.splashRadius > 0;
    // Pixels per degree at the current field of view, so the ticks sit at the real spread.
    const cam = Workspace.CurrentCamera;
    const pxPerDeg = cam ? cam.ViewportSize.Y / cam.FieldOfView : 10;
    const move = math.clamp((moveStatus.speed - 4) / 40, 0, 1);
    this.kick = math.max(0, this.kick - dt * (egg ? 4 : 5));
    this.ring.Visible = egg && s.crossShape === 'standard';
    (this.ring.FindFirstChildOfClass('UIStroke') as UIStroke).Color = ink;
    const ringSize = 26 + this.kick * 10 + move * 6;
    this.ring.Size = new UDim2(0, ringSize, 0, ringSize);
    // The Corn Popper keeps the gap it was tuned with; wider weapons show their real cone.
    const spread = weapon === 'CornPopper' ? def.spread : def.spread / 2;
    const gap = spread * pxPerDeg + 4 + move * 10 + this.kick * 10;
    const offsets = [new Vector2(0, -gap), new Vector2(gap, 0), new Vector2(0, gap), new Vector2(-gap, 0)];
    // Plus: the ticks close in round the dot, fixed. Dot: the dot alone.
    const plus = s.crossShape === 'plus';
    this.ticks.forEach((t, i) => {
      t.Visible = plus || (!egg && s.crossShape === 'standard');
      const o = plus ? offsets[i].Unit.mul(7) : offsets[i];
      t.Position = UDim2.fromOffset(o.X, o.Y);
      t.BackgroundColor3 = ink;
    });

    // Hitmarker: grows out a touch and fades.
    this.mark = math.max(0, this.mark - dt);
    const on = this.mark > 0;
    const f = on ? this.mark / 0.22 : 0;
    const d = (8 + (1 - math.min(f, 1)) * 5) * this.markScale;
    const mo = [new Vector2(0, -d), new Vector2(d, 0), new Vector2(0, d), new Vector2(-d, 0)];
    this.marks.forEach((m, i) => {
      m.Visible = on;
      m.Position = UDim2.fromOffset(mo[i].X, mo[i].Y);
      m.BackgroundColor3 = this.markColor;
      m.BackgroundTransparency = on ? math.clamp(1 - f * 1.4, 0, 1) : 1;
      const vertical = i % 2 === 0;
      const long = math.floor(10 * this.markScale);
      m.Size = vertical ? new UDim2(0, 3, 0, long) : new UDim2(0, long, 0, 3);
    });
    this.dot.BackgroundColor3 = on ? this.markColor : ink;

    // Damage numbers: pop in large, settle, rise and fade.
    for (let i = this.numbers.size() - 1; i >= 0; i--) {
      const n = this.numbers[i];
      n.t += dt;
      const k = n.t / n.life;
      if (k >= 1 || !cam) {
        n.text.Visible = false;
        this.numbers.remove(i);
        this.pool.push(n);
        continue;
      }
      const pop = k < 0.12 ? 1 + (1 - k / 0.12) * 0.4 : 1;
      const world = n.base
        .add(new Vector3(0, n.rise * (1 - (1 - k) * (1 - k)), 0))
        .add(cam.CFrame.RightVector.mul(n.drift * k));
      const [p, onScreen] = cam.WorldToViewportPoint(world);
      n.text.Visible = onScreen;
      // A little smaller with distance, never too small to read.
      const far = math.clamp(1.4 - p.Z / 120, 0.6, 1.2);
      const size = n.scale * pop * far;
      n.text.Size = UDim2.fromOffset(84 * size, 34 * size);
      n.text.Position = UDim2.fromOffset(p.X, p.Y);
      n.text.TextTransparency = k > 0.6 ? (k - 0.6) / 0.4 : 0;
      n.text.TextStrokeTransparency = n.text.TextTransparency;
    }
  }
}
