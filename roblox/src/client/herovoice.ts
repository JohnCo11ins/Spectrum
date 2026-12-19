import { HERO_LINES, clucked, crier, cry, talks, type HeroMoment, type Note } from 'shared/lines';
import type { AnimalId } from 'shared/animals';
import { play, type CueName } from './sound';
import { say } from './speech';

/**
 * The heroes' own voices (AAA audit 11.7 to 11.9). Violet and Flint speak; Eggbert, Hamhock and Big
 * Moo cluck, oink and moo, each moment with its own tunes and each phrase with its own run of notes.
 */
const NOTE: Record<Exclude<AnimalId, 'Violet' | 'Flint'>, CueName> = { Chicken: 'voiceChicken', Pig: 'voicePig', Cow: 'voiceCow' };

/** The last thing each hero said at each moment, so they don't repeat themselves. */
const lastSaid = new Map<string, number>();
function another(key: string, of: number): number {
  let i = math.random(1, of) - 1;
  if (of > 1 && i === lastSaid.get(key)) i = (i + 1) % of;
  lastSaid.set(key, i);
  return i;
}

function sing(id: keyof typeof NOTE, tune: Note[], at?: BasePart | Vector3, vol = 1): void {
  task.spawn(() => {
    for (const n of tune) {
      if (at !== undefined && !typeIs(at, 'Vector3') && !at.Parent) return;
      play(NOTE[id], { at, pitch: n.pitch, vol });
      task.wait(n.wait);
    }
  });
}

/** A hero speaks up at a moment. `at` is their body; leave it out for your own hero, or one in a menu. */
export function heroMoment(id: AnimalId, moment: HeroMoment, at?: BasePart | Vector3, wait = 0.6): void {
  if (talks(id)) {
    const said = HERO_LINES[id][moment];
    say(id, said[another(`${id} ${moment}`, said.size())], { at, wait });
  } else if (crier(id) && moment !== 'hurt' && moment !== 'down') sing(id, cry(id, moment, another(`${id} ${moment}`, 12)), at);
}

/** A hero says one of the quick chat or ping phrases, in words or in clucks. */
export function heroPhrase(id: AnimalId, phrase: string, at?: BasePart | Vector3): void {
  if (talks(id)) say(id, phrase, { at, wait: 2 });
  else if (crier(id)) sing(id, clucked(id, phrase), at);
}
