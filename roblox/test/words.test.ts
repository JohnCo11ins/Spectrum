import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { tipsFor, TIPS } from '../src/first/tips';
import { ANIMALS, ANIMAL_IDS } from '../src/shared/animals';
import { HEROES_FOOT, HEROES_TOP, heroRows } from '../src/shared/layout';
import { sideName, sideWords } from '../src/shared/sides';
import { cleanSettings, DEFAULT_KEYS, gyroFlips } from '../src/shared/settings';

const SRC = join(__dirname, '../src');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith('.ts') ? [join(dir, f)] : []));

/** Every piece of text in the code, comments left out. */
function texts(file: string): string[] {
  const out: string[] = [];
  const walk = (n: ts.Node): void => {
    if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) out.push(n.text);
    ts.forEachChild(n, walk);
  };
  walk(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true));
  return out;
}

describe('words on screen', () => {
  it('never shows our own work notes', () => {
    const bad = files(SRC).flatMap((f) => texts(f).filter((t) => /\b(audit|playtest #|launch phase)\b/i.test(t)).map((t) => `${f}: ${t}`));
    expect(bad).toEqual([]);
  });

  it('promises no coins, since there are none', () => {
    const bad = files(join(SRC, 'client/ui')).flatMap((f) => texts(f).filter((t) => /\bcoins\b/i.test(t)));
    expect(bad).toEqual([]);
  });
});

describe('tips', () => {
  const label = (a: string) => `<${a}>`;

  it('has one for each hero', () => {
    const all = tipsFor('keys', label).join('\n');
    for (const id of ANIMAL_IDS) expect(all).toContain(ANIMALS[id].displayName);
  });

  it('tells the truth about the heroes', () => {
    const by = (f: (id: (typeof ANIMAL_IDS)[number]) => number) => [...ANIMAL_IDS].sort((a, b) => f(b) - f(a));
    expect(by((id) => ANIMALS[id].walkSpeed).slice(0, 2)).toEqual(['Chicken', 'Violet']);
    expect(by((id) => ANIMALS[id].jetCruise).slice(0, 2)).toEqual(['Chicken', 'Violet']);
    expect(by((id) => -ANIMALS[id].slideFriction).slice(0, 2)).toEqual(['Pig', 'Flint']);
    expect(by((id) => ANIMALS[id].health)[0]).toBe('Cow');
    expect(by((id) => ANIMALS[id].mass).slice(0, 2)).toEqual(['Cow', 'Flint']);
  });

  it('names no keys to someone on a phone', () => {
    for (const t of tipsFor('touch', label)) expect(t).not.toMatch(/<|\b(Tab|Press|Alt)\b/);
  });

  it('leaves out tips that need a key while the keys are unknown', () => {
    for (const kind of ['keys', 'pad', 'touch'] as const) {
      const tips = tipsFor(kind);
      expect(tips.length).toBeGreaterThan(5);
      for (const t of tips) expect(t).not.toMatch(/[{}]/);
    }
  });

  it('only asks for actions that exist', () => {
    for (const t of TIPS)
      for (const words of [t.all, t.keys, t.pad, t.touch])
        for (const m of (words ?? '').matchAll(/\{(\w+)\}/g)) expect(DEFAULT_KEYS).toHaveProperty(m[1]);
  });
});

describe('hero picker column', () => {
  it('stays clear of the title and the loadout strip', () => {
    for (const n of [3, 5, 6, 8]) {
      const [pitch, tall] = heroRows(n);
      expect(pitch * n).toBeLessThanOrEqual(720 - HEROES_TOP - HEROES_FOOT);
      expect(tall).toBeGreaterThanOrEqual(44);
    }
  });
});

describe('tilt to aim', () => {
  it('follows Invert look unless told otherwise', () => {
    expect(cleanSettings({}).gyroInvert).toBe('match');
    expect(cleanSettings({ gyroInvert: 'sideways' }).gyroInvert).toBe('match');
    expect(gyroFlips({ invertY: true, gyroInvert: 'match' })).toBe(true);
    expect(gyroFlips({ invertY: true, gyroInvert: 'off' })).toBe(false);
    expect(gyroFlips({ invertY: false, gyroInvert: 'on' })).toBe(true);
  });
});

describe('team names', () => {
  it('says your and their, never a barn colour that fights with blue for us and red for them', () => {
    expect(sideWords('Scramble grabbed the Blue Barn golden egg!', 0)).toBe('Scramble grabbed their golden egg!');
    expect(sideWords('The Red Barn golden egg is back home.', 0)).toBe('Your golden egg is back home.');
    expect(sideWords('RED BARN EGG TAKEN!', 0)).toBe('YOUR EGG TAKEN!');
    expect(sideWords('BLUE BARN HITS 50!', 0)).toBe('THEIR TEAM HITS 50!');
    expect(sideWords('Blue Barn wins 3 to 1!', 1)).toBe('Your team wins 3 to 1!');
    expect(sideName(1, 0)).toBe('Their team');
  });
  it('keeps the barn names for someone watching', () => {
    expect(sideWords('Blue Barn wins!', -1)).toBe('Blue Barn wins!');
    expect(sideName(0, -1)).toBe('Red Barn');
  });
});
