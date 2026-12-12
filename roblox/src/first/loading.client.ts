// Services straight from the game: imports would wait for ReplicatedStorage, which arrives later.
const ContentProvider = game.GetService('ContentProvider');
const Players = game.GetService('Players');
const ReplicatedFirst = game.GetService('ReplicatedFirst');
const ReplicatedStorage = game.GetService('ReplicatedStorage');
const TweenService = game.GetService('TweenService');

/**
 * The loading screen (plan 9.21), shown the moment the game starts instead of Roblox's blank
 * one: a warm barn-red glow with slowly swaying light rays, the game's name on a wood sign, a
 * golden egg rocking while it loads, the name of the farm this round is on once the
 * server shares it, a loading bar and rotating tips. It runs from ReplicatedFirst before
 * anything else, so it uses nothing but Roblox itself.
 */
const player = Players.LocalPlayer;
ReplicatedFirst.RemoveDefaultLoadingScreen();

const CREAM = Color3.fromRGB(255, 244, 222);
const SHADOW = Color3.fromRGB(40, 30, 20);
const FONT = Enum.Font.FredokaOne;
const TIPS = [
  'Slide down hills to build speed, then jet off the top.',
  'Splash weapons hit round corners: aim at their feet.',
  'Chickens fly highest, pigs slide fastest, cows take the most.',
  'Hold Tab to see the scoreboard.',
  'Press H to change your hero and loadout.',
  'Your settings are in the cog at the top left.',
  'Run your jetpack dry and it overheats: land to cool it down.',
  'Stay out of a fight for 5 seconds and you heal by yourself.',
  'Hold Alt to free the mouse pointer mid-match.',
  'Pick a weapon in the loadout to see it fire.',
];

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

const gui = new Instance('ScreenGui');
gui.Name = 'Loading';
gui.IgnoreGuiInset = true;
gui.DisplayOrder = 100;
gui.ResetOnSpawn = false;
gui.Parent = player.WaitForChild('PlayerGui');

// Backdrop: a deep warm barn-red glow, darker at the edges, with soft light rays from the top.
const sky = frame(gui, { Size: UDim2.fromScale(1, 1), BackgroundColor3: new Color3(1, 1, 1) });
const grad = new Instance('UIGradient');
grad.Rotation = 90;
grad.Color = new ColorSequence([
  new ColorSequenceKeypoint(0, Color3.fromRGB(120, 40, 30)),
  new ColorSequenceKeypoint(0.55, Color3.fromRGB(70, 24, 20)),
  new ColorSequenceKeypoint(1, Color3.fromRGB(30, 14, 12)),
]);
grad.Parent = sky;
const rays: Frame[] = [];
for (let i = 0; i < 5; i++) {
  const r = frame(sky, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, -0.1), Size: UDim2.fromScale(0.08, 1.3), BackgroundColor3: Color3.fromRGB(255, 220, 160), BackgroundTransparency: 0.93, Rotation: -40 + i * 20 });
  const g = new Instance('UIGradient');
  g.Rotation = 90;
  g.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.2), new NumberSequenceKeypoint(1, 1)]);
  g.Parent = r;
  rays.push(r);
}
// Vignette.
for (const [rot, size] of [[0, 0.35], [180, 0.35]] as const) {
  const v = frame(sky, { AnchorPoint: new Vector2(rot === 0 ? 0 : 1, 0), Position: UDim2.fromScale(rot === 0 ? 0 : 1, 0), Size: UDim2.fromScale(size, 1), BackgroundColor3: Color3.fromRGB(10, 5, 4) });
  const g = new Instance('UIGradient');
  g.Rotation = rot;
  g.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.3), new NumberSequenceKeypoint(1, 1)]);
  g.Parent = v;
}

