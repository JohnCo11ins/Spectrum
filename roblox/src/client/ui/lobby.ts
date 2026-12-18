import { Players, RunService, SocialService, UserInputService, Workspace } from '@rbxts/services';
import { NEW_AUTO_JOIN, isNewPlayer } from 'shared/onboarding';
import { heroPortrait } from './portrait';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { MODES, type ModeId } from 'shared/modes';
import { matchState, remote } from 'shared/net';
import { FIRST_PICK, PICKABLE, PLAYLISTS, isPickable, winningPlaylist, type PlaylistId } from 'shared/playlists';
import { changeSettings, onSettings, playerSettings } from '../settings';
import { DEFAULT_LOADOUT, WEAPONS, isWeaponId, type WeaponId } from 'shared/weapons';
import { heroStage } from '../pickerStage';
import { glyphIcon, weaponCard, type GlyphId } from './icons';
import { tipsFor } from 'first/tips';
import { BODY, C, DISPLAY, MOTION, TYPE, body, button, calmUi, corner, make, plate, popIn, screen, setDisabled, setSelected, slideIn, stroke, title, tween, LAYER } from './style';
import { bar, keyCap, toast, tooltip } from './kit';
import { NEWS } from 'shared/live';
import { lockerStatus, settingsStatus } from './menus';
import { inputKind, keyLabel, usingPad } from '../binds';
import type { BindAction } from 'shared/settings';
import type { CueName } from '../sound';
import { latestProfile } from '../onboarding';
import { FIRST_WIN_XP, SEASON_ENDS } from 'shared/cosmetics';
import { play as playCue } from '../sound';

/** What each hero says when picked. */
const PICKED: Record<AnimalId, CueName> = { Chicken: 'pickChicken', Pig: 'pickPig', Cow: 'pickCow', Violet: 'pickViolet', Flint: 'pickFlint' };

/**
 * The lobby menu (plan 9.17), the first screen after loading. Your hero stands lit on the barn
 * stage (pickerStage.ts) in the middle, the way premium shooters open on your character, with
 * everything needed to get into a round around it:
 * - left: the game's sign, then your hero card: switch animal with one click, see its stats and
 *   your two weapons, and open the full hero and loadout picker;
 * - right: what plays next (one row per playlist to vote for, with live vote counts), and under
 *   it the big PLAY button with the round it joins and a bar counting down to joining by itself
 *   (after a minute, so nobody holds up a round by leaving the menu open);
 * - top right: your party (you and any friends in this server, by their Roblox pictures) and
 *   an invite button; bottom left: a rotating tip.
 * Choosing here counts as choosing before the match, so PLAY goes straight into the round.
 */
const player = Players.LocalPlayer;
const state = matchState();

export const lobbyStatus = {
  open: false,
  /** The full hero and loadout picker is up over the lobby (hud.ts runs it). */
  loadout: false,
  /** The hero was settled in the lobby: no need to open the picker again before the match. */
  chose: false,
};

const BANDS: Record<PlaylistId, Color3> = {
  everything: C.barn,
  teams: Color3.fromRGB(70, 140, 235),
  solo: C.hayDark,
  storm: Color3.fromRGB(150, 120, 230),
  war: Color3.fromRGB(235, 92, 64),
  heist: Color3.fromRGB(225, 170, 40),
  quick: Color3.fromRGB(90, 190, 120),
};

/** One clean picture for each playlist (UI audit B18): three overlapping badges read as a blob. */
const PLAYLIST_GLYPH: Record<PlaylistId, GlyphId> = {
  everything: 'crown',
  teams: 'flags',
  solo: 'crackedEgg',
  storm: 'twister',
  war: 'pitchfork',
  heist: 'egg',
  quick: 'clock',
};

/** The same stats, in the same order and colours, as the hero picker (UI audit C6). */
const STATS = [
  ['HEALTH', C.good],
  ['SPEED', C.sky],
  ['JETPACK', C.warn],
  ['TOUGHNESS', Color3.fromRGB(205, 110, 200)],
] as const;

/** How hard a hero is to knock about and down: weight against the damage it takes. */
export function toughness(id: AnimalId): number {
  const d = ANIMALS[id];
  return (d.mass * 2) / (d.takeBullet + d.takeExplosive);
}

function savedLoadout(): [WeaponId, WeaponId] {
  const saved = player.GetAttribute('Loadout');
  if (typeIs(saved, 'string')) {
    const [a, b] = saved.split(',');
    if (isWeaponId(a) && isWeaponId(b) && a !== b) return [a, b];
  }
  return [DEFAULT_LOADOUT[0], DEFAULT_LOADOUT[1]];
}

function myHero(): AnimalId {
  for (const v of [player.GetAttribute('HeroPick'), player.Character?.GetAttribute('Animal'), player.GetAttribute('Animal')])
    for (const id of ANIMAL_IDS) if (id === v) return id;
  return 'Chicken';
}

/** A soft dark edge so text reads on the lit stage: a gradient from one side. */
function shade(parent: Instance, side: 'left' | 'right' | 'bottom' | 'top', depth: number, dark: number): void {
  const horizontal = side === 'left' || side === 'right';
  const f = make('Frame', {
    BackgroundColor3: Color3.fromRGB(20, 12, 8),
    BorderSizePixel: 0,
    AnchorPoint: new Vector2(side === 'right' ? 1 : 0, side === 'bottom' ? 1 : 0),
    Position: UDim2.fromScale(side === 'right' ? 1 : 0, side === 'bottom' ? 1 : 0),
    Size: horizontal ? UDim2.fromScale(depth, 1) : UDim2.fromScale(1, depth),
    ZIndex: 0,
  }, parent);
  make('UIGradient', {
    Rotation: side === 'left' ? 0 : side === 'right' ? 180 : side === 'top' ? 90 : 270,
    Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1 - dark), new NumberSequenceKeypoint(1, 1)]),
  }, f);
}

/** A small caps heading with a gold rule under it. */
function heading(parent: Instance, text: string, y: number, w: number): void {
  title(parent, { Text: text, Position: UDim2.fromOffset(0, y), Size: UDim2.fromOffset(w, 20), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, TextStrokeTransparency: 0.5 });
  make('Frame', { BackgroundColor3: C.hay, BackgroundTransparency: 0.5, BorderSizePixel: 0, Position: UDim2.fromOffset(0, y + 24), Size: UDim2.fromOffset(w, 2) }, parent);
}

/** The pick PLAY uses when the player hasn't chosen (UX audit O2, L1): theirs, else Quick Matches
 * for a new player, else whatever the server is playing. */
function defaultPick(): PlaylistId {
  const mine = player.GetAttribute('MyVote');
  if (isPickable(mine)) return mine;
  // Last visit's pick (UX audit L2), unless it's one no longer offered.
  const saved = playerSettings().playlist;
  if (isPickable(saved)) return saved;
  const matches = player.GetAttribute('Matches');
  if (typeIs(matches, 'number') && isNewPlayer(matches)) return FIRST_PICK;
  const playing = state.GetAttribute('playlist');
  return isPickable(playing) ? playing : FIRST_PICK;
}

