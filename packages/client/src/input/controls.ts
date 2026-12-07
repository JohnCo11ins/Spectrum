import {
  Btn,
  quantizeAxis,
  quantizePitch,
  quantizeYaw,
  withSlot,
  type InputFrame,
} from '@spectrum/core';
import { DEFAULT_BINDINGS, type Action, type Bindings } from './bindings.js';

/**
 * Keyboard and mouse state, sampled into one InputFrame per 60 Hz tick.
 *
 * Default bindings (GDD section 5): WASD move, mouse look, Space ski (hold),
 * Right mouse or Left Shift jet, C jump, Left mouse fire, G or middle mouse
 * grenade, E use, 1-4 or the mouse wheel pick a weapon (the slot travels in
 * every input frame).
 *
 * Controller (standard mapping, GDD section 7): left stick move, right stick
 * look, A ski (hold), B jump, LT jet, RT fire, RB grenade, LB deploy, X use,
 * Y next weapon, Start loadout menu, Back scoreboard, d-pad and A/B in menus. Button presses
 * arrive as edge-triggered codes like `Pad0` (button 0) in `pressed`.
 */
/** D-pad buttons for actions with no other controller button (W3C standard mapping). */
const PAD_ACTIONS: Partial<Record<Action, string>> = {
  quickChat: 'Pad12',
  ping: 'Pad14',
  map: 'Pad15',
};

