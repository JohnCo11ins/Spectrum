import { describe, expect, it } from 'vitest';
import { InviteBook, INVITE_EVERY, INVITE_LASTS, isDoing, leaderOf, memberState, titleFor } from '../src/shared/party';
import { CODE_LENGTH, DEFAULT_CUSTOM, cleanCode, cleanCustom, customHour, newCode } from '../src/shared/custom';
import { stageSeason, stageTime } from '../src/shared/stagelook';
import { PHRASES, WHEEL_MAX, isPingKind, wheelEmotes, wheelSpot } from '../src/shared/social';

describe('party members', () => {
  const base = { inLobby: true, watching: false, picked: true, doing: 'lobby' as const };
  it('says what each one is doing', () => {
    expect(memberState(base).word).toBe('READY');
    expect(memberState({ ...base, picked: false }).word).toBe('PICKING A MODE');
    expect(memberState({ ...base, doing: 'hero' }).word).toBe('CHOOSING');
    expect(memberState({ ...base, doing: 'settings' }).word).toBe('IN SETTINGS');
    expect(memberState({ ...base, doing: 'away' }).tone).toBe('away');
    expect(memberState({ ...base, inLobby: false, doing: 'away' }).word).toBe('IN A MATCH');
    expect(memberState({ ...base, inLobby: false, watching: true }).word).toBe('WATCHING');
  });
  it('takes only what it knows from a client', () => {
    expect(isDoing('locker')).toBe(true);
    expect(isDoing('cheating')).toBe(false);
    expect(isDoing(3)).toBe(false);
  });
  it('is led by whoever was here first', () => {
    expect(leaderOf([])).toBeUndefined();
    expect(leaderOf([{ id: 5, at: 20 }, { id: 9, at: 10 }])).toBe(9);
    expect(leaderOf([{ id: 9, at: 10 }, { id: 5, at: 10 }])).toBe(5);
  });
  it('gives a better title with each step up', () => {
    expect(titleFor(1)).toBe('Hatchling');
    expect(titleFor(2)).toBe('Hatchling');
    expect(titleFor(10)).toBe('Rancher');
    expect(titleFor(999)).toBe('Farmyard Legend');
  });
});

describe('invitations', () => {
  it('can be taken up once, while they last', () => {
    const b = new InviteBook();
    expect(b.accept(1, 2, 0)).toBe(false);
    expect(b.ask(1, 2, 0)).toBe('ok');
    expect(b.accept(2, 1, 1)).toBe(false);
    expect(b.accept(1, 2, 10)).toBe(true);
    expect(b.accept(1, 2, 11)).toBe(false);
    expect(b.ask(1, 3, 0)).toBe('ok');
    expect(b.accept(1, 3, INVITE_LASTS + 20)).toBe(false);
  });
  it('limits repeats, and a no is final', () => {
    const b = new InviteBook();
    expect(b.ask(1, 1, 0)).toBe('no');
    expect(b.ask(1, 2, 0)).toBe('ok');
    expect(b.ask(1, 2, 5)).toBe('soon');
    expect(b.ask(1, 2, INVITE_EVERY + 1)).toBe('ok');
    b.refuse(1, 2);
    expect(b.accept(1, 2, INVITE_EVERY + 2)).toBe(false);
    expect(b.ask(1, 2, 9999)).toBe('no');
    expect(b.ask(2, 1, 9999)).toBe('ok');
  });
});

describe('custom matches', () => {
  it('keeps only options it knows', () => {
    expect(cleanCustom(undefined)).toEqual(DEFAULT_CUSTOM);
    expect(cleanCustom({ mode: 'nope', ai: 'none', time: 'night' })).toEqual({ ...DEFAULT_CUSTOM, ai: 'none', time: 'night' });
    expect(customHour('any')).toBeUndefined();
    expect(customHour('night')).toBeGreaterThan(19);
  });
  it('makes codes that read back however they are typed', () => {
    let n = 0;
    const code = newCode((m) => (n++ * 7) % m + 1);
    expect(code).toHaveLength(CODE_LENGTH);
    expect(cleanCode(code)).toBe(code);
    expect(cleanCode(` ${code.slice(0, 3).toLowerCase()}-${code.slice(3)} `)).toBe(code);
    expect(cleanCode('SHORT')).toBeUndefined();
    expect(cleanCode('AEIOU0')).toBeUndefined();
    expect(cleanCode(12)).toBeUndefined();
  });
});

describe('the lobby barn', () => {
  it('follows the year, and is golden most of the day', () => {
    expect([1, 4, 7, 10, 12].map(stageSeason)).toEqual(['winter', 'spring', 'summer', 'autumn', 'winter']);
    let golden = 0;
    for (let h = 0; h < 24; h++) if (stageTime(h) === 'golden') golden++;
    expect(golden).toBe(12);
    expect(stageTime(23)).toBe('night');
    expect(stageTime(6)).toBe('morning');
  });
});

describe('the wheel', () => {
  it('counts clockwise from the top, with nothing in the middle', () => {
    expect(wheelSpot(0, 0, 8)).toBeUndefined();
    expect(wheelSpot(0, -1, 8)).toBe(0);
    expect(wheelSpot(1, 0, 8)).toBe(2);
    expect(wheelSpot(0, 1, 8)).toBe(4);
    expect(wheelSpot(-1, 0, 8)).toBe(6);
    expect(wheelSpot(-0.2, -1, 8)).toBe(0);
    expect(wheelSpot(0.5, 0.5, 0)).toBeUndefined();
  });
  it('has room for every phrase and up to eight emotes, the favourite first', () => {
    expect(PHRASES.length).toBeLessThanOrEqual(WHEEL_MAX);
    const owned = Array.from({ length: 12 }, (_, i) => `e${i}`);
    const w = wheelEmotes(owned, 'e3');
    expect(w).toHaveLength(8);
    expect(w[0]).toBe('e3');
    expect(w[1]).toBe('e11');
    expect(new Set(w).size).toBe(8);
    expect(wheelEmotes([], 'em_wave')).toEqual(['em_wave']);
  });
  it('knows its pings', () => {
    expect(isPingKind('egg')).toBe(true);
    expect(isPingKind('dance')).toBe(false);
    expect(isPingKind(1)).toBe(false);
  });
});
