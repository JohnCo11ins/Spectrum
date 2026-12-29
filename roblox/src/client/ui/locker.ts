import { PHONE_ROOM } from 'shared/uifit';
import { isOpen, newlyOpen, type Opening } from 'shared/firstmatches';
import { Players, RunService, UserInputService } from '@rbxts/services';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { KEEPSAKES } from 'shared/arsenal';
import {
  ITEMS, PREMIUM_ROAD, RARITY_NAMES, RARITY_ODDS, SACK_XP, SEASON, SLOTS, SLOT_NAMES, defaultItem, item, itemsIn, resetTimes,
  type Item, type ProfileView, type Rarity, type Slot,
} from 'shared/cosmetics';
import { matchState, remote } from 'shared/net';
import { Move } from 'shared/rig';
import { lookFor } from 'shared/wardrobe';
import { WEAPONS, isWeaponId } from 'shared/weapons';
import { isAction } from '../binds';
import { cardFrame } from '../cosmetics/cards';
import { itemIcon } from '../cosmetics/icons';
import { trying } from '../looks';
import { onProfile } from '../onboarding';
import { heroStage } from '../pickerStage';
import { afterShows, cinemaStatus } from '../showstatus';
import { play } from '../sound';
import { challengeList } from './challenges';
import { drawIcon } from './draw';
import { showHaul, type Haul } from './haul';
import { itemCard, rarityColor, rarityFrame, storeOpen, unlockHint, type ItemCard } from './itemcard';
import { confirmStatus, backdrop, badge, bar, closeButton, confirm, emptyState, scrollArea, tabBar, toast, toastHome, toggleSwitch, tooltip } from './kit';
import { showLevels } from './levelup';
import { lobbyStatus } from './lobby';
import { backIsForPopup, cornerButtons, lockerPage, lockerStatus, padPopup, padTabs, settingsStatus } from './menus';
import { outfitsPage } from './outfits';
import { reveal } from './reveal';
import { rewardPage } from './rewardpage';
import { seasonRoad } from './season';
import { Showroom } from './showroom';
import { statsTab } from './stats';
import { storeTab } from './store';
import { C, LAYER, TYPE, body, button, corner, make, plate, popIn, screen, setDisabled, setSelected, sign, stroke, title, phoneMenus } from './style';
export { lockerStatus };

/**
 * The locker (plan 11.13 to 11.16; AAA audit phase 9): an outfit for each hero, tried on where you
 * can turn and zoom them, the season road, challenges, your record and the store, and the level-up,
 * challenge and season pop-ups.
 */

const player = Players.LocalPlayer;

let view: ProfileView | undefined;

/** The hero being dressed: the one you have picked. */
function myHero(): AnimalId {
  const a = player.GetAttribute('Animal');
  return ANIMAL_IDS.find((id) => id === a) ?? 'Chicken';
}

// ---------------------------------------------------------------- unboxing

/** Opened in the lobby, a reveal steps aside when PLAY takes you into the match. */
function leaving(): (() => boolean) | undefined {
  return lobbyStatus.open ? () => !lobbyStatus.open : undefined;
}

/** What to say as each part of the menu opens for a new player (AAA audit 12.19). */
const OPENED: Record<Opening, [string, string]> = {
  locker: ['THE LOCKER IS OPEN', 'Wear what you find, from the lobby'],
  challenges: ['CHALLENGES ARE OPEN', 'Three a day for bonus XP, in the Locker'],
  season: ['THE SEASON ROAD IS OPEN', 'A reward at every level, in the Locker'],
};

function unbox(canvas: Frame, id: string, hold = 0, card = false): void {
  const it = item(id);
  // Skipped: the item in a corner note instead, so it isn't missed.
  if (it) reveal(canvas, it, { hold, card, closeWhen: leaving(), onSkip: () => skipped(it) });
}

