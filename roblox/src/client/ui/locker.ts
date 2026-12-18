import { KEEPSAKES } from 'shared/arsenal';
import { WEAPONS, isWeaponId } from 'shared/weapons';
import { onProfile } from '../onboarding';
import { Players, ReplicatedStorage, RunService, UserInputService, Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import {
  GROUP_ITEM, ITEMS, OUTFITS, PREMIUM_ROAD, RARITY_NAMES, RARITY_ODDS, RARITY_RGB, SACK_XP, SEASON, SLOTS, SLOT_NAMES, defaultItem, item, itemsIn, resetTimes, tierAt,
  type Item, type ProfileView, type Rarity, type Slot,
} from 'shared/cosmetics';
import { matchState, remote } from 'shared/net';
import { statsTab } from './stats';
import { storeTab } from './store';
import { play } from '../sound';
import { isAction, onAction } from '../binds';
import { cardFrame } from '../cosmetics/cards';
import { itemIcon } from '../cosmetics/icons';
import { Wear } from '../cosmetics/wear';
import { reveal } from './reveal';
import { HERO_BACKDROP, glyphIcon, type GlyphId } from './icons';
import { AnimalRig, Move } from 'shared/rig';
import { heroStage, pickerStatus } from '../pickerStage';
import { seasonRoad } from './season';
import { lobbyStatus } from './lobby';
import { C, TYPE, body, button, calmUi, corner, make, onScreen, plate, popIn, screen, setDisabled, setSelected, sign, stroke, ticket, title, tween, LAYER, MOTION } from './style';
import { COMBAT_AT } from 'shared/recovery';
import { backdrop, badge, bar, closeButton, emptyState, keepScroll, scrollArea, tabBar, toast, toastHome, tooltip } from './kit';
import { GROUP_ID, PACKS, PASSES } from 'shared/store';
import { drawIcon } from './draw';

/**
 * The locker (plan 11.13 to 11.16): try on and equip cosmetics with a live preview of your
 * animal, rarity frames on every item, the feed sack unboxing reveal, the season track drawn
 * as a farm road, today's challenges, and the level-up, challenge and season pop-ups.
 */

const player = Players.LocalPlayer;
const rgbOf = (c: readonly [number, number, number]) => Color3.fromRGB(c[0], c[1], c[2]);
const rarityColor = (r: Rarity) => rgbOf(RARITY_RGB[r]);

import { cornerButtons, lockerStatus, padTabs } from './menus';
export { lockerStatus };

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
      // Nothing to turn while hidden or with calm menus (UI audit A24, A30).
      if (calmUi() || !onScreen(f)) return;
      g.Rotation = (g.Rotation + dt * (r === 3 ? 120 : 60)) % 360;
    });
  }
}

const goldenOnSale = () => PASSES.some((p) => p.key === 'seasonPass' && p.id !== 0);
/** Anything in the store can be bought (UX audit P1): otherwise the tab stays hidden. */
const storeOpen = () => PASSES.some((p) => p.id !== 0) || PACKS.some((p) => p.id !== 0);

