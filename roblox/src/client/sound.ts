import { Debris, RunService, SoundService, TweenService, Workspace } from '@rbxts/services';
import { JETS, MIX, STEPS, dulled, givesWay, type Side, type SoundMix } from 'shared/mix';
import { LOBBY_SONG } from 'first/song';

/**
 * The game's sound: one catalogue of cues and the player that sounds them.
 *
 * Every sound is a studio recording from Roblox's licensed sound-effects library (Pro Sound
 * Effects) or Roblox's own interface set, so nothing needs uploading and every one plays in any
 * game. A cue lists a few takes; each play picks one it didn't just use, nudges the pitch a little
 * and, for long recordings, starts at a random point and stops after a slice, so the hundredth
 * footstep or shot doesn't sound like a copy of the first.
 *
 * Sounds go through groups that the settings menu turns up and down: effects (weapons, hits,
 * movement, the world's events), interface (menus, the HUD, round news), ambience (the farm, weather
 * and wildlife), music, warning music and the heroes' voices, all inside one master group (AAA audit
 * 11.15). Inside the effects are three more: danger, your own weapon, and the rest, which dips for a
 * moment when danger sounds (11.5). Sounds behind a wall are muffled (11.4) and rooms echo (11.20).
 * A soft compressor on the effects keeps big explosions from swamping everything else. World sounds are placed in 3D, fade with distance and lose their top
 * end far away, the way a far bang sounds dull; ones too far to hear aren't played at all.
 */

/** 'alert' is the match-start sting, last-minute and sudden-death music, kept apart from the lobby tune (UX audit C20). */
export type Bus = 'sfx' | 'ui' | 'amb' | 'music' | 'alert' | 'voice';

export interface Cue {
  /** Takes: audio asset ids. */
  ids: number[];
  /** Volume before the group's. */
  vol: number;
  /** Pitch range (playback speed). */
  pitch?: [number, number];
  bus?: Bus;
  /** Studs at which a placed sound has faded out (default 180). */
  range?: number;
  /** Long recordings: start somewhere in [from, to] seconds and play `len` seconds. */
  slice?: [number, number, number];
  /** At most this many playing at once (default 4); the oldest gives way. */
  voices?: number;
  /** Seconds before it can sound again (default 0.03). */
  gap?: number;
  /** Other cues sounded with it. */
  with?: string[];
  /** Seconds a slice takes to fade at its end (default 0.15). */
  tail?: number;
  /** Looped: the steady part of the recording to go round, in seconds, leaving out its start and end. */
  loop?: [number, number];
  /** Seconds it waits when sounded with another cue: a pump after the blast. */
  after?: number;
  /** What's added when it's heard from a long way off: the low roll that outlasts a bang. */
  far?: string;
}

const C = <T extends Record<string, Cue>>(t: T) => t;

