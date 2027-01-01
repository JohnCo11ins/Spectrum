import { MemoryStoreService, Players, ReplicatedStorage, RunService, TeleportService } from '@rbxts/services';
import { MODES, type ModeId } from 'shared/modes';
import { remote } from 'shared/net';
import { cityRoom, wayBack } from './cityrooms';
import { custom } from './custom';

/**
 * When the connection or the server lets a player down (UX audit R3, R4).
 *
 * - A player who drops out of a match that's still on is remembered for a few minutes. If they
 *   come back to a different server, they're offered the way back to their match, where their
 *   team and score are waiting (shared/match.ts keeps them).
 * - When Roblox closes this server for an update, everyone is told and moved together to a
 *   holding server, which sends them straight on to a fresh one on the new version.
 *
 * Nothing here runs in Studio.
 */

/** Seconds a dropped player's match is remembered. */
const KEEP_SECONDS = 150;
/** In the store, before a city room's id: those are entered with a code only the server holds. */
const CITY = 'city:';
/** Teleport data that marks the holding server. */
const HOLD = 'cluckHold';

export function startRejoin(): void {
  // Made now, even in Studio, so clients waiting for them find them.
  const offer = remote('Rejoin');
  const closingNote = remote('ServerClosing');
  remote('Notice');
  remote('Slowed');
  if (RunService.IsStudio()) return;
  const [ok, map] = pcall(() => MemoryStoreService.GetSortedMap('Rejoin'));
  const store = ok ? map : undefined;
  let closing = false;

  // The holding server: anyone who arrives with the mark goes straight on to a public server.
  const holding = game.PrivateServerId !== '' && game.PrivateServerOwnerId === 0;
  if (holding)
    Players.PlayerAdded.Connect((p) => {
      const data = p.GetJoinData().TeleportData as { [HOLD]?: boolean } | undefined;
      if (!typeIs(data, 'table') || data[HOLD] !== true) return;
      closingNote.FireClient(p, 0);
      task.delay(2, () => {
        if (p.Parent) pcall(() => TeleportService.TeleportAsync(game.PlaceId, [p]));
      });
    });

  // A match worth coming back to: under way, in a mode that lets people back in (Bad Egg does, at the next round).
  const inMatch = (p: Player) => {
    const state = ReplicatedStorage.FindFirstChild('MatchState');
    const mode = state?.GetAttribute('mode') as ModeId | undefined;
    const def = mode !== undefined ? MODES[mode] : undefined;
    return p.GetAttribute('InLobby') !== true && state?.GetAttribute('phase') === 'live' && def !== undefined && (def.respawnSeconds >= 0 || def.objective === 'bomb');
  };
  Players.PlayerRemoving.Connect((p) => {
    if (!store || closing || (holding && !cityRoom.on) || game.JobId === '' || !inMatch(p)) return;
    const where = cityRoom.on ? `${CITY}${game.PrivateServerId}` : game.JobId;
    task.spawn(() => pcall(() => store.SetAsync(`u${p.UserId}`, where, KEEP_SECONDS)));
  });
  Players.PlayerAdded.Connect((p) => {
    if (!store || holding) return;
    task.spawn(() => {
      const [got, job] = pcall(() => store.GetAsync(`u${p.UserId}`));
      if (!got || !typeIs(job, 'string') || job === game.JobId) return;
      pcall(() => store.RemoveAsync(`u${p.UserId}`));
      // Once the lobby is up, so the card isn't lost under the loading sheet.
      task.wait(6);
      if (!p.Parent) return;
      if (job.sub(1, CITY.size()) === CITY) {
        wayBack(p, job.sub(CITY.size() + 1));
        offer.FireClient(p, game.PlaceId, 'city');
      } else offer.FireClient(p, game.PlaceId, job);
    });
  });

  // Closing for an update: a warning, then everyone moves together.
  game.BindToClose(() => {
    if (holding && !custom.match && !cityRoom.on) return;
    closing = true;
    const everyone = Players.GetPlayers();
    if (everyone.size() === 0) return;
    closingNote.FireAllClients(5);
    task.wait(5);
    const opts = new Instance('TeleportOptions');
    opts.ShouldReserveServer = true;
    opts.SetTeleportData({ [HOLD]: true });
    pcall(() => TeleportService.TeleportAsync(game.PlaceId, Players.GetPlayers(), opts));
    // Give the move (and the saves on the way out) time before the server goes.
    const deadline = os.clock() + 20;
    while (Players.GetPlayers().size() > 0 && os.clock() < deadline) task.wait(0.5);
  });
}
