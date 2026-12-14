import { Players, RunService, SoundService, TweenService } from '@rbxts/services';
import { LOBBY_SONG, LOBBY_SONG_LEVEL, LOBBY_SONG_NAME } from 'first/song';
import { matchState } from 'shared/net';
import { moveStatus } from './controller';
import { group, play } from './sound';

/**
 * Music (launch phase 7, items 138, 139 and 142).
 *
 * - The lobby plays "Banjo Beat" (first/song.ts), made for the game: from the loading screen
 *   through the lobby menu, fading out once PLAY is pressed. The tense track is from Roblox's
 *   licensed music library (APMOfficial on the Creator Store), cleared for any game.
 * - A match starts with a short sting (the matchSting cue in sound.ts); then the music steps
 *   back and the farm's own sounds carry the match.
 * - The last minute, the twister's final circle and sudden death bring in a driving, tense
 *   track, so everyone feels the end coming.
 * It all goes through the Music volume in settings. Also here: the low-fuel beep while the
 * jetpack is nearly empty.
 */
const LOBBY = LOBBY_SONG; // "Banjo Beat", 106 s
const TENSE = 9040214529; // "Pulsing Pursuit (a 60)", 60 s
const LEVEL = { lobby: LOBBY_SONG_LEVEL, tense: 0.5 };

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
  // The song the loading screen started, carried on without a restart.
  const started = SoundService.FindFirstChild(LOBBY_SONG_NAME);
  const lobby = started?.IsA('Sound') ? started : track(LOBBY, 'MusicLobby');
  lobby.SoundGroup = group('music');
  lobby.Parent = group('music');
  const tense = track(TENSE, 'MusicTense');
  // The last minute is a warning as much as music: its own volume (UX audit C20).
  tense.SoundGroup = group('alert');
  tense.Parent = group('alert');
  let want: 'lobby' | 'tense' | 'none' = lobby.IsPlaying ? 'lobby' : 'none';
  let phase = state.GetAttribute('phase');
  let clock = 0;
  let beepAt = 0;

  const fade = (s: Sound, to: number) => {
    if (to > 0 && !s.IsPlaying) s.Play();
    TweenService.Create(s, new TweenInfo(to > 0 ? 1.5 : 2.5), { Volume: to }).Play();
    if (to === 0) task.delay(2.6, () => s.Volume === 0 && s.Stop());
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
    if (now === 'live' && phase !== 'live') play('matchSting');
    phase = now;
    const inLobby = player.GetAttribute('InLobby') === true;
    const left = (state.GetAttribute('timeLeft') as number | undefined) ?? 999;
    const ending = state.GetAttribute('zoneFinal') === true || state.GetAttribute('overtime') === true || left <= 60;
    // The lobby song plays only in the lobby menu: pressing PLAY fades it out, whatever the
    // match is doing. The tense track still comes in for the last minute of a live match.
    const target = inLobby ? 'lobby' : now === 'live' && ending ? 'tense' : 'none';
    if (target === want) return;
    want = target;
    fade(lobby, want === 'lobby' ? LEVEL.lobby : 0);
    fade(tense, want === 'tense' ? LEVEL.tense : 0);
  });
}
