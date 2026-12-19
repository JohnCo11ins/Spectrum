import { Players, RunService, TweenService, Workspace } from '@rbxts/services';
import { matchColor, mySide } from '../ui/style';
import { shake } from '../camshake';
import { fxScale, flashScale } from '../fxbudget';
import { FX } from '../fxstyle';
import { TEX, emitter, fade, grow } from '../weaponfx';
import { deco, layRing, modeId, num, onEggCapture, segmentRing, state } from './kit';
import { slowMo } from './slowmo';
import { play } from '../sound';
import { everyone } from 'shared/roster';

/**
 * Golden Egg Heist (plan 10.14 to 10.17), on top of the egg's shine and sparkle trail in
 * objectivefx.ts:
 * - a dropped egg sits in a halo of light with a slowly turning ring of gold beneath it,
 * - whoever carries an egg glows gold and leaves a golden trail everyone can see,
 * - a dropped egg (it wobbles, server side) shows a ring of twenty marks that go out one a
 *   second until it flies home, with the seconds over it,
 * - a capture sets off a team-coloured flash over the coop, a boom and a slow-motion moment.
 */
const GOLD = Color3.fromRGB(255, 205, 50);

interface EggDress {
  egg: BasePart;
  halo: Part;
  ring: BasePart[];
  heights: number[];
  timer: BillboardGui;
  timerText: TextLabel;
}

function dress(egg: BasePart, folder: Folder): EggDress {
  // A hero look for the egg itself: polished gold and a wide warm light.
  egg.Material = Enum.Material.SmoothPlastic;
  egg.Color = Color3.fromRGB(255, 204, 40);
  egg.Reflectance = 0.12;
  const light = new Instance('PointLight');
  light.Color = Color3.fromRGB(255, 220, 120);
  light.Range = 30;
  light.Brightness = 2.5;
  light.Shadows = true;
  light.Parent = egg;
  const halo = deco(folder, new Vector3(0.2, 6, 6), GOLD, Enum.Material.Neon, Enum.PartType.Cylinder);
  halo.Transparency = 0.75;
  const ring = segmentRing(folder, 20, GOLD, 0.9);
  const timer = new Instance('BillboardGui');
  timer.Adornee = egg;
  timer.AlwaysOnTop = true;
  timer.Size = UDim2.fromOffset(60, 60);
  timer.StudsOffset = new Vector3(0, 4.5, 0);
  timer.LightInfluence = 0;
  timer.ResetOnSpawn = false;
  timer.MaxDistance = 1500;
  timer.Parent = Players.LocalPlayer.WaitForChild('PlayerGui');
  const disc = new Instance('Frame');
  disc.Size = UDim2.fromScale(1, 1);
  disc.BackgroundColor3 = Color3.fromRGB(64, 36, 22);
  disc.Parent = timer;
  const c = new Instance('UICorner');
  c.CornerRadius = new UDim(1, 0);
  c.Parent = disc;
  const rim = new Instance('UIStroke');
  rim.Color = GOLD;
  rim.Thickness = 3;
  rim.Parent = disc;
  const timerText = new Instance('TextLabel');
  timerText.BackgroundTransparency = 1;
  timerText.Size = UDim2.fromScale(1, 1);
  timerText.Font = Enum.Font.FredokaOne;
  timerText.TextScaled = true;
  timerText.TextColor3 = GOLD;
  timerText.Parent = disc;
  const pad = new Instance('UIPadding');
  pad.PaddingTop = new UDim(0, 10);
  pad.PaddingBottom = new UDim(0, 10);
  pad.Parent = disc;
  return { egg, halo, ring, heights: [], timer, timerText };
}

interface CarrierFx {
  glow: Highlight;
  trail: Trail;
  holders: Attachment[];
}

function carrierFx(character: Model, root: BasePart): CarrierFx {
  const glow = new Instance('Highlight');
  glow.FillColor = GOLD;
  glow.FillTransparency = 0.75;
  glow.OutlineColor = GOLD;
  glow.OutlineTransparency = 0;
  glow.DepthMode = Enum.HighlightDepthMode.AlwaysOnTop;
  glow.Parent = character;
  const a0 = new Instance('Attachment');
  a0.Position = new Vector3(0, 1.5, 0);
  a0.Parent = root;
  const a1 = new Instance('Attachment');
  a1.Position = new Vector3(0, -1.5, 0);
  a1.Parent = root;
  const trail = new Instance('Trail');
  trail.Attachment0 = a0;
  trail.Attachment1 = a1;
  trail.Color = new ColorSequence(Color3.fromRGB(255, 240, 160), GOLD);
  trail.Transparency = fade(0.1, 1);
  trail.LightEmission = 1;
  trail.Lifetime = 1.1;
  trail.FaceCamera = true;
  trail.Texture = TEX.glint;
  trail.TextureMode = Enum.TextureMode.Wrap;
  trail.TextureLength = 4;
  trail.Parent = root;
  // A warm light and sparkles too, in case the outline is taken by a team highlight.
  const light = new Instance('PointLight');
  light.Color = GOLD;
  light.Range = 14;
  light.Brightness = 2.5;
  light.Parent = a0;
  const sparkle = emitter(a1, {
    texture: TEX.glint, color: GOLD, size: grow(0.6, 0), transparency: fade(0.2, 1), lifetime: [0.4, 0.8], speed: [2, 5], spread: 180, light: 1,
  });
  sparkle.Shape = Enum.ParticleEmitterShape.Sphere;
  // Fewer and smaller: big white stars covered the carrier and the egg in a fight at the barn
  // door (playtest #187, #188).
  sparkle.Rate = 6 * fxScale() + 2;
  return { glow, trail, holders: [a0, a1] };
}

