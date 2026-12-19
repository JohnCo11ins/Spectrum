// Services straight from the game: imports would wait for ReplicatedStorage, which arrives later.
const ContentProvider = game.GetService('ContentProvider');
const UserInputService = game.GetService('UserInputService');
const Players = game.GetService('Players');
const ReplicatedFirst = game.GetService('ReplicatedFirst');
const ReplicatedStorage = game.GetService('ReplicatedStorage');
const TweenService = game.GetService('TweenService');

/**
 * The loading screen (plan 9.21, UI overhaul), shown the moment the game starts instead of
 * Roblox's blank one: the game's real heroes on its real farm as soon as they have arrived
 * (client/poster.ts), the name in big gold letters,
 * a glossy gold loading bar, the name of today's farm once the server shares it, and rotating tips on a dark plate in the game's house style. It runs from ReplicatedFirst before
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

// Backdrop: a plain warm dark with the light behind the logo, for the second or two until the game's
// own heroes are standing on the farm behind it (client/poster.ts); then it clears and there they are.
const sky = frame(gui, { Size: UDim2.fromScale(1, 1), BackgroundColor3: new Color3(1, 1, 1), ZIndex: 0 });
gradient(sky, new ColorSequence([
  new ColorSequenceKeypoint(0, Color3.fromRGB(96, 44, 20)),
  new ColorSequenceKeypoint(0.5, Color3.fromRGB(60, 27, 14)),
  new ColorSequenceKeypoint(1, Color3.fromRGB(20, 10, 7)),
]));
// Shade for the words at the top and the foot, over the farm.
const shade = frame(gui, { Size: UDim2.fromScale(1, 1), BackgroundColor3: new Color3(1, 1, 1), ZIndex: 0 });
gradient(shade, new ColorSequence(Color3.fromRGB(20, 10, 6)), 90, new NumberSequence([
  new NumberSequenceKeypoint(0, 0.45), new NumberSequenceKeypoint(0.28, 1), new NumberSequenceKeypoint(0.6, 1), new NumberSequenceKeypoint(0.82, 0.25), new NumberSequenceKeypoint(1, 0.05),
]));

// The logo: big gold letters with a thick dark outline, bobbing gently.
const logo = frame(gui, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.38), Size: UDim2.fromScale(0.5, 0.17), BackgroundTransparency: 1 });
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

const farm = text(gui, { Text: 'Heading to the farm…', AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.765), Size: UDim2.fromScale(0.5, 0.034), Font: Enum.Font.FredokaOne, TextStrokeTransparency: 0.2, TextStrokeColor3: INK });

// A glossy gold bar.
const barBack = frame(gui, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.82), Size: UDim2.fromScale(0.36, 0.022), BackgroundColor3: Color3.fromRGB(40, 22, 14), BackgroundTransparency: 0.15 });
round(barBack, 999);
stroke(barBack, HAY, 2, 0.2);
const bar = frame(barBack, { Size: UDim2.fromScale(0.05, 1), BackgroundColor3: new Color3(1, 1, 1), ClipsDescendants: true });
round(bar, 999);
gradient(bar, new ColorSequence(Color3.fromRGB(255, 236, 150), Color3.fromRGB(236, 150, 36)));
const shine = frame(bar, { Size: UDim2.fromScale(0.25, 1), BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.4 });
gradient(shine, new ColorSequence(new Color3(1, 1, 1)), 0, new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, 0.3), new NumberSequenceKeypoint(1, 1)]));

// Tips on a dark plate in the house style.
// What is happening now, under the bar (UI audit E27), so a slow connection still shows progress.
const stepLabel = text(gui, { Text: 'Loading the map…', AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.836), Size: UDim2.fromScale(0.36, 0.026), Font: Enum.Font.BuilderSansBold, TextStrokeTransparency: 0.4, TextStrokeColor3: INK, TextColor3: CREAM });
const tipPlate = frame(gui, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.87), Size: UDim2.fromScale(0.56, 0.09), BackgroundColor3: Color3.fromRGB(46, 28, 18), BackgroundTransparency: 0.12 });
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

// The farm is up behind this screen: clear the sheet, and lift the logo off the heroes' faces.
let logoY = 0.38;
let posterAt = 0;
const poster = () => {
  if (player.GetAttribute('Poster') !== true || posterAt > 0) return;
  posterAt = os.clock();
  TweenService.Create(sky, new TweenInfo(0.7, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { BackgroundTransparency: 1 }).Play();
};
player.GetAttributeChangedSignal('Poster').Connect(poster);

const queued0 = math.max(1, ContentProvider.RequestQueueSize);
while (true) {
  const dt = task.wait();
  const now = os.clock();
  logo.Position = UDim2.fromScale(0.5, logoY + math.sin(now * 1.6) * 0.004);
  shine.Position = UDim2.fromScale(((now * 0.6) % 1.5) - 0.25, 0);
  if (posterAt > 0) logoY += (0.17 - logoY) * math.min(1, dt * 5);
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
  // The farm gets a proper look once it's up; a device still fetching it after 11 seconds goes on without.
  const held = posterAt > 0 && game.GetService('RunService').IsStudio() && game.GetService('Workspace').GetAttribute('DevHold') === true;
  const seen = held ? false : posterAt > 0 ? os.clock() - posterAt > 2.4 : waited > 11;
  if (held) continue;
  if (waited > 20 || (waited > 12 && loaded) || (waited > 2.5 && loaded && hudReady && queue < 8 && seen)) break;
}
bar.Size = UDim2.fromScale(1, 1);
task.wait(0.3);
// Dark again before the farm goes, then the lobby comes up out of it.
TweenService.Create(sky, new TweenInfo(0.3), { BackgroundTransparency: 0 }).Play();
task.wait(0.34);
player.SetAttribute('Poster', false);
task.wait(0.1);
const info = new TweenInfo(0.6, Enum.EasingStyle.Quad, Enum.EasingDirection.Out);
for (const d of gui.GetDescendants()) {
  if (d.IsA('Frame')) TweenService.Create(d, info, { BackgroundTransparency: 1 }).Play();
  else if (d.IsA('TextLabel')) TweenService.Create(d, info, { TextTransparency: 1, TextStrokeTransparency: 1 }).Play();
  else if (d.IsA('UIStroke')) TweenService.Create(d, info, { Transparency: 1 }).Play();
}
TweenService.Create(logoScale, info, { Scale: 1.15 }).Play();
task.wait(0.7);
gui.Destroy();