/** How a locked item is got (UI audit B15): the season road step, a store pack, the group, or feed sacks. */
function unlockHint(id: string): string {
  const free = SEASON.find((t) => t.item === id);
  // How close you are, not just where (UX audit P14).
  const at = view ? tierAt(view.level) : undefined;
  if (free) return `season road, step ${free.tier}${at !== undefined ? ` (you're on ${at})` : ''}`;
  // Only ways that are open now (UX audit P2): a pass or pack not on sale yet, or a group that
  // isn't set up, leaves feed sacks.
  const gold = PREMIUM_ROAD.find((t) => t.item === id);
  if (gold && goldenOnSale()) return `Golden Road, step ${gold.tier}${at !== undefined ? ` (you're on ${at})` : ''}`;
  const pack = PACKS.find((p) => p.items.includes(id) && p.id !== 0);
  if (pack) return `in the ${pack.name}, or found in feed sacks`;
  if (id === GROUP_ITEM && GROUP_ID !== 0) return "join the game's Roblox group, or found in feed sacks";
  return 'found in feed sacks';
}


/** The short form for the card itself. */
function unlockShort(id: string): string {
  const free = SEASON.find((t) => t.item === id);
  if (free) return `STEP ${free.tier}`;
  const gold = PREMIUM_ROAD.find((t) => t.item === id);
  if (gold && goldenOnSale()) return `GOLDEN ${gold.tier}`;
  if (PACKS.some((p) => p.items.includes(id) && p.id !== 0)) return 'STORE PACK';
  if (id === GROUP_ITEM && GROUP_ID !== 0) return 'GROUP';
  return 'FEED SACK';
}

/**
 * An item card in the house art style (UI overhaul): a bright backdrop in the item's rarity
 * colour with a soft glow behind the picture and a glossy sheen, the rarity on a small dark tag,
 * and the name on a dark band along the foot, like the weapon cards.
 */
function itemCard(parent: Instance, it: Item, w: number, h: number, owned: boolean, equipped: boolean, fresh = false): TextButton {
  const tone = rarityColor(it.rarity);
  const b = make('TextButton', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, AutoButtonColor: false, Text: '', Size: UDim2.fromOffset(w, h), ClipsDescendants: true }, parent);
  corner(b, 12);
  make('UIGradient', { Color: new ColorSequence(tone.Lerp(new Color3(1, 1, 1), 0.55), tone.Lerp(new Color3(0, 0, 0), 0.15)), Rotation: 90 }, b);
  rarityFrame(b, it.rarity);
  const glow = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.35, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0, 20 + (w - 14) / 2), Size: UDim2.fromOffset(w - 10, w - 10) }, b);
  corner(glow, 999);
  make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, 0.15), new NumberSequenceKeypoint(1, 1)]) }, glow);
  const pic = make('Frame', { BackgroundTransparency: 1, BorderSizePixel: 0, Position: new UDim2(0.5, 0, 0, 20), AnchorPoint: new Vector2(0.5, 0), Size: UDim2.fromOffset(w - 14, w - 14), ZIndex: 2 }, b);
  itemIcon(pic, it, w - 14);
  // Nothing drawn for it yet: the slot's name in big soft letters, so the card never looks broken (UI audit B12).
  if (pic.GetDescendants().size() === 0)
    title(pic, { Text: SLOT_NAMES[it.slot].upper(), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.45), Size: new UDim2(0.85, 0, 0, 22), TextColor3: new Color3(1, 1, 1), TextTransparency: 0.35, TextStrokeTransparency: 1, ZIndex: 2 });
  for (const d of pic.GetDescendants()) if (d.IsA('ViewportFrame')) {
    d.Ambient = Color3.fromRGB(205, 195, 185);
    d.LightColor = Color3.fromRGB(255, 244, 225);
    d.ZIndex = 2;
  }
  // Glossy sheen over the top half.
  const sheen = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.82, BorderSizePixel: 0, Size: new UDim2(1, 0, 0.45, 0), ZIndex: 3 }, b);
  corner(sheen, 12);
  make('UIGradient', { Rotation: 90, Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.2), new NumberSequenceKeypoint(1, 1)]) }, sheen);
  // The rarity on a dark tag, big enough to read at a glance (UI audit B13).
  const tag = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.1, BorderSizePixel: 0, Position: UDim2.fromOffset(5, 5), Size: UDim2.fromOffset(0, 20), AutomaticSize: Enum.AutomaticSize.X, ZIndex: 4 }, b);
  corner(tag, 10);
  make('UIPadding', { PaddingLeft: new UDim(0, 7), PaddingRight: new UDim(0, 7) }, tag);
  title(tag, { Text: RARITY_NAMES[it.rarity].upper(), AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: TYPE.small, TextColor3: tone.Lerp(new Color3(1, 1, 1), 0.45), ZIndex: 5 });
  // The name on a dark band along the foot.
  const band = make('Frame', { BackgroundColor3: Color3.fromRGB(36, 22, 14), BackgroundTransparency: 0.1, BorderSizePixel: 0, AnchorPoint: new Vector2(0, 1), Position: UDim2.fromScale(0, 1), Size: new UDim2(1, 0, 0, 28), ZIndex: 4 }, b);
  corner(band, 12);
  make('Frame', { BackgroundColor3: band.BackgroundColor3, BackgroundTransparency: band.BackgroundTransparency, BorderSizePixel: 0, Size: new UDim2(1, 0, 0, 12), ZIndex: 4 }, band);
  // Every name the same size, cut short with "..." when long (UI audit B11).
  body(band, { Text: it.name, Size: new UDim2(1, -10, 1, -6), Position: UDim2.fromOffset(5, 3), TextScaled: false, TextSize: 18, TextTruncate: Enum.TextTruncate.AtEnd, TextWrapped: false, TextColor3: C.light, ZIndex: 5 });
  if (!owned) {
    // Locked: dimmed, a padlock in the middle and how to get it underneath (UI audit B15).
    const lock = make('Frame', { BackgroundColor3: Color3.fromRGB(20, 12, 8), BackgroundTransparency: 0.45, Size: UDim2.fromScale(1, 1), ZIndex: 6 }, b);
    corner(lock, 12);
    const pad = drawIcon(lock, 'lock', 28, C.light, Color3.fromRGB(60, 44, 34));
    pad.Position = UDim2.fromScale(0.5, 0.36);
    const how = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.05, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0.36, 20), Size: UDim2.fromOffset(0, 20), AutomaticSize: Enum.AutomaticSize.X, ZIndex: 7 }, lock);
    corner(how, 10);
    make('UIPadding', { PaddingLeft: new UDim(0, 7), PaddingRight: new UDim(0, 7) }, how);
    title(how, { Text: unlockShort(it.id), AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: TYPE.min + 1, TextColor3: C.hay, ZIndex: 8 });
  }
  if (equipped) {
    // Wearing it: a thick gold edge and a WEARING band over the name, plain from across the grid (UI audit B14).
    const edge = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 7 }, b);
    corner(edge, 12);
    stroke(edge, C.hay, 4, 0).ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
    const on = make('Frame', { BackgroundColor3: C.hay, BorderSizePixel: 0, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -5, 0, 5), Size: UDim2.fromOffset(0, 20), AutomaticSize: Enum.AutomaticSize.X, ZIndex: 8 }, b);
    corner(on, 10);
    make('UIPadding', { PaddingLeft: new UDim(0, 7), PaddingRight: new UDim(0, 7) }, on);
    title(on, { Text: 'ON', AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: TYPE.min + 1, TextColor3: C.dark, TextStrokeTransparency: 1, ZIndex: 9 });
  } else if (fresh) {
    // Got it since you last looked (UI audit C44).
    const nw = make('Frame', { BackgroundColor3: C.barn, BorderSizePixel: 0, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -5, 0, 5), Size: UDim2.fromOffset(0, 20), AutomaticSize: Enum.AutomaticSize.X, ZIndex: 8 }, b);
    corner(nw, 10);
    make('UIPadding', { PaddingLeft: new UDim(0, 7), PaddingRight: new UDim(0, 7) }, nw);
    title(nw, { Text: 'NEW', AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: TYPE.min + 1, TextColor3: C.light, TextStrokeTransparency: 1, ZIndex: 9 });
  }
  return b;
}

// ---------------------------------------------------------------- live preview

/**
 * Your animal on a little stand, wearing what you have on: the Locker's try-on when the hero
 * stage isn't up (mid-match). Bright like the portraits: its own warm backdrop with a glow,
 * lit from the front, posed at rest (breathing and looking about) rather than in the model's
 * T-pose, and turning gently.
 */
class Preview {
  readonly frame: Frame;
  private readonly vp: ViewportFrame;
  private readonly world: WorldModel;
  private readonly back: UIGradient;
  private wear?: Wear;
  private rig?: AnimalRig;
  private animal?: AnimalId;
  private spin = 0;
  /** A move to show for a moment (UX audit P18). */
  pose?: { move: Move; until: number };

