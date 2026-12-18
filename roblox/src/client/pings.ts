import { PING_SECONDS } from 'shared/social';

/** The team's pings still standing, for the compass and the maps as well as the marker in the world (AAA audit 4.9). */
export interface LivePing {
  key: string;
  at: Vector3;
  color: Color3;
  until: number;
}

const live: LivePing[] = [];
let serial = 0;

export function addPing(at: Vector3, color: Color3): LivePing {
  const p = { key: `ping${++serial}`, at, color, until: os.clock() + PING_SECONDS };
  live.push(p);
  return p;
}

export function livePings(): LivePing[] {
  const now = os.clock();
  for (let i = live.size() - 1; i >= 0; i--) if (live[i].until <= now) live.remove(i);
  return live;
}
