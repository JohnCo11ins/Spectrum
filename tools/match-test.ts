/**
 * CTF match load test (Sprint 4). A full 32-player Capture the Flag match on
 * the built dedicated server: in-process bots fill the server and a few
 * networked BotClients (same CTF brain) take their slots, so the snapshot path
 * is measured at full size. Fails on the Gate thresholds.
 *
 *   npm run test:match                     # PR: 32 players, 90 s on Frostline
 *   MATCH_SOAK=1 npm run test:match        # nightly: a whole 20-minute match
 *
 *   MATCH_PLAYERS=64 MATCH_LAG=150 npm run test:match   # Sprint 7: 64 players, vehicles, 150 ms
 *
 * Env: MATCH_PLAYERS (32), MATCH_CLIENTS (networked, 6), MATCH_SECONDS, MATCH_SOAK, MAP,
 * MATCH_LAG (networked clients' latency in ms, default 60).
 */
import { appendFileSync } from 'node:fs';
import { BotClient } from '@spectrum/testkit';
import { netConfig } from '@spectrum/core';
import { Checks, sleep, spawnServer, writeArtifact } from './lib.js';

const soak = process.env.MATCH_SOAK === '1';
const players = Number(process.env.MATCH_PLAYERS ?? 32);
const clientCount = Number(process.env.MATCH_CLIENTS ?? 6);
const seconds = Number(process.env.MATCH_SECONDS ?? (soak ? 1260 : 90));
const map = process.env.MAP ?? 'ctf_frostline';
const lag = Number(process.env.MATCH_LAG ?? 60);
/**
 * Hours-long runs (Gate 4: 64 players for 4+ hours) judge stability: crashes, connections and
 * memory growth. Their tick and bandwidth figures are reported; the 10-minute runs gate those
 * (a long run on a shared runner would be judged on its noisiest minute).
 */
const long = seconds >= 1800;

/**
 * Budgets (TDD 8). The tick budget is judged on the server process's own CPU time per tick, so a
 * busy runner (the networked clients share it) doesn't fail the server. Wall-clock ticks must
 * still fit the 16.6 ms frame. 64-player matches have their own budget (owner decision, Sprint 7):
 * interest management, which would bring them under the 32-player one, is planned before launch.
 */
const LIMITS =
  players > 32
    ? {
        minTickRateFraction: 0.95,
        p99TickCpuMs: 7,
        p99TickMs: 1000 / 60,
        maxTickMs: 33,
        kbitPerPlayer: 384,
      }
    : {
        minTickRateFraction: 0.95,
        p99TickCpuMs: 4,
        p99TickMs: 1000 / 60,
        maxTickMs: 33,
        kbitPerPlayer: 256,
      };

const net = netConfig();
const c = new Checks();
console.log(`== CTF match: ${map}, ${players} players (${clientCount} networked), ${seconds}s`);
const server = await spawnServer({
  MAP: map,
  BOTS: String(players),
  MATCH_WARMUP: '5',
  // The server's own match length: MATCH_SECONDS is this test's duration, not one match's.
  MATCH_SECONDS: process.env.SERVER_MATCH_SECONDS ?? '1200',
});
let stopping = false;
let crashed = false;
void server.exited.then(() => (crashed = !stopping));

