/**
 * The practice yard (AAA audit 12.16): a corner of the farm high over the map, one for each player
 * learning. Every player's own screen builds theirs (client/yard.ts); the server only puts their
 * animal in it. A player there is still "in the lobby" as far as the match is concerned.
 */
/** On the player while they're in the yard: which plot is theirs, from 1. */
export const YARD_ATTR = 'Training';

const PLOT = 900;
const ROW = 8;
export const YARD_Y = 3400;
/** Degrees the yard is turned, so the low sun is behind you: the same as the film set's. */
export const YARD_TURN = -35;

/** The middle of a plot's yard. The film set (client/showfarm.ts) has the corner at 0, 0. */
export function plotAt(plot: number): { x: number; y: number; z: number } {
  const i = math.max(0, math.floor(plot) - 1);
  return { x: ((i % ROW) + 1) * PLOT, y: YARD_Y, z: math.floor(i / ROW) * PLOT };
}

/** The lowest plot nobody has. */
export function freePlot(taken: number[]): number {
  let n = 1;
  while (taken.includes(n)) n++;
  return n;
}

/** Where things stand, in the yard's own frame: you come in at the front and run towards -Z. */
export const YARD = {
  start: { x: 0, z: 34 },
  /** Run here first. */
  light: { x: 0, z: 18 },
  /** The row of bales to hop. */
  hay: { x: 0, z: -12, w: 32, h: 2.7 },
  /** The stack to fly up. */
  stack: { x: 0, z: -34, w: 14, d: 10, h: 13.5 },
  /** The scarecrows: the first on its own, then the pair. */
  crows: [{ x: 0, z: -62 }, { x: -13, z: -76 }, { x: 13, z: -78 }],
  barn: { x: 0, z: -92 },
  /** The hedge nobody can pass: how far it runs to each side, and front to back. */
  half: 56,
  front: 42,
  back: -100,
  top: 70,
} as const;

/** A scarecrow's health: a couple of good shots, so it feels like a win (12.16). */
export const CROW_HEALTH = 70;

/** What a hit takes off a scarecrow. A weapon made to heal still knocks straw out of it. */
export function strawDamage(direct: number, share: number): number {
  return math.max(12, direct) * math.clamp(share, 0.2, 1);
}
