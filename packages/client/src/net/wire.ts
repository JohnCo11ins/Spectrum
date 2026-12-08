/**
 * The socket a `Connection` talks through: a WebSocket to a dedicated server, a WebRTC data
 * channel to a player's browser that hosts the match, or a port to the match this tab hosts.
 * All three carry the same frames: JSON text and binary snapshots/inputs, reliable and in order.
 */
export interface WireSocket {
  onopen: (() => void) | null;
  onmessage: ((data: string | ArrayBuffer) => void) | null;
  onclose: (() => void) | null;
  readonly open: boolean;
  send(data: string | ArrayBuffer | Uint8Array): void;
  close(): void;
}

/** Opens a fresh socket; called again on every reconnect. */
export type Dialer = () => WireSocket;

export function dialWebSocket(url: string): WireSocket {
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  const sock: WireSocket = {
    onopen: null,
    onmessage: null,
    onclose: null,
    get open() {
      return ws.readyState === WebSocket.OPEN;
    },
    send: (d) => ws.send(d),
    close: () => ws.close(),
  };
  ws.onopen = () => sock.onopen?.();
  ws.onmessage = (ev) => sock.onmessage?.(ev.data as string | ArrayBuffer);
  ws.onclose = () => sock.onclose?.();
  return sock;
}
