import { Debris, Players, RunService, Workspace } from '@rbxts/services';
import { matchState, remote } from 'shared/net';
import { CROW_HEALTH, YARD, YARD_ATTR, YARD_TURN, plotAt, strawDamage } from 'shared/yard';
import { splashAt, type WeaponDef } from 'shared/weapons';
import { art, buildSet, groundUp, layGround, strawRow } from './showfarm';
import { perf } from './perf';
import { filmSky } from './sky';
import { play } from './sound';
import { weaponStatus } from './weapons';
import { yardStatus } from './yardStatus';

/**
 * The practice yard (AAA audit 12.16): about two minutes of running, sliding, flying and shooting
 * through a corner of the real farm, for someone who has never played. It is the film set's own
 * farmyard (client/showfarm.ts) with bales to hop and fly up and scarecrows to shoot, built on this
 * screen only. The steps and their words are the coach's (ui/coach.ts).
 */
const player = Players.LocalPlayer;
const GOLDEN = 17.1;
const rgb = Color3.fromRGB;

function solid(parent: Instance, frame: CFrame, size: Vector3, see = false): Part {
  const p = new Instance('Part');
  p.Anchored = true;
  p.CanTouch = false;
  p.CanQuery = see;
  p.CastShadow = false;
  p.Transparency = 1;
  p.Size = size;
  p.CFrame = frame;
  p.Parent = parent;
  return p;
}

/** One of the farm's own scarecrows, to knock down. */
class Crow {
  private readonly model: Model;
  readonly body: Part;
  readonly head: Part;
  private readonly rest: CFrame;
  private readonly bar: BillboardGui;
  private readonly fill: Frame;
  private health = CROW_HEALTH;
  private knock = 0;
  private lie = 0;

  constructor(parent: Instance, frame: CFrame, index: number, x: number, z: number) {
    this.rest = frame.mul(new CFrame(x, -0.3, z)).mul(CFrame.Angles(0, math.pi, 0));
    this.model = art(parent, `scarecrow${index}`, new CFrame(x, -0.3, z).mul(CFrame.Angles(0, math.pi, 0)), { shirt: [rgb(176, 62, 48), rgb(52, 110, 160), rgb(90, 130, 60)][index % 3], pants: rgb(60, 80, 130) }, 1, 1, [], frame) ?? new Instance('Model', parent);
    const [box, size] = this.model.GetBoundingBox();
    const tall = math.max(6, size.Y);
    const mid = box.Position.Y > 1 ? this.rest.PointToObjectSpace(box.Position) : new Vector3(0, tall / 2, 0);
    // What shots meet: generous, as a first target should be.
    this.body = solid(parent, this.rest.mul(new CFrame(mid.X, tall * 0.42, mid.Z)), new Vector3(4, tall * 0.84, 3), true);
    this.head = solid(parent, this.rest.mul(new CFrame(mid.X, tall * 0.84, mid.Z)), new Vector3(2.6, 2.6, 2.6), true);
    this.body.CanCollide = false;
    this.head.CanCollide = false;
    const bar = new Instance('BillboardGui');
    bar.Name = 'Health';
    bar.Size = UDim2.fromOffset(84, 12);
    bar.StudsOffsetWorldSpace = new Vector3(0, 2.6, 0);
    bar.AlwaysOnTop = true;
    bar.LightInfluence = 0;
    bar.Adornee = this.head;
    bar.Parent = this.head;
    const track = new Instance('Frame');
    track.BackgroundColor3 = rgb(40, 28, 20);
    track.BorderSizePixel = 0;
    track.Size = UDim2.fromScale(1, 1);
    track.Parent = bar;
    const fill = new Instance('Frame');
    fill.BackgroundColor3 = rgb(226, 90, 62);
    fill.BorderSizePixel = 0;
    fill.Size = UDim2.fromScale(1, 1);
    fill.Parent = track;
    for (const f of [track, fill]) new Instance('UICorner', f).CornerRadius = new UDim(1, 0);
    this.bar = bar;
    this.fill = fill;
  }

