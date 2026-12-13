import { Players, RunService, SocialService, Workspace } from '@rbxts/services';
import { heroPortrait } from './portrait';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { MODES, type ModeId } from 'shared/modes';
import { matchState, remote } from 'shared/net';
import { PLAYLISTS, isPlaylistId, type PlaylistId } from 'shared/playlists';
import { DEFAULT_LOADOUT, WEAPONS, isWeaponId, type WeaponId } from 'shared/weapons';
import { heroStage } from '../pickerStage';
import { glyphIcon, weaponCard, type GlyphId } from './icons';
import { BODY, C, DISPLAY, MOTION, body, button, corner, make, popIn, screen, setSelected, sign, slideIn, stroke, title, tween, LAYER } from './style';
import { bar, tooltip } from './kit';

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

const TIPS = [
  'Slide down hills to build speed, then jet off the top.',
  'Splash weapons hit round corners: aim at their feet.',
  'Chickens fly highest, pigs slide fastest, cows take the most.',
  'Shoot the ground under you to egg-jump.',
  'Hold Tab in a round to see the scoreboard.',
  'Press K in a round for photo mode.',
];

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

const STATS = [
  ['SPEED', C.sky],
  ['JETPACK', C.warn],
  ['HEALTH', C.good],
] as const;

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

