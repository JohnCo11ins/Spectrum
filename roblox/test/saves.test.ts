import { describe, expect, it } from 'vitest';
import { LOCK_STALE_SECONDS, SAVE_FORMAT, claim, commit, unwrap } from '../src/shared/saves';

describe('safe saving', () => {
  it('reads old bare saves as data, and a new player as empty', () => {
    expect(unwrap({ xp: 5 })).toEqual({ v: 1, data: { xp: 5 } });
    expect(unwrap(undefined).data).toBeUndefined();
  });

  it('takes the lock when free, waits when another live server holds it, takes over a stale one', () => {
    const free = unwrap<{ xp: number }>({ xp: 5 });
    const mine = claim(free, 'A', 1000)!;
    expect(mine.lock).toEqual({ job: 'A', at: 1000 });
    expect(mine.data).toEqual({ xp: 5 });
    expect(claim(mine, 'B', 1010)).toBeUndefined();
    expect(claim(mine, 'B', 1000 + LOCK_STALE_SECONDS + 1)?.lock?.job).toBe('B');
  });

  it('saves only while holding the lock, keeps a backup, and lets go on leaving', () => {
    const held = claim(unwrap<{ xp: number }>({ xp: 5 }), 'A', 1000)!;
    const saved = commit(held, { xp: 9 }, 'A', 1100, false)!;
    expect(saved).toMatchObject({ v: SAVE_FORMAT, data: { xp: 9 }, prev: { xp: 5 }, lock: { job: 'A' } });
    expect(commit(saved, { xp: 1 }, 'B', 1200, false)).toBeUndefined();
    const left = commit(saved, { xp: 10 }, 'A', 1200, true)!;
    expect(left.lock).toBeUndefined();
    // Once let go, a late save from the old server must not land.
    expect(commit(left, { xp: 0 }, 'A', 1300, false)).toBeUndefined();
  });

  it('never writes over a player whose data was never claimed', () => {
    expect(commit(unwrap<{ xp: number }>({ xp: 50 }), { xp: 0 }, 'A', 1000, false)).toBeUndefined();
  });
});
