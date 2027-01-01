import { startBrawl } from './brawl';
import { startBadEgg } from './badegg';
import { startCityLife } from './citylife';
import { startHaystack } from './haystack';
import { startHeist } from './heist';
import { state } from './kit';
import { startRoyale } from './royale';
import { startRotters } from './rotters';
import { startNightWatch } from './nightwatch';
import { startSpecials } from './specials';
import { startLastStand } from './laststand';
import { slowMo } from './slowmo';
import { startTeams } from './teams';

/**
 * Each mode's own look (plan phase 10): see the files beside this one. All of it is drawn on
 * this client from what the server shares in MatchState and on players.
 */
export function startModeFx(): void {
  startRoyale();
  startHaystack();
  startBrawl();
  startTeams();
  startHeist();
  startRotters();
  startNightWatch();
  startSpecials();
  startLastStand();
  startBadEgg();
  startCityLife();
  // The shared ending (10.18): the winning moment in slow motion; client/cinema.ts has the rest.
  let phase = state.GetAttribute('phase');
  state.GetAttributeChangedSignal('phase').Connect(() => {
    const now = state.GetAttribute('phase');
    if (now === 'ended' && phase === 'live') slowMo(0.9, 0.25);
    phase = now;
  });
}
