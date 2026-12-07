import {
  ACK_EVERY_SNAPSHOTS,
  DelayLine,
  PERFECT,
  PROTOCOL_VERSION,
  isUnreliable,
  armorMovement,
  encodeInputs,
  movementChecksum,
  type ArmorClass,
  type InputFrame,
  type NetConditions,
  decodeServer,
  encode,
  type ClientMsg,
  type ServerMsg,
  type SnapshotMsg,
  type WelcomeMsg,
} from '@spectrum/core';

export type ConnState = 'connecting' | 'connected' | 'offline' | 'rejected';

/** WebSocket connection to the dedicated server with auto-retry and ping tracking. */
export class Connection {
  state: ConnState = 'connecting';
  welcome: WelcomeMsg | null = null;
  rejectReason = '';
  rttMs = 0;
  snapshotsPerSec = 0;
  lastServerTick = 0;
  onSnapshot: (s: SnapshotMsg) => void = () => {};
  onWelcome: (w: WelcomeMsg) => void = () => {};
  private ws: WebSocket | null = null;
  private pingId = 0;
  private snapsSinceAck = 0;
  private snapCount = 0;
  private timers: number[] = [];
  private out: DelayLine<ClientMsg>;
  private inn: DelayLine<ServerMsg>;

  constructor(
    private readonly url: string,
    private readonly name: string,
    private readonly armor: ArmorClass,
    /** Emulated bad network for local testing (?lag=150&jitter=10&loss=0.02). */
    readonly conditions: NetConditions = PERFECT,
  ) {
    this.out = new DelayLine<ClientMsg>(conditions, (m) => this.rawSend(m), 3);
    this.inn = new DelayLine<ServerMsg>(conditions, (m) => this.handle(m), 5);
    this.timers.push(
      window.setInterval(() => {
        this.snapshotsPerSec = this.snapCount;
        this.snapCount = 0;
        this.send({ t: 'ping', id: ++this.pingId, clientTime: performance.now() });
      }, 1000),
    );
    this.open();
  }

  private open(): void {
    this.state = 'connecting';
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () =>
      this.send({
        t: 'hello',
        protocol: PROTOCOL_VERSION,
        name: this.name,
        armor: this.armor,
        moveChecksum: movementChecksum(armorMovement(this.armor)),
      });
    ws.onmessage = (ev) => {
      const msg = decodeServer(String(ev.data));
      if (msg) this.inn.push(msg, isUnreliable(msg));
    };
    ws.onclose = () => {
      if (this.state === 'rejected') return;
      this.state = 'offline';
      this.welcome = null;
      window.setTimeout(() => this.open(), 3000);
    };
  }

  private handle(msg: ServerMsg): void {
    switch (msg.t) {
      case 'welcome':
        this.state = 'connected';
        this.welcome = msg;
        this.onWelcome(msg);
        break;
      case 'reject':
        this.state = 'rejected';
        this.rejectReason = msg.reason;
        break;
      case 'snapshot':
        this.snapCount++;
        this.lastServerTick = msg.tick;
        if (++this.snapsSinceAck >= ACK_EVERY_SNAPSHOTS) {
          this.snapsSinceAck = 0;
          this.send({ t: 'ack', tick: msg.tick });
        }
        this.onSnapshot(msg);
        break;
      case 'pong':
        this.rttMs = performance.now() - msg.clientTime;
        break;
    }
  }

  /** Send input frames (oldest first, the newest plus redundant copies). */
  sendInputs(frames: readonly InputFrame[]): void {
    if (this.state === 'connected') this.send({ t: 'input', f: encodeInputs(frames) });
  }

  send(msg: ClientMsg): void {
    this.out.push(msg, isUnreliable(msg));
  }

  private rawSend(msg: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(encode(msg));
  }
}
