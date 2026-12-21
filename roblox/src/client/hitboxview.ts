import { RunService, UserInputService, Workspace } from '@rbxts/services';
import { ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { headBox } from 'shared/hits';
import { bodies } from 'shared/roster';

/**
 * Studio only (combat audit 12.01): F8 draws every fighter's hit box (green) and head box (red)
 * live, the very boxes the server tests shots against, to check they fit the models.
 */
const NECK_ATTR = 'Neck'; // server/game/characters.ts

function box(color: Color3): BoxHandleAdornment {
  const b = new Instance('BoxHandleAdornment');
  b.Color3 = color;
  b.Transparency = 0.6;
  b.AlwaysOnTop = true;
  b.ZIndex = 5;
  return b;
}

export function startHitboxView(): void {
  if (!RunService.IsStudio()) return;
  let on = false;
  const folder = new Instance('Folder');
  folder.Name = 'HitboxView';
  const drawn = new Map<BasePart, { body: BoxHandleAdornment; head: BoxHandleAdornment }>();
  UserInputService.InputBegan.Connect((input, processed) => {
    if (processed || input.KeyCode !== Enum.KeyCode.F8) return;
    on = !on;
    folder.Parent = on ? Workspace.CurrentCamera : undefined;
    if (!on) {
      for (const [, d] of drawn) {
        d.body.Destroy();
        d.head.Destroy();
      }
      drawn.clear();
    }
  });
  RunService.RenderStepped.Connect(() => {
    if (!on) return;
    const seen = new Set<BasePart>();
    for (const model of bodies()) {
      const hb = model.FindFirstChild('Hitbox');
      if (!hb || !hb.IsA('BasePart')) continue;
      seen.add(hb);
      let d = drawn.get(hb);
      if (!d) {
        d = { body: box(Color3.fromRGB(80, 255, 120)), head: box(Color3.fromRGB(255, 70, 60)) };
        d.body.Adornee = hb;
        d.head.Adornee = hb;
        d.body.Parent = folder;
        d.head.Parent = folder;
        drawn.set(hb, d);
      }
      d.body.Size = hb.Size;
      const neck = hb.GetAttribute(NECK_ATTR);
      const a = model.GetAttribute('Animal');
      const animal = ANIMAL_IDS.find((id) => id === a) as AnimalId | undefined;
      d.head.Visible = typeIs(neck, 'Vector3') && animal !== undefined;
      if (typeIs(neck, 'Vector3') && animal !== undefined) {
        const h = headBox(animal, neck, hb.Size);
        d.head.Size = new Vector3(h.half[0] * 2, h.half[1] * 2, h.half[2] * 2);
        d.head.CFrame = new CFrame(h.at[0], h.at[1], h.at[2]);
      }
    }
    for (const [hb, d] of drawn) {
      if (seen.has(hb)) continue;
      d.body.Destroy();
      d.head.Destroy();
      drawn.delete(hb);
    }
  });
}
