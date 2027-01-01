import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The real server/game/cityrooms.ts on several pretend servers sharing one pretend Roblox: Studio
 * can't move anyone between servers, so this is where finding, filling and leaving the city's
 * servers of ten is run.
 */
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Person { UserId: number; Name: string; Parent: unknown; at: Record<string, Any>; GetAttribute(k: string): Any; SetAttribute(k: string, v: Any): void }

let now = 1000;
let broken = false;
/** The shared store: sorted lists and plain maps, with things running out. */
const lists = new Map<string, Map<string, { v: Any; sort: number; until: number }>>();
const open = (name: string) => {
  if (!lists.has(name)) lists.set(name, new Map());
  const m = lists.get(name)!;
  const live = (k: string) => {
    const e = m.get(k);
    return e && e.until > now ? e : undefined;
  };
  const copy = (v: Any) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const check = () => {
    if (broken) throw new Error('store down');
  };
  return {
    GetAsync: (k: string) => (check(), copy(live(k)?.v)),
    SetAsync: (k: string, v: Any, secs: number, sort = 0) => (check(), m.set(k, { v: copy(v), sort, until: now + secs })),
    RemoveAsync: (k: string) => (check(), m.delete(k)),
    UpdateAsync: (k: string, fn: (old: Any) => Any, secs: number) => {
      check();
      const [v, sort] = fn(copy(live(k)?.v));
      if (v !== undefined) m.set(k, { v: copy(v), sort: sort ?? 0, until: now + secs });
    },
    GetRangeAsync: (_: Any, n: number) => (check(), [...m].filter(([k]) => live(k)).sort((a, b) => b[1].sort - a[1].sort).slice(0, n).map(([key, e]) => ({ key, value: copy(e.v) }))),
  };
};

let trips: { from: string; who: number[]; to: string; pick: string }[] = [];
let made = 0;
const wait: { at: number; fn: () => void }[] = [];
const signal = () => {
  const fns: ((...a: Any[]) => void)[] = [];
  return { Connect: (f: (...a: Any[]) => void) => (fns.push(f), { Disconnect: () => undefined }), fire: (...a: Any[]) => fns.forEach((f) => f(...a)) };
};

interface Server {
  id: string; people: Person[]; said: [number, ...Any[]][]; called: [number, number][]; friends: [number, number][];
  mode: string; phase: string; press: (p: Person, what?: string, arg?: Any) => void; tick: () => void; room: () => boolean; mod: Any; join: (p: Person) => void;
}
async function server(id: string, reserved = '', over: { version?: number } = {}): Promise<Server> {
  vi.resetModules();
  const s = { id, people: [] as Person[], said: [], called: [], friends: [], mode: '', phase: 'waiting' } as unknown as Server;
  const added = signal();
  const left = signal();
  const ask = signal();
  const ticks: (() => void)[] = [];
  const g = globalThis as Any;
  const gameHere = { PrivateServerId: reserved, PrivateServerOwnerId: 0, JobId: id, PlaceId: 7, PlaceVersion: over.version ?? 1, BindToClose: () => undefined, GetService: () => ({ IsStudio: () => false }) };
  // The module reads the globals as it loads and as it runs: each server puts its own back first.
  const on = () => {
    g.game = gameHere;
    g.task = {
      spawn: (f: (...a: Any[]) => void, ...a: Any[]) => {
        try { f(...a); } catch (e) { if (e !== LOOP) throw e; }
      },
      delay: (t: number, fn: () => void) => wait.push({ at: now + t, fn: () => (on(), fn()) }),
      wait: () => { throw LOOP; },
    };
  };
  on();
  vi.doMock('@rbxts/services', () => ({
    AnalyticsService: {}, RunService: { IsStudio: () => false },
    MemoryStoreService: { GetSortedMap: open, GetHashMap: open },
    Players: { GetPlayers: () => s.people, PlayerAdded: added, PlayerRemoving: left },
    TeleportService: {
      ReserveServerAsync: () => (made++, [`code${made}`, `room${made}`]),
      TeleportAsync: (_: number, who: Person[], o: Any) => trips.push({ from: id, who: who.map((p) => p.UserId), to: o.ReservedServerAccessCode ?? o.ServerInstanceId ?? 'any', pick: o.data.cluckGo }),
    },
  }));
  vi.doMock('shared/citygate', () => ({ CITY_SHOWN: true }));
  vi.doMock('shared/cityrooms', () => vi.importActual('../src/shared/cityrooms'));
  const state: Record<string, Any> = {};
  vi.doMock('shared/net', () => ({
    matchState: () => ({ SetAttribute: (k: string, v: Any) => (state[k] = v) }),
    remote: (name: string) => name === 'City'
      ? { OnServerEvent: ask, FireClient: (p: Person, ...a: Any[]) => s.said.push([p.UserId, ...a]) }
      : { FireClient: (p: Person, by: number) => s.called.push([p.UserId, by]) },
  }));
  vi.doMock('../src/server/game/custom', () => ({ custom: {} }));
  vi.doMock('../src/server/game/limits', () => ({ allow: () => true }));
  vi.doMock('../src/server/game/social', () => ({
    friendsHere: (who: number) => s.people.filter((p) => s.friends.some(([a, b]) => (a === who && b === p.UserId) || (b === who && a === p.UserId))),
  }));
  const spawnWas = g.task.spawn;
  g.task.spawn = (f: () => void) => {
    ticks.push(f);
    spawnWas(f);
  };
  const mod = await import('../src/server/game/cityrooms');
  mod.loadCity();
  const inMatch = (p: Person) => p.at.InLobby !== true;
  mod.startCityRooms({
    hosting: () => s.mode === 'bad_egg' && s.phase !== 'ended',
    stays: (p: Any) => s.mode === 'bad_egg' && s.phase !== 'ended' && s.people.some((o) => o !== p && inMatch(o)),
    canStart: (p: Any) => s.people.length <= 10 && s.phase === 'waiting' && !s.people.some((o) => o !== p && inMatch(o)),
  });
  on();
  s.mod = mod;
  s.room = () => mod.cityRoom.on;
  s.press = (p, what = 'go', arg) => (on(), ask.fire(p, what, arg));
  s.tick = () => {
    on();
    for (const t of ticks) try { t(); } catch (e) { if (e !== LOOP) throw e; }
  };
  s.join = (p) => {
    on();
    s.people.push(p);
    added.fire(p);
  };
  return s;
}
const LOOP = new Error('loop');

