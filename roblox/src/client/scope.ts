import { Players, RunService, Workspace } from '@rbxts/services';
import { C, DISPLAY, LAYER, make } from './ui/style';
import { aimRay, weaponStatus } from './weapons';

/**
 * The Pea Railgun's scope (John, Dec 2026): aim with it and the gun comes up to the eye, then
 * the view goes into a round sight you look through, with a fine reticle; let go and it drops
 * back out. Like a sniper rifle in other shooters, it also drops out after every shot while the
 * next pea goes in, and comes back up by itself if aim is still held.
 *
 * Quick on purpose: about 0.17 seconds in (the gun rises, then the lens snaps over it) and 0.12
 * out. aimarc.ts says when the player is aiming; this file drives the rest:
 * - `scopeStatus.raise` (0..1): the gun lifting toward the middle of the view (viewmodel.ts),
 * - `scopeStatus.lens` (0..1): the sight covering the screen, the deeper zoom (aimarc.ts) and
 *   the crosshair stepping aside (hud.ts),
 * and hides your own animal while the sight is up, so third person looks through it too.
 */
export const scopeStatus = { raise: 0, lens: 0, wanted: false };

const IN_SECONDS = 0.17;
const OUT_SECONDS = 0.12;
/** The share of the way in at which the lens starts to cover the gun. */
const LENS_FROM = 0.55;
const INK = Color3.fromRGB(8, 8, 10);

const ease = (x: number) => x * x * (3 - 2 * x);

function frame(parent: Instance, props: Partial<WritableInstanceProperties<Frame>>): Frame {
  return make('Frame', { BorderSizePixel: 0, ...props }, parent);
}

function round(f: GuiObject): void {
  const c = new Instance('UICorner');
  c.CornerRadius = new UDim(0.5, 0);
  c.Parent = f;
}

