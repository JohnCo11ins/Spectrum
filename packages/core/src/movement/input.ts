import { TAU, PI, HALF_PI } from '../math/dmath.js';

/**
 * One tick of player input. This exact struct is what the client sends to the
 * server every tick (Sprint 3), so every field is quantised: the client must
 * simulate with the quantised values too, or prediction drifts from the server.
 */
export interface InputFrame {
  /** Sequence number, wraps at 65536. */
  seq: number;
  /** Strafe axis, -127 (left) .. 127 (right). */
  moveX: number;
  /** Forward axis, -127 (back) .. 127 (forward). */
  moveY: number;
  /** Button bitfield, see Btn. */
  buttons: number;
  /** View yaw quantised to 0..65535 over a full turn. */
  yaw: number;
  /** View pitch quantised to -32767..32767 over -90..90 degrees. */
  pitch: number;
}

export const Btn = {
  Jump: 1,
  Ski: 2,
  Jet: 4,
  Fire: 8,
  AltFire: 16,
  Use: 32,
} as const;

/** Bits 6-7 of `buttons` select the loadout slot (0-3). */
export const SLOT_SHIFT = 6;
export const inputSlot = (buttons: number): number => (buttons >> SLOT_SHIFT) & 3;
export const withSlot = (buttons: number, slot: number): number =>
  (buttons & 0x3f) | ((slot & 3) << SLOT_SHIFT);

export const INPUT_FRAME_BYTES = 9;

export function emptyInput(seq = 0): InputFrame {
  return { seq, moveX: 0, moveY: 0, buttons: 0, yaw: 0, pitch: 0 };
}

export const quantizeAxis = (v: number): number =>
  Math.max(-127, Math.min(127, Math.round(v * 127)));

export function quantizeYaw(rad: number): number {
  let t = (rad % TAU) / TAU;
  if (t < 0) t += 1;
  return Math.round(t * 65536) & 0xffff;
}

export const dequantizeYaw = (q: number): number => (q / 65536) * TAU;

export function quantizePitch(rad: number): number {
  return Math.max(-32767, Math.min(32767, Math.round((rad / HALF_PI) * 32767)));
}

export const dequantizePitch = (q: number): number => (q / 32767) * HALF_PI;

/** Pack into 9 bytes: seq u16, moveX i8, moveY i8, buttons u8, yaw u16, pitch i16 (little endian). */
export function writeInput(view: DataView, offset: number, f: InputFrame): void {
  view.setUint16(offset, f.seq & 0xffff, true);
  view.setInt8(offset + 2, f.moveX);
  view.setInt8(offset + 3, f.moveY);
  view.setUint8(offset + 4, f.buttons & 0xff);
  view.setUint16(offset + 5, f.yaw & 0xffff, true);
  view.setInt16(offset + 7, f.pitch, true);
}

export function readInput(view: DataView, offset: number): InputFrame {
  return {
    seq: view.getUint16(offset, true),
    moveX: view.getInt8(offset + 2),
    moveY: view.getInt8(offset + 3),
    buttons: view.getUint8(offset + 4),
    yaw: view.getUint16(offset + 5, true),
    pitch: view.getInt16(offset + 7, true),
  };
}

/** True if `a` is newer than `b` with 16-bit wraparound. */
export function seqNewer(a: number, b: number): boolean {
  const d = (a - b) & 0xffff;
  return d !== 0 && d < 0x8000;
}

/** Validate an untrusted input frame (from the network). */
export function isValidInput(f: unknown): f is InputFrame {
  if (typeof f !== 'object' || f === null) return false;
  const o = f as Record<string, unknown>;
  const int = (v: unknown, lo: number, hi: number) =>
    Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
  return (
    int(o.seq, 0, 65535) &&
    int(o.moveX, -127, 127) &&
    int(o.moveY, -127, 127) &&
    int(o.buttons, 0, 255) &&
    int(o.yaw, 0, 65535) &&
    int(o.pitch, -32767, 32767)
  );
}

export { PI };
