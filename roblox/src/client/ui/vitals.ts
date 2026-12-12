import type { AnimalId } from 'shared/animals';
import { WEAPONS, type WeaponId } from 'shared/weapons';
import { Players, Workspace } from '@rbxts/services';
import { JET_COOL_SHARE } from 'shared/movement';
import { COMBAT_AT, RECOVER_DELAY } from 'shared/recovery';
import { moveStatus } from '../controller';
import { play } from '../sound';
import { weaponStatus } from '../weapons';
import type { HudContext } from './context';
import { animalIcon, glyphIcon, weaponIcon } from './icons';
import { C, DISPLAY, corner, make, popIn, stroke, ticket, title } from './style';

/**
 * Bottom of the HUD (plan 9.04–9.06):
 * - Health: a curved bar of segments arching over a badge of your animal, green to red.
 * - Jetpack: a fuel bar that drains back into the jetpack icon at its left.
 * - Ammo: the weapon's own icon, its name on a ticket, and the shots left drawn as pips shaped
 *   like what it fires (eggs, kernels, peas…); big magazines show pips by tenths with the count.
 * - Speedometer: a gauge with a needle that appears only when sliding or jetting fast.
 */

const ARC_SEGMENTS = 22;
const ARC_FROM = math.rad(200);
const ARC_TO = math.rad(-20);

/** What each weapon's pips look like: colour and shape. */
type PipShape = 'egg' | 'round' | 'kernel' | 'long' | 'drop' | 'bale';
const PIPS: Record<WeaponId, [Color3, PipShape]> = {
  EggLauncher: [C.cream, 'egg'],
  CornPopper: [Color3.fromRGB(255, 220, 90), 'kernel'],
  Thresher: [Color3.fromRGB(240, 200, 80), 'kernel'],
  PeaRailgun: [Color3.fromRGB(130, 210, 90), 'round'],
  TurnipSeeker: [Color3.fromRGB(200, 120, 200), 'egg'],
  PumpkinLobber: [Color3.fromRGB(245, 140, 40), 'round'],
  BigThump: [Color3.fromRGB(255, 230, 190), 'egg'],
  ChiliSizzler: [Color3.fromRGB(230, 60, 40), 'long'],
  SunflowerPip: [Color3.fromRGB(70, 60, 50), 'drop'],
  BeeZapper: [Color3.fromRGB(255, 210, 40), 'long'],
  PatchCan: [Color3.fromRGB(100, 180, 240), 'drop'],
  Haybaler: [Color3.fromRGB(226, 186, 92), 'bale'],
};

function pip(parent: Instance, shape: PipShape, color: Color3, order: number): Frame {
  const size = shape === 'kernel' ? new Vector2(10, 12) : shape === 'long' ? new Vector2(7, 18) : shape === 'bale' ? new Vector2(16, 12) : shape === 'round' ? new Vector2(13, 13) : shape === 'drop' ? new Vector2(10, 14) : new Vector2(12, 16);
  const f = make('Frame', { Size: UDim2.fromOffset(size.X, size.Y), BackgroundColor3: color, BorderSizePixel: 0, LayoutOrder: order }, parent);
  corner(f, shape === 'bale' || shape === 'kernel' ? 3 : 99);
  stroke(f, C.shadow, 1.5, 0.2);
  return f;
}


const JET_COLORS = new ColorSequence(Color3.fromRGB(255, 140, 40), Color3.fromRGB(255, 220, 110));
const HOT_COLORS = new ColorSequence(Color3.fromRGB(200, 40, 30), Color3.fromRGB(255, 90, 60));
export class Vitals {
  private readonly segs: Frame[] = [];
  private readonly badge: Frame;
  private badgeAnimal?: AnimalId;
  private readonly hpText: TextLabel;
  private readonly jetFill: Frame;
  private readonly jetIcon: Frame;
  private readonly jetGlow: UIGradient;
  /** Overheated: a red bar, a mark at the half where it unlocks, and a word on the bar. */
  private readonly jetMark: Frame;
  private readonly jetHot: TextLabel;
  private wasHot = false;
  private readonly healMark: TextLabel;
  private shownHp = 1;
  private readonly root: Frame;

  // Ammo.
  private readonly ammoRoot: Frame;
  private weaponBadge?: Frame;
  private badgeWeapon?: WeaponId;
  private readonly weaponName: TextLabel;
  private readonly pipRow: Frame;
  private readonly count: TextLabel;
  private readonly slotRow: Frame;
  private pipsFor?: string;
  private pips: Frame[] = [];
  private readonly reloadBar: Frame;
  private readonly hint: TextLabel;
  private lastAmmo = -1;

