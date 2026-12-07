import { afterEach, describe, expect, it } from 'vitest';
import {
  Btn,
  Flags,
  STRUCTURE_ID_BASE,
  StructureKind,
  VEHICLES,
  VEHICLE_ID_BASE,
  VehicleKind,
  quantizePitch,
  quantizeYaw,
  spawnProjectile,
  stepProjectile,
  weaponId,
  withSlot,
  type GameEvent,
  type InputFrame,
} from '@spectrum/core';
import { GameServer } from '../src/index.js';

let server: GameServer | null = null;
afterEach(async () => {
  await server?.stop();
  server = null;
});

function newServer(flags?: Flags): { s: GameServer; events: GameEvent[] } {
  const events: GameEvent[] = [];
  const s = new GameServer({
    port: 0,
    mapId: 'ctf_frostline',
    // The scripted positions are on the authored (32-player) layout.
    net: { maxPlayers: 32 },
    ctf: { warmupSeconds: 0, minPlayersToStart: 1 },
    onEvent: (e) => events.push(e),
    ...(flags ? { flags } : {}),
  });
  server = s;
  return { s, events };
}

/** Feeds one input per tick to each listed player. */
class Driver {
  private seq = new Map<number, number>();
  constructor(private s: GameServer) {}
  frame(id: number, o: Partial<InputFrame> & { yawRad?: number; pitchRad?: number } = {}) {
    const seq = (this.seq.get(id) ?? 0) + 1;
    this.seq.set(id, seq);
    return {
      seq: seq & 0xffff,
      moveX: o.moveX ?? 0,
      moveY: o.moveY ?? 0,
      buttons: o.buttons ?? 0,
      yaw: quantizeYaw(o.yawRad ?? Math.PI),
      pitch: quantizePitch(o.pitchRad ?? 0),
    };
  }
  run(
    ticks: number,
    inputs: Record<
      number,
      (i: number) => Partial<InputFrame> & { yawRad?: number; pitchRad?: number }
    >,
  ) {
    for (let i = 0; i < ticks; i++) {
      for (const [id, f] of Object.entries(inputs))
        this.s.player(Number(id))!.receive([this.frame(Number(id), f(i))]);
      this.s.simulate(1);
    }
  }
}

const padOf = (s: GameServer, team: number) =>
  s.game.structures.find((st) => st.kind === StructureKind.LaunchPad && st.team === team)!;

function atPad(s: GameServer, id: number, dx = 0) {
  const pad = padOf(s, s.teamOfPlayer(id));
  s.teleport(id, pad.x + dx, pad.y + 0.5, pad.z + 2);
}

const vehicleOf = (s: GameServer, id: number) => {
  const vid = s.player(id)!.sim.seat.vid;
  return vid >= 0 ? s.vehicles.vehicles.get(vid) : undefined;
};

