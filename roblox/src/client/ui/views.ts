import { Players, RunService } from '@rbxts/services';
import { portraitCount } from './portrait';

/**
 * The budget for live 3D pictures (UI audit B30). Every ViewportFrame on screen is drawn by the
 * engine, and the Locker alone can hold dozens in a scrolling grid. This keeps track of them all:
 *
 *  - a 3D picture scrolled out of its list is hidden until it scrolls back, so only the rows you
 *    can see are drawn;
 *  - moving hero portraits are capped in portrait.ts;
 *  - in Studio the counts are on the player as attributes (ViewsShown, ViewsHidden,
 *    PortraitsMoving, PortraitsStill), and a warning says when more are shown than the budget.
 */
const BUDGET = 40;

const views = new Set<ViewportFrame>();
const scrollOf = new Map<ViewportFrame, ScrollingFrame | false>();

function nearestScroll(v: ViewportFrame): ScrollingFrame | false {
  let p = v.Parent;
  while (p && p.IsA('GuiObject')) {
    if (p.IsA('ScrollingFrame')) return p;
    p = p.Parent;
  }
  return false;
}

/** Every ancestor visible and its ScreenGui on (ignoring a cull of our own). */
function showing(v: ViewportFrame): boolean {
  let o: Instance | undefined = v.Parent;
  while (o) {
    if (o.IsA('GuiObject') && !o.Visible) return false;
    if (o.IsA('LayerCollector')) return o.Enabled;
    o = o.Parent;
  }
  return false;
}

export function startViews(): void {
  const gui = Players.LocalPlayer.WaitForChild('PlayerGui');
  const add = (d: Instance) => {
    if (d.IsA('ViewportFrame')) views.add(d);
  };
  for (const d of gui.GetDescendants()) add(d);
  gui.DescendantAdded.Connect(add);
  const studio = RunService.IsStudio();
  let warned = false;
  task.spawn(() => {
    for (;;) {
      task.wait(0.2);
      let shown = 0;
      let hidden = 0;
      for (const v of views) {
        if (!v.IsDescendantOf(gui)) {
          views.delete(v);
          scrollOf.delete(v);
          continue;
        }
        let sf = scrollOf.get(v);
        if (sf === undefined || (sf && !v.IsDescendantOf(sf))) {
          sf = nearestScroll(v);
          scrollOf.set(v, sf);
        }
        const culled = v.GetAttribute('Culled') === true;
        if (!culled && !v.Visible) continue; // hidden by its own screen: not ours to touch
        if (sf) {
          // Inside a list: shown only while some of it is in the list's window (with a row's grace).
          const top = sf.AbsolutePosition.Y - 80;
          const bottom = top + sf.AbsoluteSize.Y + 160;
          const left = sf.AbsolutePosition.X - 80;
          const right = left + sf.AbsoluteSize.X + 160;
          const at = v.AbsolutePosition;
          const size = v.AbsoluteSize;
          const inside = at.Y + size.Y >= top && at.Y <= bottom && at.X + size.X >= left && at.X <= right;
          if (inside === culled) {
            v.Visible = inside;
            v.SetAttribute('Culled', inside ? undefined : true);
          }
          if (!inside) {
            hidden++;
            continue;
          }
        }
        if (showing(v)) shown++;
      }
      if (studio) {
        const p = Players.LocalPlayer;
        p.SetAttribute('ViewsShown', shown);
        p.SetAttribute('ViewsHidden', hidden);
        p.SetAttribute('PortraitsMoving', portraitCount.moving);
        p.SetAttribute('PortraitsStill', portraitCount.still);
        if (shown > BUDGET && !warned) {
          warned = true;
          warn(`[views] ${shown} 3D pictures on screen, over the budget of ${BUDGET}`);
        }
        if (shown <= BUDGET) warned = false;
      }
    }
  });
}
