import WebSocket from 'ws';
import {
  ACK_EVERY_SNAPSHOTS,
  Btn,
  DelayLine,
  FixedStep,
  INPUT_REDUNDANCY,
  mapDef,
  PERFECT,
  PROTOCOL_VERSION,
  Predictor,
  RemoteBuffer,
  ServerClock,
  WEAPONS,
  WeaponKind,
  CtfBot,
  FlagState,
  SnapshotDecoder,
  activeLoadout,
  armorDef,
  armorMovement,
  createPlayerSim,
  decodeServer,
  defaultLoadout,
  encode,
  encodeInput,
  isUnreliable,
  loadMap,
  loadoutMovement,
  loadoutTablesChecksum,
  movementChecksum,
  quantizePitch,
  quantizeYaw,
  spawnProjectile,
  speedOf,
  stepProjectile,
  weaponsChecksum,
  withSlot,
  worldFromMap,
  type ArmorClass,
  type ClientMsg,
  type GameEvent,
  type InputFrame,
  type LoadedMap,
  type Loadout,
  type MatchMsg,
  type ScoresMsg,
  type MoveWorld,
  type NetConditions,
  type Projectile,
  type RemoteView,
  type RosterEntry,
  type ServerMsg,
  type Shot,
  type SnapshotPacket,
  type Target,
  type WelcomeMsg,
  matchFromSnapshot,
  syncDeployedWorld,
} from '@spectrum/core';

const mapCache = new Map<string, { map: LoadedMap; world: MoveWorld }>();
function getMap(id: string): { map: LoadedMap; world: MoveWorld } {
  let m = mapCache.get(id);
  if (!m) {
    const def = mapDef(id);
    if (!def) throw new Error(`Bot: unknown map ${id}`);
    const map = loadMap(def);
    m = { map, world: worldFromMap(map) };
    mapCache.set(id, m);
  }
  return m;
}

export interface BotStats {
  welcomed: boolean;
  checksumOk: boolean;
  snapshots: number;
  inputsSent: number;
  rttMs: number[];
  rejects: string[];
  /** Server states compared with our prediction. */
  predictionChecks: number;
  /** Comparisons where movement differed (rewind and replay). */
  corrections: number;
  /**
   * Corrections explained by the server pushing us (knockback, death) shortly
   * before: expected, not rubber-banding. corrections - these = mispredictions.
   */
  knockbackCorrections: number;
  /** Combat-only differences resynced without a movement correction. */
  combatResyncs: number;
  /** Largest position error at a correction (m). */
  maxCorrectionM: number;
  respawns: number;
  /** Fastest speed the server reported for us (m/s): proves the server is moving us. */
  maxServerSpeed: number;
  closedUnexpectedly: boolean;
  shots: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  damageTaken: number;
  /** Disc shots whose locally predicted flight hit a player directly. */
  discPredictedDirect: number;
  /** ...of which the target had already died on the server before the disc arrived (excluded). */
  discTargetDead: number;
  /** ...of which the server confirmed a direct hit on the same player. */
  discConfirmedDirect: number;
  /** Direct hits the server gave us that our prediction missed. */
  discUnpredictedDirect: number;
  hitscanShots: number;
  hitscanHits: number;
  /** Server-reported input loss and tick time (latest). */
  serverInputLossPermille: number;
  serverTickMs: number;
}

export type BotBehaviour = 'ski' | 'fight' | 'ctf';

export interface BotOptions {
  url: string;
  name: string;
  /** Join ticket from the online services (servers with REQUIRE_TICKET). */
  ticket?: string;
  conditions?: NetConditions;
  armor?: ArmorClass;
  /** Send no inputs (a silent client; the server should idle-step it). */
  passive?: boolean;
  /**
   * 'ski' (default): ski in circles. 'fight': chase and shoot the nearest enemy.
   * 'ctf': play Capture the Flag with the same brain as the server's bots, from
   * what the snapshots show.
   */
  behaviour?: BotBehaviour;
  /** Starting loadout (default: the armor's default). */
  loadout?: Loadout;
  /** Fighters: use only the disc launcher (more disc samples for hit-agreement measurements). */
  discOnly?: boolean;
  /** Scripted inputs (tests): return a frame to send instead of the behaviour's. */
  script?: (seq: number, bot: BotClient) => InputFrame | null;
}

