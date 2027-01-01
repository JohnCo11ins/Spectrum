/**
 * What each vibration feels like (AAA audit 12.12 and 12.13): a strength from 0 to 1 over
 * milliseconds, and how much it matters against another already going. client/haptics.ts plays them.
 */
export type Buzz = 'shot' | 'land' | 'reload' | 'jet' | 'hit' | 'hurt' | 'knockout' | 'down' | 'tick' | 'work';

export const BUZZES: Record<Buzz, { rank: number; wave: readonly (readonly [number, number])[] }> = {
  shot: { rank: 1, wave: [[0, 0.22], [35, 0]] },
  jet: { rank: 1, wave: [[0, 0.1], [60, 0.28], [140, 0]] },
  // The stink egg's tick, and hands busy with it.
  tick: { rank: 1, wave: [[0, 0.25], [30, 0]] },
  work: { rank: 1, wave: [[0, 0.14], [260, 0.14], [300, 0]] },
  land: { rank: 2, wave: [[0, 0.4], [90, 0]] },
  // Two small clicks, like the bolt going home.
  reload: { rank: 2, wave: [[0, 0.3], [25, 0], [70, 0], [75, 0.35], [105, 0]] },
  hit: { rank: 3, wave: [[0, 0.35], [60, 0]] },
  hurt: { rank: 4, wave: [[0, 0.75], [80, 0.5], [160, 0]] },
  knockout: { rank: 5, wave: [[0, 0.9], [90, 0.3], [130, 0.8], [270, 0]] },
  down: { rank: 6, wave: [[0, 1], [200, 0.8], [480, 0]] },
};

/** The wave at the player's own strength, never past what a motor can do. */
export function buzzWave(id: Buzz, power: number): [number, number][] {
  return BUZZES[id].wave.map(([ms, v]): [number, number] => [ms, math.clamp(v * power, 0, 1)]);
}
