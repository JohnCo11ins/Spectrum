import { Players, SocialService } from '@rbxts/services';
import { MODES, type ModeId } from 'shared/modes';
import { matchState, remote } from 'shared/net';
import { PLAYLISTS, type PlaylistId } from 'shared/playlists';
import { modeIcon } from './icons';
import { C, body, button, make, packet, popIn, screen, sign, slideIn, title } from './style';

/**
 * The lobby menu (plan 9.17), first thing after the loading screen: the game's sign, the round
 * being played now, playlists to vote for (the most votes picks the next round's mode), a party
 * panel with friends in this server and a button to invite more, and a big PLAY button. It joins
 * by itself after a minute so nobody holds up a round by leaving the menu open.
 */
const player = Players.LocalPlayer;
const state = matchState();
const AUTO_JOIN = 60;

export const lobbyStatus = { open: false };

export function startLobby(): void {
  const canvas = screen('Lobby', 30, true);
  const root = make('Frame', { Size: UDim2.fromScale(1, 1), BackgroundColor3: C.shadow, BackgroundTransparency: 0.35, BorderSizePixel: 0 }, canvas);
  lobbyStatus.open = true;

  const logo = sign(root, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 24), Size: UDim2.fromOffset(440, 90) }, 2);
  title(logo, { Text: 'CLUCKSTORM', Position: UDim2.fromOffset(20, 10), Size: new UDim2(1, -40, 1, -20), TextColor3: C.hay });
  const now = title(root, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 124), Size: UDim2.fromOffset(700, 26), TextColor3: C.cream });

  // Playlists.
  title(root, { Text: 'VOTE FOR WHAT PLAYS NEXT', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, -130, 0, 172), Size: UDim2.fromOffset(600, 24), TextColor3: C.hay });
  const shelf = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, -130, 0, 204), Size: UDim2.fromOffset(820, 250) }, root);
  const cards = new Map<PlaylistId, [TextButton, TextLabel]>();
  const bands = [C.barn, C.sky, C.hayDark, Color3.fromRGB(120, 130, 150), Color3.fromRGB(200, 150, 40)];
  PLAYLISTS.forEach((pl, i) => {
    const card = packet(shelf, { Position: UDim2.fromOffset(i * 164, 0), Size: UDim2.fromOffset(154, 240) }, bands[i]);
    const holder = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(0, 70), Size: new UDim2(1, 0, 0, 40) }, card);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Center, Padding: new UDim(0, -10) }, holder);
    for (const m of pl.modes.filter((x, j) => pl.modes.indexOf(x) === j).filter((_, j) => j < 4)) modeIcon(m as ModeId, 40, holder, C.shadow);
    title(card, { Text: pl.name.upper(), Position: UDim2.fromOffset(8, 118), Size: new UDim2(1, -16, 0, 40), TextColor3: C.shadow, TextStrokeTransparency: 1, TextWrapped: true });
    body(card, { Text: pl.blurb, Position: UDim2.fromOffset(10, 160), Size: new UDim2(1, -20, 0, 40), TextColor3: C.wood });
    const votes = title(card, { Text: '', Position: UDim2.fromOffset(0, 206), Size: new UDim2(1, 0, 0, 22), TextColor3: C.barn, TextStrokeTransparency: 1 });
    card.Activated.Connect(() => {
      remote('Vote').FireServer(pl.id);
      player.SetAttribute('MyVote', pl.id);
      popIn(card);
      refresh();
    });
    cards.set(pl.id, [card, votes]);
  });

  // Party panel.
  const party = sign(root, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -30, 0, 172), Size: UDim2.fromOffset(250, 282) }, 4);
  title(party, { Text: 'YOUR PARTY', Position: UDim2.fromOffset(0, 12), Size: new UDim2(1, 0, 0, 26), TextColor3: C.hay });
  const friends = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(16, 46), Size: new UDim2(1, -32, 0, 170) }, party);
  make('UIListLayout', { Padding: new UDim(0, 4) }, friends);
  const invite = button(party, { Text: 'INVITE FRIENDS', AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -14), Size: UDim2.fromOffset(210, 44) });
  invite.Activated.Connect(() => {
    const [ok, can] = pcall(() => SocialService.CanSendGameInviteAsync(player));
    if (ok && can) pcall(() => SocialService.PromptGameInvite(player));
  });

  const play = button(root, { Text: 'PLAY', AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -40), Size: UDim2.fromOffset(320, 84) });
  const auto = body(root, { AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -14), Size: UDim2.fromOffset(400, 20), TextColor3: C.creamDark });

  const friendCache = new Map<number, boolean>();
  const refresh = () => {
    const modeId = state.GetAttribute('mode') as ModeId | undefined;
    const farm = state.GetAttribute('farm');
    now.Text = modeId ? `Now playing: ${MODES[modeId].name}${typeIs(farm, 'string') ? ` on ${farm}` : ''}  ·  ${Players.GetPlayers().size()} in this barn` : '';
    const counts = new Map<string, number>();
    for (const part of ((state.GetAttribute('votes') as string | undefined) ?? '').split(',')) {
      const [id, n] = part.split(':');
      if (id && n) counts.set(id, tonumber(n) ?? 0);
    }
    const mine = player.GetAttribute('MyVote');
    for (const [id, [card, votes]] of cards) {
      const n = counts.get(id) ?? 0;
      votes.Text = n > 0 ? `${n} VOTE${n === 1 ? '' : 'S'}` : '';
      // The card's outline may not be built yet on the first refresh.
      const edge = card.FindFirstChild('Edge') as UIStroke | undefined;
      if (!edge) continue;
      edge.Color = id === mine ? C.hay : C.shadow;
      edge.Thickness = id === mine ? 5 : 3;
      edge.Transparency = id === mine ? 0 : 0.5;
    }
    friends.GetChildren().forEach((c) => c.IsA('TextLabel') && c.Destroy());
    let shown = 0;
    for (const p of Players.GetPlayers()) {
      if (p === player) continue;
      let f = friendCache.get(p.UserId);
      if (f === undefined) {
        friendCache.set(p.UserId, false);
        task.spawn(() => {
          const [ok, yes] = pcall(() => player.IsFriendsWithAsync(p.UserId as unknown as User));
          friendCache.set(p.UserId, ok && yes === true);
        });
        f = false;
      }
      if (!f) continue;
      shown++;
      body(friends, { Text: `★ ${p.DisplayName}`, Size: new UDim2(1, 0, 0, 24), TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left });
    }
    if (shown === 0) body(friends, { Text: 'No friends here yet. Invite some!', Size: new UDim2(1, 0, 0, 40), TextColor3: C.creamDark, TextXAlignment: Enum.TextXAlignment.Left });
  };
  refresh();
  state.GetAttributeChangedSignal('votes').Connect(refresh);
  state.GetAttributeChangedSignal('mode').Connect(refresh);
  Players.PlayerAdded.Connect(refresh);
  Players.PlayerRemoving.Connect(() => task.defer(refresh));
  slideIn(shelf, 'bottom');
  slideIn(party, 'right');
  popIn(logo);

  let closed = false;
  const join = () => {
    if (closed) return;
    closed = true;
    lobbyStatus.open = false;
    remote('Ready').FireServer();
    canvas.Parent?.Destroy();
  };
  play.Activated.Connect(join);
  task.spawn(() => {
    const opened = os.clock();
    while (!closed) {
      const left = AUTO_JOIN - (os.clock() - opened);
      auto.Text = `Joining by itself in ${math.ceil(left)}`;
      if (left <= 0) join();
      task.wait(0.5);
      if (math.floor(os.clock()) % 5 === 0) refresh();
    }
  });
}
