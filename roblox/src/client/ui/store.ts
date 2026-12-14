import { MarketplaceService, Players } from '@rbxts/services';
import { PREMIUM_ROAD, RARITY_RGB, item, type ProfileView } from 'shared/cosmetics';
import { PACKS, PASSES } from 'shared/store';
import { C, TYPE, body, button, corner, make, stroke, ticket, title } from './style';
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

export function storeTab(parent: Frame, v: ProfileView): void {
  title(parent, { Text: 'FARM STORE', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(600, 30), Position: UDim2.fromOffset(4, 0), TextColor3: C.hay });
  body(parent, {
    // The packs' shared promise said once here, not on every row (UI audit C56).
    Text: 'Looks only: nothing here makes you stronger. Packs hold exactly the items shown, never a random draw, and skip ones you have. Feed sacks are never sold.',
    TextXAlignment: Enum.TextXAlignment.Left, TextWrapped: true, Size: UDim2.fromOffset(1060, 40), Position: UDim2.fromOffset(4, 32), TextColor3: C.cream,
  });
  const list = make('ScrollingFrame', {
    BackgroundTransparency: 1, BorderSizePixel: 0, Position: UDim2.fromOffset(0, 80), Size: new UDim2(1, 0, 1, -80),
    CanvasSize: UDim2.fromOffset(0, 0), AutomaticCanvasSize: Enum.AutomaticSize.Y,
  }, parent);
  // A fade at the foot says there's more below (UI audit B20).
  scrollArea(list, undefined, true);
  make('UIListLayout', { Padding: new UDim(0, 10), SortOrder: Enum.SortOrder.LayoutOrder }, list);
  let order = 0;
  const ownedSet = new Set(v.profile.owned);
  // A row: the name, one line on it, and what's inside as small pictures you can hover for names (UI audit C54).
  const card = (name: string, blurb: string, ids: string[], note?: string) => {
    const t = ticket(list, { Size: new UDim2(1, -20, 0, ids.size() > 0 ? 124 : 84), LayoutOrder: order++ }, C.hayDark);
    title(t, { Text: name, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay, TextStrokeTransparency: 1, Size: new UDim2(1, -230, 0, 28), Position: UDim2.fromOffset(28, 6) });
    body(t, { Text: blurb, TextWrapped: true, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, TextColor3: C.cream, Size: new UDim2(1, -230, 0, 22), Position: UDim2.fromOffset(28, 36), TextSize: TYPE.small });
    if (note !== undefined) body(t, { Text: note, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.muted, TextSize: TYPE.small, Size: new UDim2(1, -230, 0, 18), Position: UDim2.fromOffset(28, 58) });
    ids.forEach((id, i) => {
      const it = item(id);
      if (!it) return;
      const tone = Color3.fromRGB(RARITY_RGB[it.rarity][0], RARITY_RGB[it.rarity][1], RARITY_RGB[it.rarity][2]);
      const pic = make('Frame', { BackgroundColor3: tone.Lerp(C.pill, 0.55), BorderSizePixel: 0, Size: UDim2.fromOffset(52, 52), Position: UDim2.fromOffset(28 + i * 60, 64) }, t);
      corner(pic, 8);
      stroke(pic, tone, 2);
      itemIcon(pic, it, 52);
      if (ownedSet.has(id)) {
        const dim = make('Frame', { BackgroundColor3: new Color3(0, 0, 0), BackgroundTransparency: 0.55, Size: UDim2.fromScale(1, 1), ZIndex: pic.ZIndex + 4 }, pic);
        corner(dim, 8);
      }
      tooltip(pic, () => (ownedSet.has(id) ? `${it.name} (you have it)` : it.name));
    });
    return t;
  };
  for (const pass of PASSES) {
    if (pass.id === 0) continue;
    const owned = pass.key === 'seasonPass' ? v.seasonPass : v.vip;
    const t = pass.key === 'seasonPass'
      ? card(pass.name.upper(), pass.blurb, PREMIUM_ROAD.map((r) => r.item!))
      : card(pass.name.upper(), pass.blurb, [], 'A game pass: yours for good.');
    buyButton(t, pass.id, Enum.InfoType.GamePass, owned, new UDim2(1, -20, 0.5, -20));
  }
  for (const pack of PACKS) {
    if (pack.id === 0) continue;
    const all = pack.items.every((id) => ownedSet.has(id));
    const have = pack.items.filter((id) => ownedSet.has(id)).size();
    const t = card(pack.name.upper(), `${pack.items.size()} cosmetics${have > 0 && !all ? `, ${have} of them already yours` : ''}.`, pack.items);
    buyButton(t, pack.id, Enum.InfoType.Product, all, new UDim2(1, -20, 0.5, -20));
  }
}
