import { AnalyticsService, MemoryStoreService, Players, RunService, TeleportService } from '@rbxts/services';
import { HOLD_SECONDS, ROOM_SIZE, cleanRoom, goodRooms, hold, rankOf, recount, type Room } from 'shared/cityrooms';
import { CITY_SHOWN } from 'shared/citygate';
import { matchState, remote } from 'shared/net';
import type { PlaylistId } from 'shared/playlists';
import { custom } from './custom';
import { allow } from './limits';
import { friendsHere } from './social';

/**
 * Finding people a Bad Egg match (the rules are shared/cityrooms.ts). Pressing PLAY on it asks here
 * first. If it can start on this server it does, with no journey at all; otherwise the player and
 * their friends in this lobby go to the fullest server with places for all of them, or a new one.
 * Servers playing it keep themselves on a list they all share. Going back to the farm is the same
 * thing the other way: on a city server, PLAY on any other mode leads to an ordinary server.
 *
 * Studio can't move anyone between servers, so there the answer is always "here".
 */
export const cityRoom = { on: false };

export interface CityHooks {
  /** Bad Egg is being played or waited for here, so others may be sent here. */
  hosting: () => boolean;
  /** This player has a match of it here already, or a friend in one. */
  stays: (p: Player) => boolean;
  /** Nobody is in a match here and it is what they voted for. */
  canStart: (p: Player) => boolean;
}

const studio = RunService.IsStudio();
/** A server the game itself reserved: a custom match, a city room, or the stop on the way to an update. */
const reserved = game.PrivateServerId !== '' && game.PrivateServerOwnerId === 0;
const KEY = reserved ? game.PrivateServerId : game.JobId;
/** Seconds between counts, and how long a silent server stays on the list. */
const EVERY = 12;
const SILENT = 50;
/** A new server takes a while to start. */
const STARTING = 120;
const ID_LASTS = 24 * 3600;
/** Teleport data: straight into a match of this playlist, past the lobby (client/ui/lobby.ts). */
const GO = 'cluckGo';

let access = '';

function rooms(): MemoryStoreSortedMap | undefined {
  if (studio) return undefined;
  const [ok, map] = pcall(() => MemoryStoreService.GetSortedMap('CityRooms'));
  return ok ? map : undefined;
}
function ids(): MemoryStoreHashMap | undefined {
  if (studio) return undefined;
  const [ok, map] = pcall(() => MemoryStoreService.GetHashMap('CityIds'));
  return ok ? map : undefined;
}

/** Before the first round: is this one of the city's own servers? Waits for the answer. */
export function loadCity(): void {
  if (!reserved) return;
  const map = ids();
  if (!map) return;
  for (let i = 0; i < 4; i++) {
    const [ok, got] = pcall(() => map.GetAsync(KEY));
    if (ok) {
      if (typeIs(got, 'string')) {
        access = got;
        cityRoom.on = true;
        matchState().SetAttribute('cityRoom', true);
      }
      return;
    }
    task.wait(0.5);
  }
}

/** Off to another server, straight into a match of `pick`. */
function send(players: Player[], pick: PlaylistId, to?: { access: string; job: string }): boolean {
  const going = players.filter((p) => p.Parent !== undefined);
  if (going.size() === 0) return false;
  const opts = new Instance('TeleportOptions');
  if (to && to.access !== '') opts.ReservedServerAccessCode = to.access;
  else if (to) opts.ServerInstanceId = to.job;
  opts.SetTeleportData({ [GO]: pick });
  const [ok] = pcall(() => TeleportService.TeleportAsync(game.PlaceId, going, opts));
  return ok;
}

