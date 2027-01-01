import { MemoryStoreService, Players, RunService } from '@rbxts/services';
import { MODES, type ModeId } from 'shared/modes';
import { matchState, remote } from 'shared/net';
import { ROOM_SIZE } from 'shared/cityrooms';
import { cityRoom } from './cityrooms';
import { allow } from './limits';

/**
 * What friends on other servers are playing (AAA audit 7.19). Roblox tells a player which server
 * a friend is on but not what is happening there, so every server keeps a small card about
 * itself: the mode, how many are in and who plays which hero. The lobby's friends list reads the
 * cards for the servers Roblox has already named to that player.
 */
interface Card {
  mode: string;
  n: number;
  max: number;
  locked: boolean;
  /** One of Bad Egg's servers of ten: friends can follow, through cityrooms.ts. */
  city?: boolean;
  heroes: Record<string, string>;
}

const EVERY = 40;

export function startServers(): void {
  const net = remote('FriendServers');
  if (RunService.IsStudio()) return;
  const [ok, map] = pcall(() => MemoryStoreService.GetHashMap('ServerCards'));
  if (!ok) return;
  const state = matchState();

  const write = () => {
    const mode = state.GetAttribute('mode');
    const heroes: Record<string, string> = {};
    for (const p of Players.GetPlayers()) {
      const a = p.GetAttribute('Animal');
      if (typeIs(a, 'string')) heroes[`${p.UserId}`] = a;
    }
    const card: Card = {
      mode: typeIs(mode, 'string') && MODES[mode as ModeId] !== undefined ? mode : '',
      n: Players.GetPlayers().size(), max: cityRoom.on ? ROOM_SIZE : Players.MaxPlayers, locked: game.PrivateServerId !== '' && !cityRoom.on, city: cityRoom.on, heroes,
    };
    pcall(() => map.SetAsync(game.JobId, card, EVERY * 3));
  };
  task.spawn(() => {
    // Servers started together don't all write at once.
    task.wait(5 + math.random() * 10);
    while (true) {
      if (Players.GetPlayers().size() > 0) write();
      task.wait(EVERY);
    }
  });

  net.OnServerEvent.Connect((p, list) => {
    if (!typeIs(list, 'table') || !allow(p, 'FriendServers', 0.15, 3)) return;
    const out: Record<string, { mode: string; n: number; max: number; locked: boolean; city: boolean; hero: string }> = {};
    let asked = 0;
    for (const [job, friend] of pairs(list as object) as unknown as IterableFunction<LuaTuple<[unknown, unknown]>>) {
      if (asked >= 5) break;
      if (!typeIs(job, 'string') || job.size() > 64 || !typeIs(friend, 'number')) continue;
      asked++;
      const [got, raw] = pcall(() => map.GetAsync(job));
      if (!got || !typeIs(raw, 'table')) continue;
      const c = raw as Card;
      // Only the friend asked about: who else is there is not passed on.
      out[job] = { mode: c.mode, n: c.n, max: c.max, locked: c.locked, city: c.city === true, hero: c.heroes[`${friend}`] ?? '' };
    }
    if (p.Parent) net.FireClient(p, out);
  });
}
