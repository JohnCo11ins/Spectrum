import { CollectionService, RunService, Workspace } from '@rbxts/services';
import { perf } from './perf';

/**
 * Levels of detail for the farm's props (plan 12.03). Buildings are made of many parts, and
 * the small ones (trim, bolts, clutter, flower heads, window bars) can't be seen from across
 * the map but still cost a draw each. They are hidden on this screen beyond the device's
 * detail distance and shown again on the way back. Collisions and shots are unaffected: only
 * the drawing changes. Big buildings also stream out as simple shapes (kits.ts farLod).
 *
 * Checked a slice at a time, so a farm of thousands of parts costs a fraction of a millisecond.
 */
const SMALL = 2.2; // longest side, in studs
const SKIP_TAGS = ['Lamp', 'Window', 'Crop', 'Leaves'];

interface Piece {
  part: BasePart;
  hidden: boolean;
}

export function startLod(): void {
  const pieces: Piece[] = [];
  const known = new Set<BasePart>();
  // Contact shadows and lamp pools: drawn surfaces, switched off on low-end devices (12).
  const shades = new Set<SurfaceGui>();
  const consider = (d: Instance) => {
    if (d.IsA('SurfaceGui') && d.Parent && (d.Parent.Name === 'Contact' || d.Parent.Name === 'LightPool')) {
      shades.add(d);
      d.Enabled = perf().groundShade;
      return;
    }
    if (!d.IsA('BasePart') || known.has(d) || d.Transparency >= 1) return;
    const s = d.Size;
    if (math.max(s.X, s.Y, s.Z) > SMALL) return;
    for (const t of SKIP_TAGS) if (CollectionService.HasTag(d, t)) return;
    known.add(d);
    pieces.push({ part: d, hidden: false });
  };
  const watch = (farm: Instance) => {
    for (const d of farm.GetDescendants()) consider(d);
    farm.DescendantAdded.Connect(consider);
  };
  const hook = (c: Instance) => {
    if (c.Name === 'Farm' || c.Name === 'Scenery') watch(c);
  };
  for (const c of Workspace.GetChildren()) hook(c);
  Workspace.ChildAdded.Connect(hook);

  let shadeOn = perf().groundShade;
  task.spawn(() => {
    for (;;) {
      task.wait(2);
      const on = perf().groundShade;
      for (const g of shades) if (!g.Parent) shades.delete(g);
      if (on === shadeOn) continue;
      shadeOn = on;
      for (const g of shades) g.Enabled = on;
    }
  });

  let cursor = 0;
  RunService.Heartbeat.Connect(() => {
    const cam = Workspace.CurrentCamera;
    if (!cam || pieces.size() === 0) return;
    const eye = cam.CFrame.Position;
    const far = perf().propDetail;
    const far2 = far * far;
    // About a sixth of a second to sweep 10,000 pieces at 60 frames a second.
    const n = math.min(pieces.size(), 1000);
    for (let k = 0; k < n; k++) {
      if (cursor >= pieces.size()) cursor = 0;
      const p = pieces[cursor];
      if (!p.part.Parent) {
        // Gone with last round's farm: swap the last one in and check this slot again.
        known.delete(p.part);
        pieces[cursor] = pieces[pieces.size() - 1];
        pieces.pop();
        continue;
      }
      const off = p.part.Position.sub(eye);
      const hide = off.X * off.X + off.Y * off.Y + off.Z * off.Z > far2;
      if (hide !== p.hidden) {
        p.hidden = hide;
        p.part.LocalTransparencyModifier = hide ? 1 : 0;
      }
      cursor++;
    }
  });
}
