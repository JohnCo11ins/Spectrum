import { Players, RunService, TeleportService, UserInputService, Workspace } from '@rbxts/services';
import { onAction } from './binds';
import { play } from './sound';
import { remote } from 'shared/net';
import { fighterFromPart, playerById } from 'shared/roster';
import { toast } from './ui/kit';
import { addPing } from './pings';
import { distanceText, markFade } from 'shared/hud';
import { CHAT_SECONDS, PHRASES, PING_RANGE } from 'shared/social';
import { lobbyStatus } from './ui/lobby';
import { BODY, C, DISPLAY, body, button, corner, isPhone, make, screen, stroke, matchColor, mySide, title, LAYER } from './ui/style';

/**
 * Friends and team talk on this screen (launch phase 8, items 161, 163 and 164).
 *
 * - Quick chat (X, the D-pad's right, or the chat button on a phone) opens a short list of fixed
 *   phrases; picking one shows it over your animal to your team.
 * - Ping (Z, the D-pad's left, or the ping button) marks the spot under the crosshair for your
 *   team for a few seconds, with who placed it and how far it is.
 * - In the lobby, friends playing Cluckstorm on another server are listed with a JOIN button.
 */
export const chatStatus = { open: false };
const player = Players.LocalPlayer;

function colorOf(p: Player | undefined): Color3 {
  const t = p?.GetAttribute('Team');
  return typeIs(t, 'number') && t >= 0 ? matchColor(t, mySide()) : C.hay;
}

function rootOf(p: Player | undefined): BasePart | undefined {
  return p?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
}

