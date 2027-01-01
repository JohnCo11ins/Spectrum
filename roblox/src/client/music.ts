import { Players, ReplicatedStorage, RunService, SoundService, TweenService } from '@rbxts/services';
import { CARRYING_ATTR } from 'shared/flag';
import { HILL_CONTESTED } from 'shared/hill';
import { MODES, type ModeId } from 'shared/modes';
import { LOBBY_SONG, LOBBY_SONG_LEVEL, LOBBY_SONG_NAME } from 'first/song';
import { matchState } from 'shared/net';
import { moveStatus } from './controller';
import { fightHeat, group, play } from './sound';
import { moodNow } from './modes/mood';
import { playerSettings } from './settings';
import { toNextBar, type Beat } from 'shared/mix';

/**
 * Music (launch phase 7, items 138, 139 and 142).
 *
 * - The lobby plays "Banjo Beat" (first/song.ts), made for the game: from the first load
 *   through the lobby menu, fading out once PLAY is pressed. The tense track is from Roblox's
 *   licensed music library (APMOfficial on the Creator Store), cleared for any game.
 * - A match starts with a short sting (the matchSting cue in sound.ts) and a quiet pulse for the
 *   rush to the fight; after that the farm's own sounds carry the match, with a quiet track for
 *   the moments that matter (MOMENTS below): a close finish, the egg on the move, the twister
 *   closing, being knocked out, and a driving track for the last minute.
 * It all goes through the Music volume in settings. Also here: the low-fuel beep while the
 * jetpack is nearly empty.
 */
const LOBBY = LOBBY_SONG; // "Banjo Beat", 106 s

/**
 * Quiet underscore for the big moments of a match, all from the same family of pulsing pursuit
 * cues as the last-minute track (APMOfficial, licensed for any game). Most of a match is left to
 * the farm's own sounds; these only come in when something is at stake, and only one at a time,
 * the most pressing first. `beat` is each track's tempo and first bar, measured from its waveform;
 * the two without one have no clear beat, so they simply fade.
 */
type Moment = 'final' | 'storm' | 'tight' | 'down' | 'opening' | 'fight' | 'build' | 'rush';
const MOMENTS: Record<Moment, { id: number; level: number; alert?: boolean; beat?: Beat }> = {
  /** The last minute, sudden death and the twister's last circle. */
  final: { id: 9040214529, level: 0.5, alert: true }, // "Pulsing Pursuit (a 60)", 60 s
  /** The twister closing in (battle royales). */
  storm: { id: 137942516335104, level: 0.34, beat: { bpm: 179.75, first: 0.28 } }, // "High Stakes Pursuit - 60 - Pulse Only"
  /** The egg is being carried, the hill is fought over, or the score is close late on. */
  tight: { id: 135420350721657, level: 0.3, beat: { bpm: 128, first: 0.045 } }, // "Stealthy Pursuit Underscore Pulse Only", 191 s
  /** Knocked out: waiting to come back, or watching. */
  down: { id: 93503739011564, level: 0.24, beat: { bpm: 179.75, first: 1.285 } }, // "Grave Pursuit Underscore Pulse Only", 164 s
  /** The first 40 seconds after GO, the rush to the fight. */
  opening: { id: 9040211223, level: 0.3 }, // "Pulsing Pursuit (b)", 111 s
  /** A fight close by and nothing more pressing: barely there, and louder the hotter it gets (AAA audit 11.12). */
  fight: { id: 135420350721657, level: 0.16, beat: { bpm: 128, first: 0.045 } },
  /** Last Chopper Out: something is climbing the hill. Swells slowly until they break from the trees... */
  build: { id: 135420350721657, level: 0.32, beat: { bpm: 128, first: 0.045 } },
  /** ...and this hits, until the wave is nearly done. */
  rush: { id: 137942516335104, level: 0.36, beat: { bpm: 179.75, first: 0.28 } },
};
/** How hot a fight has to be for its music to come in, and how far it has to cool to go. */
const HOT = 0.35;
const COOL = 0.08;
const OPENING_SECONDS = 40;
/** Seconds the build takes to swell. */
const SWELL = 13;
const LEVEL = { lobby: LOBBY_SONG_LEVEL };

