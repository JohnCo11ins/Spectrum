import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  NormalBlending,
  Points,
  ShaderMaterial,
  Vector3,
  type Blending,
} from 'three';
import { Swatches, TEAM_COLORS } from '../assets/swatches.js';

/**
 * GPU particles (effects v2). Each particle's whole life is written once when
 * it is born (start, velocity, drag, gravity, size, colours, life); the vertex
 * shader moves, grows and fades it from the time alone, so the CPU cost is
 * the emit, not the frame. Two pools: additive (glows, jets, sparks) and
 * alpha (smoke, snow), so effects read against bright snow and dark sky.
 */
class Pool {
  readonly points: Points;
  private readonly cap: number;
  private next = 0;
  private readonly a: Record<string, Float32Array> = {};
  private readonly attrs: Record<string, BufferAttribute> = {};
  private dirtyLo = Infinity;
  private dirtyHi = -1;
  readonly mat: ShaderMaterial;

  constructor(cap: number, blending: Blending, soft: boolean) {
    this.cap = cap;
    const geo = new BufferGeometry();
    const add = (name: string, size: number) => {
      const arr = new Float32Array(cap * size);
      this.a[name] = arr;
      const attr = new BufferAttribute(arr, size);
      this.attrs[name] = attr;
      geo.setAttribute(name, attr);
    };
    add('position', 3); // start
    add('aVel', 3);
    add('aBirth', 1);
    add('aLife', 1);
    add('aSize', 2); // start, end
    add('aPhys', 2); // drag, gravity
    add('aColA', 3);
    add('aColB', 3);
    this.a.aBirth!.fill(-1e9);
    this.mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending,
      uniforms: { uTime: { value: 0 }, uScale: { value: 400 } },
      vertexShader: /* glsl */ `
        attribute vec3 aVel; attribute float aBirth; attribute float aLife;
        attribute vec2 aSize; attribute vec2 aPhys; attribute vec3 aColA; attribute vec3 aColB;
        uniform float uTime; uniform float uScale;
        varying vec3 vCol; varying float vA;
        void main() {
          float t = uTime - aBirth;
          float k = t / aLife;
          if (k < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
          float d = max(aPhys.x, 0.001);
          vec3 p = position + aVel * (1.0 - exp(-d * t)) / d + vec3(0.0, -0.5 * aPhys.y * t * t, 0.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float size = mix(aSize.x, aSize.y, k);
          gl_PointSize = size * uScale / -mv.z;
          vCol = mix(aColA, aColB, k);
          vA = 1.0 - k * k;
        }`,
      fragmentShader: soft
        ? /* glsl */ `
        varying vec3 vCol; varying float vA;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = dot(c, c) * 4.0;
          if (d > 1.0) discard;
          // Soft toy-like puff with a light top edge.
          float shade = 0.85 + 0.15 * (0.5 - gl_PointCoord.y);
          gl_FragColor = vec4(vCol * shade, vA * (1.0 - d * d) * 0.85);
        }`
        : /* glsl */ `
        varying vec3 vCol; varying float vA;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = dot(c, c) * 4.0;
          if (d > 1.0) discard;
          float a = vA * (1.0 - d);
          gl_FragColor = vec4(vCol * a, a);
        }`,
    });
    this.points = new Points(geo, this.mat);
    this.points.frustumCulled = false;
  }

  emit(
    time: number,
    p: Vector3,
    v: Vector3,
    life: number,
    s0: number,
    s1: number,
    drag: number,
    grav: number,
    ca: Color,
    cb: Color,
  ): void {
    const i = this.next;
    this.next = (this.next + 1) % this.cap;
    const { position, aVel, aBirth, aLife, aSize, aPhys, aColA, aColB } = this.a as Record<
      string,
      Float32Array
    >;
    position![i * 3] = p.x;
    position![i * 3 + 1] = p.y;
    position![i * 3 + 2] = p.z;
    aVel![i * 3] = v.x;
    aVel![i * 3 + 1] = v.y;
    aVel![i * 3 + 2] = v.z;
    aBirth![i] = time;
    aLife![i] = life;
    aSize![i * 2] = s0;
    aSize![i * 2 + 1] = s1;
    aPhys![i * 2] = drag;
    aPhys![i * 2 + 1] = grav;
    aColA![i * 3] = ca.r;
    aColA![i * 3 + 1] = ca.g;
    aColA![i * 3 + 2] = ca.b;
    aColB![i * 3] = cb.r;
    aColB![i * 3 + 1] = cb.g;
    aColB![i * 3 + 2] = cb.b;
    this.dirtyLo = Math.min(this.dirtyLo, i);
    this.dirtyHi = Math.max(this.dirtyHi, i);
    if (i === this.cap - 1) this.flush(); // wrap: upload before indices restart
  }

  flush(): void {
    if (this.dirtyHi < 0) return;
    for (const [name, attr] of Object.entries(this.attrs)) {
      const size = attr.itemSize;
      attr.clearUpdateRanges();
      attr.addUpdateRange(this.dirtyLo * size, (this.dirtyHi - this.dirtyLo + 1) * size);
      attr.needsUpdate = true;
      void name;
    }
    this.dirtyLo = Infinity;
    this.dirtyHi = -1;
  }
}

