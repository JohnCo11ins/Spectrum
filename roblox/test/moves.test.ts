import { describe, expect, it } from 'vitest';
import { ANIMALS, ANIMAL_IDS } from '../src/shared/animals';
import { HOOP_RADIUS, planCourse } from '../src/shared/course';
import { heightAt, planFarm, spawnOk } from '../src/shared/mapgen';
import { MAX_SPEED } from '../src/shared/movement';
import { bestTime, canClimb, climbPath, crouches, jetBurst, landingSpeed, runScale, slideJump, slidePush, throughHoop } from '../src/shared/moves';
import { cleanSettings, DEFAULT_KEYS, DEFAULT_SETTINGS, splitJet } from '../src/shared/settings';

describe('finer movement (AAA audit phase 3)', () => {
  it('gives slides a push and jumps out of them a bonus, without end', () => {
    for (const id of ANIMAL_IDS) {
      const { walkSpeed, jetCruise } = ANIMALS[id];
      expect(slidePush(walkSpeed, walkSpeed)).toBeGreaterThan(walkSpeed + 5);
      // Already fast: nothing added, nothing taken.
      expect(slidePush(80, walkSpeed)).toBe(80);
      let v = walkSpeed;
      for (let i = 0; i < 200; i++) v = landingSpeed(slideJump(slidePush(v, walkSpeed), jetCruise), 60, jetCruise);
      expect(v).toBeLessThanOrEqual(jetCruise * 1.1 + 1e-6);
      expect(v).toBeLessThan(MAX_SPEED / 3);
      expect(slideJump(150, jetCruise)).toBe(150);
    }
  });

  it('turns a real fall into speed, but not a hop', () => {
    expect(landingSpeed(20, 15, 90)).toBe(20);
    expect(landingSpeed(20, 60, 90)).toBeCloseTo(41);
    expect(landingSpeed(20, 300, 90)).toBeCloseTo(44);
  });

  it('bursts sideways up to the jet cruise and no faster', () => {
    const [x, z] = jetBurst(0, 0, 1, 0, 90);
    expect([x, z]).toEqual([34, 0]);
    const [a, b] = jetBurst(88, 0, 0, 1, 90);
    expect(Math.hypot(a, b)).toBeCloseTo(90);
    expect(b).toBeGreaterThan(30);
  });

  it('builds to a sprint after three seconds', () => {
    expect(runScale(2.9)).toBe(1);
    expect(runScale(10)).toBeCloseTo(1.12);
  });

  it('climbs chest-high ledges, not steps or walls, and ends on top', () => {
    expect(canClimb(1, 3)).toBe(false);
    expect(canClimb(4, 3)).toBe(true);
    expect(canClimb(6, 3)).toBe(false);
    expect(climbPath(0)).toEqual({ up: 0, over: 0 });
    expect(climbPath(1)).toEqual({ up: 1, over: 1 });
    // Up before over, so nothing goes through the edge.
    expect(climbPath(0.4).up).toBeGreaterThan(climbPath(0.4).over * 5);
  });

  it('crouches when still on the level and slides when moving or on a hill', () => {
    expect(crouches(0, 20, 1, false)).toBe(true);
    expect(crouches(18, 20, 1, false)).toBe(false);
    expect(crouches(10, 20, 1, true)).toBe(true); // creeping at half speed stays down
    expect(crouches(0, 20, 0.9, false)).toBe(false);
  });

  it('keeps the new settings sane', () => {
    expect(cleanSettings({ shoulder: 'up', aimFov: 10, autoShoulder: 'x', courseBest: 0.5 })).toEqual({ ...DEFAULT_SETTINGS, aimFov: 40 });
    expect(cleanSettings({ shoulder: 'left', aimFov: 60.4, autoShoulder: true, courseBest: 31.337 })).toMatchObject({ shoulder: 'left', aimFov: 60, autoShoulder: true, courseBest: 31.34 });
    const apart = splitJet(DEFAULT_KEYS, true);
    expect(apart.jet).toBe('G'); // E is the hero's ability
    expect(splitJet(apart, false)).toEqual(DEFAULT_KEYS);
  });

  it('knows a hoop gone through from one gone past', () => {
    const p = (x: number, y: number, z: number) => ({ x, y, z });
    expect(throughHoop(p(0, 0, 3), p(1, 1, -3), 7)).toBe(true);
    expect(throughHoop(p(0, 0, -3), p(0, 0, 3), 7)).toBe(true);
    expect(throughHoop(p(9, 0, 3), p(9, 0, -3), 7)).toBe(false);
    expect(throughHoop(p(0, 0, 3), p(0, 0, 1), 7)).toBe(false);
    expect(bestTime(0, 30)).toBe(30);
    expect(bestTime(25, 30)).toBe(25);
  });

  it('finds room for the farm run on nearly every farm, on clear ground', () => {
    let found = 0;
    const halves = [420, 480, 540, 600];
    for (let seed = 1; seed <= 24; seed++) {
      const plan = planFarm(seed, { half: halves[seed % 4], teams: 2, spawnsPerTeam: 8 });
      const run = planCourse(plan);
      if (run.length === 0) continue;
      found++;
      for (const h of run) {
        expect(spawnOk(plan, h.x, h.z)).toBe(true);
        expect(h.y - heightAt(plan, h.x, h.z)).toBeGreaterThan(HOOP_RADIUS * 0.6);
      }
    }
    expect(found).toBeGreaterThanOrEqual(20);
  });
});