/** Every item is found: the sack gives XP, with a gold moment of its own (9.17). */
function unboxXp(canvas: Frame, xp: number): void {
  reveal(canvas, { id: 'xp', slot: 'card', name: 'Bonus XP', rarity: 3 }, { xp, closeWhen: leaving() });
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

  // The level-up sign (launch phase 8, item 21). Mid-match it waits for the match to end, so it never
  // covers play; levels gained meanwhile are kept, and shown together (AAA audit 9.12).
  const state = matchState();
  let held: { from: number; to: number } | undefined;
  const inMatch = () => state.GetAttribute('phase') === 'live' && player.GetAttribute('InLobby') !== true;
  const showHeld = () => {
    if (!held || inMatch() || cinemaStatus.podium) return;
    const { from, to } = held;
    held = undefined;
    showLevels(canvas, from, to);
  };
  const levelUp = (to: number, from: number) => {
    held = { from: math.min(held?.from ?? from, from), to: math.max(held?.to ?? to, to) };
    task.delay(0.3, showHeld);
  };
  // On the results the XP bar names what each level brought (8.21), so the sign waits for the lobby or the next screen.
  state.GetAttributeChangedSignal('phase').Connect(() => !inMatch() && afterShows(state, () => task.delay(1.5, showHeld)));
  player.GetAttributeChangedSignal('InLobby').Connect(() => task.delay(1.5, showHeld));

  // Rewards reached on the season road: one note for however many came together (9.11).
  let ready = 0;
  const roadNote = () => {
    if (ready++ > 0) return;
    task.delay(0.6, () => {
      const n = ready;
      ready = 0;
      note(n === 1 ? 'SEASON REWARD READY' : `${n} SEASON REWARDS READY`, `Open ${n === 1 ? 'it' : 'them'} on the season road, in the Locker`, C.hayDark);
    });
  };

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
    padPopup(s, LAYER.rewards, () => s.Destroy());
    popIn(s);
  };

  const reward = (kind: unknown, a: unknown, b: unknown, c: unknown) => {
    if (kind === 'level' && typeIs(a, 'number') && typeIs(b, 'number')) levelUp(a, b);
    else if (kind === 'seasonEnd' && typeIs(a, 'number') && typeIs(b, 'number') && typeIs(c, 'table')) seasonEnd(a, b, c as string[]);
    else if (kind === 'pack' && typeIs(a, 'string')) {
      const got = typeIs(b, 'table') ? (b as string[]) : [];
      note('THANK YOU!', got.size() > 0 ? `${a}: ${got.size()} new item${got.size() === 1 ? '' : 's'} in your locker` : `${a}: you had everything already`, C.reward, got[0] !== undefined ? item(got[0]) : undefined);
    } else if (kind === 'group' && typeIs(a, 'string')) note('GROUP MEMBER', `${item(a)?.name ?? 'A name card'} unlocked. Thanks for joining!`, C.hayDark, item(a));
    else if (kind === 'invite' && typeIs(a, 'number')) note('FRIEND BROUGHT!', `A friend you invited played a match: +${a} feed sack${a === 1 ? '' : 's'}`, C.reward);
    else if (kind === 'challenge' && typeIs(a, 'string')) isOpen('challenges', player.GetAttribute('Matches')) && note('CHALLENGE DONE', `${a}  +${b} XP`, C.reward);
    else if (kind === 'keepsake' && isWeaponId(a) && typeIs(b, 'number') && KEEPSAKES[b - 1]) {
      const [count, what] = KEEPSAKES[b - 1];
      note(`${WEAPONS[a].displayName.upper()}: ${count} KNOCKOUTS`, `${what === 'charm' ? 'A golden egg now hangs from it' : what === 'trim' ? 'Its card now has a gold trim' : 'A gold star now shows with your knockouts'}`, C.reward);
    } else if (kind === 'welcome' && isOpen('challenges', player.GetAttribute('Matches')))
      // Back on a new day (UX audit P22, P21): what's waiting.
      note('WELCOME BACK!', `New challenges are waiting${typeIs(a, 'number') && a > 0 ? `  ·  first win today: +${a} XP` : ''}`, C.reward);
    else if (kind === 'cprogress' && isOpen('challenges', player.GetAttribute('Matches')) && typeIs(a, 'string') && typeIs(b, 'number') && typeIs(c, 'number'))
      note(c - b === 1 ? 'ONE TO GO!' : 'CHALLENGE HALFWAY', `${a}: ${b}/${c}`, C.reward);
    else if (kind === 'tier') isOpen('season', player.GetAttribute('Matches')) && roadNote();
    else if (kind === 'bonus' && typeIs(a, 'number') && typeIs(b, 'number')) note(a === 1 ? 'BONUS FEED SACK' : `${a} BONUS FEED SACKS`, `For levels past the season road. The next is at level ${b}`, C.reward);
    else if (kind === 'round' && typeIs(a, 'table')) {
      // The results are up with the same numbers on the XP bar.
      if (cinemaStatus.podium) return;
      let total = 0;
      const bits: string[] = [];
      for (const [name, n] of a as [string, number][]) {
        total += n;
        bits.push(`${name} ${n}`);
      }
      note(`+${total} XP`, bits.join('  ·  '), C.barn);
    }
  };
  remote('Reward').OnClientEvent.Connect((kind: unknown, a: unknown, b: unknown, c: unknown) => afterShows(state, () => reward(kind, a, b, c)));
}



// ---------------------------------------------------------------- the locker

type Tab = 'LOCKER' | 'SEASON' | 'CHALLENGES' | 'STATS' | 'STORE';
type Which = 'all' | 'owned' | 'new' | 'fav';

/** Every item there is, found. */
function fullBarn(v: ProfileView): boolean {
  const have = new Set(v.profile.owned);
  return ITEMS.every((i) => have.has(i.id));
}

