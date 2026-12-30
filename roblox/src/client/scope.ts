import { wireFor } from 'shared/ballistics';
import { WEAPONS } from 'shared/weapons';
import { remote } from 'shared/net';
import { Players, RunService, Workspace } from '@rbxts/services';
import { C, DISPLAY, LAYER, make } from './ui/style';
import { aimRay, weaponStatus } from './weapons';
import { SCOPE_FOV, scopeStatus } from './scopeState';
import { play } from './sound';
import { fighterFromPart } from 'shared/roster';

/**
 * The Pea Railgun's scope (John, Dec 2026): aim with it and the gun comes up to the eye, then
 * you look down a real scope tube. Like a sniper rifle in other shooters, it drops out after
 * every shot while the next pea goes in, and comes back up by itself if aim is still held.
 *
 * Built the way big shooters do it, in the railgun's own toy style (its scope is a chunky
 * peach tube with a teal lens):
 * - A real 3D eyepiece in front of the camera: a soft rubber eyecup, the dark inside of the
 *   tube and a lit peach rim at the far end. It is a model, so the sun lights it.
 * - Parallax: the tube sways with turning, moving and breathing while the world stays still,
 *   so a shadow crescent creeps in on one side, as when your eye isn't centred on a real scope.
 * - The eyecup sits so close it's blurred (depth of field, sky.ts), like the real thing.
 * - The glass (a screen overlay drawn exactly over the tube's far opening): a teal tint, colour
 *   fringing at the edge, a soft vignette, a glint, and an etched reticle with a green pea dot,
 *   a target ring that turns red on an enemy, and the range to whatever it's on.
 * - Scope-in: the gun rises (viewmodel.ts), then the tube comes up from below to the eye while
 *   the zoom tightens (aimarc.ts), about 0.17 seconds; out in 0.12.
 *
 * `scopeStatus.raise` (0..1) drives the gun lift, `scopeStatus.lens` (0..1) the tube, the
 * zoom, the depth of field and the crosshair stepping aside (hud.ts).
 */
export { scopeStatus } from './scopeState';

const IN_SECONDS = 0.17;
const OUT_SECONDS = 0.12;
/** The share of the way in at which the tube starts to come up. */
const LENS_FROM = 0.5;
const INK = Color3.fromRGB(8, 8, 10);
const TEAL = Color3.fromRGB(70, 205, 210);
const PEACH = Color3.fromRGB(240, 170, 120);
const RUBBER = Color3.fromRGB(20, 17, 15);
const BORE = Color3.fromRGB(11, 10, 9);
const PEA = Color3.fromRGB(150, 235, 90);
/** The lock colour: red on an enemy. */
const LOCK = Color3.fromRGB(255, 60, 40);
const GLOW_RED = Color3.fromRGB(255, 40, 30);

const ease = (x: number) => x * x * (3 - 2 * x);

function frame(parent: Instance, props: Partial<WritableInstanceProperties<Frame>>): Frame {
  return make('Frame', { BorderSizePixel: 0, ...props }, parent);
}

function round(f: GuiObject): void {
  make('UICorner', { CornerRadius: new UDim(0.5, 0) }, f);
}

// ---- The 3D eyepiece ----------------------------------------------------------------------
// Sizes are in camera space, looking down -Z, for the scoped field of view: `h(d)` is half the
// screen's height at depth d, so a radius of 1.2 h(d) sits just outside the screen's top edge.
const HALF = math.tan(math.rad(SCOPE_FOV / 2));
const h = (d: number) => d * HALF;
const SIDES = 40;
/** The eyecup, right at the eye. */
const EYE_D = 0.2;
/** The far opening: the glass. */
const FAR_D = 1;
/** The glass's radius, as a share of half the screen's height. */
const GLASS_R = 0.84;

interface Piece {
  part: BasePart;
  at: CFrame;
}

function slab(model: Model, color: Color3, at: CFrame, size: Vector3, material: Enum.Material = Enum.Material.SmoothPlastic): Piece {
  const p = make('Part', {
    Anchored: true,
    CanCollide: false,
    CanQuery: false,
    CanTouch: false,
    CastShadow: false,
    Material: material,
    Color: color,
    Size: size,
    TopSurface: Enum.SurfaceType.Smooth,
    BottomSurface: Enum.SurfaceType.Smooth,
  }, model);
  return { part: p, at };
}

