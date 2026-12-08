import { describe, expect, it } from 'vitest';
import {
  Btn,
  CTF_MAPS,
  CtfGame,
  DEPLOYABLE_NAMES,
  quantizeYaw,
  syncDeployedWorld,
  FlagState,
  MatchPhase,
  Maps,
  PACK_NAMES,
  STRUCTURE_ID_BASE,
  StructureKind,
  WEAPONS,
  activeLoadout,
  applyChange,
  armorMovement,
  carrierMovement,
  createPlayerSim,
  damageTaken,
  defaultLoadout,
  loadMap,
  loadoutMovement,
  quantizePitch,
  spawnProjectile,
  stepPlayer,
  stepProjectile,
  validateLoadout,
  weaponId,
  worldFromMap,
  groundAt,
  type GamePlayer,
  type InputFrame,
  type Shot,
} from '../src/index.js';

const map = loadMap(Maps.ctf_frostline!);
const world = worldFromMap(map);
const TICK = 60;

function player(id: number, team: 0 | 1, at: readonly number[], alive = true): GamePlayer {
  return { id, team, alive, x: at[0]!, y: at[1]!, z: at[2]!, vx: 0, vy: 0, vz: 0, height: 1.85 };
}

function playing(): CtfGame {
  const g = new CtfGame(map, world, TICK, CTF_MAPS);
  g.startMatch();
  return g;
}

describe('loadouts', () => {
  it('accepts every default loadout and refuses broken ones', () => {
    for (const a of ['Light', 'Medium', 'Heavy'] as const)
      expect(validateLoadout(defaultLoadout(a))).toBeNull();
    const l = defaultLoadout('Medium');
    expect(validateLoadout({ ...l, weapons: [...l.weapons, weaponId('PatchBeam')] })).toMatch(
      /at most 3/,
    );
    expect(validateLoadout({ ...l, weapons: [weaponId('BigThump')] })).toMatch(/cannot carry/);
    expect(validateLoadout({ ...l, weapons: [0, 0] })).toMatch(/duplicate/);
    expect(validateLoadout({ ...l, weapons: [weaponId('BaseTurretBolt')] })).toMatch(
      /not a carried/,
    );
    expect(validateLoadout({ ...l, grenade: weaponId('Ringer') })).toMatch(/grenade/);
    expect(
      validateLoadout({ ...defaultLoadout('Light'), pack: PACK_NAMES.indexOf('ShieldPack') }),
    ).toMatch(/pack/);
    expect(validateLoadout({ ...l, armor: 'Titan' })).toMatch(/armor/);
    expect(validateLoadout({ ...l, weapons: [1.5] })).toMatch(/unknown weapon/);
    expect(validateLoadout(null)).toMatch(/not a loadout/);
    // Heavy gets the fourth slot.
    expect(defaultLoadout('Heavy').weapons).toHaveLength(4);
  });

  it('packs change movement; damage types scale per class', () => {
    const base = armorMovement('Medium');
    const energy = loadoutMovement({
      ...defaultLoadout('Medium'),
      pack: PACK_NAMES.indexOf('EnergyPack'),
    });
    expect(energy.energyRegen).toBeCloseTo(base.energyRegen * 1.5);
    expect(damageTaken('Heavy', 1)).toBeGreaterThan(damageTaken('Heavy', 0));
    expect(damageTaken('Light', 0)).toBeGreaterThan(damageTaken('Medium', 0));
    expect(damageTaken('Heavy', 0, PACK_NAMES.indexOf('ShieldPack'))).toBeCloseTo(0.85 * 0.8);
  });

  it('throws grenades with AltFire, limited by count', () => {
    const l = activeLoadout(defaultLoadout('Light'));
    const p = armorMovement('Light');
    const sim = createPlayerSim(map.spawns[0]!.position, p, 75, l);
    const shots: Shot[] = [];
    const ctx = { params: p, world, dt: 1 / TICK, owner: 4, loadout: l };
    for (let i = 0; i < 600; i++)
      stepPlayer(
        sim,
        { seq: i, moveX: 0, moveY: 0, buttons: Btn.AltFire, yaw: 0, pitch: 0 },
        ctx,
        shots,
      );
    expect(shots).toHaveLength(l.grenades);
    expect(shots.every((s) => s.weapon === l.grenade)).toBe(true);
    expect(sim.combat.grenades).toBe(0);
  });

  it('carrying the flag slows you down (shared simulation)', () => {
    const p = armorMovement('Light');
    const c = carrierMovement(p);
    expect(c.maxSpeed).toBeLessThan(p.maxSpeed);
    expect(carrierMovement(p)).toBe(c); // cached per parameter set
    const sim = createPlayerSim(map.spawns[0]!.position, p, 75);
    applyChange(sim, { dvx: 0, dvy: 0, dvz: 0, damage: 0, carry: 1 }, 180);
    expect(sim.combat.carrying).toBe(1);
    applyChange(sim, { dvx: 0, dvy: 0, dvz: 0, damage: 500 }, 180);
    expect(sim.combat.carrying).toBe(0); // dying drops it
  });
});

