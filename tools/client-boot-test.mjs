/**
 * Client boot test (CI merge gate): serves the built client, starts the built
 * headless server, opens two headless Chromium pages, and checks the game
 * renders, connects, verifies the map checksum, shows the other player and
 * runs the player controller with server-checked prediction. Then drives the
 * offline client down the route map's Ridge at speed. Saves screenshots to artifacts/.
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

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.map': 'application/json',
};
const web = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let path = normalize(join(DIST, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!path.startsWith(DIST) || !existsSync(path)) path = join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' });
  res.end(readFileSync(path));
});
await new Promise((r) => web.listen(0, '127.0.0.1', r));
const webPort = web.address().port;

const serverLog = [];
const servers = [];
const startServer = (env = {}) => {
  const server = spawn(process.execPath, [join(ROOT, 'packages/server/dist/server.mjs')], {
    env: { ...process.env, PORT: '0', ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  servers.push(server);
  server.stdout.on('data', (c) => serverLog.push(...c.toString().split('\n').filter(Boolean)));
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server start timeout')), 15000);
    server.stdout.on('data', (c) => {
      for (const line of c.toString().split('\n')) {
        try {
          const j = JSON.parse(line);
          if (j.msg === 'server started') {
            clearTimeout(t);
            resolve(j.port);
          }
        } catch {}
      }
    });
  });
};
const gamePort = await startServer();

let failed = false;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed = true;
};

// One browser per client, like separate players' machines: a shared browser also
// shares one GPU process, and with software rendering one page's shader compile
// starves the other.
const browsers = [];
const launch = async () => {
  const b = await chromium.launch({
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  });
  browsers.push(b);
  return b;
};
try {
  const url = (name, port = gamePort) =>
    `http://127.0.0.1:${webPort}/?server=ws://127.0.0.1:${port}&name=${name}&nooverlay=1`;
  const consoleErrors = [];
  const pages = [];
  const describe = (page) =>
    page.evaluate(() => {
      const d = window.__spectrum;
      return d ? JSON.stringify({ ...d, flags: undefined }) : 'no debug handle';
    });
  const openClient = async (name, extra = '') => {
    // Small, low-quality windows: two software-rendered clients share the CI runner's CPU.
    const ctx = await (await launch()).newContext({ viewport: { width: 640, height: 360 } });
    const page = await ctx.newPage();
    page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
    page.on('pageerror', (e) => consoleErrors.push(String(e)));
    await page.goto(url(name) + '&quality=low' + extra);
    pages.push(page);
    return page;
  };
  const waitFor = async (page, label, fn, timeout) => {
    try {
      await page.waitForFunction(fn, null, { timeout });
    } catch (e) {
      throw new Error(
        `${label}: ${e.message}\n  page state: ${await describe(page)}\n  console: ${consoleErrors.join(' | ')}` +
          `\n  server log:\n    ${serverLog.slice(-15).join('\n    ')}`,
      );
    }
  };
  // Start B only once A is connected, like players joining one after another.
  const a = await openClient('BootA');
  await waitFor(
    a,
    'A connects',
    () => window.__spectrum?.connected && window.__spectrum.frames > 5,
    90000,
  );
  // B holds the trigger with discs, the net overlay open: exercises prediction, effects, HUD.
  const b = await openClient('BootB', '&autofire=0&flag.debug.Net.Overlay=1');
  for (const [label, page] of [
    ['A', a],
    ['B', b],
  ]) {
    await waitFor(
      page,
      `${label} renders`,
      () => window.__spectrum?.ready && window.__spectrum.frames > 10,
      90000,
    );
    await waitFor(
      page,
      `${label} sees the other client`,
      () => window.__spectrum.connected && window.__spectrum.remotePlayers >= 1,
      45000,
    );
  }
  await pages[0].bringToFront();
  // Slow software-rendered runners can take a while to get the first acks back.
  await waitFor(
    pages[0],
    'prediction checks under way',
    () => (window.__spectrum.player?.predictionChecks ?? 0) > 10,
    45000,
  ).catch(() => {});
  const state = await pages[0].evaluate(() => ({ ...window.__spectrum, flags: undefined }));
  check('client rendered frames', state.frames > 10, `${state.frames} frames`);
  check('client connected to the dedicated server', state.connected);
  check('client map checksum matches server', state.checksumOk === true);
  check('client sees the other client', state.remotePlayers >= 1, `${state.remotePlayers}`);
  check('player controller active', state.player !== null, state.view);
  check(
    'prediction checked against the server',
    (state.player?.predictionChecks ?? 0) > 10,
    `${state.player?.predictionChecks ?? 0} checks, ${state.player?.corrections ?? 0} corrections`,
  );
  check(
    'loopback prediction (almost) never corrects',
    (state.player?.corrections ?? 99) <= 2,
    `${state.player?.corrections}`,
  );
  check(
    'no runtime errors',
    consoleErrors.length === 0 && state.errors.length === 0,
    [...consoleErrors, ...state.errors].join(' | '),
  );
  await pages[0].screenshot({ path: join(ART, 'client-boot.png') });
  // A click is the user gesture that starts audio; firing then plays sounds. B must be in
  // front: background tabs get no animation frames.
  await b.bringToFront();
  // Corrections from while B was a background tab (no frames, so the server idle-stepped it)
  // are not prediction errors: count from here.
  const corrBefore = await b.evaluate(() => window.__spectrum.player?.corrections ?? 0);
  await b.mouse.click(320, 180);
  await waitFor(b, 'B fires discs', () => (window.__spectrum.player?.shots ?? 0) >= 3, 30000);
  await waitFor(b, 'B plays sounds', () => (window.__spectrum.audio?.played ?? 0) > 0, 15000).catch(
    () => {},
  );
  const fb = await b.evaluate(() => ({ ...window.__spectrum, flags: undefined }));
  check(
    'client fires predicted discs and the server accepts them',
    fb.player.shots >= 3 && fb.player.corrections - corrBefore <= 2,
    `${fb.player.shots} shots, ${fb.combat.projectiles} in flight, ${fb.player.corrections - corrBefore} corrections while firing (${fb.player.corrections} in all), ${fb.player.combatResyncs ?? 0} resyncs`,
  );
  check(
    'net overlay visible',
    await b.evaluate(
      () =>
        !document.getElementById('net-overlay').classList.contains('hidden') &&
        document.getElementById('net-overlay').textContent.includes('corrections'),
    ),
  );
  check('no runtime errors while firing', consoleErrors.length === 0, consoleErrors.join(' | '));
  check(
    'audio starts on a click and plays sounds',
    fb.audio?.started === true && fb.audio.played > 0,
    `${fb.audio?.played ?? 0} sounds played, started ${fb.audio?.started}`,
  );
  await b.screenshot({ path: join(ART, 'client-combat.png') });
  // Offline: the autopilot drives the real client loop down the Ridge; it must reach speed.
  for (const b of browsers.splice(0)) await b.close();
  const p1 = await (await launch()).newPage({ viewport: { width: 1280, height: 720 } });
  p1.on('pageerror', (e) => consoleErrors.push(String(e)));
  // Low quality: on a software-rendered runner below 10 fps the client caps its frame time, so
  // the simulation runs slower than real time and the run takes longer.
  await p1.goto(
    url('Skier') + '&offline=1&map=route_timer&autopilot=Ridge&armor=Light&view=third&quality=low',
  );
  await waitFor(
    p1,
    'offline skier reaches 150 km/h',
    () => (window.__spectrum?.player?.speedKmh ?? 0) > 150,
    200000,
  );
  const drive = await p1.evaluate(() => window.__spectrum.player);
  check(
    'offline skier reaches speed on the Ridge',
    drive.speedKmh > 150,
    `${drive.speedKmh.toFixed(0)} km/h, ${drive.mode}`,
  );
  await p1.screenshot({ path: join(ART, 'client-ski-third-person.png') });
  check('no runtime errors while skiing', consoleErrors.length === 0, consoleErrors.join(' | '));
  // A second view looking at the slope gallery with slope bands on (clients closed first).
  for (const b of browsers.splice(0)) await b.close();
  const p2 = await (await launch()).newPage({ viewport: { width: 1280, height: 720 } });
  await p2.goto(
    url('Gallery') + '&flag.debug.Terrain.SlopeBands=1&offline=1&cam=300,130,-20,-90,-18',
  );
  await p2.waitForFunction(() => window.__spectrum?.frames > 10, null, { timeout: 90000 });
  await p2.screenshot({ path: join(ART, 'client-slope-bands.png') });
  // Map rotation (two bots: they leave as humans join, and a match needs two players): a short match ends, the vote picks the next map, and the client changes map
  // in place, still connected, without a page reload (a page global survives).
  for (const b of browsers.splice(0)) await b.close();
  const rotPort = await startServer({
    MATCH_WARMUP: '2',
    MATCH_SECONDS: '8',
    MATCH_END: '3',
    BOTS: '2',
  });
  const p3 = await (await launch()).newPage({ viewport: { width: 640, height: 360 } });
  p3.on('pageerror', (e) => consoleErrors.push(String(e)));
  // Without nooverlay: the main menu comes first. Settings persist; Play leaves the menus.
  await p3.goto(url('Rotator', rotPort).replace('&nooverlay=1', '') + '&quality=low');
  await waitFor(p3, 'rotation client connects', () => window.__spectrum?.connected, 90000);
  const menuFirst = await p3.evaluate(() => window.__spectrum.ui.screen);
  await p3.click('button:text-is("Settings")');
  await p3.focus('[data-setting="fov"]');
  await p3.keyboard.press('ArrowRight');
  await p3.keyboard.press('Escape');
  const fe = await p3.evaluate(() => ({
    fov: JSON.parse(localStorage.getItem('spectrum.settings') ?? '{}').fov,
    screen: window.__spectrum.ui.screen,
  }));
  await p3.click('button:text-is("Play")');
  const after = await p3.evaluate(() => window.__spectrum.ui.screen);
  check(
    'front end: main menu, settings saved, play',
    menuFirst === 'main' && fe.fov === 81 && fe.screen === 'main' && after === '',
    `first ${menuFirst}, fov ${fe.fov}, back to ${fe.screen}, after play '${after}'`,
  );
  // The welcome may already have switched to the server's map: wait for one more change.
  const before = await p3.evaluate(() => {
    window.__noReload = true;
    return { map: window.__spectrum.map, changes: window.__spectrum.mapChanges };
  });
  const firstMap = before.map;
  await p3.waitForFunction(
    (n) => window.__spectrum.mapChanges > n && window.__spectrum.connected,
    before.changes,
    { timeout: 90000 },
  );
  const rot = await p3.evaluate(() => ({
    kept: window.__noReload === true,
    changes: window.__spectrum.mapChanges,
    map: window.__spectrum.map,
    connected: window.__spectrum.connected,
  }));
  check(
    'map changes in place after a match, no reload',
    rot.kept && rot.changes > before.changes && rot.connected && rot.map !== firstMap,
    `${rot.changes} change(s), now ${rot.map} (was ${firstMap}), page kept ${rot.kept}`,
  );
  check(
    'no runtime errors across the map change',
    consoleErrors.length === 0,
    consoleErrors.join(' | '),
  );
} catch (e) {
  check('boot test ran', false, String(e));
} finally {
  for (const b of browsers) await b.close();
  for (const s of servers) s.kill('SIGTERM');
  web.close();
}
if (failed) process.exit(1);
console.log('client boot test passed');
