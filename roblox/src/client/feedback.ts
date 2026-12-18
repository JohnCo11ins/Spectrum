import { Players, Workspace } from '@rbxts/services';
import { remote } from 'shared/net';
import { WEAPONS, type DamageType, type WeaponId } from 'shared/weapons';
import { SWAP_SECONDS, weaponStatus } from './weapons';
import { moveStatus } from './controller';
import { bodyHit } from './weaponfx';
import { playerById } from 'shared/roster';
import { playerSettings } from './settings';
import type { CrossColor } from 'shared/settings';
import { NEARLY_OUT } from 'shared/hits';
import { DAMAGE_INK, SILVER } from './damagelook';
import { reloadCue } from 'shared/arsenal';
import { inputKind, keyLabel } from './binds';

/**
 * Combat feedback on screen: the crosshair, the hitmarker and floating damage numbers.
 *
 * The crosshair changes with the weapon. The Egg Launcher shows a ring around a dot (it lobs a
 * single shot); the Corn Popper shows four ticks set at its real spread, which open up while you
 * move and kick out a little with every shot. Hits flash an X over the crosshair (AAA audit, phase
 * 2): faint the moment this screen sees one, then solid when the server agrees. Small for splash,
 * larger for a direct hit, gold with a ring for the head, thick and warm when they're nearly out, red
 * with a pop for a knockout, silver for an assist, and grey with a little shield when nothing gets
 * through. Damage pops up where it landed: cream for pellets, orange and tilted for blasts, aqua for
 * energy, gold with a "!" for the head.
 */

const INK = Color3.fromRGB(255, 250, 240);
const SHADOW = Color3.fromRGB(40, 30, 20);
const GOLD = Color3.fromRGB(255, 214, 70);
/** Bright enough to read over brown earth and blue sky. */
const LOW_INK = Color3.fromRGB(255, 222, 110);
const KO_RED = Color3.fromRGB(255, 70, 50);
/** Nearly knocked out: hits turn warm. */
const WARM = Color3.fromRGB(255, 140, 60);
const SHIELD_GREY = Color3.fromRGB(170, 172, 178);
/** In the one-total mode, a number waits this long for another hit. */
const TOTAL_SECONDS = 1;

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
  /** It ended in a knockout: the next hit on them starts afresh. */
  done: boolean;
}

