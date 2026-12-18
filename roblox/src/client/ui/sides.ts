import { Players, Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { everyone } from 'shared/roster';
import type { HudContext } from './context';
import { drawIcon } from './draw';
import { animalIcon, setSurround } from './icons';
import { C, corner, isPhone, make, matchColor, stroke, title } from './style';

/**
 * Who's standing on each side (AAA audit 4.4): a face for everyone either side of the score, yours
 * on the left. Someone knocked out goes dark with the seconds until they're back. Big teams and
 * phones get a count instead; Barnyard War's score already is one.
 */
const player = Players.LocalPlayer;
const FACE = 28;
const PITCH = 31;
const MOST_FACES = 8;

interface Cell {
  frame: Frame;
  shade: Frame;
  back: TextLabel;
  cross: Frame;
}

export class Sides {
  private readonly rows: Frame[] = [];
  private readonly counts: TextLabel[] = [];
  private readonly cells = new Map<string, Cell>();
  private wait = 0;

  constructor(top: Frame) {
    for (const s of [0, 1]) {
      const row = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1 - s, 0), Position: new UDim2(0.5, s === 0 ? -230 : 230, 0, 14), Size: UDim2.fromOffset(PITCH * MOST_FACES, FACE + 4), Visible: false }, top);
      make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: s === 0 ? Enum.HorizontalAlignment.Right : Enum.HorizontalAlignment.Left, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, PITCH - FACE), SortOrder: Enum.SortOrder.LayoutOrder }, row);
      this.rows.push(row);
      const count = title(top, { AnchorPoint: new Vector2(1 - s, 0), Position: new UDim2(0.5, s === 0 ? -230 : 230, 0, 18), Size: UDim2.fromOffset(62, 24), TextScaled: false, TextSize: 16, BackgroundColor3: C.pill, BackgroundTransparency: 0.15, Visible: false });
      corner(count, 10);
      this.counts.push(count);
    }
  }

  private cell(p: Player, animal: AnimalId, s: number, color: Color3): Cell {
    const frame = make('Frame', { BackgroundColor3: C.pill, BorderSizePixel: 0, Size: UDim2.fromOffset(FACE, FACE) }, this.rows[s]);
    corner(frame, 7);
    stroke(frame, p === player ? C.hay : color, 2);
    const face = animalIcon(animal, FACE - 4, frame, C.dark);
    face.Position = UDim2.fromOffset(2, 2);
    setSurround(face, C.pill);
    const shade = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.25, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: 10, Visible: false }, frame);
    corner(shade, 7);
    const back = title(shade, { Text: '', Size: UDim2.fromScale(1, 1), TextScaled: false, TextSize: 18, TextColor3: C.light, ZIndex: 11 });
    const cross = drawIcon(shade, 'cross', 18, C.bad);
    cross.ZIndex = 11;
    return { frame, shade, back, cross };
  }

  step(ctx: HudContext): void {
    this.wait -= ctx.dt;
    if (this.wait > 0) return;
    this.wait = 0.2;
    const on = ctx.mode !== undefined && ctx.mode.teams === 2 && (ctx.phase === 'live' || ctx.phase === 'countdown');
    const faces = on && ctx.mode!.teamSize <= MOST_FACES && !isPhone();
    const counted = on && !faces && ctx.mode!.objective !== 'survival';
    const keep = new Set<string>();
    const first = ctx.myTeam === 1 ? 1 : 0;
    for (const s of [0, 1]) {
      this.rows[s].Visible = faces;
      this.counts[s].Visible = counted;
      if (!on) continue;
      const team = s === 0 ? first : 1 - first;
      const color = matchColor(team, ctx.myTeam);
      const people = everyone().filter((p) => p.GetAttribute('Team') === team && p.GetAttribute('Spectating') !== true);
      // Nearest the score: you, then real players; the order holds still otherwise.
      const rank = (p: Player) => (p === player ? 0 : p.GetAttribute('AI') === true ? 2 : 1);
      people.sort((a, b) => (rank(a) !== rank(b) ? rank(a) < rank(b) : a.UserId < b.UserId));
      let up = 0;
      people.forEach((p, i) => {
        const at = p.GetAttribute('RespawnAt');
        const left = typeIs(at, 'number') ? math.ceil(at - Workspace.GetServerTimeNow()) : 0;
        // A body far off may not have reached this screen: only someone seen down, or with a return time, is out.
        const hum = p.Character?.FindFirstChildOfClass('Humanoid');
        const out = ctx.phase === 'live' && (left > 0 || (hum !== undefined && hum.Health <= 0));
        if (!out) up++;
        if (!faces || i >= MOST_FACES) return;
        const a = p.GetAttribute('Animal');
        const animal: AnimalId = a === 'Pig' || a === 'Cow' || a === 'Violet' || a === 'Flint' ? a : 'Chicken';
        const key = `${p.UserId}:${animal}:${s}:${tostring(color)}`;
        keep.add(key);
        let c = this.cells.get(key);
        if (!c) {
          c = this.cell(p, animal, s, color);
          this.cells.set(key, c);
        }
        c.frame.LayoutOrder = s === 0 ? -i : i;
        c.shade.Visible = out;
        c.back.Text = left > 0 ? `${left}` : '';
        c.cross.Visible = left <= 0;
      });
      this.counts[s].Text = `${up}/${people.size()} UP`;
      this.counts[s].TextColor3 = color.Lerp(C.light, 0.4);
    }
    for (const [k, c] of this.cells)
      if (!keep.has(k)) {
        c.frame.Destroy();
        this.cells.delete(k);
      }
  }
}
