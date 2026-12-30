import { Debris, Lighting, Players, RunService, TweenService, Workspace } from '@rbxts/services';
import { GAS_RADIUS, GAS_SECONDS, ROTTERS, type RotterKind } from 'shared/horde';
import { remote } from 'shared/net';
import { play, type CueName } from '../sound';
import { C, DISPLAY, corner, guiOf, isPhone, make, plate, screen, stroke } from '../ui/style';
import { TEX } from '../weaponfx';
import { modeId, state } from './kit';
import { KILL_ZONE_R, TOP_Y } from 'shared/mountain';
import { shakeLeaves } from '../foliage';
import { qualityLevel } from '../fxbudget';
import { boarComing, honkerHeard } from './mood';
import { eachSpecial, rotterAt } from './rotters';

/**
 * The specials' moves on this client (zombie plan phase 5): the Honker's scream ringing out, the
 * Spitter's glob arcing in with a mark where it will land, the Bloater's cloud and the blinding
 * haze for whoever is in it, the Old Boar's roar and its health bar, and each special's own cry
 * now and then, so you can pick it out of the crowd by ear (5.12). The server sends the moves on
 * the HordeAct remote; the cloud you're in comes as your "Gassed" attribute.
 */
const player = Players.LocalPlayer;
const SMOKE = 'rbxassetid://95699298649893'; // painted puff
const GLOB = Color3.fromRGB(150, 230, 60);
const GAS = Color3.fromRGB(150, 190, 80);
const DUST = Color3.fromRGB(150, 128, 100);

const CRIES: Partial<Record<RotterKind, CueName>> = {
  runner: 'runnerCry', brute: 'bruteCry', climber: 'climberCry', crow: 'crowCry', bloater: 'bloaterCry',
  honker: 'honk', spitter: 'spitterCry', boar: 'boarCry',
};

function fx(size: Vector3, color: Color3, cf: CFrame, material: Enum.Material = Enum.Material.Neon, shape: Enum.PartType = Enum.PartType.Ball): Part {
  const p = new Instance('Part');
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.Size = size;
  p.Color = color;
  p.Material = material;
  p.Shape = shape;
  p.CFrame = cf;
  p.Parent = Workspace.FindFirstChild('Rotters') ?? Workspace;
  return p;
}

/** A ring sweeping out over the ground from `at`, `reach` studs, then gone. */
function ring(at: Vector3, reach: number, color: Color3, seconds: number): void {
  // The drawn ring, faint and lying flat: a solid glowing disc filled the screen (launch audit).
  const r = fx(new Vector3(4, 0.1, 4), color, new CFrame(at), Enum.Material.SmoothPlastic, Enum.PartType.Block);
  r.Transparency = 1;
  const drawn = new Instance('Decal');
  drawn.Texture = TEX.ring;
  drawn.Color3 = color;
  drawn.Face = Enum.NormalId.Top;
  drawn.Transparency = 0.35;
  drawn.Parent = r;
  const how = new TweenInfo(seconds, Enum.EasingStyle.Quad, Enum.EasingDirection.Out);
  TweenService.Create(r, how, { Size: new Vector3(reach * 2, 0.1, reach * 2) }).Play();
  TweenService.Create(drawn, how, { Transparency: 1 }).Play();
  Debris.AddItem(r, seconds + 0.1);
}

/** The Honker screams: a ring goes out as far as the crowd it calls. */
function honk(at: Vector3): void {
  play('honk', { at });
  ring(at.sub(new Vector3(0, 2.5, 0)), 40, Color3.fromRGB(255, 200, 120), 0.9);
}

