/**
 * Who hurt whom since each animal last came back, for the damage summary after a knockout (AAA
 * audit 8.10): each attacker with their main weapon, hits and damage, and what you did back.
 */
export interface FightRow {
  /** UserId of the other animal. */
  who: number;
  weapon: string;
  /** How many different weapons they used. */
  kinds: number;
  hits: number;
  damage: number;
  /** What you did to them in the same time. */
  back: number;
}

interface Blows {
  hits: number;
  damage: number;
  weapons: Map<string, number>;
}

/** Attackers on one summary. */
export const FIGHT_ROWS = 4;

export class FightLog {
  /** Victim, then attacker. */
  private readonly log = new Map<number, Map<number, Blows>>();

  note(attacker: number, victim: number, weapon: string, damage: number): void {
    if (attacker === victim || damage <= 0) return;
    let by = this.log.get(victim);
    if (!by) this.log.set(victim, (by = new Map()));
    let b = by.get(attacker);
    if (!b) by.set(attacker, (b = { hits: 0, damage: 0, weapons: new Map() }));
    b.hits++;
    b.damage += damage;
    b.weapons.set(weapon, (b.weapons.get(weapon) ?? 0) + damage);
  }

  /** What was done to `victim`, worst first. */
  summary(victim: number): FightRow[] {
    const out: FightRow[] = [];
    const by = this.log.get(victim);
    if (!by) return out;
    for (const [who, b] of by) {
      let weapon = '';
      let most = 0;
      let kinds = 0;
      for (const [id, n] of b.weapons) {
        kinds++;
        if (n > most) {
          weapon = id;
          most = n;
        }
      }
      const row: FightRow = { who, weapon, kinds, hits: b.hits, damage: math.floor(b.damage + 0.5), back: math.floor((this.log.get(who)?.get(victim)?.damage ?? 0) + 0.5) };
      let i = 0;
      while (i < out.size() && out[i].damage >= row.damage) i++;
      out.insert(i, row);
    }
    while (out.size() > FIGHT_ROWS) out.pop();
    return out;
  }

  /** Back in the match (or gone): what was done to them is wiped, and so is what they did. */
  forget(id: number): void {
    this.log.delete(id);
    for (const [, by] of this.log) by.delete(id);
  }

  clear(): void {
    this.log.clear();
  }
}
