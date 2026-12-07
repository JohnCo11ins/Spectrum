/**
 * Network test suite (Sprint 3). Fighting bots play on the built dedicated
 * server under emulated network conditions; every scenario reports prediction
 * corrections per minute, disc hit agreement, server tick time and bandwidth,
 * and fails on the Gate 2 thresholds.
 *
 *   npm run test:net                       # PR matrix: 8 bots, 40 s per scenario
 *   NET_SCENARIOS=lat150-loss2 npm run test:net
 *   NET_SOAK=1 npm run test:net            # nightly: 16 bots, 30 min, 150 ms + 2% loss
 *
 * Env: NET_BOTS, NET_SECONDS, NET_SCENARIOS (comma list), NET_SOAK, NET_SOAK_SECONDS.
 */
import { appendFileSync } from 'node:fs';
import {
  BotClient,
  PERFECT,
  StallProxy,
  type NetConditions,
  type StallConditions,
} from '@spectrum/testkit';
import { netConfig } from '@spectrum/core';
import { Checks, sleep, spawnServer, writeArtifact } from './lib.js';
import { binomCdf, wilson } from './stats.js';

interface Scenario {
  name: string;
  conditions: NetConditions;
  /** Gate scenarios must meet the rubber-banding and hit-agreement thresholds. */
  gate: boolean;
  /**
   * Run through the TCP stall proxy instead of the message emulator: what loss does to a
   * real WebSocket (head-of-line stalls), not to datagrams. Informational (not gated).
   */
  tcp?: StallConditions;
}

const J = 20; // jitter (ms) for every non-clean scenario
const MATRIX: Scenario[] = [
  { name: 'lat0', conditions: { latencyMs: 0, jitterMs: 0, loss: 0 }, gate: true },
  { name: 'lat80', conditions: { latencyMs: 80, jitterMs: J, loss: 0 }, gate: true },
  { name: 'lat150-loss1', conditions: { latencyMs: 150, jitterMs: J, loss: 0.01 }, gate: true },
  { name: 'lat150-loss2', conditions: { latencyMs: 150, jitterMs: J, loss: 0.02 }, gate: true },
  { name: 'lat150-loss5', conditions: { latencyMs: 150, jitterMs: J, loss: 0.05 }, gate: false },
  { name: 'lat250', conditions: { latencyMs: 250, jitterMs: J, loss: 0 }, gate: false },
  // WebSocket over a lossy link: one-way 75 ms each way = 150 ms round trip.
  {
    name: 'tcp150-loss1',
    conditions: PERFECT,
    gate: false,
    tcp: { latencyMs: 75, jitterMs: J / 2, loss: 0.01 },
  },
  {
    name: 'tcp150-loss2',
    conditions: PERFECT,
    gate: false,
    tcp: { latencyMs: 75, jitterMs: J / 2, loss: 0.02 },
  },
];
/** The CI and nightly matrix: TCP scenarios run only when named (NET_SCENARIOS). */
const DEFAULT = MATRIX.filter((s) => !s.tcp);

const soak = process.env.NET_SOAK === '1';
const botCount = Number(process.env.NET_BOTS ?? (soak ? 16 : 8));
const seconds = Number(
  soak ? (process.env.NET_SOAK_SECONDS ?? 1800) : (process.env.NET_SECONDS ?? 40),
);
const wanted = process.env.NET_SCENARIOS?.split(',').map((s) => s.trim());
const scenarios = soak
  ? [{ ...MATRIX.find((s) => s.name === 'lat150-loss2')!, name: 'soak-lat150-loss2' }]
  : wanted
    ? MATRIX.filter((s) => wanted.includes(s.name))
    : DEFAULT;

/** Thresholds (TDD "Network test suite"). */
/** Per-scenario significance level for the disc agreement test (see the check). */
const DISC_ALPHA = 0.01;
const LIMITS = {
  /** Unexplained corrections (not caused by knockback) per bot-minute, averaged. */
  mispredictionsPerMin: 3,
  /** Disc hits the shooter saw that the server confirmed. */
  discAgreement: 0.9,
  minTickRateFraction: 0.95,
  p99TickMs: 4,
};

const net = netConfig();
const c = new Checks();
interface Row {
  scenario: string;
  correctionsPerMin: number;
  mispredictionsPerMin: number;
  discAgreement: number;
  discPredictedDirect: number;
  discConfirmedDirect: number;
  gate: boolean;
  kills: number;
  minTickRate: number;
  p99TickMs: number;
  kbitPerPlayer: number;
}
const report: Row[] = [];

