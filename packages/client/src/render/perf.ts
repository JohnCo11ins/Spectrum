import { CatmullRomCurve3, Vector3, type PerspectiveCamera, type WebGLRenderer } from 'three';
import type { LoadedMap } from '@spectrum/core';

/**
 * Per-frame performance recorder (?perf): draw calls and triangles for the
 * whole frame (every post pass), frame logic time (everything before the
 * render call), render submit time, and the JS heap. The budget job
 * (tools/perf-budget.mjs) reads `summary()` after a flythrough.
 */
export class PerfRecorder {
  readonly calls: number[] = [];
  readonly triangles: number[] = [];
  readonly logicMs: number[] = [];
  readonly renderMs: number[] = [];
  heapMB = 0;
  private frameStart = 0;
  private renderStart = 0;

  constructor(private readonly renderer: WebGLRenderer) {
    // Composer passes each call render(): count the whole frame, reset by hand.
    renderer.info.autoReset = false;
  }

  beginFrame(): void {
    this.renderer.info.reset();
    this.frameStart = performance.now();
  }

  beginRender(): void {
    this.renderStart = performance.now();
  }

  endFrame(): void {
    const now = performance.now();
    this.logicMs.push(this.renderStart - this.frameStart);
    this.renderMs.push(now - this.renderStart);
    this.calls.push(this.renderer.info.render.calls);
    this.triangles.push(this.renderer.info.render.triangles);
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    if (mem) this.heapMB = Math.max(this.heapMB, mem.usedJSHeapSize / 1048576);
  }

  summary(skip = 30) {
    const pct = (a: number[], p: number) => {
      const s = a.slice(skip).sort((x, y) => x - y);
      return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))]! : 0;
    };
    const max = (a: number[]) => Math.max(0, ...a.slice(skip));
    return {
      frames: this.calls.length,
      drawCallsMax: max(this.calls),
      drawCallsP95: pct(this.calls, 0.95),
      trianglesMax: max(this.triangles),
      trianglesP95: pct(this.triangles, 0.95),
      logicMsP95: pct(this.logicMs, 0.95),
      logicMsMedian: pct(this.logicMs, 0.5),
      renderMsP95: pct(this.renderMs, 0.95),
      heapMB: this.heapMB,
    };
  }
}

/**
 * The benchmark flythrough (?flythrough=<seconds>): a fixed camera path over
 * the map, from one base across the landmarks to the other, low enough to
 * see bases, scatter and players. Deterministic, so runs compare.
 */
export class Flythrough {
  private readonly curve: CatmullRomCurve3;
  private readonly look = new Vector3();
  private t = 0;
  /** Wall clock of the previous update: the path follows real time, uncapped. */
  private last = -1;
  done = false;

  constructor(
    map: LoadedMap,
    private readonly seconds: number,
  ) {
    const hf = map.terrain;
    const pts: Vector3[] = [];
    const at = (x: number, z: number, h: number) => new Vector3(x, hf.sample(x, z) + h, z);
    const bases = [...map.def.bases].sort((a, b) => a.team - b.team);
    const [b0, b1] = [bases[0]!, bases[1] ?? bases[0]!];
    pts.push(at(b0.center[0] + 60, b0.center[1] - 90, 45), at(b0.center[0], b0.center[1] + 40, 18));
    const marks = [...(map.def.landmarks ?? [])].sort(
      (a, b) =>
        Math.hypot(a.x - b0.center[0], a.z - b0.center[1]) -
        Math.hypot(b.x - b0.center[0], b.z - b0.center[1]),
    );
    for (const m of marks) pts.push(at(m.x + 20, m.z, 35));
    pts.push(at(b1.center[0], b1.center[1] - 40, 18), at(b1.center[0] - 60, b1.center[1] + 90, 45));
    this.curve = new CatmullRomCurve3(pts, false, 'centripetal');
  }

  /**
   * Advance along the path by real elapsed time, not the game's capped frame
   * dt: a slow renderer (software rendering in CI) takes fewer frames over
   * the same path instead of a longer run.
   */
  update(camera: PerspectiveCamera, now = performance.now()): void {
    const dt = this.last < 0 ? 0 : (now - this.last) / 1000;
    this.last = now;
    this.t = Math.min(1, this.t + dt / this.seconds);
    if (this.t >= 1) this.done = true;
    this.curve.getPointAt(this.t, camera.position);
    // Look 40 m ahead along the path, slightly down.
    this.curve.getTangentAt(this.t, this.look);
    this.look.y = Math.max(-0.3, Math.min(0.1, this.look.y));
    this.look.normalize().multiplyScalar(40).add(camera.position);
    this.look.y -= 8;
    camera.lookAt(this.look);
  }

  get progress(): number {
    return this.t;
  }
}
