import { Players, ReplicatedStorage, RunService, UserInputService } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { item, type Slot } from 'shared/cosmetics';
import { AnimalRig, Move } from 'shared/rig';
import { Wear } from '../cosmetics/wear';
import { itemIcon } from '../cosmetics/icons';
import { heroShows, trying } from '../looks';
import { heroStage, pickerStatus, type StageFocus } from '../pickerStage';
import { drawIcon } from './draw';
import { HERO_BACKDROP } from './icons';
import { tooltip } from './kit';
import { C, TYPE, body, button, corner, isPhone, make, stroke, title } from './style';

/**
 * Where you look at your hero in the menus (AAA audit 9.1 to 9.3): the Locker, a reward on the
 * season road and the store's packs. In the lobby it is a window onto the real stage, at full game
 * quality; mid-match, a small live view. Drag to turn, wheel or pinch to come closer, and it moves
 * by itself to what is being chosen.
 */
const player = Players.LocalPlayer;

/** What to look at for each kind of item. */
export function focusOf(slot: Slot | undefined): StageFocus {
  return slot === 'hat' || slot === 'face' ? 'head' : slot === 'jetpack' ? 'back' : slot === 'weaponSkin' ? 'hands' : 'body';
}

/**
 * Your animal on a little stand, wearing what you have on: the Locker's try-on when the hero
 * stage isn't up (mid-match). Bright like the portraits: its own warm backdrop with a glow,
 * lit from the front, posed at rest (breathing and looking about) rather than in the model's
 * T-pose, and turning gently.
 */
class Preview {
  readonly frame: Frame;
  private readonly vp: ViewportFrame;
  private readonly world: WorldModel;
  private readonly back: UIGradient;
  private wear?: Wear;
  private rig?: AnimalRig;
  private animal?: AnimalId;
  private spin = 0;
  /** A move to show for a moment (UX audit P18). */
  pose?: { move: Move; until: number };
  private focus: StageFocus = 'body';
  private turned = 0;
  private near = 1;
  private touchedAt = -99;
  private poseOff = 0;
  private up = 0.52;
  private back3 = 3.4;

