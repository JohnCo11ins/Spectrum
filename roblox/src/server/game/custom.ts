import { MemoryStoreService, Players, RunService, TeleportService } from '@rbxts/services';
import { CODE_LASTS, cleanCode, cleanCustom, newCode, type CustomMatch } from 'shared/custom';
import { CITY_TESTER, mayChoose } from 'shared/citygate';
import { matchState, remote } from 'shared/net';
import { allow } from './limits';
import { friendsHere } from './social';

/**
 * Custom matches (AAA audit 7.20). Making one reserves a server of its own and gives it a short
 * code; anyone who types the code is sent there. The options are kept by the server's own id, so
 * nothing a player carries with them can change them. In Studio, which can't move players between
 * servers, the options are put on this server instead so the rest can be tried.
 */
export const custom: {
  match?: CustomMatch;
  /** rounds start again with the new options (Studio only). */
  onChange?: () => void;
} = {};

interface Door {
  access: string;
}
interface Room {
  mode: string;
  ai: string;
  time: string;
  code: string;
  host: string;
}

const studio = RunService.IsStudio();
/** A server reserved by the game itself: a custom match, or the stop on the way to an update. */
const reserved = game.PrivateServerId !== '' && game.PrivateServerOwnerId === 0;

function store(): MemoryStoreHashMap | undefined {
  if (studio) return undefined;
  const [ok, map] = pcall(() => MemoryStoreService.GetHashMap('CustomMatch'));
  return ok ? map : undefined;
}

function open(room: Room): void {
  custom.match = cleanCustom(room);
  const state = matchState();
  state.SetAttribute('customCode', room.code);
  state.SetAttribute('customHost', room.host);
  state.SetAttribute('customAI', custom.match.ai);
  state.SetAttribute('customTime', custom.match.time);
  state.SetAttribute('customMode', custom.match.mode);
}

/** Before the first round: is this server a custom match? Waits for the answer. */
export function loadCustom(): void {
  if (!reserved) return;
  const map = store();
  if (!map) return;
  for (let i = 0; i < 4; i++) {
    const [ok, room] = pcall(() => map.GetAsync(`room:${game.PrivateServerId}`));
    if (ok) {
      if (typeIs(room, 'table')) open(room as Room);
      return;
    }
    task.wait(0.5);
  }
}

export function startCustom(): void {
  const net = remote('Custom');
  const map = store();
  const roll = new Random();

  const send = (p: Player, access: string): boolean => {
    const opts = new Instance('TeleportOptions');
    opts.ReservedServerAccessCode = access;
    const [ok] = pcall(() => TeleportService.TeleportAsync(game.PlaceId, [p], opts));
    return ok;
  };

  const make = (p: Player, raw: unknown) => {
    const want = cleanCustom(raw);
    if (!mayChoose(want.mode, p.GetAttribute(CITY_TESTER) === true)) return net.FireClient(p, 'fail', 'That mode isn’t open yet.');
    const code = newCode((n) => roll.NextInteger(1, n));
    const room: Room = { mode: want.mode, ai: want.ai, time: want.time, code, host: p.DisplayName };
    if (studio) {
      open(room);
      net.FireClient(p, 'made', code);
      custom.onChange?.();
      return;
    }
    if (!map) return net.FireClient(p, 'fail', 'Custom matches are not working right now. Try again in a few minutes.');
    const [ok] = pcall(() => {
      const [access, id] = TeleportService.ReserveServerAsync(game.PlaceId) as LuaTuple<[string, string]>;
      map.SetAsync(`room:${id}`, room, CODE_LASTS);
      map.SetAsync(`code:${code}`, { access }, CODE_LASTS);
    });
    if (!ok) return net.FireClient(p, 'fail', 'Roblox could not make that match. Try again in a moment.');
    net.FireClient(p, 'made', code);
    // The party in this lobby is asked along.
    for (const f of friendsHere(p.UserId)) if (f.GetAttribute('InLobby') === true) net.FireClient(f, 'asked', code, p.UserId);
  };

  const join = (p: Player, raw: unknown) => {
    const code = cleanCode(raw);
    if (code === undefined) return net.FireClient(p, 'fail', 'A code is six letters and numbers. Check it and try again.');
    if (matchState().GetAttribute('customCode') === code) return net.FireClient(p, 'fail', 'You are already in that match.');
    if (!map) return net.FireClient(p, 'fail', studio ? 'Codes only work in the published game.' : 'Codes are not working right now. Try again in a few minutes.');
    const [ok, door] = pcall(() => map.GetAsync(`code:${code}`));
    if (!ok) return net.FireClient(p, 'fail', 'Roblox did not answer. Try again in a moment.');
    if (!typeIs(door, 'table') || !typeIs((door as Door).access, 'string')) return net.FireClient(p, 'fail', 'No match has that code. It may have ended.');
    net.FireClient(p, 'going');
    if (!send(p, (door as Door).access)) net.FireClient(p, 'fail', 'That match would not let you in. It may be full.');
  };

  net.OnServerEvent.Connect((p, what, arg) => {
    // Making a match takes a server of its own, so not often; a mistyped code can be put right.
    if (what === 'make' && allow(p, 'CustomMake', 0.05, 2)) make(p, arg);
    else if (what === 'join' && allow(p, 'CustomJoin', 0.2, 4)) join(p, arg);
    else if (what === 'leave' && custom.match && allow(p, 'CustomLeave', 0.2, 2)) {
      if (studio) {
        custom.match = undefined;
        for (const k of ['customCode', 'customHost', 'customAI', 'customTime', 'customMode']) matchState().SetAttribute(k, undefined);
        custom.onChange?.();
      } else pcall(() => TeleportService.TeleportAsync(game.PlaceId, [p]));
    }
  });

  // Codes keep working while anyone is playing.
  if (map && custom.match)
    task.spawn(() => {
      const code = matchState().GetAttribute('customCode');
      while (true) {
        task.wait(CODE_LASTS / 4);
        if (Players.GetPlayers().size() === 0) continue;
        pcall(() => {
          const room = map.GetAsync(`room:${game.PrivateServerId}`);
          const door = map.GetAsync(`code:${code}`);
          if (typeIs(room, 'table')) map.SetAsync(`room:${game.PrivateServerId}`, room, CODE_LASTS);
          if (typeIs(door, 'table')) map.SetAsync(`code:${code}`, door, CODE_LASTS);
        });
      }
    });
}