  constructor(parent: Instance, size: UDim2, pos: UDim2) {
    this.frame = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, Size: size, Position: pos, ClipsDescendants: true }, parent);
    corner(this.frame, 12);
    stroke(this.frame, C.hay, 2, 0.35);
    this.back = make('UIGradient', { Rotation: 90 }, this.frame);
    const glow = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.3, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.45), Size: UDim2.fromScale(1.1, 0.8) }, this.frame);
    corner(glow, 999);
    make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, 0.2), new NumberSequenceKeypoint(1, 1)]) }, glow);
    this.vp = make('ViewportFrame', {
      BackgroundTransparency: 1, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1),
      Ambient: Color3.fromRGB(200, 190, 180), LightColor: Color3.fromRGB(255, 244, 225), LightDirection: new Vector3(-0.3, -0.6, -1),
    }, this.frame);
    this.world = make('WorldModel', {}, this.vp);
    const cam = make('Camera', { FieldOfView: 26 }, this.vp);
    this.vp.CurrentCamera = cam;
  }

  step(dt: number): void {
    const a = player.GetAttribute('Animal');
    const animal = (typeIs(a, 'string') ? a : 'Chicken') as AnimalId;
    if (animal !== this.animal) this.build(animal);
    this.spin += dt * 0.5;
    const body = this.world.FindFirstChild('Body', true) as MeshPart | undefined;
    if (body) {
      const posed = this.pose && os.clock() < this.pose.until ? this.pose.move : undefined;
      this.rig?.step({ dt, velocity: posed === Move.Slide ? new Vector3(0, 0, -30) : Vector3.zero, move: posed ?? Move.Walk, grounded: posed !== Move.Jet, aimYaw: 0, aimPitch: 0, rootYaw: 0, dead: false });
      const pose = this.rig?.body ?? new CFrame();
      body.CFrame = new CFrame(0, body.Size.Y / 2, 0).mul(CFrame.Angles(0, math.pi + math.sin(this.spin) * 0.6, 0)).mul(pose);
      const cam = this.vp.CurrentCamera!;
      const h = body.Size.Y;
      // From the front (+Z), level with the chest.
      cam.CFrame = CFrame.lookAt(new Vector3(0, h * 0.6, h * 3.4), new Vector3(0, h * 0.52, 0));
    }
    this.wear?.step(dt);
  }

  private build(animal: AnimalId): void {
    this.animal = animal;
    this.wear?.destroy();
    this.wear = undefined;
    this.rig = undefined;
    this.world.ClearAllChildren();
    const [top, bottom] = HERO_BACKDROP[animal];
    this.back.Color = new ColorSequence(top, bottom);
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
    // A round stand of straw under the feet.
    const stand = make('Part', { Anchored: true, Shape: Enum.PartType.Cylinder, Size: new Vector3(0.6, mesh.Size.X * 1.4, mesh.Size.X * 1.4), CFrame: new CFrame(0, -0.3, 0).mul(CFrame.Angles(0, 0, math.pi / 2)), Color: Color3.fromRGB(176, 128, 84), Material: Enum.Material.Wood }, this.world);
    stand.Name = 'Stand';
    this.rig = new AnimalRig(animal, mesh, new CFrame(), 0);
    this.wear = Wear.forPlayer(mesh, animal, player);
  }
}

// ---------------------------------------------------------------- unboxing

function unbox(canvas: Frame, id: string, hold = 0): void {
  const it = item(id);
  // Opened in the lobby: it steps aside when PLAY takes you into the match.
  const fromLobby = lobbyStatus.open;
  // Skipped: the item in a corner note instead, so it isn't missed.
  if (it) reveal(canvas, it, hold, fromLobby ? () => !lobbyStatus.open : undefined, () => skipped(it));
}

// ---------------------------------------------------------------- pop-ups

function skipped(it: Item): void {
  toast(`NEW ${RARITY_NAMES[it.rarity].upper()}`, `${it.name}: wear it from the Locker`, rarityColor(it.rarity), (pic) => {
    rarityFrame(pic, it.rarity);
    itemIcon(pic, it, 48);
  });
}

