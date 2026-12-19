import { Players } from '@rbxts/services';
import { sideBetween, type Side } from 'shared/mix';
import { playerFromCharacter } from 'shared/roster';

const player = Players.LocalPlayer;

function teamOf(v: unknown): number {
  return typeIs(v, 'number') ? v : -1;
}

/** Whose body this is to the ear: yours, a teammate's or a foe's. Nothing for a stand-in (a menu's stage, a replay). */
export function sideOf(body: Model): Side | undefined {
  const who = playerFromCharacter(body);
  if (!who) return undefined;
  return sideBetween(who.UserId === player.UserId, teamOf(player.GetAttribute('Team')), teamOf(who.GetAttribute('Team')));
}

/** The same, by UserId (or AI id) and their team. */
export function sideOfId(id: number, team: unknown): Side {
  return sideBetween(id === player.UserId, teamOf(player.GetAttribute('Team')), teamOf(team));
}
