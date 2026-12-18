import { Players, RunService, Workspace } from '@rbxts/services';
import { everyone } from 'shared/roster';
import { sideColor } from './ui/style';
import { hiddenFromMe } from './vanish';

/**
 * Team outlines (launch phase 7, items 133 to 135). Every animal's body carries a thin outline
 * in its team's colour (server/game/characters.ts), drawn over hats and patterns so a cosmetic
 * never hides which side an animal is on, and it makes enemies easy to pick out of the grass.
 *
 * Here, on each screen: the outline takes friend-or-foe colours from this player's colour-blind set, and only the
 * nearest animals keep theirs on, because Roblox draws at most 31 outlines at once and a
 * 64-animal Barnyard War would otherwise lose them at random, close ones included.
 */
const MAX_LIT = 28;

export function startOutlines(): void {
  let clock = 0;
  RunService.Heartbeat.Connect((dt) => {
    clock += dt;
    if (clock < 0.3) return;
    clock = 0;
    const cam = Workspace.CurrentCamera;
    if (!cam) return;
    const eye = cam.CFrame.Position;
    const list: { h: Highlight; d: number; team: unknown }[] = [];
    for (const p of everyone()) {
      const c = p.Character;
      const root = c?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      const h = c?.FindFirstChildWhichIsA('Highlight', true);
      if (!c || !root || !h) continue;
      // Never your own animal: an outline round your own jetpack is just noise (playtest #29).
      if (p === Players.LocalPlayer || hiddenFromMe(c)) {
        h.Enabled = false;
        continue;
      }
      list.push({ h, d: root.Position.sub(eye).Magnitude, team: p.GetAttribute('Team') });
    }
    list.sort((a, b) => a.d < b.d);
    const mine = Players.LocalPlayer.GetAttribute('Team');
    list.forEach((e, i) => {
      e.h.Enabled = i < MAX_LIT;
      // Friend or foe, as on the name tags (playtest #186).
      if (typeIs(e.team, 'number') && e.team >= 0) e.h.OutlineColor = sideColor(e.team === mine);
      // Enemies a little bolder than teammates, so they stand out first.
      e.h.OutlineTransparency = e.team !== undefined && e.team === mine ? 0.55 : 0.3;
    });
  });
}
