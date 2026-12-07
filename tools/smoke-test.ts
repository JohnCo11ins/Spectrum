/**
 * Network smoke test (CI merge gate): headless server plus 4 bot clients at
 * 150 ms latency and 2% loss. Duration from SMOKE_SECONDS (CI uses 300).
 * Fails on crashes, refused connections, checksum mismatches, mispredictions,
 * starved snapshot streams or a server that can't hold its tick rate.
 */
import { BotClient } from '@spectrum/testkit';
import { netConfig } from '@spectrum/core';
import { Checks, sleep, spawnServer, writeArtifact } from './lib.js';

const seconds = Number(process.env.SMOKE_SECONDS ?? 30);
const botCount = Number(process.env.SMOKE_BOTS ?? 4);
const conditions = { latencyMs: 150, jitterMs: 10, loss: 0.02, seed: 7 };

const net = netConfig();
const server = await spawnServer({ MAP: 'test_terrain', STRUCTURES: '0' });
console.log(
  `smoke: server on ${server.port}, ${botCount} bots, ${seconds}s, ${JSON.stringify(conditions)}`,
);

const bots = Array.from(
  { length: botCount },
  (_, i) =>
    new BotClient({
      url: server.url,
      name: `Bot${i + 1}`,
      conditions: { ...conditions, seed: 7 + i },
    }),
);
const c = new Checks();
let crashed = false;
void server.exited.then(() => (crashed = !stopping));
let stopping = false;

try {
  await Promise.all(bots.map((b) => b.connect()));
  const statusSamples: {
    tick: number;
    achievedTickRate: number;
    maxTickMs: number;
    p99TickMs: number;
    players: number;
  }[] = [];
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end && !crashed) {
    await sleep(Math.min(5000, end - Date.now()));
    if (crashed) break;
    const s = await (await fetch(`http://127.0.0.1:${server.port}/status`)).json();
    statusSamples.push(s);
  }

  c.check('server did not crash', !crashed);
  for (const b of bots) {
    const s = b.stats;
    const expected = seconds * net.snapshotRate * (1 - conditions.loss);
    const rtt = s.rttMs.length ? s.rttMs.reduce((a, x) => a + x, 0) / s.rttMs.length : NaN;
    const name = b.welcome ? `bot ${b.welcome.playerId}` : 'bot';
    c.check(`${name} welcomed with matching terrain checksum`, s.welcomed && s.checksumOk);
    c.check(
      `${name} snapshot stream healthy`,
      s.snapshots >= expected * 0.85,
      `${s.snapshots} of ~${Math.round(expected)}`,
    );
    c.check(
      `${name} moved by the server from its inputs`,
      s.inputsSent > seconds * 50 && s.maxServerSpeed > 5,
      `${s.inputsSent} inputs, max ${(s.maxServerSpeed * 3.6).toFixed(0)} km/h`,
    );
    // Redundancy covers isolated losses; only bursts longer than the window mispredict.
    c.check(
      `${name} prediction agrees with server`,
      s.predictionChecks > seconds * 10 && s.corrections <= s.predictionChecks * 0.02,
      `${s.corrections} corrections in ${s.predictionChecks} checks, max ${s.maxCorrectionM.toFixed(2)} m`,
    );
    c.check(
      `${name} not disconnected`,
      !s.closedUnexpectedly && s.rejects.length === 0,
      s.rejects.join('; '),
    );
    c.check(
      `${name} RTT reflects emulated latency`,
      rtt > 140 && rtt < 260,
      `${rtt.toFixed(1)} ms`,
    );
    c.check(
      `${name} sees all players`,
      (b.lastSnapshot?.players.length ?? 0) === botCount - 1 && b.roster.size === botCount,
      `${b.lastSnapshot?.players.length ?? 0} others, roster ${b.roster.size}`,
    );
  }
  const minRate = Math.min(...statusSamples.slice(1).map((s) => s.achievedTickRate));
  const maxTick = Math.max(...statusSamples.map((s) => s.maxTickMs));
  const p99 = Math.max(...statusSamples.map((s) => s.p99TickMs));
  c.check(
    'server held tick rate',
    statusSamples.length < 2 || minRate >= net.tickRate * 0.95,
    `min ${minRate.toFixed(1)} Hz`,
  );
  // Budget from the TDD: < 4 ms per tick. Judged on p99 so one OS preemption on a shared CI
  // runner can't fail the gate; the max only has to stay below a visible hitch (2 frames).
  c.check('server tick p99 under budget (4 ms)', p99 < 4, `p99 ${p99.toFixed(2)} ms`);
  c.check('server never hitched (max < 33 ms)', maxTick < 33, `max ${maxTick.toFixed(2)} ms`);

  writeArtifact('smoke-report.json', {
    seconds,
    conditions,
    checks: c.results,
    status: statusSamples,
    bots: bots.map((b) => ({
      id: b.welcome?.playerId,
      ...b.stats,
      rttMs: undefined,
      rttSamples: b.stats.rttMs.length,
    })),
  });
} catch (e) {
  c.check('smoke test ran', false, String(e));
} finally {
  for (const b of bots) b.close();
  stopping = true;
  server.proc.kill('SIGTERM');
  const code = await server.exited;
  c.check('server shut down cleanly on SIGTERM', code === 0, `exit ${code}`);
}

if (!c.ok) {
  console.error(
    '\nSMOKE TEST FAILED\n--- server log tail ---\n' + server.logs.slice(-30).join('\n'),
  );
  process.exit(1);
}
console.log('\nsmoke test passed');
