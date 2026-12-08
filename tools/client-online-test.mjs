/**
 * Online client test (Sprint 8): the built services, a built game server that requires join
 * tickets, and two headless Chromium pages with fake microphones. Checks the whole path a
 * player takes: guest sign-in, a party, quick play by the leader, the member following, both
 * connecting with tickets onto one team, team chat between them and a voice connection.
 * Saves screenshots to artifacts/.
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = new URL('..', import.meta.url).pathname;
const DIST = join(ROOT, 'packages/client/dist');
const ART = join(ROOT, 'artifacts');
mkdirSync(ART, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const web = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let path = normalize(join(DIST, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!path.startsWith(DIST) || !existsSync(path)) path = join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' });
  res.end(readFileSync(path));
});
await new Promise((r) => web.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${web.address().port}`;

const freePort = () =>
  new Promise((resolve) => {
    const s = netServer().listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });

const procs = [];
const logs = [];
function start(entry, env, ready) {
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', entry], {
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  procs.push(p);
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${entry}: start timeout`)), 20000);
    p.stdout.on('data', (c) => {
      for (const line of c.toString().split('\n').filter(Boolean)) {
        logs.push(line);
        try {
          if (JSON.parse(line).msg === ready) {
            clearTimeout(t);
            resolve();
          }
        } catch {}
      }
    });
  });
}

const servicesPort = await freePort();
const gamePort = await freePort();
const services = `http://127.0.0.1:${servicesPort}`;
await start(
  join(ROOT, 'packages/services/dist/services.mjs'),
  { PORT: String(servicesPort), DB_PATH: ':memory:', NODE_ENV: 'test' },
  'services listening',
);
await start(
  join(ROOT, 'packages/server/dist/server.mjs'),
  {
    PORT: String(gamePort),
    SERVICES_URL: services,
    SERVICES_KEY: 'dev-fleet-key',
    SERVER_NAME: 'Online Test',
    MAP: 'ctf_frostline',
    REGION: 'us-east',
    PUBLIC_ADDRESS: `ws://127.0.0.1:${gamePort}`,
    REQUIRE_TICKET: '1',
  },
  'server started',
);

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
const errors = [];
async function openPage(name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  // Team voice on from the start (the fake microphone answers the permission prompt).
  await ctx.addInitScript(
    `localStorage.setItem('spectrum.settings', JSON.stringify({ voice: true, name: ${JSON.stringify(name)} }));`,
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) console.log(`  ${name} → ${f.url().replace(origin, '')}`);
  });
  await page.goto(`${origin}/?services=${encodeURIComponent(services)}&name=${name}`);
  await page.waitForFunction(() => window.__spectrum?.ready, null, { timeout: 60000 });
  return page;
}
// In the match: connected, and the server's map (Frostline, sized for its 64 slots) loaded in
// place of the menu's.
const inMatch = (page, timeout) =>
  page.waitForFunction(
    () => window.__spectrum?.connected && window.__spectrum.map === 'ctf_frostline@64',
    null,
    { timeout },
  );
const debugOf = (page) => page.evaluate(() => window.__spectrum.online);
async function clickText(page, text) {
  const t0 = Date.now();
  try {
    const button = page
      .locator('#screens')
      .getByRole('button', { name: text, exact: true })
      .first();
    // Play takes the pointer lock: on a slow runner (10 fps) a real mouse click into a locked
    // pointer can leave Playwright waiting long after the click worked. A scripted click starts
    // the match the same way (without the lock, which the test doesn't need).
    if (text === 'Play') await button.dispatchEvent('click', undefined, { timeout: 30000 });
    else await button.click({ timeout: 30000 });
  } catch (e) {
    // Diagnostics for a click that never completes: is the page's main thread responsive?
    const name = await page
      .evaluate(() => window.__spectrum?.online && document.title)
      .catch(() => '?');
    const probe = await Promise.race([
      page
        .evaluate(() => ({
          screen: window.__spectrum.ui.screen,
          fps: window.__spectrum.fps,
          frames: window.__spectrum.frames,
          focus: document.hasFocus(),
          lock: !!document.pointerLockElement,
          active: document.activeElement?.tagName,
        }))
        .then((r) => JSON.stringify(r)),
      new Promise((r) => setTimeout(() => r('main thread unresponsive for 10 s'), 10000)),
    ]);
    console.error(`click "${text}" failed after ${Date.now() - t0} ms (${name}): ${probe}`);
    await page
      .screenshot({ path: join(ART, `online-click-${text}-${Date.now()}.png`), timeout: 10000 })
      .catch(() => {});
    throw e;
  }
  const ms = Date.now() - t0;
  if (ms > 3000) console.log(`  (click "${text}" took ${ms} ms)`);
}

async function signIn(page) {
  await clickText(page, 'Play online');
  await clickText(page, 'Play as guest');
  await page.locator('.ol-who', { hasText: 'Signed in as' }).waitFor({ timeout: 10000 });
}

let failed = false;
try {
  const a = await openPage('Leader');
  const b = await openPage('Member');
  const t0 = Date.now();
  await signIn(a);
  await serverListed(a);
  await clickText(a, 'New party');
  const code = (await a.locator('.ol-codeShow').textContent({ timeout: 10000 })).trim();
  check('party created', /^[A-Z0-9]{6}$/.test(code), code);
  await a.screenshot({ path: join(ART, 'online-menu.png') });

  await signIn(b);
  await b.fill('.ol-code', code);
  await clickText(b, 'Join party');
  await a.locator('.ol-party', { hasText: 'Member' }).waitFor({ timeout: 10000 });
  check('member joined the party', true);

  // The leader quick-plays; the page reloads onto the server and connects with a ticket.
  const ticketed = a.waitForURL(/[?&]server=/, { timeout: 60000 });
  await clickText(a, 'Quick play');
  await ticketed;
  const tTicket = Date.now();
  await inMatch(a, 120000);
  check('leader connected with a ticket', true, new URL(a.url()).searchParams.get('server'));
  // Exit criterion: sign-in to match start under 60 s, including forming the party. Two
  // parts, reported apart: the online flow (sign-in, party, quick play, ticket) and loading
  // the game page onto the server and its map.
  const flow = (tTicket - t0) / 1000;
  const load = (Date.now() - tTicket) / 1000;
  // 5 s locally, 14 s on a two-core CI runner: the limit catches a regression, not noise.
  check(
    'online flow (sign-in, party, quick play, ticket) under 30 s',
    flow < 30,
    `${flow.toFixed(1)} s`,
  );
  check(
    'sign-in to match start under 60 s',
    flow + load < 60,
    `${(flow + load).toFixed(1)} s: flow ${flow.toFixed(1)} s + page load ${load.toFixed(1)} s`,
  );
  // The member's party poll follows the leader within a few seconds.
  await inMatch(b, 60000);
  check('member followed the leader', true);
  const [da, db] = [await debugOf(a), await debugOf(b)];
  check('party on one team', da.team === db.team && da.team >= 0, `${da.team} / ${db.team}`);

  // Team chat from the leader reaches the member.
  for (const p of [a, b]) await clickText(p, 'Play');
  await a.keyboard.press('KeyY');
  await a.keyboard.type('hello team');
  await a.keyboard.press('Enter');
  await b.waitForFunction(
    () => window.__spectrum.online.chat.some((l) => l.includes('hello team')),
    null,
    { timeout: 10000 },
  );
  check('team chat delivered', true);

  // Voice: the two teammates connect to each other (signalling relayed by the game server).
  let voice = 'none';
  try {
    await a.waitForFunction(
      () => Object.values(window.__spectrum.online.voice).includes('connected'),
      null,
      { timeout: 20000 },
    );
    voice = 'connected';
  } catch {
    voice = JSON.stringify((await debugOf(a)).voice);
  }
  check('voice connected between teammates', voice === 'connected', voice);
  await b.screenshot({ path: join(ART, 'online-chat.png') });
} catch (e) {
  failed = true;
  console.error(e);
  for (const p of browser.contexts().flatMap((c) => c.pages()))
    console.error(
      JSON.stringify(
        await p.evaluate(() => ({
          online: window.__spectrum?.online,
          screen: window.__spectrum?.ui.screen,
          conn: window.__spectrum?.connState,
        })),
      ),
    );
} finally {
  await browser.close();
  for (const p of procs) p.kill('SIGTERM');
  web.close();
}

async function serverListed(page) {
  await page.locator('tr[data-server]', { hasText: 'Online Test' }).waitFor({ timeout: 15000 });
  check('server listed in the browser', true);
}

if (errors.length) console.error(errors.join('\n'));
const bad = failed || errors.length > 0 || checks.some((c) => !c.ok);
if (bad) console.error(logs.slice(-30).join('\n'));
console.log(bad ? 'online test FAILED' : 'online test passed');
process.exit(bad ? 1 : 0);
