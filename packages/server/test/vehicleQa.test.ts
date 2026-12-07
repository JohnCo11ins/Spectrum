import { afterEach, describe, expect, it } from 'vitest';
import { BotClient } from '@spectrum/testkit';
import {
  Btn,
  StructureKind,
  VehicleKind,
  WEAPONS,
  quantizePitch,
  quantizeYaw,
  withSlot,
  weaponId,
  type InputFrame,
} from '@spectrum/core';
import { GameServer } from '../src/index.js';

/**
 * Vehicle QA plan (Sprint 7 exit criterion): enter, seat switching, ejection,
 * driver exit and roadkill, played by real WebSocket clients through the
 * network emulator at 150 ms latency, 20 ms jitter and 1% loss. Each step
 * checks the server's state and the client's own prediction agree.
 */
const LAG = { latencyMs: 150, jitterMs: 20, loss: 0.01 };

let server: GameServer | null = null;
const bots: BotClient[] = [];
afterEach(async () => {
  for (const b of bots.splice(0)) b.close();
  await server?.stop();
  server = null;
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await wait(20);
  }
}

/** What a scripted client holds down this tick. */
interface Pad {
  moveY: number;
  buttons: number;
  slot: number;
  yaw: number;
  pitch: number;
}

function scripted(url: string, name: string, pad: Pad): BotClient {
  const b = new BotClient({
    url,
    name,
    conditions: LAG,
    script: (seq): InputFrame => ({
      seq,
      moveX: 0,
      moveY: pad.moveY,
      buttons: withSlot(pad.buttons, pad.slot),
      yaw: quantizeYaw(pad.yaw),
      pitch: quantizePitch(pad.pitch),
    }),
  });
  bots.push(b);
  return b;
}

/** Hold a button for a moment (long enough for redundancy to carry it through loss). */
async function press(pad: Pad, button: number, ms = 250): Promise<void> {
  pad.buttons |= button;
  await wait(ms);
  pad.buttons &= ~button;
}

