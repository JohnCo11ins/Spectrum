import type { Vec3 } from '../math/vec3.js';
import { fnv1a } from '../math/checksum.js';
import { acos } from '../math/dmath.js';

/**
 * A square heightfield centred on the world origin. Heights are stored at grid
 * vertices (row-major, z rows then x columns). y is up.
 *
 * Heights are Float32 so the same array can be sent to the GPU and so every
 * machine hashes identical bytes.
 */
export class Heightfield {
  /** Number of vertices per side (cells + 1). */
  readonly verts: number;
  /** Half of the world extent in metres; the field covers [-half, half] on x and z. */
  readonly half: number;

  constructor(
    /** World size in metres along each side. */
    readonly size: number,
    /** Grid cell size in metres. */
    readonly cell: number,
    readonly heights: Float32Array = new Float32Array(0),
  ) {
    this.verts = Math.round(size / cell) + 1;
    this.half = size / 2;
    if (heights.length === 0) this.heights = new Float32Array(this.verts * this.verts);
    if (this.heights.length !== this.verts * this.verts) {
      throw new Error(
        `Heightfield: expected ${this.verts * this.verts} heights, got ${heights.length}`,
      );
    }
  }

  /** World x/z of grid vertex (i = column, j = row). */
  vertexX(i: number): number {
    return -this.half + i * this.cell;
  }
  vertexZ(j: number): number {
    return -this.half + j * this.cell;
  }

  heightAt(i: number, j: number): number {
    const n = this.verts - 1;
    const ci = i < 0 ? 0 : i > n ? n : i;
    const cj = j < 0 ? 0 : j > n ? n : j;
    return this.heights[cj * this.verts + ci]!;
  }

  /** Bilinear height at world (x, z). Points outside the field clamp to the edge. */
  sample(x: number, z: number): number {
    const fx = (x + this.half) / this.cell;
    const fz = (z + this.half) / this.cell;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const h00 = this.heightAt(i, j);
    const h10 = this.heightAt(i + 1, j);
    const h01 = this.heightAt(i, j + 1);
    const h11 = this.heightAt(i + 1, j + 1);
    const a = h00 + (h10 - h00) * tx;
    const b = h01 + (h11 - h01) * tx;
    return a + (b - a) * tz;
  }

  /** Surface normal at (x, z) from central differences of the bilinear surface. */
  normal(x: number, z: number): Vec3 {
    const e = this.cell * 0.5;
    const dx = (this.sample(x + e, z) - this.sample(x - e, z)) / (2 * e);
    const dz = (this.sample(x, z + e) - this.sample(x, z - e)) / (2 * e);
    const nx = -dx;
    const ny = 1;
    const nz = -dz;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    return { x: nx / l, y: ny / l, z: nz / l };
  }

  /** Slope angle in radians at (x, z): 0 is flat, PI/2 is a vertical wall. */
  slope(x: number, z: number): number {
    return acos(this.normal(x, z).y);
  }

  /** Checksum of the height bytes: client and server compare this to prove they loaded the same map. */
  checksum(): number {
    return fnv1a(this.heights);
  }

  minMax(): { min: number; max: number } {
    let min = Infinity;
    let max = -Infinity;
    for (const h of this.heights) {
      if (h < min) min = h;
      if (h > max) max = h;
    }
    return { min, max };
  }
}