/** The Spitter's glob: a mark where it will land, then the glob arcing in and a splat. */
function spit(from: Vector3, to: Vector3, flight: number): void {
  play('spitLaunch', { at: from });
  // Where it's going: a ring on the ground you can step out of (it hits if you're still there).
  const mark = fx(new Vector3(0.2, 10, 10), GLOB, new CFrame(to.sub(new Vector3(0, 2.4, 0))).mul(CFrame.Angles(0, 0, math.pi / 2)), Enum.Material.Neon, Enum.PartType.Cylinder);
  mark.Transparency = 0.6;
  const glob = fx(new Vector3(1.1, 1.1, 1.1), GLOB, new CFrame(from));
  const trail = new Instance('ParticleEmitter');
  trail.Texture = SMOKE;
  trail.Color = new ColorSequence(GLOB);
  trail.LightEmission = 0.6;
  trail.Size = new NumberSequence(0.8, 0);
  trail.Transparency = new NumberSequence(0.3, 1);
  trail.Lifetime = new NumberRange(0.3, 0.5);
  trail.Rate = 40;
  trail.Speed = new NumberRange(0, 0);
  trail.Parent = glob;
  const t0 = os.clock();
  const lob = math.max(6, from.sub(to).Magnitude * 0.25);
  const step = RunService.RenderStepped.Connect(() => {
    const k = math.clamp((os.clock() - t0) / math.max(flight, 0.05), 0, 1);
    glob.CFrame = new CFrame(from.Lerp(to, k).add(new Vector3(0, math.sin(k * math.pi) * lob, 0)));
    mark.Transparency = 0.6 - k * 0.3;
    if (k < 1) return;
    step.Disconnect();
    play('spitSplat', { at: to });
    glob.Destroy();
    TweenService.Create(mark, new TweenInfo(1.5), { Transparency: 1, Size: new Vector3(0.2, 13, 13) }).Play();
    Debris.AddItem(mark, 1.6);
  });
}

