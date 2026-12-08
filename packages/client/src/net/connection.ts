import {
  ACK_EVERY_SNAPSHOTS,
  DelayLine,
  PERFECT,
  PROTOCOL_VERSION,
  SnapshotDecoder,
  armorMovement,
  decodeServer,
  encode,
  encodeInput,
  isUnreliable,
  loadoutTablesChecksum,
  movementChecksum,
  weaponsChecksum,
  type ActionResultMsg,
  type ClientMsg,
  type GameEvent,
  type InputFrame,
  type Loadout,
  type LoadoutStateMsg,
  type MapMsg,
  type MatchMsg,
  type NetConditions,
  type RosterEntry,
  type ScoresMsg,
  type ServerMsg,
  type SnapshotPacket,
  type WelcomeMsg,
  matchFromSnapshot,
} from '@spectrum/core';
import { type Dialer, type WireSocket, dialWebSocket } from './wire.js';

export type ConnState = 'connecting' | 'connected' | 'offline' | 'rejected';

type Wire = string | ArrayBuffer;

/** Rolling one-second network counters for the net overlay (F6). */
export interface NetCounters {
  snapshotsPerSec: number;
  /** Snapshots that never arrived over the last second (from gaps in their ticks). */
  snapshotLossPct: number;
  kbitInPerSec: number;
  kbitOutPerSec: number;
}

/**
 * WebSocket connection to the dedicated server (protocol v4): binary inputs and
 * snapshots, JSON for everything else, auto-retry, and the counters the net
 * overlay shows. Inputs and snapshots go through the emulated network as
 * unreliable traffic (they would be UDP in a shipping build).
 */
export class Connection {
  state: ConnState = 'connecting';
  welcome: WelcomeMsg | null = null;
  rejectReason = '';
  /** Round trip from our own pings (ms). */
  rttMs = 0;
  /** The server's view of our round trip and input loss, and its tick time (from snapshots). */
  serverRttMs = 0;
  inputLossPermille = 0;
  serverTickMs = 0;
  lastServerTick = 0;
  readonly roster = new Map<number, RosterEntry>();
  readonly counters: NetCounters = {
    snapshotsPerSec: 0,
    snapshotLossPct: 0,
    kbitInPerSec: 0,
    kbitOutPerSec: 0,
  };
  onSnapshot: (s: SnapshotPacket) => void = () => {};
  onWelcome: (w: WelcomeMsg) => void = () => {};
  onEvent: (e: GameEvent) => void = () => {};
  onRoster: () => void = () => {};
  onLoadoutState: (m: LoadoutStateMsg) => void = () => {};
  onResult: (m: ActionResultMsg) => void = () => {};
  onMap: (m: MapMsg) => void = () => {};
  /** Chat, vote-kick state, voice peers and voice signalling (Sprint 8). */
  onSocial: (
    m: Extract<ServerMsg, { t: 'chat' | 'votekick' | 'voicePeers' | 'rtc' | 'quick' | 'mark' }>,
  ) => void = () => {};
  match: MatchMsg | null = null;
  scores: ScoresMsg | null = null;
  private decoder = new SnapshotDecoder();
  private ws: WireSocket | null = null;
  private pingId = 0;
  private snapsSinceAck = 0;
  private win = { snaps: 0, expected: 0, bytesIn: 0, bytesOut: 0, firstTick: -1 };
  private out: DelayLine<Wire>;
  private inn: DelayLine<Wire>;

  constructor(
    private readonly url: string,
    private readonly name: string,
    /** Loadout to join with (and to rejoin with after a reconnect). */
    public loadout: Loadout,
    /** Emulated bad network for local testing (?lag=150&jitter=10&loss=0.02). */
    readonly conditions: NetConditions = PERFECT,
    /**
     * Online play: a fresh join ticket before each (re)connect, from the services. Throwing
     * rejects the connection with the error as the reason.
     */
    private readonly getTicket?: () => Promise<string>,
    /** How to reach the server (default: a WebSocket to `url`). */
    private readonly dial: Dialer = () => dialWebSocket(url),
  ) {
    this.out = new DelayLine<Wire>(conditions, (m) => this.rawSend(m), 3);
    this.inn = new DelayLine<Wire>(conditions, (m) => this.receive(m), 5);
    window.setInterval(() => this.everySecond(), 1000);
    this.open();
  }

  private everySecond(): void {
    const w = this.win;
    const c = this.counters;
    c.snapshotsPerSec = w.snaps;
    c.snapshotLossPct = w.expected > 0 ? Math.max(0, 100 * (1 - w.snaps / w.expected)) : 0;
    c.kbitInPerSec = (w.bytesIn * 8) / 1000;
    c.kbitOutPerSec = (w.bytesOut * 8) / 1000;
    this.win = { snaps: 0, expected: 0, bytesIn: 0, bytesOut: 0, firstTick: -1 };
    this.send({ t: 'ping', id: ++this.pingId, clientTime: performance.now() });
  }