function popups(canvas: Frame): void {
  // Corner notes go through the shared queue (UI audit B7), with the item's picture when there is one.
  toastHome(canvas);
  const note = (head: string, line: string, accent: Color3, it?: Item) =>
    toast(head, line, accent, it ? (pic) => {
      rarityFrame(pic, it.rarity);
      itemIcon(pic, it, 48);
    } : undefined);

  // The big level-up sign in the middle of the screen, with what the new level unlocked
  // (launch phase 8, item 21). Mid-match it waits for the match to end, so it never covers play.
  const showLevel = (level: number, unlocked: string, sacks: number) => {
    const it = unlocked !== '' ? item(unlocked) : undefined;
    const tall = it !== undefined || sacks > 0;
    // What the next level brings (UX audit P19).
    const nextTier = SEASON[tierAt(level + 1) - 1];
    const nextIt = nextTier?.item !== undefined ? item(nextTier.item) : undefined;
    const nextLine = nextTier && tierAt(level + 1) > tierAt(level)
      ? `Next level: ${nextIt ? nextIt.name : `${nextTier.sacks ?? 1} feed sack${(nextTier.sacks ?? 1) === 1 ? '' : 's'}`}`
      : '';
    const s = sign(canvas, { Size: UDim2.fromOffset(380, (tall ? 196 : 130) + (nextLine !== '' ? 26 : 0)), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.3), ZIndex: 30 }, 2);
    title(s, { Text: 'LEVEL UP!', TextColor3: C.hay, Size: new UDim2(1, -20, 0, 48), Position: UDim2.fromOffset(10, 12), ZIndex: 31 });
    title(s, { Text: `${level}`, Size: new UDim2(1, -20, 0, 54), Position: UDim2.fromOffset(10, 62), ZIndex: 31 });
    if (tall) {
      if (it) {
        const pic = make('Frame', { BackgroundColor3: Color3.fromRGB(236, 222, 196), Size: UDim2.fromOffset(52, 52), Position: UDim2.fromOffset(24, 126), ZIndex: 31 }, s);
        corner(pic, 8);
        rarityFrame(pic, it.rarity);
        itemIcon(pic, it, 52);
      }
      body(s, {
        Text: it ? `Unlocked: ${it.name}` : `Unlocked: ${sacks} feed sack${sacks === 1 ? '' : 's'}`,
        TextXAlignment: it ? Enum.TextXAlignment.Left : Enum.TextXAlignment.Center, Size: new UDim2(1, it ? -100 : -20, 0, 30),
        Position: UDim2.fromOffset(it ? 88 : 10, 138), ZIndex: 31,
      });
    }
    if (nextLine !== '')
      body(s, { Text: nextLine, TextColor3: C.hay, Size: new UDim2(1, -20, 0, 22), Position: new UDim2(0, 10, 1, -40), TextScaled: false, TextSize: 18, ZIndex: 31 });
    popIn(s);
    task.delay(tall ? 3.6 : 2.6, () => {
      tween(s, MOTION.FADE, { Position: UDim2.fromScale(0.5, 0.24) });
      task.delay(0.2, () => s.Destroy());
    });
  };
  const state = matchState();
  const waiting: [number, string, number][] = [];
  const inMatch = () => state.GetAttribute('phase') === 'live' && player.GetAttribute('InLobby') !== true;
  const levelUp = (level: number, unlocked: string, sacks: number) => {
    if (inMatch()) waiting.push([level, unlocked, sacks]);
    else showLevel(level, unlocked, sacks);
  };
  state.GetAttributeChangedSignal('phase').Connect(() => {
    if (inMatch()) return;
    // Only the highest level reached shows the big sign; every unlock is in the toasts.
    const last = waiting[waiting.size() - 1];
    waiting.clear();
    if (last) task.delay(1.5, () => showLevel(last[0], last[1], last[2]));
  });

  // The season's end (item 26): what this player earned in it.
  const seasonEnd = (level: number, tiers: number, earned: string[]) => {
    const s = sign(canvas, { Size: UDim2.fromOffset(560, 300), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.45), ZIndex: 30 }, 3);
    title(s, { Text: 'SEASON OVER!', TextColor3: C.hay, Size: new UDim2(1, -20, 0, 44), Position: UDim2.fromOffset(10, 14), ZIndex: 31 });
    body(s, { Text: `You reached level ${level} and tier ${tiers} of the season road.`, Size: new UDim2(1, -40, 0, 24), Position: UDim2.fromOffset(20, 64), ZIndex: 31 });
    const row = make('Frame', { BackgroundTransparency: 1, Size: new UDim2(1, -40, 0, 140), Position: UDim2.fromOffset(20, 100), ZIndex: 31 }, s);
    make('UIGridLayout', { CellSize: UDim2.fromOffset(52, 52), CellPadding: UDim2.fromOffset(8, 8) }, row);
    for (const id of earned) {
      const it = item(id);
      if (!it) continue;
      const pic = make('Frame', { BackgroundColor3: Color3.fromRGB(236, 222, 196), ZIndex: 31 }, row);
      corner(pic, 8);
      rarityFrame(pic, it.rarity);
      itemIcon(pic, it, 52);
    }
    body(s, { Text: `${earned.size()} rewards earned, all yours to keep.`, Size: new UDim2(1, -40, 0, 24), Position: UDim2.fromOffset(20, 252), ZIndex: 31 });
    const ok = button(s, { Text: 'NICE!', AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -16, 1, -14), Size: UDim2.fromOffset(110, 40), ZIndex: 32 }, C.reward);
    ok.Activated.Connect(() => s.Destroy());
    popIn(s);
  };

  remote('Reward').OnClientEvent.Connect((kind: unknown, a: unknown, b: unknown, c: unknown) => {
    if (kind === 'level' && typeIs(a, 'number')) levelUp(a, typeIs(b, 'string') ? b : '', typeIs(c, 'number') ? c : 0);
    else if (kind === 'seasonEnd' && typeIs(a, 'number') && typeIs(b, 'number') && typeIs(c, 'table')) seasonEnd(a, b, c as string[]);
    else if (kind === 'pack' && typeIs(a, 'string')) {
      const got = typeIs(b, 'table') ? (b as string[]) : [];
      note('THANK YOU!', got.size() > 0 ? `${a}: ${got.size()} new item${got.size() === 1 ? '' : 's'} in your locker` : `${a}: you had everything already`, C.reward, got[0] !== undefined ? item(got[0]) : undefined);
    } else if (kind === 'group' && typeIs(a, 'string')) note('GROUP MEMBER', `${item(a)?.name ?? 'A name card'} unlocked. Thanks for joining!`, C.hayDark, item(a));
    else if (kind === 'invite' && typeIs(a, 'number')) note('FRIEND BROUGHT!', `A friend you invited played a match: +${a} feed sack${a === 1 ? '' : 's'}`, C.reward);
    else if (kind === 'challenge' && typeIs(a, 'string')) note('CHALLENGE DONE', `${a}  +${b} XP`, C.reward);
    else if (kind === 'keepsake' && isWeaponId(a) && typeIs(b, 'number') && KEEPSAKES[b - 1]) {
      const [count, what] = KEEPSAKES[b - 1];
      note(`${WEAPONS[a].displayName.upper()}: ${count} KNOCKOUTS`, `${what === 'charm' ? 'A golden egg now hangs from it' : what === 'trim' ? 'Its card now has a gold trim' : 'A gold star now shows with your knockouts'}`, C.reward);
    } else if (kind === 'sackXp' && typeIs(a, 'number')) note('YOU HAVE EVERYTHING!', `No items left to find, so this sack gave +${a} XP`, C.reward);
    else if (kind === 'welcome')
      // Back on a new day (UX audit P22, P21): what's waiting.
      note('WELCOME BACK!', `New challenges are waiting${typeIs(a, 'number') && a > 0 ? `  ·  first win today: +${a} XP` : ''}`, C.reward);
    else if (kind === 'cprogress' && typeIs(a, 'string') && typeIs(b, 'number') && typeIs(c, 'number'))
      note(c - b === 1 ? 'ONE TO GO!' : 'CHALLENGE HALFWAY', `${a}: ${b}/${c}`, C.reward);
    else if (kind === 'tier' && typeIs(a, 'number')) {
      const it = typeIs(b, 'string') && b !== '' ? item(b) : undefined;
      const sacks = typeIs(c, 'number') ? c : 0;
      note(`SEASON ROAD ${a}`, it ? `${it.name} unlocked` : `${sacks} feed sack${sacks === 1 ? '' : 's'}`, C.hayDark, it);
    } else if (kind === 'round' && typeIs(a, 'table')) {
      let total = 0;
      const bits: string[] = [];
      for (const [name, n] of a as [string, number][]) {
        total += n;
        bits.push(`${name} ${n}`);
      }
      note(`+${total} XP`, bits.join('  ·  '), C.barn);
    }
  });
}



// ---------------------------------------------------------------- challenges

/** "in 5h 12m" / "in 3 days" until an os.time. */
function timeTo(t: number): string {
  const s = math.max(0, t - os.time());
  if (s >= 86400 * 2) return `in ${math.floor(s / 86400)} days`;
  const h = math.floor(s / 3600);
  return h > 0 ? `in ${h}h ${math.floor((s % 3600) / 60)}m` : `in ${math.max(1, math.floor(s / 60))}m`;
}

/** The reset as this player's own clock shows it (launch phase 8, item 22). */
function localTime(t: number, withDay: boolean): string {
  const d = DateTime.fromUnixTimestamp(t);
  return withDay ? d.FormatLocalTime('dddd LT', 'en-us') : d.FormatLocalTime('LT', 'en-us');
}

