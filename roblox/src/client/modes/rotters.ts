import { Players, RunService, Workspace } from '@rbxts/services';
import { remote } from 'shared/net';
import { WAVES } from 'shared/horde';
import { PAD_R, TOP_Y } from 'shared/mountain';
import { C, DISPLAY, BODY, guiOf, isPhone, make, plate, screen } from '../ui/style';
import { qualityLevel } from '../fxbudget';
import { modeId, num, state } from './kit';

/**
 * Last Chopper Out on this client (phase 1): draws every Rotter from the server's snapshots, the
 * kill bursts, the rescue chopper and the wave panel. Rotters are plain-part stand-ins for now
 * (a rotten pig standing up, arms out, glowing eyes): the light models come in phase 2.
 *
 * Each snapshot (ten a second) gives every Rotter's place; between them each one glides from
 * where it is drawn to where it was last reported, so the crowd moves smoothly. Rotters far from
 * the camera are posed every third frame. All parts move with one BulkMoveTo a frame.
 *
 * Studio: with the Workspace attribute HordeTest set, the Output gets how many are drawn and the
 * frame rate every 5 seconds.
 */
const SNAPSHOT_SECONDS = 0.1;
const FAR = 220;
/** Past this, only the body, head and glowing eyes are drawn (plan 2.03): limbs are lost at that size. */
const OUTLINE = 300;
/** Parts drawn for an outline Rotter. */
const OUTLINE_PARTS = [0, 2, 6, 7];

/**
 * How many Rotters this device draws at once, nearest first (plan 2.05). The server sends them
 * all; a weaker device leaves the farthest undrawn. Phones start at 60 until one is measured.
 * Studio: Workspace HordeDrawCap overrides it.
 */
function drawCap(): number {
  const set = RunService.IsStudio() ? Workspace.GetAttribute('HordeDrawCap') : undefined;
  if (typeIs(set, 'number') && set > 0) return set;
  const level = qualityLevel();
  return isPhone() ? math.clamp(30 + level * 8, 40, 60) : math.clamp(40 + level * 16, 80, 200);
}
const HIDDEN = new CFrame(0, -5000, 0);

const SKIN = Color3.fromRGB(156, 138, 124);
const MOSS = Color3.fromRGB(92, 120, 64);
const DARK = Color3.fromRGB(70, 58, 52);
const EYE = Color3.fromRGB(182, 240, 80);

interface Body {
  model: Model;
  parts: BasePart[];
  /** Each part's place on the body, from the feet, before the pose. */
  rest: CFrame[];
}

interface Drawn {
  body: Body;
  from: Vector3;
  to: Vector3;
  yawFrom: number;
  yawTo: number;
  t0: number;
  attacking: boolean;
  /** Walk cycle, radians. */
  phase: number;
  pos: Vector3;
  yaw: number;
  seen: number;
  /** How it is drawn now: 'full', 'outline' (far), or 'off' (over this device's cap). */
  look: 'full' | 'outline' | 'off';
  /** The look its parts were last placed for (a change re-places all of them). */
  hiddenLook?: 'full' | 'outline' | 'off';
}

// Part roles, in the order rest[] and parts[] hold them.
const TORSO = 0;
const BELLY = 1;
const HEAD = 2;
const SNOUT = 3;
const EAR_L = 4;
const EAR_R = 5;
const EYE_L = 6;
const EYE_R = 7;
const ARM_L = 8;
const ARM_R = 9;
const LEG_L = 10;
const LEG_R = 11;

function piece(model: Model, size: Vector3, color: Color3, material: Enum.Material = Enum.Material.SmoothPlastic, shape?: Enum.PartType): BasePart {
  const p = new Instance('Part');
  p.Size = size;
  p.Color = color;
  p.Material = material;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.TopSurface = Enum.SurfaceType.Smooth;
  p.BottomSurface = Enum.SurfaceType.Smooth;
  if (shape) p.Shape = shape;
  p.CFrame = HIDDEN;
  p.Parent = model;
  return p;
}

