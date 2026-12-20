import { RunService, SoundService, Workspace } from '@rbxts/services';
import { VOICES } from 'shared/lines';
import { Allowance } from 'shared/mix';
import { VOICE_FILES } from 'shared/voicefiles';
import { busLevel, masterLevel } from './sound';

/**
 * Words spoken by Roblox's own text to speech (AAA audit 11.6 to 11.9): the announcer, flat in both
 * ears, and Violet and Flint, from where they stand. Each line is asked for once and kept, so it
 * plays at once from then on. Roblox limits how many new lines a game may ask for, so the usual ones
 * are fetched quietly a few at a time (warm) and a line that isn't ready in time is simply not said:
 * the words on screen always carry the news by themselves. A line with a recording (shared/voicefiles.ts)
 * plays that instead, which costs none of the allowance, and falls back to speech if it won't load.
 */
export type VoiceName = keyof typeof VOICES;

interface Line {
  tts: AudioTextToSpeech | AudioPlayer;
  wire: Wire;
  state: 'new' | 'loading' | 'ready' | 'failed';
  /** Tries that didn't work. */
  misses: number;
  /** Its loudness before the settings. */
  vol: number;
  voice: VoiceName;
  /** Where it's coming from, while it plays there. */
  mouth?: AudioEmitter;
  spot?: Attachment;
}

const GROUP = 'CluckVoice';
const lines = new Map<string, Line>();
const allowance = new Allowance();
let shelf: Folder | undefined;
let speaker: AudioDeviceOutput | undefined;

function setUp(): Folder {
  if (shelf) return shelf;
  shelf = new Instance('Folder');
  shelf.Name = 'CluckSpeech';
  speaker = new Instance('AudioDeviceOutput');
  speaker.Parent = shelf;
  // Ears on the camera, for the heroes' voices only.
  const ears = new Instance('AudioListener');
  ears.Name = 'CluckEars';
  ears.AudioInteractionGroup = GROUP;
  const wire = new Instance('Wire');
  wire.SourceInstance = ears;
  wire.TargetInstance = speaker;
  wire.Parent = shelf;
  const seat = () => (ears.Parent = Workspace.CurrentCamera);
  seat();
  Workspace.GetPropertyChangedSignal('CurrentCamera').Connect(seat);
  shelf.Parent = SoundService;
  // The volume settings reach a line while it is being said, too.
  RunService.Heartbeat.Connect(() => {
    for (const [, l] of lines) if (l.tts.IsPlaying) l.tts.Volume = loudness(l);
  });
  return shelf;
}

function loudness(l: Line): number {
  return l.vol * masterLevel() * busLevel(l.voice === 'host' ? 'announcer' : 'voice');
}

/** Lines whose recording wouldn't load, spoken from then on. */
const broken = new Set<string>();

function recorded(id: number): AudioPlayer {
  const p = new Instance('AudioPlayer');
  p.Asset = `rbxassetid://${id}`;
  return p;
}

function spoken(text: string, v: (typeof VOICES)[VoiceName]): AudioTextToSpeech {
  const tts = new Instance('AudioTextToSpeech');
  tts.Text = text;
  tts.VoiceId = v.id;
  tts.Pitch = v.pitch;
  tts.Speed = v.speed;
  // The rest of the game is in English, so this is too.
  tts.AutoLocalize = false;
  return tts;
}

function lineFor(voice: VoiceName, text: string): Line {
  const key = `${voice} ${text}`;
  let l = lines.get(key);
  if (l) return l;
  const home = setUp();
  const v = VOICES[voice];
  const file = broken.has(key) ? undefined : VOICE_FILES[key];
  const tts = file !== undefined ? recorded(file) : spoken(text, v);
  tts.Parent = home;
  const wire = new Instance('Wire');
  wire.SourceInstance = tts;
  wire.TargetInstance = speaker;
  wire.Parent = tts;
  // The pilot is on the radio: thin, boxy and a little crunchy (zombie plan 4.08).
  if (v.radio === true) {
    const eq = new Instance('AudioEqualizer');
    eq.LowGain = -40;
    eq.MidGain = 4;
    eq.HighGain = -30;
    eq.MidRange = new NumberRange(500, 3200);
    eq.Parent = tts;
    const crunch = new Instance('AudioDistortion');
    crunch.Level = 0.35;
    crunch.Parent = tts;
    wire.TargetInstance = eq;
    const a = new Instance('Wire');
    a.SourceInstance = eq;
    a.TargetInstance = crunch;
    a.Parent = tts;
    const out = new Instance('Wire');
    out.SourceInstance = crunch;
    out.TargetInstance = speaker;
    out.Parent = tts;
    l = { tts, wire: out, state: 'new', misses: 0, vol: 1, voice };
  } else l = { tts, wire, state: 'new', misses: 0, vol: 1, voice };
  lines.set(key, l);
  const line = l;
  if (tts.IsA('AudioPlayer')) tts.Ended.Connect(() => hush(line));
  else tts.Ended.Connect(() => hush(line));
  return l;
}

