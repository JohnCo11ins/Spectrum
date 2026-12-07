import { Vector2, type Camera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { QualitySettings } from './quality.js';

/**
 * Colour grade (art direction: vivid, soft, clean): a touch more saturation
 * and contrast, a warm lift in the highlights and cool shadows, and a soft
 * vignette. Runs on linear HDR before tone mapping.
 */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSaturation: { value: 1.18 },
    uContrast: { value: 1.08 },
    uVignette: { value: 0.22 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSaturation, uContrast, uVignette;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      vec3 col = mix(vec3(l), c.rgb, uSaturation);
      // Contrast around mid-grey in log-ish space keeps HDR highlights intact.
      col = max(vec3(0.0), (col - 0.18) * uContrast + 0.18);
      // Split tone: cool shadows, warm highlights.
      col *= mix(vec3(0.94, 0.97, 1.06), vec3(1.04, 1.01, 0.96), smoothstep(0.05, 0.6, l));
      vec2 d = vUv - 0.5;
      col *= 1.0 - uVignette * smoothstep(0.25, 0.75, dot(d, d) * 2.0);
      gl_FragColor = vec4(col, c.a);
    }`,
};

export interface PostChain {
  render(): void;
  setSize(w: number, h: number): void;
  /** Draw calls are counted per pass; the scene pass is what budgets track. */
  readonly enabled: boolean;
}

/** Build the post chain for a tier (Low: plain render, no composer). */
export function createPost(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  q: QualitySettings,
): PostChain {
  if (!q.grade && !q.bloom) {
    return {
      enabled: false,
      render: () => renderer.render(scene, camera),
      setSize: () => {},
    };
  }
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  if (q.bloom) {
    // Only bright emissives bloom (team glows, jets, explosions), never the snow.
    const bloom = new UnrealBloomPass(new Vector2(innerWidth, innerHeight), 0.45, 0.5, 1.15);
    composer.addPass(bloom);
  }
  if (q.grade) composer.addPass(new ShaderPass(GradeShader));
  composer.addPass(new OutputPass());
  return {
    enabled: true,
    render: () => composer.render(),
    setSize: (w, h) => composer.setSize(w, h),
  };
}
