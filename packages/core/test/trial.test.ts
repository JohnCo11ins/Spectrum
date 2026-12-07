import { describe, expect, it } from 'vitest';
import {
  Maps,
  isTrialMap,
  loadDevGhosts,
  loadMap,
  packState,
  unpackState,
  verifyTrialRun,
  type Ghost,
} from '../src/index.js';

const courses = Object.values(Maps).filter(isTrialMap);

describe('time trials', () => {
  it('has two courses, each with a developer ghost per line', async () => {
    expect(courses.map((c) => c.id)).toEqual(['route_timer', 'trial_canyon']);
    for (const c of courses) {
      const ghosts = await loadDevGhosts(c.id);
      expect(ghosts.map((g) => g.label)).toEqual(c.routes!.map((r) => `Dev · ${r.name} · Medium`));
    }
  });

  // If this fails, movement, a course or the autopilot changed: run `npm run ghosts`.
  for (const c of courses)
    it(`${c.id}: the developer ghosts still replay to their recorded times`, async () => {
      const map = loadMap(c);
      for (const g of await loadDevGhosts(c.id)) {
        const v = verifyTrialRun(g, map);
        expect(v.ok, `${g.label}: ${v.reason}`).toBe(true);
        expect(v.timeSec).toBeCloseTo(g.timeSec!, 6);
      }
    });

  it('refuses tampered runs: tuned movement, a moved start, a cut-short run, another course', async () => {
    const map = loadMap(Maps.route_timer!);
    const g = (await loadDevGhosts('route_timer'))[1]!;
    const tuned: Ghost = { ...g, params: { ...g.params, maxSpeed: g.params.maxSpeed * 2 } };
    expect(verifyTrialRun(tuned, map)).toMatchObject({ ok: false, reason: 'tuned movement' });
    const s = unpackState(g.start);
    s.pz += 300;
    expect(verifyTrialRun({ ...g, start: packState(s) }, map).ok).toBe(false);
    const cut: Ghost = {
      ...g,
      inputs: g.inputs.slice(0, Math.floor(g.inputs.length / 2 / 12) * 12),
    };
    expect(verifyTrialRun(cut, map)).toMatchObject({ ok: false, reason: 'run did not finish' });
    expect(verifyTrialRun(g, loadMap(Maps.trial_canyon!))).toMatchObject({ ok: false });
    expect(verifyTrialRun({ ...g, inputs: '!!' }, map).ok).toBe(false);
  });
});
