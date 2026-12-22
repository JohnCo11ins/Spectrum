// Just enough of Roblox's maths and Luau's globals to run shared/rig.ts in Node (pose previews).
import '../../../roblox/test/setup';
type M = number[];
class V3 {
  constructor(public X = 0, public Y = 0, public Z = 0) {}
  static zero = new V3(); static one = new V3(1, 1, 1);
  add(o: V3) { return new V3(this.X + o.X, this.Y + o.Y, this.Z + o.Z); }
  sub(o: V3) { return new V3(this.X - o.X, this.Y - o.Y, this.Z - o.Z); }
  mul(o: V3 | number) { return typeof o === 'number' ? new V3(this.X * o, this.Y * o, this.Z * o) : new V3(this.X * o.X, this.Y * o.Y, this.Z * o.Z); }
  div(o: V3 | number) { return typeof o === 'number' ? this.mul(1 / o) : new V3(this.X / o.X, this.Y / o.Y, this.Z / o.Z); }
  Dot(o: V3) { return this.X * o.X + this.Y * o.Y + this.Z * o.Z; }
  Cross(o: V3) { return new V3(this.Y * o.Z - this.Z * o.Y, this.Z * o.X - this.X * o.Z, this.X * o.Y - this.Y * o.X); }
  get Magnitude() { return Math.sqrt(this.Dot(this)); }
  get Unit() { return this.div(this.Magnitude); }
  Lerp(o: V3, t: number) { return this.add(o.sub(this).mul(t)); }
}
const mm = (a: M, b: M) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6]));
const mv = (a: M, v: V3) => new V3(a[0] * v.X + a[1] * v.Y + a[2] * v.Z, a[3] * v.X + a[4] * v.Y + a[5] * v.Z, a[6] * v.X + a[7] * v.Y + a[8] * v.Z);
const tr = (a: M) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
const axis = (u: V3, t: number): M => {
  const c = Math.cos(t), s = Math.sin(t), k = 1 - c, { X: x, Y: y, Z: z } = u;
  return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
};
const X = new V3(1), Y = new V3(0, 1), Z = new V3(0, 0, 1);
class CF {
  R: M = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  Position: V3;
  constructor(x: V3 | number = 0, y = 0, z = 0, a?: number, b = 0, c = 0, w = 1) {
    this.Position = typeof x === 'number' ? new V3(x, y, z) : x;
    if (a !== undefined) this.R = [1 - 2 * (b * b + c * c), 2 * (a * b - w * c), 2 * (a * c + w * b), 2 * (a * b + w * c), 1 - 2 * (a * a + c * c), 2 * (b * c - w * a), 2 * (a * c - w * b), 2 * (b * c + w * a), 1 - 2 * (a * a + b * b)];
  }
  static of(R: M, p = new V3()) { const c = new CF(p); c.R = R; return c; }
  static Angles(x: number, y: number, z: number) { return CF.of(mm(mm(axis(X, x), axis(Y, y)), axis(Z, z))); }
  static fromEulerAnglesYXZ(x: number, y: number, z: number) { return CF.of(mm(mm(axis(Y, y), axis(X, x)), axis(Z, z))); }
  static fromAxisAngle(u: V3, t: number) { return u.Magnitude < 1e-6 ? new CF() : CF.of(axis(u.Unit, t)); }
  static fromMatrix(p: V3, x: V3, y: V3) { x = x.Unit; const z = x.Cross(y).Unit; y = z.Cross(x); return CF.of([x.X, y.X, z.X, x.Y, y.Y, z.Y, x.Z, y.Z, z.Z] as M, p); }
  get Rotation() { return CF.of(this.R); }
  get X() { return this.Position.X; } get Y() { return this.Position.Y; } get Z() { return this.Position.Z; }
  mul(o: CF | V3): never { return (o instanceof V3 ? mv(this.R, o).add(this.Position) : CF.of(mm(this.R, o.R), mv(this.R, o.Position).add(this.Position))) as never; }
  add(v: V3) { return CF.of(this.R, this.Position.add(v)); }
  Inverse() { const t = tr(this.R); return CF.of(t, mv(t, this.Position).mul(-1)); }
  VectorToObjectSpace(v: V3) { return mv(tr(this.R), v); }
  VectorToWorldSpace(v: V3) { return mv(this.R, v); }
  ToEulerAnglesYXZ() { const r = this.R; return [Math.asin(Math.max(-1, Math.min(1, -r[5]))), Math.atan2(r[2], r[8]), Math.atan2(r[3], r[4])]; }
  ToAxisAngle() { const r = this.R; return [new V3(), Math.acos(Math.max(-1, Math.min(1, (r[0] + r[4] + r[8] - 1) / 2)))]; }
  Lerp(o: CF, t: number) {
    const d = mm(tr(this.R), o.R), a = Math.acos(Math.max(-1, Math.min(1, (d[0] + d[4] + d[8] - 1) / 2)));
    let u = new V3(d[7] - d[5], d[2] - d[6], d[3] - d[1]);
    const R = a < 1e-5 || u.Magnitude < 1e-6 ? (t < 0.5 ? this.R : o.R) : mm(this.R, axis(u.Unit, a * t));
    return CF.of(R, this.Position.Lerp(o.Position, t));
  }
}
const g = globalThis as Record<string, unknown>;
g.Vector3 = V3; g.CFrame = CF;
Object.assign(g.math as object, { exp: Math.exp, tan: Math.tan, asin: Math.asin, acos: Math.acos, sign: Math.sign });
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
(g.math as Record<string, unknown>).random = (a?: number, b?: number) => (a === undefined ? rnd() : a + Math.floor(rnd() * (b! - a + 1)));
// Luau's string.sub and string.find in place of JavaScript's legacy HTML helper.
Object.defineProperty(String.prototype, 'sub', { value(this: string, a: number, b: number) { return this.slice(a - 1, b); } });
Object.defineProperty(String.prototype, 'find', { value(this: string, s: string) { const i = this.indexOf(s); return [i < 0 ? undefined : i + 1]; } });
Object.defineProperty(String.prototype, 'byte', { value(this: string, i: number) { return [this.charCodeAt(i - 1)]; } });
export class FakeBone {
  Transform = new CF(); Parent?: unknown; kids: FakeBone[] = [];
  constructor(public Name: string, public CFrame: CF) {}
  IsA(k: string) { return k === 'Bone'; }
  GetChildren() { return this.kids; }
  GetDescendants(): FakeBone[] { return this.kids.flatMap((k) => [k, ...k.GetDescendants()]); }
}
export { V3, CF };
