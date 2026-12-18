import { Players, RunService, Workspace } from '@rbxts/services';
import { isDoing, leaderOf, memberState, type Doing, type Tone } from 'shared/party';
import { aiPlayers } from 'shared/roster';

/**
 * Who is in your party on this server: Roblox friends, anyone who came with you by invite or by
 * following, and teammates who said yes to an invitation after a match (AAA audit 7.12).
 */
const player = Players.LocalPlayer;
const friends = new Map<number, boolean>();

function listed(p: Player, id: number): boolean {
  const raw = p.GetAttribute('PartyWith');
  return typeIs(raw, 'string') && raw.split(',').includes(`${id}`);
}

/** `found` runs later if they turn out to be a Roblox friend, which takes a moment to ask. */
export function inParty(p: Player, found?: () => void): boolean {
  if (p === player) return true;
  if (p.GetAttribute('CameWith') === player.UserId || player.GetAttribute('CameWith') === p.UserId) return true;
  if (listed(player, p.UserId) || listed(p, player.UserId)) return true;
  const known = friends.get(p.UserId);
  if (known !== undefined) return known;
  friends.set(p.UserId, false);
  task.spawn(() => {
    const [ok, yes] = pcall(() => player.IsFriendsWithAsync(p.UserId as unknown as User));
    friends.set(p.UserId, ok && yes === true);
    if (ok && yes === true) found?.();
  });
  return false;
}

/** You first, then everyone with you. */
export function partyMembers(found?: () => void): Player[] {
  const out: Player[] = [player];
  for (const p of Players.GetPlayers()) if (p !== player && inParty(p, found)) out.push(p);
  // Studio has one person in it: DevParty puts that many AI players beside them to look at.
  const dev = RunService.IsStudio() ? Workspace.GetAttribute('DevParty') : undefined;
  if (typeIs(dev, 'number')) aiPlayers().filter((_, i) => i < dev).forEach((ai) => out.push(ai as unknown as Player));
  return out;
}

export function partyLeader(members: Player[]): number | undefined {
  return leaderOf(members.map((p) => ({ id: p.UserId, at: (p.GetAttribute('JoinedAt') as number | undefined) ?? math.huge })));
}

export function stateOf(p: Player): { word: string; tone: Tone } {
  const d = p.GetAttribute('Doing');
  const doing: Doing = isDoing(d) ? d : 'lobby';
  return memberState({ inLobby: p.GetAttribute('InLobby') === true, watching: p.GetAttribute('Spectating') === true, picked: p.GetAttribute('Playlist') !== undefined, doing });
}

/** People you have blocked on Roblox. */
export function blockedIds(): Set<number> {
  const [ok, list] = pcall(() => game.GetService('StarterGui').GetCore('GetBlockedUserIds'));
  return new Set(ok && typeIs(list, 'table') ? (list as number[]) : []);
}
