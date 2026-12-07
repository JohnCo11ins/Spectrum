/** FNV-1a 32-bit checksum over the raw bytes of a typed array. */
export function fnv1a(data: ArrayBufferView): number {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i]!;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export const toHex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');
