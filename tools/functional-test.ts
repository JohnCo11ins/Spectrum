/**
 * Functional test map (Gate 1): the test terrain loads on the built dedicated
 * server and two connected clients agree on the map and see each other.
 */
import { BotClient } from '@spectrum/testkit';
import { Maps, loadMap } from '@spectrum/core';
import { Checks, sleep, spawnServer } from './lib.js';

const c = new Checks();
const local = loadMap(Maps.test_terrain!);
const server = await spawnServer({ MAP: 'test_terrain' });
const a = new BotClient({ url: server.url, name: 'ClientA' });
const b = new BotClient({ url: server.url, name: 'ClientB' });
try {
  const [wa, wb] = await Promise.all([a.connect(), b.connect()]);
  await sleep(1500);
  c.check('server loaded test_terrain', wa.mapId === 'test_terrain' && wb.mapId === 'test_terrain');
  c.check('server terrain checksum matches a local build', wa.terrainChecksum === local.checksum);
  c.check('both clients verified the checksum', a.stats.checksumOk && b.stats.checksumOk);
  c.check(
    '2 clients connected',
    (a.lastSnapshot?.players.length ?? 0) === 2 && (b.lastSnapshot?.players.length ?? 0) === 2,
  );
  c.check(
    'spawns are above ground',
    [wa, wb].every((w) => w.spawn[1] > local.terrain.sample(w.spawn[0], w.spawn[2])),
  );
} catch (e) {
  c.check('functional test ran', false, String(e));
} finally {
  a.close();
  b.close();
  server.proc.kill('SIGTERM');
  await server.exited;
}
if (!c.ok) process.exit(1);
console.log('functional test passed');
