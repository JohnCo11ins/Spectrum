import { describe, expect, it } from 'vitest';
import { BUZZES, buzzWave, type Buzz } from '../src/shared/buzz';
import { MATCH_STEPS, STEP_WORDS, StepWatch, YARD_STEPS, stepText, type Doings } from '../src/shared/coach';
import { isOpen, matchShare, newlyOpen } from '../src/shared/firstmatches';
import { LOSING_TIPS, losingTip, type Fall, type LosingTip } from '../src/shared/losing';
import { cleanSettings, DEFAULT_SETTINGS, gyroOn, touchShown, tvOn } from '../src/shared/settings';
import { CROW_HEALTH, YARD, freePlot, plotAt, strawDamage } from '../src/shared/yard';

const idle: Doings = { moving: false, airborne: false, jetting: false, aiming: false, sliding: false, fires: 5, reloads: 2, swaps: 1, casts: 100 };

describe('the coach', () => {
  it('never says more than six words', () => {
    for (const id of [...MATCH_STEPS, ...YARD_STEPS])
      for (const i of ['keys', 'pad', 'touch'] as const)
        for (const yard of [true, false])
          for (const full of [true, false]) expect(stepText(id, i, yard, full).split(' ').length, stepText(id, i, yard, full)).toBeLessThanOrEqual(STEP_WORDS);
  });

  it('only counts an action begun after its card came up', () => {
    for (const [id, key] of [['fire', 'fires'], ['reload', 'reloads'], ['switch', 'swaps'], ['ability', 'casts']] as const) {
      const w = new StepWatch(id);
      expect(w.step(idle, 0.1), id).toBe(false);
      expect(w.step(idle, 0.1), id).toBe(false);
      expect(w.step({ ...idle, [key]: idle[key] + 1 }, 0.1), id).toBe(true);
    }
  });

  it('does not take a slide or a jump already under way', () => {
    for (const [id, key] of [['slide', 'sliding'], ['jump', 'airborne'], ['aim', 'aiming']] as const) {
      const w = new StepWatch(id);
      const on = { ...idle, [key]: true };
      expect(w.step(on, 0.1), id).toBe(false);
      expect(w.step(on, 0.1), id).toBe(false);
      expect(w.step(idle, 0.1), id).toBe(false);
      expect(w.step(on, 0.1), id).toBe(true);
    }
  });

  it('does not take firing for reloading', () => {
    const w = new StepWatch('reload');
    w.step(idle, 0.1);
    expect(w.step({ ...idle, fires: 20, swaps: 4 }, 0.1)).toBe(false);
  });

  it('wants a real run and a real flight', () => {
    const run = new StepWatch('move');
    expect(run.step({ ...idle, moving: true }, 0.4)).toBe(false);
    expect(run.step({ ...idle, moving: true }, 0.5)).toBe(true);
    const fly = new StepWatch('jet');
    fly.step(idle, 0.1);
    expect(fly.step({ ...idle, jetting: true }, 0.1)).toBe(false);
    expect(fly.step({ ...idle, jetting: true }, 0.3)).toBe(true);
  });
});

describe('the practice yard', () => {
  it('gives everyone a plot of their own, clear of the film set', () => {
    const seen = new Set<string>();
    for (let i = 1; i <= 64; i++) {
      const p = plotAt(i);
      expect(p.x).toBeGreaterThan(0);
      seen.add(`${p.x},${p.z}`);
    }
    expect(seen.size).toBe(64);
    expect(freePlot([])).toBe(1);
    expect(freePlot([1, 2, 4])).toBe(3);
  });

  it('runs one way, start to barn, inside its edges', () => {
    const along = [YARD.start.z, YARD.light.z, YARD.hay.z, YARD.stack.z, YARD.crows[0].z, YARD.crows[1].z, YARD.barn.z];
    for (let i = 1; i < along.length; i++) expect(along[i]).toBeLessThan(along[i - 1]);
    expect(YARD.start.z).toBeLessThan(YARD.front);
    expect(YARD.barn.z).toBeGreaterThan(YARD.back);
    for (const c of YARD.crows) expect(Math.abs(c.x)).toBeLessThan(YARD.half);
  });

  it('knocks a scarecrow down in a few hits, even with a weapon that heals', () => {
    expect(strawDamage(0, 1)).toBeGreaterThan(0);
    expect(CROW_HEALTH / strawDamage(0, 1)).toBeLessThan(8);
  });
});