/** A flat ring at depth `d`, from radius `r0` to `r1`, as `SIDES` overlapping slabs. */
function ring(model: Model, pieces: Piece[], d: number, r0: number, r1: number, color: Color3, material?: Enum.Material) {
  const w = ((2 * math.pi * r1) / SIDES) * 1.2;
  for (let i = 0; i < SIDES; i++) {
    const a = (i / SIDES) * 2 * math.pi;
    const r = (r0 + r1) / 2;
    const at = CFrame.Angles(0, 0, a).mul(new CFrame(r, 0, -d));
    pieces.push(slab(model, color, at, new Vector3(r1 - r0, w, 0.002), material));
  }
}

/** The tube's inside: slats from radius `r0` at depth `d0` out to `r1` at `d1`. */
function bore(model: Model, pieces: Piece[], d0: number, r0: number, d1: number, r1: number, color: Color3) {
  const len = math.sqrt((d1 - d0) ** 2 + (r1 - r0) ** 2);
  const w = ((2 * math.pi * math.max(r0, r1)) / SIDES) * 1.25;
  const tilt = math.atan2(r1 - r0, d1 - d0);
  for (let i = 0; i < SIDES; i++) {
    const a = (i / SIDES) * 2 * math.pi;
    const at = CFrame.Angles(0, 0, a)
      .mul(new CFrame((r0 + r1) / 2, 0, -(d0 + d1) / 2))
      .mul(CFrame.Angles(0, -tilt, 0));
    // Lit by the sun: the light glancing off the inside, blurred by the depth of field, gives
    // the warm soft surround John liked.
    pieces.push(slab(model, color, at, new Vector3(0.002, w, len)));
  }
}

function buildTube(): { model: Model; pieces: Piece[] } {
  const model = new Instance('Model');
  model.Name = 'ScopeEyepiece';
  const pieces: Piece[] = [];
  // The eyecup: soft dark rubber filling the whole screen round the tube.
  ring(model, pieces, EYE_D, 1.25 * h(EYE_D), 3.2 * h(EYE_D), RUBBER, Enum.Material.Fabric);
  // The bore, from the eyecup in to the glass, and a lit peach lip round the glass.
  bore(model, pieces, EYE_D, 1.25 * h(EYE_D), FAR_D, GLASS_R * h(FAR_D), BORE);
  // Machined ribs down the bore, catching a little light, for depth.
  for (const f of [0.3, 0.55, 0.78]) {
    const d = EYE_D + (FAR_D - EYE_D) * f;
    const rr = (1.25 * h(EYE_D) + (GLASS_R * h(FAR_D) - 1.25 * h(EYE_D)) * f) * 0.995;
    ring(model, pieces, d, rr * 0.97, rr, Color3.fromRGB(70, 52, 40));
  }
  // The peach lip just inside the end of the bore, round the glass.
  ring(model, pieces, FAR_D - 0.01, (GLASS_R - 0.05) * h(FAR_D), (GLASS_R - 0.002) * h(FAR_D), PEACH);
  return { model, pieces };
}

/** A small spring for the tube's sway. */
class Sway {
  at = Vector2.zero;
  speed = Vector2.zero;
  step(target: Vector2, dt: number): Vector2 {
    const accel = target.sub(this.at).mul(160).sub(this.speed.mul(18));
    this.speed = this.speed.add(accel.mul(dt));
    this.at = this.at.add(this.speed.mul(dt));
    return this.at;
  }
}

