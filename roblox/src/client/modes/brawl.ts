import { Players, RunService, Workspace } from '@rbxts/services';
import { fxScale } from '../fxbudget';
import { FX } from '../fxstyle';
import { TEX, emitter, fade, grow } from '../weaponfx';
import { deco, modeId } from './kit';

/**
 * Barnyard Brawl and streaks (plan 10.09, 10.10):
 * - the player with the most knockouts wears a gold crown, with a crown marker over it that
 *   shows through walls from anywhere on the farm,
 * - three knockouts in a row without falling leave a glowing trail; five set the animal alight.
 *   Streaks show in every mode.
 */
const GOLD = Color3.fromRGB(255, 200, 50);

function buildCrown(): Model {
  const m = new Instance('Model');
  m.Name = 'LeaderCrown';
  const band = deco(m, new Vector3(0.9, 2.6, 2.6), GOLD, Enum.Material.Metal, Enum.PartType.Cylinder);
  band.Reflectance = 0.3;
  band.SetAttribute('Offset', CFrame.Angles(0, 0, math.pi / 2));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * math.pi * 2;
    const spike = deco(m, new Vector3(0.45, 1.1, 0.45), GOLD, Enum.Material.Metal);
    spike.Reflectance = 0.3;
    spike.SetAttribute('Offset', new CFrame(math.cos(a) * 1.15, 0.8, math.sin(a) * 1.15));
    const ball = deco(m, new Vector3(0.45, 0.45, 0.45), GOLD, Enum.Material.Metal, Enum.PartType.Ball);
    ball.SetAttribute('Offset', new CFrame(math.cos(a) * 1.15, 1.45, math.sin(a) * 1.15));
    const gem = deco(m, new Vector3(0.4, 0.4, 0.2), i % 2 === 0 ? Color3.fromRGB(220, 40, 60) : Color3.fromRGB(60, 140, 255), Enum.Material.Neon);
    gem.SetAttribute('Offset', CFrame.Angles(0, -a + math.pi / 2, 0).mul(new CFrame(0, 0, -1.32)));
  }
  const light = new Instance('PointLight');
  light.Color = GOLD;
  light.Range = 10;
  light.Brightness = 2;
  light.Parent = band;
  // A crown marker seen through walls from anywhere.
  const tag = new Instance('BillboardGui');
  tag.Name = 'LeaderMarker';
  tag.Adornee = band;
  tag.AlwaysOnTop = true;
  tag.Size = UDim2.fromOffset(34, 34);
  tag.StudsOffset = new Vector3(0, 3, 0);
  tag.MaxDistance = 5000;
  tag.LightInfluence = 0;
  tag.ResetOnSpawn = false;
  tag.Parent = Players.LocalPlayer.WaitForChild('PlayerGui');
  m.Destroying.Connect(() => tag.Destroy());
  const disc = new Instance('Frame');
  disc.Size = UDim2.fromScale(1, 1);
  disc.BackgroundColor3 = Color3.fromRGB(64, 36, 22);
  disc.Parent = tag;
  const corner = new Instance('UICorner');
  corner.CornerRadius = new UDim(1, 0);
  corner.Parent = disc;
  const rim = new Instance('UIStroke');
  rim.Color = GOLD;
  rim.Thickness = 2;
  rim.Parent = disc;
  const glyph = new Instance('TextLabel');
  glyph.BackgroundTransparency = 1;
  glyph.Size = UDim2.fromScale(1, 1);
  glyph.Text = '♛';
  glyph.TextScaled = true;
  glyph.TextColor3 = GOLD;
  glyph.Font = Enum.Font.GothamBold;
  glyph.Parent = disc;
  m.Parent = Workspace;
  return m;
}

interface StreakFx {
  trail: Trail;
  fire: ParticleEmitter;
  embers: ParticleEmitter;
  holders: Attachment[];
}

