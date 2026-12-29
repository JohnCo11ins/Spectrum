import { ReplicatedStorage, RunService } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { AnimalRig, Move } from 'shared/rig';
import { UserInputService } from '@rbxts/services';
import { corner, make, stroke, onScreen } from './style';
import { animalIcon, heroDisc } from './icons';

/**
 * A hero's portrait for the hero pickers (lobby and HERO & LOADOUT): a small live stage in a
 * circle. The animal stands in a bright backdrop of its own colour, lit warmly from the front,
 * and is framed on its upper body with the head centred. It breathes, looks about and now and
 * then does one of its own emotes; the picked hero cheers.
 *
 * One render loop drives every portrait, and only those on screen. Each body is a WorldModel in
 * a ViewportFrame, which is what lets its skinned mesh bend with the rig.
 */

/** Their own little turns now and then. */
const IDLE: Record<AnimalId, string[]> = {
  Chicken: ['em_wave', 'em_laugh', 'em_strut'],
  Pig: ['em_wave', 'em_laugh', 'em_shuffle'],
  Cow: ['em_moo', 'em_wave', 'em_flex'],
  // The people keep still: up this close their hands cover their faces, and a bow leaves the picture.
  Violet: ['vi_eyeroll'],
  Flint: [],
  Celeste: [],
};

/** A three-quarter view: turned a little toward the viewer's left. */
const TURN = math.rad(12);

interface Live {
  frame: Frame;
  vp: ViewportFrame;
  cam: Camera;
  mesh: BasePart;
  head?: Bone;
  rig: AnimalRig;
  base: CFrame;
  height: number;
  id: AnimalId;
  nextEmote: number;
  picked: boolean;
  /** No emotes of its own (the in-match portrait only reacts to what happens). */
  quiet: boolean;
  /** The point the camera looks at, eased so the head's bob doesn't shake the shot. */
  aim?: Vector3;
  /** From the neck to the top of the head, as they first stood. */
  tall?: number;
}

const live = new Set<Live>();
let loop: RBXScriptConnection | undefined;

/**
 * At most this many portraits move at once (UI audit B30): each moving one re-draws a 3D view
 * every frame, which slows phones in menus. Past the cap a portrait holds still until a moving
 * one leaves the screen; the hero you have picked always moves.
 */
const MOVING_CAP = UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled ? 4 : 8;
/** How many portraits moved on the last frame (Studio checks read it). */
export const portraitCount = { moving: 0, still: 0 };

/** Is this frame showing: every ancestor visible and its ScreenGui on. */

function step(dt: number): void {
  let moving = 0;
  let still = 0;
  // The picked heroes first, so they're never the ones held still.
  const order: Live[] = [];
  for (const p of live) if (p.picked) order.push(p);
  for (const p of live) if (!p.picked) order.push(p);
  for (const p of order) {
    if (!p.frame.Parent) {
      live.delete(p);
      continue;
    }
    if (!onScreen(p.frame)) continue;
    if (moving >= MOVING_CAP) {
      still++;
      // A held portrait is still posed and framed once, so it never shows empty.
      if (p.aim) continue;
    } else moving++;
    const now = os.clock();
    if (now > p.nextEmote && !p.quiet) {
      p.nextEmote = now + 6 + math.random() * 6;
      const own = IDLE[p.id];
      if (own.size() > 0) p.rig.emote(own[math.random(0, own.size() - 1)]);
    }
    p.rig.step({ dt, velocity: Vector3.zero, move: Move.Walk, grounded: true, aimYaw: 0, aimPitch: 0, rootYaw: 0, dead: false });
    p.mesh.CFrame = p.base.mul(CFrame.Angles(0, math.pi + TURN, 0)).mul(p.rig.body);
    // A close-up of the face: the top of the head at the top of the circle, the chin a little
    // above the bottom, and the camera level with the eyes so expressions read.
    const h = p.height;
    const top = p.base.Position.Y + h / 2;
    const neck = p.head ? p.head.TransformedWorldCFrame.Position : p.mesh.Position.add(new Vector3(0, h * 0.15, 0));
    // How tall the face is, from how they first stood: a duck or a bow must not shrink it to a speck.
    p.tall ??= top - neck.Y;
    const chin = top - p.tall * 1.7;
    const mid = new Vector3(neck.X, (top + chin) / 2, neck.Z);
    p.aim = p.aim ? p.aim.Lerp(mid, math.min(1, dt * 6)) : mid;
    const half = ((top - chin) / 2) * 1.06;
    const dist = half / math.tan(math.rad(p.cam.FieldOfView / 2));
    const from = p.aim.add(new Vector3(0, half * 0.08, dist));
    p.cam.CFrame = CFrame.lookAt(from, p.aim);
  }
  portraitCount.moving = moving;
  portraitCount.still = still;
  if (live.size() === 0 && loop) {
    loop.Disconnect();
    loop = undefined;
  }
}

