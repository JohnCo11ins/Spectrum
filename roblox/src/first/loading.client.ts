// Services straight from the game: imports would wait for ReplicatedStorage, which arrives later.
const ContentProvider = game.GetService('ContentProvider');
const UserInputService = game.GetService('UserInputService');
const Players = game.GetService('Players');
const ReplicatedFirst = game.GetService('ReplicatedFirst');
const ReplicatedStorage = game.GetService('ReplicatedStorage');
const TweenService = game.GetService('TweenService');

/**
 * The loading screen (plan 9.21, UI overhaul), shown the moment the game starts instead of
 * Roblox's blank one: a bright farm sunrise with the sun's rays turning behind the logo, rolling
 * hills, feathers and golden eggs drifting up, the name in big gold letters, a golden egg rocking
 * beside a glossy gold loading bar, the name of today's farm once the server shares it, and
 * rotating tips on a dark plate in the game's house style. It runs from ReplicatedFirst before
 * anything else, so it uses nothing but Roblox itself.
 */
const player = Players.LocalPlayer;
ReplicatedFirst.RemoveDefaultLoadingScreen();

const CREAM = Color3.fromRGB(255, 244, 222);
const SHADOW = Color3.fromRGB(40, 30, 20);
const FONT = Enum.Font.FredokaOne;
// The shared tip list (first/tips.ts), read straight from its module: it imports nothing, so it
// doesn't wait for ReplicatedStorage either (UI audit A23).
const tipsModule = (script.Parent as Instance).WaitForChild('tips') as ModuleScript;
const { nextTip } = require(tipsModule) as { nextTip: (input: 'keys' | 'pad' | 'touch', last?: string) => string };
/** What the player is holding, so a tip never names a key they don't have. */
function holding(): 'keys' | 'pad' | 'touch' {
  if (UserInputService.GetLastInputType().Name.find('Gamepad')[0] !== undefined) return 'pad';
  return UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled ? 'touch' : 'keys';
}

// The lobby song starts here, on the loading screen; client/music.ts takes the same Sound over
// once the game is in, so it never restarts.
const songModule = (script.Parent as Instance).WaitForChild('song') as ModuleScript;
const song = require(songModule) as { LOBBY_SONG: number; LOBBY_SONG_NAME: string; LOBBY_SONG_LEVEL: number };
if (song.LOBBY_SONG !== 0) {
  const SoundService = game.GetService('SoundService');
  const music = new Instance('Sound');
  music.Name = song.LOBBY_SONG_NAME;
  music.SoundId = `rbxassetid://${song.LOBBY_SONG}`;
  music.Looped = true;
  music.Volume = 0;
  music.Parent = SoundService;
  music.Play();
  TweenService.Create(music, new TweenInfo(1.5), { Volume: song.LOBBY_SONG_LEVEL }).Play();
}

function frame(parent: Instance, props: Partial<WritableInstanceProperties<Frame>>): Frame {
  const f = new Instance('Frame');
  f.BorderSizePixel = 0;
  for (const [k, v] of pairs(props as object)) (f as unknown as Record<string, unknown>)[k as string] = v;
  f.Parent = parent;
  return f;
}

function round(f: GuiObject, px: number): void {
  const c = new Instance('UICorner');
  c.CornerRadius = new UDim(0, px);
  c.Parent = f;
}

function text(parent: Instance, props: Partial<WritableInstanceProperties<TextLabel>>): TextLabel {
  const l = new Instance('TextLabel');
  l.BackgroundTransparency = 1;
  l.Font = FONT;
  l.TextColor3 = CREAM;
  l.TextStrokeColor3 = SHADOW;
  l.TextStrokeTransparency = 0.3;
  l.TextScaled = true;
  for (const [k, v] of pairs(props as object)) (l as unknown as Record<string, unknown>)[k as string] = v;
  l.Parent = parent;
  return l;
}

function stroke(f: GuiObject, color: Color3, thickness: number, transparency = 0): UIStroke {
  const st = new Instance('UIStroke');
  st.Color = color;
  st.Thickness = thickness;
  st.Transparency = transparency;
  st.ApplyStrokeMode = f.IsA('TextLabel') ? Enum.ApplyStrokeMode.Contextual : Enum.ApplyStrokeMode.Border;
  st.Parent = f;
  return st;
}

