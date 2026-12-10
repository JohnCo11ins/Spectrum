import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { MODES, type ModeId } from 'shared/modes';
import { matchState, remote, TEAM_COLORS, TEAM_NAMES } from 'shared/net';
import { DEFAULT_LOADOUT, WEAPONS, WEAPON_IDS, isWeaponId, type WeaponId } from 'shared/weapons';
import { moveStatus } from './controller';
import { CombatFeedback } from './feedback';
import { PickerStage } from './pickerStage';
import { weaponStatus } from './weapons';
import { settingsStatus } from './settings';
import { cinemaStatus } from './cinema';

/**
 * The HUD, built in code: mode and clock with scores up top, the objective line under it,
 * crosshair and hitmarker, health and jet bars bottom left, ammo bottom right, the barnyard
 * news feed on the right, objective markers in the world, the animal picker and the winner
 * banner. It reads the replicated MatchState attributes, so it never needs its own remotes.
 *
 * Tab opens the animal picker (and frees the mouse); it also opens itself between lives.
 */
const player = Players.LocalPlayer;
const state = matchState();
const INK = Color3.fromRGB(255, 250, 240);
const SHADOW = Color3.fromRGB(40, 30, 20);
const FONT = Enum.Font.FredokaOne;

type Props<T extends Instance> = Partial<WritableInstanceProperties<T>>;

function make<T extends keyof CreatableInstances>(
  className: T,
  props: Props<CreatableInstances[T]>,
  parent?: Instance,
): CreatableInstances[T] {
  const inst = new Instance(className);
  for (const [k, v] of pairs(props as object))
    (inst as unknown as Record<string, unknown>)[k as string] = v;
  if (parent) inst.Parent = parent;
  return inst;
}

function label(parent: Instance, props: Props<TextLabel>): TextLabel {
  const l = make(
    'TextLabel',
    {
      BackgroundTransparency: 1,
      Font: FONT,
      TextColor3: INK,
      TextStrokeColor3: SHADOW,
      TextStrokeTransparency: 0.4,
      TextScaled: true,
      ...props,
    },
    parent,
  );
  return l;
}

function corner(parent: Instance, px = 10): void {
  make('UICorner', { CornerRadius: new UDim(0, px) }, parent);
}

function bar(parent: Instance, pos: UDim2, color: Color3, title: string): Frame {
  const back = make(
    'Frame',
    {
      Position: pos,
      Size: new UDim2(0, 260, 0, 22),
      BackgroundColor3: SHADOW,
      BackgroundTransparency: 0.35,
    },
    parent,
  );
  corner(back, 11);
  const fill = make(
    'Frame',
    { Name: 'Fill', Size: new UDim2(1, 0, 1, 0), BackgroundColor3: color },
    back,
  );
  corner(fill, 11);
  label(back, {
    Text: title,
    Size: new UDim2(1, -12, 1, 0),
    Position: new UDim2(0, 10, 0, 0),
    TextXAlignment: Enum.TextXAlignment.Left,
    ZIndex: 2,
  });
  return fill;
}

function clock(t: number): string {
  const s = math.max(0, math.floor(t));
  return `${math.floor(s / 60)}:${s % 60 < 10 ? '0' : ''}${s % 60}`;
}

function marker(gui: Instance, text: string, color: Color3): BillboardGui {
  const b = make(
    'BillboardGui',
    {
      Size: new UDim2(0, 160, 0, 54),
      AlwaysOnTop: true,
      LightInfluence: 0,
      MaxDistance: 4000,
      Enabled: false,
    },
    gui,
  );
  label(b, { Name: 'Title', Text: text, Size: new UDim2(1, 0, 0.6, 0), TextColor3: color });
  label(b, {
    Name: 'Dist',
    Text: '',
    Size: new UDim2(1, 0, 0.4, 0),
    Position: new UDim2(0, 0, 0.6, 0),
  });
  return b;
}

