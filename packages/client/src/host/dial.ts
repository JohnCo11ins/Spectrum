import type { WireSocket } from '../net/wire.js';
import { DEFAULT_ICE, type RtcSignal, type SignalMsg } from './protocol.js';

/** Give up on a connection attempt after this long (the Connection retries). */
const CONNECT_TIMEOUT_MS = 20000;

/**
 * Join a match hosted in a friend's browser: find the host through the signalling relay,
 * then talk to it over a WebRTC data channel (reliable and ordered, like a WebSocket).
 * `onError` hears why an attempt failed (no such match, host unreachable).
 */
export function dialHost(
  signalUrl: string,
  code: string,
  onError: (reason: string) => void = () => {},
  iceServers: RTCIceServer[] = DEFAULT_ICE,
): WireSocket {
  const ws = new WebSocket(`${signalUrl}/room/${code}?role=guest`);
  const pc = new RTCPeerConnection({ iceServers });
  const dc = pc.createDataChannel('game', { ordered: true });
  dc.binaryType = 'arraybuffer';
  let done = false;
  const sock: WireSocket = {
    onopen: null,
    onmessage: null,
    onclose: null,
    get open() {
      return dc.readyState === 'open';
    },
    send: (d) => {
      if (dc.readyState === 'open') dc.send(d as string & ArrayBuffer);
    },
    close: () => finish(),
  };
  const finish = (reason?: string) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (reason) onError(reason);
    ws.close();
    pc.close();
    sock.onclose?.();
  };
  const timer = setTimeout(
    () => finish("Couldn't reach the host (their network may block direct connections)."),
    CONNECT_TIMEOUT_MS,
  );
  const signal = (data: RtcSignal) => {
    if (ws.readyState === WebSocket.OPEN)
      ws.send(JSON.stringify({ t: 'signal', data } satisfies SignalMsg));
  };
  pc.onicecandidate = (e) => {
    if (e.candidate) signal({ candidate: e.candidate.toJSON() });
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') finish('The connection to the host failed.');
  };
  dc.onopen = () => {
    clearTimeout(timer);
    // Introductions are over: free the relay.
    ws.close();
    sock.onopen?.();
  };
  dc.onmessage = (ev) => sock.onmessage?.(ev.data as string | ArrayBuffer);
  dc.onclose = () => finish();
  let chain: Promise<void> = Promise.resolve();
  ws.onopen = () => {
    chain = chain.then(async () => {
      await pc.setLocalDescription(await pc.createOffer());
      signal({ sdp: pc.localDescription!.toJSON() });
    });
  };
  ws.onmessage = (ev) => {
    let m: SignalMsg;
    try {
      m = JSON.parse(String(ev.data)) as SignalMsg;
    } catch {
      return;
    }
    if (m.t === 'error') return finish(m.reason);
    if (m.t !== 'signal') return;
    const data = m.data;
    chain = chain
      .then(() =>
        'sdp' in data ? pc.setRemoteDescription(data.sdp) : pc.addIceCandidate(data.candidate),
      )
      .catch((e: unknown) => console.warn(`signal: ${String(e)}`));
  };
  ws.onclose = () => {
    if (dc.readyState !== 'open' && !done) finish('Lost the matchmaking relay before connecting.');
  };
  return sock;
}
