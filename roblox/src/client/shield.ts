import { RunService, Workspace } from '@rbxts/services';
import { SHIELD_ATTR } from 'shared/match';
import { everyone } from 'shared/roster';

/**
 * Spawn protection's glow (launch phase 5, item 60): while an animal's shield lasts (the server
 * sets the character attribute, shared/match.ts) its team outline (characters.ts) fills with a
 * soft gold, so nobody wastes shots on it, and flickers out in its last half second. The outline
 * is reused rather than adding a Highlight: Roblox draws at most 31 at once, and every animal
 * already has one.
 */
const GOLD = Color3.fromRGB(255, 226, 120);

export function startShield(): void {
  let clock = 0;
  let check = 0;
  const lit = new Map<Model, Highlight>();
  RunService.RenderStepped.Connect((dt) => {
    clock += dt;
    check += dt;
    const now = Workspace.GetServerTimeNow();
    if (check >= 0.15) {
      check = 0;
      for (const p of everyone()) {
        const c = p.Character;
        if (!c || lit.has(c)) continue;
        const endsAt = c.GetAttribute(SHIELD_ATTR);
        if (!typeIs(endsAt, 'number') || endsAt <= now) continue;
        const h = c.FindFirstChildWhichIsA('Highlight', true);
        if (!h) continue;
        h.FillColor = GOLD;
        lit.set(c, h);
      }
    }
    for (const [c, h] of lit) {
      const endsAt = c.GetAttribute(SHIELD_ATTR);
      const left = typeIs(endsAt, 'number') ? endsAt - now : 0;
      if (!c.Parent || !h.Parent || left <= 0) {
        h.FillTransparency = 1;
        lit.delete(c);
        continue;
      }
      const flicker = left < 0.5 && math.floor(clock * 16) % 2 === 0;
      // Only a hint of gold: a heavy fill turned the animal and its jetpack into a pale
      // see-through ghost (playtest #22). Your own animal has no outline (outlines.ts), so the
      // SHIELD pill by your health says it for you.
      h.FillTransparency = flicker ? 1 : 0.8 + math.sin(clock * 8) * 0.06;
    }
  });
}