function gradient(f: GuiObject, color: ColorSequence, rotation = 90, transparency?: NumberSequence): UIGradient {
  const g = new Instance('UIGradient');
  g.Color = color;
  g.Rotation = rotation;
  if (transparency) g.Transparency = transparency;
  g.Parent = f;
  return g;
}

const HAY = Color3.fromRGB(255, 214, 90);
const INK = Color3.fromRGB(70, 34, 14);

const gui = new Instance('ScreenGui');
gui.Name = 'Loading';
gui.IgnoreGuiInset = true;
gui.DisplayOrder = 100;
gui.ResetOnSpawn = false;
gui.Parent = player.WaitForChild('PlayerGui');

// Backdrop (UI overhaul): a bright farm sunrise, gold at the top to a deep ember at the foot,
// with the sun's rays turning slowly behind the logo and rolling hills along the bottom.
const sky = frame(gui, { Size: UDim2.fromScale(1, 1), BackgroundColor3: new Color3(1, 1, 1) });
gradient(sky, new ColorSequence([
  new ColorSequenceKeypoint(0, Color3.fromRGB(255, 206, 110)),
  new ColorSequenceKeypoint(0.45, Color3.fromRGB(240, 120, 56)),
  new ColorSequenceKeypoint(1, Color3.fromRGB(96, 34, 22)),
]));
const sun = frame(sky, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.42), Size: UDim2.fromScale(1.6, 1.6), BackgroundTransparency: 1 });
const sunAr = new Instance('UIAspectRatioConstraint');
sunAr.Parent = sun;
const RAYS = 18;
for (let i = 0; i < RAYS; i++) {
  // A frame turns about its own middle, so each ray sits in the top half of a full-size holder.
  const arm = frame(sun, { Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1, Rotation: (360 / RAYS) * i });
  const r = frame(arm, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0), Size: UDim2.fromScale(0.06, 0.5), BackgroundColor3: Color3.fromRGB(255, 240, 190), BackgroundTransparency: 0.72 });
  gradient(r, new ColorSequence(new Color3(1, 1, 1)), 90, new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.7, 0.5), new NumberSequenceKeypoint(1, 0.2)]));
}
const glow = frame(sky, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.42), Size: UDim2.fromScale(0.55, 0.55), BackgroundColor3: Color3.fromRGB(255, 244, 200), BackgroundTransparency: 0.25 });
const glowAr = new Instance('UIAspectRatioConstraint');
glowAr.Parent = glow;
round(glow, 9999);
gradient(glow, new ColorSequence(new Color3(1, 1, 1)), 0, new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, 0.2), new NumberSequenceKeypoint(1, 1)]));
// Rolling hills, far and near.
for (const [y, h, c, x] of [[0.86, 0.5, Color3.fromRGB(70, 110, 46), 0.3], [0.9, 0.42, Color3.fromRGB(86, 132, 52), 0.78], [0.98, 0.4, Color3.fromRGB(50, 86, 34), 0.55]] as const) {
  const hill = frame(sky, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(x, y), Size: UDim2.fromScale(1.1, h), BackgroundColor3: c });
  round(hill, 9999);
}

// Feathers and little golden eggs drifting up through the light.
interface Drift {
  f: Frame;
  x: number;
  speed: number;
  sway: number;
  phase: number;
}
const drifts: Drift[] = [];
for (let i = 0; i < 16; i++) {
  const egg = i % 4 === 0;
  const f = frame(sky, {
    AnchorPoint: new Vector2(0.5, 0.5), Size: egg ? UDim2.fromOffset(14, 18) : UDim2.fromOffset(8, 22),
    BackgroundColor3: egg ? HAY : Color3.fromRGB(255, 250, 240), BackgroundTransparency: egg ? 0.1 : 0.25,
  });
  round(f, 999);
  drifts.push({ f, x: math.random(), speed: 0.03 + math.random() * 0.05, sway: 0.01 + math.random() * 0.03, phase: math.random() * 10 });
  f.Position = UDim2.fromScale(drifts[i].x, math.random());
}