  up(): boolean {
    return this.health > 0;
  }

  take(amount: number): void {
    if (!this.up() || amount <= 0) return;
    this.health -= amount;
    this.knock = 1;
    weaponStatus.hitmarker = 0.25;
    weaponStatus.lastDamage = amount;
    weaponStatus.onSeen?.();
    this.fill.Size = UDim2.fromScale(math.clamp(this.health / CROW_HEALTH, 0, 1), 1);
    if (this.up()) {
      play('hitConfirm');
      return;
    }
    play('koConfirm');
    this.bar.Enabled = false;
    this.body.CanQuery = false;
    this.head.CanQuery = false;
    yardStatus.downs++;
    // Straw everywhere.
    const puff = new Instance('ParticleEmitter');
    puff.Color = new ColorSequence(rgb(236, 200, 104));
    puff.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0.5), new NumberSequenceKeypoint(1, 0.2)]);
    puff.Lifetime = new NumberRange(0.6, 1.3);
    puff.Speed = new NumberRange(8, 20);
    puff.SpreadAngle = new Vector2(180, 180);
    puff.Acceleration = new Vector3(0, -32, 0);
    puff.Rotation = new NumberRange(0, 360);
    puff.RotSpeed = new NumberRange(-260, 260);
    puff.Rate = 0;
    puff.Parent = this.body;
    puff.Emit(45);
    Debris.AddItem(puff, 2);
  }

  step(dt: number): void {
    const down = !this.up();
    if (!down && this.knock <= 0) return;
    this.knock = math.max(0, this.knock - dt * 5);
    this.lie = down ? math.min(1, this.lie + dt * 2.6) : 0;
    const fall = this.lie * this.lie;
    this.model.PivotTo(this.rest.mul(CFrame.Angles(fall * 1.5 + this.knock * 0.14, 0, 0)));
  }
}

const SHEETS = 6;
/** The light the coach sends you to: a soft gold column with motes rising in it. */
class Light {
  private readonly holder: Part;
  private readonly beams: Beam[] = [];
  private readonly motes: ParticleEmitter;
  private readonly glow: PointLight;
  private shown = false;
  private near = -1;

  constructor(parent: Instance) {
    this.holder = solid(parent, new CFrame(), Vector3.one);
    this.holder.CanCollide = false;
    const low = new Instance('Attachment', this.holder);
    const high = new Instance('Attachment', this.holder);
    high.Position = new Vector3(0, 26, 0);
    // Thin sheets one inside the next, so it's brightest in the middle with no hard edge.
    for (let i = 0; i < SHEETS; i++) {
      const width = 6.6 * (1 - i / SHEETS);
      const b = new Instance('Beam');
      b.Attachment0 = low;
      b.Attachment1 = high;
      b.Width0 = width;
      b.Width1 = width * 0.7;
      b.FaceCamera = true;
      b.LightEmission = 0.8;
      b.LightInfluence = 0;
      b.Color = new ColorSequence(rgb(255, 220, 120));
      b.Enabled = false;
      b.Parent = this.holder;
      this.beams.push(b);
    }
    const m = new Instance('ParticleEmitter');
    m.Color = new ColorSequence(rgb(255, 226, 140));
    m.LightEmission = 1;
    m.LightInfluence = 0;
    m.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0), new NumberSequenceKeypoint(0.2, 0.4), new NumberSequenceKeypoint(1, 0)]);
    m.Lifetime = new NumberRange(1.4, 2.6);
    m.Speed = new NumberRange(3, 7);
    m.SpreadAngle = new Vector2(8, 8);
    m.Rate = 16;
    m.Shape = Enum.ParticleEmitterShape.Disc;
    m.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
    m.Enabled = false;
    m.Parent = low;
    this.motes = m;
    const g = new Instance('PointLight');
    g.Color = rgb(255, 206, 110);
    g.Range = 18;
    g.Brightness = 1.4;
    g.Enabled = false;
    g.Parent = low;
    this.glow = g;
  }

  set(at: Vector3 | undefined): void {
    const on = at !== undefined;
    if (at) {
      this.holder.CFrame = new CFrame(at);
      // Thinner as you walk into it, so it never fills the view.
      const eye = Workspace.CurrentCamera?.CFrame.Position.sub(at) ?? Vector3.zero;
      const near = math.floor(math.clamp((new Vector3(eye.X, 0, eye.Z).Magnitude - 7) / 14, 0.15, 1) * 10 + 0.5) / 10;
      if (near !== this.near) {
        this.near = near;
        const see = 1 - 0.17 * near;
        for (const b of this.beams) b.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, see), new NumberSequenceKeypoint(0.5, 1 - (1 - see) * 0.55), new NumberSequenceKeypoint(1, 1)]);
      }
    }
    if (on === this.shown) return;
    this.shown = on;
    for (const b of this.beams) b.Enabled = on;
    this.motes.Enabled = on;
    this.glow.Enabled = on;
  }
}