describe('the first matches', () => {
  it('opens one new part of the menu after each', () => {
    expect(isOpen('locker', 0)).toBe(false);
    expect(newlyOpen(0, 1)).toEqual(['locker']);
    expect(newlyOpen(1, 2)).toEqual(['challenges']);
    expect(newlyOpen(2, 3)).toEqual(['season']);
    expect(newlyOpen(3, 4)).toEqual([]);
    // Not known yet: nothing is hidden from someone who may have hundreds.
    expect(isOpen('season', undefined)).toBe(true);
  });

  it('fills the promised sack by the clock or the score', () => {
    expect(matchShare(300, 300, 0, 20)).toBe(0);
    expect(matchShare(150, 300, 5, 20)).toBe(0.5);
    expect(matchShare(250, 300, 18, 20)).toBeCloseTo(0.9);
    expect(matchShare(-5, 300, 0, 0)).toBe(1);
  });
});

describe('a tip after losing three in a row', () => {
  const shot: Fall = { how: 'shot', distance: 50, still: false, reloading: false, overheated: false, powerReady: false, untouched: false, team: true };
  it('fits what happened', () => {
    const none = new Set<LosingTip>();
    expect(losingTip({ ...shot, how: 'storm', reloading: true }, none)).toBe('storm');
    expect(losingTip({ ...shot, reloading: true, still: true }, none)).toBe('reload');
    expect(losingTip({ ...shot, still: true }, none)).toBe('still');
    expect(losingTip({ ...shot, distance: 160 }, none)).toBe('far');
    expect(losingTip({ ...shot, untouched: true, team: false }, none)).toBe('heal');
  });
  it('never repeats one', () => {
    const given = new Set<LosingTip>();
    for (let i = 0; i < 20; i++) {
      const t = losingTip({ ...shot, still: true, reloading: true, powerReady: true }, given);
      if (t === undefined) return expect(given.size).toBe(4);
      expect(given.has(t)).toBe(false);
      given.add(t);
    }
    throw new Error('never ran out');
  });
  it('is one short line', () => {
    for (const line of Object.values(LOSING_TIPS)) expect(line.split(' ').length).toBeLessThanOrEqual(11);
  });
});

describe('touch, tilt, vibration and TV settings', () => {
  it('tilts only when asked to', () => {
    expect(gyroOn('always', false, false)).toBe(true);
    expect(gyroOn('aiming', false, true)).toBe(false);
    expect(gyroOn('aiming', true, false)).toBe(true);
    expect(gyroOn('firing', true, false)).toBe(false);
    expect(gyroOn('firing', false, true)).toBe(true);
  });
  it('keeps FIRE on the screen whatever was saved', () => {
    const s = cleanSettings({ touch: { fire: { x: 0.5, y: 0.5, size: 1, off: true }, jet: { x: 0.5, y: 0.5, size: 1, off: true } } });
    expect(touchShown('fire', s.touch.fire)).toBe(true);
    expect(touchShown('jet', s.touch.jet)).toBe(false);
    expect(touchShown('fire2', undefined)).toBe(false);
  });
  it('keeps strengths in range', () => {
    const s = cleanSettings({ vibrationPower: 9, gyroSpeed: -4, gyroWhen: 'never' });
    expect(s.vibrationPower).toBe(1);
    expect(s.gyroSpeed).toBeGreaterThan(0);
    expect(s.gyroWhen).toBe(DEFAULT_SETTINGS.gyroWhen);
  });
  it('picks the TV size for a controller on a big screen only', () => {
    expect(tvOn('auto', false, true, 1080)).toBe(true);
    expect(tvOn('auto', false, false, 1080)).toBe(false);
    expect(tvOn('auto', false, true, 700)).toBe(false);
    expect(tvOn('off', true, true, 1080)).toBe(false);
  });
  it('buzzes in time order, never over full strength', () => {
    for (const id of Object.keys(BUZZES) as Buzz[])
      for (const power of [0.1, 1]) {
        const wave = buzzWave(id, power);
        expect(wave.length).toBeGreaterThan(1);
        let last = -1;
        for (const [at, k] of wave as [number, number][]) {
          expect(at).toBeGreaterThanOrEqual(last);
          expect(k).toBeGreaterThanOrEqual(0);
          expect(k).toBeLessThanOrEqual(1);
          last = at;
        }
      }
  });
});