/** It has been said: take down where it came from. */
function hush(l: Line): void {
  l.mouth?.Destroy();
  l.spot?.Destroy();
  l.mouth = undefined;
  l.spot = undefined;
}

/** A recording: wait a few seconds for it, and give the line over to speech if it never comes. */
function loadFile(l: Line, player: AudioPlayer): boolean {
  if (l.state === 'loading') return false;
  l.state = 'loading';
  const until_ = os.clock() + 5;
  while (!player.IsReady && os.clock() < until_) task.wait(0.1);
  if (player.IsReady) {
    l.state = 'ready';
    return true;
  }
  l.state = 'failed';
  for (const [key, line] of lines)
    if (line === l) {
      broken.add(key);
      lines.delete(key);
      break;
    }
  player.Destroy();
  return false;
}

/** Ask for a line, keeping `spare` of the allowance back. Yields; true once it can be played. */
function load(l: Line, spare: number): boolean {
  if (l.state === 'ready') return true;
  const player = l.tts;
  if (player.IsA('AudioPlayer')) return loadFile(l, player);
  if (l.state === 'loading' || l.misses >= 2 || !allowance.take(os.clock(), spare)) return false;
  l.state = 'loading';
  const [ok, got] = pcall(() => player.LoadAsync());
  const good = ok && got === Enum.AssetFetchStatus.Success;
  l.state = good ? 'ready' : 'failed';
  if (!good) l.misses++;
  return good;
}

export interface SayOpts {
  /** Where from: somebody's body, or a spot. Leave out for flat in both ears. */
  at?: BasePart | Vector3;
  vol?: number;
  /** Seconds it's still worth saying, if it has to be fetched first. 0: only if it's ready. */
  wait?: number;
  /** Called as it starts, with how long it lasts. */
  started?: (seconds: number) => void;
  /** Called if it isn't going to be said. */
  missed?: () => void;
}

/** Say something. Skipped rather than late. */
export function say(voice: VoiceName, text: string, opts: SayOpts = {}): void {
  const l = lineFor(voice, text);
  const asked = os.clock();
  const go = () => {
    if (l.tts.IsPlaying) return opts.missed?.();
    hush(l);
    l.vol = opts.vol ?? 1;
    const at = opts.at;
    if (at !== undefined) {
      const mouth = new Instance('AudioEmitter');
      mouth.AudioInteractionGroup = GROUP;
      mouth.SetDistanceAttenuation(new Map([[0, 1], [18, 1], [50, 0.45], [110, 0]]) as never);
      if (typeIs(at, 'Vector3')) {
        const spot = new Instance('Attachment');
        spot.WorldPosition = at;
        spot.Parent = Workspace.Terrain;
        l.spot = spot;
        mouth.Parent = spot;
      } else mouth.Parent = at;
      l.mouth = mouth;
    }
    l.wire.TargetInstance = l.mouth ?? speaker;
    l.tts.Volume = loudness(l);
    l.tts.TimePosition = 0;
    if (l.tts.IsA('AudioPlayer')) l.tts.Play();
    else l.tts.Play();
    opts.started?.(l.tts.TimeLength);
  };
  if (l.state === 'ready') return go();
  if ((opts.wait ?? 0) <= 0) return opts.missed?.();
  task.spawn(() => {
    if (load(l, 0) && os.clock() - asked <= (opts.wait ?? 0)) go();
    else opts.missed?.();
  });
}

/** Whether a line can be said this moment. */
export function ready(voice: VoiceName, text: string): boolean {
  return lines.get(`${voice} ${text}`)?.state === 'ready';
}

/** Fetch these quietly, first things first, whenever there is allowance to spare. Yields until they're done. */
export function warm(list: () => [VoiceName, string] | undefined): void {
  while (true) {
    const want = list();
    if (!want) return;
    load(lineFor(want[0], want[1]), 2);
    task.wait(2);
  }
}

/** Whether fetching a line is still worth trying. */
export function wanting(voice: VoiceName, text: string): boolean {
  const l = lines.get(`${voice} ${text}`);
  return l === undefined || (l.state !== 'ready' && l.state !== 'loading' && l.misses < 2);
}
