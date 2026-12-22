import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANIMAL_IDS } from '../src/shared/animals';
import { CALLS, CALL_ORDER, HERO_LINES, PING_SAID, VOICES, bannerCall, clucked, cry, leadCall, lineCount, nearCall, streakCall } from '../src/shared/lines';
import { ABILITY_SOUND, Allowance, JETS, STEPS, dulled, givesWay, goesBack, passesBy, sideBetween, toNextBar } from '../src/shared/mix';
import { cleanSettings } from '../src/shared/settings';
import { PHRASES } from '../src/shared/social';

/** Just enough of a Vector3. */
class V {
  constructor(readonly X: number, readonly Y: number, readonly Z: number) {}
  get Magnitude(): number { return Math.hypot(this.X, this.Y, this.Z); }
  sub(o: V): V { return new V(this.X - o.X, this.Y - o.Y, this.Z - o.Z); }
  add(o: V): V { return new V(this.X + o.X, this.Y + o.Y, this.Z + o.Z); }
  mul(k: number): V { return new V(this.X * k, this.Y * k, this.Z * k); }
  Dot(o: V): number { return this.X * o.X + this.Y * o.Y + this.Z * o.Z; }
}
const v = (x: number, y: number, z: number) => new V(x, y, z) as unknown as Vector3;

describe('whose sound it is', () => {
  it('knows friend from foe, and has no friends in solo modes', () => {
    expect(sideBetween(true, 0, 0)).toBe('own');
    expect(sideBetween(false, 1, 1)).toBe('mate');
    expect(sideBetween(false, 1, 0)).toBe('foe');
    expect(sideBetween(false, -1, -1)).toBe('foe');
  });

  it('makes enemies louder and heard further than friends', () => {
    for (const t of [STEPS, JETS, ABILITY_SOUND]) {
      expect(t.foe.vol).toBeGreaterThan(t.mate.vol * 1.9);
      expect(t.foe.range).toBeGreaterThan(t.mate.range);
      expect(Math.abs(t.foe.pitch - t.mate.pitch)).toBeGreaterThan(0.15);
    }
    expect(STEPS.foe.range).toBe(80);
  });
});

describe('the mix', () => {
  it('dulls with distance and dulls more behind a wall', () => {
    for (const g of Object.values(dulled(0, 0))) expect(g).toBeCloseTo(0);
    expect(dulled(0.9, 0).high).toBeLessThan(dulled(0.5, 0).high);
    expect(dulled(0.2, 1).high).toBeLessThan(dulled(0.9, 0).high);
    for (const far of [0, 0.5, 1]) for (const wall of [0, 1]) for (const bright of [-4, 0, 7]) {
      const b = dulled(far, wall, bright);
      for (const g of [b.low, b.mid, b.high]) { expect(g).toBeLessThanOrEqual(10); expect(g).toBeGreaterThanOrEqual(-80); }
    }
  });

  it('keeps the nearest footsteps when voices run out', () => {
    expect(givesWay([10, 60, 30], 20)).toBe(1);
    expect(givesWay([10, 20], 50)).toBeUndefined();
  });

  it('hears a shot that goes past, not one that stops short or is fired away', () => {
    const at = passesBy(v(0, 0, -50), v(0, 0, 50), v(5, 0, 0));
    expect(at).toMatchObject({ X: 0, Y: 0, Z: 0 });
    expect(passesBy(v(0, 0, -50), v(0, 0, -20), v(5, 0, 0))).toBeUndefined();
    expect(passesBy(v(0, 0, 5), v(0, 0, 50), v(5, 0, 0))).toBeUndefined();
    expect(passesBy(v(0, 0, -50), v(0, 0, 50), v(30, 0, 0))).toBeUndefined();
  });

  it('finds the next bar', () => {
    expect(toNextBar({ bpm: 120, first: 0.5 }, 0.5)).toBe(0);
    expect(toNextBar({ bpm: 120, first: 0.5 }, 1)).toBeCloseTo(1.5);
    expect(toNextBar({ bpm: 120, first: 0.5 }, 0.25)).toBeCloseTo(0.25);
  });

  it('never asks for more speech than a player is allowed', () => {
    const a = new Allowance(6, 5);
    let got = 0;
    for (let s = 0; s < 600; s++) if (a.take(s)) got++;
    expect(got).toBeLessThanOrEqual(6 + 50);
    const b = new Allowance(6, 5);
    let quiet = 0;
    while (b.take(0, 2)) quiet++;
    expect(quiet).toBe(4);
    expect(b.take(0)).toBe(true);
  });

  it('knows a button that goes back', () => {
    for (const t of ['BACK', 'Back to lobby', 'CANCEL', 'No thanks']) expect(goesBack(t)).toBe(true);
    for (const t of ['PLAY', 'BACKPACKS', 'NOTES', '']) expect(goesBack(t)).toBe(false);
  });
});