describe('new projectiles', () => {
  const sky = (x: number, z: number) => map.terrain.sample(x, z) + 40;
  const shot = (
    weapon: number,
    x: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
  ): Shot => ({
    owner: 1,
    counter: 1,
    weapon,
    ox: x,
    oy: sky(x, z),
    oz: z,
    dx: 0,
    dy: 0,
    dz: 1,
    vx,
    vy,
    vz,
  });

  it('Bouncer bounces off the ground and explodes on its fuse', () => {
    const w = weaponId('Bouncer');
    const p = spawnProjectile(shot(w, 300, 300, 0, -10, 20));
    let bounced = false;
    let impact = null;
    for (let i = 0; i < 600 && !impact; i++) {
      const vy = p.vy;
      impact = stepProjectile(p, world, [], 1 / TICK);
      if (vy < 0 && p.vy > 0) bounced = true;
    }
    expect(bounced).toBe(true);
    expect(impact?.expired).toBe(false);
    expect(p.age).toBe(WEAPONS[w]!.fuseTicks);
    expect(impact!.y).toBeGreaterThan(map.terrain.sample(impact!.x, impact!.z) - 0.5);
  });

  it('Big Thump arcs and explodes on contact', () => {
    const w = weaponId('BigThump');
    const p = spawnProjectile(shot(w, -300, 300, 0, 30, 40));
    let top = -Infinity;
    let impact = null;
    for (let i = 0; i < 600 && !impact; i++) {
      impact = stepProjectile(p, world, [], 1 / TICK);
      top = Math.max(top, p.y);
    }
    expect(impact && !impact.expired).toBeTruthy();
    expect(top).toBeGreaterThan(sky(-300, 300) + 15);
    expect(Math.hypot(impact!.x + 300, impact!.z - 300)).toBeGreaterThan(80);
  });

  it('Patch Beam fires only with energy and needs no ammo', () => {
    const l = activeLoadout({ ...defaultLoadout('Light'), weapons: [weaponId('PatchBeam')] });
    const p = armorMovement('Light');
    const sim = createPlayerSim(map.spawns[0]!.position, p, 75, l);
    const shots: Shot[] = [];
    const ctx = { params: p, world, dt: 1 / TICK, owner: 2, loadout: l };
    const f = (i: number): InputFrame => ({
      seq: i,
      moveX: 0,
      moveY: 0,
      buttons: Btn.Fire,
      yaw: 0,
      pitch: quantizePitch(0),
    });
    for (let i = 0; i < 600; i++) stepPlayer(sim, f(i), ctx, shots);
    const def = WEAPONS[weaponId('PatchBeam')]!;
    // Sustained fire drains energy faster than it regenerates, so fewer shots than the refire allows.
    expect(shots.length).toBeLessThan(600 / def.refireTicks);
    expect(shots.length).toBeGreaterThan(30);
  });
});