/** The fuel arc: how many pieces, how far round (degrees) and how far out. */
const FUEL_SEGMENTS = 14;
const FUEL_SPAN = 84;
const FUEL_RADIUS = 46;
/** The reload ring (AAA audit 4.2): thin pieces all the way round, just outside the crosshair. */
const RELOAD_SEGMENTS = 28;
const RELOAD_RADIUS = 33;
const EMPTY_FUEL = Color3.fromRGB(40, 30, 24);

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
  private markThick = 3;
  /** Seconds left on the faint marker: this screen saw a hit the server hasn't confirmed. */
  private seenT = 0;
  private readonly shield: Frame;
  private shieldT = 0;
  private kick = 0;
  private readonly numbers: FloatNumber[] = [];
  private readonly pool: FloatNumber[] = [];
  private readonly layer: ScreenGui;
  /** Jet fuel as a thin arc round the right of the crosshair (launch item 90, AAA audit 3.9), bottom to top. */
  private readonly fuel: Frame;
  private readonly fuelSegs: Frame[] = [];
  private fuelShow = 0;
  private readonly reload: Frame;
  private readonly reloadSegs: Frame[] = [];
  /** "RELOAD" just under the crosshair when the magazine runs low (AAA audit 6.12). */
  private readonly cue: TextLabel;
  private readonly size: UIScale;
  /** A ring that bursts out on a hit to the head (AAA audit 2.2). */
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
    this.fuel = frame(root, { Size: UDim2.fromOffset(0, 0), BackgroundTransparency: 1 });
    for (let i = 0; i < FUEL_SEGMENTS; i++) {
      const a = math.rad(FUEL_SPAN / 2 - (FUEL_SPAN * (i + 0.5)) / FUEL_SEGMENTS);
      const seg = frame(this.fuel, {
        AnchorPoint: new Vector2(0.5, 0.5),
        Position: UDim2.fromOffset(math.cos(a) * FUEL_RADIUS, math.sin(a) * FUEL_RADIUS),
        Size: UDim2.fromOffset(3, 7),
        Rotation: math.deg(a),
      });
      round(seg, 0.5);
      this.fuelSegs.push(seg);
    }
    this.reload = frame(root, { Size: UDim2.fromOffset(0, 0), BackgroundTransparency: 1, Visible: false });
    for (let i = 0; i < RELOAD_SEGMENTS; i++) {
      const a = math.rad(-90 + (360 * (i + 0.5)) / RELOAD_SEGMENTS);
      const seg = frame(this.reload, {
        AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(math.cos(a) * RELOAD_RADIUS, math.sin(a) * RELOAD_RADIUS),
        Size: UDim2.fromOffset(2, 8), Rotation: math.deg(a),
      });
      this.reloadSegs.push(seg);
    }
    this.cue = new Instance('TextLabel');
    this.cue.Name = 'ReloadCue';
    this.cue.AnchorPoint = new Vector2(0.5, 0);
    this.cue.Position = UDim2.fromOffset(0, 50);
    this.cue.Size = UDim2.fromOffset(0, 26);
    this.cue.AutomaticSize = Enum.AutomaticSize.X;
    this.cue.BorderSizePixel = 0;
    this.cue.Font = Enum.Font.FredokaOne;
    this.cue.TextSize = 18;
    this.cue.TextStrokeColor3 = SHADOW;
    this.cue.Visible = false;
    const room = new Instance('UIPadding');
    room.PaddingLeft = room.PaddingRight = new UDim(0, 12);
    room.Parent = this.cue;
    round(this.cue, 0.5);
    this.cue.Parent = root;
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

    // A little shield under the crosshair: a square top and a pointed foot, dark behind light.
    this.shield = frame(root, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(0, 34), Size: UDim2.fromOffset(20, 24), BackgroundTransparency: 1, Visible: false });
    for (const [color, w] of [[SHADOW, 20], [SHIELD_GREY, 14]] as const) {
      const top = frame(this.shield, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(10, 8), Size: UDim2.fromOffset(w, w * 0.6), BackgroundColor3: color, ZIndex: w === 20 ? 2 : 4 });
      round(top, 0.15);
      frame(this.shield, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(10, 13), Size: UDim2.fromOffset(w * 0.7, w * 0.7), Rotation: 45, BackgroundColor3: color, ZIndex: w === 20 ? 2 : 4 });
    }

    weaponStatus.onSeen = () => (this.seenT = 0.3);
    remote('Announce').OnClientEvent.Connect((kind: unknown, ...args: unknown[]) => {
      const helpers = args[5];
      if (kind !== 'ko' || !typeIs(helpers, 'table') || !(helpers as defined[]).includes(player.UserId)) return;
      if (this.mark > 0) return;
      this.show(SILVER, 0.35, 0.9, 3);
    });
    remote('Hit').OnClientEvent.Connect(
      (attacker: unknown, victim: unknown, damage: unknown, kind: unknown, ko: unknown, at: unknown, dtype: unknown, _weapon: unknown, crit: unknown, left: unknown) => {
        if (attacker !== player.UserId || victim === player.UserId || !typeIs(damage, 'number')) return;
        if (kind === 'heal') {
          if (typeIs(at, 'Vector3') && damage > 0) this.float(at, damage, false, false, 'bullet', false, false, -1, true);
          return;
        }
        if (kind === 'shield') {
          this.seenT = 0;
          this.show(SHIELD_GREY, 0.25, 0.85, 3);
          this.shieldT = 0.6;
          return;
        }
        const low = typeIs(left, 'number') && left < NEARLY_OUT;
        const look: DamageType = dtype === 'explosive' || dtype === 'energy' ? dtype : 'bullet';
        const direct = kind === 'direct';
        this.hit(direct, ko === true, crit === true, low);
        if (typeIs(at, 'Vector3') && damage > 0) this.float(at, damage, direct, ko === true, look, crit === true, low, typeIs(victim, 'number') ? victim : -1);
        // Every direct hit shows on the body: feathers or hair, and popcorn for bullets (plan 2.05).
        if (typeIs(at, 'Vector3') && direct)
          bodyHit(at, typeIs(victim, 'number') ? playerById(victim)?.Character?.GetAttribute('Animal') : undefined, dtype === 'bullet');
      },
    );
  }

  /** Flash the hitmarker. */
  private hit(direct: boolean, ko: boolean, crit: boolean, low: boolean): void {
    this.seenT = 0;
    // A spray's next pellet doesn't wipe a knockout or a head hit off the screen at once.
    if (!ko && this.mark > 0.12 && (this.markColor === KO_RED || (this.markColor === GOLD && !crit))) return;
    if (ko) this.show(KO_RED, 0.45, 1.7, 4);
    else if (crit) this.show(GOLD, 0.3, 1.5, 4);
    else this.show(low ? WARM : INK, 0.22, direct ? 1.15 : 0.85, low ? 5 : 3);
    if (crit && !ko) this.burstT = 0;
  }

  private show(color: Color3, seconds: number, scale: number, thick: number): void {
    this.markColor = color;
    this.mark = seconds;
    this.markScale = scale;
    this.markThick = thick;
  }

  /** A damage number popping up where the hit landed. */
  private float(at: Vector3, damage: number, direct: boolean, ko: boolean, look: DamageType, crit: boolean, low: boolean, victim: number, heal = false): void {
    // Settings can turn them off (launch phase 4, item 75); the hitmarker and its sound stay.
    const s = playerSettings();
    if (!s.damageNumbers) return;
    const total = s.runningTotal && !heal && victim >= 0;
    // Another hit on the same animal while its number is still fresh: add to it (UX audit M25).
    const fresh = !heal && victim >= 0 ? this.numbers.find((x) => x.victim === victim && !x.done && x.t < (total ? TOTAL_SECONDS : 0.45)) : undefined;
    if (fresh) {
      fresh.total += damage;
      fresh.text.Text = ko ? `${fresh.total}  KO!` : crit ? `${fresh.total}!` : `${fresh.total}`;
      if (ko) fresh.text.TextColor3 = KO_RED;
      else if (crit) fresh.text.TextColor3 = GOLD;
      else if (low || total) fresh.text.TextColor3 = low ? WARM : DAMAGE_INK[look];
      fresh.done = ko;
      fresh.t = 0;
      fresh.life = ko ? 1.3 : total ? TOTAL_SECONDS * 1.5 : 0.9;
      // One total stays with them as they move.
      if (total) fresh.base = at.add(new Vector3(0, 2, 0));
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
      n = { text, t: 0, life: 0.9, rise: 0, drift: 0, base: at, scale: 1, victim: -1, total: 0, done: false };
    }
    n.done = ko;
    n.victim = heal ? -1 : victim;
    n.total = damage;
    n.text.Text = heal ? `+${damage}` : ko ? `${damage}  KO!` : crit ? `${damage}!` : `${damage}`;
    n.text.TextColor3 = heal ? Color3.fromRGB(120, 230, 110) : ko ? KO_RED : crit ? GOLD : low ? WARM : DAMAGE_INK[look];
    // Blasts land tilted, so they read apart without the colour.
    n.text.Rotation = look === 'explosive' && !heal ? (math.random() < 0.5 ? -10 : 10) : 0;
    n.scale = ko ? 1.3 : crit ? 1.45 : direct ? 1.1 : 0.8;
    n.t = 0;
    n.life = ko ? 1.3 : total ? TOTAL_SECONDS * 1.5 : 0.9;
    n.rise = total ? 0.6 : 3 + math.random() * 1.5;
    n.drift = total ? 0 : (math.random() - 0.5) * 2.5;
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
    // Only when it matters (UI audit D10): flying, or under 30%. The bar in the corner shows it the rest of the time.
    const wantFuel = fuel < 0.3 || moveStatus.overheated || moveStatus.thrusting ? 1 : 0;
    this.fuelShow += (wantFuel - this.fuelShow) * math.min(1, dt * (wantFuel > 0 ? 12 : 3));
    this.fuel.Visible = this.fuelShow > 0.02;
    // Red and pulsing while overheated, like the bar in the corner.
    const fuelInk = moveStatus.overheated
      ? Color3.fromRGB(230, 70, 50).Lerp(Color3.fromRGB(255, 150, 120), (math.sin(os.clock() * 10) + 1) / 2)
      : fuel < 0.25
        ? Color3.fromRGB(240, 120, 50)
        : Color3.fromRGB(255, 196, 64);
    this.fuelSegs.forEach((seg, i) => {
      const lit = math.clamp(fuel * FUEL_SEGMENTS - i, 0, 1);
      seg.BackgroundColor3 = EMPTY_FUEL.Lerp(fuelInk, lit);
      seg.BackgroundTransparency = 1 - this.fuelShow * (0.4 + 0.5 * lit);
    });
    this.layer.Enabled = this.gui.Enabled;
    // The player's crosshair: colour, shape and size (UX audit C8).
    const s = playerSettings();
    const ink = CROSS_INK[s.crossColor];
    // Swapping weapons: dim while it can't fire, then back with a small snap (AAA audit 4.3).
    const sinceSwap = os.clock() - weaponStatus.swapAt;
    const dim = sinceSwap < SWAP_SECONDS ? 0.65 : 0;
    const snap = math.clamp(1 - (sinceSwap - SWAP_SECONDS) / 0.12, 0, 1);
    this.size.Scale = s.crossSize * (dim > 0 ? 0.9 : 1 + snap * 0.2);
    const reloading = weaponStatus.reloading.get(weapon) === true;
    this.reload.Visible = reloading;
    if (reloading) {
      const done = math.clamp((os.clock() - (weaponStatus.reloadAt.get(weapon) ?? 0)) / math.max(0.1, WEAPONS[weapon].reloadSeconds), 0, 1);
      this.reloadSegs.forEach((seg, i) => {
        const lit = math.clamp(done * RELOAD_SEGMENTS - i, 0, 1);
        seg.BackgroundColor3 = EMPTY_FUEL.Lerp(INK, lit);
        seg.BackgroundTransparency = 0.6 - 0.5 * lit;
      });
    }
    // A quiet word at a fifth of the magazine, a solid red one at nothing, with the player's own key.
    const low = reloading ? undefined : reloadCue(weaponStatus.ammo.get(weapon) ?? WEAPONS[weapon].magazine, WEAPONS[weapon].magazine);
    this.cue.Visible = low !== undefined;
    if (low) {
      const key = inputKind() === 'touch' ? '' : `  ${keyLabel('reload')}`;
      this.cue.Text = `RELOAD${key}`;
      const empty = low === 'empty';
      this.cue.BackgroundColor3 = empty ? KO_RED : SHADOW;
      this.cue.BackgroundTransparency = empty ? 0 : 1;
      this.cue.TextColor3 = empty ? INK : LOW_INK;
      this.cue.TextTransparency = empty ? 0 : 0.1;
      this.cue.TextStrokeTransparency = empty ? 1 : 0;
    }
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
    this.kick = math.max(0, this.kick - dt * (egg ? 4 : 5));
    this.ring.Visible = egg && s.crossShape === 'standard';
    const ringEdge = this.ring.FindFirstChildOfClass('UIStroke') as UIStroke;
    ringEdge.Color = ink;
    ringEdge.Transparency = math.max(0.15, dim);
    const ringSize = 26 + this.kick * 10;
    this.ring.Size = new UDim2(0, ringSize, 0, ringSize);
    // The Corn Popper keeps the gap it was tuned with; wider weapons show their real cone.
    const spread = weapon === 'CornPopper' ? def.spread : def.spread / 2;
    const gap = spread * pxPerDeg + 4 + this.kick * 10;
    const offsets = [new Vector2(0, -gap), new Vector2(gap, 0), new Vector2(0, gap), new Vector2(-gap, 0)];
    // Plus: the ticks close in round the dot, fixed. Dot: the dot alone.
    const plus = s.crossShape === 'plus';
    this.ticks.forEach((t, i) => {
      t.Visible = plus || (!egg && s.crossShape === 'standard');
      const o = plus ? offsets[i].Unit.mul(7) : offsets[i];
      t.Position = UDim2.fromOffset(o.X, o.Y);
      t.BackgroundColor3 = ink;
      t.BackgroundTransparency = dim;
      (t.FindFirstChildOfClass('UIStroke') as UIStroke).Transparency = dim;
    });

    // Hitmarker: grows out a touch and fades.
    this.mark = math.max(0, this.mark - dt);
    this.seenT = math.max(0, this.seenT - dt);
    const sure = this.mark > 0;
    const on = sure || this.seenT > 0;
    const f = sure ? this.mark / 0.22 : 0;
    // Only seen here so far: small, thin and see-through, and gone by itself if the server disagrees.
    const scale = sure ? this.markScale : 0.8;
    const thick = sure ? this.markThick : 2;
    const clear = sure ? math.clamp(1 - f * 1.4, 0, 1) : 1 - 0.45 * math.min(1, this.seenT / 0.2);
    const d = (8 + (sure ? 1 - math.min(f, 1) : 0) * 5) * scale;
    this.shieldT = math.max(0, this.shieldT - dt);
    this.shield.Visible = this.shieldT > 0;
    const mo = [new Vector2(0, -d), new Vector2(d, 0), new Vector2(0, d), new Vector2(-d, 0)];
    this.marks.forEach((m, i) => {
      m.Visible = on;
      m.Position = UDim2.fromOffset(mo[i].X, mo[i].Y);
      m.BackgroundColor3 = sure ? this.markColor : INK;
      m.BackgroundTransparency = on ? clear : 1;
      (m.FindFirstChildOfClass('UIStroke') as UIStroke).Transparency = on ? clear : 1;
      const vertical = i % 2 === 0;
      const long = math.floor(10 * scale);
      m.Size = vertical ? new UDim2(0, thick, 0, long) : new UDim2(0, long, 0, thick);
    });
    this.dot.BackgroundColor3 = sure ? this.markColor : ink;
    this.dot.BackgroundTransparency = sure ? 0 : dim;
    (this.dot.FindFirstChildOfClass('UIStroke') as UIStroke).Transparency = sure ? 0 : dim;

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