describe('Launch Pads', () => {
  it('each base has a powered Launch Pad that spawns a vehicle with the player at the controls', () => {
    const { s, events } = newServer();
    expect(padOf(s, 0)).toBeTruthy();
    expect(padOf(s, 1)).toBeTruthy();
    const a = s.addPuppet('A');
    s.simulate(2);
    atPad(s, a);
    s.simulate(2);
    s.message(a, { t: 'vehicle', kind: VehicleKind.Skimmer });
    const v = vehicleOf(s, a)!;
    expect(v).toBeTruthy();
    expect(v.seats[0]).toBe(a);
    expect(s.player(a)!.sim.veh).toBe(v.state);
    s.simulate(2);
    expect(events.some((e) => e.k === 'vehicle' && e.action === 'spawn' && e.by === a)).toBe(true);
  });

  it('refuses away from the pad, on an occupied pad, past the team limit and on cooldown', () => {
    const { s } = newServer();
    const a = s.addPuppet('A');
    const b = s.addPuppet('B');
    const c = s.addPuppet('C');
    s.simulate(2);
    // Same team for the limit checks.
    expect(s.teamOfPlayer(a)).not.toBe(s.teamOfPlayer(b));
    const mate = s.teamOfPlayer(c) === s.teamOfPlayer(a) ? c : b;
    expect(s.vehicles.refuse(riderOf(s, a), 9, null, s.flags)).toBe('no such vehicle');
    expect(s.vehicles.refuse(riderOf(s, a), 0, null, s.flags)).toBe('stand on your Launch Pad');
    atPad(s, a);
    s.simulate(1);
    s.message(a, { t: 'vehicle', kind: VehicleKind.Swift });
    expect(vehicleOf(s, a)?.state.kind).toBe(VehicleKind.Swift);
    atPad(s, mate, 2);
    s.simulate(1);
    const pad = padOf(s, s.teamOfPlayer(a));
    expect(s.vehicles.refuse(riderOf(s, mate), VehicleKind.Skimmer, pad, s.flags)).toBe(
      'pad occupied',
    );
    // Fly the Swift away: the Swift is on cooldown, and the limit is two.
    const d = new Driver(s);
    d.run(240, { [a]: () => ({ moveY: 127, pitchRad: 0.3 }) });
    expect(s.vehicles.refuse(riderOf(s, mate), VehicleKind.Swift, pad, s.flags)).toMatch(
      /ready in/,
    );
    expect(s.vehicles.refuse(riderOf(s, mate), VehicleKind.Skimmer, pad, s.flags)).toBeNull();
  });

  it('needs generator power, and a vehicle kill switch turns one off', () => {
    const flags = new Flags();
    flags.set('veh.Ferry.Enabled', false);
    const { s } = newServer(flags);
    const a = s.addPuppet('A');
    s.simulate(2);
    atPad(s, a);
    s.simulate(1);
    const pad = padOf(s, s.teamOfPlayer(a));
    expect(s.vehicles.refuse(riderOf(s, a), VehicleKind.Ferry, pad, s.flags)).toMatch(/disabled/);
    const gen = s.game.structures.find(
      (st) => st.kind === StructureKind.Generator && st.team === s.teamOfPlayer(a),
    )!;
    s.game.damageStructure(STRUCTURE_ID_BASE + gen.id, 1e6, 99, s.teamOfPlayer(a) === 0 ? 1 : 0);
    expect(pad.powered).toBe(false);
    expect(s.vehicles.refuse(riderOf(s, a), VehicleKind.Skimmer, pad, s.flags)).toBe(
      'Launch Pad has no power',
    );
  });
});

function riderOf(s: GameServer, id: number) {
  const m = s.player(id)!;
  return {
    id,
    team: s.teamOfPlayer(id) as 0 | 1,
    sim: m.sim,
    input: m.lastInput,
    radius: m.params.radius,
    height: m.params.height,
    mass: m.params.mass,
  };
}

