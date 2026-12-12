/**
 * How a player's saved data is stored and who may write it (launch phase 1, Dec 2026).
 *
 * Each data store key holds a SaveRecord: the data itself, the version of the record format,
 * the previous data as a backup, and a lock naming the server that has the player. A server
 * takes the lock when the player joins and gives it back when they leave, so two servers can
 * never overwrite each other's progress. A lock not refreshed for LOCK_STALE_SECONDS (its
 * server crashed) can be taken over.
 *
 * Everything here is pure, so it can be tested; server/game/saves.ts does the data store calls.
 */

/** The record format. Bump it, and upgrade older records in `unwrap`, when the format changes. */
export const SAVE_FORMAT = 2;
/** Seconds between autosaves (which also refresh the lock). */
export const AUTOSAVE_SECONDS = 120;
/** A lock this old belongs to a server that is gone. Several autosaves long. */
export const LOCK_STALE_SECONDS = AUTOSAVE_SECONDS * 3;
/** How long a joining player waits for another server to let go of them, seconds. */
export const LOCK_WAIT_SECONDS = 25;
/** Waits between tries for a load or save that failed, seconds. */
export const RETRY_WAITS = [1, 2, 4, 8];

export interface SaveLock {
  /** The server's JobId. */
  job: string;
  /** os.time() when taken or last refreshed. */
  at: number;
}

export interface SaveRecord<T> {
  v: number;
  data: T | undefined;
  /** The data as it was before the last save, for restoring by hand. */
  prev?: T;
  lock?: SaveLock;
  /** os.time() of the last save. */
  savedAt?: number;
}

/** What the client is told about its saving. */
export type SaveStatus = 'saving' | 'saved' | 'failed' | 'unloaded' | 'offline';

function isTable(v: unknown): v is Record<string, unknown> {
  return typeIs(v, 'table');
}

/**
 * Read whatever is stored under a key into a record. Records saved before this format (the
 * bare data, no `v`) count as the data, unlocked.
 */
export function unwrap<T>(raw: unknown): SaveRecord<T> {
  if (raw === undefined) return { v: SAVE_FORMAT, data: undefined };
  if (isTable(raw) && typeIs(raw.v, 'number')) {
    const lock = isTable(raw.lock) && typeIs(raw.lock.job, 'string') && typeIs(raw.lock.at, 'number')
      ? { job: raw.lock.job, at: raw.lock.at }
      : undefined;
    return {
      v: raw.v,
      data: raw.data as T | undefined,
      prev: raw.prev as T | undefined,
      lock,
      savedAt: typeIs(raw.savedAt, 'number') ? raw.savedAt : undefined,
    };
  }
  return { v: 1, data: raw as T };
}

/** Does another live server hold this record? */
export function lockedByOther(rec: SaveRecord<unknown>, job: string, now: number): boolean {
  return rec.lock !== undefined && rec.lock.job !== job && now - rec.lock.at < LOCK_STALE_SECONDS;
}

/**
 * Joining: take the lock. Returns the record to write, or undefined when another server still
 * holds the player (try again shortly).
 */
export function claim<T>(old: SaveRecord<T>, job: string, now: number): SaveRecord<T> | undefined {
  if (lockedByOther(old, job, now)) return undefined;
  return { ...old, v: SAVE_FORMAT, lock: { job, at: now } };
}

/**
 * Saving: write `data` over the record, keeping the old data as the backup. Returns undefined
 * when this server no longer holds the lock (another server took the player over, or took and
 * let go of them): writing then would overwrite newer progress. `release` lets the lock go (the player is leaving).
 */
export function commit<T>(
  old: SaveRecord<T>,
  data: T,
  job: string,
  now: number,
  release: boolean,
): SaveRecord<T> | undefined {
  if (!old.lock || old.lock.job !== job) return undefined;
  return {
    v: SAVE_FORMAT,
    data,
    prev: old.data,
    lock: release ? undefined : { job, at: now },
    savedAt: now,
  };
}
