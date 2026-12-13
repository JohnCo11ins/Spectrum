import { DataStoreService, Players, RunService, Workspace } from '@rbxts/services';
import {
  AUTOSAVE_SECONDS, LOCK_WAIT_SECONDS, RETRY_WAITS, claim, commit, unwrap, type SaveRecord, type SaveStatus,
} from 'shared/saves';

/**
 * Safe saving for one kind of player data (launch phase 1, Dec 2026). Rules in shared/saves.ts.
 *
 * - Loading retries, and a player whose data can't be read plays on with fresh data that is
 *   never saved, so a busy data store can't wipe their real progress.
 * - A lock stops two servers writing the same player; a joining server waits for the old one.
 * - Failed saves retry; everyone is saved every AUTOSAVE_SECONDS and before a server shuts down.
 * - Each save keeps the previous data as a backup.
 *
 * In Studio it doesn't touch the data store (Studio unlocks every cosmetic, which mustn't reach
 * a real profile) unless the Workspace attribute DevSaves is true.
 */

const JOB = game.JobId !== '' ? game.JobId : `studio-${math.random(1, 1e9)}`;

/** Errors meaning there's no data store here at all (Studio without API access). */
function offlineError(err: unknown): boolean {
  const s = tostring(err);
  return s.find('403')[0] !== undefined || s.find('StudioAccess')[0] !== undefined || s.find('API Services')[0] !== undefined;
}

interface Slot<T> {
  /** False: read failed or another server kept the player; never save this session. */
  loaded: boolean;
  dirty: boolean;
  busy: boolean;
  again: boolean;
  release: boolean;
  /** The data as the player left, kept until it's written. */
  final?: T;
}

export interface SaveStoreOptions<T> {
  /** Data store name. */
  name: string;
  /** Shown in warnings. */
  label: string;
  /** Turn whatever is stored (or undefined for a new player) into clean data. */
  clean: (raw: unknown) => T;
  /** The player's current data, for saving. */
  current: (p: Player) => T | undefined;
  /** Told how saving is going (for the "Saving…" note). */
  status?: (p: Player, s: SaveStatus) => void;
}

export class SaveStore<T> {
  private readonly store?: DataStore;
  private offline: boolean;
  private readonly slots = new Map<Player, Slot<T>>();

  constructor(private readonly opts: SaveStoreOptions<T>) {
    const studioSaves = !RunService.IsStudio() || Workspace.GetAttribute('DevSaves') === true;
    const [ok, store] = pcall(() => DataStoreService.GetDataStore(opts.name));
    this.store = ok ? store : undefined;
    this.offline = !ok || !studioSaves;
    // Autosave: also keeps this server's locks fresh.
    task.spawn(() => {
      for (;;) {
        task.wait(AUTOSAVE_SECONDS);
        for (const [p, slot] of this.slots) if (slot.loaded) task.spawn(() => this.save(p));
      }
    });
    game.BindToClose(() => this.closeAll());
  }

  /** Read a joining player's data (yields). Fresh data when there's none or it can't be read. */
  load(p: Player): T {
    const slot: Slot<T> = { loaded: false, dirty: false, busy: false, again: false, release: false };
    this.slots.set(p, slot);
    if (this.offline || !this.store) {
      this.opts.status?.(p, 'offline');
      return this.opts.clean(undefined);
    }
    const key = `u${p.UserId}`;
    const waitUntil = os.clock() + LOCK_WAIT_SECONDS;
    let tries = 0;
    while (p.Parent === Players) {
      let got: SaveRecord<T> | undefined;
      let locked = false;
      const [ok, err] = pcall(() =>
        this.store!.UpdateAsync<unknown, SaveRecord<T>>(key, (old) => {
          const out = claim(unwrap<T>(old), JOB, os.time());
          locked = out === undefined;
          got = out;
          return $tuple(out, [p.UserId]);
        }),
      );
      if (ok && got) {
        slot.loaded = true;
        return this.opts.clean(got.data);
      }
      if (ok && locked) {
        // Another server still has them (they've just hopped): give it a moment to save.
        if (os.clock() > waitUntil) {
          warn(`[${this.opts.label}] ${p.Name} is still held by another server; not saving this session`);
          break;
        }
        task.wait(3);
        continue;
      }
      if (!ok && offlineError(err)) {
        this.offline = true;
        this.opts.status?.(p, 'offline');
        return this.opts.clean(undefined);
      }
      warn(`[${this.opts.label}] couldn't load ${p.Name} (try ${tries + 1}): ${err}`);
      if (tries >= RETRY_WAITS.size()) break;
      task.wait(RETRY_WAITS[tries++]);
    }
    this.opts.status?.(p, 'unloaded');
    return this.opts.clean(undefined);
  }

