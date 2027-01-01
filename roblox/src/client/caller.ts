import { Players, RunService } from '@rbxts/services';
import { ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { CALLS, CALL_ORDER, HERO_LINES, TALKERS, badEggCall, bannerCall, leadCall, nearCall, streakCall, talks, type CallId, type HeroMoment } from 'shared/lines';
import { MODES, type ModeDef, type ModeId } from 'shared/modes';
import { matchState, remote } from 'shared/net';
import { playerById } from 'shared/roster';
import { heroMoment } from './herovoice';
import { captionHook, duck } from './sound';
import { say, wanting, warm } from './speech';

/**
 * The announcer (AAA audit 11.6), and the moments your own hero and the ones around you speak up
 * (11.7). One call at a time: the most pressing goes first, and one that has waited too long is
 * dropped rather than said late. Everything here is also on screen, so nothing is lost with the sound off.
 */
const player = Players.LocalPlayer;
/** Seconds a call is still news. */
const FRESH = 3;
/** Quiet between two calls. */
const BREATH = 0.5;

interface Waiting { id: CallId; at: number }
let queue: Waiting[] = [];
let busyUntil = 0;
const used = new Map<CallId, number>();

function mySide(): number {
  const t = player.GetAttribute('Team');
  return typeIs(t, 'number') ? t : -1;
}

function playing(): boolean {
  return player.GetAttribute('InLobby') !== true;
}

/** Put something to the announcer, `after` seconds from now. */
export function call(id: CallId | undefined, after = 0): void {
  if (id === undefined || !playing()) return;
  if (queue.some((q) => q.id === id)) return;
  queue.push({ id, at: os.clock() + after });
}

function step(): void {
  const now = os.clock();
  if (queue.size() === 0 || now < busyUntil) return;
  queue = queue.filter((q) => now - q.at < FRESH);
  let best: Waiting | undefined;
  for (const q of queue) if (q.at <= now && (!best || CALLS[q.id].rank > CALLS[best.id].rank)) best = q;
  if (!best) return;
  const id = best.id;
  queue = queue.filter((q) => q.id !== id);
  const said = CALLS[id].lines;
  let n = used.get(id) ?? 0;
  used.set(id, n + 1);
  // The other wording isn't here yet: the first one is asked for soonest, so it usually is.
  if (wanting('host', said[n % said.size()])) n = 0;
  const line = said[n % said.size()];
  busyUntil = now + 2;
  say('host', line, {
    wait: 1.2,
    started: (seconds) => {
      const length = math.clamp(seconds, 0.6, 5);
      busyUntil = os.clock() + length + BREATH;
      duck('rest', 0.7, length);
      duck('music', 0.5, length);
      captionHook.fn?.(`Announcer: ${line}`);
    },
    missed: () => (busyUntil = os.clock()),
  });
}

function heroOf(who: Player | undefined): AnimalId | undefined {
  const a = who?.GetAttribute('Animal');
  return ANIMAL_IDS.find((id) => id === a);
}

function bodyOf(who: Player | undefined): BasePart | undefined {
  return who?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
}

/** Your own hero speaks, in your own ears. */
function mine(moment: HeroMoment, after = 0): void {
  task.delay(after, () => {
    const id = heroOf(player);
    if (id && playing()) heroMoment(id, moment);
  });
}

function scoresOf(state: Instance): number[] {
  return ((state.GetAttribute('scores') as string | undefined) ?? '').split(',').mapFiltered((x) => tonumber(x));
}

/** The match's news, called as it happens. */
function matchNews(): void {
  const state = matchState();
  const on = (name: string, fn: () => void) => state.GetAttributeChangedSignal(name).Connect(fn);
  const mode = (): ModeDef | undefined => {
    const id = state.GetAttribute('mode') as ModeId | undefined;
    return id !== undefined ? MODES[id] : undefined;
  };
  let phase = state.GetAttribute('phase');
  let scores = scoresOf(state);
  let left = 999;
  let twisterAt = -99;
  let lastLeft: string | undefined;
  on('phase', () => {
    const now = state.GetAttribute('phase');
    if (now === phase) return;
    phase = now;
    left = 999;
    scores = scoresOf(state);
    if (now === 'live') {
      queue = [];
      call('go', 0.5);
      mine('start', 3.4);
    } else if (now === 'ended') {
      queue = [];
      const team = state.GetAttribute('winnerTeam');
      const who = state.GetAttribute('winnerPlayer');
      const draw = (!typeIs(team, 'number') || team < 0) && (!typeIs(who, 'number') || who < 0);
      const won = (typeIs(team, 'number') && team >= 0 && team === mySide()) || who === player.UserId;
      // Once the music has had its first phrase.
      call(draw ? 'draw' : won ? 'win' : 'lose', 2.6);
      if (won) mine('win', 6);
    }
  });
  on('scores', () => {
    const now = scoresOf(state);
    const was = scores;
    scores = now;
    if (phase !== 'live') return;
    const def = mode();
    const near = def ? nearCall(was, now, def.scoreLimit, mySide()) : undefined;
    // A captured egg is called by its banner, so who leads now waits its turn after it.
    if (def?.objective === 'bomb') {
      // One round from it, for either side.
      if (now.some((n) => n === def.scoreLimit - 1) && !now.some((n) => n >= def.scoreLimit)) call('badPoint', 2.5);
      return;
    }
    call(near ?? leadCall(was, now, mySide()), 0.2);
  });
  on('timeLeft', () => {
    const t = state.GetAttribute('timeLeft');
    if (!typeIs(t, 'number')) return;
    const was = left;
    left = t;
    if (was - t > 5) return;
    if (mode()?.objective === 'bomb') {
      if (phase === 'live' && state.GetAttribute('badStage') === 'planted' && was > 10 && t <= 10) call('badTen');
      return;
    }
    if (phase === 'countdown' && was > 4 && t <= 4) call('ready');
    if (phase !== 'live' || state.GetAttribute('overtime') === true) return;
    if (was > 60 && t <= 60) call('lastMinute');
    else if (was > 30 && t <= 30) call('halfMinute');
  });
  on('badStage', () => {
    const stage = state.GetAttribute('badStage');
    const site = state.GetAttribute('badSite');
    const how = state.GetAttribute('badHow');
    if (!typeIs(stage, 'string') || mySide() < 0) return;
    call(badEggCall(stage, state.GetAttribute('badAttack') === mySide(), typeIs(site, 'string') ? site : undefined, typeIs(how, 'string') ? how : undefined), stage === 'ready' ? 1 : 0.3);
  });
  // The last of a team standing hears so; nobody else does.
  on('teamAlive', () => {
    if (mode()?.objective !== 'bomb' || (state.GetAttribute('badStage') !== 'live' && state.GetAttribute('badStage') !== 'planted')) return;
    const left = ((state.GetAttribute('teamAlive') as string | undefined) ?? '').split(',')[mySide()];
    const hum = player.Character?.FindFirstChildOfClass('Humanoid');
    if (left === '1' && lastLeft !== '1' && hum && hum.Health > 0) call('badLast', 0.5);
    lastLeft = left;
  });
  on('zoneClosing', () => {
    if (state.GetAttribute('zoneClosing') !== true || phase !== 'live' || os.clock() - twisterAt < 60) return;
    twisterAt = os.clock();
    call('twister');
  });
  let alive = 0;
  on('alive', () => {
    const was = alive;
    alive = (state.GetAttribute('alive') as number | undefined) ?? 0;
    const def = mode();
    if (phase === 'live' && def && def.teams === 0 && def.respawnSeconds < 0 && was > 3 && alive === 3) call('fewLeft');
  });

  let streak = 0;
  let spoke = -99;
  remote('Announce').OnClientEvent.Connect((kind: unknown, ...args: unknown[]) => {
    if (kind === 'banner') {
      const [style, text, team] = args;
      if (typeIs(style, 'string') && typeIs(text, 'string')) call(bannerCall(style, text, typeIs(team, 'number') ? team : -1, mySide()));
      return;
    }
    if (kind !== 'ko') return;
    const [attacker, victim, , first, run] = args;
    if (victim === player.UserId) {
      if (streak >= 3) call('streakEnd', 0.6);
      streak = 0;
    }
    if (first === true) call('first', 0.3);
    if (!typeIs(attacker, 'number') || attacker < 0) return;
    if (attacker === player.UserId) {
      streak = typeIs(run, 'number') ? run : 1;
      const said = streakCall(streak);
      if (said) return call(said, 0.25);
    }
    // Whoever did it has something to say about it, now and then.
    const who = playerById(attacker);
    const id = heroOf(who);
    const body = bodyOf(who);
    if (!id || !body || first === true || os.clock() - spoke < 6 || math.random() > (attacker === player.UserId ? 0.5 : 0.3)) return;
    spoke = os.clock();
    task.delay(0.45, () => heroMoment(id, 'knockout', attacker === player.UserId ? undefined : body));
  });
}

/** Low on health: a word about it, once until you've recovered. */
function ownHealth(): void {
  let told = false;
  RunService.Heartbeat.Connect(() => {
    step();
    const hum = player.Character?.FindFirstChildOfClass('Humanoid');
    const share = hum && hum.Health > 0 ? hum.Health / math.max(hum.MaxHealth, 1) : 1;
    if (share > 0.6) told = false;
    else if (share < 0.3 && !told) {
      told = true;
      if (matchState().GetAttribute('phase') === 'live') mine('low', 0.5);
    }
  });
}

export function startCaller(): void {
  matchNews();
  ownHealth();
  // Fetch the usual lines a few at a time, most needed first: your own hero's efforts, the calls, the rest.
  task.spawn(() => {
    task.wait(4);
    while (true) {
      warm(() => {
        const id = heroOf(player);
        if (id && talks(id))
          for (const m of ['hurt', 'down'] as const) for (const t of HERO_LINES[id][m]) if (wanting(id, t)) return [id, t];
        for (const c of CALL_ORDER) if (wanting('host', CALLS[c].lines[0])) return ['host', CALLS[c].lines[0]];
        if (id && talks(id)) for (const [, said] of pairs(HERO_LINES[id])) for (const t of said) if (wanting(id, t)) return [id, t];
        for (const c of CALL_ORDER) for (const t of CALLS[c].lines) if (wanting('host', t)) return ['host', t];
        for (const who of TALKERS)
          for (const m of ['hurt', 'down', 'knockout'] as const) for (const t of HERO_LINES[who][m]) if (wanting(who, t)) return [who, t];
        return undefined;
      });
      // A new hero may have come along with lines of their own.
      task.wait(10);
    }
  });
}
