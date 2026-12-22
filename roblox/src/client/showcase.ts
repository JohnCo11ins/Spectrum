import { ContextActionService, Players, ReplicatedStorage, RunService, Workspace } from '@rbxts/services';
import { ANIMALS, ANIMAL_IDS } from 'shared/animals';
import { AnimalRig, Move, yawOf } from 'shared/rig';
import { JetFx } from './jetfx';
import { WingFx } from './wingfx';
import { EyeLids } from './eyes';
import { HeldProp } from './held';
import type { WeaponId } from 'shared/weapons';

/**
 * The animation test room (Studio only): press T (or F7) in a play test and the Chicken, Pig and Cow
 * line up in front of you and run through every animation side by side, with a caption for
 * each. Press it again to put them away. To hold one step on repeat, set a number attribute
 * Step on Workspace.AnimationTestRoom (1 is the first step); a number attribute Hold beside it
 * freezes the step that many seconds in. Bodies come from ReplicatedStorage.AnimalBodies, which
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
  /** Weapon in hand (Egg Launcher unless given) and aim pitch in radians. */
  weapon?: WeaponId;
  pitch?: number;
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
  { name: 'Aim up and down', seconds: 4, tick: (_rig, t) => ({ pitch: math.sin(t * 1.6) * 1.1 }) },
  { name: 'Weapon switch', seconds: 1.5, weapon: 'CornPopper', start: (rig) => rig.swap() },
  { name: 'Corn Popper: idle', seconds: 3, weapon: 'CornPopper' },
  { name: 'Corn Popper: walk', seconds: 3, weapon: 'CornPopper', vel: new Vector3(0, 0, -11) },
  {
    name: 'Corn Popper: shooting',
    seconds: 3,
    weapon: 'CornPopper',
    tick: (rig, t, dt) => {
      if (math.floor(t / 0.09) !== math.floor((t - dt) / 0.09)) rig.fire(0.5);
    },
  },
  { name: 'Corn Popper: aim up and down', seconds: 4, weapon: 'CornPopper', tick: (_rig, t) => ({ pitch: math.sin(t * 1.6) * 1.1 }) },
  { name: 'Corn Popper: reload', seconds: 2.6, weapon: 'CornPopper', start: (rig) => rig.reload(2.4) },
  { name: 'Weapon switch back', seconds: 1.5, start: (rig) => rig.swap() },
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
  // On their feet between falls, so each starts fresh.
  { name: 'Bonk', seconds: 1, start: (rig) => rig.melee() },
  { name: 'Corn Popper: bonk', seconds: 1, weapon: 'CornPopper', start: (rig) => rig.melee() },
  { name: 'Knocked out by a blast', seconds: 2.5, dead: true, start: (rig) => (rig.fall = 'launch') },
  { name: 'Up again', seconds: 1 },
  { name: 'Knocked out by a heavy hit', seconds: 2.5, dead: true, start: (rig) => (rig.fall = 'spin') },
  { name: 'Up again', seconds: 1 },
  { name: 'Crouch', seconds: 2, move: Move.Crouch },
  { name: 'Crouch and creep', seconds: 3, move: Move.Crouch, vel: new Vector3(0, 0, -10) },
  { name: 'Sprint', seconds: 3, vel: new Vector3(0, 0, -24) },
];

interface Actor {
  root: Part;
  weld: Weld;
  rig: AnimalRig;
  animal: (typeof ANIMAL_IDS)[number];
  mesh: BasePart;
  jet?: JetFx | WingFx;
  eyes?: EyeLids;
  held: HeldProp;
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
    const jet = spine && spine.IsA('Bone') ? (ANIMALS[animal].wings ? new WingFx(mesh, spine, animal, body) : new JetFx(mesh, spine, animal, body)) : undefined;
    const head = mesh.FindFirstChild('Head', true);
    const eyes = head && head.IsA('Bone') ? new EyeLids(mesh, head, animal) : undefined;
    actors.push({ root, weld, rig, animal, mesh, jet, eyes, held: new HeldProp(body, rig), base: root.CFrame, lift: 0 });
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
  conn = RunService.PreRender.Connect((frame) => {
    const hold = folder?.GetAttribute('Hold');
    const dt = typeIs(hold, 'number') ? math.clamp(hold - t, 0, frame) : frame;
    // A Step attribute on the room's folder (set from the command bar) holds one step on repeat.
    const pin = folder?.GetAttribute('Step');
    if (typeIs(pin, 'number') && pin >= 1 && pin <= PROGRAM.size() && index !== pin - 1) {
      index = pin - 1;
      t = 0;
      started = false;
    }
    let step = PROGRAM[index];
    if (t >= step.seconds && typeIs(pin, 'number')) {
      t = 0;
      started = false;
    } else if (t >= step.seconds) {
      t = 0;
      index = (index + 1) % PROGRAM.size();
      step = PROGRAM[index];
      started = false;
      if (index === 0) {
        // Start the loop fresh after the knockout.
        for (const a of actors) {
          a.rig = new AnimalRig(a.animal, a.mesh, new CFrame(), yawOf(a.root.CFrame.LookVector));
          a.held.destroy();
          a.held = new HeldProp(a.mesh.Parent as Model, a.rig);
        }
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
      // An Offset attribute (Vector3) on an animal's root part moves it, for posed shots (store art).
      const offset = a.root.GetAttribute('Offset');
      a.root.CFrame = a.base.add(new Vector3(0, a.lift, 0)).add(typeIs(offset, 'Vector3') ? offset : Vector3.zero);
      const yaw = yawOf(a.root.CFrame.LookVector);
      a.held.set(extra.weapon ?? step.weapon ?? 'EggLauncher');
      a.rig.step({
        dt,
        velocity: a.root.CFrame.VectorToWorldSpace(vel),
        move,
        grounded: !air,
        normal: new Vector3(0, 1, 0),
        aimYaw: yaw,
        aimPitch: extra.pitch ?? step.pitch ?? 0,
        rootYaw: yaw,
        dead: step.dead ?? false,
        health: step.health ?? 1,
      });
      a.weld.C0 = a.rig.body;
      a.held.step(a.root.CFrame.mul(a.rig.body));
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
  // Scripts (store-art captures) can open or close it by changing the Workspace attribute DevTestRoom.
  Workspace.GetAttributeChangedSignal('DevTestRoom').Connect(() => {
    if (folder) close();
    else open();
  });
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
