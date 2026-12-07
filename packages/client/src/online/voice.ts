/**
 * Team voice (Sprint 8): WebRTC audio between teammates, one connection per teammate who has
 * voice on (a mesh). The game server only relays the offers, answers and ICE candidates, and only
 * within the team. Push to talk: the microphone track is enabled while the key is held.
 *
 * A mesh suits teams of up to 16 with push to talk (only the speaker sends). Larger channels or
 * proximity voice would move to an SFU; see TDD 12.
 */
import type { RtcKind } from '@spectrum/core';

export interface VoiceSignal {
  (to: number, kind: RtcKind, data: string): void;
}

interface Peer {
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  /** Candidates that arrived before the remote description. */
  pending: RTCIceCandidateInit[];
}

export class Voice {
  private mic: MediaStream | null = null;
  private peers = new Map<number, Peer>();
  private iceServers: RTCIceServer[] = [];
  /** Push to talk is held. */
  talking = false;
  private muted = new Set<number>();
  volume = 1;
  /** Who is talking right now (for the HUD), by player id. */
  readonly speaking = new Set<number>();
  private meters = new Map<number, { an: AnalyserNode; buf: Uint8Array<ArrayBuffer> }>();
  private ctx: AudioContext | null = null;

  constructor(
    private readonly myId: () => number,
    private readonly signal: VoiceSignal,
  ) {}

  get enabled(): boolean {
    return this.mic !== null;
  }

  /** Ask for the microphone. Throws if the player refuses. */
  async enable(): Promise<void> {
    if (this.mic) return;
    this.mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    for (const t of this.mic.getAudioTracks()) t.enabled = false;
  }

  disable(): void {
    for (const id of [...this.peers.keys()]) this.drop(id);
    for (const t of this.mic?.getTracks() ?? []) t.stop();
    this.mic = null;
    this.speaking.clear();
  }

  /** Push to talk. */
  setTalking(on: boolean): void {
    if (on === this.talking) return;
    this.talking = on;
    for (const t of this.mic?.getAudioTracks() ?? []) t.enabled = on;
  }

  mute(id: number, on: boolean): void {
    if (on) this.muted.add(id);
    else this.muted.delete(id);
    const p = this.peers.get(id);
    if (p) p.audio.muted = on;
  }

  isMuted(id: number): boolean {
    return this.muted.has(id);
  }

  setVolume(v: number): void {
    this.volume = v;
    for (const p of this.peers.values()) p.audio.volume = v;
  }

  /** The server's list of teammates with voice on: connect to new ones, drop the rest. */
  setPeers(ids: number[], iceServers: RTCIceServer[]): void {
    if (!this.mic) return;
    this.iceServers = iceServers;
    for (const id of [...this.peers.keys()]) if (!ids.includes(id)) this.drop(id);
    for (const id of ids) {
      if (this.peers.has(id)) continue;
      const p = this.open(id);
      // The lower id makes the offer, so each pair negotiates once.
      if (this.myId() < id) void this.offer(id, p);
    }
  }

  private open(id: number): Peer {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const audio = new Audio();
    audio.autoplay = true;
    audio.muted = this.muted.has(id);
    audio.volume = this.volume;
    const peer: Peer = { pc, audio, pending: [] };
    for (const t of this.mic!.getAudioTracks()) pc.addTrack(t, this.mic!);
    pc.onicecandidate = (e) => {
      if (e.candidate) this.signal(id, 'ice', JSON.stringify(e.candidate.toJSON()));
    };
    pc.ontrack = (e) => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      audio.srcObject = stream;
      this.meter(id, stream);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') this.drop(id);
    };
    this.peers.set(id, peer);
    return peer;
  }

  private async offer(id: number, p: Peer): Promise<void> {
    const o = await p.pc.createOffer();
    await p.pc.setLocalDescription(o);
    this.signal(id, 'offer', JSON.stringify(o));
  }

  /** A relayed signalling message from a teammate. */
  async onSignal(from: number, kind: RtcKind, data: string): Promise<void> {
    if (!this.mic) return;
    let p = this.peers.get(from);
    try {
      if (kind === 'offer') {
        p ??= this.open(from);
        await p.pc.setRemoteDescription(JSON.parse(data) as RTCSessionDescriptionInit);
        for (const c of p.pending.splice(0)) await p.pc.addIceCandidate(c);
        const a = await p.pc.createAnswer();
        await p.pc.setLocalDescription(a);
        this.signal(from, 'answer', JSON.stringify(a));
      } else if (kind === 'answer' && p) {
        await p.pc.setRemoteDescription(JSON.parse(data) as RTCSessionDescriptionInit);
        for (const c of p.pending.splice(0)) await p.pc.addIceCandidate(c);
      } else if (kind === 'ice' && p) {
        const c = JSON.parse(data) as RTCIceCandidateInit;
        if (p.pc.remoteDescription) await p.pc.addIceCandidate(c);
        else p.pending.push(c);
      }
    } catch (e) {
      console.warn('voice signalling failed', e);
    }
  }

  /** Connection state per peer (tests and the debug overlay). */
  states(): Record<number, string> {
    const out: Record<number, string> = {};
    for (const [id, p] of this.peers) out[id] = p.pc.connectionState;
    return out;
  }

  private meter(id: number, stream: MediaStream): void {
    try {
      this.ctx ??= new AudioContext();
      const an = this.ctx.createAnalyser();
      an.fftSize = 256;
      this.ctx.createMediaStreamSource(stream).connect(an);
      this.meters.set(id, { an, buf: new Uint8Array(new ArrayBuffer(an.fftSize)) });
    } catch {
      /* no meter: speaking icons stay off */
    }
  }

  /** Update who is speaking (call a few times a second). */
  update(): void {
    this.speaking.clear();
    for (const [id, m] of this.meters) {
      m.an.getByteTimeDomainData(m.buf);
      let peak = 0;
      for (const v of m.buf) peak = Math.max(peak, Math.abs(v - 128));
      if (peak > 6 && !this.muted.has(id)) this.speaking.add(id);
    }
  }

  private drop(id: number): void {
    const p = this.peers.get(id);
    if (!p) return;
    p.pc.close();
    p.audio.srcObject = null;
    this.peers.delete(id);
    this.meters.delete(id);
    this.speaking.delete(id);
  }
}
