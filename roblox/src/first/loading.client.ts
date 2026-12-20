// Services straight from the game: imports would wait for ReplicatedStorage, which arrives later.
const ContentProvider = game.GetService('ContentProvider');
const Players = game.GetService('Players');
const ReplicatedFirst = game.GetService('ReplicatedFirst');
const TweenService = game.GetService('TweenService');

/**
 * From Roblox's own loading screen to the lobby in one fade. There is no loading screen of ours
 * (John, Dec 2026: too busy): just a plain dark sheet under Roblox's, so the farm is never seen
 * half built, which clears once the lobby is standing behind it. It runs from ReplicatedFirst
 * before anything else, so it uses nothing but Roblox itself.
 */
const player = Players.LocalPlayer;

// The lobby song starts here; client/music.ts takes the same Sound over once the game is in, so
// it never restarts.
const songModule = (script.Parent as Instance).WaitForChild('song') as ModuleScript;
const song = require(songModule) as { LOBBY_SONG: number; LOBBY_SONG_NAME: string; LOBBY_SONG_LEVEL: number };
if (song.LOBBY_SONG !== 0) {
  const music = new Instance('Sound');
  music.Name = song.LOBBY_SONG_NAME;
  music.SoundId = `rbxassetid://${song.LOBBY_SONG}`;
  music.Looped = true;
  music.Volume = 0;
  music.Parent = game.GetService('SoundService');
  music.Play();
  TweenService.Create(music, new TweenInfo(1.5), { Volume: song.LOBBY_SONG_LEVEL }).Play();
}

const playerGui = player.WaitForChild('PlayerGui');
const gui = new Instance('ScreenGui');
gui.Name = 'Loading';
gui.IgnoreGuiInset = true;
gui.ScreenInsets = Enum.ScreenInsets.None;
gui.DisplayOrder = 100;
gui.ResetOnSpawn = false;
const sheet = new Instance('Frame');
sheet.BorderSizePixel = 0;
sheet.BackgroundColor3 = Color3.fromRGB(20, 10, 7);
sheet.Size = UDim2.fromScale(1, 1);
// Nothing under it can be pressed before it can be seen.
sheet.Active = true;
sheet.Parent = gui;
// One quiet word for a slow device, so a dark screen never looks frozen (UX audit R10).
const slow = new Instance('TextLabel');
slow.BackgroundTransparency = 1;
slow.AnchorPoint = new Vector2(0.5, 0.5);
slow.Position = UDim2.fromScale(0.5, 0.5);
slow.Size = UDim2.fromOffset(300, 30);
slow.Font = Enum.Font.BuilderSansBold;
slow.TextSize = 20;
slow.TextColor3 = Color3.fromRGB(255, 244, 222);
slow.TextTransparency = 1;
slow.Text = 'Loading…';
slow.Parent = sheet;
gui.Parent = playerGui;

const SLOW_AFTER = 5;
const started = os.clock();
let said = false;
while (true) {
  task.wait();
  const waited = os.clock() - started;
  if (!said && waited > SLOW_AFTER) {
    said = true;
    TweenService.Create(slow, new TweenInfo(0.5), { TextTransparency: 0.3 }).Play();
  }
  const loaded = game.IsLoaded();
  const lobby = playerGui.FindFirstChild('Lobby') !== undefined;
  // Ready, or at most 12 seconds once the game has loaded (launch phase 2, item 37), 20 in all.
  if (waited > 20 || (waited > 12 && loaded) || (loaded && lobby && ContentProvider.RequestQueueSize < 8)) break;
}
// The stage draws once behind the sheet before it clears.
task.wait(0.2);
ReplicatedFirst.RemoveDefaultLoadingScreen();
const info = new TweenInfo(0.6, Enum.EasingStyle.Quad, Enum.EasingDirection.Out);
TweenService.Create(slow, new TweenInfo(0.15), { TextTransparency: 1 }).Play();
TweenService.Create(sheet, info, { BackgroundTransparency: 1 }).Play();
task.wait(0.65);
gui.Destroy();