export function startLocker(): void {
  const canvas = screen('Locker', LAYER.locker, false, 0, undefined, PHONE_ROOM);
  // A phone gets a layout of its own (launch audit): one row of kinds to slide along, fewer buttons, larger cards.
  const ph = phoneMenus();
  /** The window onto your hero, and where the pages start. */
  const WIN_W = ph ? 212 : 300;
  const WIN_H = ph ? 306 : 420;
  const TOP = ph ? 60 : 86;
  // Pop-ups and the unboxing draw on their own layer, above every menu and the news board (UI audit C58).
  const rewards = screen('Rewards', LAYER.rewards);
  popups(rewards);

  const open = button(canvas, { Text: 'LOCKER', Size: UDim2.fromOffset(100, 40), Position: UDim2.fromOffset(56, 10), TextColor3: C.light }, C.wood);
  // Your level, on the button's corner and clear of its lettering (UI audit C14); the button's
  // padding shifts children in, hence the offsets.
  const lvlText = badge(open, '1');
  cornerButtons.push(open);
  tooltip(open, () => (view ? `Level ${view.level}: your cosmetics, season road and challenges` : ''));

  const panel = sign(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: ph ? UDim2.fromOffset(748, 408) : UDim2.fromOffset(1120, 640), Visible: false }, 7);
  backdrop(panel);
  closeButton(panel, { Position: new UDim2(1, -12, 0, 12) }, () => toggle());

  // Header: tabs, level and XP, feed sacks.
  let tab: Tab = 'LOCKER';
  // Five tabs to the left of the level: widths to fit each word.
  const tabs = tabBar<Tab>(panel, ph ? UDim2.fromOffset(12, 8) : UDim2.fromOffset(20, 14), [
    { key: 'LOCKER', label: 'LOCKER', width: 84 }, { key: 'SEASON', label: 'SEASON', width: ph ? 80 : 84 },
    { key: 'CHALLENGES', label: 'CHALLENGES', width: ph ? 116 : 108 }, { key: 'STATS', label: 'STATS', width: ph ? 70 : 74 },
    { key: 'STORE', label: 'STORE', width: ph ? 70 : 74 },
  ], ph ? 42 : 40, (t) => {
    tab = t;
    roadStep = undefined;
    build();
  }, ph ? 4 : 6, ph ? 16 : undefined);
  const storeTabButton = tabs.buttons.get('STORE');
  // LB and RB step through the tabs on a controller (UI audit E24), starting on the open one (E22).
  padTabs.set('Locker', (dir) => {
    const list: Tab[] = storeOpen() ? ['LOCKER', 'SEASON', 'CHALLENGES', 'STATS', 'STORE'] : ['LOCKER', 'SEASON', 'CHALLENGES', 'STATS'];
    const played = player.GetAttribute('Matches');
    const seen = list.filter((t) => (t !== 'SEASON' || isOpen('season', played)) && (t !== 'CHALLENGES' || isOpen('challenges', played)));
    tab = seen[(seen.indexOf(tab) + dir + seen.size()) % seen.size()];
    roadStep = undefined;
    build();
  });
  // Level and feed sacks each on a small plate of their own (UI audit C39).
  const levelPlate = plate(panel, { Position: UDim2.fromOffset(474, 10), Size: UDim2.fromOffset(226, 52), Visible: !ph }, undefined);
  const lvl = title(levelPlate, { Text: 'LEVEL 1', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(92, 24), Position: UDim2.fromOffset(14, 4), TextColor3: C.hay });
  const xpBar = bar(levelPlate, { Size: UDim2.fromOffset(198, 10), Position: UDim2.fromOffset(14, 34) });
  const xpText = body(levelPlate, { Text: '', TextXAlignment: Enum.TextXAlignment.Right, Size: UDim2.fromOffset(104, 18), Position: UDim2.fromOffset(108, 8), TextSize: TYPE.small, TextColor3: C.light });
  const sackPlate = plate(panel, { AnchorPoint: new Vector2(ph ? 1 : 0, 0), Position: ph ? new UDim2(1, -62, 0, 6) : UDim2.fromOffset(710, 10), Size: ph ? UDim2.fromOffset(222, 48) : UDim2.fromOffset(350, 52) }, undefined);
  const sacks = title(sackPlate, { Text: '🌾 × 0', Size: UDim2.fromOffset(ph ? 50 : 84, ph ? 28 : 34), Position: UDim2.fromOffset(ph ? 8 : 12, ph ? 10 : 9), TextColor3: C.light });
  // The main action on this plate, in the main-button gold (UI audit C41).
  const openSack = button(sackPlate, { Text: ph ? 'OPEN' : 'OPEN SACK', AnchorPoint: new Vector2(1, 0.5), Size: UDim2.fromOffset(ph ? 74 : 130, 40), Position: new UDim2(1, ph ? -87 : -110, 0.5, 0) }, C.hay);
  openSack.Activated.Connect(() => {
    if (view && view.profile.sacks > 0) remote('OpenSack').FireServer();
  });
  // All at once, for anyone with a pile of them (AAA audit 9.15).
  const openAll = button(sackPlate, { Text: 'OPEN ALL', AnchorPoint: new Vector2(1, 0.5), Size: UDim2.fromOffset(ph ? 78 : 98, 40), Position: new UDim2(1, ph ? -5 : -6, 0.5, 0), TextScaled: false, TextSize: 15 }, C.secondary);
  tooltip(openAll, 'Open every sack and see it all together');
  openAll.Activated.Connect(() => {
    if (view && view.profile.sacks > 1) remote('OpenSack').FireServer(true);
  });

  // Feed sack odds, always on show (item 173): sacks are only earned, never sold, but the odds
  // are still printed. What's left to find too, and that a sack never repeats (UX audit P3, P5).
  const odds = body(panel, {
    Text: '',
    Size: ph ? new UDim2(1, -28, 0, 18) : UDim2.fromOffset(700, 18), AnchorPoint: new Vector2(0, ph ? 1 : 0), Position: ph ? new UDim2(0, 14, 1, -10) : UDim2.fromOffset(356, 64), TextSize: TYPE.small, TextColor3: C.muted, TextXAlignment: ph ? Enum.TextXAlignment.Left : Enum.TextXAlignment.Right,
  });
  tooltip(odds, `A sack only holds items you don't have yet. Once you have them all, a sack gives ${SACK_XP} XP instead.`);
  const content = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(ph ? 14 : 20, TOP), Size: new UDim2(1, ph ? -28 : -40, 1, ph ? -TOP - 34 : -104) }, panel);

  // The window onto the stage (client/ui/showroom.ts): the sign's own boards hide (its rim and nails
  // stay), and boards are laid round the window instead, so the stage shows through it.
  const stage = heroStage();
  let stageFraming: typeof stage.framing | undefined;
  let boards: Frame[] = [];
  let boardKey = '';
  const signParts = panel.GetChildren().filter((c) => c.Name === 'Seam' || c.IsA('UIGradient'));
  const stageMode = (on: boolean, w = 300, h = 420) => {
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
    const key = `${w}x${h}`;
    if (on && boardKey !== key) {
      for (const b of boards) b.Destroy();
      boards = [];
      boardKey = key;
      // Header across the top, the slots and items to the right, and a sill under the window.
      const header = sign(panel, { Name: 'Board', Size: new UDim2(1, 0, 0, TOP - (ph ? 4 : 14)), ZIndex: 0 }, 1);
      const right = sign(panel, { Name: 'Board', Position: UDim2.fromOffset(w + (ph ? 20 : 28), TOP - (ph ? 12 : 22)), Size: new UDim2(1, -w - (ph ? 20 : 28), 1, -TOP + (ph ? 12 : 22)), ZIndex: 0 }, 3);
      const sill = sign(panel, { Name: 'Board', Position: UDim2.fromOffset(0, h + TOP - 8), Size: new UDim2(0, w + (ph ? 28 : 40), 1, -h - TOP + 8), ZIndex: 0 }, 1);
      const left = sign(panel, { Name: 'Board', Position: UDim2.fromOffset(0, TOP - (ph ? 12 : 22)), Size: UDim2.fromOffset(ph ? 14 : 20, h + 20), ZIndex: 0 }, 1);
      for (const b of [header, right, sill, left]) {
        for (const d of b.GetDescendants()) if (d.IsA('UIStroke')) d.Enabled = false;
        for (const d of b.GetChildren()) if (d.Name === 'Nail') d.Destroy();
        boards.push(b);
      }
    }
    for (const b of boards) b.Visible = on;
  };
  const cut = (w: number, h: number) => stageMode(true, w, h);

  const tabDot = (key: Tab, on: boolean) => {
    const b = tabs.buttons.get(key);
    if (!b) return;
    b.FindFirstChild('NewDot')?.Destroy();
    if (!on) return;
    const dot = make('Frame', { Name: 'NewDot', BackgroundColor3: C.barn, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(1, -4, 0, 2), Size: UDim2.fromOffset(12, 12), ZIndex: b.ZIndex + 3 }, b);
    corner(dot, 6);
    stroke(dot, C.light, 1.5);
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
    odds.Text = left > 0
      ? `${left} items left to find${ph ? '' : ', never a repeat'}  ·  ${ph ? 'Sack odds' : 'Odds'}: ${RARITY_NAMES.map((n, i) => `${n} ${RARITY_ODDS[i]}%`).join(' · ')}`
      : `FULL BARN: you have every item! Each sack now gives ${SACK_XP} XP`;
    odds.TextColor3 = left > 0 ? C.muted : C.hay;
    // No sacks: the button is there but plainly off (UI audit A14).
    setDisabled(openSack, view.profile.sacks <= 0);
    setDisabled(openAll, view.profile.sacks <= 1);
    if (storeTabButton) storeTabButton.Visible = storeOpen();
    // One new page after each of the first matches (AAA audit 12.19).
    const played = player.GetAttribute('Matches');
    for (const [k, w] of [['CHALLENGES', 'challenges'], ['SEASON', 'season']] as const) {
      const b = tabs.buttons.get(k);
      if (b) b.Visible = isOpen(w, played);
    }
    tabs.select(tab);
    for (const [k, b] of tabs.buttons) b.SetAttribute('PadFirst', k === tab);
    // Something new in the Locker, or waiting on the road (UX audit P15).
    tabDot('LOCKER', view.profile.fresh.size() > 0);
    tabDot('SEASON', view.profile.waiting.size() > 0);
  };

  // ---------------------------------------------------------------- the Locker tab

  let slot: Slot = 'hat';
  let room: Showroom | undefined;
  let outfits = false;
  let which: Which = 'all';
  let rarity = -1;
  let filterRead = false;
  /** New when you opened this slot: the NEW tags stay up while you look. */
  let newHere = new Set<string>();
  /** The item last pressed. */
  let chosen: string | undefined;
  let cards: ItemCard[] = [];
  let grid: ScrollingFrame | undefined;
  /** What the grid was filled for: only a change to this fills it again (AAA audit 9.4). */
  let gridKey = '';
  let refreshLocker: (() => void) | undefined;

  const enterSlot = (s: Slot) => {
    slot = s;
    chosen = undefined;
    const fresh = view ? view.profile.fresh.filter((id) => item(id)?.slot === s) : [];
    newHere = new Set(fresh);
    if (fresh.size() > 0) remote('Wardrobe').FireServer('seen', s);
  };
  const worn = (s: Slot) => (view ? (lookFor(view.profile, myHero())[s] ?? defaultItem(s)) : defaultItem(s));

  const buildLocker = () => {
    if (!view) return;
    if (!filterRead) {
      // As you left it last time (9.7), unless this screen has no button to change it back.
      filterRead = true;
      const [w, r] = view.profile.filter.split(':') as [string, string | undefined];
      if (w === 'owned' || w === 'new' || w === 'fav') which = w;
      rarity = ph ? -1 : math.clamp(tonumber(r ?? '') ?? -1, -1, 3);
    }
    enterSlot(slot);
    const look = new Showroom(content, WIN_W, WIN_H, cut);
    room = look;
    look.focus(outfits ? undefined : slot);

    // Along the foot of the window: your look in action (UX audit P18), and the same for every hero.
    ([['FLY', Move.Jet], ['SLIDE', Move.Slide]] as const).forEach(([word, move], i) => {
      const b = button(look.foot, { Text: word, Size: ph ? UDim2.fromOffset(56, 34) : UDim2.fromOffset(62, 30), Position: ph ? UDim2.fromOffset(6 + i * 60, 65) : UDim2.fromOffset(10 + i * 68, 66), TextScaled: false, TextSize: 14, ZIndex: 8 }, C.secondary);
      tooltip(b, `Show your look ${word === 'FLY' ? 'flying' : 'sliding'}`);
      b.Activated.Connect(() => look.pose(move));
    });
    const forAll = button(look.foot, { Text: ph ? 'FOR ALL' : 'USE FOR ALL', Size: ph ? UDim2.fromOffset(80, 34) : UDim2.fromOffset(140, 30), Position: ph ? UDim2.fromOffset(126, 65) : UDim2.fromOffset(150, 66), TextScaled: false, TextSize: 14, ZIndex: 8 }, C.secondary);
    tooltip(forAll, 'Each hero has an outfit of their own. This puts this one on them all.');
    forAll.Activated.Connect(() => confirm('Dress every hero like this?', `All ${ANIMAL_IDS.size()} heroes will wear what ${ANIMALS[myHero()].displayName} has on. Their own outfits are replaced.`, 'USE FOR ALL', () => {
      remote('Wardrobe').FireServer('forAll');
      toast('ALL DRESSED', 'Every hero wears this look now', C.hay);
    }));

    // Your player card, labelled so it doesn't read as an error box (UI audit C38).
    const cardLabel = body(content, { Text: 'YOUR CARD', Position: UDim2.fromOffset(2, 424), Size: UDim2.fromOffset(296, 18), Visible: !ph, TextSize: TYPE.small, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left });
    if (fullBarn(view)) {
      cardLabel.Text = 'YOUR CARD  ·  FULL BARN';
      cardLabel.TextColor3 = C.hay;
    }
    let shownCard = '';
    let cardBox: Frame | undefined;
    const showCard = () => {
      const id = worn('card');
      // Your card is on the lobby: no room for it here on a phone.
      if (ph || !view || shownCard === `${id}${view.level}`) return;
      shownCard = `${id}${view.level}`;
      cardBox?.Destroy();
      const card = cardFrame(content, id, { Size: UDim2.fromOffset(300, 70), Position: UDim2.fromOffset(0, 444) });
      cardBox = card;
      corner(card, 10);
      stroke(card, fullBarn(view) ? C.hay : C.cream, 3);
      title(card, { Text: player.DisplayName, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -70, 0, 34), Position: UDim2.fromOffset(12, 6), ZIndex: 5 });
      title(card, { Text: `LEVEL ${view.level}`, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -70, 0, 20), Position: UDim2.fromOffset(12, 42), TextColor3: C.hay, ZIndex: 5 });
      if (fullBarn(view)) {
        // Everything found: a gold crown on your card (AAA audit 9.17).
        const medal = make('Frame', { BackgroundColor3: C.hay, BorderSizePixel: 0, AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -12, 0.5, 0), Size: UDim2.fromOffset(46, 46), ZIndex: 5 }, card);
        corner(medal, 23);
        stroke(medal, C.cream, 2);
        drawIcon(medal, 'favourite', 34, C.dark, C.hay).ZIndex = 6;
      }
    };

    // The slots as two rows of tabs over the items (UI audit C34), leaving the grid the width.
    // On a phone they are one row to slide along: the last one showing is cut, so it is plain there are more.
    const RX = ph ? WIN_W + 12 : 316;
    const slotButtons = new Map<Slot, TextButton>();
    const slotRow = ph
      ? make('ScrollingFrame', {
        BackgroundTransparency: 1, BorderSizePixel: 0, Position: UDim2.fromOffset(RX, 0), Size: new UDim2(1, -RX, 0, 48), CanvasSize: UDim2.fromOffset(0, 0),
        AutomaticCanvasSize: Enum.AutomaticSize.X, ScrollingDirection: Enum.ScrollingDirection.X, ScrollBarThickness: 3, ScrollBarImageColor3: C.hay,
      }, content)
      : undefined;
    let along = 3;
    SLOTS.forEach((s, i) => {
      const word = SLOT_NAMES[s].upper();
      const wide = ph ? word.size() * 9 + 36 : 121;
      const b = button(slotRow ?? content, { Text: word, Size: UDim2.fromOffset(wide, ph ? 40 : 34), Position: ph ? UDim2.fromOffset(along, 2) : UDim2.fromOffset(316 + (i % 6) * 127, math.floor(i / 6) * 40) }, C.secondary);
      along += wide + 6;
      // One size for every slot name, not each scaled to fit (long ones would shrink).
      b.TextScaled = false;
      b.TextSize = 15;
      b.SetAttribute('Sound', 'tab');
      slotButtons.set(s, b);
      b.Activated.Connect(() => {
        outfits = false;
        trying.clear();
        enterSlot(s);
        look.focus(s);
        look.show();
        refresh();
      });
    });
    const dots = () => {
      const fresh = new Set(view ? view.profile.fresh.map((id) => item(id)?.slot) : []);
      for (const [s, b] of slotButtons) {
        setSelected(b, s === slot && !outfits);
        b.FindFirstChild('NewDot')?.Destroy();
        if (s === slot || !fresh.has(s)) continue;
        const dot = make('Frame', { Name: 'NewDot', BackgroundColor3: C.barn, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(1, 4, 0, -2), Size: UDim2.fromOffset(12, 12), ZIndex: b.ZIndex + 3 }, b);
        corner(dot, 6);
        stroke(dot, C.light, 1.5);
      }
    };

    // Which items to show (9.7), a random look (9.8) and the saved outfits (9.6).
    const remember = () => remote('Wardrobe').FireServer('filter', `${which}:${rarity}`);
    const filter = tabBar<Which>(content, UDim2.fromOffset(RX, ph ? 54 : 82), [
      { key: 'all', label: 'ALL', width: 52 }, { key: 'owned', label: 'OWNED', width: 72 }, { key: 'new', label: 'NEW', width: 54 }, { key: 'fav', label: ph ? 'FAVES' : 'FAVOURITES', width: ph ? 70 : 104 },
    ], ph ? 38 : 30, (k) => {
      which = k;
      outfits = false;
      remember();
      refresh();
    }, 5, ph ? 16 : 14);
    const rar = button(content, { Text: '', Size: UDim2.fromOffset(116, 30), Position: UDim2.fromOffset(619, 82), Visible: !ph, TextScaled: false, TextSize: 14 }, C.secondary);
    tooltip(rar, 'Press to show one rarity at a time');
    rar.Activated.Connect(() => {
      rarity = rarity >= 3 ? -1 : rarity + 1;
      outfits = false;
      remember();
      refresh();
    });
    const surprise = button(content, { Text: ph ? 'SURPRISE' : 'SURPRISE ME', Size: UDim2.fromOffset(ph ? 98 : 112, ph ? 38 : 30), Position: ph ? new UDim2(1, -190, 0, 54) : UDim2.fromOffset(740, 82), TextScaled: false, TextSize: ph ? 16 : 14 }, C.secondary);
    tooltip(surprise, 'A random outfit from everything you own');
    surprise.Activated.Connect(() => {
      trying.clear();
      chosen = undefined;
      remote('Wardrobe').FireServer('surprise');
      look.focus(undefined);
      play('equip');
    });
    const saved = button(content, { Text: 'OUTFITS', Size: UDim2.fromOffset(88, ph ? 38 : 30), Position: ph ? new UDim2(1, -88, 0, 54) : UDim2.fromOffset(857, 82), TextScaled: false, TextSize: ph ? 16 : 14 }, C.secondary);
    tooltip(saved, 'Ten saved outfits: wear one, or save what you have on');
    saved.Activated.Connect(() => {
      outfits = !outfits;
      trying.clear();
      chosen = undefined;
      look.focus(outfits ? undefined : slot);
      look.show();
      refresh();
    });
    const count = body(content, { Text: '', Position: UDim2.fromOffset(950, 84), Size: UDim2.fromOffset(130, 26), Visible: !ph, TextScaled: false, TextSize: TYPE.small, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Right });

    const area = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(RX, ph ? 100 : 118), Size: new UDim2(1, -RX, 1, ph ? -100 : -118) }, content);

    /** The name under your hero, and what can be done with it. */
    const caption = () => {
      if (!view) return;
      const id = outfits ? undefined : (chosen ?? worn(slot));
      const it = id !== undefined ? item(id) : undefined;
      if (!it) return look.caption({ name: `${ANIMALS[myHero()].displayName.upper()}’S OUTFIT`, line: 'Each hero keeps an outfit of their own.' });
      if (!view.profile.owned.includes(it.id))
        return look.caption({
          name: it.name, line: `How to get it: ${unlockHint(it.id)}.`,
          action: { text: 'TAKE OFF', tip: 'Back to what you were wearing', press: () => {
            trying.clear();
            chosen = undefined;
            look.show();
            refresh();
          } },
        });
      const fav = view.profile.favourites.includes(it.id);
      look.caption({
        name: it.name, line: it.id.sub(-5) === '_none' ? `${ANIMALS[myHero()].displayName} goes without.` : `${RARITY_NAMES[it.rarity]}. ${ANIMALS[myHero()].displayName} is wearing it.`,
        action: { icon: 'favourite', lit: fav, tip: fav ? 'A favourite. Press to undo.' : 'Make it a favourite', press: () => remote('Wardrobe').FireServer('favourite', it.id, !fav) },
      });
    };

    const pressed = (it: Item) => {
      if (!view) return;
      chosen = it.id;
      look.focus(it.slot);
      if (!view.profile.owned.includes(it.id)) {
        // Not yours yet: see it on your hero anyway, and how to get it (9.1).
        trying.set(it.slot, it.id);
        look.show(it.id);
        play('equip', { pitch: 0.85, vol: 0.5 });
        return refresh();
      }
      const was = worn(it.slot);
      trying.delete(it.slot);
      remote('Equip').FireServer(it.slot, it.id);
      // On at once, without waiting for the server's answer.
      const p = view.profile;
      p.looks[myHero()] = { ...lookFor(p, myHero()), [it.slot]: it.id };
      look.show(it.id);
      play('equip');
      const c = cards.find((x) => x.item === it);
      if (c) popIn(c.button);
      // Plain confirmation that it's on (UI audit C42).
      if (it.id !== was) toast('EQUIPPED', it.name, C.hay);
      if (it.slot === 'emote') remote('Emote').FireServer(it.id);
      refresh();
    };

    /** Draw only what each card's state changes; the cards, the scroll and the focus stay (9.4). */
    const marks = () => {
      if (!view) return;
      const have = new Set(view.profile.owned);
      const fav = new Set(view.profile.favourites);
      const on = worn(slot);
      for (const c of cards) c.mark({ owned: have.has(c.item.id), on: c.item.id === on && trying.get(slot) === undefined, fresh: newHere.has(c.item.id), favourite: fav.has(c.item.id), trying: trying.get(slot) === c.item.id });
    };

    const CARD_W = ph ? 106 : 110;
    const CARD_H = ph ? 142 : 148;
    const fill = (shown: Item[], have: Set<string>) => {
      area.ClearAllChildren();
      cards = [];
      let top = 0;
      if (which === 'fav') {
        // A different favourite each match, for anyone who likes a change (9.8).
        const strip = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.4, BorderSizePixel: 0, Size: new UDim2(1, 0, 0, 44) }, area);
        corner(strip, 10);
        body(strip, { Text: 'Wear different favourites every match', TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: TYPE.body, Position: UDim2.fromOffset(14, 0), Size: new UDim2(1, -110, 1, 0), TextColor3: C.light });
        toggleSwitch(strip, { AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -12, 0.5, 0) }, view?.profile.shuffle === true, (v) => remote('Wardrobe').FireServer('shuffle', v));
        top = 52;
      }
      const list = make('ScrollingFrame', {
        BackgroundColor3: C.pill, BackgroundTransparency: 0.4, BorderSizePixel: 0, Position: UDim2.fromOffset(0, top), Size: new UDim2(1, 0, 1, -top),
        CanvasSize: UDim2.fromOffset(0, 0), AutomaticCanvasSize: Enum.AutomaticSize.Y,
      }, area);
      grid = list;
      corner(list, 10);
      scrollArea(list, C.pill);
      make('UIPadding', { PaddingTop: new UDim(0, 12), PaddingLeft: new UDim(0, 12), PaddingRight: new UDim(0, 12), PaddingBottom: new UDim(0, 12) }, list);
      make('UIGridLayout', { CellSize: UDim2.fromOffset(CARD_W, CARD_H), CellPadding: UDim2.fromOffset(ph ? 9 : 12, 12), SortOrder: Enum.SortOrder.LayoutOrder }, list);
      // Nothing to show: say why, and where to get some (UI audit C36).
      if (shown.size() === 0) {
        const [head, line] = which === 'fav' ? [`NO FAVOURITE ${SLOT_NAMES[slot].upper()}`, 'Put something on, then press the star under your hero.']
          : which === 'new' ? ['NOTHING NEW HERE', 'What you earn next shows up here.']
          : [`NO ${SLOT_NAMES[slot].upper()} HERE`, 'Earn them on the season road or in feed sacks.'];
        emptyState(area, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, ph ? 60 : 130), Size: UDim2.fromOffset(ph ? 460 : 520, 90), ZIndex: list.ZIndex + 2 }, head, line);
      }
      shown.forEach((it, i) => {
        const c = itemCard(list, it, CARD_W, CARD_H);
        tooltip(c.button, () => {
          const mine = view?.profile.owned.includes(it.id);
          return mine ? (worn(it.slot) === it.id ? `${it.name}: wearing it` : `${it.name}: press to wear`) : `${it.name}: press to try it on. ${unlockHint(it.id)}`;
        });
        c.button.LayoutOrder = (have.has(it.id) ? 0 : 100) + it.rarity * 20 + i;
        c.button.Activated.Connect(() => pressed(it));
        cards.push(c);
      });
    };

    const refresh = () => {
      if (!view) return;
      const prof = view.profile;
      const have = new Set(prof.owned);
      dots();
      showCard();
      for (const [k, b] of filter.buttons) setSelected(b, k === which && !outfits);
      rar.Text = rarity < 0 ? 'ANY RARITY' : RARITY_NAMES[rarity].upper();
      rar.TextColor3 = rarity < 0 ? C.light : rarityColor(rarity as Rarity).Lerp(C.light, 0.35);
      setSelected(saved, outfits);
      const all = itemsIn(slot);
      count.Text = outfits ? `${prof.outfits.filter((o) => o !== '').size()} saved` : `${all.filter((i) => have.has(i.id)).size()} of ${all.size()} owned`;
      if (outfits) {
        const key = `outfits${myHero()}${prof.outfits.join('|')}`;
        if (gridKey !== key) {
          gridKey = key;
          cards = [];
          grid = undefined;
          area.ClearAllChildren();
          outfitsPage(area, view, myHero());
        }
        return caption();
      }
      const shown = all.filter((i) => (rarity < 0 || i.rarity === rarity) && (which === 'all' || (which === 'owned' ? have.has(i.id) : which === 'new' ? newHere.has(i.id) : prof.favourites.includes(i.id))));
      const key = `${slot}${which}${shown.map((i) => `${i.id}${have.has(i.id) ? 1 : 0}`).join(',')}`;
      if (key !== gridKey) {
        // The same slot with one more or one fewer: keep your place in it.
        const y = gridKey.sub(1, slot.size()) === slot && grid ? grid.CanvasPosition.Y : 0;
        gridKey = key;
        fill(shown, have);
        const list = grid;
        if (y > 0 && list) task.defer(() => (list.CanvasPosition = new Vector2(0, y)));
      }
      marks();
      caption();
    };
    refreshLocker = refresh;
    gridKey = '';
    refresh();
  };

  // ---------------------------------------------------------------- the other tabs

  let roadStep: number | undefined;
  const claim = (tier: number | 'all') => {
    if (!view) return;
    const waiting = view.profile.waiting;
    const keys = tier === 'all' ? [...waiting] : waiting.filter((w) => w === `t${tier}`);
    if (keys.size() === 0) return;
    const haul: Haul = { head: keys.size() === 1 ? 'SEASON REWARD!' : 'SEASON REWARDS!', items: [], line: 'All yours. Wear them from the Locker.' };
    for (const k of keys) {
      const at = tonumber(k.sub(2)) ?? 0;
      const step = k.sub(1, 1) === 'g' ? PREMIUM_ROAD.find((r) => r.tier === at) : SEASON[at - 1];
      const it = step?.item !== undefined ? item(step.item) : undefined;
      if (it) haul.items.push(it);
      if (step?.sacks !== undefined) haul.sacks = (haul.sacks ?? 0) + step.sacks;
    }
    remote('ClaimRoad').FireServer(tier === 'all' ? 'all' : keys[0]);
    // One item gets the card to itself; anything more, or a sack, goes on one sign.
    if (haul.items.size() === 1 && haul.sacks === undefined) unbox(rewards, haul.items[0].id, 0, true);
    else {
      if (haul.items.size() === 0) haul.line = 'Open it at the top of the Locker.';
      showHaul(rewards, haul);
    }
  };

  let built = '';
  const build = () => {
    header();
    content.ClearAllChildren();
    room = undefined;
    refreshLocker = undefined;
    cards = [];
    grid = undefined;
    stageMode(false);
    if (!view) {
      body(content, { Text: 'Loading your locker…', Size: UDim2.fromOffset(400, 30), TextColor3: C.cream });
      return;
    }
    built = stamp();
    if (tab === 'SEASON') {
      if (roadStep === undefined)
        return seasonRoad(content, view, { claim, look: (t) => {
          roadStep = t;
          build();
        } });
      room = new Showroom(content, ph ? WIN_W : 520, ph ? WIN_H : 520, cut);
      return rewardPage(content, view, roadStep, room, (t) => {
        roadStep = t;
        build();
      }, claim);
    }
    if (tab === 'CHALLENGES') return challengeList(content, view);
    if (tab === 'STATS') return statsTab(content, view);
    if (tab === 'STORE') {
      room = new Showroom(content, WIN_W, WIN_H, cut);
      return storeTab(content, view, room);
    }
    buildLocker();
  };
  /** What each tab shows: it is drawn again only when this changes, so nothing jumps while you look. */
  const stamp = (): string => {
    if (!view) return '';
    const p = view.profile;
    if (tab === 'SEASON') return `${view.level}|${p.waiting.join()}|${roadStep !== undefined ? p.owned.size() : 0}|${view.seasonPass}`;
    if (tab === 'CHALLENGES') return [...view.challenges, ...(view.weekly ?? [])].map((c) => `${c.id}${c.progress}`).join() + `${p.rerollDay}`;
    if (tab === 'STATS') return `${p.stats.matches}|${p.stats.knockouts}`;
    if (tab === 'STORE') return `${p.owned.size()}|${view.vip}|${view.seasonPass}`;
    return '';
  };

  const toggle = () => {
    // Closed until a first match is done (AAA audit 12.19).
    if (!lockerStatus.open && !isOpen('locker', player.GetAttribute('Matches'))) return toast('THE LOCKER', 'It opens after your first match.', C.hay);
    lockerStatus.open = !lockerStatus.open;
    panel.Visible = lockerStatus.open;
    if (lockerStatus.open) {
      roadStep = undefined;
      build();
      popIn(panel);
    } else {
      // Closed: nothing is being tried on any more.
      content.ClearAllChildren();
      room = undefined;
      refreshLocker = undefined;
      stageMode(false);
      stage.tryOn();
    }
  };
  open.Activated.Connect(toggle);
  lockerPage.show = (want) => {
    const played = player.GetAttribute('Matches');
    tab = (want === 'SEASON' && !isOpen('season', played)) || (want === 'CHALLENGES' && !isOpen('challenges', played)) ? 'LOCKER' : want;
    roadStep = undefined;
    if (!lockerStatus.open) toggle();
    else build();
  };
  UserInputService.InputBegan.Connect((input, processed) => {
    if (backIsForPopup(input, LAYER.locker)) return;
    // Escape or B closes it even when Roblox has also seen the key (launch phase 4, item 155), but
    // not from under Settings or a question.
    if (lockerStatus.open && !settingsStatus.open && !confirmStatus.open && (input.KeyCode === Enum.KeyCode.Escape || input.KeyCode === Enum.KeyCode.ButtonB)) {
      if (tab === 'SEASON' && roadStep !== undefined) {
        roadStep = undefined;
        return build();
      }
      // Once every menu has heard this press, so hero select behind stays open.
      task.defer(toggle);
      return;
    }
    if (processed) return;
    if (isAction(input, 'locker')) toggle();
  });

  // In Studio, DevLocker ("TAB", "LOCKER:slot", "LOCKER:outfits" or "SEASON:12") opens the locker
  // and DevUnbox plays a reveal, to look at them from a script.
  if (RunService.IsStudio())
    player.AttributeChanged.Connect((name) => {
      const v = player.GetAttribute(name);
      if (name === 'DevUnbox' && typeIs(v, 'string')) {
        if (v === 'xp') unboxXp(rewards, SACK_XP);
        else unbox(rewards, v.split(':')[0], v.find('slow')[0] !== undefined ? 8 : 0, v.find('card')[0] !== undefined);
      }
      if (name !== 'DevLocker') return;
      if (!typeIs(v, 'string')) {
        if (lockerStatus.open) toggle();
        return;
      }
      const [t, s] = v.split(':') as [string, string | undefined];
      tab = t as Tab;
      outfits = s === 'outfits';
      const step = s !== undefined ? tonumber(s) : undefined;
      if (s !== undefined && tab === 'LOCKER' && !outfits) slot = s as Slot;
      if (!lockerStatus.open) toggle();
      roadStep = tab === 'SEASON' ? step : undefined;
      build();
    });

  let playedBefore: number | undefined;
  let remindedDay = -1;
  remote('Profile').OnClientEvent.Connect((v: unknown) => {
    view = v as ProfileView;
    onProfile(view);
    // Something new on the menu since the last match (12.19).
    const played = view.profile.matches;
    const opened = playedBefore !== undefined ? newlyOpen(playedBefore, played) : [];
    playedBefore = played;
    open.SetAttribute('Shut', isOpen('locker', played) ? undefined : true);
    for (const w of opened)
      afterShows(matchState(), () => toast(OPENED[w][0], OPENED[w][1], C.reward));
    header();
    if (lockerStatus.open) {
      if (tab === 'LOCKER' && refreshLocker) refreshLocker();
      else if (built !== stamp() || tab === 'LOCKER') build();
    }
    // Unfinished challenges with under three hours to go: one reminder a day (UX audit P11).
    const left = (resetTimes(os.time()).daily - os.time()) / 3600;
    const todo = view.challenges.filter((c) => !c.done).size();
    if (left <= 3 && todo > 0 && isOpen('challenges', played) && remindedDay !== view.profile.day) {
      remindedDay = view.profile.day;
      toast('CHALLENGES ENDING', `${todo} left today, new ones in ${math.max(1, math.ceil(left))}h`, C.reward);
    }
  });
  // Another hero picked while this is open: their outfit, not the last one's (9.5).
  player.GetAttributeChangedSignal('Animal').Connect(() => lockerStatus.open && build());
  remote('Unboxed').OnClientEvent.Connect((ids: unknown, xp: unknown, all: unknown) => {
    if (!typeIs(ids, 'table')) return;
    const got = (ids as string[]).mapFiltered((id) => item(id));
    const extra = typeIs(xp, 'number') ? xp : 0;
    if (all === true && got.size() + (extra > 0 ? 1 : 0) > 1)
      showHaul(rewards, { head: 'ALL OPENED!', items: got, xp: extra, line: extra > 0 ? 'No items left to find for the rest, so those gave XP.' : 'All yours. Wear them from the Locker.' });
    else if (got[0]) unbox(rewards, got[0].id);
    else if (extra > 0) unboxXp(rewards, extra);
  });
}
