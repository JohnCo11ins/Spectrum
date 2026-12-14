import { AnalyticsService, DataStoreService, Players, RunService } from '@rbxts/services';
import { GROUP_ITEM } from 'shared/cosmetics';
import { NO_TEAM } from 'shared/match';
import { matchState, remote } from 'shared/net';
import { PHRASES, validPing } from 'shared/social';
import { GROUP_ID } from 'shared/store';
import type { ProfileApi } from './events';
import { allow } from './limits';

/**
 * Friends and the community (launch phase 8, items 158 to 166).
 *
 * - Friends in the same server are put on the same team when they can be (round.ts asks
 *   `friendTeam`), so a group of friends is a party that stays together match after match.
 * - Quick chat phrases and ping markers go to the sender's team (everyone, in free-for-all).
 * - Inviting a friend pays off: when someone who joined through a player's invite finishes a
 *   match, that player gets a feed sack, now if they're here or the next time they join.
 * - Members of the game's Roblox group get the group name card.
 * - Roblox Premium members are logged to analytics on joining, to follow Premium Payouts.
 */
const friends = new Map<number, Set<number>>();

function link(a: Player, b: Player): void {
  if (a === b) return;
  const [ok, yes] = pcall(() => a.IsFriendsWithAsync(b.UserId as unknown as User));
  // Not Roblox friends, but one came through the other's invite or followed them in: a party
  // all the same (UX audit L14).
  const came = (x: Player, y: Player) => x.GetAttribute('CameWith') === y.UserId;
  if (!((ok && yes === true) || came(a, b) || came(b, a))) return;
  join(a, b);
}

function join(a: Player, b: Player): void {
  const fa = friends.get(a.UserId) ?? new Set<number>();
  fa.add(b.UserId);
  friends.set(a.UserId, fa);
  const fb = friends.get(b.UserId) ?? new Set<number>();
  fb.add(a.UserId);
  friends.set(b.UserId, fb);
}

/** The Roblox friends of a player who are in this server. */
export function friendsHere(id: number): Player[] {
  const mine = friends.get(id);
  if (!mine) return [];
  return Players.GetPlayers().filter((p) => mine.has(p.UserId));
}

/**
 * The team a joining player's friends are on, or undefined. `teamOf` gives each player's team in
 * the match; `count` a team's size, so friends never stack a team more than one over the others.
 */
export function friendTeam(id: number, teamOf: (id: number) => number | undefined, count: (team: number) => number, teams: number): number | undefined {
  const mine = friends.get(id);
  if (!mine || teams <= 0) return undefined;
  // Their friends' team whatever its size (UX audit S2): the round makes room by moving an AI
  // animal across.
  for (const f of mine) {
    const t = teamOf(f);
    if (t !== undefined && t !== NO_TEAM && t < teams) return t;
  }
  return undefined;
}

