import { Debris, SoundService, TweenService, Workspace } from '@rbxts/services';

/**
 * The game's sound: one catalogue of cues and the player that sounds them.
 *
 * Every sound is a studio recording from Roblox's licensed sound-effects library (Pro Sound
 * Effects) or Roblox's own interface set, so nothing needs uploading and every one plays in any
 * game. A cue lists a few takes; each play picks one it didn't just use, nudges the pitch a little
 * and, for long recordings, starts at a random point and stops after a slice, so the hundredth
 * footstep or shot doesn't sound like a copy of the first.
 *
 * Sounds go through three groups that the settings menu turns up and down: effects (weapons,
 * hits, movement, the world's events), interface (menus, the HUD, round news) and ambience (the
 * farm, weather and wildlife). A soft compressor on the effects keeps big explosions from
 * swamping everything else. World sounds are placed in 3D, fade with distance and lose their top
 * end far away, the way a far bang sounds dull; ones too far to hear aren't played at all.
 */

/** 'alert' is the match-start sting, last-minute and sudden-death music, kept apart from the lobby tune (UX audit C20). */
export type Bus = 'sfx' | 'ui' | 'amb' | 'music' | 'alert';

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
  hurt: { ids: [9113487341, 9113487470], vol: 0.6, pitch: [0.95, 1.1], bus: 'ui', gap: 0.12 },
  hurtChicken: { ids: [9112824481, 9112824496], vol: 0.6, pitch: [1.25, 1.4], range: 120, slice: [1, 30, 0.45], gap: 0.5 },
  hurtPig: { ids: [9117351896, 9117357588, 9117344600], vol: 0.6, pitch: [1, 1.15], range: 120, gap: 0.5 },
  hurtCow: { ids: [9113630137, 9113629819], vol: 0.6, pitch: [1, 1.1], range: 120, gap: 0.5 },
  // Knocked out (John, Dec 2026): a rooster's crow, a pig's squeal and a big moo, never a person's "oof".
  koChicken: { ids: [118653062220935], vol: 1, pitch: [1, 1.08], range: 240, with: ['poof'] },
  koPig: { ids: [9117369876, 9117370072, 9117370040], vol: 1, pitch: [1, 1.08], range: 240, with: ['poof'] },
  koCow: { ids: [9113628951, 9113626094, 9113626093], vol: 1.1, pitch: [0.95, 1.02], range: 280, slice: [0, 0, 2.6], with: ['bell'] },
  // Violet: placeholder thuds until her own voice lines are picked (no animal cries for her).
  hurtViolet: { ids: [9113487341, 9113487470], vol: 0.6, pitch: [1.05, 1.2], range: 120, gap: 0.5 },
  koViolet: { ids: [9120728815, 9120729007], vol: 0.9, pitch: [1, 1.1], range: 240, with: ['poof'] },
  // Flint: the same placeholders, lower.
  hurtFlint: { ids: [9113487341, 9113487470], vol: 0.55, pitch: [0.8, 0.9], range: 120, gap: 0.5 },
  koFlint: { ids: [9120728815, 9120729007], vol: 0.9, pitch: [0.8, 0.88], range: 240, with: ['poof'] },
  // Picked in the lobby: a short, calm take, never the hurt one. Violet and Flint gear up until they have voices.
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
  win: { ids: [9114898444, 9114898328], vol: 0.75, bus: 'ui', with: ['cheer'] },
  lose: { ids: [9119198150, 9119197913], vol: 0.6, bus: 'ui' },
  // Nobody won: one plain toll of the farm bell.
  draw: { ids: [9125934750], vol: 0.6, pitch: [0.9, 0.9], bus: 'ui' },
  planeHum: { ids: [9116930239], vol: 0.6, range: 900 },
  twister: { ids: [9113732197], vol: 0.9, range: 700 },

  // ------------------------------------------------------------------ interface
  hover: { ids: [10066931761, 10066936758, 10066942189], vol: 0.25, bus: 'ui', gap: 0.05 },
  click: { ids: [10066968815], vol: 0.45, bus: 'ui', gap: 0.05 },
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


const groups = new Map<Bus, SoundGroup>();
/** The sound group for a bus (client/music.ts plays its own looped tracks through 'music'). */
export function group(bus: Bus): SoundGroup {
  let g = groups.get(bus);
  if (g) return g;
  g = new Instance('SoundGroup');
  g.Name = bus === 'sfx' ? 'CluckEffects' : bus === 'ui' ? 'CluckInterface' : bus === 'music' ? 'CluckMusic' : bus === 'alert' ? 'CluckAlerts' : 'CluckAmbience';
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
  g.Parent = SoundService;
  groups.set(bus, g);
  return g;
}

/** Set a group's volume (0..1, from the settings menu). */
export function setBusVolume(bus: Bus, v: number): void {
  group(bus).Volume = math.clamp(v, 0, 1);
}

const last = new Map<string, number>();
const lastTake = new Map<string, number>();
const playing = new Map<string, Sound[]>();
let master = 1;

/** Mute everything for a moment (the cinema intro, for one). 0..1. */
export function setMaster(v: number): void {
  master = v;
}