describe('seats', () => {
  it('drive, get out with Use, walk back and get in again', () => {
    const { s } = newServer();
    const a = s.addPuppet('A');
    s.simulate(2);
    atPad(s, a);
    s.simulate(1);
    s.message(a, { t: 'vehicle', kind: VehicleKind.Skimmer });
    const v = vehicleOf(s, a)!;
    const d = new Driver(s);
    const yaw = v.state.yaw;
    d.run(180, { [a]: () => ({ moveY: 127, yawRad: yaw }) });
    const moved = Math.hypot(v.state.px - padOf(s, 0).x, v.state.pz - padOf(s, 0).z);
    expect(moved).toBeGreaterThan(20);
    // Brake, then Use.
    d.run(240, { [a]: () => ({ moveY: -127, yawRad: yaw }) });
    d.run(2, { [a]: (i) => ({ buttons: i === 0 ? Btn.Use : 0, yawRad: yaw }) });
    expect(s.player(a)!.sim.seat.vid).toBe(-1);
    expect(v.seats[0]).toBe(-1);
    d.run(10, { [a]: () => ({ yawRad: yaw }) });
    // The empty bike stays put; Use beside it gets back in.
    d.run(2, { [a]: (i) => ({ buttons: i === 0 ? Btn.Use : 0, yawRad: yaw }) });
    expect(vehicleOf(s, a)).toBe(v);
    expect(v.seats[0]).toBe(a);
  });

  it('a Ferry seats a pilot and riders; seat keys switch seats; the gunner fires the belly cannon', () => {
    const { s, events } = newServer();
    const a = s.addPuppet('A');
    const b = s.addPuppet('B');
    const c = s.addPuppet('C');
    s.simulate(2);
    const team = s.teamOfPlayer(a);
    const mate = s.teamOfPlayer(b) === team ? b : c;
    atPad(s, a);
    s.simulate(1);
    s.message(a, { t: 'vehicle', kind: VehicleKind.Ferry });
    const v = vehicleOf(s, a)!;
    atPad(s, mate, 3);
    const d = new Driver(s);
    d.run(2, { [mate]: (i) => ({ buttons: i === 0 ? Btn.Use : 0 }) });
    expect(vehicleOf(s, mate)).toBe(v);
    // First free seat after the pilot's: the gunner's.
    expect(v.seats[1]).toBe(mate);
    // Slot key 3 -> seat 2 (a bench).
    d.run(2, { [mate]: () => ({ buttons: withSlot(0, 2) }) });
    expect(v.seats[2]).toBe(mate);
    expect(v.seats[1]).toBe(-1);
    // Back to the gun (slot 2 -> seat 1) and fire.
    const cannon = weaponId('FerryCannon');
    const shotsBefore = events.filter((e) => e.k === 'boom' && e.w === cannon).length;
    d.run(240, {
      [mate]: () => ({ buttons: withSlot(Btn.Fire, 1), pitchRad: -0.4 }),
      [a]: () => ({ buttons: Btn.Ski }),
    });
    expect(v.seats[1]).toBe(mate);
    // Riders move with the Ferry as it climbs.
    const rider = s.player(mate)!.state;
    expect(Math.abs(rider.py - v.state.py)).toBeLessThan(3);
    expect(v.state.py - s.world.terrain.sample(v.state.px, v.state.pz)).toBeGreaterThan(5);
    s.simulate(120);
    expect(events.filter((e) => e.k === 'boom' && e.w === cannon).length).toBeGreaterThan(
      shotsBefore + 2,
    );
  });
});