describe('the announcer', () => {
  const ids = Object.keys(CALLS) as (keyof typeof CALLS)[];
  it('has about forty short lines, all loaded in the end', () => {
    const all = ids.flatMap((id) => [...CALLS[id].lines]);
    expect(all.length).toBeGreaterThanOrEqual(40);
    expect(new Set(all).size).toBe(all.length);
    for (const l of all) expect(l.length).toBeLessThanOrEqual(45);
    expect([...CALL_ORDER].sort()).toEqual([...ids].sort());
  });

  it('calls the lead from your side', () => {
    expect(leadCall([3, 3], [4, 3], 0)).toBe('ahead');
    expect(leadCall([3, 3], [4, 3], 1)).toBe('behind');
    expect(leadCall([4, 3], [4, 4], 1)).toBe('level');
    expect(leadCall([4, 3], [5, 3], 0)).toBeUndefined();
    expect(leadCall([4, 3], [0, 0], 0)).toBeUndefined();
    expect(leadCall([3, 3], [4, 3], -1)).toBeUndefined();
  });

  it('warns once when someone is nearly there', () => {
    expect(nearCall([44, 10], [45, 10], 50, 0)).toBe('nearOurs');
    expect(nearCall([44, 10], [45, 10], 50, 1)).toBe('nearTheirs');
    expect(nearCall([45, 10], [46, 10], 50, 0)).toBeUndefined();
    expect(nearCall([2, 0], [3, 0], 3, 0)).toBeUndefined();
  });

  it('reads the banners from your side', () => {
    expect(bannerCall('egg', 'RED BARN EGG TAKEN!', 0, 0)).toBe('ourEgg');
    expect(bannerCall('egg', 'RED BARN EGG TAKEN!', 0, 1)).toBe('theirEgg');
    expect(bannerCall('gold', 'JOHN SCORES!', 1, 1)).toBe('weScore');
    expect(bannerCall('gold', 'SUDDEN DEATH!', -1, 1)).toBe('suddenDeath');
    expect(bannerCall('gold', 'RED BARN HITS 25!', 0, 1)).toBeUndefined();
    expect([1, 2, 3, 4, 9].map(streakCall)).toEqual([undefined, 'streak2', 'streak3', 'streak4', 'streak5']);
  });
});

describe('the heroes', () => {
  it('have 25 things to say each, or more', () => {
    for (const id of ANIMAL_IDS) expect(lineCount(id), id).toBeGreaterThanOrEqual(25);
  });

  it('never groan: efforts are words', () => {
    for (const who of ['Violet', 'Flint', 'Celeste'] as const)
      for (const m of ['hurt', 'down'] as const) for (const t of HERO_LINES[who][m]) expect(t).not.toMatch(/\b(oof|ugh|ow|ouch|argh|aah)\b/i);
    expect(new Set(Object.values(VOICES).map((x) => x.id)).size).toBe(3);
  });

  it('cluck each phrase its own way, in one breath', () => {
    const said = [...PHRASES, ...Object.values(PING_SAID)];
    for (const id of ['Chicken', 'Pig', 'Cow'] as const)
      for (const p of said) {
        const tune = clucked(id, p);
        expect(tune.length).toBeGreaterThan(0);
        expect(tune.reduce((s, n) => s + n.wait, 0)).toBeLessThan(1.6);
        for (const n of tune) expect(n.pitch).toBeGreaterThan(0.7);
      }
    const tunes = new Set(said.map((p) => JSON.stringify(clucked('Chicken', p))));
    expect(tunes.size).toBeGreaterThanOrEqual(said.length - 3);
    expect(cry('Cow', 'win', 1)).toHaveLength(2);
  });
});