let home: Model | undefined;

/** A light for the coach to stand in a match, where there is no yard. */
let matchLight: Light | undefined;
/** `column`: the light itself too, not only the marker on the screen. */
export function guideLight(at: Vector3 | undefined, column = true): void {
  yardStatus.light = at;
  if (!matchLight) {
    if (!at) return;
    matchLight = new Light(Workspace);
  }
  matchLight.set(column ? at : undefined);
}

/** Where on the yard a spot is, in the world. */
let frame = new CFrame();
export function yardSpot(at: { x: number; z: number }, y = 0): Vector3 {
  return frame.mul(new Vector3(at.x, y, at.z));
}

/** The nearest scarecrow still up, for the light to hang over. */
let standing: Crow[] = [];
export function nextCrow(): Vector3 | undefined {
  return standing.find((c) => c.up())?.head.Position;
}

/** The player, in the yard's own frame. */
export function yardPlace(root: BasePart): Vector3 {
  return frame.PointToObjectSpace(root.Position);
}

function build(): Crow[] {
  const said = matchState().GetAttribute('biome');
  const season = typeIs(said, 'string') ? said : 'autumn';
  layGround(season, frame);
  const gold = rgb(226, 160, 52);
  const m = buildSet({ season, plain: perf().lights <= 6, frame, sides: [gold, gold] });
  m.Name = 'PracticeYard';
  const put = (name: string, x: number, y: number, z: number, turn = 0, scale = 1) => art(m, name, new CFrame(x, y, z).mul(CFrame.Angles(0, turn, 0)), { teamcloth: gold }, scale, 1, [], frame);
  // Something solid under the ground, in case streaming takes the painted ground away for a moment.
  solid(m, frame.mul(new CFrame(0, -2.6, -30)), new Vector3(260, 4, 260));
  // Round the edge, where the fences and trees are, and over the top.
  const deep = YARD.front - YARD.back;
  const mid = (YARD.front + YARD.back) / 2;
  for (const s of [-1, 1]) solid(m, frame.mul(new CFrame(s * (YARD.half + 2), YARD.top / 2, mid)), new Vector3(4, YARD.top + 8, deep + 8));
  for (const z of [YARD.front + 2, YARD.back - 2]) solid(m, frame.mul(new CFrame(0, YARD.top / 2, z)), new Vector3(YARD.half * 2 + 8, YARD.top + 8, 4));
  solid(m, frame.mul(new CFrame(0, YARD.top + 2, mid)), new Vector3(YARD.half * 2 + 8, 4, deep + 8));
  // The way in: two poles with bunting between them to slide under.
  for (const s of [-1, 1]) put('basepole', s * 11, 0, 5);
  art(m, 'bunting', new CFrame(0, 11.5, 5), { teamcloth: gold }, 1.9, 1, [], frame);
  // The bales to hop.
  const hay = YARD.hay;
  const gap = 4.6;
  strawRow(m, hay.x, hay.z, math.floor(hay.w / gap), gap, hay.h, frame);
  solid(m, frame.mul(new CFrame(hay.x, hay.h / 2 - 0.1, hay.z)), new Vector3(hay.w, hay.h, 3), true);
  // The stack to fly up, bales laid like bricks.
  const st = YARD.stack;
  const rows = math.floor(st.h / 2.7 + 0.5);
  for (let r = 0; r < rows; r++)
    for (let d = 0; d < 3; d++) {
      const n = 3;
      for (let i = 0; i < n; i++)
        art(m, 'bale', new CFrame(st.x + (i - (n - 1) / 2) * gap + (r % 2 === 0 ? 0.5 : -0.5), r * 2.7 + 1.35, st.z + (d - 1) * 3.2).mul(CFrame.Angles(0, (r + i + d) % 2 === 0 ? 0 : math.pi, 0)), undefined, 1, 1, [], frame);
    }
  solid(m, frame.mul(new CFrame(st.x, st.h / 2, st.z)), new Vector3(st.w, st.h, st.d), true);
  const crows = YARD.crows.map((c, i) => new Crow(m, frame, i, c.x, c.z));
  m.Parent = Workspace;
  home = m;
  return crows;
}