function challengeList(parent: Frame, v: ProfileView): void {
  const resets = resetTimes(os.time());
  // Each section's reset time on a clock chip beside its heading (UI audit C50).
  const clockChip = (text: string, x: number, y: number) => {
    const chip = make('Frame', { BackgroundColor3: C.pill, BorderSizePixel: 0, Position: UDim2.fromOffset(x, y), Size: UDim2.fromOffset(0, 26), AutomaticSize: Enum.AutomaticSize.X }, parent);
    corner(chip, 13);
    stroke(chip, C.hay, 1.5, 0.5);
    make('UIPadding', { PaddingLeft: new UDim(0, 30), PaddingRight: new UDim(0, 12) }, chip);
    const ic = drawIcon(chip, 'clock', 16, C.hay);
    ic.Position = new UDim2(0, -15, 0.5, 0);
    body(chip, { Text: text, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 26), TextSize: TYPE.small, TextColor3: C.light });
  };
  title(parent, { Text: "TODAY'S CHALLENGES", TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(330, 30), Position: UDim2.fromOffset(4, 0), TextColor3: C.hay });
  clockChip(`New ones at ${localTime(resets.daily, false)} (${timeTo(resets.daily)})`, 340, 2);
  // Close to the reset with some unfinished: say so (UX audit P11).
  const hoursLeft = (resets.daily - os.time()) / 3600;
  const unfinished = v.challenges.filter((c) => !c.done).size();
  const swapped = v.profile.rerollDay === v.profile.day;
  body(parent, {
    Text: hoursLeft <= 3 && unfinished > 0
      ? `Under ${math.ceil(hoursLeft)}h left: finish ${unfinished === 1 ? 'the last one' : `these ${unfinished}`} before new ones arrive!`
      : `Each gives XP towards your level and the season road.${swapped ? '' : ' Not keen on one? SWAP it, once a day.'}`,
    TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(900, 20), Position: UDim2.fromOffset(4, 34), TextColor3: hoursLeft <= 3 && unfinished > 0 ? C.hay : C.muted,
  });
  // A picture for each kind of challenge, so the rows aren't all the same (UI audit C49).
  const glyphFor = (text: string): GlyphId => {
    const t = text.lower();
    if (t.find('knock')[0] !== undefined) return 'crackedEgg';
    if (t.find('win')[0] !== undefined) return 'crown';
    if (t.find('fly')[0] !== undefined || t.find('jet')[0] !== undefined) return 'jetpack';
    if (t.find('assist')[0] !== undefined || t.find('heal')[0] !== undefined) return 'heart';
    if (t.find('objective')[0] !== undefined || t.find('flag')[0] !== undefined) return 'flag';
    if (t.find('play')[0] !== undefined || t.find('match')[0] !== undefined) return 'clock';
    return 'egg';
  };
  const row = (c: ProfileView['challenges'][number], y: number, daily = false) => {
    // Gold while under way, green once done (UI audit C48).
    const t = ticket(parent, { Size: new UDim2(1, -20, 0, 70), Position: UDim2.fromOffset(10, y) }, c.done ? C.reward : C.hay);
    const ic = glyphIcon(glyphFor(c.text), 48, t, c.done ? C.reward : C.hay);
    // Done shows as a tick too, not by colour alone (UI audit A26).
    if (c.done) {
      const tick = make('Frame', { BackgroundColor3: C.good, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(1, -4, 1, -4), Size: UDim2.fromOffset(22, 22), ZIndex: ic.ZIndex + 3 }, ic);
      corner(tick, 11);
      stroke(tick, C.dark, 1.5);
      drawIcon(tick, 'check', 14, C.light, C.good);
    }
    ic.Position = UDim2.fromOffset(22, 11);
    title(t, { Text: c.text, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.light, TextStrokeTransparency: 1, Size: new UDim2(1, -380, 0, c.where !== undefined ? 22 : 28), Position: UDim2.fromOffset(84, c.where !== undefined ? 4 : 6) });
    // Where it can be done, when that's not everywhere (UX audit P10).
    if (c.where !== undefined) {
      body(t, { Text: c.where, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.muted, TextSize: 14, TextScaled: false, TextTruncate: Enum.TextTruncate.AtEnd, Size: new UDim2(1, -380, 0, 16), Position: UDim2.fromOffset(84, 26) });
      tooltip(t, c.where);
    }
    // One swap a day for a challenge you don't fancy (UX audit P9).
    if (daily && !c.done && !swapped) {
      const swap = button(t, { Text: 'SWAP', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -150, 0, 8), Size: UDim2.fromOffset(84, 28), TextScaled: false, TextSize: 15 }, C.secondary);
      tooltip(swap, 'Trade this one for a different challenge. You get one swap a day.');
      swap.Activated.Connect(() => remote('Reroll').FireServer(c.id));
    }
    // A track you can see even at nothing done (UI audit B5).
    bar(t, { Size: new UDim2(1, -260, 0, 14), Position: UDim2.fromOffset(84, 44) }, c.done ? C.reward : C.hay, c.progress / math.max(c.goal, 1));
    body(t, { Text: c.done ? 'Done!' : `${math.floor(c.progress)} / ${c.goal}`, Size: UDim2.fromOffset(120, 22), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -20, 0, 40), TextColor3: C.cream });
    title(t, { Text: `+${c.xp} XP`, Size: UDim2.fromOffset(120, 28), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -20, 0, 6), TextColor3: C.hay, TextStrokeTransparency: 1 });
  };
  v.challenges.forEach((c, i) => row(c, 64 + i * 78, true));
  // This week's (item 23): bigger goals for anyone who can't play every day.
  const wy = 64 + v.challenges.size() * 78 + 6;
  title(parent, { Text: "THIS WEEK'S CHALLENGES", TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(330, 28), Position: UDim2.fromOffset(4, wy), TextColor3: C.hay });
  clockChip(`New ones ${localTime(resets.weekly, true)} (${timeTo(resets.weekly)})`, 340, wy + 1);
  (v.weekly ?? []).forEach((c, i) => row(c, wy + 36 + i * 78));
}

// ---------------------------------------------------------------- the locker

type Tab = 'LOCKER' | 'SEASON' | 'CHALLENGES' | 'STATS' | 'STORE';

