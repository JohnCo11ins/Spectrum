import { describe, expect, it } from 'vitest';
import {
  FixedStep,
  Flags,
  allFlagDefs,
  decodeClient,
  encode,
  isUnreliable,
  netConfig,
  validateTable,
} from '../src/index.js';

describe('data tables', () => {
  it('loads DT_Net with a 60 Hz tick', () => {
    expect(netConfig().tickRate).toBe(60);
  });
  it('rejects out-of-range and unknown values', () => {
    const schema = { a: [0, 10] as [number, number] };
    expect(() => validateTable({ table: 'T', rows: { R: { a: 11 } } }, schema)).toThrow(/outside/);
    expect(() =>
      validateTable({ table: 'T', rows: { R: { a: 1, b: 2 } as { a: number } } }, schema),
    ).toThrow(/unknown column/);
  });
});

describe('feature flags', () => {
  it('default off and can be overridden', () => {
    const f = new Flags();
    for (const d of allFlagDefs()) expect(f.get(d.name)).toBe(d.default);
    const unknown = f.applyString('debug.Terrain.SlopeBands=1,nope.Thing=1');
    expect(f.get('debug.Terrain.SlopeBands')).toBe(true);
    expect(unknown).toEqual(['nope.Thing']);
  });
  it('reads URL params', () => {
    const f = new Flags();
    f.applySearchParams(new URLSearchParams('flag.debug.Net.Stats=1&other=2'));
    expect(f.get('debug.Net.Stats')).toBe(true);
  });
  it('throws on unknown flag reads (typos fail loudly)', () => {
    expect(() => new Flags().get('debug.Typo')).toThrow();
  });
});

describe('protocol', () => {
  it('round-trips a pose and tags it unreliable', () => {
    const msg = { t: 'pose', seq: 3, pos: [1, 2, 3], yaw: 0.5, pitch: -0.1 } as const;
    const back = decodeClient(encode({ ...msg, pos: [1, 2, 3] }));
    expect(back).toEqual(msg);
    expect(isUnreliable(back!)).toBe(true);
  });
  it('rejects malformed client input', () => {
    expect(decodeClient('not json')).toBeNull();
    expect(decodeClient('{"t":"pose","seq":1,"pos":[1,2],"yaw":0,"pitch":0}')).toBeNull();
    expect(decodeClient('{"t":"pose","seq":1,"pos":[1,2,"x"],"yaw":0,"pitch":0}')).toBeNull();
    expect(decodeClient('{"t":"admin"}')).toBeNull();
  });
  it('truncates long names', () => {
    const m = decodeClient(encode({ t: 'hello', protocol: 1, name: 'x'.repeat(100) }));
    expect(m && m.t === 'hello' && m.name.length).toBe(24);
  });
});

describe('FixedStep', () => {
  it('runs whole ticks regardless of frame timing', () => {
    const fs = new FixedStep(60);
    let ticks = 0;
    // ~1 second delivered in uneven frame-sized chunks
    for (const dt of [0.005, 0.1, 0.0333, 0.125, 0.125, 0.1117, 0.125, 0.125, 0.125, 0.126])
      fs.advance(dt, () => ticks++);
    expect(ticks).toBe(60);
  });
  it('drops backlog after a long stall instead of spiralling', () => {
    const fs = new FixedStep(60, 8);
    expect(fs.advance(10, () => {})).toBe(8);
    expect(fs.advance(0, () => {})).toBe(0);
  });
});

describe('ack message', () => {
  it('decodes and is unreliable', () => {
    const m = decodeClient('{"t":"ack","tick":120}');
    expect(m).toEqual({ t: 'ack', tick: 120 });
    expect(isUnreliable(m!)).toBe(true);
    expect(decodeClient('{"t":"ack","tick":"x"}')).toBeNull();
  });
});