for (const sc of scenarios) {
  console.log(
    `\n== ${sc.name}: ${botCount} bots, ${seconds}s, ${JSON.stringify(sc.tcp ?? sc.conditions)}`,
  );
  const server = await spawnServer({ MAP: 'test_terrain', STRUCTURES: '0' });
  const proxy = sc.tcp ? new StallProxy(server.port, { ...sc.tcp, seed: 77 }) : null;
  const url = proxy ? `ws://127.0.0.1:${await proxy.listen()}` : server.url;
  let stopping = false;
  let crashed = false;
  void server.exited.then(() => (crashed = !stopping));
  const bots = Array.from(
    { length: botCount },
    (_, i) =>
      new BotClient({
        url,
        name: `Bot${i + 1}`,
        behaviour: 'fight',
        // Half the bots fight with discs only: enough disc hits to measure agreement.
        discOnly: i % 2 === 0,
        armor: (['Light', 'Medium', 'Heavy'] as const)[i % 3],
        conditions: { ...sc.conditions, seed: 101 + i },
      }),
  );
  const status: {
    achievedTickRate: number;
    p99TickMs: number;
    maxTickMs: number;
    bytesOutPerSec: number;
    kills: number;
  }[] = [];
  try {
    await Promise.all(bots.map((b) => b.connect()));
    const t0 = Date.now();
    const end = t0 + seconds * 1000;
    let nextLog = t0 + 60_000;
    while (Date.now() < end && !crashed) {
      await sleep(Math.min(5000, end - Date.now()));
      if (crashed) break;
      status.push(await (await fetch(`http://127.0.0.1:${server.port}/status`)).json());
      if (Date.now() >= nextLog) {
        nextLog += 60_000;
        const s = status[status.length - 1]!;
        console.log(
          `  ${((Date.now() - t0) / 60000).toFixed(0)} min: ${s.achievedTickRate.toFixed(1)} Hz, ` +
            `p99 ${s.p99TickMs.toFixed(2)} ms, ${s.kills} kills`,
        );
      }
    }
    const minutes = seconds / 60;
    const sum = (f: (b: BotClient) => number) => bots.reduce((a, b) => a + f(b), 0);
    const corrections = sum((b) => b.stats.corrections);
    const knock = sum((b) => b.stats.knockbackCorrections);
    const mispredictPerMin = (corrections - knock) / botCount / minutes;
    const worstPerMin = Math.max(
      ...bots.map((b) => (b.stats.corrections - b.stats.knockbackCorrections) / minutes),
    );
    const predicted = sum((b) => b.stats.discPredictedDirect);
    const confirmed = sum((b) => b.stats.discConfirmedDirect);
    const unpredicted = sum((b) => b.stats.discUnpredictedDirect);
    const targetDead = sum((b) => b.stats.discTargetDead);
    const agreement = predicted ? confirmed / predicted : NaN;
    const ok = status.slice(1);
    const minRate = Math.min(...ok.map((s) => s.achievedTickRate));
    const p99 = Math.max(...ok.map((s) => s.p99TickMs));
    const maxTick = Math.max(...ok.map((s) => s.maxTickMs));
    const kbps = (Math.max(...ok.map((s) => s.bytesOutPerSec)) * 8) / 1000 / botCount;
    const last = status[status.length - 1];
    const row = {
      scenario: sc.name,
      gate: sc.gate,
      conditions: sc.conditions,
      bots: botCount,
      seconds,
      correctionsPerMin: corrections / botCount / minutes,
      mispredictionsPerMin: mispredictPerMin,
      worstBotMispredictionsPerMin: worstPerMin,
      maxCorrectionM: Math.max(...bots.map((b) => b.stats.maxCorrectionM)),
      discPredictedDirect: predicted,
      discConfirmedDirect: confirmed,
      discUnpredictedDirect: unpredicted,
      discTargetDead: targetDead,
      discAgreement: agreement,
      discAgreementCI95: wilson(confirmed, predicted),
      hitscanHitRate:
        sum((b) => b.stats.hitscanHits) /
        Math.max(
          1,
          sum((b) => b.stats.hitscanShots),
        ),
      kills: last?.kills ?? 0,
      minTickRate: minRate,
      p99TickMs: p99,
      maxTickMs: maxTick,
      kbitPerPlayer: kbps,
      inputLossPermille: sum((b) => b.stats.serverInputLossPermille) / botCount,
    };
    report.push(row);
    const dis = bots.flatMap((b) => b.disagreements);
    if (dis.length) console.log('  disagreements:', JSON.stringify(dis));
    console.log(
      `  corrections/min ${row.correctionsPerMin.toFixed(2)} (mispredictions ${mispredictPerMin.toFixed(2)}, ` +
        `worst bot ${worstPerMin.toFixed(2)}), disc agreement ${(agreement * 100).toFixed(1)}% ` +
        `(${confirmed}/${predicted}, ${unpredicted} unpredicted, ${targetDead} target already dead), ` +
        `${row.kills} kills, ` +
        `${kbps.toFixed(0)} kbit/s per player`,
    );

    c.check(`${sc.name}: server did not crash`, !crashed);
    c.check(
      `${sc.name}: all bots stayed connected`,
      bots.every((b) => !b.stats.closedUnexpectedly && b.stats.rejects.length === 0),
    );
    c.check(
      `${sc.name}: server held ${net.tickRate} Hz`,
      minRate >= net.tickRate * LIMITS.minTickRateFraction,
      `min ${minRate.toFixed(1)} Hz`,
    );
    c.check(
      `${sc.name}: tick p99 under ${LIMITS.p99TickMs} ms`,
      p99 < LIMITS.p99TickMs,
      `${p99.toFixed(2)} ms`,
    );
    c.check(`${sc.name}: bots fought`, row.kills > 0 && predicted > 0, `${row.kills} kills`);
    if (sc.gate) {
      c.check(
        `${sc.name}: no rubber-banding (≤ ${LIMITS.mispredictionsPerMin} mispredictions/min)`,
        mispredictPerMin <= LIMITS.mispredictionsPerMin,
        `${mispredictPerMin.toFixed(2)}/min`,
      );
      // Fail only on evidence: a one-sided binomial test that the true rate is below 90%.
      // A short PR run sees 10-30 disc hits, where one unlucky miss would flap a fixed cut-off.
      // Alpha 0.01 per scenario: five gate scenarios at 0.05 each would fail a healthy build
      // about one run in four (Bonferroni: 5 × 0.01 ≈ 5% for the whole suite).
      const pValue = binomCdf(confirmed, predicted, LIMITS.discAgreement);
      const [lo, hi] = wilson(confirmed, predicted);
      c.check(
        `${sc.name}: disc hits register as seen (not significantly below ${LIMITS.discAgreement * 100}%)`,
        predicted >= 5 && pValue >= DISC_ALPHA,
        `${confirmed}/${predicted} = ${(agreement * 100).toFixed(1)}%, 95% CI ${(lo * 100).toFixed(0)}-${(hi * 100).toFixed(0)}%, p=${pValue.toFixed(3)}`,
      );
    }
  } catch (e) {
    c.check(`${sc.name}: ran`, false, String(e));
  } finally {
    for (const b of bots) b.close();
    if (proxy) console.log(`  tcp stalls: ${proxy.stalls}`);
    proxy?.close();
    stopping = true;
    server.proc.kill('SIGTERM');
    await server.exited;
  }
}

