import { MarketplaceService, Players } from '@rbxts/services';
import { PREMIUM_ROAD, item, type ProfileView } from 'shared/cosmetics';
import { PACKS, PASSES } from 'shared/store';
import { C, body, button, make, setDisabled, ticket, title } from './style';
import { scrollArea } from './kit';

/**
 * The store tab in the Locker (launch phase 8, items 168 to 173). Every price comes from Roblox
 * and is shown on the button before anything is bought; Roblox's own window then asks to confirm.
 * Everything here is cosmetic, each pack lists exactly what it holds, and feed sacks (the random
 * draw) aren't sold.
 */
const player = Players.LocalPlayer;
const prices = new Map<string, number | false>();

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
  const b = button(parent, { Text: '…', Size: UDim2.fromOffset(170, 40), Position: at, AnchorPoint: new Vector2(1, 0), TextSize: 18 }, C.good);
  if (owned) {
    b.Text = 'OWNED';
    b.BackgroundColor3 = C.secondary;
    setDisabled(b, true);
    return;
  }
  if (id === 0) {
    b.Text = 'COMING SOON';
    b.BackgroundColor3 = C.secondary;
    setDisabled(b, true);
    return;
  }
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
    Text: 'Looks only: nothing here makes you stronger. Every price is shown before you buy, and feed sacks are never sold.',
    TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(1000, 20), Position: UDim2.fromOffset(4, 34), TextColor3: C.cream,
  });
  const list = make('ScrollingFrame', {
    BackgroundTransparency: 1, BorderSizePixel: 0, Position: UDim2.fromOffset(0, 64), Size: new UDim2(1, 0, 1, -64),
    CanvasSize: UDim2.fromOffset(0, 0), AutomaticCanvasSize: Enum.AutomaticSize.Y,
  }, parent);
  // A fade at the foot says there's more below (UI audit B20).
  scrollArea(list);
  make('UIListLayout', { Padding: new UDim(0, 10), SortOrder: Enum.SortOrder.LayoutOrder }, list);
  let order = 0;
  const card = (name: string, blurb: string, contents: string) => {
    const t = ticket(list, { Size: new UDim2(1, -20, 0, 96), LayoutOrder: order++ }, C.hayDark);
    title(t, { Text: name, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay, TextStrokeTransparency: 1, Size: new UDim2(1, -230, 0, 28), Position: UDim2.fromOffset(28, 6) });
    body(t, { Text: blurb, TextWrapped: true, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, TextColor3: C.cream, Size: new UDim2(1, -230, 0, 34), Position: UDim2.fromOffset(28, 34) });
    body(t, { Text: contents, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.muted, TextSize: 14, Size: new UDim2(1, -230, 0, 18), Position: UDim2.fromOffset(28, 70) });
    return t;
  };
  const names = (ids: string[]) => ids.map((id) => item(id)?.name ?? id).join(', ');
  for (const pass of PASSES) {
    const owned = pass.key === 'seasonPass' ? v.seasonPass : v.vip;
    const has = pass.key === 'seasonPass' ? `Includes: ${names(PREMIUM_ROAD.map((r) => r.item!))}` : 'A game pass: yours for good.';
    const t = card(pass.name.upper(), pass.blurb, has);
    buyButton(t, pass.id, Enum.InfoType.GamePass, owned, new UDim2(1, -20, 0, 28));
  }
  const ownedSet = new Set(v.profile.owned);
  for (const pack of PACKS) {
    const all = pack.items.every((id) => ownedSet.has(id));
    const t = card(pack.name.upper(), 'A cosmetic pack. You get exactly these, never a random draw. Ones you already have are skipped.', names(pack.items));
    buyButton(t, pack.id, Enum.InfoType.Product, all, new UDim2(1, -20, 0, 28));
  }
}
