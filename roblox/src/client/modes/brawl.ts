import { Players, ReplicatedStorage, RunService, Workspace } from '@rbxts/services';
import { fxScale } from '../fxbudget';
import { FX } from '../fxstyle';
import { TEX, emitter, fade, grow } from '../weaponfx';
import { deco, modeId } from './kit';
import { hiddenFromMe } from '../vanish';
import { everyone } from 'shared/roster';

/**
 * Barnyard Brawl and streaks (plan 10.09, 10.10):
 * - the player with the most knockouts wears a gold crown, with a crown marker over it that
 *   shows through walls from anywhere on the farm,
 * - three knockouts in a row without falling leave a glowing trail; five set the animal alight.
 *   Streaks show in every mode.
 */
const GOLD = Color3.fromRGB(255, 200, 50);

const VELVET = Color3.fromRGB(150, 24, 40);
const FUR = Color3.fromRGB(246, 240, 228);
const GEMS = [Color3.fromRGB(225, 35, 60), Color3.fromRGB(40, 120, 255), Color3.fromRGB(40, 190, 110)];

/** One crown part, placed by its offset from the crown's centre each frame. */
function piece(m: Model, size: Vector3, color: Color3, material: Enum.Material, offset: CFrame, shape?: Enum.PartType): Part {
  const p = deco(m, size, color, material, shape);
  p.SetAttribute('Offset', offset);
  if (material === Enum.Material.Metal) p.Reflectance = 0.25;
  return p;
}

/**
 * A storybook crown: a red velvet cap inside a gold band, white fur round the bottom, eight
 * gold points (tall and short in turn) with pearls, gems set round the band and a gold orb on top.
 */
function buildCrown(): Model {
  const m = new Instance('Model');
  m.Name = 'LeaderCrown';
  const R = 1.05;
  const metal = Enum.Material.Metal;
  // The band, in flat gold segments round the head.
  const band = piece(m, new Vector3(0.1, 0.1, 0.1), GOLD, metal, new CFrame());
  band.Transparency = 1;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * math.pi * 2;
    const at = CFrame.Angles(0, -a, 0).mul(new CFrame(R, 0, 0));
    piece(m, new Vector3(0.12, 0.62, 0.44), GOLD, metal, at);
    // White fur rolled round the bottom edge.
    piece(m, new Vector3(0.42, 0.42, 0.42), FUR, Enum.Material.Fabric, CFrame.Angles(0, -a, 0).mul(new CFrame(R + 0.06, -0.36, 0)), Enum.PartType.Ball);
  }
  // Points: diamonds half hidden in the band, so a gold triangle stands above it, each topped by a pearl.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * math.pi * 2;
    const tall = i % 2 === 0;
    const d = tall ? 0.78 : 0.56;
    const turn = CFrame.Angles(0, -a, 0).mul(new CFrame(R, 0.3, 0));
    piece(m, new Vector3(0.1, d, d), GOLD, metal, turn.mul(CFrame.Angles(math.pi / 4, 0, 0)));
    piece(m, new Vector3(0.2, 0.2, 0.2), FUR, Enum.Material.SmoothPlastic, turn.mul(new CFrame(0, d * 0.71 + 0.05, 0)), Enum.PartType.Ball);
    // A gem on the band under every tall point.
    if (tall) piece(m, new Vector3(0.1, 0.24, 0.24), GEMS[(i / 2) % 3], Enum.Material.Glass, CFrame.Angles(0, -a, 0).mul(new CFrame(R + 0.08, 0.02, 0)).mul(CFrame.Angles(math.pi / 4, 0, 0)));
  }
  // The velvet cap, and a little gold orb and cross on top.
  piece(m, new Vector3(1.9, 1.15, 1.9), VELVET, Enum.Material.Fabric, new CFrame(0, 0.2, 0), Enum.PartType.Ball);
  piece(m, new Vector3(0.36, 0.36, 0.36), GOLD, metal, new CFrame(0, 0.86, 0), Enum.PartType.Ball);
  piece(m, new Vector3(0.08, 0.34, 0.08), GOLD, metal, new CFrame(0, 1.15, 0));
  piece(m, new Vector3(0.24, 0.08, 0.08), GOLD, metal, new CFrame(0, 1.18, 0));
  // The ready-made crown (object overhaul 4.07) in place of the parts, once uploaded: each of
  // its meshes is placed by its offset from the crown's centre, like the parts were.
  const art = ReplicatedStorage.FindFirstChild('Props')?.FindFirstChild('crown');
  if (art && art.IsA('Model')) {
    for (const p of m.GetChildren()) if (p.IsA('BasePart') && p !== band) p.Destroy();
    for (const src of art.GetChildren()) {
      if (!src.IsA('BasePart')) continue;
      const p = src.Clone();
      p.Anchored = true;
      p.CanCollide = false;
      p.CanQuery = false;
      p.CanTouch = false;
      p.CastShadow = false;
      p.SetAttribute('Offset', art.GetPivot().ToObjectSpace(src.CFrame));
      p.Parent = m;
    }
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
      for (const p of everyone()) {
        const k = p.GetAttribute('Knockouts');
        if (typeIs(k, 'number') && k > best) {
          best = k;
          leader = p;
        }
      }
    }
    const head = leader?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const alive = (leader?.Character?.FindFirstChildOfClass('Humanoid')?.Health ?? 0) > 0;
    if (leader && head && alive && !hiddenFromMe(leader.Character)) {
      crown ??= buildCrown();
      // Sat on the top of the animal's head (the top of its body mesh).
      const body = leader.Character!.FindFirstChild('AnimalPart', true) as BasePart | undefined;
      const topY = body ? body.Position.Y + body.Size.Y / 2 + 0.4 : head.Position.Y + 2.4;
      // Facing the way the animal faces, worn at a slight jaunty tilt.
      const at = new CFrame(head.Position.X, topY, head.Position.Z).mul(head.CFrame.Rotation).mul(CFrame.Angles(-0.08, 0, 0.12));
      const firstPerson = leader === Players.LocalPlayer && (Workspace.CurrentCamera?.CFrame.Position.sub(head.Position).Magnitude ?? 10) < 3;
      for (const p of crown.GetChildren()) {
        if (!p.IsA('BasePart')) continue;
        p.CFrame = at.mul(p.GetAttribute('Offset') as CFrame);
        // Your own crown would sit in front of your eyes in first person.
        if (p.Transparency < 1) p.LocalTransparencyModifier = firstPerson ? 1 : 0;
      }
      const marker = (Players.LocalPlayer.FindFirstChild('PlayerGui')?.FindFirstChild('LeaderMarker') as BillboardGui | undefined);
      if (marker) marker.Enabled = leader !== Players.LocalPlayer;
    } else if (crown) {
      crown.Destroy();
      crown = undefined;
    }

    // ---- streaks
    const scale = fxScale();
    for (const p of everyone()) {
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
      const hidden = hiddenFromMe(c);
      fx.trail.Enabled = n >= 3 && !hidden;
      fx.trail.Color = hot ? new ColorSequence(Color3.fromRGB(255, 220, 90), Color3.fromRGB(255, 70, 20)) : new ColorSequence(FX.butter, FX.gold);
      fx.fire.Rate = hot && !hidden ? 40 * scale + 6 : 0;
      fx.embers.Rate = hot && !hidden ? 12 * scale : 0;
    }
    for (const [c, fx] of streaks)
      if (!c.Parent) streaks.delete(c);
  });
}
