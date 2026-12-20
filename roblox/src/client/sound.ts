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
}

const C = <T extends Record<string, Cue>>(t: T) => t;

/** The catalogue. Where each cue is sounded: client/sfx.ts lists the events. */
export const CUES = C({
  // ------------------------------------------------------------------ weapons: firing
  fireEgg: { ids: [9114659666], vol: 0.9, pitch: [0.95, 1.08], range: 260, with: ['fireEggJuice'] },
  fireEggJuice: { ids: [9120629110, 9120629100, 9120629317], vol: 0.6, pitch: [0.9, 1.1], range: 160 },
  fireCorn: { ids: [9113051158, 9113050965, 9113050770, 9113051164], vol: 0.55, pitch: [1.15, 1.35], range: 220, voices: 6 },
  fireThresher: { ids: [9116341553, 9116347612], vol: 0.6, pitch: [1.05, 1.2], range: 260, voices: 6, gap: 0.02 },
  spinThresher: { ids: [9117882503], vol: 0.5, range: 120 },
  fireRail: { ids: [9116236630, 9116235979, 9116233551], vol: 0.85, pitch: [0.95, 1.05], range: 320 },
  fireTurnip: { ids: [9120006280, 9120007971, 9120009750], vol: 0.8, pitch: [0.95, 1.1], range: 260 },
  lockOn: { ids: [9117060347], vol: 0.45, pitch: [1.2, 1.2], bus: 'ui' },
  // A Turnip Seeker chasing you: a soft, low rocket whoosh rather than a beep.
  seekerWarn: { ids: [9120006280, 9120007971, 9120009750], vol: 0.22, pitch: [0.7, 0.78], bus: 'ui', gap: 0.6 },
  fireLob: { ids: [9114659666], vol: 0.85, pitch: [0.78, 0.86], range: 240 },
  bounceLob: { ids: [9118729926, 9118730532, 9118730507], vol: 0.6, pitch: [0.55, 0.7], range: 120 },
  fireThump: { ids: [9125698534], vol: 1, pitch: [0.92, 1.02], range: 360 },
  fireChili: { ids: [9116225257], vol: 0.6, pitch: [1.1, 1.25], range: 240, with: ['fireChiliSizzle'] },
  fireChiliSizzle: { ids: [9119165650, 9119166424], vol: 0.45, pitch: [1, 1.15], range: 140 },
  firePip: { ids: [9119135796, 9119135785, 9119134978], vol: 0.7, pitch: [1.05, 1.2], range: 220 },
  fireZap: { ids: [9114277757, 9114277402, 9114277338], vol: 0.75, pitch: [0.95, 1.1], range: 200, with: ['fireZapBuzz'] },
  fireZapBuzz: { ids: [9113414621], vol: 0.4, pitch: [1.1, 1.3], range: 100, slice: [0, 1.5, 0.6] },
  firePatch: { ids: [9120562421, 9120563732], vol: 0.45, pitch: [0.95, 1.1], range: 120, gap: 0.12 },
  fireHay: { ids: [9112913564, 9112913483], vol: 0.9, pitch: [0.95, 1.05], range: 280 },
  dryFire: { ids: [9117048600, 9117048602], vol: 0.5, pitch: [1.1, 1.2], bus: 'ui', gap: 0.25 },
  swap: { ids: [9114702107], vol: 0.45, pitch: [1, 1.15], bus: 'ui', gap: 0.08 },
  // Reloading in three steps, pitched for each weapon by client/reloadsounds.ts (AAA audit 6.10).
  reloadOut: { ids: [9113104176], vol: 0.5, bus: 'ui' },
  reloadIn: { ids: [9114702107], vol: 0.55, bus: 'ui' },
  reloadReady: { ids: [9117396156], vol: 0.5, bus: 'ui' },
  /** What goes in: shells, kernels, water, hay, bees. */
  loadShell: { ids: [9113959343, 9113959332, 9113959071], vol: 0.35, bus: 'ui' },
  loadGrain: { ids: [9118598279, 9118598469, 9118598729], vol: 0.35, bus: 'ui' },
  loadSoft: { ids: [9118686853, 9118688024, 9118686201], vol: 0.5, bus: 'ui' },
  loadHeavy: { ids: [9118729926, 9118730532], vol: 0.4, bus: 'ui' },
  loadWater: { ids: [9125703162, 9125702803], vol: 0.4, bus: 'ui' },
  loadBuzz: { ids: [9113414621], vol: 0.3, bus: 'ui', slice: [0, 1.5, 0.5] },
  // The last quarter of a magazine: a small click over each shot, rising to the last (6.11).
  lastRound: { ids: [9117048600, 9117048602], vol: 0.3, bus: 'ui', gap: 0.05 },
  // Pings (AAA audit 7.16): two low knocks for danger, one clear note for a place, a light chime
  // for something to take, and a soft double for "on my way". Placed the way they lie.
  pingDanger: { ids: [9117060347], vol: 0.6, pitch: [0.78, 0.78], range: 100 },
  pingGo: { ids: [9117060347], vol: 0.5, pitch: [1.5, 1.5], range: 100 },
  pingItem: { ids: [15675043410], vol: 0.5, pitch: [1.6, 1.6], range: 100 },
  pingAnswer: { ids: [15675055424], vol: 0.45, pitch: [1.15, 1.15], bus: 'ui' },
  // A turnip closing in: the beeps come faster as it nears (6.18).
  chaseBeep: { ids: [9117060347], vol: 0.4, bus: 'ui', gap: 0.05 },

  // ------------------------------------------------------------------ weapons: in flight and landing
  flight: { ids: [9125742262], vol: 0.3, range: 70, voices: 8 },
  splatEgg: { ids: [9120572784, 9120572970, 9120572959], vol: 0.85, pitch: [0.9, 1.1], range: 260, voices: 6, with: ['crackEgg', 'boomSmall'] },
  crackEgg: { ids: [9113959343, 9113959332, 9113959071], vol: 0.6, pitch: [0.95, 1.1], range: 120, voices: 6 },
  boomSmall: { ids: [9119236749, 9119236757], vol: 0.6, pitch: [0.9, 1.1], range: 320, voices: 6 },
  boomTurnip: { ids: [9119236749, 9119236757], vol: 0.85, pitch: [0.85, 0.95], range: 360, with: ['dirtBurst'] },
  dirtBurst: { ids: [9114086744], vol: 0.6, pitch: [0.95, 1.1], range: 220 },
  boomPumpkin: { ids: [9114363540, 9114363528], vol: 0.85, pitch: [0.95, 1.05], range: 380, with: ['splatEgg'] },
  boomBig: { ids: [9117876706, 9117876774, 9117876319], vol: 1, pitch: [0.92, 1.02], range: 600, with: ['dirtBurst'] },
  impact: { ids: [9118598279, 9118598469, 9118598729, 9118598470], vol: 0.45, pitch: [0.95, 1.2], range: 90, voices: 8, gap: 0.02 },
  impactWater: { ids: [9125703162, 9125702803, 9125702439], vol: 0.45, pitch: [1.1, 1.3], range: 90, voices: 6 },

  // ------------------------------------------------------------------ combat
  hitConfirm: { ids: [15675059323], vol: 0.55, pitch: [1, 1.08], bus: 'ui', gap: 0.05 },
  // The three kinds of hit (AAA audit 2.3): a tick, a thud and a crackle. Head hits ring a small bell
  // over the top; a shielded animal gives a dull bonk; an assist is a softer knockout sting.
  hitHeavy: { ids: [15675059323], vol: 0.45, pitch: [0.7, 0.74], bus: 'ui', gap: 0.05, with: ['hitThud'] },
  hitThud: { ids: [9120728815, 9120729007], vol: 0.45, pitch: [1.15, 1.3], bus: 'ui', gap: 0.05 },
  hitEnergy: { ids: [15675059323], vol: 0.4, pitch: [1.3, 1.36], bus: 'ui', gap: 0.05, with: ['hitCrackle'] },
  hitCrackle: { ids: [9113414621], vol: 0.35, pitch: [1.9, 2.1], bus: 'ui', slice: [0, 1.5, 0.4], gap: 0.08 },
  hitHead: { ids: [9125934750], vol: 0.6, pitch: [2.3, 2.4], bus: 'ui', slice: [0, 0, 1.1], gap: 0.08 },
  hitShield: { ids: [9118729926, 9118730532], vol: 0.4, pitch: [0.8, 0.88], bus: 'ui', gap: 0.12 },
  assist: { ids: [15675043410], vol: 0.3, pitch: [1.25, 1.25], bus: 'ui', gap: 0.2 },
  bonkSwing: { ids: [9120006280, 9120007971], vol: 0.3, pitch: [1.6, 1.8], bus: 'ui', gap: 0.2 },
  bonkHit: { ids: [9118729926, 9118730532], vol: 0.7, pitch: [1, 1.15], range: 120 },
  // Flung by a blast: a rising whistle under the cry.
  koLaunch: { ids: [9120690417, 9120693293], vol: 0.3, pitch: [1.25, 1.45], range: 160, slice: [0, 0, 1.2] },
  koConfirm: { ids: [15675043410], vol: 0.6, bus: 'ui' },
  // A shot going past your ear (AAA audit 11.19).
  whiz: { ids: [9120006280, 9120007971], vol: 0.75, pitch: [2, 2.35], range: 60, voices: 3, gap: 0.22, slice: [0, 0, 0.5] },
  // Your own heart, nearly out of health (11.11): a low, soft pair of thuds.
  heart: { ids: [9120728815], vol: 0.5, pitch: [0.5, 0.5], bus: 'ui', gap: 0.1 },
  // Under an enemy's ability: a low knock you learn to look up for (11.10).
  foeAbility: { ids: [9120728815, 9120729007], vol: 0.8, pitch: [0.52, 0.56], range: 230, voices: 3, gap: 0.1 },
  // The animals' voices, one short note at a time (client/herovoice.ts strings them together).
  voiceChicken: { ids: [9112824481, 9112824496], vol: 0.7, range: 110, bus: 'voice', slice: [1, 30, 0.3], voices: 6, gap: 0.04 },
  voicePig: { ids: [9117351896, 9117357588, 9117344600], vol: 0.65, range: 110, bus: 'voice', slice: [0, 0, 0.5], tail: 0.1, voices: 5, gap: 0.04 },
  voiceCow: { ids: [9113630137, 9113629819], vol: 0.7, range: 120, bus: 'voice', slice: [0, 0, 1.3], tail: 0.3, voices: 4, gap: 0.04 },
  hurt: { ids: [9113487341, 9113487470], vol: 0.6, pitch: [0.95, 1.1], bus: 'ui', gap: 0.12 },
  hurtChicken: { ids: [9112824481, 9112824496], vol: 0.6, pitch: [1.25, 1.4], range: 120, slice: [1, 30, 0.45], gap: 0.5 },
  hurtPig: { ids: [9117351896, 9117357588, 9117344600], vol: 0.6, pitch: [1, 1.15], range: 120, gap: 0.5 },
  hurtCow: { ids: [9113630137, 9113629819], vol: 0.6, pitch: [1, 1.1], range: 120, gap: 0.5 },
  // Knocked out (John, Dec 2026): a rooster's crow, a pig's squeal and a big moo, never a person's "oof".
  koChicken: { ids: [118653062220935], vol: 1, pitch: [1, 1.08], range: 240, with: ['poof'] },
  koPig: { ids: [9117369876, 9117370072, 9117370040], vol: 1, pitch: [1, 1.08], range: 240, with: ['poof'] },
  koCow: { ids: [9113628951, 9113626094, 9113626093], vol: 1.1, pitch: [0.95, 1.02], range: 280, slice: [0, 0, 2.6], with: ['bell'] },
  // Violet: a soft thud under her own words (client/herovoice.ts), never an animal's cry.
  hurtViolet: { ids: [9113487341, 9113487470], vol: 0.6, pitch: [1.05, 1.2], range: 120, gap: 0.5 },
  koViolet: { ids: [9120728815, 9120729007], vol: 0.9, pitch: [1, 1.1], range: 240, with: ['poof'] },
  // Flint: the same, lower.
  hurtFlint: { ids: [9113487341, 9113487470], vol: 0.55, pitch: [0.8, 0.9], range: 120, gap: 0.5 },
  koFlint: { ids: [9120728815, 9120729007], vol: 0.9, pitch: [0.8, 0.88], range: 240, with: ['poof'] },
  // Picked in the lobby: a short, calm take, never the hurt one. Violet and Flint gear up, and then speak.
  pickChicken: { ids: [9112824481, 9112824496], vol: 0.5, pitch: [1, 1.08], bus: 'ui', slice: [1, 30, 0.9], gap: 0.2 },
  pickPig: { ids: [9117351896, 9117357588, 9117344600], vol: 0.45, pitch: [0.8, 0.86], bus: 'ui', gap: 0.2 },
  pickCow: { ids: [9113630137, 9113629819], vol: 0.5, pitch: [0.84, 0.9], bus: 'ui', gap: 0.2 },
  pickViolet: { ids: [9117396156], vol: 0.55, pitch: [1.12, 1.18], bus: 'ui', gap: 0.2 },
  pickFlint: { ids: [9117396156], vol: 0.55, pitch: [0.84, 0.9], bus: 'ui', gap: 0.2 },
  bell: { ids: [9125934750], vol: 0.6, pitch: [1, 1.05], range: 200 },
  poof: { ids: [9117841338, 9117841516], vol: 0.6, pitch: [0.9, 1.1], range: 160 },
  knockback: { ids: [9120728815, 9120729007], vol: 0.5, pitch: [0.9, 1.05], bus: 'ui', gap: 0.2 },

  // ------------------------------------------------------------------ movement
  stepSoft: { ids: [9118686853, 9118688024, 9118686201, 9118687051, 9118687058], vol: 0.22, pitch: [1.3, 1.6], range: 45, voices: 6, gap: 0.05 },
  stepHoof: { ids: [9113125100], vol: 0.3, pitch: [0.95, 1.15], range: 55, voices: 6, gap: 0.05, slice: [0, 1.6, 0.22] },
  stepSnow: { ids: [9125965053], vol: 0.2, pitch: [1.3, 1.5], range: 45, voices: 6, gap: 0.05 },
  stepWater: { ids: [9125703162, 9125702803, 9125702439, 9125703168], vol: 0.25, pitch: [1.2, 1.4], range: 50, voices: 6, gap: 0.05 },
  land: { ids: [9113480915, 9113470020], vol: 0.55, pitch: [0.95, 1.1], range: 90, gap: 0.15 },
  landWater: { ids: [9120585252], vol: 0.6, pitch: [1, 1.15], range: 120, slice: [0, 0, 1.8] },
  slideDirt: { ids: [9125380617, 9125380604], vol: 0.5, range: 80 },
  slideRock: { ids: [9125883965], vol: 0.45, range: 80 },
  slideWater: { ids: [9120610116], vol: 0.45, range: 80 },
  speedWind: { ids: [9125742262], vol: 0.5, bus: 'sfx' },
  // Finer movement (AAA audit phase 3): leaping out of a slide, a landing timed into one, a pull-up.
  slideLeap: { ids: [9120006280, 9120007971], vol: 0.35, pitch: [1.3, 1.45], range: 90, gap: 0.2 },
  slideLanding: { ids: [9120006280, 9120007971], vol: 0.4, pitch: [0.85, 0.95], range: 90, gap: 0.2, with: ['slideChime'] },
  slideChime: { ids: [9125934750], vol: 0.22, pitch: [1.9, 1.95], bus: 'ui', slice: [0, 0, 0.8], gap: 0.2 },
  climb: { ids: [9113470014, 9113470020], vol: 0.4, pitch: [1, 1.15], range: 70, gap: 0.2 },
  jetFull: { ids: [9114702107], vol: 0.22, pitch: [1.5, 1.5], bus: 'ui', gap: 0.5 },
  jetReady: { ids: [9117396156], vol: 0.5, pitch: [1.3, 1.3], bus: 'ui', gap: 0.5, with: ['slideChime'] },
  // The farm run: each hoop, and the finish.
  hoop: { ids: [9125934750], vol: 0.35, pitch: [1.5, 1.5], bus: 'ui', slice: [0, 0, 1], gap: 0.1 },
  jetIgnite: { ids: [9120006280, 9120007971, 9120009750], vol: 0.55, pitch: [1.1, 1.25], range: 140, gap: 0.2 },
  jetRoar: { ids: [9119414091], vol: 0.6, range: 160 },
  jetFire: { ids: [9112906396], vol: 0.5, range: 110 },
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
  capture: { ids: [9114898840, 9114898444], vol: 0.7, bus: 'ui', with: ['cheer'] },
  cheer: { ids: [9112766176], vol: 0.35, bus: 'ui', slice: [2, 20, 3.5] },
  hillMoves: { ids: [9119627875], vol: 0.45, bus: 'ui', with: ['sweep'] },
  sweep: { ids: [15675046931], vol: 0.5, bus: 'ui' },
  finalCircle: { ids: [9114630316], vol: 0.7, bus: 'ui' },
  golden: { ids: [9126073318, 9126073001], vol: 0.55, bus: 'ui' },
  banner: { ids: [15675043410], vol: 0.45, bus: 'ui', gap: 0.5 },
  streak: { ids: [9116384485, 9116385087], vol: 0.55, bus: 'ui' },
  fireworkRise: { ids: [9120690417, 9120693293], vol: 0.45, pitch: [0.9, 1.1], range: 1500, voices: 6 },
  fireworkPop: { ids: [9117982449, 9117982785, 9117982781], vol: 0.8, pitch: [0.95, 1.1], range: 1500, voices: 6 },
  confettiBoom: { ids: [9117982450], vol: 0.9, bus: 'ui', with: ['cheer'] },
  countTick: { ids: [9117060347, 9117060349], vol: 0.5, bus: 'ui' },
  go: { ids: [9118113825], vol: 0.6, bus: 'ui', with: ['sweep'] },
  clockTick: { ids: [15675032796], vol: 0.4, pitch: [1.25, 1.25], bus: 'ui' },
  // Music (launch phase 7, item 138): a short country flourish as a match starts. Roblox's
  // licensed music library (APMOfficial on the Creator Store), like the tracks in client/music.ts.
  matchSting: { ids: [9045132691], vol: 0.6, bus: 'alert' },
  // The magazine running low (UX audit M7).
  lowAmmo: { ids: [9117060347], vol: 0.3, pitch: [1.45, 1.45], bus: 'ui', gap: 0.6 },
  // The jetpack nearly empty while thrusting (item 142): a quick high beep.
  fuelLow: { ids: [9117060347], vol: 0.35, pitch: [1.7, 1.7], bus: 'ui', gap: 0.45 },
  // The last eight beats of the lobby song, cheers and all; for a loss its quiet opening, slower and
  // lower (AAA audit 11.14).
  win: { ids: [LOBBY_SONG], vol: 0.85, pitch: [1, 1], bus: 'ui', slice: [100.14, 100.14, 5.2], tail: 0.1, with: ['cheer'] },
  lose: { ids: [LOBBY_SONG], vol: 0.6, pitch: [0.84, 0.84], bus: 'ui', slice: [0, 0, 5.14], tail: 1.8 },
  // Nobody won: one plain toll of the farm bell.
  draw: { ids: [9125934750], vol: 0.6, pitch: [0.9, 0.9], bus: 'ui' },
  planeHum: { ids: [9116930239], vol: 0.6, range: 900 },
  twister: { ids: [9113732197], vol: 0.9, range: 700 },

  // ------------------------------------------------------------------ interface
  hover: { ids: [10066931761, 10066936758, 10066942189], vol: 0.25, bus: 'ui', gap: 0.05 },
  click: { ids: [10066968815], vol: 0.45, pitch: [1, 1], bus: 'ui', gap: 0.05 },
  // Going back is the same click, lower and softer; a button that can't be pressed knocks twice (11.18).
  back: { ids: [10066968815], vol: 0.4, pitch: [0.74, 0.74], bus: 'ui', gap: 0.05 },
  cant: { ids: [10066968815], vol: 0.4, pitch: [0.5, 0.5], bus: 'ui', gap: 0.05 },
  equip: { ids: [10066947742], vol: 0.5, bus: 'ui' },
  levelUp: { ids: [9116422213], vol: 0.7, bus: 'ui', with: ['golden'] },
  challenge: { ids: [9125492333, 9125492341], vol: 0.6, bus: 'ui', slice: [0, 0, 2.5] },
  xp: { ids: [15675055424], vol: 0.4, bus: 'ui', gap: 0.08 },
  sackOpen: { ids: [9113260462], vol: 0.6, bus: 'ui' },
  reveal: { ids: [9116384485], vol: 0.7, bus: 'ui', with: ['golden'] },

  // ------------------------------------------------------------------ the world
  thunder: { ids: [9120016037, 9120018172, 9120021540], vol: 0.9, bus: 'amb', pitch: [0.9, 1.05] },
  wings: { ids: [9113444620, 9125386815, 9125386730], vol: 0.55, pitch: [0.95, 1.15], range: 140, voices: 3, gap: 0.3 },
  sheep: { ids: [9119065374, 9119066777, 9119066036, 9119066291], vol: 0.55, pitch: [0.95, 1.1], range: 120, bus: 'amb', voices: 3 },
  goat: { ids: [9113443288, 9113442867, 9113442509], vol: 0.5, pitch: [0.95, 1.1], range: 120, bus: 'amb', voices: 3 },
  duck: { ids: [9126164777, 9126164779], vol: 0.45, pitch: [1, 1.15], range: 110, bus: 'amb', voices: 3 },
  hens: { ids: [9112824481, 9112824496], vol: 0.45, range: 110, bus: 'amb', slice: [0, 30, 4] },
  // ------------------------------------------------------------------ the heroes' abilities
  // Built from recordings already in the game.
  flapDash: { ids: [9113444620, 9125386815, 9125386730], vol: 0.9, pitch: [1.1, 1.25], range: 160, with: ['slideLeap'] },
  mudRush: { ids: [9125703162], vol: 0.9, pitch: [0.8, 0.9], range: 160, with: ['slideLeap'] },
  barnDoor: { ids: [9120728815, 9120729007], vol: 1, pitch: [0.7, 0.78], range: 180, with: ['creak'] },
  barnDoorHit: { ids: [9118729926, 9118730532], vol: 0.5, pitch: [0.6, 0.7], range: 120, gap: 0.08 },
  barnDoorBreak: { ids: [9120728815, 9120729007], vol: 1.1, pitch: [0.9, 1], range: 220, with: ['barnDoorHit'] },
  vanish: { ids: [9117841338, 9117841516], vol: 0.9, pitch: [0.62, 0.7], range: 170, with: ['slideLeap'] },
  vanishEnd: { ids: [9117841338, 9117841516], vol: 0.45, pitch: [1.25, 1.35], range: 100 },
  quickDraw: { ids: [9113104176], vol: 0.9, pitch: [1.35, 1.45], range: 110 },
  heroLock: { ids: [15675043410], vol: 0.6, pitch: [0.8, 0.8], bus: 'ui', with: ['barnDoorHit'] },
  abilityReady: { ids: [15675043410], vol: 0.3, pitch: [1.5, 1.5], bus: 'ui' },
  // Ambience beds (looped, 2D, cross-faded by time of day, weather and season).
  ambDay: { ids: [9112777716], vol: 0.5, bus: 'amb' },
  ambBirds: { ids: [9116969466], vol: 0.35, bus: 'amb' },
  ambNight: { ids: [9112764546], vol: 0.45, bus: 'amb' },
  ambWind: { ids: [9114057104], vol: 0.35, bus: 'amb' },
  ambWinter: { ids: [9113286782], vol: 0.45, bus: 'amb' },
  ambRain: { ids: [9112853422], vol: 0.6, bus: 'amb' },
  ambCreek: { ids: [9119646409], vol: 0.5, bus: 'amb', range: 110 },
  // ------------------------------------------------------------------ Last Chopper Out's hill (plan phase 4)
  // The Rotters are rotten pigs, so their groans are the pigs' own grunts slowed right down.
  rotterGroan: { ids: [9117351896, 9117357588, 9117344600], vol: 0.8, pitch: [0.46, 0.6], range: 280, voices: 6, gap: 0.12 },
  // A long, far moan from down the slope as a wave starts climbing.
  rotterGroanFar: { ids: [9117369876, 9117370072, 9117370040], vol: 0.55, pitch: [0.38, 0.48], range: 600, voices: 3, gap: 0.6 },
  // Something heavy pushing through the trees: twigs snapping, needles shaking, a trunk creaking.
  twigSnap: { ids: [9120801590, 9125993215, 9126242477], vol: 0.35, pitch: [1.5, 1.8], range: 260, voices: 3, gap: 0.4 },
  leafRustle: { ids: [9113470014], vol: 0.7, pitch: [0.55, 0.75], range: 240, voices: 4, gap: 0.2 },
  forestCreak: { ids: [9120839010, 9120839174], vol: 0.5, pitch: [0.5, 0.65], range: 220, bus: 'amb', voices: 2, gap: 1 },
  wingsFar: { ids: [9113444620, 9125386815, 9125386730], vol: 0.75, pitch: [0.85, 1], range: 340, voices: 2, gap: 1 },
  // Flares: the strike as it leaves your hand, and the hiss while it burns (a loop).
  flareThrow: { ids: [9120006280, 9120007971, 9120009750], vol: 0.55, pitch: [1.6, 1.8], range: 140, gap: 0.3 },
  flareBurn: { ids: [9119165650, 9119166424], vol: 0.4, range: 110 },
  // A floodlight shorting out as the fence near it falls.
  floodFlicker: { ids: [9113414621], vol: 0.7, pitch: [0.7, 0.85], range: 320, slice: [0, 1.5, 0.9] },
  floodPop: { ids: [9114619221, 9114619050], vol: 0.6, pitch: [0.65, 0.75], range: 320, slice: [0, 0.4, 0.5] },
  // Each special's own cry (zombie plan 5.12), so you hear it through the crowd, and their moves.
  runnerCry: { ids: [9112824481, 9112824496], vol: 0.6, pitch: [0.7, 0.8], range: 220, slice: [1, 30, 0.4], voices: 3, gap: 0.6 },
  bruteCry: { ids: [9113628951, 9113626094, 9113626093], vol: 0.9, pitch: [0.5, 0.58], range: 360, slice: [0, 0, 1.8], voices: 2, gap: 1.5 },
  climberCry: { ids: [9120839010, 9120839174], vol: 0.6, pitch: [0.75, 0.9], range: 200, voices: 2, gap: 1, with: ['leafRustle'] },
  crowCry: { ids: [9126164777, 9126164779], vol: 0.7, pitch: [0.62, 0.72], range: 300, voices: 3, gap: 0.5 },
  bloaterCry: { ids: [9120572784, 9120572970, 9120572959], vol: 0.45, pitch: [0.35, 0.45], range: 200, voices: 2, gap: 1 },
  honk: { ids: [9126164777, 9126164779], vol: 1.3, pitch: [0.5, 0.56], range: 420, voices: 2, gap: 0.4 },
  spitterCry: { ids: [9112824481, 9112824496], vol: 0.55, pitch: [0.62, 0.7], range: 240, bus: 'sfx', slice: [0, 30, 0.8], voices: 2, gap: 1 },
  boarCry: { ids: [9117369876, 9117370072, 9117370040], vol: 1.3, pitch: [0.3, 0.36], range: 700, voices: 2, gap: 1.5 },
  spitLaunch: { ids: [9120572784, 9120572970, 9120572959], vol: 0.6, pitch: [1.3, 1.5], range: 260, voices: 3, gap: 0.2 },
  spitSplat: { ids: [9120572784, 9120572970, 9120572959], vol: 0.8, pitch: [0.7, 0.8], range: 200, voices: 4 },
  gasPop: { ids: [9119236749, 9119236757], vol: 0.8, pitch: [0.5, 0.6], range: 360, voices: 3, with: ['bloaterCry'] },
  // The rescue pilot's radio: a crackle either side of each line.
  radioStatic: { ids: [9113414621], vol: 0.22, pitch: [1.7, 1.95], bus: 'voice', slice: [0, 1.5, 0.28], gap: 0.1 },
});

