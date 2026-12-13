import { favourite, type ProfileView } from 'shared/cosmetics';
import { WEAPONS, type WeaponId } from 'shared/weapons';
import { C, body, corner, make, title } from './style';
import { emptyState } from './kit';

/** Lifetime numbers in the Locker (launch phase 8, item 25). */
export function statsTab(parent: Frame, v: ProfileView): void {
  const s = v.profile.stats;
  title(parent, { Text: 'YOUR FARM RECORD', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(600, 30), Position: UDim2.fromOffset(4, 0), TextColor3: C.hay });
  body(parent, { Text: 'Everything you have done, across every match.', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(700, 20), Position: UDim2.fromOffset(4, 34), TextColor3: C.cream });
  const weapon = favourite(s.weapons);
  const animal = favourite(s.animals);
  const tiles: [string, string][] = [
    ['MATCHES', `${s.matches}`],
    ['WINS', `${s.wins}`],
    ['KNOCKOUTS', `${s.knockouts}`],
    ['ASSISTS', `${s.assists}`],
    ['FAVOURITE WEAPON', weapon !== undefined ? (WEAPONS[weapon as WeaponId]?.displayName ?? weapon) : 'None yet'],
    ['FAVOURITE ANIMAL', animal ?? 'None yet'],
    ['WIN RATE', s.matches > 0 ? `${math.floor((s.wins / s.matches) * 100 + 0.5)}%` : '-'],
    ['FRIENDS BROUGHT', `${v.profile.referrals}`],
  ];
  tiles.forEach(([name, value], i) => {
    const f = make('Frame', {
      BackgroundColor3: C.woodDark, BackgroundTransparency: 0.2, Size: UDim2.fromOffset(250, 110),
      Position: UDim2.fromOffset(4 + (i % 4) * 266, 76 + math.floor(i / 4) * 126),
    }, parent);
    corner(f, 12);
    body(f, { Text: name, Size: new UDim2(1, -20, 0, 20), Position: UDim2.fromOffset(10, 12), TextColor3: C.muted, TextSize: 15 });
    // Nothing yet: a quiet line instead of big gold words (UI audit B29).
    const none = value === 'None yet' || value === '-';
    title(f, { Text: none ? 'Play a match' : value, Size: new UDim2(1, -20, 0, none ? 26 : 48), Position: UDim2.fromOffset(10, none ? 56 : 44), TextColor3: none ? C.muted : C.hay, TextScaled: true });
  });
  if (s.matches === 0)
    emptyState(parent, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 350), Size: UDim2.fromOffset(520, 90) }, 'YOUR RECORD STARTS HERE', 'Finish a match and your numbers fill in.');
}
