import {
  Btn,
  quantizeAxis,
  quantizePitch,
  quantizeYaw,
  withSlot,
  type InputFrame,
} from '@spectrum/core';

/**
 * Keyboard and mouse state, sampled into one InputFrame per 60 Hz tick.
 *
 * Default bindings (GDD section 5): WASD move, mouse look, Space ski (hold),
 * Right mouse or Left Shift jet, C jump, Left mouse fire, E use, 1/2 or the
 * mouse wheel pick a weapon (the slot travels in every input frame).
 */
export class Controls {
  yaw = 0;
  pitch = 0;
  sensitivity = 0.0022;
  /** Selected loadout slot. */
  slot = 0;
  slotCount = 2;
  /** Edge-triggered actions (respawn, view toggles) read and cleared by the game. */
  readonly pressed = new Set<string>();
  private keys = new Set<string>();
  private mouse = 0;
  private seq = 0;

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
      if (this.locked) this.mouse |= 1 << e.button;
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
      this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - e.movementY * this.sensitivity));
    });
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** Take an edge-triggered key press (true once per press). */
  take(code: string): boolean {
    return this.pressed.delete(code);
  }

  held(code: string): boolean {
    return this.keys.has(code);
  }

  /** Build the next input frame. With the mouse released, only the view is sent. */
  sample(idle = false): InputFrame {
    const k = this.keys;
    const active = this.locked && !idle;
    let mx = 0;
    let my = 0;
    let b = 0;
    if (active) {
      if (k.has('KeyW')) my += 1;
      if (k.has('KeyS')) my -= 1;
      if (k.has('KeyD')) mx += 1;
      if (k.has('KeyA')) mx -= 1;
      if (k.has('Space')) b |= Btn.Ski;
      if (k.has('ShiftLeft') || this.mouse & 4) b |= Btn.Jet;
      if (k.has('KeyC')) b |= Btn.Jump;
      if (this.mouse & 1) b |= Btn.Fire;
      if (k.has('KeyE')) b |= Btn.Use;
      for (let i = 0; i < this.slotCount; i++) if (k.has(`Digit${i + 1}`)) this.slot = i;
    }
    const len = Math.hypot(mx, my) || 1;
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