export function startSocial(): void {
  const canvas = screen('Social', LAYER.social);
  // Billboards only draw straight under PlayerGui, not inside a ScreenGui.
  const gui = player.WaitForChild('PlayerGui');

  // ---- quick chat ----------------------------------------------------------------------
  const menu = make('Frame', {
    BackgroundColor3: C.dark, BackgroundTransparency: 0.25, AnchorPoint: new Vector2(0, 0.5),
    Position: new UDim2(0, 24, 0.5, 0), Size: UDim2.fromOffset(240, 52 + PHRASES.size() * 42), Visible: false,
  }, canvas);
  corner(menu, 14);
  stroke(menu, C.hay, 2, 0.3);
  title(menu, { Text: 'QUICK CHAT', Size: new UDim2(1, -20, 0, 32), Position: UDim2.fromOffset(10, 8), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
  const close = () => {
    menu.Visible = false;
    chatStatus.open = false;
  };
  PHRASES.forEach((text, i) => {
    const b = button(menu, { Text: text, Size: new UDim2(1, -20, 0, 36), Position: UDim2.fromOffset(10, 46 + i * 42), TextSize: 18 }, C.cream);
    b.Activated.Connect(() => {
      remote('QuickChat').FireServer(i);
      close();
    });
  });
  const toggle = () => {
    menu.Visible = !menu.Visible;
    chatStatus.open = menu.Visible;
  };
  onAction('chat', toggle);
  UserInputService.InputBegan.Connect((input) => {
    if (menu.Visible && (input.KeyCode === Enum.KeyCode.Escape || input.KeyCode === Enum.KeyCode.ButtonB)) close();
  });

  // Bubbles over the speaker.
  remote('QuickChat').OnClientEvent.Connect((id: unknown, i: unknown) => {
    const who = playerById(id);
    const root = rootOf(who);
    if (!who || !root || !typeIs(i, 'number') || PHRASES[i] === undefined) return;
    const b = new Instance('BillboardGui');
    b.Adornee = root;
    b.AlwaysOnTop = true;
    b.Size = UDim2.fromOffset(200, 40);
    b.StudsOffsetWorldSpace = new Vector3(0, 7.5, 0);
    b.MaxDistance = 400;
    const f = make('Frame', { BackgroundColor3: C.cream, Size: UDim2.fromScale(1, 1) }, b);
    corner(f, 12);
    stroke(f, colorOf(who), 3, 0);
    make('TextLabel', { BackgroundTransparency: 1, Font: DISPLAY, TextSize: 20, TextColor3: C.dark, Text: PHRASES[i], Size: UDim2.fromScale(1, 1) }, f);
    b.Parent = gui;
    play('click');
    task.delay(CHAT_SECONDS, () => b.Destroy());
  });

  // ---- ping ---------------------------------------------------------------------------
  const rays = new RaycastParams();
  rays.FilterType = Enum.RaycastFilterType.Exclude;
  const ping = () => {
    const cam = Workspace.CurrentCamera;
    const me = player.Character;
    if (!cam || !me || chatStatus.open) return;
    rays.FilterDescendantsInstances = [me];
    const hit = Workspace.Raycast(cam.CFrame.Position, cam.CFrame.LookVector.mul(PING_RANGE), rays);
    if (!hit) return;
    // On an animal of another team: ENEMY. Anywhere else: GO HERE (UX audit S11).
    const who = fighterFromPart(hit.Instance);
    const mine = player.GetAttribute('Team');
    const enemy = who !== undefined && who.UserId !== player.UserId && (!typeIs(mine, 'number') || mine < 0 || who.GetAttribute('Team') !== mine);
    remote('Ping').FireServer(hit.Position, enemy ? 'enemy' : 'go');
  };
  onAction('ping', ping);
  remote('Ping').OnClientEvent.Connect((id: unknown, at: unknown, kind: unknown) => {
    if (!typeIs(at, 'Vector3')) return;
    const who = playerById(id);
    const enemy = kind === 'enemy';
    const color = enemy ? C.bad : colorOf(who);
    const anchor = new Instance('Part');
    anchor.Anchored = true;
    anchor.CanCollide = false;
    anchor.CanQuery = false;
    anchor.CanTouch = false;
    anchor.Transparency = 1;
    anchor.Size = Vector3.one;
    anchor.Position = at;
    anchor.Parent = Workspace;
    const b = new Instance('BillboardGui');
    b.Adornee = anchor;
    b.AlwaysOnTop = true;
    b.Size = UDim2.fromOffset(120, 76);
    b.StudsOffsetWorldSpace = new Vector3(0, 2.5, 0);
    // On the compass and both maps too, for as long (AAA audit 4.9).
    const mark = addPing(at, color);
    const pin = make('Frame', { BackgroundColor3: color, AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0), Size: UDim2.fromOffset(28, 28), Rotation: 45 }, b);
    corner(pin, 6);
    const rim = stroke(pin, C.light, 3, 0);
    const label = make('TextLabel', {
      BackgroundTransparency: 1, Font: BODY, TextSize: 15, TextColor3: C.light, TextStrokeTransparency: 0.3,
      Position: UDim2.fromOffset(0, 36), Size: new UDim2(1, 0, 0, 36), TextYAlignment: Enum.TextYAlignment.Top,
    }, b);
    b.Parent = gui;
    play('lockOn', { pitch: 1.5 });
    const born = os.clock();
    const conn = RunService.RenderStepped.Connect(() => {
      const cam = Workspace.CurrentCamera;
      const d = cam ? cam.CFrame.Position.sub(at).Magnitude : 0;
      label.Text = `${enemy ? 'ENEMY' : 'GO HERE'} · ${who ? who.DisplayName : ''}\n${distanceText(d)}`;
      const clear = 1 - markFade(mark.until - os.clock());
      pin.BackgroundTransparency = clear;
      rim.Transparency = clear;
      label.TextTransparency = clear;
      label.TextStrokeTransparency = 0.3 + clear * 0.7;
      const k = (os.clock() - born) % 1;
      pin.Size = UDim2.fromOffset(28 + k * 6, 28 + k * 6);
      if (os.clock() > mark.until) {
        conn.Disconnect();
        b.Destroy();
        anchor.Destroy();
      }
    });
  });

  // Phones: one TALK button under the locker that opens CHAT and PING beneath it, rather than a
  // second row of buttons in the corner (UI audit E19).
  if (isPhone() || (UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled)) {
    const talk = button(canvas, { Text: 'TALK', Size: UDim2.fromOffset(90, 40), Position: UDim2.fromOffset(12, 60), TextSize: 16 }, C.cream);
    const menu = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(12, 106), Size: UDim2.fromOffset(110, 92), Visible: false }, canvas);
    const chatBtn = button(menu, { Text: 'CHAT', Size: UDim2.fromOffset(110, 42), Position: UDim2.fromOffset(0, 0), TextSize: 16 }, C.secondary);
    const pingBtn = button(menu, { Text: 'PING', Size: UDim2.fromOffset(110, 42), Position: UDim2.fromOffset(0, 48), TextSize: 16 }, C.secondary);
    talk.Activated.Connect(() => (menu.Visible = !menu.Visible));
    chatBtn.Activated.Connect(() => {
      menu.Visible = false;
      toggle();
    });
    pingBtn.Activated.Connect(() => {
      menu.Visible = false;
      ping();
    });
    // Not in the lobby menu, where it covered the logo: there's no one to ping there.
    RunService.Heartbeat.Connect(() => {
      talk.Visible = !lobbyStatus.open;
      if (lobbyStatus.open) menu.Visible = false;
    });
  }

  // ---- friends in other servers (lobby) -------------------------------------------------
  const friendsBox = make('Frame', {
    // Top middle, over the sky: at the top right it covered the lobby's mode list.
    BackgroundColor3: C.dark, BackgroundTransparency: 0.3, AnchorPoint: new Vector2(0.5, 0),
    Position: new UDim2(0.5, 0, 0, 8), Size: UDim2.fromOffset(300, 40), Visible: false,
  }, canvas);
  corner(friendsBox, 12);
  title(friendsBox, { Text: 'FRIENDS PLAYING', Size: new UDim2(1, -20, 0, 26), Position: UDim2.fromOffset(10, 6), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, TextSize: 18 });
  const rows = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(0, 36), Size: new UDim2(1, 0, 1, -36) }, friendsBox);
  const note = body(friendsBox, { Text: '', Size: new UDim2(1, -20, 0, 18), Position: new UDim2(0, 10, 1, -22), TextColor3: C.muted, TextSize: 13, TextXAlignment: Enum.TextXAlignment.Left });
  interface Online { VisitorId?: number; DisplayName?: string; UserName?: string; PlaceId?: number; GameId?: string }
  let latest: Online[] = [];
  const jumpBox = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, canvas);
  let checked = -math.huge;
  let found = 0;
  const refresh = () => {
    checked = os.clock();
    const [ok, list] = pcall(() => player.GetFriendsOnlineAsync(50));
    for (const c of rows.GetChildren()) c.Destroy();
    const here = ok && typeIs(list, 'table')
      ? (list as Online[]).filter((f) => f.PlaceId === game.PlaceId && typeIs(f.GameId, 'string') && f.GameId !== game.JobId).filter((_, i) => i < 5)
      : [];
    latest = here;
    found = here.size();
    friendsBox.Size = UDim2.fromOffset(300, 64 + here.size() * 44);
    here.forEach((f, i) => {
      body(rows, { Text: f.DisplayName ?? f.UserName ?? 'Friend', Position: UDim2.fromOffset(12, i * 44 + 8), Size: UDim2.fromOffset(170, 24), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.light });
      const join = button(rows, { Text: 'JOIN', Position: UDim2.fromOffset(200, i * 44), Size: UDim2.fromOffset(86, 38), TextSize: 16 }, C.good);
      join.Activated.Connect(() => {
        // Still there? The list can be a few seconds old (UX audit S6).
        note.Text = 'Checking…';
        task.spawn(() => {
          refresh();
          const still = latest.find((o) => o.VisitorId === f.VisitorId && o.GameId === f.GameId);
          if (!still) {
            note.Text = `${f.DisplayName ?? 'Your friend'} has left that server.`;
            return;
          }
          note.Text = 'Joining…';
          // Your party here is asked along, so it doesn't split (UX audit S5).
          remote('FriendJump').FireServer(f.PlaceId!, f.GameId!, f.DisplayName ?? f.UserName ?? '');
          const [sent] = pcall(() => TeleportService.TeleportToPlaceInstance(f.PlaceId!, f.GameId!, player));
          if (!sent) note.Text = "Couldn't start the join. Try again in a moment.";
          // A join that stalls doesn't say "Joining…" for ever (UX audit R6).
          else {
            task.delay(15, () => {
              if (note.Text === 'Joining…') note.Text = 'Still joining… slow servers can take a while.';
            });
            task.delay(40, () => {
              if (note.Text === 'Still joining… slow servers can take a while.') note.Text = "That join didn't go through. Press JOIN to try again.";
            });
          }
        });
      });
    });
  };
  // The real reason a join failed, and what to do (UX audit S7).
  TeleportService.TeleportInitFailed.Connect((p, result) => {
    if (p !== player) return;
    const why =
      result === Enum.TeleportResult.GameFull ? "That server is full. Try again when someone leaves." :
      result === Enum.TeleportResult.Unauthorized ? "That's a private server: ask your friend for an invite." :
      result === Enum.TeleportResult.GameEnded || result === Enum.TeleportResult.GameNotFound ? 'That server has closed.' :
      result === Enum.TeleportResult.Flooded ? 'Too many tries at once. Wait a few seconds.' :
      "Couldn't join that server. Try again in a moment.";
    note.Text = why;
    toast('JOIN FAILED', why, C.bad);
  });
  RunService.Heartbeat.Connect(() => {
    friendsBox.Visible = lobbyStatus.open && found > 0;
    if (lobbyStatus.open && os.clock() - checked > 10) task.spawn(refresh);
  });

  // A friend in this server is joining someone elsewhere: go too, or stay (UX audit S5).
  remote('FriendJump').OnClientEvent.Connect((by: unknown, place: unknown, job: unknown, name: unknown) => {
    const who = playerById(by);
    if (!who || !typeIs(place, 'number') || !typeIs(job, 'string')) return;
    jumpBox.ClearAllChildren();
    const card = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.15, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 90), Size: UDim2.fromOffset(460, 118) }, jumpBox);
    corner(card, 14);
    stroke(card, C.hay, 2, 0.2);
    title(card, { Text: `${who.DisplayName.upper()} IS JOINING ${typeIs(name, 'string') && name !== '' ? name.upper() : 'A FRIEND'}`, Size: new UDim2(1, -40, 0, 28), Position: UDim2.fromOffset(20, 10), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd });
    body(card, { Text: 'Go with them to that server?', Size: new UDim2(1, -40, 0, 20), Position: UDim2.fromOffset(20, 40), TextXAlignment: Enum.TextXAlignment.Left });
    const go = button(card, { Text: 'GO TOO', Size: UDim2.fromOffset(180, 40), Position: new UDim2(0, 20, 1, -52) }, C.hay);
    const stay = button(card, { Text: 'STAY HERE', Size: UDim2.fromOffset(160, 40), Position: new UDim2(1, -180, 1, -52) }, C.secondary);
    go.Activated.Connect(() => {
      jumpBox.ClearAllChildren();
      pcall(() => TeleportService.TeleportToPlaceInstance(place, job, player));
    });
    stay.Activated.Connect(() => jumpBox.ClearAllChildren());
    task.delay(20, () => card.Parent && card.Destroy());
  });

  // A friend arrived in this server (UX audit S17).
  const announce = (p: Player) => {
    if (p === player) return;
    task.spawn(() => {
      const [ok, yes] = pcall(() => player.IsFriendsWithAsync(p.UserId as unknown as User));
      if (ok && yes === true) toast('FRIEND HERE', `${p.DisplayName} joined the server`, C.good);
    });
  };
  Players.PlayerAdded.Connect(announce);
}
