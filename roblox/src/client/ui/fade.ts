import { Players } from '@rbxts/services';
import { inYard } from '../yardStatus';
import type { HudContext } from './context';
import { C, LAYER, TYPE, make, screen, title } from './style';

/**
 * The one change of picture on the way into a match (John, Dec 2026: the old way had a card and a
 * camera flight, "too busy and chaotic"). The screen goes dark as you press PLAY, or as the next farm
 * starts to go up, and comes back once you are standing where you will really start, with the
 * ground under you. Nothing is on it, unless it takes long enough to wonder.
 */
const player = Players.LocalPlayer;
/** Seconds to go dark, and to come back. */
export const DARKEN = 0.25;
const LIGHTEN = 0.45;
/** Dark at least this long, so a quick start isn't a blink; and at most, whatever is missing. */
const LEAST = 0.6;
const MOST = 8;
/** Wait this long after your body for the farm in front of you as well as the ground you're on. */
const AHEAD = 1.8;
/** Words come up after this long in the dark. */
const WORDS_AFTER = 3;

const asked = { at: -math.huge };
/** PLAY was pressed: dark from now, ahead of the server's answer. */
export function darken(): void {
  asked.at = os.clock();
}

export class Fade {
  private readonly canvas = screen('Fade', LAYER.fade, true);
  // Twice the screen, to the very edges of any shape of it.
  private readonly sheet = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 1, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromScale(2, 2), Visible: false, Active: true }, this.canvas);
  private readonly words = title(this.canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(600, 30), Text: 'Getting the farm ready...', TextScaled: false, TextSize: TYPE.heading, TextColor3: C.cream, Visible: false, ZIndex: 2 });
  private on = false;
  private since = 0;
  private builtAt = 0;
  private body?: Model;
  private bodyAt = 0;

  /** `back` gives the camera to the player's own animal. */
  constructor(private readonly back: () => void) {}

  step(ctx: HudContext, building: boolean, lobby: boolean, dt: number, grounded: () => boolean, ahead: () => boolean): void {
    const now = os.clock();
    if (ctx.character !== this.body) {
      this.body = ctx.character;
      this.bodyAt = now;
    }
    // Until the server has let you in (or never answers).
    const pressed = now - asked.at < 0.5 || (now - asked.at < 5 && player.GetAttribute('InLobby') === true);
    const away = !pressed && (lobby || player.GetAttribute('InLobby') === true || inYard());
    if (building) this.builtAt = now;
    if (!this.on && (pressed || building) && !away) {
      this.on = true;
      this.since = now;
    } else if (this.on && now - this.since > LEAST && (away || (!building && this.arrived(ctx, now, grounded, ahead)))) {
      this.on = false;
      asked.at = -math.huge;
      if (!away) this.back();
    }
    const t = this.sheet.BackgroundTransparency;
    this.sheet.BackgroundTransparency = math.clamp(t + (this.on ? -dt / DARKEN : dt / LIGHTEN), 0, 1);
    this.sheet.Visible = this.sheet.BackgroundTransparency < 1;
    this.words.Visible = this.on && now - this.since > WORDS_AFTER;
  }

  /** You are where you start: a body made since the dark came down, its ground under it. */
  private arrived(ctx: HudContext, now: number, grounded: () => boolean, ahead: () => boolean): boolean {
    const from = math.max(this.since, this.builtAt);
    if (now - from > MOST) return true;
    if (ctx.phase === 'ended') return false;
    // Nobody to be this match: straight to watching it.
    if (player.GetAttribute('Spectating') === true || (ctx.phase === 'live' && !ctx.alive && now - from > 2)) return true;
    if (!ctx.alive || !ctx.root || this.bodyAt < this.since || now - this.bodyAt < 0.35) return false;
    return ctx.character?.GetAttribute('Animal') !== undefined && grounded() && (now - this.bodyAt > AHEAD || ahead());
  }
}