function streakFx(root: BasePart): StreakFx {
  const a0 = new Instance('Attachment');
  a0.Position = new Vector3(0, 1.2, 0);
  a0.Parent = root;
  const a1 = new Instance('Attachment');
  a1.Position = new Vector3(0, -1.2, 0);
  a1.Parent = root;
  const trail = new Instance('Trail');
  trail.Attachment0 = a0;
  trail.Attachment1 = a1;
  trail.Lifetime = 0.5;
  trail.LightEmission = 1;
  trail.FaceCamera = true;
  trail.Transparency = fade(0.2, 1);
  trail.WidthScale = new NumberSequence(1, 0);
  trail.Enabled = false;
  trail.Parent = root;
  const at = new Instance('Attachment');
  at.Parent = root;
  const fire = emitter(at, {
    texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 220, 90), Color3.fromRGB(255, 70, 20)), size: grow(2.6, 0.6), transparency: fade(0.1, 1),
    lifetime: [0.4, 0.8], speed: [3, 7], spread: 25, accel: new Vector3(0, 10, 0), spin: [-90, 90], light: 1,
  });
  fire.Shape = Enum.ParticleEmitterShape.Sphere;
  fire.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
  const embers = emitter(at, {
    texture: TEX.sparks, color: Color3.fromRGB(255, 170, 60), size: grow(0.5, 0), lifetime: [0.6, 1.2], speed: [4, 10], spread: 60, accel: new Vector3(0, 6, 0), light: 1,
  });
  return { trail, fire, embers, holders: [a0, a1, at] };
}

export function startBrawl(): void {
  let crown: Model | undefined;
  const streaks = new Map<Model, StreakFx>();
  let clock = 0;

  RunService.RenderStepped.Connect((dt) => {
    clock += dt;
    // ---- leader crown (free-for-all)
    let leader: Player | undefined;
    if (modeId() === 'free_for_all') {
      let best = 0;
      for (const p of Players.GetPlayers()) {
        const k = p.GetAttribute('Knockouts');
        if (typeIs(k, 'number') && k > best) {
          best = k;
          leader = p;
        }
      }
    }
    const head = leader?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const alive = (leader?.Character?.FindFirstChildOfClass('Humanoid')?.Health ?? 0) > 0;
    if (leader && head && alive) {
      crown ??= buildCrown();
      // Just over the top of the animal (its whole model, not the root, which sits low).
      const [box, size] = leader.Character!.GetBoundingBox();
      const topY = box.Position.Y + size.Y / 2 + 1 + math.sin(clock * 2) * 0.15;
      const at = new CFrame(head.Position.X, topY, head.Position.Z).mul(CFrame.Angles(0, clock * 0.8, 0));
      for (const p of crown.GetChildren()) {
        if (!p.IsA('BasePart')) continue;
        p.CFrame = at.mul(p.GetAttribute('Offset') as CFrame);
        // Your own crown would sit in front of your eyes in first person.
        p.LocalTransparencyModifier = leader === Players.LocalPlayer ? 0.6 : 0;
      }
      const marker = (Players.LocalPlayer.FindFirstChild('PlayerGui')?.FindFirstChild('LeaderMarker') as BillboardGui | undefined);
      if (marker) marker.Enabled = leader !== Players.LocalPlayer;
    } else if (crown) {
      crown.Destroy();
      crown = undefined;
    }

    // ---- streaks
    const scale = fxScale();
    for (const p of Players.GetPlayers()) {
      const c = p.Character;
      const root = c?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (!c || !root) continue;
      const n = (p.GetAttribute('Streak') as number | undefined) ?? 0;
      let fx = streaks.get(c);
      if (n >= 3 && !fx) {
        fx = streakFx(root);
        streaks.set(c, fx);
      }
      if (!fx) continue;
      const hot = n >= 5;
      fx.trail.Enabled = n >= 3;
      fx.trail.Color = hot ? new ColorSequence(Color3.fromRGB(255, 220, 90), Color3.fromRGB(255, 70, 20)) : new ColorSequence(FX.butter, FX.gold);
      fx.fire.Rate = hot ? 40 * scale + 6 : 0;
      fx.embers.Rate = hot ? 12 * scale : 0;
    }
    for (const [c, fx] of streaks)
      if (!c.Parent) streaks.delete(c);
  });
}
