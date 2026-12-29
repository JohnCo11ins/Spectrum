import { RunService, Workspace } from '@rbxts/services';
import { GROUP_ITEM, PREMIUM_ROAD, RARITY_NAMES, RARITY_RGB, SEASON, SLOT_NAMES, tierAt, type Item, type Rarity } from 'shared/cosmetics';
import { GROUP_ID, PACKS, PASSES } from 'shared/store';
import { itemIcon } from '../cosmetics/icons';
import { latestProfile } from '../onboarding';
import { drawIcon } from './draw';
import { C, TYPE, body, calmUi, corner, make, onScreen, stroke, title, phoneMenus } from './style';

/** Cosmetic items as cards, and how each one is got: shared by the Locker, the store and the rewards. */

export const rarityColor = (r: Rarity) => Color3.fromRGB(RARITY_RGB[r][0], RARITY_RGB[r][1], RARITY_RGB[r][2]);

export interface CardState {
  owned: boolean;
  on: boolean;
  fresh: boolean;
  favourite: boolean;
  trying: boolean;
}

export interface ItemCard {
  button: TextButton;
  item: Item;
  /** Redraw only what changes: worn, new, favourite, locked, being tried on. */
  mark: (s: CardState) => void;
}

/** A rarity frame: a coloured edge, and a slow shine on the rare ones. */
export function rarityFrame(f: GuiObject, r: Rarity): void {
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

export const goldenOnSale = () => PASSES.some((p) => p.key === 'seasonPass' && p.id !== 0);
/** Anything in the store can be bought (UX audit P1): otherwise the tab stays hidden. */
export const storeOpen = () => (RunService.IsStudio() && Workspace.GetAttribute('DevStore') === true) || PASSES.some((p) => p.id !== 0) || PACKS.some((p) => p.id !== 0);

/** How a locked item is got (UI audit B15): the season road step, a store pack, the group, or feed sacks. */
export function unlockHint(id: string): string {
  const free = SEASON.find((t) => t.item === id);
  // How close you are, not just where (UX audit P14).
  const view = latestProfile.view;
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
export function itemCard(parent: Instance, it: Item, w: number, h: number): ItemCard {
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
  body(band, { Text: it.name, Size: new UDim2(1, -10, 1, -6), Position: UDim2.fromOffset(5, 3), TextScaled: false, TextSize: phoneMenus() ? 14 : 18, TextTruncate: Enum.TextTruncate.AtEnd, TextWrapped: false, TextColor3: C.light, ZIndex: 5 });
  // What can change while you look at it is drawn apart, so equipping touches only the old and the
  // new tile (AAA audit 9.4).
  let marks: Frame | undefined;
  let shown = '';
  const chipTag = (root: Frame, text: string, fill: Color3, ink: Color3, right: boolean, y: number) => {
    const f = make('Frame', { BackgroundColor3: fill, BorderSizePixel: 0, AnchorPoint: new Vector2(right ? 1 : 0.5, 0), Position: right ? new UDim2(1, -5, 0, y) : new UDim2(0.5, 0, 0, y), Size: UDim2.fromOffset(0, 20), AutomaticSize: Enum.AutomaticSize.X, ZIndex: 8 }, root);
    corner(f, 10);
    make('UIPadding', { PaddingLeft: new UDim(0, 7), PaddingRight: new UDim(0, 7) }, f);
    title(f, { Text: text, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: TYPE.min + 1, TextColor3: ink, TextStrokeTransparency: 1, ZIndex: 9 });
  };
  const mark = (s: CardState) => {
    const key = `${s.owned}${s.on}${s.fresh}${s.favourite}${s.trying}`;
    if (key === shown) return;
    shown = key;
    marks?.Destroy();
    const root = make('Frame', { Name: 'Marks', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 6 }, b);
    marks = root;
    if (!s.owned) {
      // Locked: dimmed, with a padlock and how to get it (UI audit B15). Being tried on, it's shown plainly.
      if (!s.trying) {
        const lock = make('Frame', { BackgroundColor3: Color3.fromRGB(20, 12, 8), BackgroundTransparency: 0.5, Size: UDim2.fromScale(1, 1), ZIndex: 6 }, root);
        corner(lock, 12);
        drawIcon(lock, 'lock', 28, C.light, Color3.fromRGB(60, 44, 34)).Position = UDim2.fromScale(0.5, 0.36);
      }
      chipTag(root, s.trying ? 'TRYING ON' : unlockShort(it.id), s.trying ? C.sky : C.pill, s.trying ? C.dark : C.hay, false, math.floor(h * 0.36) + 20);
    }
    if (s.on || s.trying) {
      const edge = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 7 }, root);
      corner(edge, 12);
      stroke(edge, s.on ? C.hay : C.sky, 4, 0).ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
    }
    // Wearing it (UI audit B14), or got since you last looked (C44).
    if (s.on) chipTag(root, 'ON', C.hay, C.dark, true, 29);
    else if (s.fresh) chipTag(root, 'NEW', C.barn, C.light, true, 29);
    if (s.favourite) {
      const f = make('Frame', { BackgroundColor3: C.pill, BorderSizePixel: 0, AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -5, 1, -32), Size: UDim2.fromOffset(24, 24), ZIndex: 8 }, root);
      corner(f, 12);
      drawIcon(f, 'favourite', 16, C.hay).ZIndex = 9;
    }
  };
  return { button: b, item: it, mark };
}