export function startScope(): void {
  const player = Players.LocalPlayer;
  const gui = make('ScreenGui', {
    Name: 'CluckstormScope',
    IgnoreGuiInset: true,
    ResetOnSpawn: false,
    ScreenInsets: Enum.ScreenInsets.None,
    DisplayOrder: LAYER.hud - 1,
    Enabled: false,
  }, player.WaitForChild('PlayerGui'));

  const { model: tube, pieces } = buildTube();

  // ---- The glass, drawn over the tube's far opening ----
  const lens = frame(gui, { AnchorPoint: new Vector2(0.5, 0.5), BackgroundTransparency: 1 });
  round(lens);
  const glass = frame(lens, { Size: UDim2.fromScale(1, 1), BackgroundColor3: TEAL, BackgroundTransparency: 0.9 });
  round(glass);
  make('UIGradient', {
    Rotation: 120,
    Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.55), new NumberSequenceKeypoint(0.5, 1), new NumberSequenceKeypoint(1, 0.45)]),
  }, glass);
  // A soft vignette: rings fading inward from the rim.
  const vignette: UIStroke[] = [];
  for (let i = 0; i < 14; i++) {
    const v = frame(lens, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: new UDim2(1, -i * 7, 1, -i * 7), BackgroundTransparency: 1 });
    round(v);
    vignette.push(make('UIStroke', { Color: INK, Thickness: 4, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, v));
  }
  // Colour fringing at the rim: a warm edge and a teal edge, pulled apart the further the eye is
  // off centre.
  const fringe = (color: Color3) => {
    const f = frame(lens, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1 });
    round(f);
    make('UIStroke', { Color: color, Thickness: 3, Transparency: 0.45, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, f);
    return f;
  };
  const warm = fringe(Color3.fromRGB(255, 120, 60));
  const cool = fringe(TEAL);
  // A curved glint, top left, as light catches the glass.
  const glint = frame(lens, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.28, 0.24), Size: UDim2.fromScale(0.36, 0.07), Rotation: -40, BackgroundColor3: C.cream, BackgroundTransparency: 0.82 });
  round(glint);
  make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, 0.15), new NumberSequenceKeypoint(1, 1)]) }, glint);

  // ---- The etched reticle ----
  // Anchored by its middle so it can be held on the true aim while the glass sways (see below).
  const reticle = frame(lens, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1, ZIndex: 2 });
  const RET = Color3.fromRGB(18, 16, 12);
  const line = (pos: UDim2, size: UDim2, color = RET, alpha = 0) =>
    frame(reticle, { AnchorPoint: new Vector2(0.5, 0.5), Position: pos, Size: size, BackgroundColor3: color, BackgroundTransparency: alpha, ZIndex: 2 });
  // Hairlines with a pale edge, so they read on dark ground too.
  for (const [color, wide, alpha] of [[C.cream, 3, 0.78], [RET, 1, 0]] as const) {
    line(UDim2.fromScale(0.5, 0.5), new UDim2(0.66, 0, 0, wide), color, alpha);
    line(UDim2.fromScale(0.5, 0.5), new UDim2(0, wide, 0.66, 0), color, alpha);
  }
  // Heavy posts in from the rim, rounded at the tip like the railgun's chunky parts.
  for (const [x, y, horiz] of [[0.085, 0.5, true], [0.915, 0.5, true], [0.5, 0.915, false], [0.5, 0.085, false]] as const) {
    const post = line(UDim2.fromScale(x, y), horiz ? new UDim2(0.17, 0, 0, 8) : new UDim2(0, 8, 0.17, 0));
    make('UICorner', { CornerRadius: new UDim(0, 4) }, post);
  }
  // Hash marks along the lines, longer every other one.
  for (let k = 1; k <= 6; k++) {
    const len = k % 2 === 0 ? 12 : 7;
    for (const s of [-1, 1]) {
      line(UDim2.fromScale(0.5 + s * k * 0.04, 0.5), UDim2.fromOffset(1, len));
      if (s > 0) line(UDim2.fromScale(0.5, 0.5 - k * 0.04), UDim2.fromOffset(len, 1));
    }
  }
  // Drop marks below the middle, narrowing, numbered like a real ranging scope.
  for (const k of [1, 2, 3, 4]) {
    line(UDim2.fromScale(0.5, 0.5 + k * 0.045), new UDim2(0, 26 - k * 4, 0, 2));
    make('TextLabel', {
      BackgroundTransparency: 1, AnchorPoint: new Vector2(0, 0.5), Position: new UDim2(0.5, 18 - k * 2, 0.5 + k * 0.045, 0),
      Size: UDim2.fromOffset(20, 10), Font: DISPLAY, TextSize: 10, TextColor3: RET, TextTransparency: 0.2, Text: tostring(k * 50),
      TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 2,
    }, reticle);
  }
  // The pea: a glowing green dot in a thin ring, red over an animal.
  const halo = frame(reticle, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(18, 18), BackgroundColor3: PEA, BackgroundTransparency: 0.8, ZIndex: 2 });
  round(halo);
  // The target ring (John): a circle round the pea that turns red and tightens when it's on an
  // enemy, with a pale edge like the hairlines.
  const loop = frame(reticle, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromScale(0.16, 0.16), BackgroundTransparency: 1, ZIndex: 2 });
  round(loop);
  // Its grey edge, as on the hairlines; on an enemy a bright red glow comes up over it (John):
  // a wider band than the line, blurred by stacking soft rings, brightest in the middle.
  const loopEdge = frame(loop, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: new UDim2(1, 3, 1, 3), BackgroundTransparency: 1, ZIndex: 2 });
  round(loopEdge);
  make('UIStroke', { Color: C.cream, Thickness: 5, Transparency: 0.78 }, loopEdge);
  const GLOW = [
    { thick: 3, alpha: 0 },
    { thick: 7, alpha: 0.45 },
    { thick: 12, alpha: 0.72 },
    { thick: 18, alpha: 0.86 },
  ];
  const glows = GLOW.map(({ thick, alpha }) => {
    const g = frame(loop, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: new UDim2(1, 4, 1, 4), BackgroundTransparency: 1, ZIndex: 2 });
    round(g);
    return { stroke: make('UIStroke', { Color: GLOW_RED, Thickness: thick, Transparency: alpha }, g), alpha };
  });
  const loopStroke = make('UIStroke', { Color: RET, Thickness: 2 }, loop);
  let lock = 0;
  const pea = frame(reticle, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(6, 6), BackgroundColor3: PEA, ZIndex: 3 });
  round(pea);
  make('UIStroke', { Color: Color3.fromRGB(30, 80, 20), Thickness: 1 }, pea);
  // Range and zoom, etched into the glass's lower right.
  const range = make('TextLabel', {
    BackgroundTransparency: 1, Position: UDim2.fromScale(0.6, 0.6), Size: UDim2.fromOffset(120, 22),
    Font: DISPLAY, TextSize: 20, TextColor3: C.cream, TextStrokeColor3: RET, TextStrokeTransparency: 0.4, Text: '',
    TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 2,
  }, reticle);
  make('TextLabel', {
    BackgroundTransparency: 1, Position: new UDim2(0.6, 0, 0.6, 22), Size: UDim2.fromOffset(120, 14), Font: DISPLAY, TextSize: 12,
    TextColor3: C.cream, TextStrokeColor3: RET, TextStrokeTransparency: 0.5, TextTransparency: 0.25, Text: '8x  STUDS',
    TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 2,
  }, reticle);

  // A quick dark wash as the tube reaches the eye, so the cut is one blink, not a pop.
  const blink = frame(gui, { Size: UDim2.fromScale(1, 1), BackgroundColor3: INK, BackgroundTransparency: 1, ZIndex: 5 });

  let t = 0;
  let hidden = false;
  const hideSelf = (hide: boolean) => {
    if (hide === hidden) return;
    hidden = hide;
    const c = player.Character;
    if (!c) return;
    for (const d of c.GetDescendants()) if (d.IsA('BasePart') || d.IsA('Decal')) d.LocalTransparencyModifier = hide ? 1 : 0;
  };
  player.CharacterAdded.Connect(() => (hidden = false));

  const sway = new Sway();
  const scopeRemote = remote('Scope');
  let sentScoped = false;
  let lastLook: Vector3 | undefined;
  // Hold steady (combat audit 4.04): scoped in, the aim itself drifts with breathing, a touch at
  // first and more after a few seconds or on the move, so holding a long angle takes a steady hand.
  let scopedFor = 0;
  let lastWobble = Vector2.zero;

  // After the camera has its final place for the frame (Roblox's camera, then the shake, recoil
  // and sway on top). Placed any earlier, the 3D tube and the glass drawn over it were worked out
  // from last frame's camera, and on a phone turning by thumb the tube's orange lip slid off the
  // glass ring: two rings out of line (John, Dec 21).
  RunService.BindToRenderStep('CluckstormScope', Enum.RenderPriority.Camera.Value + 5, (dt) => {
    const id = weaponStatus.current;
    // Out while the next pea goes in, and back up by itself once it's ready.
    const ready = id === 'PeaRailgun' && !weaponStatus.reloading.get(id) && (weaponStatus.ammo.get(id) ?? 0) > 0;
    const want = scopeStatus.wanted && ready;
    t = math.clamp(t + (want ? dt / IN_SECONDS : -dt / OUT_SECONDS), 0, 1);
    scopeStatus.raise = ease(math.min(1, t / LENS_FROM));
    const l = math.clamp((t - LENS_FROM) / (1 - LENS_FROM), 0, 1);
    scopeStatus.lens = ease(l);
    const k = scopeStatus.lens;
    // Tell the server when we're scoped in, so others see the glint on our scope (plan 3.12).
    const scoped = k > 0.5;
    if (scoped !== sentScoped) {
      sentScoped = scoped;
      play('scopeIn', { tune: scoped ? 1 : 0.85 });
      scopeRemote.FireServer(scoped);
    }
    const cam = Workspace.CurrentCamera;
    const on = k > 0.01 && cam !== undefined;
    gui.Enabled = on;
    tube.Parent = on ? cam : undefined;
    if (!on || !cam) {
      hideSelf(false);
      lastLook = undefined;
      scopedFor = 0;
      lastWobble = Vector2.zero;
      return;
    }

    // Sway: turning drags the tube behind the view, moving bobs it, breathing drifts it.
    const look = cam.CFrame.LookVector;
    const turn = lastLook ? cam.CFrame.VectorToObjectSpace(look.sub(lastLook)).div(math.max(dt, 1 / 240)) : Vector3.zero;
    lastLook = look;
    const vel = player.Character?.PrimaryPart?.AssemblyLinearVelocity ?? Vector3.zero;
    const side = cam.CFrame.VectorToObjectSpace(vel);
    const clock = os.clock();
    const breathe = new Vector2(math.noise(clock * 0.3, 1) * 0.05, math.noise(clock * 0.3, 2) * 0.04 + math.sin(clock * 1.4) * 0.015);
    const target = new Vector2(
      math.clamp(-turn.X * 0.05 - side.X * 0.004, -0.14, 0.14),
      math.clamp(-turn.Y * 0.05 + math.abs(side.Z) * 0.002 * math.sin(clock * 9), -0.14, 0.14),
    ).add(breathe);
    const s = sway.step(target, dt);

    scopedFor = scoped ? scopedFor + dt : 0;
    const moving = new Vector2(vel.X, vel.Z).Magnitude > 4 ? 2.2 : 1;
    const tired = 1 + math.clamp((scopedFor - 3) / 4, 0, 1) * 2.5;
    const amp = math.rad(0.16) * tired * moving * k;
    const wobble = new Vector2(
      math.noise(clock * 0.45, 7) * amp,
      math.noise(clock * 0.45, 8) * amp * 0.7 + math.sin(clock * 1.4) * amp * 0.35,
    );
    scopeStatus.driftYaw += wobble.X - lastWobble.X;
    scopeStatus.driftPitch += wobble.Y - lastWobble.Y;
    lastWobble = wobble;

    // The tube: comes up from below and a little away as the zoom tightens, then pivots about
    // the eyecup with the sway, so its far end slides and a crescent of tube shows.
    const rise = 1 - k;
    const pose = cam.CFrame.mul(new CFrame(0, -rise * 0.5 * h(FAR_D), -rise * 0.4)).mul(CFrame.Angles(s.Y * HALF, -s.X * HALF, 0));
    for (const piece of pieces) piece.part.CFrame = pose.mul(piece.at);

    // The glass sits exactly over the tube's far opening.
    const [mid] = cam.WorldToViewportPoint(pose.PointToWorldSpace(new Vector3(0, 0, -FAR_D)));
    const [edge] = cam.WorldToViewportPoint(pose.PointToWorldSpace(new Vector3((GLASS_R - 0.045) * h(FAR_D), 0, -FAR_D)));
    const radius = math.abs(edge.X - mid.X);
    lens.Size = UDim2.fromOffset(radius * 2, radius * 2);
    // The glass is drawn in the scope GUI's own space, which on a notched phone in landscape runs
    // from the true screen edge, while the camera's viewport starts past the notch's safe area.
    // Placed in viewport numbers, the glass sat a notch's width (about 6% of the screen) left of
    // the tube's lip on an iPhone 16 Pro: two rings out of line (John, Dec 21). Screen point
    // minus the GUI's own corner puts it on the lip on every phone.
    const [atScreen] = cam.WorldToScreenPoint(pose.PointToWorldSpace(new Vector3(0, 0, -FAR_D)));
    const corner = gui.AbsolutePosition;
    lens.Position = UDim2.fromOffset(atScreen.X - corner.X, atScreen.Y - corner.Y);
    const off = new Vector2(mid.X, mid.Y).sub(cam.ViewportSize.div(2));
    // The reticle stays on the middle of the screen, where the shot really goes and where the
    // enemy check looks; only the glass and tube sway. It used to ride on the swaying glass, so
    // the pea dot drifted off the true aim when turning or moving: the scope lit up with the dot
    // off the enemy, and a shot with the dot dead on missed (John, Dec 21).
    reticle.Position = new UDim2(0.5, -off.X, 0.5, -off.Y);
    const spread = math.clamp(off.Magnitude * 0.04, 1, 5);
    const dir = off.Magnitude > 0.5 ? off.Unit : new Vector2(1, 0);
    warm.Position = new UDim2(0.5, dir.X * spread, 0.5, dir.Y * spread);
    cool.Position = new UDim2(0.5, -dir.X * spread, 0.5, -dir.Y * spread);
    for (const [i, v] of ipairs(vignette)) v.Transparency = 1 - k * 0.4 * (1 - (i - 1) / 14) ** 2;
    glass.Visible = k > 0.3;
    glint.Visible = k > 0.5;
    reticle.Visible = k > 0.5;
    warm.Visible = k > 0.5;
    cool.Visible = k > 0.5;
    blink.BackgroundTransparency = 1 - math.sin(l * math.pi) * 0.45;

    // The range to whatever is under the pea, and the ring and pea turn red over an enemy.
    let over = false;
    if (reticle.Visible && aimRay()) {
      const params = new RaycastParams();
      params.FilterType = Enum.RaycastFilterType.Exclude;
      params.FilterDescendantsInstances = [cam, ...(player.Character ? [player.Character] : []), ...wireFor(WEAPONS[weaponStatus.current])];
      const hit = Workspace.Raycast(cam.CFrame.Position, cam.CFrame.LookVector.mul(1500), params);
      range.Text = hit ? tostring(math.floor(hit.Distance + 0.5)) : '---';
      // Only an enemy: not ourselves, and not a teammate in a team mode.
      const f = fighterFromPart(hit?.Instance);
      const mine = player.GetAttribute('Team');
      const mate = typeIs(mine, 'number') && mine >= 0 && f?.GetAttribute('Team') === mine;
      over = f !== undefined && f.UserId !== player.UserId && !mate;
      // Only where a shot would count: the line has to pass through their hit box, not just
      // an ear or a head poking out above it (Dec 21 test: a Pig's head lit the scope).
      if (over && f) {
        const box = f.Character?.FindFirstChild('Hitbox');
        const only = new RaycastParams();
        only.FilterType = Enum.RaycastFilterType.Include;
        only.FilterDescendantsInstances = box ? [box] : [];
        over = box !== undefined && Workspace.Raycast(cam.CFrame.Position, cam.CFrame.LookVector.mul(1500), only) !== undefined;
      }
    }
    const pulse = over ? 0.5 + 0.5 * math.sin(clock * 14) : 0;
    const dot = over ? LOCK : PEA;
    pea.BackgroundColor3 = dot;
    halo.BackgroundColor3 = dot;
    halo.Size = UDim2.fromOffset(18 + pulse * 10, 18 + pulse * 10);
    halo.BackgroundTransparency = over ? 0.5 : 0.8;
    lock = math.clamp(lock + (over ? dt : -dt) * 10, 0, 1);
    loopStroke.Color = RET.Lerp(LOCK, lock);
    loopStroke.Thickness = 2 + lock;
    for (const g of glows) g.stroke.Transparency = 1 - lock * (1 - g.alpha);
    const ringSize = 0.16 - lock * 0.035;
    loop.Size = UDim2.fromScale(ringSize, ringSize);
    hideSelf(k > 0.5);
  });
}
