import { describe, expect, it } from 'vitest';
import {
  BOT_KITS,
  WEAPONS,
  botLoadout,
  kitLoadout,
  validateLoadout,
  weaponId,
  weaponScore,
} from '../src/index.js';

describe('bots v1 loadouts', () => {
  it('every kit is a valid loadout, and the kits cover the arsenal', () => {
    const used = new Set<number>();
    for (const kits of Object.values(BOT_KITS))
      for (const k of kits) {
        const l = kitLoadout(k);
        expect(validateLoadout(l), JSON.stringify(k)).toBeNull();
        for (const w of l.weapons) used.add(w);
      }
    // Every carried weapon shows up in some bot's hands (telemetry needs them all used).
    const carried = WEAPONS.flatMap((w, i) => (w.category === 0 && w.classes ? [i] : []));
    expect(carried.filter((w) => !used.has(w))).toEqual([]);
  });

  it('the seed picks a kit for the role', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 40; seed++) seen.add(JSON.stringify(botLoadout('defend', seed)));
    expect(seen.size).toBe(BOT_KITS.defend.length);
  });
});

describe('bots v1 weapon choice', () => {
  const me = { y: 0, energy: 100 };
  const still = { y: 0, vx: 0, vy: 0, vz: 0 };
  const flier = { y: 10, vx: 30, vy: 8, vz: 0 };
  const best = (names: string[], t: typeof still, d: number, airborne: boolean, s = me) =>
    names
      .map((n) => ({ n, sc: weaponScore(WEAPONS[weaponId(n)]!, s, t, d, airborne) }))
      .sort((a, b) => b.sc - a.sc)[0]!.n;

  it('zapper up close, discs at mid range, chaingun far', () => {
    expect(best(['Ringer', 'Buzzline', 'Zapper'], still, 3, false)).toBe('Zapper');
    expect(best(['Ringer', 'Buzzline', 'Zapper'], still, 40, false)).toBe('Ringer');
    expect(best(['Ringer', 'Buzzline', 'Zapper'], still, 150, false)).toBe('Buzzline');
  });

  it('seeker at fliers, mortar at grounded targets at range, longshot only when charged', () => {
    expect(best(['Ringer', 'Seeker', 'Pip'], flier, 80, true)).toBe('Seeker');
    expect(best(['Ringer', 'BigThump', 'Grinder', 'PatchBeam'], still, 150, false)).toBe(
      'BigThump',
    );
    expect(best(['Longshot', 'Pip', 'Sizzler'], still, 200, false)).toBe('Longshot');
    expect(best(['Longshot', 'Pip', 'Sizzler'], still, 200, false, { y: 0, energy: 10 })).not.toBe(
      'Longshot',
    );
  });

  it('never picks a splash weapon point blank', () => {
    expect(weaponScore(WEAPONS[weaponId('Ringer')]!, me, still, 2, false)).toBeLessThan(0);
  });
});
