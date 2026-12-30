import { mergeTally, newTally, tallyDamage, tallyKnockout, tallyShot } from '../src/shared/balance';
import { describe, expect, it } from 'vitest';
import { ANIMALS, ANIMAL_IDS } from '../src/shared/animals';
import {
  GRAVITY,
  extraAccel,
  spoolJet,
  newJetHeat,
  JET_REFUEL_DELAY,
  JET_COOL_SHARE,
  MAX_SPEED,
  plausibleMove,
  simulateSlope,
  updateJet,
} from '../src/shared/movement';
import { WEAPONS, WEAPON_IDS, damageTo, knockbackAt, projectileAt, splashAt, weaponStats, weaponStatsLine, throughWire } from '../src/shared/weapons';
import { Rng } from '../src/shared/rng';

describe('animals and movement', () => {
  it('trade health for speed: chicken quickest and frailest, cow toughest', () => {
    const [c, p, w] = ANIMAL_IDS.map((id) => ANIMALS[id]);
    expect(c.health).toBeLessThan(p.health);
    expect(p.health).toBeLessThan(w.health);
    expect(c.walkSpeed).toBeGreaterThan(w.walkSpeed);
    expect(c.airControl).toBeGreaterThan(w.airControl);
  });

  it('every jetpack lifts its animal against gravity', () => {
    for (const id of ANIMAL_IDS) {
      const a = extraAccel({ x: 0, y: 0, z: 0 }, { x: 0, z: 0 }, 1, true, ANIMALS[id]);
      expect(a.y).toBeGreaterThan(GRAVITY);
    }
  });

  it('the jet builds up: part thrust at first, full after holding it', () => {
    let sp = spoolJet(0, true, 1 / 60);
    expect(sp).toBeLessThan(0.6);
    for (let i = 0; i < 60; i++) sp = spoolJet(sp, true, 1 / 60);
    expect(sp).toBe(1);
    expect(spoolJet(1, false, 1)).toBe(0);
  });

  it('one tank of jet, flat out forward, crosses well under half the map and keeps to cruise speed', () => {
    for (const id of ANIMAL_IDS) {
      const d = ANIMALS[id];
      let v = { x: 0, y: 50, z: 0 };
      let x = 0;
      let y = 0;
      let e = d.jetEnergy;
      let sp = 0;
      let top = 0;
      let high = 0;
      let thrusting = false;
      const dt = 1 / 60;
      for (let t = 0; t < 30 && y >= 0; t += dt) {
        const j = updateJet(e, true, false, thrusting, d, dt);
        e = j.energy;
        thrusting = j.thrusting;
        sp = spoolJet(sp, thrusting, dt);
        const a = extraAccel(v, { x: 1, z: 0 }, thrusting ? sp : 0, true, d);
        v = { x: v.x + a.x * dt, y: v.y + (a.y - GRAVITY) * dt, z: 0 };
        x += v.x * dt;
        y += v.y * dt;
        top = math.max(top, v.x);
        high = math.max(high, y);
      }
      expect(x).toBeLessThan(500);
      expect(top).toBeLessThanOrEqual(d.jetCruise + 1);
      expect(high).toBeLessThan(200);
    }
  });

  it('the tank refills only after a moment on the ground', () => {
    const d = ANIMALS.Pig;
    const heat = newJetHeat();
    updateJet(50, false, false, false, d, 0.1, heat);
    let s = updateJet(50, false, true, false, d, 0.5, heat);
    expect(s.energy).toBe(50);
    s = updateJet(50, false, true, false, d, JET_REFUEL_DELAY, heat);
    expect(s.energy).toBeGreaterThan(50);
  });

  it('running the tank dry overheats it until half refilled', () => {
    const d = ANIMALS.Chicken;
    const heat = newJetHeat();
    let s = updateJet(1, true, false, true, d, 0.1, heat);
    expect(s.energy).toBe(0);
    expect(heat.overheated).toBe(true);
    // Plenty of reserve, but still locked.
    s = updateJet(d.jetEnergy * 0.4, true, false, false, d, 0.1, heat);
    expect(s.thrusting).toBe(false);
    s = updateJet(d.jetEnergy * JET_COOL_SHARE, true, false, false, d, 0.1, heat);
    expect(heat.overheated).toBe(false);
    expect(s.thrusting).toBe(true);
  });

  it('jet drains in the air, refills on the ground, and needs a reserve to restart', () => {
    const d = ANIMALS.Pig;
    let s = updateJet(d.jetEnergy, true, false, false, d, 1);
    expect(s.thrusting).toBe(true);
    expect(s.energy).toBeLessThan(d.jetEnergy);
    s = updateJet(d.jetEnergy * 0.05, true, false, false, d, 0.1);
    expect(s.thrusting).toBe(false);
    s = updateJet(d.jetEnergy * 0.05, true, false, true, d, 0.1);
    expect(s.thrusting).toBe(true);
    s = updateJet(0, false, true, false, d, 1);
    expect(s.energy).toBeCloseTo(d.jetRegen);
  });

  it('sliding builds speed on hills and stays under the server speed cap', () => {
    for (const id of ANIMAL_IDS) {
      const v = simulateSlope(ANIMALS[id], 25, 6);
      expect(v).toBeGreaterThan(80);
      expect(v).toBeLessThan(420);
    }
    expect(simulateSlope(ANIMALS.Pig, 3, 3)).toBeLessThan(simulateSlope(ANIMALS.Pig, 30, 3));
  });

  it('server rejects teleports, accepts fast but real moves', () => {
    const o = { x: 0, y: 0, z: 0 };
    expect(plausibleMove(o, { x: 300 / 20, y: 0, z: 0 }, 1 / 20)).toBe(true);
    expect(plausibleMove(o, { x: 200, y: 0, z: 0 }, 1 / 20)).toBe(false);
  });
});

