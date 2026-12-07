import { describe, expect, it } from 'vitest';
import {
  type NetMatch,
  type NetScore,
  Btn,
  INPUT_REDUNDANCY,
  PLAYER_PACKED_LENGTH,
  armorMovement,
  createPlayerSim,
  decodeInput,
  encodeInput,
  packPlayer,
  NO_BASELINE,
  RemoteBuffer,
  SnapshotDecoder,
  SnapshotEncoder,
  type NetPlayer,
  type SnapshotFrame,
  type NetVehicle,
  createVehicle,
  enterVehicle,
  unpackPlayer,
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

  const player = (id: number, x: number, z: number, extra: Partial<NetPlayer> = {}): NetPlayer => ({
    id,
    team: 1,
    armor: 'Heavy',
    alive: true,
    carrying: false,
    mode: 3,
    x,
    y: -5.5,
    z,
    vx: 200.01,
    vy: -9.99,
    vz: 0.013,
    yaw: 40000,
    pitch: -1234,
    health: 0.5,
    energy: 1,
    weapon: 1,
    life: 300,
    ...extra,
  });

  function frame(
    tick: number,
    players: NetPlayer[],
    extra: Partial<SnapshotFrame> = {},
  ): SnapshotFrame {
    const sim = createPlayerSim([1.234567891, 100.5, -3.3333333], armorMovement('Light'), 75);
    sim.move.vx = 123.456789 + tick;
    return {
      tick,
      serverTickMs: 0.42,
      rttMs: 151,
      inputLossPermille: 12,
      self: { ack: 65535, life: 3, s: packPlayer(sim) },
      players,
      structures: [
        {
          id: 3,
          kind: 3,
          team: 0,
          online: true,
          powered: false,
          health: 0.25,
          yaw: 65000,
          pitch: -300,
          x: 10,
          y: 80.5,
          z: -700,
          owner: -1,
        },
      ],
      flags: [
        { team: 0, state: 0, carrier: -1, x: 0, y: 76.1, z: -736 },
        { team: 1, state: 1, carrier: 9, x: 5, y: 80, z: 700 },
      ],
      vehicles: [],
      projectiles: [
        {
          id: 9 * 65536 + 12,
          weapon: 0,
          age: 3,
          x: 1.111,
          y: 2.222,
          z: 3.333,
          vx: 82,
          vy: 0,
          vz: -41,
        },
      ],
      match: null,
      scores: [],
      ...extra,
    };
  }

  const score = (id: number, kills: number, ping = 40): NetScore => ({
    id,
    score: kills * 10,
    kills,
    deaths: 1,
    captures: 0,
    returns: 0,
    flagTakes: 0,
    repairs: 0,
    destroys: 0,
    ping,
    bot: id > 10,
  });
  const match = (captures: [number, number], votes: number[] = []): NetMatch => ({
    phase: 1,
    endTick: 123456,
    captures,
    captureLimit: 5,
    power: [true, false],
    winner: -2,
    votes,
  });

  it('carries vehicles with seats, and a driver’s own state with the vehicle in it', () => {
    const v: NetVehicle = {
      id: 2,
      kind: 2,
      team: 1,
      wreck: false,
      boosting: true,
      flare: false,
      grounded: false,
      x: 12.34,
      y: 150.5,
      z: -400.01,
      vx: 40.02,
      vy: -3.5,
      vz: 0,
      yaw: 65000,
      pitch: -2000,
      roll: 9000,
      health: 0.6,
      seats: [7, -1, 12, -1, -1],
    };
    const sim = createPlayerSim([0, 100, 0], armorMovement('Medium'), 110);
    enterVehicle(sim, 2, createVehicle(2, 0, 100, 0, 1.25), 0);
    const enc = new SnapshotEncoder();
    const dec = new SnapshotDecoder();
    const a = dec.decode(
      enc.encode(frame(10, [], { vehicles: [v], self: { ack: 5, life: 1, s: packPlayer(sim) } })),
    )!;
    expect(a.vehicles).toHaveLength(1);
    expect(a.vehicles[0]).toMatchObject({ ...v, health: 153 / 255 });
    expect(a.self!.s).toEqual(packPlayer(sim));
    expect(unpackPlayer(a.self!.s).veh).toEqual(sim.veh);
    enc.ack(10);
    const b = dec.decode(
      enc.encode(frame(12, [], { vehicles: [{ ...v, yaw: 100, seats: [7, 3, 12, -1, -1] }] })),
    )!;
    // The yaw wrapped the short way, and the new gunner arrived.
    expect(b.vehicles[0]!.yaw).toBe(100);
    expect(b.vehicles[0]!.seats).toEqual([7, 3, 12, -1, -1]);
    enc.ack(12);
    expect(dec.decode(enc.encode(frame(14, [], { vehicles: [] })))!.vehicles).toEqual([]);
  });

  it('holds far players: the row the client has, two bytes, skipped by the remote buffer', () => {
    const enc = new SnapshotEncoder();
    const dec = new SnapshotDecoder();
    const buf = new RemoteBuffer();
    const a = dec.decode(enc.encode(frame(10, [player(4, 100, 0)])))!;
    buf.push(10, a.players[0]!);
    enc.ack(10);
    // The player moved, but is held this snapshot: the client gets its old row back.
    const heldBytes = enc.encode(frame(12, [player(4, 105, 0)], { hold: new Set([4]) }));
    const b = dec.decode(heldBytes)!;
    expect(b.players[0]!.x).toBe(a.players[0]!.x);
    buf.push(12, b.players[0]!);
    expect(buf.latest!.tick).toBe(10); // a moving player twice in one place: skipped
    enc.ack(12);
    // Released: the real position arrives, against the held baseline.
    const freshBytes = enc.encode(frame(14, [player(4, 110, 0)]));
    const c = dec.decode(freshBytes)!;
    expect(c.players[0]!.x).toBeCloseTo(110, 2);
    buf.push(14, c.players[0]!);
    expect(buf.latest!.tick).toBe(14);
    expect(heldBytes.byteLength).toBeLessThan(freshBytes.byteLength);
    // A player standing still is never mistaken for a hold.
    const still = new RemoteBuffer();
    const p0 = { ...player(5, 0, 0), vx: 0, vy: 0, vz: 0 };
    still.push(1, p0);
    still.push(3, { ...p0 });
    expect(still.latest!.tick).toBe(3);
  });

  it('carries the match and scoreboard, sending unchanged scores for two bytes', () => {
    const enc = new SnapshotEncoder();
    const dec = new SnapshotDecoder();
    const rows = Array.from({ length: 32 }, (_, i) => score(i, i % 4, 30 + i));
    const first = dec.decode(enc.encode(frame(10, [], { match: match([1, 2]), scores: rows })))!;
    expect(first.match).toEqual(match([1, 2], [0, 0, 0, 0, 0, 0, 0, 0]));
    expect(first.scores).toHaveLength(32);
    expect(first.scores[5]).toEqual(score(5, 1, 40)); // 35 ms is sent in 10 ms steps
    enc.ack(10);
    // Nothing changed: the snapshot is no bigger than one with no match or scores at all.
    const quiet = enc.encode(
      frame(12, [], { match: match([1, 2]), scores: rows, projectiles: [] }),
    );
    const bare = new SnapshotEncoder();
    bare.encode(frame(10, []));
    bare.ack(10);
    const empty = bare.encode(frame(12, [], { projectiles: [] }));
    expect(quiet.byteLength - empty.byteLength).toBeLessThanOrEqual(3);
    const q = dec.decode(quiet)!;
    expect(q.scores).toHaveLength(32);
    expect(q.match!.captures).toEqual([1, 2]);
    enc.ack(12);
    // A kill, a player leaving, a capture and a vote.
    const next = rows.filter((r) => r.id !== 7).map((r) => (r.id === 3 ? score(3, 9, 33) : r));
    const ended = { ...match([1, 3], [0, 2]), phase: 2, winner: 1 };
    const back = dec.decode(enc.encode(frame(14, [], { match: ended, scores: next })))!;
    expect(back.scores).toHaveLength(31);
    expect(back.scores.find((r) => r.id === 3)).toEqual(score(3, 9, 30));
    expect(back.scores.some((r) => r.id === 7)).toBe(false);
    expect(back.match).toMatchObject({ phase: 2, winner: 1, captures: [1, 3] });
    expect(back.match!.votes.slice(0, 2)).toEqual([0, 2]);
  });

  it('round-trips a full snapshot: self exact, others quantised', () => {
    const enc = new SnapshotEncoder();
    const dec = new SnapshotDecoder();
    const f = frame(77777, [player(9, 1000.123, -999.996, { carrying: true })]);
    const back = dec.decode(enc.encode(f))!;
    expect(back.baseTick).toBe(NO_BASELINE);
    expect(back.self!.s).toEqual(f.self!.s);
    expect(back.self!.s.length).toBe(PLAYER_PACKED_LENGTH);
    expect(back.self!.ack).toBe(65535);
    const p = back.players[0]!;
    expect(p).toMatchObject({
      id: 9,
      team: 1,
      armor: 'Heavy',
      alive: true,
      carrying: true,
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
    expect(back.structures[0]).toMatchObject({
      id: 3,
      kind: 3,
      team: 0,
      online: true,
      powered: false,
      yaw: 65000,
      pitch: -300,
      owner: -1,
    });
    expect(back.flags[1]).toMatchObject({ team: 1, state: 1, carrier: 9 });
    expect(back.newProjectiles[0]!.id).toBe(9 * 65536 + 12);
    expect(back.newProjectiles[0]!.vz).toBe(-41);
    expect(back).toMatchObject({
      tick: 77777,
      serverTickMs: 0.42,
      rttMs: 151,
      inputLossPermille: 12,
    });
  });

  it('encodes against the acked baseline and rebuilds the same state', () => {
    const enc = new SnapshotEncoder();
    const dec = new SnapshotDecoder();
    const players = (t: number) =>
      Array.from({ length: 31 }, (_, i) => player(i + 2, 100 + i * 3 + t * 0.5, -50 + t * 0.4));
    const full = enc.encode(frame(100, players(100)));
    expect(dec.decode(full)).not.toBeNull();
    enc.ack(100);
    // Players moved a little, one left, one joined; the projectile is old news; yaw wraps.
    const next = players(102).filter((p) => p.id !== 5);
    next.push(player(200, 7, 7));
    next[0]!.yaw = 10;
    const f2 = frame(102, next, { projectiles: [] });
    const delta = enc.encode(f2);
    const back = dec.decode(delta)!;
    expect(back.baseTick).toBe(100);
    expect(delta.byteLength).toBeLessThan(full.byteLength * 0.75);
    expect(back.players.map((p) => p.id)).toEqual(next.map((p) => p.id));
    expect(back.players[0]!.yaw).toBe(10);
    const again = new SnapshotDecoder().decode(new SnapshotEncoder().encode(f2))!;
    expect(back.players).toEqual(again.players);
    expect(back.self!.s).toEqual(f2.self!.s);
    expect(back.projectiles).toHaveLength(0); // gone since the baseline
    // A snapshot whose baseline the client doesn't have is dropped, not misread.
    expect(new SnapshotDecoder().decode(delta)).toBeNull();
  });

  it('sends a projectile once, at full precision', () => {
    const enc = new SnapshotEncoder();
    const dec = new SnapshotDecoder();
    dec.decode(enc.encode(frame(1, [])));
    enc.ack(1);
    const b = dec.decode(enc.encode(frame(2, [])))!;
    expect(b.newProjectiles).toHaveLength(0);
    expect(b.projectiles).toHaveLength(1);
  });

  it('a truncated or padded snapshot decodes to null', () => {
    const buf = new SnapshotEncoder().encode(frame(1, [player(2, 0, 0)]));
    expect(new SnapshotDecoder().decode(buf.slice(0, 20))).toBeNull();
    const padded = new Uint8Array(buf.byteLength + 1);
    padded.set(new Uint8Array(buf));
    expect(new SnapshotDecoder().decode(padded)).toBeNull();
  });

  it('a 32-player match fits the 256 kbit/s down budget with delta compression', () => {
    // 31 others skiing at ~30 m/s, 20 projectiles in flight, a new projectile every snapshot.
    const enc = new SnapshotEncoder();
    const dec = new SnapshotDecoder();
    let bytes = 0;
    for (let k = 0; k < 60; k++) {
      const t = 1000 + k * 2;
      const ps = Array.from({ length: 31 }, (_, i) =>
        player(i + 2, 100 * Math.cos(i + t / 60) + i, 100 * Math.sin(i + t / 60), {
          vx: -30 * Math.sin(i + t / 60),
          vz: 30 * Math.cos(i + t / 60),
          vy: (t % 37) - 18,
          yaw: (t * 300 + i * 999) & 0xffff,
          pitch: (t * 13) % 3000,
          energy: (t % 100) / 100,
        }),
      );
      const proj = Array.from({ length: 20 }, (_, i) => ({
        id: (2 + i) * 65536 + Math.floor(k / 2) + i * 100,
        weapon: 0,
        age: 1,
        x: i,
        y: 50,
        z: k,
        vx: 80,
        vy: 0,
        vz: 0,
      }));
      const buf = enc.encode(frame(t, ps, { projectiles: proj }));
      bytes += buf.byteLength;
      dec.decode(buf);
      enc.ack(t);
    }
    const bitsPerSec = (bytes / 60) * 30 * 8;
    expect(bitsPerSec).toBeLessThan(256_000);
  });
});
