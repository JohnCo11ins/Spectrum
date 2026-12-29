import { MarketplaceService, Players, RunService, Workspace } from '@rbxts/services';
import { PREMIUM_ROAD, item, type ProfileView, type Rarity } from 'shared/cosmetics';
import { PACKS, PASSES } from 'shared/store';
import { C, TYPE, body, button, corner, make, plate, setSelected, stroke, title, phoneMenus } from './style';
import { drawIcon } from './draw';
import { rarityColor } from './itemcard';
import type { Showroom } from './showroom';
import { play } from '../sound';
import { scrollArea, toast, tooltip } from './kit';
import { itemIcon } from '../cosmetics/icons';

/**
 * The store tab in the Locker (launch phase 8, items 168 to 173). Every price comes from Roblox
 * and is shown on the button before anything is bought; Roblox's own window then asks to confirm.
 * Everything here is cosmetic, each pack lists exactly what it holds, and feed sacks (the random
 * draw) aren't sold.
 */
const player = Players.LocalPlayer;
const prices = new Map<string, number | false>();

// After Roblox's window closes, say plainly what happened (UX audit R7, R8).
MarketplaceService.PromptGamePassPurchaseFinished.Connect((who, id, bought) => {
  if (who !== player) return;
  const pass = PASSES.find((p) => p.id === id);
  if (bought) toast('THANK YOU!', `${pass?.name ?? 'Your pass'} is yours: it's on now`, C.reward);
  else toast('NOT BOUGHT', 'Nothing was bought and no Robux were spent', C.muted);
});
MarketplaceService.PromptProductPurchaseFinished.Connect((userId, id, bought) => {
  if (userId !== player.UserId) return;
  const pack = PACKS.find((p) => p.id === id);
  if (bought) toast('PAYMENT DONE', `Adding the ${pack?.name ?? 'pack'} to your locker...`, C.reward);
  else toast('NOT BOUGHT', 'Nothing was bought and no Robux were spent', C.muted);
});

function priceOf(id: number, kind: Enum.InfoType): number | false | undefined {
  const key = `${kind.Name}${id}`;
  if (prices.has(key)) return prices.get(key);
  prices.set(key, false);
  const [ok, info] = pcall(() => MarketplaceService.GetProductInfo(id, kind));
  const robux = ok && typeIs(info, 'table') ? (info as { PriceInRobux?: number }).PriceInRobux : undefined;
  prices.set(key, typeIs(robux, 'number') ? robux : false);
  return prices.get(key);
}

function buyButton(parent: Instance, id: number, kind: Enum.InfoType, owned: boolean, at: UDim2): void {
  // Owned or not on sale yet: a flat grey tag, not a button that looks pressable (UI audit C55).
  if (owned || id === 0) {
    const tag = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.2, BorderSizePixel: 0, Size: UDim2.fromOffset(170, 32), Position: at.add(UDim2.fromOffset(0, 4)), AnchorPoint: new Vector2(1, 0) }, parent);
    corner(tag, 16);
    stroke(tag, owned ? C.good : C.muted, 1.5, 0.4);
    title(tag, { Text: owned ? 'OWNED' : 'COMING SOON', Size: UDim2.fromScale(1, 1), TextScaled: false, TextSize: TYPE.small, TextColor3: owned ? C.good : C.muted, TextStrokeTransparency: 1 });
    return;
  }
  const b = button(parent, { Text: '…', Size: UDim2.fromOffset(170, 40), Position: at, AnchorPoint: new Vector2(1, 0), TextSize: 18 }, C.hay);
  task.spawn(() => {
    const p = priceOf(id, kind);
    if (b.Parent) b.Text = typeIs(p, 'number') ? `BUY  ${p} Robux` : 'BUY';
  });
  b.Activated.Connect(() => {
    if (kind === Enum.InfoType.GamePass) MarketplaceService.PromptGamePassPurchase(player, id);
    else MarketplaceService.PromptProductPurchase(player, id);
  });
}

/**
 * Big cards, each with large pictures, exactly what's inside in words, the price, and a button to
 * see it all on your hero first (AAA audit 9.20). `room` is the window your hero stands in.
 */