export function startScope(): void {
  const player = Players.LocalPlayer;
  const gui = new Instance('ScreenGui');
  gui.Name = 'CluckstormScope';
  gui.IgnoreGuiInset = true;
  gui.ResetOnSpawn = false;
  gui.ScreenInsets = Enum.ScreenInsets.None;
  gui.DisplayOrder = LAYER.hud - 1;
  gui.Enabled = false;
  gui.Parent = player.WaitForChild('PlayerGui');

  // The lens: a round hole in black, made as a circle whose outline is wide enough to cover the
  // rest of the screen. Its size follows the screen's short side.
  const lens = frame(gui, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), BackgroundTransparency: 1 });
  round(lens);
  const outer = make('UIStroke', { Color: INK, Thickness: 4000 }, lens);

  // The glass: a faint green-gold tint, darker toward one edge, and a soft vignette made of
  // rings that fade inward, so the view looks like it's down a tube rather than cut out.
  const glass = frame(lens, { Size: UDim2.fromScale(1, 1), BackgroundColor3: Color3.fromRGB(190, 230, 170), BackgroundTransparency: 0.9 });
  round(glass);
  make('UIGradient', {
    Rotation: 125,
    Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.5), new NumberSequenceKeypoint(0.5, 1), new NumberSequenceKeypoint(1, 0.35)]),
  }, glass);
  const vignette: UIStroke[] = [];
  for (let i = 0; i < 16; i++) {
    const v = frame(lens, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: new UDim2(1, -i * 8, 1, -i * 8), BackgroundTransparency: 1 });
    round(v);
    vignette.push(make('UIStroke', { Color: INK, Thickness: 4.5, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, v));
  }
  // A curved glint on the glass, top left, like light catching the front lens.
  const glint = frame(lens, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.3, 0.26), Size: UDim2.fromScale(0.34, 0.1), Rotation: -38, BackgroundColor3: C.cream, BackgroundTransparency: 0.8, ZIndex: 2 });
  round(glint);
  make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, 0.2), new NumberSequenceKeypoint(1, 1)]) }, glint);

  // The housing: a polished brass ring with a walnut band outside it, studded with rivets, a
  // sight notch on top and a little brass plate at the bottom with the range on it. It twists
  // a few degrees into place as the scope comes up, like a turned focus ring.
  const housing = frame(lens, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1, ZIndex: 3 });
  const band = (inset: number, thick: number, colors: Color3[], rot: number) => {
    const f = frame(housing, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: new UDim2(1, inset, 1, inset), BackgroundTransparency: 1, ZIndex: 3 });
    round(f);
    const st = make('UIStroke', { Color: new Color3(1, 1, 1), Thickness: thick, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, f);
    make('UIGradient', { Rotation: rot, Color: new ColorSequence(colors.map((c, i) => new ColorSequenceKeypoint(i / (colors.size() - 1), c))) }, st);
    return st;
  };
  const BRASS = [Color3.fromRGB(255, 226, 140), Color3.fromRGB(196, 140, 48), Color3.fromRGB(120, 78, 26), Color3.fromRGB(230, 180, 80), Color3.fromRGB(150, 100, 34)];
  band(64, 26, [C.woodDark, C.wood, C.woodDark, C.wood, C.woodDark], 30); // walnut
  band(26, 14, BRASS, 45); // brass
  band(6, 3, [Color3.fromRGB(40, 28, 12), INK], 90); // dark lip against the glass
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * math.pi * 2;
    const r = frame(housing, {
      AnchorPoint: new Vector2(0.5, 0.5),
      Position: new UDim2(0.5 + math.cos(a) * 0.5, math.cos(a) * 20, 0.5 + math.sin(a) * 0.5, math.sin(a) * 20),
      Size: UDim2.fromOffset(7, 7),
      BackgroundColor3: Color3.fromRGB(255, 232, 160),
      ZIndex: 4,
    });
    round(r);
    make('UIStroke', { Color: Color3.fromRGB(90, 58, 18), Thickness: 1.5 }, r);
  }
  const notch = frame(housing, { AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 0, -14), Size: UDim2.fromOffset(22, 12), BackgroundColor3: Color3.fromRGB(230, 180, 80), ZIndex: 4 });
  make('UICorner', { CornerRadius: new UDim(0, 3) }, notch);
  make('UIStroke', { Color: Color3.fromRGB(90, 58, 18), Thickness: 2 }, notch);
  const plate = frame(housing, { AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 1, 8), Size: UDim2.fromOffset(132, 30), BackgroundColor3: new Color3(1, 1, 1), ZIndex: 5 });
  make('UICorner', { CornerRadius: new UDim(0, 8) }, plate);
  make('UIStroke', { Color: Color3.fromRGB(90, 58, 18), Thickness: 2 }, plate);
  make('UIGradient', { Rotation: 90, Color: new ColorSequence([new ColorSequenceKeypoint(0, BRASS[0]), new ColorSequenceKeypoint(1, BRASS[1])]) }, plate);
  const range = make('TextLabel', {
    BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), Font: DISPLAY, TextScaled: true, TextColor3: C.woodDark, Text: '', ZIndex: 6,
  }, plate);
  make('UIPadding', { PaddingTop: new UDim(0, 5), PaddingBottom: new UDim(0, 5) }, plate);

  // The reticle: hairlines with a pale edge so they read on dark ground too, tapered posts in
  // from the edge, mil dots along the lines, drop marks under the middle and a glowing red dot.
  const reticle = frame(lens, { Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1, ZIndex: 2 });
  const RET = Color3.fromRGB(16, 14, 10);
  const line = (pos: UDim2, size: UDim2, color = RET, alpha = 0) =>
    frame(reticle, { AnchorPoint: new Vector2(0.5, 0.5), Position: pos, Size: size, BackgroundColor3: color, BackgroundTransparency: alpha, ZIndex: 2 });
  // Pale shadows first, then the lines over them.
  line(UDim2.fromScale(0.5, 0.5), new UDim2(0.64, 0, 0, 3), C.cream, 0.75);
  line(UDim2.fromScale(0.5, 0.5), new UDim2(0, 3, 0.64, 0), C.cream, 0.75);
  line(UDim2.fromScale(0.5, 0.5), new UDim2(0.64, 0, 0, 1));
  line(UDim2.fromScale(0.5, 0.5), new UDim2(0, 1, 0.64, 0));
  for (const [x, y, w, h] of [[0.09, 0.5, 0.18, 0], [0.91, 0.5, 0.18, 0], [0.5, 0.09, 0, 0.18], [0.5, 0.91, 0, 0.18]] as const) {
    const horiz = h === 0;
    line(UDim2.fromScale(x, y), horiz ? new UDim2(w, 0, 0, 7) : new UDim2(0, 7, h, 0));
    // A thinner step where the post meets the hairline: a tapered look.
    const sx = horiz ? (x < 0.5 ? x + 0.105 : x - 0.105) : x;
    const sy = horiz ? y : y < 0.5 ? y + 0.105 : y - 0.105;
    line(UDim2.fromScale(sx, sy), horiz ? new UDim2(0.03, 0, 0, 3) : new UDim2(0, 3, 0.03, 0));
  }
  for (let k = 1; k <= 4; k++)
    for (const s of [-1, 1]) {
      const mx = frame(reticle, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5 + s * k * 0.05, 0.5), Size: UDim2.fromOffset(4, 4), BackgroundColor3: RET, ZIndex: 2 });
      round(mx);
      if (s < 0) continue;
      const my = frame(reticle, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5 - k * 0.05), Size: UDim2.fromOffset(4, 4), BackgroundColor3: RET, ZIndex: 2 });
      round(my);
    }
  for (const k of [1, 2, 3, 4]) line(UDim2.fromScale(0.5, 0.5 + k * 0.05), new UDim2(0, 18 - k * 3, 0, 2));
  const glow = frame(reticle, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(16, 16), BackgroundColor3: Color3.fromRGB(255, 70, 50), BackgroundTransparency: 0.75, ZIndex: 2 });
  round(glow);
  const pip = frame(reticle, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(6, 6), BackgroundColor3: Color3.fromRGB(255, 90, 60), ZIndex: 2 });
  round(pip);
  make('UIStroke', { Color: Color3.fromRGB(120, 20, 10), Thickness: 1 }, pip);

  // The dark wash that the view passes through on the way in, so the cut from gun to lens is
  // one quick blink rather than a pop.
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

  RunService.RenderStepped.Connect((dt) => {
    const id = weaponStatus.current;
    // Out while the next pea goes in, and back up by itself once it's ready.
    const ready = id === 'PeaRailgun' && !weaponStatus.reloading.get(id) && (weaponStatus.ammo.get(id) ?? 0) > 0;
    const want = scopeStatus.wanted && ready;
    t = math.clamp(t + (want ? dt / IN_SECONDS : -dt / OUT_SECONDS), 0, 1);
    scopeStatus.raise = ease(math.min(1, t / LENS_FROM));
    const l = math.clamp((t - LENS_FROM) / (1 - LENS_FROM), 0, 1);
    scopeStatus.lens = ease(l);
    gui.Enabled = t > LENS_FROM * 0.7;
    if (!gui.Enabled) {
      hideSelf(false);
      return;
    }
    const cam = Workspace.CurrentCamera;
    const view = cam ? cam.ViewportSize : new Vector2(1280, 720);
    // The lens grows into place from a little bigger, and its black closes in as it does.
    const short = math.min(view.X, view.Y) * 0.84;
    const grow = 1 + (1 - scopeStatus.lens) * 0.35;
    // A slow breathing drift, so a held scope feels held.
    const clock = os.clock();
    const drift = new Vector2(math.noise(clock * 0.35, 1) * 6, math.noise(clock * 0.35, 2) * 5).mul(scopeStatus.lens);
    lens.Size = UDim2.fromOffset(short * grow, short * grow);
    lens.Position = new UDim2(0.5, drift.X, 0.5, drift.Y);
    const k = scopeStatus.lens;
    outer.Transparency = 1 - k;
    reticle.Visible = k > 0.35;
    glass.Visible = k > 0.2;
    glint.Visible = k > 0.5;
    for (const [i, v] of ipairs(vignette)) v.Transparency = 1 - k * 0.32 * (1 - (i - 1) / 16) ** 2;
    housing.Rotation = (1 - k) * 14;
    housing.Visible = k > 0.15;

    // The range to whatever is under the dot, and the dot pulses over an animal.
    const aim = cam && aimRay();
    let over = false;
    if (aim && cam) {
      const params = new RaycastParams();
      params.FilterType = Enum.RaycastFilterType.Exclude;
      params.FilterDescendantsInstances = player.Character ? [player.Character, cam] : [cam];
      const hit = Workspace.Raycast(cam.CFrame.Position, cam.CFrame.LookVector.mul(1500), params);
      range.Text = hit ? `${math.floor(hit.Distance + 0.5)} STUDS` : '---';
      const model = hit?.Instance.FindFirstAncestorOfClass('Model');
      over = model?.FindFirstChildOfClass('Humanoid') !== undefined;
    }
    const pulse = over ? 0.5 + 0.5 * math.sin(clock * 14) : 0;
    glow.Size = UDim2.fromOffset(16 + pulse * 10, 16 + pulse * 10);
    glow.BackgroundTransparency = over ? 0.45 : 0.78;
    range.TextColor3 = over ? Color3.fromRGB(170, 30, 20) : C.woodDark;
    // The blink: peaks as the lens arrives, gone by the time it's settled.
    blink.BackgroundTransparency = 1 - math.sin(math.clamp(l, 0, 1) * math.pi) * 0.55;
    hideSelf(scopeStatus.lens > 0.5);
  });
}
