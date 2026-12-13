import { ReplicatedStorage, RunService } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { AnimalRig, Move } from 'shared/rig';
import { corner, make, stroke } from './style';

/**
 * A hero's portrait for the hero pickers (lobby and HERO & LOADOUT): a small live stage in a
 * circle. The animal stands in a bright backdrop of its own colour, lit warmly from the front,
 * and is framed on its upper body with the head centred. It breathes, looks about and now and
 * then does one of its own emotes; the picked hero cheers.
 *
 * One render loop drives every portrait, and only those on screen. Each body is a WorldModel in
 * a ViewportFrame, which is what lets its skinned mesh bend with the rig.
 */
const BACKDROP: Record<AnimalId, [Color3, Color3]> = {
  Chicken: [Color3.fromRGB(255, 236, 150), Color3.fromRGB(255, 176, 64)],
  Pig: [Color3.fromRGB(255, 212, 222), Color3.fromRGB(240, 120, 156)],
  Cow: [Color3.fromRGB(196, 230, 255), Color3.fromRGB(84, 156, 232)],
};

/** Their own little turns now and then. */
const IDLE: Record<AnimalId, string[]> = {
  Chicken: ['em_wave', 'em_laugh', 'em_strut'],
  Pig: ['em_wave', 'em_laugh', 'em_shuffle'],
  Cow: ['em_moo', 'em_wave', 'em_flex'],
};

/** A three-quarter view: turned a little toward the viewer's left. */
const TURN = math.rad(22);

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
  /** The point the camera looks at, eased so the head's bob doesn't shake the shot. */
  aim?: Vector3;
}

const live = new Set<Live>();
let loop: RBXScriptConnection | undefined;

/** Is this frame showing: every ancestor visible and its ScreenGui on. */
function onScreen(f: GuiObject): boolean {
  let o: Instance | undefined = f;
  while (o) {
    if (o.IsA('GuiObject') && !o.Visible) return false;
    if (o.IsA('LayerCollector')) return o.Enabled;
    o = o.Parent;
  }
  return false;
}

function step(dt: number): void {
  for (const p of live) {
    if (!p.frame.Parent) {
      live.delete(p);
      continue;
    }
    if (!onScreen(p.frame)) continue;
    const now = os.clock();
    if (now > p.nextEmote) {
      p.nextEmote = now + 6 + math.random() * 6;
      const own = IDLE[p.id];
      p.rig.emote(own[math.random(0, own.size() - 1)]);
    }
    p.rig.step({ dt, velocity: Vector3.zero, move: Move.Walk, grounded: true, aimYaw: 0, aimPitch: 0, rootYaw: 0, dead: false });
    p.mesh.CFrame = p.base.mul(CFrame.Angles(0, math.pi + TURN, 0)).mul(p.rig.body);
    // Head and upper body: the face in the middle of the circle, the chest at its bottom edge.
    // The head bone sits where the head meets the neck, so the face is halfway from it to the top.
    const h = p.height;
    const top = p.base.Position.Y + h / 2;
    const neck = p.head ? p.head.TransformedWorldCFrame.Position : p.mesh.Position.add(new Vector3(0, h * 0.15, 0));
    const face = new Vector3(neck.X, neck.Y + (top - neck.Y) * 0.58, neck.Z);
    p.aim = p.aim ? p.aim.Lerp(face, math.min(1, dt * 6)) : face;
    const half = math.max(top - face.Y, face.Y - (neck.Y - h * 0.25)) * 1.12;
    const dist = half / math.tan(math.rad(p.cam.FieldOfView / 2));
    const from = p.aim.add(new Vector3(0, half * 0.15, dist));
    p.cam.CFrame = CFrame.lookAt(from, p.aim);
  }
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
}

export function heroPortrait(id: AnimalId, size: number, parent: Instance, ring?: Color3): Portrait {
  const f = make('Frame', { Name: 'Portrait', Size: UDim2.fromOffset(size, size), BackgroundColor3: Color3.fromRGB(255, 255, 255), BorderSizePixel: 0 }, parent);
  corner(f, size);
  const [top, bottom] = BACKDROP[id];
  make('UIGradient', { Color: new ColorSequence(top, bottom), Rotation: 90 }, f);
  if (ring) stroke(f, ring, math.max(1.5, size / 22));
  // A soft sunburst behind the head.
  const glow = make('Frame', { BackgroundColor3: Color3.fromRGB(255, 255, 255), BackgroundTransparency: 0.55, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.42), Size: UDim2.fromScale(0.7, 0.7), BorderSizePixel: 0 }, f);
  corner(glow, size);
  make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.2), new NumberSequenceKeypoint(1, 1)]), Rotation: 90 }, glow);
  const vp = make('ViewportFrame', {
    Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1,
    Ambient: Color3.fromRGB(215, 205, 195), LightColor: Color3.fromRGB(255, 248, 235),
    LightDirection: new Vector3(0.35, -0.55, -1),
  }, f);
  // Clipped to the circle.
  corner(vp, size);
  const cam = make('Camera', { FieldOfView: 30 }, vp);
  vp.CurrentCamera = cam;

  const handle: Portrait = { frame: f, pick: () => undefined };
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
      nextEmote: os.clock() + 1 + math.random() * 4, picked: false,
    };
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
      ReplicatedStorage.WaitForChild('AnimalBodies', 30);
      if (f.Parent) fill();
    });
  return handle;
}
