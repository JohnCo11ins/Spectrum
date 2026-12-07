/**
 * Client performance budgets (TDD 8), enforced in CI from Sprint 5.
 *
 * Builds nothing: run `npm run build` first. Serves the built client, starts
 * the dedicated server on Frostline with 31 bots (32 players with the
 * client), and flies the benchmark path at the chosen quality tier, recording
 * every frame. Fails when a budget is broken:
 *
 *   draw calls (max)            < 1,500
 *   visible triangles (max)     < 3,000,000
 *   frame logic (p95)           < 4 ms on the recommended spec (CI scales it, see below)
 *   JS heap (peak)              < 600 MB
 *   initial download            < 25 MB (every byte fetched before the first frame)
 *
 * GPU frame time needs a real GPU: CI runners render in software, so it is
 * recorded on the owner's machine instead (OWNER_ACTIONS.md, Gate 3). Frame
 * logic is measured, but a shared CI core is slower than the recommended
 * spec and shares it with software rendering, so the CI limit is
 * PERF_LOGIC_MS (default 6 ms; about 1.4 ms measured) and the 4 ms target is
 * checked on real hardware with the same tool (PERF_LOGIC_MS=4).
 *
 *   npm run test:perf                       # High tier, 60 s flythrough
 *   PERF_TIER=epic PERF_SECONDS=90 npm run test:perf
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = new URL('..', import.meta.url).pathname;
const DIST = join(ROOT, 'packages/client/dist');
const ART = join(ROOT, 'artifacts');
mkdirSync(ART, { recursive: true });

const TIER = process.env.PERF_TIER ?? 'high';
const SECONDS = Number(process.env.PERF_SECONDS ?? 60);
const BOTS = Number(process.env.PERF_BOTS ?? 31);
const BUDGET = {
  drawCalls: 1500,
  triangles: 3_000_000,
  logicMs: Number(process.env.PERF_LOGIC_MS ?? 6),
  heapMB: 600,
  downloadMB: 25,
};

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('No client build: run `npm run build` first.');
  process.exit(1);
}
const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
};
const web = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let path = normalize(join(DIST, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!path.startsWith(DIST) || !existsSync(path)) path = join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' });
  res.end(readFileSync(path));
});
await new Promise((r) => web.listen(0, '127.0.0.1', r));

const server = spawn(process.execPath, [join(ROOT, 'packages/server/dist/server.mjs')], {
  env: { ...process.env, PORT: '0', MAP: 'ctf_frostline', BOTS: String(BOTS), MATCH_WARMUP: '2' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const gamePort = await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('server did not start')), 30000);
  server.stdout.on('data', (c) => {
    for (const line of c.toString().split('\n')) {
      try {
        const j = JSON.parse(line);
        if (j.msg === 'server started') {
          clearTimeout(t);
          resolve(j.port);
        }
      } catch {
        /* not JSON */
      }
    }
  });
});

const results = [];
let failed = 0;
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
};

