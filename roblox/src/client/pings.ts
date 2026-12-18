import { PING_ANSWERED, PING_SECONDS } from 'shared/social';

/** The team's pings still standing, for the compass and the maps as well as the marker in the world (AAA audit 4.9). */
export interface LivePing {
  key: string;
  at: Vector3;
  color: Color3;
  until: number;
  /** The server's number for it, and who placed it, so a teammate can answer (AAA audit 7.15). */
  id: number;
  by: number;
  /** Teammates on their way. */
  coming: string[];
}

const live: LivePing[] = [];
let serial = 0;

export function addPing(at: Vector3, color: Color3, id = 0, by = 0): LivePing {
  const p: LivePing = { key: `ping${++serial}`, at, color, until: os.clock() + PING_SECONDS, id, by, coming: [] };
  live.push(p);
  return p;
}

export function livePings(): LivePing[] {
  const now = os.clock();
  for (let i = live.size() - 1; i >= 0; i--) if (live[i].until <= now) live.remove(i);
  return live;
}

/** A teammate is on their way to a ping: it stands a little longer, with their name on it. */
export function answerPing(id: number, name: string): void {
  const p = live.find((x) => x.id === id);
  if (!p || p.coming.includes(name)) return;
  p.coming.push(name);
  p.until += PING_ANSWERED;
}
