import { DataStoreService, Players, RunService, Workspace } from '@rbxts/services';
import { matchState, remote } from 'shared/net';
import { cleanFeedback, FEEDBACK_KINDS, type FeedbackKind } from 'shared/feedback';
import { allow } from './limits';

/**
 * Bug reports and ideas from players (launch phase 4, item 156). Settings has a box for a short
 * note; it arrives here with what the game knew at the time (mode, phase, device, server) and is
 * kept in the "Feedback" data store, one entry per note, newest keys sorting last. Notes are
 * only for the game's makers: nobody else sees them, so they aren't run through text filtering.
 *
 * Read them in Studio's command bar (Game Settings > Security > Studio access to API services):
 *   for _, k in DataStoreService:GetDataStore("Feedback"):ListKeysAsync():GetCurrentPage() do ... end
 */
const STORE = 'Feedback';
/** At most this many notes from one player in one server. */
const PER_SERVER = 5;

const sent = new Map<Player, number>();

export function startFeedback(): void {
  const net = remote('Feedback');
  // Studio play-tests only print notes, as saves do, unless the Workspace attribute DevSaves is set.
  const useStore = !RunService.IsStudio() || Workspace.GetAttribute('DevSaves') === true;
  const [ok, store] = useStore ? pcall(() => DataStoreService.GetDataStore(STORE)) : [false, undefined];
  Players.PlayerRemoving.Connect((p) => sent.delete(p));
  net.OnServerEvent.Connect((player, kind: unknown, text: unknown, device: unknown) => {
    if (!allow(player, 'Feedback', 0.05, 1)) return net.FireClient(player, false, 'Please wait a little before sending another.');
    const n = sent.get(player) ?? 0;
    if (n >= PER_SERVER) return net.FireClient(player, false, 'Thanks, that is plenty for now.');
    const k = FEEDBACK_KINDS.find((x) => x === kind) as FeedbackKind | undefined;
    const note = cleanFeedback(text);
    if (!k || note === undefined) return net.FireClient(player, false, 'Write a few words first.');
    sent.set(player, n + 1);
    const state = matchState();
    const entry = {
      kind: k,
      note,
      user: player.UserId,
      at: os.time(),
      mode: state.GetAttribute('mode'),
      phase: state.GetAttribute('phase'),
      device: typeIs(device, 'string') ? device.sub(1, 40) : '',
      version: game.PlaceVersion,
      server: game.JobId,
      players: Players.GetPlayers().size(),
      matches: player.GetAttribute('Matches'),
      studio: RunService.IsStudio(),
    };
    print(`[feedback] ${k} from ${player.UserId}: ${note}`);
    task.spawn(() => {
      const key = `${string.format('%010d', os.time())}_${player.UserId}_${n + 1}`;
      const [saved] = !useStore ? [true] : ok && store ? pcall(() => store.SetAsync(key, entry)) : [false];
      net.FireClient(player, saved, saved ? 'Sent. Thank you! We read every message, and fixes show up in What’s New in the lobby.' : 'Could not send right now. Please try again later.');
    });
  });
}
