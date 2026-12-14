import { UserInputService } from '@rbxts/services';

/** Controller button names for menus and hints (launch phase 3, item 108). No other client imports, so settings can use it. */
const byName = new Map<string, Enum.KeyCode>();
for (const k of Enum.KeyCode.GetEnumItems()) byName.set(k.Name, k);

const PAD_NAMES: Record<string, string> = {
  ButtonA: 'A', ButtonB: 'B', ButtonX: 'X', ButtonY: 'Y', ButtonL1: 'LB', ButtonR1: 'RB', ButtonL2: 'LT', ButtonR2: 'RT',
  ButtonL3: 'Left stick click', ButtonR3: 'Right stick click', DPadUp: 'D-pad up', DPadDown: 'D-pad down', DPadLeft: 'D-pad left', DPadRight: 'D-pad right',
};
/** A short name for a controller button ("A", "LT"): Roblox's own wording for the connected controller when it has one. */
export function padName(button: string): string {
  if (button === '') return 'None';
  const k = byName.get(button);
  if (k) {
    const [ok, s] = pcall(() => UserInputService.GetStringForKeyCode(k));
    if (ok && typeIs(s, 'string') && s.size() > 0 && s.size() <= 3 && s !== button) return s;
  }
  return PAD_NAMES[button] ?? button;
}