let watchingReturn = false;

export function startLobby(): void {
  // Sent back from a match (UX audit K1, K2, E2): the server marks you as in the lobby, and the
  // menu opens again here.
  if (!watchingReturn) {
    watchingReturn = true;
    player.GetAttributeChangedSignal('InLobby').Connect(() => {
      if (player.GetAttribute('InLobby') === true && !lobbyStatus.open) startLobby();
    });
  }
  // Under the settings, locker and photo buttons (and their panels), which stay usable from here.
  // The panels sit in the safe area, clear of the Roblox buttons; the shading behind them runs
  // edge to edge in a screen of its own.
  const canvas = screen('Lobby', LAYER.lobby);
  const gui = canvas.Parent as ScreenGui;
  const shadeCanvas = screen('LobbyShade', LAYER.lobbyShade, true);
  const shadeGui = shadeCanvas.Parent as ScreenGui;
  const stage = heroStage();
  lobbyStatus.open = true;
  let hero = myHero();
  stage.framing = 'lobby';
  stage.setOpen(true);
  stage.show(hero);

  const back = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, shadeCanvas);
  shade(back, 'left', 0.45, 0.75);
  shade(back, 'right', 0.42, 0.75);
  shade(back, 'bottom', 0.3, 0.6);
  shade(back, 'top', 0.18, 0.45);
  const root = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(16, 0), Size: new UDim2(1, -32, 1, -16) }, canvas);

  // ---- left: sign and hero card ---------------------------------------------------------
  const left = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(0, 64), Size: new UDim2(0, 340, 1, -64) }, root);
  // The loading screen's gold logo (UI audit C10), so the two screens belong together. Centred
  // over the hero (John), with the party plate in its old place at the top of the left column.
  const logo = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 10), Size: UDim2.fromOffset(340, 82) }, root);
  make('UIScale', { Scale: 1.25 }, logo);
  const word = make('TextLabel', {
    BackgroundTransparency: 1, Font: DISPLAY, Text: 'CLUCKSTORM', TextScaled: true, TextColor3: new Color3(1, 1, 1),
    Size: new UDim2(1, 0, 0, 58),
  }, logo);
  make('UIGradient', { Rotation: 90, Color: new ColorSequence([new ColorSequenceKeypoint(0, Color3.fromRGB(255, 248, 200)), new ColorSequenceKeypoint(0.55, C.hay), new ColorSequenceKeypoint(1, Color3.fromRGB(230, 130, 30))]) }, word);
  make('UIStroke', { Color: C.dark, Thickness: 4 }, word);
  const strap = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.1, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 58), Size: UDim2.fromOffset(250, 22) }, logo);
  corner(strap, 999);
  stroke(strap, C.hay, 2, 0.3);
  title(strap, { Text: 'JETPACK FARMYARD SHOWDOWN', Position: UDim2.fromOffset(12, 3), Size: new UDim2(1, -24, 1, -6), TextColor3: C.hay, TextStrokeTransparency: 1 });

  const card = make('Frame', { BackgroundColor3: C.panelBottom, BackgroundTransparency: 0.25, BorderSizePixel: 0, Position: UDim2.fromOffset(0, 80), Size: UDim2.fromOffset(340, 426) }, left);
  corner(card, 14);
  stroke(card, C.cream, 2, 0.75);
  const inner = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(18, 14), Size: new UDim2(1, -36, 1, -28) }, card);
  heading(inner, 'YOUR HERO', 0, 304);
  const heroName = title(inner, { Position: UDim2.fromOffset(0, 34), Size: UDim2.fromOffset(304, 40), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
  const heroRole = body(inner, { Position: UDim2.fromOffset(0, 76), Size: UDim2.fromOffset(304, 18), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });

  // One badge per animal: click to switch.
  const pick = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(0, 104), Size: UDim2.fromOffset(304, 80) }, inner);
  // A new player (UX audit O3, O4, O16): a lighter lobby, and a hero suggested to start with.
  const fresh = () => {
    const m = player.GetAttribute('Matches');
    return typeIs(m, 'number') && isNewPlayer(m);
  };
  const FIRST_HERO: AnimalId = 'Pig';
  const freshFns: (() => void)[] = [];
  const badges = new Map<AnimalId, [TextButton, UIStroke, TextLabel]>();
  const portraits = new Map<AnimalId, ReturnType<typeof heroPortrait>>();
  ANIMAL_IDS.forEach((id, i) => {
    // All the heroes share the sign's width, however many there are.
    const pitch = 310 / ANIMAL_IDS.size();
    const b = make('TextButton', { BackgroundColor3: C.pill, BackgroundTransparency: 0.35, AutoButtonColor: false, Text: '', Position: UDim2.fromOffset(i * pitch, 0), Size: UDim2.fromOffset(pitch - 6, 80) }, pick);
    corner(b, 12);
    const edge = stroke(b, C.hay, 3, 1);
    const icon = heroPortrait(id, 52, b, C.dark);
    icon.frame.AnchorPoint = new Vector2(0.5, 0);
    icon.frame.Position = new UDim2(0.5, 0, 0, 4);
    portraits.set(id, icon);
    const name = title(b, { Text: ANIMALS[id].displayName.upper(), AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -2), Size: new UDim2(1, -4, 0, 16), TextColor3: C.cream });
    b.MouseEnter.Connect(() => tween(b, MOTION.FADE, { BackgroundTransparency: 0.15 }));
    b.MouseLeave.Connect(() => tween(b, MOTION.FADE, { BackgroundTransparency: 0.35 }));
    b.Activated.Connect(() => {
      if (hero === id) return;
      hero = id;
      remote('ChooseAnimal').FireServer(id);
      player.SetAttribute('HeroPick', id);
      // A cluck, oink or moo as the hero steps up (UX audit L10).
      playCue(PICKED[id]);
      stage.show(id);
      popIn(b);
      showHero();
    });
    // What each hero is like, on hover (UX audit O17).
    tooltip(b, ANIMALS[id].role);
    if (id === FIRST_HERO) {
      const tag = make('TextLabel', { BackgroundColor3: C.hay, BorderSizePixel: 0, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, 4, 0, -6), Size: UDim2.fromOffset(40, 18), Font: DISPLAY, TextScaled: true, TextColor3: C.dark, Text: 'TRY', Visible: false, ZIndex: 3 }, b);
      corner(tag, 9);
      tooltip(tag, 'A good first hero: balanced, and easy to play');
      freshFns.push(() => (tag.Visible = fresh()));
    }
    badges.set(id, [b, edge, name]);
  });

  const most = { speed: 0, jet: 0, health: 0, tough: 0 };
  for (const id of ANIMAL_IDS) {
    const d = ANIMALS[id];
    most.speed = math.max(most.speed, d.walkSpeed);
    most.jet = math.max(most.jet, d.jetEnergy / d.jetDrain);
    most.health = math.max(most.health, d.health);
    most.tough = math.max(most.tough, toughness(id));
  }
  const jetSeconds = (id: AnimalId) => math.floor((ANIMALS[id].jetEnergy / ANIMALS[id].jetDrain) * 10 + 0.5) / 10;
  const fills: Frame[] = [];
  // Each bar says its number when you rest on it (UI audit B6).
  const exact = [
    () => `${ANIMALS[hero].health} health (most ${most.health})`,
    () => `${ANIMALS[hero].walkSpeed} walking speed (fastest ${most.speed})`,
    () => `${jetSeconds(hero)} seconds of jetpack (most ${math.floor(most.jet * 10 + 0.5) / 10})`,
    () => 'How hard it is to knock about: weight against the damage it takes',
  ];
  // Each stat's number beside its bar (UI audit C7), all on one scale out of 10; the exact
  // figures are in the tooltips (four different units side by side, playtest #3).
  const tenth = (v: number, top: number) => `${math.clamp(math.floor((v / math.max(top, 1e-3)) * 10 + 0.5), 1, 10)}/10`;
  const numbers = [
    () => tenth(ANIMALS[hero].health, most.health),
    () => tenth(ANIMALS[hero].walkSpeed, most.speed),
    () => tenth(jetSeconds(hero), most.jet),
    () => tenth(toughness(hero), most.tough),
  ];
  const values: TextLabel[] = [];
  STATS.forEach(([name, color], i) => {
    const y = 194 + i * 24;
    body(inner, { Text: name, Position: UDim2.fromOffset(0, y), Size: UDim2.fromOffset(96, 18), TextSize: TYPE.small, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
    const b = bar(inner, { Position: UDim2.fromOffset(100, y + 4), Size: UDim2.fromOffset(150, 10) }, color, 0.5);
    tooltip(b.frame, exact[i]);
    fills.push(b.fill);
    values.push(title(inner, { AnchorPoint: new Vector2(1, 0), Position: UDim2.fromOffset(304, y), Size: UDim2.fromOffset(48, 18), TextSize: TYPE.small, TextScaled: false, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Right }));
  });

  // The two weapons you carry, and the way into the full picker.
  body(inner, { Text: 'LOADOUT', Position: UDim2.fromOffset(0, 294), Size: UDim2.fromOffset(96, 18), TextSize: TYPE.small, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
  const guns = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(0, 314), Size: UDim2.fromOffset(150, 44) }, inner);
  make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, Padding: new UDim(0, 6), VerticalAlignment: Enum.VerticalAlignment.Center }, guns);
  const change = button(inner, { Text: 'WEAPONS', AnchorPoint: new Vector2(1, 0), Position: UDim2.fromOffset(304, 316), Size: UDim2.fromOffset(150, 40) }, C.cream);
  change.Activated.Connect(() => {
    lobbyStatus.loadout = true;
  });
  // What each does, in a word or two, without opening the picker (UX audit L11).
  const roles = body(inner, { Text: '', Position: UDim2.fromOffset(0, 360), Size: UDim2.fromOffset(304, 16), TextSize: TYPE.small, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd });
  // Your level, today's challenges and sacks at a glance, without opening the Locker (UX audit L21).
  const glance = body(inner, { Text: '', Position: UDim2.fromOffset(0, 382), Size: UDim2.fromOffset(304, 16), TextSize: TYPE.small, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd });
  tooltip(glance, 'Open the Locker for your challenges and feed sacks');
  const seasonLeft = body(card, { Text: '', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -18, 0, 34), Size: UDim2.fromOffset(200, 14), TextScaled: false, TextSize: TYPE.small, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Right });
  const firstWin = title(card, { Text: '', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -18, 0, 16), Size: UDim2.fromOffset(170, 16), TextScaled: false, TextSize: TYPE.small, TextColor3: C.reward, TextXAlignment: Enum.TextXAlignment.Right });
  let glanceSerial = -1;
  const showGlance = () => {
    if (latestProfile.serial === glanceSerial) return;
    glanceSerial = latestProfile.serial;
    const v = latestProfile.view;
    if (!v) return;
    const done = v.challenges.filter((c) => c.done).size();
    const sacks = v.profile.sacks;
    glance.Text = `LEVEL ${v.level}  ·  ${done}/${v.challenges.size()} CHALLENGES DONE${sacks > 0 ? `  ·  ${sacks} SACK${sacks === 1 ? '' : 'S'} TO OPEN` : ''}`;
    // The daily first-win bonus, while it's still there to win (UX audit P21).
    firstWin.Text = v.profile.firstWinDay !== math.floor(os.time() / 86400) ? `FIRST WIN TODAY: +${FIRST_WIN_XP} XP` : '';
    // The season's end, so there's a reason not to wait (UX audit P13).
    const days = math.ceil((SEASON_ENDS - os.time()) / 86400);
    // Only in its last two weeks, when it's news; otherwise it crowded the first-win line (playtest #12).
    seasonLeft.Text = days > 0 && days <= 14 ? `SEASON ENDS IN ${days} DAY${days === 1 ? '' : 'S'}` : '';
  };
  let shownGuns = '';
  const showGuns = () => {
    const [a, b] = savedLoadout();
    const key = `${a},${b}`;
    if (key === shownGuns) return;
    shownGuns = key;
    guns.ClearAllChildren();
    roles.Text = `${WEAPONS[a].role}  ·  ${WEAPONS[b].role}`;
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, Padding: new UDim(0, 6), VerticalAlignment: Enum.VerticalAlignment.Center }, guns);
    // The same weapon cards as the picker and the match (UI audit B17, C8).
    for (const w of [a, b]) {
      const card = weaponCard(w, 70, 44, guns, false, false);
      card.Name = WEAPONS[w].displayName;
      // What it does, not just its name (UX audit O18).
      tooltip(card, `${WEAPONS[w].displayName}: ${WEAPONS[w].description}`);
    }
  };

  const showHero = () => {
    const d = ANIMALS[hero];
    heroName.Text = d.displayName.upper();
    heroRole.Text = d.role.split(':')[0].upper() + (fresh() && hero === FIRST_HERO ? '  ·  GOOD FIRST PICK' : '');
    values.forEach((v, i) => (v.Text = numbers[i]()));
    for (const [id, [b, edge, name]] of badges) {
      const on = id === hero;
      edge.Transparency = on ? 0 : 1;
      b.BackgroundColor3 = on ? C.secondary : C.pill;
      name.TextColor3 = on ? C.hay : C.cream;
      portraits.get(id)?.pick(on);
    }
  };
  showHero();

  // ---- right: what plays next and PLAY ------------------------------------------------------
  // Level with the party plate on the left (John: balanced menus).
  const right = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, 0, 0, 64), Size: new UDim2(0, 380, 1, -64) }, root);
  // As tall as the modes on offer need, plus the AI level row under them.
  const CARD_H = 36 + PICKABLE.size() * 62 + 80;
  const nextCard = make('Frame', { BackgroundColor3: C.panelBottom, BackgroundTransparency: 0.25, BorderSizePixel: 0, Size: UDim2.fromOffset(380, CARD_H) }, right);
  corner(nextCard, 14);
  stroke(nextCard, C.cream, 2, 0.75);
  const list = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(16, 14), Size: new UDim2(1, -32, 1, -28) }, nextCard);
  // A short screen (phones draw everything bigger: launch phase 3): the vote card shrinks to
  // leave room for PLAY under it, rather than running into it.
  const cardFit = make('UIScale', {}, nextCard);
  // PLAY sits right under the card (John): set once PLAY exists, below.
  let placePlay: (() => void) | undefined;
  const fitCard = () => {
    const fit = canvas.FindFirstChild('Fit') as UIScale | undefined;
    const k = fit?.Scale ?? 1;
    const tall = right.AbsoluteSize.Y / math.max(0.01, k);
    cardFit.Scale = math.clamp((tall - 158) / CARD_H, 0.6, 1);
    placePlay?.();
  };
  right.GetPropertyChangedSignal('AbsoluteSize').Connect(fitCard);
  task.defer(fitCard);
  heading(list, 'PICK A MODE', 0, 348);
  // Your pick is filled in for you (UX audit O2, L1) and sent when you press PLAY, unless you choose.
  let voted = false;
  if (!isPickable(player.GetAttribute('MyVote'))) player.SetAttribute('MyVote', defaultPick());
  const rows = new Map<PlaylistId, { row: TextButton; edge: UIStroke; votes: TextLabel; check: TextLabel }>();
  PICKABLE.forEach((pl, i) => {
    // House-style rows (UI audit C2): dark, lighter on hover, gold-edged when picked.
    const row = make('TextButton', { BackgroundColor3: C.pill, BackgroundTransparency: 0.35, AutoButtonColor: false, Text: '', Position: UDim2.fromOffset(0, 36 + i * 62), Size: UDim2.fromOffset(348, 58) }, list);
    corner(row, 10);
    const edge = stroke(row, C.hay, 3, 1);
    const band = make('Frame', { BackgroundColor3: BANDS[pl.id], BorderSizePixel: 0, Size: new UDim2(0, 6, 1, -16), Position: UDim2.fromOffset(8, 8) }, row);
    corner(band, 3);
    const icon = glyphIcon(PLAYLIST_GLYPH[pl.id], 42, row, C.hay);
    icon.AnchorPoint = new Vector2(0, 0.5);
    icon.Position = new UDim2(0, 30, 0.5, 0);
    // Names share one size (only a name too long for the row shrinks); the lines are all one size.
    title(row, { Text: pl.name.upper(), Position: UDim2.fromOffset(86, 4), Size: UDim2.fromOffset(186, 20), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left, TextScaled: true });
    make('UITextSizeConstraint', { MaxTextSize: 19 }, row.FindFirstChildOfClass('TextLabel')!);
    // Readable descriptions (UI audit C1): the only place each mode is explained.
    body(row, { Text: pl.blurb, Position: UDim2.fromOffset(86, 24), Size: UDim2.fromOffset(190, 32), TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, TextScaled: false, TextSize: TYPE.small, TextWrapped: true });
    // The votes and your pick as pills you can see from across the screen (UI audit C18).
    const votes = title(row, { Text: '', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -8, 0, 6), Size: UDim2.fromOffset(62, 20), TextSize: TYPE.small, TextScaled: false, TextColor3: C.light, BackgroundColor3: C.secondary, BackgroundTransparency: 0, TextStrokeTransparency: 1 });
    corner(votes, 999);
    const check = title(row, { Text: 'PICKED', AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -8, 1, -6), Size: UDim2.fromOffset(62, 20), TextSize: TYPE.small, TextScaled: false, TextColor3: C.dark, BackgroundColor3: C.hay, BackgroundTransparency: 0, Visible: false, TextStrokeTransparency: 1 });
    corner(check, 999);
    row.MouseEnter.Connect(() => tween(row, MOTION.FADE, { BackgroundTransparency: 0.15 }));
    row.MouseLeave.Connect(() => tween(row, MOTION.FADE, { BackgroundTransparency: 0.35 }));
    row.Activated.Connect(() => {
      voted = true;
      remote('Vote').FireServer(pl.id);
      player.SetAttribute('MyVote', pl.id);
      changeSettings({ playlist: pl.id });
      popIn(row);
      refresh();
    });
    rows.set(pl.id, { row, edge, votes, check });
  });

  // How good the AI animals that fill empty places are: the server plays the level most pick.
  const skillY = 36 + PICKABLE.size() * 62 + 4;
  // As plain to read as the buttons beside it (playtest #9).
  const skillLabel = title(list, { Text: 'AI PLAYERS', Position: UDim2.fromOffset(0, skillY + 8), Size: UDim2.fromOffset(96, 20), TextScaled: false, TextSize: TYPE.small + 2, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
  const skills = new Map<string, TextButton>();
  const skillNote = body(list, { Text: '', Position: UDim2.fromOffset(0, skillY + 40), Size: UDim2.fromOffset(348, 16), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
  // Hidden until a player has a few matches behind them (UX audit O3).
  freshFns.push(() => {
    skillLabel.Visible = !fresh();
    skillNote.Visible = !fresh();
    for (const [, b] of skills) b.Visible = !fresh();
  });
  const showSkill = () => {
    const mine = (player.GetAttribute('MyAISkill') as string | undefined) ?? 'normal';
    const playing = state.GetAttribute('aiSkill');
    for (const [id, b] of skills) {
      setSelected(b, id === mine);
      b.Text = id.upper();
      // The level being played, if the vote went another way: a gold dot under it.
      const dot = b.FindFirstChild('Playing') as Frame | undefined;
      if (dot) dot.Visible = id === playing && id !== mine;
    }
    // Say it when the vote went another way (UX audit L22), not just with a dot.
    skillNote.Text = typeIs(playing, 'string') && playing !== mine ? `Most players voted ${playing.upper()}: that's the level played` : '';
  };
  (['easy', 'normal', 'hard'] as const).forEach((id, i) => {
    // The same picked-in-gold choice as every tab (UI audit B1).
    const b = button(list, { Text: id.upper(), Position: UDim2.fromOffset(96 + i * 86, skillY), Size: UDim2.fromOffset(80, 36) }, C.secondary);
    make('UITextSizeConstraint', { MaxTextSize: 16 }, b);
    const dot = make('Frame', { Name: 'Playing', BackgroundColor3: C.hay, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 1.2, 0), Size: UDim2.fromOffset(6, 6), Visible: false }, b);
    corner(dot, 3);
    tooltip(b, () => (id === 'easy' ? 'AI players that miss more and react slowly' : id === 'normal' ? 'AI players about as good as most people' : 'AI players that aim well and use cover'));
    b.Activated.Connect(() => {
      remote('AISkill').FireServer(id, true);
      player.SetAttribute('MyAISkill', id);
      changeSettings({ aiSkill: id });
      popIn(b);
      showSkill();
    });
    skills.set(id, b);
  });
  // Tell the server this player's pick (Normal until they choose), so the vote counts them.
  // Not a choice of theirs: a new player who never picks is counted as Easy by the server.
  // Last visit's AI level counts as a choice (UX audit L2), once the settings have arrived.
  const savedSkill = playerSettings().aiSkill;
  if (player.GetAttribute('MyAISkill') === undefined && savedSkill !== '') player.SetAttribute('MyAISkill', savedSkill);
  remote('AISkill').FireServer((player.GetAttribute('MyAISkill') as string | undefined) ?? 'normal', player.GetAttribute('MyAISkill') !== undefined);
  state.GetAttributeChangedSignal('aiSkill').Connect(showSkill);
  showSkill();

  // PLAY, with the round it joins above and the countdown under it.
  // What it joins and who's here on a plate of their own, PLAY under it (UI audit C4).
  const playBox = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(380, 150) }, right);
  placePlay = () => (playBox.Position = UDim2.fromOffset(0, CARD_H * cardFit.Scale + 12));
  placePlay();
  const infoPlate = plate(playBox, { Size: UDim2.fromOffset(380, 36) }, undefined);
  const nextLine = title(infoPlate, { Text: '', Position: UDim2.fromOffset(18, 0), Size: new UDim2(1, -112, 1, 0), TextScaled: true, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd });
  // Shrinks to fit the mode and its playlist rather than cutting them off.
  make('UITextSizeConstraint', { MaxTextSize: TYPE.small + 1, MinTextSize: 10 }, nextLine);
  const countLine = title(infoPlate, { Text: '', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -12, 0, 0), Size: UDim2.fromOffset(92, 36), TextSize: TYPE.small + 1, TextScaled: false, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Right });
  const play = button(playBox, { Text: 'PLAY', Position: UDim2.fromOffset(0, 44), Size: UDim2.fromOffset(380, 92) });
  // A controller starts on PLAY (UI audit E22).
  play.SetAttribute('PadFirst', true);
  // Before a mode is picked, PLAY is switched off and says what to do (UI audit C3, C5).
  const playOff = title(play, { Text: 'PICK A MODE', Position: UDim2.fromScale(0, -0.05), Size: UDim2.fromScale(1, 0.72), TextColor3: C.dark, TextStrokeTransparency: 1, Visible: false, ZIndex: play.ZIndex + 3 });
  const playHint = title(play, { Text: 'Pick one from the list above', AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, 4), Size: new UDim2(1, 0, 0, 18), TextSize: TYPE.small + 1, TextScaled: false, TextColor3: C.dark, TextStrokeTransparency: 1, Visible: false, ZIndex: play.ZIndex + 3 });
  play.TextColor3 = C.dark;
  make('UIGradient', {
    Color: new ColorSequence([
      new ColorSequenceKeypoint(0, Color3.fromRGB(255, 232, 130)),
      new ColorSequenceKeypoint(1, Color3.fromRGB(245, 180, 40)),
    ]),
    Rotation: 90,
  }, play);
  // A gleam that sweeps across the button now and then.
  const gleamClip = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ClipsDescendants: true, ZIndex: play.ZIndex + 1 }, play);
  corner(gleamClip, 12);
  const gleam = make('Frame', { BackgroundColor3: Color3.fromRGB(255, 255, 255), BackgroundTransparency: 0.6, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(-0.2, 0, 0.5, 0), Size: new UDim2(0, 40, 2, 0), Rotation: 20 }, gleamClip);
  make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, 0.2), new NumberSequenceKeypoint(1, 1)]) }, gleam);
  const playScale = make('UIScale', {}, play);
  play.MouseEnter.Connect(() => tween(playScale, MOTION.POP, { Scale: 1.04 }));
  play.MouseLeave.Connect(() => tween(playScale, MOTION.POP, { Scale: 1 }));
  // Controller players see which buttons work here (UI audit C20).
  const padHints = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0), Position: UDim2.fromOffset(380, 142), Size: UDim2.fromOffset(380, 30), Visible: false }, playBox);
  make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Right, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 6) }, padHints);
  ([['D-PAD', 'Move'], ['A', 'Choose']] as const).forEach(([cap, word], i) => {
    keyCap(padHints, { LayoutOrder: i * 2, Size: UDim2.fromOffset(cap.size() > 1 ? 64 : 30, 26) }, cap);
    body(padHints, { Text: word, LayoutOrder: i * 2 + 1, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 26), TextSize: TYPE.small, TextColor3: C.light });
  });

  // ---- top left: party ----------------------------------------------------------------
  // Your party on a plate with its invite button, so they read as one (UI audit C16); above the
  // hero card (John), where the logo was.
  const party = plate(left, { Size: UDim2.fromOffset(340, 68) }, undefined);
  title(party, { Text: 'PARTY', Position: UDim2.fromOffset(18, 0), Size: UDim2.fromOffset(60, 50), TextSize: TYPE.small, TextScaled: false, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
  const faces = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(70, 4), Size: new UDim2(1, -224, 0, 44) }, party);
  make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Right, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 6) }, faces);
  const invite = button(party, { Text: '+ INVITE', AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -6, 0, 26), Size: UDim2.fromOffset(140, 40) }, C.cream);
  tooltip(invite, 'Ask your Roblox friends to join you. When one plays a match, you get a feed sack.');
  invite.Activated.Connect(() => {
    // Say why when Roblox won't open invites (UX audit S3).
    const [ok, can] = pcall(() => SocialService.CanSendGameInviteAsync(player));
    if (!ok) return toast("CAN'T INVITE RIGHT NOW", 'Roblox didn’t answer. Try again in a moment.', C.bad);
    if (!can) return toast("INVITES ARE OFF", 'Roblox doesn’t allow invites from this account. A parent can change this in Roblox settings.', C.bad);
    pcall(() => SocialService.PromptGameInvite(player));
  });
  // Under the plate: what your party is doing, or what inviting earns (UX audit S4, S8, L16, L17).
  const partyLine = body(party, {
    Text: '', Position: UDim2.fromOffset(18, 48), Size: new UDim2(1, -30, 0, 16),
    TextScaled: false, TextSize: TYPE.small, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Right, TextTruncate: Enum.TextTruncate.AtEnd,
  });
  const statusOf = (p: Player) => {
    if (p.GetAttribute('InLobby') !== true) return 'in a match';
    const pick = PLAYLISTS.find((x) => x.id === p.GetAttribute('Playlist'));
    return pick ? `ready, picked ${pick.name}` : 'in the menu';
  };
  let partyNow: Player[] = [player];
  const showPartyLine = () => {
    const others = partyNow.filter((p) => p !== player);
    partyLine.Text = others.size() === 0
      ? 'Invite a friend: when they play a match, you get a feed sack'
      : `${others.map((p) => `${p.DisplayName} ${statusOf(p)}`).join('  ·  ')}  ·  First to press PLAY takes the party`;
  };
  const pictures = new Map<number, string>();
  const face = (p: Player, order: number) => {
    const holder = make('Frame', { BackgroundColor3: C.woodDark, BorderSizePixel: 0, Size: UDim2.fromOffset(40, 40), LayoutOrder: order }, faces);
    corner(holder, 20);
    // Their level, record and where they are (UX audit S15, L16).
    tooltip(holder, () => {
      if (p === player) return 'You';
      const lv = p.GetAttribute('Level');
      const rec = p.GetAttribute('Record');
      return `${p.DisplayName}: ${statusOf(p)}${typeIs(lv, 'number') ? ` · Level ${lv}` : ''}${typeIs(rec, 'string') ? ` · ${rec}` : ''}`;
    });
    if (p !== player) {
      const dot = make('Frame', { Name: 'Status', BackgroundColor3: p.GetAttribute('InLobby') === true ? C.hay : C.good, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(1, -4, 1, -4), Size: UDim2.fromOffset(12, 12), ZIndex: 4 }, holder);
      corner(dot, 6);
      stroke(dot, C.dark, 1.5);
    }
    stroke(holder, p === player ? C.hay : C.cream, 2, p === player ? 0 : 0.3);
    const img = make('ImageLabel', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), Image: pictures.get(p.UserId) ?? '' }, holder);
    corner(img, 22);
    if (!pictures.has(p.UserId))
      task.spawn(() => {
        const [ok, url] = pcall(() => Players.GetUserThumbnailAsync(p.UserId, Enum.ThumbnailType.HeadShot, Enum.ThumbnailSize.Size100x100));
        if (ok && typeIs(url, 'string')) {
          pictures.set(p.UserId, url);
          if (img.Parent) img.Image = url;
        }
      });
  };

  let tipAt = os.clock();
  // ---- bottom left: tip ---------------------------------------------------------------
  // On a plate, so it reads over the bright barn floor (UI audit C12). What's new in the latest
  // update takes turns with the tips here (C11).
  const tipBox = plate(root, { AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 0, 1, 0), Size: UDim2.fromOffset(340, 66) }, C.hay);
  const tipHead = title(tipBox, { Text: 'TIP', Position: UDim2.fromOffset(18, 6), Size: UDim2.fromOffset(40, 18), TextSize: TYPE.small, TextScaled: false, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
  const tip = make('TextLabel', { BackgroundTransparency: 1, Font: BODY, TextColor3: C.light, TextWrapped: true, TextSize: TYPE.small + 2, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, Position: UDim2.fromOffset(18, 24), Size: new UDim2(1, -30, 0, 38), Text: '' }, tipBox);
  tipHead.Size = UDim2.fromOffset(300, 18);
  const latest = NEWS[0];
  const notes: [string, string][] = [];
  // Patch notes mean nothing on a first visit: tips only (UX audit O4).
  // Numbered, so it's plain they're one update's list taking turns, not a new message each visit (playtest #205).
  if (latest && !fresh())
    latest.lines.forEach((line, i) => notes.push([`WHAT'S NEW IN ${latest.version}  ·  ${i + 1} OF ${latest.lines.size()}`, line]));
  for (const t of tipsFor(inputKind(), (a) => keyLabel(a as BindAction))) notes.push(['TIP', t]);
  let note = 0;
  const showNote = () => {
    let [head, line] = notes[note % notes.size()];
    note++;
    for (let i = 0; i < notes.size() && fresh() && head !== 'TIP'; i++) {
      [head, line] = notes[note % notes.size()];
      note++;
    }
    tipHead.Text = head;
    tip.Text = line;
  };
  showNote();
  // Click the box for the next one; hovering holds it (UX audit L13).
  let overTip = false;
  tipBox.MouseEnter.Connect(() => (overTip = true));
  tipBox.MouseLeave.Connect(() => (overTip = false));
  const tipNext = make('TextButton', { BackgroundTransparency: 1, Text: '', Size: UDim2.fromScale(1, 1), ZIndex: tip.ZIndex + 1 }, tipBox);
  tipNext.Activated.Connect(() => {
    showNote();
    tipAt = os.clock();
  });
  tooltip(tipNext, 'Click for the next tip');
  const applyFresh = () => {
    for (const fn of freshFns) fn();
    showHero();
    if (fresh() && tipHead.Text !== 'TIP') showNote();
  };
  applyFresh();

  // ---- live state ------------------------------------------------------------------------
  const friendCache = new Map<number, boolean>();
  let shownFaces = '';
  const refresh = () => {
    const modeId = state.GetAttribute('mode') as ModeId | undefined;
    const farm = state.GetAttribute('farm');
    const count = Players.GetPlayers().size();
    // A match already under way is joined as it is; otherwise the next one is built for the pick.
    const phase = state.GetAttribute('phase');
    const busy = (phase === 'live' || phase === 'countdown') && modeId !== undefined;
    // A battle royale under way can't be joined: PLAY says you'll watch until the next (UX audit L19).
    const watchOnly = phase === 'live' && modeId !== undefined && MODES[modeId].respawnSeconds < 0;
    const picked = PICKABLE.find((p) => p.id === player.GetAttribute('MyVote'));
    const counts = new Map<string, number>();
    for (const part of ((state.GetAttribute('votes') as string | undefined) ?? '').split(',')) {
      const [id, n] = part.split(':');
      if (id && n) counts.set(id, tonumber(n) ?? 0);
    }
    // The playlist that would win now, with your pick counted as it will be when you press PLAY,
    // and the mode it plays next (UX audit L3, L4, L5).
    const ballots: PlaylistId[] = [];
    for (const pl of PICKABLE) for (let i = 0; i < (counts.get(pl.id) ?? 0); i++) ballots.push(pl.id);
    if (!voted && picked) ballots.push(picked.id);
    const winner = winningPlaylist(ballots);
    const nextUp = new Map<string, string>();
    for (const part of ((state.GetAttribute('nextUp') as string | undefined) ?? '').split(',')) {
      const [id, m] = part.split(':');
      if (id && m && MODES[m as ModeId]) nextUp.set(id, MODES[m as ModeId].name.upper());
    }
    const tie = winner === 'everything' && picked?.id !== 'everything' && ballots.size() > 1;
    const winName = PLAYLISTS.find((p) => p.id === winner)?.name.upper() ?? '';
    const upNext = nextUp.get(winner);
    const left = state.GetAttribute('timeLeft');
    const clock = typeIs(left, 'number') ? `${math.floor(left / 60)}:${'%02d'.format(math.floor(left % 60))}` : '';
    // A match under way: its score and time left, so you know if it's worth joining (L18).
    const scores = ((state.GetAttribute('scores') as string | undefined) ?? '').split(',');
    const score = busy && MODES[modeId].teams === 2 && scores.size() === 2 ? `  ${scores[0]}-${scores[1]}` : '';
    nextLine.Text = busy
      ? phase === 'countdown'
        ? `STARTING: ${MODES[modeId].name.upper()} IN ${math.ceil((left as number | undefined) ?? 0)}`
        : `NOW: ${MODES[modeId].name.upper()}${score}  ·  ${clock} LEFT`
      : !picked
        ? 'NO MODE PICKED YET'
        : tie
          ? `TIED VOTE: ALL MODES IN TURN${upNext ? ` · ${upNext}` : ''}`
          : winner === picked.id
            ? // Which mode, and that the playlist you picked chose it (playtest #8).
              upNext !== undefined && upNext !== picked.name.upper() ? `NEXT: ${upNext}  ·  FROM ${picked.name.upper()}` : `NEXT: ${upNext ?? picked.name.upper()}`
            : `MOST VOTES: ${winName}${upNext ? ` · ${upNext}` : ''}`;
    // With few people here, AI animals fill the match (UX audit L7).
    countLine.Text = count < 4 ? `${count} HERE + AI` : `${count} HERE`;
    const ready = picked !== undefined;
    // WATCH sits above its line, like PICK A MODE does.
    play.Text = ready && !watchOnly ? 'PLAY' : '';
    playOff.Text = ready ? 'WATCH' : 'PICK A MODE';
    setDisabled(play, !ready);
    playOff.Visible = !ready || watchOnly;
    playHint.Text = ready ? 'You play in the next match' : 'Pick one from the list above';
    playHint.Visible = !ready || watchOnly;
    const mine = player.GetAttribute('MyVote');
    for (const [id, r] of rows) {
      const n = counts.get(id) ?? 0;
      r.votes.Text = n > 0 ? `${n} ${n === 1 ? 'VOTE' : 'VOTES'}` : '';
      r.votes.BackgroundTransparency = n > 0 ? 0 : 1;
      const on = id === mine;
      r.edge.Transparency = on ? 0 : 1;
      r.check.Visible = on;
      r.row.BackgroundColor3 = on ? C.secondary : C.pill;
    }
    // Only rebuild the faces when who's shown changes (UI audit B22).
    const shownNow: Player[] = [player];
    for (const p of Players.GetPlayers()) {
      if (p === player) continue;
      // Came with you through an invite or by following: party too (UX audit L14).
      if (p.GetAttribute('CameWith') === player.UserId || player.GetAttribute('CameWith') === p.UserId) {
        shownNow.push(p);
        continue;
      }
      let f = friendCache.get(p.UserId);
      if (f === undefined) {
        friendCache.set(p.UserId, false);
        task.spawn(() => {
          const [ok, yes] = pcall(() => player.IsFriendsWithAsync(p.UserId as unknown as User));
          friendCache.set(p.UserId, ok && yes === true);
          if (ok && yes === true) refresh();
        });
        f = false;
      }
      if (f) shownNow.push(p);
    }
    partyNow = shownNow;
    showPartyLine();
    const key = shownNow.map((p) => `${p.UserId}${p.GetAttribute('InLobby') === true ? 'm' : 'g'}`).join(',');
    if (key === shownFaces) return;
    shownFaces = key;
    faces.GetChildren().forEach((c) => c.IsA('Frame') && c.Destroy());
    // Room for five: four faces and a "+3" when there are more (UX audit L15).
    const extra = shownNow.size() > 5 ? shownNow.size() - 4 : 0;
    shownNow.filter((_, i) => extra === 0 || i < 4).forEach((p, i) => face(p, i));
    if (extra > 0) {
      const more = make('Frame', { BackgroundColor3: C.pill, BorderSizePixel: 0, Size: UDim2.fromOffset(40, 40), LayoutOrder: 10 }, faces);
      corner(more, 20);
      stroke(more, C.cream, 2, 0.3);
      title(more, { Text: `+${extra}`, Size: UDim2.fromScale(1, 1), TextScaled: false, TextSize: 17, TextColor3: C.light });
      tooltip(more, shownNow.filter((_, i) => i >= 4).map((p) => p.DisplayName).join(', '));
    }
  };
  refresh();
  showGuns();
  tooltip(countLine, 'AI players fill the empty places, so a match starts even with few people here');
  // Let go when the lobby closes, so opening it again (back from a match) doesn't double them up.
  const links: RBXScriptConnection[] = [
    player.GetAttributeChangedSignal('Matches').Connect(applyFresh),
    state.GetAttributeChangedSignal('votes').Connect(refresh),
    state.GetAttributeChangedSignal('mode').Connect(refresh),
    state.GetAttributeChangedSignal('phase').Connect(refresh),
    state.GetAttributeChangedSignal('farm').Connect(refresh),
    state.GetAttributeChangedSignal('nextUp').Connect(refresh),
    state.GetAttributeChangedSignal('scores').Connect(refresh),
    state.GetAttributeChangedSignal('timeLeft').Connect(refresh),
    Players.PlayerAdded.Connect(refresh),
    Players.PlayerRemoving.Connect(() => task.defer(refresh)),
    player.GetAttributeChangedSignal('Loadout').Connect(showGuns),
  ];

  slideIn(left, 'left');
  slideIn(right, 'right');
  slideIn(party, 'top');

  let closed = false;
  // Saved picks arrive a moment after the lobby opens: use them if nothing was chosen yet (L2).
  onSettings((saved) => {
    if (closed || voted) return;
    if (isPickable(saved.playlist) && saved.playlist !== player.GetAttribute('MyVote')) {
      player.SetAttribute('MyVote', saved.playlist);
      refresh();
    }
    if (saved.aiSkill !== '' && player.GetAttribute('MyAISkill') === undefined) {
      player.SetAttribute('MyAISkill', saved.aiSkill);
      remote('AISkill').FireServer(saved.aiSkill, true);
      showSkill();
    }
  });
  let gleamAt = os.clock() + 1.5;
  const conn = RunService.RenderStepped.Connect(() => {
    if (closed) return;
    showGlance();
    // The full picker opens over the lobby on the same stage; the lobby steps aside for it.
    const covered = lobbyStatus.loadout;
    // The Locker and Settings draw over the lobby: its panels step aside rather than poke out
    // round their edges (UI audit C21).
    gui.Enabled = !covered && !lockerStatus.open && !settingsStatus.open;
    shadeGui.Enabled = !covered;
    padHints.Visible = usingPad();
    if (!covered) {
      stage.setOpen(true);
      // The Locker may have the hero in its try-on window.
      if (stage.framing !== 'window') stage.framing = 'lobby';
      const now = myHero();
      if (now !== hero) {
        hero = now;
        stage.show(hero);
        showHero();
      }
    }
    const d = ANIMALS[hero];
    const shares = [d.health / most.health, d.walkSpeed / most.speed, d.jetEnergy / d.jetDrain / most.jet, toughness(hero) / most.tough];
    fills.forEach((f, i) => {
      const want = math.clamp(shares[i], 0.08, 1);
      f.Size = UDim2.fromScale(f.Size.X.Scale + (want - f.Size.X.Scale) * 0.15, 1);
    });
    // Long enough to read a long tip (UX audit L12); held while the pointer is over it.
    if (os.clock() - tipAt > 12 && !overTip) {
      tipAt = os.clock();
      showNote();
    }
    if (os.clock() > gleamAt && !calmUi()) {
      gleamAt = os.clock() + 4;
      gleam.Position = new UDim2(-0.2, 0, 0.5, 0);
      tween(gleam, new TweenInfo(0.7, Enum.EasingStyle.Quad, Enum.EasingDirection.InOut), { Position: new UDim2(1.2, 0, 0.5, 0) });
    }
  });

  const join = () => {
    // Nothing is picked for the player: PLAY waits for a mode.
    if (closed || !isPickable(player.GetAttribute('MyVote'))) {
      if (!closed) popIn(nextCard);
      return;
    }
    closed = true;
    conn.Disconnect();
    for (const l of links) l.Disconnect();
    // The filled-in pick counts as a vote once you play.
    const pick = player.GetAttribute('MyVote');
    if (!voted && isPickable(pick)) remote('Vote').FireServer(pick);
    if (isPickable(pick) && playerSettings().playlist !== pick) changeSettings({ playlist: pick });
    lobbyStatus.open = false;
    lobbyStatus.loadout = false;
    lobbyStatus.chose = true;
    remote('ChooseAnimal').FireServer(hero);
    remote('Ready').FireServer();
    stage.setOpen(false);
    stage.framing = 'picker';
    gui.Destroy();
    shadeGui.Destroy();
  };
  play.Activated.Connect(join);
  tooltip(play, 'Or press Enter');
  // Enter plays, for keyboard players (UX audit L24); not while typing in chat or over a menu.
  links.push(
    UserInputService.InputBegan.Connect((input, typing) => {
      if (typing || input.KeyCode !== Enum.KeyCode.Return) return;
      if (lobbyStatus.loadout || lockerStatus.open || settingsStatus.open || settingsStatus.comfort) return;
      join();
    }),
  );

  // A friend in this server pressed PLAY: come along with them in a few seconds, or stay. The
  // match is in this same server, so joining is just leaving the lobby menu with their pick.
  // A holder inside the canvas, so clearing it keeps the canvas's own scale.
  const call = make('Frame', { Name: 'Call', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, screen('PartyCall', LAYER.rewards));
  // In its own thread: finding the message must never hold up the lobby.
  task.spawn(() => links.push(remote('PartyGo').OnClientEvent.Connect((leaderId: unknown, playlist: unknown) => {
    if (closed || !typeIs(leaderId, 'number')) return;
    const leader = Players.GetPlayerByUserId(leaderId);
    if (!leader) return;
    call.ClearAllChildren();
    const card = plate(call, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 90), Size: UDim2.fromOffset(460, 128) }, C.hay);
    title(card, { Text: `${leader.DisplayName.upper()} STARTED A MATCH`, Position: UDim2.fromOffset(24, 12), Size: new UDim2(1, -48, 0, 28), TextScaled: false, TextSize: 22, TextTruncate: Enum.TextTruncate.AtEnd, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
    const line = body(card, { Text: '', Position: UDim2.fromOffset(24, 44), Size: new UDim2(1, -48, 0, 22), TextScaled: false, TextSize: 17, TextXAlignment: Enum.TextXAlignment.Left });
    const go = button(card, { Text: 'JOIN NOW', Position: new UDim2(0, 24, 1, -52), Size: UDim2.fromOffset(200, 40) }, C.hay);
    go.SetAttribute('PadFirst', true);
    const stay = button(card, { Text: 'STAY HERE', Position: new UDim2(1, -184, 1, -52), Size: UDim2.fromOffset(160, 40) }, C.secondary);
    popIn(card);
    let answered = false;
    const come = () => {
      if (answered || closed) return;
      answered = true;
      call.ClearAllChildren();
      // Their playlist as your pick too, so the lobby lets you go.
      const pick = isPickable(playlist) ? playlist : isPickable(player.GetAttribute('MyVote')) ? player.GetAttribute('MyVote') : FIRST_PICK;
      remote('Vote').FireServer(pick);
      player.SetAttribute('MyVote', pick);
      join();
    };
    go.Activated.Connect(come);
    stay.Activated.Connect(() => {
      answered = true;
      call.ClearAllChildren();
    });
    task.spawn(() => {
      for (let left = 5; left > 0; left--) {
        if (answered || closed) return;
        line.Text = `Joining them in ${left}...`;
        task.wait(1);
      }
      come();
    });
  })));

  // A new player who hasn't touched anything goes in by themselves after a few seconds (UX audit
  // O1), with the seconds on PLAY. Any click or press means they're choosing: the count stops.
  let autoAt: number | undefined;
  let engaged = false;
  links.push(
    UserInputService.InputBegan.Connect((input) => {
      const t = input.UserInputType;
      if (t === Enum.UserInputType.MouseButton1 || t === Enum.UserInputType.Touch || t === Enum.UserInputType.Keyboard || input.KeyCode === Enum.KeyCode.ButtonA) {
        if (!engaged && autoAt !== undefined && autoAt > 0) {
          engaged = true;
          refresh();
        }
        engaged = true;
      }
    }),
    RunService.Heartbeat.Connect((dt) => {
      if (closed || engaged) return;
      if (autoAt === undefined) {
        const m = player.GetAttribute('Matches');
        if (typeIs(m, 'number')) autoAt = isNewPlayer(m) ? os.clock() + NEW_AUTO_JOIN : -1;
        return;
      }
      if (autoAt < 0) return;
      // Waits while a menu is open over the lobby.
      if (lobbyStatus.loadout || lockerStatus.open || settingsStatus.open || settingsStatus.comfort) {
        autoAt += dt;
        return;
      }
      const left = autoAt - os.clock();
      if (left <= 0) join();
      else if (!playOff.Visible) play.Text = `PLAY  ·  ${math.ceil(left)}`;
    }),
  );
  // Studio play-tests can press PLAY from a script with the Workspace attribute DevJoin.
  if (RunService.IsStudio()) {
    const c = Workspace.GetAttributeChangedSignal('DevJoin').Connect(() => {
      if (Workspace.GetAttribute('DevJoin') !== true) return;
      c.Disconnect();
      join();
    });
  }
}
