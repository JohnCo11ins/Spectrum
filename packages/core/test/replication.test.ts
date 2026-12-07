import { describe, expect, it } from 'vitest';
import {
  Btn,
  INPUT_REDUNDANCY,
  Maps,
  MovementAuthority,
  Predictor,
  armorMovement,
  decodeClient,
  decodeInputs,
  encodeInputs,
  loadMap,
  packState,
  quantizeYaw,
  worldFromMap,
  type InputFrame,
} from '../src/index.js';

const map = loadMap(Maps.test_terrain!);
const world = worldFromMap(map);
const p = armorMovement('Medium');
const spawn = map.spawns[0]!.position;
const DT = 1 / 60;

function input(seq: number): InputFrame {
  const t = seq / 60;
  return {
    seq: seq & 0xffff,
    moveX: 0,
    moveY: seq % 300 < 200 ? 127 : 0,
    buttons: Btn.Ski | (seq % 240 > 180 ? Btn.Jet : 0) | (seq % 500 === 7 ? Btn.Jump : 0),
    yaw: quantizeYaw(t * 0.4),
    pitch: 0,
  };
}

/** Sends with redundancy through a lossy pipe; returns the predictor and authority after `n` ticks. */
function run(n: number, lose: (i: number) => boolean, reorder = false) {
  const server = new MovementAuthority(p, world, spawn, { dt: DT });
  const client = new Predictor(p, world, server.state, DT);
  const sent: InputFrame[] = [];
  const inflight: InputFrame[][] = [];
  let maxErr = 0;
  for (let i = 1; i <= n; i++) {
    const f = input(i);
    client.apply(f);
    sent.push(f);
    const msg = sent.slice(-INPUT_REDUNDANCY);
    if (!lose(i)) inflight.push(decodeInputs(encodeInputs(msg)));
    if (reorder && inflight.length >= 2 && i % 7 === 0) inflight.reverse();
    // One-tick-latency network: deliver what is in flight, then the server ticks.
    for (const m of inflight.splice(0)) server.receive(m);
    server.tick();
    if (i % 2 === 0)
      maxErr = Math.max(maxErr, client.reconcile(packState(server.state), server.lastSeq));
  }
  return { server, client, maxErr };
}

describe('server authority + client prediction', () => {
  it('a clean connection predicts bit-exactly (never corrects)', () => {
    const { server, client } = run(1200, () => false);
    expect(server.stats.applied).toBe(1200);
    expect(client.stats.corrections).toBe(0);
    expect(client.stats.checks).toBeGreaterThan(500);
    expect(packState(client.state)).toEqual(packState(server.state));
  });

  it('redundancy covers isolated losses with no corrections', () => {
    const { server, client } = run(1200, (i) => i % 10 === 3 || i % 37 === 0);
    expect(server.stats.applied).toBe(1200);
    expect(client.stats.corrections).toBe(0);
  });

  it('a burst longer than the redundancy window forces a correction, then converges', () => {
    const { server, client } = run(900, (i) => i >= 300 && i < 300 + INPUT_REDUNDANCY + 3);
    expect(server.stats.applied).toBeLessThan(900);
    expect(client.stats.corrections).toBeGreaterThan(0);
    // After the final reconcile the client is back on the server's timeline.
    client.reconcile(packState(server.state), server.lastSeq);
    expect(packState(client.state)).toEqual(packState(server.state));
  });

  it('ignores duplicate and stale frames', () => {
    const server = new MovementAuthority(p, world, spawn, { dt: DT });
    server.receive([input(1), input(2)]);
    server.receive([input(1), input(2), input(3)]);
    server.receive([input(2)]);
    server.tick();
    expect(server.stats.stale).toBe(3);
    expect(server.lastSeq).toBe(3);
  });

  it('handles sequence wraparound', () => {
    const server = new MovementAuthority(p, world, spawn, { dt: DT });
    server.receive([input(65534), input(65535), input(65536), input(65537)]);
    server.tick();
    expect(server.lastSeq).toBe(1);
    expect(server.stats.applied).toBe(4);
  });

  it('caps movement at real time (speed-hack guard)', () => {
    const server = new MovementAuthority(p, world, spawn, { dt: DT, maxBurst: 10 });
    const flood: InputFrame[] = [];
    for (let i = 1; i <= 600; i++) flood.push(input(i));
    for (let k = 0; k < 600; k += 20) server.receive(flood.slice(k, k + 20));
    let steps = 0;
    for (let t = 0; t < 60; t++) steps += server.tick();
    // 60 ticks may apply at most 60 steps plus the initial burst allowance.
    expect(steps).toBeLessThanOrEqual(70);
  });

  it('keeps simulating a client that goes quiet (no mid-air hang)', () => {
    const server = new MovementAuthority(p, world, spawn, { dt: DT });
    const y0 = server.state.py;
    server.state.py += 50;
    for (let t = 0; t < 180; t++) server.tick();
    expect(server.stats.idleSteps).toBeGreaterThan(90);
    expect(server.state.py).toBeLessThan(y0 + 50 - 10);
  });

  it('decodes input messages and rejects junk', () => {
    const f = encodeInputs([input(1), input(2)]);
    expect(decodeClient(JSON.stringify({ t: 'input', f }))).toEqual({ t: 'input', f });
    expect(decodeClient(JSON.stringify({ t: 'input', f: 'x'.repeat(200) }))).toBeNull();
    expect(
      decodeClient(JSON.stringify({ t: 'hello', protocol: 2, name: 'a', armor: 'Titan' })),
    ).toEqual({
      t: 'hello',
      protocol: 2,
      name: 'a',
    });
  });
});
