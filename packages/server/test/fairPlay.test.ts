import { afterEach, describe, expect, it } from 'vitest';
import { BotClient } from '@spectrum/testkit';
import type { ServerMsg } from '@spectrum/core';
import { GameServer } from '../src/index.js';
import { ChatGate, KickVotes, cleanChat, kickVotesNeeded } from '../src/fairPlay.js';

let server: GameServer | null = null;
const bots: BotClient[] = [];
afterEach(async () => {
  for (const b of bots.splice(0)) b.close();
  await server?.stop();
  server = null;
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await wait(20);
  }
}

async function room(n: number) {
  server = new GameServer({
    port: 0,
    host: '127.0.0.1',
    mapId: 'test_terrain',
    noStructures: true,
    ctf: { warmupSeconds: 0, minPlayersToStart: 1 },
  });
  const port = await server.start();
  const url = `ws://127.0.0.1:${port}`;
  const list: BotClient[] = [];
  for (let i = 0; i < n; i++) {
    const b = new BotClient({ url, name: `P${i}`, passive: true });
    bots.push(b);
    await b.connect();
    list.push(b);
  }
  const s = server;
  const team = (b: BotClient) => s.teamOfPlayer(b.playerId);
  return { url, list, s, team };
}

const of = <T extends ServerMsg['t']>(b: BotClient, t: T) =>
  b.social.filter((m) => m.t === t) as Extract<ServerMsg, { t: T }>[];

describe('quick chat and pings (Sprint 9)', () => {
  it('reach the team only, by key and position; bad keys and off-map pings are dropped', async () => {
    const { list, team } = await room(4);
    const [a, ...rest] = list as [BotClient, ...BotClient[]];
    const mate = rest.find((b) => team(b) === team(a))!;
    const foe = rest.find((b) => team(b) !== team(a))!;
    a.send({ t: 'quick', key: 'needHelp' });
    a.send({ t: 'mark', x: 10, y: 5, z: -20, kind: 'enemy' });
    await until(() => of(mate, 'mark').length === 1, 2000, 'team ping');
    expect(of(mate, 'quick')[0]).toMatchObject({ from: a.playerId, key: 'needHelp' });
    expect(of(mate, 'mark')[0]).toMatchObject({ from: a.playerId, x: 10, z: -20, kind: 'enemy' });
    // Pings are rate limited (one per 0.75 s) and must be on the map.
    a.send({ t: 'mark', x: 11, y: 5, z: -20, kind: 'here' });
    await new Promise((r) => setTimeout(r, 800));
    a.send({ t: 'mark', x: 1e4, y: 0, z: 0, kind: 'here' });
    (a as unknown as { ws: { send(s: string): void } }).ws.send(
      JSON.stringify({ t: 'quick', key: '<script>' }),
    );
    a.send({ t: 'chat', text: 'marker', team: true });
    await until(() => of(mate, 'chat').length === 1, 2000, 'marker chat');
    expect(of(mate, 'mark')).toHaveLength(1);
    expect(of(mate, 'quick')).toHaveLength(1);
    expect(of(foe, 'quick')).toHaveLength(0);
    expect(of(foe, 'mark')).toHaveLength(0);
  });
});

describe('chat', () => {
  it('team chat reaches the team, all chat everyone; text is cleaned and rate limited', async () => {
    const { list, team } = await room(4);
    const [a, ...rest] = list as [BotClient, ...BotClient[]];
    const mate = rest.find((b) => team(b) === team(a))!;
    const foe = rest.find((b) => team(b) !== team(a))!;
    a.send({ t: 'chat', text: 'push  mid‮ now', team: true });
    await until(() => of(mate, 'chat').length === 1, 2000, 'team chat');
    expect(of(mate, 'chat')[0]).toMatchObject({
      from: a.playerId,
      text: 'push mid now',
      team: true,
    });
    a.send({ t: 'chat', text: 'gg', team: false });
    await until(() => of(foe, 'chat').length === 1, 2000, 'all chat');
    expect(of(foe, 'chat')[0]!.text).toBe('gg');
    // Flooding: the burst runs out and the sender is told why.
    for (let i = 0; i < 6; i++) a.send({ t: 'chat', text: `spam ${i}`, team: false });
    await until(() => a.results.some((r) => r.action === 'chat' && !r.ok), 2000, 'slow down');
  });

  it('the gate refuses floods and repeats; cleanChat strips control characters', () => {
    const g = new ChatGate();
    expect(g.allow('hi', 0)).toBeNull();
    expect(g.allow('hi', 10)).toBeNull();
    expect(g.allow('hi', 20)).toBe('no repeats');
    expect(g.allow('a', 30)).toBeNull();
    expect(g.allow('b', 40)).toBeNull();
    expect(g.allow('c', 50)).toBe('slow down');
    expect(g.allow('c', 3000)).toBeNull();
    expect(cleanChat('\u0007hey‏  you ')).toBe('hey you');
  });
});

