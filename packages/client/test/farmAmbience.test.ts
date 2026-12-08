import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { FarmAmbience } from '../src/audio/farmAmbience.js';
import { SOUND_INDEX } from '../src/audio/sounds.js';

/** A seeded random source, so the schedule is the same on every run. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

describe('farm ambience', () => {
  const run = (enabled: boolean, seconds: number) => {
    const calls: { id: string; d: number }[] = [];
    const listener = new Vector3(100, 20, -50);
    const amb = new FarmAmbience(
      (id, at) => calls.push({ id, d: Math.hypot(at.x - listener.x, at.z - listener.z) }),
      seeded(42),
    );
    amb.enabled = enabled;
    for (let t = 0; t < seconds; t += 1 / 60) amb.update(1 / 60, listener);
    return calls;
  };

  it('is silent when off (not a farm map)', () => {
    expect(run(false, 120)).toEqual([]);
  });

  it('twitters often and calls a distant animal now and then, with real sounds', () => {
    const calls = run(true, 120);
    const birds = calls.filter((c) => c.id === 'sfx_bird_chirp');
    const critters = calls.filter((c) => c.id !== 'sfx_bird_chirp');
    // Birds every 2.5–7.5 s, critters every 12–30 s.
    expect(birds.length).toBeGreaterThanOrEqual(15);
    expect(birds.length).toBeLessThanOrEqual(50);
    expect(critters.length).toBeGreaterThanOrEqual(4);
    expect(critters.length).toBeLessThanOrEqual(11);
    for (const c of calls) expect(SOUND_INDEX.has(c.id)).toBe(true);
    // Birds nearby, animals out across the fields.
    for (const b of birds) expect(b.d).toBeLessThanOrEqual(22.01);
    for (const c of critters) expect(c.d).toBeGreaterThanOrEqual(34.99);
  });
});

describe('barnyard voices', () => {
  it('every class has a hurt and a knocked-out call', () => {
    for (const id of [
      'sfx_cluck',
      'sfx_chicken_death',
      'sfx_oink',
      'sfx_pig_death',
      'sfx_moo_hurt',
      'sfx_moo',
      'sfx_rooster',
    ])
      expect(SOUND_INDEX.get(id)?.spatial).toBe(true);
  });
});
