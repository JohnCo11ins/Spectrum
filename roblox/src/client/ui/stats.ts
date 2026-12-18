import { favourite, type ProfileView } from 'shared/cosmetics';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { WEAPONS, WEAPON_IDS, type WeaponId } from 'shared/weapons';
import { heroLevel, heroPoints, newHeroRecord, trimAt } from 'shared/heroes';
import { TRIM_COLORS } from './herocard';
import { C, TYPE, body, corner, make, stroke, title } from './style';
import { emptyState } from './kit';
import { glyphIcon, weaponCard, type GlyphId } from './icons';
import { KEEPSAKE_WORD, dressCard } from './arms';
import { nextKeepsake } from 'shared/arsenal';
import { heroPortrait } from './portrait';

/** Lifetime numbers in the Locker (launch phase 8, item 25). */
export function statsTab(parent: Frame, v: ProfileView): void {
  const s = v.profile.stats;
  title(parent, { Text: 'YOUR FARM RECORD', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(600, 30), Position: UDim2.fromOffset(4, 0), TextColor3: C.hay });
  body(parent, { Text: 'Everything you have done, across every match.', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(700, 20), Position: UDim2.fromOffset(4, 34), TextColor3: C.cream });
  const weapon = favourite(s.weapons);
  const animal = favourite(s.animals);
  const tiles: [string, string, GlyphId][] = [
    ['MATCHES', `${s.matches}`, 'clock'],
    ['WINS', `${s.wins}`, 'crown'],
    ['KNOCKOUTS', `${s.knockouts}`, 'crackedEgg'],
    ['ASSISTS', `${s.assists}`, 'heart'],
    ['FAVOURITE WEAPON', weapon !== undefined ? (WEAPONS[weapon as WeaponId]?.displayName ?? weapon) : '', 'pitchfork'],
    ['FAVOURITE HERO', animal !== undefined ? (ANIMALS[animal as AnimalId]?.displayName ?? animal) : '', 'egg'],
    ['WIN RATE', s.matches > 0 ? `${math.floor((s.wins / s.matches) * 100 + 0.5)}%` : '', 'flag'],
    ['FRIENDS BROUGHT', `${v.profile.referrals}`, 'flags'],
  ];
  tiles.forEach(([name, value, glyph], i) => {
    const f = make('Frame', {
      BackgroundColor3: C.woodDark, BackgroundTransparency: 0.2, Size: UDim2.fromOffset(250, 96),
      Position: UDim2.fromOffset(4 + (i % 4) * 266, 70 + math.floor(i / 4) * 108),
    }, parent);
    corner(f, 12);
    // A picture and a light title on each tile (UI audit C53).
    const ic = glyphIcon(glyph, 34, f);
    ic.Position = UDim2.fromOffset(10, 10);
    body(f, { Text: name, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -64, 0, 20), Position: UDim2.fromOffset(52, 17), TextColor3: C.light, TextSize: TYPE.small });
    // Nothing yet: small and grey, quieter than a real number (UI audit B29, C52).
    const none = value === '' || value === '0';
    title(f, {
      Text: value === '' ? 'Play a match' : value, TextXAlignment: Enum.TextXAlignment.Left,
      Size: new UDim2(1, -24, 0, none ? 22 : 40), Position: UDim2.fromOffset(12, none ? 58 : 50),
      TextColor3: none ? C.muted : C.hay, TextScaled: !none, TextSize: 22,
    });
  });
  if (s.matches === 0) {
    emptyState(parent, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 330), Size: UDim2.fromOffset(520, 90) }, 'YOUR RECORD STARTS HERE', 'Finish a match and your numbers fill in.');
    return;
  }

  // Records for each animal and each weapon, filling the rest of the tab (UI audit C51).
  const y0 = 296;
  title(parent, { Text: 'MATCHES BY HERO', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(300, 24), Position: UDim2.fromOffset(4, y0), TextColor3: C.hay });
  ANIMAL_IDS.forEach((id, i) => {
    const row = make('Frame', { BackgroundColor3: C.woodDark, BackgroundTransparency: 0.2, Size: UDim2.fromOffset(300, 56), Position: UDim2.fromOffset(4, y0 + 32 + i * 64) }, parent);
    corner(row, 12);
    const disc = heroPortrait(id, 44, row, undefined, true).frame;
    disc.Position = UDim2.fromOffset(8, 6);
    body(row, { Text: ANIMALS[id].displayName.upper(), TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(160, 22), Position: UDim2.fromOffset(62, 6), TextColor3: C.light });
    // How far you have come with them (AAA audit 5.19).
    const rec = v.profile.heroes[id] ?? newHeroRecord();
    const lv = heroLevel(heroPoints(rec)).level;
    stroke(row, TRIM_COLORS[trimAt(lv)], 2, trimAt(lv) === 'none' ? 1 : 0.2);
    body(row, { Text: `Level ${lv}  ·  ${rec.wins} won  ·  ${rec.kos} KO`, TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: TYPE.small, Size: UDim2.fromOffset(170, 18), Position: UDim2.fromOffset(62, 30), TextColor3: C.cream });
    const n = s.animals[id] ?? 0;
    title(row, { Text: `${n}`, TextXAlignment: Enum.TextXAlignment.Right, Size: UDim2.fromOffset(80, 28), Position: new UDim2(1, -92, 0, 14), TextColor3: n > 0 ? C.hay : C.muted });
  });
  title(parent, { Text: 'KNOCKOUTS BY WEAPON', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(400, 24), Position: UDim2.fromOffset(326, y0), TextColor3: C.hay });
  // Your six most used weapons, most knockouts first.
  const used = [...WEAPON_IDS].sort((a, b) => (s.weapons[a] ?? 0) > (s.weapons[b] ?? 0));
  for (let i = 0; i < 6; i++) {
    const id = used[i];
    const n = s.weapons[id] ?? 0;
    const cell = make('Frame', { BackgroundColor3: C.woodDark, BackgroundTransparency: 0.2, Size: UDim2.fromOffset(240, 56), Position: UDim2.fromOffset(326 + (i % 3) * 252, y0 + 32 + math.floor(i / 3) * 64) }, parent);
    corner(cell, 12);
    const card = weaponCard(id, 76, 44, cell, false, false);
    card.Position = UDim2.fromOffset(6, 6);
    body(cell, { Text: WEAPONS[id].displayName, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd, TextScaled: false, Size: UDim2.fromOffset(104, 22), Position: UDim2.fromOffset(90, 8), TextSize: 17, TextColor3: C.light });
    // The way to the next keepsake (AAA audit 6.15).
    dressCard(card, id);
    const to = nextKeepsake(n);
    body(cell, { Text: to ? `${KEEPSAKE_WORD[to[1]]} at ${to[0]}` : 'All three earned', TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: TYPE.small, Size: UDim2.fromOffset(110, 18), Position: UDim2.fromOffset(90, 30), TextColor3: C.cream });
    title(cell, { Text: `${n}`, TextXAlignment: Enum.TextXAlignment.Right, Size: UDim2.fromOffset(40, 28), Position: new UDim2(1, -48, 0, 14), TextColor3: n > 0 ? C.hay : C.muted });
  }
}