// The game's sign in the middle, with its subtitle.
const signF = frame(gui, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.4), Size: UDim2.fromScale(0.44, 0.17), BackgroundColor3: Color3.fromRGB(122, 78, 46) });
const signAr = new Instance('UIAspectRatioConstraint');
signAr.AspectRatio = 4.2;
signAr.Parent = signF;
round(signF, 16);
const signGrad = new Instance('UIGradient');
signGrad.Rotation = 90;
signGrad.Color = new ColorSequence(Color3.fromRGB(150, 98, 60), Color3.fromRGB(100, 60, 34));
signGrad.Parent = signF;
const signRim = new Instance('UIStroke');
signRim.Color = CREAM;
signRim.Thickness = 4;
signRim.Parent = signF;
text(signF, { Text: 'CLUCKSTORM', Position: UDim2.fromScale(0.05, 0.1), Size: UDim2.fromScale(0.9, 0.62), TextColor3: Color3.fromRGB(255, 214, 90) });
text(signF, { Text: 'JETPACK FARMYARD SHOWDOWN', Position: UDim2.fromScale(0.15, 0.72), Size: UDim2.fromScale(0.7, 0.16), TextColor3: Color3.fromRGB(226, 206, 170), Font: Enum.Font.BuilderSansBold, TextStrokeTransparency: 1 });
const farm = text(gui, { Text: 'Heading to the farm…', AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.52), Size: UDim2.fromScale(0.5, 0.04), Font: Enum.Font.BuilderSansBold, TextStrokeTransparency: 0.6 });

// A golden egg that turns while it loads, beside the bar.
const egg = frame(gui, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.74), Size: UDim2.fromScale(0.045, 0.06), BackgroundColor3: Color3.fromRGB(255, 214, 90) });
const eggAr = new Instance('UIAspectRatioConstraint');
eggAr.AspectRatio = 0.78;
eggAr.Parent = egg;
round(egg, 999);
const eggGrad = new Instance('UIGradient');
eggGrad.Rotation = 35;
eggGrad.Color = new ColorSequence(Color3.fromRGB(255, 240, 170), Color3.fromRGB(220, 150, 30));
eggGrad.Parent = egg;
const eggRim = new Instance('UIStroke');
eggRim.Color = SHADOW;
eggRim.Thickness = 2;
eggRim.Transparency = 0.4;
eggRim.Parent = egg;
const blades = [egg];

const barBack = frame(gui, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.82), Size: UDim2.fromScale(0.36, 0.012), BackgroundColor3: Color3.fromRGB(255, 255, 255), BackgroundTransparency: 0.85 });
round(barBack, 10);
const bar = frame(barBack, { Size: UDim2.fromScale(0.05, 1), BackgroundColor3: Color3.fromRGB(255, 214, 90) });
round(bar, 10);
text(gui, { Text: 'TIP', AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.86), Size: UDim2.fromScale(0.1, 0.025), TextColor3: Color3.fromRGB(255, 214, 90), TextStrokeTransparency: 1 });
const tip = text(gui, { Text: TIPS[math.random(0, TIPS.size() - 1)], AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.89), Size: UDim2.fromScale(0.6, 0.03), Font: Enum.Font.BuilderSansBold, TextStrokeTransparency: 1, TextColor3: Color3.fromRGB(226, 206, 170) });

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
  for (const b of blades) b.Rotation = math.sin(os.clock() * 3) * 18;
  for (const [i, r] of ipairs(rays)) r.Rotation = -40 + (i - 1) * 20 + math.sin(os.clock() * 0.4 + i) * 4;
  const loaded = game.IsLoaded();
  const queue = ContentProvider.RequestQueueSize;
  const want = loaded ? math.clamp(1 - queue / math.max(queued0, queue + 1), 0.6, 1) : math.clamp(1 - queue / math.max(queued0, queue + 1), 0.05, 0.6);
  shown += (want - shown) * math.min(1, dt * 3);
  bar.Size = UDim2.fromScale(shown, 1);
  if (os.clock() - tipAt > 4) {
    tipAt = os.clock();
    tip.Text = TIPS[math.random(0, TIPS.size() - 1)];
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
task.wait(0.7);
gui.Destroy();
