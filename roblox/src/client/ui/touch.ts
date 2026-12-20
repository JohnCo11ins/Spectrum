import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { TOUCH_AWAY, TOUCH_SEE_RANGE, TOUCH_SIZE_RANGE, touchShown, type BindAction, type TouchButton, type TouchPlace } from 'shared/settings';
import { WEAPONS } from 'shared/weapons';
import { matchState } from 'shared/net';
import { setHeld } from '../binds';
import { assistTarget } from '../camera';
import { changeSettings, onSettings, playerSettings, touchEditor } from '../settings';
import { setTrigger, weaponStatus } from '../weapons';
import { moveStatus } from '../controller';
import { abilityState } from '../abilities';
import { C, button, corner, isPhone, make, popIn, screen, setSelected, stroke, title, LAYER } from './style';
import { confirm } from './kit';
import { drawIcon, type DrawnIcon } from './draw';
import { lobbyStatus } from './lobby';
import { cinemaStatus } from '../showstatus';
import { scopeStatus, touchAim, touchLook, touchSpots } from '../scopeState';
import { scoresPage, wheelStatus } from './menus';
import { openWheel } from './wheel';

/**
 * Touch controls for phones and tablets (plan 9.22), in the game's style and placed for thumbs:
 * a big fire button on the right with jet above it and slide beside it, reload and weapon swap
 * close by, and first/third person and hero up top. Roblox's move stick stays on the left; its
 * jump button is hidden because the jet button does that job.
 *
 * Launch phase 3: players can move and resize every button (item 99: Settings → Controls →
 * MOVE TOUCH BUTTONS), and auto-fire can shoot by itself while the crosshair is on an enemy
 * (item 100).
 *
 * AAA audit phase 12: a thumb on FIRE also turns the view; a second FIRE can go on the left; every
 * button can be made see-through, put away or brought out; and the rarely used ones wait in a
 * drawer by the top bar.
 */
const player = Players.LocalPlayer;
const match = matchState();
/** A Last Chopper Out round: the only place the FLARE button means anything. */
const onHill = () => match.GetAttribute('mode') === 'zombie_survival';

interface Spec {
  id: TouchButton;
  label: string;
  size: number;
  color: Color3;
  /** Where the game puts it: from the bottom-right corner (or top-right for the top row), in design pixels. */
  at: UDim2;
  action?: BindAction;
  /** What a tap does, for buttons that aren't a game action; run as the finger lifts. */
  tap?: () => void;
}

// The old layout's 330-pixel pad sat 10 in from the bottom-right corner.
const pad = (x: number, y: number) => new UDim2(1, -340 + x, 1, -340 + y);
const SPECS: Spec[] = [
  // Hay and wood, not the red and orange kept for danger and warnings (UI audit E17).
  { id: 'fire', label: 'FIRE', size: 120, color: C.hay, at: pad(250, 250) },
  { id: 'jet', label: 'JET', size: 84, color: C.secondary, at: pad(250, 130), action: 'jet' },
  { id: 'slide', label: 'SLIDE', size: 84, color: C.secondary, at: pad(130, 270), action: 'slide' },
  { id: 'reload', label: 'RELOAD', size: 60, color: C.wood, at: pad(150, 170), action: 'reload' },
  { id: 'cycle', label: 'SWAP', size: 60, color: C.wood, at: pad(60, 230), action: 'cycle' },
  // Aim and scope (John, Dec 2026: on a phone the railgun could never scope): a tap turns it on
  // and off. Up and left of FIRE, clear of every other button; only shown for weapons that aim.
  { id: 'aim', label: 'AIM', size: 74, color: C.wood, at: pad(70, 95) },
  // A quick hit up close (AAA audit 2.16), above RELOAD and clear of JET.
  { id: 'melee', label: 'BONK', size: 60, color: C.wood, at: pad(158, 72), action: 'melee' },
  // The hero's ability, beside AIM and SWAP; the icon is the hero's own.
  { id: 'ability', label: 'ABILITY', size: 64, color: C.secondary, at: pad(30, 164), action: 'ability' },
  // A mark for the team, left of AIM: above JET is the weapon card.
  { id: 'ping', label: 'PING', size: 54, color: C.wood, at: pad(-6, 104), action: 'ping' },
  // Last Chopper Out's flares (zombie plan 4.06), above PING; only shown on Chopper Hill.
  { id: 'flare', label: 'FLARE', size: 54, color: C.barn, at: pad(-6, 40), action: 'flare' },
  // A second trigger for the left thumb, above the move stick (AAA audit 12.3); put away until asked for.
  { id: 'fire2', label: 'FIRE', size: 92, color: C.hay, at: new UDim2(0, 92, 0.37, 0) },
  // Rarely used: in the drawer by the top bar until the player gives them a place (12.9).
  { id: 'view', label: 'VIEW', size: 54, color: C.wood, at: new UDim2(0, 104, 0, 88), action: 'view' },
  { id: 'hero', label: 'HERO', size: 54, color: C.wood, at: new UDim2(0, 166, 0, 88), action: 'hero' },
  { id: 'chat', label: 'CHAT', size: 54, color: C.wood, at: new UDim2(0, 228, 0, 88), tap: () => openWheel('QUICK CHAT', false) },
  { id: 'emote', label: 'EMOTE', size: 54, color: C.wood, at: new UDim2(0, 290, 0, 88), tap: () => openWheel('EMOTES', false) },
  { id: 'scores', label: 'SCORES', size: 54, color: C.wood, at: new UDim2(0, 352, 0, 88), tap: () => scoresPage.toggle?.() },
  // Evens the view out after tilting (12.10); only offered while tilt is on.
  { id: 'level', label: 'LEVEL', size: 54, color: C.wood, at: new UDim2(0, 414, 0, 88), tap: () => (touchLook.levelAt = os.clock()) },
];