export type CueName = keyof typeof CUES;

// ------------------------------------------------------------------ the player

/**
 * Loudness match: each recording's gain so all of them hit the same level before a cue's own
 * volume sets the mix (measured in Studio from each take's loudest moment).
 */
const GAIN: Record<number, number> = {
  10066931761: 5.13, 10066936758: 6, 10066942189: 6, 10066947742: 3.7, 10066968815: 6, 15675032796: 4.55,
  15675043410: 0.67, 15675046931: 1.4, 15675055424: 0.7, 15675059323: 0.7, 15675085146: 1.1, 9112764546: 6,
  9112766176: 2.67, 9112777716: 6, 9112824481: 6, 9112824496: 6, 9112853422: 2.9, 9112906396: 2.82,
  9112913483: 1.53, 9112913564: 1.33, 9113050770: 0.75, 9113050965: 0.56, 9113051158: 0.56, 9113051164: 0.56,
  9113102913: 3.92, 9113104176: 0.41, 9113125100: 5.56, 9113260462: 0.9, 9113286782: 6, 9113414621: 2.22,
  9113442509: 3.57, 9113442867: 4.26, 9113443288: 2.86, 9113444620: 5.56, 9113470014: 0.32, 9113470020: 0.35,
  9113470802: 0.48, 9113480915: 0.78, 9113487341: 0.89, 9113487470: 1.17, 9113626093: 1.01, 9113626094: 1.4,
  9113629819: 2.38, 9113630137: 2.6, 9113732197: 4.65, 9113959071: 3.17, 9113959332: 1.9, 9113959343: 1.61,
  9114057104: 6, 9114086744: 0.38, 9114277338: 1.45, 9114277402: 1.19, 9114277757: 2.35, 9114363528: 0.88,
  9114363540: 0.88, 9114590297: 1.05, 9114591515: 0.3, 9114619050: 4.65, 9114619221: 6, 9114630316: 1.3,
  9114659666: 0.54, 9114702107: 0.55, 9114898328: 2.44, 9114898444: 2.6, 9114898840: 2.47, 9116225257: 1.44,
  9116233551: 0.63, 9116235979: 0.95, 9116236630: 0.69, 9116341553: 5.13, 9116347612: 0.39, 9116384485: 0.41,
  9116385087: 0.77, 9116394545: 6, 9116394876: 5.56, 9116422213: 1.0, 9116930239: 1.69, 9116969466: 6,
  9117048600: 1.04, 9117048602: 1.09, 9117060347: 3.23, 9117060349: 3.23, 9117235033: 1.19, 9117344600: 0.88,
  9117351896: 1.47, 9117357588: 2.25, 9117369876: 1.36, 9117370218: 4.55, 9117370251: 6, 9117396156: 1.71,
  9117841338: 1.16, 9117841516: 1.18, 9117876319: 0.5, 9117876706: 0.55, 9117876774: 0.46, 9117882503: 2.94,
  9117982449: 0.42, 9117982450: 0.37, 9117982781: 0.6, 9117982785: 0.44, 9118113825: 0.92, 9118598279: 0.8,
  9118598469: 0.7, 9118598470: 1.09, 9118598729: 0.61, 9118686201: 6, 9118686853: 6, 9118687051: 6,
  9118687058: 6, 9118688024: 6, 9118729926: 0.57, 9118730507: 2.13, 9118730532: 0.91, 9119065374: 1.23,
  9119066036: 1.0, 9119066291: 1.01, 9119066777: 1.34, 9119134978: 0.45, 9119135785: 0.46, 9119135796: 0.47,
  9119165650: 0.73, 9119166424: 0.97, 9119197913: 6, 9119198150: 3.12, 9119236749: 1.75, 9119236757: 2.35,
  9119414091: 2.15, 9119627875: 5.13, 9119646409: 2.99, 9120006280: 0.73, 9120007971: 0.62, 9120009750: 0.81,
  9120016037: 0.89, 9120018172: 2.02, 9120021540: 0.82, 9120562421: 1.05, 9120563732: 0.85, 9120572784: 2.5,
  9120572959: 1.87, 9120572970: 1.63, 9120585252: 1.07, 9120610116: 1.23, 9120629100: 0.89, 9120629110: 0.89,
  9120629317: 1.16, 9120690417: 4.26, 9120693293: 2.5, 9120704978: 2.86, 9120709477: 1.29, 9120728815: 0.54,
  9120729007: 0.78, 9120801590: 0.44, 9120839010: 6, 9120839174: 6, 9125380604: 6, 9125380617: 6,
  9125386730: 4.35, 9125386815: 4.76, 9125492333: 0.98, 9125492341: 0.99, 9125698534: 0.73, 9125702439: 2.04,
  9125702803: 4.0, 9125703162: 4.76, 9125703168: 6, 9125742262: 2.82, 9125883965: 2.27, 9125934750: 1.79,
  9125965053: 1.25, 9125993215: 0.88, 9126073001: 2.82, 9126073318: 2.2, 9126164777: 1.03, 9126164779: 0.99,
  9126242477: 0.63,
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
    const soft = 1 - 0.3 * faintNow;
    part('rest').Volume = dip.rest.now * soft;
    for (const [bus, g] of groups) {
      const by = bus === 'amb' ? (0.5 + 0.5 * dip.rest.now) * soft * dip.music.now : bus === 'music' ? dip.music.now * (0.6 + 0.4 * dip.rest.now) : 1;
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
  floodFlicker: 'Floodlight failing',
  wingsFar: 'Birds scattering from the trees',
  honk: 'Honker calling the horde',
  boarCry: 'The Old Boar roaring',
  gasPop: 'Bloater burst',
  spitLaunch: 'Spitter spitting',
};
/** Set by ui/captions.ts: shown for each captioned cue, with where it came from if placed. */
export const captionHook: { fn?: (text: string, at?: Vector3) => void } = {};

/** What the sound ring marks (AAA audit 10.15): other people's feet, shots and jetpacks. */
export type HeardKind = 'steps' | 'shot' | 'jet';
const HEARD: Partial<Record<string, HeardKind>> = {
  stepSoft: 'steps', stepHoof: 'steps', stepSnow: 'steps', stepWater: 'steps', jetIgnite: 'jet', jetRoar: 'jet',
  fireEgg: 'shot', fireCorn: 'shot', fireThresher: 'shot', fireRail: 'shot', fireTurnip: 'shot', fireLob: 'shot', fireThump: 'shot',
  fireChili: 'shot', firePip: 'shot', fireZap: 'shot', firePatch: 'shot', fireHay: 'shot',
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
    if (heard === 'steps') out = givesWay(list.map((p) => p.d), d);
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
  if (slice) {
    const tail = cue.tail ?? 0.15;
    s.TimePosition = slice[0] + math.random() * (slice[1] - slice[0]);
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
  // A slice ends by fading, not by reaching the recording's end, so it gives its voice back here.
  if (slice) task.delay(life, gone);
  Debris.AddItem(s, slice ? life : 12);
  for (const other of cue.with ?? []) play(other as CueName, { ...opts, pitch: undefined });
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
    this.sound.Looped = true;
    this.sound.Volume = 0;
    // A random start so two of the same loop never play in step.
    this.sound.TimePosition = math.random() * 10;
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
