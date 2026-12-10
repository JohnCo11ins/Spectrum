// Services straight from the game: imports would wait for ReplicatedStorage, which arrives later.
const ContentProvider = game.GetService('ContentProvider');
const Players = game.GetService('Players');
const ReplicatedFirst = game.GetService('ReplicatedFirst');
const ReplicatedStorage = game.GetService('ReplicatedStorage');
const TweenService = game.GetService('TweenService');

/**
 * The loading screen (plan 9.21), shown the moment the game starts instead of Roblox's blank
 * one: a painted farm at dawn (sky, sun, rolling hills, a red barn with a white X door and a
 * windmill), the game's name on a wood sign, the name of the farm this round is on once the
 * server shares it, a loading bar and rotating tips. It runs from ReplicatedFirst before
 * anything else, so it uses nothing but Roblox itself.
 */
const player = Players.LocalPlayer;
ReplicatedFirst.RemoveDefaultLoadingScreen();

const CREAM = Color3.fromRGB(255, 244, 222);
const SHADOW = Color3.fromRGB(40, 30, 20);
const BARN = Color3.fromRGB(150, 48, 38);
const FONT = Enum.Font.FredokaOne;
const TIPS = [
  'Slide down hills to build speed, then jet off the top.',
  'Splash weapons hit round corners: aim at their feet.',
  'Chickens fly highest, pigs slide fastest, cows take the most.',
  'Hold Tab to see the scoreboard.',
  'Press H to change your hero and loadout.',
  'Your settings are in the cog at the top left.',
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

// Sky: dawn gradient.
const sky = frame(gui, { Size: UDim2.fromScale(1, 1), BackgroundColor3: new Color3(1, 1, 1) });
const grad = new Instance('UIGradient');
grad.Rotation = 90;
grad.Color = new ColorSequence([
  new ColorSequenceKeypoint(0, Color3.fromRGB(120, 170, 230)),
  new ColorSequenceKeypoint(0.55, Color3.fromRGB(255, 200, 150)),
  new ColorSequenceKeypoint(1, Color3.fromRGB(255, 225, 170)),
]);
grad.Parent = sky;
const sun = frame(sky, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.72, 0.5), Size: UDim2.fromScale(0.16, 0.16), BackgroundColor3: Color3.fromRGB(255, 236, 170) });
new Instance('UIAspectRatioConstraint').Parent = sun;
round(sun, 999);

// Hills: big rounded frames overlapping the bottom.
const hill = (x: number, y: number, w: number, color: Color3) => {
  const h = frame(sky, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(x, y), Size: UDim2.fromScale(w, w * 1.6), BackgroundColor3: color });
  round(h, 9999);
  return h;
};
hill(0.2, 0.6, 0.9, Color3.fromRGB(110, 170, 80));
hill(0.85, 0.64, 0.8, Color3.fromRGB(95, 155, 70));
hill(0.5, 0.74, 1.2, Color3.fromRGB(125, 185, 90));

// The barn on the left hill: walls, roof, a white X door.
const barn = frame(sky, { AnchorPoint: new Vector2(0.5, 1), Position: UDim2.fromScale(0.24, 0.66), Size: UDim2.fromScale(0.16, 0.16), BackgroundColor3: BARN });
const ar = new Instance('UIAspectRatioConstraint');
ar.AspectRatio = 1.2;
ar.Parent = barn;
const roof = frame(barn, { AnchorPoint: new Vector2(0.5, 1), Position: UDim2.fromScale(0.5, 0.02), Size: UDim2.fromScale(0.86, 0.86), Rotation: 45, BackgroundColor3: Color3.fromRGB(110, 34, 28), ZIndex: 0 });
roof.Position = UDim2.fromScale(0.5, 0.42);
const door = frame(barn, { AnchorPoint: new Vector2(0.5, 1), Position: UDim2.fromScale(0.5, 1), Size: UDim2.fromScale(0.42, 0.6), BackgroundColor3: Color3.fromRGB(120, 36, 30), ZIndex: 2 });
const rim = new Instance('UIStroke');
rim.Color = CREAM;
rim.Thickness = 3;
rim.Parent = door;
for (const r of [50, -50]) frame(door, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: new UDim2(0, 4, 1.05, 0), Rotation: r * 0.66, BackgroundColor3: CREAM, ZIndex: 3 });
door.ClipsDescendants = true;

// A windmill on the right.
const mill = frame(sky, { AnchorPoint: new Vector2(0.5, 1), Position: UDim2.fromScale(0.82, 0.68), Size: UDim2.fromScale(0.012, 0.2), BackgroundColor3: Color3.fromRGB(230, 225, 215) });
const hub = frame(mill, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0), Size: UDim2.fromOffset(1, 1), BackgroundTransparency: 1 });
const blades: Frame[] = [];
for (let i = 0; i < 4; i++) {
  const b = frame(hub, { AnchorPoint: new Vector2(0.5, 1), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(10, 90), BackgroundColor3: Color3.fromRGB(240, 235, 225), Rotation: i * 90 });
  blades.push(b);
}

// Title sign, farm name, bar, tips.
const signF = frame(gui, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.1), Size: UDim2.fromScale(0.42, 0.16), BackgroundColor3: Color3.fromRGB(122, 78, 46) });
round(signF, 14);
const signRim = new Instance('UIStroke');
signRim.Color = CREAM;
signRim.Thickness = 4;
signRim.Parent = signF;
text(signF, { Text: 'CLUCKSTORM', Position: UDim2.fromScale(0.05, 0.12), Size: UDim2.fromScale(0.9, 0.76), TextColor3: Color3.fromRGB(255, 214, 90) });
const farm = text(gui, { Text: 'Heading to the farm…', AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.28), Size: UDim2.fromScale(0.5, 0.05) });
const barBack = frame(gui, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.86), Size: UDim2.fromScale(0.4, 0.022), BackgroundColor3: SHADOW, BackgroundTransparency: 0.3 });
round(barBack, 10);
const bar = frame(barBack, { Size: UDim2.fromScale(0.05, 1), BackgroundColor3: Color3.fromRGB(255, 214, 90) });
round(bar, 10);
const tip = text(gui, { Text: TIPS[math.random(0, TIPS.size() - 1)], AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.9), Size: UDim2.fromScale(0.6, 0.035), Font: Enum.Font.BuilderSansBold });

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
  for (const b of blades) b.Rotation += dt * 40;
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
  if (os.clock() - started > 2.5 && loaded && (hudReady || os.clock() - started > 20) && (queue < 8 || os.clock() - started > 12)) break;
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
