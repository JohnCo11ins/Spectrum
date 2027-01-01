import { describe, expect, it } from 'vitest';
import { LID, LOW, cityHeight, cityOpen, citySites, citySolid, planCity } from '../src/shared/city';
import { AIRSHIP_HIGH, FLOCKS, MOODS, PUDDLES, TRAFFIC, VENTS, airshipAt, cityMood, flockAt, onMap, perch, trafficLight, type CityMood } from '../src/shared/citylife';
import { cityLook } from '../src/shared/citylook';

const city = planCity(42).city!;
const look = cityLook(city, 42);
/** Studs from a spot to the edge of the nearest painted square (0 inside it). */
const toSite = (x: number, z: number) => Math.min(...citySites().map((s) => Math.hypot(Math.max(s.x0 - x, 0, x - s.x1), Math.max(s.z0 - z, 0, z - s.z1))));
/** Clear ways out of a spot: a doorway has two. */
const room = (x: number, z: number, r: number) => [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => !citySolid(x + Math.cos((i * Math.PI) / 4) * r, z + Math.sin((i * Math.PI) / 4) * r)).length;

describe('what breaks', () => {
  const breaks = look.pieces.filter((p) => p.breaks);
  it('has some of everything', () => {
    for (const kind of ['glass', 'fruit', 'cloth', 'metal', 'hydrant']) expect(breaks.some((p) => p.breaks === kind), kind).toBe(true);
    expect(breaks.length).toBeLessThan(400);
  });
  it('is never something to hide behind', () => {
    for (const p of breaks) {
      if (p.of === 'wall') expect(p.d).toBeLessThan(1);
      // At the kerb: thinner than any hero, and lower than one's head.
      else if (p.of === 'kerb') expect(Math.max(p.w, p.d) <= 1 && p.y + p.h / 2 - cityHeight(p.x, p.z) < 4.3, `${p.x},${p.z}`).toBe(true);
      // On a stall's counter or over people's heads: small, or high.
      else expect(Math.max(p.w, p.d) < 4 && p.h <= 2.5 || p.y - p.h / 2 > LOW, p.of).toBe(true);
    }
  });
  it('stands on open street, off the painted squares and out of narrow ways', () => {
    for (const p of look.pieces.filter((v) => v.of === 'kerb')) {
      expect(cityOpen(p.x, p.z, 0.5), `${p.x + 194},${p.z + 218}`).toBe(true);
      expect(toSite(p.x, p.z), `${p.x + 194},${p.z + 218}`).toBeGreaterThan(1);
    }
  });
});

describe('what moves', () => {
  it('sits on open ground, off the squares and out of doorways', () => {
    FLOCKS.forEach(([px, py], i) => {
      const [x, z] = flockAt(i);
      for (let b = 0; b < 4; b++) {
        const [dx, dz] = perch(i, b);
        expect(cityOpen(x + dx, z + dz), `flock ${px},${py} bird ${b}`).toBe(true);
      }
      expect(toSite(x, z), `flock ${px},${py}`).toBeGreaterThan(4);
      expect(room(x, z, 8), `flock ${px},${py}`).toBeGreaterThan(4);
    });
    for (const [px, py] of VENTS) {
      const [x, z] = onMap(px, py);
      expect(cityOpen(x, z, 1.5), `vent ${px},${py}`).toBe(true);
      expect(toSite(x, z), `vent ${px},${py}`).toBeGreaterThan(8);
      expect(room(x, z, 7), `vent ${px},${py}`).toBeGreaterThan(4);
    }
    for (const [px, py] of PUDDLES) expect(citySolid(...onMap(px, py)), `puddle ${px},${py}`).toBe(false);
  });
  it('hangs the lights over a street as wide as their wire', () => {
    for (const [px, py, wide] of TRAFFIC) {
      const [x, z] = onMap(px, py);
      expect(citySolid(x, z)).toBe(false);
      for (const s of [-1, 1]) expect(citySolid(x + s * (wide / 2 - 0.2), z), `${px},${py} ${s}`).toBe(true);
    }
    for (let i = 0; i < 4; i++) {
      const said = [...Array(24).keys()].map((t) => trafficLight(i, t));
      expect(new Set(said).size).toBe(3);
    }
  });
  it('flies the airship over everything, nose first', () => {
    for (let t = 0; t < 210; t += 7) {
      const a = airshipAt(t);
      const b = airshipAt(t + 0.1);
      expect(a.y).toBeGreaterThan(LID + 60);
      expect(Math.abs(a.y - AIRSHIP_HIGH)).toBeLessThan(5);
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      expect(((b.x - a.x) / d) * -Math.sin(a.yaw) + ((b.z - a.z) / d) * -Math.cos(a.yaw)).toBeGreaterThan(0.99);
    }
  });
});

describe('the weather', () => {
  it('is the same for a seed every time, and mostly a clear afternoon', () => {
    const n: Record<CityMood, number> = { afternoon: 0, evening: 0, morning: 0 };
    for (let s = 1; s <= 2000; s++) n[cityMood(s * 7919)]++;
    expect(n.afternoon).toBeGreaterThan(800);
    expect(n.evening).toBeGreaterThan(300);
    expect(n.morning).toBeGreaterThan(300);
    for (const m of ['afternoon', 'evening', 'morning'] as const) {
      const p = planCity(5, m);
      expect([p.mood, p.clock, p.weather]).toEqual([m, MOODS[m].clock, MOODS[m].weather]);
      expect(p.city).toEqual(planCity(5).city);
    }
    expect(planCity(9).mood).toBe(planCity(9).mood);
  });
});