// The logo: big gold letters with a thick dark outline, bobbing gently.
const logo = frame(gui, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.38), Size: UDim2.fromScale(0.62, 0.2), BackgroundTransparency: 1 });
const logoAr = new Instance('UIAspectRatioConstraint');
logoAr.AspectRatio = 4.4;
logoAr.Parent = logo;
const word = text(logo, { Text: 'CLUCKSTORM', Size: UDim2.fromScale(1, 0.8), TextColor3: new Color3(1, 1, 1), TextStrokeTransparency: 1 });
gradient(word, new ColorSequence([new ColorSequenceKeypoint(0, Color3.fromRGB(255, 248, 200)), new ColorSequenceKeypoint(0.55, HAY), new ColorSequenceKeypoint(1, Color3.fromRGB(230, 130, 30))]));
stroke(word, INK, 5);
const sub = frame(logo, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.84), Size: UDim2.fromScale(0.62, 0.22), BackgroundColor3: Color3.fromRGB(46, 28, 18), BackgroundTransparency: 0.1 });
round(sub, 999);
stroke(sub, HAY, 2, 0.3);
text(sub, { Text: 'JETPACK FARMYARD SHOWDOWN', Position: UDim2.fromScale(0.06, 0.18), Size: UDim2.fromScale(0.88, 0.64), TextColor3: HAY, Font: Enum.Font.FredokaOne, TextStrokeTransparency: 1 });
const logoScale = new Instance('UIScale');
logoScale.Scale = 0.6;
logoScale.Parent = logo;
TweenService.Create(logoScale, new TweenInfo(0.6, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale: 1 }).Play();

const farm = text(gui, { Text: 'Heading to the farm…', AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.56), Size: UDim2.fromScale(0.5, 0.04), Font: Enum.Font.FredokaOne, TextStrokeTransparency: 0.2, TextStrokeColor3: INK });

// A golden egg rocking on the left of a glossy gold bar.
const egg = frame(gui, { AnchorPoint: new Vector2(1, 0.5), Position: UDim2.fromScale(0.31, 0.785), Size: UDim2.fromScale(0.04, 0.06), BackgroundColor3: HAY });
const eggAr = new Instance('UIAspectRatioConstraint');
eggAr.AspectRatio = 0.78;
eggAr.Parent = egg;
round(egg, 999);
gradient(egg, new ColorSequence(Color3.fromRGB(255, 244, 180), Color3.fromRGB(220, 140, 26)), 35);
stroke(egg, INK, 2.5, 0.1);
const blades = [egg];

const barBack = frame(gui, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.785), Size: UDim2.fromScale(0.36, 0.022), BackgroundColor3: Color3.fromRGB(40, 22, 14), BackgroundTransparency: 0.15 });
round(barBack, 999);
stroke(barBack, HAY, 2, 0.2);
const bar = frame(barBack, { Size: UDim2.fromScale(0.05, 1), BackgroundColor3: new Color3(1, 1, 1), ClipsDescendants: true });
round(bar, 999);
gradient(bar, new ColorSequence(Color3.fromRGB(255, 236, 150), Color3.fromRGB(236, 150, 36)));
const shine = frame(bar, { Size: UDim2.fromScale(0.25, 1), BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.4 });
gradient(shine, new ColorSequence(new Color3(1, 1, 1)), 0, new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, 0.3), new NumberSequenceKeypoint(1, 1)]));

// Tips on a dark plate in the house style.
// What is happening now, under the bar (UI audit E27), so a slow connection still shows progress.
const stepLabel = text(gui, { Text: 'Loading the map…', AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.802), Size: UDim2.fromScale(0.36, 0.026), Font: Enum.Font.BuilderSansBold, TextStrokeTransparency: 0.4, TextStrokeColor3: INK, TextColor3: CREAM });
const tipPlate = frame(gui, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.835), Size: UDim2.fromScale(0.56, 0.09), BackgroundColor3: Color3.fromRGB(46, 28, 18), BackgroundTransparency: 0.12 });
round(tipPlate, 14);
stroke(tipPlate, HAY, 1.5, 0.5);
text(tipPlate, { Text: 'TIP', Position: UDim2.fromScale(0.03, 0.12), Size: UDim2.fromScale(0.1, 0.34), TextColor3: HAY, TextStrokeTransparency: 1, TextXAlignment: Enum.TextXAlignment.Left });
const tip = text(tipPlate, { Text: nextTip(holding()), Position: UDim2.fromScale(0.03, 0.48), Size: UDim2.fromScale(0.94, 0.38), Font: Enum.Font.BuilderSansBold, TextStrokeTransparency: 1, TextColor3: CREAM, TextXAlignment: Enum.TextXAlignment.Left });

