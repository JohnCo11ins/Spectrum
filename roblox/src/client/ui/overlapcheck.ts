import { Players, RunService, Workspace } from '@rbxts/services';
import { onScreen } from './style';

/**
 * A Studio-only check for words drawn on top of each other (UI audit A36). Setting the Workspace
 * attribute DevOverlap looks at every text on screen now and lists the pairs that cover each other
 * by more than a third of the smaller one, in the Output window and in the Workspace attribute
 * DevOverlapResult ("0" when clean). It runs only when asked, never in the live game.
 */
interface Box {
  label: TextLabel | TextButton | TextBox;
  min: Vector2;
  max: Vector2;
}

/** The part of the box its words actually fill, so wide empty labels don't count. */
function textBox(l: TextLabel | TextButton | TextBox): Box {
  const pos = l.AbsolutePosition;
  const size = l.AbsoluteSize;
  const bounds = l.TextBounds;
  const w = math.min(size.X, bounds.X);
  const h = math.min(size.Y, bounds.Y);
  const x = l.TextXAlignment === Enum.TextXAlignment.Left ? pos.X : l.TextXAlignment === Enum.TextXAlignment.Right ? pos.X + size.X - w : pos.X + (size.X - w) / 2;
  const y = l.TextYAlignment === Enum.TextYAlignment.Top ? pos.Y : l.TextYAlignment === Enum.TextYAlignment.Bottom ? pos.Y + size.Y - h : pos.Y + (size.Y - h) / 2;
  let min = new Vector2(x, y);
  let max = new Vector2(x + w, y + h);
  // Cut to anything above it that clips (a scrolling list), so words scrolled out of view don't count.
  let o: Instance | undefined = l.Parent;
  while (o && o.IsA('GuiObject')) {
    if (o.ClipsDescendants || o.IsA('ScrollingFrame')) {
      const p = o.AbsolutePosition;
      const sz = o.IsA('ScrollingFrame') ? o.AbsoluteWindowSize : o.AbsoluteSize;
      min = new Vector2(math.max(min.X, p.X), math.max(min.Y, p.Y));
      max = new Vector2(math.min(max.X, p.X + sz.X), math.min(max.Y, p.Y + sz.Y));
    }
    o = o.Parent;
  }
  return { label: l, min, max };
}

export function findOverlaps(): string[] {
  const gui = Players.LocalPlayer.FindFirstChild('PlayerGui');
  if (!gui) return [];
  const boxes: Box[] = [];
  for (const d of gui.GetDescendants()) {
    if (!(d.IsA('TextLabel') || d.IsA('TextButton') || d.IsA('TextBox'))) continue;
    if (d.Text === '' || d.TextTransparency >= 0.95 || !onScreen(d)) continue;
    const b = textBox(d);
    if (b.max.X - b.min.X < 2 || b.max.Y - b.min.Y < 2) continue;
    boxes.push(b);
  }
  const found: string[] = [];
  for (let i = 0; i < boxes.size(); i++)
    for (let j = i + 1; j < boxes.size(); j++) {
      const a = boxes[i];
      const b = boxes[j];
      // A label inside a button (or the like) is meant to sit on it.
      if (a.label.IsAncestorOf(b.label) || b.label.IsAncestorOf(a.label)) continue;
      const w = math.min(a.max.X, b.max.X) - math.max(a.min.X, b.min.X);
      const h = math.min(a.max.Y, b.max.Y) - math.max(a.min.Y, b.min.Y);
      if (w <= 0 || h <= 0) continue;
      const smaller = math.min((a.max.X - a.min.X) * (a.max.Y - a.min.Y), (b.max.X - b.min.X) * (b.max.Y - b.min.Y));
      if (w * h > smaller / 3) found.push(`"${a.label.Text}" (${a.label.GetFullName()}) over "${b.label.Text}" (${b.label.GetFullName()})`);
    }
  return found;
}

export function startOverlapCheck(): void {
  if (!RunService.IsStudio()) return;
  Workspace.GetAttributeChangedSignal('DevOverlap').Connect(() => {
    if (Workspace.GetAttribute('DevOverlap') === undefined) return;
    const found = findOverlaps();
    for (const f of found) warn(`[overlap] ${f}`);
    print(`[overlap] ${found.size()} overlapping text pairs`);
    Workspace.SetAttribute('DevOverlapResult', found.size() === 0 ? '0' : found.join('\n'));
  });
}
