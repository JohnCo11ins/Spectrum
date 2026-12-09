import { ContextActionService, Players, ReplicatedStorage, RunService, Workspace } from '@rbxts/services';
import { ANIMAL_IDS } from 'shared/animals';
import { AnimalRig, Move, yawOf } from 'shared/rig';
import { JetFx } from './jetfx';
import { EyeLids } from './eyes';

/**
 * The animation test room (Studio only): press T (or F7) in a play test and the Chicken, Pig and Cow
 * line up in front of you and run through every animation side by side, with a caption for
 * each. Press it again to put them away. Bodies come from ReplicatedStorage.AnimalBodies, which
 * the server fills in Studio.
 */

interface Step {
  name: string;
  seconds: number;
  move?: Move;
  /** Jetpack fuel 0..1, to show sputtering. */
  fuel?: number;
  /** Velocity in the animal's own space (-Z is forward). */
  vel?: Vector3;
  air?: boolean;
  dead?: boolean;
  health?: number;
  /** Called once when the step starts, and each frame with the time into the step. */
  start?: (rig: AnimalRig) => void;
  tick?: (rig: AnimalRig, t: number, dt: number) => Partial<Step> | void;
}

const PROGRAM: Step[] = [
  { name: 'Idle (watch for fidgets)', seconds: 8 },
  { name: 'Sneak', seconds: 3, vel: new Vector3(0, 0, -6) },
  { name: 'Walk', seconds: 3, vel: new Vector3(0, 0, -11) },
  { name: 'Run', seconds: 3, vel: new Vector3(0, 0, -20) },
  {
    name: 'Run, then stop hard',
    seconds: 2.5,
    tick: (_rig, t) => ({ vel: new Vector3(0, 0, -20 * math.clamp((1.4 - t) / 0.4, 0, 1)) }),
  },
  { name: 'Strafe left', seconds: 3, vel: new Vector3(-14, 0, 0) },
  { name: 'Backpedal', seconds: 3, vel: new Vector3(0, 0, 12) },
  { name: 'Jetpack hover', seconds: 3, move: Move.Jet, vel: new Vector3(0, 2, 0), air: true },
  { name: 'Jetpack forward', seconds: 3, move: Move.Jet, vel: new Vector3(0, 8, -45), air: true },
  { name: 'Jetpack out of fuel', seconds: 3, move: Move.Jet, vel: new Vector3(0, 1, 0), air: true, fuel: 0.1 },
  { name: 'Falling fast', seconds: 2.5, move: Move.Air, vel: new Vector3(0, -80, 0), air: true },
  { name: 'Slide (slow)', seconds: 2.5, move: Move.Slide, vel: new Vector3(0, 0, -20) },
  { name: 'Slide (fast)', seconds: 2.5, move: Move.Slide, vel: new Vector3(0, 0, -60) },
  {
    name: 'Slide off a crest',
    seconds: 2.5,
    tick: (_rig, t) =>
      t < 0.6
        ? { move: Move.Slide, vel: new Vector3(0, 0, -50) }
        : { move: Move.Air, vel: new Vector3(0, t < 1.2 ? 20 : -20, -40), air: true },
  },
  {
    name: 'Shooting',
    seconds: 3,
    tick: (rig, t, dt) => {
      if (math.floor(t / 0.75) !== math.floor((t - dt) / 0.75)) rig.fire(1.5);
    },
  },
  { name: 'Weapon switch', seconds: 1.5, start: (rig) => rig.swap() },
  { name: 'Reload', seconds: 2.2, start: (rig) => rig.reload(1.8) },
  { name: 'Hit from the front', seconds: 1.5, start: (rig) => rig.hit(new Vector3(0, 0, -1), true) },
  { name: 'Hit from the side', seconds: 1.5, start: (rig) => rig.hit(new Vector3(1, 0, 0), true) },
  {
    name: 'Knockback tumble',
    seconds: 2,
    start: (rig) => rig.knock(),
    tick: (_rig, t) => (t < 0.8 ? { move: Move.Air, vel: new Vector3(0, 10, 25), air: true } : {}),
  },
  { name: 'Badly hurt: limping', seconds: 3.5, vel: new Vector3(0, 0, -9), health: 0.15 },
  { name: 'Spawn in', seconds: 1.5, start: (rig) => rig.spawnIn() },
  { name: 'Knocked out', seconds: 3.5, dead: true },
];

interface Actor {
  root: Part;
  weld: Weld;
  rig: AnimalRig;
  animal: (typeof ANIMAL_IDS)[number];
  mesh: BasePart;
  jet?: JetFx;
  eyes?: EyeLids;
  base: CFrame;
  lift: number;
}

let folder: Folder | undefined;
let conn: RBXScriptConnection | undefined;
let gui: ScreenGui | undefined;

function makeCaption(parent: Instance): TextLabel {
  const label = new Instance('TextLabel');
  label.AnchorPoint = new Vector2(0.5, 0);
  label.Position = new UDim2(0.5, 0, 0, 170);
  label.Size = new UDim2(0, 600, 0, 44);
  label.BackgroundTransparency = 1;
  label.Font = Enum.Font.FredokaOne;
  label.TextSize = 34;
  label.TextColor3 = new Color3(1, 1, 1);
  label.TextStrokeTransparency = 0.3;
  label.Parent = parent;
  return label;
}