/** From a city server back to the farm, each to the mode they picked; friends who picked alike go together. */
export function toFarm(players: Player[]): void {
  if (studio || !cityRoom.on) return;
  const left = [...players];
  while (left.size() > 0) {
    const p = left.remove(0)!;
    const pick = (p.GetAttribute('Playlist') as PlaylistId | undefined) ?? 'teams';
    const mates = friendsHere(p.UserId).filter((f) => left.includes(f) && f.GetAttribute('Playlist') === pick);
    for (const f of mates) left.remove(left.indexOf(f));
    for (const q of [p, ...mates]) remote('City').FireClient(q, 'going');
    task.spawn(() => {
      if (!send([p, ...mates], pick)) for (const q of [p, ...mates]) remote('City').FireClient(q, 'fail', 'Roblox could not move you just now. Try again in a moment.');
    });
  }
}

/** The room a dropped player's match was in, for the way back (rejoin.ts). */
const back = new Map<number, string>();
export function wayBack(p: Player, id: string): void {
  back.set(p.UserId, id);
}

export function startCityRooms(hooks: CityHooks): void {
  const net = remote('City');
  const map = rooms();
  const named = ids();
  /** Friends called along to a room, whose places are being kept. */
  const called = new Map<number, { key: string; room: Room; until: number }>();
  const moving = new Set<Player>();

  /** Keeps `size` places in the room at `key`, if it still has them. */
  const claim = (key: string, size: number): Room | undefined => {
    if (!map) return undefined;
    let got: Room | undefined;
    const [ok] = pcall(() =>
      map.UpdateAsync(
        key,
        (old: unknown) => {
          const room = cleanRoom(old);
          const kept = room && hold(room, size, os.time());
          got = kept;
          return $tuple(kept, kept ? rankOf(kept, os.time()) : undefined);
        },
        SILENT,
      ),
    );
    return ok ? got : undefined;
  };
  const list = (): [string, Room][] => {
    if (!map) return [];
    const [ok, page] = pcall(() => map.GetRangeAsync(Enum.SortDirection.Descending, 40));
    const out: [string, Room][] = [];
    if (ok) for (const e of page as { key: string; value: unknown }[]) {
      const room = cleanRoom(e.value);
      if (room) out.push([e.key, room]);
    }
    return out;
  };
  /** A new server of ten, with `size` places kept. */
  const open = (size: number): [string, Room] | undefined => {
    if (!map || !named) return undefined;
    const [ok, made] = pcall((): [string, Room] => {
      const [code, id] = TeleportService.ReserveServerAsync(game.PlaceId) as LuaTuple<[string, string]>;
      const now = os.time();
      const room: Room = { n: 0, holds: [{ n: size, until: now + HOLD_SECONDS }], v: game.PlaceVersion, access: code, job: '' };
      named.SetAsync(id, code, ID_LASTS);
      map.SetAsync(id, room, STARTING, rankOf(room, now));
      return [id, room];
    });
    return ok ? (made as [string, Room]) : undefined;
  };

  /** `p` goes to the room, and friends still in this lobby are asked along, their places kept. */
  const travel = (p: Player, key: string, room: Room, party: Player[]): void => {
    net.FireClient(p, 'going');
    moving.add(p);
    task.delay(20, () => moving.delete(p));
    for (const f of party) {
      called.set(f.UserId, { key, room, until: os.time() + HOLD_SECONDS });
      remote('PartyGo').FireClient(f, p.UserId, 'city');
    }
    if (!send([p], 'city', room)) {
      moving.delete(p);
      net.FireClient(p, 'fail', 'Roblox could not move you just now. Try again in a moment.');
    }
  };

  const go = (p: Player): void => {
    if (!CITY_SHOWN) return;
    const own = game.PrivateServerId !== '' && game.PrivateServerOwnerId !== 0;
    if (studio || cityRoom.on || custom.match || own) return net.FireClient(p, 'here');
    // A friend has gone ahead: to the same place, with the seat they kept.
    const call = called.get(p.UserId);
    called.delete(p.UserId);
    if (call && call.until > os.time()) return travel(p, call.key, call.room, []);
    if (hooks.stays(p)) return net.FireClient(p, 'here');
    const party = friendsHere(p.UserId).filter((f) => f.GetAttribute('InLobby') === true && !moving.has(f)).filter((_, i) => i < ROOM_SIZE - 1);
    const size = 1 + party.size();
    const all = list();
    const byKey = new Map(all);
    let tries = 0;
    for (const key of goodRooms(all, size, game.PlaceVersion, os.time(), game.JobId)) {
      if (tries >= 3) break;
      tries++;
      // (A room still starting has no JobId yet; its code is enough.)
      if (byKey.get(key)?.access === '' && byKey.get(key)?.job === '') continue;
      const room = claim(key, size);
      if (room) return travel(p, key, room, party);
    }
    if (hooks.canStart(p)) return net.FireClient(p, 'here');
    const made = open(size);
    if (!made) return net.FireClient(p, 'fail', 'No city server would open just now. Try again in a moment.');
    travel(p, made[0], made[1], party);
  };

  /** To one room in particular: a friend's, or the one they dropped out of. */
  const goTo = (p: Player, key: string | undefined, gone: string): void => {
    if (key === undefined) return net.FireClient(p, 'fail', gone);
    const room = claim(key, 1);
    if (!room) return net.FireClient(p, 'fail', `${gone} Or it may be full.`);
    travel(p, key, room, []);
  };

  net.OnServerEvent.Connect((p, what, arg) => {
    if (!allow(p, 'City', 0.5, 4)) return net.FireClient(p, 'fail', 'One moment, then try again.');
    if (moving.has(p)) return;
    if (what === 'go') go(p);
    else if (what === 'farm' && cityRoom.on) toFarm([p]);
    else if (what === 'back') goTo(p, back.get(p.UserId), 'That match has ended.');
    else if (what === 'friend' && typeIs(arg, 'string') && CITY_SHOWN) {
      const found = list().find(([, r]) => r.job === arg);
      goTo(p, found?.[0], 'Your friend’s match has ended.');
    }
  });
  Players.PlayerRemoving.Connect((p) => {
    moving.delete(p);
    called.delete(p.UserId);
    back.delete(p.UserId);
  });

  // This server's own card on the list: kept fresh while it has a match with room, gone otherwise.
  if (!map) return;
  let arrived = 0;
  Players.PlayerAdded.Connect(() => arrived++);
  let listed = false;
  const report = () => {
    const people = Players.GetPlayers().size();
    const on = CITY_SHOWN && (cityRoom.on || (!reserved && game.PrivateServerId === '')) && !custom.match && people > 0 && hooks.hosting();
    if (!on) {
      if (listed) pcall(() => map.RemoveAsync(KEY));
      listed = false;
      return;
    }
    const counted = arrived;
    const [ok] = pcall(() =>
      map.UpdateAsync(
        KEY,
        (old: unknown) => {
          const room = recount(cleanRoom(old), { n: people, v: game.PlaceVersion, access, job: game.JobId }, counted, os.time());
          return $tuple(room, rankOf(room, os.time()));
        },
        SILENT,
      ),
    );
    if (ok) {
      arrived -= counted;
      listed = true;
    }
  };
  task.spawn(() => {
    while (true) {
      report();
      task.wait(EVERY);
    }
  });
  game.BindToClose(() => {
    if (listed) pcall(() => map.RemoveAsync(KEY));
  });
}

/**
 * How each round ended, so we can see whether attackers win too often with real people (the plan's
 * one big question for launch). Only counts and the side: nothing about who.
 */
export function noteRound(side: 'attack' | 'defend', how: string): void {
  const people = Players.GetPlayers().filter((p) => p.GetAttribute('InLobby') !== true);
  if (studio || people.size() === 0) return;
  const key = Enum.AnalyticsCustomFieldKeys;
  pcall(() => AnalyticsService.LogCustomEvent(people[0], 'BadEggRound', 1, {
    [key.CustomField01.Name]: side, [key.CustomField02.Name]: how, [key.CustomField03.Name]: people.size() >= 6 ? 'mostly people' : 'mostly AI',
  }));
}