/** The catalogue. Where each cue is sounded: client/sfx.ts lists the events. */
export const CUES = C({
  // ------------------------------------------------------------------ weapons: firing
  fireEgg: { ids: [9114659666], vol: 0.9, pitch: [0.95, 1.08], range: 260, with: ['fireEggJuice', 'fireLow'] },
  fireEggJuice: { ids: [9120629110, 9120629100, 9120629317], vol: 0.6, pitch: [0.9, 1.1], range: 160 },
  fireLow: { ids: [9116973593, 9116973350], vol: 0.4, pitch: [0.7, 0.78], range: 200, voices: 6 },
  fireCorn: { ids: [9113051158, 9113050965, 9113050770, 9113051164], vol: 0.5, pitch: [1.15, 1.35], range: 220, voices: 6, with: ['cornPop'] },
  cornPop: { ids: [9117845294], vol: 0.4, pitch: [1, 1.25], range: 110, slice: [2.2, 3, 0.3], tail: 0.08, voices: 5 },
  fireThresher: { ids: [9116922863], vol: 0.7, pitch: [0.97, 1.03], range: 260, slice: [0.1, 3, 0.22], tail: 0.1, voices: 6, gap: 0.05 },
  burstThresher: { ids: [9116922863], vol: 0.75, pitch: [0.97, 1.03], range: 300, loop: [0.1, 3.3], voices: 5 },
  tailThresher: { ids: [9116922863], vol: 0.75, range: 300, slice: [3.45, 3.45, 1.5], tail: 0.5, voices: 4 },
  spinThresher: { ids: [9117882503], vol: 0.5, range: 120 },
  fireRail: { ids: [9116236630, 9116235979, 9116233551], vol: 0.8, pitch: [0.95, 1.05], range: 320, with: ['railCrack'], far: 'farRoll' },
  railCrack: { ids: [9118174272, 9118173988, 9118174539, 9118173992], vol: 0.6, pitch: [1.02, 1.1], range: 360 },
  // The three pistols that took over the old launchers' sounds, pitched up and pulled in so they
  // sound like pistols, not launchers (combat audit 7.03).
  fireTurnip: { ids: [9120006280, 9120007971, 9120009750], vol: 0.6, pitch: [1.2, 1.32], range: 200, with: ['turnipFlare'] },
  turnipFlare: { ids: [9118592471, 9118592473, 9118591402, 9118593858], vol: 0.6, pitch: [0.98, 1.1], range: 240, voices: 3 },
  lockOn: { ids: [9125388626], vol: 0.5, pitch: [1, 1], bus: 'ui' },
  // A Turnip Seeker chasing you: something buzzing past, rather than a beep.
  seekerWarn: { ids: [9125692112], vol: 0.5, pitch: [0.95, 1.05], bus: 'ui', gap: 0.6 },
  fireLob: { ids: [9116973611, 9116973607, 9116973348], vol: 0.7, pitch: [1.25, 1.4], range: 200 },
  bounceLob: { ids: [9118729926, 9118730532, 9118730507], vol: 0.6, pitch: [0.55, 0.7], range: 120 },
  fireThump: { ids: [9125698534], vol: 0.85, pitch: [1.1, 1.2], range: 260, with: ['fireLow'] },
  farRoll: { ids: [9113551598, 9113551596], vol: 0.7, pitch: [0.9, 1.1], range: 700, voices: 3, gap: 0.12 },
  fireChili: { ids: [9126218650, 9126220986, 9126220069, 9126221347], vol: 0.65, pitch: [1.05, 1.2], range: 240, with: ['fireChiliSizzle'] },
  fireChiliSizzle: { ids: [9119165650, 9119166424], vol: 0.45, pitch: [1, 1.15], range: 140 },
  firePip: { ids: [9119135796, 9119135785, 9119134978], vol: 0.7, pitch: [1.05, 1.2], range: 220 },
  fireZap: { ids: [9114277757, 9114277402, 9114277338], vol: 0.75, pitch: [0.95, 1.1], range: 200, with: ['fireZapBuzz'] },
  fireZapBuzz: { ids: [9112881890, 9112882161], vol: 0.45, pitch: [1.1, 1.3], range: 100, slice: [0, 34, 0.5] },
  firePatch: { ids: [9120562421, 9120563732], vol: 0.45, pitch: [0.95, 1.1], range: 120, gap: 0.12 },
  fireHay: { ids: [9112910013, 9112909615], vol: 0.95, pitch: [0.95, 1.05], range: 300, with: ['pumpHay'] },
  pumpHay: { ids: [9112913564, 9112913483], vol: 0.35, pitch: [0.98, 1.06], range: 60, after: 0.28 },
  dryFire: { ids: [9117048600, 9117048602], vol: 0.5, pitch: [1.1, 1.2], bus: 'ui', gap: 0.25 },
  swap: { ids: [9114702107], vol: 0.45, pitch: [1, 1.15], bus: 'ui', gap: 0.08 },
  // Reloading in three steps, pitched for each weapon by client/reloadsounds.ts (AAA audit 6.10).
  reloadOut: { ids: [9113104176], vol: 0.5, bus: 'ui' },
  reloadIn: { ids: [9114702107], vol: 0.55, bus: 'ui' },
  reloadReady: { ids: [9117396156], vol: 0.5, bus: 'ui' },
  reloadOutHeavy: { ids: [9116357383], vol: 0.5, bus: 'ui' },
  reloadInHeavy: { ids: [9116973840], vol: 0.55, bus: 'ui' },
  reloadReadyHeavy: { ids: [9116357355, 9116357621], vol: 0.5, bus: 'ui' },
  reloadOutLight: { ids: [9117396164], vol: 0.45, bus: 'ui' },
  reloadInLight: { ids: [9117396464], vol: 0.5, bus: 'ui' },
  /** What goes in: shells, kernels, water, hay, bees. */
  loadShell: { ids: [9113959343, 9113959332, 9113959071], vol: 0.35, bus: 'ui' },
  loadGrain: { ids: [9118598279, 9118598469, 9118598729], vol: 0.35, bus: 'ui' },
  loadSoft: { ids: [9118686853, 9118688024, 9118686201], vol: 0.5, bus: 'ui' },
  loadHeavy: { ids: [9116973855, 9116974047], vol: 0.4, bus: 'ui', slice: [0.8, 0.8, 0.4] },
  loadWater: { ids: [9125703162, 9125702803], vol: 0.4, bus: 'ui' },
  loadBuzz: { ids: [9112881890], vol: 0.35, bus: 'ui', slice: [0, 34, 0.5] },
  scopeIn: { ids: [9114004212], vol: 0.3, pitch: [1.3, 1.35], bus: 'ui', gap: 0.15 },
  // The last quarter of a magazine: a small click over each shot, rising to the last (6.11).
  lastRound: { ids: [9117048600, 9117048602], vol: 0.3, bus: 'ui', gap: 0.05 },
  // Pings (AAA audit 7.16): two low knocks for danger, one clear note for a place, a light chime
  // for something to take, and a soft double for "on my way". Placed the way they lie.
  pingDanger: { ids: [9125673461], vol: 0.6, pitch: [0.75, 0.75], range: 100 },
  pingGo: { ids: [9116729819], vol: 0.5, pitch: [1, 1], range: 100 },
  pingItem: { ids: [9116731065], vol: 0.45, pitch: [1.35, 1.35], range: 100 },
  pingAnswer: { ids: [9116730531], vol: 0.45, pitch: [1.2, 1.2], bus: 'ui' },
  // A turnip closing in: the beeps come faster as it nears (6.18).
  chaseBeep: { ids: [9125388951], vol: 0.45, bus: 'ui', gap: 0.05 },

  // ------------------------------------------------------------------ weapons: in flight and landing
  flight: { ids: [9120610374], vol: 0.22, range: 70, voices: 8, loop: [1, 34] },
  flightRocket: { ids: [9119414091], vol: 0.55, range: 130, voices: 4, loop: [1, 34] },
  flightLob: { ids: [9117034156], vol: 0.35, range: 90, voices: 6, loop: [0.72, 1.18] },
  splatEgg: { ids: [9120572784, 9120572970, 9120572959], vol: 0.85, pitch: [0.9, 1.1], range: 260, voices: 6, with: ['crackEgg', 'boomSmall'] },
  crackEgg: { ids: [9113959343, 9113959332, 9113959071], vol: 0.6, pitch: [0.95, 1.1], range: 120, voices: 6 },
  boomSmall: { ids: [9119236749, 9119236757], vol: 0.6, pitch: [0.9, 1.1], range: 320, voices: 6 },
  boomTurnip: { ids: [9119236749, 9119236757], vol: 0.85, pitch: [0.85, 0.95], range: 360, with: ['dirtBurst'], far: 'farRoll' },
  dirtBurst: { ids: [9114086744], vol: 0.6, pitch: [0.95, 1.1], range: 220 },
  boomPumpkin: { ids: [9114363540, 9114363528], vol: 0.85, pitch: [0.95, 1.05], range: 380, with: ['splatEgg'], far: 'farRoll' },
  boomBig: { ids: [9117876706, 9117876774, 9117876319], vol: 1, pitch: [0.92, 1.02], range: 600, with: ['dirtBurst'], far: 'farRoll' },
  impact: { ids: [9118598279, 9118598469, 9118598729, 9118598470], vol: 0.45, pitch: [0.95, 1.2], range: 90, voices: 8, gap: 0.02 },
  // What a pellet or seed strikes (combat audit 7.06): boards, stone and metal, hay, glass.
  impactWood: { ids: [111942687360576, 102803323018443, 131145139892175, 125474652345570], vol: 0.5, pitch: [1.3, 1.5], range: 90, voices: 6, gap: 0.02 },
  impactStone: { ids: [101633979153080, 70979861237659, 76443996414014, 94915381798840], vol: 0.5, pitch: [1.4, 1.6], range: 90, voices: 6, gap: 0.02 },
  impactMetal: { ids: [9113570289, 9113573524], vol: 0.3, pitch: [1.7, 1.95], range: 100, voices: 6, gap: 0.02 },
  impactHay: { ids: [9113470014, 9113470020], vol: 0.35, pitch: [1.3, 1.5], range: 80, voices: 6, gap: 0.02 },
  impactGlass: { ids: [9114619221, 9114619050], vol: 0.3, pitch: [1.4, 1.6], range: 100, voices: 4, gap: 0.05, slice: [0, 0.2, 0.3] },
  impactWater: { ids: [9125703162, 9125702803, 9125702439], vol: 0.45, pitch: [1.1, 1.3], range: 90, voices: 6 },

  // ------------------------------------------------------------------ combat
  hitConfirm: { ids: [15675059323], vol: 0.55, pitch: [1, 1.08], bus: 'ui', gap: 0.05 },
  // The three kinds of hit (AAA audit 2.3): a tick, a thud and a crackle. Head hits ring a small bell
  // over the top; a shielded animal gives a dull bonk; an assist is a softer knockout sting.
  hitHeavy: { ids: [15675059323], vol: 0.45, pitch: [0.7, 0.74], bus: 'ui', gap: 0.05, with: ['hitThud'] },
  hitThud: { ids: [9113568487, 9113568548], vol: 0.45, pitch: [1.05, 1.2], bus: 'ui', gap: 0.05 },
  hitEnergy: { ids: [15675059323], vol: 0.4, pitch: [1.3, 1.36], bus: 'ui', gap: 0.05, with: ['hitCrackle'] },
  hitCrackle: { ids: [9116279560, 9116279339, 9116275293], vol: 0.3, pitch: [1.2, 1.4], bus: 'ui', slice: [0, 0, 0.35], gap: 0.08 },
  // The best sound in the game: louder, with the hit tick layered under it (combat audit 7.08).
  hitHead: { ids: [9119834423, 9119834424], vol: 0.95, pitch: [1, 1.04], bus: 'ui', gap: 0.08, with: ['hitConfirm'] },
  hitShield: { ids: [9119072660, 9119072674], vol: 0.45, pitch: [0.95, 1.05], bus: 'ui', gap: 0.12 },
  assist: { ids: [9117838330, 9117838603], vol: 0.35, pitch: [0.85, 0.9], bus: 'ui', gap: 0.2 },
  bonkSwing: { ids: [9120972321, 9120972444, 9120972323], vol: 0.45, pitch: [0.95, 1.1], bus: 'ui', gap: 0.2 },
  bonkHit: { ids: [9113570289, 9113573524, 9113568686, 9113570007], vol: 0.85, pitch: [0.95, 1.08], range: 120 },
  // Flung by a blast: a rising whistle under the cry.
  koLaunch: { ids: [9120690417, 9120693293], vol: 0.3, pitch: [1.25, 1.45], range: 160, slice: [0, 0, 1.2] },
  koConfirm: { ids: [9117838379, 9117838750, 9117839042], vol: 0.7, pitch: [0.97, 1.03], bus: 'ui', with: ['koDing'] },
  koDing: { ids: [9126073026], vol: 0.5, pitch: [1, 1], bus: 'ui' },
  // A shot going past your ear (AAA audit 11.19).
  whiz: { ids: [9118168585, 9118168273, 9118168320, 9118168291, 9113634444, 9113634361], vol: 0.75, pitch: [0.95, 1.1], range: 60, voices: 3, gap: 0.22 },
  // Your own heart, nearly out of health (11.11): a low, soft pair of thuds.
  heart: { ids: [9119882039, 9119880580], vol: 0.6, pitch: [0.85, 0.85], bus: 'ui', gap: 0.1 },
  // Under an enemy's ability: a low knock you learn to look up for (11.10).
  foeAbility: { ids: [9120032667, 9120032905], vol: 0.75, pitch: [0.95, 1.02], range: 230, voices: 3, gap: 0.1, slice: [0, 0, 1.6], tail: 0.6 },
  // The animals' voices, one short note at a time (client/herovoice.ts strings them together).
  voiceChicken: { ids: [9112824481, 9112824496], vol: 0.5, range: 110, bus: 'voice', slice: [1, 30, 0.3], voices: 6, gap: 0.04 },
  voicePig: { ids: [9117351896, 9117357588, 9117344600], vol: 0.65, range: 110, bus: 'voice', slice: [0, 0, 0.5], tail: 0.1, voices: 5, gap: 0.04 },
  voiceCow: { ids: [9113630137, 9113629819], vol: 0.7, range: 120, bus: 'voice', slice: [0, 0, 1.3], tail: 0.3, voices: 4, gap: 0.04 },
  hurt: { ids: [9113487341, 9113487470], vol: 0.6, pitch: [0.95, 1.1], bus: 'ui', gap: 0.12 },
  heal: { ids: [9116395089, 9116395179], vol: 0.6, pitch: [0.97, 1.06], bus: 'ui', gap: 1.1 },
  healStart: { ids: [9116394756], vol: 0.5, pitch: [1, 1], bus: 'ui', gap: 2 },
  hurtChicken: { ids: [9112824481, 9112824496], vol: 0.6, pitch: [1.25, 1.4], range: 120, slice: [1, 30, 0.45], gap: 0.5 },
  hurtPig: { ids: [9117351896, 9117357588, 9117344600], vol: 0.6, pitch: [1, 1.15], range: 120, gap: 0.5 },
  hurtCow: { ids: [9113630137, 9113629819], vol: 0.6, pitch: [1, 1.1], range: 120, gap: 0.5 },
  // Knocked out (John, Dec 2026): a rooster's crow, a pig's squeal and a big moo, never a person's "oof".
  koChicken: { ids: [118653062220935], vol: 0.65, pitch: [1, 1.08], range: 240, with: ['poof'] },
  koPig: { ids: [9117369876, 9117370072, 9117370040], vol: 1, pitch: [1, 1.08], range: 240, with: ['poof'] },
  koCow: { ids: [9113628951, 9113626094, 9113626093], vol: 1.1, pitch: [0.95, 1.02], range: 280, slice: [0, 0, 2.6], with: ['bell'] },
  // Violet: a soft thud under her own words (client/herovoice.ts), never an animal's cry.
  hurtViolet: { ids: [9113487341, 9113487470], vol: 0.6, pitch: [1.05, 1.2], range: 120, gap: 0.5 },
  koViolet: { ids: [9113573524, 9113568687], vol: 0.9, pitch: [1, 1.1], range: 240, with: ['poof'] },
  // Flint: the same, lower.
  hurtFlint: { ids: [9113487341, 9113487470], vol: 0.55, pitch: [0.8, 0.9], range: 120, gap: 0.5 },
  koFlint: { ids: [9113573524, 9113568687], vol: 0.9, pitch: [0.8, 0.88], range: 240, with: ['poof'] },
  // Picked in the lobby: a short, calm take, never the hurt one. Violet and Flint gear up, and then speak.
  pickChicken: { ids: [9112824481, 9112824496], vol: 0.5, pitch: [1, 1.08], bus: 'ui', slice: [1, 30, 0.9], gap: 0.2 },
  pickPig: { ids: [9117351896, 9117357588, 9117344600], vol: 0.45, pitch: [0.8, 0.86], bus: 'ui', gap: 0.2 },
  pickCow: { ids: [9113630137, 9113629819], vol: 0.5, pitch: [0.84, 0.9], bus: 'ui', gap: 0.2 },
  pickViolet: { ids: [9117396156], vol: 0.55, pitch: [1.12, 1.18], bus: 'ui', gap: 0.2 },
  pickFlint: { ids: [9117396156], vol: 0.55, pitch: [0.84, 0.9], bus: 'ui', gap: 0.2 },
  // Celeste's, all borrowed from sounds already here and pitched up, until she has her own.
  pickCeleste: { ids: [9116422213], vol: 0.5, pitch: [1.2, 1.25], bus: 'ui', gap: 0.2 },
  hurtCeleste: { ids: [9113487341, 9113487470], vol: 0.55, pitch: [1.1, 1.22], range: 120, gap: 0.5 },
  koCeleste: { ids: [9113573524, 9113568687], vol: 0.85, pitch: [1.1, 1.2], range: 240, with: ['poof'] },
  fireStar: { ids: [9116279560, 9116279339, 9116275293], vol: 0.5, pitch: [1.5, 1.7], range: 180, voices: 6, slice: [0, 0, 0.35] },
  castLight: { ids: [9116395089, 9116395179], vol: 0.8, pitch: [0.8, 0.86], range: 170, with: ['starChime'] },
  starChime: { ids: [9126072431], vol: 0.45, pitch: [1.1, 1.16], range: 150 },
  sanctuary: { ids: [9116394756], vol: 0.9, pitch: [0.7, 0.74], range: 180, with: ['starChime'] },
  sanctuaryEnd: { ids: [9125647873], vol: 0.35, pitch: [1.4, 1.5], range: 100 },
  bell: { ids: [9125934750], vol: 0.6, pitch: [1, 1.05], range: 200 },
  poof: { ids: [9117841338, 9117841516], vol: 0.6, pitch: [0.9, 1.1], range: 160 },
  knockback: { ids: [9120629728], vol: 0.5, pitch: [0.85, 0.95], bus: 'ui', gap: 0.2 },

  // ------------------------------------------------------------------ movement
  stepSoft: { ids: [9118686853, 9118688024, 9118686201, 9118687051, 9118687058], vol: 0.22, pitch: [1.3, 1.6], range: 45, voices: 6, gap: 0.05 },
  stepHoof: { ids: [9113125100], vol: 0.3, pitch: [0.95, 1.15], range: 55, voices: 6, gap: 0.05, slice: [0, 1.6, 0.22] },
  // Kenney's footsteps (CC0, uploaded Dec 20 2026): a boot or hoof on grass and earth, boards and stone.
  stepGrass: { ids: [119730810852311, 111372507214150, 121813596376904, 123042932911772, 85983585446155], vol: 0.3, pitch: [0.9, 1.1], range: 50, voices: 6, gap: 0.05 },
  stepWood: { ids: [111942687360576, 102803323018443, 131145139892175, 125474652345570, 77578258093341], vol: 0.22, pitch: [0.9, 1.1], range: 55, voices: 6, gap: 0.05 },
  stepStone: { ids: [101633979153080, 70979861237659, 76443996414014, 94915381798840, 76099149162657], vol: 0.22, pitch: [0.9, 1.1], range: 55, voices: 6, gap: 0.05 },
  // New Yolk City's floors: a dull road, bright marble and tiles, ringing iron.
  stepRoad: { ids: [101633979153080, 70979861237659, 76443996414014, 94915381798840, 76099149162657], vol: 0.2, pitch: [0.8, 0.92], range: 55, voices: 6, gap: 0.05 },
  stepMarble: { ids: [101633979153080, 70979861237659, 76443996414014, 94915381798840, 76099149162657], vol: 0.24, pitch: [1.12, 1.24], range: 55, voices: 6, gap: 0.05 },
  stepIron: { ids: [101633979153080, 70979861237659, 76443996414014, 94915381798840, 76099149162657], vol: 0.26, pitch: [1.3, 1.45], range: 55, voices: 6, gap: 0.05 },
  stepSnow: { ids: [105804367537524, 119406879343985, 87242497807446, 103221818884783], vol: 0.26, pitch: [0.95, 1.1], range: 45, voices: 6, gap: 0.05 },
  stepWater: { ids: [9125703162, 9125702803, 9125702439, 9125703168], vol: 0.25, pitch: [1.2, 1.4], range: 50, voices: 6, gap: 0.05 },
  land: { ids: [9113480915, 9113470020], vol: 0.55, pitch: [0.95, 1.1], range: 90, gap: 0.15 },
  landWater: { ids: [9120585252], vol: 0.6, pitch: [1, 1.15], range: 120, slice: [0, 0, 1.8] },
  slideDirt: { ids: [9125380617, 9125380604], vol: 0.5, range: 80 },
  slideRock: { ids: [9125883965], vol: 0.45, range: 80 },
  slideWater: { ids: [9120610116], vol: 0.45, range: 80 },
  speedWind: { ids: [9125742262], vol: 0.5, bus: 'sfx' },
  // Finer movement (AAA audit phase 3): leaping out of a slide, a landing timed into one, a pull-up.
  slideLeap: { ids: [9120972724, 9120972689, 9120972668], vol: 0.5, pitch: [0.95, 1.1], range: 90, gap: 0.2 },
  slideLanding: { ids: [9119058150], vol: 0.4, pitch: [1.1, 1.2], range: 90, gap: 0.2, with: ['slideChime'] },
  slideChime: { ids: [9126072223], vol: 0.22, pitch: [1.2, 1.24], bus: 'ui', gap: 0.2 },
  climb: { ids: [9113470014, 9113470020], vol: 0.4, pitch: [1, 1.15], range: 70, gap: 0.2 },
  jetFull: { ids: [9114702107], vol: 0.22, pitch: [1.5, 1.5], bus: 'ui', gap: 0.5 },
  jetReady: { ids: [9117396156], vol: 0.5, pitch: [1.3, 1.3], bus: 'ui', gap: 0.5, with: ['slideChime'] },
  // The farm run: each hoop, and the finish.
  hoop: { ids: [9126073064], vol: 0.45, pitch: [1, 1], bus: 'ui', gap: 0.1 },
  jetIgnite: { ids: [9118593261, 9118593266], vol: 0.55, pitch: [1.05, 1.2], range: 140, gap: 0.2, slice: [0, 0, 0.9], tail: 0.5 },
  jetRoar: { ids: [9125772510], vol: 0.6, range: 160, loop: [11.5, 20.5] },
  jetFire: { ids: [9120192302], vol: 0.35, range: 110, loop: [1, 9] },
  jetHot: { ids: [9125579324], vol: 0.6, pitch: [1.05, 1.1], bus: 'ui', gap: 0.5, with: ['dryFire'] },
  spawn: { ids: [9116394545, 9116394876], vol: 0.55, pitch: [0.95, 1.05], range: 120 },

  // ------------------------------------------------------------------ pickups and props
  pickSack: { ids: [15675055424], vol: 0.6, range: 90, with: ['pickRustle'] },
  pickRustle: { ids: [9113470014], vol: 0.45, pitch: [1.1, 1.25], range: 70 },
  pickWeapon: { ids: [9113102913], vol: 0.6, range: 90, with: ['pickGrab'] },
  pickGrab: { ids: [9114702107], vol: 0.55, range: 70 },
  dropLand: { ids: [9113470802], vol: 0.8, range: 260, slice: [0, 0, 1.6] },
  chuteOpen: { ids: [9117235033], vol: 0.6, range: 260 },
  breakWood: { ids: [9120801590, 9125993215, 9126242477], vol: 0.8, pitch: [0.95, 1.1], range: 240 },
  breakGlass: { ids: [9114591515, 9114590297], vol: 0.75, pitch: [0.95, 1.1], range: 240 },
  crackGlass: { ids: [9114619221, 9114619050], vol: 0.55, pitch: [1.1, 1.3], range: 160, slice: [0, 0.4, 0.5] },
  smashPumpkin: { ids: [9120572784, 9120572970, 9120572959], vol: 0.8, pitch: [0.7, 0.85], range: 220 },
  hayHit: { ids: [9113470014, 9113470020], vol: 0.5, pitch: [1.1, 1.3], range: 120, gap: 0.08 },
  creak: { ids: [9120839010, 9120839174], vol: 0.4, pitch: [0.9, 1.1], range: 70, gap: 0.6 },

  // ------------------------------------------------------------------ objectives and round flow
  eggTaken: { ids: [15675085146], vol: 0.6, bus: 'ui' },
  capture: { ids: [1841324084], vol: 0.75, pitch: [1, 1], bus: 'ui', with: ['cheer'] },
  cheer: { ids: [9112766176], vol: 0.35, bus: 'ui', slice: [2, 20, 3.5] },
  hillMoves: { ids: [9114821239], vol: 0.55, pitch: [1, 1], bus: 'ui', with: ['sweep'] },
  sweep: { ids: [15675046931], vol: 0.5, bus: 'ui' },
  finalCircle: { ids: [9125544480, 9125544471], vol: 0.8, pitch: [1, 1], bus: 'ui' },
  golden: { ids: [9126073318, 9126073001], vol: 0.55, bus: 'ui' },
  banner: { ids: [15675043410], vol: 0.45, bus: 'ui', gap: 0.5 },
  streak: { ids: [9116384485, 9116385087], vol: 0.55, pitch: [1, 1], bus: 'ui' },
  streakBig: { ids: [9113966184], vol: 0.5, pitch: [1, 1], bus: 'ui', slice: [0, 0, 2.4], tail: 1 },
  fireworkRise: { ids: [9120690417, 9120693293], vol: 0.45, pitch: [0.9, 1.1], range: 1500, voices: 6 },
  fireworkPop: { ids: [9117982449, 9117982785, 9117982781], vol: 0.8, pitch: [0.95, 1.1], range: 1500, voices: 6 },
  confettiBoom: { ids: [9117982450], vol: 0.9, bus: 'ui', with: ['cheer'] },
  countTick: { ids: [9119981671, 9119981673], vol: 0.6, pitch: [1, 1], bus: 'ui' },
  tally: { ids: [9119834424], vol: 0.35, pitch: [1, 1], bus: 'ui', gap: 0.03 },
  go: { ids: [9118113825], vol: 0.6, bus: 'ui', with: ['sweep'] },
  clockTick: { ids: [15675032796], vol: 0.4, pitch: [1.25, 1.25], bus: 'ui' },
  // Music (launch phase 7, item 138): a short country flourish as a match starts. Roblox's
  // licensed music library (APMOfficial on the Creator Store), like the tracks in client/music.ts.
  matchSting: { ids: [9045132691], vol: 0.6, bus: 'alert' },
  // The magazine running low (UX audit M7).
  lowAmmo: { ids: [9126041608], vol: 0.35, pitch: [1, 1], bus: 'ui', gap: 0.6 },
  // The jetpack nearly empty while thrusting (item 142): a quick high beep.
  fuelLow: { ids: [9125673878], vol: 0.35, pitch: [1.2, 1.2], bus: 'ui', gap: 0.45 },
  // The last eight beats of the lobby song, cheers and all; for a loss a short sting of its own.
  win: { ids: [LOBBY_SONG], vol: 0.85, pitch: [1, 1], bus: 'ui', slice: [100.14, 100.14, 5.2], tail: 0.1, with: ['cheer'] },
  lose: { ids: [9040342373], vol: 0.6, pitch: [1, 1], bus: 'ui', slice: [0, 0, 6.5], tail: 1.2 },
  // Nobody won: one plain toll of the farm bell.
  draw: { ids: [9125934750], vol: 0.6, pitch: [0.9, 0.9], bus: 'ui' },
  planeHum: { ids: [9116930239], vol: 0.6, range: 900 },
  twister: { ids: [9118748093], vol: 0.75, range: 700, loop: [1, 34] },
  twisterHowl: { ids: [9120697823], vol: 0.5, range: 600, loop: [0.5, 5.5] },

  // ------------------------------------------------------------------ interface
  hover: { ids: [10066931761, 10066936758, 10066942189], vol: 0.25, bus: 'ui', gap: 0.05 },
  click: { ids: [10066968815], vol: 0.45, pitch: [1, 1], bus: 'ui', gap: 0.05 },
  // Going back is a swipe; a button that can't be pressed gives a soft "no" (11.18).
  back: { ids: [10128766965], vol: 0.45, pitch: [1, 1], bus: 'ui', gap: 0.05 },
  cant: { ids: [15675075163], vol: 0.4, pitch: [0.9, 0.9], bus: 'ui', gap: 0.12 },
  noteGood: { ids: [17208361335], vol: 0.35, pitch: [1, 1], bus: 'ui', gap: 0.3 },
  noteBad: { ids: [17208372272], vol: 0.35, pitch: [1, 1], bus: 'ui', gap: 0.3 },
  equip: { ids: [10066947742], vol: 0.5, bus: 'ui' },
  levelUp: { ids: [9116422213], vol: 0.7, bus: 'ui', with: ['golden'] },
  challenge: { ids: [9125492333, 9125492341], vol: 0.6, bus: 'ui', slice: [0, 0, 2.5] },
  xp: { ids: [15675055424], vol: 0.4, bus: 'ui', gap: 0.08 },
  sackOpen: { ids: [9117203325, 9117203567], vol: 0.65, pitch: [1, 1.08], bus: 'ui' },
  sackShake: { ids: [9117203321], vol: 0.4, pitch: [1.1, 1.3], bus: 'ui', slice: [0.3, 0.8, 0.3], tail: 0.1 },
  sackRise: { ids: [9125644310], vol: 0.45, pitch: [1, 1], bus: 'ui' },
  reveal: { ids: [9116384485], vol: 0.7, bus: 'ui' },

  // ------------------------------------------------------------------ the world
  thunder: { ids: [9120016037, 9120018172, 9120021540], vol: 0.9, bus: 'amb', pitch: [0.9, 1.05] },
  wings: { ids: [9113444620, 9125386815, 9125386730], vol: 0.55, pitch: [0.95, 1.15], range: 140, voices: 3, gap: 0.3 },
  sheep: { ids: [9119065374, 9119066777, 9119066036, 9119066291], vol: 0.55, pitch: [0.95, 1.1], range: 120, bus: 'amb', voices: 3 },
  goat: { ids: [9113443288, 9113442867, 9113442509], vol: 0.5, pitch: [0.95, 1.1], range: 120, bus: 'amb', voices: 3 },
  duck: { ids: [9126164777, 9126164779], vol: 0.45, pitch: [1, 1.15], range: 110, bus: 'amb', voices: 3 },
  hens: { ids: [9112824481, 9112824496], vol: 0.45, range: 110, bus: 'amb', slice: [0, 30, 4] },
  owl: { ids: [9117181543, 9117181035, 9117181321, 9117181539], vol: 0.45, pitch: [0.96, 1.04], range: 260, bus: 'amb', voices: 1, gap: 8 },
  // ------------------------------------------------------------------ the heroes' abilities
  // Each starts with a sound of its own, and where it lasts, sounds while it does and as it ends.
  flapDash: { ids: [9120781361, 9120781614], vol: 0.65, pitch: [1.15, 1.3], range: 160, slice: [0, 0, 0.8], tail: 0.3, with: ['slideLeap'] },
  mudRush: { ids: [9114519753, 9114520165], vol: 0.6, pitch: [0.85, 0.95], range: 160, with: ['slideLanding'] },
  mudStep: { ids: [9119990100, 9120086770], vol: 0.5, pitch: [0.8, 1.05], range: 110, voices: 3, gap: 0.15 },
  barnDoor: { ids: [9113377798], vol: 0.7, pitch: [0.95, 1.05], range: 180, with: ['creak'] },
  barnDoorHit: { ids: [9119603528, 9120917978], vol: 0.6, pitch: [0.7, 0.85], range: 120, gap: 0.08 },
  barnDoorBreak: { ids: [9113377798], vol: 1.1, pitch: [1.1, 1.2], range: 220, with: ['breakWood'] },
  vanish: { ids: [9125647922], vol: 0.8, pitch: [0.85, 0.92], range: 170, with: ['poof'] },
  vanishOn: { ids: [9117725698], vol: 0.18, pitch: [0.6, 0.6], bus: 'sfx', loop: [1, 34] },
  vanishEnd: { ids: [9125647873], vol: 0.5, pitch: [1.25, 1.35], range: 100 },
  quickDraw: { ids: [9114701864], vol: 0.9, pitch: [1.05, 1.15], range: 110, with: ['reloadReady'] },
  quickDrawEnd: { ids: [9119742466], vol: 0.35, pitch: [1, 1], bus: 'ui' },
  heroLock: { ids: [9126072694], vol: 0.5, pitch: [0.8, 0.8], bus: 'ui', with: ['barnDoorHit'] },
  abilityReady: { ids: [9126072431], vol: 0.35, pitch: [1.2, 1.2], bus: 'ui' },
  emoteCloth: { ids: [9113824230, 9113823418, 9113823745], vol: 0.3, pitch: [0.95, 1.15], range: 50, voices: 3, gap: 0.2 },
  emoteClap: { ids: [9114771792, 9114772106, 9114771714], vol: 0.4, pitch: [0.97, 1.05], range: 70, voices: 3, gap: 0.2 },
  // Ambience beds (looped, 2D, cross-faded by time of day, weather and season).
  ambDay: { ids: [9112777716], vol: 0.5, bus: 'amb' },
  ambBirds: { ids: [9116969466], vol: 0.35, bus: 'amb' },
  ambNight: { ids: [9112764546], vol: 0.45, bus: 'amb' },
  ambWind: { ids: [9116258071], vol: 0.35, bus: 'amb', loop: [1, 20] },
  ambWinter: { ids: [9113286782], vol: 0.45, bus: 'amb' },
  // New Yolk City (Bad Egg): traffic a few streets away, all of it under the footsteps.
  ambCity: { ids: [9112891352], vol: 0.3, bus: 'amb', loop: [1, 44] },
  farSiren: { ids: [9112871933], vol: 0.12, bus: 'amb', slice: [2, 40, 9], tail: 3, voices: 1, gap: 20 },
  drip: { ids: [9126190654, 9126190860, 9126190492, 9126190343], vol: 0.3, bus: 'amb', range: 70, slice: [0, 4, 3], tail: 0.8, voices: 2, gap: 2 },
  hydrant: { ids: [9126200774], vol: 0.45, range: 110, slice: [0, 0.5, 6], tail: 1, voices: 2 },
  breakMetal: { ids: [9116634633], vol: 0.6, pitch: [0.9, 1.1], range: 130, voices: 3 },
  stink: { ids: [9119512290, 9119512683, 9119512857], vol: 0.7, pitch: [0.6, 0.7], range: 400, voices: 1 },
  ambRain: { ids: [9112853422], vol: 0.6, bus: 'amb' },
  ambCreek: { ids: [9119646409], vol: 0.5, bus: 'amb', range: 110 },
  // ------------------------------------------------------------------ Last Chopper Out's hill (plan phase 4)
  // The Rotters are rotten pigs: throaty creature groans, with the pigs' own grunts, slowed, under them.
  rotterGroan: { ids: [9113989593], vol: 0.75, pitch: [0.85, 1.05], range: 280, voices: 6, gap: 0.12, slice: [0.2, 13, 1.5], tail: 0.4, with: ['rotterGrunt'] },
  rotterGrunt: { ids: [9117351896, 9117357588, 9117344600], vol: 0.35, pitch: [0.46, 0.6], range: 200, voices: 4 },
  // A long, far moan from down the slope as a wave starts climbing.
  rotterGroanFar: { ids: [9113987655, 9113987787, 9113987788], vol: 0.6, pitch: [0.7, 0.85], range: 600, voices: 3, gap: 0.6 },
  rotterDie: { ids: [9125475729, 9125475724, 9125476000], vol: 0.55, pitch: [0.8, 1.1], range: 200, voices: 4, gap: 0.09, slice: [0, 0, 1.3], tail: 0.3 },
  rotterBite: { ids: [9125467298, 9125466464, 9125466770, 9125467220, 9125466705, 9125467228], vol: 0.7, pitch: [0.9, 1.1], bus: 'ui', voices: 3, gap: 0.12, with: ['hurt'] },
  fenceClaw: { ids: [9125434858, 9125434836, 9125434606, 9125434829], vol: 0.55, pitch: [0.9, 1.1], range: 260, voices: 4, gap: 0.12 },
  // Wire being pulled tight again: the same rattle, light and quick.
  fenceMend: { ids: [9125434858, 9125434836, 9125434606, 9125434829], vol: 0.4, pitch: [1.45, 1.6], bus: 'ui', gap: 0.3 },
  fenceTear: { ids: [9113755181, 9113755449], vol: 0.9, pitch: [0.85, 0.95], range: 360, voices: 2, gap: 0.2 },
  fenceFall: { ids: [9116546593, 9116546594, 9116546968], vol: 1, pitch: [0.92, 1], range: 500, voices: 2, gap: 0.3 },
  waveSiren: { ids: [9113073742], vol: 0.35, pitch: [1, 1], bus: 'sfx', slice: [1, 1, 7], tail: 3 },
  // The radio beacon: the same siren cut short and higher as it fails, and claws on its casing.
  beaconAlarm: { ids: [9113073742], vol: 0.45, pitch: [1.3, 1.3], range: 420, slice: [1, 1, 2.2], tail: 0.5, gap: 1 },
  beaconHit: { ids: [9125434858, 9125434836, 9125434606, 9125434829], vol: 0.8, pitch: [0.55, 0.65], range: 320, voices: 3, gap: 0.2 },
  // The wave breaking from the trees: a heavy thump with the crowd's moan under it.
  waveBreaks: { ids: [9117876706, 9117876774, 9117876319], vol: 0.55, pitch: [0.5, 0.55], bus: 'ui', gap: 5, with: ['waveMoan'] },
  waveMoan: { ids: [9113987655, 9113987787], vol: 0.5, pitch: [0.55, 0.62], bus: 'ui', gap: 5 },
  waveHeld: { ids: [1841324058], vol: 0.6, pitch: [1, 1], bus: 'ui' },
  bossArrives: { ids: [1841714843], vol: 0.5, pitch: [1, 1], bus: 'ui' },
  // The Old Boar's tread: the same thump, deep and out on the hill where it is.
  boarStep: { ids: [9117876706, 9117876774, 9117876319], vol: 1, pitch: [0.36, 0.42], range: 460, voices: 2, gap: 0.3 },
  chopperFly: { ids: [9113417082], vol: 0.9, range: 1300, loop: [2, 17] },
  chopperLift: { ids: [9113417759, 9113417552], vol: 0.8, pitch: [1, 1], range: 900 },
  // Something heavy pushing through the trees: twigs snapping, needles shaking, a trunk creaking.
  twigSnap: { ids: [9120801590, 9125993215, 9126242477], vol: 0.35, pitch: [1.5, 1.8], range: 260, voices: 3, gap: 0.4 },
  leafRustle: { ids: [9113470014], vol: 0.7, pitch: [0.55, 0.75], range: 240, voices: 4, gap: 0.2 },
  forestCreak: { ids: [9120839010, 9120839174], vol: 0.5, pitch: [0.5, 0.65], range: 220, bus: 'amb', voices: 2, gap: 1 },
  wingsFar: { ids: [9113444620, 9125386815, 9125386730], vol: 0.75, pitch: [0.85, 1], range: 340, voices: 2, gap: 1 },
  // Flares: the strike as it leaves your hand, and the hiss while it burns (a loop).
  flareThrow: { ids: [9114157134], vol: 0.6, pitch: [1.05, 1.2], range: 140, gap: 0.3 },
  flareBurn: { ids: [9112780743], vol: 0.45, range: 110, loop: [1, 60] },
  // A floodlight shorting out as the fence near it falls.
  floodFlicker: { ids: [9114237693, 9114237705, 9116279358], vol: 0.6, pitch: [0.9, 1.05], range: 320 },
  floodPop: { ids: [9114619221, 9114619050], vol: 0.6, pitch: [0.65, 0.75], range: 320, slice: [0, 0.4, 0.5] },
  // Each special's own cry (zombie plan 5.12), so you hear it through the crowd, and their moves.
  runnerCry: { ids: [9125474505, 9125475148, 9125474229, 9125474511], vol: 0.6, pitch: [0.85, 1], range: 220, voices: 3, gap: 0.6 },
  bruteCry: { ids: [9114628818, 9114628620, 9114630281, 9114628321], vol: 0.9, pitch: [0.75, 0.88], range: 360, voices: 2, gap: 1.5 },
  climberCry: { ids: [9120839010, 9120839174], vol: 0.6, pitch: [0.75, 0.9], range: 200, voices: 2, gap: 1, with: ['leafRustle'] },
  crowCry: { ids: [9118066001, 9118066003, 9118067220, 9118066302], vol: 0.65, pitch: [0.85, 0.98], range: 300, voices: 3, gap: 0.5 },
  bloaterCry: { ids: [9125476000], vol: 0.6, pitch: [0.55, 0.65], range: 200, voices: 2, gap: 1 },
  honk: { ids: [9114821071], vol: 1.1, pitch: [0.82, 0.9], range: 420, voices: 2, gap: 0.4 },
  spitterCry: { ids: [9125476001], vol: 0.65, pitch: [0.95, 1.1], range: 240, voices: 2, gap: 1 },
  boarCry: { ids: [9113980319], vol: 0.9, pitch: [0.75, 0.85], range: 700, voices: 2, gap: 1.5, with: ['boarGrowl'] },
  boarGrowl: { ids: [9116291909], vol: 1, pitch: [0.5, 0.6], range: 500, voices: 2 },
  spitLaunch: { ids: [9119990100], vol: 0.65, pitch: [0.9, 1.05], range: 260, voices: 3, gap: 0.2 },
  spitSplat: { ids: [9114519753, 9113519332], vol: 0.7, pitch: [0.95, 1.1], range: 200, voices: 4, slice: [0, 0, 0.7] },
  gasPop: { ids: [9119236749, 9119236757], vol: 0.8, pitch: [0.5, 0.6], range: 360, voices: 3, with: ['bloaterCry'] },
  // The rescue pilot's radio: a crackle either side of each line.
  radioStatic: { ids: [9118027586, 9117059596], vol: 0.25, pitch: [0.97, 1.05], bus: 'voice', slice: [0, 0, 0.32], gap: 0.1 },
});

