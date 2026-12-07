import { INPUT_FRAME_BYTES, readInput, writeInput, type InputFrame } from '../movement/input.js';

/**
 * Binary input packet (client to server, 60 per second). Snapshots (server to
 * client) are in snapshot.ts. Everything else stays JSON (protocol.ts): it is
 * rare, and readable logs are worth more there.
 */

export const BIN_INPUT = 1;

export interface InputPacket {
  /** Client clock (ms, wraps at 2^32) when sent. */
  clientTime: number;
  /** Newest snapshot tick the client has received (round-trip estimate on the server). */
  lastSnapshotTick: number;
  /** Server tick the client was looking at for remote players (lag compensation). */
  viewTick: number;
  /** Oldest first: the newest frame plus redundant copies. */
  frames: InputFrame[];
}

export function encodeInput(p: InputPacket): ArrayBuffer {
  const buf = new ArrayBuffer(1 + 4 + 4 + 8 + 1 + p.frames.length * INPUT_FRAME_BYTES);
  const v = new DataView(buf);
  v.setUint8(0, BIN_INPUT);
  v.setUint32(1, p.clientTime >>> 0, true);
  v.setUint32(5, p.lastSnapshotTick >>> 0, true);
  v.setFloat64(9, p.viewTick, true);
  v.setUint8(17, p.frames.length);
  p.frames.forEach((f, i) => writeInput(v, 18 + i * INPUT_FRAME_BYTES, f));
  return buf;
}

/** Decode a client input packet; null if malformed (never trust the client). */
export function decodeInput(buf: ArrayBuffer | Uint8Array, maxFrames: number): InputPacket | null {
  const v = view(buf);
  if (v.byteLength < 18 || v.getUint8(0) !== BIN_INPUT) return null;
  const n = v.getUint8(17);
  if (n === 0 || n > maxFrames || v.byteLength !== 18 + n * INPUT_FRAME_BYTES) return null;
  const viewTick = v.getFloat64(9, true);
  if (!Number.isFinite(viewTick)) return null;
  const frames: InputFrame[] = [];
  for (let i = 0; i < n; i++) frames.push(readInput(v, 18 + i * INPUT_FRAME_BYTES));
  return {
    clientTime: v.getUint32(1, true),
    lastSnapshotTick: v.getUint32(5, true),
    viewTick,
    frames,
  };
}

function view(buf: ArrayBuffer | Uint8Array): DataView {
  return buf instanceof Uint8Array
    ? new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    : new DataView(buf);
}