describe('damage, wrecks and roadkills', () => {
  it('explosives wreck a vehicle: riders are thrown out, the wreck burns then goes', () => {
    const { s, events } = newServer();
    const a = s.addPuppet('A');
    const e = s.addPuppet('E');
    s.simulate(2);
    atPad(s, a);
    s.simulate(1);
    s.message(a, { t: 'vehicle', kind: VehicleKind.Skimmer });
    const v = vehicleOf(s, a)!;
    const target = VEHICLE_ID_BASE + v.id;
    const disc = weaponId('Ringer');
    // Four discs worth: 50 x 1.25 each against 300 health.
    for (let i = 0; i < 4; i++)
      (s as unknown as { damage: (...a: unknown[]) => void }).damage(
        e,
        target,
        disc,
        50,
        0,
        0,
        0,
        true,
      );
    expect(v.state.health).toBeLessThan(VEHICLES[0]!.health);
    for (let i = 0; i < 2; i++)
      (s as unknown as { damage: (...a: unknown[]) => void }).damage(
        e,
        target,
        disc,
        50,
        0,
        0,
        0,
        true,
      );
    s.simulate(3);
    expect(v.wreckTicks).toBeGreaterThan(0);
    expect(s.player(a)!.sim.seat.vid).toBe(-1);
    expect(events.some((x) => x.k === 'vehicle' && x.action === 'destroyed' && x.by === e)).toBe(
      true,
    );
    expect(events.some((x) => x.k === 'boom' && x.w === weaponId('VehicleBlast'))).toBe(true);
    s.simulate(VEHICLES[0]!.wreckSeconds * 60 + 5);
    expect(s.vehicles.vehicles.has(v.id)).toBe(false);
  });

  it('bullets barely scratch a vehicle compared with explosives', () => {
    const { s } = newServer();
    const a = s.addPuppet('A');
    const e = s.addPuppet('E');
    s.simulate(2);
    atPad(s, a);
    s.simulate(1);
    s.message(a, { t: 'vehicle', kind: VehicleKind.Ferry });
    const v = vehicleOf(s, a)!;
    const dmg = (w: string) =>
      (s as unknown as { vehicles: { damage: (...a: unknown[]) => number } }).vehicles.damage(
        e,
        VEHICLE_ID_BASE + v.id,
        weaponId(w),
        40,
        0,
        0,
        0,
      );
    expect(dmg('Buzzline')).toBeLessThan(dmg('Ringer') / 2);
  });

  it('an enemy on foot in the path of a fast Skimmer is run down', () => {
    const { s, events } = newServer();
    const a = s.addPuppet('A');
    const e = s.addPuppet('E');
    s.simulate(2);
    expect(s.teamOfPlayer(a)).not.toBe(s.teamOfPlayer(e));
    atPad(s, a);
    s.simulate(1);
    s.message(a, { t: 'vehicle', kind: VehicleKind.Skimmer });
    const v = vehicleOf(s, a)!;
    const yaw = v.state.yaw;
    const d = new Driver(s);
    d.run(150, { [a]: () => ({ moveY: 127, buttons: Btn.Jet, yawRad: yaw }) });
    expect(Math.hypot(v.state.vx, v.state.vz)).toBeGreaterThan(40);
    // Once the bike is down on the snow, put the enemy 15 m ahead of it, standing still.
    const low = () => v.state.py - s.world.terrain.sample(v.state.px, v.state.pz) < 2;
    for (let i = 0; i < 600 && !low(); i++)
      d.run(1, { [a]: () => ({ moveY: 127, buttons: Btn.Jet, yawRad: yaw }) });
    expect(low()).toBe(true);
    const sp = Math.hypot(v.state.vx, v.state.vz);
    const ex = v.state.px + (v.state.vx / sp) * 15;
    const ez = v.state.pz + (v.state.vz / sp) * 15;
    s.teleport(e, ex, s.world.terrain.sample(ex, ez) + 0.05, ez);
    d.run(40, { [a]: () => ({ moveY: 127, buttons: Btn.Jet, yawRad: yaw }), [e]: () => ({}) });
    const road = weaponId('Roadkill');
    expect(events.some((x) => x.k === 'hit' && x.w === road && x.v === e && x.a === a)).toBe(true);
    expect(s.vehicles.counters.roadkills).toBeGreaterThanOrEqual(1);
  });

  it('teammates are never run down', () => {
    const { s } = newServer();
    const a = s.addPuppet('A');
    s.addPuppet('E');
    const b = s.addPuppet('B');
    s.simulate(2);
    expect(s.teamOfPlayer(a)).toBe(s.teamOfPlayer(b));
    atPad(s, a);
    s.simulate(1);
    s.message(a, { t: 'vehicle', kind: VehicleKind.Skimmer });
    const v = vehicleOf(s, a)!;
    const yaw = v.state.yaw;
    const d = new Driver(s);
    d.run(150, { [a]: () => ({ moveY: 127, buttons: Btn.Jet, yawRad: yaw }) });
    const low = () => v.state.py - s.world.terrain.sample(v.state.px, v.state.pz) < 2;
    for (let i = 0; i < 600 && !low(); i++)
      d.run(1, { [a]: () => ({ moveY: 127, buttons: Btn.Jet, yawRad: yaw }) });
    const sp = Math.hypot(v.state.vx, v.state.vz);
    const bx = v.state.px + (v.state.vx / sp) * 15;
    const bz = v.state.pz + (v.state.vz / sp) * 15;
    s.teleport(b, bx, s.world.terrain.sample(bx, bz) + 0.05, bz);
    d.run(40, { [a]: () => ({ moveY: 127, buttons: Btn.Jet, yawRad: yaw }), [b]: () => ({}) });
    expect(s.player(b)!.sim.combat.health).toBe(s.player(b)!.maxHealth);
  });
});

