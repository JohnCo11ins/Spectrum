import { PREMIUM_ROAD, RARITY_NAMES, RARITY_ODDS, SEASON, SEASON_TIERS, SLOT_NAMES, item, tierAt, type ProfileView } from 'shared/cosmetics';
import { remote } from 'shared/net';
import { play } from '../sound';
import { drawIcon } from './draw';
import { rarityColor } from './itemcard';
import { prizeTile } from './haul';
import { bar, tooltip } from './kit';
import type { Showroom } from './showroom';
import { C, TYPE, body, button, plate, title, phoneMenus } from './style';

/** One step of the season road up close: its reward on your hero, and how far off it is (AAA audit 9.9). */
export function rewardPage(parent: Frame, v: ProfileView, tier: number, room: Showroom, go: (tier: number | undefined) => void, claim: (tier: number) => void): void {
  const step = SEASON[tier - 1];
  const it = step.item !== undefined ? item(step.item) : undefined;
  const at = tierAt(v.level);
  const waiting = v.profile.waiting.includes(`t${tier}`);
  const got = it !== undefined && v.profile.owned.includes(it.id);
  const left = Enum.TextXAlignment.Left;
  const ph = phoneMenus();
  const x0 = room.w + (ph ? 14 : 20);
  // The picture on a phone is smaller, with the words beside it.
  const pic = ph ? 84 : 230;
  const wx = ph ? 120 : 286;
  const p = plate(parent, { Position: UDim2.fromOffset(x0, 0), Size: new UDim2(1, -x0, 0, room.h) }, it ? rarityColor(it.rarity) : C.hay);
  const tone = it ? rarityColor(it.rarity).Lerp(C.light, 0.35) : C.hay;
  const gold = PREMIUM_ROAD.find((r) => r.tier === tier);
  body(p, { Text: `STEP ${tier} OF ${SEASON_TIERS}${tier === SEASON_TIERS ? '  ·  GRAND PRIZE' : ''}`, TextXAlignment: left, Position: UDim2.fromOffset(ph ? 20 : 28, ph ? 10 : 18), Size: new UDim2(1, -56, 0, 22), TextScaled: false, TextSize: TYPE.sub, TextColor3: C.hay });
  title(p, { Text: (it ? it.name : `${step.sacks} feed sack${step.sacks === 1 ? '' : 's'}`).upper(), TextXAlignment: left, Position: UDim2.fromOffset(ph ? 20 : 28, ph ? 32 : 42), Size: new UDim2(1, -56, 0, ph ? 32 : 46), TextColor3: C.light });
  body(p, { Text: it ? `${RARITY_NAMES[it.rarity]}  ·  ${SLOT_NAMES[it.slot]}` : 'Opens into an item you don’t have yet', TextXAlignment: left, Position: UDim2.fromOffset(ph ? 20 : 28, ph ? 66 : 92), Size: new UDim2(1, -56, 0, 22), TextScaled: false, TextSize: TYPE.sub, TextColor3: tone });
  const tile = prizeTile(p, pic, { item: it, sacks: it ? undefined : step.sacks }, 4);
  // The name is already the heading: a phone has no room to say it twice.
  if (ph) {
    tile.Size = UDim2.fromOffset(pic, pic);
    tile.ClipsDescendants = true;
  }
  tile.Position = UDim2.fromOffset(ph ? 20 : 28, ph ? 90 : 130);
  // What to do about it.
  const away = tier - at;
  const line = waiting ? 'It’s yours! Open it now.'
    : away <= 0 ? (it ? 'Yours already. Wear it whenever you like.' : 'You have had this one. Feed sacks are opened at the top of the Locker.')
    : got ? `You already have this one. Its step is ${away} more level${away === 1 ? '' : 's'} along the road.`
    : `${away} more level${away === 1 ? '' : 's'} to go: you are on step ${at}. Every match brings you closer.`;
  body(p, { Text: line, TextXAlignment: left, TextYAlignment: Enum.TextYAlignment.Top, TextWrapped: true, TextScaled: false, TextSize: ph ? TYPE.body : TYPE.sub, Position: UDim2.fromOffset(wx, ph ? 94 : 138), Size: new UDim2(1, -wx - (ph ? 14 : 28), 0, ph ? 54 : 74), TextColor3: C.cream });
  if (away > 0) bar(p, { Position: UDim2.fromOffset(wx, ph ? 178 : 222), Size: new UDim2(1, -wx - (ph ? 20 : 28), 0, ph ? 10 : 14) }, C.hay, (at + v.into / math.max(1, v.need)) / tier);
  if (!it) body(p, { Text: `Inside: ${RARITY_NAMES.map((n, i) => `${n} ${RARITY_ODDS[i]}%`).join(', ')}.`, TextXAlignment: left, TextWrapped: true, TextYAlignment: Enum.TextYAlignment.Top, TextScaled: false, TextSize: TYPE.body, Position: UDim2.fromOffset(wx, ph ? 144 : 248), Size: new UDim2(1, -wx - (ph ? 14 : 28), 0, ph ? 36 : 44), TextColor3: C.muted });
  else if (gold) body(p, { Text: `The Golden Road adds ${item(gold.item!)!.name} at this step.`, TextXAlignment: left, TextWrapped: true, TextYAlignment: Enum.TextYAlignment.Top, TextScaled: false, TextSize: TYPE.body, Position: UDim2.fromOffset(wx, ph ? 144 : 248), Size: new UDim2(1, -wx - (ph ? 14 : 28), 0, ph ? 36 : 44), TextColor3: C.muted });

  const act = (text: string, color: Color3, press: () => void) => {
    const b = button(p, { Text: text, AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, ph ? 14 : 28, 1, ph ? -62 : -84), Size: new UDim2(1, ph ? -28 : -56, 0, ph ? 44 : 54) }, color);
    b.SetAttribute('PadFirst', true);
    b.Activated.Connect(press);
  };
  if (waiting) act('OPEN IT', C.reward, () => claim(tier));
  else if (got) act('WEAR IT', C.hay, () => {
    remote('Equip').FireServer(it!.slot, it!.id);
    play('equip');
    room.caption({ name: it!.name, line: 'You are wearing it.' });
  });
  const back = button(p, { Text: 'BACK TO THE ROAD', AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, ph ? -10 : -20), Size: new UDim2(1, ph ? -152 : -184, 0, ph ? 44 : 48), TextSize: 18 }, C.secondary);
  back.Activated.Connect(() => go(undefined));
  for (const side of [-1, 1]) {
    const to = tier + side;
    if (to < 1 || to > SEASON_TIERS) continue;
    const b = button(p, { Text: '', AnchorPoint: new Vector2(side < 0 ? 0 : 1, 1), Position: new UDim2(side < 0 ? 0 : 1, side * (ph ? -14 : -28), 1, ph ? -10 : -20), Size: UDim2.fromOffset(54, ph ? 44 : 48) }, C.secondary);
    drawIcon(b, side < 0 ? 'left' : 'right', 24, C.hay);
    tooltip(b, `Step ${to}`);
    b.Activated.Connect(() => go(to));
  }
  room.focus(it?.slot);
  room.tryOn(it ? [it.id] : []);
  room.caption({ name: it ? it.name : 'YOUR LOOK', line: it ? (got ? 'On your hero.' : 'On your hero, just to look. Keep playing to earn it.') : 'A feed sack could hold anything you don’t have yet.' });
}