export type CueName = keyof typeof CUES;

// ------------------------------------------------------------------ the player

/**
 * Loudness match: each recording's gain so all of them hit the same level before a cue's own
 * volume sets the mix (measured in Studio from each take's loudest moment).
 */
const GAIN: Record<number, number> = {
  // New Yolk City (Jan 1 2027).
  9112871933: 6, 9112891352: 6, 9116634633: 0.46, 9119512290: 1.34, 9119512683: 1.38, 9119512857: 1.33, 9126190343: 1.11, 9126190492: 1.66, 9126190654: 0.9,
  9126190860: 0.95, 9126200774: 2.94,
  1841324058: 0.41, 1841324084: 0.48, 1841714843: 0.39, 9040342373: 0.48, 9045132691: 1, 9112764546: 6, 9112766176: 2.67,
  9112777716: 6, 9112780743: 6.88, 9112824481: 6, 9112824496: 6, 9112853422: 2.9, 9112881890: 4.23, 9112882161: 4.78,
  9112909615: 1.43, 9112910013: 1.27, 9112913483: 1.53, 9112913564: 1.33, 9113050770: 0.75, 9113050965: 0.56, 9113051158: 0.56,
  9113051164: 0.56, 9113073742: 0.78, 9113102913: 3.92, 9113104176: 0.41, 9113125100: 5.56, 9113286782: 6, 9113377798: 1.32,
  9113417082: 1.14, 9113417552: 0.75, 9113417759: 0.93, 9113442509: 3.57, 9113442867: 4.26, 9113443288: 2.86, 9113444620: 5.56,
  9113470014: 0.32, 9113470020: 0.35, 9113470802: 0.48, 9113480915: 0.78, 9113487341: 0.89, 9113487470: 1.17, 9113519332: 0.75,
  9113551596: 3.93, 9113551598: 2.86, 9113568487: 0.88, 9113568548: 0.85, 9113568686: 0.61, 9113568687: 0.63, 9113570007: 0.71,
  9113570289: 0.92, 9113573524: 0.57, 9113626093: 1.01, 9113626094: 1.4, 9113628951: 1, 9113629819: 2.38, 9113630137: 2.6,
  9113634361: 1.2, 9113634444: 0.52, 9113755181: 0.51, 9113755449: 0.47, 9113823418: 2.86, 9113823745: 8, 9113824230: 5.12,
  9113959071: 3.17, 9113959332: 1.9, 9113959343: 1.61, 9113966184: 1.46, 9113980319: 2.08, 9113987655: 0.88, 9113987787: 0.89,
  9113987788: 0.91, 9113989593: 0.69, 9114004212: 0.96, 9114086744: 0.38, 9114157134: 1.49, 9114237693: 1.49, 9114237705: 3.93,
  9114277338: 1.45, 9114277402: 1.19, 9114277757: 2.35, 9114363528: 0.88, 9114363540: 0.88, 9114519753: 1.16, 9114520165: 1.29,
  9114590297: 1.05, 9114591515: 0.3, 9114619050: 4.65, 9114619221: 6, 9114628321: 1.1, 9114628620: 0.83, 9114628818: 1.12,
  9114630281: 0.94, 9114659666: 0.54, 9114701864: 0.84, 9114702107: 0.55, 9114771714: 1.71, 9114771792: 1.13, 9114772106: 1.09,
  9114821071: 1.96, 9114821239: 1.77, 9116233551: 0.63, 9116235979: 0.95, 9116236630: 0.69, 9116258071: 14, 9116275293: 1.41,
  9116279339: 2.53, 9116279358: 0.77, 9116279560: 1.03, 9116291909: 0.43, 9116357355: 0.8, 9116357383: 1.8, 9116357621: 0.73,
  9116384485: 0.41, 9116385087: 0.77, 9116394545: 6, 9116394756: 8, 9116394876: 5.56, 9116395089: 8, 9116395179: 8,
  9116422213: 1, 9116546593: 0.74, 9116546594: 0.65, 9116546968: 0.63, 9116729819: 1.15, 9116730531: 0.93, 9116731065: 0.77,
  9116922863: 3.33, 9116930239: 1.69, 9116969466: 6, 9116973348: 0.75, 9116973350: 0.67, 9116973593: 0.66, 9116973607: 0.77,
  9116973611: 0.82, 9116973840: 1.2, 9116973855: 0.91, 9116974047: 0.83, 9117034156: 0.83, 9117048600: 1.04, 9117048602: 1.09,
  9117059596: 1.85, 9117181035: 2.04, 9117181321: 4.58, 9117181539: 4.68, 9117181543: 4.4, 9117203321: 3.73, 9117203325: 2.02,
  9117203567: 1.38, 9117235033: 1.19, 9117344600: 0.88, 9117351896: 1.47, 9117357588: 2.25, 9117369876: 1.36, 9117370040: 1,
  9117370072: 1, 9117396156: 1.71, 9117396164: 2.56, 9117396464: 1.45, 9117725698: 3.1, 9117838330: 2.62, 9117838379: 2.42,
  9117838603: 2.47, 9117838750: 2.42, 9117839042: 2.65, 9117841338: 1.16, 9117841516: 1.18, 9117845294: 1.95, 9117876319: 0.5,
  9117876706: 0.55, 9117876774: 0.46, 9117882503: 2.94, 9117982449: 0.42, 9117982450: 0.37, 9117982781: 0.6, 9117982785: 0.44,
  9118027586: 2.02, 9118066001: 2.34, 9118066003: 1.98, 9118066302: 1.76, 9118067220: 2.16, 9118113825: 0.92, 9118168273: 1.14,
  9118168291: 0.96, 9118168320: 0.55, 9118168585: 0.9, 9118173988: 0.85, 9118173992: 0.86, 9118174272: 0.87, 9118174539: 0.86,
  9118591402: 0.59, 9118592471: 0.68, 9118592473: 0.85, 9118593261: 0.93, 9118593266: 1.38, 9118593858: 0.68, 9118598279: 0.8,
  9118598469: 0.7, 9118598470: 1.09, 9118598729: 0.61, 9118686201: 6, 9118686853: 6, 9118687051: 6, 9118687058: 6,
  9118688024: 6, 9118729926: 0.57, 9118730507: 2.13, 9118730532: 0.91, 9118748093: 3.1, 9119058150: 0.83, 9119065374: 1.23,
  9119066036: 1, 9119066291: 1.01, 9119066777: 1.34, 9119072660: 0.32, 9119072674: 0.45, 9119134978: 0.45, 9119135785: 0.46,
  9119135796: 0.47, 9119165650: 0.73, 9119166424: 0.97, 9119236749: 1.75, 9119236757: 2.35, 9119414091: 2.32, 9119603528: 1.71,
  9119646409: 2.99, 9119742466: 4.23, 9119834423: 2.72, 9119834424: 2.62, 9119880580: 1.32, 9119882039: 1.29, 9119981671: 1.29,
  9119981673: 1.28, 9119990100: 2.78, 9120006280: 0.73, 9120007971: 0.62, 9120009750: 0.81, 9120016037: 0.89, 9120018172: 2.02,
  9120021540: 0.82, 9120032667: 0.38, 9120032905: 0.44, 9120086770: 2.37, 9120192302: 12.22, 9120562421: 1.05, 9120563732: 0.85,
  9120572784: 2.5, 9120572959: 1.87, 9120572970: 1.63, 9120585252: 1.07, 9120610116: 1.23, 9120610374: 1.16, 9120629100: 0.89,
  9120629110: 0.89, 9120629317: 1.16, 9120629728: 0.71, 9120690417: 4.26, 9120693293: 2.5, 9120697823: 0.89, 9120781361: 0.87,
  9120781614: 0.86, 9120801590: 0.44, 9120839010: 6, 9120839174: 6, 9120917978: 1.58, 9120972321: 2.06, 9120972323: 4.15,
  9120972444: 4.78, 9120972668: 7.1, 9120972689: 7.33, 9120972724: 7.33, 9125380604: 6, 9125380617: 6, 9125386730: 4.35,
  9125386815: 4.76, 9125388626: 3.61, 9125388951: 3.06, 9125434606: 0.62, 9125434829: 7.33, 9125434836: 1.42, 9125434858: 2.5,
  9125466464: 0.63, 9125466705: 0.54, 9125466770: 0.63, 9125467220: 0.56, 9125467228: 0.47, 9125467298: 0.58, 9125474229: 0.77,
  9125474505: 1.79, 9125474511: 1.55, 9125475148: 0.96, 9125475724: 5.5, 9125475729: 5.37, 9125476000: 6.11, 9125476001: 4.68,
  9125492333: 0.98, 9125492341: 0.99, 9125544471: 2.14, 9125544480: 2.14, 9125579324: 4.23, 9125644310: 1.38, 9125647873: 1.35,
  9125647922: 1.21, 9125673461: 1.29, 9125673878: 1.35, 9125692112: 2.2, 9125698534: 0.73, 9125702439: 2.04, 9125702803: 4,
  101633979153080: 1.2, 70979861237659: 1.2, 76443996414014: 1.2, 94915381798840: 1.2, 76099149162657: 1.2, 119730810852311: 1.16, 111372507214150: 1.16, 121813596376904: 1.16, 123042932911772: 1.16, 85983585446155: 1.16, 105804367537524: 0.76, 119406879343985: 0.76, 87242497807446: 0.76, 103221818884783: 0.76, 111942687360576: 0.67, 102803323018443: 0.67, 131145139892175: 0.67, 125474652345570: 0.67, 77578258093341: 0.67,
  9125703162: 4.76, 9125703168: 6, 9125742262: 2.82, 9125772510: 1.08, 9125883965: 2.27, 9125934750: 1.79, 9125965053: 1.25,
  9125993215: 0.88, 9126041608: 1, 9126072223: 1.05, 9126072431: 1.03, 9126072694: 0.99, 9126073001: 2.82, 9126073026: 3.06,
  9126073064: 3.01, 9126073318: 2.2, 9126164777: 1.03, 9126164779: 0.99, 9126218650: 2.32, 9126220069: 2.27, 9126220986: 2.78,
  9126221347: 2.44, 9126242477: 0.63, 10066931761: 5.13, 10066936758: 6, 10066942189: 6, 10066947742: 3.7, 10066968815: 6,
  10128766965: 7.1, 15675032796: 4.55, 15675043410: 0.67, 15675046931: 1.4, 15675055424: 0.7, 15675059323: 0.7, 15675075163: 2.82,
  15675085146: 1.1, 17208361335: 0.64, 17208372272: 0.77, 118653062220935: 1,
};