export function startSocial(api: ProfileApi): void {
  const referrals = RunService.IsStudio() ? undefined : DataStoreService.GetDataStore('Referrals');

  const credit = (p: Player, n: number) => {
    const prof = api.get(p);
    if (!prof) return;
    prof.referrals += n;
    prof.sacks += n;
    api.reward(p, 'invite', n);
    api.touch(p);
    api.push(p);
  };

  const joined = (p: Player) => {
    // Who they came with: an invite or following someone into this server.
    const [okJoin, data] = pcall(() => p.GetJoinData());
    if (okJoin && typeIs(data, 'table')) {
      const d = data as { ReferredByPlayerId?: number };
      const by = d.ReferredByPlayerId;
      if (typeIs(by, 'number') && by > 0 && by !== p.UserId) p.SetAttribute('CameWith', by);
    }
    for (const o of Players.GetPlayers()) task.spawn(link, p, o);
    // Premium Payouts follow how long Premium members play (item 175).
    if (p.MembershipType === Enum.MembershipType.Premium)
      pcall(() => AnalyticsService.LogCustomEvent(p, 'PremiumJoin', 1));
    task.spawn(() => {
      for (let i = 0; i < 60 && p.Parent && !api.get(p); i++) task.wait(0.5);
      const prof = api.get(p);
      if (!prof) return;
      // The group card (item 165).
      if (GROUP_ID !== 0) {
        const [ok, member] = pcall(() => p.IsInGroupAsync(GROUP_ID));
        if (ok && member === true && api.give(p, prof, [GROUP_ITEM]).size() > 0) {
          api.reward(p, 'group', GROUP_ITEM);
          api.touch(p);
          api.push(p);
        }
      }
      // Invite rewards earned while away (item 162).
      if (referrals) {
        let owed = 0;
        pcall(() =>
          referrals.UpdateAsync<number, number>(`r${p.UserId}`, (n) => {
            owed = typeIs(n, 'number') ? n : 0;
            return $tuple(0);
          }),
        );
        if (owed > 0) credit(p, owed);
      }
    });
  };
  Players.PlayerAdded.Connect(joined);
  for (const p of Players.GetPlayers()) joined(p);
  Players.PlayerRemoving.Connect((p) => {
    for (const f of friends.get(p.UserId) ?? new Set<number>()) friends.get(f)?.delete(p.UserId);
    friends.delete(p.UserId);
  });

  // A player who came through an invite finished their first match: thank whoever invited them.
  api.onFinished((p, prof) => {
    if (prof.matches !== 1) return;
    const [ok, data] = pcall(() => p.GetJoinData());
    const by = ok ? (data as { ReferredByPlayerId?: number }).ReferredByPlayerId : undefined;
    if (!typeIs(by, 'number') || by <= 0 || by === p.UserId) return;
    const here = Players.GetPlayerByUserId(by);
    if (here && api.get(here)) credit(here, 1);
    else if (referrals) pcall(() => referrals.IncrementAsync(`r${by}`, 1));
  });

  // Quick chat and pings: to the sender's team, or everyone in free-for-all. Once the match is
  // over, everyone, so opponents can say "Good game!" (UX audit S10).
  const state = matchState();
  const audience = (p: Player) => {
    if (state.GetAttribute('phase') === 'ended' || p.GetAttribute('InLobby') === true) return Players.GetPlayers();
    const team = p.GetAttribute('Team');
    return Players.GetPlayers().filter((o) => team === undefined || team === NO_TEAM || o.GetAttribute('Team') === team);
  };
  const chat = remote('QuickChat');
  chat.OnServerEvent.Connect((p, i) => {
    if (!typeIs(i, 'number') || i !== math.floor(i) || i < 0 || i >= PHRASES.size() || !allow(p, 'QuickChat', 0.5, 3)) return;
    for (const o of audience(p)) chat.FireClient(o, p.UserId, i);
  });
  const ping = remote('Ping');
  ping.OnServerEvent.Connect((p, at, kind) => {
    const root = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    if (!typeIs(at, 'Vector3') || !root || !validPing(root.Position, at) || !allow(p, 'Ping', 1, 3)) return;
    // Which kind (UX audit S11): an enemy spotted, or a place to go.
    const k = kind === 'enemy' ? 'enemy' : 'go';
    for (const o of audience(p)) ping.FireClient(o, p.UserId, at, k);
  });

  // Joining a friend in another server (UX audit S5): the party here is asked to come too, so
  // it doesn't split.
  const jump = remote('FriendJump');
  jump.OnServerEvent.Connect((p, place, job, name) => {
    if (!typeIs(place, 'number') || !typeIs(job, 'string') || job.size() > 64 || !allow(p, 'FriendJump', 1, 2)) return;
    const who = typeIs(name, 'string') ? name.sub(1, 40) : '';
    for (const f of friendsHere(p.UserId)) if (f.GetAttribute('InLobby') === true) jump.FireClient(f, p.UserId, place, job, who);
  });
}
