import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Points,
  ShaderMaterial,
  Vector3,
} from 'three';

const MAX = 3000;
const LIFE = 0.55;

/**
 * Jet exhaust: one pooled, additive point cloud shared by every player.
 * Particles are born at a nozzle with the player's velocity plus a downward
 * puff, then shrink and fade from hot yellow to pink. CPU-simulated for now
 * (cheap at this count); Sprint 5 moves effects to GPU particles.
 */
export class JetFx {
  readonly points: Points;
  private readonly pos = new Float32Array(MAX * 3);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly age = new Float32Array(MAX).fill(LIFE);
  private readonly ageAttr: BufferAttribute;
  private readonly posAttr: BufferAttribute;
  private next = 0;
  private seed = 1;

  constructor() {
    const geo = new BufferGeometry();
    this.posAttr = new BufferAttribute(this.pos, 3);
    this.ageAttr = new BufferAttribute(this.age, 1);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('age', this.ageAttr);
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uLife: { value: LIFE },
        uHot: { value: new Color('#fff0a0') },
        uCool: { value: new Color('#ff4fa3') },
      },
      vertexShader: /* glsl */ `
        attribute float age;
        uniform float uLife;
        varying float vT;
        void main() {
          vT = clamp(age / uLife, 0.0, 1.0);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = vT >= 1.0 ? 0.0 : (1.0 - vT * 0.7) * 260.0 / -mv.z;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uHot;
        uniform vec3 uCool;
        varying float vT;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = dot(c, c);
          if (d > 0.25) discard;
          float a = (1.0 - vT) * (1.0 - d * 4.0);
          gl_FragColor = vec4(mix(uHot, uCool, vT) * a, a);
        }`,
    });
    this.points = new Points(geo, mat);
    this.points.frustumCulled = false;
  }

  private rand(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647 - 0.5;
  }

  /** Emit `count` particles at a nozzle. */
  emit(at: Vector3, vel: Vector3, count: number): void {
    for (let n = 0; n < count; n++) {
      const i = this.next;
      this.next = (this.next + 1) % MAX;
      const j = i * 3;
      this.pos[j] = at.x + this.rand() * 0.15;
      this.pos[j + 1] = at.y;
      this.pos[j + 2] = at.z + this.rand() * 0.15;
      this.vel[j] = vel.x * 0.85 + this.rand() * 2.5;
      this.vel[j + 1] = vel.y * 0.85 - 9 + this.rand() * 2;
      this.vel[j + 2] = vel.z * 0.85 + this.rand() * 2.5;
      this.age[i] = this.rand() * 0.05 + 0.025;
    }
  }

  update(dt: number): void {
    for (let i = 0; i < MAX; i++) {
      if (this.age[i]! >= LIFE) continue;
      this.age[i]! += dt;
      const j = i * 3;
      const drag = Math.exp(-dt * 3);
      this.vel[j]! *= drag;
      this.vel[j + 1]! *= drag;
      this.vel[j + 2]! *= drag;
      this.pos[j]! += this.vel[j]! * dt;
      this.pos[j + 1]! += this.vel[j + 1]! * dt;
      this.pos[j + 2]! += this.vel[j + 2]! * dt;
    }
    this.posAttr.needsUpdate = true;
    this.ageAttr.needsUpdate = true;
  }
}
