import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import type { BindAction, TouchButton, TouchPlace } from 'shared/settings';
import { TOUCH_SIZE_RANGE } from 'shared/settings';
import { WEAPONS } from 'shared/weapons';
import { setHeld } from '../binds';
import { assistTarget } from '../camera';
import { changeSettings, onSettings, playerSettings, touchEditor } from '../settings';
import { setTrigger, weaponStatus } from '../weapons';
import { moveStatus } from '../controller';
import { abilityState } from '../abilities';
import { C, button, corner, isPhone, make, screen, stroke, title, LAYER } from './style';
import { confirm } from './kit';
import { drawIcon, type DrawnIcon } from './draw';
import { lobbyStatus } from './lobby';
import { cinemaStatus } from '../showstatus';
import { scopeStatus, touchAim } from '../scopeState';

/**
 * Touch controls for phones and tablets (plan 9.22), in the game's style and placed for thumbs:
 * a big fire button on the right with jet above it and slide beside it, reload and weapon swap
 * close by, and first/third person and hero up top. Roblox's move stick stays on the left; its
 * jump button is hidden because the jet button does that job.
 *
 * Launch phase 3: players can move and resize every button (item 99: Settings → Controls →
 * MOVE TOUCH BUTTONS), and auto-fire can shoot by itself while the crosshair is on an enemy
 * (item 100).
 */
const player = Players.LocalPlayer;

interface Spec {
  id: TouchButton;
  label: string;
  size: number;
  color: Color3;
  /** Where the game puts it: from the bottom-right corner (or top-right for the top row), in design pixels. */
  at: UDim2;
  action?: BindAction;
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
  // Top left, beside CHAT and PING: at the top right they covered the knockout feed (UI audit D24).
  { id: 'view', label: 'VIEW', size: 54, color: C.wood, at: new UDim2(0, 212, 0, 80), action: 'view' },
  { id: 'hero', label: 'HERO', size: 54, color: C.wood, at: new UDim2(0, 272, 0, 80), action: 'hero' },
];