  /** Did this player's data load, so it will be saved? */
  loaded(p: Player): boolean {
    return this.slots.get(p)?.loaded === true;
  }

  /** Note a change; it's written within a few seconds. */
  touch(p: Player, delay = 20): void {
    const slot = this.slots.get(p);
    if (!slot || !slot.loaded || slot.dirty) return;
    slot.dirty = true;
    task.delay(delay, () => this.save(p));
  }

  /** The player is leaving: save and let go of the lock. */
  leave(p: Player): void {
    const slot = this.slots.get(p);
    if (!slot) return;
    if (!slot.loaded) {
      this.slots.delete(p);
      return;
    }
    slot.release = true;
    slot.final = this.opts.current(p);
    this.save(p);
  }

  /** Write the player's data (yields), retrying on failure. */
  save(p: Player): boolean {
    const slot = this.slots.get(p);
    const data = slot?.final ?? this.opts.current(p);
    if (!slot || !slot.loaded || !this.store || data === undefined) return false;
    // One write at a time per player; a save asked for meanwhile runs after it.
    if (slot.busy) {
      slot.again = true;
      return false;
    }
    slot.busy = true;
    slot.dirty = false;
    const release = slot.release;
    const key = `u${p.UserId}`;
    this.tell(p, 'saving');
    let done = false;
    let lost = false;
    for (let tries = 0; tries <= RETRY_WAITS.size(); tries++) {
      const [ok, err] = pcall(() =>
        this.store!.UpdateAsync<unknown, SaveRecord<T>>(key, (old) => {
          const out = commit(unwrap<T>(old), data, JOB, os.time(), release);
          lost = out === undefined;
          return $tuple(out, [p.UserId]);
        }),
      );
      if (ok) {
        done = !lost;
        break;
      }
      warn(`[${this.opts.label}] couldn't save ${p.Name} (try ${tries + 1}): ${err}`);
      if (tries < RETRY_WAITS.size()) task.wait(RETRY_WAITS[tries]);
    }
    slot.busy = false;
    if (lost) {
      // Another server has taken this player over: its copy is newer, so stop writing ours.
      warn(`[${this.opts.label}] ${p.Name} is now saved by another server; stopping here`);
      slot.loaded = false;
    }
    if (!done) slot.dirty = true;
    this.tell(p, done ? 'saved' : 'failed');
    if (release && done) this.slots.delete(p);
    else if (slot.again) {
      slot.again = false;
      task.spawn(() => this.save(p));
    }
    return done;
  }

  private tell(p: Player, s: SaveStatus): void {
    if (p.Parent === Players) this.opts.status?.(p, s);
  }

  /** Server shutting down: save everyone at once and wait (Roblox allows about 30 seconds). */
  private closeAll(): void {
    let left = 0;
    for (const [p, slot] of this.slots) {
      if (!slot.loaded) continue;
      left++;
      slot.release = true;
      slot.final ??= this.opts.current(p);
      slot.busy = false;
      task.spawn(() => {
        this.save(p);
        left--;
      });
    }
    const stopAt = os.clock() + 25;
    while (left > 0 && os.clock() < stopAt) task.wait(0.2);
  }
}