describe('reports', () => {
  it('a report is acknowledged once per target per match', async () => {
    const { list } = await room(2);
    const [a, b] = list as [BotClient, BotClient];
    await wait(500); // the match starts (limits reset per match)
    a.send({ t: 'report', target: b.playerId, reason: 'cheating' });
    await until(() => a.results.some((r) => r.action === 'report'), 2000, 'report result');
    expect(a.results.find((r) => r.action === 'report')!.ok).toBe(true);
    a.send({ t: 'report', target: b.playerId, reason: 'abuse' });
    await until(() => a.results.filter((r) => r.action === 'report').length === 2, 2000, 'second');
    expect(a.results.filter((r) => r.action === 'report')[1]).toMatchObject({
      ok: false,
      reason: 'already reported this match',
    });
  });
});

describe('vote kick', () => {
  it('needs a majority of the team; the kicked player stays off the server', async () => {
    const { url, list, s, team } = await room(6);
    const t0 = list.filter((b) => team(b) === 0);
    expect(t0).toHaveLength(3);
    const [starter, voter, target] = t0 as [BotClient, BotClient, BotClient];
    // Fresh joiners can't start votes.
    starter.send({ t: 'votekick', target: target.playerId, yes: true });
    await until(() => starter.results.some((r) => r.action === 'votekick'), 2000, 'refusal');
    expect(starter.results.find((r) => r.action === 'votekick')!.reason).toMatch(/play a minute/);
    // Pretend everyone has played a while.
    for (const c of (
      s as unknown as { clients: Map<number, { joinedAt: number }> }
    ).clients.values())
      c.joinedAt -= 120_000;
    starter.send({ t: 'votekick', target: target.playerId, yes: true });
    await until(
      () => of(voter, 'votekick').some((m) => m.target === target.playerId),
      2000,
      'vote open',
    );
    expect(of(voter, 'votekick').at(-1)).toMatchObject({ yes: 1, needed: kickVotesNeeded(3) });
    // An enemy can't vote on our teammate.
    const foe = list.find((b) => team(b) === 1)!;
    foe.send({ t: 'votekick', target: target.playerId, yes: true });
    voter.send({ t: 'votekick', target: target.playerId, yes: true });
    await until(() => target.stats.rejects.some((r) => r.includes('team vote')), 3000, 'kicked');
    // Coming back is refused for a while.
    const again = new BotClient({ url, name: 'Again', passive: true });
    bots.push(again);
    await expect(again.connect()).rejects.toThrow(/vote-kicked/);
  });

  it('votes fail when enough people say no or time runs out', () => {
    const v = new KickVotes();
    expect(v.start(0, 1, 2, 2, 120_000, 0)).toMatch(/needs 3 people/);
    expect(typeof v.start(0, 1, 2, 5, 120_000, 0)).toBe('object');
    expect(kickVotesNeeded(5)).toBe(3);
    v.cast(0, 3, false);
    v.cast(0, 4, false);
    expect(v.check(0, 5, 1000)).toBe('fail'); // 1 yes + at most 1 more < 3
    expect(v.start(0, 1, 2, 5, 120_000, 2000)).toMatch(/wait/);
    expect(typeof v.start(0, 3, 2, 5, 120_000, 2000)).toBe('object');
    expect(v.check(0, 5, 50_000)).toBe('fail');
  });
});

describe('voice signalling', () => {
  it('teammates with voice on learn about each other; offers are relayed only within the team', async () => {
    const { list, team } = await room(4);
    const [a, ...rest] = list as [BotClient, ...BotClient[]];
    const mate = rest.find((b) => team(b) === team(a))!;
    const foe = rest.find((b) => team(b) !== team(a))!;
    a.send({ t: 'voice', on: true });
    mate.send({ t: 'voice', on: true });
    foe.send({ t: 'voice', on: true });
    await until(
      () => of(a, 'voicePeers').some((m) => m.peers.includes(mate.playerId)),
      2000,
      'peers',
    );
    expect(of(a, 'voicePeers').at(-1)!.peers).toEqual([mate.playerId]);
    a.send({ t: 'rtc', to: mate.playerId, kind: 'offer', data: '{"sdp":"x"}' });
    a.send({ t: 'rtc', to: foe.playerId, kind: 'offer', data: '{"sdp":"y"}' });
    await until(() => of(mate, 'rtc').length === 1, 2000, 'relayed offer');
    expect(of(mate, 'rtc')[0]).toMatchObject({
      from: a.playerId,
      kind: 'offer',
      data: '{"sdp":"x"}',
    });
    await wait(300);
    expect(of(foe, 'rtc')).toHaveLength(0);
    // Turning voice off removes you from your teammates' peers.
    mate.send({ t: 'voice', on: false });
    await until(() => of(a, 'voicePeers').at(-1)!.peers.length === 0, 2000, 'peer gone');
  });
});
