import { HapticService, Players, UserInputService } from '@rbxts/services';
import { remote } from 'shared/net';
import { playerSettings } from './settings';
import { usingPad } from './binds';

/**
 * Vibration on hits and knockouts for controllers and phones (launch phase 3, item 110), off
 * in settings. A light tap for landing a hit, a firmer one for a knockout, a thump for being
 * hit and a long one for being knocked out. Phones take Roblox's controller motor (Gamepad1),
 * which is how Roblox reaches their vibration; a device without it simply does nothing.
 */
const player = Players.LocalPlayer;
let buzzEnd = 0;

function buzz(strength: number, seconds: number): void {
  if (!playerSettings().vibration) return;
  const phone = UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled;
  if (!usingPad() && !phone) return;
  const stopAt = os.clock() + seconds;
  buzzEnd = math.max(buzzEnd, stopAt);
  const set = (v: number) =>
    pcall(() => {
      HapticService.SetMotor(Enum.UserInputType.Gamepad1, Enum.VibrationMotor.Large, v);
      HapticService.SetMotor(Enum.UserInputType.Gamepad1, Enum.VibrationMotor.Small, v);
    });
  set(strength);
  task.delay(seconds, () => {
    if (os.clock() >= buzzEnd - 0.01) set(0);
  });
}

export function startHaptics(): void {
  remote('Hit').OnClientEvent.Connect((attacker: unknown, victim: unknown, damage: unknown, kind: unknown, ko: unknown) => {
    if (kind === 'heal' || !typeIs(damage, 'number') || damage <= 0 || attacker === victim) return;
    if (victim === player.UserId) buzz(ko === true ? 1 : 0.5, ko === true ? 0.45 : 0.15);
    else if (attacker === player.UserId) buzz(ko === true ? 0.6 : 0.2, ko === true ? 0.25 : 0.06);
  });
}
