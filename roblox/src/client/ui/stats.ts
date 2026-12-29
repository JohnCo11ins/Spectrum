import { favourite, type ProfileView } from 'shared/cosmetics';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { MODES, type ModeId } from 'shared/modes';
import { WEAPONS, WEAPON_IDS, type WeaponId } from 'shared/weapons';
import { heroLevel, heroPoints, newHeroRecord, trimAt } from 'shared/heroes';
import { nextKeepsake } from 'shared/arsenal';
import { readMatch } from 'shared/wardrobe';
import { TRIM_COLORS } from './herocard';
import { C, TYPE, body, corner, make, stroke, title, phoneMenus } from './style';
import { emptyState, tooltip } from './kit';
import { animalIcon, glyphIcon, weaponCard, type GlyphId } from './icons';
import { KEEPSAKE_WORD, dressCard } from './arms';
import { heroPortrait } from './portrait';

/** Shots before an accuracy means anything. */
const ENOUGH_SHOTS = 50;
const LEFT = Enum.TextXAlignment.Left;
const RIGHT = Enum.TextXAlignment.Right;

/** Your record in the Locker (launch item 25): totals, your best, each hero, each weapon and the last ten matches (AAA audit 9.21). */
export function statsTab(page: Frame, v: ProfileView): void {
  // Three tiles to a row on a phone, and everything slides up and down.
  const ph = phoneMenus();
  const across = ph ? 3 : 5;
  const parent = ph
    ? make('ScrollingFrame', { BackgroundTransparency: 1, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), CanvasSize: UDim2.fromOffset(0, 0), AutomaticCanvasSize: Enum.AutomaticSize.Y, ScrollBarThickness: 6, ScrollBarImageColor3: C.hay }, page)
    : page;
  const s = v.profile.stats;
  title(parent, { Text: 'YOUR FARM RECORD', TextXAlignment: LEFT, Size: UDim2.fromOffset(600, 30), Position: UDim2.fromOffset(4, 0), TextColor3: C.hay });
  const weapon = favourite(s.weapons);
  const animal = favourite(s.animals);
  const tiles: [string, string, GlyphId, string?][] = [
    ['MATCHES', `${s.matches}`, 'clock'],
    ['WINS', `${s.wins}`, 'crown'],
    ['WIN RATE', s.matches > 0 ? `${math.floor((s.wins / s.matches) * 100 + 0.5)}%` : '', 'flag'],
    ['KNOCKOUTS', `${s.knockouts}`, 'crackedEgg'],
    ['ASSISTS', `${s.assists}`, 'heart'],
    ['BEST MATCH', s.best > 0 ? `${s.best} KO` : '', 'haystack', 'Your most knockouts in one match'],
    ['ACCURACY', s.shots >= ENOUGH_SHOTS ? `${math.floor((s.hits / s.shots) * 100 + 0.5)}%` : '', 'egg', 'How many of your shots hit someone'],
    ['FAVOURITE WEAPON', weapon !== undefined ? (WEAPONS[weapon as WeaponId]?.displayName ?? weapon) : '', 'pitchfork'],
    ['FAVOURITE HERO', animal !== undefined ? (ANIMALS[animal as AnimalId]?.displayName ?? animal) : '', 'egg'],
    ['FRIENDS BROUGHT', `${v.profile.referrals}`, 'flags'],
  ];
  tiles.forEach(([name, value, glyph, tip], i) => {
    const f = make('Frame', {
      BackgroundColor3: C.woodDark, BackgroundTransparency: 0.2, Size: UDim2.fromOffset(ph ? 222 : 206, 78),
      Position: UDim2.fromOffset(4 + (i % across) * (ph ? 232 : 216), 38 + math.floor(i / across) * 86),
    }, parent);
    corner(f, 12);
    if (tip !== undefined) tooltip(f, tip);
    const ic = glyphIcon(glyph, 28, f);
    ic.Position = UDim2.fromOffset(9, 8);
    body(f, { Text: name, TextXAlignment: LEFT, TextScaled: false, TextSize: TYPE.small, Size: new UDim2(1, -50, 0, 20), Position: UDim2.fromOffset(44, 12), TextColor3: C.light });
    // Nothing yet: small and grey, quieter than a real number (UI audit B29, C52).
    const none = value === '' || value === '0';
    title(f, {
      Text: value === '' ? 'Play more' : value, TextXAlignment: LEFT,
      Size: new UDim2(1, -24, 0, none ? 22 : 32), Position: UDim2.fromOffset(12, none ? 46 : 41),
      TextColor3: none ? C.muted : C.hay, TextScaled: !none, TextSize: 18,
    });
  });
  if (s.matches === 0) {
    emptyState(parent, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, ph ? 390 : 300), Size: UDim2.fromOffset(520, 90) }, 'YOUR RECORD STARTS HERE', 'Finish a match and your numbers fill in.');
    return;
  }

  const y0 = ph ? 386 : 214;
  // The last ten matches go under the other two lists on a phone.
  const rx = ph ? 4 : 668;
  const ry = ph ? y0 + 30 + ANIMAL_IDS.size() * 58 + 12 : y0;
  const head = (text: string, x: number, w: number, y = y0) => title(parent, { Text: text, TextXAlignment: LEFT, Size: UDim2.fromOffset(w, 22), Position: UDim2.fromOffset(x, y), TextColor3: C.hay });
  // How you do with each hero.
  head('RESULTS BY HERO', 4, 300);
  ANIMAL_IDS.forEach((id, i) => {
    const row = make('Frame', { BackgroundColor3: C.woodDark, BackgroundTransparency: 0.2, Size: UDim2.fromOffset(340, 53), Position: UDim2.fromOffset(4, y0 + 30 + i * 58) }, parent);
    corner(row, 12);
    heroPortrait(id, 42, row, undefined, true).frame.Position = UDim2.fromOffset(8, 5);
    const rec = v.profile.heroes[id] ?? newHeroRecord();
    const lv = heroLevel(heroPoints(rec)).level;
    stroke(row, TRIM_COLORS[trimAt(lv)], 2, trimAt(lv) === 'none' ? 1 : 0.2);
    body(row, { Text: `${ANIMALS[id].displayName.upper()}  ·  LEVEL ${lv}`, TextXAlignment: LEFT, TextScaled: false, TextSize: TYPE.body, Size: UDim2.fromOffset(200, 20), Position: UDim2.fromOffset(60, 6), TextColor3: C.light });
    const n = rec.matches;
    body(row, { Text: n > 0 ? `${rec.wins} won of ${n}  ·  ${string.format('%.1f', rec.kos / n)} KO a match` : 'Not played yet', TextXAlignment: LEFT, TextScaled: false, TextSize: TYPE.small, Size: UDim2.fromOffset(210, 18), Position: UDim2.fromOffset(60, 28), TextColor3: n > 0 ? C.cream : C.muted });
    title(row, { Text: n > 0 ? `${math.floor((rec.wins / n) * 100 + 0.5)}%` : '', TextXAlignment: RIGHT, Size: UDim2.fromOffset(64, 26), Position: new UDim2(1, -74, 0, 13), TextColor3: C.hay });
  });

  // Your five most used weapons, most knockouts first.
  head('KNOCKOUTS BY WEAPON', 356, 300);
  const used = [...WEAPON_IDS].sort((a, b) => (s.weapons[a] ?? 0) > (s.weapons[b] ?? 0));
  for (let i = 0; i < 5; i++) {
    const id = used[i];
    const n = s.weapons[id] ?? 0;
    const cell = make('Frame', { BackgroundColor3: C.woodDark, BackgroundTransparency: 0.2, Size: UDim2.fromOffset(300, 53), Position: UDim2.fromOffset(356, y0 + 30 + i * 58) }, parent);
    corner(cell, 12);
    const card = weaponCard(id, 76, 43, cell, false, false);
    card.Position = UDim2.fromOffset(6, 5);
    body(cell, { Text: WEAPONS[id].displayName, TextXAlignment: LEFT, TextTruncate: Enum.TextTruncate.AtEnd, TextScaled: false, Size: UDim2.fromOffset(150, 22), Position: UDim2.fromOffset(92, 6), TextSize: 17, TextColor3: C.light });
    // The way to the next keepsake (AAA audit 6.15).
    dressCard(card, id);
    const to = nextKeepsake(n);
    body(cell, { Text: to ? `${KEEPSAKE_WORD[to[1]]} at ${to[0]}` : 'All three earned', TextXAlignment: LEFT, TextScaled: false, TextSize: TYPE.small, Size: UDim2.fromOffset(150, 18), Position: UDim2.fromOffset(92, 28), TextColor3: C.cream });
    title(cell, { Text: `${n}`, TextXAlignment: RIGHT, Size: UDim2.fromOffset(50, 26), Position: new UDim2(1, -60, 0, 13), TextColor3: n > 0 ? C.hay : C.muted });
  }

  // The last ten matches, newest first: green for a win, red for a loss, and the word as well.
  head('LAST TEN MATCHES', rx, 300, ry);
  if (v.profile.recent.size() === 0)
    body(parent, { Text: 'Your next matches will be listed here.', TextXAlignment: LEFT, TextScaled: false, TextSize: TYPE.body, Size: UDim2.fromOffset(400, 24), Position: UDim2.fromOffset(rx, ry + 34), TextColor3: C.muted });
  v.profile.recent.forEach((raw, i) => {
    const m = readMatch(raw);
    if (!m) return;
    const row = make('Frame', { BackgroundColor3: C.woodDark, BackgroundTransparency: i % 2 === 0 ? 0.2 : 0.45, BorderSizePixel: 0, Size: UDim2.fromOffset(408, 27), Position: UDim2.fromOffset(rx, ry + 30 + i * 29) }, parent);
    corner(row, 8);
    const tone = m.won ? C.good : C.bad;
    corner(make('Frame', { BackgroundColor3: tone, BorderSizePixel: 0, Size: UDim2.fromOffset(4, 19), Position: UDim2.fromOffset(4, 4) }, row), 2);
    const cell = (text: string, x: number, w: number, color: Color3, align: Enum.TextXAlignment = LEFT) =>
      body(row, { Text: text, TextXAlignment: align, TextScaled: false, TextSize: TYPE.small, TextTruncate: Enum.TextTruncate.AtEnd, Size: UDim2.fromOffset(w, 20), Position: UDim2.fromOffset(x, 3), TextColor3: color });
    cell(m.won ? 'WON' : 'LOST', 14, 42, tone);
    const id = ANIMAL_IDS.find((a) => a === m.hero);
    if (id) animalIcon(id, 22, row).Position = UDim2.fromOffset(58, 2);
    cell(MODES[m.mode as ModeId]?.name ?? 'Match', 88, 138, C.light);
    cell(`${m.knockouts} KO`, 226, 48, C.hay, RIGHT);
    cell(`${m.assists} assist${m.assists === 1 ? '' : 's'}`, 276, 64, C.cream, RIGHT);
    cell(m.accuracy !== undefined ? `${m.accuracy}% aim` : '', 340, 62, C.cream, RIGHT);
  });
}