/** Seconds of near silence at the start of a recording, skipped so it sounds at once (measured the same way). */
const LEAD: Record<number, number> = {
  9040342373: 0.06, 9113073742: 1.06, 9113377798: 0.11, 9113417552: 0.31, 9113417759: 0.41, 9113551596: 1.06, 9113551598: 0.21,
  9113634444: 0.21, 9113755181: 0.31, 9113755449: 0.86, 9113823418: 0.26, 9113823745: 0.11, 9113824230: 0.21, 9113980319: 0.11,
  9113987655: 0.91, 9113987787: 0.56, 9113987788: 0.61, 9114004212: 0.21, 9114157134: 0.06, 9114237693: 0.31, 9114237705: 0.66,
  9114628321: 0.06, 9114821071: 0.16, 9114821239: 0.91, 9116275293: 0.06, 9116279358: 0.16, 9116291909: 0.06, 9116357355: 0.06,
  9116357383: 0.06, 9116546593: 0.16, 9116546594: 0.16, 9116546968: 0.16, 9117181035: 0.41, 9117181321: 0.31, 9117181539: 0.66,
  9117181543: 1.01, 9117203321: 0.31, 9117203325: 0.16, 9117203567: 0.21, 9117396164: 0.81, 9117396464: 0.51, 9117845294: 0.41,
  9118027586: 0.16, 9118066302: 0.11, 9118591402: 0.31, 9118592471: 0.36, 9118592473: 0.41, 9118593261: 0.31, 9118593266: 0.26,
  9118593858: 0.31, 9119058150: 0.31, 9119990100: 0.56, 9120032667: 0.26, 9120032905: 0.46, 9120086770: 0.06, 9120629728: 0.16,
  9120781361: 0.41, 9120781614: 0.56, 9120972668: 0.11, 9120972689: 0.26, 9120972724: 0.06, 9125476000: 0.26, 9125476001: 0.26,
  9125544471: 0.86, 9125544480: 1.26, 9125579324: 0.21, 9125644310: 0.16, 9125647873: 0.26, 9125647922: 0.16, 9125692112: 1.36,
  9126072223: 0.11, 9126072431: 0.26, 9126072694: 0.26, 9126073026: 0.06, 9126073064: 0.06,
};


