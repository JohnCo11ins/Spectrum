import { BufferAttribute, BufferGeometry, Color, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import type { Heightfield } from '@spectrum/core';
import { Palette } from './palette.js';
import { swatchColor, themeFor, type Theme } from './themes.js';

export interface TerrainView {
  mesh: Mesh;
  setSlopeBands(on: boolean): void;
}

/**
 * Terrain: smooth-shaded mesh straight from the shared heightfield, painted
 * in the shader by slope and height from the palette swatches: snow (warm in
 * the sun, cool in the shade, wind ripples and glints to read speed), ice in
 * the basins, lavender rock with warm bands on steep faces. F1 shows the
 * slope bands with the 10 m / 100 m grid.
 */
export function createTerrain(
  hf: Heightfield,
  sunDir?: Vector3,
  theme: Theme = themeFor('frost'),
  /** Base centres (x, z): farm fields keep clear of the farmyards. */
  bases: readonly (readonly [number, number])[] = [],
): TerrainView {
  const tt = theme.terrain;
  const n = hf.verts;
  const positions = new Float32Array(n * n * 3);
  const normals = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = (j * n + i) * 3;
      const x = hf.vertexX(i);
      const z = hf.vertexZ(j);
      positions[k] = x;
      positions[k + 1] = hf.heights[j * n + i]!;
      positions[k + 2] = z;
      // Normal from neighbouring vertices (smooth, matches physics surface closely).
      const dx = (hf.heightAt(i + 1, j) - hf.heightAt(i - 1, j)) / (2 * hf.cell);
      const dz = (hf.heightAt(i, j + 1) - hf.heightAt(i, j - 1)) / (2 * hf.cell);
      const l = Math.hypot(dx, 1, dz);
      normals[k] = -dx / l;
      normals[k + 1] = 1 / l;
      normals[k + 2] = -dz / l;
    }
  }
  const index = new Uint32Array((n - 1) * (n - 1) * 6);
  let t = 0;
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      index[t++] = a;
      index[t++] = c;
      index[t++] = b;
      index[t++] = b;
      index[t++] = c;
      index[t++] = d;
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('normal', new BufferAttribute(normals, 3));
  geo.setIndex(new BufferAttribute(index, 1));
  geo.computeBoundingSphere();

  const uniforms = {
    uSlopeBands: { value: 0 },
    // Theme roles, all locked palette swatches (frost: snow, ice and lavender rock).
    uSnow: { value: swatchColor(tt.ground) },
    uSnowShade: { value: swatchColor(tt.groundShade) },
    uRock: { value: swatchColor(tt.rock) },
    uRockDark: { value: swatchColor(tt.rockDark) },
    uRockWarm: { value: swatchColor(tt.rockWarm) },
    uIce: { value: swatchColor(tt.basin) },
    uGlint: { value: tt.glint },
    uFields: { value: tt.fields ?? 0 },
    uBaseA: { value: [bases[0]?.[0] ?? 1e5, bases[0]?.[1] ?? 1e5] },
    uBaseB: { value: [bases[1]?.[0] ?? 1e5, bases[1]?.[1] ?? 1e5] },
    uWheat: { value: swatchColor('wheat') },
    uSoil: { value: swatchColor('soil') },
    uCrop: { value: swatchColor('leaf') },
    uGridMinor: { value: Palette.gridMinor },
    uGridMajor: { value: Palette.gridMajor },
    uSunDir: { value: (sunDir ?? new Vector3(0.45, 0.7, 0.3)).clone().normalize() },
  };
  const mat = new MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWorldPos;\nvarying vec3 vWorldN;',
      )
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWorldN = normal;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vWorldPos;
         varying vec3 vWorldN;
         uniform float uSlopeBands;
         uniform vec3 uSnow, uSnowShade, uRock, uRockDark, uRockWarm, uIce, uGridMinor, uGridMajor, uSunDir;
         uniform float uGlint, uFields;
         uniform vec3 uWheat, uSoil, uCrop;
         uniform vec2 uBaseA, uBaseB;
         float th(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
         float tn(vec2 p) {
           vec2 i = floor(p), f = fract(p);
           vec2 u = f * f * (3.0 - 2.0 * f);
           return mix(mix(th(i), th(i + vec2(1, 0)), u.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), u.x), u.y);
         }
         float tfbm(vec2 p) { return tn(p) * 0.5 + tn(p * 2.1) * 0.3 + tn(p * 4.3) * 0.2; }
         float gridLine(vec2 p, float spacing) {
           vec2 q = p / spacing;
           vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q);
           return 1.0 - min(min(g.x, g.y), 1.0);
         }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec3 n = normalize(vWorldN);
         float slopeDeg = degrees(acos(clamp(n.y, -1.0, 1.0)));
         vec2 xz = vWorldPos.xz;
         float big = tfbm(xz * 0.004);
         float mid = tfbm(xz * 0.03);
         // Snow: bright on top, cool blue in the shade side and in hollows.
         float sunFacing = clamp(dot(n, normalize(vec3(uSunDir.x, 0.0, uSunDir.z))) * 0.5 + 0.5, 0.0, 1.0);
         vec3 snow = mix(uSnowShade, uSnow, smoothstep(0.2, 0.85, sunFacing * 0.75 + big * 0.45));
         // Snow albedo below white so the sun can shape it (pure white clips under ACES).
         snow *= 0.8;
         // Slopes go cooler and darker: reads the shape of the ground at speed.
         snow = mix(snow, uSnowShade * 0.72, smoothstep(8.0, 30.0, slopeDeg) * 0.55);
         // Wind ripples (sastrugi): fine streaks that make speed readable at 250 km/h.
         float ripple = tn(vec2(xz.x * 0.35 + xz.y * 0.12, xz.y * 0.9 - xz.x * 0.2) + mid * 3.0);
         snow *= 0.955 + 0.06 * smoothstep(0.35, 0.65, ripple);
         // Sparkle: tiny glints that twinkle with the view.
         float glint = step(0.992, th(floor(xz * 9.0)));
         float camD = length(vWorldPos - cameraPosition);
         snow += glint * 0.25 * uGlint * smoothstep(60.0, 8.0, camD) * smoothstep(1.0, 4.0, camD);
         // Ice in the low basins.
         float iceT = smoothstep(14.0, 8.0, vWorldPos.y + (big - 0.5) * 6.0) * smoothstep(12.0, 4.0, slopeDeg);
         vec3 base = mix(snow, uIce, iceT * 0.85);
         // Farm: a patchwork of fields on the flat ground (wheat, ploughed soil, green crops
         // in rows, pasture) between dark hedgerows; the rows run a different way in each field.
         if (uFields > 0.0) {
           vec2 w = xz + vec2(tn(xz * 0.004), tn(xz.yx * 0.004)) * 60.0;
           vec2 fp = mat2(0.94, -0.34, 0.34, 0.94) * w / 110.0;
           vec2 cell = floor(fp);
           vec2 f = fract(fp);
           float id = th(cell);
           float edge = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * 110.0;
           float rc = (id > 0.5 ? f.x : f.y) * 110.0 / 2.6;
           float rows = abs(fract(rc) - 0.5) * 2.0;
           // Rows fade to their average once they get finer than a few pixels (no moire).
           float row = mix(smoothstep(0.35, 0.65, rows), 0.5, smoothstep(0.15, 0.4, fwidth(rc)));
           vec3 crop = base;
           if (id < 0.28) crop = mix(uWheat * 0.86, uWheat, row) * (0.95 + mid * 0.1);
           else if (id < 0.46) crop = mix(uSoil * 0.78, uSoil, row);
           else if (id < 0.64) crop = mix(uSoil * 0.85, uCrop, row);
           float yard = min(length(xz - uBaseA), length(xz - uBaseB));
           float flatT = smoothstep(11.0, 5.0, slopeDeg) * (1.0 - iceT) * smoothstep(150.0, 190.0, yard);
           base = mix(base, crop, flatT * smoothstep(2.0, 4.0, edge) * uFields);
           // Hedgerows along the field edges.
           base = mix(base, uSnowShade * 0.7, flatT * smoothstep(2.5, 1.0, edge) * uFields);
         }
         // Rock on steep faces, warm bands by height, dark crevices.
         float rockT = smoothstep(30.0, 40.0, slopeDeg + (mid - 0.5) * 14.0);
         float band = smoothstep(0.4, 0.6, fract(vWorldPos.y * 0.018 + big * 2.5 + mid * 0.4));
         vec3 rock = mix(uRock, uRockWarm, band * 0.6);
         rock = mix(rock, uRockDark, smoothstep(0.55, 0.8, mid) * 0.5);
         base = mix(base, rock, rockT);
         // Snow ledges catch on rock tops (flatter bits inside rock).
         base = mix(base, uSnow, rockT * smoothstep(0.6, 0.95, n.y) * 0.6);
         if (uSlopeBands > 0.5) {
           vec3 bandC = slopeDeg < 15.0 ? vec3(0.35, 0.8, 0.4)
                     : slopeDeg < 30.0 ? vec3(0.98, 0.86, 0.35)
                     : slopeDeg < 45.0 ? vec3(1.0, 0.6, 0.3) : vec3(0.95, 0.35, 0.35);
           base = mix(base, bandC, 0.85);
           base = mix(base, uGridMinor, gridLine(xz, 10.0) * 0.22);
           base = mix(base, uGridMajor, gridLine(xz, 100.0) * 0.5);
         }
         diffuseColor.rgb = base;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         roughnessFactor = mix(0.85, 0.2, iceT) ;`,
      );
  };

  const mesh = new Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return { mesh, setSlopeBands: (on) => (uniforms.uSlopeBands.value = on ? 1 : 0) };
}
