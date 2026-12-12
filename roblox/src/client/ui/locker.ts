import { onProfile } from '../onboarding';
import { Players, ReplicatedStorage, RunService, UserInputService } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import {
  RARITY_NAMES, RARITY_RGB, SLOTS, SLOT_NAMES, defaultItem, item, itemsIn,
  type Item, type ProfileView, type Rarity, type Slot,
} from 'shared/cosmetics';
import { remote } from 'shared/net';
import { play } from '../sound';
import { isAction, onAction } from '../binds';
import { cardFrame } from '../cosmetics/cards';
import { itemIcon } from '../cosmetics/icons';
import { Wear } from '../cosmetics/wear';
import { reveal } from './reveal';
import { seasonRoad } from './season';
import { C, body, button, corner, make, popIn, screen, sign, stroke, ticket, title, tween, MOTION } from './style';

/**
 * The locker (plan 11.13 to 11.16): try on and equip cosmetics with a live preview of your
 * animal, rarity frames on every item, the feed sack unboxing reveal, the season track drawn
 * as a farm road, today's challenges, and the level-up, challenge and season pop-ups.
 */

const player = Players.LocalPlayer;
const rgbOf = (c: readonly [number, number, number]) => Color3.fromRGB(c[0], c[1], c[2]);
const rarityColor = (r: Rarity) => rgbOf(RARITY_RGB[r]);

export const lockerStatus = { open: false };

let view: ProfileView | undefined;
const listeners: (() => void)[] = [];

/** A rarity frame: a coloured edge, and a slow shine on the rare ones. */
function rarityFrame(f: GuiObject, r: Rarity): void {
  const s = stroke(f, rarityColor(r), r >= 2 ? 4 : 3);
  s.Name = 'Rarity';
  if (r >= 2) {
    const g = make('UIGradient', {
      Color: new ColorSequence([
        new ColorSequenceKeypoint(0, rarityColor(r)),
        new ColorSequenceKeypoint(0.5, new Color3(1, 1, 1)),
        new ColorSequenceKeypoint(1, rarityColor(r)),
      ]),
    }, s);
    const spin = RunService.RenderStepped.Connect((dt) => {
      if (!g.Parent) return spin.Disconnect();
      g.Rotation = (g.Rotation + dt * (r === 3 ? 120 : 60)) % 360;
    });
  }
}

/** A seed-packet card for an item: rarity band and frame, its picture and name. */
function itemCard(parent: Instance, it: Item, w: number, h: number, owned: boolean, equipped: boolean): TextButton {
  const b = make('TextButton', { BackgroundColor3: C.cream, BorderSizePixel: 0, AutoButtonColor: false, Text: '', Size: UDim2.fromOffset(w, h) }, parent);
  corner(b, 10);
  rarityFrame(b, it.rarity);
  const band = make('Frame', { BackgroundColor3: rarityColor(it.rarity), BorderSizePixel: 0, Size: new UDim2(1, 0, 0, 16) }, b);
  corner(band, 10);
  make('Frame', { BackgroundColor3: rarityColor(it.rarity), BorderSizePixel: 0, Size: new UDim2(1, 0, 0.5, 0), Position: UDim2.fromScale(0, 0.5) }, band);
  body(band, { Text: RARITY_NAMES[it.rarity].upper(), Size: new UDim2(1, -8, 1, -3), Position: UDim2.fromOffset(4, 2), TextColor3: C.ink, ZIndex: 2 });
  const pic = make('Frame', { BackgroundColor3: Color3.fromRGB(236, 222, 196), BorderSizePixel: 0, Position: new UDim2(0.5, 0, 0, 20), AnchorPoint: new Vector2(0.5, 0), Size: UDim2.fromOffset(w - 14, w - 14) }, b);
  corner(pic, 8);
  itemIcon(pic, it, w - 14);
  body(b, { Text: it.name, Size: new UDim2(1, -8, 0, 18), Position: new UDim2(0, 4, 1, -24), TextColor3: C.shadow });
  if (!owned) {
    const lock = make('Frame', { BackgroundColor3: C.shadow, BackgroundTransparency: 0.45, Size: UDim2.fromScale(1, 1), ZIndex: 5 }, b);
    corner(lock, 10);
    title(lock, { Text: '🔒', Size: UDim2.fromOffset(30, 30), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.45), ZIndex: 6 });
  }
  if (equipped) {
    const tick = make('Frame', { BackgroundColor3: C.good, Size: UDim2.fromOffset(26, 26), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, 4, 0, -4), ZIndex: 6 }, b);
    corner(tick, 13);
    stroke(tick, C.shadow, 2, 0.2);
    title(tick, { Text: '✓', Size: UDim2.fromScale(0.8, 0.8), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: 7 });
  }
  return b;
}