export class Controls {
  yaw = 0;
  pitch = 0;
  sensitivity = 0.0022;
  /** Mouse Y inverted (Settings). */
  invertY = false;
  /** Selected loadout slot. */
  slot = 0;
  slotCount = 2;
  /** Edge-triggered actions (respawn, view toggles) read and cleared by the game. */
  readonly pressed = new Set<string>();
  private keys = new Set<string>();
  private mouse = 0;
  private seq = 0;
  /** Controller state (null: none connected). */
  private pad: { move: [number, number]; buttons: number; held: boolean[] } | null = null;
  padSensitivity = 3.2;
  /** True while a controller was the last device used (menus show pad glyphs). */
  usingPad = false;
  /** Key bindings (Settings → Key bindings). */
  bindings: Bindings = DEFAULT_BINDINGS;
  /**
   * Aim assist for controllers: while it returns a slowdown (0 to 1) the right stick turns
   * that much slower (the crosshair "sticks" near a target). Only set in controller pools.
   */
  aimFriction: (() => number) | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    addEventListener('keydown', (e) => {
      if (isTyping(e)) return;
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (this.locked && (e.code === 'Space' || e.code.startsWith('Arrow'))) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
      this.mouse = 0;
    });
    addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      this.mouse |= 1 << e.button;
      this.pressed.add(`Mouse${e.button}`);
    });
    addEventListener('mouseup', (e) => (this.mouse &= ~(1 << e.button)));
    addEventListener('contextmenu', (e) => this.locked && e.preventDefault());
    addEventListener('wheel', (e) => {
      if (!this.locked || e.deltaY === 0) return;
      this.slot = (this.slot + (e.deltaY > 0 ? 1 : this.slotCount - 1)) % this.slotCount;
    });
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * this.sensitivity;
      this.pitch = Math.max(
        -1.55,
        Math.min(1.55, this.pitch - e.movementY * this.sensitivity * (this.invertY ? -1 : 1)),
      );
    });
  }

  /**
   * Read the first connected controller (call once per frame). Looks with the
   * right stick, and turns button presses into edge codes for the game.
   */
  pollPad(dt: number, menuOpen: boolean): void {
    const gp = navigator.getGamepads?.().find((g) => g && g.mapping === 'standard') ?? null;
    if (!gp) {
      this.pad = null;
      return;
    }
    const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
    const held = gp.buttons.map((b) => b.pressed);
    const prev = this.pad?.held ?? [];
    held.forEach((h, i) => {
      if (h && !prev[i]) {
        this.pressed.add(`Pad${i}`);
        this.usingPad = true;
      }
    });
    const lx = dz(gp.axes[0] ?? 0);
    const ly = dz(gp.axes[1] ?? 0);
    const rx = dz(gp.axes[2] ?? 0);
    const ry = dz(gp.axes[3] ?? 0);
    if (lx || ly || rx || ry) this.usingPad = true;
    let b = 0;
    if (!menuOpen) {
      // Cubic response curve: fine aim near the centre, fast turns at the edge.
      const slow = 1 - Math.min(0.6, Math.max(0, this.aimFriction?.() ?? 0));
      this.yaw -= rx * rx * rx * this.padSensitivity * dt * 1.6 * slow;
      this.pitch = Math.max(
        -1.55,
        Math.min(1.55, this.pitch - ry * ry * ry * this.padSensitivity * dt * slow),
      );
      if (held[0]) b |= Btn.Ski;
      if (held[1]) b |= Btn.Jump;
      if (held[6] || (gp.buttons[6]?.value ?? 0) > 0.3) b |= Btn.Jet;
      if (held[7] || (gp.buttons[7]?.value ?? 0) > 0.3) b |= Btn.Fire;
      if (held[5]) b |= Btn.AltFire;
      if (held[2]) b |= Btn.Use;
      if (held[3] && !prev[3]) this.slot = (this.slot + 1) % this.slotCount;
    }
    this.pad = { move: menuOpen ? [0, 0] : [lx, -ly], buttons: b, held };
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** An action's key or button is held right now. */
  down(a: Action): boolean {
    for (const c of this.bindings[a]) {
      if (c.startsWith('Mouse')) {
        if (this.mouse & (1 << Number(c.slice(5)))) return true;
      } else if (this.keys.has(c)) return true;
    }
    return false;
  }

  /** Take an edge-triggered press of an action's key (true once per press). */
  takeAction(a: Action): boolean {
    let hit = false;
    // Controller: the D-pad does team communication (standard mapping 12-15).
    const pad = PAD_ACTIONS[a];
    if (pad && this.pressed.delete(pad)) hit = true;
    for (const c of this.bindings[a]) if (this.pressed.delete(c)) hit = true;
    return hit;
  }

  /** Take an edge-triggered key press (true once per press). */
  take(code: string): boolean {
    return this.pressed.delete(code);
  }

  /** A controller button held right now (standard mapping index). */
  padHeld(i: number): boolean {
    return this.pad?.held[i] ?? false;
  }

  held(code: string): boolean {
    return this.keys.has(code);
  }

  /** Build the next input frame. With the mouse released, only the view is sent. */
  sample(idle = false): InputFrame {
    const pad = idle ? null : this.pad;
    const active = (this.locked || pad !== null) && !idle;
    let mx = 0;
    let my = 0;
    let b = 0;
    if (active) {
      if (this.down('forward')) my += 1;
      if (this.down('back')) my -= 1;
      if (this.down('right')) mx += 1;
      if (this.down('left')) mx -= 1;
      if (this.down('ski')) b |= Btn.Ski;
      if (this.down('jet')) b |= Btn.Jet;
      if (this.down('jump')) b |= Btn.Jump;
      if (this.down('fire')) b |= Btn.Fire;
      if (this.down('use')) b |= Btn.Use;
      if (this.down('grenade')) b |= Btn.AltFire;
      const slots: Action[] = ['weapon1', 'weapon2', 'weapon3', 'weapon4'];
      for (let i = 0; i < Math.min(this.slotCount, 4); i++) if (this.down(slots[i]!)) this.slot = i;
    }
    if (pad) {
      mx += pad.move[0];
      my += pad.move[1];
      b |= pad.buttons;
    }
    if (!this.locked && !pad) {
      mx = 0;
      my = 0;
      b = 0;
    }
    const len = Math.max(1, Math.hypot(mx, my));
    this.seq = (this.seq + 1) & 0xffff;
    return {
      seq: this.seq,
      moveX: quantizeAxis(mx / len),
      moveY: quantizeAxis(my / len),
      buttons: withSlot(b, this.slot),
      yaw: quantizeYaw(this.yaw),
      pitch: quantizePitch(this.pitch),
    };
  }
}

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
}