type Wire = string | ArrayBuffer;

/**
 * Headless client used by tests. It loads the same map as the server and
 * verifies the checksums, then plays like a real client: a 60 Hz binary input
 * stream with redundancy, local prediction and reconciliation, remote players
 * interpolated 100 ms in the past (the same RemoteBuffer the browser uses), and
 * for fighters, predicted discs flown against what the bot sees so it can
 * measure how often the server agrees with its hits.
 */
export class BotClient {
  readonly stats: BotStats = {
    welcomed: false,
    checksumOk: false,
    snapshots: 0,
    inputsSent: 0,
    rttMs: [],
    rejects: [],
    predictionChecks: 0,
    corrections: 0,
    knockbackCorrections: 0,
    combatResyncs: 0,
    maxCorrectionM: 0,
    respawns: 0,
    maxServerSpeed: 0,
    closedUnexpectedly: false,
    shots: 0,
    kills: 0,
    deaths: 0,
    damageDealt: 0,
    damageTaken: 0,
    discPredictedDirect: 0,
    discTargetDead: 0,
    discConfirmedDirect: 0,
    discUnpredictedDirect: 0,
    hitscanShots: 0,
    hitscanHits: 0,
    serverInputLossPermille: 0,
    serverTickMs: 0,
  };
  welcome: WelcomeMsg | null = null;
  lastSnapshot: SnapshotPacket | null = null;
  match: MatchMsg | null = null;
  scores: ScoresMsg | null = null;
  /** Current map (changes when the server loads the voted map). */
  mapId = '';
  mapChanges = 0;
  /** Snapshot bytes received (delta-compressed), for bandwidth checks. */
  snapshotBytes = 0;
  loadout: Loadout | null = null;
  /** Results of loadout/deploy/vote requests, newest last. */
  readonly results: { action: string; ok: boolean; reason?: string; when?: string }[] = [];
  private decoder = new SnapshotDecoder();
  private pendingLoadout: { loadout: Loadout; life: number } | null = null;
  private brain: CtfBot | null = null;
  readonly roster = new Map<number, RosterEntry>();
  /** Chat, kick votes and voice messages received, newest last. */
  readonly social: ServerMsg[] = [];
  /** Recent server events (capped). */
  readonly events: GameEvent[] = [];
  private ws: WebSocket | null = null;
  private out: DelayLine<Wire>;
  private inn: DelayLine<Wire>;
  private timers: NodeJS.Timeout[] = [];
  private seq = 0;
  private pingId = 0;
  private predictor: Predictor | null = null;
  private world: MoveWorld | null = null;
  private deployedKey = '';
  private recent: InputFrame[] = [];
  private life = -1;
  private closing = false;
  private remotes = new Map<number, RemoteBuffer>();
  private clock: ServerClock | null = null;
  /** Predicted discs in flight, and the player each one hit directly in our prediction (-1: none). */
  private flying: Projectile[] = [];
  private predictedDirect = new Map<number, number>();
  /** Per predicted disc: when we fired, where it hit in our prediction (diagnostics). */
  private shotInfo = new Map<
    number,
    { firedAt: number; pushedAt: number; x: number; y: number; z: number }
  >();
  /** Disc hits we saw that the server judged differently (diagnostics for the net suite). */
  readonly disagreements: {
    predicted: number;
    server: number;
    flightMs: number;
    pushedBeforeFireMs: number;
    impactErrorM: number;
  }[] = [];
  private lastKillAt = new Map<number, number>();
  private strafe = 1;
  private lastPushedAt = -Infinity;

  constructor(private readonly opts: BotOptions) {
    const cond = opts.conditions ?? PERFECT;
    this.out = new DelayLine<Wire>(
      cond,
      (raw) => this.ws?.readyState === WebSocket.OPEN && this.ws.send(raw),
      11,
    );
    this.inn = new DelayLine<Wire>(cond, (raw) => this.onServerMessage(raw), 23);
  }

  /** Prediction counters (corrections, seat changes the server made). */
  get prediction(): import('@spectrum/core').Predictor['stats'] | null {
    return this.predictor?.stats ?? null;
  }

  get playerId(): number {
    return this.welcome?.playerId ?? -1;
  }

