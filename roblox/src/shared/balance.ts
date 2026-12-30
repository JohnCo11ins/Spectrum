/**
 * The balance log (launch phase 5, items 43, 44 and 62). Every match counts, for each weapon,
 * the shots, damage and knockouts, and for each animal its knockouts and times knocked out,
 * split into people and AI animals (AI use made the Turnip Seeker look strongest in QA, so
 * people's numbers are the ones to judge by). The server adds each match to a daily total in
 * the "Balance" data store; server/game/balance.ts says how to read it for the weekly review.
 */
export interface WeaponTally {
  shots: number;
  damage: number;
  knockouts: number;
  /** How many carried it at the end of a match, and how many of those won (AAA audit 6.19). */
  picks?: number;
  wins?: number;
}

export interface AnimalTally {
  knockouts: number;
  knockedOut: number;
}

/** Last Chopper Out's rounds (playtest: the log showed 0 for the mode). Sums over the rounds. */
export interface HordeTally {
  rounds: number;
  /** Waves reached, added up: divide by rounds for the average. */
  waves: number;
  rescued: number;
  leftBehind: number;
  overrun: number;
  rotterKills: number;
  fenceLost: number;
  livesUsed: number;
  /** Lost because the beacon went dark. */
  beaconDark: number;
}

export interface BalanceTally {
  matches: number;
  /** "WeaponId" for people, "WeaponId.ai" for AI animals. */
  weapons: Record<string, WeaponTally>;
  /** "AnimalId" for people, "AnimalId.ai" for AI animals. */
  animals: Record<string, AnimalTally>;
  horde?: HordeTally;
}

export function newTally(): BalanceTally {
  return { matches: 0, weapons: {}, animals: {} };
}

function key(id: string, ai: boolean): string {
  return ai ? `${id}.ai` : id;
}

function weapon(t: BalanceTally, id: string, ai: boolean): WeaponTally {
  const k = key(id, ai);
  let w = t.weapons[k];
  if (!w) {
    w = { shots: 0, damage: 0, knockouts: 0 };
    t.weapons[k] = w;
  }
  return w;
}

function animal(t: BalanceTally, id: string, ai: boolean): AnimalTally {
  const k = key(id, ai);
  let a = t.animals[k];
  if (!a) {
    a = { knockouts: 0, knockedOut: 0 };
    t.animals[k] = a;
  }
  return a;
}

export function tallyShot(t: BalanceTally, weaponId: string, ai: boolean): void {
  weapon(t, weaponId, ai).shots++;
}

export function tallyDamage(t: BalanceTally, weaponId: string, ai: boolean, amount: number): void {
  if (amount > 0) weapon(t, weaponId, ai).damage += amount;
}

/** Someone finished a match carrying `weaponId`. */
export function tallyPick(t: BalanceTally, weaponId: string, ai: boolean, won: boolean): void {
  const w = weapon(t, weaponId, ai);
  w.picks = (w.picks ?? 0) + 1;
  if (won) w.wins = (w.wins ?? 0) + 1;
}

/** What the review looks at: how often it is taken, how often it wins, and knockouts each time it is carried. */
export function weaponRates(t: BalanceTally, weaponId: string, ai = false): { pick: number; win: number; kos: number } {
  let all = 0;
  for (const [k, w] of pairs(t.weapons)) if (((k as string).sub(-3) === '.ai') === ai) all += w.picks ?? 0;
  const w = t.weapons[key(weaponId, ai)];
  const picks = w?.picks ?? 0;
  // Everyone carries two, so a weapon everyone took has a rate of 1.
  return { pick: all > 0 ? (picks * 2) / all : 0, win: picks > 0 ? (w!.wins ?? 0) / picks : 0, kos: picks > 0 ? w!.knockouts / picks : 0 };
}

/** A knockout with `weaponId`, by an animal of kind `by` on `victim` (each person or AI). */
export function tallyKnockout(t: BalanceTally, weaponId: string, by: string, byAI: boolean, victim: string, victimAI: boolean): void {
  weapon(t, weaponId, byAI).knockouts++;
  animal(t, by, byAI).knockouts++;
  animal(t, victim, victimAI).knockedOut++;
}

/** A Rotter took `dealt` damage from `weaponId`, and went down if `ko`. */
export function tallyRotter(t: BalanceTally, weaponId: string, ai: boolean, dealt: number, ko: boolean): void {
  const w = weapon(t, weaponId, ai);
  if (dealt > 0) w.damage += dealt;
  if (ko) w.knockouts++;
}

/** Add `b` into `a` (a day's total plus one match), rounding damage to whole points. */
export function mergeTally(a: BalanceTally, b: BalanceTally): BalanceTally {
  const out: BalanceTally = { matches: (a.matches ?? 0) + b.matches, weapons: {}, animals: {} };
  for (const src of [a, b]) {
    for (const [k, w] of pairs(src.weapons ?? {})) {
      const o = (out.weapons[k as string] ??= { shots: 0, damage: 0, knockouts: 0 });
      o.shots += w.shots ?? 0;
      o.damage = math.floor(o.damage + (w.damage ?? 0) + 0.5);
      o.knockouts += w.knockouts ?? 0;
      if (w.picks !== undefined) o.picks = (o.picks ?? 0) + w.picks;
      if (w.wins !== undefined) o.wins = (o.wins ?? 0) + w.wins;
    }
    for (const [k, x] of pairs(src.animals ?? {})) {
      const o = (out.animals[k as string] ??= { knockouts: 0, knockedOut: 0 });
      o.knockouts += x.knockouts ?? 0;
      o.knockedOut += x.knockedOut ?? 0;
    }
    const h = src.horde;
    if (h) {
      const o = (out.horde ??= { rounds: 0, waves: 0, rescued: 0, leftBehind: 0, overrun: 0, rotterKills: 0, fenceLost: 0, livesUsed: 0, beaconDark: 0 });
      for (const k of ['rounds', 'waves', 'rescued', 'leftBehind', 'overrun', 'rotterKills', 'fenceLost', 'livesUsed', 'beaconDark'] as const) o[k] = (o[k] ?? 0) + (h[k] ?? 0);
    }
  }
  return out;
}