const started = os.clock();
let shown = 0.05;
let tipAt = os.clock();
task.spawn(() => {
  const state = ReplicatedStorage.WaitForChild('MatchState', 60);
  const show = () => {
    const name = state?.GetAttribute('farm');
    if (typeIs(name, 'string') && name !== '') farm.Text = `Today's farm: ${name}`;
  };
  show();
  state?.GetAttributeChangedSignal('farm').Connect(show);
});

const queued0 = math.max(1, ContentProvider.RequestQueueSize);
while (true) {
  const dt = task.wait();
  const now = os.clock();
  for (const b of blades) b.Rotation = math.sin(now * 3) * 18;
  sun.Rotation = (now * 6) % 360;
  logo.Position = UDim2.fromScale(0.5, 0.38 + math.sin(now * 1.6) * 0.008);
  shine.Position = UDim2.fromScale(((now * 0.6) % 1.5) - 0.25, 0);
  for (const d of drifts) {
    let y = d.f.Position.Y.Scale - d.speed * dt;
    if (y < -0.05) y = 1.05;
    d.f.Position = UDim2.fromScale(d.x + math.sin(now * 1.3 + d.phase) * d.sway, y);
    d.f.Rotation = math.sin(now * 2 + d.phase) * 35;
  }
  const loaded = game.IsLoaded();
  const queue = ContentProvider.RequestQueueSize;
  const want = loaded ? math.clamp(1 - queue / math.max(queued0, queue + 1), 0.6, 1) : math.clamp(1 - queue / math.max(queued0, queue + 1), 0.05, 0.6);
  shown += (want - shown) * math.min(1, dt * 3);
  bar.Size = UDim2.fromScale(shown, 1);
  const hudUp = player.FindFirstChild('PlayerGui')?.FindFirstChild('CluckstormHud') !== undefined;
  // Which step of three, and a clock once it's slow, so a slow phone never looks frozen (UX audit R10).
  const step = !loaded ? (queue > 0 ? `1 of 3: Loading the map (${queue} left)` : '1 of 3: Loading the map') : !hudUp ? '2 of 3: Meeting the heroes' : '3 of 3: Opening the barn doors';
  const took = os.clock() - started;
  stepLabel.Text = took > 8 ? `${step} · ${math.floor(took)}s, still going` : `${step}…`;
  if (os.clock() - tipAt > 4) {
    tipAt = os.clock();
    tip.Text = nextTip(holding(), tip.Text);
  }
  // At least a short look at the art, then go once the game and the HUD are ready.
  const hudReady = player.FindFirstChild('PlayerGui')?.FindFirstChild('CluckstormHud') !== undefined;
  // At most 12 seconds once the game has loaded (launch phase 2, item 37), 20 in all.
  const waited = os.clock() - started;
  if (waited > 20 || (waited > 12 && loaded) || (waited > 2.5 && loaded && hudReady && queue < 8)) break;
}
bar.Size = UDim2.fromScale(1, 1);
task.wait(0.3);
const info = new TweenInfo(0.6, Enum.EasingStyle.Quad, Enum.EasingDirection.Out);
for (const d of gui.GetDescendants()) {
  if (d.IsA('Frame')) TweenService.Create(d, info, { BackgroundTransparency: 1 }).Play();
  else if (d.IsA('TextLabel')) TweenService.Create(d, info, { TextTransparency: 1, TextStrokeTransparency: 1 }).Play();
  else if (d.IsA('UIStroke')) TweenService.Create(d, info, { Transparency: 1 }).Play();
}
TweenService.Create(logoScale, info, { Scale: 1.15 }).Play();
task.wait(0.7);
gui.Destroy();
