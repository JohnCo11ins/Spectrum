/**
 * Browser-hosted match test (Sprint 10): the built client, the signalling relay (its Node copy)
 * and two headless Chromium pages. The first player presses Host a match: the game server
 * starts in a Web Worker in their tab. The second opens the invite link and connects over a
 * WebRTC data channel. Checks both are in the match and all-chat flows both ways.
 * Saves screenshots to artifacts/.
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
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

// The relay: the same rules as the Cloudflare Worker, on Node.
const relay = spawn(
  process.execPath,
  ['--import', 'tsx', join(ROOT, 'packages/signal/src/devMain.ts')],
  { env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] },
);
const signal = await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('relay start timeout')), 20000);
  relay.stdout.on('data', (c) => {
    const m = /ws:\/\/localhost:(\d+)/.exec(c.toString());
    if (m) {
      clearTimeout(t);
      resolve(`ws://127.0.0.1:${m[1]}`);
    }
  });
});

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

// One browser per player, small low-quality windows: with software rendering, two pages in
// one browser share its GPU process and starve each other (WebRTC's SCTP then backs off for
// seconds at a time). Local addresses unmasked: mDNS names don't resolve across two browsers
// on one machine.
const browsers = [];
const launch = async () => {
  const b = await chromium.launch({
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--disable-features=WebRtcHideLocalIpsWithMdns',
    ],
  });
  browsers.push(b);
  return b;
};
const errors = [];
async function openPage(name, url) {
  const ctx = await (await launch()).newContext({ viewport: { width: 640, height: 360 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().startsWith('[host]'))
      console.log(`  [${name}] ${m.text().slice(0, 300)}`);
  });
  await page.goto(`${url}&quality=low`);
  await page.waitForFunction(() => window.__spectrum?.ready, null, { timeout: 60000 });
  return page;
}
const connected = (page, timeout) =>
  page.waitForFunction(() => window.__spectrum?.connected, null, { timeout });
// Play takes the pointer lock: a scripted click avoids a slow runner leaving Playwright waiting
// on a real mouse click into a locked pointer (see client-online-test.mjs).
const clickText = (page, text) => {
  const button = page.locator('#screens').getByRole('button', { name: text, exact: true }).first();
  return text === 'Play' ? button.dispatchEvent('click') : button.click();
};
async function say(page, text) {
  await page.keyboard.press('Enter');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}
const heard = (page, text) =>
  page.waitForFunction((t) => window.__spectrum.online.chat.some((l) => l.includes(t)), text, {
    timeout: 15000,
  });

let failed = false;
try {
  const q = `signal=${encodeURIComponent(signal)}&bots=4`;
  const host = await openPage('Host', `${origin}/?${q}&name=Hosty`);
  const hosting = host.waitForURL(/[?&]host=[A-Z2-9]{6}/, { timeout: 30000 });
  await clickText(host, 'Host a match');
  await hosting;
  const t0 = Date.now();
  await connected(host, 60000);
  check('host connected to the match in its own tab', true, `${Date.now() - t0} ms`);
  const invite = await host.locator('.fe-invite input').inputValue();
  check('invite link shown', /\?join=[A-Z2-9]{6}$/.test(invite), invite);
  await host.locator('.fe-invite .fe-status', { hasText: 'Waiting for friends' }).waitFor({
    timeout: 15000,
  });
  check('host registered with the relay', true);

  const t1 = Date.now();
  const friend = await openPage(
    'Friend',
    `${invite}&signal=${encodeURIComponent(signal)}&name=Buddy`,
  );
  await connected(friend, 60000);
  check('friend joined over WebRTC from the invite link', true, `${Date.now() - t1} ms`);
  await host.locator('.fe-invite .fe-status', { hasText: '1 friend connected' }).waitFor({
    timeout: 15000,
  });
  check('host sees the friend', true);

  for (const p of [host, friend]) await clickText(p, 'Play');
  await host.waitForTimeout(1500);
  const seen = await friend.evaluate(() => window.__spectrum.remotePlayers);
  check('friend sees the other players (host + bots)', seen >= 3, `${seen} remote players`);
  await say(host, 'hello from the host');
  await heard(friend, 'hello from the host');
  check('chat host → friend', true);
  await say(friend, 'hi from the friend');
  await heard(host, 'hi from the friend');
  check('chat friend → host', true);
  await friend.screenshot({ path: join(ART, 'host-friend.png') });
  await host.screenshot({ path: join(ART, 'host-host.png') });
  for (const b of browsers.splice(0)) await b.close();

  // Combat against the server in the tab: a hosted test range, aimed at the nearest dummy with
  // the chaingun held down. Hits and a kill must come back from the worker's server.
  // No bots here: the dummies are the targets, and on a two-core runner every extra animal the
  // software renderer draws takes CPU from the server worker in the same tab.
  const range = await openPage(
    'Range',
    `${origin}/?signal=${encodeURIComponent(signal)}&bots=0&name=Shooter&host=RNGTST&range=1&map=test_terrain&autofire=1`,
  );
  await connected(range, 60000);
  await clickText(range, 'Play');
  await range.evaluate(() => {
    setInterval(() => window.__spectrum.aimAtNearest(), 50);
    // Count damage numbers as they appear (they fade within a second).
    window.__dmgNumbers = 0;
    new MutationObserver((ms) => {
      for (const m of ms)
        for (const n of m.addedNodes) if (n.classList?.contains('hud-dmg')) window.__dmgNumbers++;
    }).observe(document.body, { childList: true });
  });
  const t2 = Date.now();
  await range
    .waitForFunction(() => document.querySelector('.hud-dmg'), null, { timeout: 30000 })
    .then(() => range.screenshot({ path: join(ART, 'host-range-hit.png') }))
    .catch(() => {});
  await range
    .waitForFunction(() => window.__spectrum.combat.kills >= 1, null, { timeout: 60000 })
    .catch(() => {});
  const c = await range.evaluate(() => window.__spectrum.combat);
  check('hosted match: shots hit', c.hits >= 3, `${c.hits} hits`);
  check(
    'hosted match: a kill registers',
    c.kills >= 1,
    `${c.kills} kill(s) in ${((Date.now() - t2) / 1000).toFixed(1)} s`,
  );
  const numbers = await range.evaluate(() => window.__dmgNumbers);
  check('damage numbers float over the target', numbers >= 3, `${numbers} shown`);
  await range.screenshot({ path: join(ART, 'host-range.png') });
} catch (e) {
  failed = true;
  console.error(e);
  for (const p of browsers.flatMap((b) => b.contexts()).flatMap((c) => c.pages()))
    console.error(
      JSON.stringify(
        await p.evaluate(() => ({
          url: location.search,
          conn: window.__spectrum?.connState,
          reject: window.__spectrum?.rejectReason,
          errors: window.__spectrum?.errors,
          screen: window.__spectrum?.ui.screen,
        })),
      ),
    );
} finally {
  for (const b of browsers) await b.close();
  relay.kill('SIGTERM');
  web.close();
}

if (errors.length) console.error(errors.join('\n'));
const bad = failed || errors.length > 0 || checks.some((c) => !c.ok);
console.log(bad ? 'host test FAILED' : 'host test passed');
process.exit(bad ? 1 : 0);
