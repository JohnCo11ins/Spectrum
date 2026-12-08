import { mkdirSync, writeFileSync } from 'node:fs';
import { Flags } from '@spectrum/core';
import { GameServer } from './gameServer.js';
import { AgonesSdk, publicAddress } from './agones.js';
import { createLogger, type LogLevel } from './log.js';

const log = createLogger((process.env.LOG_LEVEL as LogLevel) ?? 'info');

/** Crash handler: log the error, write a crash report for later upload, exit non-zero. */
function crash(kind: string, err: unknown): never {
  const report = {
    kind,
    time: new Date().toISOString(),
    error: err instanceof Error ? { message: err.message, stack: err.stack } : String(err),
    node: process.version,
  };
  log.error('crash', report);
  try {
    mkdirSync('crashes', { recursive: true });
    writeFileSync(`crashes/crash-${Date.now()}.json`, JSON.stringify(report, null, 2));
  } catch {
    /* best effort */
  }
  process.exit(1);
}
process.on('uncaughtException', (e) => crash('uncaughtException', e));
process.on('unhandledRejection', (e) => crash('unhandledRejection', e));

const flags = new Flags();
const unknown = flags.applyString(process.env.SPECTRUM_FLAGS);
if (unknown.length) log.warn('unknown flags ignored', { unknown });

// Agones (Sprint 8): the SDK sidecar names this server and says where players reach it.
const agones = process.env.AGONES_SDK_HTTP_PORT
  ? new AgonesSdk({
      port: Number(process.env.AGONES_SDK_HTTP_PORT),
      idleSeconds: Number(process.env.IDLE_SECONDS ?? 120),
      log: (msg, data) => log.info(msg, data ?? {}),
    })
  : null;
const gs = agones ? await agones.gameServer() : null;
if (gs) {
  process.env.SERVER_ID ??= gs.name;
  // e.g. wss://{region}.play.example.com/gs/{name} behind the regional TLS proxy.
  process.env.PUBLIC_ADDRESS ??= publicAddress(
    process.env.PUBLIC_ADDRESS_TEMPLATE ?? 'ws://{address}:{port}',
    gs,
    process.env.REGION ?? 'unknown',
  );
}

const server = new GameServer({
  port: Number(process.env.PORT ?? 7777),
  mapId: process.env.MAP ?? 'ctf_cluckridge',
  // MAP_POOL=ctf_frostline,test_terrain: the maps in the end-of-match vote (default: every CTF map).
  ...(process.env.MAP_POOL
    ? {
        mapPool: process.env.MAP_POOL.split(',')
          .map((m) => m.trim())
          .filter(Boolean),
      }
    : {}),
  // MAX_PLAYERS=24: a smaller cap than the network table's (people plus bots).
  ...(process.env.MAX_PLAYERS ? { net: { maxPlayers: Number(process.env.MAX_PLAYERS) } } : {}),
  // ADMIN_TOKEN=<long random string> turns on the admin API (docs/COMMUNITY_SERVER.md).
  ...(process.env.ADMIN_TOKEN ? { adminToken: process.env.ADMIN_TOKEN } : {}),
  // BOTS=32 fills empty slots with in-process bots that leave as people join.
  bots: Number(process.env.BOTS ?? (process.env.POOL === 'new' ? 16 : 0)),
  // POOL=new: protected new-player server (bot fill on by default); POOL=controller.
  ...(process.env.POOL === 'new' || process.env.POOL === 'controller'
    ? { pool: process.env.POOL }
    : {}),
  // RANGE=1: weapon and vehicle test range (target dummies, no match end; see range.ts).
  range: process.env.RANGE === '1',
  // STRUCTURES=0 leaves out generators, stations, turrets and sensors (netcode tests).
  noStructures: process.env.STRUCTURES === '0',
  // MATCH_WARMUP=5, MATCH_SECONDS=60, MATCH_END=5 shorten warm-up, the match and the end
  // screen (seconds) for tests and local play.
  ctf: {
    ...(process.env.MATCH_WARMUP ? { warmupSeconds: Number(process.env.MATCH_WARMUP) } : {}),
    ...(process.env.MATCH_SECONDS ? { matchSeconds: Number(process.env.MATCH_SECONDS) } : {}),
    ...(process.env.MATCH_END ? { endSeconds: Number(process.env.MATCH_END) } : {}),
  },
  flags,
  log,
  // RECORD_DIR=recordings saves every player life's inputs for bug replays (tools/replay-recording.ts).
  ...(process.env.RECORD_DIR ? { recordDir: process.env.RECORD_DIR } : {}),
  // TELEMETRY_DIR=telemetry appends a summary of every match to matches.jsonl (npm run report:telemetry).
  ...(process.env.TELEMETRY_DIR ? { telemetryDir: process.env.TELEMETRY_DIR } : {}),
  // SERVICES_URL + SERVICES_KEY register the server with the online services (Sprint 8): it is
  // listed in the server browser and quick play, players join with tickets, results reach
  // profiles. SERVICES_KEY is the fleet key (official) or a community key (csk_...).
  ...(agones ? { agones, onSessionOver: () => void shutdown('session over') } : {}),
  // ICE_SERVERS='[{"urls":"stun:stun.example.com:3478"}]' for voice (TURN for players behind
  // strict NATs). Without it voice works on LANs and between open networks only.
  ...(process.env.ICE_SERVERS ? { iceServers: JSON.parse(process.env.ICE_SERVERS) } : {}),
  // TRUST_PROXY=1 behind the regional TLS proxy: player addresses from X-Forwarded-For.
  trustProxy: process.env.TRUST_PROXY === '1',
  ...(process.env.SERVICES_URL && process.env.SERVICES_KEY
    ? {
        online: {
          url: process.env.SERVICES_URL,
          key: process.env.SERVICES_KEY,
          // Official servers name themselves after their Agones GameServer (set by the fleet).
          ...(process.env.SERVER_ID ? { id: process.env.SERVER_ID } : {}),
          name: process.env.SERVER_NAME ?? 'Spectrum',
          region: process.env.REGION ?? 'unknown',
          address: process.env.PUBLIC_ADDRESS ?? `ws://localhost:${process.env.PORT ?? 7777}`,
          // REQUIRE_TICKET=0: anyone may join (LAN parties, open community servers).
          requireTicket: process.env.REQUIRE_TICKET !== '0',
        },
      }
    : {}),
});

await server.start();

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info('shutdown requested', { signal });
  await server.stop('server shutting down');
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
