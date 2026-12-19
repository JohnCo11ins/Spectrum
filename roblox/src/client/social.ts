import { ON_MY_WAY, PING_SAID } from 'shared/lines';
import { heroPhrase } from './herovoice';
import { captionHook } from './sound';
import { ANIMAL_IDS } from 'shared/animals';
import { CollectionService, Players, RunService, TeleportService, UserInputService, Workspace } from '@rbxts/services';
import { actionDown, onAction } from './binds';
import { defaultItem, item, itemsIn } from 'shared/cosmetics';
import { COMBAT_AT } from 'shared/recovery';
import { itemIcon } from './cosmetics/icons';
import { latestProfile } from './onboarding';
import { heroStage } from './pickerStage';
import { lockerStatus, settingsStatus, wheelStatus } from './ui/menus';
import { addWheelPage, flipWheel, openWheel, startWheel, type WheelItem } from './ui/wheel';
import { play } from './sound';
import { remote } from 'shared/net';
import { fighterFromPart, playerById } from 'shared/roster';
import { toast } from './ui/kit';
import { addPing, answerPing, livePings } from './pings';
import { distanceText, markFade } from 'shared/hud';
import { CHAT_SECONDS, PHRASES, PING_RANGE, PING_TONE, PING_WORDS, WHEEL_HOLD, aimedAt, isPingKind, wheelEmotes, type PingKind } from 'shared/social';
import { lobbyStatus } from './ui/lobby';
import { cinemaStatus } from './showstatus';
import { blockedIds } from './party';
import { INVITE_LASTS } from 'shared/party';
import { ANIMALS, type AnimalId } from 'shared/animals';
import { MODES, type ModeId } from 'shared/modes';
import { BODY, C, DISPLAY, body, button, corner, isPhone, make, plate, popIn, setDisabled, screen, stroke, matchColor, mySide, title, LAYER } from './ui/style';

/**
 * Friends and team talk on this screen (launch phase 8, items 161, 163 and 164).
 *
 * - Quick chat (X, the D-pad's right, or the chat button on a phone) opens a wheel of fixed
 *   phrases; picking one shows it over your animal to your team. Emotes share the wheel.
 * - Ping (Z, the D-pad's left, or the ping button) marks the spot under the crosshair for your
 *   team for a few seconds, with who placed it and how far it is.
 * - In the lobby, friends playing Cluckstorm on another server are listed with a JOIN button.
 */
const player = Players.LocalPlayer;

function colorOf(p: Player | undefined): Color3 {
  const t = p?.GetAttribute('Team');
  return typeIs(t, 'number') && t >= 0 ? matchColor(t, mySide()) : C.hay;
}

/** Another menu has the screen. */
const menuUp = () => lockerStatus.open || settingsStatus.open || settingsStatus.comfort || lobbyStatus.loadout;

function favouriteEmote(): string {
  const v = player.GetAttribute('Cos_emote');
  return typeIs(v, 'string') ? v : defaultItem('emote');
}

// Mid-fight an emote waits, and says so (UX audit M23).
let emotedAt = -99;
function playEmote(id: string): void {
  const lobby = lobbyStatus.open;
  const hit = player.GetAttribute(COMBAT_AT);
  if (!lobby && typeIs(hit, 'number') && Workspace.GetServerTimeNow() - hit < 2.5) return toast('NOT MID-FIGHT', 'Emotes leave you open. Try again once the shooting stops.', C.warn);
  if (os.clock() - emotedAt < 1) return;
  emotedAt = os.clock();
  // In the lobby your hero on the stage does it.
  if (lobby) heroStage().emote(id);
  else remote('Emote').FireServer(id);
}

/** The emotes you own, favourite first. */
function emoteItems(): WheelItem[] {
  const owned = new Set(latestProfile.view?.profile.owned ?? []);
  const mine = itemsIn('emote').filter((it) => it.starter || owned.has(it.id)).map((it) => it.id);
  return wheelEmotes(mine, favouriteEmote()).mapFiltered((id): WheelItem | undefined => {
    const it = item(id);
    return it && { label: it.name, picture: (f, size) => itemIcon(f, it, size), go: () => playEmote(id) };
  });
}

function rootOf(p: Player | undefined): BasePart | undefined {
  return p?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
}

/** Someone's hero says a phrase: from their body, brought in close enough to hear, or flat if it's yours. */
function voiceOf(who: Player | undefined, phrase: string): void {
  const a = who?.GetAttribute('Animal');
  const id = ANIMAL_IDS.find((x) => x === a);
  const root = rootOf(who);
  if (!who || !id) return;
  const ear = Workspace.CurrentCamera?.CFrame.Position;
  const way = root && ear ? root.Position.sub(ear) : undefined;
  const at = who === player || !root ? undefined : ear && way && way.Magnitude > 25 ? ear.add(way.Unit.mul(25)) : root;
  heroPhrase(id, phrase, at);
  if (who !== player) captionHook.fn?.(`${who.DisplayName}: ${phrase}`, root?.Position);
}