  /** Connect and resolve once welcomed (or reject on refusal/timeout). */
  connect(timeoutMs = 10000): Promise<WelcomeMsg> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`${this.opts.name}: no welcome within ${timeoutMs} ms`)),
        timeoutMs,
      );
      this.ws = new WebSocket(this.opts.url);
      const armor = this.opts.loadout?.armor ?? this.opts.armor ?? 'Medium';
      const loadout = this.opts.loadout ?? defaultLoadout(armor);
      this.ws.on('open', () =>
        this.send({
          t: 'hello',
          protocol: PROTOCOL_VERSION,
          name: this.opts.name,
          armor,
          moveChecksum: movementChecksum(armorMovement(armor)),
          weaponsChecksum: weaponsChecksum(),
          loadoutChecksum: loadoutTablesChecksum(),
          loadout,
          ...(this.opts.ticket ? { ticket: this.opts.ticket } : {}),
        }),
      );
      this.ws.on('message', (data, isBinary) => {
        if (isBinary) {
          const b = Array.isArray(data) ? Buffer.concat(data) : (data as Buffer);
          const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
          // Snapshots are unreliable (they would travel over UDP in a shipping build).
          this.inn.push(ab, true);
          return;
        }
        const raw = data.toString();
        const peek = decodeServer(raw);
        this.inn.push(raw, peek ? isUnreliable(peek) : false);
      });
      this.ws.on('close', () => {
        if (!this.closing) this.stats.closedUnexpectedly = true;
      });
      this.ws.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      this.onWelcome = (w) => {
        clearTimeout(timer);
        resolve(w);
      };
      this.onReject = (reason) => {
        clearTimeout(timer);
        reject(new Error(`${this.opts.name} rejected: ${reason}`));
      };
    });
  }

  private onWelcome: (w: WelcomeMsg) => void = () => {};
  private onReject: (reason: string) => void = () => {};

  private onServerMessage(raw: Wire): void {
    if (typeof raw !== 'string') {
      const snap = this.decoder.decode(raw);
      if (snap) this.onSnapshot(snap);
      return;
    }
    const msg = decodeServer(raw);
    if (msg) this.handle(msg);
  }

  private handle(msg: ServerMsg): void {
    // Social and voice messages are kept for tests (chat, votes, voice signalling).
    if (
      msg.t === 'chat' ||
      msg.t === 'quick' ||
      msg.t === 'mark' ||
      msg.t === 'votekick' ||
      msg.t === 'voicePeers' ||
      msg.t === 'rtc'
    ) {
      this.social.push(msg);
      if (this.social.length > 200) this.social.shift();
      return;
    }
    switch (msg.t) {
      case 'welcome': {
        this.welcome = msg;
        this.stats.welcomed = true;
        const { map, world } = getMap(msg.mapId);
        this.stats.checksumOk = map.checksum === msg.terrainChecksum;
        this.world = world;
        this.deployedKey = '';
        this.mapId = msg.mapId;
        this.match = msg.match;
        this.loadout = msg.loadout;
        this.clock = new ServerClock(msg.tickRate);
        this.startBehaviour(world, msg);
        this.onWelcome(msg);
        return;
      }
      case 'map': {
        const { map, world } = getMap(msg.mapId);
        this.stats.checksumOk = this.stats.checksumOk && map.checksum === msg.terrainChecksum;
        this.world = world;
        this.deployedKey = '';
        this.mapId = msg.mapId;
        this.mapChanges++;
        if (this.predictor) this.predictor.world = world;
        if (this.welcome) this.welcome = { ...this.welcome, team: msg.team };
        this.brain = this.opts.behaviour === 'ctf' ? this.makeBrain() : null;
        this.flying = [];
        return;
      }
      case 'loadoutState':
        this.pendingLoadout = { loadout: msg.loadout, life: msg.life };
        return;
      case 'result':
        this.results.push({ action: msg.action, ok: msg.ok, reason: msg.reason, when: msg.when });
        if (msg.action === 'deploy' && msg.ok) this.brain?.deployed();
        if (msg.action === 'vehicle' && !msg.ok) this.brain?.vehicleRefused(this.seq);
        if (this.results.length > 50) this.results.shift();
        return;
      case 'reject':
        this.stats.rejects.push(msg.reason);
        this.onReject(msg.reason);
        return;
      case 'roster':
        this.roster.clear();
        for (const p of msg.players) this.roster.set(p.id, p);
        for (const id of this.remotes.keys()) if (!this.roster.has(id)) this.remotes.delete(id);
        return;
      case 'events':
        for (const e of msg.e) this.onEvent(e);
        return;
      case 'pong':
        this.stats.rttMs.push(performance.now() - msg.clientTime);
        return;
    }
  }

  private onEvent(e: GameEvent): void {
    this.events.push(e);
    if (this.events.length > 500) this.events.shift();
    const me = this.playerId;
    switch (e.k) {
      case 'hit':
        if (e.a === me && e.v !== me) this.stats.damageDealt += e.dmg;
        if (e.v === me) {
          this.stats.damageTaken += e.dmg;
          this.lastPushedAt = performance.now();
        }
        if (e.a === me && e.v !== me && WEAPONS[e.w]?.kind === WeaponKind.Hitscan)
          this.stats.hitscanHits++;
        return;
      case 'kill':
        this.lastKillAt.set(e.v, performance.now());
        if (e.a === me && e.v !== me) this.stats.kills++;
        if (e.v === me) this.stats.deaths++;
        return;
      case 'boom': {
        if (Math.floor(e.id / 65536) !== me) return;
        const predicted = this.predictedDirect.get(e.id);
        this.predictedDirect.delete(e.id);
        if (predicted === undefined) return;
        const info = this.shotInfo.get(e.id);
        this.shotInfo.delete(e.id);
        if (predicted >= 0) {
          // A target killed by someone else before our disc arrived can't be hit: nothing to
          // register. Counted on its own, outside the agreement rate.
          const died = this.lastKillAt.get(predicted);
          const deadBefore =
            e.direct !== predicted &&
            died !== undefined &&
            info !== undefined &&
            died >= info.firedAt - 500;
          if (deadBefore) {
            this.stats.discTargetDead++;
            return;
          }
          this.stats.discPredictedDirect++;
          if (e.direct === predicted) this.stats.discConfirmedDirect++;
          else if (info && this.disagreements.length < 100)
            this.disagreements.push({
              predicted,
              server: e.direct,
              flightMs: Math.round(performance.now() - info.firedAt),
              pushedBeforeFireMs: Math.round(info.firedAt - info.pushedAt),
              impactErrorM: Math.hypot(e.x - info.x, e.y - info.y, e.z - info.z),
            });
        } else if (e.direct >= 0) {
          this.stats.discUnpredictedDirect++;
        }
        return;
      }
    }
  }

  private onSnapshot(snap: SnapshotPacket): void {
    if (this.world)
      this.deployedKey = syncDeployedWorld(this.world, snap.structures, this.deployedKey);
    this.stats.snapshots++;
    this.snapshotBytes += snap.bytes;
    this.lastSnapshot = snap;
    if (snap.match)
      this.match = matchFromSnapshot(snap.match, snap.tick, this.welcome?.mapPool ?? []);
    this.scores = { t: 'scores', rows: snap.scores };
    this.stats.serverInputLossPermille = snap.inputLossPermille;
    this.stats.serverTickMs = snap.serverTickMs;
    this.clock?.observe(snap.tick, performance.now());
    if (this.stats.snapshots % ACK_EVERY_SNAPSHOTS === 0) this.send({ t: 'ack', tick: snap.tick });
    for (const p of snap.players) {
      let r = this.remotes.get(p.id);
      if (!r) this.remotes.set(p.id, (r = new RemoteBuffer()));
      r.push(snap.tick, p);
    }
    const me = snap.self;
    if (!me || !this.predictor) return;
    const v = Math.hypot(me.s[3]!, me.s[4]!, me.s[5]!);
    if (v > this.stats.maxServerSpeed) this.stats.maxServerSpeed = v;
    if (me.life !== this.life) {
      if (this.life !== -1) this.stats.respawns++;
      this.life = me.life;
      // A new life may come with a new class and loadout (station, or picked while dead).
      if (this.pendingLoadout && this.pendingLoadout.life === me.life) {
        this.applyLoadout(this.pendingLoadout.loadout);
        this.pendingLoadout = null;
      }
      this.brain?.reset();
      this.predictor.reset(me.s);
    } else {
      const before = this.predictor.stats.corrections;
      this.predictor.reconcile(me.s, me.ack);
      // Events and snapshots travel the same link; a push lands within a few snapshots.
      if (this.predictor.stats.corrections > before && performance.now() - this.lastPushedAt < 500)
        this.stats.knockbackCorrections++;
    }
    const ps = this.predictor.stats;
    this.stats.predictionChecks = ps.checks;
    this.stats.corrections = ps.corrections;
    this.stats.combatResyncs = ps.combatResyncs;
    this.stats.maxCorrectionM = ps.maxError;
  }

  private applyLoadout(l: Loadout): void {
    this.loadout = l;
    if (!this.predictor) return;
    this.predictor.params = loadoutMovement(l);
    this.predictor.loadout = activeLoadout(l, !!this.welcome?.selfSplash);
  }

  private makeBrain(): CtfBot {
    const def = getMap(this.mapId).map.def;
    const routes = (def.botRoutes ?? []).map((r) => r.points);
    const generatorApproach = ([0, 1] as const).map(
      (t) => def.bases.find((b) => b.team === t)?.botHints?.generatorApproach ?? [],
    );
    return new CtfBot(this.world!, routes, this.playerId * 7919 + 101, {
      skill: 0.6,
      generatorApproach,
    });
  }

  private startBehaviour(world: MoveWorld, w: WelcomeMsg): void {
    const l = w.loadout;
    const params = loadoutMovement(l);
    const active = activeLoadout(l, !!w.selfSplash);
    const start = createPlayerSim(w.spawn, params, armorDef(l.armor).health, active);
    this.predictor = new Predictor(params, world, start, 1 / w.tickRate, w.playerId);
    this.predictor.loadout = active;
    if (this.opts.behaviour === 'ctf') this.brain = this.makeBrain();
    const clock = new FixedStep(w.tickRate);
    const phase = (w.playerId * 1.7) % (2 * Math.PI);
    let last = performance.now();
    if (!this.opts.passive) {
      this.timers.push(
        setInterval(() => {
          const now = performance.now();
          clock.advance((now - last) / 1000, () => this.inputTick(phase));
          last = now;
        }, 4),
      );
    }
    this.timers.push(
      setInterval(
        () => this.send({ t: 'ping', id: ++this.pingId, clientTime: performance.now() }),
        1000,
      ),
    );
  }

  /** Remote players as this bot currently sees them (100 ms in the past). */
  view(): RemoteView[] {
    const out: RemoteView[] = [];
    if (!this.clock?.ready) return out;
    const t = this.clock.renderTick(performance.now());
    for (const r of this.remotes.values()) {
      const v = r.sample(t);
      if (v) out.push({ ...v });
    }
    return out;
  }

  private targetsSeen(views: RemoteView[]): Target[] {
    const team = this.welcome?.team;
    return views
      .filter((v) => v.p.team !== team)
      .map((v) => {
        const p = armorMovement(v.p.armor);
        return {
          id: v.p.id,
          x: v.x,
          y: v.y,
          z: v.z,
          radius: p.radius,
          height: p.height,
          alive: v.p.alive,
          mass: p.mass,
        };
      });
  }

  /** One 60 Hz input. */
  private inputTick(phase: number): void {
    const p = this.predictor!;
    const seq = ++this.seq & 0xffff;
    const views = this.opts.behaviour !== 'ski' && this.opts.behaviour ? this.view() : [];
    const f =
      this.opts.script?.(seq, this) ??
      (this.opts.behaviour === 'fight'
        ? this.fightInput(seq, views)
        : this.opts.behaviour === 'ctf'
          ? this.ctfInput(seq, views)
          : this.skiInput(seq, phase));
    const shots: Shot[] = [];
    p.apply(f, shots);
    if (shots.length) this.onShots(shots);
    if (this.flying.length) this.flyPredicted(views);
    this.recent.push(f);
    if (this.recent.length > INPUT_REDUNDANCY) this.recent.shift();
    const now = performance.now();
    this.sendBinary(
      encodeInput({
        clientTime: now,
        // Also the server's delta baseline: only ticks we decoded and kept.
        lastSnapshotTick: this.lastSnapshot?.tick ?? 0,
        viewTick: this.clock?.ready ? this.clock.renderTick(now) : 0,
        frames: this.recent,
      }),
    );
    this.stats.inputsSent++;
  }

  /** The shared CTF brain, fed from our prediction and the snapshots. */
  private ctfInput(seq: number, views: RemoteView[]): InputFrame {
    const p = this.predictor!;
    const m = p.sim.move;
    const snap = this.lastSnapshot;
    const team = this.welcome!.team;
    const f = this.brain!.think({
      tick: this.seq,
      playing: this.match?.phase === 'playing',
      self: {
        id: this.playerId,
        team,
        alive: p.sim.combat.alive,
        x: m.px,
        y: m.py,
        z: m.pz,
        vx: m.vx,
        vy: m.vy,
        vz: m.vz,
        energy: m.energy,
        grounded: m.grounded,
        mode: m.mode,
        carrying: p.sim.combat.carrying === 1,
        weapons: this.loadout?.weapons ?? [],
        params: p.params,
        grenade: this.loadout?.grenade ?? -1,
        grenades: p.sim.combat.grenades,
        deployable: this.loadout?.deployable ?? 0,
        seat: { vid: p.sim.seat.vid, slot: p.sim.seat.slot },
      },
      players: views.map((v) => ({
        id: v.p.id,
        team: v.p.team,
        alive: v.p.alive,
        x: v.x,
        y: v.y,
        z: v.z,
        vx: v.vx,
        vy: v.vy,
        vz: v.vz,
      })),
      flags: (snap?.flags ?? []).map((fl) => ({
        team: fl.team,
        state: fl.state as FlagState,
        carrier: fl.carrier,
        x: fl.x,
        y: fl.y,
        z: fl.z,
        home: this.flagHome(fl.team),
      })),
      structures: (snap?.structures ?? []).map((st) => ({
        id: st.id,
        team: st.team,
        kind: st.kind,
        x: st.x,
        y: st.y,
        z: st.z,
        height: 2.5,
        online: st.online,
        health: st.health,
      })),
      vehicles: (snap?.vehicles ?? []).map((nv) => ({
        id: nv.id,
        kind: nv.kind,
        team: nv.team,
        x: nv.x,
        y: nv.y,
        z: nv.z,
        vx: nv.vx,
        vy: nv.vy,
        vz: nv.vz,
        health: nv.health,
        wreck: nv.wreck,
        seats: nv.seats,
      })),
    });
    if (this.brain!.takeDeploy()) this.send({ t: 'deploy' });
    const kind = this.brain!.takeVehicle();
    if (kind >= 0) this.send({ t: 'vehicle', kind });
    return { ...f, seq };
  }

  private homes = new Map<string, [number, number, number]>();
  private flagHome(team: 0 | 1): [number, number, number] {
    const key = `${this.mapId}/${team}`;
    let h = this.homes.get(key);
    if (!h) {
      const st = getMap(this.mapId).map.structures.find(
        (s) => s.kind === 'flag' && s.team === team,
      );
      h = st ? [...st.position] : [0, 0, 0];
      this.homes.set(key, h);
    }
    return h;
  }

  /** Ski in wide circles, jet now and then, hop occasionally. */
  private skiInput(seq: number, phase: number): InputFrame {
    const t = this.seq / 60;
    const fast = speedOf(this.predictor!.state) > 30;
    return {
      seq,
      moveX: 0,
      moveY: 127,
      buttons:
        Btn.Ski |
        (t % 5 > 3.8 || (t % 5 > 2 && !fast) ? Btn.Jet : 0) |
        (this.seq % 400 === 50 ? Btn.Jump : 0),
      yaw: quantizeYaw(phase + t * 0.35),
      pitch: 0,
    };
  }

  /**
   * Close in on the nearest visible enemy, strafe, and shoot: discs (led for the
   * target's velocity and our inherited velocity) up close, the chaingun far away.
   */
  private fightInput(seq: number, views: RemoteView[]): InputFrame {
    const sim = this.predictor!.sim;
    const m = sim.move;
    const myTeam = this.welcome!.team;
    const eye = m.py + armorMovement(this.welcome!.armor).eyeHeight;
    let best: RemoteView | null = null;
    let bestD = Infinity;
    for (const v of views) {
      if (!v.p.alive || v.p.team === myTeam) continue;
      const d = Math.hypot(v.x - m.px, v.y - m.py, v.z - m.pz);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    if (this.seq % 150 === 0) this.strafe = -this.strafe;
    if (!best) {
      // Nobody in sight: ski toward the middle of the map.
      return {
        seq,
        moveX: 0,
        moveY: 127,
        buttons: Btn.Ski | (this.seq % 300 < 60 ? Btn.Jet : 0),
        yaw: quantizeYaw(Math.atan2(m.px, m.pz)),
        pitch: 0,
      };
    }
    const disc = this.opts.discOnly || bestD < 120;
    const slot = disc ? 0 : 1;
    const def = WEAPONS[sim.combat.weapon]!;
    // Aim at the chest; lead discs by their flight time.
    let ax = best.x - m.px;
    let ay = best.y + 1.0 - eye;
    let az = best.z - m.pz;
    if (def.kind === WeaponKind.Projectile) {
      const k = def.inheritance;
      for (let i = 0; i < 2; i++) {
        const t = Math.hypot(ax, ay, az) / def.projectileSpeed;
        ax = best.x + (best.vx - m.vx * k) * t - m.px;
        ay = best.y + 1.0 + (best.vy - m.vy * k) * t - eye;
        az = best.z + (best.vz - m.vz * k) * t - m.pz;
      }
    }
    const yaw = Math.atan2(-ax, -az);
    const pitch = Math.atan2(ay, Math.hypot(ax, az));
    const fire =
      sim.combat.alive && sim.combat.slot === slot && bestD < (disc ? 160 : WEAPONS[1]!.range);
    return {
      seq,
      moveX: 127 * this.strafe,
      moveY: bestD > 45 ? 127 : bestD < 20 ? -127 : 0,
      buttons: withSlot(
        (bestD > 45 ? Btn.Ski : 0) | (this.seq % 240 < 40 ? Btn.Jet : 0) | (fire ? Btn.Fire : 0),
        slot,
      ),
      yaw: quantizeYaw(yaw),
      pitch: quantizePitch(pitch),
    };
  }

  private onShots(shots: Shot[]): void {
    for (const s of shots) {
      this.stats.shots++;
      if (WEAPONS[s.weapon]!.kind === WeaponKind.Projectile) {
        const p = spawnProjectile(s);
        this.flying.push(p);
        this.predictedDirect.set(p.id, -1);
        const now = performance.now();
        this.shotInfo.set(p.id, { firedAt: now, pushedAt: this.lastPushedAt, x: 0, y: 0, z: 0 });
        if (this.shotInfo.size > 200) this.shotInfo.delete(this.shotInfo.keys().next().value!);
      } else {
        this.stats.hitscanShots++;
      }
    }
    if (this.predictedDirect.size > 200)
      this.predictedDirect.delete(this.predictedDirect.keys().next().value!);
  }

  /** Fly our predicted discs one tick against the players as we see them. */
  private flyPredicted(views: RemoteView[]): void {
    const targets = this.targetsSeen(views);
    const dt = 1 / (this.welcome?.tickRate ?? 60);
    for (const p of this.flying) {
      const hit = stepProjectile(p, this.world!, targets, dt);
      if (hit && hit.direct >= 0) this.predictedDirect.set(p.id, hit.direct);
      const info = hit ? this.shotInfo.get(p.id) : undefined;
      if (hit && info) Object.assign(info, { x: hit.x, y: hit.y, z: hit.z });
    }
    this.flying = this.flying.filter((p) => p.alive);
  }

  /** Our predicted simulation (for tests and scripts). */
  get sim() {
    return this.predictor?.sim ?? null;
  }

  /** Our predicted position (for tests). */
  get predicted(): readonly [number, number, number] | null {
    const s = this.predictor?.state;
    return s ? [s.px, s.py, s.pz] : null;
  }

  send(msg: ClientMsg): void {
    this.out.push(encode(msg), isUnreliable(msg));
  }

  /** Inputs are unreliable: the redundancy window covers isolated losses. */
  sendBinary(buf: ArrayBuffer): void {
    this.out.push(buf, true);
  }

  /** Send raw data, bypassing the encoder and the network emulation (for abuse tests). */
  sendRaw(raw: string | ArrayBuffer | Uint8Array): void {
    this.ws?.send(raw);
  }

  close(): void {
    this.closing = true;
    for (const t of this.timers) clearInterval(t);
    this.out.clear();
    this.inn.clear();
    this.ws?.close();
  }
}
