import { describe, expect, it } from 'vitest';
import { ANIMAL_IDS } from '../src/shared/animals';
import {
  BY_JOB, KEEPSAKES, PAIR_NAMES, RANGE_FIT, READY_PAIRS, SAVED_PAIRS, SHORT_NAME, WATCH_OUT, WEAPON_JOB, WEAPON_JOBS, ZONES, chaseBeep, cleanPairs, compareWeapons,
  healXp, keepsakes, keepsakesOn, lastRounds, nextKeepsake, packKeepsakes, packPair, pairGap, readPair, reloadCue,
} from '../src/shared/arsenal';
import { mergeTally, newTally, tallyKnockout, tallyPick, weaponRates } from '../src/shared/balance';
import { cleanProfile, newProfile, roundXp } from '../src/shared/cosmetics';
import { WEAPONS, WEAPON_IDS } from '../src/shared/weapons';

const reach = (id: (typeof WEAPON_IDS)[number]) => {
  const d = WEAPONS[id];
  return d.mode === 'projectile' ? d.projectileSpeed * d.lifetime : (d.range ?? 0);
};

describe('what each weapon is for', () => {
  it('sorts every weapon once, by job', () => {
    expect([...BY_JOB].sort()).toEqual([...WEAPON_IDS].sort());
    const order = BY_JOB.map((id) => WEAPON_JOBS.indexOf(WEAPON_JOB[id]));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
  it('agrees with the range strip', () => {
    for (const id of WEAPON_IDS) {
      const [close, middle, far] = RANGE_FIT[id];
      if (WEAPON_JOB[id] === 'close') expect(close, id).toBe(1);
      if (WEAPON_JOB[id] === 'medium') expect(middle, id).toBe(1);
      if (WEAPON_JOB[id] === 'long') expect(far, id).toBeGreaterThanOrEqual(0.9);
      expect(math_max(close, middle, far), id).toBeGreaterThanOrEqual(0.9);
    }
  });
  it('never calls a weapon good where it cannot reach', () => {
    for (const id of WEAPON_IDS) {
      if (reach(id) <= ZONES[0]) expect(RANGE_FIT[id][1], id).toBe(0);
      if (reach(id) <= ZONES[1]) expect(RANGE_FIT[id][2], id).toBe(0);
      if (RANGE_FIT[id][2] >= 0.9) expect(reach(id), id).toBeGreaterThan(ZONES[1] * 1.5);
    }
  });
  it('has short names that fit a card', () => {
    for (const id of WEAPON_IDS) expect(SHORT_NAME[id].length, id).toBeLessThanOrEqual(9);
    expect(new Set(WEAPON_IDS.map((id) => SHORT_NAME[id])).size).toBe(WEAPON_IDS.length);
  });
  it('gives a warning for each that its numbers bear out', () => {
    for (const id of WEAPON_IDS) expect(WATCH_OUT[id].length, id).toBeLessThanOrEqual(64);
    const w = WEAPONS;
    expect(w.EggLauncher.projectileSpeed).toBeLessThan(250);
    expect(w.CornPopper.spread).toBeGreaterThan(2);
    expect(w.Thresher.spinUp).toBeGreaterThan(0.4);
    expect(w.PeaRailgun.magazine).toBe(1);
    expect(w.PeaRailgun.reloadSeconds).toBeCloseTo(2, 0);
    expect(w.TurnipSeeker.homingTime).toBeCloseTo(1, 0);
    expect(w.PumpkinLobber.bounce).toBeGreaterThan(0);
    expect(w.BigThump.splashRadius).toBe(Math.max(...WEAPON_IDS.map((id) => w[id].splashRadius)));
    expect(w.ChiliSizzler.burst).toBe(3);
    expect(w.SunflowerPip.pierce ?? false).toBe(false);
    expect(w.SunflowerPip.splashRadius).toBe(0);
    expect(w.BeeZapper.range).toBeLessThanOrEqual(35);
    expect(w.PatchCan.heal).toBeGreaterThan(w.PatchCan.directDamage);
    expect(w.Haybaler.falloff![0]).toBeLessThan(35);
  });
});

const math_max = (...n: number[]) => Math.max(...n);

describe('pairs', () => {
  it('offers three sound pairs for every hero', () => {
    for (const hero of ANIMAL_IDS) {
      const [easy, close, long] = READY_PAIRS[hero];
      for (const [a, b] of [easy, close, long]) expect(a, hero).not.toBe(b);
      expect(pairGap(...easy), hero).toBeUndefined();
      for (const pair of [close, long]) expect(pairGap(...pair), `${hero} ${pair}`).not.toBe('Weak at middle range');
      expect(Math.max(...close.map((id) => RANGE_FIT[id][0])), hero).toBe(1);
      expect(Math.max(...long.map((id) => RANGE_FIT[id][2])), hero).toBeGreaterThanOrEqual(0.9);
    }
  });
  it('says where a pair is weak', () => {
    expect(pairGap('PeaRailgun', 'BigThump')).toBe('Weak up close');
    expect(pairGap('BeeZapper', 'PatchCan')).toBe('Weak at middle range');
  });
  it('keeps three a hero, and drops what it cannot read', () => {
    const p = { weapons: ['CornPopper', 'EggLauncher'] as const, name: 2 };
    expect(readPair(packPair(p))).toEqual(p);
    expect(readPair('CornPopper,CornPopper,0')).toBeUndefined();
    expect(readPair('CornPopper,Cannon,0')).toBeUndefined();
    expect(readPair(`CornPopper,EggLauncher,${PAIR_NAMES.length}`)!.name).toBe(0);
    expect(cleanPairs(undefined)).toEqual(['', '', '']);
    expect(cleanPairs(['x', packPair(p), 4, packPair(p)])).toEqual(['', packPair(p), '']);
    expect(cleanPairs([]).length).toBe(SAVED_PAIRS);
  });
  it('come through a save', () => {
    const prof = newProfile();
    prof.pairs = { Cow: ['Thresher,EggLauncher,1', '', ''] };
    expect(cleanProfile(JSON.parse(JSON.stringify(prof))).pairs?.Cow?.[0]).toBe('Thresher,EggLauncher,1');
  });
});

describe('comparing', () => {
  it('shows better and worse against the weapon it would replace', () => {
    const rows = compareWeapons(WEAPONS.PeaRailgun, WEAPONS.SunflowerPip);
    const by = (l: string) => rows.find((r) => r.label === l)!;
    expect(by('DAMAGE')).toMatchObject({ diff: '+110', better: true });
    expect(by('RELOAD')).toMatchObject({ diff: '+0.8', better: false });
    expect(by('LOAD')).toMatchObject({ diff: '-11', better: false });
  });
  it('shows no change against itself or nothing, and never sets healing against hurting', () => {
    for (const r of [...compareWeapons(WEAPONS.Thresher), ...compareWeapons(WEAPONS.Thresher, WEAPONS.Thresher)]) expect(r.diff).toBe('');
    expect(compareWeapons(WEAPONS.PatchCan, WEAPONS.Thresher)[0]).toMatchObject({ label: 'HEALS', diff: '' });
    expect(compareWeapons(WEAPONS.Thresher, WEAPONS.PatchCan)[0].diff).toBe('');
  });
});

describe('keepsakes', () => {
  it('come at set counts', () => {
    expect([0, 24, 25, 99, 100, 250, 999].map(keepsakes)).toEqual([0, 0, 1, 1, 2, 3, 3]);
    expect(nextKeepsake(30)).toEqual(KEEPSAKES[1]);
    expect(nextKeepsake(300)).toBeUndefined();
  });
  it('reach other players in one attribute', () => {
    const raw = packKeepsakes({ CornPopper: 120, Thresher: 3, Haybaler: 25 });
    expect(keepsakesOn(raw, 'CornPopper')).toBe(2);
    expect(keepsakesOn(raw, 'Haybaler')).toBe(1);
    expect(keepsakesOn(raw, 'Thresher')).toBe(0);
    expect(keepsakesOn(undefined, 'Thresher')).toBe(0);
  });
});

describe('in a match', () => {
  it('clicks over the last quarter, rising to the last round', () => {
    expect(lastRounds(30, 60)).toBeUndefined();
    expect(lastRounds(0, 1)).toBeUndefined();
    for (const id of WEAPON_IDS) {
      const m = WEAPONS[id].magazine;
      let last = -1;
      for (let left = m - 1; left >= 0; left--) {
        const n = lastRounds(left, m);
        if (n === undefined) continue;
        expect(n, id).toBeGreaterThan(last);
        last = n;
      }
      if (m > 1) expect(last, id).toBe(1);
    }
  });
  it('asks for a reload at a fifth, and insists at nothing', () => {
    expect(reloadCue(13, 60)).toBeUndefined();
    expect(reloadCue(12, 60)).toBe('low');
    expect(reloadCue(0, 60)).toBe('empty');
    expect(reloadCue(1, 1)).toBeUndefined();
  });
  it('beeps faster as a turnip nears', () => {
    expect(chaseBeep(20)).toBeLessThan(chaseBeep(80));
    expect(chaseBeep(0)).toBeGreaterThan(0.05);
  });
  it('pays for healing, up to a limit', () => {
    const r = { knockouts: 0, score: 0, won: false, seconds: 300 };
    expect(roundXp({ ...r, healed: 400 }).total - roundXp(r).total).toBe(healXp(400));
    expect(healXp(1e6)).toBe(200);
    expect(roundXp({ ...r, healed: 0 }).parts.some(([n]) => n === 'Healing')).toBe(false);
  });
});

describe('weapon rates', () => {
  it('counts taking, winning and knocking out, across servers', () => {
    const a = newTally();
    const b = newTally();
    tallyPick(a, 'CornPopper', false, true);
    tallyPick(a, 'EggLauncher', false, true);
    tallyPick(b, 'CornPopper', false, false);
    tallyPick(b, 'Thresher', false, false);
    tallyPick(b, 'Thresher', true, true);
    tallyKnockout(b, 'CornPopper', 'Cow', false, 'Pig', false);
    const t = mergeTally(a, b);
    expect(weaponRates(t, 'CornPopper')).toEqual({ pick: 1, win: 0.5, kos: 0.5 });
    expect(weaponRates(t, 'EggLauncher').pick).toBe(0.5);
    expect(weaponRates(t, 'Thresher', true)).toMatchObject({ pick: 2, win: 1 });
    expect(weaponRates(t, 'BigThump')).toEqual({ pick: 0, win: 0, kos: 0 });
  });
});