// ---------------------------------------------------------------- live preview

/** Your animal turning on a little stand, wearing what you have on. */
class Preview {
  readonly frame: ViewportFrame;
  private readonly world: WorldModel;
  private wear?: Wear;
  private animal?: AnimalId;
  private spin = 0;

  constructor(parent: Instance, size: UDim2, pos: UDim2) {
    this.frame = make('ViewportFrame', {
      BackgroundColor3: Color3.fromRGB(150, 200, 235), BorderSizePixel: 0, Size: size, Position: pos,
      Ambient: Color3.fromRGB(150, 145, 140), LightColor: Color3.fromRGB(255, 246, 230), LightDirection: new Vector3(-0.4, -1, -0.7),
    }, parent);
    corner(this.frame, 12);
    stroke(this.frame, C.cream, 3);
    make('UIGradient', { Color: new ColorSequence(Color3.fromRGB(170, 215, 245), Color3.fromRGB(230, 240, 220)), Rotation: 90 }, this.frame);
    this.world = make('WorldModel', {}, this.frame);
    const cam = make('Camera', { FieldOfView: 28 }, this.frame);
    this.frame.CurrentCamera = cam;
  }

  step(dt: number): void {
    const a = player.GetAttribute('Animal');
    const animal = (typeIs(a, 'string') ? a : 'Chicken') as AnimalId;
    if (animal !== this.animal) this.build(animal);
    this.spin += dt * 0.5;
    const body = this.world.FindFirstChild('Body', true) as MeshPart | undefined;
    if (body) {
      body.CFrame = new CFrame(0, body.Size.Y / 2, 0).mul(CFrame.Angles(0, math.sin(this.spin) * 0.9, 0));
      const cam = this.frame.CurrentCamera!;
      const h = body.Size.Y;
      cam.CFrame = CFrame.lookAt(new Vector3(0, h * 0.62, -h * 3.1), new Vector3(0, h * 0.5, 0));
    }
    this.wear?.step(dt);
  }

  private build(animal: AnimalId): void {
    this.animal = animal;
    this.wear?.destroy();
    this.wear = undefined;
    this.world.ClearAllChildren();
    const src = ReplicatedStorage.FindFirstChild('AnimalBodies')?.FindFirstChild(animal);
    if (!src) return;
    const m = src.Clone() as Instance;
    const mesh = (m.IsA('MeshPart') ? m : m.FindFirstChildWhichIsA('MeshPart', true)) as MeshPart | undefined;
    if (!mesh) return;
    mesh.Anchored = true;
    mesh.Name = 'Body';
    const holder = make('Model', { Name: 'Animal' }, this.world);
    mesh.Parent = holder;
    if (m !== mesh) m.Destroy();
    // A round stand of grass under the feet.
    const stand = make('Part', { Anchored: true, Shape: Enum.PartType.Cylinder, Size: new Vector3(0.6, mesh.Size.X * 1.4, mesh.Size.X * 1.4), CFrame: new CFrame(0, -0.3, 0).mul(CFrame.Angles(0, 0, math.pi / 2)), Color: Color3.fromRGB(110, 170, 80), Material: Enum.Material.Grass }, this.world);
    stand.Name = 'Stand';
    this.wear = Wear.forPlayer(mesh, animal, player);
  }
}

// ---------------------------------------------------------------- unboxing

function unbox(canvas: Frame, id: string, hold = 0): void {
  const it = item(id);
  if (it) reveal(canvas, it, hold);
}

// ---------------------------------------------------------------- pop-ups

