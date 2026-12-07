import { BackSide, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { Palette } from './palette.js';

/** Stylized gradient sky dome with a soft sun and painterly cloud bands. */
export function createSky(sunDir: Vector3): Mesh {
  const mat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: Palette.skyTop },
      uHorizon: { value: Palette.skyHorizon },
      uGround: { value: Palette.skyGround },
      uSun: { value: Palette.sun },
      uSunDir: { value: sunDir.clone().normalize() },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww; // always at the far plane
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uHorizon, uGround, uSun, uSunDir;
      uniform float uTime;
      varying vec3 vDir;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; }
        return s;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h > 0.0
          ? mix(uHorizon, uTop, pow(smoothstep(0.0, 0.65, h), 0.8))
          : mix(uHorizon, uGround, smoothstep(0.0, -0.25, h));

        // Soft cartoon clouds: projected onto a high plane, thresholded for crisp-but-soft edges.
        if (h > 0.02) {
          vec2 uv = d.xz / (h + 0.15) * 1.6 + vec2(uTime * 0.004, 0.0);
          float c = fbm(uv);
          float cloud = smoothstep(0.52, 0.62, c) * smoothstep(0.02, 0.2, h);
          vec3 cloudCol = mix(vec3(1.0), uHorizon * 0.92 + 0.08, smoothstep(0.62, 0.8, c) * 0.35);
          col = mix(col, cloudCol, cloud * 0.9);
        }

        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSun * (pow(sd, 900.0) * 1.5 + pow(sd, 18.0) * 0.25);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new Mesh(new SphereGeometry(5000, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}
