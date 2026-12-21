import { describe, expect, it } from 'vitest';
import { nextShotAt } from '../src/shared/firing';
import { WEAPONS } from '../src/shared/weapons';

/** Shots a held trigger gets out in `seconds` at `fps`, checked once a frame. */
function shotsIn(interval: number, fps: number, seconds: number): number {
  let due = 0;
  let n = 0;
  for (let f = 0; f * (1 / fps) < seconds; f++) {
    const now = f / fps;
    if (now >= due) {
      due = nextShotAt(now, due, interval, interval);
      n++;
    }
  }
  return n;
}

describe('fire rate (combat audit 2.04)', () => {
  for (const id of ['CornPopper', 'Thresher', 'PatchCan'] as const) {
    const def = WEAPONS[id];
    for (const fps of [30, 60, 144]) {
      it(`${id} fires at its stated rate at ${fps} fps`, () => {
        const want = 10 / def.fireInterval;
        expect(Math.abs(shotsIn(def.fireInterval, fps, 10) - want)).toBeLessThanOrEqual(2);
      });
    }
  }
  it('starts afresh after a pause, never firing a catch-up burst', () => {
    expect(nextShotAt(10, 2, 0.1, 0.1)).toBeCloseTo(10.1);
  });
});
