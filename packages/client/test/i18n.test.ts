import { describe, expect, it } from 'vitest';
import { STRING_TABLES, pseudo, t } from '../src/i18n/index.js';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('string tables', () => {
  const en = STRING_TABLES.en;
  for (const [name, table] of Object.entries(STRING_TABLES))
    it(`${name}: every key of en.json, the same placeholders, nothing empty`, () => {
      expect(Object.keys(table).sort()).toEqual(Object.keys(en).sort());
      for (const [k, v] of Object.entries(table)) {
        expect(v.trim(), `${name}.${k}`).not.toBe('');
        expect(placeholders(v), `${name}.${k}`).toEqual(placeholders(en[k]!));
      }
    });

  it('fills placeholders and pseudo-localises without touching them', () => {
    expect(t('tutorial.step', { n: 2, total: 6 })).toBe('Step 2 of 6');
    const p = pseudo('Round {n}: go');
    expect(p).toContain('{n}');
    expect(p.length).toBeGreaterThan('Round {n}: go'.length * 1.3);
  });
});
