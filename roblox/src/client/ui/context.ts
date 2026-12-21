import { inYard } from '../yardStatus';
import { GuiService, Players, Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { MODES, type ModeDef, type ModeId } from 'shared/modes';
import { matchState } from 'shared/net';
import { shortened } from 'shared/playlists';

/** What every HUD piece needs to know each frame, read once. */
export interface HudContext {
  dt: number;
  mode?: ModeDef;
  phase: string;
  timeLeft: number;
  myTeam: number;
  animal: AnimalId;
  character?: Model;
  hum?: Humanoid;
  root?: BasePart;
  alive: boolean;
  cam?: Camera;
}

const player = Players.LocalPlayer;
const state = matchState();

export function readContext(dt: number): HudContext {
  const modeId = state.GetAttribute('mode') as ModeId | undefined;
  // A quick match plays its mode cut short (shared/playlists.ts).
  const def = modeId !== undefined ? MODES[modeId] : undefined;
  const character = player.Character;
  const hum = character?.FindFirstChildOfClass('Humanoid');
  const root = character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  // The body you're in, not the hero picked for your next life: switching mid-match changed the
  // portrait at once while you still played the old hero (combat audit 5.01).
  const a = character?.GetAttribute('Animal') ?? player.GetAttribute('Animal');
  // The practice yard plays like a match, whatever the farm below is up to.
  const yard = inYard();
  return {
    dt,
    mode: yard ? MODES.team_4v4 : def && state.GetAttribute('short') === true ? shortened(def) : def,
    phase: yard ? 'live' : (state.GetAttribute('phase') as string | undefined) ?? 'waiting',
    timeLeft: (state.GetAttribute('timeLeft') as number | undefined) ?? 0,
    myTeam: (player.GetAttribute('Team') as number | undefined) ?? -1,
    animal: a === 'Pig' || a === 'Cow' || a === 'Violet' || a === 'Flint' ? a : 'Chicken',
    character,
    hum,
    root,
    alive: hum !== undefined && hum.Health > 0,
    cam: Workspace.CurrentCamera,
  };
}

/** Where a world point lands on a canvas from ui/style.ts screen(), in design pixels, and whether it is in front. */
export function toCanvas(canvas: Frame, cam: Camera, world: Vector3): [Vector2, boolean] {
  const [p, onScreen] = cam.WorldToViewportPoint(world);
  const k = (canvas.FindFirstChild('Fit') as UIScale | undefined)?.Scale ?? 1;
  // Viewport points count from the very top; screen positions start under the top bar.
  const [inset] = GuiService.GetGuiInset();
  const at = new Vector2(p.X, p.Y).sub(inset).sub(canvas.AbsolutePosition).div(k);
  return [at, onScreen && p.Z > 0];
}

export function clockText(t: number): string {
  const s = math.max(0, math.floor(t));
  return `${math.floor(s / 60)}:${s % 60 < 10 ? '0' : ''}${s % 60}`;
}
