import { isOpen } from 'shared/firstmatches';
import { PHONE_ROOM } from 'shared/uifit';
import { enterYard } from '../yard';
import { yardStatus } from '../yardStatus';
import { sackIcon } from './season';
import { talks } from 'shared/lines';
import { heroMoment } from '../herovoice';
import { GuiService, Players, RunService, SocialService, TeleportService, UserInputService, Workspace } from '@rbxts/services';
import { NEW_AUTO_JOIN, isNewPlayer } from 'shared/onboarding';
import { heroPortrait } from './portrait';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { MODES, type ModeId } from 'shared/modes';
import { matchState, remote } from 'shared/net';
import { FIRST_PICK, PICKABLE, PLAYLISTS, isPickable, playlistFacts, winningPlaylist, type PlaylistId } from 'shared/playlists';
import { changeSettings, onSettings, playerSettings } from '../settings';
import { WEAPONS } from 'shared/weapons';
import { kitOf, type Kit } from 'shared/kits';
import { heroStage } from '../pickerStage';
import { glyphIcon, weaponCard } from './icons';
import { modePicture } from './modepicture';
import { closeCustom, customStatus, customWords, openCustom } from './custom';
import { inParty, partyLeader, partyMembers, stateOf } from '../party';
import { AWAY_AFTER, NUDGE_EVERY, titleFor, type Doing, type Tone } from 'shared/party';
import { cardFrame } from '../cosmetics/cards';
import { drawIcon } from './draw';
import { itemIcon } from '../cosmetics/icons';
import { tipsFor } from 'first/tips';
import { BODY, C, DISPLAY, MOTION, TYPE, body, button, calmUi, corner, guiOf, make, phoneMenus, plate, popIn, screen, setDisabled, setSelected, slideIn, stroke, title, tween, LAYER } from './style';
import { DARKEN, darken } from './fade';
import { backdrop, bar, canvasScale, keyCap, toast, tooltip } from './kit';
import { ABILITIES } from 'shared/abilities';
import { HEROES, JOB_NAMES, SPOTLIGHT_XP, spotlight } from 'shared/heroes';
import { StatBars, dayNow, jobBadge, levelWith, trimOf } from './herocard';
import { NEWS } from 'shared/live';
import { lockerPage, lockerStatus, padPopup, settingsStatus, wheelStatus } from './menus';
import { inputKind, keyLabel, usingPad } from '../binds';
import type { BindAction } from 'shared/settings';
import type { CueName } from '../sound';
import { latestProfile, markTip, onboard } from '../onboarding';
import { FIRST_WIN_XP, RARITY_RGB, SEASON, SEASON_ENDS, item } from 'shared/cosmetics';
import { ROAD_LEVELS, gainAt, nextBonus } from 'shared/wardrobe';
import { play as playCue } from '../sound';

/** What each hero says when picked. */
const PICKED: Record<AnimalId, CueName> = { Chicken: 'pickChicken', Pig: 'pickPig', Cow: 'pickCow', Violet: 'pickViolet', Flint: 'pickFlint', Celeste: 'pickCeleste' };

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
  /** The touch buttons are being moved about: everything here steps aside (touch.ts). */
  arranging: false,
  /** Straight to the practice lane, and back here when it's left (AAA audit 7.10). */
  practice: false,
  /** The hero was settled in the lobby: no need to open the picker again before the match. */
  chose: false,
};

/** A party member's state in colour. */
const TONES: Record<Tone, Color3> = { ready: C.good, busy: C.hay, match: Color3.fromRGB(120, 180, 250), away: C.muted };