function popups(canvas: Frame): void {
  const stack = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(360, 400), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -16, 0, 120) }, canvas);
  make('UIListLayout', { Padding: new UDim(0, 8), SortOrder: Enum.SortOrder.LayoutOrder, HorizontalAlignment: Enum.HorizontalAlignment.Right }, stack);
  let order = 0;
  const toast = (head: string, line: string, accent: Color3, it?: Item) => {
    const t = ticket(stack, { Size: UDim2.fromOffset(340, 64), LayoutOrder: order++ }, accent);
    const x = it ? 78 : 22;
    if (it) {
      const pic = make('Frame', { BackgroundColor3: Color3.fromRGB(236, 222, 196), Size: UDim2.fromOffset(48, 48), Position: UDim2.fromOffset(22, 8) }, t);
      corner(pic, 8);
      rarityFrame(pic, it.rarity);
      itemIcon(pic, it, 48);
    }
    title(t, { Text: head, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -x - 10, 0, 26), Position: UDim2.fromOffset(x, 6), TextColor3: accent, TextStrokeTransparency: 1 });
    body(t, { Text: line, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -x - 10, 0, 22), Position: UDim2.fromOffset(x, 34) });
    popIn(t);
    task.delay(4.5, () => {
      tween(t, MOTION.FADE, { BackgroundTransparency: 1 });
      for (const d of t.GetDescendants()) {
        if (d.IsA('TextLabel')) tween(d, MOTION.FADE, { TextTransparency: 1 });
        else if (d.IsA('Frame')) tween(d, MOTION.FADE, { BackgroundTransparency: 1 });
        else if (d.IsA('UIStroke')) tween(d, MOTION.FADE, { Transparency: 1 });
      }
      task.delay(0.25, () => t.Destroy());
    });
  };

  // The big level-up sign in the middle of the screen.
  const levelUp = (level: number) => {
    const s = sign(canvas, { Size: UDim2.fromOffset(360, 130), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.3), ZIndex: 30 }, 2);
    title(s, { Text: 'LEVEL UP!', TextColor3: C.hay, Size: new UDim2(1, -20, 0, 48), Position: UDim2.fromOffset(10, 12), ZIndex: 31 });
    title(s, { Text: `${level}`, Size: new UDim2(1, -20, 0, 54), Position: UDim2.fromOffset(10, 62), ZIndex: 31 });
    popIn(s);
    task.delay(2.6, () => {
      tween(s, MOTION.FADE, { Position: UDim2.fromScale(0.5, 0.24) });
      task.delay(0.2, () => s.Destroy());
    });
  };

  remote('Reward').OnClientEvent.Connect((kind: unknown, a: unknown, b: unknown, c: unknown) => {
    if (kind === 'level' && typeIs(a, 'number')) levelUp(a);
    else if (kind === 'challenge' && typeIs(a, 'string')) toast('CHALLENGE DONE', `${a}  +${b} XP`, C.good);
    else if (kind === 'tier' && typeIs(a, 'number')) {
      const it = typeIs(b, 'string') && b !== '' ? item(b) : undefined;
      const sacks = typeIs(c, 'number') ? c : 0;
      toast(`SEASON ROAD ${a}`, it ? `${it.name} unlocked` : `${sacks} feed sack${sacks === 1 ? '' : 's'}`, C.hayDark, it);
    } else if (kind === 'round' && typeIs(a, 'table')) {
      let total = 0;
      const bits: string[] = [];
      for (const [name, n] of a as [string, number][]) {
        total += n;
        bits.push(`${name} ${n}`);
      }
      toast(`+${total} XP`, bits.join('  ·  '), C.barn);
    }
  });
}



// ---------------------------------------------------------------- challenges

function challengeList(parent: Frame, v: ProfileView): void {
  title(parent, { Text: "TODAY'S CHALLENGES", TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(600, 30), Position: UDim2.fromOffset(4, 0), TextColor3: C.hay });
  body(parent, { Text: 'New ones every day. Each gives XP towards your level and the season road.', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(700, 20), Position: UDim2.fromOffset(4, 34), TextColor3: C.cream });
  v.challenges.forEach((c, i) => {
    const t = ticket(parent, { Size: new UDim2(1, -20, 0, 76), Position: UDim2.fromOffset(10, 76 + i * 90) }, c.done ? C.good : C.barn);
    title(t, { Text: c.text, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.shadow, TextStrokeTransparency: 1, Size: new UDim2(1, -200, 0, 28), Position: UDim2.fromOffset(28, 8) });
    const bar = make('Frame', { BackgroundColor3: C.creamDark, BorderSizePixel: 0, Size: new UDim2(1, -200, 0, 18), Position: UDim2.fromOffset(28, 46) }, t);
    corner(bar, 9);
    const fill = make('Frame', { BackgroundColor3: c.done ? C.good : C.hay, BorderSizePixel: 0, Size: UDim2.fromScale(math.clamp(c.progress / math.max(c.goal, 1), 0, 1), 1) }, bar);
    corner(fill, 9);
    body(t, { Text: c.done ? 'Done!' : `${math.floor(c.progress)} / ${c.goal}`, Size: UDim2.fromOffset(120, 22), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -20, 0, 44) });
    title(t, { Text: `+${c.xp} XP`, Size: UDim2.fromOffset(120, 28), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -20, 0, 8), TextColor3: C.barn, TextStrokeTransparency: 1 });
  });
}