  constructor(parent: Instance, size: UDim2, pos: UDim2) {
    this.frame = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, Size: size, Position: pos, ClipsDescendants: true }, parent);
    corner(this.frame, 12);
    stroke(this.frame, C.hay, 2, 0.35);
    this.back = make('UIGradient', { Rotation: 90 }, this.frame);
    const glow = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.3, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.45), Size: UDim2.fromScale(1.1, 0.8) }, this.frame);
    corner(glow, 999);
    make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, 0.2), new NumberSequenceKeypoint(1, 1)]) }, glow);
    this.vp = make('ViewportFrame', {
      BackgroundTransparency: 1, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1),
      Ambient: Color3.fromRGB(200, 190, 180), LightColor: Color3.fromRGB(255, 244, 225), LightDirection: new Vector3(-0.3, -0.6, -1),
    }, this.frame);
    this.world = make('WorldModel', {}, this.vp);
    const cam = make('Camera', { FieldOfView: 26 }, this.vp);
    this.vp.CurrentCamera = cam;
  }

  turnBy(by: number): void {
    this.turned += by;
    this.touchedAt = os.clock();
  }
  zoomBy(by: number): void {
    this.near = math.clamp(this.near * (1 + by), 1, 2.2);
    this.touchedAt = os.clock();
  }
  look(focus: StageFocus): void {
    this.focus = focus;
  }
  tryOn(slot?: Slot, id?: string): void {
    this.wear?.refresh();
    if (slot === 'jetTrail') this.pose = { move: Move.Jet, until: os.clock() + 3 };
    else if (slot === 'slideTrail') this.pose = { move: Move.Slide, until: os.clock() + 3 };
    else if (slot === 'emote' && id !== undefined) this.rig?.emote(id);
    else if (slot === 'pose' && id !== undefined) {
      this.rig?.victoryPose(id);
      this.poseOff = os.clock() + 4;
    }
  }

  step(dt: number): void {
    if (this.poseOff > 0 && os.clock() > this.poseOff) {
      this.poseOff = 0;
      this.rig?.victoryPose(undefined);
    }
    if (os.clock() - this.touchedAt > 5) {
      this.turned *= math.max(0, 1 - dt * 2.5);
      this.near = 1;
    }
    const a = player.GetAttribute('Animal');
    const animal = (typeIs(a, 'string') ? a : 'Chicken') as AnimalId;
    if (animal !== this.animal) this.build(animal);
    this.spin += dt * 0.5;
    const body = this.world.FindFirstChild('Body', true) as MeshPart | undefined;
    if (body) {
      const posed = this.pose && os.clock() < this.pose.until ? this.pose.move : undefined;
      this.rig?.step({ dt, velocity: posed === Move.Slide ? new Vector3(0, 0, -30) : Vector3.zero, move: posed ?? Move.Walk, grounded: posed !== Move.Jet, aimYaw: 0, aimPitch: 0, rootYaw: 0, dead: false });
      const pose = this.rig?.body ?? new CFrame();
      body.CFrame = new CFrame(0, body.Size.Y / 2, 0).mul(CFrame.Angles(0, math.pi + (this.focus === 'back' ? math.pi * 0.86 : 0) + this.turned + (os.clock() - this.touchedAt > 5 ? math.sin(this.spin) * 0.5 : 0), 0)).mul(pose);
      const cam = this.vp.CurrentCamera!;
      const h = body.Size.Y;
      // From the front (+Z), level with the chest.
      const ease = math.min(1, dt * 6);
      this.up += ((this.focus === 'head' ? 0.76 : this.focus === 'back' ? 0.58 : 0.46) - this.up) * ease;
      this.back3 += ((this.focus === 'body' ? 3.7 : 2.3) / this.near - this.back3) * ease;
      cam.CFrame = CFrame.lookAt(new Vector3(0, h * (this.up + 0.08), h * this.back3), new Vector3(0, h * this.up, 0));
    }
    this.wear?.step(dt);
  }

  private build(animal: AnimalId): void {
    this.animal = animal;
    this.wear?.destroy();
    this.wear = undefined;
    this.rig = undefined;
    this.world.ClearAllChildren();
    const [top, bottom] = HERO_BACKDROP[animal];
    this.back.Color = new ColorSequence(top, bottom);
    const src = ReplicatedStorage.FindFirstChild('AnimalBodies')?.FindFirstChild(animal);
    if (!src) return;
    const m = src.Clone() as Instance;
    const mesh = (m.IsA('MeshPart') ? m : m.FindFirstChildWhichIsA('MeshPart', true)) as MeshPart | undefined;
    if (!mesh) return;
    mesh.Anchored = true;
    mesh.Name = 'Body';
    const holder = make('Model', { Name: 'Animal' }, this.world);
    mesh.Parent = holder;
    if (m !== mesh) m.Destroy();
    // A round stand of straw under the feet.
    const stand = make('Part', { Anchored: true, Shape: Enum.PartType.Cylinder, Size: new Vector3(0.6, mesh.Size.X * 1.4, mesh.Size.X * 1.4), CFrame: new CFrame(0, -0.3, 0).mul(CFrame.Angles(0, 0, math.pi / 2)), Color: Color3.fromRGB(176, 128, 84), Material: Enum.Material.Wood }, this.world);
    stand.Name = 'Stand';
    this.rig = new AnimalRig(animal, mesh, new CFrame(), 0);
    this.wear = new Wear(mesh, animal, (slot) => heroShows(animal, slot));
  }
}


/** How tall the strip along the foot is, where the name and buttons go: the hero stands above it. */
const FOOT = 104;

export interface Caption {
  name: string;
  line: string;
  /** A button on the right of the name. */
  action?: { text?: string; icon?: 'favourite'; lit?: boolean; tip: string; press: () => void };
}

export class Showroom {
  readonly frame: Frame;
  private readonly small?: Preview;
  private readonly stage = heroStage();
  private note?: Frame;
  private badge?: Frame;
  private readonly conns: RBXScriptConnection[] = [];

  /** `open` cuts the menu's window onto the stage to this size. */
  constructor(parent: Frame, readonly w: number, readonly h: number, open: (w: number, h: number) => void) {
    trying.clear();
    const onStage = pickerStatus.open;
    if (onStage) {
      open(w, h);
      this.frame = make('Frame', { Name: 'Window', BackgroundTransparency: 1, Size: UDim2.fromOffset(w, h), Active: true }, parent);
      corner(this.frame, 12);
      stroke(this.frame, C.hay, 2, 0.35);
      // The hero is fitted into the part above the strip.
      this.stage.window = make('Frame', { Name: 'Fit', BackgroundTransparency: 1, Size: new UDim2(1, 0, 1, -FOOT) }, this.frame);
      this.stage.framing = 'window';
      this.stage.windowFocus = 'body';
    } else {
      this.small = new Preview(parent, UDim2.fromOffset(w, h), new UDim2());
      this.frame = this.small.frame;
      this.frame.Active = true;
    }
    body(this.frame, {
      Text: isPhone() ? 'Drag to turn, pinch to zoom' : 'Drag to turn, scroll to zoom', Position: UDim2.fromOffset(0, 6), Size: new UDim2(1, 0, 0, 18),
      TextScaled: false, TextSize: TYPE.small, TextColor3: C.light, TextStrokeTransparency: 0.5, TextTransparency: 0.15, ZIndex: 6,
    });
    const foot = make('Frame', { BackgroundColor3: C.panelBottom, BackgroundTransparency: 0.12, BorderSizePixel: 0, AnchorPoint: new Vector2(0, 1), Position: UDim2.fromScale(0, 1), Size: new UDim2(1, 0, 0, FOOT), ZIndex: 5 }, this.frame);
    corner(foot, 12);
    this.foot = foot;
    this.watchInput();
    this.conns.push(RunService.RenderStepped.Connect((dt) => this.small?.step(dt)));
    this.frame.Destroying.Connect(() => {
      trying.clear();
      for (const c of this.conns) c.Disconnect();
    });
  }
  readonly foot: Frame;

