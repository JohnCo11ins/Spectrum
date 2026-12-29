import { describe, expect, it } from 'vitest';
import { topLayer } from '../src/shared/padstack';
import { MENU_ROOM, fitScale } from '../src/shared/uifit';

describe('which menu has the controller', () => {
  it('is the highest one open, and the newest of two level ones', () => {
    expect(topLayer([])).toBe(-1);
    expect(topLayer([{ order: 16, open: false }])).toBe(-1);
    // A sack opened over the Locker over the lobby.
    expect(topLayer([{ order: 18, open: true }, { order: 16, open: true }, { order: 45, open: true }])).toBe(2);
    expect(topLayer([{ order: 18, open: true }, { order: 45, open: false }])).toBe(0);
    expect(topLayer([{ order: 22, open: true }, { order: 22, open: true }])).toBe(1);
  });
});

describe('the size menus are drawn', () => {
  const room = (x: number, y: number, touch: boolean) => {
    const k = fitScale(x, y, touch);
    return [x / k, y / k];
  };
  it('leaves room for the biggest menu on every tablet and phone', () => {
    // iPads (4:3 and near it), an Android tablet, small and large phones.
    for (const [x, y] of [[1024, 768], [1080, 810], [1180, 820], [1366, 1024], [1280, 800], [667, 375], [844, 390], [932, 430]]) {
      const [w, h] = room(x, y, true);
      expect(w).toBeGreaterThanOrEqual(MENU_ROOM.x - 0.01);
      expect(h).toBeGreaterThanOrEqual(MENU_ROOM.y - 0.01);
    }
  });
  it('still draws bigger on a touch screen, and leaves computers and wide phones alone', () => {
    for (const [x, y] of [[1024, 768], [844, 390]]) expect(fitScale(x, y, true)).toBeGreaterThan(fitScale(x, y, false));
    expect(fitScale(1280, 720, false)).toBe(1);
    expect(fitScale(1920, 1080, false)).toBe(1.5);
    expect(fitScale(844, 390, true)).toBeCloseTo(390 / 640, 5);
  });
});
