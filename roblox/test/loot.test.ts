import { describe, expect, it } from 'vitest';
import { rollDrop, rollLoot, swapInto, TIER_WEAPONS } from '../src/shared/loot';
import { Rng } from '../src/shared/rng';

describe('battle royale loot', () => {
  it('rolls sacks and crates of every tier, rarer as they get better', () => {
    const rng = new Rng(11);
    const tiers = [0, 0, 0, 0];
    let sacks = 0;
    for (let i = 0; i < 2000; i++) {
      const r = rollLoot(rng);
      if (r.kind === 'sack') sacks++;
      else {
        tiers[r.tier]++;
        expect(TIER_WEAPONS[r.tier]).toContain(r.weapon);
      }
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

  it('a new weapon replaces the one in hand', () => {
    expect(swapInto(['EggLauncher', 'CornPopper'], 'BigThump', 'CornPopper')).toEqual(['EggLauncher', 'BigThump']);
    expect(swapInto(['EggLauncher', 'CornPopper'], 'CornPopper', 'EggLauncher')).toEqual(['EggLauncher', 'CornPopper']);
    expect(swapInto(['EggLauncher', 'CornPopper'], 'Thresher', undefined)).toEqual(['EggLauncher', 'Thresher']);
  });
});