export function startSocial(): void {
  const canvas = screen('Social', LAYER.social);
  // Billboards only draw straight under PlayerGui, not inside a ScreenGui.
  const gui = player.WaitForChild('PlayerGui');

  // ---- the wheel: quick chat and emotes -------------------------------------------------
  startWheel();
  addWheelPage({
    name: 'QUICK CHAT', action: 'chat',
    items: () => PHRASES.map((label, i): WheelItem => ({ label, go: () => remote('QuickChat').FireServer(i) })),
  });
  addWheelPage({ name: 'EMOTES', action: 'emote', items: emoteItems });
  onAction('chat', () => {
    // Nobody to talk to from the lobby menu.
    if (!lobbyStatus.open && !menuUp()) openWheel('QUICK CHAT', true);
  });
  // Tap for the favourite (the Locker's emote slot), hold for the wheel (AAA audit 7.17).
  onAction('emote', () => {
    if (wheelStatus.open) return openWheel('EMOTES', false);
    if (menuUp()) return;
    const from = os.clock();
    task.spawn(() => {
      while (actionDown('emote') && os.clock() - from < WHEEL_HOLD) task.wait();
      if (os.clock() - from >= WHEEL_HOLD) openWheel('EMOTES', true);
      else playEmote(favouriteEmote());
    });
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
    // The speaker says it, or clucks it, from where they stand (AAA audit 11.9).
    voiceOf(who, PHRASES[i]);
    task.delay(CHAT_SECONDS, () => b.Destroy());
  });

  // ---- ping ---------------------------------------------------------------------------
  const rays = new RaycastParams();
  rays.FilterType = Enum.RaycastFilterType.Exclude;
  /** Things worth a ping of their own, and where they are (AAA audit 7.14). */
  const targets = (): { kind: PingKind; at: Vector3 }[] => {
    const out: { kind: PingKind; at: Vector3 }[] = [];
    for (const name of ['GoldenEgg0', 'GoldenEgg1']) {
      const egg = Workspace.FindFirstChild(name);
      if (egg?.IsA('BasePart')) out.push({ kind: 'egg', at: egg.Position });
      else if (egg?.IsA('Model')) out.push({ kind: 'egg', at: egg.GetPivot().Position });
    }
    const hill = Workspace.FindFirstChild('HillRing');
    if (hill?.IsA('BasePart')) out.push({ kind: 'hill', at: hill.Position });
    else if (hill?.IsA('Model')) out.push({ kind: 'hill', at: hill.GetPivot().Position });
    for (const l of CollectionService.GetTagged('Loot')) {
      if (!l.IsDescendantOf(Workspace) || !l.IsA('PVInstance')) continue;
      out.push({ kind: l.Name === 'FeedSack' ? 'sack' : 'crate', at: l.GetPivot().Position });
    }
    return out;
  };
  const ping = () => {
    if (wheelStatus.open) return flipWheel();
    const cam = Workspace.CurrentCamera;
    const me = player.Character;
    if (!cam || !me) return;
    const eye = cam.CFrame.Position;
    const look = cam.CFrame.LookVector;
    // On a teammate's mark: "on my way" (AAA audit 7.15).
    const theirs = livePings().filter((p) => p.id > 0 && p.by !== player.UserId && !p.coming.includes(player.DisplayName));
    const mark = aimedAt(eye, look, theirs.map((p) => p.at));
    if (mark !== undefined) return remote('PingReply').FireServer(theirs[mark].id);
    rays.FilterDescendantsInstances = [me];
    const hit = Workspace.Raycast(eye, look.mul(PING_RANGE), rays);
    // On an animal of another team: ENEMY (UX audit S11).
    const who = hit && fighterFromPart(hit.Instance);
    const mine = player.GetAttribute('Team');
    const enemy = who !== undefined && who.UserId !== player.UserId && (!typeIs(mine, 'number') || mine < 0 || who.GetAttribute('Team') !== mine);
    if (hit && enemy) return remote('Ping').FireServer(hit.Position, 'enemy');
    // Near enough to the crosshair, and not behind a wall: what it is, rather than the ground by it.
    const clear = hit ? hit.Distance + 8 : PING_RANGE;
    const things = targets().filter((t) => t.at.sub(eye).Magnitude <= clear);
    const thing = aimedAt(eye, look, things.map((t) => t.at));
    if (thing !== undefined) return remote('Ping').FireServer(things[thing].at, things[thing].kind);
    if (hit) remote('Ping').FireServer(hit.Position, 'go');
  };
  onAction('ping', ping);
  remote('Ping').OnClientEvent.Connect((id: unknown, at: unknown, raw: unknown, serial: unknown) => {
    if (!typeIs(at, 'Vector3')) return;
    const who = playerById(id);
    const kind: PingKind = isPingKind(raw) ? raw : 'go';
    const tone = PING_TONE[kind];
    const color = tone === 'danger' ? C.bad : tone === 'item' ? C.hay : colorOf(who);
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
    b.Size = UDim2.fromOffset(280, 110);
    b.StudsOffsetWorldSpace = new Vector3(0, 2.5, 0);
    // On the compass and both maps too, for as long (AAA audit 4.9).
    const mark = addPing(at, color, typeIs(serial, 'number') ? serial : 0, typeIs(id, 'number') ? id : 0);
    const pin = make('Frame', { BackgroundColor3: color, AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0), Size: UDim2.fromOffset(28, 28), Rotation: 45 }, b);
    corner(pin, 6);
    const rim = stroke(pin, C.light, 3, 0);
    const label = make('TextLabel', {
      BackgroundTransparency: 1, Font: BODY, TextSize: 15, TextColor3: C.light, TextStrokeTransparency: 0.3,
      Position: UDim2.fromOffset(0, 36), Size: new UDim2(1, 0, 0, 72), TextYAlignment: Enum.TextYAlignment.Top,
    }, b);
    b.Parent = gui;
    // Heard from the way it lies: played close by, so a far one is still heard (AAA audit 7.16).
    const ear = Workspace.CurrentCamera?.CFrame.Position;
    const from = ear && at.sub(ear).Magnitude > 20 ? ear.add(at.sub(ear).Unit.mul(20)) : at;
    play(tone === 'danger' ? 'pingDanger' : tone === 'item' ? 'pingItem' : 'pingGo', { at: from });
    if (tone === 'danger') task.delay(0.14, () => play('pingDanger', { at: from }));
    task.delay(0.25, () => voiceOf(who, PING_SAID[kind]));
    const born = os.clock();
    const conn = RunService.RenderStepped.Connect(() => {
      const cam = Workspace.CurrentCamera;
      const d = cam ? cam.CFrame.Position.sub(at).Magnitude : 0;
      const coming = mark.coming.size() > 0 ? `\n${mark.coming.join(', ')}: on my way` : '';
      label.Text = `${PING_WORDS[kind]} · ${who ? who.DisplayName : ''}\n${distanceText(d)}${coming}`;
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
  remote('PingReply').OnClientEvent.Connect((serial: unknown, id: unknown) => {
    const who = playerById(id);
    if (!who || !typeIs(serial, 'number')) return;
    answerPing(serial, who.DisplayName);
    play('pingAnswer');
    task.delay(0.2, () => voiceOf(who, ON_MY_WAY));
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
      openWheel('QUICK CHAT', false);
    });
    pingBtn.Activated.Connect(() => {
      menu.Visible = false;
      ping();
    });
    // Not in the lobby menu, where it covered the logo: there's no one to ping there.
    RunService.Heartbeat.Connect(() => {
      talk.Visible = !lobbyStatus.open && !cinemaStatus.podium && !cinemaStatus.nextFarm;
      if (lobbyStatus.open) menu.Visible = false;
    });
  }

  // ---- friends in other servers (lobby) -------------------------------------------------
  // A pill under the logo that opens into the list: who, as which hero, in what, and whether there
  // is room (AAA audit 7.19).
  const friendsBox = plate(canvas, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, -20, 0, 122), Size: UDim2.fromOffset(330, 34), Visible: false }, undefined);
  let listOpen = false;
  let found = 0;
  const friendsHead = make('TextButton', { BackgroundTransparency: 1, Text: '', Size: new UDim2(1, 0, 0, 34), ZIndex: 3 }, friendsBox);
  const friendsTitle = title(friendsBox, { Text: '', Size: new UDim2(1, -20, 0, 34), Position: UDim2.fromOffset(10, 0), TextScaled: false, TextColor3: C.hay, TextSize: 16 });
  const rows = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(0, 36), Size: new UDim2(1, 0, 1, -36) }, friendsBox);
  const note = body(friendsBox, { Text: '', Size: new UDim2(1, -20, 0, 18), Position: new UDim2(0, 10, 1, -22), TextScaled: false, TextColor3: C.muted, TextSize: 13, TextXAlignment: Enum.TextXAlignment.Left });
  const sizeList = () => {
    friendsTitle.Text = `${found} FRIEND${found === 1 ? '' : 'S'} PLAYING ELSEWHERE  ${listOpen ? '-' : '+'}`;
    friendsBox.Size = UDim2.fromOffset(330, listOpen ? 62 + found * 48 : 34);
    rows.Visible = listOpen;
    note.Visible = listOpen;
  };
  friendsHead.Activated.Connect(() => {
    listOpen = !listOpen;
    sizeList();
  });
  /** What each of those servers says about itself (server/game/servers.ts), by its JobId. */
  const cards = new Map<string, { mode: string; n: number; max: number; locked: boolean; hero: string }>();
  const factLines = new Map<string, () => void>();
  task.spawn(() => remote('FriendServers').OnClientEvent.Connect((got: unknown) => {
    if (!typeIs(got, 'table')) return;
    for (const [job, c] of pairs(got as Record<string, { mode: string; n: number; max: number; locked: boolean; hero: string }>)) {
      cards.set(job as string, c);
      factLines.get(job as string)?.();
    }
  }));
  interface Online { VisitorId?: number; DisplayName?: string; UserName?: string; PlaceId?: number; GameId?: string }
  let latest: Online[] = [];
  const jumpBox = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, canvas);
  let checked = -math.huge;
  const refresh = () => {
    checked = os.clock();
    const [ok, list] = pcall(() => player.GetFriendsOnlineAsync(50));
    for (const c of rows.GetChildren()) c.Destroy();
    const here = ok && typeIs(list, 'table')
      ? (list as Online[]).filter((f) => f.PlaceId === game.PlaceId && typeIs(f.GameId, 'string') && f.GameId !== game.JobId).filter((_, i) => i < 5)
      : [];
    latest = here;
    found = here.size();
    sizeList();
    factLines.clear();
    if (here.size() > 0) {
      const ask: Record<string, number> = {};
      for (const f of here) if (f.VisitorId !== undefined) ask[f.GameId!] = f.VisitorId;
      remote('FriendServers').FireServer(ask);
    }
    here.forEach((f, i) => {
      body(rows, { Text: f.DisplayName ?? f.UserName ?? 'Friend', Position: UDim2.fromOffset(14, i * 48 + 2), Size: UDim2.fromOffset(210, 20), TextScaled: false, TextSize: 17, TextTruncate: Enum.TextTruncate.AtEnd, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.light });
      const fact = body(rows, { Text: '', Position: UDim2.fromOffset(14, i * 48 + 22), Size: UDim2.fromOffset(212, 17), TextScaled: false, TextSize: 13, TextTruncate: Enum.TextTruncate.AtEnd, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.cream });
      const join = button(rows, { Text: 'JOIN', Position: UDim2.fromOffset(232, i * 48), Size: UDim2.fromOffset(86, 38), TextSize: 16 }, C.good);
      const say = () => {
        const c = cards.get(f.GameId!);
        if (!c) return;
        const hero = ANIMALS[c.hero as AnimalId]?.displayName;
        const mode = MODES[c.mode as ModeId]?.name;
        const full = c.n >= c.max;
        fact.Text = [hero, mode, c.locked ? 'private server' : full ? 'full' : `${c.n} of ${c.max} here`].filterUndefined().join('  ·  ');
        setDisabled(join, full || c.locked);
      };
      factLines.set(f.GameId!, say);
      say();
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

  // A teammate would like to play on with you (AAA audit 7.12).
  const asked = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, canvas);
  remote('PartyInvite').OnClientEvent.Connect((what: unknown, id: unknown) => {
    const who = playerById(id);
    if (!who || !typeIs(id, 'number')) return;
    if (what === 'joined') return toast('PARTY', `You and ${who.DisplayName} are playing together`, C.good);
    if (what !== 'asked') return;
    // Anyone you've blocked is turned down without a word.
    if (blockedIds().has(id)) return remote('PartyInvite').FireServer('no', id);
    asked.ClearAllChildren();
    const card = plate(asked, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 90), Size: UDim2.fromOffset(460, 122) }, C.good);
    title(card, { Text: `${who.DisplayName.upper()} WANTS TO PARTY UP`, Size: new UDim2(1, -48, 0, 28), Position: UDim2.fromOffset(24, 10), TextScaled: false, TextSize: 21, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd });
    body(card, { Text: 'You would stay on the same team for the next matches.', Size: new UDim2(1, -48, 0, 20), Position: UDim2.fromOffset(24, 42), TextScaled: false, TextSize: 16, TextXAlignment: Enum.TextXAlignment.Left });
    const yes = button(card, { Text: 'JOIN UP', Size: UDim2.fromOffset(200, 40), Position: new UDim2(0, 24, 1, -50) }, C.hay);
    const no = button(card, { Text: 'NO THANKS', Size: UDim2.fromOffset(160, 40), Position: new UDim2(1, -184, 1, -50) }, C.secondary);
    yes.Activated.Connect(() => {
      card.Destroy();
      remote('PartyInvite').FireServer('yes', id);
    });
    no.Activated.Connect(() => {
      card.Destroy();
      remote('PartyInvite').FireServer('no', id);
    });
    play('pingAnswer');
    popIn(card);
    task.delay(INVITE_LASTS, () => card.Parent && card.Destroy());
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
