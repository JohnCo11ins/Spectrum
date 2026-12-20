/**
 * Recorded voice lines, by who says it and the exact words ("host Double cluck!"), as audio asset ids.
 * A line listed here plays its recording (client/speech.ts); one that isn't, or whose recording won't
 * load, is spoken by Roblox's text to speech. Empty until the cast is recorded and John has approved
 * uploading it.
 */
export const VOICE_FILES: Readonly<Record<string, number>> = {};
