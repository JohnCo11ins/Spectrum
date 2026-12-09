import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { MODES, type ModeId } from 'shared/modes';
import { matchState, remote, TEAM_COLORS, TEAM_NAMES } from 'shared/net';
import { WEAPONS } from 'shared/weapons';
import { moveStatus } from './controller';
import { turntable } from './turntable';
import { weaponStatus } from './weapons';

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

  // Centre: crosshair, hitmarker, big messages.
  const cross = make(
    'Frame',
    {
      AnchorPoint: new Vector2(0.5, 0.5),
      Position: new UDim2(0.5, 0, 0.5, 0),
      Size: new UDim2(0, 6, 0, 6),
      BackgroundColor3: INK,
      BorderSizePixel: 0,
    },
    gui,
  );
  corner(cross, 3);
  make('UIStroke', { Color: SHADOW, Thickness: 1.5 }, cross);
  const hit = label(gui, {
    AnchorPoint: new Vector2(0.5, 0.5),
    Position: new UDim2(0.5, 30, 0.5, -26),
    Size: new UDim2(0, 60, 0, 26),
    TextColor3: Color3.fromRGB(255, 220, 80),
    Text: '',
  });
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

  // Animal picker.
  const picker = make(
    'Frame',
    {
      AnchorPoint: new Vector2(0.5, 1),
      Position: new UDim2(0.5, 0, 1, -110),
      Size: new UDim2(0, 640, 0, 290),
      BackgroundColor3: SHADOW,
      BackgroundTransparency: 0.25,
      Visible: false,
    },
    gui,
  );
  corner(picker, 16);
  label(picker, {
    Text: 'Pick your animal (Tab)',
    Size: new UDim2(1, 0, 0, 30),
    Position: new UDim2(0, 0, 0, 6),
  });
  const blurb: Record<AnimalId, string> = {
    Chicken: 'Quick, nimble, fragile',
    Pig: 'All-rounder',
    Cow: 'Tough, slow, hard to shove',
  };
  ANIMAL_IDS.forEach((id, i) => {
    const b = make(
      'TextButton',
      {
        Position: new UDim2(0, 16 + i * 208, 0, 44),
        Size: new UDim2(0, 192, 0, 232),
        BackgroundColor3: Color3.fromRGB(255, 240, 210),
        Font: FONT,
        Text: '',
        AutoButtonColor: true,
      },
      picker,
    );
    corner(b, 12);
    const stage = make(
      'Frame',
      { Size: new UDim2(1, 0, 0, 150), BackgroundTransparency: 1 },
      b,
    );
    turntable(stage, id);
    label(b, {
      Text: id,
      Position: new UDim2(0, 0, 0, 148),
      Size: new UDim2(1, 0, 0, 30),
      TextColor3: SHADOW,
      TextStrokeTransparency: 1,
    });
    label(b, {
      Text: `${blurb[id]}\n${ANIMALS[id].health} HP`,
      Size: new UDim2(1, -10, 0, 50),
      Position: new UDim2(0, 5, 0, 176),
      TextColor3: SHADOW,
      TextStrokeTransparency: 1,
    });
    b.Activated.Connect(() => {
      remote('ChooseAnimal').FireServer(id);
      pickerOpen = false;
    });
  });
  let pickerOpen = false;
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

  RunService.RenderStepped.Connect(() => {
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
    weaponName.Text = `${w.displayName}  [1/2]`;
    ammo.Text = weaponStatus.reloading.get(w.id)
      ? 'Reloading…'
      : `${weaponStatus.ammo.get(w.id) ?? 0} / ${w.magazine}`;
    hit.Text = weaponStatus.hitmarker > 0 ? `${weaponStatus.lastDamage}` : '';
    cross.BackgroundColor3 = weaponStatus.hitmarker > 0 ? Color3.fromRGB(255, 220, 80) : INK;
    hurt.BackgroundTransparency = 1 - weaponStatus.hurt * 0.5;

    // Picker shows itself between lives and before the match; the mouse is free while it's open.
    const showPicker = pickerOpen || !alive || phase === 'waiting' || phase === 'countdown';
    picker.Visible = showPicker && phase !== 'ended';
    UserInputService.MouseBehavior = picker.Visible
      ? Enum.MouseBehavior.Default
      : Enum.MouseBehavior.LockCenter;
    UserInputService.MouseIconEnabled = picker.Visible;
  });
}