/** Inside the effects: what can hurt you, your own weapon, and everything else (AAA audit 11.5). */
type Part = 'danger' | 'own' | 'rest';

let top: SoundGroup | undefined;
/** The group everything sits in: the master volume, the mute and the mix (11.15 to 11.17). */
function masterGroup(): SoundGroup {
  if (top) return top;
  top = new Instance('SoundGroup');
  top.Name = 'CluckMaster';
  top.Volume = 1;
  top.Parent = SoundService;
  return top;
}

const NAMES: Record<Bus, string> = { sfx: 'CluckEffects', ui: 'CluckInterface', amb: 'CluckAmbience', music: 'CluckMusic', alert: 'CluckAlerts', voice: 'CluckVoices' };
const groups = new Map<Bus, SoundGroup>();
/** The sound group for a bus (client/music.ts plays its own looped tracks through 'music'). */
export function group(bus: Bus): SoundGroup {
  let g = groups.get(bus);
  if (g) return g;
  g = new Instance('SoundGroup');
  g.Name = NAMES[bus];
  g.Volume = 1;
  if (bus === 'sfx') {
    // Glue: big bangs press the rest down a touch instead of clipping over it.
    const comp = new Instance('CompressorSoundEffect');
    comp.Threshold = -14;
    comp.Ratio = 3;
    comp.Attack = 0.005;
    comp.Release = 0.25;
    comp.GainMakeup = 2;
    comp.Parent = g;
  }
  g.Parent = masterGroup();
  groups.set(bus, g);
  return g;
}

