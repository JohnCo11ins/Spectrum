import { play, setFaint } from './sound';
import { Players, RunService } from '@rbxts/services';
import { moveStatus } from './controller';
import { flashScale, fxScale } from './fxbudget';
import { alertInk } from './ui/style';
import { pickerStatus } from './pickerStage';
import { cinemaStatus } from './showstatus';
import { matchState } from 'shared/net';
import { motionScale } from 'shared/settings';
import { playerSettings } from './settings';
import { isVanished } from './vanish';

/**
 * Effects drawn on the screen itself (plan 4.07, 4.21, 4.22):
 * - wind streaks round the edges when moving very fast,
 * - a soft warm vignette and yolk drips running down from the top when hurt (instead of a
 *   flat red flash),
 * - a red heartbeat pulse at the edges when health is low,
 * - a slow storm-purple throb at the edges while outside the twister's circle (launch phase 7,
 *   item 131), so nobody misses that they're taking damage out there,
 * - a still violet at the edges while you are vanished in first person, where you can't see your own body fade.
 */
const player = Players.LocalPlayer;
const STREAKS = 18;
const HURT = Color3.fromRGB(255, 120, 40);
const PULSE = Color3.fromRGB(220, 30, 30);
const STORM = Color3.fromRGB(190, 50, 170);
const GONE = Color3.fromRGB(140, 90, 235);
/** How strong the vanished edges are: well under the storm's, and they never throb. */
const GONE_EDGE = 0.32;

function edge(parent: Instance, side: 'top' | 'bottom' | 'left' | 'right'): Frame {
  const f = new Instance('Frame');
  f.BorderSizePixel = 0;
  f.BackgroundColor3 = new Color3(1, 1, 1);
  const vertical = side === 'left' || side === 'right';
  // Kept to the rim: wider glows met in the middle and washed the whole view orange just when
  // enemies need to stand out most (playtest #28).
  f.Size = vertical ? new UDim2(0.14, 0, 1, 0) : new UDim2(1, 0, 0.14, 0);
  f.AnchorPoint = new Vector2(side === 'right' ? 1 : 0, side === 'bottom' ? 1 : 0);
  f.Position = new UDim2(side === 'right' ? 1 : 0, 0, side === 'bottom' ? 1 : 0, 0);
  const g = new Instance('UIGradient');
  g.Rotation = side === 'top' ? 90 : side === 'bottom' ? -90 : side === 'left' ? 0 : 180;
  g.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0), new NumberSequenceKeypoint(1, 1)]);
  g.Parent = f;
  f.Parent = parent;
  return f;
}

interface Drip {
  frame: Frame;
  t: number;
  life: number;
  x: number;
  fall: number;
}

