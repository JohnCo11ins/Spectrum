import { EMOTES } from 'shared/emotes';
import { play, type CueName } from './sound';

/**
 * What an emote sounds like: the rustle of someone moving, and where it fits a clap, a stamp or a
 * call. Quiet and short-range, so a dance in the lobby never talks over the farm.
 */
interface Beat {
  cue: CueName;
  /** Seconds in, and seconds between each after that (left out: once). */
  at: number;
  every?: number;
  pitch?: number;
}

const OWN: Record<string, Beat[]> = {
  em_moo: [{ cue: 'voiceCow', at: 0.35 }],
  em_laugh: [{ cue: 'emoteCloth', at: 0.1, every: 0.5 }],
  em_disco: [{ cue: 'emoteClap', at: 0.5, every: 1 }],
  em_pound: [{ cue: 'bonkHit', at: 0.6, every: 0.6 }],
  fl_dust: [{ cue: 'emoteCloth', at: 0.2, every: 0.3 }],
};
const RUSTLE: Beat[] = [{ cue: 'emoteCloth', at: 0.15, every: 0.65 }];

/** Which emote each body is doing, so a new one cuts the last one's sounds short. */
const doing = new WeakMap<BasePart, number>();

export function emoteSound(id: string, root: BasePart): void {
  const seconds = EMOTES[id]?.seconds;
  const mine = (doing.get(root) ?? 0) + 1;
  doing.set(root, mine);
  if (seconds === undefined) return;
  for (const b of OWN[id] ?? RUSTLE)
    task.spawn(() => {
      task.wait(b.at);
      for (let t = b.at; t < seconds - 0.2; t += b.every ?? math.huge) {
        // Walking off ends an emote early.
        if (!root.Parent || doing.get(root) !== mine || root.AssemblyLinearVelocity.Magnitude > 6) return;
        play(b.cue, { at: root, pitch: b.pitch });
        if (b.every === undefined) return;
        task.wait(b.every);
      }
    });
}
