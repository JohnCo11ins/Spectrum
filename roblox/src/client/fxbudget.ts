import { UserInputService } from '@rbxts/services';

/**
 * How much effects detail this device gets (plan 4.23, ties to phase 12): 1 on a computer at a
 * good graphics level, less on phones and at low graphics settings. Effects multiply their
 * particle counts and emission rates by it, and skip the optional extras below 0.6.
 */
let cached = 1;
/** The player's own choices (settings): a fixed graphics level (0 = follow Roblox), and fewer effects. */
const override = { level: 0, reduced: false, soft: false };

/** How bright sudden flashes are: 1, or a good deal less with "Reduce flashes" on (AAA audit 10.21). */
export function flashScale(): number {
  return override.soft ? 0.25 : 1;
}

export function setEffectsChoice(level: number, reduced: boolean, soft = false): void {
  override.soft = soft;
  override.level = level;
  override.reduced = reduced;
  checked = 0;
}
let checked = 0;
let qualityCached = 10;
/** With no level picked by hand, the most this device has shown it can run (autoquality.ts). */
let autoCap = 10;
let automatic = true;

export function isPhone(): boolean {
  return UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled;
}

export function setAutoCap(level: number): void {
  autoCap = level;
  checked = 0;
}

/** Is the level ours to move: nothing picked in the game's settings or on Roblox's own slider? */
export function autoGraphics(): boolean {
  fxScale();
  return automatic;
}

export function fxScale(): number {
  const now = os.clock();
  if (now - checked < 5) return cached;
  checked = now;
  let level = 10;
  const [ok, q] = pcall(() => UserSettings().GetService('UserGameSettings').SavedQualityLevel.Value);
  if (ok && typeIs(q, 'number') && q > 0) level = q; // 0 is "automatic"
  automatic = override.level === 0 && !(ok && typeIs(q, 'number') && q > 0);
  if (override.level > 0) level = override.level;
  else if (automatic) level = autoCap;
  const phone = isPhone();
  cached = math.clamp(level / 8, 0.35, 1) * (phone ? 0.5 : 1) * (override.reduced ? 0.5 : 1);
  qualityCached = phone && override.level === 0 ? math.min(level, 4) : level;
  return cached;
}

/**
 * The player's graphics level, 1 (lowest) to 10, capped at 4 on phones. Lighting uses it to
 * drop shadows, clouds and glows on weaker devices (plan 7.20).
 */
export function qualityLevel(): number {
  fxScale();
  return qualityCached;
}

/** Whole-number count scaled to the budget, at least `min`. */
export function budget(n: number, min = 1): number {
  return math.max(min, math.floor(n * fxScale() + 0.5));
}
