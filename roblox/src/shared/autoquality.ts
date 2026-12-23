/**
 * Automatic graphics (performance audit 2). Roblox doesn't tell a game which level its own Automatic
 * picked, so with no level chosen by hand the game watches its frame rate, once a second in a match,
 * and steps its own level down when a device can't keep up. It steps back up after a long smooth
 * spell, and a step up that doesn't hold is not tried again, so the picture never flips back and forth.
 *
 * Each step is the highest graphics level (1 to 10) allowed on it. Phones start at medium anyway
 * (client/fxbudget.ts), so they skip that step.
 */
export const DESKTOP_STEPS = [10, 5, 3, 2];
export const PHONE_STEPS = [10, 3, 2];

/** Below this many frames a second is slow. Lower on phones, where Low Power Mode holds the game at 30. */
const SLOW = { desktop: 40, phone: 26 };
/** At least this many is smooth enough to try a step up. */
const SMOOTH = { desktop: 55, phone: 50 };
/** Slow seconds before stepping down (each good second takes two off), and smooth ones in a row before stepping up. */
const DOWN_AFTER = 10;
const UP_AFTER = 60;
/** Seconds ignored after a change, while it settles in. */
const SETTLE = 5;
/** Slow again this soon after a step up: that step is too much for this device. */
const TRIAL = 90;

export class AutoQuality {
  private readonly steps: number[];
  private readonly slowBelow: number;
  private readonly smoothFrom: number;
  private at = 0;
  /** The best step still worth trying. */
  private best = 0;
  private slow = 0;
  private smooth = 0;
  private settle = 0;
  private sinceUp = TRIAL;

  constructor(phone: boolean) {
    this.steps = phone ? PHONE_STEPS : DESKTOP_STEPS;
    this.slowBelow = phone ? SLOW.phone : SLOW.desktop;
    this.smoothFrom = phone ? SMOOTH.phone : SMOOTH.desktop;
  }

  /** The highest graphics level allowed now. */
  cap(): number {
    return this.steps[this.at];
  }

  /** One second of play at `fps`. Says which way the level moved, if it did. */
  second(fps: number): 'down' | 'up' | undefined {
    this.sinceUp++;
    if (this.settle > 0) {
      this.settle--;
      return undefined;
    }
    this.slow = fps < this.slowBelow ? this.slow + 1 : math.max(0, this.slow - 2);
    this.smooth = fps >= this.smoothFrom ? this.smooth + 1 : 0;
    if (this.slow >= DOWN_AFTER && this.at < this.steps.size() - 1) {
      this.at++;
      if (this.sinceUp <= TRIAL) this.best = this.at;
      this.changed();
      return 'down';
    }
    if (this.smooth >= UP_AFTER && this.at > this.best) {
      this.at--;
      this.changed();
      this.sinceUp = 0;
      return 'up';
    }
    return undefined;
  }

  private changed(): void {
    this.slow = 0;
    this.smooth = 0;
    this.settle = SETTLE;
  }
}