function track(id: number, name: string): Sound {
  const s = new Instance('Sound');
  s.Name = name;
  s.SoundId = `rbxassetid://${id}`;
  s.Looped = true;
  s.Volume = 0;
  s.SoundGroup = group('music');
  s.Parent = group('music');
  return s;
}

export function startMusic(): void {
  const state = matchState();
  const player = Players.LocalPlayer;
  // The song first/loading.client.ts started, carried on without a restart.
  const started = SoundService.FindFirstChild(LOBBY_SONG_NAME);
  const lobby = started?.IsA('Sound') ? started : track(LOBBY, 'MusicLobby');
  lobby.SoundGroup = group('music');
  lobby.Parent = group('music');
  const moments = new Map<Moment, Sound>();
  for (const [name, m] of pairs(MOMENTS)) {
    const s = track(m.id, `Music_${name}`);
    // The last minute is a warning as much as music: its own volume (UX audit C20).
    if (m.alert) {
      s.SoundGroup = group('alert');
      s.Parent = group('alert');
    }
    moments.set(name, s);
  }
  let want: 'lobby' | Moment | 'none' = lobby.IsPlaying ? 'lobby' : 'none';
  let liveSince = 0;
  let phase = state.GetAttribute('phase');
  let clock = 0;
  let beepAt = 0;

  /** What the match is going through right now, most pressing first. */
  const moment = (): Moment | 'none' => {
    const left = (state.GetAttribute('timeLeft') as number | undefined) ?? 999;
    // Bad Egg is a game of listening: music only while getting ready and for the last of the fuse.
    if (state.GetAttribute('mode') === 'bad_egg') {
      const stage = state.GetAttribute('badStage');
      return stage === 'ready' ? 'opening' : stage === 'planted' && left <= 10 ? 'final' : 'none';
    }
    if (state.GetAttribute('zoneFinal') === true || state.GetAttribute('overtime') === true || left <= 60) return 'final';
    if (state.GetAttribute('zoneClosing') === true) return 'storm';
    const hum = player.Character?.FindFirstChildOfClass('Humanoid');
    if (!hum || hum.Health <= 0 || player.GetAttribute('Spectating') === true) return 'down';
    if (state.GetAttribute('mode') === 'zombie_survival') {
      // Quiet between waves, so the quiet means something.
      const mood = moodNow();
      return mood === 'build' || mood === 'rush' ? mood : 'none';
    }
    if (tight()) return 'tight';
    if (os.clock() - liveSince < OPENING_SECONDS) return 'opening';
    if (playerSettings().fightMusic && fightHeat() > (want === 'fight' ? COOL : HOT)) return 'fight';
    return 'none';
  };
  /** Something is at stake: the egg on the move, the hill fought over, or a close score late on. */
  const tight = () => {
    for (const p of Players.GetPlayers()) if (p.GetAttribute(CARRYING_ATTR) === true) return true;
    const ai = ReplicatedStorage.FindFirstChild('AI');
    if (ai) for (const card of ai.GetChildren()) if (card.GetAttribute(CARRYING_ATTR) === true) return true;
    if (state.GetAttribute('hillHolder') === HILL_CONTESTED) return true;
    const mode = state.GetAttribute('mode') as ModeId | undefined;
    const def = mode !== undefined ? MODES[mode] : undefined;
    const scores = ((state.GetAttribute('scores') as string | undefined) ?? '').split(',').map((x) => tonumber(x) ?? 0);
    if (def && def.teams === 2 && def.scoreLimit > 0 && scores.size() === 2) {
      const [a, b] = [scores[0], scores[1]];
      return math.max(a, b) >= def.scoreLimit * 0.6 && math.abs(a - b) <= math.max(1, def.scoreLimit * 0.1);
    }
    return false;
  };

  // Fading in quickly at first and out slowly at first, so the two together stay as loud through the
  // change instead of dipping in the middle.
  const fade = (s: Sound, to: number, secs = to > 0 ? 1.8 : 2.2) => {
    if (to > 0 && !s.IsPlaying) s.Play();
    TweenService.Create(s, new TweenInfo(secs, Enum.EasingStyle.Sine, to > 0 ? Enum.EasingDirection.Out : Enum.EasingDirection.In), { Volume: to }).Play();
    if (to === 0) task.delay(secs + 0.1, () => s.Volume === 0 && s.Stop());
  };
  /** Each change counts up, so one still waiting for its bar gives way to the next. */
  let change = 0;
  /**
   * From one track to another of the family: wait for the bar line, then cross over quickly with the
   * new one starting on a bar of its own, so the beat never stumbles (AAA audit 11.13).
   */
  const onTheBar = (from: Sound, a: Beat, to: Sound, b: Beat, level: number): void => {
    const mine = change;
    task.delay(toNextBar(a, from.TimePosition) / from.PlaybackSpeed, () => {
      if (mine !== change) return;
      if (!to.IsPlaying) {
        to.Play();
        to.TimePosition = b.first;
      }
      fade(to, level, 0.25);
      fade(from, 0, 0.5);
    });
  };

  RunService.Heartbeat.Connect((dt) => {
    // Low fuel: thrusting with under a fifth of the tank left.
    const share = moveStatus.energy / math.max(moveStatus.maxEnergy, 1e-3);
    if (moveStatus.thrusting && !moveStatus.overheated && share < 0.2 && os.clock() > beepAt) {
      beepAt = os.clock() + 0.45;
      play('fuelLow');
    }

    clock += dt;
    if (clock < 0.25) return;
    clock = 0;
    const now = state.GetAttribute('phase');
    if (now === 'live' && phase !== 'live') {
      play('matchSting');
      liveSince = os.clock();
    }
    phase = now;
    // The lobby song plays only in the lobby menu: pressing PLAY fades it out, whatever the
    // match is doing. In a live match, the most pressing moment's track, or nothing.
    const target = player.GetAttribute('InLobby') === true ? 'lobby' : now === 'live' ? moment() : 'none';
    if (target === 'fight') {
      const s = moments.get('fight')!;
      // It swells and sinks with the fight while it plays.
      if (want === 'fight') TweenService.Create(s, new TweenInfo(0.8), { Volume: MOMENTS.fight.level * math.clamp(0.4 + fightHeat() * 0.8, 0, 1) }).Play();
    }
    if (target === want) return;
    const was = want;
    want = target;
    change++;
    const old = was !== 'lobby' && was !== 'none' ? moments.get(was) : undefined;
    const beatWas = was !== 'lobby' && was !== 'none' ? MOMENTS[was].beat : undefined;
    const coming = want !== 'lobby' && want !== 'none' ? moments.get(want) : undefined;
    const beatNext = want !== 'lobby' && want !== 'none' ? MOMENTS[want].beat : undefined;
    // The rush doesn't wait for a bar: it lands with the first of them out of the trees.
    const hit = was === 'build' && want === 'rush';
    const bars = !hit && old !== undefined && old.IsPlaying && beatWas !== undefined && coming !== undefined && beatNext !== undefined;
    fade(lobby, want === 'lobby' ? LEVEL.lobby : 0);
    for (const [name, s] of moments) {
      if (bars && (s === old || s === coming)) continue;
      if (want !== name) fade(s, 0, hit ? 0.4 : undefined);
      else if (name === 'rush') {
        if (!s.IsPlaying) {
          s.Play();
          s.TimePosition = MOMENTS.rush.beat!.first;
        }
        fade(s, MOMENTS.rush.level, hit ? 0.1 : undefined);
      } else fade(s, MOMENTS[name].level * (name === 'fight' ? 0.5 : 1), name === 'build' ? SWELL : undefined);
    }
    if (bars && old && coming && beatWas && beatNext) onTheBar(old, beatWas, coming, beatNext, MOMENTS[want as Moment].level);
  });
}
