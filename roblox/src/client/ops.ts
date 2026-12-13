import { Players, ScriptContext, StarterGui } from '@rbxts/services';
import { remote } from 'shared/net';
import { NEWS, REPORT_REASONS } from 'shared/live';
import { lobbyStatus } from './ui/lobby';
import { lockerStatus } from './ui/locker';
import { settingsStatus } from './settings';
import { C, body, button, corner, make, popIn, screen, sign, stroke, title, LAYER } from './ui/style';
import { RunService } from '@rbxts/services';

/**
 * The live game on this screen (launch phase 9):
 * - errors on this device are sent to the server (at most one every 10 seconds) for analytics;
 * - the report window: pick a reason to tell the game's team, block the player, and a pointer
 *   to Roblox's own report button, which goes to Roblox's safety team;
 * - the news board in the lobby with what changed in the latest update;
 * - notes for moderators after a /kick or /ban.
 */
const player = Players.LocalPlayer;
let canvas: Frame | undefined;

export function openReport(target: Player): void {
  if (!canvas) return;
  canvas.FindFirstChild('Report')?.Destroy();
  const s = sign(canvas, { Name: 'Report', Size: UDim2.fromOffset(440, 330), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: 40 }, 3);
  title(s, { Text: `REPORT ${target.DisplayName.upper()}`, Size: new UDim2(1, -30, 0, 36), Position: UDim2.fromOffset(15, 12), ZIndex: 41, TextScaled: true });
  body(s, { Text: 'What happened? This tells the game’s team.', Size: new UDim2(1, -30, 0, 20), Position: UDim2.fromOffset(15, 52), ZIndex: 41 });
  REPORT_REASONS.forEach((r, i) => {
    const b = button(s, { Text: r, Size: UDim2.fromOffset(196, 38), Position: UDim2.fromOffset(15 + (i % 2) * 214, 82 + math.floor(i / 2) * 46), ZIndex: 41, TextSize: 16 }, C.cream);
    b.Activated.Connect(() => {
      remote('Report').FireServer(target.UserId, i);
      done.Text = 'Thanks, the team will look at it.';
    });
  });
  const done = body(s, {
    Text: 'For Roblox’s safety team too, open the Roblox menu (Esc or ☰), pick Report, then this player.',
    TextWrapped: true, Size: new UDim2(1, -30, 0, 44), Position: UDim2.fromOffset(15, 182), ZIndex: 41, TextSize: 14,
  });
  const block = button(s, { Text: 'BLOCK', Size: UDim2.fromOffset(130, 40), Position: new UDim2(0, 15, 1, -56), ZIndex: 41 }, C.bad);
  // Roblox asks its own "are you sure?" when blocking (UI audit B9), so this goes straight to it.
  block.Activated.Connect(() => pcall(() => StarterGui.SetCore('PromptBlockPlayer', target)));
  const close = button(s, { Text: 'CLOSE', Size: UDim2.fromOffset(130, 40), Position: new UDim2(1, -145, 1, -56), ZIndex: 41 }, C.cream);
  close.Activated.Connect(() => s.Destroy());
  popIn(s);
}

export function startOps(): void {
  canvas = screen('Ops', LAYER.ops);

  // Errors from this device.
  let last = -math.huge;
  ScriptContext.Error.Connect((msg, trace) => {
    if (os.clock() - last < 10) return;
    last = os.clock();
    remote('ClientError').FireServer(`${msg} @ ${trace.split('\n')[0] ?? ''}`.sub(1, 200));
  });

  // Moderator notes.
  remote('ModNote').OnClientEvent.Connect((text: unknown) => {
    if (!typeIs(text, 'string') || !canvas) return;
    const n = body(canvas, { Text: text, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 140), Size: UDim2.fromOffset(600, 30), TextColor3: C.hay, ZIndex: 45 });
    task.delay(5, () => n.Destroy());
  });

  // The news board, bottom right of the lobby.
  const latest = NEWS[0];
  if (latest) {
    const board = make('Frame', {
      BackgroundColor3: C.dark, BackgroundTransparency: 0.3, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -10),
      Size: UDim2.fromOffset(520, 42 + latest.lines.size() * 22), Visible: false,
    }, canvas);
    corner(board, 12);
    stroke(board, C.hay, 2, 0.4);
    title(board, { Text: `WHAT'S NEW · ${latest.version}`, Size: new UDim2(1, -20, 0, 24), Position: UDim2.fromOffset(12, 6), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, TextSize: 18 });
    latest.lines.forEach((line, i) =>
      body(board, { Text: `• ${line}`, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -20, 0, 20), Position: UDim2.fromOffset(12, 34 + i * 22), TextSize: 14, TextColor3: C.light }),
    );
    RunService.Heartbeat.Connect(() => {
      board.Visible = lobbyStatus.open && !lobbyStatus.loadout && !lockerStatus.open && !settingsStatus.open;
    });
  }
  void player;
}
