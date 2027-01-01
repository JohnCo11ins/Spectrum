import { describe, expect, it } from 'vitest';
import { cityAllowed, BALCONY, CITY_HALF, LID, LOW, TALL, cityHeight, cityOpen, nearestOpen, planCity, type CityBox } from '../src/shared/city';
import { heightAt } from '../src/shared/mapgen';

const plan = planCity(42);
const city = plan.city!;
const over = (b: CityBox, x: number, z: number) => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2;
const street = (x: number, z: number) => city.streets.some(([sx, sz, w, d]) => Math.abs(x - sx) < w / 2 && Math.abs(z - sz) < d / 2);

/** Steps across open street from a start, 1 stud at a time and corner to corner, for a body 1.5 studs round. */
function walk(from: { x: number; z: number }): Map<string, number> {
  const key = (x: number, z: number) => `${x},${z}`;
  const s: [number, number] = [Math.round(from.x), Math.round(from.z)];
  const dist = new Map([[key(...s), 0]]);
  // Buckets of a tenth of a stud: a small Dijkstra.
  const at: [number, number][][] = [[s]];
  for (let d = 0; d < at.length; d++)
    for (const [x, z] of at[d] ?? []) {
      if (Math.round(dist.get(key(x, z))! * 10) !== d) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const [nx, nz] = [x + dx, z + dz];
        if (!cityOpen(nx, nz, 1.5) || Math.abs(cityHeight(nx, nz) - cityHeight(x, z)) > 1.3 * Math.hypot(dx, dz)) continue;
        const n = Math.round((d / 10 + Math.hypot(dx, dz)) * 10) / 10;
        if (n >= (dist.get(key(nx, nz)) ?? Infinity)) continue;
        dist.set(key(nx, nz), n);
        (at[Math.round(n * 10)] ??= []).push([nx, nz]);
      }
    }
  return dist;
}
const attack = walk(plan.spawns[0][0]);
const defend = walk(plan.spawns[1][0]);
const mid = (id: 'A' | 'B') => {
  const s = city.sites.find((v) => v.id === id)!;
  return s;
};
/** The shortest walk from a start to anywhere in a site. */
const to = (d: Map<string, number>, id: 'A' | 'B') => {
  const s = mid(id);
  let best = Infinity;
  for (let x = Math.ceil(s.x0); x <= s.x1; x++) for (let z = Math.ceil(s.z0); z <= s.z1; z++) best = Math.min(best, d.get(`${x},${z}`) ?? Infinity);
  return best;
};