  private watchInput(): void {
    let drag: { input: InputObject; x: number } | undefined;
    let stick = 0;
    const to = this.small ?? this.stage;
    const f = this.frame;
    f.InputBegan.Connect((input) => {
      const t = input.UserInputType;
      if (t === Enum.UserInputType.MouseButton1 || t === Enum.UserInputType.Touch) drag = { input, x: input.Position.X };
    });
    f.MouseWheelForward.Connect(() => to.zoomBy(0.14));
    f.MouseWheelBackward.Connect(() => to.zoomBy(-0.14));
    let pinch = 1;
    f.TouchPinch.Connect((_, scale, __, state) => {
      if (state === Enum.UserInputState.Begin) pinch = 1;
      drag = undefined;
      to.zoomBy(scale / pinch - 1);
      pinch = scale;
    });
    this.conns.push(
      UserInputService.InputChanged.Connect((input) => {
        if (input.KeyCode === Enum.KeyCode.Thumbstick2) stick = math.abs(input.Position.X) > 0.25 ? input.Position.X : 0;
        if (!drag || (input !== drag.input && input.UserInputType !== Enum.UserInputType.MouseMovement)) return;
        to.turnBy((input.Position.X - drag.x) * 0.011);
        drag.x = input.Position.X;
      }),
      UserInputService.InputEnded.Connect((input) => {
        if (drag && (input === drag.input || input.UserInputType === drag.input.UserInputType)) drag = undefined;
      }),
      RunService.Heartbeat.Connect((dt) => stick !== 0 && to.turnBy(stick * dt * 3)),
    );
  }

  /** Look at what this kind of item changes. */
  focus(slot: Slot | undefined): void {
    const at = focusOf(slot);
    if (this.small) this.small.look(at);
    else this.stage.windowFocus = at;
  }

  /** Show these items on the hero over what they wear, whoever owns them. */
  tryOn(ids: readonly string[]): void {
    trying.clear();
    for (const id of ids) {
      const it = item(id);
      if (it) trying.set(it.slot, id);
    }
    this.show(ids[ids.size() - 1]);
  }

  /** Play or point out what this item does (a trail, an emote), or just dress the hero again. */
  show(id?: string): void {
    const it = id !== undefined ? item(id) : undefined;
    (this.small ?? this.stage).tryOn(it?.slot, it?.id);
    // Things the hero can't wear are shown beside them.
    this.badge?.Destroy();
    this.badge = undefined;
    if (it && (it.slot === 'egg' || it.slot === 'card')) {
      const p = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(10, 30), Size: UDim2.fromOffset(110, 110), ZIndex: 6 }, this.frame);
      itemIcon(p, it, 110);
      this.badge = p;
    }
  }

  pose(move: Move): void {
    (this.small ?? this.stage).pose = { move, until: os.clock() + 2.5 };
  }

  /** The name of what is being looked at, and a line about it. */
  caption(c: Caption): void {
    this.note?.Destroy();
    const n = make('Frame', { BackgroundTransparency: 1, Size: new UDim2(1, 0, 0, 60), ZIndex: 6 }, this.foot);
    this.note = n;
    const side = c.action ? (c.action.text !== undefined ? 96 : 50) : 12;
    title(n, { Text: c.name, TextXAlignment: Enum.TextXAlignment.Left, Position: UDim2.fromOffset(12, 5), Size: new UDim2(1, -side - 12, 0, 22), TextColor3: C.hay, ZIndex: 7 });
    body(n, { Text: c.line, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, TextWrapped: true, TextScaled: false, TextSize: TYPE.small, Position: UDim2.fromOffset(12, 28), Size: new UDim2(1, -side - 12, 0, 32), TextColor3: C.light, ZIndex: 7 });
    const a = c.action;
    if (!a) return;
    const b = button(n, { Text: a.text ?? '', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -8, 0, 10), Size: UDim2.fromOffset(a.text !== undefined ? 84 : 38, 38), TextScaled: false, TextSize: 14, ZIndex: 7 }, a.lit ? C.hay : C.secondary);
    if (a.icon) drawIcon(b, a.icon, 22, a.lit ? C.dark : C.muted);
    tooltip(b, a.tip);
    b.Activated.Connect(a.press);
  }
}
