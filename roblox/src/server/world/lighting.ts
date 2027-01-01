import { Workspace } from '@rbxts/services';
import type { FarmPlan, Weather } from 'shared/mapgen';
import { WEATHER_NEXT } from 'shared/looks';
import { Rng } from 'shared/rng';

/**
 * The round's sky clock and weather (plan 7.13, 7.14). The server only decides; every client
 * lights its own view from these MatchState attributes (client/sky.ts), so time can flow and
 * weather can roll in smoothly without replicating Lighting every frame:
 * - clock, clockAt, clockRate: the hour at server time clockAt, and hours per second after it,
 * - weather, weatherFrom, weatherAt: the weather now, what it was, and when it started turning.
 * Technology is Future (set in the project file, since scripts can't change it).
 */
export class SkyClock {
  private weather: Weather = 'clear';
  private changeIn = -1;
  private stormDone = false;
  private rng = new Rng(1);

  constructor(private readonly state: Instance) {}

  start(plan: FarmPlan, modeId: string, timeLimit: number, hour?: number): void {
    this.rng = new Rng(plan.seed + 7919);
    let clock = plan.clock;
    // Long battle royales sometimes start at golden hour and fight on into the night.
    const royale = modeId === 'battle_royale' || modeId === 'royale_teams';
    if (royale && this.rng.range(0, 1) < 0.35) clock = this.rng.range(17, 17.6);
    if (hour !== undefined) clock = hour;
    const dusky = clock > 16.8 && clock < 18.4;
    // Time drifts about an hour over a round, or three when dusk is turning to night.
    // In the city the look is picked before the match and holds to its end.
    const rate = plan.city ? 0 : (royale && dusky ? 3 : 1) / math.max(timeLimit, 60);
    this.weather = plan.weather;
    this.stormDone = false;
    // Some rounds' weather turns partway through.
    this.changeIn = !plan.city && !royale && this.rng.range(0, 1) < 0.3 ? timeLimit * this.rng.range(0.35, 0.7) : -1;
    const now = Workspace.GetServerTimeNow();
    this.state.SetAttribute('clock', clock);
    this.state.SetAttribute('clockAt', now);
    this.state.SetAttribute('clockRate', rate);
    this.state.SetAttribute('weather', this.weather);
    this.state.SetAttribute('weatherFrom', this.weather);
    this.state.SetAttribute('weatherAt', now - 1000);
  }

  /** `finalCircles` is true once the twister is down to its last circles. */
  step(dt: number, finalCircles: boolean): void {
    if (finalCircles && !this.stormDone) {
      this.stormDone = true;
      // A storm rolls in for the finale (most of the time).
      if (this.weather !== 'storm' && this.rng.range(0, 1) < 0.7) this.turn('storm');
    }
    if (this.changeIn < 0) return;
    this.changeIn -= dt;
    if (this.changeIn <= 0) {
      this.changeIn = -1;
      this.turn(this.rng.pick(WEATHER_NEXT[this.weather]));
    }
  }

  private turn(to: Weather): void {
    this.state.SetAttribute('weatherFrom', this.weather);
    this.state.SetAttribute('weatherAt', Workspace.GetServerTimeNow());
    this.weather = to;
    this.state.SetAttribute('weather', to);
  }
}
