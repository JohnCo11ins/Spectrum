/**
 * Health recovery: after RECOVER_DELAY seconds out of combat (no damage taken and no shot fired),
 * an animal heals by itself. It eases in over RECOVER_RAMP seconds, then heals RECOVER_SHARE of
 * its full health a second, so any animal goes from nearly out to full in about 11 seconds of
 * quiet. The server heals (server/game/combat.ts); the HUD shows it (client/ui/vitals.ts).
 */
// 5 s and 10% a second until combat audit 3.26: fights reset before they were won.
export const RECOVER_DELAY = 6;
export const RECOVER_RAMP = 1.5;
export const RECOVER_SHARE = 0.08;

/** Fighter attribute: server time (Workspace.GetServerTimeNow) of the last combat. */
export const COMBAT_AT = 'CombatAt';

/** Health to add this step, `idle` seconds after the last combat. */
export function recoverAmount(maxHealth: number, idle: number, dt: number): number {
  if (idle < RECOVER_DELAY) return 0;
  const ease = math.clamp((idle - RECOVER_DELAY) / RECOVER_RAMP, 0.2, 1);
  return maxHealth * RECOVER_SHARE * ease * dt;
}