const parts = new Map<Part, SoundGroup>();
function part(p: Part): SoundGroup {
  let g = parts.get(p);
  if (g) return g;
  g = new Instance('SoundGroup');
  g.Name = p === 'danger' ? 'CluckDanger' : p === 'own' ? 'CluckOwn' : 'CluckRest';
  g.Volume = 1;
  g.Parent = group('sfx');
  parts.set(p, g);
  return g;
}

// ---- the levels ----------------------------------------------------------------------------------

const level: Record<Bus, number> = { sfx: 1, ui: 1, amb: 1, music: 1, alert: 1, voice: 1 };
let announcer = 1;
/** The announcer's own volume; spoken by client/speech.ts, outside the groups. */
export function setAnnouncer(v: number): void {
  announcer = math.clamp(v, 0, 1);
}
export function busLevel(bus: 'voice' | 'announcer'): number {
  return bus === 'voice' ? level.voice : announcer;
}
/** Set a group's volume (0..1, from the settings menu). */
export function setBusVolume(bus: Bus, v: number): void {
  level[bus] = math.clamp(v, 0, 1);
}

const master = { volume: 1, muted: false, away: false, shown: 1 };
/** The master volume and the mute (11.15). */
export function setMaster(v: number, muted: boolean): void {
  master.volume = math.clamp(v, 0, 1);
  master.muted = muted;
}
/** The window isn't in front: everything drops right back (11.16). */
export function setAway(away: boolean): void {
  master.away = away;
}
/** How loud everything is right now, 0 to 1, for speech, which Roblox plays outside the sound groups. */
export function masterLevel(): number {
  return master.shown;
}

let mixFx: Instance[] = [];
/** Full, Night or Phone speaker (11.17). */
export function setMix(mix: SoundMix): void {
  for (const fx of mixFx) fx.Destroy();
  mixFx = [];
  const m = MIX[mix];
  if (!m) return;
  const eq = new Instance('EqualizerSoundEffect');
  eq.LowGain = m.low;
  eq.MidGain = m.mid;
  eq.HighGain = m.high;
  eq.Priority = 1;
  eq.Parent = masterGroup();
  const comp = new Instance('CompressorSoundEffect');
  comp.Threshold = m.threshold;
  comp.Ratio = m.ratio;
  comp.GainMakeup = m.makeup;
  comp.Attack = 0.01;
  comp.Release = 0.2;
  comp.Priority = 0;
  comp.Parent = masterGroup();
  mixFx = [eq, comp];
}

/** What is dipping, how far (1 not at all) and until when. */
const dip = { rest: { to: 1, until: 0, now: 1 }, music: { to: 1, until: 0, now: 1 } };
/** Bring the rest of the sounds, or the music too, down to `to` for `seconds` (11.5). */
export function duck(what: 'rest' | 'music', to: number, seconds: number): void {
  const d = dip[what];
  const now = os.clock();
  d.to = now < d.until ? math.min(d.to, to) : to;
  d.until = math.max(d.until, now + seconds);
}

/** Nearly out of health: far sounds soften (11.11). 0 not at all, 1 fully. */
let faint = 0;
/** How quiet the farm's own sounds are held: 1 as usual, 0 silent (Last Chopper Out's hush). */
const still = { to: 1, now: 1 };
export function setStill(to: number): void {
  still.to = to;
}
export function setFaint(k: number): void {
  faint = k;
}

/** The room you're in (11.20): how far inside you are (0 to 1) and roughly how big it is, in studs. */
const room = { inside: 0, size: 20, now: 0 };
export function setRoom(inside: number, size: number): void {
  room.inside = inside;
  if (inside > 0) room.size = size;
}

/** How much fighting there is near you, 0 to 1, for the quiet layer of music (11.12). */
const fight = { heat: 0 };
export function fightHeat(): number {
  return fight.heat;
}
export function stirFight(by: number): void {
  fight.heat = math.min(1, fight.heat + by);
}

function ease(now: number, want: number, rate: number, dt: number): number {
  const v = now + (want - now) * math.min(1, dt * rate);
  return math.abs(v - want) < 0.002 ? want : v;
}

function equalizer(parent: Instance): EqualizerSoundEffect {
  const eq = new Instance('EqualizerSoundEffect');
  eq.LowGain = 0;
  eq.MidGain = 0;
  eq.HighGain = 0;
  eq.Enabled = false;
  eq.Parent = parent;
  return eq;
}