describe('Capture the Flag', () => {
  it('loads a mirrored map with complete bases', () => {
    expect(CTF_MAPS).toContain('ctf_frostline');
    const g = new CtfGame(map, world, TICK);
    for (const team of [0, 1]) {
      const mine = g.structures.filter((s) => s.team === team);
      expect(mine.filter((s) => s.kind === StructureKind.Generator)).toHaveLength(1);
      expect(mine.filter((s) => s.kind === StructureKind.Station).length).toBeGreaterThanOrEqual(2);
      expect(mine.filter((s) => s.kind === StructureKind.Turret)).toHaveLength(2);
    }
    const [a, b] = g.flags;
    expect(a.home[0]).toBeCloseTo(-b.home[0]);
    expect(a.home[2]).toBeCloseTo(-b.home[2]);
    expect(a.home[1]).toBeCloseTo(b.home[1], 1);
    expect(Math.abs(a.home[2] - b.home[2])).toBeGreaterThan(1400);
  });

  it('take, drop, return by touch, take again, capture', () => {
    const g = playing();
    const blueFlag = g.flags[1];
    const red = player(1, 0, blueFlag.home);
    let ev = g.step([red]);
    expect(ev).toContainEqual({ k: 'carry', id: 1, on: 1 });
    expect(blueFlag.state).toBe(FlagState.Carried);
    // Carrier dies: the flag drops and falls.
    red.alive = false;
    ev = g.step([red]);
    expect(ev).toContainEqual({ k: 'flag', team: 1, action: 'drop', by: 1 });
    expect(blueFlag.state).toBe(FlagState.Dropped);
    for (let i = 0; i < 120; i++) g.step([]);
    expect(blueFlag.y).toBeCloseTo(groundAt(world, blueFlag.x, blueFlag.z, blueFlag.y), 3);
    expect(blueFlag.vy).toBe(0);
    // A defender touches it: returned home.
    const blue = player(2, 1, [blueFlag.x, blueFlag.y, blueFlag.z]);
    ev = g.step([blue]);
    expect(ev).toContainEqual({ k: 'flag', team: 1, action: 'return', by: 2 });
    expect(blueFlag.state).toBe(FlagState.Home);
    expect(g.credit(2).returns).toBe(1);
    // Take again and run it home.
    const red2 = player(3, 0, blueFlag.home);
    g.step([red2]);
    const home = g.flags[0].home;
    Object.assign(red2, { x: home[0], y: home[1], z: home[2] });
    ev = g.step([red2]);
    expect(ev).toContainEqual({ k: 'flag', team: 1, action: 'capture', by: 3 });
    expect(ev).toContainEqual({ k: 'carry', id: 3, on: 0 });
    expect(g.captures).toEqual([1, 0]);
    expect(g.credit(3).score).toBe(g.rules.captureScore);
    expect(blueFlag.state).toBe(FlagState.Home);
  });

  it('cannot capture while your own flag is away; dropped flags return on a timer', () => {
    const g = playing();
    const red = player(1, 0, g.flags[1].home);
    const blue = player(2, 1, g.flags[0].home);
    g.step([red, blue]); // both flags taken
    Object.assign(red, { x: g.flags[0].home[0], y: g.flags[0].home[1], z: g.flags[0].home[2] });
    Object.assign(blue, { x: 300, y: map.terrain.sample(300, 0), z: 0 });
    const ev = g.step([red, blue]);
    expect(ev.some((e) => e.k === 'flag' && e.action === 'capture')).toBe(false);
    blue.alive = false;
    g.step([red, blue]);
    expect(g.flags[0].state).toBe(FlagState.Dropped);
    const out = [];
    for (let i = 0; i < g.rules.flagReturnSeconds * TICK + 1; i++) out.push(...g.step([red]));
    expect(out).toContainEqual({ k: 'flag', team: 0, action: 'return', by: -1 });
    // Own flag came home while red stood on the stand with the enemy flag: capture.
    expect(out).toContainEqual({ k: 'flag', team: 1, action: 'capture', by: 1 });
  });

  it('destroying the generator cuts power to turrets and stations; repairing restores it', () => {
    const g = playing();
    const gen = g.structures.find((s) => s.kind === StructureKind.Generator && s.team === 1)!;
    const station = g.structures.find((s) => s.kind === StructureKind.Station && s.team === 1)!;
    const turret = g.structures.find((s) => s.kind === StructureKind.Turret && s.team === 1)!;
    const gid = STRUCTURE_ID_BASE + gen.id;
    expect(g.damageStructure(gid, 1e6, 7, 1)).toEqual([]); // no friendly damage
    const ev = g.damageStructure(gid, 1e6, 7, 0);
    expect(ev).toContainEqual({ k: 'structure', id: gen.id, online: false, by: 7 });
    expect(ev).toContainEqual({ k: 'power', team: 1, on: false });
    expect(station.powered || turret.powered).toBe(false);
    const defender = player(9, 1, [station.x, station.y, station.z]);
    expect(g.stationFor(defender)).toBeNull();
    // Repairs below the online fraction don't bring it back.
    expect(g.repairStructure(gid, gen.maxHealth * 0.3, 9, 1)).toEqual([]);
    const back = g.repairStructure(gid, gen.maxHealth * 0.3, 9, 1);
    expect(back).toContainEqual({ k: 'power', team: 1, on: true });
    expect(station.powered && turret.powered).toBe(true);
    expect(g.stationFor(defender)?.id).toBe(station.id);
    expect(g.credit(7).destroys).toBe(1);
    expect(g.credit(9).repairs).toBeGreaterThan(0);
  });

  it('powered turrets track and fire at enemies in sight, dark ones do not', () => {
    const g = playing();
    const turret = g.structures.find(
      (s) => s.kind === StructureKind.Turret && s.team === 1 && s.y < 90,
    )!;
    const ground = map.terrain.sample(turret.x + 10, turret.z - 60);
    const intruder = player(5, 0, [turret.x + 10, ground, turret.z - 60]);
    intruder.vx = 12;
    const shots: Shot[] = [];
    for (let i = 0; i < 180; i++) g.stepTurrets([intruder], shots);
    const mine = shots.filter((s) => s.owner === STRUCTURE_ID_BASE + turret.id);
    expect(mine.length).toBeGreaterThan(2);
    // Led ahead of a target moving +x (it stands 10 m to the turret's +x side).
    expect(mine.at(-1)!.dx / Math.hypot(mine.at(-1)!.dx, mine.at(-1)!.dz)).toBeGreaterThan(
      10 / Math.hypot(10, 60),
    );
    const gen = g.structures.find((s) => s.kind === StructureKind.Generator && s.team === 1)!;
    g.damageStructure(STRUCTURE_ID_BASE + gen.id, 1e6, 5, 0);
    const dark: Shot[] = [];
    for (let i = 0; i < 180; i++) g.stepTurrets([intruder], dark);
    expect(dark.filter((s) => s.owner === STRUCTURE_ID_BASE + turret.id)).toHaveLength(0);
  });

  it('runs warmup, match and end screen, then picks the voted map', () => {
    const g = new CtfGame(map, world, TICK, CTF_MAPS, {
      warmupSeconds: 1,
      matchSeconds: 2,
      endSeconds: 1,
      minPlayersToStart: 2,
    });
    const ps = [player(1, 0, [0, 0, 0]), player(2, 1, [0, 0, 0])];
    for (let i = 0; i < 200; i++) g.step([ps[0]!]);
    expect(g.phase).toBe(MatchPhase.Warmup); // waits for enough players
    const events = [];
    for (let i = 0; i < 61; i++) events.push(...g.step(ps));
    expect(g.phase).toBe(MatchPhase.Playing);
    for (let i = 0; i < 120; i++) events.push(...g.step(ps));
    expect(g.phase).toBe(MatchPhase.Ended);
    expect(g.winner()).toBe(-1);
    expect(g.vote(1, 'nowhere')).toBe(false);
    expect(g.vote(1, 'test_terrain')).toBe(true);
    for (let i = 0; i < 60; i++) events.push(...g.step(ps));
    expect(events).toContainEqual({ k: 'nextMap', mapId: 'test_terrain' });
  });

  it('ends early at the capture limit', () => {
    const g = playing();
    g.captures[0] = g.rules.captureLimit;
    g.step([]);
    expect(g.phase).toBe(MatchPhase.Ended);
    expect(g.winner()).toBe(0);
  });

  it('deploys mini turrets on open ground, one per player', () => {
    const g = playing();
    const at: [number, number, number] = [300, map.terrain.smoothHeight(300, -300), -300];
    const p = player(4, 0, at);
    const mt = defaultLoadout('Medium').deployable;
    const s = g.deploy(p, mt, [303, 0, -300]);
    expect(typeof s).toBe('object');
    expect(g.deploy(p, mt, [296, 0, -300])).toBe('already deployed');
    g.removeDeployed(4);
    expect(g.deploy(p, mt, [330, 0, -300])).toBe('too far');
    expect(g.deploy(p, 0, [303, 0, -300])).toBe('nothing to deploy');
  });
});

