/**
 * The lobby song: "Banjo Beat", made for Cluckstorm. It starts as the game loads and plays
 * through the lobby (hero, mode and Locker), then fades out once PLAY is pressed
 * (client/music.ts). It sits in ReplicatedFirst and imports nothing, so the loader can
 * start it before the rest of the game arrives.
 */
export const LOBBY_SONG = 125839469162309;
/** The Sound's name in SoundService, so client/music.ts carries on with the same one. */
export const LOBBY_SONG_NAME = 'MusicLobby';
/** How loud it plays before the player's settings arrive. */
export const LOBBY_SONG_LEVEL = 0.45;