describe('weapons', () => {
  it('egg splash falls off to zero at the radius', () => {
    const egg = WEAPONS.EggLauncher;
    expect(splashAt(egg, 0)).toBe(egg.splashDamage);
    expect(splashAt(egg, egg.splashRadius / 2)).toBeCloseTo(egg.splashDamage / 2);
    expect(splashAt(egg, egg.splashRadius)).toBe(0);
    expect(splashAt(WEAPONS.CornPopper, 0)).toBe(0);
  });

  it('cows shrug off eggs, chickens get scrambled; heavier animals fly less far', () => {
    expect(damageTo(ANIMALS.Cow, 'explosive', 100)).toBeLessThan(
      damageTo(ANIMALS.Chicken, 'explosive', 100),
    );
    const egg = WEAPONS.EggLauncher;
    expect(knockbackAt(egg, ANIMALS.Cow, 0)).toBeLessThan(knockbackAt(egg, ANIMALS.Chicken, 0));
  });

  it('a direct egg plus splash takes a chicken most of the way, never one-shots a cow', () => {
    const egg = WEAPONS.EggLauncher;
    const hit = (id: 'Chicken' | 'Cow') =>
      damageTo(ANIMALS[id], egg.damageType, egg.directDamage + egg.splashDamage);
    expect(hit('Chicken')).toBeGreaterThan(ANIMALS.Chicken.health * 0.9);
    expect(hit('Cow')).toBeLessThan(ANIMALS.Cow.health);
  });

  it('eggs arc under gravity', () => {
    const egg = WEAPONS.EggLauncher;
    const p = projectileAt(egg, GRAVITY, 0, 0, 0, 1, 0, 0, 1);
    expect(p.x).toBeCloseTo(egg.projectileSpeed);
    expect(p.y).toBeLessThan(0);
  });
});

describe('rng', () => {
  it('is repeatable and in range', () => {
    const a = new Rng(123);
    const b = new Rng(123);
    for (let i = 0; i < 100; i++) {
      const x = a.int(1, 6);
      expect(x).toBe(b.int(1, 6));
      expect(x).toBeGreaterThanOrEqual(1);
      expect(x).toBeLessThanOrEqual(6);
    }
  });

  it('no single Turnip Seeker hit knocks out any animal', () => {
    const t = WEAPONS.TurnipSeeker;
    for (const id of ANIMAL_IDS) {
      expect(damageTo(ANIMALS[id], t.damageType, t.directDamage + t.splashDamage)).toBeLessThan(ANIMALS[id].health);
    }
  });
});

describe('movement guard and jetpack', () => {
  it('no jetpack cruise or climb comes near the server speed limit', () => {
    for (const id of ANIMAL_IDS) {
      const d = ANIMALS[id];
      expect(Math.hypot(d.jetCruise, d.jetClimb) * 1.5).toBeLessThan(MAX_SPEED);
    }
  });
});

describe('weapon stats card', () => {
  it('sums a whole trigger pull and sorts weapons by reach', () => {
    const egg = weaponStats(WEAPONS.EggLauncher);
    expect(egg.damage).toBe(WEAPONS.EggLauncher.directDamage + WEAPONS.EggLauncher.splashDamage);
    expect(weaponStats(WEAPONS.PeaRailgun).range).toBe('Long');
    expect(weaponStats(WEAPONS.Haybaler).range).not.toBe('Long');
    for (const id of WEAPON_IDS) {
      const s = weaponStats(WEAPONS[id]);
      expect(s.rate).toBeGreaterThan(0);
      expect(weaponStatsLine(WEAPONS[id]).length).toBeLessThan(90);
    }
  });
});

describe('balance log', () => {
  it('counts people and AI apart, and adds matches into a day', () => {
    const t = newTally();
    tallyShot(t, 'TurnipSeeker', true);
    tallyShot(t, 'TurnipSeeker', false);
    tallyDamage(t, 'TurnipSeeker', false, 40.4);
    tallyKnockout(t, 'TurnipSeeker', 'Cow', false, 'Chicken', true);
    expect(t.weapons['TurnipSeeker'].shots).toBe(1);
    expect(t.weapons['TurnipSeeker.ai'].shots).toBe(1);
    expect(t.weapons['TurnipSeeker'].knockouts).toBe(1);
    expect(t.animals['Cow'].knockouts).toBe(1);
    expect(t.animals['Chicken.ai'].knockedOut).toBe(1);
    t.matches = 1;
    const day = mergeTally(mergeTally(newTally(), t), t);
    expect(day.matches).toBe(2);
    expect(day.weapons['TurnipSeeker'].damage).toBe(80);
    expect(day.animals['Chicken.ai'].knockedOut).toBe(2);
  });
});

describe('chain-link fence', () => {
  it('lets every shot through but the exploding ones, which burst on it', () => {
    const stopped = WEAPON_IDS.filter((id) => !throughWire(WEAPONS[id]));
    expect(stopped).toEqual(['EggLauncher', 'TurnipSeeker', 'PumpkinLobber', 'BigThump']);
  });
});