/** Moves every level toward where it should be, and looks for walls. Called once (client/mixer.ts). */
export function startLevels(): void {
  const restEq = equalizer(part('rest'));
  const ambEq = equalizer(group('amb'));
  const echo = new Instance('ReverbSoundEffect');
  echo.DryLevel = 0;
  echo.WetLevel = -80;
  echo.Enabled = false;
  echo.Parent = group('sfx');
  let faintNow = 0;
  let look = 0;
  RunService.Heartbeat.Connect((dt) => {
    const now = os.clock();
    master.shown = ease(master.shown, master.muted ? 0 : master.volume * (master.away ? 0.15 : 1), 6, dt);
    masterGroup().Volume = master.shown;
    for (const [, d] of pairs(dip)) {
      const want = now < d.until ? d.to : 1;
      // Down at once, back up gently.
      d.now = ease(d.now, want, want < d.now ? 20 : 3, dt);
    }
    faintNow = ease(faintNow, faint, 2.5, dt);
    still.now = ease(still.now, still.to, still.to < still.now ? 3 : 0.8, dt);
    const soft = 1 - 0.3 * faintNow;
    part('rest').Volume = dip.rest.now * soft;
    for (const [bus, g] of groups) {
      const by = bus === 'amb' ? (0.5 + 0.5 * dip.rest.now) * soft * dip.music.now * still.now : bus === 'music' ? dip.music.now * (0.6 + 0.4 * dip.rest.now) : 1;
      g.Volume = level[bus] * by;
    }
    for (const eq of [restEq, ambEq]) {
      eq.Enabled = faintNow > 0.01;
      eq.HighGain = -14 * faintNow;
      eq.MidGain = -3 * faintNow;
    }
    room.now = ease(room.now, room.inside, 2.2, dt);
    echo.Enabled = room.now > 0.02;
    if (echo.Enabled) {
      echo.WetLevel = -34 + 22 * room.now;
      echo.DecayTime = math.clamp(0.5 + room.size / 28, 0.6, 2.2);
      echo.Density = 0.7;
      echo.Diffusion = 0.8;
    }
    fight.heat = math.max(0, fight.heat - dt / 9);
    look += dt;
    const check = look >= 0.25;
    if (check) look = 0;
    stepMuffles(dt, check);
  });
}

// ---- walls (11.4) ----------------------------------------------------------------------------------

/** A sound that can be muffled: where it is, how far off, and how much wall is in the way. */
interface Muffle {
  sound: Sound;
  eq: EqualizerSoundEffect;
  at: () => Vector3 | undefined;
  far: number;
  range: number;
  bright: number;
  wall: number;
  want: number;
  /** A one-off sound rather than a running jetpack. */
  once?: boolean;
}
const muffles: Muffle[] = [];
/** The most one-off sounds whose walls are looked for at once. Jetpacks don't count: everyone has one, running or not. */
const MUFFLES = 28;
let once = 0;
const wallParams = new RaycastParams();
wallParams.FilterType = Enum.RaycastFilterType.Include;
wallParams.RespectCanCollide = true;
let wallFarm: Instance | undefined;

/** 1 when something solid stands between you and `at`. */
function walled(at: Vector3): number {
  const ear = listener();
  const farm = Workspace.FindFirstChild('Farm');
  if (!ear || !farm) return 0;
  if (farm !== wallFarm) {
    wallFarm = farm;
    wallParams.FilterDescendantsInstances = [farm, Workspace.Terrain];
  }
  // To about chest height: a sound at someone's feet isn't behind the ground it stands on.
  const to = at.add(new Vector3(0, 2, 0)).sub(ear);
  if (to.Magnitude < 8) return 0;
  const hit = Workspace.Raycast(ear, to, wallParams);
  return hit && hit.Distance < to.Magnitude - 4 ? 1 : 0;
}

function dress(m: Muffle): void {
  const b = dulled(m.far, m.wall, m.bright);
  m.eq.LowGain = b.low;
  m.eq.MidGain = b.mid;
  m.eq.HighGain = b.high;
  m.eq.Enabled = b.low < -0.1 || b.mid < -0.1 || math.abs(b.high) > 0.1;
}

function stepMuffles(dt: number, check: boolean): void {
  for (let i = muffles.size() - 1; i >= 0; i--) {
    const m = muffles[i];
    if (!m.sound.Parent) {
      if (m.once) once--;
      muffles.remove(i);
      continue;
    }
    if (check && m.sound.IsPlaying) {
      const at = m.at();
      const ear = listener();
      if (at && ear) {
        m.far = math.min(1, ear.sub(at).Magnitude / m.range);
        m.want = m.far < 1 ? walled(at) : 0;
      }
    }
    if (m.wall !== m.want || (check && m.sound.IsPlaying)) {
      m.wall = ease(m.wall, m.want, 7, dt);
      dress(m);
    }
  }
}

const last = new Map<string, number>();
const lastTake = new Map<string, number>();
/** What is sounding now, by cue and side, and how far off each was. */
const playing = new Map<string, { s: Sound; d: number }[]>();

function soundFor(name: CueName, cue: Cue, vol: number, pitch: number | undefined, range = cue.range ?? 180, side?: Side): Sound {
  const s = new Instance('Sound');
  s.Name = name;
  let i = math.random(1, cue.ids.size()) - 1;
  if (cue.ids.size() > 1 && i === lastTake.get(name)) i = (i + 1) % cue.ids.size();
  lastTake.set(name, i);
  s.SoundId = `rbxassetid://${cue.ids[i]}`;
  s.SetAttribute('Gain', cue.vol * (GAIN[cue.ids[i]] ?? 1));
  s.Volume = cue.vol * (GAIN[cue.ids[i]] ?? 1) * vol;
  const [lo, hi] = cue.pitch ?? [0.97, 1.03];
  s.PlaybackSpeed = pitch ?? lo + math.random() * (hi - lo);
  s.SoundGroup = (cue.bus ?? 'sfx') === 'sfx' ? part(side === 'foe' ? 'danger' : side === 'own' ? 'own' : 'rest') : group(cue.bus ?? 'sfx');
  s.RollOffMode = Enum.RollOffMode.InverseTapered;
  s.RollOffMinDistance = math.max(4, range * 0.07);
  s.RollOffMaxDistance = range;
  return s;
}

let pinPool: Attachment[] = [];
function pin(at: Vector3, life: number): Attachment {
  const a = pinPool.pop() ?? new Instance('Attachment');
  a.WorldPosition = at;
  a.Parent = Workspace.Terrain;
  task.delay(life, () => {
    a.ClearAllChildren();
    if (pinPool.size() < 64) pinPool.push(a);
    else a.Destroy();
  });
  return a;
}

function listener(): Vector3 | undefined {
  return Workspace.CurrentCamera?.CFrame.Position;
}

export interface PlayOpts {
  /** Where: a point, or something to ride on (a part or attachment). Leave out for 2D. */
  at?: Vector3 | BasePart | Attachment;
  /** Volume scale. */
  vol?: number;
  /** Fixed pitch, instead of the cue's random range. */
  pitch?: number;
  /** Pitch on top of the cue's own. */
  tune?: number;
  /** Whose it is: a foe's is danger and sits over the rest, your own sits apart (AAA audit 11.5). */
  side?: Side;
  /** Studs it carries, instead of the cue's. */
  range?: number;
}

/** Cues that mean danger however they're sounded: what dips the rest, how far and for how long. */
const DANGER: Partial<Record<string, [number, number]>> = {
  seekerWarn: [0.6, 0.6], chaseBeep: [0.6, 0.4], whiz: [0.7, 0.35], foeAbility: [0.45, 1.1], hurt: [0.75, 0.3], lockOn: [0.7, 0.4],
};

/**
 * Words for the sounds that warn of something (UX audit C7), shown by ui/captions.ts when the
 * player turns captions on, so a deaf or muted player gets the same warning.
 */
export const CAPTIONS: Partial<Record<string, string>> = {
  twister: 'Twister roaring',
  seekerWarn: 'Homing shot chasing you',
  lockOn: 'Locked on',
  finalCircle: 'Final circle closing',
  eggTaken: 'Egg taken',
  hillMoves: 'Haystack moving',
  matchSting: 'Match started',
  go: 'Go!',
  clockTick: 'Time running out',
  fuelLow: 'Jetpack fuel low',
  jetReady: 'Jetpack ready',
  lowAmmo: 'Ammo low',
  thunder: 'Thunder',
  boomBig: 'Big explosion',
  boomPumpkin: 'Explosion',
  hurt: 'You were hit',
  rotterGroanFar: 'Rotters moaning down the hill',
  rotterBite: 'A Rotter bit you',
  fenceTear: 'Fence giving way',
  fenceFall: 'Fence down',
  waveSiren: 'Siren: a wave is coming',
  waveBreaks: 'The wave breaks from the trees',
  chopperLift: 'Chopper lifting off',
  beaconAlarm: 'Alarm: the beacon is failing',
  beaconHit: 'Rotters clawing at the beacon',
  floodFlicker: 'Floodlight failing',
  wingsFar: 'Birds scattering from the trees',
  honk: 'Honker calling the horde',
  boarCry: 'The Old Boar roaring',
  boarStep: 'The ground shakes',
  gasPop: 'Bloater burst',
  spitLaunch: 'Spitter spitting',
};
/** Set by ui/captions.ts: shown for each captioned cue, with where it came from if placed. */
export const captionHook: { fn?: (text: string, at?: Vector3) => void } = {};

/** What the sound ring marks (AAA audit 10.15): other people's feet, shots and jetpacks. */
export type HeardKind = 'steps' | 'shot' | 'jet';
const HEARD: Partial<Record<string, HeardKind>> = {
  stepSoft: 'steps', stepHoof: 'steps', stepSnow: 'steps', stepWater: 'steps', stepGrass: 'steps', stepWood: 'steps', stepStone: 'steps', stepRoad: 'steps', stepMarble: 'steps', stepIron: 'steps', jetIgnite: 'jet', jetRoar: 'jet',
  fireEgg: 'shot', fireCorn: 'shot', fireThresher: 'shot', burstThresher: 'shot', fireRail: 'shot', fireTurnip: 'shot', fireLob: 'shot', fireThump: 'shot',
  fireChili: 'shot', firePip: 'shot', fireZap: 'shot', firePatch: 'shot', fireHay: 'shot', fireStar: 'shot',
};
/** Set by ui/soundring.ts: told of each one that really sounded from here, and how near it was (1 beside you, 0 at the edge of hearing). */
export const heardHook: { fn?: (kind: HeardKind, at: Vector3, near: number) => void } = {};

/** How near an enemy's steps or jet must be to dip everything else. */
const CLOSE: Record<HeardKind, number> = { steps: 32, shot: 0, jet: 70 };