function newBody(folder: Instance): Body {
  const model = new Instance('Model');
  model.Name = 'Rotter';
  const parts: BasePart[] = [];
  const rest: CFrame[] = [];
  const add = (p: BasePart, at: CFrame) => {
    parts.push(p);
    rest.push(at);
  };
  // Forward is -Z. Feet at 0.
  add(piece(model, new Vector3(2.7, 2.8, 1.9), SKIN), new CFrame(0, 3.1, 0).mul(CFrame.Angles(math.rad(-12), 0, 0)));
  add(piece(model, new Vector3(1.8, 1.6, 0.4), MOSS, Enum.Material.Grass), new CFrame(0.3, 2.8, -0.95));
  add(piece(model, new Vector3(2.2, 2, 2.1), SKIN, Enum.Material.SmoothPlastic, Enum.PartType.Ball), new CFrame(0, 5.1, -0.5));
  add(piece(model, new Vector3(0.5, 1, 1), DARK, Enum.Material.SmoothPlastic, Enum.PartType.Cylinder), new CFrame(0, 4.9, -1.65).mul(CFrame.Angles(0, math.rad(90), 0)));
  add(piece(model, new Vector3(0.25, 0.9, 0.7), DARK), new CFrame(-0.85, 6.1, -0.3).mul(CFrame.Angles(0, 0, math.rad(30))));
  add(piece(model, new Vector3(0.25, 0.9, 0.7), DARK), new CFrame(0.85, 5.95, -0.3).mul(CFrame.Angles(0, 0, math.rad(-55))));
  add(piece(model, new Vector3(0.38, 0.38, 0.38), EYE, Enum.Material.Neon, Enum.PartType.Ball), new CFrame(-0.5, 5.45, -1.45));
  add(piece(model, new Vector3(0.32, 0.32, 0.32), EYE, Enum.Material.Neon, Enum.PartType.Ball), new CFrame(0.5, 5.4, -1.45));
  add(piece(model, new Vector3(0.6, 0.6, 2.4), SKIN), new CFrame(-1.6, 4, -1.1));
  add(piece(model, new Vector3(0.6, 0.6, 2.4), MOSS, Enum.Material.Grass), new CFrame(1.6, 3.9, -1.1));
  add(piece(model, new Vector3(0.85, 1.9, 0.85), DARK), new CFrame(-0.7, 0.95, 0));
  add(piece(model, new Vector3(0.85, 1.9, 0.85), DARK), new CFrame(0.7, 0.95, 0));
  model.Parent = folder;
  return { model, parts, rest };
}