  // Speedometer.
  private readonly speedo: Frame;
  private readonly needle: Frame;
  private readonly speedText: TextLabel;
  private speedShow = 0;

  private canvasRef?: Frame;

  /**
   * Phones and tablets: the weapon and ammo panel sits just above the touch buttons rather than
   * under them (launch phase 3), wherever the player has moved the jet button.
   */
  private clearTouch(): void {
    const canvas = this.canvasRef;
    const touch = canvas?.FindFirstAncestorWhichIsA('PlayerGui')?.FindFirstChild('TouchControls') as ScreenGui | undefined;
    const jet = touch?.FindFirstChild('jet', true) as GuiObject | undefined;
    const fit = canvas?.FindFirstChild('Fit') as UIScale | undefined;
    if (!canvas || !jet || !fit) return;
    const bottom = canvas.AbsolutePosition.Y + canvas.AbsoluteSize.Y;
    const lift = math.max(14, (bottom - jet.AbsolutePosition.Y) / math.max(0.1, fit.Scale) + 8);
    this.ammoRoot.Position = new UDim2(1, -18, 1, -lift);
  }

  constructor(canvas: Frame) {
    this.canvasRef = canvas;
    // Health and jet, bottom left.
    this.root = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 18, 1, -14), Size: UDim2.fromOffset(330, 140) }, canvas);
    const centre = new Vector2(62, 76);
    this.badge = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(84, 84), Position: UDim2.fromOffset(centre.X - 42, centre.Y - 42) }, this.root);
    const r = 56;
    for (let i = 0; i < ARC_SEGMENTS; i++) {
      const a = ARC_FROM + ((ARC_TO - ARC_FROM) * (i + 0.5)) / ARC_SEGMENTS;
      const at = centre.add(new Vector2(math.cos(a), -math.sin(a)).mul(r));
      const seg = make('Frame', {
        AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(at.X, at.Y), Size: UDim2.fromOffset(13, 8),
        Rotation: -math.deg(a) + 90 - 90, BackgroundColor3: C.good, BorderSizePixel: 0,
      }, this.root);
      // Each segment runs along the arc: turn it to the tangent.
      seg.Rotation = 90 - math.deg(a);
      corner(seg, 3);
      stroke(seg, C.shadow, 1.5, 0.15);
      this.segs.push(seg);
    }
    this.healMark = title(this.root, { Position: UDim2.fromOffset(102, 58), Size: UDim2.fromOffset(26, 30), Text: '+', TextColor3: C.good, Visible: false });
    this.hpText = title(this.root, { Position: UDim2.fromOffset(128, 52), Size: UDim2.fromOffset(110, 40), TextXAlignment: Enum.TextXAlignment.Left, Text: '100' });

    // Jet fuel: the icon on the left, the bar runs right and drains back into it.
    this.jetIcon = glyphIcon('jetpack', 36, this.root, C.shadow);
    this.jetIcon.Position = UDim2.fromOffset(122, 96);
    const back = make('Frame', { Position: UDim2.fromOffset(150, 106), Size: UDim2.fromOffset(170, 16), BackgroundColor3: C.shadow, BackgroundTransparency: 0.35, BorderSizePixel: 0 }, this.root);
    corner(back, 8);
    stroke(back, C.cream, 2, 0.3);
    this.jetFill = make('Frame', { Size: UDim2.fromScale(1, 1), BackgroundColor3: C.warn, BorderSizePixel: 0 }, back);
    corner(this.jetFill, 8);
    this.jetGlow = make('UIGradient', { Color: JET_COLORS }, this.jetFill);
    this.jetMark = make('Frame', { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(JET_COOL_SHARE, 0.5), Size: new UDim2(0, 3, 1, 6), BackgroundColor3: C.cream, BorderSizePixel: 0, Visible: false, ZIndex: 3 }, back);
    this.jetHot = title(back, { Text: 'OVERHEATED', Size: UDim2.fromScale(1, 1.3), AnchorPoint: new Vector2(0, 0.5), Position: UDim2.fromScale(0, 0.5), TextColor3: C.cream, Visible: false, ZIndex: 4 });

    // Ammo, bottom right.
    this.ammoRoot = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -18, 1, -14), Size: UDim2.fromOffset(360, 130) }, canvas);
    const nameTicket = ticket(this.ammoRoot, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -76, 0, 18), Size: UDim2.fromOffset(220, 30) });
    this.weaponName = title(nameTicket, { Position: UDim2.fromOffset(22, 3), Size: new UDim2(1, -30, 1, -6), TextColor3: C.shadow, TextStrokeTransparency: 1, TextXAlignment: Enum.TextXAlignment.Left });
    this.pipRow = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -80, 0, 60), Size: UDim2.fromOffset(220, 22) }, this.ammoRoot);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Right, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 3), SortOrder: Enum.SortOrder.LayoutOrder }, this.pipRow);
    this.count = title(this.ammoRoot, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -80, 0, 84), Size: UDim2.fromOffset(160, 38), TextXAlignment: Enum.TextXAlignment.Right });
    this.reloadBar = make('Frame', { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -80, 0, 84), Size: UDim2.fromOffset(0, 6), BackgroundColor3: C.hay, BorderSizePixel: 0, Visible: false }, this.ammoRoot);
    corner(this.reloadBar, 3);
    this.hint = title(this.ammoRoot, { AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -80, 0, 16), Size: UDim2.fromOffset(200, 18), TextColor3: C.warn, Text: 'R to reload', Visible: false, TextXAlignment: Enum.TextXAlignment.Right });
    this.slotRow = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, 0, 1, 0), Size: UDim2.fromOffset(70, 40) }, this.ammoRoot);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Right, Padding: new UDim(0, 4) }, this.slotRow);

    // Speedometer, above the health badge.
    this.speedo = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 24, 1, -164), Size: UDim2.fromOffset(120, 70), Visible: false }, canvas);
    const dial = make('Frame', { BackgroundColor3: C.shadow, BackgroundTransparency: 0.35, Size: UDim2.fromOffset(120, 120), BorderSizePixel: 0 }, this.speedo);
    corner(dial, 60);
    stroke(dial, C.cream, 2, 0.3);
    make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0), new NumberSequenceKeypoint(0.55, 0), new NumberSequenceKeypoint(0.56, 1), new NumberSequenceKeypoint(1, 1)]), Rotation: 90 }, dial);
    for (let i = 0; i <= 8; i++) {
      const a = math.rad(180 - i * 22.5);
      const at = new Vector2(60, 60).add(new Vector2(math.cos(a), -math.sin(a)).mul(50));
      make('Frame', { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(at.X, at.Y), Size: UDim2.fromOffset(i % 2 === 0 ? 10 : 6, 3), Rotation: -math.deg(a), BackgroundColor3: i >= 6 ? C.bad : C.cream, BorderSizePixel: 0 }, this.speedo);
    }
    this.needle = make('Frame', { AnchorPoint: new Vector2(1, 0.5), Position: UDim2.fromOffset(60, 60), Size: UDim2.fromOffset(44, 4), BackgroundColor3: C.warn, BorderSizePixel: 0 }, this.speedo);
    corner(this.needle, 2);
    this.speedText = title(this.speedo, { AnchorPoint: new Vector2(0.5, 1), Position: UDim2.fromOffset(60, 64), Size: UDim2.fromOffset(60, 22), Text: '0' });
    make('UIScale', {}, this.speedo);
  }

  step(ctx: HudContext): void {
    this.clearTouch();
    // Badge follows the animal you are.
    if (ctx.animal !== this.badgeAnimal) {
      this.badgeAnimal = ctx.animal;
      this.badge.ClearAllChildren();
      const icon = animalIcon(ctx.animal, 84, this.badge, C.cream);
      icon.BackgroundColor3 = C.wood;
      popIn(icon);
    }
    const hp = ctx.hum ? math.clamp(ctx.hum.Health / math.max(1, ctx.hum.MaxHealth), 0, 1) : 0;
    this.shownHp += (hp - this.shownHp) * math.min(1, ctx.dt * 10);
    const lit = this.shownHp * ARC_SEGMENTS;
    const low = hp <= 0.35;
    const beat = low ? (math.sin(os.clock() * 8) + 1) / 2 : 0;
    const color = hp > 0.6 ? C.good : hp > 0.35 ? C.hay : C.bad;
    this.segs.forEach((s, i) => {
      const on = math.clamp(lit - i, 0, 1);
      s.BackgroundColor3 = on > 0 ? color.Lerp(C.ink, beat * 0.3) : C.shadow;
      s.BackgroundTransparency = on > 0 ? 1 - (0.35 + on * 0.65) : 0.45;
    });
    this.hpText.Text = `${math.ceil(hp * (ctx.hum?.MaxHealth ?? 100))}`;
    // Recovering out of combat: a green "+" beside the number that pulses gently.
    const at = Players.LocalPlayer.GetAttribute(COMBAT_AT);
    const idle = typeIs(at, 'number') ? Workspace.GetServerTimeNow() - at : math.huge;
    const healing = hp > 0 && hp < 1 && idle >= RECOVER_DELAY;
    this.healMark.Visible = healing;
    if (healing) this.healMark.TextTransparency = 0.15 + ((math.sin(os.clock() * 5) + 1) / 2) * 0.4;
    this.hpText.TextColor3 = low ? C.bad.Lerp(C.ink, beat * 0.4) : C.ink;

    const fuel = math.clamp(moveStatus.energy / math.max(1, moveStatus.maxEnergy), 0, 1);
    this.jetFill.Size = UDim2.fromScale(fuel, 1);
    this.jetFill.BackgroundTransparency = moveStatus.thrusting ? 0 : 0.1;
    const hot = moveStatus.overheated;
    if (hot !== this.wasHot) {
      this.jetGlow.Color = hot ? HOT_COLORS : JET_COLORS;
      this.jetMark.Visible = hot;
      this.jetHot.Visible = hot;
      if (hot) {
        popIn(this.jetHot);
        play('dryFire');
        play('poof');
      }
      this.wasHot = hot;
    }
    if (hot) this.jetFill.BackgroundTransparency = 0.15 + ((math.sin(os.clock() * 9) + 1) / 2) * 0.35;

    this.stepAmmo(ctx);
    this.stepSpeed(ctx);
  }

  private stepAmmo(ctx: HudContext): void {
    const w = WEAPONS[weaponStatus.current];
    if (w.id !== this.badgeWeapon) {
      this.badgeWeapon = w.id;
      this.weaponBadge?.Destroy();
      this.weaponBadge = weaponIcon(w.id, 64, this.ammoRoot, C.cream);
      this.weaponBadge.AnchorPoint = new Vector2(1, 0);
      this.weaponBadge.Position = new UDim2(1, -4, 0, 10);
      this.weaponBadge.BackgroundColor3 = C.wood;
      popIn(this.weaponBadge);
      // The carried weapons, the current one ringed in gold.
      this.slotRow.ClearAllChildren();
      make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Right, Padding: new UDim(0, 4) }, this.slotRow);
      weaponStatus.slots.forEach((id) => {
        const s = weaponIcon(id, 30, this.slotRow, id === w.id ? C.hay : C.shadow);
        s.BackgroundTransparency = id === w.id ? 0 : 0.4;
      });
    }
    this.weaponName.Text = w.displayName.upper();
    const left = weaponStatus.ammo.get(w.id) ?? 0;
    const reloading = weaponStatus.reloading.get(w.id) === true;
    const big = w.magazine > 12;
    const key = `${w.id}`;
    if (this.pipsFor !== key) {
      this.pipsFor = key;
      this.pipRow.GetChildren().forEach((c) => c.IsA('Frame') && c.Destroy());
      this.pips = [];
      const [color, shape] = PIPS[w.id];
      const n = big ? 10 : w.magazine;
      for (let i = 0; i < n; i++) this.pips.push(pip(this.pipRow, shape, color, n - i));
    }
    const shown = big ? (left / w.magazine) * 10 : left;
    this.pips.forEach((p, i) => {
      const on = math.clamp(shown - i, 0, 1);
      p.BackgroundTransparency = on > 0 ? 1 - on : 0.85;
      (p.FindFirstChildOfClass('UIStroke') as UIStroke).Transparency = on > 0 ? 0.2 : 0.7;
    });
    if (left < this.lastAmmo && this.pips[left] && !big) popIn(this.pips[math.min(left, this.pips.size() - 1)]);
    this.lastAmmo = left;
    this.count.Text = reloading ? 'RELOADING' : big ? `${left}` : `${left} / ${w.magazine}`;
    this.count.Font = DISPLAY;
    const lowAmmo = !reloading && left <= math.max(1, math.floor(w.magazine / 4));
    const beat = lowAmmo ? (math.sin(os.clock() * (left === 0 ? 10 : 6)) + 1) / 2 : 0;
    this.count.TextColor3 = lowAmmo ? (left === 0 ? C.bad : C.warn).Lerp(C.ink, beat * 0.35) : reloading ? C.hay : C.ink;
    this.hint.Visible = lowAmmo && ctx.alive;
  }

  private stepSpeed(ctx: HudContext): void {
    const fast = ctx.alive && moveStatus.free && moveStatus.speed > 30;
    this.speedShow = math.clamp(this.speedShow + (fast ? ctx.dt * 4 : -ctx.dt * 2), 0, 1);
    this.speedo.Visible = this.speedShow > 0.01;
    (this.speedo.FindFirstChildOfClass('UIScale') as UIScale).Scale = 0.7 + 0.3 * this.speedShow;
    const k = math.clamp(moveStatus.speed / 160, 0, 1);
    this.needle.Rotation = k * 180;
    this.speedText.Text = `${math.floor(moveStatus.speed)}`;
    this.speedText.TextColor3 = k > 0.75 ? C.bad : C.ink;
  }
}
