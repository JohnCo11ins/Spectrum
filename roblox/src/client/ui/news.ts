import { Players, UserInputService, Workspace } from '@rbxts/services';
import { ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { remote } from 'shared/net';
import { isWeaponId } from 'shared/weapons';
import { cardFrame } from '../cosmetics/cards';
import type { HudContext } from './context';
import { animalIcon, glyphIcon, weaponIcon } from './icons';
import { C, MOTION, body, button, corner, guiOf, make, popIn, sign, slideIn, teamColor, ticket, title, tween } from './style';
import { playerById } from 'shared/roster';
import { usingPad, keyLabel } from '../binds';
import { lineupStatus } from './lineup';

/**
 * Round news on the HUD (plan 9.08, 9.11–9.13):
 * - Kill feed: tickets down the right with each animal's icon, the weapon's icon between them,
 *   and a gold ticket when the knockout is yours (or you were the one knocked out).
 * - Damage direction: red wedges round the crosshair pointing to whoever hit you.
 * - Banners: announcer tickets for the first knockout, knockout streaks, the egg taken, the
 *   haystack moving and the final circle.
 * - Respawn screen: a countdown, a tip, and a quick animal swap (click or 1, 2, 3).
 */
const player = Players.LocalPlayer;

const STREAKS: Record<number, string> = { 2: 'DOUBLE CLUCK!', 3: 'TRIPLE CLUCK!', 4: 'FOWL PLAY!', 5: 'BARNSTORM!' };

const TIPS = [
  'Slide down hills to build speed, then jet off the top.',
  'Splash weapons hit round corners: aim at the ground by their feet.',
  'Low on fuel? Land for a moment and the jetpack refills.',
  'Mud is slick when sliding but slow on foot.',
  'Teammates with a Patch Can can water you back to health.',
  'Fences and haybales break: cover is never safe for long.',
  'Swap weapons with 1 and 2, or Q to cycle.',
  'Cows soak hits, chickens fly highest, pigs slide fastest.',
];

function animalOfId(userId: number): AnimalId {
  const p = playerById(userId);
  const a = p?.GetAttribute('Animal');
  return a === 'Pig' || a === 'Cow' ? a : 'Chicken';
}

function nameOf(userId: number): string {
  return playerById(userId)?.DisplayName ?? 'Someone';
}

function colorOf(userId: number): Color3 {
  const t = playerById(userId)?.GetAttribute('Team');
  return typeIs(t, 'number') && t >= 0 ? teamColor(t) : C.shadow;
}

export class News {
  private readonly feed: Frame;
  private order = 0;
  private readonly bannerHolder: Frame;
  private queue: [string, Color3, 'egg' | 'haystack' | 'twister' | 'crown' | 'crackedEgg'][] = [];
  private bannerBusy = false;
  private readonly wedges: { f: Frame; life: number }[] = [];
  private readonly centre: Frame;

  // Respawn.
  private readonly respawn: Frame;
  private readonly respawnCount: TextLabel;
  private readonly respawnTip: TextLabel;
  /** How to reach the menus with a mouse while waiting (the pointer is locked to aiming). */
  private readonly respawnKeys: TextLabel;
  private readonly loadoutButton: TextButton;
  /** The respawn screen is up (the mouse pointer is let out for its buttons; see hud.ts). */
  waiting = false;
  /** Opens the hero and loadout picker (set by hud.ts). */
  onLoadout = () => {};
  private readonly swaps = new Map<AnimalId, Frame>();
  private wasDead = false;

  constructor(canvas: Frame) {
    this.feed = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -14, 0, 14), Size: UDim2.fromOffset(330, 260) }, canvas);
    make('UIListLayout', { HorizontalAlignment: Enum.HorizontalAlignment.Right, Padding: new UDim(0, 4), SortOrder: Enum.SortOrder.LayoutOrder }, this.feed);

    this.bannerHolder = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 134), Size: UDim2.fromOffset(520, 70) }, canvas);
    // A banner already up when the team intro starts hides until the intro has gone.
    lineupStatus.onShow = () => {
      this.bannerHolder.Visible = false;
      task.delay(math.max(0, lineupStatus.until - os.clock()), () => (this.bannerHolder.Visible = true));
    };
    // Round the crosshair, which sits at the middle of the whole view (see feedback.ts).
    const whole = make('ScreenGui', { Name: 'CluckstormHurt', ResetOnSpawn: false, IgnoreGuiInset: true, ScreenInsets: Enum.ScreenInsets.None, DisplayOrder: 1 }, guiOf(canvas).Parent);
    this.centre = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(1, 1) }, whole);

    this.respawn = sign(canvas, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 200), Size: UDim2.fromOffset(420, 250), Visible: false }, 3);
    title(this.respawn, { Position: UDim2.fromOffset(0, 10), Size: new UDim2(1, 0, 0, 22), Text: 'BACK IN', TextColor3: C.hay });
    this.respawnCount = title(this.respawn, { Position: UDim2.fromOffset(0, 30), Size: new UDim2(1, 0, 0, 48), Text: '3' });
    this.respawnTip = body(this.respawn, { Position: UDim2.fromOffset(20, 80), Size: new UDim2(1, -40, 0, 30), TextColor3: C.cream });
    // Change loadout while waiting: opens the hero and loadout picker; the new weapons (and any
    // new animal) are yours from the next spawn.
    this.loadoutButton = button(this.respawn, { Text: 'CHANGE LOADOUT', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 172), Size: UDim2.fromOffset(240, 36) }, C.hay);
    this.loadoutButton.Activated.Connect(() => this.onLoadout());
    this.respawnKeys = body(this.respawn, { Position: UDim2.fromOffset(20, 216), Size: new UDim2(1, -40, 0, 22), TextColor3: C.hay });
    ANIMAL_IDS.forEach((id, i) => {
      const slot = make('TextButton', { BackgroundTransparency: 1, Text: '', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, (i - 1) * 84, 0, 112), Size: UDim2.fromOffset(52, 52) }, this.respawn);
      const icon = animalIcon(id, 48, slot, C.shadow);
      icon.Position = UDim2.fromOffset(2, 2);
      title(slot, { AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, -6, 1, 4), Size: UDim2.fromOffset(16, 16), Text: `${i + 1}` });
      slot.Activated.Connect(() => this.choose(id));
      this.swaps.set(id, icon);
    });
    UserInputService.InputBegan.Connect((input, processed) => {
      if (processed || !this.respawn.Visible) return;
      const k = ([Enum.KeyCode.One, Enum.KeyCode.Two, Enum.KeyCode.Three] as Enum.KeyCode[]).indexOf(input.KeyCode);
      if (k >= 0) this.choose(ANIMAL_IDS[k]);
    });

    remote('Announce').OnClientEvent.Connect((kind: unknown, ...args: unknown[]) => {
      if (kind === 'ko') this.knockout(args[0] as number, args[1] as number, args[2], args[3] === true, (args[4] as number) ?? 0);
      else if (kind === 'banner') {
        const [style, text, team] = args as [string, string, number];
        const glyph = style === 'egg' || style === 'gold' ? 'egg' : style === 'hill' ? 'haystack' : 'twister';
        this.banner(text, team >= 0 ? teamColor(team) : C.hay, glyph);
      }
    });
    remote('Feed').OnClientEvent.Connect((text: unknown) => {
      // Knockouts arrive as their own tickets; the rest is match news.
      if (typeIs(text, 'string') && text.find('knocked out')[0] === undefined && text.find('got scrambled')[0] === undefined) this.newsLine(text);
    });
    remote('Hit').OnClientEvent.Connect((attacker: unknown, victim: unknown, damage: unknown, kind: unknown) => {
      if (victim === player.UserId && attacker !== player.UserId && typeIs(attacker, 'number') && kind !== 'heal' && typeIs(damage, 'number'))
        this.hurtFrom(attacker, damage);
    });
  }

  private choose(id: AnimalId): void {
    remote('ChooseAnimal').FireServer(id);
    const icon = this.swaps.get(id);
    if (icon) popIn(icon);
  }

  private trim(): void {
    const kids = this.feed.GetChildren().filter((c) => c.IsA('Frame')) as Frame[];
    if (kids.size() > 6) kids.sort((a, b) => a.LayoutOrder < b.LayoutOrder)[0].Destroy();
  }

  private fadeOut(f: Frame, after: number): void {
    task.delay(after, () => {
      if (!f.Parent) return;
      tween(f, MOTION.FADE, { BackgroundTransparency: 1 });
      for (const d of f.GetDescendants()) {
        if (d.IsA('TextLabel')) tween(d, MOTION.FADE, { TextTransparency: 1, TextStrokeTransparency: 1 });
        else if (d.IsA('Frame')) tween(d, MOTION.FADE, { BackgroundTransparency: 1 });
        else if (d.IsA('ViewportFrame')) tween(d, MOTION.FADE, { ImageTransparency: 1 });
        else if (d.IsA('UIStroke')) tween(d, MOTION.FADE, { Transparency: 1 });
      }
      task.delay(0.25, () => f.Destroy());
    });
  }

  private knockout(attacker: number, victim: number, weapon: unknown, first: boolean, streak: number): void {
    this.order++;
    const mine = attacker === player.UserId || victim === player.UserId;
    const t = ticket(this.feed, { Size: UDim2.fromOffset(320, 30), LayoutOrder: this.order, BackgroundColor3: mine ? Color3.fromRGB(255, 226, 140) : C.cream }, attacker >= 0 ? colorOf(attacker) : C.shadow);
    const row = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(20, 2), Size: new UDim2(1, -28, 1, -4) }, t);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, VerticalAlignment: Enum.VerticalAlignment.Center, HorizontalAlignment: Enum.HorizontalAlignment.Right, Padding: new UDim(0, 5), SortOrder: Enum.SortOrder.LayoutOrder }, row);
    let n = 0;
    const word = (text: string, color: Color3) => title(row, { Text: text, TextColor3: color, TextStrokeTransparency: 1, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: 17, LayoutOrder: n++ });
    if (attacker >= 0) {
      // The attacker's name rides on their player card.
      const card = playerById(attacker)?.GetAttribute('Cos_card');
      const chip = make('Frame', { BackgroundTransparency: 1, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 26), LayoutOrder: n++ }, row);
      const bg = cardFrame(chip, typeIs(card, 'string') ? card : undefined, { Size: UDim2.fromScale(1, 1) });
      corner(bg, 6);
      const inner = make('Frame', { BackgroundTransparency: 1, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 26), ZIndex: 3 }, chip);
      make('UIPadding', { PaddingLeft: new UDim(0, 3), PaddingRight: new UDim(0, 6) }, inner);
      make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 4), SortOrder: Enum.SortOrder.LayoutOrder }, inner);
      const icon = animalIcon(animalOfId(attacker), 22, inner, colorOf(attacker));
      icon.LayoutOrder = 1;
      icon.ZIndex = 3;
      title(inner, { Text: nameOf(attacker), TextColor3: C.ink, TextStrokeTransparency: 0.2, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: 17, LayoutOrder: 2, ZIndex: 3 });
    }
    if (isWeaponId(weapon)) weaponIcon(weapon, 24, row, C.shadow).LayoutOrder = n++;
    else glyphIcon('crackedEgg', 24, row, C.shadow).LayoutOrder = n++;
    word(nameOf(victim), colorOf(victim));
    animalIcon(animalOfId(victim), 24, row, colorOf(victim)).LayoutOrder = n++;
    this.trim();
    slideIn(t, 'right');
    this.fadeOut(t, 7);

    if (first) this.banner(`FIRST CLUCK: ${nameOf(attacker).upper()}`, C.hay, 'crackedEgg');
    if (attacker === player.UserId && streak >= 2) this.banner(STREAKS[math.min(streak, 5)], C.hay, 'crown');
    if (attacker === player.UserId && isWeaponId(weapon) && victim !== player.UserId && streak < 2 && !first) {
      // A quiet line for your own knockouts.
      this.banner(`KNOCKED OUT ${nameOf(victim).upper()}`, C.cream, 'crackedEgg', true);
    }
  }

  private newsLine(text: string): void {
    this.order++;
    const t = make('Frame', { Size: UDim2.fromOffset(320, 22), BackgroundColor3: C.shadow, BackgroundTransparency: 0.45, BorderSizePixel: 0, LayoutOrder: this.order }, this.feed);
    corner(t, 6);
    body(t, { Text: text, Position: UDim2.fromOffset(10, 2), Size: new UDim2(1, -20, 1, -4), TextColor3: C.ink, TextXAlignment: Enum.TextXAlignment.Right });
    this.trim();
    slideIn(t, 'right');
    this.fadeOut(t, 6);
  }

  /** Queue an announcer banner; they play one after another. Small ones are short. */
  banner(text: string, color: Color3, glyph: 'egg' | 'haystack' | 'twister' | 'crown' | 'crackedEgg', small = false): void {
    if (small && this.queue.size() > 0) return;
    this.queue.push([text, color, glyph]);
    if (!this.bannerBusy) this.nextBanner();
  }

  private nextBanner(): void {
    // The team intro is up: hold banners until it slides away, so they don't show through
    // the gap between its panels (QA, Dec 2026).
    const wait = lineupStatus.until - os.clock();
    if (wait > 0 && this.queue.size() > 0) {
      this.bannerBusy = true;
      task.delay(wait, () => this.nextBanner());
      return;
    }
    const item = this.queue.shift();
    if (!item) {
      this.bannerBusy = false;
      return;
    }
    this.bannerBusy = true;
    const [text, color, glyph] = item;
    const t = ticket(this.bannerHolder, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0), Size: UDim2.fromOffset(460, 54) }, color);
    const icon = glyphIcon(glyph, 44, t, C.shadow);
    icon.Position = UDim2.fromOffset(22, 5);
    title(t, { Text: text, Position: UDim2.fromOffset(74, 8), Size: new UDim2(1, -90, 1, -16), TextColor3: C.shadow, TextStrokeTransparency: 1 });
    popIn(t);
    task.delay(MOTION.HOLD, () => {
      this.fadeOut(t, 0);
      task.delay(0.3, () => this.nextBanner());
    });
  }

  private hurtFrom(attacker: number, damage: number): void {
    const a = playerById(attacker)?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const cam = Workspace.CurrentCamera;
    const me = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    if (!a || !cam || !me) return;
    const d = a.Position.sub(me.Position);
    const look = cam.CFrame.LookVector;
    const angle = math.atan2(d.X, -d.Z) - math.atan2(look.X, -look.Z);
    const holder = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Size: UDim2.fromOffset(200, 200), Rotation: math.deg(angle) }, this.centre);
    const strength = math.clamp(damage / 30, 0.4, 1);
    const f = make('Frame', { AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0, 6), Size: UDim2.fromOffset(46 + strength * 30, 10), BackgroundColor3: C.bad, BorderSizePixel: 0, BackgroundTransparency: 0.1 }, holder);
    corner(f, 5);
    make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.8), new NumberSequenceKeypoint(0.5, 0), new NumberSequenceKeypoint(1, 0.8)]) }, f);
    this.wedges.push({ f: holder, life: 1.2 });
    if (this.wedges.size() > 5) this.wedges.shift()?.f.Destroy();
  }

  step(ctx: HudContext): void {
    for (let i = this.wedges.size() - 1; i >= 0; i--) {
      const w = this.wedges[i];
      w.life -= ctx.dt;
      const bar = w.f.FindFirstChildOfClass('Frame');
      if (bar) bar.BackgroundTransparency = 1 - math.clamp(w.life / 0.6, 0, 0.9);
      if (w.life <= 0) {
        w.f.Destroy();
        this.wedges.remove(i);
      }
    }

    // Respawn screen: only between lives in modes that respawn.
    const at = player.GetAttribute('RespawnAt');
    const left = typeIs(at, 'number') ? at - Workspace.GetServerTimeNow() : -1;
    const show = !ctx.alive && ctx.phase === 'live' && left > -0.5 && ctx.mode !== undefined && ctx.mode.respawnSeconds >= 0;
    if (show && !this.wasDead) {
      this.respawnTip.Text = TIPS[math.random(0, TIPS.size() - 1)];
      this.loadoutButton.Text = UserInputService.KeyboardEnabled || usingPad() ? `CHANGE LOADOUT  (${keyLabel('hero')})` : 'CHANGE LOADOUT';
      this.respawnKeys.Text = UserInputService.MouseEnabled ? `${keyLabel('locker')}: Locker  ·  1, 2, 3: animal` : '';
      slideIn(this.respawn, 'top');
    }
    this.wasDead = show;
    this.waiting = show;
    this.respawn.Visible = show;
    if (show) {
      this.respawnCount.Text = left > 0 ? `${math.ceil(left)}` : 'GO!';
      const chosen = player.GetAttribute('Animal');
      for (const [id, icon] of this.swaps) {
        const on = id === chosen;
        (icon.FindFirstChildOfClass('UIStroke') as UIStroke).Color = on ? C.hay : C.shadow;
        (icon.FindFirstChildOfClass('UIStroke') as UIStroke).Thickness = on ? 4 : 2;
        icon.BackgroundColor3 = on ? Color3.fromRGB(255, 232, 170) : C.cream;
      }
    }
  }
}
