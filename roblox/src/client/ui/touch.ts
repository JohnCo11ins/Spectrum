import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { TOUCH_AWAY, TOUCH_SEE_RANGE, TOUCH_SIZE_RANGE, touchShown, type BindAction, type TouchButton, type TouchPlace } from 'shared/settings';
import { DRAWER, MORE_HOME, TOUCH_HOMES, TOUCH_SAYS, drawerSize, homeSize, type TouchHome } from 'shared/touchLayout';
import { WEAPONS } from 'shared/weapons';
import { matchState } from 'shared/net';
import { setHeld } from '../binds';
import { aimZoom } from '../aimarc';
import { assistTarget } from '../camera';
import { changeSettings, onSettings, playerSettings, touchEditor } from '../settings';
import { healSlot, hostile, setTrigger, weaponStatus } from '../weapons';
import { fighters } from 'shared/roster';
import { moveStatus } from '../controller';
import { onFootNow } from '../foot';
import { abilityState } from '../abilities';
import { C, body, button, corner, isPhone, make, popIn, screen, setSelected, stroke, title, LAYER } from './style';
import { confirm } from './kit';
import { drawIcon, type DrawnIcon } from './draw';
import { lobbyStatus } from './lobby';
import { cinemaStatus } from '../showstatus';
import { scopeStatus, touchAim, touchLook, touchSpots } from '../scopeState';
import { scoresPage, wheelStatus } from './menus';
import { openWheel } from './wheel';

/**
 * Touch controls for phones and tablets (plan 9.22), in the game's style and placed for thumbs. Only
 * four buttons are on the screen (John, Dec 2026): a big FIRE on the right, JET above it, the hero's
 * ability to its left and AIM between them. The rest wait in a drawer behind MORE at the left edge,
 * each with a line saying what it does; Settings can take MORE away too. Roblox's move stick stays on
 * the left; its jump button is hidden because the jet button does that job.
 *
 * Players can move, resize, fade, hide or bring out every button (Settings → Controls → MOVE TOUCH
 * BUTTONS, or the foot of the drawer). A thumb on FIRE also turns the view, and auto-fire can shoot
 * by itself while the crosshair is on an enemy.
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
  at: UDim2;
  action?: BindAction;
  /** What a tap does, for buttons that aren't a game action; run as the finger lifts. */
  tap?: () => void;
}

const homeAt = (h: TouchHome) => new UDim2(h.sx, h.x, h.sy, h.y);
/** A button where the game puts it (shared/touchLayout.ts). */
const spec = (id: TouchButton, label: string, color: Color3, does: { action?: BindAction; tap?: () => void } = {}): Spec => ({
  id, label, color, size: TOUCH_HOMES[id].size, at: homeAt(TOUCH_HOMES[id]), ...does,
});
const SPECS: Spec[] = [
  // Hay and wood, not the red and orange kept for danger and warnings (UI audit E17).
  spec('fire', 'FIRE', C.hay),
  spec('jet', 'JET', C.secondary, { action: 'jet' }),
  // The icon is the hero's own.
  spec('ability', 'ABILITY', C.secondary, { action: 'ability' }),
  // A tap turns aiming, or the railgun's scope, on and off (John, Dec 2026).
  spec('aim', 'AIM', C.wood),
  // The rest start in the drawer, in this order.
  spec('cycle', 'SWAP', C.wood, { action: 'cycle' }),
  spec('reload', 'RELOAD', C.wood, { action: 'reload' }),
  spec('slide', 'SLIDE', C.secondary, { action: 'slide' }),
  spec('melee', 'BONK', C.wood, { action: 'melee' }),
  spec('ping', 'PING', C.wood, { action: 'ping' }),
  spec('chat', 'CHAT', C.wood, { tap: () => openWheel('QUICK CHAT', false) }),
  spec('hero', 'HERO', C.wood, { action: 'hero' }),
  spec('view', 'VIEW', C.wood, { action: 'view' }),
  spec('scores', 'SCORES', C.wood, { tap: () => scoresPage.toggle?.() }),
  spec('emote', 'EMOTE', C.wood, { tap: () => openWheel('EMOTES', false) }),
  // Last Chopper Out's flares (zombie plan 4.06): only offered on Chopper Hill.
  spec('flare', 'FLARE', C.barn, { action: 'flare' }),
  // Evens the view out after tilting (12.10); only offered while tilt is on.
  spec('level', 'LEVEL', C.wood, { tap: () => (touchLook.levelAt = os.clock()) }),
  // A second trigger for the left thumb, above the move stick (AAA audit 12.3); put away until asked for.
  spec('fire2', 'FIRE', C.hay),
];
/** Drawn quieter than FIRE: a thinner, fainter rim. */
const SECOND: readonly TouchButton[] = ['jet', 'ability'];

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
  const second = SECOND.includes(spec.id);
  stroke(b, C.cream, second ? 2 : 3, second ? 0.5 : 0.2);
  // A drawn icon over a small word (UI audit E16): icons read faster under a thumb.
  const ink = spec.color === C.hay ? C.dark : C.light;
  // The small buttons need a taller word to be read at all.
  const small = spec.size <= 60;
  const icon = drawIcon(b, ICONS[spec.id], math.floor(spec.size * (small ? 0.4 : 0.46)), ink, spec.color);
  icon.Position = UDim2.fromScale(0.5, small ? 0.34 : 0.42);
  title(b, { Text: spec.label, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, small ? 0.73 : 0.78), Size: small ? UDim2.fromScale(0.86, 0.29) : UDim2.fromScale(0.74, 0.17), TextColor3: ink, TextStrokeTransparency: spec.color === C.hay ? 1 : 0.5 });
  return b;
}

