import type { WireSocket } from '../net/wire.js';
import {
  DEFAULT_ICE,
  type FromWorker,
  type HostSettings,
  type RtcSignal,
  type SignalMsg,
  type ToWorker,
} from './protocol.js';

export type HostStatus = 'starting' | 'open' | 'signal-down' | 'failed';

/** One end of a player's connection, as the hosting tab sees it. */
interface Endpoint {
  deliver(data: string | ArrayBuffer | Uint8Array): void;
  closed(): void;
}

/**
 * A match hosted in this tab (Sprint 10): the game server runs in a Web Worker; this tab's own
 * client talks to it in memory; friends who open the invite link connect over WebRTC data
 * channels, introduced by the signalling relay (packages/signal). Only signalling goes through
 * Cloudflare: game traffic flows directly between browsers.
 */
export class MatchHost {
  status: HostStatus = 'starting';
  error = '';
  onStatus: (s: HostStatus) => void = () => {};
  /** Friends connected over WebRTC right now. */
  peerCount = 0;
  private readonly worker: Worker;
  private readonly ends = new Map<number, Endpoint>();
  private readonly peers = new Map<number, Peer>();
  private nextId = 1;
  private signal: WebSocket | null = null;
  private retryMs = 1000;
  private stopped = false;

  constructor(
    readonly code: string,
    settings: HostSettings,
    private readonly signalUrl: string,
    private readonly iceServers: RTCIceServer[] = DEFAULT_ICE,
  ) {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (ev: MessageEvent<FromWorker>) => this.fromWorker(ev.data);
    this.worker.onerror = (ev) => this.fail(ev.message || 'host worker crashed');
    this.post({ k: 'start', settings });
    this.listen();
  }

  /** The invite link friends open to join. */
  inviteUrl(base: string = location.origin + location.pathname): string {
    return `${base}?join=${this.code}`;
  }

  /** This tab's own client: a socket straight to the worker. */
  dialLocal(): WireSocket {
    return this.attach('host');
  }

  stop(): void {
    this.stopped = true;
    this.signal?.close();
    for (const p of this.peers.values()) p.pc.close();
    this.worker.terminate();
  }

  private post(m: ToWorker): void {
    this.worker.postMessage(m);
  }

  private setStatus(s: HostStatus): void {
    if (this.status === 'failed' || this.status === s) return;
    this.status = s;
    this.onStatus(s);
  }

  private fail(error: string): void {
    this.error = error;
    this.setStatus('failed');
    console.error(`hosting failed: ${error}`);
  }

  private fromWorker(m: FromWorker): void {
    if (m.k === 'ready') return;
    if (m.k === 'failed') return this.fail(m.error);
    const end = this.ends.get(m.id);
    if (!end) return;
    if (m.k === 'send') return end.deliver(m.data);
    this.ends.delete(m.id);
    end.closed();
  }

  /**
   * A player connection to the worker: returns the socket the player's side uses. For a
   * friend, `send`/`onmessage` are bridged to their data channel by `Peer`.
   */
  private attach(ip: string): WireSocket {
    const id = this.nextId++;
    let open = false;
    const sock: WireSocket = {
      onopen: null,
      onmessage: null,
      onclose: null,
      get open() {
        return open;
      },
      send: (data) => {
        if (!open) return;
        // The worker reads strings and ArrayBuffers; copy views so nothing is shared.
        const d =
          typeof data === 'string'
            ? data
            : data instanceof ArrayBuffer
              ? data
              : data.slice().buffer;
        this.post({ k: 'msg', id, data: d });
      },
      close: () => {
        if (!open) return;
        open = false;
        this.ends.delete(id);
        this.post({ k: 'close', id });
        queueMicrotask(() => sock.onclose?.());
      },
    };
    this.ends.set(id, {
      deliver: (d) => {
        const data = typeof d === 'string' || d instanceof ArrayBuffer ? d : d.slice().buffer;
        sock.onmessage?.(data);
      },
      closed: () => {
        if (!open) return;
        open = false;
        sock.onclose?.();
      },
    });
    this.post({ k: 'open', id, ip });
    // Open on the next turn, like a real socket, so the caller can set its handlers first.
    setTimeout(() => {
      if (!this.ends.has(id)) return;
      open = true;
      sock.onopen?.();
    }, 0);
    return sock;
  }

