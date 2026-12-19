import { Players } from '@rbxts/services';
import { remote } from 'shared/net';
import { cleanSettings, type PlayerSettings } from 'shared/settings';
import { SaveStore } from './saves';

/**
 * Saves each player's camera and comfort settings (plan 8.18). Loaded when they join and sent
 * to their client; the client sends changes back, which are saved a few seconds later (and on
 * leaving), so dragging a slider doesn't spend the data store's budget. Saved through
 * SaveStore (./saves.ts): retried, locked to one server, and never written over settings that
 * couldn't be read. In Studio it lasts the session.
 */
export function startSettingsStore(): void {
  const net = remote('Settings');
  const current = new Map<Player, PlayerSettings>();
  const saves = new SaveStore<PlayerSettings>({
    name: 'CluckSettings-v1',
    label: 'settings',
    clean: cleanSettings,
    current: (p) => current.get(p),
  });

  // The move stick on a touch screen (AAA audit 12.4): Roblox lets only the server choose it.
  const stick = (p: Player, s: PlayerSettings) =>
    (p.DevTouchMovementMode = s.moveStick === 'fixed' ? Enum.DevTouchMovementMode.Thumbstick : Enum.DevTouchMovementMode.DynamicThumbstick);

  const load = (p: Player) => {
    const s = saves.load(p);
    if (p.Parent !== Players) return;
    current.set(p, s);
    stick(p, s);
    net.FireClient(p, s);
  };

  Players.PlayerAdded.Connect((p) => load(p));
  for (const p of Players.GetPlayers()) task.spawn(load, p);
  Players.PlayerRemoving.Connect((p) => {
    saves.leave(p);
    current.delete(p);
  });
  net.OnServerEvent.Connect((p, raw) => {
    // Only once their saved settings have arrived, so early defaults can't replace them.
    if (!current.has(p)) return;
    const s = cleanSettings(raw);
    current.set(p, s);
    stick(p, s);
    saves.touch(p, 6);
  });
}