type Status = {
  heapUsedMB: number;
  rssMB: number;
  achievedTickRate: number;
  p99TickMs: number;
  p99TickCpuMs: number;
  avgTickCpuMs: number;
  maxTickMs: number;
  bytesOutPerSec: number;
  avgSnapshotBytes: number;
  players: number;
  bots: number;
  projectiles: number;
  kills: number;
  phase: string;
  captures: [number, number];
  matchesPlayed: number;
  flagTakes: number;
  structuresDestroyed: number;
  structuresRestored: number;
  vehicles: number;
  vehicleRiders: number;
  vehiclesSpawned: number;
  vehiclesDestroyed: number;
  roadkills: number;
};
const status: Status[] = [];
const clients = Array.from(
  { length: clientCount },
  (_, i) =>
    new BotClient({
      url: server.url,
      name: `Net${i + 1}`,
      behaviour: 'ctf',
      armor: (['Light', 'Medium', 'Heavy'] as const)[i % 3],
      conditions: { latencyMs: lag, jitterMs: lag >= 150 ? 20 : 10, loss: 0.005, seed: 300 + i },
    }),
);
let maxProjectiles = 0;
let maxRiders = 0;
/** Networked clients' prediction while driving: checks and corrections. */
const driving = clients.map(() => ({ ticks: 0, corrections: 0, last: 0 }));
const sampler = setInterval(() => {
  clients.forEach((b, i) => {
    const d = driving[i]!;
    const corr = b.prediction?.corrections ?? 0;
    if (b.sim?.veh) {
      d.ticks++;
      d.corrections += corr - d.last;
    }
    d.last = corr;
  });
}, 100);
try {
  await Promise.all(clients.map((b) => b.connect()));
  const t0 = Date.now();
  const end = t0 + seconds * 1000;
  let nextLog = t0 + 30_000;
  while (Date.now() < end && !crashed) {
    await sleep(Math.min(3000, end - Date.now()));
    if (crashed) break;
    const s: Status = await (await fetch(`http://127.0.0.1:${server.port}/status`)).json();
    status.push(s);
    maxProjectiles = Math.max(maxProjectiles, s.projectiles);
    maxRiders = Math.max(maxRiders, s.vehicleRiders);
    if (Date.now() >= nextLog) {
      nextLog += soak ? 60_000 : 30_000;
      console.log(
        `  ${Math.round((Date.now() - t0) / 1000)}s ${s.phase}: ${s.achievedTickRate.toFixed(1)} Hz, ` +
          `p99 ${s.p99TickMs.toFixed(2)} ms (cpu ${s.p99TickCpuMs.toFixed(2)}), ${s.players} players, ${s.projectiles} projectiles, ` +
          `${s.kills} kills, takes ${s.flagTakes}, caps ${s.captures.join('-')}, ` +
          `destroyed ${s.structuresDestroyed}, snapshot ${s.avgSnapshotBytes.toFixed(0)} B`,
      );
    }
  }
  const ok = status.slice(2); // skip start-up
  const minRate = Math.min(...ok.map((s) => s.achievedTickRate));
  const p99 = Math.max(...ok.map((s) => s.p99TickMs));
  const p99Cpu = Math.max(...ok.map((s) => s.p99TickCpuMs));
  const avgCpu = ok.reduce((a, s) => a + s.avgTickCpuMs, 0) / Math.max(1, ok.length);
  const maxTick = Math.max(...ok.map((s) => s.maxTickMs));
  const last = status[status.length - 1]!;
  const kbps = (Math.max(...ok.map((s) => s.bytesOutPerSec)) * 8) / 1000 / clientCount;
  const avgSnap = ok.reduce((a, s) => a + s.avgSnapshotBytes, 0) / Math.max(1, ok.length);
  const clientSnap =
    clients.reduce((a, b) => a + b.snapshotBytes / Math.max(1, b.stats.snapshots), 0) / clientCount;
  const row = {
    map,
    players,
    networked: clientCount,
    seconds,
    minTickRate: minRate,
    p99TickMs: p99,
    p99TickCpuMs: p99Cpu,
    avgTickCpuMs: avgCpu,
    maxTickMs: maxTick,
    maxProjectiles,
    kbitPerPlayer: kbps,
    avgSnapshotBytes: avgSnap,
    clientAvgSnapshotBytes: clientSnap,
    kills: last.kills,
    flagTakes: last.flagTakes,
    captures: last.captures,
    structuresDestroyed: last.structuresDestroyed,
    structuresRestored: last.structuresRestored,
    matchesPlayed: last.matchesPlayed,
    phase: last.phase,
    lagMs: lag,
    vehiclesSpawned: last.vehiclesSpawned,
    vehiclesDestroyed: last.vehiclesDestroyed,
    roadkills: last.roadkills,
    maxVehicleRiders: maxRiders,
    networkedDrivingSeconds: driving.reduce((a, d) => a + d.ticks, 0) / 10,
    networkedDrivingCorrections: driving.reduce((a, d) => a + d.corrections, 0),
  };
  console.log('  ' + JSON.stringify(row));

  const judge = (name: string, pass: boolean, detail: string) =>
    long ? c.info(name, `${detail}; gated by the 10-minute run`) : c.check(name, pass, detail);
  c.check('server did not crash', !crashed);
  c.check(
    'every networked client stayed connected',
    clients.every((b) => !b.stats.closedUnexpectedly && b.stats.rejects.length === 0),
  );
  c.check(`server held ${players} players`, last.players === players, `${last.players}`);
  c.check(
    `server held ${net.tickRate} Hz`,
    minRate >= net.tickRate * LIMITS.minTickRateFraction,
    `min ${minRate.toFixed(1)} Hz`,
  );
  judge(
    `tick CPU p99 under ${LIMITS.p99TickCpuMs} ms`,
    p99Cpu < LIMITS.p99TickCpuMs,
    `${p99Cpu.toFixed(2)} ms (average ${avgCpu.toFixed(2)} ms)`,
  );
  judge(
    `wall-clock tick p99 fits the ${LIMITS.p99TickMs.toFixed(1)} ms frame`,
    p99 < LIMITS.p99TickMs,
    `${p99.toFixed(2)} ms`,
  );
  judge(
    `no hitch over ${LIMITS.maxTickMs} ms`,
    maxTick < LIMITS.maxTickMs,
    `${maxTick.toFixed(1)} ms`,
  );
  judge(
    `downstream under ${LIMITS.kbitPerPlayer} kbit/s per player`,
    kbps < LIMITS.kbitPerPlayer,
    `${kbps.toFixed(0)} kbit/s, ${avgSnap.toFixed(0)} B/snapshot`,
  );
  c.check(
    'the match started',
    status.some((s) => s.phase === 'playing'),
  );
  c.check('players fought', last.kills > 0, `${last.kills} kills, ${maxProjectiles} projectiles`);
  if (long) {
    // Memory: heaps saw-tooth with garbage collection, so compare the lows. The lowest heap in
    // the last quarter of the run against the lowest after warm-up (second quarter).
    const q = Math.floor(ok.length / 4);
    const low = (from: number, to: number, k: 'heapUsedMB' | 'rssMB') =>
      Math.min(...ok.slice(from, to).map((s) => s[k]));
    const heapEarly = low(q, 2 * q, 'heapUsedMB');
    const heapLate = low(3 * q, ok.length, 'heapUsedMB');
    const rssEarly = low(q, 2 * q, 'rssMB');
    const rssLate = low(3 * q, ok.length, 'rssMB');
    c.check(
      'no memory growth: heap low in the last quarter within 25% of the second quarter',
      heapLate < heapEarly * 1.25,
      `${heapEarly.toFixed(1)} → ${heapLate.toFixed(1)} MB heap, ${rssEarly.toFixed(0)} → ${rssLate.toFixed(0)} MB resident`,
    );
    c.check(
      'matches kept cycling',
      last.matchesPlayed >= Math.floor(seconds / 1500),
      `${last.matchesPlayed} played`,
    );
  }
  if (soak) {
    c.check(
      'the match was contested (flag takes or a generator down)',
      last.flagTakes + last.structuresDestroyed > 0,
    );
    c.check('the match ran to its end', last.matchesPlayed >= 1);
  }
  writeArtifact(soak ? 'match-soak.json' : 'match-test.json', {
    limits: LIMITS,
    result: row,
    checks: c.results,
  });
  const table = [
    '| Players | Min Hz | p99 tick CPU | p99 tick wall | Max tick | Peak projectiles | kbit/s/player | Snapshot B | Kills | Takes | Caps | Gens down |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    `| ${players} | ${minRate.toFixed(1)} | ${p99Cpu.toFixed(2)} ms | ${p99.toFixed(2)} ms | ${maxTick.toFixed(1)} ms | ${maxProjectiles} | ${kbps.toFixed(0)} | ${avgSnap.toFixed(0)} | ${last.kills} | ${last.flagTakes} | ${last.captures.join('-')} | ${last.structuresDestroyed} |`,
  ].join('\n');
  writeArtifact(soak ? 'match-soak.md' : 'match-test.md', table + '\n');
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### CTF match\n\n${table}\n\n`);
  console.log('\n' + table);
} catch (e) {
  c.check('match ran', false, String(e));
} finally {
  clearInterval(sampler);
  for (const b of clients) b.close();
  stopping = true;
  server.proc.kill('SIGTERM');
  await server.exited;
}
if (!c.ok) {
  console.error('\nMATCH TEST FAILED');
  process.exit(1);
}
console.log('\nmatch test passed');
