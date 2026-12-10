import { UserInputService } from '@rbxts/services';

/**
 * How much effects detail this device gets (plan 4.23, ties to phase 12): 1 on a computer at a
 * good graphics level, less on phones and at low graphics settings. Effects multiply their
 * particle counts and emission rates by it, and skip the optional extras below 0.6.
 */
let cached = 1;
let checked = 0;

export function fxScale(): number {
  const now = os.clock();
  if (now - checked < 5) return cached;
  checked = now;
  let level = 10;
  const [ok, q] = pcall(() => UserSettings().GetService('UserGameSettings').SavedQualityLevel.Value);
  if (ok && typeIs(q, 'number') && q > 0) level = q; // 0 is "automatic"
  const phone = UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled;
  cached = math.clamp(level / 8, 0.35, 1) * (phone ? 0.5 : 1);
  return cached;
}

/** Whole-number count scaled to the budget, at least `min`. */
export function budget(n: number, min = 1): number {
  return math.max(min, math.floor(n * fxScale() + 0.5));
}