export function startLocker(): void {
  const canvas = screen('Locker', LAYER.locker);
  // Pop-ups and the unboxing draw on their own layer, above every menu and the news board (UI audit C58).
  const rewards = screen('Rewards', LAYER.rewards);
  popups(rewards);

  const open = button(canvas, { Text: 'LOCKER', Size: UDim2.fromOffset(100, 40), Position: UDim2.fromOffset(56, 10), TextColor3: C.light }, C.wood);
  // Your level, on the button's corner and clear of its lettering (UI audit C14); the button's
  // padding shifts children in, hence the offsets.
  const lvlText = badge(open, '1');
  cornerButtons.push(open);
  tooltip(open, () => (view ? `Level ${view.level}: your cosmetics, season road, challenges and store` : ''));

  const panel = sign(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(1120, 640), Visible: false }, 7);
  backdrop(panel);
  const close = closeButton(panel, { Position: new UDim2(1, -12, 0, 12) }, () => toggle());

  // Header: tabs, level and XP, feed sacks.
  let tab: Tab = 'LOCKER';
  // Five tabs to the left of the level: widths to fit each word.
  const tabs = tabBar<Tab>(panel, UDim2.fromOffset(20, 14), [
    { key: 'LOCKER', label: 'LOCKER', width: 84 }, { key: 'SEASON', label: 'SEASON', width: 84 },
    { key: 'CHALLENGES', label: 'CHALLENGES', width: 108 }, { key: 'STATS', label: 'STATS', width: 74 },
    { key: 'STORE', label: 'STORE', width: 74 },
  ], 40, (t) => {
    tab = t;
    build();
  });
  // LB and RB step through the tabs on a controller (UI audit E24), starting on the open one (E22).
  const TABS: Tab[] = storeOpen() ? ['LOCKER', 'SEASON', 'CHALLENGES', 'STATS', 'STORE'] : ['LOCKER', 'SEASON', 'CHALLENGES', 'STATS'];
  const storeTabButton = tabs.buttons.get('STORE');
  if (storeTabButton && !storeOpen()) storeTabButton.Visible = false;
  padTabs.set('Locker', (dir) => {
    tab = TABS[(TABS.indexOf(tab) + dir + TABS.size()) % TABS.size()];
    build();
  });
  // Level and feed sacks each on a small plate of their own (UI audit C39).
  const levelPlate = plate(panel, { Position: UDim2.fromOffset(484, 10), Size: UDim2.fromOffset(270, 52) }, undefined);
  const lvl = title(levelPlate, { Text: 'LEVEL 1', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(110, 24), Position: UDim2.fromOffset(18, 4), TextColor3: C.hay });
  const xpBar = bar(levelPlate, { Size: UDim2.fromOffset(236, 10), Position: UDim2.fromOffset(18, 34) });
  const xpText = body(levelPlate, { Text: '', TextXAlignment: Enum.TextXAlignment.Right, Size: UDim2.fromOffset(120, 18), Position: UDim2.fromOffset(134, 8), TextSize: TYPE.small, TextColor3: C.light });
  const sackPlate = plate(panel, { Position: UDim2.fromOffset(766, 10), Size: UDim2.fromOffset(290, 52) }, undefined);
  const sacks = title(sackPlate, { Text: '🌾 × 0', Size: UDim2.fromOffset(100, 34), Position: UDim2.fromOffset(18, 9), TextColor3: C.light });
  // The main action on this plate, in the main-button gold (UI audit C41).
  const openSack = button(sackPlate, { Text: 'OPEN SACK', AnchorPoint: new Vector2(1, 0.5), Size: UDim2.fromOffset(150, 40), Position: new UDim2(1, -6, 0.5, 0) }, C.hay);
  openSack.Activated.Connect(() => {
    if (view && view.profile.sacks > 0) remote('OpenSack').FireServer();
  });

  // Feed sack odds, always on show (item 173): sacks are only earned, never sold, but the odds
  // are still printed.
  // What's left to find, and that a sack never repeats (UX audit P3, P5).
  const odds = body(panel, {
    Text: '',
    Size: UDim2.fromOffset(700, 18), Position: UDim2.fromOffset(356, 64), TextSize: TYPE.small, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Right,
  });
  tooltip(odds, `A sack only holds items you don't have yet. Once you have them all, a sack gives ${SACK_XP} XP instead.`);
  const content = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(20, 86), Size: new UDim2(1, -40, 1, -104) }, panel);

  // Locker tab parts that live between rebuilds.
  let slot: Slot = 'hat';
  let preview: Preview | undefined;

  // The try-on window (see build): the sign's own boards hide (its rim and nails stay), and boards are laid
  // round the window instead, so the stage shows through it.
  const stage = heroStage();
  let stageFraming: typeof stage.framing | undefined;
  const boards: Frame[] = [];
  const signParts = panel.GetChildren().filter((c) => c.Name === 'Seam' || c.IsA('UIGradient'));
  const stageMode = (on: boolean) => {
    if (!on && stageFraming !== undefined) {
      if (stage.framing === 'window') stage.framing = stageFraming;
      stage.window = undefined;
      stageFraming = undefined;
    } else if (on && stageFraming === undefined) stageFraming = stage.framing === 'window' ? 'lobby' : stage.framing;
    panel.BackgroundTransparency = on ? 1 : 0;
    for (const c of signParts) {
      if (c.IsA('GuiObject')) c.Visible = !on;
      else if (c.IsA('UIGradient')) c.Enabled = !on;
    }
    if (on && boards.size() === 0) {
      // Header across the top, the slots and items to the right, and a sill under the window.
      const header = sign(panel, { Name: 'Board', Size: new UDim2(1, 0, 0, 72), ZIndex: 0 }, 1);
      const right = sign(panel, { Name: 'Board', Position: UDim2.fromOffset(328, 64), Size: new UDim2(1, -328, 1, -64), ZIndex: 0 }, 3);
      const sill = sign(panel, { Name: 'Board', Position: UDim2.fromOffset(0, 498), Size: UDim2.fromOffset(340, 142), ZIndex: 0 }, 1);
      const left = sign(panel, { Name: 'Board', Position: UDim2.fromOffset(0, 64), Size: UDim2.fromOffset(20, 440), ZIndex: 0 }, 1);
      for (const b of [header, right, sill, left]) {
        for (const d of b.GetDescendants()) if (d.IsA('UIStroke')) d.Enabled = false;
        for (const d of b.GetChildren()) if (d.Name === 'Nail') d.Destroy();
        boards.push(b);
      }
    }
    for (const b of boards) b.Visible = on;
  };

  const header = () => {
    if (!view) return;
    lvl.Text = `LEVEL ${view.level}`;
    lvlText.Text = `${view.level}`;
    xpBar.set(view.into / math.max(view.need, 1));
    xpText.Text = `${view.into} / ${view.need} XP`;
    sacks.Text = `🌾 × ${view.profile.sacks}`;
    const have = new Set(view.profile.owned);
    const left = ITEMS.filter((i) => !i.starter && !have.has(i.id)).size();
    odds.Text = `${left > 0 ? `${left} items left to find, never a repeat` : 'You have every item!'}  ·  Odds: ${RARITY_NAMES.map((n, i) => `${n} ${RARITY_ODDS[i]}%`).join(' · ')}`;
    // No sacks: the button is there but plainly off (UI audit A14).
    setDisabled(openSack, view.profile.sacks <= 0);
    tabs.select(tab);
    for (const [k, b] of tabs.buttons) b.SetAttribute('PadFirst', k === tab);
  };

  let grid: ScrollingFrame | undefined;
  let gridSlot: Slot | undefined;
  // Items got since you last looked at their slot (UI audit C44); what you owned when the game
  // started counts as seen.
  let seen: Set<string> | undefined;
  // Show every item, or only the ones you own (UI audit C43).
  let ownedOnly = false;
  // Picking which outfit to save into.
  let saving = false;
  // Something new somewhere in the Locker: a dot on its tab too (UX audit P15).
  const lockerDot = () => {
    const b = tabs.buttons.get('LOCKER');
    if (!b) return;
    b.FindFirstChild('NewDot')?.Destroy();
    if (!view || !seen) return;
    const known = seen;
    if (!view.profile.owned.some((id) => !known.has(id))) return;
    const dot = make('Frame', { Name: 'NewDot', BackgroundColor3: C.barn, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(1, -4, 0, 2), Size: UDim2.fromOffset(12, 12), ZIndex: b.ZIndex + 3 }, b);
    corner(dot, 6);
    stroke(dot, C.light, 1.5);
  };
  const build = () => {
    header();
    // Keep the item list where it was when equipping rebuilds it (UI audit B21).
    const restore = gridSlot === slot && tab === 'LOCKER' ? keepScroll(grid) : undefined;
    grid = undefined;
    content.ClearAllChildren();
    preview = undefined;
    stageMode(false);
    if (!view) {
      body(content, { Text: 'Loading your locker…', Size: UDim2.fromOffset(400, 30), TextColor3: C.cream });
      return;
    }
    if (tab === 'SEASON') return seasonRoad(content, view);
    if (tab === 'CHALLENGES') return challengeList(content, view);
    if (tab === 'STATS') return statsTab(content, view);
    if (tab === 'STORE') return storeTab(content, view);

    // Try-on on the left. In the lobby the hero stage is already up behind the menus, so the
    // panel opens a window onto it and your animal stands there at full game quality, wearing
    // what you pick; mid-match it's a small live preview instead.
    if (stage && pickerStatus.open) {
      stageMode(true);
      const win = make('Frame', { Name: 'Window', BackgroundTransparency: 1, Size: UDim2.fromOffset(300, 420) }, content);
      corner(win, 12);
      stroke(win, C.hay, 2, 0.35);
      stage.window = win;
      stage.framing = 'window';
      // Hats and faces: the window closes in on the head (UI audit C37).
      stage.windowFocus = slot === 'hat' || slot === 'face' ? 'head' : 'body';
    } else preview = new Preview(content, UDim2.fromOffset(300, 420), UDim2.fromOffset(0, 0));
    // See your look in action, not just standing (UX audit P18).
    const small = preview;
    ([['FLY', Move.Jet], ['SLIDE', Move.Slide]] as const).forEach(([word, move], i) => {
      const b = button(content, { Text: word, Size: UDim2.fromOffset(90, 30), Position: UDim2.fromOffset(10 + i * 98, 380), TextScaled: false, TextSize: 15, ZIndex: 8 }, C.secondary);
      tooltip(b, `Show your look ${word === 'FLY' ? 'flying' : 'sliding'}`);
      b.Activated.Connect(() => {
        const pose = { move, until: os.clock() + 2.5 };
        if (small) small.pose = pose;
        else if (stage) stage.pose = pose;
      });
    });
    // Your player card, labelled so it doesn't read as an error box (UI audit C38).
    body(content, { Text: 'YOUR CARD', Position: UDim2.fromOffset(2, 424), Size: UDim2.fromOffset(200, 18), TextSize: TYPE.small, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left });
    const card = cardFrame(content, view.profile.equipped.card ?? defaultItem('card'), { Size: UDim2.fromOffset(300, 70), Position: UDim2.fromOffset(0, 444) });
    corner(card, 10);
    stroke(card, C.cream, 3);
    title(card, { Text: player.DisplayName, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -70, 0, 34), Position: UDim2.fromOffset(12, 6), ZIndex: 5 });
    title(card, { Text: `LEVEL ${view.level}`, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -70, 0, 20), Position: UDim2.fromOffset(12, 42), TextColor3: C.hay, ZIndex: 5 });

    const owned = new Set(view.profile.owned);
    if (!seen) seen = new Set(view.profile.owned);
    const known = seen;
    // The slots as two rows of tabs over the items (UI audit C34), leaving the grid the width.
    SLOTS.forEach((s, i) => {
      const b = button(content, { Text: SLOT_NAMES[s].upper(), Size: UDim2.fromOffset(121, 34), Position: UDim2.fromOffset(316 + (i % 6) * 127, math.floor(i / 6) * 40) }, C.secondary);
      // One size for every slot name, not each scaled to fit (long ones would shrink).
      b.TextScaled = false;
      b.TextSize = 15;
      b.SetAttribute('Sound', 'tab');
      setSelected(b, s === slot);
      // Something new in it: a red dot.
      if (s !== slot && itemsIn(s).some((it) => owned.has(it.id) && !known.has(it.id))) {
        const dot = make('Frame', { BackgroundColor3: C.barn, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(1, 4, 0, -2), Size: UDim2.fromOffset(12, 12), ZIndex: b.ZIndex + 3 }, b);
        corner(dot, 6);
        stroke(dot, C.light, 1.5);
      }
      b.Activated.Connect(() => {
        slot = s;
        build();
      });
    });
    const all = itemsIn(slot);
    const mine = all.filter((it) => owned.has(it.id));
    // Saved looks (UX audit P17): click one to put it on; SAVE, then a number, keeps what you wear now.
    const outfits = view.profile.outfits;
    const saveBtn = button(content, { Text: saving ? 'CANCEL' : 'SAVE LOOK', Size: UDim2.fromOffset(100, 30), Position: UDim2.fromOffset(450, 82), TextScaled: false, TextSize: 14 }, saving ? C.hay : C.secondary);
    tooltip(saveBtn, 'Save what you have on now as an outfit');
    saveBtn.Activated.Connect(() => {
      saving = !saving;
      build();
    });
    for (let i = 1; i <= OUTFITS; i++) {
      const has = (outfits[i - 1] ?? '') !== '';
      const ob = button(content, { Text: saving ? `SAVE ${i}` : `OUTFIT ${i}`, Size: UDim2.fromOffset(92, 30), Position: UDim2.fromOffset(456 + i * 98, 82), TextScaled: false, TextSize: 14 }, saving ? C.hay : C.secondary);
      if (!saving && !has) setDisabled(ob, true);
      tooltip(ob, saving ? `Save your look as outfit ${i}` : has ? `Put on outfit ${i}` : 'Empty: use SAVE LOOK first');
      ob.Activated.Connect(() => {
        if (!saving && !has) return;
        remote('Outfit').FireServer(saving ? 'save' : 'wear', i);
        play('equip');
        toast(saving ? 'LOOK SAVED' : 'OUTFIT ON', `Outfit ${i}`, C.hay);
        saving = false;
        build();
      });
    }
    body(content, { Text: `${mine.size()} of ${all.size()} owned`, Position: UDim2.fromOffset(318, 84), Size: UDim2.fromOffset(126, 26), TextSize: TYPE.small, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left });
    const filter = tabBar<'all' | 'owned'>(content, new UDim2(1, -216, 0, 82), [{ key: 'all', label: 'ALL', width: 100 }, { key: 'owned', label: 'OWNED', width: 100 }], 30, (k) => {
      ownedOnly = k === 'owned';
      build();
    }, 6, 14);
    filter.select(ownedOnly ? 'owned' : 'all');

    // The items in this slot: six across, filling the width (UI audit C35).
    const list = make('ScrollingFrame', {
      BackgroundColor3: C.pill, BackgroundTransparency: 0.4, BorderSizePixel: 0, Position: UDim2.fromOffset(316, 118), Size: new UDim2(1, -316, 1, -118),
      CanvasSize: UDim2.fromOffset(0, 0), AutomaticCanvasSize: Enum.AutomaticSize.Y,
    }, content);
    grid = list;
    gridSlot = slot;
    corner(list, 10);
    scrollArea(list, C.pill);
    restore?.(list);
    make('UIPadding', { PaddingTop: new UDim(0, 12), PaddingLeft: new UDim(0, 12), PaddingRight: new UDim(0, 12), PaddingBottom: new UDim(0, 12) }, list);
    make('UIGridLayout', { CellSize: UDim2.fromOffset(110, 148), CellPadding: UDim2.fromOffset(12, 12), SortOrder: Enum.SortOrder.LayoutOrder }, list);
    const on = view.profile.equipped[slot] ?? defaultItem(slot);
    const shown = ownedOnly ? mine : all;
    // Nothing to show: say why, and where to get some (UI audit C36).
    if (shown.size() === 0)
      // On the panel over the grid, not in it, so the grid layout doesn't make it a cell.
      emptyState(content, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 158, 0, 200), Size: UDim2.fromOffset(520, 90), ZIndex: list.ZIndex + 2 },
        `NO ${SLOT_NAMES[slot].upper()} YET`, 'Earn them on the season road or in feed sacks.');
    shown.forEach((it, i) => {
      const c = itemCard(list, it, 110, 148, owned.has(it.id), it.id === on, owned.has(it.id) && !known.has(it.id));
      tooltip(c, () => (owned.has(it.id) ? (it.id === on ? `${it.name}: wearing it` : `${it.name}: click to wear`) : `${it.name}: ${unlockHint(it.id)}`));
      c.LayoutOrder = (owned.has(it.id) ? 0 : 100) + it.rarity * 20 + i;
      c.Activated.Connect(() => {
        if (!owned.has(it.id)) return;
        remote('Equip').FireServer(it.slot, it.id);
        play('equip');
        // Plain confirmation that it's on (UI audit C42).
        popIn(c);
        if (it.id !== on) toast('EQUIPPED', it.name, C.hay);
        if (it.slot === 'emote') remote('Emote').FireServer(it.id);
      });
    });
    // Looking at a slot marks what's in it as seen (the NEW tags stay up while you look).
    for (const it of mine) known.add(it.id);
    lockerDot();
  };

  const toggle = () => {
    lockerStatus.open = !lockerStatus.open;
    panel.Visible = lockerStatus.open;
    if (lockerStatus.open) {
      build();
      popIn(panel);
    } else stageMode(false);
  };
  open.Activated.Connect(toggle);
  void close;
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
      if (name === 'DevUnbox' && typeIs(v, 'string')) unbox(rewards, v.split(':')[0], v.find('slow')[0] !== undefined ? 8 : 0);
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

  let remindedDay = -1;
  remote('Profile').OnClientEvent.Connect((v: unknown) => {
    view = v as ProfileView;
    onProfile(view);
    header();
    if (lockerStatus.open) build();
    else lockerDot();
    // Unfinished challenges with under three hours to go: one reminder a day (UX audit P11).
    const left = (resetTimes(os.time()).daily - os.time()) / 3600;
    const todo = view.challenges.filter((c) => !c.done).size();
    if (left <= 3 && todo > 0 && remindedDay !== view.profile.day) {
      remindedDay = view.profile.day;
      toast('CHALLENGES ENDING', `${todo} left today, new ones in ${math.max(1, math.ceil(left))}h`, C.reward);
    }
    listeners.forEach((f) => f());
  });
  remote('Unboxed').OnClientEvent.Connect((id: unknown) => {
    if (typeIs(id, 'string')) unbox(rewards, id);
  });

  // The emote key plays what you have in the emote slot. Mid-fight it waits, and says so (UX audit M23).
  let emotedAt = -99;
  onAction('emote', () => {
    const hit = player.GetAttribute(COMBAT_AT);
    const fighting = typeIs(hit, 'number') && Workspace.GetServerTimeNow() - hit < 2.5;
    if (fighting && player.GetAttribute('InLobby') !== true) return toast('NOT MID-FIGHT', 'Emotes leave you open. Try again once the shooting stops.', C.warn);
    if (os.clock() - emotedAt < 1) return;
    emotedAt = os.clock();
    const v = player.GetAttribute('Cos_emote');
    remote('Emote').FireServer(typeIs(v, 'string') ? v : defaultItem('emote'));
  });

  RunService.RenderStepped.Connect((dt) => preview?.step(dt));
}
