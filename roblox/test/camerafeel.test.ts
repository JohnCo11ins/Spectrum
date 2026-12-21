import { describe, expect, it } from 'vitest';
import { assistFor, landingDip, landingShake, speedWiden, tiltFor } from '../src/shared/camerafeel';
import { WEAPONS } from '../src/shared/weapons';

describe('camera feel', () => {
  it('widens the view only when moving fast, smoothly and within limits', () => {
    expect(speedWiden(16)).toBe(0);
    expect(speedWiden(60)).toBeGreaterThan(0);
    expect(speedWiden(60)).toBeLessThan(speedWiden(80));
    expect(speedWiden(500)).toBeCloseTo(14);
  });

  it('dips and shakes only for real falls', () => {
    expect(landingDip(20)).toBe(0);
    expect(landingShake(40)).toBe(0);
    expect(landingDip(200)).toBeCloseTo(1.6);
    expect(landingShake(200)).toBeGreaterThan(0.5);
  });

  it('tilts more into slides than turns, and never far', () => {
    expect(Math.abs(tiltFor(100, true))).toBeGreaterThan(Math.abs(tiltFor(100, false)));
    expect(Math.abs(tiltFor(1000, true))).toBeLessThan(0.1);
  });

  it('gives every weapon a sensible aim assist', () => {
    for (const def of Object.values(WEAPONS)) {
      const a = assistFor(def);
      expect(a.friction).toBeGreaterThan(0);
      expect(a.friction).toBeLessThan(0.6);
      expect(a.cone).toBeLessThan(0.2);
      expect(a.range).toBeGreaterThan(10);
    }
    expect(assistFor(WEAPONS.PeaRailgun).friction).toBeGreaterThan(assistFor(WEAPONS.PumpkinLobber).friction);
    // One-shot weapons slow the aim on a target but never pull it there (combat audit 4.10).
    expect(assistFor(WEAPONS.PeaRailgun).magnet).toBe(0);
  });
});
