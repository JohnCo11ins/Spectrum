import { describe, expect, it } from 'vitest';
import {
  Btn,
  INPUT_REDUNDANCY,
  PLAYER_PACKED_LENGTH,
  armorMovement,
  createPlayerSim,
  decodeInput,
  decodeSnapshot,
  encodeInput,
  encodeSnapshot,
  packPlayer,
  snapshotBytes,
  type SnapshotPacket,
} from '../src/index.js';

describe('binary codec', () => {
  it('round-trips an input packet', () => {
    const p = {
      clientTime: 123456789,
      lastSnapshotTick: 9001,
      viewTick: 8994.37,
      frames: [1, 2, 3, 4].map((seq) => ({
        seq,
        moveX: -127,
        moveY: 127,
        buttons: Btn.Fire | 0xc0,
        yaw: 65535,
        pitch: -32767,
      })),
    };
    expect(decodeInput(encodeInput(p), INPUT_REDUNDANCY)).toEqual(p);
    expect(new Uint8Array(encodeInput(p)).length).toBe(18 + 4 * 9);
  });

  it('rejects malformed input packets', () => {
    const good = encodeInput({
      clientTime: 0,
      lastSnapshotTick: 0,
      viewTick: 0,
      frames: [{ seq: 1, moveX: 0, moveY: 0, buttons: 0, yaw: 0, pitch: 0 }],
    });
    expect(decodeInput(good.slice(0, 20), 4)).toBeNull(); // truncated
    expect(decodeInput(new Uint8Array([2, 0, 0]), 4)).toBeNull(); // wrong type
    const big = encodeInput({
      clientTime: 0,
      lastSnapshotTick: 0,
      viewTick: 0,
      frames: Array.from({ length: 5 }, (_, i) => ({
        seq: i,
        moveX: 0,
        moveY: 0,
        buttons: 0,
        yaw: 0,
        pitch: 0,
      })),
    });
    expect(decodeInput(big, 4)).toBeNull(); // too many frames
    const nan = new DataView(good.slice(0));
    nan.setFloat64(9, NaN, true);
    expect(decodeInput(nan.buffer, 4)).toBeNull();
  });

  it('round-trips a snapshot: self exact, others quantised', () => {
    const sim = createPlayerSim([1.234567891, 100.5, -3.3333333], armorMovement('Light'), 75);
    sim.move.vx = 123.456789;
    const snap: SnapshotPacket = {
      tick: 77777,
      serverTickMs: 0.42,
      rttMs: 151,
      inputLossPermille: 12,
      self: { ack: 65535, life: 3, s: packPlayer(sim) },
      players: [
        {
          id: 9,
          team: 1,
          armor: 'Heavy',
          alive: true,
          mode: 3,
          x: 1000.123,
          y: -5.5,
          z: -999.996,
          vx: 200.01,
          vy: -9.99,
          vz: 0.013,
          yaw: 40000,
          pitch: -1234,
          health: 0.5,
          energy: 1,
          weapon: 1,
          life: 300,
        },
      ],
      projectiles: [
        { id: 9 * 65536 + 12, weapon: 0, x: 1.111, y: 2.222, z: 3.333, vx: 82, vy: 0, vz: -41 },
      ],
    };
    const back = decodeSnapshot(encodeSnapshot(snap))!;
    expect(back.self!.s).toEqual(snap.self!.s);
    expect(back.self!.s.length).toBe(PLAYER_PACKED_LENGTH);
    expect(back.self!.ack).toBe(65535);
    const p = back.players[0]!;
    expect(p).toMatchObject({
      id: 9,
      team: 1,
      armor: 'Heavy',
      alive: true,
      mode: 3,
      yaw: 40000,
      pitch: -1234,
      weapon: 1,
      life: 300 & 0xff,
    });
    expect(Math.abs(p.x - 1000.123)).toBeLessThanOrEqual(0.005);
    expect(Math.abs(p.z + 999.996)).toBeLessThanOrEqual(0.005);
    expect(Math.abs(p.vx - 200.01)).toBeLessThanOrEqual(0.0101);
    expect(p.health).toBeCloseTo(0.5, 2);
    expect(back.projectiles[0]!.id).toBe(9 * 65536 + 12);
    expect(back).toMatchObject({
      tick: 77777,
      serverTickMs: 0.42,
      rttMs: 151,
      inputLossPermille: 12,
    });
  });

  it('a truncated snapshot decodes to null', () => {
    const buf = encodeSnapshot({
      tick: 1,
      serverTickMs: 0,
      rttMs: 0,
      inputLossPermille: 0,
      self: null,
      players: [],
      projectiles: [],
    });
    expect(decodeSnapshot(buf.slice(0, 5))).toBeNull();
  });

  it('a 16-player match fits the 256 kbit/s down budget without delta compression', () => {
    // 32 players needs delta compression against the acked baseline (Sprint 4, with 32-player matches).
    const bitsPerSec = snapshotBytes(15, 20) * 30 * 8;
    expect(bitsPerSec).toBeLessThan(256_000);
  });
});