const person = (id: number, playlist = 'city', lobby = true): Person => {
  const at: Record<string, Any> = { InLobby: lobby, Playlist: playlist };
  return { UserId: id, Name: `p${id}`, Parent: {}, at, GetAttribute: (k) => at[k], SetAttribute: (k, v) => (at[k] = v) };
};

const before: Record<string, Any> = {};
beforeEach(() => {
  const g = globalThis as Any;
  for (const k of ['game', 'task', 'os', 'pcall', '$tuple', 'Instance', 'Enum', 'tostring']) before[k] = g[k];
  g.os = { time: () => now, clock: () => now };
  g.pcall = (f: () => Any) => {
    try { return [true, f()]; } catch (e) { return [false, e]; }
  };
  g.$tuple = (...a: Any[]) => a;
  g.Enum = { SortDirection: { Descending: 1 } };
  g.Instance = class { data: Any; SetTeleportData(d: Any) { this.data = d; } };
  lists.clear();
  trips = [];
  made = 0;
  wait.length = 0;
  now = 1000;
  broken = false;
});
afterEach(() => {
  Object.assign(globalThis as Any, before);
  vi.resetModules();
});

describe('getting to the city', () => {
  it('starts here with no journey for someone on their own', async () => {
    const a = await server('farmA');
    const p = person(1);
    a.join(p);
    a.press(p);
    expect(a.said).toEqual([[1, 'here']]);
    expect(trips).toEqual([]);
  });

  it('leaves a busy farm for a new server of ten, which knows what it is and is then filled by others', async () => {
    const a = await server('farmA');
    a.mode = 'team_8v8';
    a.phase = 'live';
    for (let i = 50; i < 56; i++) a.join(person(i, 'teams', false));
    const p = person(1);
    a.join(p);
    a.press(p);
    expect(trips).toEqual([{ from: 'farmA', who: [1], to: 'code1', pick: 'city' }]);
    const c = await server('jobC', 'room1');
    expect(c.room()).toBe(true);
    c.mode = 'bad_egg';
    c.join(p);
    p.at.InLobby = false;
    c.tick();
    // The next one, from another farm where nobody is playing, is still sent to real people.
    now += 15;
    const b = await server('farmB');
    const q = person(2);
    b.join(q);
    b.press(q);
    expect(trips[1]).toEqual({ from: 'farmB', who: [2], to: 'code1', pick: 'city' });
  });

  it('keeps a party together, and never sends an eleventh person', async () => {
    const c0 = await server('farmA');
    c0.mode = 'team_8v8';
    c0.phase = 'live';
    c0.join(person(99, 'teams', false));
    const lead = person(1);
    const mate = person(2);
    c0.friends = [[1, 2]];
    c0.join(lead);
    c0.join(mate);
    c0.press(lead);
    expect(c0.called).toEqual([[2, 1]]);
    c0.people = c0.people.filter((p) => p !== lead);
    now += 6;
    c0.press(mate);
    expect(trips.map((t) => t.to)).toEqual(['code1', 'code1']);
    // Eight more fit; the ninth gets a new one.
    for (let i = 10; i < 19; i++) {
      const p = person(i);
      c0.join(p);
      c0.press(p);
    }
    expect(trips.filter((t) => t.to === 'code1').length).toBe(10);
    expect(trips[10].to).toBe('code2');
  });

  it('passes by a server on an older version', async () => {
    const old = await server('farmOld', '', { version: 1 });
    old.mode = 'bad_egg';
    old.phase = 'live';
    old.join(person(5, 'city', false));
    old.tick();
    const b = await server('farmB', '', { version: 2 });
    b.join(person(6));
    b.press(b.people[0]);
    expect(b.said).toEqual([[6, 'here']]);
  });

  it('joins a farm server that is already playing it, by its own id', async () => {
    const host = await server('farmHost');
    host.mode = 'bad_egg';
    host.phase = 'live';
    host.join(person(5, 'city', false));
    host.tick();
    const b = await server('farmB');
    b.join(person(6));
    b.press(b.people[0]);
    expect(trips).toEqual([{ from: 'farmB', who: [6], to: 'farmHost', pick: 'city' }]);
    // Once it is over it is taken off the list.
    host.phase = 'ended';
    host.tick();
    b.join(person(7));
    b.press(b.people[1]);
    expect(b.said[b.said.length - 1]).toEqual([7, 'here']);
  });

  it('follows a friend into their room, and says so when it has gone', async () => {
    const a = await server('farmA');
    a.mode = 'team_8v8';
    a.phase = 'live';
    a.join(person(99, 'teams', false));
    a.join(person(1));
    a.press(a.people[1]);
    const c = await server('jobC', 'room1');
    c.mode = 'bad_egg';
    c.join(person(1, 'city', false));
    c.tick();
    const b = await server('farmB');
    const q = person(3);
    b.join(q);
    b.press(q, 'friend', 'jobC');
    expect(trips[1].to).toBe('code1');
    const r = person(4);
    b.join(r);
    now += 500;
    b.press(r, 'friend', 'jobC');
    expect(b.said[b.said.length - 1][1]).toBe('fail');
    // Dropped out, and back to the same room.
    c.tick();
    b.mod.wayBack(r, 'room1');
    b.press(r, 'back');
    expect(trips[2]).toEqual({ from: 'farmB', who: [4], to: 'code1', pick: 'city' });
  });

  it('goes back to the farm for another mode, friends together', async () => {
    const a = await server('farmA');
    a.mode = 'team_8v8';
    a.phase = 'live';
    a.join(person(99, 'teams', false));
    a.join(person(1));
    a.press(a.people[1]);
    const c = await server('jobC', 'room1');
    c.friends = [[1, 2]];
    for (const p of [person(1, 'heist'), person(2, 'heist'), person(3, 'solo')]) c.join(p);
    trips = [];
    (globalThis as Any).game = { ...(globalThis as Any).game };
    c.mod.toFarm([...c.people]);
    expect(trips.map((t) => [t.who, t.to, t.pick])).toEqual([[[1, 2], 'any', 'heist'], [[3], 'any', 'solo']]);
  });

  it('with Roblox’s store down it still plays here, or says why it cannot', async () => {
    const a = await server('farmA');
    a.join(person(1));
    broken = true;
    a.press(a.people[0]);
    expect(a.said).toEqual([[1, 'here']]);
    a.join(person(2, 'teams', false));
    a.press(a.people[0]);
    expect(a.said[1][1]).toBe('fail');
  });
});