function open(): void {
  const bodies = ReplicatedStorage.FindFirstChild('AnimalBodies');
  const cam = Workspace.CurrentCamera;
  if (!bodies || !cam) {
    warn('[showcase] no AnimalBodies yet (Studio only, give the server a moment)');
    return;
  }
  folder = new Instance('Folder');
  folder.Name = 'AnimationTestRoom';
  folder.Parent = Workspace;

  const look = cam.CFrame.LookVector;
  const flat = new Vector3(look.X, 0, look.Z).Unit;
  const centre = cam.CFrame.Position.add(flat.mul(22));
  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Exclude;
  const exclude: Instance[] = [folder];
  if (Players.LocalPlayer.Character) exclude.push(Players.LocalPlayer.Character);
  params.FilterDescendantsInstances = exclude;
  // Face the camera.
  const facing = CFrame.lookAt(Vector3.zero, flat.mul(-1));
  const right = facing.RightVector;

  const actors: Actor[] = [];
  ANIMAL_IDS.forEach((animal, i) => {
    const template = bodies.FindFirstChild(animal);
    if (!template || !template.IsA('Model')) return;
    const body = template.Clone();
    const mesh = body.PrimaryPart!;
    const at = centre.add(right.mul((i - 1) * 9));
    const hit = Workspace.Raycast(at.add(new Vector3(0, 60, 0)), new Vector3(0, -200, 0), params);
    const groundY = hit ? hit.Position.Y : at.Y - 4;
    const root = new Instance('Part');
    root.Name = `${animal}Root`;
    root.Anchored = true;
    root.CanCollide = false;
    root.CanQuery = false;
    root.Transparency = 1;
    root.Size = new Vector3(1, 1, 1);
    root.CFrame = new CFrame(new Vector3(at.X, groundY + mesh.Size.Y / 2, at.Z)).mul(facing);
    root.Parent = folder;
    body.PivotTo(root.CFrame);
    body.Parent = folder;
    const weld = new Instance('Weld');
    weld.Part0 = root;
    weld.Part1 = mesh;
    weld.Parent = mesh;
    const rig = new AnimalRig(animal, mesh, new CFrame(), yawOf(root.CFrame.LookVector));
    const spine = mesh.FindFirstChild('Spine', true);
    const jet = spine && spine.IsA('Bone') ? new JetFx(mesh, spine, animal, body) : undefined;
    const head = mesh.FindFirstChild('Head', true);
    const eyes = head && head.IsA('Bone') ? new EyeLids(mesh, head, animal) : undefined;
    actors.push({ root, weld, rig, animal, mesh, jet, eyes, base: root.CFrame, lift: 0 });
  });
  const screen = new Instance('ScreenGui');
  screen.Name = 'AnimationTestRoom';
  screen.ResetOnSpawn = false;
  screen.Parent = Players.LocalPlayer.FindFirstChildOfClass('PlayerGui');
  gui = screen;
  const caption = makeCaption(screen);

  let index = 0;
  let t = 0;
  let started = false;
  conn = RunService.PreRender.Connect((dt) => {
    let step = PROGRAM[index];
    if (t >= step.seconds) {
      t = 0;
      index = (index + 1) % PROGRAM.size();
      step = PROGRAM[index];
      started = false;
      if (index === 0) {
        // Start the loop fresh after the knockout.
        for (const a of actors) a.rig = new AnimalRig(a.animal, a.mesh, new CFrame(), yawOf(a.root.CFrame.LookVector));
      }
    }
    caption.Text = `${index + 1}/${PROGRAM.size()}  ${step.name}`;
    for (const a of actors) {
      if (!started) step.start?.(a.rig);
      const extra = step.tick?.(a.rig, t, dt) ?? {};
      const move = extra.move ?? step.move ?? Move.Walk;
      const vel = extra.vel ?? step.vel ?? Vector3.zero;
      const air = extra.air ?? step.air ?? false;
      // Airborne steps float the animals a few studs up so flames and falls read clearly.
      a.lift += ((air ? 5 : 0) - a.lift) * math.min(1, dt * 4);
      a.root.CFrame = a.base.add(new Vector3(0, a.lift, 0));
      const yaw = yawOf(a.root.CFrame.LookVector);
      a.rig.step({
        dt,
        velocity: a.root.CFrame.VectorToWorldSpace(vel),
        move,
        grounded: !air,
        normal: new Vector3(0, 1, 0),
        aimYaw: yaw,
        aimPitch: 0,
        rootYaw: yaw,
        dead: step.dead ?? false,
        health: step.health ?? 1,
      });
      a.weld.C0 = a.rig.body;
      a.jet?.step(dt, move === Move.Jet, a.root.CFrame.VectorToWorldSpace(vel), step.fuel);
      a.eyes?.step(dt, step.health ?? 1, step.dead ?? false, move === Move.Jet);
    }
    started = true;
    t += dt;
  });
}

function close(): void {
  conn?.Disconnect();
  conn = undefined;
  folder?.Destroy();
  folder = undefined;
  gui?.Destroy();
  gui = undefined;
}

export function startShowcase(): void {
  if (!RunService.IsStudio()) return;
  ContextActionService.BindAction(
    'AnimationTestRoom',
    (_name, state) => {
      if (state !== Enum.UserInputState.Begin) return Enum.ContextActionResult.Pass;
      if (folder) close();
      else open();
      return Enum.ContextActionResult.Sink;
    },
    false,
    Enum.KeyCode.F7,
    Enum.KeyCode.T,
  );
}
