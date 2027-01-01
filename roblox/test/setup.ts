// Node stand-ins for the Luau globals the shared rules use under roblox-ts.
// Arrays get `size()` (Luau's #t) in place of `length`.
declare global {
  interface Array<T> {
    size(): number;
    remove(index: number): T | undefined;
  }
}
if (!('size' in Array.prototype)) {
  Object.defineProperty(Array.prototype, 'size', {
    value: function (this: unknown[]) {
      return this.length;
    },
  });
}
if (!('size' in String.prototype)) {
  Object.defineProperty(String.prototype, 'size', {
    value: function (this: string) {
      return this.length;
    },
  });
}
if (!('remove' in Array.prototype)) {
  Object.defineProperty(Array.prototype, 'remove', {
    value: function (this: unknown[], index: number) {
      return this.splice(index, 1)[0];
    },
  });
}
if (!('insert' in Array.prototype)) {
  Object.defineProperty(Array.prototype, 'insert', {
    value: function (this: unknown[], index: number, v: unknown) {
      this.splice(index, 0, v);
    },
  });
}
// Luau's `math` library, as far as the shared rules use it.
const luauMath = {
  pi: Math.PI,
  huge: Infinity,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  sqrt: Math.sqrt,
  exp: Math.exp,
  sin: Math.sin,
  cos: Math.cos,
  atan: Math.atan,
  atan2: Math.atan2,
  sign: Math.sign,
  log: Math.log,
  min: Math.min,
  max: Math.max,
  deg: (r: number) => (r * 180) / Math.PI,
  rad: (d: number) => (d * Math.PI) / 180,
  clamp: (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x)),
};
(globalThis as unknown as { math: typeof luauMath }).math = luauMath;
// What shared/citygate.ts asks: tests run as the published game does, not as Studio.
(globalThis as unknown as { game: unknown }).game = { GetService: () => ({ IsStudio: () => false }) };
// roblox-ts's typeIs, for the Luau types the shared rules check.
(globalThis as unknown as { typeIs: (v: unknown, t: string) => boolean }).typeIs = (v, t) =>
  t === 'table' ? typeof v === 'object' && v !== null : typeof v === t;
export {};
// Luau's pairs over a table, as roblox-ts writes `for (const [k, v] of pairs(t))`.
(globalThis as unknown as { pairs: (t: object) => [string, unknown][] }).pairs = (t) => Object.entries(t);

// Luau's string.upper, under roblox-ts's name for it.
Object.defineProperty(String.prototype, 'upper', { value(this: string) { return this.toUpperCase(); }, configurable: true });

// Luau's string.sub (counted from 1, negatives from the end) and tonumber.
Object.defineProperty(String.prototype, 'sub', {
  value(this: string, i: number, j = -1) {
    const n = this.length;
    const from = i < 0 ? Math.max(n + i, 0) : Math.max(i - 1, 0);
    return this.slice(from, j < 0 ? n + j + 1 : j);
  },
  configurable: true,
});
(globalThis as unknown as { tonumber: (v: unknown) => number | undefined }).tonumber = (v) => {
  const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
  return Number.isNaN(n) ? undefined : n;
};

// Luau's string.lower, find (plain text only) and byte, under roblox-ts's names.
Object.defineProperty(String.prototype, 'lower', { value(this: string) { return this.toLowerCase(); }, configurable: true });
Object.defineProperty(String.prototype, 'find', {
  value(this: string, what: string, from = 1) {
    const i = this.indexOf(what, from - 1);
    return i < 0 ? [undefined] : [i + 1, i + what.length];
  },
  configurable: true,
});
Object.defineProperty(String.prototype, 'byte', { value(this: string, i = 1) { return [i > this.length ? undefined : this.charCodeAt(i - 1)]; }, configurable: true });