/** A Bloater bursts: a sickly cloud the size of its reach that hangs, then thins out. */
function pop(at: Vector3): void {
  play('gasPop', { at });
  const cloud = fx(new Vector3(2, 2, 2), GAS, new CFrame(at), Enum.Material.SmoothPlastic);
  cloud.Transparency = 0.45;
  TweenService.Create(cloud, new TweenInfo(0.35, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Size: Vector3.one.mul(GAS_RADIUS * 2) }).Play();
  TweenService.Create(cloud, new TweenInfo(GAS_SECONDS, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { Transparency: 1 }).Play();
  const puffs = new Instance('ParticleEmitter');
  puffs.Texture = SMOKE;
  puffs.Color = new ColorSequence(GAS, Color3.fromRGB(90, 110, 60));
  puffs.Size = new NumberSequence(4, 9);
  puffs.Transparency = new NumberSequence(0.35, 1);
  puffs.Lifetime = new NumberRange(2, 3.5);
  puffs.Speed = new NumberRange(4, 10);
  puffs.SpreadAngle = new Vector2(180, 180);
  puffs.RotSpeed = new NumberRange(-30, 30);
  puffs.Enabled = false;
  puffs.Parent = cloud;
  puffs.Emit(26);
  Debris.AddItem(cloud, GAS_SECONDS + 0.5);
}

/** Something enormous puts a foot down at `at`: dust, and the trees and grass about it shaken. */
function tread(at: Vector3, power: number): void {
  play('boarStep', { at, vol: power });
  shakeLeaves(at.add(new Vector3(0, 10, 0)), 24, 1.6 * power);
  const foot = fx(new Vector3(8, 1, 8), DUST, new CFrame(at), Enum.Material.SmoothPlastic, Enum.PartType.Block);
  foot.Transparency = 1;
  const puffs = new Instance('ParticleEmitter');
  puffs.Texture = SMOKE;
  puffs.Color = new ColorSequence(DUST);
  puffs.Size = new NumberSequence(3, 9);
  puffs.Transparency = new NumberSequence(0.45, 1);
  puffs.Lifetime = new NumberRange(0.9, 1.6);
  puffs.Speed = new NumberRange(3, 9);
  puffs.SpreadAngle = new Vector2(70, 70);
  puffs.Enabled = false;
  puffs.Parent = foot;
  puffs.Emit(qualityLevel() >= 3 ? 10 : 5);
  Debris.AddItem(foot, 2);
}

/** Seconds of the Old Boar's arrival: something ploughs through the trees toward you before you can see what. */
const PLOUGH = 3;
/** Seconds between its footfalls once it's here. */
const FOOTFALL = 0.75;

/** The Old Boar's arrival and its tread (pacing plan phase 5). The camera is left alone. */
function boar(): (dt: number) => void {
  let known: Vector3 | undefined;
  let since = 0;
  let stepIn = 0;
  let last: Vector3 | undefined;
  return (dt) => {
    const from = boarComing();
    if (from && from !== known) {
      since = 0;
      stepIn = 0;
      last = undefined;
      play('boarCry', { at: from.add(new Vector3(0, 6, 0)), vol: 1.2 });
      play('forestCreak', { at: from });
    }
    if (from) known = from;
    if (!known) return;
    since += dt;
    stepIn -= dt;
    if (stepIn > 0) return;
    if (since < PLOUGH) {
      // From where it set off toward the top of the slope, a line of shaking trees.
      stepIn = 0.4;
      const rim = new Vector3(known.X, 0, known.Z).Unit.mul(KILL_ZONE_R + 6);
      const at = known.Lerp(new Vector3(rim.X, TOP_Y - 12, rim.Z), since / PLOUGH);
      tread(at, 1);
      play('twigSnap', { at });
      return;
    }
    stepIn = FOOTFALL;
    let here: Vector3 | undefined;
    eachSpecial((_, pos, kind) => {
      if (kind === 'boar') here = pos;
    });
    if (!here) {
      known = undefined;
      return;
    }
    if (last && last.sub(here).Magnitude > 2) tread(here, 0.7);
    last = here;
  };
}

/** Your own view while you're in a cloud: green, blurred, then clearing. */
function haze(): (dt: number) => void {
  const blur = new Instance('BlurEffect');
  blur.Name = 'BloaterGas';
  blur.SetAttribute('Cluckstorm', true); // (the sky clears out any effect not marked as ours)
  blur.Size = 0;
  blur.Enabled = false;
  blur.Parent = Lighting;
  const tint = new Instance('ColorCorrectionEffect');
  tint.Name = 'BloaterGasTint';
  tint.SetAttribute('Cluckstorm', true);
  tint.TintColor = new Color3(1, 1, 1);
  tint.Enabled = false;
  tint.Parent = Lighting;
  let level = 0;
  return (dt) => {
    const endsAt = player.GetAttribute('Gassed');
    const left = typeIs(endsAt, 'number') ? endsAt - Workspace.GetServerTimeNow() : 0;
    // In fast, out slowly over the last second and a half.
    const want = left > 0 ? math.clamp(left / 1.5, 0, 1) : 0;
    level += (want - level) * math.min(1, dt * (want > level ? 10 : 3));
    const on = level > 0.01;
    blur.Enabled = on;
    tint.Enabled = on;
    if (!on) return;
    blur.Size = 18 * level;
    tint.TintColor = new Color3(1, 1, 1).Lerp(Color3.fromRGB(170, 220, 120), level);
    tint.Saturation = -0.3 * level;
    tint.Brightness = -0.08 * level;
  };
}

interface BossBar {
  gui: ScreenGui;
  name: TextLabel;
  fill: Frame;
  lag: Frame;
}

/** The Old Boar's health across the top (5.09), with a pale bar that catches up behind the red. */
function newBossBar(): BossBar {
  // Measured like the top strip, so it sits just under the objective line and clear of the round panel.
  const canvas = screen('BossBar', 4, false, 0, Enum.ScreenInsets.DeviceSafeInsets);
  const gui = guiOf(canvas);
  gui.Enabled = false;
  const w = isPhone() ? 320 : 380;
  const f = plate(canvas, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 168), Size: UDim2.fromOffset(w, 56) }, C.bad);
  const name = make('TextLabel', {
    BackgroundTransparency: 1, Font: DISPLAY, TextSize: isPhone() ? 18 : 20, TextColor3: C.light, Text: '',
    Position: UDim2.fromOffset(14, 4), Size: new UDim2(1, -28, 0, 24), TextXAlignment: Enum.TextXAlignment.Center, ZIndex: 3,
  }, f);
  const track = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.2, BorderSizePixel: 0, Position: UDim2.fromOffset(14, 32), Size: new UDim2(1, -28, 0, 14), ZIndex: 3 }, f);
  corner(track, 6);
  stroke(track, C.dark, 1.5, 0.3);
  const lag = make('Frame', { BackgroundColor3: C.cream, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: 4 }, track);
  corner(lag, 6);
  const fill = make('Frame', { BackgroundColor3: C.bad, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: 5 }, track);
  corner(fill, 6);
  return { gui, name, fill, lag };
}

