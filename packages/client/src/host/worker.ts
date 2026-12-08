/**
 * The game server, in a Web Worker in the tab of the player who hosts the match. The same
 * authoritative server as a dedicated one (same tick, lag compensation, bots); only the
 * transport differs: the hosting tab relays each player's frames here.
 */
import { GameServer, createLogger, type PlayerLink } from '@spectrum/server';
import type { FromWorker, ToWorker } from './protocol.js';

// The worker's global scope (typed by hand: the webworker lib would clash with the DOM lib).
const scope = self as unknown as {
  postMessage(m: FromWorker): void;
  onmessage: ((ev: MessageEvent<ToWorker>) => void) | null;
};
const post = (m: FromWorker): void => scope.postMessage(m);
const links = new Map<number, PlayerLink>();
let server: GameServer | null = null;
const pending: ToWorker[] = [];

function handle(m: ToWorker): void {
  if (m.k === 'start') return;
  if (!server) {
    pending.push(m);
    return;
  }
  if (m.k === 'open') {
    const id = m.id;
    let open = true;
    const link = server.connect(
      {
        get open() {
          return open;
        },
        send: (data) => post({ k: 'send', id, data }),
        close: (code, reason) => {
          if (!open) return;
          open = false;
          links.get(id)?.close();
          links.delete(id);
          post({ k: 'close', id, code, reason });
        },
      },
      m.ip,
    );
    if (link) links.set(id, link);
  } else if (m.k === 'msg') {
    links.get(m.id)?.message(m.data);
  } else {
    links.get(m.id)?.close();
    links.delete(m.id);
  }
}

scope.onmessage = (ev: MessageEvent<ToWorker>) => {
  const m = ev.data;
  if (m.k !== 'start') return handle(m);
  const s = new GameServer({
    mapId: m.settings.mapId,
    bots: m.settings.bots,
    net: { maxPlayers: m.settings.maxPlayers },
    range: m.settings.range ?? false,
    log: createLogger('info', (line) => console.info(`[host] ${line}`)),
  });
  s.startEmbedded().then(
    () => {
      server = s;
      post({ k: 'ready' });
      for (const p of pending.splice(0)) handle(p);
    },
    (e: unknown) => post({ k: 'failed', error: String(e) }),
  );
};