// ---------------------------------------------------------------- the locker

type Tab = 'LOCKER' | 'SEASON' | 'CHALLENGES';

export function startLocker(): void {
  const canvas = screen('Locker', 18);
  popups(screen('Rewards', 25));

  const open = button(canvas, { Text: 'LOCKER', Size: UDim2.fromOffset(100, 40), Position: UDim2.fromOffset(56, 10), TextColor3: C.ink }, C.wood);
  const lvlBadge = make('Frame', { BackgroundColor3: C.hay, Size: UDim2.fromOffset(28, 28), AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(1, 12, 0, 2), ZIndex: 3 }, open);
  corner(lvlBadge, 14);
  stroke(lvlBadge, C.shadow, 2, 0.2);
  const lvlText = title(lvlBadge, { Text: '1', Size: UDim2.fromScale(0.8, 0.8), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: 4 });

  const panel = sign(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(1120, 640), Visible: false }, 7);
  const close = button(panel, { Text: 'X', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -12, 0, 12), Size: UDim2.fromOffset(36, 36) }, C.cream);

  // Header: tabs, level and XP, feed sacks.
  let tab: Tab = 'LOCKER';
  const tabs = new Map<Tab, TextButton>();
  (['LOCKER', 'SEASON', 'CHALLENGES'] as Tab[]).forEach((t, i) => {
    const b = button(panel, { Text: t, Position: UDim2.fromOffset(20 + i * 160, 14), Size: UDim2.fromOffset(150, 40) }, C.cream);
    b.Activated.Connect(() => {
      tab = t;
      build();
    });
    tabs.set(t, b);
  });
  const lvl = title(panel, { Text: 'LEVEL 1', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(130, 26), Position: UDim2.fromOffset(520, 12), TextColor3: C.hay });
  const xpBar = make('Frame', { BackgroundColor3: C.woodDark, BorderSizePixel: 0, Size: UDim2.fromOffset(220, 14), Position: UDim2.fromOffset(520, 42) }, panel);
  corner(xpBar, 7);
  const xpFill = make('Frame', { BackgroundColor3: C.hay, BorderSizePixel: 0, Size: UDim2.fromScale(0, 1) }, xpBar);
  corner(xpFill, 7);
  const xpText = body(panel, { Text: '', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(100, 16), Position: UDim2.fromOffset(650, 18), TextColor3: C.cream });
  const sacks = title(panel, { Text: '🌾 × 0', Size: UDim2.fromOffset(110, 30), Position: UDim2.fromOffset(770, 16), TextColor3: C.ink });
  const openSack = button(panel, { Text: 'OPEN SACK', Size: UDim2.fromOffset(150, 40), Position: UDim2.fromOffset(888, 12) }, C.good);
  openSack.Activated.Connect(() => {
    if (view && view.profile.sacks > 0) remote('OpenSack').FireServer();
  });

  const content = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(20, 68), Size: new UDim2(1, -40, 1, -88) }, panel);

  // Locker tab parts that live between rebuilds.
  let slot: Slot = 'hat';
  let preview: Preview | undefined;

  const header = () => {
    if (!view) return;
    lvl.Text = `LEVEL ${view.level}`;
    lvlText.Text = `${view.level}`;
    xpFill.Size = UDim2.fromScale(math.clamp(view.into / math.max(view.need, 1), 0, 1), 1);
    xpText.Text = `${view.into} / ${view.need} XP`;
    sacks.Text = `🌾 × ${view.profile.sacks}`;
    openSack.AutoButtonColor = view.profile.sacks > 0;
    openSack.BackgroundColor3 = view.profile.sacks > 0 ? C.good : C.creamDark;
    for (const [t, b] of tabs) b.BackgroundColor3 = t === tab ? C.hay : C.cream;
  };

  const build = () => {
    header();
    content.ClearAllChildren();
    preview = undefined;
    if (!view) {
      body(content, { Text: 'Loading your locker…', Size: UDim2.fromOffset(400, 30), TextColor3: C.cream });
      return;
    }
    if (tab === 'SEASON') return seasonRoad(content, view);
    if (tab === 'CHALLENGES') return challengeList(content, view);

    // Preview and your card on the left.
    preview = new Preview(content, UDim2.fromOffset(300, 420), UDim2.fromOffset(0, 0));
    const card = cardFrame(content, view.profile.equipped.card ?? defaultItem('card'), { Size: UDim2.fromOffset(300, 70), Position: UDim2.fromOffset(0, 432) });
    corner(card, 10);
    stroke(card, C.cream, 3);
    title(card, { Text: player.DisplayName, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -70, 0, 34), Position: UDim2.fromOffset(12, 6), ZIndex: 5 });
    title(card, { Text: `LEVEL ${view.level}`, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -70, 0, 20), Position: UDim2.fromOffset(12, 42), TextColor3: C.hay, ZIndex: 5 });

    // Slots down the middle.
    SLOTS.forEach((s, i) => {
      const b = button(content, { Text: SLOT_NAMES[s].upper(), Size: UDim2.fromOffset(160, 36), Position: UDim2.fromOffset(316, i * 42) }, s === slot ? C.hay : C.cream);
      b.Activated.Connect(() => {
        slot = s;
        build();
      });
    });

    // The items in this slot.
    const grid = make('ScrollingFrame', {
      BackgroundColor3: C.woodDark, BackgroundTransparency: 0.4, BorderSizePixel: 0, Position: UDim2.fromOffset(492, 0), Size: new UDim2(1, -492, 1, 0),
      CanvasSize: UDim2.fromOffset(0, 0), AutomaticCanvasSize: Enum.AutomaticSize.Y, ScrollBarThickness: 8, ScrollBarImageColor3: C.cream,
    }, content);
    corner(grid, 10);
    make('UIPadding', { PaddingTop: new UDim(0, 12), PaddingLeft: new UDim(0, 12), PaddingRight: new UDim(0, 12), PaddingBottom: new UDim(0, 12) }, grid);
    make('UIGridLayout', { CellSize: UDim2.fromOffset(110, 148), CellPadding: UDim2.fromOffset(12, 12), SortOrder: Enum.SortOrder.LayoutOrder }, grid);
    const on = view.profile.equipped[slot] ?? defaultItem(slot);
    const owned = new Set(view.profile.owned);
    itemsIn(slot).forEach((it, i) => {
      const c = itemCard(grid, it, 110, 148, owned.has(it.id), it.id === on);
      c.LayoutOrder = (owned.has(it.id) ? 0 : 100) + it.rarity * 20 + i;
      c.Activated.Connect(() => {
        if (!owned.has(it.id)) return;
        remote('Equip').FireServer(it.slot, it.id);
        play('equip');
        if (it.slot === 'emote') remote('Emote').FireServer(it.id);
      });
    });
  };

  const toggle = () => {
    lockerStatus.open = !lockerStatus.open;
    panel.Visible = lockerStatus.open;
    if (lockerStatus.open) {
      build();
      popIn(panel);
    }
  };
  open.Activated.Connect(toggle);
  close.Activated.Connect(toggle);
  UserInputService.InputBegan.Connect((input, processed) => {
    // Escape or B closes it even when Roblox has also seen the key (launch phase 4, item 155).
    if (lockerStatus.open && (input.KeyCode === Enum.KeyCode.Escape || input.KeyCode === Enum.KeyCode.ButtonB)) return toggle();
    if (processed) return;
    if (isAction(input, 'locker')) toggle();
  });

  // In Studio, DevLocker ("TAB" or "LOCKER:slot") opens the locker and DevUnbox plays a reveal,
  // to look at them from a script.
  if (RunService.IsStudio())
    player.AttributeChanged.Connect((name) => {
      const v = player.GetAttribute(name);
      if (name === 'DevUnbox' && typeIs(v, 'string')) unbox(canvas, v.split(':')[0], v.find('slow')[0] !== undefined ? 8 : 0);
      if (name !== 'DevLocker') return;
      if (!typeIs(v, 'string')) {
        if (lockerStatus.open) toggle();
        return;
      }
      const [t, s] = v.split(':') as [string, string | undefined];
      tab = t as Tab;
      if (s !== undefined) slot = s as Slot;
      if (!lockerStatus.open) toggle();
      else build();
    });

  remote('Profile').OnClientEvent.Connect((v: unknown) => {
    view = v as ProfileView;
    onProfile(view);
    header();
    if (lockerStatus.open) build();
    listeners.forEach((f) => f());
  });
  remote('Unboxed').OnClientEvent.Connect((id: unknown) => {
    if (typeIs(id, 'string')) unbox(canvas, id);
  });

  // The emote key plays what you have in the emote slot.
  onAction('emote', () => {
    const v = player.GetAttribute('Cos_emote');
    remote('Emote').FireServer(typeIs(v, 'string') ? v : defaultItem('emote'));
  });

  RunService.RenderStepped.Connect((dt) => preview?.step(dt));
}
