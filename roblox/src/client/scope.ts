import { Players, RunService, Workspace } from '@rbxts/services';
import { LAYER, make } from './ui/style';
import { weaponStatus } from './weapons';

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
  const outer = new Instance('UIStroke');
  outer.Color = INK;
  outer.Thickness = 4000;
  outer.Parent = lens;
  // A dark rim inside the edge, and a faint cool tint over the glass.
  const rim = frame(lens, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1 });
  round(rim);
  const rimStroke = new Instance('UIStroke');
  rimStroke.Color = INK;
  rimStroke.Thickness = 14;
  rimStroke.Transparency = 0.25;
  rimStroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
  rimStroke.Parent = rim;
  const glass = frame(lens, { Size: UDim2.fromScale(1, 1), BackgroundColor3: Color3.fromRGB(150, 200, 255), BackgroundTransparency: 0.93 });
  round(glass);
  const shade = new Instance('UIGradient');
  shade.Rotation = 125;
  shade.Transparency = new NumberSequence([
    new NumberSequenceKeypoint(0, 0.55),
    new NumberSequenceKeypoint(0.45, 0.95),
    new NumberSequenceKeypoint(1, 0.4),
  ]);
  shade.Parent = glass;

  // The reticle: fine hairlines across, thick posts from the edge that stop short of the middle,
  // a small open centre and a few drop marks under it.
  const reticle = frame(lens, { Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1 });
  const line = (pos: UDim2, size: UDim2, alpha = 0.05) =>
    frame(reticle, { AnchorPoint: new Vector2(0.5, 0.5), Position: pos, Size: size, BackgroundColor3: INK, BackgroundTransparency: alpha });
  line(UDim2.fromScale(0.5, 0.5), new UDim2(0.62, 0, 0, 1));
  line(UDim2.fromScale(0.5, 0.5), new UDim2(0, 1, 0.62, 0));
  line(UDim2.fromScale(0.095, 0.5), new UDim2(0.19, 0, 0, 5));
  line(UDim2.fromScale(0.905, 0.5), new UDim2(0.19, 0, 0, 5));
  line(UDim2.fromScale(0.5, 0.905), new UDim2(0, 5, 0.19, 0));
  line(UDim2.fromScale(0.5, 0.095), new UDim2(0, 5, 0.19, 0));
  for (const k of [1, 2, 3]) line(UDim2.fromScale(0.5, 0.5 + k * 0.045), new UDim2(0, 14 - k * 2, 0, 1), 0.15);
  const pip = frame(reticle, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(5, 5), BackgroundColor3: Color3.fromRGB(255, 80, 60) });
  round(pip);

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
    const short = math.min(view.X, view.Y) * 0.92;
    const grow = 1 + (1 - scopeStatus.lens) * 0.35;
    // A slow breathing drift, so a held scope feels held.
    const clock = os.clock();
    const drift = new Vector2(math.noise(clock * 0.35, 1) * 6, math.noise(clock * 0.35, 2) * 5).mul(scopeStatus.lens);
    lens.Size = UDim2.fromOffset(short * grow, short * grow);
    lens.Position = new UDim2(0.5, drift.X, 0.5, drift.Y);
    outer.Transparency = 1 - scopeStatus.lens;
    reticle.Visible = scopeStatus.lens > 0.35;
    glass.Visible = scopeStatus.lens > 0.2;
    rimStroke.Transparency = 1 - 0.75 * scopeStatus.lens;
    // The blink: peaks as the lens arrives, gone by the time it's settled.
    blink.BackgroundTransparency = 1 - math.sin(math.clamp(l, 0, 1) * math.pi) * 0.55;
    hideSelf(scopeStatus.lens > 0.5);
  });
}
