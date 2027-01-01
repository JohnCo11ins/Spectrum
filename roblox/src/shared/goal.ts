import type { Objective } from './modes';

/** What's happening in the match, as far as one player's next job goes. */
export interface GoalFacts {
  objective: Objective;
  teams: number;
  overtime: boolean;
  myTeam: number;
  /** Your side's score (or yours alone) and what wins. */
  mine: number;
  limit: number;
  /** Haystack: the team on it, -1 for nobody, -2 for a fight over it; seconds until it moves. */
  holder: number;
  moveIn: number;
  /** Egg heist: your own egg's state, whether you have theirs, and which teammate does. */
  ownEgg: string;
  carrying: boolean;
  needOwnEgg: boolean;
  runner?: string;
  /** Twister. */
  outside: boolean;
  closing: boolean;
  /** Zombie survival: the round's stage (hordePhase: setup, wave, break, inbound, landed). */
  rescue?: string;
  /** Zombie survival: you're standing on the helipad. */
  onPad?: boolean;
  /** Zombie survival: the beacon's share left (nothing: no beacon), and whether Rotters are at it now. */
  beacon?: number;
  beaconHit?: boolean;
  /** Zombie survival: the job an event sets (hordeEvents.ts), how whole the fence you're mending is, and whether any needs it. */
  night?: string;
  mending?: number;
  /** Zombie survival: the Old Boar is on the hill. */
  boss?: boolean;
  damaged?: boolean;
  /** Bad Egg: the round, and where you stand in it. */
  bad?: BadEggFacts;
}

export interface BadEggFacts {
  stage: string;
  attacking: boolean;
  /** You wear the egg, or the teammate who does. */
  wearing: boolean;
  wearer?: string;
  egg: string;
  site?: string;
  /** Standing where you could set it, or make it safe. */
  here: boolean;
}

/** What to do now in a round of Bad Egg. */
function badEggGoal(b: BadEggFacts): [string, boolean] {
  if (b.stage === 'planted') {
    if (b.attacking) return [`Guard the egg at ${b.site ?? 'the site'} until it goes off`, true];
    return b.here ? ['Stand still to make the egg safe', true] : [`Get to ${b.site ?? 'the site'} and make the egg safe`, true];
  }
  if (b.stage !== 'live') return ['', false];
  if (!b.attacking) return ['Guard A and B', false];
  if (b.wearing) return b.here ? ['Stand still to set the egg', true] : ['Take the stink egg to A or B', true];
  if (b.egg === 'dropped') return ['Pick up the stink egg', true];
  return [b.wearer !== undefined ? `Cover ${b.wearer}: they have the egg` : 'Get the egg to A or B', false];
}

/** One short thing to do now (AAA audit 4.16), and whether it can't wait. */
export function goalNow(f: GoalFacts): [string, boolean] {
  const team = f.teams > 0;
  if (f.bad) return badEggGoal(f.bad);
  if (f.objective === 'flag') {
    if (f.carrying && f.needOwnEgg && f.ownEgg !== 'home') return ['Get your own egg back first', true];
    if (f.carrying) return ['Take the egg home', true];
    if (f.ownEgg === 'dropped') return ['Touch your egg to send it home', true];
    if (f.ownEgg !== 'home') return ['Stop the egg thief', true];
    if (f.runner !== undefined) return [`Cover ${f.runner}`, true];
    return f.overtime ? ['Next egg wins: steal theirs', true] : ['Steal their egg', false];
  }
  if (f.objective === 'hill') {
    if (f.moveIn <= 20) return ['Get to the next haystack', true];
    if (f.holder === -2) return ['Clear them off the haystack', true];
    if (f.holder >= 0 && f.holder === f.myTeam) return ['Hold the haystack', false];
    if (f.holder >= 0) return ['Take the haystack back', true];
    return ['Get to the haystack', false];
  }
  if (f.objective === 'extract') {
    // Already aboard (playtest: it still said "Get on the helipad!").
    if (f.rescue === 'landed' && f.onPad) return ['Stay on the pad: lifting off soon', false];
    if (f.rescue === 'landed') return ['Get on the helipad!', true];
    // After lift-off (playtest: the hint went back to "Hold the fence").
    if (f.rescue === 'gone') return ['The chopper has left', true];
    if (f.beacon !== undefined && f.beacon <= 0) return ['The beacon has gone dark', true];
    if (f.beaconHit) return ['Get the Rotters off the beacon!', true];
    if (f.beacon !== undefined && f.beacon <= 0.25) return ['Guard the beacon: it is failing', true];
    if (f.night !== undefined) return [f.night, true];
    if (f.mending !== undefined) return [`Mending the fence: ${math.floor(f.mending * 20) * 5}%`, true];
    if (f.rescue === 'wave' && f.boss) return ['Bring down the Old Boar', true];
    if (f.rescue === 'break' && f.damaged) return ['Stand by a damaged fence to mend it', true];
    if (f.rescue === 'inbound') return ['Hold on: the chopper is coming', true];
    return [f.beacon !== undefined ? 'Guard the beacon until the chopper comes' : 'Hold the fence until the chopper comes', false];
  }
  if (f.objective === 'survival') {
    if (f.outside) return ['Get inside the circle', true];
    if (f.closing) return ['The circle is closing: move in', true];
    return [team ? 'Be the last team standing' : 'Be the last one standing', false];
  }
  if (f.overtime) return ['Next knockout wins', true];
  if (f.limit > 0 && f.mine === f.limit - 1) return ['One more knockout wins it', true];
  return [team ? 'Knock out the other team' : 'Knock out everyone', false];
}
