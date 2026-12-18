/**
 * How the lobby's barn looks through the year and the day (AAA audit 7.18). Golden hour is the
 * look it wears nearly always; early mornings are a touch paler and nights are lit by lanterns.
 */
export type StageSeason = 'spring' | 'summer' | 'autumn' | 'winter';
export type StageTime = 'morning' | 'golden' | 'night';

/** `month` is 1 to 12. */
export function stageSeason(month: number): StageSeason {
  if (month === 12 || month <= 2) return 'winter';
  if (month <= 5) return 'spring';
  if (month <= 8) return 'summer';
  return 'autumn';
}

/** `hour` is the player's own clock, 0 to 23. */
export function stageTime(hour: number): StageTime {
  if (hour >= 5 && hour < 9) return 'morning';
  if (hour >= 21 || hour < 5) return 'night';
  return 'golden';
}