describe('Sprint 6 packs and deployables', () => {
  const DEP = (name: string) => DEPLOYABLE_NAMES.indexOf(name);
  const at = (x: number, z: number): [number, number, number] => [
    x,
    map.terrain.smoothHeight(x, z),
    z,
  ];

  it('a jump pad launches a player standing on it, on the server world and a rebuilt client world alike', () => {
    const g = playing();
    const p = player(4, 0, at(300, -300));
    const pad = g.deploy(p, DEP('JumpPad'), at(303, -300));
    expect(typeof pad).toBe('object');
    const s = pad as { x: number; y: number; z: number };
    // The client rebuilds the same world from the snapshot's structures (quantised yaw).
    const client = worldFromMap(map);
    syncDeployedWorld(
      client,
      g.structures.map((st) => ({ ...st, yaw: quantizeYaw(st.yaw) })),
      '',
    );
    expect(client.pads).toEqual(world.pads);
    for (const w of [world, client]) {
      const params = armorMovement('Light');
      const sim = createPlayerSim([s.x, s.y + 0.05, s.z], params, 75);
      sim.move.grounded = true;
      const f: InputFrame = { seq: 1, moveX: 0, moveY: 0, buttons: 0, yaw: 0, pitch: 0 };
      stepPlayer(sim, f, { params, world: w, dt: 1 / TICK, owner: 4 }, null);
      expect(sim.move.vy).toBeGreaterThan(20);
    }
    g.removeDeployed(4);
    expect(world.pads).toEqual([]);
  });

  it('a force field wall is solid, faces the player, and goes when destroyed', () => {
    const g = playing();
    const boxes = world.boxes.length;
    const p = player(5, 1, at(-300, 300));
    const wall = g.deploy(p, DEP('ForceField'), at(-300, 295), 0.3);
    expect(typeof wall).toBe('object');
    expect(world.boxes.length).toBe(boxes + 1);
    const box = world.boxes[world.boxes.length - 1]!;
    const client = worldFromMap(map);
    syncDeployedWorld(
      client,
      g.structures.map((st) => ({ ...st, yaw: quantizeYaw(st.yaw) })),
      '',
    );
    expect(client.boxes[client.boxes.length - 1]).toEqual(box);
    const id = STRUCTURE_ID_BASE + (wall as { id: number }).id;
    g.damageStructure(id, 1e6, 9, 0);
    expect(world.boxes.length).toBe(boxes);
    g.removeDeployed(5);
  });

  it('sensors spot enemies in range; a jammer hides them', () => {
    const g = playing();
    const owner = player(6, 0, at(300, -300));
    expect(typeof g.deploy(owner, DEP('MotionSensor'), at(303, -300))).toBe('object');
    const enemy = player(7, 1, at(320, -300));
    const jammed = { ...player(8, 1, at(315, -295)), jammed: true };
    const far = player(9, 1, at(500, -300));
    g.step([owner, enemy, jammed, far]);
    expect(g.spotted.has(7)).toBe(true);
    expect(g.spotted.has(8)).toBe(false);
    expect(g.spotted.has(9)).toBe(false);
    expect(g.spotted.has(6)).toBe(false);
    g.removeDeployed(6);
  });

  it("an inventory beacon becomes its owner's respawn point; a remote station works without power", () => {
    const g = playing();
    const p = player(10, 0, at(100, 100));
    expect(g.beaconFor(10)).toBeNull();
    g.deploy(p, DEP('InventoryBeacon'), at(103, 100));
    expect(g.beaconFor(10)![0]).toBeCloseTo(104.5, 1);
    const heavy = player(11, 0, at(150, 100));
    g.deploy(heavy, DEP('RemoteStation'), at(153, 100));
    for (const s of g.structures)
      if (s.kind === StructureKind.Generator && s.team === 0)
        g.damageStructure(STRUCTURE_ID_BASE + s.id, 1e6, 99, 1);
    expect(g.power[0]).toBe(false);
    expect(g.stationFor({ ...heavy, x: 152, z: 100 })?.kind).toBe(StructureKind.RemoteStation);
    g.removeDeployed(10);
    g.removeDeployed(11);
  });

  it('a repair pack regenerates health after a pause in damage; an ammo pack adds and refills grenades', () => {
    const l = defaultLoadout('Medium');
    l.pack = PACK_NAMES.indexOf('RepairPack');
    const active = activeLoadout(l);
    const params = armorMovement('Medium');
    const sim = createPlayerSim(at(0, 0), params, 110, active);
    applyChange(sim, { dvx: 0, dvy: 0, dvz: 0, damage: 50 }, 180, 110);
    const ctx = { params, world, dt: 1 / TICK, owner: 1, loadout: active };
    const f = (seq: number): InputFrame => ({
      seq,
      moveX: 0,
      moveY: 0,
      buttons: 0,
      yaw: 0,
      pitch: 0,
    });
    for (let i = 1; i <= 200; i++) stepPlayer(sim, f(i), ctx, null);
    expect(sim.combat.health).toBe(60); // still waiting out the 4 s delay
    for (let i = 201; i <= 600; i++) stepPlayer(sim, f(i), ctx, null);
    expect(sim.combat.health).toBeGreaterThan(80);
    expect(sim.combat.health).toBeLessThanOrEqual(110);

    const a = defaultLoadout('Medium');
    a.pack = PACK_NAMES.indexOf('AmmoPack');
    const ammo = activeLoadout(a);
    expect(ammo.grenades).toBe(activeLoadout(defaultLoadout('Medium')).grenades + 2);
    const s2 = createPlayerSim(at(0, 0), params, 110, ammo);
    s2.combat.grenades = 0;
    for (let i = 1; i <= ammo.refillTicks! + 1; i++)
      stepPlayer(s2, f(i), { ...ctx, loadout: ammo }, null);
    expect(s2.combat.grenades).toBe(1);
  });
});
