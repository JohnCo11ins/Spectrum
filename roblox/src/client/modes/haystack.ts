import { CollectionService, Players, RunService, Workspace } from '@rbxts/services';
import { HILL_RADIUS } from 'shared/hill';
import { matchColor, mySide } from '../ui/style';
import { fxScale } from '../fxbudget';
import { FX } from '../fxstyle';
import { TEX, emitter, fade, grow } from '../weaponfx';
import { deco, layRing, modeId, num, segmentRing, state } from './kit';

/**
 * King of the Haystack (plan 10.06 to 10.08):
 * - the live haystack stands in a spotlight beam from the sky, and straw gusts up at both ends
 *   when it moves,
 * - a ring of boards round it fills up in the holding team's colour the longer they hold it,
 *   and flickers between colours when it's contested,
 * - ten seconds before it moves, a blinking ring and a NEXT sign show where it's going.
 */
const SEGMENTS = 48;
const FILL_SECONDS = 6;

function strawGust(at: Vector3): void {
  const holder = new Instance('Attachment');
  holder.WorldPosition = at;
  holder.Parent = Workspace.Terrain;
  const e = emitter(holder, {
    texture: TEX.chip, color: new ColorSequence(FX.straw, FX.husk), size: grow(0.7, 0.3), transparency: fade(0, 1),
    lifetime: [1.5, 3], speed: [25, 55], spread: 60, accel: new Vector3(0, -18, 0), spin: [-400, 400], drag: 1,
  });
  const dust = emitter(holder, {
    texture: TEX.smoke, color: FX.straw, size: grow(6, 18), transparency: fade(0.4, 1), lifetime: [1.5, 2.5], speed: [10, 20], spread: 80, drag: 1,
  });
  e.Emit(math.floor(90 * fxScale()) + 10);
  dust.Emit(math.floor(14 * fxScale()) + 3);
  task.delay(4, () => holder.Destroy());
}

/**
 * Every haystack site stands all match, but only the live one flies its pennant and gold ball:
 * the old one left behind looked just as live (playtest #169). Its straw dulls a little too.
 * Client-side only, checked a few times a second (sites stream in and out).
 */
let sitesAt = -1;
function sleepSites(x: number, z: number, clock: number): void {
  if (clock - sitesAt < 0.4) return;
  sitesAt = clock;
  for (const site of CollectionService.GetTagged('HillSite')) {
    if (!site.IsA('Model')) continue;
    const at = site.GetPivot().Position;
    const live = new Vector2(at.X - x, at.Z - z).Magnitude < 30;
    for (const d of site.GetDescendants()) {
      if (!d.IsA('BasePart')) continue;
      // The pennant (cloth mesh, or the plain part before it) and the brass ball show only on the live hill.
      const flag = (d.ClassName === 'Part' && d.Transparency < 1) || d.Name === 'brass' || d.Name === 'teamcloth';
      if (flag) d.LocalTransparencyModifier = live ? 0 : 1;
      if (d.Name === 'straw' && d.IsA('MeshPart')) {
        const was = d.GetAttribute('LiveColor');
        if (!typeIs(was, 'Color3')) d.SetAttribute('LiveColor', d.Color);
        const own = (d.GetAttribute('LiveColor') as Color3 | undefined) ?? d.Color;
        d.Color = live ? own : own.Lerp(Color3.fromRGB(150, 140, 120), 0.45);
      }
    }
  }
}

/** The stakes last tinted: they're planted again each time the haystack moves. */
let tinted: Instance | undefined;

/** The server lights the hill in the holder's barn colour; on this screen it's friend or foe. */
function tintHill(color: Color3): void {
  const marker = Workspace.FindFirstChild('HillRing') as BasePart | undefined;
  const beam = marker?.FindFirstChild('HillBeacon') as BasePart | undefined;
  const stakes = marker?.FindFirstChild('HillStakes');
  if (beam) beam.Color = color;
  if (!marker || (marker.Color === color && stakes === tinted)) return;
  marker.Color = color;
  tinted = stakes;
  for (const d of stakes?.GetDescendants() ?? []) {
    if (d.IsA('SurfaceAppearance') && d.Parent?.Name === 'teamcloth') d.Color = color;
    else if (d.IsA('BasePart') && d.Name === 'HillLamp') d.Color = color;
    else if (d.IsA('PointLight')) d.Color = color;
  }
}

