import type { TouchButton } from './settings';

/**
 * Teaching a new player (AAA audit 12.14 to 12.16): the steps, what each one says, and when one is
 * really done. client/ui/coach.ts draws them, in the practice yard and in a first match.
 */
export type CoachInput = 'keys' | 'pad' | 'touch';
export type StepId = 'move' | 'jump' | 'jet' | 'aim' | 'fire' | 'reload' | 'switch' | 'ability' | 'slide' | 'more' | 'barn';

/** In a match: the moves a first fight needs (UX audit O7 to O9, C1). */
export const MATCH_STEPS: readonly StepId[] = ['move', 'jump', 'jet', 'aim', 'fire', 'reload', 'switch', 'ability', 'slide'];
/** On foot in the city (Bad Egg): no jetpack, and the roll has a hint of its own. */
export const STREET_STEPS: readonly StepId[] = ['move', 'jump', 'aim', 'fire', 'reload', 'switch', 'ability'];
/** Through the practice yard, in the order the yard is laid out. */
export const YARD_STEPS: readonly StepId[] = ['move', 'slide', 'jump', 'jet', 'aim', 'fire', 'reload', 'switch', 'more', 'ability', 'barn'];

/** The touch button each step needs. */
const STEP_BUTTON: Partial<Record<StepId, TouchButton>> = { jump: 'jet', jet: 'jet', aim: 'aim', fire: 'fire', reload: 'reload', switch: 'cycle', ability: 'ability', slide: 'slide' };
/** Where a touch button is: on the screen, in the drawer behind MORE, or nowhere. */
export type TouchWhere = 'screen' | 'drawer' | 'nowhere';
export function stepWhere(id: StepId, where: (b: TouchButton) => TouchWhere): TouchWhere {
  const b = STEP_BUTTON[id];
  return b === undefined ? 'screen' : where(b);
}
/**
 * The steps worth teaching on a touch screen: only buttons the player can reach. Reloading happens
 * by itself and sliding is an extra, so neither sends a new player into the drawer.
 */
export function touchSteps(all: readonly StepId[], where: (b: TouchButton) => TouchWhere): StepId[] {
  return all.filter((id) => {
    const at = stepWhere(id, where);
    return at === 'screen' || (at === 'drawer' && id !== 'reload' && id !== 'slide');
  });
}

/** The most words a step may say. */
export const STEP_WORDS = 6;

/** What a step says. `full`: the magazine is full, so there is nothing to reload yet. */
export function stepText(id: StepId, i: CoachInput, yard: boolean, full = false, drawer = false, healer = false): string {
  const t = i === 'touch';
  if (healer && id === 'aim') return t ? (drawer ? 'Tap MORE, then HEAL' : 'Tap HEAL to heal friends') : 'Press to heal friends';
  if (t && drawer && id === 'switch') return 'Tap MORE, then SWAP';
  if (t && drawer && id === 'ability') return 'Tap MORE, then ABILITY';
  if (t && drawer && id === 'aim') return 'Tap MORE, then AIM';
  if (id === 'move') return yard ? (t ? 'Drag here: run to the light' : 'Run to the light') : t ? 'Drag here to move' : i === 'pad' ? 'Left stick to move' : 'Move with W A S D';
  if (id === 'slide') return t ? 'Run, then hold SLIDE' : 'Run, then hold to slide';
  if (id === 'jump') return yard ? (t ? 'Tap JET to hop the hay' : 'Tap to hop the hay') : t ? 'Tap JET to jump' : 'Tap to jump';
  if (id === 'jet') return yard ? (t ? 'Hold JET: fly up there' : 'Hold to fly up there') : t ? 'Hold JET to fly' : 'Hold to fly';
  if (id === 'aim') return t ? 'Tap AIM to look closer' : 'Hold to aim';
  if (id === 'fire') return yard ? (t ? 'Hold FIRE: hit the scarecrow' : 'Shoot the scarecrow') : t ? 'Hold FIRE to shoot' : 'Press to shoot';
  if (id === 'reload') return full ? 'Shoot first, then reload' : t ? 'Tap RELOAD' : 'Press to reload';
  if (id === 'switch') return t ? 'Tap SWAP to change weapon' : 'Press to change weapon';
  if (id === 'ability') return t ? 'Tap for your hero’s power' : 'Press for your hero’s power';
  if (id === 'more') return 'Knock down the other two';
  return 'Run to the barn';
}

/** What the player is doing this frame. The counts only ever go up. */
export interface Doings {
  moving: boolean;
  airborne: boolean;
  jetting: boolean;
  aiming: boolean;
  sliding: boolean;
  fires: number;
  reloads: number;
  swaps: number;
  casts: number;
  /** Heals thrown, for a hero with a heal on the aim button; undefined for everyone else. */
  heals?: number;
}

const MOVE_FOR = 0.8;
const JET_FOR = 0.3;

/**
 * Watches for one step's action, and only counts one begun after the step came up (12.15): a
 * reload already going, or a slide under way, is not the one being asked for.
 */
export class StepWatch {
  private was?: Doings;
  private ready = false;
  private held = 0;

  constructor(readonly id: StepId) {}

  step(now: Doings, dt: number): boolean {
    const was = this.was ?? now;
    this.was = was;
    const id = this.id;
    if (id === 'fire') return now.fires > was.fires;
    if (now.heals !== undefined) {
      if (id === 'aim') return now.heals > (was.heals ?? now.heals);
      // Nothing she has to reload, and her heal has a button: no need to teach the swap.
      if (id === 'reload' || id === 'switch') return true;
    }
    if (id === 'reload') return now.reloads > was.reloads;
    if (id === 'switch') return now.swaps > was.swaps;
    if (id === 'ability') return now.casts > was.casts;
    if (id === 'more' || id === 'barn') return false;
    if (id === 'move') {
      if (now.moving) this.held += dt;
      return this.held >= MOVE_FOR;
    }
    const on = id === 'jump' ? now.airborne : id === 'jet' ? now.jetting : id === 'aim' ? now.aiming : now.sliding;
    if (!on) this.ready = true;
    // Let go of a jet to pulse it and the time still adds up.
    if (!on || !this.ready) return false;
    this.held += dt;
    return id !== 'jet' || this.held >= JET_FOR;
  }
}