export function startHud(): void {
  const gui = make(
    'ScreenGui',
    {
      Name: 'CluckstormHud',
      IgnoreGuiInset: true,
      ResetOnSpawn: false,
      ZIndexBehavior: Enum.ZIndexBehavior.Sibling,
    },
    player.WaitForChild('PlayerGui'),
  );

  // Top: mode, clock, scores, objective.
  const top = make(
    'Frame',
    {
      AnchorPoint: new Vector2(0.5, 0),
      Position: new UDim2(0.5, 0, 0, 10),
      Size: new UDim2(0, 520, 0, 110),
      BackgroundTransparency: 1,
    },
    gui,
  );
  const modeName = label(top, {
    Size: new UDim2(1, 0, 0, 26),
    TextColor3: Color3.fromRGB(255, 215, 90),
  });
  const time = label(top, { Position: new UDim2(0.5, -60, 0, 26), Size: new UDim2(0, 120, 0, 40) });
  const scoreA = label(top, {
    Position: new UDim2(0.5, -200, 0, 28),
    Size: new UDim2(0, 120, 0, 36),
    TextColor3: TEAM_COLORS[0],
  });
  const scoreB = label(top, {
    Position: new UDim2(0.5, 80, 0, 28),
    Size: new UDim2(0, 120, 0, 36),
    TextColor3: TEAM_COLORS[1],
  });
  const objective = label(top, { Position: new UDim2(0, 0, 0, 70), Size: new UDim2(1, 0, 0, 24) });

  // Centre: crosshair and hitmarker (feedback.ts), big messages.
  const feedback = new CombatFeedback(gui);
  weaponStatus.onFire = (id) => feedback.fired(id);
  const big = label(gui, {
    AnchorPoint: new Vector2(0.5, 0.5),
    Position: new UDim2(0.5, 0, 0.32, 0),
    Size: new UDim2(0.7, 0, 0, 64),
    Text: '',
  });
  const hurt = make(
    'Frame',
    {
      Size: new UDim2(1, 0, 1, 0),
      BackgroundColor3: Color3.fromRGB(200, 30, 20),
      BackgroundTransparency: 1,
      BorderSizePixel: 0,
      ZIndex: 0,
    },
    gui,
  );

  // Bottom left: health and jet. Bottom right: weapon and ammo.
  const health = bar(gui, new UDim2(0, 24, 1, -84), Color3.fromRGB(120, 210, 90), 'Health');
  const jet = bar(gui, new UDim2(0, 24, 1, -54), Color3.fromRGB(255, 180, 60), 'Jetpack');
  const speed = label(gui, {
    Position: new UDim2(0, 24, 1, -118),
    Size: new UDim2(0, 260, 0, 28),
    TextXAlignment: Enum.TextXAlignment.Left,
    Text: '',
  });
  const weaponName = label(gui, {
    AnchorPoint: new Vector2(1, 1),
    Position: new UDim2(1, -24, 1, -60),
    Size: new UDim2(0, 300, 0, 28),
    TextXAlignment: Enum.TextXAlignment.Right,
  });
  const ammo = label(gui, {
    AnchorPoint: new Vector2(1, 1),
    Position: new UDim2(1, -24, 1, -16),
    Size: new UDim2(0, 300, 0, 44),
    TextXAlignment: Enum.TextXAlignment.Right,
  });
  const ammoScale = make('UIScale', {}, ammo);
  const ammoHint = label(gui, {
    AnchorPoint: new Vector2(1, 1),
    Position: new UDim2(1, -24, 1, -90),
    Size: new UDim2(0, 300, 0, 22),
    TextXAlignment: Enum.TextXAlignment.Right,
    TextColor3: Color3.fromRGB(255, 200, 90),
    Text: 'R to reload',
    Visible: false,
  });

  // Right: news feed.
  const feed = make(
    'Frame',
    {
      AnchorPoint: new Vector2(1, 0),
      Position: new UDim2(1, -16, 0, 130),
      Size: new UDim2(0, 380, 0, 200),
      BackgroundTransparency: 1,
    },
    gui,
  );
  make(
    'UIListLayout',
    {
      VerticalAlignment: Enum.VerticalAlignment.Top,
      HorizontalAlignment: Enum.HorizontalAlignment.Right,
      Padding: new UDim(0, 4),
      SortOrder: Enum.SortOrder.LayoutOrder,
    },
    feed,
  );
  let feedOrder = 0;
  remote('Feed').OnClientEvent.Connect((text: unknown) => {
    if (!typeIs(text, 'string')) return;
    feedOrder++;
    const line = label(feed, {
      Text: text,
      Size: new UDim2(1, 0, 0, 24),
      TextXAlignment: Enum.TextXAlignment.Right,
      LayoutOrder: feedOrder,
    });
    const kids = feed.GetChildren().filter((c) => c.IsA('TextLabel'));
    if (kids.size() > 6)
      kids.sort((a, b) => (a as TextLabel).LayoutOrder < (b as TextLabel).LayoutOrder)[0].Destroy();
    task.delay(7, () => line.Destroy());
  });

  // Animal picker: a full-screen scene (client/pickerStage.ts) with the controls on top:
  // portraits on the left, the hero's stats on the right and a big play button.
  const stage = new PickerStage();
  // Its own screen, so the game HUD can be hidden underneath while it's open.
  const pickerGui = make(
    'ScreenGui',
    {
      Name: 'CluckstormPicker',
      IgnoreGuiInset: true,
      ResetOnSpawn: false,
      DisplayOrder: 5,
      ZIndexBehavior: Enum.ZIndexBehavior.Sibling,
    },
    player.WaitForChild('PlayerGui'),
  );
  const picker = make(
    'Frame',
    { Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1, Visible: false, ZIndex: 5 },
    pickerGui,
  );
  label(picker, {
    Text: 'CHOOSE YOUR HERO',
    AnchorPoint: new Vector2(0.5, 0),
    Position: new UDim2(0.5, 0, 0, 22),
    Size: new UDim2(0.5, 0, 0, 50),
    TextColor3: Color3.fromRGB(255, 215, 90),
    ZIndex: 6,
  });
  const hint = label(gui, {
    Text: 'Press Tab to change hero',
    AnchorPoint: new Vector2(0.5, 0),
    Position: new UDim2(0.5, 0, 0, 170),
    Size: new UDim2(0, 360, 0, 26),
    Visible: false,
  });
  const CREAM = Color3.fromRGB(255, 244, 222);
  const GOLD = Color3.fromRGB(255, 215, 90);
  const most = { health: 0, speed: 0, jet: 0, tough: 0 };
  const toughness = (id: AnimalId) => {
    const d = ANIMALS[id];
    return (d.mass * 2) / (d.takeBullet + d.takeExplosive);
  };
  for (const id of ANIMAL_IDS) {
    const d = ANIMALS[id];
    most.health = math.max(most.health, d.health);
    most.speed = math.max(most.speed, d.walkSpeed);
    most.jet = math.max(most.jet, d.jetEnergy / d.jetDrain);
    most.tough = math.max(most.tough, toughness(id));
  }
  const tips: Record<AnimalId, string> = {
    Chicken: 'Jet high, strike from above and never stand still.',
    Pig: 'Slide down hills for speed, then turn and fight.',
    Cow: 'Hold the middle and soak the hits for your team.',
  };

  // Portraits on the left.
  const portraits = new Map<AnimalId, { button: TextButton; stroke: UIStroke }>();
  ANIMAL_IDS.forEach((id, i) => {
    const button = make(
      'TextButton',
      {
        AnchorPoint: new Vector2(0, 0.5),
        Position: new UDim2(0, 40, 0.5, (i - 1) * 104 - 50),
        Size: new UDim2(0, 220, 0, 88),
        BackgroundColor3: CREAM,
        AutoButtonColor: false,
        Font: FONT,
        Text: ANIMALS[id].displayName.upper(),
        TextScaled: true,
        TextColor3: SHADOW,
        ZIndex: 7,
      },
      picker,
    );
    make('UIPadding', { PaddingTop: new UDim(0, 18), PaddingBottom: new UDim(0, 18) }, button);
    corner(button, 16);
    const stroke = make('UIStroke', { Thickness: 4, Color: SHADOW, Transparency: 0.5, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, button);
    button.Activated.Connect(() => {
      viewing = id;
      stage.show(id);
    });
    portraits.set(id, { button, stroke });
  });

  // The hero's stats on the right.
  const panel = make(
    'Frame',
    {
      AnchorPoint: new Vector2(1, 0.5),
      Position: new UDim2(1, -40, 0.5, -84),
      Size: new UDim2(0, 340, 0, 300),
      BackgroundColor3: CREAM,
      BackgroundTransparency: 0.05,
      ZIndex: 6,
    },
    picker,
  );
  corner(panel, 18);
  make('UIStroke', { Thickness: 4, Color: SHADOW, Transparency: 0.5 }, panel);
  const heroName = label(panel, {
    Position: new UDim2(0, 0, 0, 12),
    Size: new UDim2(1, 0, 0, 46),
    TextColor3: SHADOW,
    TextStrokeTransparency: 1,
    ZIndex: 7,
  });
  const heroRole = label(panel, {
    Position: new UDim2(0, 0, 0, 58),
    Size: new UDim2(1, 0, 0, 24),
    TextColor3: Color3.fromRGB(170, 95, 45),
    TextStrokeTransparency: 1,
    ZIndex: 7,
  });
  const fills: Frame[] = [];
  const STATS = [
    ['Health', Color3.fromRGB(120, 200, 90)],
    ['Speed', Color3.fromRGB(80, 170, 235)],
    ['Jetpack', Color3.fromRGB(245, 170, 60)],
    ['Toughness', Color3.fromRGB(205, 110, 200)],
  ] as const;
  STATS.forEach(([title, color], i) => {
    const y = 96 + i * 34;
    label(panel, {
      Text: title,
      Position: new UDim2(0, 20, 0, y),
      Size: new UDim2(0, 110, 0, 22),
      TextXAlignment: Enum.TextXAlignment.Left,
      TextColor3: SHADOW,
      TextStrokeTransparency: 1,
      ZIndex: 7,
    });
    const back = make(
      'Frame',
      { Position: new UDim2(0, 136, 0, y + 4), Size: new UDim2(1, -156, 0, 14), BackgroundColor3: Color3.fromRGB(215, 196, 160), ZIndex: 7 },
      panel,
    );
    corner(back, 7);
    const fill = make('Frame', { Size: UDim2.fromScale(0.5, 1), BackgroundColor3: color, ZIndex: 8 }, back);
    corner(fill, 7);
    fills.push(fill);
  });
  const heroTip = label(panel, {
    Position: new UDim2(0, 20, 0, 236),
    Size: new UDim2(1, -40, 0, 48),
    TextColor3: SHADOW,
    TextStrokeTransparency: 1,
    TextWrapped: true,
    Font: Enum.Font.GothamMedium,
    ZIndex: 7,
  });

  // The big play button under the stats.
  const play = make(
    'TextButton',
    {
      AnchorPoint: new Vector2(1, 0),
      Position: new UDim2(1, -40, 0.5, 80),
      Size: new UDim2(0, 340, 0, 72),
      BackgroundColor3: GOLD,
      AutoButtonColor: true,
      Font: FONT,
      TextScaled: true,
      TextColor3: SHADOW,
      ZIndex: 7,
    },
    picker,
  );
  make('UIPadding', { PaddingTop: new UDim(0, 14), PaddingBottom: new UDim(0, 14) }, play);
  const playNote = label(picker, {
    AnchorPoint: new Vector2(1, 0),
    Position: new UDim2(1, -40, 0.5, 156),
    Size: new UDim2(0, 340, 0, 22),
    Text: 'You switch when you next respawn',
    Visible: false,
    ZIndex: 7,
  });
  corner(play, 18);
  make('UIStroke', { Thickness: 4, Color: SHADOW, Transparency: 0.3, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, play);
  let viewing: AnimalId = 'Chicken';
  let closing = 0;
  play.Activated.Connect(() => {
    if (closing > 0) return;
    remote('ChooseAnimal').FireServer(viewing);
    stage.celebrate();
    // Let the cheer play for a moment before dropping back into the game.
    closing = os.clock() + 1.4;
  });
  // Loadout along the bottom: the two weapons carried, and all twelve to pick from. A pick
  // goes to the server at once; it arms you straight away before the match starts or just
  // after a respawn at base, otherwise at your next respawn.
  const chosen: WeaponId[] = [...DEFAULT_LOADOUT];
  {
    const saved = player.GetAttribute('Loadout');
    if (typeIs(saved, 'string')) {
      const parts = saved.split(',');
      if (isWeaponId(parts[0]) && isWeaponId(parts[1]) && parts[0] !== parts[1]) {
        chosen[0] = parts[0];
        chosen[1] = parts[1];
      }
    }
  }
  let editing = 0;
  const strip = make(
    'Frame',
    {
      AnchorPoint: new Vector2(0.5, 1),
      Position: new UDim2(0.5, 0, 1, -8),
      Size: new UDim2(0, 900, 0, 128),
      BackgroundColor3: CREAM,
      BackgroundTransparency: 0.1,
      ZIndex: 6,
    },
    picker,
  );
  corner(strip, 16);
  make('UIStroke', { Thickness: 3, Color: SHADOW, Transparency: 0.5 }, strip);
  const slotButtons: TextButton[] = [];
  for (let i = 0; i < 2; i++) {
    const b = make(
      'TextButton',
      {
        Position: new UDim2(0, 12 + i * 232, 0, 8),
        Size: new UDim2(0, 224, 0, 28),
        BackgroundColor3: Color3.fromRGB(255, 232, 170),
        AutoButtonColor: false,
        Font: FONT,
        TextScaled: true,
        TextColor3: SHADOW,
        ZIndex: 7,
      },
      strip,
    );
    corner(b, 8);
    make('UIPadding', { PaddingTop: new UDim(0, 4), PaddingBottom: new UDim(0, 4) }, b);
    make('UIStroke', { Thickness: 2, Color: SHADOW, Transparency: 0.5, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, b);
    b.Activated.Connect(() => (editing = i));
    slotButtons.push(b);
  }
  const weaponTip = label(strip, {
    Position: new UDim2(0, 480, 0, 8),
    Size: new UDim2(1, -492, 0, 28),
    TextColor3: SHADOW,
    TextStrokeTransparency: 1,
    TextWrapped: true,
    TextXAlignment: Enum.TextXAlignment.Left,
    Font: Enum.Font.GothamMedium,
    ZIndex: 7,
  });
  let hovered: WeaponId | undefined;
  const chips = new Map<WeaponId, { button: TextButton; stroke: UIStroke }>();
  WEAPON_IDS.forEach((id, i) => {
    const col = i % 6;
    const row = math.floor(i / 6);
    const button = make(
      'TextButton',
      {
        Position: new UDim2(0, 12 + col * 146, 0, 44 + row * 40),
        Size: new UDim2(0, 140, 0, 34),
        BackgroundColor3: Color3.fromRGB(255, 250, 238),
        AutoButtonColor: false,
        Font: FONT,
        TextScaled: true,
        TextColor3: SHADOW,
        ZIndex: 7,
      },
      strip,
    );
    corner(button, 8);
    make('UIPadding', { PaddingTop: new UDim(0, 6), PaddingBottom: new UDim(0, 6), PaddingLeft: new UDim(0, 6), PaddingRight: new UDim(0, 6) }, button);
    const stroke = make('UIStroke', { Thickness: 2, Color: SHADOW, Transparency: 0.6, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, button);
    button.MouseEnter.Connect(() => (hovered = id));
    button.MouseLeave.Connect(() => hovered === id && (hovered = undefined));
    button.Activated.Connect(() => {
      const other = 1 - editing;
      // Picking what the other slot holds swaps the two.
      if (chosen[other] === id) chosen[other] = chosen[editing];
      chosen[editing] = id;
      remote('Loadout').FireServer(chosen[0], chosen[1]);
      editing = other;
    });
    chips.set(id, { button, stroke });
  });
  const layoutLoadout = () => {
    slotButtons.forEach((b, i) => {
      b.Text = `${i + 1}: ${WEAPONS[chosen[i]].displayName.upper()}`;
      b.BackgroundColor3 = i === editing ? GOLD : Color3.fromRGB(255, 240, 205);
    });
    const show = WEAPONS[hovered ?? chosen[editing]];
    weaponTip.Text = `${show.role}. ${show.description}`;
    for (const [id, c] of chips) {
      const slot = chosen.indexOf(id);
      c.button.Text = slot >= 0 ? `${WEAPONS[id].displayName}  (${slot + 1})` : WEAPONS[id].displayName;
      c.button.BackgroundColor3 = slot >= 0 ? Color3.fromRGB(255, 225, 140) : Color3.fromRGB(255, 250, 238);
      c.stroke.Color = slot >= 0 ? Color3.fromRGB(200, 120, 30) : SHADOW;
      c.stroke.Transparency = slot >= 0 ? 0 : 0.6;
    }
  };

  let pickerWasOpen = false;
  /** Fills in the hero's panel and marks the portraits. */
  const layoutPicker = (current: AnimalId | undefined, team: number, live: boolean) => {
    if (!pickerWasOpen && current) {
      viewing = current;
      stage.show(current);
    }
    if (team >= 0 && team < TEAM_COLORS.size()) stage.tint(TEAM_COLORS[team]);
    const d = ANIMALS[viewing];
    heroName.Text = d.displayName.upper();
    heroRole.Text = `The ${d.id.lower()}  ·  ${d.role.split(':')[0]}`;
    heroTip.Text = tips[viewing];
    const shares = [d.health / most.health, d.walkSpeed / most.speed, d.jetEnergy / d.jetDrain / most.jet, toughness(viewing) / most.tough];
    fills.forEach((f, i) => {
      const want = math.clamp(shares[i], 0.08, 1);
      f.Size = UDim2.fromScale(f.Size.X.Scale + (want - f.Size.X.Scale) * 0.2, 1);
    });
    layoutLoadout();
    play.Text = viewing === current ? 'KEEP PLAYING' : `PLAY AS ${d.displayName.upper()}`;
    playNote.Visible = live && viewing !== current;
    for (const [id, p] of portraits) {
      const on = id === viewing;
      p.stroke.Color = on ? GOLD : SHADOW;
      p.stroke.Transparency = on ? 0 : 0.5;
      p.button.BackgroundColor3 = on ? Color3.fromRGB(255, 232, 170) : CREAM;
      p.button.Text = id === current ? `${ANIMALS[id].displayName.upper()}  ★` : ANIMALS[id].displayName.upper();
    }
  };
  let pickerOpen = false;
  let lastPhase: unknown;
  UserInputService.InputBegan.Connect((input) => {
    // Tab also opens Roblox's player list, which marks it processed, so ignore that flag here.
    if (input.KeyCode === Enum.KeyCode.Tab) pickerOpen = !pickerOpen;
  });

  // Winner banner.
  const banner = label(gui, {
    AnchorPoint: new Vector2(0.5, 0.5),
    Position: new UDim2(0.5, 0, 0.45, 0),
    Size: new UDim2(0.8, 0, 0, 90),
    TextColor3: Color3.fromRGB(255, 215, 90),
    Visible: false,
  });

  // World markers.
  const hillMark = marker(gui, 'HAYSTACK', Color3.fromRGB(255, 215, 90));
  const eggMarks = [
    marker(gui, 'RED EGG', TEAM_COLORS[0]),
    marker(gui, 'BLUE EGG', TEAM_COLORS[1]),
  ];
  const anchor = make(
    'Part',
    {
      Anchored: true,
      CanCollide: false,
      CanQuery: false,
      CanTouch: false,
      Transparency: 1,
      Size: new Vector3(1, 1, 1),
    },
    Workspace,
  );
  const eggAnchors = [anchor.Clone(), anchor.Clone()];
  for (const a of eggAnchors) a.Parent = Workspace;
  hillMark.Adornee = anchor;
  eggMarks.forEach((m, i) => (m.Adornee = eggAnchors[i]));

  RunService.RenderStepped.Connect((dt) => {
    const modeId = state.GetAttribute('mode') as ModeId | undefined;
    const mode = modeId !== undefined ? MODES[modeId] : undefined;
    const phase = state.GetAttribute('phase') as string | undefined;
    const t = (state.GetAttribute('timeLeft') as number | undefined) ?? 0;
    const myTeam = (player.GetAttribute('Team') as number | undefined) ?? -1;
    const character = player.Character;
    const hum = character?.FindFirstChildOfClass('Humanoid');
    const root = character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const alive = hum !== undefined && hum.Health > 0;

    modeName.Text = mode ? mode.name : 'Cluckstorm';
    time.Text = clock(t);
    const scores = ((state.GetAttribute('scores') as string | undefined) ?? '').split(',');
    const teamMode = mode !== undefined && mode.teams > 0;
    scoreA.Visible = teamMode;
    scoreB.Visible = teamMode;
    if (teamMode) {
      scoreA.Text = scores[0] ?? '0';
      scoreB.Text = scores[1] ?? '0';
    }

    let obj = '';
    let msg = '';
    if (phase === 'waiting') {
      msg = `Waiting for animals… ${state.GetAttribute('players') ?? 0}/${state.GetAttribute('minPlayers') ?? 2}`;
    } else if (phase === 'countdown') {
      msg = `${mode?.name ?? ''} in ${math.ceil(t)}`;
      obj = mode?.tagline ?? '';
    } else if (phase === 'live' && mode) {
      if (mode.objective === 'survival') {
        const zx = (state.GetAttribute('zoneX') as number | undefined) ?? 0;
        const zz = (state.GetAttribute('zoneZ') as number | undefined) ?? 0;
        const zr = (state.GetAttribute('zoneR') as number | undefined) ?? 1e6;
        obj = `${state.GetAttribute('alive') ?? 0} animals left`;
        if (root) {
          const d = new Vector2(root.Position.X - zx, root.Position.Z - zz).Magnitude - zr;
          if (d > 0) obj += `  ·  OUTSIDE THE TWISTER! ${math.floor(d)} studs to safety`;
        }
      } else if (mode.objective === 'hill') {
        const h = (state.GetAttribute('hillHolder') as number | undefined) ?? -1;
        obj =
          h >= 0
            ? `${TEAM_NAMES[h]} holds the haystack`
            : h === -2
              ? 'Haystack contested!'
              : 'The haystack is free. Take it!';
      } else if (mode.objective === 'flag') {
        const mine = state.GetAttribute(`egg${myTeam}`) as string | undefined;
        const theirs = state.GetAttribute(`egg${1 - myTeam}`) as string | undefined;
        obj = `Your egg: ${mine ?? '?'}  ·  Their egg: ${theirs ?? '?'}`;
      } else {
        const me = (player.GetAttribute('Score') as number | undefined) ?? 0;
        obj = teamMode ? `First to ${mode.scoreLimit}` : `You: ${me} / ${mode.scoreLimit}`;
      }
      if (!alive)
        msg = (player.GetAttribute('Place') as number | undefined)
          ? `You placed #${player.GetAttribute('Place')}`
          : 'Respawning…';
    }
    objective.Text = obj;
    big.Text = msg;
    const winner = state.GetAttribute('winner') as string | undefined;
    banner.Visible = phase === 'ended' && winner !== undefined && winner !== '';
    banner.Text = winner ?? '';

    // Markers.
    const hx = state.GetAttribute('hillX') as number | undefined;
    hillMark.Enabled = phase === 'live' && hx !== undefined;
    if (hx !== undefined) {
      anchor.Position = new Vector3(
        hx,
        (state.GetAttribute('hillY') as number | undefined) ?? 50,
        (state.GetAttribute('hillZ') as number) ?? 0,
      );
      const h = (state.GetAttribute('hillHolder') as number | undefined) ?? -1;
      (hillMark.FindFirstChild('Title') as TextLabel).TextColor3 =
        h >= 0 ? TEAM_COLORS[h] : Color3.fromRGB(255, 215, 90);
    }
    for (let i = 0; i < 2; i++) {
      const pos = state.GetAttribute(`egg${i}Pos`) as Vector3 | undefined;
      eggMarks[i].Enabled = phase === 'live' && pos !== undefined;
      if (pos) eggAnchors[i].Position = pos.add(new Vector3(0, 6, 0));
    }
    if (root) {
      for (const [m, a] of [
        [hillMark, anchor] as const,
        [eggMarks[0], eggAnchors[0]] as const,
        [eggMarks[1], eggAnchors[1]] as const,
      ])
        (m.FindFirstChild('Dist') as TextLabel).Text =
          `${math.floor(a.Position.sub(root.Position).Magnitude)} studs`;
    }

    // Bars and ammo.
    const hp = hum ? hum.Health / math.max(1, hum.MaxHealth) : 0;
    health.Size = new UDim2(math.clamp(hp, 0, 1), 0, 1, 0);
    health.BackgroundColor3 =
      hp > 0.35 ? Color3.fromRGB(120, 210, 90) : Color3.fromRGB(235, 80, 60);
    jet.Size = new UDim2(
      math.clamp(moveStatus.energy / math.max(1, moveStatus.maxEnergy), 0, 1),
      0,
      1,
      0,
    );
    speed.Text = moveStatus.free
      ? `${math.floor(moveStatus.speed)} studs/s${moveStatus.sliding ? '  sliding' : ''}`
      : '';
    const w = WEAPONS[weaponStatus.current];
    const slot = weaponStatus.slots.indexOf(w.id) + 1;
    const spinning = w.spinUp !== undefined && weaponStatus.spin < 1 && weaponStatus.spin > 0 ? '  spinning up…' : '';
    weaponName.Text = `${w.displayName}  [${slot}/${weaponStatus.slots.size()}]${spinning}`;
    ammo.Text = weaponStatus.reloading.get(w.id)
      ? 'Reloading…'
      : `${weaponStatus.ammo.get(w.id) ?? 0} / ${w.magazine}`;
    // Low ammo: the count turns warm and pulses, faster when nearly out, with a reload hint.
    const left = weaponStatus.ammo.get(w.id) ?? 0;
    const reloading = weaponStatus.reloading.get(w.id) === true;
    const low = !reloading && left <= math.max(1, math.floor(w.magazine / 4));
    if (low) {
      const rate = left === 0 ? 10 : 6;
      const beat = (math.sin(os.clock() * rate) + 1) / 2;
      ammoScale.Scale = 1 + beat * 0.08;
      ammo.TextColor3 = (left === 0 ? Color3.fromRGB(255, 80, 60) : Color3.fromRGB(255, 170, 60)).Lerp(INK, beat * 0.35);
    } else {
      ammoScale.Scale = 1;
      ammo.TextColor3 = INK;
    }
    ammoHint.Visible = low;
    feedback.step(dt, w.id, alive);
    // The hurt flash is drawn by screenfx.ts now (a vignette and yolk drips).
    hurt.BackgroundTransparency = 1;

    // Picker shows itself between lives and before the match; the mouse is free while it's open.
    // Between lives the kill cam keeps the screen; Tab still opens the picker.
    // In the barn start (capture the flag) the picker opens once as the countdown begins but can
    // be closed to walk about the barn; it closes itself when the doors open.
    const barnStart = state.GetAttribute('mode') === 'capture_the_flag';
    if (barnStart && phase !== lastPhase) {
      if (phase === 'countdown') pickerOpen = true;
      if (phase === 'live') pickerOpen = false;
    }
    lastPhase = phase;
    const forced = !barnStart && (phase === 'waiting' || phase === 'countdown');
    const showPicker = pickerOpen || forced;
    picker.Visible = showPicker && phase !== 'ended';
    if (closing > 0 && os.clock() >= closing) {
      closing = 0;
      pickerOpen = false;
      picker.Visible = forced;
    }
    stage.setOpen(picker.Visible);
    gui.Enabled = !picker.Visible && !cinemaStatus.titleCard;
    hint.Visible = (!alive && !picker.Visible && phase === 'live') || (barnStart && phase === 'countdown' && !picker.Visible);
    hint.Text =
      barnStart && phase === 'countdown'
        ? `Doors open in ${math.ceil(math.max(0, (state.GetAttribute('timeLeft') as number | undefined) ?? 0))}  ·  Tab for hero and loadout`
        : 'Press Tab to change hero';
    if (picker.Visible)
      layoutPicker(character?.GetAttribute('Animal') as AnimalId | undefined, myTeam, alive && phase === 'live');
    pickerWasOpen = picker.Visible;
    // Menus (the picker, settings) and free-look spectating need the mouse free.
    const freeMouse = picker.Visible || settingsStatus.open;
    UserInputService.MouseBehavior = freeMouse ? Enum.MouseBehavior.Default : Enum.MouseBehavior.LockCenter;
    UserInputService.MouseIconEnabled = freeMouse;
  });
}
