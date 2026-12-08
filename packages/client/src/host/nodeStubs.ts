/**
 * Stand-ins for the Node modules the game server imports, for the copy that runs in a
 * player's browser (vite.config.ts aliases them here). The code that uses them (listening
 * sockets, telemetry files, the admin API, the online services link) never runs there:
 * calling any of them is a bug, so they throw.
 */
function unavailable(what: string): never {
  throw new Error(`${what} is not available in a browser-hosted match`);
}

export const createServer = (): never => unavailable('node:http');
export const appendFileSync = (): never => unavailable('node:fs');
export const mkdirSync = (): never => unavailable('node:fs');
export const writeFileSync = (): never => unavailable('node:fs');
export const timingSafeEqual = (): never => unavailable('node:crypto');

export class WebSocketServer {
  constructor() {
    unavailable('ws');
  }
}

export class ServicesLink {
  constructor() {
    unavailable('the services link');
  }
}