/** Into the yard. `after` runs once they're done with it, or have skipped it. */
export function enterYard(after: () => void): void {
  if (yardStatus.on || home) return;
  yardStatus.coming = true;
  yardStatus.downs = 0;
  yardStatus.light = undefined;
  const links: RBXScriptConnection[] = [];
  let crows: Crow[] = [];
  let left = false;

  const leave = () => {
    if (left) return;
    left = true;
    yardStatus.leave = undefined;
    yardStatus.on = false;
    yardStatus.coming = false;
    guideLight(undefined);
    weaponStatus.onLand = undefined;
    for (const l of links) l.Disconnect();
    filmSky(undefined);
    remote('Train').FireServer('stop');
    home?.Destroy();
    home = undefined;
    standing = [];
    after();
  };
  yardStatus.leave = leave;

  // Our own shots land here and nowhere else: the server knows nothing of the scarecrows.
  weaponStatus.onLand = (at: Vector3, def: WeaponDef, struck?: Instance) => {
    for (const c of crows) {
      if (!c.up()) continue;
      const direct = struck !== undefined && (struck === c.body || struck === c.head);
      let hurt = direct ? strawDamage(def.directDamage, 1) * (struck === c.head ? 1.5 : 1) : 0;
      if (def.splashRadius > 0) hurt += splashAt(def, c.body.Position.sub(at).Magnitude);
      c.take(hurt);
    }
  };

  remote('Train').FireServer('start');
  task.spawn(() => {
    const since = os.clock();
    // The plot, then the body the server stands in it.
    let root: BasePart | undefined;
    while (!left && os.clock() - since < 10) {
      const plot = player.GetAttribute(YARD_ATTR);
      if (typeIs(plot, 'number')) {
        if (!home) {
          const p = plotAt(plot);
          frame = new CFrame(p.x, p.y, p.z).mul(CFrame.Angles(0, math.rad(YARD_TURN), 0));
          filmSky({ hour: GOLDEN, focus: 70 });
          crows = build();
          standing = crows;
        }
        root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
        if (root && player.GetAttribute('Armed') !== undefined) break;
      }
      task.wait();
    }
    if (left) return;
    // No answer: straight on rather than a black screen.
    if (!root || !home) return leave();
    remote('Train').FireServer('go');
    yardStatus.on = true;
    let check = 0;
    links.push(
      RunService.Heartbeat.Connect((dt) => {
        for (const c of crows) c.step(dt);
        check -= dt;
        if (check > 0) return;
        check = 0.2;
        if (!groundUp(frame)) layGround(typeIs(matchState().GetAttribute('biome'), 'string') ? (matchState().GetAttribute('biome') as string) : 'autumn', frame);
        const r = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
        // Out of the yard somehow: back to the start of it.
        if (r && yardPlace(r).Y < -12) r.CFrame = new CFrame(yardSpot(YARD.start, 4)).mul(frame.Rotation);
      }),
      player.GetAttributeChangedSignal(YARD_ATTR).Connect(() => {
        if (player.GetAttribute(YARD_ATTR) === undefined) leave();
      }),
    );
  });
}