const c = (hex: string) => new Color(hex);
const JET_HOT = [c('#fff3b8'), c('#e6fbff')] as const;
const JET_COOL = [c(TEAM_COLORS[0]), c(TEAM_COLORS[1])] as const;
const NEUTRAL_HOT = c('#fff0a0');
const NEUTRAL_COOL = c('#ff8fc8');
const SMOKE_A = c(Swatches.snowShade.color);
const SMOKE_B = c(Swatches.crystal.color).lerp(c('#ffffff'), 0.4);
const SNOW = c(Swatches.snow.color);
const SPARK = c('#fff6c2');
const BOOM_HOT = c('#fff4c4');
const BOOM_MID = c('#ffb347');
const DARK_SMOKE = c('#6c6a8e');

export class Particles {
  private readonly glow = new Pool(6000, AdditiveBlending, false);
  private readonly puff = new Pool(3000, NormalBlending, true);
  private time = 0;
  private seed = 1;
  private readonly v = new Vector3();
  private readonly p = new Vector3();
  readonly points: Points[] = [this.glow.points, this.puff.points];

  private r(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647 - 0.5;
  }

  /** Jet exhaust at a nozzle (count per frame), team-tinted when a team is given. */
  emit(at: Vector3, vel: Vector3, count: number, team: 0 | 1 | null = null): void {
    const hot = team === null ? NEUTRAL_HOT : JET_HOT[team];
    const cool = team === null ? NEUTRAL_COOL : JET_COOL[team];
    for (let n = 0; n < count; n++) {
      this.p.set(at.x + this.r() * 0.15, at.y, at.z + this.r() * 0.15);
      this.v.set(
        vel.x * 0.85 + this.r() * 2.5,
        vel.y * 0.85 - 9 + this.r() * 2,
        vel.z * 0.85 + this.r() * 2.5,
      );
      this.glow.emit(this.time, this.p, this.v, 0.45 + this.r() * 0.1, 0.65, 0.2, 3, 0, hot, cool);
    }
    if (this.r() > 0.2) {
      // A soft trail puff now and then (reads against the sky).
      this.v.set(vel.x * 0.6, vel.y * 0.6 - 3, vel.z * 0.6);
      this.puff.emit(this.time, this.p, this.v, 0.9, 0.5, 1.6, 2.5, -1.5, SMOKE_A, SMOKE_B);
    }
  }

  /** Rising smoke (destroyed structures). */
  smoke(at: Vector3, count = 2): void {
    for (let n = 0; n < count; n++) {
      this.p.set(at.x + this.r() * 1.2, at.y, at.z + this.r() * 1.2);
      this.v.set(this.r() * 1.5, 3 + this.r(), this.r() * 1.5);
      this.puff.emit(this.time, this.p, this.v, 2.2, 1.2, 4, 0.6, -0.5, DARK_SMOKE, SMOKE_A);
    }
  }

  /** Snow spray behind a skier's feet: more with speed. */
  spray(at: Vector3, vel: Vector3, speed: number): void {
    const n = Math.min(4, Math.floor(speed / 15));
    for (let i = 0; i < n; i++) {
      this.p.set(at.x + this.r() * 0.6, at.y + 0.1, at.z + this.r() * 0.6);
      this.v.set(-vel.x * 0.08 + this.r() * 3, 2.5 + this.r() * 2, -vel.z * 0.08 + this.r() * 3);
      this.puff.emit(this.time, this.p, this.v, 0.7, 0.35, 1.2, 2, 9, SNOW, SMOKE_A);
    }
  }

  /** Toy-like explosion: hot flash, sparkles, soft puffs, ground snow if low. */
  explosion(at: Vector3, radius: number, team: 0 | 1 | null = null): void {
    const tint = team === null ? BOOM_MID : JET_COOL[team];
    for (let i = 0; i < 26; i++) {
      this.v
        .set(this.r(), this.r() + 0.25, this.r())
        .normalize()
        .multiplyScalar(radius * (3 + this.r() * 3));
      this.glow.emit(
        this.time,
        at,
        this.v,
        0.35 + this.r() * 0.15,
        radius * 0.9,
        radius * 0.2,
        4,
        0,
        BOOM_HOT,
        tint,
      );
    }
    for (let i = 0; i < 30; i++) {
      this.v
        .set(this.r(), this.r() + 0.4, this.r())
        .normalize()
        .multiplyScalar(14 + this.r() * 10);
      this.glow.emit(this.time, at, this.v, 0.6 + this.r() * 0.3, 0.35, 0.1, 2.5, 14, SPARK, tint);
    }
    for (let i = 0; i < 12; i++) {
      this.v
        .set(this.r(), this.r() * 0.5 + 0.4, this.r())
        .normalize()
        .multiplyScalar(radius * 1.5);
      this.puff.emit(
        this.time,
        at,
        this.v,
        1.3 + this.r() * 0.4,
        radius * 0.6,
        radius * 1.4,
        2.2,
        -0.8,
        SMOKE_B,
        SMOKE_A,
      );
    }
  }

  /** Small impact sparks (hitscan hits, ricochets). */
  sparks(at: Vector3, count = 8): void {
    for (let i = 0; i < count; i++) {
      this.v
        .set(this.r(), this.r() + 0.3, this.r())
        .normalize()
        .multiplyScalar(8 + this.r() * 6);
      this.glow.emit(this.time, at, this.v, 0.3, 0.25, 0.05, 3, 12, SPARK, NEUTRAL_COOL);
    }
  }

  update(dt: number): void {
    this.time += dt;
    for (const pool of [this.glow, this.puff]) {
      pool.flush();
      pool.mat.uniforms.uTime!.value = this.time;
    }
  }

  /** Point size scale follows the viewport height (sizes are in metres at 1 m). */
  setViewport(heightPx: number, fovDeg: number): void {
    const s = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
    for (const pool of [this.glow, this.puff]) pool.mat.uniforms.uScale!.value = s;
  }
}
