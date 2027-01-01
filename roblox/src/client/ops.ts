import { Players, ScriptContext, StarterGui, TeleportService } from '@rbxts/services';
import { remote } from 'shared/net';
import { REPORT_REASONS } from 'shared/live';
import { C, body, button, make, plate, popIn, screen, setDisabled, setSelected, title, LAYER } from './ui/style';
import { padPopup } from './ui/menus';
import { backdrop, closeButton, toast } from './ui/kit';
import { drawIcon } from './ui/draw';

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
let reportCanvas: Frame | undefined;

export function openReport(target: Player): void {
  // Its own screen above the performance overlay, a dark plate like the other menus (UI audit E31).
  reportCanvas ??= make('Frame', { Name: 'Holder', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, screen('Report', LAYER.report));
  const holder = reportCanvas;
  holder.ClearAllChildren();
  const s = plate(holder, { Name: 'Report', Size: UDim2.fromOffset(460, 330), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5) }, C.bad);
  backdrop(s);
  title(s, { Text: `REPORT ${target.DisplayName.upper()}`, Size: new UDim2(1, -48, 0, 32), Position: UDim2.fromOffset(24, 14), TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd, TextColor3: C.hay });
  body(s, { Text: 'What happened? Pick one, then SEND. This tells the game’s team.', TextWrapped: true, Size: new UDim2(1, -48, 0, 20), Position: UDim2.fromOffset(24, 50) });
  // A picked reason stays gold with a tick until it's sent (UI audit E32).
  let picked: number | undefined;
  const reasons: TextButton[] = [];
  const send = button(s, { Text: 'SEND', Size: UDim2.fromOffset(130, 40), Position: new UDim2(1, -154, 1, -56) }, C.hay);
  setDisabled(send, true);
  const pick = (i: number) => {
    picked = i;
    reasons.forEach((b, j) => {
      setSelected(b, j === i);
      const tick = b.FindFirstChild('Tick') as GuiObject | undefined;
      if (tick) tick.Visible = j === i;
    });
    setDisabled(send, false);
  };
  REPORT_REASONS.forEach((r, i) => {
    const b = button(s, { Text: r, Size: UDim2.fromOffset(200, 38), Position: UDim2.fromOffset(24 + (i % 2) * 212, 82 + math.floor(i / 2) * 46), TextSize: 16 }, C.secondary);
    const tick = drawIcon(b, 'check', 16, C.dark, C.hay);
    tick.Name = 'Tick';
    tick.AnchorPoint = new Vector2(0, 0.5);
    tick.Position = new UDim2(0, 8, 0.5, 0);
    tick.Visible = false;
    b.Activated.Connect(() => pick(i));
    reasons.push(b);
  });
  const done = body(s, {
    Text: 'For Roblox’s safety team too, open the Roblox menu (Esc, or the Roblox button), pick Report, then this player.',
    TextWrapped: true, Size: new UDim2(1, -48, 0, 44), Position: UDim2.fromOffset(24, 180), TextSize: 14, TextColor3: C.muted,
  });
  send.Activated.Connect(() => {
    if (picked === undefined) return;
    remote('Report').FireServer(target.UserId, picked);
    done.Text = 'Thanks, the team will look at it.';
    done.TextColor3 = C.good;
    setDisabled(send, true);
  });
  const block = button(s, { Text: 'BLOCK', Size: UDim2.fromOffset(110, 40), Position: new UDim2(0, 24, 1, -56) }, C.bad);
  // Roblox asks its own "are you sure?" when blocking (UI audit B9), so this goes straight to it.
  block.Activated.Connect(() => pcall(() => StarterGui.SetCore('PromptBlockPlayer', target)));
  // What blocking does here, said plainly (UX audit S14).
  body(s, {
    Text: "Blocking hides their chat and stops them joining you. They can still be in your matches, on either team.",
    TextWrapped: true, Size: new UDim2(1, -48, 0, 30), Position: new UDim2(0, 24, 1, -92), TextSize: 13, TextColor3: C.muted,
  });
  // Met someone good? Add them from here (UX audit S13).
  const add = button(s, { Text: 'ADD FRIEND', Size: UDim2.fromOffset(150, 40), Position: new UDim2(0, 146, 1, -56), TextSize: 16 }, C.good);
  add.Visible = false;
  task.spawn(() => {
    const [ok, yes] = pcall(() => player.IsFriendsWithAsync(target.UserId as unknown as User));
    if (ok && yes !== true && add.Parent) add.Visible = true;
  });
  add.Activated.Connect(() => {
    pcall(() => StarterGui.SetCore('PromptSendFriendRequest', target));
    add.Visible = false;
  });
  closeButton(s, { Position: new UDim2(1, -12, 0, 12) }, () => s.Destroy());
  padPopup(s, LAYER.report, () => s.Destroy());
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

  // Plain notes from the server, such as why you're watching (UX audit R5).
  remote('Notice').OnClientEvent.Connect((text: unknown) => {
    if (typeIs(text, 'string')) toast('HEADS UP', text, C.hay);
  });

  // Something the server did to you, explained (UX audit R12, R13, R15), each at most now and then.
  const SLOWED: Record<string, [string, string, number]> = {
    snap: ['MOVED BACK', 'The server saw you move faster than it allows. Usually it\'s a laggy moment, and it settles by itself.', 20],
    rescue: ['RESCUED', 'You fell through the ground, so you were lifted back on top.', 5],
    busy: ['ONE MOMENT', 'That was pressed a bit too fast. Wait a second and try again.', 4],
  };
  const slowedAt = new Map<string, number>();
  remote('Slowed').OnClientEvent.Connect((kind: unknown) => {
    if (!typeIs(kind, 'string')) return;
    const say = SLOWED[kind];
    if (!say || os.clock() - (slowedAt.get(kind) ?? -99) < say[2]) return;
    slowedAt.set(kind, os.clock());
    toast(say[0], say[1], C.warn);
  });

  // An update is closing this server (UX audit R3): say so before everyone moves.
  remote('ServerClosing').OnClientEvent.Connect((seconds: unknown) => {
    if (!canvas || !typeIs(seconds, 'number')) return;
    const card = plate(canvas, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 120), Size: UDim2.fromOffset(520, 96), ZIndex: 60 }, C.hay);
    title(card, { Text: seconds > 0 ? 'UPDATE ARRIVING' : 'MOVING YOU TO THE NEW VERSION', Position: UDim2.fromOffset(24, 12), Size: new UDim2(1, -48, 0, 30), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
    body(card, {
      Text: seconds > 0 ? 'This server is closing for a new version. Everyone here moves to a fresh server together in a few seconds. Your progress is saved.' : 'Just a moment: sending you on to a fresh server.',
      TextWrapped: true, Position: UDim2.fromOffset(24, 46), Size: new UDim2(1, -48, 0, 40), TextXAlignment: Enum.TextXAlignment.Left,
    });
    popIn(card);
  });

  // Back after a drop, on another server: the way back to the match (UX audit R4).
  remote('Rejoin').OnClientEvent.Connect((place: unknown, job: unknown) => {
    if (!canvas || !typeIs(place, 'number') || !typeIs(job, 'string')) return;
    const card = plate(canvas, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 120), Size: UDim2.fromOffset(480, 128), ZIndex: 60 }, C.hay);
    title(card, { Text: 'YOUR MATCH IS STILL ON', Position: UDim2.fromOffset(24, 12), Size: new UDim2(1, -48, 0, 30), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
    body(card, { Text: 'You dropped out mid-match. Go back? Your team and score are waiting.', TextWrapped: true, Position: UDim2.fromOffset(24, 44), Size: new UDim2(1, -48, 0, 22), TextXAlignment: Enum.TextXAlignment.Left });
    const go = button(card, { Text: 'REJOIN', Position: new UDim2(0, 24, 1, -50), Size: UDim2.fromOffset(180, 38) }, C.hay);
    const stay = button(card, { Text: 'STAY HERE', Position: new UDim2(1, -184, 1, -50), Size: UDim2.fromOffset(160, 38) }, C.secondary);
    go.Activated.Connect(() => {
      go.Text = 'GOING…';
      // A city match is behind a code only the server has (server/game/cityrooms.ts).
      if (job === 'city') return remote('City').FireServer('back');
      const [sent] = pcall(() => TeleportService.TeleportToPlaceInstance(place, job, player));
      if (!sent) go.Text = 'TRY AGAIN';
    });
    stay.Activated.Connect(() => card.Destroy());
    popIn(card);
    task.delay(45, () => card.Parent && card.Destroy());
  });

  // The latest update's news shows in the lobby's tip plate, taking turns with the tips
  // (UI audit C11): as a board of its own it covered the stage.
  void player;
}
