import { DataStoreService, Players } from '@rbxts/services';
import { remote } from 'shared/net';
import { cleanSettings, type PlayerSettings } from 'shared/settings';

/**
 * Saves each player's camera and comfort settings (plan 8.18). Loaded when they join and sent
 * to their client; the client sends changes back, which are saved a few seconds later (and on
 * leaving), so dragging a slider doesn't spend the data store's budget. In Studio without data
 * store access everything still works for the session; it just isn't kept.
 */
const KEY = (p: Player) => `u${p.UserId}`;

export function startSettingsStore(): void {
  const net = remote('Settings');
  const [ok, store] = pcall(() => DataStoreService.GetDataStore('CluckSettings-v1'));
  const current = new Map<Player, PlayerSettings>();
  const dirty = new Set<Player>();

  const save = (p: Player) => {
    const s = current.get(p);
    if (!ok || !s || !dirty.has(p)) return;
    dirty.delete(p);
    const [saved, err] = pcall(() => store.SetAsync(KEY(p), s));
    if (!saved) warn(`[settings] couldn't save for ${p.Name}: ${err}`);
  };

  const load = (p: Player) => {
    let raw: unknown;
    if (ok) {
      const [got, value] = pcall(() => store.GetAsync(KEY(p))[0]);
      if (got) raw = value;
    }
    const s = cleanSettings(raw);
    current.set(p, s);
    net.FireClient(p, s);
  };

  Players.PlayerAdded.Connect((p) => load(p));
  for (const p of Players.GetPlayers()) task.spawn(load, p);
  Players.PlayerRemoving.Connect((p) => {
    save(p);
    current.delete(p);
    dirty.delete(p);
  });
  net.OnServerEvent.Connect((p, raw) => {
    current.set(p, cleanSettings(raw));
    if (!dirty.has(p)) {
      dirty.add(p);
      task.delay(6, () => save(p));
    }
  });
  game.BindToClose(() => {
    for (const p of Players.GetPlayers()) save(p);
  });
}