function soundFor(name: CueName, cue: Cue, vol: number, pitch: number | undefined): Sound {
  const s = new Instance('Sound');
  s.Name = name;
  let i = math.random(1, cue.ids.size()) - 1;
  if (cue.ids.size() > 1 && i === lastTake.get(name)) i = (i + 1) % cue.ids.size();
  lastTake.set(name, i);
  s.SoundId = `rbxassetid://${cue.ids[i]}`;
  s.SetAttribute('Gain', cue.vol * (GAIN[cue.ids[i]] ?? 1));
  s.Volume = cue.vol * (GAIN[cue.ids[i]] ?? 1) * vol * master;
  const [lo, hi] = cue.pitch ?? [0.97, 1.03];
  s.PlaybackSpeed = pitch ?? lo + math.random() * (hi - lo);
  s.SoundGroup = group(cue.bus ?? 'sfx');
  const range = cue.range ?? 180;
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
}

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

/** Sound a cue once. Returns the Sound, or undefined if it was skipped (too far, too soon). */
export function play(name: CueName, opts: PlayOpts = {}): Sound | undefined {
  const cue: Cue = CUES[name];
  const now = os.clock();
  if (now - (last.get(name) ?? -1) < (cue.gap ?? 0.03)) return undefined;
  let where: Vector3 | undefined;
  if (opts.at !== undefined) {
    where = typeIs(opts.at, 'Vector3') ? opts.at : opts.at.IsA('Attachment') ? opts.at.WorldPosition : opts.at.Position;
    const ear = listener();
    if (ear && ear.sub(where).Magnitude > (cue.range ?? 180)) return undefined;
  }
  last.set(name, now);
  const words = CAPTIONS[name];
  if (words !== undefined && captionHook.fn) captionHook.fn(words, where);
  const heard = HEARD[name];
  if (heard !== undefined && where && heardHook.fn) heardHook.fn(heard, where, 1 - math.min(1, (listener()?.sub(where).Magnitude ?? 0) / (cue.range ?? 180)));
  const s = soundFor(name, cue, opts.vol ?? 1, opts.pitch);
  // Far bangs sound dull: the air takes the top off.
  const ear = listener();
  if (where && ear) {
    const far = ear.sub(where).Magnitude / (cue.range ?? 180);
    if (far > 0.35) {
      const eq = new Instance('EqualizerSoundEffect');
      eq.HighGain = -math.clamp((far - 0.35) * 30, 0, 18);
      eq.MidGain = -math.clamp((far - 0.35) * 8, 0, 5);
      eq.LowGain = 0;
      eq.Parent = s;
    }
  }
  const slice = cue.slice;
  const life = (slice ? slice[2] : 8) / s.PlaybackSpeed + 0.5;
  if (opts.at === undefined) s.Parent = group(cue.bus ?? 'sfx');
  else if (typeIs(opts.at, 'Vector3')) s.Parent = pin(opts.at, life);
  else s.Parent = opts.at;
  if (slice) {
    s.TimePosition = slice[0] + math.random() * (slice[1] - slice[0]);
    task.delay(math.max(0, slice[2] / s.PlaybackSpeed - 0.15), () => {
      if (s.Parent) TweenService.Create(s, new TweenInfo(0.15), { Volume: 0 }).Play();
    });
  }
  s.Play();
  // Voice limit: the oldest of this cue gives way.
  const list = playing.get(name) ?? [];
  list.push(s);
  while (list.size() > (cue.voices ?? 4)) {
    const old = list.shift();
    if (old && old.Parent) old.Destroy();
  }
  playing.set(name, list);
  s.Ended.Connect(() => {
    const i = list.indexOf(s);
    if (i >= 0) list.remove(i);
  });
  Debris.AddItem(s, slice ? life : 12);
  for (const other of cue.with ?? []) play(other as CueName, { ...opts, pitch: undefined });
  return s;
}

/**
 * A looping sound to steer: set its level (0..1) and pitch each frame; it starts when the level
 * rises above nothing and stops when it falls back, so idle loops cost nothing.
 */
export class Loop {
  readonly sound: Sound;
  private level = 0;
  constructor(
    name: CueName,
    parent?: Instance,
    private readonly fadeRate = 8,
  ) {
    const cue: Cue = CUES[name];
    this.sound = soundFor(name, cue, 1, 1);
    this.sound.Looped = true;
    this.sound.Volume = 0;
    // A random start so two of the same loop never play in step.
    this.sound.TimePosition = math.random() * 10;
    this.sound.Parent = parent ?? group(cue.bus ?? 'sfx');
    this.base = this.sound.GetAttribute('Gain') as number;
    this.heard = HEARD[name];
    this.range = cue.range ?? 180;
  }
  private readonly heard?: HeardKind;
  private readonly range: number;
  private toldAt = 0;
  private readonly base: number;

  /** Ease toward `level` (0..1) with pitch `pitch`. */
  set(level: number, dt: number, pitch?: number): void {
    this.level += (level - this.level) * math.min(1, dt * this.fadeRate);
    if (this.level < 0.005 && level <= 0) this.level = 0;
    const v = this.base * this.level * master;
    if (v > 0 && !this.sound.IsPlaying) this.sound.Play();
    else if (v <= 0 && this.sound.IsPlaying) this.sound.Stop();
    this.sound.Volume = v;
    // A jetpack running: told a few times a second while it can be heard.
    if (this.heard !== undefined && v > 0 && this.level > 0.15 && heardHook.fn && os.clock() - this.toldAt > 0.3) {
      this.toldAt = os.clock();
      const on = this.sound.Parent;
      const at = on?.IsA('Attachment') ? on.WorldPosition : on?.IsA('BasePart') ? on.Position : undefined;
      const ear = listener();
      const far = at && ear ? ear.sub(at).Magnitude / this.range : 1;
      if (at && far < 1) heardHook.fn(this.heard, at, 1 - far);
    }
    if (pitch !== undefined) this.sound.PlaybackSpeed = pitch;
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