describe('New Yolk City', () => {
  it('has a floor or a building at every spot, once, and nothing open at the edge', () => {
    const ground = [...city.floors, ...city.buildings.filter((b) => b.y0 < -10)];
    for (let x = -183.5; x < 183; x += 3)
      for (let z = -217.5; z < 221; z += 3) {
        const here = ground.filter((b) => over(b, x, z));
        expect(here.length, `${x},${z}`).toBe(1);
        expect(here[0].name === 'floor', `${x},${z}`).toBe(street(x, z));
      }
  });

  it('is one floor at each spot, matching the blocks, with no step you would trip on', () => {
    // (Listed rather than expected one by one: there are 100,000 spots.)
    const wrong: string[] = [];
    for (let x = -183.5; x < 183; x++)
      for (let z = -217.5; z < 221; z++) {
        if (!street(x, z)) continue;
        const h = heightAt(plan, x, z);
        for (const [dx, dz] of [[1, 0], [0, 1]]) if (street(x + dx, z + dz) && Math.abs(heightAt(plan, x + dx, z + dz) - h) >= 1) wrong.push(`step ${x},${z}`);
        const flat = city.floors.find((b) => over(b, x, z));
        const ramp = city.ramps.find((b) => b.name === 'ramp' && over(b, x, z));
        if (ramp ? h < ramp.y0 || h > ramp.y1 : flat?.y1 !== h) wrong.push(`floor ${x},${z}`);
      }
    expect(wrong).toEqual([]);
  });

  it('allows nobody inside a building, over the roofs, under the street or off the map', () => {
    const h = (x: number, z: number) => cityHeight(x, z) + 3;
    const bad: string[] = [];
    for (let x = -183; x < 183; x += 3)
      for (let z = -217; z < 221; z += 3) if (cityOpen(x, z) && !cityAllowed(x, h(x, z), z)) bad.push(`${x},${z}`);
    expect(bad).toEqual([]);
    const [x, z] = [74 - 194, 110 - 218];
    expect(cityAllowed(x, 70, z)).toBe(false);
    // Nor standing on the unseen lid.
    expect(cityAllowed(x, LID + 2 + 2.5, z)).toBe(false);
    expect(cityAllowed(x, -12, z)).toBe(false);
    expect(cityAllowed(x, 24, z)).toBe(true);
    expect(cityAllowed(260, 3, 0)).toBe(false);
    const wall = city.buildings.find((b) => b.w > 12 && b.d > 12)!;
    expect(cityAllowed(wall.x, 3, wall.z)).toBe(false);
  });

  it('can be walked all over from both starts', () => {
    let open = 0;
    let missed = 0;
    for (let x = -183; x < 183; x++)
      for (let z = -217; z < 221; z++) {
        if (!cityOpen(x, z, 2)) continue;
        open++;
        if (!attack.has(`${x},${z}`) || !defend.has(`${x},${z}`)) missed++;
      }
    expect(open).toBeGreaterThan(40000);
    expect(missed).toBe(0);
  });

  it('keeps the walks in the plan: defenders first to both sites, by 7 to 12 seconds', () => {
    const pace = 19.5;
    const t = { aA: to(attack, 'A') / pace, aB: to(attack, 'B') / pace, dA: to(defend, 'A') / pace, dB: to(defend, 'B') / pace };
    for (const id of ['A', 'B'] as const) {
      expect(t[`a${id}`]).toBeGreaterThan(14);
      expect(t[`a${id}`]).toBeLessThan(22);
      expect(t[`a${id}`] - t[`d${id}`]).toBeGreaterThan(6);
      expect(t[`a${id}`] - t[`d${id}`]).toBeLessThan(13);
    }
  });

  it('starts each team in the open with room for everyone, its back to its own end', () => {
    expect(plan.spawns.length).toBe(2);
    for (const team of plan.spawns) {
      expect(team.length).toBeGreaterThanOrEqual(8);
      for (const a of team) {
        expect(cityOpen(a.x, a.z, 2)).toBe(true);
        for (const b of team) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(6);
      }
    }
    expect(plan.spawns[0][0].z).toBeGreaterThan(150);
    expect(plan.spawns[1][0].z).toBeLessThan(-150);
  });

  it('cannot be climbed out of: a lid under the lowest roof, and cover too tall to climb', () => {
    for (const b of city.buildings) expect(b.y1).toBeGreaterThan(LID);
    // A jump is 6.4 and a pull up about 4.5.
    expect(TALL).toBeGreaterThan(LOW + 6.4 + 4.5);
    for (const b of city.cover) expect([LOW, TALL].some((h) => Math.abs(b.y1 - b.y0 - h) <= 4)).toBe(true);
  });

  it('leaves headroom under the balconies, which are reached by stairs', () => {
    expect(city.balconies.length).toBe(4);
    for (const b of city.balconies) {
      const stairs = city.ramps.find((r) => r.name === 'stairs' && Math.abs(r.x - b.x) < 1)!;
      expect(stairs.y1).toBe(b.y1);
      expect(stairs.z - stairs.d / 2).toBe(b.z + b.d / 2);
      for (let z = b.z - b.d / 2 + 1; z < b.z + b.d / 2; z++) expect(b.y0 - cityHeight(b.x, z)).toBeGreaterThan(10);
      expect(b.y1 - cityHeight(b.x, stairs.z + stairs.d / 2 + 1)).toBe(BALCONY);
    }
  });

  it('writes every place name on a wall, facing the street', () => {
    for (const p of new Set(city.places.map((v) => v.name))) expect(city.signs.some((s) => s.text === p), p).toBe(true);
    for (const s of city.signs) {
      expect(street(s.x + s.nx * 1.5, s.z + s.nz * 1.5), s.text).toBe(true);
      expect(street(s.x - s.nx * 1.5, s.z - s.nz * 1.5), s.text).toBe(false);
    }
  });

  it('finds somewhere to stand for an egg that fell on a roof or in a wall', () => {
    for (const [x, z] of [[0, -100], [-110, -115], [90, 90], [-180, 0], [999, 0]]) {
      const [nx, nz] = nearestOpen(x, z);
      if (Math.abs(x) < CITY_HALF) expect(cityOpen(nx, nz, 1)).toBe(true);
    }
  });

  it('has both painted squares on one floor, in the open', () => {
    for (const s of city.sites) {
      let open = 0;
      for (let x = s.x0 + 0.5; x < s.x1; x++)
        for (let z = s.z0 + 0.5; z < s.z1; z++) {
          expect(cityHeight(x, z)).toBe(s.y);
          if (cityOpen(x, z, 1)) open++;
        }
      expect(open).toBeGreaterThan(500);
    }
  });
});
