/**
 * The lobby song: "Banjo Beat", made for Cluckstorm. It starts on the loading screen and plays
 * through the lobby (hero, mode and Locker), then fades out when a match goes live
 * (client/music.ts). It sits in ReplicatedFirst and imports nothing, so the loading screen can
 * start it before the rest of the game arrives.
 */
export const LOBBY_SONG = 125839469162309;
/** The Sound's name in SoundService, so client/music.ts carries on with the same one. */
export const LOBBY_SONG_NAME = 'MusicLobby';
/** How loud it plays before the player's settings arrive. */
export const LOBBY_SONG_LEVEL = 0.45;