export function storeTab(parent: Frame, v: ProfileView, room: Showroom): void {
  const ph = phoneMenus();
  const x0 = room.w + (ph ? 12 : 16);
  const all = RunService.IsStudio() && Workspace.GetAttribute('DevStore') === true;
  // On a phone the promise takes the heading's place: the tab already says STORE.
  if (!ph) title(parent, { Text: 'FARM STORE', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(400, 30), Position: UDim2.fromOffset(x0, 0), TextColor3: C.hay });
  // The packs' shared promise said once, under your hero (UI audit C56).
  body(parent, {
    Text: 'Looks only: nothing here makes you stronger. A pack holds exactly what it lists, never a random draw. Feed sacks are never sold.',
    TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, TextWrapped: true, TextScaled: false, TextSize: TYPE.small,
    Size: ph ? new UDim2(1, -x0, 0, 36) : UDim2.fromOffset(room.w, 80), Position: ph ? UDim2.fromOffset(x0, 0) : UDim2.fromOffset(2, room.h + 10), TextColor3: C.cream,
  });
  room.caption({ name: 'YOUR LOOK', line: 'Press TRY ON to see a pack on your hero.' });
  const list = make('ScrollingFrame', {
    BackgroundTransparency: 1, BorderSizePixel: 0, Position: UDim2.fromOffset(x0, ph ? 36 : 38), Size: new UDim2(1, -x0, 1, ph ? -36 : -38),
    CanvasSize: UDim2.fromOffset(0, 0), AutomaticCanvasSize: Enum.AutomaticSize.Y,
  }, parent);
  scrollArea(list, undefined, true);
  make('UIPadding', { PaddingTop: new UDim(0, 4), PaddingLeft: new UDim(0, 4), PaddingBottom: new UDim(0, 8) }, list);
  make('UIGridLayout', { CellSize: ph ? UDim2.fromOffset(464, 232) : UDim2.fromOffset(364, 282), CellPadding: UDim2.fromOffset(14, 14), SortOrder: Enum.SortOrder.LayoutOrder }, list);
  const have = new Set(v.profile.owned);
  let order = 0;
  const tryButtons: TextButton[] = [];
  const card = (name: string, blurb: string, ids: string[], contents: string, id: number, kind: Enum.InfoType, owned: boolean) => {
    const t = plate(list, { LayoutOrder: order++ }, undefined);
    // Pictures on a band in the colour of the best thing inside.
    let top = 0;
    for (const i of ids) top = math.max(top, item(i)?.rarity ?? 0);
    const tone = ids.size() > 0 ? rarityColor(top as Rarity) : C.hay;
    const band = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, Position: UDim2.fromOffset(8, 8), Size: new UDim2(1, -16, 0, ph ? 80 : 112), ZIndex: 2 }, t);
    corner(band, 10);
    make('UIGradient', { Color: new ColorSequence(tone.Lerp(new Color3(1, 1, 1), 0.35), tone.Lerp(new Color3(0, 0, 0), 0.4)), Rotation: 90 }, band);
    const rows = ids.size() > 5 ? 2 : 1;
    const per = math.ceil(ids.size() / rows);
    const size = rows === 2 ? (ph ? 34 : 48) : math.min(ph ? 68 : 84, math.floor((332 - (per - 1) * 6) / math.max(1, per)));
    const wide = per * size + (per - 1) * 6;
    ids.forEach((iid, i) => {
      const it = item(iid);
      if (!it) return;
      const pic = make('Frame', {
        BackgroundColor3: C.pill, BackgroundTransparency: 0.35, BorderSizePixel: 0, Size: UDim2.fromOffset(size, size), ZIndex: 3,
        Position: new UDim2(0.5, -wide / 2 + (i % per) * (size + 6), 0.5, (math.floor(i / per) - rows / 2) * (size + 5) + 2),
      }, band);
      corner(pic, 10);
      stroke(pic, rarityColor(it.rarity), 2);
      itemIcon(pic, it, size);
      if (have.has(iid)) {
        const tick = make('Frame', { BackgroundColor3: C.good, BorderSizePixel: 0, AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, 3, 1, 3), Size: UDim2.fromOffset(20, 20), ZIndex: 8 }, pic);
        corner(tick, 10);
        drawIcon(tick, 'check', 14, C.light, C.good);
      }
      tooltip(pic, () => (have.has(iid) ? `${it.name} (you have it)` : it.name));
    });
    if (ids.size() === 0) drawIcon(band, 'star', ph ? 56 : 76, C.hay);
    title(t, { Text: name, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay, TextStrokeTransparency: 1, Size: new UDim2(1, -28, 0, 26), Position: UDim2.fromOffset(14, ph ? 92 : 126) });
    body(t, { Text: contents, TextWrapped: true, TextScaled: false, TextSize: TYPE.small, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, TextColor3: C.light, Size: new UDim2(1, -28, 0, ph ? 36 : 50), Position: UDim2.fromOffset(14, ph ? 119 : 154) });
    body(t, { Text: blurb, TextScaled: false, TextSize: TYPE.small, TextTruncate: Enum.TextTruncate.AtEnd, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.muted, Size: new UDim2(1, -28, 0, 18), Position: UDim2.fromOffset(14, ph ? 156 : 206) });
    buyButton(t, id, kind, owned, new UDim2(1, -12, 1, -50));
    if (ids.size() === 0) return;
    const on = button(t, { Text: 'TRY ON', AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 12, 1, -10), Size: UDim2.fromOffset(140, 40), TextSize: 18 }, C.secondary);
    tryButtons.push(on);
    let shown = false;
    on.Activated.Connect(() => {
      shown = !shown;
      for (const b of tryButtons) {
        setSelected(b, b === on && shown);
        b.Text = b === on && shown ? 'TAKE OFF' : 'TRY ON';
      }
      // The last of a long list would hide the first: hats and faces win, then what's listed first.
      room.tryOn(shown ? ids : []);
      room.caption(shown ? { name, line: 'You are trying this on. Only you can see it.' } : { name: 'YOUR LOOK', line: 'Press TRY ON to see a pack on your hero.' });
      play('equip');
    });
  };
  const words = (ids: string[]) => `Holds: ${ids.map((i) => item(i)?.name ?? '').join(', ')}.`;
  for (const pack of PACKS) {
    if (pack.id === 0 && !all) continue;
    const got = pack.items.filter((id) => have.has(id)).size();
    card(pack.name.upper(), got > 0 ? `You already have ${got} of these ${pack.items.size()}.` : 'Yours for good, for every hero.', pack.items, words(pack.items), pack.id, Enum.InfoType.Product, got === pack.items.size());
  }
  for (const pass of PASSES) {
    if (pass.id === 0 && !all) continue;
    const ids = pass.key === 'seasonPass' ? PREMIUM_ROAD.map((r) => r.item!) : [];
    card(pass.name.upper(), pass.key === 'seasonPass' ? 'One every fifth step of this season road.' : 'A pass: yours for good.', ids, pass.blurb, pass.id, Enum.InfoType.GamePass, pass.key === 'seasonPass' ? v.seasonPass : v.vip);
  }
}
