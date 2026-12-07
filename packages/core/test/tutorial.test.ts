import { describe, expect, it } from 'vitest';
import {
  MoveMode,
  TUTORIAL_RULES,
  TUTORIAL_STEPS,
  Tutorial,
  armorMovement,
  createMoveState,
  type MoveState,
  type TutorialFrame,
} from '../src/index.js';

const base = (): MoveState => createMoveState(0, 0, 0, armorMovement('Medium'));
const frame = (s: Partial<MoveState>, over: Partial<TutorialFrame> = {}): TutorialFrame => ({
  state: { ...base(), grounded: true, ...s },
  ground: 0,
  targetHit: false,
  flagDistance: 500,
  ...over,
});

describe('tutorial', () => {
  it('walks through the six steps in order, each finished by doing it', () => {
    const t = new Tutorial();
    expect(t.step).toBe('walk');
    expect(t.update(frame({ px: 0 }))).toBeNull();
    expect(t.update(frame({ px: 8 }))).toBeNull();
    expect(t.progress).toBeCloseTo(8 / TUTORIAL_RULES.walkMetres);
    expect(t.update(frame({ px: 16 }))).toBe('walk');

    // Walking fast is not skiing.
    expect(t.update(frame({ mode: MoveMode.Walking, vx: 30 }))).toBeNull();
    expect(t.update(frame({ mode: MoveMode.Skiing, vx: 25 }))).toBe('ski');

    expect(t.update(frame({ py: 30, grounded: false }, { ground: 25 }))).toBeNull();
    expect(t.update(frame({ py: 40, grounded: false }, { ground: 25 }))).toBe('jet');

    // A flat landing bleeds speed: not yet. A downslope landing keeps it.
    expect(t.update(frame({ grounded: false, vx: 20 }))).toBeNull();
    expect(t.update(frame({ grounded: true, vx: 12 }))).toBeNull();
    expect(t.update(frame({ grounded: false, vx: 22, vy: -8 }))).toBeNull();
    expect(t.update(frame({ grounded: true, vx: 21, vy: -6 }))).toBe('downslope');

    expect(t.update(frame({}))).toBeNull();
    expect(t.update(frame({}, { targetHit: true }))).toBe('lead');

    expect(t.update(frame({}, { flagDistance: 50 }))).toBeNull();
    expect(t.update(frame({}, { flagDistance: 2 }))).toBe('flag');
    expect(t.done).toBe(true);
    expect(t.step).toBeNull();
    expect(TUTORIAL_STEPS).toHaveLength(6);
  });
});
