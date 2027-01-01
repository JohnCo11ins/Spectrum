import { Workspace } from '@rbxts/services';
import { remote } from 'shared/net';
import { ROLL_AT, ROLL_SECONDS, ROLL_SLACK, canRoll } from 'shared/roll';
import { allow } from './limits';

/**
 * The server's side of rolling (Bad Egg): it keeps the wait, stamps the body so every screen can
 * draw and hear it, and tells the guns to hold fire. The player's own screen does the moving.
 */
function lastRoll(body: Model): number | undefined {
  const at = body.GetAttribute(ROLL_AT);
  return typeIs(at, 'number') ? at : undefined;
}

/** In the middle of a roll. */
export function rolling(body: Model | undefined): boolean {
  const at = body && lastRoll(body);
  return at !== undefined && Workspace.GetServerTimeNow() - at < ROLL_SECONDS;
}

/** Roll, if the wait is over. */
export function startRoll(body: Model): boolean {
  const now = Workspace.GetServerTimeNow();
  const hum = body.FindFirstChildOfClass('Humanoid');
  if (!hum || hum.Health <= 0 || !canRoll(now, lastRoll(body), ROLL_SLACK)) return false;
  body.SetAttribute(ROLL_AT, now);
  return true;
}

/** `allowed`: the mode being played has rolling in it. */
export function listenForRolls(allowed: () => boolean): void {
  remote('Roll').OnServerEvent.Connect((player) => {
    if (!allow(player, 'Roll', 2, 3) || !allowed() || !player.Character) return;
    startRoll(player.Character);
  });
}