describe('counters: missiles and flares', () => {
  it('a Seeker chases a Swift until a flare burns; then it goes for the flare', () => {
    const { s } = newServer();
    const a = s.addPuppet('A');
    s.simulate(2);
    atPad(s, a);
    s.simulate(1);
    s.message(a, { t: 'vehicle', kind: VehicleKind.Swift });
    const v = vehicleOf(s, a)!;
    const d = new Driver(s);
    d.run(300, { [a]: () => ({ moveY: 127, pitchRad: 0.25 }) });
    const seeker = weaponId('Seeker');
    const fire = () => {
      // Head-on: a missile 150 m ahead of the Swift, flying at it 12 degrees off.
      const st = v.state;
      const sp = Math.hypot(st.vx, st.vy, st.vz);
      const [ux, uy, uz] = [st.vx / sp, st.vy / sp, st.vz / sp];
      const ox = st.px + ux * 150;
      const oy = st.py + uy * 150 + 5;
      const oz = st.pz + uz * 150;
      const off = 0.21;
      const p = spawnProjectile({
        owner: 200,
        counter: 1,
        weapon: seeker,
        ox,
        oy,
        oz,
        dx: 0,
        dy: 0,
        dz: 0,
        vx: (-ux * Math.cos(off) - uz * Math.sin(off)) * 55,
        vy: -uy * 55,
        vz: (-uz * Math.cos(off) + ux * Math.sin(off)) * 55,
      });
      p.age = 10;
      return p;
    };
    const closest = (flare: boolean) => {
      if (flare) d.run(1, { [a]: () => ({ moveY: 127, pitchRad: 0.25, buttons: Btn.AltFire }) });
      const p = fire();
      let best = Infinity;
      for (let i = 0; i < 90 && p.alive; i++) {
        const hit = stepProjectile(p, s.world, s.vehicles.targets(), 1 / 60);
        d.run(1, { [a]: () => ({ moveY: 127, pitchRad: 0.25 }) });
        best = Math.min(best, Math.hypot(p.x - v.state.px, p.y - v.state.py, p.z - v.state.pz));
        if (hit) return { best, direct: hit.direct };
      }
      return { best, direct: -1 };
    };
    const locked = closest(false);
    expect(locked.direct === VEHICLE_ID_BASE + v.id || locked.best < 6).toBe(true);
    const flared = closest(true);
    expect(v.state.flares).toBe(VEHICLES[VehicleKind.Swift]!.flares - 1);
    expect(flared.direct).not.toBe(VEHICLE_ID_BASE + v.id);
  });
});

describe('bots and vehicles', () => {
  it('attacking bots take Skimmers from their pad and drive them out', () => {
    const events: GameEvent[] = [];
    const s = new GameServer({
      port: 0,
      mapId: 'ctf_frostline',
      bots: 16,
      ctf: { warmupSeconds: 1 },
      onEvent: (e) => events.push(e),
    });
    server = s;
    let drove = 0;
    for (let i = 0; i < 60; i++) {
      s.simulate(60);
      for (const id of s.botIds()) {
        const v = vehicleOf(s, id);
        if (v && v.seats[0] === id && Math.hypot(v.state.vx, v.state.vz) > 15) drove++;
      }
    }
    const spawns = events.filter((e) => e.k === 'vehicle' && e.action === 'spawn');
    expect(spawns.length).toBeGreaterThan(0);
    expect(spawns.every((e) => e.k === 'vehicle' && e.kind === VehicleKind.Skimmer)).toBe(true);
    // A bot was at speed on a Skimmer for a good few seconds (sampled once a second).
    expect(drove).toBeGreaterThan(3);
  }, 60000);

  it('bots board a friendly Ferry that waits for them', () => {
    const { s } = newServer();
    const a = s.addPuppet('Pilot');
    s.simulate(2);
    atPad(s, a);
    s.simulate(1);
    s.message(a, { t: 'vehicle', kind: VehicleKind.Ferry });
    const v = vehicleOf(s, a)!;
    expect(v).toBeTruthy();
    // Fill the server with bots, then bring the pilot's teammates next to the Ferry.
    (s as unknown as { opts: { bots: number } }).opts.bots = 8;
    s.simulate(30);
    const mates = s.botIds().filter((id) => s.teamOfPlayer(id) === s.teamOfPlayer(a));
    expect(mates.length).toBeGreaterThan(1);
    mates.forEach((id, i) =>
      s.teleport(id, v.state.px + 6 + i * 2, v.state.py + 1, v.state.pz + 4),
    );
    const d = new Driver(s);
    const boarded = new Set<number>();
    for (let k = 0; k < 6 * 60; k++) {
      d.run(1, { [a]: () => ({}) });
      for (const id of v.seats.slice(1)) if (id >= 0) boarded.add(id);
    }
    expect(boarded.size).toBeGreaterThan(0);
    expect([...boarded].every((id) => mates.includes(id))).toBe(true);
    // They stay aboard while the pilot waits a few seconds.
    expect(v.seats.slice(1).filter((x) => x >= 0).length).toBeGreaterThan(0);
  }, 30000);
});
