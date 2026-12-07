import { describe, expect, it } from 'vitest';
import { ACTIONS, DEFAULT_BINDINGS, bindingLabel, keyName, rebind } from '../src/input/bindings.js';

describe('key bindings', () => {
  it('binds every action by default, no code doing two things', () => {
    const seen = new Map<string, string>();
    for (const a of ACTIONS) {
      expect(DEFAULT_BINDINGS[a].length, a).toBeGreaterThan(0);
      for (const c of DEFAULT_BINDINGS[a]) {
        expect(seen.get(c), `${c} on ${a} and ${seen.get(c)}`).toBeUndefined();
        seen.set(c, a);
      }
    }
  });

  it('rebinding takes the key off whatever had it', () => {
    const b = structuredClone(DEFAULT_BINDINGS);
    rebind(b, 'jump', 'Space');
    expect(b.jump).toEqual(['Space', 'KeyC']);
    expect(b.ski).toEqual([]);
    expect(bindingLabel(b, 'ski')).toBe('—');
    rebind(b, 'ski', 'KeyX');
    expect(b.ski).toEqual(['KeyX']);
    expect(keyName('Mouse2')).toBe('Right mouse');
    expect(keyName('KeyW')).toBe('W');
  });
});
