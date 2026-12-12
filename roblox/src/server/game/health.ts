import { AnalyticsService, Players, RunService, Stats, Workspace } from '@rbxts/services';
import { matchState } from 'shared/net';

/**
 * Server health on live servers (launch phase 6, items 121 and 122).
 *
 * - Heartbeat: frames a second, averaged over 10 seconds and published on the match state as
 *   `serverHz` (the F3 overlay shows it). Under 45 for 30 seconds in a row, it warns in the
 *   server log and logs a "ServerHeartbeatLow" analytics event (Creator Hub > Analytics > Custom
 *   events), at most once a minute.
 * - Memory: at the start of every round it logs the server's memory and instance count, and
 *   warns if memory has grown more than 400 MB past the second round's (so a leak that builds
 *   up over many rounds on one server shows itself).
 */
const LOW_HZ = 45;
const LOW_FOR = 30;
const GROWTH_MB = 400;

export function startHealth(): void {
  const state = matchState();
  const beats: number[] = [];
  let count = 0;
  let second = 0;
  let lowFor = 0;
  let warnedAt = -math.huge;
  RunService.Heartbeat.Connect((dt) => {
    count++;
    second += dt;
    if (second < 1) return;
    beats.push(count / second);
    if (beats.size() > 10) beats.shift();
    count = 0;
    second = 0;
    let sum = 0;
    for (const b of beats) sum += b;
    const hz = math.floor(sum / beats.size() + 0.5);
    if (state.GetAttribute('serverHz') !== hz) state.SetAttribute('serverHz', hz);
    lowFor = hz < LOW_HZ ? lowFor + 1 : 0;
    if (lowFor >= LOW_FOR && os.clock() - warnedAt > 60) {
      warnedAt = os.clock();
      const ai = (state.GetAttribute('players') as number | undefined) ?? 0;
      warn(`[health] server heartbeat low: ${hz}/s for ${lowFor}s, ${Players.GetPlayers().size()} people, ${ai} animals, mode ${state.GetAttribute('mode')}`);
      const someone = Players.GetPlayers()[0];
      if (someone && !RunService.IsStudio()) pcall(() => AnalyticsService.LogCustomEvent(someone, 'ServerHeartbeatLow', hz));
    }
  });

  let rounds = 0;
  let baseline = -1;
  state.GetAttributeChangedSignal('seed').Connect(() => {
    rounds++;
    const mem = math.floor(Stats.GetTotalMemoryUsageMb());
    const parts = Workspace.GetDescendants().size();
    print(`[health] round ${rounds}: server memory ${mem} MB, ${parts} instances in Workspace, ${Players.GetPlayers().size()} people`);
    // The first round builds caches and pools; measure growth from the second.
    if (rounds === 2) baseline = mem;
    if (baseline > 0 && mem - baseline > GROWTH_MB) warn(`[health] server memory has grown ${mem - baseline} MB since round 2 (${rounds} rounds)`);
  });
}