  private open(): void {
    this.state = 'connecting';
    this.decoder = new SnapshotDecoder();
    this.lastServerTick = 0;
    if (!this.getTicket) return this.openSocket(undefined);
    this.getTicket().then(
      (ticket) => this.openSocket(ticket),
      (e: unknown) => {
        this.state = 'rejected';
        this.rejectReason = e instanceof Error ? e.message : 'could not get a join ticket';
      },
    );
  }

  private openSocket(ticket: string | undefined): void {
    let ws: WireSocket;
    try {
      ws = this.dial();
    } catch (e) {
      // e.g. a ws:// address from an HTTPS page: the browser refuses it outright.
      this.state = 'rejected';
      this.rejectReason = e instanceof Error ? e.message : 'could not connect';
      return;
    }
    this.ws = ws;
    ws.onopen = () =>
      this.send({
        t: 'hello',
        protocol: PROTOCOL_VERSION,
        name: this.name,
        armor: this.loadout.armor,
        moveChecksum: movementChecksum(armorMovement(this.loadout.armor)),
        weaponsChecksum: weaponsChecksum(),
        loadoutChecksum: loadoutTablesChecksum(),
        loadout: this.loadout,
        ...(ticket ? { ticket } : {}),
      });
    ws.onmessage = (data) => {
      if (typeof data !== 'string') {
        this.inn.push(data, true);
        return;
      }
      const peek = decodeServer(data);
      this.inn.push(data, peek ? isUnreliable(peek) : false);
    };
    ws.onclose = () => {
      if (this.state === 'rejected') return;
      this.state = 'offline';
      this.welcome = null;
      window.setTimeout(() => this.open(), 3000);
    };
  }

  private receive(data: Wire): void {
    if (typeof data !== 'string') {
      this.win.bytesIn += data.byteLength;
      const s = this.decoder.decode(data);
      if (s) this.snapshot(s);
      return;
    }
    this.win.bytesIn += data.length;
    const msg = decodeServer(data);
    if (!msg) return;
    switch (msg.t) {
      case 'welcome':
        this.state = 'connected';
        this.welcome = msg;
        this.match = msg.match;
        this.loadout = msg.loadout;
        this.onWelcome(msg);
        break;
      case 'reject':
        this.state = 'rejected';
        this.rejectReason = msg.reason;
        break;
      case 'roster':
        this.roster.clear();
        for (const p of msg.players) this.roster.set(p.id, p);
        this.onRoster();
        break;
      case 'events':
        for (const e of msg.e) this.onEvent(e);
        break;
      case 'loadoutState':
        this.loadout = msg.loadout;
        this.onLoadoutState(msg);
        break;
      case 'result':
        this.onResult(msg);
        break;
      case 'map':
        if (this.welcome) this.welcome = { ...this.welcome, mapId: msg.mapId, team: msg.team };
        this.onMap(msg);
        break;
      case 'chat':
      case 'quick':
      case 'mark':
      case 'votekick':
      case 'voicePeers':
      case 'rtc':
        this.onSocial(msg);
        break;
      case 'pong':
        this.rttMs = performance.now() - msg.clientTime;
        break;
    }
  }

  private snapshot(s: SnapshotPacket): void {
    const w = this.win;
    w.snaps++;
    // Snapshots go out every other tick: count the ones we should have had.
    if (this.lastServerTick > 0 && s.tick > this.lastServerTick)
      w.expected += Math.max(1, Math.round((s.tick - this.lastServerTick) / 2));
    else w.expected++;
    if (s.tick <= this.lastServerTick) return; // late duplicate or reordered
    this.lastServerTick = s.tick;
    this.serverRttMs = s.rttMs;
    this.inputLossPermille = s.inputLossPermille;
    this.serverTickMs = s.serverTickMs;
    // Match and scoreboard ride in the snapshot (protocol v5).
    if (s.match) this.match = matchFromSnapshot(s.match, s.tick, this.welcome?.mapPool ?? []);
    this.scores = { t: 'scores', rows: s.scores };
    if (++this.snapsSinceAck >= ACK_EVERY_SNAPSHOTS) {
      this.snapsSinceAck = 0;
      this.send({ t: 'ack', tick: s.tick });
    }
    this.onSnapshot(s);
  }

  /** Send input frames (oldest first) with the server tick we are looking at. */
  sendInputs(frames: readonly InputFrame[], viewTick: number): void {
    if (this.state !== 'connected') return;
    const buf = encodeInput({
      clientTime: performance.now(),
      lastSnapshotTick: this.lastServerTick,
      viewTick,
      frames: [...frames],
    });
    this.out.push(buf, true);
  }

  send(msg: ClientMsg): void {
    this.out.push(encode(msg), isUnreliable(msg));
  }

  private rawSend(m: Wire): void {
    if (!this.ws?.open) return;
    this.win.bytesOut += typeof m === 'string' ? m.length : m.byteLength;
    this.ws.send(m);
  }
}