const ICONS: Record<TouchButton, DrawnIcon> = {
  fire: 'crosshair', jet: 'jet', slide: 'slide', reload: 'reload', cycle: 'swap', view: 'eye', hero: 'hero', aim: 'eye', melee: 'star', ability: 'star',
};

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
  const place = (spec: Spec, at?: TouchPlace) => {
    const b = buttons.get(spec.id)!;
    b.Position = at ? UDim2.fromScale(at.x, at.y) : spec.at;
    const size = spec.size * (at?.size ?? compact());
    b.Size = UDim2.fromOffset(size, size);
  };
  const layout = (touch: Partial<Record<TouchButton, TouchPlace>>) => {
    for (const spec of SPECS) place(spec, touch[spec.id]);
  };

  for (const spec of SPECS) {
    const b = roundButton(canvas, spec);
    buttons.set(spec.id, b);
    const on = (down: boolean) => {
      if (spec.id === 'fire') {
        touchStatus.fireHeld = down;
        setTrigger(down);
      } else if (spec.id === 'aim') {
        if (down) touchAim.taps++;
      } else if (spec.action) setHeld(spec.action, down);
    };
    b.InputBegan.Connect((input) => {
      if (input.UserInputType !== Enum.UserInputType.Touch) return;
      if (touchStatus.editing) {
        // Drag it: the centre follows the finger.
        selected = spec.id;
        for (const [, other] of buttons) (other.FindFirstChildOfClass('UIStroke') as UIStroke).Color = C.cream;
        (b.FindFirstChildOfClass('UIStroke') as UIStroke).Color = C.hay;
        const move = input.GetPropertyChangedSignal('Position').Connect(() => {
          const abs = canvas.AbsoluteSize;
          if (abs.X < 1 || abs.Y < 1) return;
          const rel = new Vector2(input.Position.X, input.Position.Y).sub(canvas.AbsolutePosition);
          const prev = draft[spec.id];
          // Snap to the grid's half cells.
          const snap = (v: number, cells: number) => math.floor(v * cells * 2 + 0.5) / (cells * 2);
          const at = { x: math.clamp(snap(rel.X / abs.X, 32), 0.03, 0.97), y: math.clamp(snap(rel.Y / abs.Y, 18), 0.05, 0.95), size: prev?.size ?? 1 };
          draft[spec.id] = at;
          place(spec, at);
        });
        const finish = input.GetPropertyChangedSignal('UserInputState').Connect(() => {
          if (input.UserInputState === Enum.UserInputState.End || input.UserInputState === Enum.UserInputState.Cancel) {
            move.Disconnect();
            finish.Disconnect();
          }
        });
        return;
      }
      on(true);
      b.BackgroundTransparency = 0;
      const done = input.GetPropertyChangedSignal('UserInputState').Connect(() => {
        if (input.UserInputState === Enum.UserInputState.End || input.UserInputState === Enum.UserInputState.Cancel) {
          done.Disconnect();
          on(false);
          b.BackgroundTransparency = 0.15;
        }
      });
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
    }
    const ready = ab.share >= 1;
    abilityFill.Size = UDim2.fromScale(ab.share, 1);
    wait.Visible = !ready;
    if (!ready) wait.Text = `${math.ceil(ab.left)}`;
    (abilityBtn.FindFirstChild('Icon') as Frame).Visible = ready;
    abilityBtn.BackgroundColor3 = ab.active ? C.hayDark : ready ? C.secondary : C.dark;
    const reloading = weaponStatus.reloading.get(weaponStatus.current) === true;
    if (reloading && reloadFrom === 0) reloadFrom = os.clock();
    if (!reloading) reloadFrom = 0;
    reloadTrack.Visible = reloading;
    // AIM only for weapons that aim (the railgun's scope, the lobbers' arc), and lit while on.
    const def = WEAPONS[weaponStatus.current];
    const aimBtn = buttons.get('aim')!;
    aimBtn.Visible = touchStatus.editing || def.splashRadius > 0 || def.id === 'PeaRailgun';
    const aimLabel = aimBtn.FindFirstChildOfClass('TextLabel');
    if (aimLabel) aimLabel.Text = def.id === 'PeaRailgun' ? 'SCOPE' : 'AIM';
    aimBtn.BackgroundColor3 = scopeStatus.wanted || scopeStatus.lens > 0.5 ? C.hay : C.wood;
    const time = WEAPONS[weaponStatus.current].reloadSeconds;
    if (reloading) reloadFill.Size = UDim2.fromScale(math.clamp((os.clock() - reloadFrom) / time, 0, 1), 1);
  });


  // The editor's bar: bigger, smaller, reset and done.
  const bar = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 70), Size: UDim2.fromOffset(820, 64), Visible: false }, canvas);
  make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, Padding: new UDim(0, 10), HorizontalAlignment: Enum.HorizontalAlignment.Center }, bar);
  const tool = (text: string, color: Color3, fn: () => void) => {
    const t = button(bar, { Text: text, Size: UDim2.fromOffset(124, 64) }, color);
    t.Activated.Connect(fn);
  };
  const resize = (k: number) => {
    if (!selected) return;
    const spec = SPECS.find((s) => s.id === selected)!;
    const b = buttons.get(selected)!;
    const cur = draft[selected];
    // A button still where the game put it: start from there.
    const abs = canvas.AbsoluteSize;
    const centre = b.AbsolutePosition.add(b.AbsoluteSize.div(2)).sub(canvas.AbsolutePosition);
    const at = {
      x: cur?.x ?? centre.X / math.max(1, abs.X),
      y: cur?.y ?? centre.Y / math.max(1, abs.Y),
      size: math.clamp((cur?.size ?? 1) * k, TOUCH_SIZE_RANGE[0], TOUCH_SIZE_RANGE[1]),
    };
    draft[selected] = at;
    place(spec, at);
  };
  tool('BIGGER', C.cream, () => resize(1.15));
  tool('SMALLER', C.cream, () => resize(1 / 1.15));
  // Presets (UX audit C11, C14): FIRE on the left for the left thumb, and every button smaller.
  tool('LEFT FIRE', C.cream, () => {
    const spec = SPECS.find((s) => s.id === 'fire')!;
    draft.fire = { x: 0.1, y: 0.42, size: draft.fire?.size ?? 0.9 };
    place(spec, draft.fire);
  });
  tool('COMPACT', C.cream, () => {
    const abs = canvas.AbsoluteSize;
    for (const spec of SPECS) {
      const b = buttons.get(spec.id)!;
      const centre = b.AbsolutePosition.add(b.AbsoluteSize.div(2)).sub(canvas.AbsolutePosition);
      const cur = draft[spec.id];
      draft[spec.id] = { x: cur?.x ?? centre.X / math.max(1, abs.X), y: cur?.y ?? centre.Y / math.max(1, abs.Y), size: TOUCH_SIZE_RANGE[0] + 0.15 };
      place(spec, draft[spec.id]);
    }
  });
  // Can't be undone, so ask first (UI audit B9).
  tool('RESET', C.cream, () =>
    confirm('PUT EVERY BUTTON BACK?', 'Every touch button returns to where the game put it, at its first size.', 'RESET', () => {
      draft = {};
      layout(draft);
    }),
  );
  tool('DONE', C.hay, () => {
    touchStatus.editing = false;
    bar.Visible = false;
    for (const [, b] of buttons) (b.FindFirstChildOfClass('UIStroke') as UIStroke).Color = C.cream;
    changeSettings({ touch: draft });
  });
  const help = title(canvas, { Text: 'Drag a button to move it. Tap one, then BIGGER or SMALLER.', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 140), Size: UDim2.fromOffset(700, 28), Visible: false });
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
    draft = { ...playerSettings().touch };
    selected = undefined;
    bar.Visible = true;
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

  // Hide Roblox's jump button: jet takes off from the ground too.
  task.spawn(() => {
    const touchGui = player.WaitForChild('PlayerGui').WaitForChild('TouchGui', 30);
    const jump = touchGui?.FindFirstChild('JumpButton', true);
    if (jump && jump.IsA('GuiObject')) jump.Visible = false;
  });
}