/** Is the middle of the screen on an enemy's hit box within `range`? (auto-fire) */
function onEnemyBox(cam: Camera, range: number): boolean {
  const boxes: Instance[] = [];
  for (const f of fighters()) {
    if (!hostile(f.UserId)) continue;
    const b = f.Character?.FindFirstChild('Hitbox');
    if (b) boxes.push(b);
  }
  if (boxes.size() === 0) return false;
  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Include;
  params.FilterDescendantsInstances = boxes;
  const hit = Workspace.Raycast(cam.CFrame.Position, cam.CFrame.LookVector.mul(range + 20), params);
  if (!hit) return false;
  // Not through a wall.
  const block = new RaycastParams();
  block.FilterType = Enum.RaycastFilterType.Exclude;
  const me = Players.LocalPlayer.Character;
  block.FilterDescendantsInstances = me ? [me, cam, hit.Instance.Parent!] : [cam, hit.Instance.Parent!];
  const wall = Workspace.Raycast(cam.CFrame.Position, hit.Position.sub(cam.CFrame.Position), block);
  return wall === undefined;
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
    const size = at ? spec.size * at.size : homeSize(spec.size, compact());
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

  // MORE and its drawer: filled in further down, once there are buttons to put in it.
  const more = make('ImageButton', { Name: 'More', AnchorPoint: new Vector2(0.5, 0.5), Position: homeAt(MORE_HOME), Size: UDim2.fromOffset(MORE_HOME.size, MORE_HOME.size), BackgroundColor3: C.secondary, BackgroundTransparency: 0.3, AutoButtonColor: false, Image: '', ZIndex: 5 }, canvas);
  corner(more, 16);
  stroke(more, C.cream, 2, 0.5);
  drawIcon(more, 'more', 26, C.light, C.secondary).Position = UDim2.fromScale(0.5, 0.38);
  title(more, { Text: 'MORE', AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.76), Size: UDim2.fromScale(0.9, 0.31), TextStrokeTransparency: 0.5 });
  touchSpots.set('more', more);
  // On a layer of its own, over the mode's panels (Last Chopper Out's sits beside the map).
  const drawerCanvas = screen('TouchDrawer', LAYER.picker, false, 0.8);
  const drawer = make('Frame', { Name: 'Drawer', BackgroundColor3: C.pill, BackgroundTransparency: 0.1, BorderSizePixel: 0, AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, DRAWER.x, 1, -DRAWER.up), Visible: false }, drawerCanvas);
  const shutDrawer = () => (drawer.Visible = false);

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
  const press = (spec: Spec, b: GuiButton, input: InputObject, after?: () => void) => {
    const firing = spec.id === 'fire' || spec.id === 'fire2';
    const rest = b.BackgroundTransparency;
    b.BackgroundTransparency = 0;
    let drag: RBXScriptConnection | undefined;
    if (firing) {
      if (b.Parent !== drawer) shutDrawer();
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
    return { x: centre.X / math.max(1, abs.X), y: centre.Y / math.max(1, abs.Y), size: homeSize(TOUCH_HOMES[id].size, compact()) / TOUCH_HOMES[id].size, off: TOUCH_AWAY.includes(id) ? true : undefined };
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
  // Under HEAL (the AIM button, on a healer): how much light is ready.
  const [healTrack, healFill] = under(buttons.get('aim')!, C.hay);
  healTrack.Visible = false;
  let reloadFrom = 0;
  // The ability button: the hero's own picture, and a count while it comes back.
  const abilityBtn = buttons.get('ability')!;
  const wait = title(abilityBtn, { Name: 'Wait', AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.44), Size: UDim2.fromScale(0.8, 0.5), ZIndex: abilityBtn.ZIndex + 3, Visible: false });
  const [, abilityFill] = under(abilityBtn, C.hay);
  let abilityIcon: string | undefined;
  let wasFoot = false;
  RunService.RenderStepped.Connect(() => {
    // In the city the JET button is JUMP (hold to roll), its bar the wait for the next roll.
    const foot = onFootNow();
    if (foot !== wasFoot) {
      wasFoot = foot;
      const b = buttons.get('jet')!;
      (b.FindFirstChildOfClass('TextLabel') as TextLabel).Text = foot ? 'JUMP / ROLL' : 'JET';
      b.FindFirstChild('Icon')?.Destroy();
      drawIcon(b, foot ? 'slide' : 'jet', math.floor(TOUCH_HOMES.jet.size * 0.46), C.light, C.secondary).Position = UDim2.fromScale(0.5, 0.42);
      const crouch = buttons.get('slide')!.FindFirstChildOfClass('TextLabel');
      if (crouch) crouch.Text = foot ? 'CROUCH' : 'SLIDE';
    }
    const k = foot ? moveStatus.rollReady : math.clamp(moveStatus.energy / math.max(moveStatus.maxEnergy, 0.001), 0, 1);
    fuelFill.Size = UDim2.fromScale(k, 1);
    fuelFill.BackgroundColor3 = foot ? (k < 1 ? C.warn : C.hay) : moveStatus.overheated ? C.bad : k < 0.35 ? C.warn : C.hay;
    const ab = abilityState();
    if (ab.def.id !== abilityIcon) {
      abilityIcon = ab.def.id;
      abilityBtn.FindFirstChild('Icon')?.Destroy();
      drawIcon(abilityBtn, ab.def.id, math.floor(TOUCH_HOMES.ability.size * 0.46), C.light, C.secondary).Position = UDim2.fromScale(0.5, 0.42);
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
    const healId = healSlot();
    const light = healId !== undefined ? weaponStatus.ammo.get(healId) ?? 0 : 0;
    healTrack.Visible = healId !== undefined;
    if (healId !== undefined) healFill.Size = UDim2.fromScale(math.clamp(light / WEAPONS[healId].magazine, 0, 1), 1);
    const aimLabel = aimBtn.FindFirstChildOfClass('TextLabel');
    if (aimLabel) aimLabel.Text = healId !== undefined ? 'HEAL' : weaponStatus.current === 'PeaRailgun' ? 'SCOPE' : 'AIM';
    // Gold while there is a heal to throw.
    aimBtn.BackgroundColor3 = light >= 1 || scopeStatus.wanted || scopeStatus.lens > 0.5 || aimZoom.amount > 0.5 ? C.hayDark : C.wood;
    const time = WEAPONS[weaponStatus.current].reloadSeconds;
    if (reloading) reloadFill.Size = UDim2.fromScale(math.clamp((os.clock() - reloadFrom) / time, 0, 1), 1);
  });


  // ---- the drawer (AAA audit 12.9; rebuilt for John, Dec 2026) ----------------------------
  // Each button that isn't on the screen, with what it does beside it, and the way to give one a
  // place on the screen at the foot.
  more.Activated.Connect(() => {
    if (drawer.Visible) return shutDrawer();
    drawer.ClearAllChildren();
    corner(drawer, 18);
    stroke(drawer, C.cream, 2, 0.6);
    const s = playerSettings();
    const list = SPECS.filter((x) => !touchShown(x.id, s.touch[x.id]) && x.id !== 'fire2' && (x.id !== 'level' || s.gyroAim) && (x.id !== 'flare' || onHill()));
    const size = drawerSize(list.size());
    list.forEach((spec, i) => {
      const { pad, cellW, cellH, gap } = DRAWER;
      const b = make('ImageButton', {
        Name: spec.id, Image: '', AutoButtonColor: false, BackgroundColor3: spec.color, BackgroundTransparency: 0.35, BorderSizePixel: 0,
        Position: UDim2.fromOffset(pad + (i % size.cols) * (cellW + gap), pad + math.floor(i / size.cols) * (cellH + gap)), Size: UDim2.fromOffset(cellW, cellH),
      }, drawer);
      b.SetAttribute('Quiet', true);
      corner(b, 12);
      drawIcon(b, ICONS[spec.id], 26, C.light, spec.color).Position = new UDim2(0, 24, 0.5, 0);
      title(b, { Text: spec.label, Position: UDim2.fromOffset(48, 3), Size: UDim2.fromOffset(cellW - 54, 20), TextScaled: false, TextSize: 18, TextXAlignment: Enum.TextXAlignment.Left, TextStrokeTransparency: 1 });
      body(b, { Text: TOUCH_SAYS[spec.id], Position: UDim2.fromOffset(48, 23), Size: UDim2.fromOffset(cellW - 54, 18), TextScaled: false, TextSize: 15, TextWrapped: false, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left });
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
    const keep = button(drawer, { Text: 'PUT A BUTTON ON THE SCREEN', AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, DRAWER.pad, 1, -DRAWER.pad), Size: new UDim2(1, -DRAWER.pad * 2, 0, DRAWER.foot - 2) }, C.cream);
    new Instance('UITextSizeConstraint', keep).MaxTextSize = 17;
    keep.Activated.Connect(() => touchEditor.open());
    drawer.Size = UDim2.fromOffset(size.w, size.h);
    drawer.Visible = true;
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
    help.Text = everyone ? 'Every button changes together.' : selected === undefined ? 'Drag a faint button to bring it out, or tap one to change it.' : `${name}: ${math.floor((draft[selected]?.see ?? 1) * 100 + 0.5)}% solid${on ? '' : ', hidden'}`;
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
      // Only once the crosshair is really on an enemy's hit box. A cone of 2.5 degrees fired
      // before the aim got there, and on the railgun that threw away the one shot (Dec 21: "fire
      // dead on, it misses" on a phone).
      const near = assistTarget(cam.CFrame, math.rad(2.5), def.range ?? 250, [character, cam]) !== undefined;
      want = near && onEnemyBox(cam, def.range ?? 400);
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
  RunService.Heartbeat.Connect(() => {
    touchGui.Enabled = touchStatus.editing || (!lobbyStatus.open && !cinemaStatus.titleCard && !cinemaStatus.podium);
    // Not while knocked out, when the respawn panel has the left of the screen, nor if put away in Settings.
    const up = (player.Character?.FindFirstChildOfClass('Humanoid')?.Health ?? 0) > 0;
    more.Visible = !touchStatus.editing && up && playerSettings().touchDrawer;
    if (drawer.Visible && (!touchGui.Enabled || !more.Visible)) shutDrawer();
  });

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
    for (const b of [...touchSpots].map(([, x]) => x)) {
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