/** Sound a cue once. Returns the Sound, or undefined if it was skipped (too far, too soon). */
export function play(name: CueName, opts: PlayOpts = {}): Sound | undefined {
  const cue: Cue = CUES[name];
  const now = os.clock();
  const key = opts.side !== undefined ? `${name} ${opts.side}` : name;
  if (now - (last.get(key) ?? -1) < (cue.gap ?? 0.03)) return undefined;
  const range = opts.range ?? cue.range ?? 180;
  let where: Vector3 | undefined;
  const ear = listener();
  if (opts.at !== undefined) {
    where = typeIs(opts.at, 'Vector3') ? opts.at : opts.at.IsA('Attachment') ? opts.at.WorldPosition : opts.at.Position;
    if (ear && ear.sub(where).Magnitude > range) return undefined;
  }
  const d = where && ear ? ear.sub(where).Magnitude : 0;
  const heard = HEARD[name];
  // Voice limit: the furthest footstep gives way to a nearer one; for the rest, the oldest does.
  const list = playing.get(key) ?? [];
  const most = heard === 'steps' && opts.side !== undefined ? STEPS[opts.side].voices : (cue.voices ?? 4);
  if (list.size() >= most) {
    let out: number | undefined = 0;
    // Shots too: the furthest gives way to a nearer one, so ten bots spraying far off can't
    // choke out the fight beside you (combat audit 7.12).
    if (heard === 'steps' || heard === 'shot') out = givesWay(list.map((p) => p.d), d);
    if (out === undefined) return undefined;
    const old = list.remove(out);
    if (old && old.s.Parent) old.s.Destroy();
  }
  last.set(key, now);
  const words = CAPTIONS[name];
  if (words !== undefined && captionHook.fn) captionHook.fn(words, where);
  if (heard !== undefined && where && heardHook.fn) heardHook.fn(heard, where, 1 - math.min(1, d / range));
  const danger = DANGER[name];
  if (danger) duck('rest', danger[0], danger[1]);
  if (opts.side === 'foe' && heard !== undefined) {
    if (d < CLOSE[heard]) duck('rest', heard === 'jet' ? 0.6 : 0.7, 0.35);
    if (heard === 'shot' && d < 130) stirFight(0.05);
  }
  const s = soundFor(name, cue, opts.vol ?? 1, opts.pitch, range, opts.side);
  if (opts.tune !== undefined) s.PlaybackSpeed *= opts.tune;
  // Far bangs sound dull, the air taking the top off, and walls dull anything behind them.
  if (where && opts.side !== 'own') {
    const m: Muffle = { sound: s, eq: undefined!, at: () => where, far: math.min(1, d / range), range, bright: 0, wall: 0, want: 0 };
    const important = range >= 60 && (cue.bus ?? 'sfx') !== 'amb' && once < MUFFLES;
    if (important) m.wall = m.want = walled(where);
    if (important || m.far > 0.35) {
      m.eq = equalizer(s);
      dress(m);
    }
    if (important) {
      const on = opts.at!;
      if (!typeIs(on, 'Vector3')) m.at = () => (on.IsA('Attachment') ? on.WorldPosition : on.Position);
      m.once = true;
      once++;
      muffles.push(m);
    }
  }
  const slice = cue.slice;
  const life = (slice ? slice[2] : 8) / s.PlaybackSpeed + 0.5;
  if (opts.at === undefined) s.Parent = s.SoundGroup;
  else if (typeIs(opts.at, 'Vector3')) s.Parent = pin(opts.at, life);
  else s.Parent = opts.at;
  // Some recordings open with a breath of silence: skip it, so the sound lands with what made it.
  const lead = LEAD[cue.ids[lastTake.get(name) ?? 0]] ?? 0;
  if (!slice && lead > 0) s.TimePosition = lead;
  if (slice) {
    const tail = cue.tail ?? 0.15;
    s.TimePosition = slice[0] + math.random() * (slice[1] - slice[0]) + (slice[0] === 0 && slice[1] === 0 ? lead : 0);
    task.delay(math.max(0, slice[2] / s.PlaybackSpeed - tail), () => {
      if (s.Parent) TweenService.Create(s, new TweenInfo(tail), { Volume: 0 }).Play();
    });
  }
  s.Play();
  const entry = { s, d };
  list.push(entry);
  playing.set(key, list);
  const gone = () => {
    const i = list.indexOf(entry);
    if (i >= 0) list.remove(i);
  };
  s.Ended.Connect(gone);
  // One stopped early (a shot landing, a burst ending) gives its voice back too.
  s.Destroying.Connect(gone);
  // A slice ends by fading, not by reaching the recording's end, so it gives its voice back here.
  if (slice) task.delay(life, gone);
  Debris.AddItem(s, slice ? life : 12);
  for (const other of cue.with ?? []) {
    const wait = (CUES as Record<string, Cue>)[other].after;
    if (wait === undefined) play(other as CueName, { ...opts, pitch: undefined });
    else task.delay(wait, () => play(other as CueName, { ...opts, pitch: undefined }));
  }
  if (cue.far !== undefined && d > range * FAR_FROM) play(cue.far as CueName, { ...opts, pitch: undefined, vol: (opts.vol ?? 1) * math.min(1, (d / range - FAR_FROM) * 3) });
  return s;
}

/** The share of its range past which a bang's far roll comes in. */
const FAR_FROM = 0.25;

/** Set a sound going round the steady part of its recording. */
function goRound(s: Sound, cue: Cue): void {
  s.Looped = true;
  if (!cue.loop) return;
  const [from, to] = cue.loop;
  s.PlaybackRegionsEnabled = true;
  s.LoopRegion = new NumberRange(from, to);
  s.TimePosition = from + math.random() * (to - from) * 0.6;
}

/**
 * A gun that fires too fast to sound shot by shot: one burst that runs for as long as the shots keep
 * coming, then rings off. Call it at each shot; `hold` is how long to wait for the next one.
 */
const bursts = new Map<unknown, { s?: Sound; until: number }>();
export function sustain(who: unknown, name: CueName, off: CueName, hold: number, opts: PlayOpts): void {
  const going = bursts.get(who);
  const now = os.clock();
  if (going) {
    going.until = now + hold;
    // Taken by the voice limit, or out of earshot till now: pick it up again.
    if (!going.s || !going.s.Parent) going.s = startBurst(name, opts);
    return;
  }
  const b: { s?: Sound; until: number } = { s: startBurst(name, opts), until: now + hold };
  bursts.set(who, b);
  task.spawn(() => {
    while (os.clock() < b.until) task.wait(math.max(0.02, b.until - os.clock()));
    bursts.delete(who);
    const s = b.s;
    if (!s || !s.Parent) return;
    play(off, opts);
    TweenService.Create(s, new TweenInfo(0.07), { Volume: 0 }).Play();
    task.delay(0.1, () => s.Destroy());
  });
}
function startBurst(name: CueName, opts: PlayOpts): Sound | undefined {
  const s = play(name, opts);
  if (s) goRound(s, CUES[name]);
  return s;
}

/** A looping sound carried by something in flight. */
export function carry(name: CueName, on: BasePart, pitch?: number): Sound | undefined {
  const s = play(name, { at: on, pitch });
  if (s) goRound(s, CUES[name]);
  return s;
}

/**
 * A looping sound to steer: set its level (0..1) and pitch each frame; it starts when the level
 * rises above nothing and stops when it falls back, so idle loops cost nothing. With `side`, a
 * jetpack's: whose it is is asked each time it starts, and an enemy's is sharper (AAA audit 11.3).
 */
export class Loop {
  readonly sound: Sound;
  private level = 0;
  private range: number;
  private vol = 1;
  private tune = 1;
  private whose?: Side;
  private muffle?: Muffle;
  constructor(
    name: CueName,
    parent?: Instance,
    private readonly fadeRate = 8,
    private readonly side?: () => Side | undefined,
  ) {
    const cue: Cue = CUES[name];
    this.sound = soundFor(name, cue, 1, 1);
    this.sound.Volume = 0;
    // A random start so two of the same loop never play in step.
    this.sound.TimePosition = math.random() * 10;
    goRound(this.sound, cue);
    this.sound.Parent = parent ?? this.sound.SoundGroup;
    this.base = this.sound.GetAttribute('Gain') as number;
    this.heard = HEARD[name];
    this.cueRange = cue.range ?? 180;
    this.range = this.cueRange;
  }
  private readonly heard?: HeardKind;
  private readonly cueRange: number;
  private toldAt = 0;
  private readonly base: number;

  private where(): Vector3 | undefined {
    const on = this.sound.Parent;
    return on?.IsA('Attachment') ? on.WorldPosition : on?.IsA('BasePart') ? on.Position : undefined;
  }

  /** It starts up: whose it is, and so how far, how loud and how sharp. */
  private begin(): void {
    const side = this.side?.();
    if (side !== undefined && side !== this.whose) {
      this.whose = side;
      const j = JETS[side];
      this.range = this.cueRange * (j.range / JETS.own.range);
      this.vol = j.vol;
      this.tune = j.pitch;
      this.sound.SoundGroup = part(side === 'foe' ? 'danger' : side === 'own' ? 'own' : 'rest');
      this.sound.RollOffMaxDistance = this.range;
      this.sound.RollOffMinDistance = math.max(4, this.range * 0.07);
    }
    if (this.muffle || side === undefined || side === 'own') return;
    const m: Muffle = { sound: this.sound, eq: equalizer(this.sound), at: () => this.where(), far: 0, range: this.range, bright: JETS[side].bright, wall: 0, want: 0 };
    this.muffle = m;
    muffles.push(m);
  }

  /** Ease toward `level` (0..1) with pitch `pitch`. */
  set(level: number, dt: number, pitch?: number): void {
    this.level += (level - this.level) * math.min(1, dt * this.fadeRate);
    if (this.level < 0.005 && level <= 0) this.level = 0;
    const v = this.base * this.level * this.vol;
    if (v > 0 && !this.sound.IsPlaying) {
      this.begin();
      this.sound.Play();
    } else if (v <= 0 && this.sound.IsPlaying) this.sound.Stop();
    this.sound.Volume = v;
    // A jetpack running: told a few times a second while it can be heard.
    if (this.heard !== undefined && v > 0 && this.level > 0.15 && os.clock() - this.toldAt > 0.3) {
      this.toldAt = os.clock();
      const at = this.where();
      const ear = listener();
      const d = at && ear ? ear.sub(at).Magnitude : math.huge;
      if (at && d < this.range) {
        heardHook.fn?.(this.heard, at, 1 - d / this.range);
        if (this.whose === 'foe' && d < CLOSE[this.heard]) duck('rest', 0.6, 0.45);
      }
    }
    if (pitch !== undefined) this.sound.PlaybackSpeed = pitch * this.tune;
  }

  destroy(): void {
    this.sound.Destroy();
  }
}

/** Every asset id the catalogue uses (for preloading). */
export function allSoundIds(): string[] {
  const out = new Set<string>();
  for (const [, cue] of pairs(CUES as Record<string, Cue>)) for (const id of cue.ids) out.add(`rbxassetid://${id}`);
  const list: string[] = [];
  for (const id of out) list.push(id);
  return list;
}
