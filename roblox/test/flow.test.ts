import { describe, expect, it } from 'vitest';
import { pickAwards } from '../src/shared/awards';
import { FightLog } from '../src/shared/fights';
import { MOMENT_SPAN, MomentLog, momentWords } from '../src/shared/moments';
import { xpSteps } from '../src/shared/xpbar';
import { levelOf } from '../src/shared/cosmetics';

describe('awards', () => {
  it('gives the mode\'s star first and then the most remarkable, spread about', () => {
    const got = pickAwards([
      { id: 1, stats: { Knockouts: 12, Damage: 1500, Splats: 80 } },
      { id: 2, stats: { Knockouts: 5, Healed: 600, Saves: 3 } },
      { id: 3, stats: { Knockouts: 4, LongestShot: 900 } },
    ], 'knockouts');
    expect(got.map((a) => [a.def.id, a.who])).toEqual([['Knockouts', 1], ['Healed', 2], ['LongestShot', 3], ['Damage', 1]]);
  });
  it('leaves out what nobody earned, and ties go to the better placed', () => {
    const got = pickAwards([{ id: 7, stats: { Knockouts: 3, Damage: 0 } }, { id: 8, stats: { Knockouts: 3 } }], 'flag');
    expect(got.map((a) => [a.def.id, a.who])).toEqual([['Knockouts', 7]]);
    expect(pickAwards([], 'hill')).toEqual([]);
  });
});

describe('the damage summary', () => {
  it('adds up each attacker with their main weapon and what was done back', () => {
    const log = new FightLog();
    log.note(1, 9, 'CornPopper', 10);
    log.note(1, 9, 'CornPopper', 12);
    log.note(1, 9, 'EggLauncher', 15);
    log.note(2, 9, 'PeaRailgun', 80);
    log.note(9, 2, 'ChiliSizzler', 33);
    log.note(9, 9, 'EggLauncher', 50);
    expect(log.summary(9)).toEqual([
      { who: 2, weapon: 'PeaRailgun', kinds: 1, hits: 1, damage: 80, back: 33 },
      { who: 1, weapon: 'CornPopper', kinds: 2, hits: 3, damage: 37, back: 0 },
    ]);
    log.forget(9);
    expect(log.summary(9)).toEqual([]);
    expect(log.summary(2)).toEqual([]);
  });
});

describe('the cluck of the match', () => {
  it('is the best short stretch, told each time it is beaten', () => {
    const log = new MomentLog();
    expect(log.note(1, 'ko', 0)).toBeUndefined();
    const two = log.note(1, 'ko', 3);
    expect(two?.score).toBe(26);
    expect(two?.from).toBe(0);
    // Too long after: a fresh stretch.
    expect(log.note(1, 'ko', 3 + MOMENT_SPAN + 1)).toBeUndefined();
    expect(log.note(2, 'capture', 20)).toBeUndefined();
    const three = [21, 22, 23].map((t) => log.note(3, 'ko', t));
    expect(three[2]?.who).toBe(3);
    expect(log.best?.kos).toBe(3);
  });
  it('says what it was', () => {
    expect(momentWords(3, ['ko', 'save'])).toBe('3 KNOCKOUTS IN A ROW  ·  TEAMMATE SAVED');
    expect(momentWords(0, ['capture'])).toBe('GOLDEN EGG BROUGHT HOME');
  });
});

describe('the XP bar', () => {
  it('starts where you were and ends where you are, stopping at each level', () => {
    const before = 900;
    const gained = 1400;
    const was = levelOf(before);
    const now = levelOf(before + gained);
    const steps = xpSteps(now.level, now.into, gained);
    expect(steps[0].level).toBe(was.level);
    expect(steps[0].from).toBeCloseTo(was.into / was.need);
    expect(steps[steps.length - 1].to).toBeCloseTo(now.into / now.need);
    expect(steps.filter((s) => s.up).length).toBe(now.level - was.level);
  });
  it('holds still for nothing, and never goes below level one', () => {
    expect(xpSteps(4, 100, 0)).toHaveLength(1);
    expect(xpSteps(1, 50, 5000)[0].from).toBe(0);
  });
});