/** The capture moment: a flash dome in the team's colour over the coop, a boom, slow motion. */
function celebrate(at: Vector3, team: number): void {
  const color = team >= 0 ? matchColor(team, mySide()) : GOLD;
  const dome = deco(Workspace, new Vector3(4, 4, 4), color, Enum.Material.Neon, Enum.PartType.Ball);
  dome.CFrame = new CFrame(at);
  dome.Transparency = flashScale() < 1 ? 0.8 : 0.2;
  const light = new Instance('PointLight');
  light.Color = color;
  light.Range = 60;
  light.Brightness = 8 * flashScale();
  light.Parent = dome;
  const info = new TweenInfo(1.2, Enum.EasingStyle.Quart, Enum.EasingDirection.Out);
  TweenService.Create(dome, info, { Size: new Vector3(90, 90, 90), Transparency: 1 }).Play();
  TweenService.Create(light, info, { Brightness: 0 }).Play();
  task.delay(1.3, () => dome.Destroy());
  // A ring of confetti cannons round it.
  const holder = new Instance('Attachment');
  holder.WorldPosition = at;
  holder.Parent = Workspace.Terrain;
  const confetti = emitter(holder, {
    texture: TEX.chip, color: new ColorSequence(color, FX.gold), size: grow(0.6, 0.4), transparency: fade(0, 1), lifetime: [2, 3.5],
    speed: [40, 80], spread: 50, drag: 1.5, accel: new Vector3(0, -25, 0), spin: [-500, 500],
  });
  confetti.Emit(math.floor(160 * fxScale()) + 30);
  task.delay(4, () => holder.Destroy());
  play('confettiBoom');
  play('capture');
  shake(0.5);
  slowMo(1.1, 0.3);
}

export function startHeist(): void {
  const folder = new Instance('Folder');
  folder.Name = 'HeistFx';
  folder.Parent = Workspace;
  const dressed: (EggDress | undefined)[] = [undefined, undefined];
  const carriers = new Map<Model, CarrierFx>();
  let clock = 0;

  onEggCapture((t, at) => celebrate(at.add(new Vector3(0, 10, 0)), 1 - t));
  RunService.RenderStepped.Connect((dt) => {
    clock += dt;
    const on = modeId() === 'capture_the_flag';
    const carrying = new Set<number>();
    for (let t = 0; t < 2; t++) {
      const egg = Workspace.FindFirstChild(`GoldenEgg${t}`) as BasePart | undefined;
      if (!on || !egg) {
        dressed[t]?.halo.Destroy();
        dressed[t]?.ring.forEach((r) => r.Destroy());
        dressed[t]?.timer.Destroy();
        dressed[t] = undefined;
        continue;
      }
      if (dressed[t]?.egg !== egg) dressed[t] = dress(egg, folder);
      const d = dressed[t]!;
      // The server outlines both eggs in barn colours; on this screen they're ours and theirs.
      const side = matchColor(t, mySide());
      const outline = egg.FindFirstChildOfClass('Highlight');
      if (outline && outline.OutlineColor !== side) {
        outline.OutlineColor = side;
        const glow = egg.FindFirstChildOfClass('PointLight');
        if (glow) glow.Color = side;
      }
      const status = tostring(state.GetAttribute(`egg${t}`) ?? '');
      const pos = egg.Position;
      // Halo under the egg, turning.
      d.halo.CFrame = new CFrame(pos.sub(new Vector3(0, 1.6, 0))).mul(CFrame.Angles(0, clock, math.pi / 2));
      // Only out in the field: at home the egg has its pedestal and nest (barnInterior.ts).
      d.halo.Transparency = status !== 'dropped' ? 1 : 0.75 + math.sin(clock * 3) * 0.08;
      // Return timer.
      const left = num(`egg${t}Return`);
      const dropped = status === 'dropped' && left > 0;
      // On the floor the egg lies on (a barn floor isn't terrain).
      if (dropped) layRing(d.ring, pos.X, pos.Z, 5.5, undefined, pos.Y - egg.Size.Y / 2);
      const lit = math.ceil(left);
      d.ring.forEach((s, i) => (s.Transparency = !dropped ? 1 : i < lit ? (left < 5 && math.floor(clock * 4) % 2 === 0 ? 0.5 : 0) : 0.85));
      d.timer.Enabled = dropped;
      if (dropped) d.timerText.Text = `${lit}`;
      // Carrier.
      const carrier = num(`egg${t}Carrier`, -1);
      if (status === 'carried' && carrier >= 0) carrying.add(carrier);
    }

    for (const p of everyone()) {
      const c = p.Character;
      const root = c?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (!c || !root) continue;
      const has = carrying.has(p.UserId);
      let fx = carriers.get(c);
      if (has && !fx) {
        fx = carrierFx(c, root);
        carriers.set(c, fx);
      }
      if (fx && !has) {
        fx.glow.Destroy();
        fx.trail.Destroy();
        for (const h of fx.holders) h.Destroy();
        carriers.delete(c);
      } else if (fx) fx.glow.FillTransparency = 0.7 + math.sin(clock * 6) * 0.1;
    }
    for (const [c] of carriers) if (!c.Parent) carriers.delete(c);
  });
}
