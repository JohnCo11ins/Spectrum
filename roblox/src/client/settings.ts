import { Players, UserInputService } from '@rbxts/services';
import { remote } from 'shared/net';
import { DEFAULT_SETTINGS, FOV_RANGE, SENSITIVITY_RANGE, cleanSettings, type Motion, type PlayerSettings } from 'shared/settings';

/**
 * Camera and comfort settings (plan 8.07, 8.18): motion effects (shake, tilt, speed widening),
 * mouse sensitivity, inverted look and field of view. P or the cog button top left opens the
 * panel; changes apply at once and are saved to the player's account by the server.
 */
const player = Players.LocalPlayer;
const FONT = Enum.Font.FredokaOne;
const INK = Color3.fromRGB(255, 250, 240);
const WOOD = Color3.fromRGB(120, 52, 38);

export const settingsStatus = { open: false };
let current: PlayerSettings = { ...DEFAULT_SETTINGS };
const listeners: ((s: PlayerSettings) => void)[] = [];

/** The settings in force now. */
export function playerSettings(): PlayerSettings {
  return current;
}

/** Called now and whenever the settings change. */
export function onSettings(fn: (s: PlayerSettings) => void): void {
  listeners.push(fn);
  fn(current);
}

function apply(s: PlayerSettings, send: boolean): void {
  current = s;
  UserInputService.MouseDeltaSensitivity = s.sensitivity;
  for (const fn of listeners) fn(s);
  if (send) remote('Settings').FireServer(s);
}

function make<T extends keyof CreatableInstances>(className: T, props: Partial<WritableInstanceProperties<CreatableInstances[T]>>, parent?: Instance): CreatableInstances[T] {
  const inst = new Instance(className);
  for (const [k, v] of pairs(props as object)) (inst as unknown as Record<string, unknown>)[k as string] = v;
  if (parent) inst.Parent = parent;
  return inst;
}

function text(parent: Instance, props: Partial<WritableInstanceProperties<TextLabel>>): TextLabel {
  return make('TextLabel', { BackgroundTransparency: 1, Font: FONT, TextColor3: INK, TextScaled: true, ...props }, parent);
}

function button(parent: Instance, props: Partial<WritableInstanceProperties<TextButton>>): TextButton {
  const b = make('TextButton', {
    BackgroundColor3: Color3.fromRGB(235, 200, 120), Font: FONT, TextColor3: Color3.fromRGB(70, 36, 20), TextScaled: true,
    AutoButtonColor: true, ...props,
  }, parent);
  make('UICorner', { CornerRadius: new UDim(0, 8) }, b);
  make('UIPadding', { PaddingTop: new UDim(0, 4), PaddingBottom: new UDim(0, 4) }, b);
  return b;
}

const MOTION: Motion[] = ['full', 'reduced', 'off'];
const MOTION_NAME: Record<Motion, string> = { full: 'Full', reduced: 'Reduced', off: 'Off' };

export function startSettings(): void {
  remote('Settings').OnClientEvent.Connect((raw: unknown) => apply(cleanSettings(raw), false));
  apply(current, false);

  const gui = make('ScreenGui', { Name: 'Settings', ResetOnSpawn: false, IgnoreGuiInset: true, DisplayOrder: 20 }, player.WaitForChild('PlayerGui'));
  const cog = button(gui, { Text: '⚙', Size: new UDim2(0, 40, 0, 40), Position: new UDim2(0, 16, 0, 60), TextColor3: INK, BackgroundColor3: WOOD });
  const panel = make('Frame', {
    AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0.5, 0), Size: new UDim2(0, 440, 0, 330),
    BackgroundColor3: WOOD, Visible: false,
  }, gui);
  make('UICorner', { CornerRadius: new UDim(0, 14) }, panel);
  make('UIStroke', { Color: Color3.fromRGB(235, 225, 205), Thickness: 3 }, panel);
  text(panel, { Text: 'Settings', Size: new UDim2(1, 0, 0, 40), Position: new UDim2(0, 0, 0, 12) });

  const rows: { name: string; value: () => string; left: () => void; right: () => void }[] = [
    {
      name: 'Shake and motion',
      value: () => MOTION_NAME[current.motion],
      left: () => apply({ ...current, motion: MOTION[(MOTION.indexOf(current.motion) + 2) % 3] }, true),
      right: () => apply({ ...current, motion: MOTION[(MOTION.indexOf(current.motion) + 1) % 3] }, true),
    },
    {
      name: 'Mouse sensitivity',
      value: () => string.format('%.1f', current.sensitivity),
      left: () => apply(cleanSettings({ ...current, sensitivity: math.max(SENSITIVITY_RANGE[0], current.sensitivity - 0.1) }), true),
      right: () => apply(cleanSettings({ ...current, sensitivity: math.min(SENSITIVITY_RANGE[1], current.sensitivity + 0.1) }), true),
    },
    {
      name: 'Invert look',
      value: () => (current.invertY ? 'On' : 'Off'),
      left: () => apply({ ...current, invertY: !current.invertY }, true),
      right: () => apply({ ...current, invertY: !current.invertY }, true),
    },
    {
      name: 'Field of view',
      value: () => `${current.fov}°`,
      left: () => apply(cleanSettings({ ...current, fov: math.max(FOV_RANGE[0], current.fov - 5) }), true),
      right: () => apply(cleanSettings({ ...current, fov: math.min(FOV_RANGE[1], current.fov + 5) }), true),
    },
  ];
  const refreshers: (() => void)[] = [];
  rows.forEach((r, i) => {
    const y = 66 + i * 56;
    text(panel, { Text: r.name, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(0, 200, 0, 30), Position: new UDim2(0, 24, 0, y + 6) });
    const minus = button(panel, { Text: '‹', Size: new UDim2(0, 40, 0, 40), Position: new UDim2(0, 236, 0, y) });
    const shown = text(panel, { Text: r.value(), Size: new UDim2(0, 100, 0, 30), Position: new UDim2(0, 280, 0, y + 5) });
    const plus = button(panel, { Text: '›', Size: new UDim2(0, 40, 0, 40), Position: new UDim2(0, 384, 0, y) });
    minus.Activated.Connect(r.left);
    plus.Activated.Connect(r.right);
    refreshers.push(() => (shown.Text = r.value()));
  });
  text(panel, {
    Text: 'P or the cog opens this. Saved to your account.', Size: new UDim2(1, -40, 0, 18), Position: new UDim2(0, 20, 1, -32),
    TextColor3: Color3.fromRGB(235, 215, 190),
  });
  onSettings(() => refreshers.forEach((f) => f()));

  const toggle = () => {
    settingsStatus.open = !settingsStatus.open;
    panel.Visible = settingsStatus.open;
  };
  cog.Activated.Connect(toggle);
  UserInputService.InputBegan.Connect((input, processed) => {
    if (processed) return;
    if (input.KeyCode === Enum.KeyCode.P) toggle();
    else if (settingsStatus.open && (input.KeyCode === Enum.KeyCode.Escape || input.KeyCode === Enum.KeyCode.ButtonB)) toggle();
  });
}