export function startHaystack(): void {
  const folder = new Instance('Folder');
  folder.Name = 'HaystackFx';
  folder.Parent = Workspace;
  let ring: BasePart[] | undefined;
  let heights: number[] = [];
  let upcoming: BasePart[] | undefined;
  let nextHeights: number[] = [];
  let sign: BillboardGui | undefined;
  let mark: Part | undefined;
  let signText: TextLabel | undefined;
  let beamTop: Part | undefined;
  let beam: Beam | undefined;
  let lastX: number | undefined;
  let lastZ = 0;
  let holder = -1;
  let held = 0;
  let clock = 0;

  const build = () => {
    ring = segmentRing(folder, SEGMENTS, FX.butter, 2.4);
    upcoming = segmentRing(folder, 24, FX.butter, 1);
    // The spotlight: a beam from high above, wide at the bottom, plus a real light pointing down.
    beamTop = deco(folder, new Vector3(1, 1, 1), FX.butter, Enum.Material.Neon);
    beamTop.Transparency = 1;
    const a0 = new Instance('Attachment');
    a0.Parent = beamTop;
    const a1 = new Instance('Attachment');
    a1.Name = 'Foot';
    a1.Parent = Workspace.Terrain;
    beam = new Instance('Beam');
    beam.Attachment0 = a0;
    beam.Attachment1 = a1;
    beam.Width0 = 6;
    beam.Width1 = HILL_RADIUS * 2;
    beam.FaceCamera = true;
    beam.LightEmission = 1;
    beam.LightInfluence = 0;
    beam.Segments = 1;
    beam.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.95), new NumberSequenceKeypoint(0.7, 0.8), new NumberSequenceKeypoint(1, 0.7)]);
    beam.Parent = beamTop;
    const spot = new Instance('SpotLight');
    spot.Face = Enum.NormalId.Bottom;
    spot.Angle = 30;
    spot.Range = 60;
    spot.Brightness = 4;
    spot.Shadows = true;
    spot.Parent = beamTop;
    mark = deco(folder, new Vector3(1, 1, 1), FX.butter);
    mark.Transparency = 1;
    sign = new Instance('BillboardGui');
    sign.Adornee = mark;
    sign.Size = UDim2.fromOffset(150, 46);
    sign.AlwaysOnTop = true;
    sign.MaxDistance = 2000;
    sign.LightInfluence = 0;
    sign.ResetOnSpawn = false;
    // Billboards only draw from the player's own gui (pointed at a part in the world).
    sign.Parent = Players.LocalPlayer.WaitForChild('PlayerGui');
    const bg = new Instance('Frame');
    bg.Size = UDim2.fromScale(1, 1);
    bg.BackgroundColor3 = Color3.fromRGB(64, 36, 22);
    bg.Parent = sign;
    const c = new Instance('UICorner');
    c.CornerRadius = new UDim(0, 10);
    c.Parent = bg;
    const st = new Instance('UIStroke');
    st.Color = FX.butter;
    st.Thickness = 2;
    st.Parent = bg;
    signText = new Instance('TextLabel');
    signText.BackgroundTransparency = 1;
    signText.Size = UDim2.fromScale(1, 1);
    signText.Font = Enum.Font.FredokaOne;
    signText.TextScaled = true;
    signText.TextColor3 = FX.butter;
    signText.Parent = bg;
    const pad = new Instance('UIPadding');
    pad.PaddingTop = new UDim(0, 6);
    pad.PaddingBottom = new UDim(0, 6);
    pad.Parent = bg;
  };

  RunService.RenderStepped.Connect((dt) => {
    clock += dt;
    const on = modeId() === 'king_of_the_hill' && state.GetAttribute('hillX') !== undefined;
    folder.Parent = on ? Workspace : undefined;
    if (!on) {
      if (sign) sign.Enabled = false;
      lastX = undefined;
      return;
    }
    if (!ring) build();
    const x = num('hillX');
    const z = num('hillZ');
    sleepSites(x, z, clock);
    const top = num('hillY');
    const base = top - 20;
    if (lastX !== x || lastZ !== z) {
      // Moved: gusts where it was and where it lands, and the ground under the ring again.
      if (lastX !== undefined) {
        strawGust(new Vector3(lastX, base + 4, lastZ));
        strawGust(new Vector3(x, base + 4, z));
      }
      lastX = x;
      lastZ = z;
      heights = [];
      held = 0;
    }

    // Spotlight.
    beamTop!.CFrame = new CFrame(new Vector3(x, top + 140, z));
    (Workspace.Terrain.FindFirstChild('Foot') as Attachment).WorldPosition = new Vector3(x, base, z);

    // Capture ring.
    const h = num('hillHolder', -1);
    if (h !== holder) {
      holder = h;
      held = 0;
    }
    held += dt;
    if (h >= 0) tintHill(matchColor(h, mySide()));
    const fill = h >= 0 ? math.clamp(held / FILL_SECONDS, 0, 1) : 0;
    layRing(ring!, x, z, HILL_RADIUS, heights);
    // On snow, pale butter and cream vanish: a deep straw orange instead (playtest #164).
    const snowy = state.GetAttribute('biome') === 'winter';
    const idle = snowy ? Color3.fromRGB(232, 140, 40) : FX.butter;
    const empty = snowy ? Color3.fromRGB(190, 120, 50) : FX.cream;
    ring!.forEach((s, i) => {
      const t = i / SEGMENTS;
      if (h >= 0) {
        const lit = t < fill;
        s.Color = lit ? matchColor(h, mySide()) : empty;
        s.Transparency = lit ? 0 : 0.4;
      } else if (h === -2) {
        // Contested: flicker between the two teams' colours.
        const flip = math.floor(clock * 8 + i * 0.5) % 2 === 0;
        s.Color = flip ? matchColor(0, mySide()) : matchColor(1, mySide());
        s.Transparency = 0.15;
      } else {
        s.Color = idle;
        s.Transparency = (snowy ? 0.05 : 0.2) + math.sin(clock * 2 + t * math.pi * 4) * 0.15;
      }
    });

    // Where it goes next.
    const moveIn = num('hillMoveIn', 99);
    const nx = num('hillNextX');
    const nz = num('hillNextZ');
    const soon = moveIn <= 10 && state.GetAttribute('phase') === 'live';
    const blink = math.floor(clock * 3) % 2 === 0;
    if (soon) layRing(upcoming!, nx, nz, HILL_RADIUS * 0.8, nextHeights);
    else nextHeights = [];
    upcoming!.forEach((s) => (s.Transparency = soon ? (blink ? 0.1 : 0.6) : 1));
    sign!.Enabled = soon;
    if (soon) {
      mark!.CFrame = new CFrame(nx, (nextHeights[0] ?? base) + 18, nz);
      signText!.Text = `NEXT HAYSTACK  ${math.ceil(moveIn)}`;
    }
  });
}