/** The part frames for one Rotter this frame. */
function pose(d: Drawn, out: CFrame[], k: number, now: number): void {
  const base = new CFrame(d.pos).mul(CFrame.Angles(0, -d.yaw - math.pi / 2, 0));
  const swing = math.sin(d.phase) * 0.55;
  const sway = math.sin(d.phase * 0.5) * 0.08;
  const rest = d.body.rest;
  // The body lurches side to side and dips with each step.
  const torso = base.mul(new CFrame(0, math.abs(math.sin(d.phase)) * 0.18, 0)).mul(CFrame.Angles(0, 0, sway));
  const lunge = d.attacking ? math.max(0, math.sin(now * 9)) : 0;
  out[k + TORSO] = torso.mul(rest[TORSO]).mul(CFrame.Angles(math.rad(-10) * lunge, 0, 0));
  out[k + BELLY] = torso.mul(rest[BELLY]);
  const head = torso.mul(new CFrame(0, 0, -0.6 * lunge)).mul(CFrame.Angles(math.sin(d.phase * 0.5 + 1) * 0.12, 0, math.sin(d.phase * 0.35) * 0.18));
  for (const i of [HEAD, SNOUT, EAR_L, EAR_R, EYE_L, EYE_R]) out[k + i] = head.mul(rest[i]);
  // Arms reach out and paw: faster and higher when it is hitting something.
  const paw = d.attacking ? math.sin(now * 12) * 0.7 : math.sin(d.phase + 1.2) * 0.12;
  out[k + ARM_L] = torso.mul(new CFrame(-1.6, 4, 0)).mul(CFrame.Angles(paw, 0, 0)).mul(new CFrame(0, 0, -1.1));
  out[k + ARM_R] = torso.mul(new CFrame(1.6, 3.9, 0)).mul(CFrame.Angles(-paw * 0.8, 0, 0)).mul(new CFrame(0, 0, -1.1));
  out[k + LEG_L] = base.mul(new CFrame(-0.7, 1.9, 0)).mul(CFrame.Angles(swing, 0, 0)).mul(new CFrame(0, -0.95, 0));
  out[k + LEG_R] = base.mul(new CFrame(0.7, 1.9, 0)).mul(CFrame.Angles(-swing, 0, 0)).mul(new CFrame(0, -0.95, 0));
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (math.pi * 2);
  if (d > math.pi) d -= math.pi * 2;
  if (d < -math.pi) d += math.pi * 2;
  return a + d * t;
}

// ---------------------------------------------------------------- kill bursts

interface Bit {
  part: BasePart;
  v: Vector3;
  spin: Vector3;
  age: number;
  life: number;
}

const bits: Bit[] = [];

/** A Rotter goes down in a puff of green spores and clods of compost. */
function burst(folder: Instance, at: Vector3): void {
  for (let i = 0; i < 9; i++) {
    const spore = i < 4;
    const p = new Instance('Part');
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    p.Material = spore ? Enum.Material.Neon : Enum.Material.Ground;
    p.Color = spore ? Color3.fromRGB(150, 210, 70) : i % 2 === 0 ? Color3.fromRGB(86, 64, 44) : Color3.fromRGB(96, 116, 60);
    p.Shape = spore ? Enum.PartType.Ball : Enum.PartType.Block;
    const s = spore ? math.random() * 0.8 + 0.6 : math.random() * 0.6 + 0.35;
    p.Size = new Vector3(s, s, s);
    p.Transparency = spore ? 0.35 : 0;
    p.CFrame = new CFrame(at.add(new Vector3(math.random() - 0.5, math.random() * 2 - 1, math.random() - 0.5)));
    p.Parent = folder;
    const a = math.random() * math.pi * 2;
    const out = spore ? 6 : 14;
    bits.push({
      part: p,
      v: new Vector3(math.cos(a) * out * math.random(), spore ? 4 + math.random() * 4 : 12 + math.random() * 10, math.sin(a) * out * math.random()),
      spin: new Vector3(math.random() * 8, math.random() * 8, math.random() * 8),
      age: 0,
      life: spore ? 1.1 : 0.9,
    });
  }
}

function stepBits(dt: number): void {
  for (let i = bits.size() - 1; i >= 0; i--) {
    const b = bits[i];
    b.age += dt;
    if (b.age >= b.life) {
      b.part.Destroy();
      bits.remove(i);
      continue;
    }
    const spore = b.part.Material === Enum.Material.Neon;
    b.v = b.v.add(new Vector3(0, spore ? 2 : -70, 0).mul(dt));
    b.part.CFrame = b.part.CFrame.add(b.v.mul(dt)).mul(CFrame.Angles(b.spin.X * dt, b.spin.Y * dt, b.spin.Z * dt));
    if (spore) {
      b.part.Size = b.part.Size.mul(1 + dt * 1.6);
      b.part.Transparency = 0.35 + 0.65 * (b.age / b.life);
    }
  }
}

// ---------------------------------------------------------------- the rescue chopper