describe('vehicle QA under 150 ms latency, jitter and loss', () => {
  it('enter, switch seats, eject at speed, driver exit and roadkill agree on client and server', async () => {
    server = new GameServer({
      port: 0,
      host: '127.0.0.1',
      mapId: 'ctf_frostline',
      ctf: { warmupSeconds: 0, minPlayersToStart: 1 },
    });
    const s = server;
    const port = await s.start();
    const url = `ws://127.0.0.1:${port}`;
    const pa: Pad = { moveY: 0, buttons: 0, slot: 0, yaw: Math.PI, pitch: 0 };
    const pb: Pad = { moveY: 0, buttons: 0, slot: 0, yaw: Math.PI, pitch: 0 };
    const px: Pad = { moveY: 0, buttons: 0, slot: 0, yaw: 0, pitch: 0 };
    // Teams alternate on join: A and B together, X on the other side.
    const a = scripted(url, 'Pilot', pa);
    await a.connect();
    const x = scripted(url, 'Target', px);
    await x.connect();
    const b = scripted(url, 'Rider', pb);
    await b.connect();
    const A = a.playerId;
    const B = b.playerId;
    const X = x.playerId;
    expect(s.teamOfPlayer(A)).toBe(s.teamOfPlayer(B));
    expect(s.teamOfPlayer(X)).not.toBe(s.teamOfPlayer(A));
    await wait(500);

    const team = s.teamOfPlayer(A);
    const pad = s.game.structures.find(
      (st) => st.kind === StructureKind.LaunchPad && st.team === team,
    )!;
    const vehicleOf = (id: number) => {
      const vid = s.player(id)!.sim.seat.vid;
      return vid >= 0 ? s.vehicles.vehicles.get(vid) : undefined;
    };

    // 1. A takes a Ferry from the pad; A's client predicts the driver's seat.
    s.teleport(A, pad.x, pad.y + 0.5, pad.z + 2);
    await wait(400);
    a.send({ t: 'vehicle', kind: VehicleKind.Ferry });
    await until(() => !!vehicleOf(A), 2000, 'server seats A in a Ferry');
    const ferry = vehicleOf(A)!;
    await until(() => a.sim?.seat.vid === ferry.id && !!a.sim.veh, 2000, 'A predicts driving');

    // 2. B walks up and enters: the first free seat is the gunner's.
    s.teleport(B, ferry.state.px + 3, ferry.state.py + 0.5, ferry.state.pz + 1);
    await wait(400);
    await press(pb, Btn.Use);
    await until(() => ferry.seats[1] === B, 2000, 'server seats B as gunner');
    await until(() => b.sim?.seat.vid === ferry.id && b.sim.seat.slot === 1, 2000, 'B sees seat 1');

    // 3. Seat switch: slot key 3 asks for the first bench (seat 2).
    pb.slot = 2;
    await until(() => ferry.seats[2] === B && ferry.seats[1] === -1, 2000, 'server moves B');
    await until(() => b.sim?.seat.slot === 2, 2000, 'B sees seat 2');

    // 4. A climbs and flies off with B aboard; neither client rubber-bands.
    const aBefore = a.prediction!.corrections;
    const bBefore = b.prediction!.corrections;
    pa.buttons = Btn.Ski;
    await wait(1200);
    pa.buttons = 0;
    pa.moveY = 127;
    await until(() => Math.hypot(ferry.state.vx, ferry.state.vz) > 18, 6000, 'Ferry at speed');
    expect(a.prediction!.corrections - aBefore).toBeLessThanOrEqual(2);
    expect(b.prediction!.corrections - bBefore).toBeLessThanOrEqual(1);
    // A's prediction of the Ferry stays close to the server's (A is ahead by its latency).
    const lead = Math.hypot(a.sim!.veh!.px - ferry.state.px, a.sim!.veh!.pz - ferry.state.pz);
    expect(lead).toBeLessThan(Math.hypot(ferry.state.vx, ferry.state.vz) * 0.5 + 3);
    // B rides with the hull.
    const bs = s.player(B)!.state;
    expect(Math.hypot(bs.px - ferry.state.px, bs.pz - ferry.state.pz)).toBeLessThan(4);

    // 5. Ejection at speed: B is thrown up and clear, on both sides.
    await press(pb, Btn.Use);
    await until(() => !ferry.seats.includes(B), 2000, 'server ejects B');
    expect(s.player(B)!.state.vy).toBeGreaterThan(4);
    await until(() => b.sim?.seat.vid === -1, 2000, 'B sees itself out');

    // 6. Driver exit at speed: A ejects; the Ferry flies on unpiloted.
    await press(pa, Btn.Use);
    await until(() => ferry.seats[0] === -1, 2000, 'server lets A out');
    await until(() => a.sim?.seat.vid === -1 && !a.sim.veh, 2000, 'A predicts the exit');
    expect(s.vehicles.vehicles.has(ferry.id)).toBe(true);
    pa.moveY = 0;

    // 7. Roadkill: A takes a Skimmer and runs X (an enemy) down; the kill reaches A's client.
    await wait(1500); // land
    s.teleport(A, pad.x, pad.y + 0.5, pad.z + 2);
    await wait(400);
    a.send({ t: 'vehicle', kind: VehicleKind.Skimmer });
    await until(() => vehicleOf(A)?.state.kind === VehicleKind.Skimmer, 2000, 'Skimmer');
    const bike = vehicleOf(A)!;
    pa.yaw = bike.state.yaw;
    pa.moveY = 127;
    pa.buttons = Btn.Jet;
    await until(() => Math.hypot(bike.state.vx, bike.state.vz) > 20, 6000, 'Skimmer at speed');
    const roadkill = weaponId('Roadkill');
    for (let tries = 0; tries < 8; tries++) {
      // Put X in the bike's path, 12 m ahead along its velocity.
      const sp = Math.hypot(bike.state.vx, bike.state.vz);
      const ux = bike.state.vx / sp;
      const uz = bike.state.vz / sp;
      s.teleport(X, bike.state.px + ux * 12, bike.state.py, bike.state.pz + uz * 12);
      await wait(600);
      if (a.events.some((e) => e.k === 'kill' && e.v === X && e.w === roadkill)) break;
      if (!s.player(X)!.sim.combat.alive) await wait(3000); // respawn, try again
    }
    await until(
      () => a.events.some((e) => e.k === 'kill' && e.a === A && e.v === X && e.w === roadkill),
      3000,
      'roadkill reaches the driver',
    );
    expect(WEAPONS[roadkill]!.category).toBe(3);
  }, 60000);
});
