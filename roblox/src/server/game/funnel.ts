import { AnalyticsService } from '@rbxts/services';

/**
 * Where new players drop off (launch phase 2, item 42): Roblox's onboarding funnel, shown in
 * the Creator Hub's analytics. Each step is logged once per player per session; Roblox counts a
 * player's first time through. Only players on their first match are logged.
 */
export const FUNNEL = {
  joined: [1, 'Joined'],
  lobby: [2, 'Reached the lobby'],
  play: [3, 'Pressed play'],
  spawned: [4, 'Spawned'],
  fired: [5, 'Fired a shot'],
  knockout: [6, 'First knockout'],
  finished: [7, 'Finished a match'],
} as const;

const logged = new Map<Player, Set<number>>();

export function funnelStep(player: Player, step: keyof typeof FUNNEL): void {
  const m = player.GetAttribute('Matches');
  if (typeIs(m, 'number') && m > 0) return;
  const [n, name] = FUNNEL[step];
  let seen = logged.get(player);
  if (!seen) {
    seen = new Set();
    logged.set(player, seen);
  }
  if (seen.has(n)) return;
  seen.add(n);
  pcall(() => AnalyticsService.LogOnboardingFunnelStepEvent(player, n, name));
}

export function forgetFunnel(player: Player): void {
  logged.delete(player);
}