interface Chopper {
  model: Model;
  parts: BasePart[];
  rest: CFrame[];
  rotor: number[];
  tail: number[];
  blink: BasePart;
}

/** Within this many studs of the chopper (across the ground), it turns see-through. */
const CHOPPER_SEE_THROUGH = 24;
let chopperFade = 0;

function newChopper(folder: Instance): Chopper {
  const model = new Instance('Model');
  model.Name = 'RescueChopper';
  const parts: BasePart[] = [];
  const rest: CFrame[] = [];
  const rotor: number[] = [];
  const tail: number[] = [];
  const add = (p: BasePart, at: CFrame) => {
    parts.push(p);
    rest.push(at);
    return parts.size() - 1;
  };
  // A rescue chopper: white with a red band, so it reads at night (playtest: olive was a black shape).
  const olive = Color3.fromRGB(232, 232, 226);
  const steel = Color3.fromRGB(120, 124, 128);
  // Forward is -Z; the skids' bottom at 0.
  add(piece(model, new Vector3(6.4, 5.6, 13), olive), new CFrame(0, 4.6, 0));
  add(piece(model, new Vector3(6, 4, 4), Color3.fromRGB(40, 54, 62), Enum.Material.Glass), new CFrame(0, 5.2, -7.4));
  add(piece(model, new Vector3(1.6, 1.8, 14), olive), new CFrame(0, 5.8, 13));
  add(piece(model, new Vector3(0.5, 4, 2.4), Color3.fromRGB(200, 44, 36)), new CFrame(0, 7.4, 19.6));
  add(piece(model, new Vector3(6.5, 1.2, 13.1), Color3.fromRGB(200, 44, 36)), new CFrame(0, 3.4, 0));
  add(piece(model, new Vector3(1.2, 1.2, 1.2), steel, Enum.Material.Metal), new CFrame(0, 7.9, 0));
  for (const side of [-1, 1]) {
    add(piece(model, new Vector3(0.4, 0.4, 14), steel, Enum.Material.Metal), new CFrame(side * 3.2, 0.2, -0.5));
    add(piece(model, new Vector3(0.3, 2, 0.3), steel, Enum.Material.Metal), new CFrame(side * 3.2, 1.2, -3.5));
    add(piece(model, new Vector3(0.3, 2, 0.3), steel, Enum.Material.Metal), new CFrame(side * 3.2, 1.2, 3));
  }
  // A hay-yellow panel on each side, and green and red running lights.
  for (const side of [-1, 1]) add(piece(model, new Vector3(0.1, 2.2, 3.4), C.hay), new CFrame(side * 3.25, 5.4, 1));
  add(piece(model, new Vector3(0.5, 0.5, 0.5), Color3.fromRGB(80, 255, 110), Enum.Material.Neon, Enum.PartType.Ball), new CFrame(3.3, 3.2, -5.6));
  add(piece(model, new Vector3(0.5, 0.5, 0.5), Color3.fromRGB(255, 70, 60), Enum.Material.Neon, Enum.PartType.Ball), new CFrame(-3.3, 3.2, -5.6));
  for (const angle of [0, math.pi / 2]) rotor.push(add(piece(model, new Vector3(1, 0.2, 34), steel, Enum.Material.Metal), new CFrame(0, 8.6, 0).mul(CFrame.Angles(0, angle, 0))));
  for (const angle of [0, math.pi / 2]) tail.push(add(piece(model, new Vector3(0.2, 5, 0.6), steel, Enum.Material.Metal), new CFrame(0.45, 7.4, 20).mul(CFrame.Angles(angle, 0, 0))));
  const blink = piece(model, new Vector3(0.6, 0.6, 0.6), Color3.fromRGB(255, 60, 40), Enum.Material.Neon, Enum.PartType.Ball);
  add(blink, new CFrame(0, 9.6, 20.4));
  const lamp = piece(model, new Vector3(1.2, 0.6, 1.2), Color3.fromRGB(255, 248, 220), Enum.Material.Neon);
  add(lamp, new CFrame(0, 1.6, -5));
  const search = new Instance('SpotLight');
  search.Face = Enum.NormalId.Bottom;
  search.Angle = 40;
  search.Range = 120;
  search.Brightness = 8;
  search.Shadows = false;
  search.Color = Color3.fromRGB(255, 246, 220);
  search.Parent = lamp;
  const cabin = new Instance('PointLight');
  cabin.Range = 18;
  cabin.Brightness = 1.2;
  cabin.Color = Color3.fromRGB(255, 230, 190);
  cabin.Parent = parts[0];
  model.Parent = folder;
  return { model, parts, rest, rotor, tail, blink };
}

