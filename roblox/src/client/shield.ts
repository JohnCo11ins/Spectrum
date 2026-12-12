import { RunService, Workspace } from '@rbxts/services';
import { SHIELD_ATTR } from 'shared/match';
import { everyone } from 'shared/roster';

/**
 * Spawn protection's glow (launch phase 5, item 60): while an animal's shield lasts (the server
 * sets the character attribute, shared/match.ts) it shines a soft gold, so nobody wastes shots on
 * it, and the glow flickers out in its last half second.
 */
const NAME = 'SpawnShield';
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
        const h = new Instance('Highlight');
        h.Name = NAME;
        h.FillColor = GOLD;
        h.OutlineColor = GOLD;
        h.DepthMode = Enum.HighlightDepthMode.Occluded;
        h.Adornee = c;
        h.Parent = c;
        lit.set(c, h);
      }
    }
    for (const [c, h] of lit) {
      const endsAt = c.GetAttribute(SHIELD_ATTR);
      const left = typeIs(endsAt, 'number') ? endsAt - now : 0;
      if (!c.Parent || left <= 0) {
        h.Destroy();
        lit.delete(c);
        continue;
      }
      const flicker = left < 0.5 && math.floor(clock * 16) % 2 === 0;
      h.FillTransparency = flicker ? 1 : 0.55 + math.sin(clock * 8) * 0.1;
      h.OutlineTransparency = flicker ? 1 : 0.2;
    }
  });
}