const ICONS: Record<TouchButton, DrawnIcon> = {
  fire: 'crosshair', fire2: 'crosshair', jet: 'jet', slide: 'slide', reload: 'reload', cycle: 'swap', view: 'eye', hero: 'hero', aim: 'scope', melee: 'star', ability: 'star',
  ping: 'down', chat: 'book', emote: 'favourite', scores: 'steps', level: 'level', flare: 'star',
};

/** Draw a button and all that's on it `see` solid, 0 to 1, from how it was first drawn (12.5). */
const FADES = ['BackgroundTransparency', 'TextTransparency', 'TextStrokeTransparency', 'ImageTransparency', 'Transparency'] as const;
function fade(b: GuiObject, see: number): void {
  for (const x of [b as Instance, ...b.GetDescendants()]) {
    const props = x.IsA('UIStroke') ? ['Transparency'] : !x.IsA('GuiObject') ? [] : FADES.filter((p) => p === 'BackgroundTransparency' || (p.sub(1, 4) === 'Text' && (x.IsA('TextLabel') || x.IsA('TextButton'))) || (p === 'ImageTransparency' && (x.IsA('ImageLabel') || x.IsA('ImageButton'))));
    for (const p of props) {
      const any = x as unknown as Record<string, number>;
      // Kept on the instance: a weak table forgets it and fades it twice over.
      const base = (x.GetAttribute(`Drawn${p}`) as number | undefined) ?? any[p];
      x.SetAttribute(`Drawn${p}`, base);
      any[p] = 1 - (1 - base) * see;
    }
  }
}

function roundButton(parent: Instance, spec: Spec): ImageButton {
  const b = make('ImageButton', { Name: spec.id, AnchorPoint: new Vector2(0.5, 0.5), Position: spec.at, Size: UDim2.fromOffset(spec.size, spec.size), BackgroundColor3: spec.color, BackgroundTransparency: 0.15, AutoButtonColor: false, Image: '' }, parent);
  // Game controls (fire, jet, slide): no menu click under every press.
  b.SetAttribute('Quiet', true);
  corner(b, spec.size);
  stroke(b, C.cream, 3, 0.2);
  // A drawn icon over a small word (UI audit E16): icons read faster under a thumb.
  const ink = spec.color === C.hay ? C.dark : C.light;
  const icon = drawIcon(b, ICONS[spec.id], math.floor(spec.size * 0.46), ink, spec.color);
  icon.Position = UDim2.fromScale(0.5, 0.42);
  title(b, { Text: spec.label, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.78), Size: UDim2.fromScale(0.74, 0.17), TextColor3: ink, TextStrokeTransparency: spec.color === C.hay ? 1 : 0.5 });
  return b;
}