export function startLobby(): void {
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
  const logo = sign(left, { Size: UDim2.fromOffset(340, 78) }, 2);
  title(logo, { Text: 'CLUCKSTORM', Position: UDim2.fromOffset(16, 8), Size: new UDim2(1, -32, 1, -26), TextColor3: C.hay });
  body(logo, { Text: 'JETPACK FARMYARD SHOWDOWN', AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -6), Size: new UDim2(1, -40, 0, 14), TextColor3: C.muted });

  const card = make('Frame', { BackgroundColor3: C.panelBottom, BackgroundTransparency: 0.25, BorderSizePixel: 0, Position: UDim2.fromOffset(0, 96), Size: UDim2.fromOffset(340, 352) }, left);
  corner(card, 14);
  stroke(card, C.cream, 2, 0.75);
  const inner = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(18, 14), Size: new UDim2(1, -36, 1, -28) }, card);
  heading(inner, 'YOUR HERO', 0, 304);
  const heroName = title(inner, { Position: UDim2.fromOffset(0, 34), Size: UDim2.fromOffset(304, 40), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
  const heroRole = body(inner, { Position: UDim2.fromOffset(0, 76), Size: UDim2.fromOffset(304, 18), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });

  // One badge per animal: click to switch.
  const pick = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(0, 104), Size: UDim2.fromOffset(304, 80) }, inner);
  const badges = new Map<AnimalId, [TextButton, UIStroke, TextLabel]>();
  const portraits = new Map<AnimalId, ReturnType<typeof heroPortrait>>();
  ANIMAL_IDS.forEach((id, i) => {
    const b = make('TextButton', { BackgroundColor3: C.cream, BackgroundTransparency: 0.88, AutoButtonColor: false, Text: '', Position: UDim2.fromOffset(i * 104, 0), Size: UDim2.fromOffset(96, 80) }, pick);
    corner(b, 12);
    const edge = stroke(b, C.hay, 3, 1);
    const icon = heroPortrait(id, 58, b, C.dark);
    icon.frame.AnchorPoint = new Vector2(0.5, 0);
    icon.frame.Position = new UDim2(0.5, 0, 0, 2);
    portraits.set(id, icon);
    const name = title(b, { Text: ANIMALS[id].displayName.upper(), AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -2), Size: new UDim2(1, -8, 0, 16), TextColor3: C.cream });
    b.MouseEnter.Connect(() => tween(b, MOTION.FADE, { BackgroundTransparency: 0.75 }));
    b.MouseLeave.Connect(() => tween(b, MOTION.FADE, { BackgroundTransparency: 0.88 }));
    b.Activated.Connect(() => {
      if (hero === id) return;
      hero = id;
      remote('ChooseAnimal').FireServer(id);
      player.SetAttribute('HeroPick', id);
      stage.show(id);
      popIn(b);
      showHero();
    });
    badges.set(id, [b, edge, name]);
  });

  const most = { speed: 0, jet: 0, health: 0 };
  for (const id of ANIMAL_IDS) {
    const d = ANIMALS[id];
    most.speed = math.max(most.speed, d.walkSpeed);
    most.jet = math.max(most.jet, d.jetEnergy / d.jetDrain);
    most.health = math.max(most.health, d.health);
  }
  const fills: Frame[] = [];
  // Each bar says its number when you rest on it (UI audit B6).
  const exact = [
    () => `${ANIMALS[hero].walkSpeed} walking speed (fastest ${most.speed})`,
    () => `${math.floor(ANIMALS[hero].jetEnergy / ANIMALS[hero].jetDrain * 10 + 0.5) / 10} seconds of jetpack (most ${math.floor(most.jet * 10 + 0.5) / 10})`,
    () => `${ANIMALS[hero].health} health (most ${most.health})`,
  ];
  STATS.forEach(([name, color], i) => {
    const y = 196 + i * 22;
    body(inner, { Text: name, Position: UDim2.fromOffset(0, y), Size: UDim2.fromOffset(80, 14), TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left });
    const b = bar(inner, { Position: UDim2.fromOffset(84, y + 2), Size: UDim2.fromOffset(220, 10) }, color, 0.5);
    tooltip(b.frame, exact[i]);
    fills.push(b.fill);
  });

  // The two weapons you carry, and the way into the full picker.
  body(inner, { Text: 'LOADOUT', Position: UDim2.fromOffset(0, 266), Size: UDim2.fromOffset(80, 14), TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left });
  const guns = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(0, 282), Size: UDim2.fromOffset(150, 44) }, inner);
  make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, Padding: new UDim(0, 6), VerticalAlignment: Enum.VerticalAlignment.Center }, guns);
  const change = button(inner, { Text: 'HERO & LOADOUT', AnchorPoint: new Vector2(1, 0), Position: UDim2.fromOffset(304, 284), Size: UDim2.fromOffset(150, 40) }, C.cream);
  change.Activated.Connect(() => {
    lobbyStatus.loadout = true;
  });
  let shownGuns = '';
  const showGuns = () => {
    const [a, b] = savedLoadout();
    const key = `${a},${b}`;
    if (key === shownGuns) return;
    shownGuns = key;
    guns.ClearAllChildren();
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, Padding: new UDim(0, 6), VerticalAlignment: Enum.VerticalAlignment.Center }, guns);
    // The same weapon cards as the picker and the match (UI audit B17, C8).
    for (const w of [a, b]) {
      const card = weaponCard(w, 70, 44, guns, false, false);
      card.Name = WEAPONS[w].displayName;
      tooltip(card, WEAPONS[w].displayName);
    }
  };

  const showHero = () => {
    const d = ANIMALS[hero];
    heroName.Text = d.displayName.upper();
    heroRole.Text = d.role.split(':')[0].upper();
    for (const [id, [b, edge, name]] of badges) {
      const on = id === hero;
      edge.Transparency = on ? 0 : 1;
      b.BackgroundColor3 = on ? C.hay : C.cream;
      name.TextColor3 = on ? C.hay : C.cream;
      portraits.get(id)?.pick(on);
    }
  };
  showHero();

  // ---- right: what plays next and PLAY ------------------------------------------------------
  const right = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, 0, 0, 64), Size: new UDim2(0, 380, 1, -64) }, root);
  const nextCard = make('Frame', { BackgroundColor3: C.panelBottom, BackgroundTransparency: 0.25, BorderSizePixel: 0, Size: UDim2.fromOffset(380, 532) }, right);
  corner(nextCard, 14);
  stroke(nextCard, C.cream, 2, 0.75);
  const list = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(16, 14), Size: new UDim2(1, -32, 1, -28) }, nextCard);
  // A short screen (phones draw everything bigger: launch phase 3): the vote card shrinks to
  // leave room for PLAY under it, rather than running into it.
  const cardFit = make('UIScale', {}, nextCard);
  const fitCard = () => {
    const fit = canvas.FindFirstChild('Fit') as UIScale | undefined;
    const k = fit?.Scale ?? 1;
    const tall = right.AbsoluteSize.Y / math.max(0.01, k);
    cardFit.Scale = math.clamp((tall - 158) / 532, 0.6, 1);
  };
  right.GetPropertyChangedSignal('AbsoluteSize').Connect(fitCard);
  task.defer(fitCard);
  heading(list, 'PICK A MODE', 0, 348);
  const rows = new Map<PlaylistId, { row: TextButton; edge: UIStroke; votes: TextLabel; check: TextLabel }>();
  PLAYLISTS.forEach((pl, i) => {
    const row = make('TextButton', { BackgroundColor3: C.cream, BackgroundTransparency: 0.9, AutoButtonColor: false, Text: '', Position: UDim2.fromOffset(0, 36 + i * 60), Size: UDim2.fromOffset(348, 54) }, list);
    corner(row, 10);
    const edge = stroke(row, C.hay, 3, 1);
    const band = make('Frame', { BackgroundColor3: BANDS[pl.id], BorderSizePixel: 0, Size: new UDim2(0, 6, 1, -16), Position: UDim2.fromOffset(8, 8) }, row);
    corner(band, 3);
    const icon = glyphIcon(PLAYLIST_GLYPH[pl.id], 42, row, C.hay);
    icon.AnchorPoint = new Vector2(0, 0.5);
    icon.Position = new UDim2(0, 30, 0.5, 0);
    // Names share one size (only a name too long for the row shrinks); the lines are all one size.
    title(row, { Text: pl.name.upper(), Position: UDim2.fromOffset(86, 4), Size: UDim2.fromOffset(200, 22), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left, TextScaled: true });
    make('UITextSizeConstraint', { MaxTextSize: 19 }, row.FindFirstChildOfClass('TextLabel')!);
    body(row, { Text: pl.blurb, Position: UDim2.fromOffset(86, 26), Size: UDim2.fromOffset(200, 26), TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, TextScaled: false, TextSize: 12, TextWrapped: true });
    const votes = title(row, { Text: '', AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -12, 0.5, -8), Size: UDim2.fromOffset(52, 18), TextColor3: C.hay });
    const check = title(row, { Text: 'PICKED', AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -10, 0.5, 12), Size: UDim2.fromOffset(60, 12), TextColor3: C.hay, Visible: false, TextStrokeTransparency: 1 });
    row.MouseEnter.Connect(() => tween(row, MOTION.FADE, { BackgroundTransparency: 0.8 }));
    row.MouseLeave.Connect(() => tween(row, MOTION.FADE, { BackgroundTransparency: 0.9 }));
    row.Activated.Connect(() => {
      remote('Vote').FireServer(pl.id);
      player.SetAttribute('MyVote', pl.id);
      popIn(row);
      refresh();
    });
    rows.set(pl.id, { row, edge, votes, check });
  });

  // How good the AI animals that fill empty places are: the server plays the level most pick.
  const skillY = 36 + PLAYLISTS.size() * 60 + 6;
  body(list, { Text: 'AI ANIMALS', Position: UDim2.fromOffset(0, skillY + 10), Size: UDim2.fromOffset(90, 16), TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left });
  const skills = new Map<string, TextButton>();
  const showSkill = () => {
    const mine = (player.GetAttribute('MyAISkill') as string | undefined) ?? 'normal';
    const playing = state.GetAttribute('aiSkill');
    for (const [id, b] of skills) {
      setSelected(b, id === mine);
      b.Text = id === playing && id !== mine ? `${id.upper()} ▲` : id.upper();
    }
  };
  (['easy', 'normal', 'hard'] as const).forEach((id, i) => {
    // The same picked-in-gold choice as every tab (UI audit B1).
    const b = button(list, { Text: id.upper(), Position: UDim2.fromOffset(96 + i * 86, skillY), Size: UDim2.fromOffset(80, 36) }, C.secondary);
    make('UITextSizeConstraint', { MaxTextSize: 16 }, b);
    tooltip(b, () => (id === 'easy' ? 'AI animals that miss more and react slowly' : id === 'normal' ? 'AI animals about as good as most players' : 'AI animals that aim well and use cover'));
    b.Activated.Connect(() => {
      remote('AISkill').FireServer(id, true);
      player.SetAttribute('MyAISkill', id);
      popIn(b);
      showSkill();
    });
    skills.set(id, b);
  });
  // Tell the server this player's pick (Normal until they choose), so the vote counts them.
  // Not a choice of theirs: a new player who never picks is counted as Easy by the server.
  remote('AISkill').FireServer((player.GetAttribute('MyAISkill') as string | undefined) ?? 'normal', player.GetAttribute('MyAISkill') !== undefined);
  state.GetAttributeChangedSignal('aiSkill').Connect(showSkill);
  showSkill();

  // PLAY, with the round it joins above and the countdown under it.
  const playBox = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 0, 1, 0), Size: UDim2.fromOffset(380, 150) }, right);
  const nextLine = title(playBox, { Text: '', Position: UDim2.fromOffset(0, 0), Size: UDim2.fromOffset(380, 22), TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Right });
  const play = button(playBox, { Text: 'PLAY', Position: UDim2.fromOffset(0, 28), Size: UDim2.fromOffset(380, 92) });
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
  const auto = body(playBox, { Text: '', AnchorPoint: new Vector2(1, 0), Position: UDim2.fromOffset(380, 128), Size: UDim2.fromOffset(380, 16), TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Right });

  // ---- top right: party ---------------------------------------------------------------
  const party = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, 0, 0, 12), Size: UDim2.fromOffset(380, 44) }, root);
  const faces = make('Frame', { BackgroundTransparency: 1, Size: new UDim2(1, -150, 1, 0) }, party);
  make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Right, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 6) }, faces);
  const invite = button(party, { Text: '+ INVITE', AnchorPoint: new Vector2(1, 0), Position: UDim2.fromScale(1, 0), Size: UDim2.fromOffset(140, 44) }, C.cream);
  invite.Activated.Connect(() => {
    const [ok, can] = pcall(() => SocialService.CanSendGameInviteAsync(player));
    if (ok && can) pcall(() => SocialService.PromptGameInvite(player));
  });
  const pictures = new Map<number, string>();
  const face = (p: Player, order: number) => {
    const holder = make('Frame', { BackgroundColor3: C.woodDark, BorderSizePixel: 0, Size: UDim2.fromOffset(44, 44), LayoutOrder: order }, faces);
    corner(holder, 22);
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

  // ---- bottom left: tip ---------------------------------------------------------------
  const tipBox = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 0, 1, 0), Size: UDim2.fromOffset(340, 40) }, root);
  title(tipBox, { Text: 'TIP', Size: UDim2.fromOffset(34, 18), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
  const tip = make('TextLabel', { BackgroundTransparency: 1, Font: BODY, TextColor3: C.cream, TextWrapped: true, TextSize: 15, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, Position: UDim2.fromOffset(0, 20), Size: UDim2.fromOffset(340, 40), Text: TIPS[math.random(0, TIPS.size() - 1)] }, tipBox);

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
    const picked = PLAYLISTS.find((p) => p.id === player.GetAttribute('MyVote'));
    nextLine.Text = busy
      ? `IN PROGRESS: ${MODES[modeId].name.upper()}${typeIs(farm, 'string') ? `  ·  ${farm}` : ''}  ·  ${count} PLAYING`
      : picked
        ? `NEXT: ${picked.name.upper()}  ·  ${count} IN THIS BARN`
        : `${count} IN THIS BARN`;
    const ready = picked !== undefined;
    play.Text = ready ? 'PLAY' : 'PICK A MODE';
    play.TextTransparency = ready ? 0 : 0.35;
    auto.Text = ready ? '' : 'Choose what to play on the right, then press PLAY';
    const counts = new Map<string, number>();
    for (const part of ((state.GetAttribute('votes') as string | undefined) ?? '').split(',')) {
      const [id, n] = part.split(':');
      if (id && n) counts.set(id, tonumber(n) ?? 0);
    }
    const mine = player.GetAttribute('MyVote');
    for (const [id, r] of rows) {
      const n = counts.get(id) ?? 0;
      r.votes.Text = n > 0 ? `${n} ▲` : '';
      const on = id === mine;
      r.edge.Transparency = on ? 0 : 1;
      r.check.Visible = on;
      r.row.BackgroundColor3 = on ? C.hay : C.cream;
    }
    // Only rebuild the faces when who's shown changes (UI audit B22).
    const shownNow: Player[] = [player];
    for (const p of Players.GetPlayers()) {
      if (p === player || shownNow.size() >= 5) continue;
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
      if (f && shownNow.size() < 5) shownNow.push(p);
    }
    const key = shownNow.map((p) => p.UserId).join(',');
    if (key === shownFaces) return;
    shownFaces = key;
    faces.GetChildren().forEach((c) => c.IsA('Frame') && c.Destroy());
    shownNow.forEach((p, i) => face(p, i));
  };
  refresh();
  showGuns();
  state.GetAttributeChangedSignal('votes').Connect(refresh);
  state.GetAttributeChangedSignal('mode').Connect(refresh);
  state.GetAttributeChangedSignal('phase').Connect(refresh);
  state.GetAttributeChangedSignal('farm').Connect(refresh);
  Players.PlayerAdded.Connect(refresh);
  Players.PlayerRemoving.Connect(() => task.defer(refresh));
  player.GetAttributeChangedSignal('Loadout').Connect(showGuns);

  slideIn(left, 'left');
  slideIn(right, 'right');
  slideIn(party, 'top');
  popIn(logo);

  let closed = false;
  let tipAt = os.clock();
  let gleamAt = os.clock() + 1.5;
  const conn = RunService.RenderStepped.Connect(() => {
    if (closed) return;
    // The full picker opens over the lobby on the same stage; the lobby steps aside for it.
    const covered = lobbyStatus.loadout;
    gui.Enabled = !covered;
    shadeGui.Enabled = !covered;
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
    const shares = [d.walkSpeed / most.speed, d.jetEnergy / d.jetDrain / most.jet, d.health / most.health];
    fills.forEach((f, i) => {
      const want = math.clamp(shares[i], 0.08, 1);
      f.Size = UDim2.fromScale(f.Size.X.Scale + (want - f.Size.X.Scale) * 0.15, 1);
    });
    if (os.clock() - tipAt > 7) {
      tipAt = os.clock();
      tip.Text = TIPS[math.random(0, TIPS.size() - 1)];
    }
    if (os.clock() > gleamAt) {
      gleamAt = os.clock() + 4;
      gleam.Position = new UDim2(-0.2, 0, 0.5, 0);
      tween(gleam, new TweenInfo(0.7, Enum.EasingStyle.Quad, Enum.EasingDirection.InOut), { Position: new UDim2(1.2, 0, 0.5, 0) });
    }
  });

  const join = () => {
    // Nothing is picked for the player: PLAY waits for a mode.
    if (closed || !isPlaylistId(player.GetAttribute('MyVote'))) {
      if (!closed) {
        auto.Text = 'Pick a mode first';
        popIn(nextCard);
      }
      return;
    }
    closed = true;
    conn.Disconnect();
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
  // Studio play-tests can press PLAY from a script with the Workspace attribute DevJoin.
  if (RunService.IsStudio()) {
    const c = Workspace.GetAttributeChangedSignal('DevJoin').Connect(() => {
      if (Workspace.GetAttribute('DevJoin') !== true) return;
      c.Disconnect();
      join();
    });
  }
}
