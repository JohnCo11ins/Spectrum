import { describe, expect, it } from 'vitest';
import { rollDrop, rollLoot } from '../src/shared/loot';
import { KIT_BOOST, boostShare } from '../src/shared/kits';
import { Rng } from '../src/shared/rng';

describe('battle royale loot', () => {
  it('rolls sacks and crates of every tier, rarer as they get better', () => {
    const rng = new Rng(11);
    const tiers = [0, 0, 0, 0];
    let sacks = 0;
    for (let i = 0; i < 2000; i++) {
      const r = rollLoot(rng);
      if (r.kind === 'sack') sacks++;
      else tiers[r.tier]++;
    }
    expect(sacks).toBeGreaterThan(600);
    expect(tiers[0]).toBeGreaterThan(tiers[1]);
    expect(tiers[1]).toBeGreaterThan(tiers[2]);
    expect(tiers[2]).toBeGreaterThan(tiers[3]);
    expect(tiers[3]).toBeGreaterThan(0);
  });

  it('supply drops are always epic or better', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 200; i++) expect(rollDrop(rng).tier).toBeGreaterThanOrEqual(2);
  });

  it('crates upgrade your kit more for a better tier, and never by much', () => {
    for (let t = 1; t < KIT_BOOST.length; t++) expect(KIT_BOOST[t]).toBeGreaterThan(KIT_BOOST[t - 1]);
    expect(boostShare(undefined)).toBe(1);
    expect(boostShare('lots')).toBe(1);
    expect(boostShare(KIT_BOOST[1])).toBeCloseTo(1 + KIT_BOOST[1]);
    expect(boostShare(5)).toBeCloseTo(1 + KIT_BOOST[KIT_BOOST.length - 1]);
  });
});