/** Status other scripts read: the layout editor is open (game input off), and the fire button is held. */
export const touchStatus = { editing: false, fireHeld: false };


export function startTouch(): void {
  // Studio play-tests: the Workspace attribute DevTouchJet holds the JET button the way a thumb does.
  if (RunService.IsStudio())
    Workspace.GetAttributeChangedSignal('DevTouchJet').Connect(() => setHeld('jet', Workspace.GetAttribute('DevTouchJet') === true));
  if (!UserInputService.TouchEnabled && !isPhone()) return;
  // Drawn at no less than 0.8 scale however small the phone, so the smallest button (54) is
  // still about 44 points across (launch phase 3, item 101).
  const canvas = screen('TouchControls', LAYER.touch, false, 0.8);
  const buttons = new Map<TouchButton, ImageButton>();
  // Layout while editing, before it's saved.
  let draft: Partial<Record<TouchButton, TouchPlace>> = {};
  let selected: TouchButton | undefined;

  // Small phones: the buttons a size smaller by default, so they cover less of the fight (UX audit C14).
  const compact = () => {
    const cam = Workspace.CurrentCamera;
    return cam !== undefined && cam.ViewportSize.Y < 400 ? 0.85 : 1;
  };
  const seeOf = (id: TouchButton) => (touchStatus.editing ? draft[id] : playerSettings().touch[id])?.see ?? 1;
  const place = (spec: Spec, at?: TouchPlace) => {
    const b = buttons.get(spec.id)!;
    b.Position = at ? UDim2.fromScale(at.x, at.y) : spec.at;
    const size = spec.size * (at?.size ?? compact());
    b.Size = UDim2.fromOffset(size, size);
    const on = touchShown(spec.id, at);
    b.Visible = on || touchStatus.editing;
    // Put away: a ghost of itself while editing, so it can be brought back.
    fade(b, on ? at?.see ?? 1 : 0.3);
  };
  const layout = (touch: Partial<Record<TouchButton, TouchPlace>>) => {
    for (const spec of SPECS) place(spec, touch[spec.id]);
  };
  let pick = (_id: TouchButton) => {};

  // Both FIRE buttons pull the one trigger: it lets go when the last thumb does.
  let thumbs = 0;
  const trigger = (down: boolean) => {
    thumbs = math.max(0, thumbs + (down ? 1 : -1));
    if (!down && thumbs > 0) return;
    touchStatus.fireHeld = down;
    touchLook.firing = down;
    setTrigger(down);
  };
  /** Runs `fn` when this finger lifts. */
  const lifted = (input: InputObject, fn: () => void) => {
    const done = input.GetPropertyChangedSignal('UserInputState').Connect(() => {
      if (input.UserInputState !== Enum.UserInputState.End && input.UserInputState !== Enum.UserInputState.Cancel) return;
      done.Disconnect();
      fn();
    });
  };
  const press = (spec: Spec, b: ImageButton, input: InputObject, after?: () => void) => {
    const firing = spec.id === 'fire' || spec.id === 'fire2';
    const rest = b.BackgroundTransparency;
    b.BackgroundTransparency = 0;
    let drag: RBXScriptConnection | undefined;
    if (firing) {
      trigger(true);
      // The thumb on FIRE turns the view as it moves (AAA audit 12.1).
      let last = input.Position;
      drag = input.GetPropertyChangedSignal('Position').Connect(() => {
        touchLook.x += input.Position.X - last.X;
        touchLook.y += input.Position.Y - last.Y;
        last = input.Position;
      });
    } else if (spec.id === 'aim') touchAim.taps++;
    else if (spec.action) setHeld(spec.action, true);
    lifted(input, () => {
      drag?.Disconnect();
      b.BackgroundTransparency = rest;
      if (firing) trigger(false);
      else if (spec.action) setHeld(spec.action, false);
      else if (input.UserInputState === Enum.UserInputState.End) spec.tap?.();
      after?.();
    });
  };

  /** Where a button is now, as the layout keeps it: from the draft, or from where the game put it. */
  const here = (id: TouchButton): TouchPlace => {
    const cur = draft[id];
    if (cur) return { ...cur };
    const b = buttons.get(id)!;
    const abs = canvas.AbsoluteSize;
    const centre = b.AbsolutePosition.add(b.AbsoluteSize.div(2)).sub(canvas.AbsolutePosition);
    return { x: centre.X / math.max(1, abs.X), y: centre.Y / math.max(1, abs.Y), size: compact(), off: TOUCH_AWAY.includes(id) ? true : undefined };
  };

  for (const spec of SPECS) {
    const b = roundButton(canvas, spec);
    buttons.set(spec.id, b);
    touchSpots.set(spec.id, b);
    b.InputBegan.Connect((input) => {
      if (input.UserInputType !== Enum.UserInputType.Touch) return;
      if (!touchStatus.editing) return press(spec, b, input);
      // Drag it: the centre follows the finger.
      pick(spec.id);
      const move = input.GetPropertyChangedSignal('Position').Connect(() => {
        const abs = canvas.AbsoluteSize;
        if (abs.X < 1 || abs.Y < 1) return;
        const rel = new Vector2(input.Position.X, input.Position.Y).sub(canvas.AbsolutePosition);
        // Snap to the grid's half cells.
        const snap = (v: number, cells: number) => math.floor(v * cells * 2 + 0.5) / (cells * 2);
        // Moving a button that was put away brings it out.
        const at: TouchPlace = { ...here(spec.id), x: math.clamp(snap(rel.X / abs.X, 32), 0.03, 0.97), y: math.clamp(snap(rel.Y / abs.Y, 18), 0.05, 0.95), off: undefined };
        draft[spec.id] = at;
        place(spec, at);
      });
      lifted(input, () => move.Disconnect());
    });
  }
  onSettings((s) => {
    if (!touchStatus.editing) layout(s.touch);
  });

  // Thumb-level feedback (UI audit E20): a fuel bar under JET that turns red when it overheats,
  // and a bar under RELOAD that fills while reloading.
  const under = (b: ImageButton, color: Color3) => {
    const track = make('Frame', { Name: 'Meter', BackgroundColor3: C.dark, BackgroundTransparency: 0.25, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 1, 6), Size: new UDim2(0.8, 0, 0, 7) }, b);
    corner(track, 4);
    const fill = make('Frame', { BackgroundColor3: color, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1) }, track);
    corner(fill, 4);
    return [track, fill] as const;
  };
  const [, fuelFill] = under(buttons.get('jet')!, C.hay);
  const [reloadTrack, reloadFill] = under(buttons.get('reload')!, C.hay);
  let reloadFrom = 0;
  // The ability button: the hero's own picture, and a count while it comes back.
  const abilityBtn = buttons.get('ability')!;
  const wait = title(abilityBtn, { Name: 'Wait', AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.44), Size: UDim2.fromScale(0.8, 0.5), ZIndex: abilityBtn.ZIndex + 3, Visible: false });
  const [, abilityFill] = under(abilityBtn, C.hay);
  let abilityIcon: string | undefined;
  RunService.RenderStepped.Connect(() => {
    const k = math.clamp(moveStatus.energy / math.max(moveStatus.maxEnergy, 0.001), 0, 1);
    fuelFill.Size = UDim2.fromScale(k, 1);
    fuelFill.BackgroundColor3 = moveStatus.overheated ? C.bad : k < 0.35 ? C.warn : C.hay;
    const ab = abilityState();
    if (ab.def.id !== abilityIcon) {
      abilityIcon = ab.def.id;
      abilityBtn.FindFirstChild('Icon')?.Destroy();
      drawIcon(abilityBtn, ab.def.id, 30, C.light, C.secondary).Position = UDim2.fromScale(0.5, 0.42);
      const see = seeOf('ability');
      if (see < 1) fade(abilityBtn.FindFirstChild('Icon') as Frame, see);
    }
    const ready = ab.share >= 1;
    abilityFill.Size = UDim2.fromScale(ab.share, 1);
    wait.Visible = !ready;
    if (!ready) wait.Text = `${math.ceil(ab.left)}`;
    (abilityBtn.FindFirstChild('Icon') as Frame).Visible = ready;
    abilityBtn.BackgroundColor3 = ab.active ? C.hayDark : ready ? C.secondary : C.dark;
    // FLARE only on Chopper Hill (zombie plan 4.06).
    if (!touchStatus.editing) buttons.get('flare')!.Visible = onHill() && touchShown('flare', playerSettings().touch.flare);
    const reloading = weaponStatus.reloading.get(weaponStatus.current) === true;
    if (reloading && reloadFrom === 0) reloadFrom = os.clock();
    if (!reloading) reloadFrom = 0;
    reloadTrack.Visible = reloading;
    // Every weapon aims (AAA audit 12.8): SCOPE on the railgun, and lit while it's on.
    const aimBtn = buttons.get('aim')!;
    const aimLabel = aimBtn.FindFirstChildOfClass('TextLabel');
    if (aimLabel) aimLabel.Text = weaponStatus.current === 'PeaRailgun' ? 'SCOPE' : 'AIM';
    aimBtn.BackgroundColor3 = scopeStatus.wanted || scopeStatus.lens > 0.5 ? C.hay : C.wood;
    const time = WEAPONS[weaponStatus.current].reloadSeconds;
    if (reloading) reloadFill.Size = UDim2.fromScale(math.clamp((os.clock() - reloadFrom) / time, 0, 1), 1);
  });


  // ---- the drawer (AAA audit 12.9) ------------------------------------------------------
  // One small button by the top bar; it opens a row of whatever isn't on the screen.
  const more = make('ImageButton', { Name: 'More', AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0, 34, 0, 88), Size: UDim2.fromOffset(48, 48), BackgroundColor3: C.wood, BackgroundTransparency: 0.15, AutoButtonColor: false, Image: '', ZIndex: 5 }, canvas);
  corner(more, 24);
  stroke(more, C.cream, 2, 0.3);
  drawIcon(more, 'more', 26, C.light, C.wood);
  const drawer = make('Frame', { Name: 'Drawer', BackgroundColor3: C.pill, BackgroundTransparency: 0.2, BorderSizePixel: 0, AnchorPoint: new Vector2(0, 0.5), Position: new UDim2(0, 66, 0, 88), Visible: false, ZIndex: 6 }, canvas);
  corner(drawer, 35);
  const shutDrawer = () => (drawer.Visible = false);
  more.Activated.Connect(() => {
    if (drawer.Visible) return shutDrawer();
    drawer.ClearAllChildren();
    corner(drawer, 35);
    const s = playerSettings();
    const list = SPECS.filter((x) => !touchShown(x.id, s.touch[x.id]) && x.id !== 'fire2' && (x.id !== 'level' || s.gyroAim) && (x.id !== 'flare' || onHill()));
    list.forEach((spec, i) => {
      const b = roundButton(drawer, { ...spec, size: 54, at: new UDim2(0, 36 + i * 62, 0.5, 0) });
      b.InputBegan.Connect((input) => {
        if (input.UserInputType === Enum.UserInputType.Touch) press(spec, b, input, shutDrawer);
      });
      // A mouse on a screen that takes both.
      b.MouseButton1Click.Connect(() => {
        if (UserInputService.GetLastInputType() === Enum.UserInputType.Touch) return;
        shutDrawer();
        if (spec.action) {
          setHeld(spec.action, true);
          setHeld(spec.action, false);
        } else spec.tap?.();
      });
    });
    drawer.Size = UDim2.fromOffset(10 + list.size() * 62, 70);
    drawer.Visible = list.size() > 0;
    popIn(drawer);
  });

  // ---- the layout editor ---------------------------------------------------------------
  const bar = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 130), Size: UDim2.fromOffset(690, 104), Visible: false, ZIndex: 8 }, canvas);
  make('UIGridLayout', { CellSize: UDim2.fromOffset(130, 48), CellPadding: UDim2.fromOffset(8, 8), HorizontalAlignment: Enum.HorizontalAlignment.Center, SortOrder: Enum.SortOrder.LayoutOrder }, bar);
  let tools = 0;
  const tool = (text: string, color: Color3, fn: () => void) => {
    const b = button(bar, { Text: text, LayoutOrder: tools++, ZIndex: 8 }, color);
    b.Activated.Connect(fn);
    return b;
  };
  // Changes go to the picked button, or to them all (12.5).
  let everyone = false;
  const change = (fn: (at: TouchPlace) => TouchPlace) => {
    const ids = everyone ? SPECS.map((s) => s.id) : selected ? [selected] : [];
    for (const id of ids) {
      draft[id] = fn(here(id));
      place(SPECS.find((s) => s.id === id)!, draft[id]);
    }
    showPick();
  };
  const resize = (k: number) => change((at) => ({ ...at, size: math.clamp(at.size * k, TOUCH_SIZE_RANGE[0], TOUCH_SIZE_RANGE[1]) }));
  const solid = (by: number) =>
    change((at) => {
      const see = math.clamp(math.floor(((at.see ?? 1) + by) * 10 + 0.5) / 10, TOUCH_SEE_RANGE[0], TOUCH_SEE_RANGE[1]);
      return { ...at, see: see < 1 ? see : undefined };
    });
  tool('BIGGER', C.cream, () => resize(1.15));
  tool('SMALLER', C.cream, () => resize(1 / 1.15));
  tool('SOLIDER', C.cream, () => solid(0.2));
  tool('FAINTER', C.cream, () => solid(-0.2));
  const hideTool = tool('HIDE', C.cream, () => {
    if (!selected || everyone) return;
    // Shooting can't be put away altogether.
    if (selected === 'fire') return;
    const off = touchShown(selected, draft[selected]);
    change((at) => ({ ...at, off: off ? true : undefined }));
  });
  // A second FIRE on the left, so one thumb flies, one aims, and either shoots (12.3).
  const leftTool = tool('LEFT FIRE', C.cream, () => {
    const on = !touchShown('fire2', draft.fire2);
    draft.fire2 = { ...here('fire2'), off: on ? undefined : true };
    place(SPECS.find((s) => s.id === 'fire2')!, draft.fire2);
    pick('fire2');
  });
  const allTool = tool('EVERY ONE', C.cream, () => {
    everyone = !everyone;
    showPick();
  });
  // Every button smaller (UX audit C14).
  tool('COMPACT', C.cream, () => {
    for (const spec of SPECS) {
      draft[spec.id] = { ...here(spec.id), size: TOUCH_SIZE_RANGE[0] + 0.15 };
      place(spec, draft[spec.id]);
    }
  });
  // Can't be undone, so ask first (UI audit B9).
  tool('RESET', C.cream, () =>
    confirm('PUT EVERY BUTTON BACK?', 'Every touch button returns to where the game put it, as it first was.', 'RESET', () => {
      draft = {};
      layout(draft);
      showPick();
    }),
  );
  tool('DONE', C.hay, () => {
    touchStatus.editing = false;
    lobbyStatus.arranging = false;
    bar.Visible = false;
    for (const [, b] of buttons) (b.FindFirstChildOfClass('UIStroke') as UIStroke).Color = C.cream;
    changeSettings({ touch: draft });
  });
  const help = title(canvas, { Text: '', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 242), Size: UDim2.fromOffset(700, 26), Visible: false, ZIndex: 8 });
  const showPick = () => {
    for (const [id, b] of buttons) (b.FindFirstChildOfClass('UIStroke') as UIStroke).Color = everyone || id === selected ? C.hay : C.cream;
    setSelected(allTool, everyone);
    setSelected(leftTool, touchShown('fire2', draft.fire2));
    const on = selected !== undefined && touchShown(selected, draft[selected]);
    hideTool.Text = selected === undefined || on ? 'HIDE' : 'SHOW';
    const name = selected !== undefined ? SPECS.find((s) => s.id === selected)!.label : '';
    help.Text = everyone ? 'Every button changes together.' : selected === undefined ? 'Drag a button to move it, or tap one to change it.' : `${name}: ${math.floor((draft[selected]?.see ?? 1) * 100 + 0.5)}% solid${on ? '' : ', hidden'}`;
  };
  pick = (id) => {
    selected = id;
    showPick();
  };
  // While editing: a faint grid that buttons snap to, and the safe area's edge, so nothing goes
  // under the notch or off the screen (UI audit E21).
  const grid = make('Frame', { Name: 'Grid', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), Visible: false, ZIndex: 0 }, canvas);
  const edge = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, grid);
  make('UIStroke', { Color: C.hay, Thickness: 2, Transparency: 0.2 }, edge);
  for (let i = 1; i < 32; i++)
    make('Frame', { BackgroundColor3: C.light, BackgroundTransparency: 0.88, BorderSizePixel: 0, Position: new UDim2(i / 32, 0, 0, 0), Size: new UDim2(0, 1, 1, 0) }, grid);
  for (let i = 1; i < 18; i++)
    make('Frame', { BackgroundColor3: C.light, BackgroundTransparency: 0.88, BorderSizePixel: 0, Position: new UDim2(0, 0, i / 18, 0), Size: new UDim2(1, 0, 0, 1) }, grid);
  bar.GetPropertyChangedSignal('Visible').Connect(() => {
    help.Visible = bar.Visible;
    more.Visible = !bar.Visible;
    grid.Visible = bar.Visible;
  });

  touchEditor.open = () => {
    touchStatus.editing = true;
    lobbyStatus.arranging = true;
    draft = { ...playerSettings().touch };
    selected = undefined;
    everyone = false;
    bar.Visible = true;
    shutDrawer();
    layout(draft);
    showPick();
    setTrigger(false);
  };

  // Auto-fire: hold the trigger while the crosshair is on an enemy the weapon can reach.
  let autoOn = false;
  RunService.RenderStepped.Connect(() => {
    const cam = Workspace.CurrentCamera;
    const character = player.Character;
    const hum = character?.FindFirstChildOfClass('Humanoid');
    let want = false;
    if (playerSettings().autoFire && !touchStatus.editing && cam && character && hum && hum.Health > 0) {
      const def = WEAPONS[weaponStatus.current];
      want = assistTarget(cam.CFrame, math.rad(2.5), def.range ?? 250, [character, cam]) !== undefined;
    }
    if (want !== autoOn) {
      autoOn = want;
      // The fire button wins: letting go of auto-fire doesn't stop a held trigger.
      if (!touchStatus.fireHeld) setTrigger(want, false);
    }
  });

  // Game controls are put away in the lobby menu, where they sat over its panels (unless the
  // layout is being edited from Settings).
  const touchGui = canvas.Parent as ScreenGui;
  RunService.Heartbeat.Connect(() => (touchGui.Enabled = touchStatus.editing || (!lobbyStatus.open && !cinemaStatus.titleCard && !cinemaStatus.podium && !cinemaStatus.nextFarm)));

  // ---- the move stick (AAA audit 12.4) --------------------------------------------------
  // Roblox's own, floating to wherever the thumb lands or fixed in its corner (only the server may
  // choose: server/game/settingsStore.ts); its jump button stays
  // hidden, because the jet button takes off from the ground too.
  task.spawn(() => {
    const roblox = player.WaitForChild('PlayerGui').WaitForChild('TouchGui', 30);
    const hide = (x: Instance) => {
      if (x.Name !== 'JumpButton' || !x.IsA('GuiObject')) return;
      x.Visible = false;
      x.GetPropertyChangedSignal('Visible').Connect(() => x.Visible && (x.Visible = false));
    };
    for (const x of roblox?.GetDescendants() ?? []) hide(x);
    roblox?.DescendantAdded.Connect(hide);
  });
  // A faint ring where a floating stick's thumb came down, so the middle is easy to find again.
  const ring = make('Frame', { Name: 'ThumbRing', BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Size: UDim2.fromOffset(130, 130), Visible: false, ZIndex: 0 }, canvas);
  corner(ring, 65);
  stroke(ring, C.cream, 3, 0.55);
  let thumb: InputObject | undefined;
  UserInputService.TouchStarted.Connect((input) => {
    if (thumb || playerSettings().moveStick !== 'floating' || touchStatus.editing || wheelStatus.open || !touchGui.Enabled) return;
    const rel = new Vector2(input.Position.X, input.Position.Y).sub(canvas.AbsolutePosition);
    const abs = canvas.AbsoluteSize;
    // Roblox's stick listens to the left two fifths, the lower two thirds.
    if (rel.X > abs.X * 0.4 || rel.Y < abs.Y / 3) return;
    for (const [, b] of buttons) {
      const p = rel.add(canvas.AbsolutePosition).sub(b.AbsolutePosition);
      if (b.Visible && p.X >= 0 && p.Y >= 0 && p.X <= b.AbsoluteSize.X && p.Y <= b.AbsoluteSize.Y) return;
    }
    thumb = input;
    ring.Position = UDim2.fromScale(rel.X / abs.X, rel.Y / abs.Y);
    ring.Visible = true;
  });
  UserInputService.TouchEnded.Connect((input) => {
    if (input !== thumb) return;
    thumb = undefined;
    ring.Visible = false;
  });
}