export function startScreenFx(): void {
  const gui = new Instance('ScreenGui');
  gui.Name = 'CluckstormScreenFx';
  // Out to the real edge of the glass: it stopped at the notch and showed as a box (launch audit).
  gui.IgnoreGuiInset = true;
  gui.ScreenInsets = Enum.ScreenInsets.None;
  gui.ClipToDeviceSafeArea = false;
  gui.ResetOnSpawn = false;
  gui.DisplayOrder = 1;
  gui.Parent = player.WaitForChild('PlayerGui');

  const edges = (['top', 'bottom', 'left', 'right'] as const).map((s) => edge(gui, s));

  // Wind streaks: thin bars pointing in towards the middle.
  const streaks: { f: Frame; a: number; r: number; len: number; speed: number }[] = [];
  for (let i = 0; i < STREAKS; i++) {
    const f = new Instance('Frame');
    f.BorderSizePixel = 0;
    f.BackgroundColor3 = new Color3(1, 1, 1);
    f.AnchorPoint = new Vector2(0.5, 0.5);
    f.BackgroundTransparency = 1;
    f.Parent = gui;
    streaks.push({ f, a: (i / STREAKS) * math.pi * 2 + math.random() * 0.3, r: math.random(), len: 0, speed: 0.8 + math.random() });
  }

  const drips: Drip[] = [];
  const dripFrames: Frame[] = [];
  const addDrips = (n: number) => {
    for (let i = 0; i < n; i++) {
      let f = dripFrames.pop();
      if (!f) {
        f = new Instance('Frame');
        f.BorderSizePixel = 0;
        f.AnchorPoint = new Vector2(0.5, 1);
        const c = new Instance('UICorner');
        c.CornerRadius = new UDim(1, 0);
        c.Parent = f;
        const g = new Instance('UIGradient');
        g.Rotation = 90;
        g.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.7), new NumberSequenceKeypoint(1, 0.05)]);
        g.Parent = f;
        f.Parent = gui;
      }
      f.BackgroundColor3 = math.random() < 0.7 ? Color3.fromRGB(255, 190, 40) : Color3.fromRGB(255, 248, 230);
      f.Visible = true;
      drips.push({ frame: f, t: 0, life: 1 + math.random() * 0.6, x: 0.08 + math.random() * 0.84, fall: 0.25 + math.random() * 0.35 });
    }
  };

  let hurt = 0;
  let health = 1;
  let lastHealth = -1;
  let watched: Humanoid | undefined;
  const watch = (character: Model) => {
    const hum = character.WaitForChild('Humanoid', 10) as Humanoid | undefined;
    if (!hum) return;
    watched = hum;
    lastHealth = hum.Health;
    hum.HealthChanged.Connect((h) => {
      if (hum !== watched) return;
      const lost = lastHealth - h;
      lastHealth = h;
      if (lost <= 0 || h <= 0) return;
      const share = lost / math.max(hum.MaxHealth, 1);
      // Builds toward full and fades, rather than restarting on every pellet (combat audit 4.06).
      hurt = math.min(1, hurt + (0.35 + share * 2) * (1 - hurt * 0.75));
      if (fxScale() >= 0.5) addDrips(math.clamp(math.floor(share * 12), 1, 4));
    });
  };
  if (player.Character) task.spawn(watch, player.Character);
  player.CharacterAdded.Connect((c) => watch(c));

  let beat = 0;
  let gone = 0;
  RunService.RenderStepped.Connect((dt) => {
    // Nor over the results, which came up red after a close finish (launch audit).
    const hidden = pickerStatus.open || cinemaStatus.results;
    gui.Enabled = !hidden;
    health = watched && watched.Health > 0 ? watched.Health / math.max(watched.MaxHealth, 1) : 1;

    // Hurt and heartbeat share the edges: warm yolk-orange for a hit, red for the pulse.
    // Eased off rather than a straight line, so the last of the glow melts away.
    hurt *= math.exp(-dt * 2.4);
    if (hurt < 0.01) hurt = 0;
    let pulse = 0;
    const listening = playerSettings().lowHealthSound && player.GetAttribute('InLobby') !== true;
    setFaint(listening && health < 0.3 ? math.clamp((0.3 - health) / 0.15, 0.4, 1) : 0);
    if (health < 0.3) {
      const was = beat;
      beat = (beat + dt * (1.1 + (0.3 - health) * 3)) % 1;
      // Heard as it is seen, softly (AAA audit 11.11).
      if (listening) {
        if (was < 0.08 && beat >= 0.08) play('heart', { vol: 0.8 });
        else if (was < 0.3 && beat >= 0.3) play('heart', { vol: 0.5, tune: 1.15 });
      }
      // Lub-dub: two quick beats then a rest, the edges rising and falling smoothly.
      const lub = (c: number, w: number) => {
        const x = math.clamp(1 - math.abs(beat - c) * w, 0, 1);
        return x * x * (3 - 2 * x);
      };
      // Builds in over the first few points below 30% rather than switching on.
      const come = math.clamp((0.3 - health) / 0.04, 0, 1);
      // Reduced flashes: a steady glow instead of the beat.
      pulse = flashScale() < 1 ? 0.3 * come : (lub(0.08, 10) + lub(0.3, 12) * 0.7) * (0.55 + (0.3 - health) * 1.5) * come;
    }
    const h = hurt * (flashScale() < 1 ? 0.35 : 0.75);
    // Outside the twister (battle royales): the zone attributes on the match state.
    let storm = 0;
    const state = matchState();
    const zr = state.GetAttribute('zoneR');
    const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    if (typeIs(zr, 'number') && root && health > 0 && state.GetAttribute('phase') === 'live') {
      const zx = (state.GetAttribute('zoneX') as number | undefined) ?? 0;
      const zz = (state.GetAttribute('zoneZ') as number | undefined) ?? 0;
      if (new Vector2(root.Position.X - zx, root.Position.Z - zz).Magnitude > zr) storm = 0.4 + (flashScale() < 1 ? 0.12 : (math.sin(os.clock() * 3) + 1) * 0.12);
    }
    // In quickly, out gently; anything that hurts is shown over it.
    const unseen = moveStatus.firstPerson && isVanished(player.Character);
    gone = math.clamp(gone + (unseen ? dt / 0.15 : -dt / 0.4), 0, 1);
    const calm = gone * GONE_EDGE;
    const strength = math.clamp(math.max(h, pulse, storm, calm), 0, 0.6);
    // Blend the colours by their share instead of flipping between them.
    const own = alertInk();
    let color = own ?? (h + pulse > 0 ? PULSE.Lerp(HURT, h / (h + pulse)) : HURT);
    if (storm > math.max(h, pulse)) color = STORM;
    if (calm > math.max(h, pulse, storm)) color = GONE;
    for (const e of edges) {
      e.Visible = strength > 0.005;
      e.BackgroundColor3 = color;
      e.BackgroundTransparency = 1 - strength;
    }

    // Wind streaks: faint from about 45 studs/s, full by 120 (AAA audit 3.14), and as much of them as
    // the player's motion setting keeps.
    const fast = math.clamp((moveStatus.speed - 45) / 75, 0, 1) ** 1.3 * (fxScale() >= 0.5 ? 1 : 0) * motionScale(playerSettings().speedFx);
    const size = gui.AbsoluteSize;
    for (const s of streaks) {
      s.f.Visible = fast > 0;
      s.r -= dt * s.speed * (0.6 + fast);
      if (s.r < 0) {
        s.r = 1;
        s.a = math.random() * math.pi * 2;
        s.len = 40 + math.random() * 90;
      }
      const reach = 0.42 + s.r * 0.25;
      const x = size.X / 2 + math.cos(s.a) * size.X * reach;
      const y = size.Y / 2 + math.sin(s.a) * size.Y * reach;
      s.f.Position = UDim2.fromOffset(x, y);
      s.f.Size = UDim2.fromOffset(s.len * (0.5 + fast), 2);
      s.f.Rotation = math.deg(s.a);
      s.f.BackgroundTransparency = 1 - fast * 0.55 * math.sin(s.r * math.pi);
    }

    // Yolk drips: run down from the top edge and fade.
    for (let i = drips.size() - 1; i >= 0; i--) {
      const d = drips[i];
      d.t += dt;
      const k = d.t / d.life;
      if (k >= 1) {
        d.frame.Visible = false;
        dripFrames.push(d.frame);
        drips.remove(i);
        continue;
      }
      const len = 30 + k * size.Y * d.fall;
      d.frame.Size = UDim2.fromOffset(14, len);
      d.frame.Position = new UDim2(d.x, 0, 0, len);
      d.frame.BackgroundTransparency = k > 0.6 ? (k - 0.6) / 0.4 : 0.1;
    }
  });
}