function smooth(t: number): number {
  const c = math.clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/** Where the chopper is at server time `now`, and which way it faces, from the rescue times. */
function chopperPlace(now: number, land: number, lift: number | undefined, from: Vector3): [Vector3, Vector3] | undefined {
  const pad = new Vector3(0, TOP_Y + 0.6, 0);
  const hover = new Vector3(0, TOP_Y + 36, 0);
  const far = from.Unit.mul(1500).add(new Vector3(0, TOP_Y + 280, 0));
  const toPad = new Vector3(-from.X, 0, -from.Z).Unit;
  if (lift !== undefined && now >= lift) {
    const t = now - lift;
    if (t > 16) return undefined;
    // Straight up, then away and climbing, the way it came in reverse.
    const up = pad.Lerp(hover, smooth(t / 4));
    const away = math.max(0, t - 3);
    return [up.add(toPad.mul(away * away * 4)).add(new Vector3(0, away * 6, 0)), toPad];
  }
  const left = land - now;
  if (left > 40) return undefined;
  if (left > 8) return [far.Lerp(hover, smooth(1 - (left - 8) / 32)), toPad];
  if (left > 0) return [hover.Lerp(pad, smooth(1 - left / 8)), toPad];
  return [pad, toPad];
}

// ---------------------------------------------------------------- the wave panel

interface Panel {
  gui: ScreenGui;
  head: TextLabel;
  line: TextLabel;
  fence: TextLabel;
}

function newPanel(): Panel {
  // Laid out and scaled like the rest of the HUD, so it lines up with the round map.
  const canvas = screen('HordeHud', 4);
  const gui = guiOf(canvas);
  gui.Enabled = false;
  // To the right of the round map, level with its top (playtest: it covered the map).
  const phone = isPhone();
  const f = plate(canvas, { AnchorPoint: new Vector2(0, 0), Position: phone ? UDim2.fromOffset(134, 112) : UDim2.fromOffset(180, 60), Size: UDim2.fromOffset(phone ? 210 : 260, 72) }, Color3.fromRGB(150, 210, 70));
  const label = (y: number, h: number, font: Enum.Font, size: number, color: Color3) =>
    make('TextLabel', {
      BackgroundTransparency: 1, Font: font, TextSize: size, TextColor3: color, Text: '',
      Position: UDim2.fromOffset(14, y), Size: new UDim2(1, -24, 0, h), TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 3,
      // Never past the plate's edge (playtest): shrink to fit, then cut short.
      TextScaled: false, TextTruncate: Enum.TextTruncate.AtEnd,
    }, f);
  const head = label(5, 24, DISPLAY, phone ? 18 : 20, C.light);
  const line = label(29, 18, BODY, phone ? 13 : 15, C.light);
  const fence = label(48, 18, BODY, phone ? 13 : 14, C.muted);
  for (const l of [head, line, fence]) make('UITextSizeConstraint', { MinTextSize: 10, MaxTextSize: l.TextSize }, l);
  return { gui, head, line, fence };
}

/** "First wave in 0:12"; at the very end the server is a moment behind, so it reads "any second". */
function inTime(what: string, seconds: number): string {
  return seconds <= 0.5 ? `${what} any second` : `${what} in ${clock(seconds)}`;
}

function clock(seconds: number): string {
  const s = math.max(0, math.ceil(seconds));
  return `${math.floor(s / 60)}:${'%02d'.format(s % 60)}`;
}

function showPanel(p: Panel): void {
  const on = modeId() === 'zombie_survival' && state.GetAttribute('phase') === 'live' && state.GetAttribute('hordePhase') !== undefined;
  p.gui.Enabled = on;
  if (!on) return;
  const phase = tostring(state.GetAttribute('hordePhase'));
  const now = Workspace.GetServerTimeNow();
  const ends = num('hordeEnds') - now;
  const wave = num('hordeWave');
  const waves = num('hordeWaves', WAVES.size());
  const left = num('hordeLeft');
  const lives = num('lives');
  // Not before the server has said (playtest: "0:00" and "0 lives" flashed as the match began).
  if (state.GetAttribute('lives') === undefined || state.GetAttribute('hordeEnds') === undefined) {
    p.gui.Enabled = false;
    return;
  }
  p.fence.Text = `Fence ${num('fenceUp')} of 20 standing  ·  ${lives} ${lives === 1 ? 'life' : 'lives'} left`;
  if (phase === 'setup') {
    p.head.Text = 'Get ready';
    p.line.Text = inTime('First wave', ends);
  } else if (phase === 'wave') {
    p.head.Text = `Wave ${wave} of ${waves}`;
    p.line.Text = `${left} Rotters left`;
  } else if (phase === 'break') {
    // Only "held" when they're all down (playtest: "held" with 16 still climbing).
    p.head.Text = left > 0 ? `Wave ${wave} over` : `Wave ${wave} held`;
    p.line.Text = inTime('Next wave', ends);
  } else if (phase === 'inbound') {
    p.head.Text = 'Chopper inbound';
    p.line.Text = `${inTime('Lands', num('chopperLand') - now)}: hold on!`;
  } else if (phase === 'landed') {
    p.head.Text = onPad() ? "You're on the pad!" : 'Get on the pad!';
    p.line.Text = inTime('Lifting off', num('chopperLift') - now);
  } else if (phase === 'test') {
    p.head.Text = 'Rotter test';
    p.line.Text = `${left} on the hill`;
  } else {
    // Your own result, not the team's (playtest: "Rescued!" when left behind).
    const mine = Players.LocalPlayer.GetAttribute('Rescued');
    p.head.Text = mine === true ? 'Rescued!' : mine === false ? 'Left behind!' : 'The chopper has gone';
    p.line.Text = mine === true ? 'You made it off the hill' : mine === false ? 'You missed the chopper' : '';
  }
}

/** Whether you're standing on the helipad, where the chopper takes you. */
export function onPad(): boolean {
  const at = (Players.LocalPlayer.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined)?.Position;
  return at !== undefined && at.X * at.X + at.Z * at.Z < (PAD_R + 4) ** 2 && math.abs(at.Y - TOP_Y) < 14;
}

// ---------------------------------------------------------------- start

/** The Rotters this client is drawing, for the minimap. */
let shown: Map<number, Drawn> | undefined;

/** Where each drawn Rotter is now. */
export function rotterSpots(): Vector3[] {
  const out: Vector3[] = [];
  if (shown) for (const [, d] of shown) out.push(d.pos);
  return out;
}

export function startRotters(): void {
  const folder = new Instance('Folder');
  folder.Name = 'Rotters';
  folder.Parent = Workspace;
  const drawn = new Map<number, Drawn>();
  shown = drawn;
  const pool: Body[] = [];
  let panel: Panel | undefined;
  let chopper: Chopper | undefined;
  let frame = 0;
  let statClock = 0;
  let frames = 0;
  let drawCost = 0;

  const release = (id: number) => {
    const d = drawn.get(id);
    if (!d) return;
    drawn.delete(id);
    for (const p of d.body.parts) p.CFrame = HIDDEN;
    pool.push(d.body);
  };

  remote('Horde').OnClientEvent.Connect((b: unknown) => {
    if (!typeIs(b, 'buffer') || buffer.len(b) < 2) return;
    const n = buffer.readu16(b, 0);
    if (buffer.len(b) < 2 + n * 11) return;
    const now = os.clock();
    const stamp = now;
    for (let i = 0; i < n; i++) {
      const o = 2 + i * 11;
      const id = buffer.readu16(b, o);
      const at = new Vector3(buffer.readi16(b, o + 2) / 4, buffer.readi16(b, o + 4) / 4, buffer.readi16(b, o + 6) / 4);
      const yaw = (buffer.readu8(b, o + 8) / 256) * math.pi * 2;
      const flags = buffer.readu8(b, o + 9);
      let d = drawn.get(id);
      if (!d) {
        const body = pool.pop() ?? newBody(folder);
        d = { body, from: at, to: at, yawFrom: yaw, yawTo: yaw, t0: now, attacking: false, phase: math.random() * 6, pos: at, yaw, seen: stamp, look: 'full' };
        drawn.set(id, d);
      } else {
        d.from = d.pos;
        d.yawFrom = d.yaw;
        d.to = at;
        d.yawTo = yaw;
        d.t0 = now;
      }
      d.attacking = flags % 2 === 1;
      d.seen = stamp;
    }
    // Anything not in this snapshot has gone (killed, or the round ended).
    const gone: number[] = [];
    for (const [id, d] of drawn) if (d.seen !== stamp) gone.push(id);
    for (const id of gone) release(id);
  });

  remote('HordeDie').OnClientEvent.Connect((id: unknown, at: unknown) => {
    if (typeIs(id, 'number')) release(id);
    if (typeIs(at, 'Vector3')) burst(folder, at);
  });

  const parts: BasePart[] = [];
  const frames_: CFrame[] = [];
  const scratch: CFrame[] = [];
  RunService.RenderStepped.Connect((dt) => {
    const t0 = os.clock();
    frame++;
    const cam = Workspace.CurrentCamera?.CFrame.Position ?? Vector3.zero;
    parts.clear();
    frames_.clear();
    const now = os.clock();
    // Every half second: which are near enough to draw at all on this device.
    if (frame % 30 === 0) {
      const cap = drawCap();
      const all: [number, Drawn][] = [];
      for (const [, d] of drawn) all.push([d.pos.sub(cam).Magnitude, d]);
      if (all.size() > cap) {
        all.sort((a, b) => a[0] < b[0]);
        for (let i = 0; i < all.size(); i++) if (i >= cap) all[i][1].look = 'off';
          else if (all[i][1].look === 'off') all[i][1].look = 'full';
      } else for (const [, d] of all) if (d.look === 'off') d.look = 'full';
    }
    for (const [id, d] of drawn) {
      const t = math.min((now - d.t0) / SNAPSHOT_SECONDS, 1.25);
      const was = d.pos;
      d.pos = d.from.Lerp(d.to, t);
      d.yaw = lerpAngle(d.yawFrom, d.yawTo, math.min(t, 1));
      const moved = new Vector2(d.pos.X - was.X, d.pos.Z - was.Z).Magnitude;
      d.phase += moved * 0.9 + (d.attacking ? dt * 2 : 0);
      const away = d.pos.sub(cam).Magnitude;
      const want = d.look === 'off' ? 'off' : away > OUTLINE ? 'outline' : 'full';
      const changed = want !== d.look || d.hiddenLook !== want;
      d.look = want;
      if (want === 'off') {
        // Parked out of sight once, then left alone.
        if (changed) {
          d.hiddenLook = want;
          for (const p of d.body.parts) {
            parts.push(p);
            frames_.push(HIDDEN);
          }
        }
        continue;
      }
      // Far ones are posed every third frame.
      if (!changed && away > FAR && (frame + id) % 3 !== 0) continue;
      d.hiddenLook = want;
      pose(d, scratch, 0, now);
      d.body.parts.forEach((p, i) => {
        if (want === 'outline' && !OUTLINE_PARTS.includes(i)) {
          // Limbs park out of sight when it turns to an outline, and stay there.
          if (changed) {
            parts.push(p);
            frames_.push(HIDDEN);
          }
          return;
        }
        parts.push(p);
        frames_.push(scratch[i]);
      });
    }
    if (parts.size() > 0) Workspace.BulkMoveTo(parts, frames_, Enum.BulkMoveMode.FireCFrameChanged);
    stepBits(dt);

    // The chopper, from the rescue times.
    const land = state.GetAttribute('chopperLand');
    const lift = state.GetAttribute('chopperLift');
    const place = typeIs(land, 'number') ? chopperPlace(Workspace.GetServerTimeNow(), land, typeIs(lift, 'number') ? lift : undefined, approach()) : undefined;
    if (place) {
      chopper = chopper ?? newChopper(folder);
      const [pos, facing] = place;
      const base = CFrame.lookAt(pos, pos.add(facing));
      const spin = now * 26;
      const out: CFrame[] = [];
      chopper.parts.forEach((_, i) => {
        let at = base.mul(chopper!.rest[i]);
        if (chopper!.rotor.includes(i)) at = base.mul(new CFrame(0, 8.6, 0)).mul(CFrame.Angles(0, spin + (i === chopper!.rotor[0] ? 0 : math.pi / 2), 0));
        if (chopper!.tail.includes(i)) at = base.mul(new CFrame(0.45, 7.4, 20)).mul(CFrame.Angles(spin * 1.6 + (i === chopper!.tail[0] ? 0 : math.pi / 2), 0, 0));
        out.push(at);
      });
      Workspace.BulkMoveTo(chopper.parts, out, Enum.BulkMoveMode.FireCFrameChanged);
      chopper.blink.Transparency = now % 1 < 0.15 ? 0 : 0.85;
      // See-through while you stand under or beside it, so your own hero stays in view (playtest).
      const me = (Players.LocalPlayer.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined)?.Position;
      const close = me !== undefined && new Vector2(me.X - pos.X, me.Z - pos.Z).Magnitude < CHOPPER_SEE_THROUGH && math.abs(me.Y - pos.Y) < 20;
      const fade = close ? 0.7 : 0;
      if (fade !== chopperFade) {
        chopperFade = fade;
        chopper.parts.forEach((p, i) => {
          if (!chopper!.rotor.includes(i) && p !== chopper!.blink) p.LocalTransparencyModifier = fade;
        });
      }
    } else if (chopper) {
      chopper.model.Destroy();
      chopper = undefined;
      chopperFade = 0;
    }

    panel = panel ?? newPanel();
    if (frame % 6 === 0) showPanel(panel);

    drawCost += os.clock() - t0;
    frames++;
    statClock += dt;
    if (statClock >= 5) {
      if (Workspace.GetAttribute('HordeTest') !== undefined && modeId() === 'zombie_survival') {
        let n = 0;
        // Drawn, not just known: those over this device's cap don't count.
        for (const [, d] of drawn) if (d.look !== 'off') n++;
        print(`[rotters] ${n} drawn, ${math.floor(frames / statClock + 0.5)} fps, drawing them ${math.floor((drawCost / frames) * 100000) / 100} ms a frame`);
      }
      statClock = 0;
      frames = 0;
      drawCost = 0;
    }
  });
}

/** The way the chopper comes in from, the same on every screen (from the round's seed). */
function approach(): Vector3 {
  const a = (num('seed') % 360) * (math.pi / 180);
  return new Vector3(math.cos(a), 0, math.sin(a));
}