writeArtifact(soak ? 'net-soak.json' : 'net-suite.json', {
  limits: LIMITS,
  scenarios: report,
  checks: c.results,
});
const tableRows = [
  '| Scenario | Corrections/min | Mispredictions/min | Disc agreement | Kills | Min Hz | p99 tick | kbit/s/player |',
  '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ...report.map((r) => {
    const x = r;
    return `| ${x.scenario} | ${x.correctionsPerMin.toFixed(2)} | ${x.mispredictionsPerMin.toFixed(2)} | ${(x.discAgreement * 100).toFixed(1)}% (${x.discPredictedDirect}) | ${x.kills} | ${x.minTickRate.toFixed(1)} | ${x.p99TickMs.toFixed(2)} ms | ${x.kbitPerPlayer.toFixed(0)} |`;
  }),
].join('\n');
const gateRows = report.filter((r) => r.gate);
const pk = gateRows.reduce((a, r) => a + r.discConfirmedDirect, 0);
const pn = gateRows.reduce((a, r) => a + r.discPredictedDirect, 0);
const [plo, phi] = wilson(pk, pn);
const pooled = pn
  ? `\nDisc hit agreement, pooled over gate scenarios (≤ 150 ms, ≤ 2% loss): ${pk}/${pn} = ${((100 * pk) / pn).toFixed(1)}% (95% CI ${(plo * 100).toFixed(1)}-${(phi * 100).toFixed(1)}%)\n`
  : '';
const table = tableRows + pooled;
writeArtifact(soak ? 'net-soak.md' : 'net-suite.md', table + '\n');
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### Network ${soak ? 'soak' : 'suite'}\n\n${table}\n\n`,
  );
console.log('\n' + table);
if (!c.ok) {
  console.error('\nNETWORK SUITE FAILED');
  process.exit(1);
}
console.log('\nnetwork suite passed');