describe('the sound settings', () => {
  it('start sensible and stay so', () => {
    expect(cleanSettings(undefined)).toMatchObject({ masterVolume: 1, mute: false, quietAway: true, soundMix: 'full', lowHealthSound: true, announcerVolume: 0.8, voiceVolume: 0.8 });
    expect(cleanSettings({ masterVolume: 3, mute: 'yes', soundMix: 'loud', announcerVolume: 0.26 })).toMatchObject({ masterVolume: 1, mute: false, soundMix: 'full', announcerVolume: 0.3 });
    expect(cleanSettings({ soundMix: 'night', quietAway: false })).toMatchObject({ soundMix: 'night', quietAway: false });
  });
});

describe('the catalogue', () => {
  const src = readFileSync(new URL('../src/client/sound.ts', import.meta.url), 'utf8');
  const cues = [...src.slice(src.indexOf('export const CUES'), src.indexOf('export type CueName')).matchAll(/^ {2}(\w+): \{ (ids: .*) \},$/gm)].map((m) => ({ name: m[1], body: m[2] }));
  const table = (name: string) => {
    const from = src.indexOf(`const ${name}: Record<number, number>`);
    return new Map([...src.slice(from, src.indexOf('};', from)).matchAll(/(\d{8,}): ([\d.]+)/g)].map((m) => [m[1], Number(m[2])]));
  };
  const gain = table('GAIN');
  const names = new Set(cues.map((c) => c.name));

  it('names only cues that exist, in layers and where they are sounded', () => {
    expect(names.size).toBe(cues.length);
    expect(names.size).toBeGreaterThan(200);
    for (const c of cues) {
      for (const m of c.body.matchAll(/with: \[([^\]]*)\]/g)) for (const o of m[1].matchAll(/'(\w+)'/g)) expect(names, `${c.name} with ${o[1]}`).toContain(o[1]);
      const far = /far: '(\w+)'/.exec(c.body);
      if (far) expect(names).toContain(far[1]);
    }
    const captions = src.slice(src.indexOf('export const CAPTIONS'), src.indexOf('};', src.indexOf('export const CAPTIONS')));
    for (const m of captions.matchAll(/^ {2}(\w+): '/gm)) expect(names).toContain(m[1]);
  });

  it('keeps every sound within what Roblox will play', () => {
    for (const c of cues) {
      const vol = Number(/vol: ([\d.]+)/.exec(c.body)?.[1]);
      for (const id of /ids: \[([^\]]*)\]/.exec(c.body)![1].match(/\d{8,}/g) ?? []) expect(vol * (gain.get(id) ?? 1), `${c.name} ${id}`).toBeLessThanOrEqual(10);
      const loop = /loop: \[([\d.]+), ([\d.]+)\]/.exec(c.body);
      if (loop) expect(Number(loop[2])).toBeGreaterThan(Number(loop[1]));
    }
  });

  it('gives each warning a recording of its own', () => {
    const of = (n: string) => /ids: \[([^\]]*)\]/.exec(cues.find((c) => c.name === n)!.body)![1].match(/\d{8,}/g)!;
    const warnings = ['lockOn', 'chaseBeep', 'seekerWarn', 'lowAmmo', 'fuelLow', 'countTick', 'heart', 'foeAbility', 'finalCircle', 'hillMoves', 'pingDanger', 'pingGo', 'pingItem', 'koConfirm', 'hitShield', 'noteBad', 'noteGood'];
    for (const w of warnings) for (const id of of(w)) expect(cues.filter((c) => c.body.includes(id)).map((c) => c.name), w).toEqual([w]);
  });
});