/** The weapons of the hero you'll play: their own kit (shared/kits.ts). */
function savedLoadout(): Kit {
  return kitOf(myHero());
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

/** A plate without its gold stub: these panels carry their own pictures and edges. */
function panel(parent: Instance, props: Partial<WritableInstanceProperties<Frame>>): Frame {
  const p = plate(parent, props, undefined);
  for (const name of ['Stub', 'Glow']) p.FindFirstChild(name)?.Destroy();
  return p;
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
/** Sent here from another server to play this (server/game/cityrooms.ts): straight in, once. */
let arriving: PlaylistId | undefined = (() => {
  const [ok, data] = pcall(() => TeleportService.GetLocalPlayerTeleportData() as { cluckGo?: unknown } | undefined);
  const pick = ok && typeIs(data, 'table') ? data.cluckGo : undefined;
  return isPickable(pick) ? pick : undefined;
})();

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
  const canvas = screen('Lobby', LAYER.lobby, false, 0, undefined, PHONE_ROOM);
  // A phone gets a layout of its own (launch audit): fewer things, each big enough to read and press.
  const ph = phoneMenus();
  const LEFT_W = ph ? 252 : 340;
  const RIGHT_W = ph ? 296 : 380;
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
  const left = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(0, 64), Size: new UDim2(0, LEFT_W, 1, -64) }, root);
  // The game's gold logo (UI audit C10). Centred
  // over the hero (John), with the party plate in its old place at the top of the left column.
  const logo = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 10), Size: UDim2.fromOffset(340, 82) }, root);
  const logoFit = make('UIScale', { Scale: 1.25 }, logo);
  const word = make('TextLabel', {
    BackgroundTransparency: 1, Font: DISPLAY, Text: 'CLUCKSTORM', TextScaled: true, TextColor3: new Color3(1, 1, 1),
    Size: new UDim2(1, 0, 0, 58),
  }, logo);
  make('UIGradient', { Rotation: 90, Color: new ColorSequence([new ColorSequenceKeypoint(0, Color3.fromRGB(255, 248, 200)), new ColorSequenceKeypoint(0.55, C.hay), new ColorSequenceKeypoint(1, Color3.fromRGB(230, 130, 30))]) }, word);
  make('UIStroke', { Color: C.dark, Thickness: 4 }, word);
  const strap = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.1, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 58), Size: UDim2.fromOffset(250, 22), Visible: !ph }, logo);
  corner(strap, 999);
  stroke(strap, C.hay, 2, 0.3);
  title(strap, { Text: 'JETPACK FARMYARD SHOWDOWN', Position: UDim2.fromOffset(12, 3), Size: new UDim2(1, -24, 1, -6), TextColor3: C.hay, TextStrokeTransparency: 1 });

  const HERO_H = ph ? 276 : 462;
  const card = panel(left, { BackgroundTransparency: 0.15, Position: UDim2.fromOffset(0, ph ? 64 : 80), Size: UDim2.fromOffset(LEFT_W, HERO_H) });
  // On a short screen it shrinks to stay clear of the tip under it, as the modes do for PLAY.
  const heroFit = make('UIScale', {}, card);
  const fitHero = () => {
    const k = (canvas.FindFirstChild('Fit') as UIScale | undefined)?.Scale ?? 1;
    heroFit.Scale = ph ? 1 : math.clamp((left.AbsoluteSize.Y / math.max(0.01, k) - 80 - 116) / HERO_H, 0.6, 1);
  };
  left.GetPropertyChangedSignal('AbsoluteSize').Connect(fitHero);
  task.defer(fitHero);
  const inner = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(ph ? 10 : 18, ph ? 10 : 12), Size: new UDim2(1, ph ? -20 : -36, 1, ph ? -20 : -24) }, card);
  const jobSpot = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(0, 4), Size: UDim2.fromOffset(44, 44) }, inner);
  const heroName = title(inner, { Position: UDim2.fromOffset(54, ph ? 2 : 0), Size: UDim2.fromOffset(ph ? 178 : 250, ph ? 26 : 34), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
  const heroRole = body(inner, { Position: UDim2.fromOffset(54, ph ? 29 : 34), Size: UDim2.fromOffset(ph ? 178 : 250, 18), TextScaled: false, TextSize: TYPE.small + 1, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd });

  // A large card per hero, three to a row: click to switch. Scrolls past two rows (AAA audit 5.12).
  const CELL_H = ph ? 72 : 88;
  const pick = make('ScrollingFrame', {
    Name: 'Heroes', BackgroundTransparency: 1, BorderSizePixel: 0, Position: UDim2.fromOffset(ph ? 0 : -6, ph ? 52 : 60), Size: UDim2.fromOffset(ph ? 232 : 318, CELL_H * 2 + (ph ? 10 : 14)),
    CanvasSize: UDim2.fromOffset(0, ANIMAL_IDS.size() > 6 ? math.ceil(ANIMAL_IDS.size() / 3) * (CELL_H + 6) + 8 : 0), ScrollBarThickness: ANIMAL_IDS.size() > 6 ? 6 : 0, ScrollBarImageColor3: C.hay,
    ScrollingEnabled: ANIMAL_IDS.size() > 6,
  }, inner);
  make('UIGridLayout', { CellSize: UDim2.fromOffset(ph ? 73 : 97, CELL_H), CellPadding: UDim2.fromOffset(ph ? 5 : 6, ph ? 4 : 6), HorizontalAlignment: Enum.HorizontalAlignment.Center, SortOrder: Enum.SortOrder.LayoutOrder }, pick);
  make('UIPadding', { PaddingTop: new UDim(0, 4) }, pick);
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
    const b = make('TextButton', { Name: id, LayoutOrder: i, BackgroundColor3: C.pill, BackgroundTransparency: 0.35, AutoButtonColor: false, Text: '' }, pick);
    corner(b, 12);
    const edge = stroke(b, C.hay, 3, 1);
    const icon = heroPortrait(id, ph ? 48 : 62, b, C.dark);
    icon.frame.AnchorPoint = new Vector2(0.5, 0);
    icon.frame.Position = new UDim2(0.5, 0, 0, 4);
    portraits.set(id, icon);
    const job = jobBadge(id, 20, b);
    job.Position = UDim2.fromOffset(4, 4);
    if (spotlight(dayNow()) === id) {
      const tag = make('TextLabel', { BackgroundColor3: C.reward, BorderSizePixel: 0, AnchorPoint: new Vector2(1, 0), Position: ph ? new UDim2(0.5, 24, 0, 37) : new UDim2(1, -2, 0, 2), Size: UDim2.fromOffset(ph ? 48 : 46, 17), Font: DISPLAY, TextSize: TYPE.min, TextColor3: C.dark, Text: `+${SPOTLIGHT_XP}`, ZIndex: 6 }, b);
      corner(tag, 9);
      tooltip(tag, `Hero of the day: ${SPOTLIGHT_XP} bonus XP for your first match finished as ${ANIMALS[id].displayName}`);
    }
    const name = title(b, { Text: ANIMALS[id].displayName.upper(), AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -2), Size: new UDim2(1, -4, 0, ph ? 18 : 16), TextColor3: C.cream });
    b.MouseEnter.Connect(() => tween(b, MOTION.FADE, { BackgroundTransparency: 0.15 }));
    b.MouseLeave.Connect(() => tween(b, MOTION.FADE, { BackgroundTransparency: 0.35 }));
    b.Activated.Connect(() => {
      if (hero === id) return;
      hero = id;
      remote('ChooseAnimal').FireServer(id);
      player.SetAttribute('HeroPick', id);
      // A cluck, oink or moo as the hero steps up (UX audit L10).
      playCue(PICKED[id]);
      // Violet and Flint have a word as they step up (AAA audit 11.7).
      if (talks(id)) heroMoment(id, 'pick', undefined, 1.5);
      stage.show(id);
      popIn(b);
      showHero();
    });
    // What each hero is like, on hover (UX audit O17).
    tooltip(b, () => `${JOB_NAMES[HEROES[id].job]}. ${ABILITIES[id].name}: ${ABILITIES[id].line} You are level ${levelWith(player, id)} with them.`);
    if (id === FIRST_HERO) {
      const tag = make('TextLabel', { BackgroundColor3: C.hay, BorderSizePixel: 0, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -2, 0, 22), Size: UDim2.fromOffset(40, 18), Font: DISPLAY, TextScaled: true, TextColor3: C.dark, Text: 'TRY', Visible: false, ZIndex: 6 }, b);
      corner(tag, 9);
      tooltip(tag, 'A good first hero: balanced, and easy to play');
      freshFns.push(() => (tag.Visible = fresh()));
    }
    badges.set(id, [b, edge, name]);
  });

  // The same bars as hero select, numbers and all (AAA audit 5.10).
  // On a phone these and the weapons are a tap away in hero select.
  const more = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), Visible: !ph }, inner);
  const bars = new StatBars(more, 0, 256, 304, 22, hero);

  // The two weapons you carry, and the way into the full picker.
  body(more, { Text: 'WEAPONS', Position: UDim2.fromOffset(0, 350), Size: UDim2.fromOffset(96, 18), TextSize: TYPE.small, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
  const guns = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(0, 370), Size: UDim2.fromOffset(150, 44) }, more);
  make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, Padding: new UDim(0, 6), VerticalAlignment: Enum.VerticalAlignment.Center }, guns);
  const change = button(inner, { Text: 'HERO SELECT', AnchorPoint: new Vector2(1, 0), Position: ph ? UDim2.fromOffset(232, 212) : UDim2.fromOffset(304, 372), Size: ph ? UDim2.fromOffset(232, 44) : UDim2.fromOffset(150, 40) }, C.cream);
  change.Activated.Connect(() => {
    lobbyStatus.loadout = true;
  });
  // What each does, in a word or two, without opening the picker (UX audit L11).
  const roles = body(more, { Text: '', Position: UDim2.fromOffset(0, 418), Size: UDim2.fromOffset(304, 16), TextSize: TYPE.small, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd });
  // The daily first-win bonus while it's there to win, and the season's end in its last two weeks.
  const firstWin = title(more, { Text: '', AnchorPoint: new Vector2(1, 0), Position: UDim2.fromOffset(304, 351), Size: UDim2.fromOffset(200, 16), TextScaled: false, TextSize: TYPE.small, TextColor3: C.reward, TextXAlignment: Enum.TextXAlignment.Right });

  // ---- under the hero: you (AAA audit 7.2 and 7.3) --------------------------------------
  // Your name on the card you chose, level and title, and how far to the next reward, which opens
  // the season road.
  const you = panel(root, { AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, (LEFT_W - RIGHT_W) / 2, 1, 0), Size: ph ? UDim2.fromOffset(180, 64) : UDim2.fromOffset(372, 118) });
  const youFit = make('UIScale', {}, you);
  const art = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(6, 6), Size: new UDim2(1, -12, 0, ph ? 52 : 56) }, you);
  const disc = make('Frame', { BackgroundColor3: C.panelBottom, BorderSizePixel: 0, Position: UDim2.fromOffset(ph ? 11 : 14, ph ? 10 : 12), Size: UDim2.fromOffset(44, 44), ZIndex: 3 }, you);
  corner(disc, 22);
  stroke(disc, C.hay, 3, 0);
  const youLevel = title(disc, { Text: '1', AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(34, 26), TextColor3: C.hay, ZIndex: 4 });
  title(you, { Text: player.DisplayName, Position: UDim2.fromOffset(ph ? 62 : 70, ph ? 8 : 10), Size: ph ? new UDim2(1, -72, 0, 20) : UDim2.fromOffset(288, 26), TextScaled: false, TextSize: ph ? 17 : 22, TextTruncate: Enum.TextTruncate.AtEnd, TextColor3: C.light, TextStrokeTransparency: 0.2, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 3 });
  const youTitle = title(you, { Text: '', Position: UDim2.fromOffset(ph ? 62 : 70, ph ? 28 : 36), Size: ph ? new UDim2(1, -72, 0, 16) : UDim2.fromOffset(288, 18), TextScaled: false, TextSize: ph ? TYPE.small : TYPE.small + 2, TextColor3: C.hay, TextStrokeTransparency: 0.2, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 3 });
  const xp = bar(you, { Position: ph ? UDim2.fromOffset(62, 47) : UDim2.fromOffset(14, 74), Size: ph ? new UDim2(1, -76, 0, 7) : UDim2.fromOffset(288, 12), ZIndex: 3 }, C.reward);
  const xpLine = body(you, { Text: '', Position: UDim2.fromOffset(14, 90), Size: UDim2.fromOffset(288, 20), TextScaled: false, TextSize: TYPE.small, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd, ZIndex: 3 });
  const prize = make('Frame', { BackgroundColor3: C.secondary, BorderSizePixel: 0, Position: UDim2.fromOffset(314, 66), Size: UDim2.fromOffset(46, 46), ZIndex: 3 }, you);
  corner(prize, 10);
  const prizeEdge = stroke(prize, C.cream, 2, 0.2);
  xpLine.Visible = !ph;
  const road = make('TextButton', { BackgroundTransparency: 1, Text: '', Size: UDim2.fromScale(1, 1), ZIndex: 6 }, you);
  corner(road, 12);
  road.Activated.Connect(() => isOpen('season', player.GetAttribute('Matches')) && lockerPage.show?.('SEASON'));
  let prizeWords = '';
  tooltip(road, () => (isOpen('season', player.GetAttribute('Matches')) ? `${prizeWords}Click to see the season road` : 'The season road opens after three matches'));
  let shownArt = '';
  const showArt = () => {
    const id = player.GetAttribute('Cos_card');
    const key = typeIs(id, 'string') ? id : 'card_barn';
    if (key === shownArt) return;
    shownArt = key;
    art.ClearAllChildren();
    corner(cardFrame(art, key, { Size: UDim2.fromScale(1, 1) }), 9);
    // Darker to the left, under the words.
    const dim = make('Frame', { BackgroundColor3: new Color3(0, 0, 0), BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: 2 }, art);
    corner(dim, 9);
    make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.35), new NumberSequenceKeypoint(1, 0.85)]) }, dim);
  };
  showArt();
  const showPlayer = (v: NonNullable<typeof latestProfile.view>) => {
    youLevel.Text = `${v.level}`;
    youTitle.Text = titleFor(v.level);
    xp.set(v.into / math.max(1, v.need));
    const coming = gainAt(v.level < ROAD_LEVELS ? v.level + 1 : nextBonus(v.level));
    const it = coming.item !== undefined ? item(coming.item) : undefined;
    const name = it ? it.name : 'a feed sack';
    const sacks = v.profile.sacks;
    xpLine.Text = `${v.into} / ${v.need} XP${sacks > 0 ? `  ·  ${sacks} sack${sacks === 1 ? '' : 's'} to open` : name !== '' ? `  ·  Next: ${name}` : ''}`;
    prizeWords = name !== '' ? `Next reward: ${name}. ` : '';
    prize.Visible = !ph && name !== '';
    prize.GetChildren().forEach((c) => c.IsA('GuiObject') && c.Destroy());
    const pic = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 4 }, prize);
    if (it) {
      const [r, g, b] = RARITY_RGB[it.rarity];
      prizeEdge.Color = Color3.fromRGB(r, g, b);
      itemIcon(pic, it, 46);
    } else glyphIcon('crown', 40, pic, C.hay).Position = UDim2.fromOffset(3, 3);
  };

  let glanceSerial = -1;
  const showGlance = () => {
    if (latestProfile.serial === glanceSerial) return;
    glanceSerial = latestProfile.serial;
    const v = latestProfile.view;
    if (!v) return;
    showPlayer(v);
    const days = math.ceil((SEASON_ENDS - os.time()) / 86400);
    firstWin.Text = v.profile.firstWinDay !== math.floor(os.time() / 86400) ? `FIRST WIN TODAY: +${FIRST_WIN_XP} XP` : days > 0 && days <= 14 ? `SEASON ENDS IN ${days} DAY${days === 1 ? '' : 'S'}` : '';
  };
  let shownGuns = '';
  const showGuns = () => {
    const [a, b] = savedLoadout();
    const key = `${a},${b}`;
    if (key === shownGuns) return;
    shownGuns = key;
    guns.ClearAllChildren();
    roles.Text = `${WEAPONS[a].role}  ·  ${WEAPONS[b].role}`;
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, Padding: new UDim(0, 6), VerticalAlignment: Enum.VerticalAlignment.Center, SortOrder: Enum.SortOrder.LayoutOrder }, guns);
    // The same weapon cards as the picker and the match (UI audit B17, C8), main weapon first like
    // the words over them: without an order the row sorts by name (launch audit).
    for (const [i, w] of ipairs([a, b])) {
      const card = weaponCard(w, 70, 44, guns, false, false);
      card.LayoutOrder = i;
      card.Name = WEAPONS[w].displayName;
      // What it does, not just its name (UX audit O18).
      tooltip(card, `${WEAPONS[w].displayName}: ${WEAPONS[w].description}`);
    }
  };

  const showHero = () => {
    const d = ANIMALS[hero];
    heroName.Text = d.displayName.upper();
    heroRole.Text = `${JOB_NAMES[HEROES[hero].job].upper()}  ·  ${fresh() && hero === FIRST_HERO ? 'GOOD FIRST PICK' : ABILITIES[hero].name.upper()}`;
    jobSpot.ClearAllChildren();
    jobBadge(hero, 44, jobSpot);
    bars.show(hero);
    for (const [id, [b, edge, name]] of badges) {
      const on = id === hero;
      // Picked: gold. The rest wear the trim you have earned with them, if any (5.19).
      const trim = trimOf(player, id);
      edge.Color = on ? C.hay : (trim ?? C.hay);
      edge.Transparency = on ? 0 : trim ? 0.3 : 1;
      b.BackgroundColor3 = on ? C.secondary : C.pill;
      name.TextColor3 = on ? C.hay : C.cream;
      portraits.get(id)?.pick(on);
    }
  };
  showHero();

  // ---- right: what plays next and PLAY ------------------------------------------------------
  // Level with the party plate on the left (John: balanced menus).
  const right = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, 0, 0, 64), Size: new UDim2(0, RIGHT_W, 1, -64) }, root);
  // As tall as the modes on offer need, two to a row, plus the AI level row under them.
  const MODES_H = math.ceil(PICKABLE.size() / 2) * 112;
  const CARD_H = ph ? 190 : 36 + MODES_H + 80;
  const nextCard = panel(right, { BackgroundTransparency: 0.15, Size: UDim2.fromOffset(RIGHT_W, CARD_H) });
  const list = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(ph ? 12 : 16, ph ? 10 : 14), Size: new UDim2(1, ph ? -24 : -32, 1, ph ? -20 : -28) }, nextCard);
  const LIST_W = ph ? 272 : 348;
  // A short screen (phones draw everything bigger: launch phase 3): the vote card shrinks to
  // leave room for PLAY under it, rather than running into it.
  const cardFit = make('UIScale', {}, nextCard);
  // PLAY sits right under the card (John): set once PLAY exists, below.
  let placePlay: (() => void) | undefined;
  const fitCard = () => {
    const fit = canvas.FindFirstChild('Fit') as UIScale | undefined;
    const k = fit?.Scale ?? 1;
    const tall = right.AbsoluteSize.Y / math.max(0.01, k);
    cardFit.Scale = ph ? 1 : math.clamp((tall - 186) / CARD_H, 0.6, 1);
    placePlay?.();
  };
  right.GetPropertyChangedSignal('AbsoluteSize').Connect(fitCard);
  task.defer(fitCard);
  heading(list, 'PICK A MODE', 0, LIST_W);
  const countLine = title(list, { Text: '', AnchorPoint: new Vector2(1, 0), Position: UDim2.fromOffset(LIST_W, 0), Size: UDim2.fromOffset(140, 20), TextSize: TYPE.small + 1, TextScaled: false, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Right });
  // Your pick is filled in for you (UX audit O2, L1) and sent when you press PLAY, unless you choose.
  let voted = false;
  if (arriving) {
    player.SetAttribute('MyVote', arriving);
    remote('Vote').FireServer(arriving);
    voted = true;
  }
  if (!isPickable(player.GetAttribute('MyVote'))) player.SetAttribute('MyVote', defaultPick());
  const rows = new Map<PlaylistId, { row: TextButton; edge: UIStroke; votes: TextLabel; check: TextLabel }>();
  const vote = (id: PlaylistId) => {
    voted = true;
    remote('Vote').FireServer(id);
    player.SetAttribute('MyVote', id);
    changeSettings({ playlist: id });
    const r = rows.get(id);
    if (r) popIn(r.row);
    refresh();
  };
  // One mode at a time on a phone, with an arrow either side to step through them.
  const modeDots: Frame[] = [];
  if (ph) {
    for (const by of [-1, 1]) {
      const b = button(list, { Text: '', Position: UDim2.fromOffset(by < 0 ? 0 : LIST_W - 40, 32), Size: UDim2.fromOffset(40, 82) }, C.secondary);
      drawIcon(b, by < 0 ? 'left' : 'right', 24, C.hay, C.secondary);
      tooltip(b, by < 0 ? 'The mode before' : 'The next mode');
      b.Activated.Connect(() => {
        const at = PICKABLE.findIndex((p) => p.id === player.GetAttribute('MyVote'));
        vote(PICKABLE[(math.max(0, at) + by + PICKABLE.size()) % PICKABLE.size()].id);
      });
    }
  }
  PICKABLE.forEach((pl, i) => {
    // A picture card each (AAA audit 7.4): the name, how big the teams are and how long it runs.
    const row = make('TextButton', { Name: pl.id, BackgroundColor3: C.pill, AutoButtonColor: false, Text: '', Position: ph ? UDim2.fromOffset(45, 32) : UDim2.fromOffset((i % 2) * 177, 34 + math.floor(i / 2) * 112), Size: ph ? UDim2.fromOffset(182, 82) : UDim2.fromOffset(171, 106) }, list);
    corner(row, 12);
    const edge = stroke(row, C.hay, 3, 0);
    const pic = modePicture(pl.id, row, { Size: UDim2.fromScale(1, 1) });
    corner(pic, 12);
    const dim = make('Frame', { BackgroundColor3: Color3.fromRGB(24, 12, 6), BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: 2 }, row);
    corner(dim, 12);
    make('UIGradient', { Rotation: 90, Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.4, 0.85), new NumberSequenceKeypoint(0.75, 0.2), new NumberSequenceKeypoint(1, 0.05)]) }, dim);
    const facts = playlistFacts(pl);
    const name = title(row, { Text: pl.name.upper(), Position: new UDim2(0, 10, 1, -42), Size: UDim2.fromOffset(153, 20), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left, TextScaled: true, ZIndex: 3 });
    make('UITextSizeConstraint', { MaxTextSize: 18 }, name);
    const fact = body(row, { Text: `${facts.size}  ·  ${facts.time}`, Position: new UDim2(0, ph ? 8 : 10, 1, -22), Size: UDim2.fromOffset(ph ? 168 : 153, ph ? 18 : 16), TextScaled: true, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 3 });
    make('UITextSizeConstraint', { MaxTextSize: TYPE.small }, fact);
    // The votes and your pick as pills you can see from across the screen (UI audit C18).
    const votes = title(row, { Text: '', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -7, 0, 7), Size: UDim2.fromOffset(60, 20), TextSize: TYPE.small, TextScaled: false, TextColor3: C.light, BackgroundColor3: C.secondary, BackgroundTransparency: 0, TextStrokeTransparency: 1, ZIndex: 3 });
    corner(votes, 999);
    const check = title(row, { Text: 'PICKED', Position: UDim2.fromOffset(7, 7), Size: UDim2.fromOffset(62, 20), TextSize: TYPE.small, TextScaled: false, TextColor3: C.dark, BackgroundColor3: C.hay, BackgroundTransparency: 0, Visible: false, TextStrokeTransparency: 1, ZIndex: 3 });
    corner(check, 999);
    tooltip(row, pl.blurb);
    row.MouseEnter.Connect(() => tween(dim, MOTION.FADE, { BackgroundTransparency: 0.25 }));
    row.MouseLeave.Connect(() => tween(dim, MOTION.FADE, { BackgroundTransparency: 0 }));
    row.Activated.Connect(() => vote(pl.id));
    rows.set(pl.id, { row, edge, votes, check });
    if (ph) {
      const dot = make('Frame', { BackgroundColor3: C.cream, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromOffset(LIST_W / 2 + (i - (PICKABLE.size() - 1) / 2) * 14, 119), Size: UDim2.fromOffset(7, 7), ZIndex: 6 }, list);
      corner(dot, 4);
      modeDots.push(dot);
    }
  });

  // How good the AI animals that fill empty places are: the server plays the level most pick.
  const skillY = ph ? 130 : 36 + MODES_H + 4;
  // As plain to read as the buttons beside it (playtest #9).
  const skillLabel = title(list, { Text: ph ? 'AI' : 'AI PLAYERS', Position: UDim2.fromOffset(ph ? 4 : 0, skillY + (ph ? 10 : 8)), Size: UDim2.fromOffset(ph ? 26 : 96, 20), TextScaled: false, TextSize: TYPE.small + 2, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
  const skills = new Map<string, TextButton>();
  const skillNote = body(list, { Text: '', Position: UDim2.fromOffset(0, skillY + 40), Size: UDim2.fromOffset(348, 16), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
  // Hidden until a player has a few matches behind them (UX audit O3).
  freshFns.push(() => {
    skillLabel.Visible = !fresh();
    skillNote.Visible = !ph && !fresh();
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
    const b = button(list, { Text: id.upper(), Position: ph ? UDim2.fromOffset(32 + i * 81, skillY) : UDim2.fromOffset(96 + i * 86, skillY), Size: ph ? UDim2.fromOffset(78, 40) : UDim2.fromOffset(80, 36) }, C.secondary);
    // One size of word along the row, however long the word.
    b.TextScaled = false;
    b.TextSize = 15;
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

  // PLAY says what it does, then what it joins (AAA audit 7.6): both at one size, always.
  const playBox = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(RIGHT_W, 150) }, right);
  const PLAY_H = ph ? 82 : 92;
  placePlay = () => (playBox.Position = UDim2.fromOffset(0, CARD_H * cardFit.Scale + (ph ? 10 : 12)));
  placePlay();
  const play = button(playBox, { Text: '', Size: UDim2.fromOffset(RIGHT_W, PLAY_H) });
  // A controller starts on PLAY (UI audit E22).
  play.SetAttribute('PadFirst', true);
  const playWord = title(play, { Text: 'PLAY', AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0.5, -11), Size: new UDim2(1, 0, 0, 46), TextScaled: false, TextSize: 42, TextColor3: C.dark, TextStrokeTransparency: 1, ZIndex: play.ZIndex + 3 });
  const playLine = title(play, { Text: '', AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0.5, 25), Size: new UDim2(1, 8, 0, 18), TextScaled: false, TextSize: ph ? 14 : 16, TextTruncate: Enum.TextTruncate.AtEnd, TextColor3: C.dark, TextStrokeTransparency: 1, ZIndex: play.ZIndex + 3 });
  // Something to do while you wait, and a match of your own (AAA audit 7.10 and 7.20).
  const practice = button(playBox, { Text: 'PRACTICE', Position: UDim2.fromOffset(0, PLAY_H + 10), Size: ph ? UDim2.fromOffset(120, 44) : UDim2.fromOffset(186, 40) }, C.secondary);
  tooltip(practice, 'Try your weapons on dummies. You come back when a match is about to start.');
  practice.Activated.Connect(() => {
    lobbyStatus.practice = true;
    lobbyStatus.loadout = true;
  });
  const own = button(playBox, { Text: 'CUSTOM MATCH', Position: UDim2.fromOffset(ph ? 128 : 194, PLAY_H + 10), Size: ph ? UDim2.fromOffset(168, 44) : UDim2.fromOffset(186, 40) }, C.secondary);
  tooltip(own, 'A match of your own for friends, with a code to join it');
  own.Activated.Connect(openCustom);
  for (const b of [practice, own]) make('UITextSizeConstraint', { MaxTextSize: 18 }, b);

  // On a custom match's own server there is nothing to vote for: its code and options instead.
  const ownPanel = make('Frame', { BackgroundTransparency: 1, Position: list.Position, Size: list.Size, Visible: false }, nextCard);
  heading(ownPanel, 'CUSTOM MATCH', 0, LIST_W);
  const ownCode = title(ownPanel, { Text: '', Position: UDim2.fromOffset(0, ph ? 28 : 44), Size: UDim2.fromOffset(LIST_W, ph ? 44 : 64), TextScaled: false, TextSize: ph ? 40 : 56, TextColor3: C.hay });
  if (!ph) body(ownPanel, { Text: 'Friends join with this code', Position: UDim2.fromOffset(0, 112), Size: UDim2.fromOffset(348, 20), TextScaled: false, TextSize: TYPE.body, TextColor3: C.cream });
  const ownFacts = body(ownPanel, { Text: '', Position: UDim2.fromOffset(0, ph ? 74 : 148), Size: UDim2.fromOffset(LIST_W, ph ? 46 : 88), TextScaled: false, TextSize: TYPE.body + 1, TextColor3: C.light, LineHeight: 1.25 });
  const leaveOwn = button(ownPanel, { Text: 'LEAVE THIS MATCH', Position: ph ? UDim2.fromOffset(36, 130) : UDim2.fromOffset(74, 250), Size: UDim2.fromOffset(200, 40) }, C.secondary);
  leaveOwn.Activated.Connect(() => remote('Custom').FireServer('leave'));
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
  const padHints = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0), Position: UDim2.fromOffset(380, 146), Size: UDim2.fromOffset(380, 30), Visible: false }, playBox);
  make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Right, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 6), SortOrder: Enum.SortOrder.LayoutOrder }, padHints);
  ([['D-PAD', 'Move'], ['A', 'Choose']] as const).forEach(([cap, word], i) => {
    keyCap(padHints, { LayoutOrder: i * 2, Size: UDim2.fromOffset(cap.size() > 1 ? 64 : 30, 26) }, cap);
    body(padHints, { Text: word, LayoutOrder: i * 2 + 1, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 26), TextSize: TYPE.small, TextColor3: C.light });
  });

  // ---- top left: party ----------------------------------------------------------------
  // Your party on a plate with its invite button, so they read as one (UI audit C16); above the
  // hero card (John), where the logo was.
  const party = panel(left, { Size: UDim2.fromOffset(LEFT_W, ph ? 54 : 68) });
  const partyWord = title(party, { Text: ph ? '' : 'PARTY', Position: UDim2.fromOffset(18, 0), Size: UDim2.fromOffset(60, 50), TextSize: TYPE.small, TextScaled: false, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
  const faces = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(ph ? 8 : 70, ph ? 5 : 4), Size: new UDim2(1, ph ? -134 : -224, 0, 44) }, party);
  make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: ph ? Enum.HorizontalAlignment.Left : Enum.HorizontalAlignment.Right, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, ph ? -4 : 6) }, faces);
  const invite = button(party, { Text: '+ INVITE', AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -6, 0, ph ? 27 : 26), Size: UDim2.fromOffset(ph ? 116 : 140, ph ? 42 : 40) }, C.cream);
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
  // A phone shows how friends are doing by the dot on each face.
  partyLine.Visible = !ph;
  let partyNow: Player[] = [player];
  /** Who leads: whoever has been here longest. They can hurry the others along (AAA audit 7.11). */
  let leader: number | undefined;
  const nudgedAt = new Map<number, number>();
  const canNudge = (p: Player) => p !== player && leader === player.UserId && p.GetAttribute('InLobby') === true && stateOf(p).tone !== 'ready' && os.clock() - (nudgedAt.get(p.UserId) ?? -99) > NUDGE_EVERY;
  const nudge = (p: Player) => {
    if (!canNudge(p)) return;
    nudgedAt.set(p.UserId, os.clock());
    remote('Nudge').FireServer(p.UserId);
    toast('NUDGED', `${p.DisplayName} knows you're waiting`);
  };
  const showPartyLine = () => {
    const others = partyNow.filter((p) => p !== player);
    partyLine.Text = others.size() === 0
      ? 'Invite a friend and earn a feed sack'
      : others.map((p) => `${p.DisplayName}: ${stateOf(p).word.lower()}`).join('  ·  ');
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
      return `${p.DisplayName}: ${stateOf(p).word.lower()}${p.UserId === leader ? ', leads the party' : ''}${typeIs(lv, 'number') ? ` · Level ${lv}` : ''}${typeIs(rec, 'string') ? ` · ${rec}` : ''}`;
    });
    if (p !== player) {
      const dot = make('Frame', { Name: 'Status', BackgroundColor3: TONES[stateOf(p).tone], BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(1, -4, 1, -4), Size: UDim2.fromOffset(12, 12), ZIndex: 4 }, holder);
      corner(dot, 6);
      stroke(dot, C.dark, 1.5);
    }
    if (p.UserId === leader && partyNow.size() > 1) {
      const crown = glyphIcon('crown', 18, holder);
      crown.AnchorPoint = new Vector2(0.5, 0.5);
      crown.Position = UDim2.fromScale(0.12, 0.1);
      crown.ZIndex = 4;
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

  // Over each friend on the stage: their name, what they're doing, a crown for the leader, and a
  // nudge the leader can give (AAA audit 7.1 and 7.11).
  const tagLayer = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 0 }, canvas);
  const tags = new Map<Player, { frame: Frame; name: TextLabel; state: TextLabel; crown: Frame; nudge: TextButton }>();
  const tagFor = (p: Player) => {
    let t = tags.get(p);
    if (t) return t;
    const frame = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 1), Size: UDim2.fromOffset(150, 46) }, tagLayer);
    const name = title(frame, { Text: p.DisplayName, Size: new UDim2(1, 0, 0, 22), TextScaled: false, TextSize: 18, TextTruncate: Enum.TextTruncate.AtEnd, TextColor3: C.light, TextStrokeTransparency: 0.2 });
    const state = title(frame, { Text: '', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 23), AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: TYPE.small, TextColor3: C.dark, BackgroundTransparency: 0, TextStrokeTransparency: 1 });
    corner(state, 999);
    make('UIPadding', { PaddingLeft: new UDim(0, 10), PaddingRight: new UDim(0, 10) }, state);
    const crown = glyphIcon('crown', 26, frame);
    crown.AnchorPoint = new Vector2(0.5, 1);
    crown.Position = new UDim2(0.5, 0, 0, -1);
    const b = button(frame, { Text: 'NUDGE', AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 0, -4), Size: UDim2.fromOffset(84, 30), Visible: false }, C.hay);
    b.Activated.Connect(() => nudge(p));
    t = { frame, name, state, crown, nudge: b };
    tags.set(p, t);
    return t;
  };
  const showTags = () => {
    const spots = stage.partySpots();
    const k = canvasScale(canvas);
    const [inset] = GuiService.GetGuiInset();
    for (const s of spots) {
      const t = tagFor(s.who);
      const st = stateOf(s.who);
      t.frame.Position = UDim2.fromOffset((s.x - inset.X - canvas.AbsolutePosition.X) / k, (s.y - inset.Y - canvas.AbsolutePosition.Y) / k);
      t.state.Text = st.word;
      t.state.BackgroundColor3 = TONES[st.tone];
      t.nudge.Visible = canNudge(s.who);
      t.crown.Visible = s.who.UserId === leader;
    }
    for (const [p, t] of tags) {
      if (spots.some((s) => s.who === p)) continue;
      t.frame.Destroy();
      tags.delete(p);
    }
  };

  let tipAt = os.clock();
  // ---- bottom left: what's new ------------------------------------------------------------
  // Pictures that take turns (AAA audit 7.7): the update, today's hero and the season, then a tip.
  // New players get tips only (UX audit O4): patch notes mean nothing on a first visit.
  const tipBox = panel(root, { AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 0, 1, 0), Size: UDim2.fromOffset(340, 102), Visible: !ph });
  interface Page { head: string; line: () => string; art: (f: Frame) => void }
  const tips = tipsFor(inputKind(), (a) => keyLabel(a as BindAction));
  let tipIndex = math.random(0, tips.size() - 1);
  const tipPage: Page = {
    head: 'TIP',
    line: () => tips[tipIndex++ % tips.size()],
    art: (f) => {
      glyphIcon('jetpack', 70, f, C.hay).Position = UDim2.fromOffset(6, 8);
    },
  };
  // What a first match earns (AAA audit 12.18).
  const sackPage: Page = {
    head: 'YOUR FIRST SACK', line: () => 'Finish one match to open it. There is a new look inside.',
    art: (f) => sackIcon(f, 82, f.ZIndex + 1, 1),
  };
  const newsPages: Page[] = [];
  const latest = NEWS[0];
  let newsLine = 0;
  if (latest)
    newsPages.push({
      head: `WHAT'S NEW IN ${latest.version}`, line: () => latest.lines[newsLine++ % latest.lines.size()],
      art: (f) => {
        corner(modePicture('everything', f, { Size: UDim2.fromScale(1, 1) }), 9);
      },
    });
  const star = spotlight(dayNow());
  newsPages.push({
    head: 'HERO OF THE DAY', line: () => `${ANIMALS[star].displayName}: ${SPOTLIGHT_XP} bonus XP for your first match finished as them today.`,
    art: (f) => {
      heroPortrait(star, 74, f, C.reward).frame.Position = UDim2.fromOffset(4, 6);
    },
  });
  const daysLeft = math.ceil((SEASON_ENDS - os.time()) / 86400);
  const lastPrize = SEASON[SEASON.size() - 1]?.item;
  const grand = lastPrize !== undefined ? item(lastPrize) : undefined;
  if (daysLeft > 0)
    newsPages.push({
      head: 'THIS SEASON', line: () => `${daysLeft} day${daysLeft === 1 ? '' : 's'} left on the season road.${grand ? ` At the end of it: ${grand.name}.` : ''}`,
      art: (f) => {
        if (grand) itemIcon(f, grand, 82);
        else glyphIcon('crown', 70, f, C.hay).Position = UDim2.fromOffset(6, 8);
      },
    });
  const newsPic = make('Frame', { BackgroundColor3: C.secondary, BorderSizePixel: 0, ClipsDescendants: true, Position: UDim2.fromOffset(8, 8), Size: UDim2.fromOffset(86, 86) }, tipBox);
  corner(newsPic, 9);
  const tipHead = title(tipBox, { Text: '', Position: UDim2.fromOffset(104, 8), Size: UDim2.fromOffset(160, 18), TextSize: TYPE.small + 1, TextScaled: false, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
  const tip = make('TextLabel', { BackgroundTransparency: 1, Font: BODY, TextColor3: C.light, TextWrapped: true, TextScaled: true, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, Position: UDim2.fromOffset(104, 32), Size: UDim2.fromOffset(226, 52), Text: '' }, tipBox);
  make('UITextSizeConstraint', { MaxTextSize: TYPE.small + 2 }, tip);
  const dots = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -10, 1, -6), Size: UDim2.fromOffset(120, 8) }, tipBox);
  make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Right, Padding: new UDim(0, 5), SortOrder: Enum.SortOrder.LayoutOrder }, dots);
  let note = 0;
  let notes: Page[] = [];
  const showNote = (by = 1) => {
    const want = fresh() ? [sackPage, tipPage] : [...newsPages.filter((p) => p.head !== 'THIS SEASON' || isOpen('season', player.GetAttribute('Matches'))), tipPage];
    if (want.size() !== notes.size() || want[0] !== notes[0]) {
      notes = want;
      note = 0;
    } else note = (note + by + notes.size()) % notes.size();
    const p = notes[note];
    tipAt = os.clock();
    tipHead.Text = p.head;
    tip.Text = p.line();
    newsPic.GetChildren().forEach((c) => c.IsA('GuiObject') && c.Destroy());
    p.art(newsPic);
    dots.GetChildren().forEach((c) => c.IsA('Frame') && c.Destroy());
    if (notes.size() > 1)
      notes.forEach((_, i) => corner(make('Frame', { BackgroundColor3: i === note ? C.hay : C.cream, BackgroundTransparency: i === note ? 0 : 0.6, BorderSizePixel: 0, LayoutOrder: i, Size: UDim2.fromOffset(i === note ? 16 : 7, 7) }, dots), 4));
  };
  showNote();
  // Click the box for the next one; hovering holds it (UX audit L13).
  let overTip = false;
  tipBox.MouseEnter.Connect(() => (overTip = true));
  tipBox.MouseLeave.Connect(() => (overTip = false));
  const tipNext = make('TextButton', { BackgroundTransparency: 1, Text: '', Size: UDim2.fromScale(1, 1), ZIndex: tip.ZIndex + 1 }, tipBox);
  corner(tipNext, 12);
  tipNext.Activated.Connect(() => showNote());
  ([['<', -1, 272], ['>', 1, 304]] as const).forEach(([word, by, x]) => {
    const b = button(tipBox, { Text: word, Position: UDim2.fromOffset(x, 5), Size: UDim2.fromOffset(28, 24), ZIndex: tip.ZIndex + 2 }, C.secondary);
    b.Activated.Connect(() => showNote(by));
    freshFns.push(() => (b.Visible = !fresh()));
  });
  const applyFresh = () => {
    for (const fn of freshFns) fn();
    showHero();
    if ((notes[0] === sackPage) !== fresh()) showNote();
  };
  applyFresh();

  /** What PLAY says while a place is being found, or while you're on your way; undefined otherwise. */
  let trip: string | undefined = arriving ? 'JOINING…' : undefined;
  // ---- live state ------------------------------------------------------------------------
  let shownFaces = '';
  const refresh = () => {
    const modeId = state.GetAttribute('mode') as ModeId | undefined;
    const farm = state.GetAttribute('farm');
    const count = Players.GetPlayers().size();
    // A match already under way is joined as it is; otherwise the next one is built for the pick.
    const phase = state.GetAttribute('phase');
    const busy = (phase === 'live' || phase === 'countdown') && modeId !== undefined;
    // A battle royale under way can't be joined: PLAY says you'll watch until the next (UX audit L19).
    const picked = PICKABLE.find((p) => p.id === player.GetAttribute('MyVote'));
    // Bad Egg has servers of its own, so what is on here only matters if it is that (cityrooms.ts).
    const cityHere = modeId === 'bad_egg';
    const inCity = state.GetAttribute('cityRoom') === true;
    const away = customWords() === undefined && (inCity ? picked !== undefined && picked.id !== 'city' : picked?.id === 'city' && busy && !cityHere);
    const watchOnly = phase === 'live' && modeId !== undefined && MODES[modeId].respawnSeconds < 0 && !cityHere && !away;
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
    const cm = customWords();
    const joins = away
      ? inCity ? 'BACK TO THE FARM' : 'IN THE CITY, 5 AGAINST 5'
      : busy && cityHere && phase === 'live'
      ? `IN FROM THE NEXT ROUND${score}`
      : busy
      ? phase === 'countdown'
        ? `STARTING: ${MODES[modeId].name.upper()} IN ${math.ceil((left as number | undefined) ?? 0)}`
        : `NOW: ${MODES[modeId].name.upper()}${score}  ·  ${clock} LEFT`
      : !picked
        ? 'NO MODE PICKED YET'
        : tie
          ? `TIED VOTE: ALL MODES IN TURN${upNext && !ph ? ` · ${upNext}` : ''}`
          : winner === picked.id
            ? // Which mode, and that the playlist you picked chose it (playtest #8).
              !ph && upNext !== undefined && upNext !== picked.name.upper() ? `NEXT: ${upNext}  ·  FROM ${picked.name.upper()}` : `NEXT: ${upNext ?? picked.name.upper()}`
            : `MOST VOTES: ${winName}${upNext && !ph ? ` · ${upNext}` : ''}`;
    list.Visible = cm === undefined;
    ownPanel.Visible = cm !== undefined;
    own.Visible = cm === undefined;
    practice.Size = UDim2.fromOffset(cm ? RIGHT_W : ph ? 120 : 186, ph ? 44 : 40);
    if (cm) {
      ownCode.Text = cm.code;
      ownFacts.Text = ph ? `Friends join with this code\n${cm.mode}  ·  AI: ${cm.ai}` : `${cm.mode}\nAI players: ${cm.ai}\nTime of day: ${cm.time.lower()}\nMade by ${cm.host}`;
    }
    // With few people here, AI animals fill the match (UX audit L7).
    countLine.Text = count < 4 && state.GetAttribute('customAI') !== 'none' ? `${count} HERE + AI` : `${count} HERE`;
    const ready = picked !== undefined;
    playWord.Text = trip !== undefined ? trip : !ready ? 'PICK A MODE' : watchOnly ? 'WATCH' : 'PLAY';
    playLine.Text = !ready ? 'Pick one from the cards above' : watchOnly ? 'YOU PLAY IN THE NEXT MATCH' : cm && !busy ? `NEXT: ${cm.mode.upper()}` : joins;
    if (trip !== undefined) playLine.Text = '';
    setDisabled(play, !ready || trip !== undefined);
    const mine = player.GetAttribute('MyVote');
    for (const [id, r] of rows) {
      const n = counts.get(id) ?? 0;
      r.votes.Text = n > 0 ? `${n} ${n === 1 ? 'VOTE' : 'VOTES'}` : '';
      r.votes.BackgroundTransparency = n > 0 ? 0 : 1;
      const on = id === mine;
      r.edge.Color = on ? C.hay : C.cream;
      r.edge.Transparency = on ? 0 : 0.75;
      r.check.Visible = on && !ph;
      if (ph) r.row.Visible = on;
    }
    modeDots.forEach((d, i) => {
      const on = PICKABLE[i].id === mine;
      d.BackgroundColor3 = on ? C.hay : C.cream;
      d.BackgroundTransparency = on ? 0 : 0.5;
    });
    // Only rebuild the faces when who's shown changes (UI audit B22).
    const shownNow = partyMembers(refresh);
    partyNow = shownNow;
    leader = partyLeader(shownNow);
    stage.setParty(shownNow.filter((p) => p !== player));
    showPartyLine();
    const key = shownNow.map((p) => `${p.UserId}${stateOf(p).tone}${p.UserId === leader ? '*' : ''}`).join(',');
    if (key === shownFaces) return;
    shownFaces = key;
    // The word gives way to the faces.
    partyWord.Visible = shownNow.size() < 3;
    faces.GetChildren().forEach((c) => c.IsA('Frame') && c.Destroy());
    // Room for five: four faces and a "+3" when there are more (UX audit L15).
    const most = ph ? 3 : 5;
    const extra = shownNow.size() > most ? shownNow.size() - most + 1 : 0;
    shownNow.filter((_, i) => extra === 0 || i < most - 1).forEach((p, i) => face(p, i));
    if (extra > 0) {
      const more = make('Frame', { BackgroundColor3: C.pill, BorderSizePixel: 0, Size: UDim2.fromOffset(40, 40), LayoutOrder: 10 }, faces);
      corner(more, 20);
      stroke(more, C.cream, 2, 0.3);
      title(more, { Text: `+${extra}`, Size: UDim2.fromScale(1, 1), TextScaled: false, TextSize: 17, TextColor3: C.light });
      tooltip(more, shownNow.filter((_, i) => i >= most - 1).map((p) => p.DisplayName).join(', '));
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
    player.GetAttributeChangedSignal('HeroPick').Connect(showGuns),
    player.GetAttributeChangedSignal('Animal').Connect(showGuns),
    player.GetAttributeChangedSignal('Cos_card').Connect(showArt),
    player.GetAttributeChangedSignal('PartyWith').Connect(refresh),
    state.GetAttributeChangedSignal('customCode').Connect(refresh),
    state.GetAttributeChangedSignal('customMode').Connect(refresh),
  ];

  slideIn(left, 'left');
  slideIn(right, 'right');
  slideIn(party, 'top');
  slideIn(you, 'bottom');

  // ---- touching the hero (AAA audit 7.9) ----
  // Drag them round, or the right stick; a tap gets a reaction.
  let lastInput = os.clock();
  let drag: { input: InputObject; x: number; moved: number } | undefined;
  let stick = 0;
  const inFront = () => !lobbyStatus.loadout && !lockerStatus.open && !settingsStatus.open && !settingsStatus.comfort && !customStatus.open && !wheelStatus.open;
  links.push(
    UserInputService.InputBegan.Connect((input, used) => {
      lastInput = os.clock();
      const t = input.UserInputType;
      if (used || !inFront() || (t !== Enum.UserInputType.MouseButton1 && t !== Enum.UserInputType.Touch)) return;
      const [inset] = GuiService.GetGuiInset();
      if (stage.overHero(new Vector2(input.Position.X + inset.X, input.Position.Y + inset.Y))) drag = { input, x: input.Position.X, moved: 0 };
    }),
    UserInputService.InputChanged.Connect((input) => {
      if (input.KeyCode === Enum.KeyCode.Thumbstick2) stick = math.abs(input.Position.X) > 0.2 ? input.Position.X : 0;
      if (input.UserInputType !== Enum.UserInputType.Gamepad1 || stick !== 0) lastInput = os.clock();
      if (!drag || (input !== drag.input && input.UserInputType !== Enum.UserInputType.MouseMovement)) return;
      const by = input.Position.X - drag.x;
      drag.x = input.Position.X;
      drag.moved += math.abs(by);
      if (drag.moved > 6) stage.turnBy(by * 0.011);
    }),
    UserInputService.InputEnded.Connect((input) => {
      if (!drag || (input !== drag.input && input.UserInputType !== drag.input.UserInputType)) return;
      if (drag.moved <= 6 && stage.poke()) playCue(PICKED[hero]);
      drag = undefined;
    }),
    remote('Nudge').OnClientEvent.Connect((from: unknown) => {
      const who = typeIs(from, 'number') ? Players.GetPlayerByUserId(from) : undefined;
      if (!who || !inParty(who)) return;
      toast(`${who.DisplayName.upper()} IS WAITING`, 'Press PLAY when you’re ready');
      playCue('pingAnswer');
      popIn(play);
    }),
  );
  let told: Doing | undefined;
  let checkedAt = 0;
  let phaseWas = state.GetAttribute('phase');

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
  const conn = RunService.RenderStepped.Connect((dt) => {
    if (closed) return;
    showGlance();
    // The full picker opens over the lobby on the same stage; the lobby steps aside for it.
    if (!lobbyStatus.loadout) lobbyStatus.practice = false;
    // Back from practice by itself when a match is about to start (AAA audit 7.10).
    const phaseNow = state.GetAttribute('phase');
    if (phaseNow !== phaseWas) {
      phaseWas = phaseNow;
      if (phaseNow === 'countdown' && lobbyStatus.practice) {
        lobbyStatus.practice = false;
        lobbyStatus.loadout = false;
        stage.endPractice();
        toast('MATCH STARTING', 'Press PLAY to join in');
      }
    }
    const covered = lobbyStatus.loadout;
    if (stick !== 0 && inFront()) stage.turnBy(stick * dt * 3);
    // The room between the two columns, for the party and the card under the hero.
    const gap = right.AbsolutePosition.X - (left.AbsolutePosition.X + left.AbsoluteSize.X);
    stage.gap = math.clamp(gap / math.max(1, canvas.AbsoluteSize.X), 0.2, 1);
    // The logo stays between them too, on a narrow screen.
    logoFit.Scale = math.clamp((gap / canvasScale(canvas) - 12) / 340, 0.7, 1.25);
    if (ph) you.Size = UDim2.fromOffset(math.clamp(gap / canvasScale(canvas) - 16, 150, 300), 64);
    else youFit.Scale = math.clamp((gap / canvasScale(canvas) - 16) / 372, 0.55, 1);
    showTags();
    if (os.clock() - checkedAt > 0.5) {
      checkedAt = os.clock();
      refresh();
      const doing: Doing = lockerStatus.open ? 'locker' : settingsStatus.open ? 'settings' : lobbyStatus.practice ? 'practice' : covered ? 'hero' : os.clock() - lastInput > AWAY_AFTER ? 'away' : 'lobby';
      if (doing !== told) {
        told = doing;
        remote('Doing').FireServer(doing);
      }
    }
    // The Locker and Settings draw over the lobby: its panels step aside rather than poke out
    // round their edges (UI audit C21).
    gui.Enabled = !covered && !lockerStatus.open && !settingsStatus.open && !lobbyStatus.arranging;
    shadeGui.Enabled = !covered;
    padHints.Visible = usingPad() && !ph;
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
    bars.step(dt);
    // Long enough to read a long tip (UX audit L12); held while the pointer is over it.
    if (os.clock() - tipAt > 12 && !overTip) showNote();
    if (os.clock() > gleamAt && !calmUi()) {
      gleamAt = os.clock() + 4;
      gleam.Position = new UDim2(-0.2, 0, 0.5, 0);
      tween(gleam, new TweenInfo(0.7, Enum.EasingStyle.Quad, Enum.EasingDirection.InOut), { Position: new UDim2(1.2, 0, 0.5, 0) });
    }
  });

  /** Into the match, or by way of the practice yard (AAA audit 12.16); or to the yard and back here. */
  const join = (by: 'match' | 'yard' | 'yardOnly' = 'match') => {
    // Nothing is picked for the player: PLAY waits for a mode.
    if (closed || (by !== 'yardOnly' && !isPickable(player.GetAttribute('MyVote')))) {
      if (!closed) popIn(nextCard);
      return;
    }
    closed = true;
    conn.Disconnect();
    for (const l of links) l.Disconnect();
    // An invite still up goes with the lobby, or it would sit over the whole match (launch audit).
    guiOf(callScreen).Destroy();
    // The filled-in pick counts as a vote once you play.
    const pick = player.GetAttribute('MyVote');
    if (!voted && isPickable(pick)) remote('Vote').FireServer(pick);
    if (isPickable(pick) && playerSettings().playlist !== pick) changeSettings({ playlist: pick });
    lobbyStatus.loadout = false;
    lobbyStatus.practice = false;
    closeCustom();
    lobbyStatus.chose = true;
    remote('ChooseAnimal').FireServer(hero);
    yardStatus.open = undefined;
    if (by === 'match') remote('Ready').FireServer();
    const shut = () => {
      lobbyStatus.open = false;
      stage.setOpen(false);
      stage.framing = 'picker';
      gui.Destroy();
      shadeGui.Destroy();
    };
    // Into a match the lobby goes once the screen is dark (ui/fade.ts), not in a blink.
    if (by === 'match') {
      darken();
      task.delay(DARKEN, shut);
    } else shut();
    if (by === 'yard')
      enterYard(() => {
        darken();
        remote('Ready').FireServer();
      });
    else if (by === 'yardOnly') enterYard(() => startLobby());
  };
  yardStatus.open = () => join('yardOnly');
  // Never played: shown how first, unless they know already.
  const offerHome = make('Frame', { Name: 'Offer', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 20 }, canvas);
  // Bad Egg asks the server where it will be: here, or a journey to a server of ten.
  let asked = 0;
  const settle = (say?: string) => {
    trip = say;
    if (!closed) refresh();
  };
  /** True if PLAY means asking first; the answer comes back on the City remote. */
  const askCity = (): boolean => {
    const pick = player.GetAttribute('MyVote');
    if (customWords() !== undefined || !isPickable(pick)) return false;
    const inCity = state.GetAttribute('cityRoom') === true;
    if (inCity === (pick === 'city')) return false;
    if (trip !== undefined) return true;
    if (!voted) remote('Vote').FireServer(pick);
    voted = true;
    if (playerSettings().playlist !== pick) changeSettings({ playlist: pick });
    remote('ChooseAnimal').FireServer(hero);
    settle(inCity ? 'OFF YOU GO…' : 'FINDING A MATCH…');
    remote('City').FireServer(inCity ? 'farm' : 'go');
    const mine = ++asked;
    // No answer, or a journey that never leaves: PLAY comes back.
    task.delay(25, () => mine === asked && trip !== undefined && settle());
    return true;
  };
  const press = () => {
    if (closed || trip !== undefined) return;
    if (askCity()) return;
    if (!fresh() || !onboard.known || onboard.tips.has('coach') || !isPickable(player.GetAttribute('MyVote'))) return join();
    if (offerHome.FindFirstChild('Card')) return join('yard');
    const card = plate(offerHome, { Name: 'Card', AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(520, 214), ZIndex: 21 }, C.hay);
    backdrop(card);
    title(card, { Text: 'FIRST TIME HERE?', Position: UDim2.fromOffset(24, 18), Size: new UDim2(1, -48, 0, 36), TextColor3: C.hay, ZIndex: 22 });
    body(card, { Text: 'Learn to fly and shoot in two minutes.', Position: UDim2.fromOffset(24, 62), Size: new UDim2(1, -48, 0, 24), ZIndex: 22 });
    const yes = button(card, { Text: 'SHOW ME HOW', Position: UDim2.fromOffset(24, 106), Size: UDim2.fromOffset(472, 48), ZIndex: 22 }, C.hay);
    yes.SetAttribute('PadFirst', true);
    const no = button(card, { Text: 'I KNOW HOW TO PLAY', Position: UDim2.fromOffset(120, 164), Size: UDim2.fromOffset(280, 34), ZIndex: 22 }, C.secondary);
    yes.Activated.Connect(() => join('yard'));
    no.Activated.Connect(() => {
      markTip('coach');
      join();
    });
    padPopup(card, LAYER.lobby, () => card.Destroy());
    popIn(card);
  };
  links.push(
    remote('City').OnClientEvent.Connect((what: unknown, why: unknown) => {
      if (closed) return;
      if (what === 'here' && trip !== undefined) {
        trip = undefined;
        join();
      } else if (what === 'going') settle('OFF YOU GO…');
      else if (what === 'fail') {
        asked++;
        settle();
        toast("COULDN'T GO", typeIs(why, 'string') ? why : 'Try again in a moment.', C.bad);
      }
    }),
    // (The reason is said by social.ts; here PLAY only has to work again.)
    TeleportService.TeleportInitFailed.Connect((p) => p === player && settle()),
  );
  // Sent here to play: in as soon as who you are has arrived, without another press.
  if (arriving) {
    arriving = undefined;
    task.spawn(() => {
      const from = os.clock();
      while (!closed && os.clock() - from < 6 && (!typeIs(player.GetAttribute('Matches'), 'number') || state.GetAttribute('mode') === undefined)) task.wait(0.1);
      trip = undefined;
      if (closed) return;
      hero = myHero();
      // (Sent somewhere that turned out to be the wrong kind of server: PLAY sorts it out.)
      if (!askCity()) join();
    });
  }
  play.Activated.Connect(press);
  tooltip(play, 'Or press Enter');
  // Enter plays, for keyboard players (UX audit L24); not while typing in chat or over a menu.
  links.push(
    UserInputService.InputBegan.Connect((input, typing) => {
      if (typing || input.KeyCode !== Enum.KeyCode.Return) return;
      if (!inFront()) return;
      press();
    }),
  );

  // A friend in this server pressed PLAY: come along with them in a few seconds, or stay. The
  // match is in this same server, so joining is just leaving the lobby menu with their pick.
  // A holder inside the canvas, so clearing it keeps the canvas's own scale.
  const callScreen = screen('PartyCall', LAYER.rewards, false, 0, undefined, PHONE_ROOM);
  const call = make('Frame', { Name: 'Call', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, callScreen);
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
    padPopup(card, LAYER.rewards, () => {
      answered = true;
      call.ClearAllChildren();
    });
    let answered = false;
    const come = () => {
      if (answered || closed) return;
      answered = true;
      call.ClearAllChildren();
      // Their playlist as your pick too, so the lobby lets you go.
      const pick = isPickable(playlist) ? playlist : isPickable(player.GetAttribute('MyVote')) ? player.GetAttribute('MyVote') : FIRST_PICK;
      remote('Vote').FireServer(pick);
      player.SetAttribute('MyVote', pick);
      voted = true;
      if (!askCity()) join();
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

  // A friend made a custom match: go with them, or stay (AAA audit 7.20).
  links.push(remote('Custom').OnClientEvent.Connect((what: unknown, code: unknown, from: unknown) => {
    if (closed) return;
    if (what === 'fail' && !customStatus.open) return toast("COULDN'T JOIN", `${code}`, C.bad);
    if (what !== 'asked' || !typeIs(code, 'string') || !typeIs(from, 'number')) return;
    const who = Players.GetPlayerByUserId(from);
    if (!who) return;
    call.ClearAllChildren();
    const card = plate(call, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 90), Size: UDim2.fromOffset(460, 128) }, C.hay);
    title(card, { Text: `${who.DisplayName.upper()} MADE A CUSTOM MATCH`, Position: UDim2.fromOffset(24, 12), Size: new UDim2(1, -48, 0, 28), TextScaled: false, TextSize: 22, TextTruncate: Enum.TextTruncate.AtEnd, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
    body(card, { Text: `Its code is ${code}. Going there means leaving this server.`, Position: UDim2.fromOffset(24, 44), Size: new UDim2(1, -48, 0, 22), TextScaled: false, TextSize: 17, TextXAlignment: Enum.TextXAlignment.Left });
    const go = button(card, { Text: 'GO THERE', Position: new UDim2(0, 24, 1, -52), Size: UDim2.fromOffset(200, 40) }, C.hay);
    const stay = button(card, { Text: 'STAY HERE', Position: new UDim2(1, -184, 1, -52), Size: UDim2.fromOffset(160, 40) }, C.secondary);
    go.Activated.Connect(() => {
      call.ClearAllChildren();
      remote('Custom').FireServer('join', code);
    });
    stay.Activated.Connect(() => call.ClearAllChildren());
    // It means leaving this server, so a controller starts on staying.
    stay.SetAttribute('PadFirst', true);
    padPopup(card, LAYER.rewards, () => call.ClearAllChildren());
    popIn(card);
    task.delay(30, () => card.Parent && card.Destroy());
  }));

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
      // Waits while a menu is open over the lobby, or while there is only a match to watch.
      if (!inFront() || playWord.Text === 'WATCH') {
        autoAt += dt;
        return;
      }
      const left = autoAt - os.clock();
      if (left <= 0) {
        engaged = true;
        if (!askCity()) join();
      }
      else if (playWord.Text.sub(1, 4) === 'PLAY') playWord.Text = `PLAY  ·  ${math.ceil(left)}`;
    }),
  );
  // Studio play-tests can press PLAY from a script with the Workspace attribute DevJoin.
  if (RunService.IsStudio()) {
    const c = Workspace.GetAttributeChangedSignal('DevJoin').Connect(() => {
      if (Workspace.GetAttribute('DevJoin') !== true) return;
      c.Disconnect();
      if (!askCity()) join();
    });
  }
}
