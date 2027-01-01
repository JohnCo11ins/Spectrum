import { describe, expect, it } from 'vitest';
import { HOLD_SECONDS, ROOM_SIZE, canStartHere, cleanRoom, goodRooms, hold, rankOf, recount, seatsFree, type Room } from '../src/shared/cityrooms';
import { CITY_OPEN, mayChoose } from '../src/shared/citygate';
import { MODES } from '../src/shared/modes';
import { PICKABLE, PLAYLISTS, holds, playlistFacts } from '../src/shared/playlists';
import { CHALLENGES, WEEKLY } from '../src/shared/cosmetics';
import { NEWS } from '../src/shared/live';
import { cleanCustom, customMood } from '../src/shared/custom';
import { Match } from '../src/shared/match';
import { rankResults } from '../src/shared/results';
import { pickAwards, starOf } from '../src/shared/awards';

const room = (n: number, over: Partial<Room> = {}): Room => ({ n, holds: [], v: 1, access: 'x', job: `job${n}`, ...over });

describe('servers of ten for Bad Egg', () => {
  it('holds exactly two full teams', () => {
    expect(ROOM_SIZE).toBe(MODES.bad_egg.maxPlayers);
  });

  it('never gives out more places than there are, however many ask at once', () => {
    let r: Room | undefined = room(3);
    let seated = 3;
    for (const party of [3, 2, 4, 1, 1, 1]) {
      const next = hold(r!, party, 100);
      if (next) {
        r = next;
        seated += party;
      }
    }
    expect(seated).toBe(10);
    expect(seatsFree(r!, 100)).toBe(0);
    expect(hold(r!, 1, 100)).toBeUndefined();
    // Anyone who never turns up gives their place back.
    expect(seatsFree(r!, 100 + HOLD_SECONDS)).toBe(7);
  });

  it('counts somebody once as they arrive, and keeps places for friends still coming', () => {
    const waiting = hold(room(2), 3, 100)!;
    const own = { n: 4, v: 1, access: 'x', job: 'j' };
    const after = recount(waiting, own, 2, 105);
    expect(seatsFree(after, 105)).toBe(5);
    expect(seatsFree(recount(after, { ...own, n: 5 }, 1, 108), 108)).toBe(5);
    expect(seatsFree(recount(undefined, own, 0, 105), 105)).toBe(6);
  });

  it('sends people where most people are, if the whole party fits, on the same version, and not to where they are', () => {
    const list: [string, Room][] = [['a', room(2)], ['full', room(10)], ['b', room(8)], ['old', room(7, { v: 0 })], ['c', room(5)], ['own', room(9, { job: 'me' })]];
    expect(goodRooms(list, 1, 1, 0, 'me')).toEqual(['b', 'c', 'a']);
    expect(goodRooms(list, 3, 1, 0, 'me')).toEqual(['c', 'a']);
    expect(goodRooms([], 1, 1, 0)).toEqual([]);
    expect(rankOf(room(10), 0)).toBeLessThan(rankOf(room(0), 0));
  });

  it('starts without a journey only when nobody is playing, it was voted for and everyone fits', () => {
    expect(canStartHere({ people: 1, busy: false, wins: true })).toBe(true);
    expect(canStartHere({ people: 10, busy: false, wins: true })).toBe(true);
    expect(canStartHere({ people: 11, busy: false, wins: true })).toBe(false);
    expect(canStartHere({ people: 3, busy: true, wins: true })).toBe(false);
    expect(canStartHere({ people: 3, busy: false, wins: false })).toBe(false);
  });

  it('survives rubbish on the list', () => {
    expect(cleanRoom(undefined)).toBeUndefined();
    expect(cleanRoom({ n: 'x' })).toBeUndefined();
  });
});

describe('who can see Bad Egg', () => {
  it('is in the lobby and the challenges only once it is open, and never in the news before that', () => {
    const words = [...CHALLENGES, ...WEEKLY].map((c) => `${c.text} ${c.where ?? ''}`).join(' ');
    expect(PICKABLE.some((p) => p.id === 'city')).toBe(CITY_OPEN);
    expect(/stink egg|Bad Egg/.test(words)).toBe(CITY_OPEN);
    if (!CITY_OPEN) expect(NEWS[0].lines.join(' ')).not.toMatch(/stink egg|Bad Egg/);
  });

  it('closed: only a tester may make a custom match of it, and every other mode is as it was', () => {
    expect(mayChoose('bad_egg', false, false)).toBe(false);
    expect(mayChoose('bad_egg', true, false)).toBe(true);
    expect(mayChoose('bad_egg', false, true)).toBe(true);
    expect(mayChoose('team_4v4', false, false)).toBe(true);
    expect(cleanCustom({ mode: 'bad_egg' }).mode).toBe('bad_egg');
    expect(customMood('night')).toBe('evening');
    expect(customMood('any')).toBeUndefined();
  });

  it('never comes up in turn with the farm modes', () => {
    for (const p of PLAYLISTS) if (p.id !== 'city') expect(p.modes).not.toContain('bad_egg');
  });

  it('does not count votes for a mode too small for everyone here', () => {
    expect(holds('city', 10)).toBe(true);
    expect(holds('city', 11)).toBe(false);
    expect(holds('teams', 30)).toBe(true);
  });

  it('says how big and how long on its card', () => {
    expect(playlistFacts(PLAYLISTS.find((p) => p.id === 'city')!)).toEqual({ size: '5 V 5', time: 'ABOUT 8 MIN' });
  });
});

describe('Bad Egg results', () => {
  it('ranks an egg play as two knockouts, and gives the star to knockouts', () => {
    const row = (id: number, knockouts: number, plays: number) => ({ id, team: 0, alive: true, out: 0, knockouts, deaths: 0, splats: 0, hill: 0, captures: 0, plays });
    expect(rankResults('bomb', [row(1, 4, 0), row(2, 1, 2), row(3, 5, 0), row(4, 2, 1)], 0)).toEqual([2, 3, 4, 1]);
    expect(starOf('bomb')).toBe('Knockouts');
    expect(pickAwards([{ id: 1, stats: { Knockouts: 3 } }, { id: 2, stats: { EggPlays: 3 } }], 'bomb').map((a) => a.def.id)).toContain('EggPlays');
  });

  it('leaves the round to the team: no points to a person for it', () => {
    const m = new Match({ ...MODES.bad_egg, minPlayers: 1 });
    m.join(1, 0);
    m.join(2, 1);
    for (let i = 0; i < 400 && m.phase !== 'live'; i++) m.tick(0.1);
    expect(m.phase).toBe('live');
    m.addTeamScore(0, 1, 1);
    expect(m.teamScores[0]).toBe(1);
    expect(m.player(1)!.score).toBe(0);
  });
});