/** A live portrait of `id`, `size` pixels across. Falls back to an empty backdrop until the bodies arrive. */
export interface Portrait {
  frame: Frame;
  /** Mark this hero picked (it cheers) or not. */
  pick: (on: boolean) => void;
  /** Flinch from a hit (a big one rocks it harder). */
  hit: (big: boolean) => void;
  /** Do one of its emotes now. */
  emote: (id: string) => void;
}

export function heroPortrait(id: AnimalId, size: number, parent: Instance, ring?: Color3, quiet = false): Portrait {
  // The same disc as every still hero face (UI audit B16): one portrait style everywhere.
  const [f, vp] = heroDisc(id, size, parent, ring);
  f.Name = 'Portrait';
  const cam = make('Camera', { FieldOfView: 30 }, vp);
  vp.CurrentCamera = cam;

  const handle: Portrait = { frame: f, pick: () => undefined, hit: () => undefined, emote: () => undefined };
  const fill = () => {
    const template = ReplicatedStorage.FindFirstChild('AnimalBodies')?.FindFirstChild(id);
    const src = template?.FindFirstChild('AnimalPart');
    if (!template || !template.IsA('Model') || !src || !src.IsA('BasePart')) return false;
    const world = make('WorldModel', {}, vp);
    const body = template.Clone();
    for (const d of body.GetDescendants()) {
      if (d.IsA('BasePart')) d.Anchored = true;
      else if (d.IsA('Script') || d.IsA('LocalScript')) d.Destroy();
    }
    const mesh = body.FindFirstChild('AnimalPart') as BasePart;
    body.PrimaryPart = mesh;
    const height = mesh.Size.Y;
    const base = new CFrame(0, height / 2, 0);
    body.PivotTo(base);
    body.Parent = world;
    const head = mesh.FindFirstChild('Head', true);
    const p: Live = {
      frame: f, vp, cam, mesh, head: head && head.IsA('Bone') ? head : undefined,
      rig: new AnimalRig(id, mesh, new CFrame(), 0), base, height, id,
      nextEmote: os.clock() + 1 + math.random() * 4, picked: false, quiet,
    };
    p.rig.closeUp = true;
    handle.hit = (big: boolean) => p.rig.hit(undefined, big);
    handle.emote = (e: string) => p.rig.emote(e);
    handle.pick = (on: boolean) => {
      if (on && !p.picked) p.rig.cheer();
      p.picked = on;
    };
    live.add(p);
    if (!loop) loop = RunService.RenderStepped.Connect(step);
    return true;
  };
  if (!fill())
    task.spawn(() => {
      // The bodies arrive one by one: wait for this hero's, not just for the folder.
      ReplicatedStorage.WaitForChild('AnimalBodies', 30)?.WaitForChild(id, 30)?.WaitForChild('AnimalPart', 30);
      if (f.Parent) fill();
    });
  return handle;
}

/**
 * A hero's face set in a round dark medallion with a coloured rim, for places where it floats over
 * the world or a busy picture (the podium): the medallion is wide enough to hide the corners a 3D
 * view can't clip. `live` makes it a moving portrait; otherwise a still close-up.
 */
export function medallion(id: AnimalId, size: number, parent: Instance, rim: Color3, live = true): { frame: Frame; portrait?: Portrait } {
  const outer = math.ceil(size * 1.44);
  const f = make('Frame', { Name: 'Medallion', Size: UDim2.fromOffset(outer, outer), BackgroundColor3: Color3.fromRGB(40, 30, 20), BorderSizePixel: 0 }, parent);
  corner(f, outer);
  stroke(f, rim, math.max(2, size / 24));
  let portrait: Portrait | undefined;
  let face: Frame;
  if (live) {
    portrait = heroPortrait(id, size, f);
    face = portrait.frame;
  } else face = animalIcon(id, size, f);
  face.AnchorPoint = new Vector2(0.5, 0.5);
  face.Position = UDim2.fromScale(0.5, 0.5);
  return { frame: f, portrait };
}