const browser = await chromium.launch({
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--enable-precise-memory-info',
    '--disable-renderer-backgrounding',
  ],
});
let summary = null;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  let bytes = 0;
  let firstFrame = false;
  page.on('response', async (r) => {
    if (firstFrame) return;
    try {
      const len = Number(r.headers()['content-length']) || (await r.body()).length;
      bytes += len;
    } catch {
      /* redirects, aborted */
    }
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const url =
    `http://127.0.0.1:${web.address().port}/?server=ws://127.0.0.1:${gamePort}` +
    `&name=Bench&nooverlay=1&quality=${TIER}&flythrough=${SECONDS}`;
  await page.goto(url);
  await page.waitForFunction(() => window.__spectrum?.ready, null, { timeout: 90000 });
  firstFrame = true;
  const downloadMB = bytes / 1048576;
  // The path follows real time, so the run takes about SECONDS however slow the frames are.
  await page
    .waitForFunction(() => window.__spectrum?.perf?.done, null, {
      timeout: (SECONDS * 2 + 120) * 1000,
      polling: 1000,
    })
    .catch(async (e) => {
      const p = await page.evaluate(() => ({
        progress: window.__spectrum?.perf?.progress,
        frames: window.__spectrum?.perf?.frames,
        fps: window.__spectrum?.fps,
      }));
      throw new Error(`${String(e).split('\n')[0]} (flythrough ${JSON.stringify(p)})`);
    });
  summary = await page.evaluate(() => window.__spectrum.perf);
  const state = await page.evaluate(() => ({
    remote: window.__spectrum.remotePlayers,
    fps: window.__spectrum.fps,
  }));
  await page.screenshot({ path: join(ART, `perf-${TIER}.png`) });
  console.log(
    `\n${TIER} tier, ${SECONDS} s flythrough, ${state.remote} other players, ${summary.frames} frames`,
  );
  check(
    'draw calls under budget',
    summary.drawCallsMax < BUDGET.drawCalls,
    `max ${summary.drawCallsMax}, p95 ${summary.drawCallsP95} (budget ${BUDGET.drawCalls})`,
  );
  check(
    'visible triangles under budget',
    summary.trianglesMax < BUDGET.triangles,
    `max ${(summary.trianglesMax / 1e6).toFixed(2)} M, p95 ${(summary.trianglesP95 / 1e6).toFixed(2)} M (budget 3 M)`,
  );
  check(
    'frame logic under budget',
    summary.logicMsP95 < BUDGET.logicMs,
    `p95 ${summary.logicMsP95.toFixed(2)} ms, median ${summary.logicMsMedian.toFixed(2)} ms (limit ${BUDGET.logicMs} ms here; 4 ms on the recommended spec)`,
  );
  check(
    'JS heap under budget',
    summary.heapMB > 0 && summary.heapMB < BUDGET.heapMB,
    `peak ${summary.heapMB.toFixed(0)} MB (budget ${BUDGET.heapMB} MB)`,
  );
  check(
    'initial download under budget',
    downloadMB < BUDGET.downloadMB,
    `${downloadMB.toFixed(2)} MB before the first frame (budget ${BUDGET.downloadMB} MB)`,
  );
  // Enough frames for the p95 numbers to mean something (one a second at least).
  check('enough frames sampled', summary.frames >= SECONDS, `${summary.frames} frames`);
  check('players in view', state.remote >= Math.min(BOTS, 8), `${state.remote} remote players`);
  check('no runtime errors', errors.length === 0, errors.slice(0, 3).join(' | ') || 'none');
  summary = { ...summary, downloadMB, tier: TIER, seconds: SECONDS, remotePlayers: state.remote };
} catch (e) {
  check('perf run completed', false, String(e).split('\n')[0]);
} finally {
  await browser.close();
  server.kill();
  web.close();
}

writeFileSync(join(ART, `perf-${TIER}.json`), JSON.stringify({ summary, results }, null, 2));
if (process.env.GITHUB_STEP_SUMMARY && summary) {
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    [
      `### Client performance (${TIER}, ${SECONDS} s flythrough, 32 players)`,
      '',
      '| Metric | Value | Budget |',
      '| --- | --- | --- |',
      `| Draw calls (max / p95) | ${summary.drawCallsMax} / ${summary.drawCallsP95} | 1,500 |`,
      `| Triangles (max) | ${(summary.trianglesMax / 1e6).toFixed(2)} M | 3 M |`,
      `| Frame logic p95 (CI core) | ${summary.logicMsP95?.toFixed(2)} ms | ${BUDGET.logicMs} ms (4 ms on the recommended spec) |`,
      `| JS heap peak | ${summary.heapMB?.toFixed(0)} MB | 600 MB |`,
      `| Initial download | ${summary.downloadMB?.toFixed(2)} MB | 25 MB |`,
      '',
    ].join('\n'),
  );
}
console.log(failed ? '\nPERF BUDGET FAILED' : '\nperf budgets passed');
process.exit(failed ? 1 : 0);