  // -------------------------------------------------------------- signalling

  private listen(): void {
    if (this.stopped) return;
    const ws = new WebSocket(`${this.signalUrl}/room/${this.code}?role=host`);
    this.signal = ws;
    ws.onopen = () => {
      this.retryMs = 1000;
      if (this.status !== 'failed') this.setStatus('open');
    };
    ws.onmessage = (ev) => {
      let m: SignalMsg;
      try {
        m = JSON.parse(String(ev.data)) as SignalMsg;
      } catch {
        return;
      }
      if (m.t === 'error') return this.fail(m.reason);
      if (m.t === 'joined') this.peers.get(m.peer)?.pc.close();
      if (m.t === 'joined') this.peers.set(m.peer, new Peer(this, m.peer));
      else if (m.t === 'left') {
        // Signalling is over once the channel is up: only drop peers still connecting.
        const p = this.peers.get(m.peer);
        if (p && !p.connected) p.pc.close();
      } else if (m.t === 'signal' && m.from !== undefined)
        void this.peers.get(m.from)?.onSignal(m.data);
    };
    // The relay going away does not end the match: players already in stay; retry for new ones.
    ws.onclose = () => {
      if (this.signal !== ws || this.stopped || this.status === 'failed') return;
      this.setStatus('signal-down');
      setTimeout(() => this.listen(), this.retryMs);
      this.retryMs = Math.min(30000, this.retryMs * 2);
    };
  }

  /** @internal for Peer */
  sendSignal(to: number, data: RtcSignal): void {
    if (this.signal?.readyState === WebSocket.OPEN)
      this.signal.send(JSON.stringify({ t: 'signal', to, data } satisfies SignalMsg));
  }

  /** @internal for Peer */
  peerOpened(peer: number, dc: RTCDataChannel): void {
    this.peerCount++;
    this.onStatus(this.status);
    const sock = this.attach(`peer-${peer}`);
    sock.onmessage = (d) => {
      if (dc.readyState === 'open') dc.send(d as string & ArrayBuffer);
    };
    sock.onclose = () => dc.close();
    const relay = (ev: MessageEvent) => sock.send(ev.data as string | ArrayBuffer);
    // Frames can arrive before the worker side opens: hold them until it does.
    const early: MessageEvent[] = [];
    dc.onmessage = (ev) => early.push(ev);
    sock.onopen = () => {
      for (const ev of early.splice(0)) relay(ev);
      dc.onmessage = relay;
    };
    dc.onclose = () => {
      this.peerCount--;
      this.peers.delete(peer);
      this.onStatus(this.status);
      sock.close();
    };
  }

  /** @internal for Peer */
  get ice(): RTCIceServer[] {
    return this.iceServers;
  }
}

/** A friend's WebRTC connection: answers their offer, then hands their data channel over. */
class Peer {
  readonly pc: RTCPeerConnection;
  connected = false;
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly host: MatchHost,
    private readonly id: number,
  ) {
    this.pc = new RTCPeerConnection({ iceServers: host.ice });
    this.pc.onicecandidate = (e) => {
      if (e.candidate) host.sendSignal(id, { candidate: e.candidate.toJSON() });
    };
    this.pc.ondatachannel = (e) => {
      const dc = e.channel;
      dc.binaryType = 'arraybuffer';
      const opened = () => {
        this.connected = true;
        host.peerOpened(id, dc);
      };
      if (dc.readyState === 'open') opened();
      else dc.onopen = opened;
    };
  }

  /** Descriptions and candidates in arrival order (a candidate needs the offer first). */
  onSignal(data: RtcSignal): Promise<void> {
    this.chain = this.chain
      .then(async () => {
        if ('sdp' in data) {
          await this.pc.setRemoteDescription(data.sdp);
          if (data.sdp.type === 'offer') {
            await this.pc.setLocalDescription(await this.pc.createAnswer());
            this.host.sendSignal(this.id, { sdp: this.pc.localDescription!.toJSON() });
          }
        } else await this.pc.addIceCandidate(data.candidate);
      })
      .catch((e: unknown) => console.warn(`peer ${this.id}: ${String(e)}`));
    return this.chain;
  }
}