export function startSpecials(): void {
  remote('HordeAct').OnClientEvent.Connect((what: unknown, id: unknown, a: unknown, b: unknown, c: unknown) => {
    if (what === 'bite') play('rotterBite');
    else if (what === 'honk' && typeIs(a, 'Vector3')) {
      honk(a);
      // The one up in the trees (an event): its place shows for a moment.
      if (b === true) {
        honkerHeard.at = a;
        honkerHeard.time = os.clock();
      }
    } else if (what === 'spit' && typeIs(a, 'Vector3') && typeIs(b, 'Vector3') && typeIs(c, 'number')) spit(a, b, c);
    else if (what === 'pop' && typeIs(a, 'Vector3')) pop(a);
    else if (what === 'charge' && typeIs(id, 'number')) {
      const at = rotterAt(id);
      if (at) play('boarCry', { at: at[0], vol: 1.2 });
    }
  });
  const stepHaze = haze();
  const stepBoar = boar();
  let bar: BossBar | undefined;
  let lagShare = 1;
  let cryIn = 2;
  let bossUp = false;
  RunService.RenderStepped.Connect((dt) => {
    stepHaze(dt);
    const on = modeId() === 'zombie_survival' && state.GetAttribute('phase') === 'live';
    // The boss's bar.
    const hp = state.GetAttribute('bossHp');
    const showBar = on && typeIs(hp, 'number');
    if (showBar && !bossUp) play('bossArrives');
    bossUp = showBar;
    if (showBar || bar) {
      bar = bar ?? newBossBar();
      bar.gui.Enabled = showBar;
      if (showBar) {
        const share = math.clamp(hp as number, 0, 1);
        bar.name.Text = tostring(state.GetAttribute('bossName') ?? 'The Old Boar').upper();
        bar.fill.Size = UDim2.fromScale(share, 1);
        lagShare = lagShare < share ? share : lagShare + (share - lagShare) * math.min(1, dt * 2.5);
        bar.lag.Size = UDim2.fromScale(lagShare, 1);
      } else lagShare = 1;
    }
    // Now and then, one of the specials near you calls out.
    if (!on) return;
    stepBoar(dt);
    cryIn -= dt;
    if (cryIn > 0) return;
    cryIn = 1.6 + math.random() * 2.4;
    const cam = Workspace.CurrentCamera?.CFrame.Position ?? Vector3.zero;
    const near: [Vector3, RotterKind][] = [];
    eachSpecial((_, pos, kind) => {
      if (pos.sub(cam).Magnitude < (ROTTERS[kind].boss ? 600 : 260)) near.push([pos, kind]);
    });
    if (near.size() === 0) return;
    const [pos, kind] = near[math.random(0, near.size() - 1)];
    const cue = CRIES[kind];
    if (cue) play(cue, { at: pos.add(new Vector3(0, 3, 0)) });
  });
}
