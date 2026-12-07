import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import type { Heightfield } from '@spectrum/core';
import { Palette } from './palette.js';

export interface TerrainView {
  mesh: Mesh;
  setSlopeBands(on: boolean): void;
}

/**
 * Grey-box terrain: smooth-shaded mesh straight from the shared heightfield,
 * with a 10 m / 100 m world grid (to read speed and scale) and optional
 * slope-angle bands. Final materials arrive in Sprint 5.
 */
export function createTerrain(hf: Heightfield): TerrainView {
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
    uGreyLow: { value: Palette.greyLow },
    uGreyHigh: { value: Palette.greyHigh },
    uGridMinor: { value: Palette.gridMinor },
    uGridMajor: { value: Palette.gridMajor },
  };
  const mat = new MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWorldPos;\nvarying float vUp;',
      )
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvUp = normal.y;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vWorldPos;
         varying float vUp;
         uniform float uSlopeBands;
         uniform vec3 uGreyLow, uGreyHigh, uGridMinor, uGridMajor;
         float gridLine(vec2 p, float spacing) {
           vec2 q = p / spacing;
           vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q);
           return 1.0 - min(min(g.x, g.y), 1.0);
         }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float hT = smoothstep(10.0, 220.0, vWorldPos.y);
         vec3 base = mix(uGreyLow, uGreyHigh, hT);
         float slopeDeg = degrees(acos(clamp(vUp, -1.0, 1.0)));
         // Slightly cooler tone on steep faces helps read the shape at speed.
         base = mix(base, base * vec3(0.86, 0.9, 1.05), smoothstep(20.0, 45.0, slopeDeg));
         if (uSlopeBands > 0.5) {
           vec3 band = slopeDeg < 15.0 ? vec3(0.35, 0.8, 0.4)
                     : slopeDeg < 30.0 ? vec3(0.98, 0.86, 0.35)
                     : slopeDeg < 45.0 ? vec3(1.0, 0.6, 0.3) : vec3(0.95, 0.35, 0.35);
           base = mix(base, band, 0.85);
         }
         float minor = gridLine(vWorldPos.xz, 10.0);
         float major = gridLine(vWorldPos.xz, 100.0);
         base = mix(base, uGridMinor, minor * 0.22);
         base = mix(base, uGridMajor, major * 0.5);
         diffuseColor.rgb = base;`,
      );
  };

  const mesh = new Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return { mesh, setSlopeBands: (on) => (uniforms.uSlopeBands.value = on ? 1 : 0) };
}
