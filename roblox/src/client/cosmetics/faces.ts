import { Build, M, at, rgb, turn } from './kit';

/**
 * Glasses and face pieces (plan 11.02), designed in eye spacings: the origin halfway between
 * the eyes on the face, the eyes at X = -0.5 and 0.5, Y up and -Z out of the face. Arms run back
 * along the sides of the head to about Z = 0.9.
 */

type FaceFn = (b: Build) => void;

/** Round frames with lenses, a bridge and arms back to the ears. */
function specs(b: Build, r: number, frame: Color3, lens: Color3, lensAlpha: number, material: Enum.Material = M.SmoothPlastic, rx = 1, ry = 1): void {
  for (const side of [-1, 1]) {
    const c = at(side * 0.52, 0, -0.06);
    b.ring(c, r, 16, 0.07, 0.06, frame, material, rx, ry);
    b.add('cyl', new Vector3(r * 2 * rx, 0.02, r * 2 * ry), c.mul(turn(math.pi / 2, 0, 0)), lens, M.Glass, lensAlpha);
    b.add('block', new Vector3(0.05, 0.05, 0.9), at(side * (0.52 + r * rx), 0.02, 0.38).mul(turn(0, side * -0.12, 0)), frame, material);
  }
  b.add('block', new Vector3(1.04 - 2 * r * rx + 0.1, 0.05, 0.05), at(0, 0.05, -0.08), frame, material);
}

export const FACES: Record<string, FaceFn> = {
  face_none: () => {},

  face_round: (b) => specs(b, 0.3, rgb(120, 76, 40), rgb(220, 236, 255), 0.75, M.SmoothPlastic),

  face_aviators: (b) => {
    const gold = rgb(214, 172, 80);
    for (const side of [-1, 1]) {
      const c = at(side * 0.5, -0.04, -0.07);
      b.ring(c, 0.33, 18, 0.05, 0.05, gold, M.Metal, 1, 0.82);
      b.add('egg', new Vector3(0.64, 0.52, 0.03), c.mul(at(0, -0.02, 0)), rgb(60, 40, 30), M.Glass, 0.15).Reflectance = 0.4;
      b.add('block', new Vector3(0.04, 0.04, 0.9), at(side * 0.84, 0.06, 0.38), gold, M.Metal);
    }
    b.add('block', new Vector3(0.36, 0.04, 0.04), at(0, 0.18, -0.08), gold, M.Metal);
    b.add('block', new Vector3(0.24, 0.035, 0.035), at(0, 0.06, -0.09), gold, M.Metal);
  },

  face_goggles: (b) => {
    const strap = rgb(40, 40, 44);
    for (const side of [-1, 1]) {
      const c = at(side * 0.5, 0.02, -0.09);
      b.ring(c, 0.36, 16, 0.1, 0.12, rgb(230, 230, 236), M.SmoothPlastic, 1.05, 0.9);
      b.add('cyl', new Vector3(0.74, 0.03, 0.64), c.mul(turn(math.pi / 2, 0, 0)), rgb(255, 150, 40), M.Glass, 0.25).Reflectance = 0.3;
    }
    b.add('block', new Vector3(0.3, 0.16, 0.1), at(0, 0.02, -0.08), rgb(230, 230, 236));
    // The strap round the back of the head.
    for (const side of [-1, 1]) b.add('block', new Vector3(0.06, 0.18, 1.0), at(side * 0.9, 0.02, 0.4).mul(turn(0, side * -0.25, 0)), strap, M.Fabric);
    b.add('block', new Vector3(1.4, 0.18, 0.06), at(0, 0.02, 0.92), strap, M.Fabric);
  },

  face_patch: (b) => {
    const black = rgb(26, 24, 24);
    b.add('egg', new Vector3(0.5, 0.42, 0.06), at(0.5, 0, -0.08), black, M.Fabric);
    b.add('block', new Vector3(1.9, 0.05, 0.04), at(0.05, 0.2, -0.04).mul(turn(0, 0, -0.32)), black, M.Fabric);
    b.add('block', new Vector3(0.05, 0.05, 1.0), at(-0.88, 0.48, 0.4), black, M.Fabric);
    b.add('block', new Vector3(0.05, 0.05, 1.0), at(0.92, -0.08, 0.4), black, M.Fabric);
  },

  face_3d: (b) => {
    const white = rgb(246, 246, 240);
    for (const side of [-1, 1]) {
      const c = at(side * 0.5, 0, -0.07);
      b.add('block', new Vector3(0.62, 0.06, 0.05), c.mul(at(0, 0.22, 0)), white);
      b.add('block', new Vector3(0.62, 0.06, 0.05), c.mul(at(0, -0.22, 0)), white);
      b.add('block', new Vector3(0.06, 0.5, 0.05), c.mul(at(-0.3, 0, 0)), white);
      b.add('block', new Vector3(0.06, 0.5, 0.05), c.mul(at(0.3, 0, 0)), white);
      b.add('block', new Vector3(0.56, 0.4, 0.02), c, side < 0 ? rgb(230, 40, 50) : rgb(40, 200, 240), M.Glass, 0.3);
      b.add('block', new Vector3(0.04, 0.04, 0.9), at(side * 0.82, 0.1, 0.38), white);
    }
    b.add('block', new Vector3(0.2, 0.06, 0.05), at(0, 0.12, -0.07), white);
  },

  face_bandit: (b) => {
    const black = rgb(24, 22, 26);
    // A domino mask: a frame round each eye, a band across the brow and between the eyes.
    for (const side of [-1, 1]) b.ring(at(side * 0.5, 0, -0.06), 0.3, 14, 0.16, 0.05, black, M.Fabric, 1.15, 0.85);
    b.add('block', new Vector3(0.45, 0.24, 0.05), at(0, 0.04, -0.07), black, M.Fabric);
    // Tails knotted at the back.
    for (const side of [-1, 1]) b.add('block', new Vector3(0.05, 0.16, 1.0), at(side * 0.88, 0.04, 0.4).mul(turn(0, side * -0.2, 0)), black, M.Fabric);
    b.add('egg', new Vector3(0.12, 0.3, 0.5), at(0.18, -0.1, 0.98).mul(turn(0.6, 0, 0.3)), black, M.Fabric);
    b.add('egg', new Vector3(0.12, 0.3, 0.5), at(-0.18, -0.1, 0.98).mul(turn(0.6, 0, -0.3)), black, M.Fabric);
  },

  face_moustache: (b) => {
    const brown = rgb(86, 50, 28);
    for (const side of [-1, 1]) {
      b.add('egg', new Vector3(0.42, 0.16, 0.12), at(side * 0.2, -0.62, -0.2).mul(turn(0, 0, side * 0.25)), brown, M.Fabric);
      b.add('egg', new Vector3(0.2, 0.12, 0.1), at(side * 0.42, -0.56, -0.17).mul(turn(0, 0, side * -0.7)), brown, M.Fabric);
      b.add('ball', new Vector3(0.09, 0.09, 0.09), at(side * 0.5, -0.48, -0.16), brown, M.Fabric);
    }
  },

  face_monocle: (b) => {
    const gold = rgb(222, 178, 70);
    const c = at(0.52, 0.02, -0.1);
    b.ring(c, 0.3, 18, 0.06, 0.06, gold, M.Metal);
    b.add('cyl', new Vector3(0.58, 0.02, 0.58), c.mul(turn(math.pi / 2, 0, 0)), rgb(230, 240, 255), M.Glass, 0.7).Reflectance = 0.5;
    // A chain hanging down from the rim.
    let p = new Vector3(0.6, -0.27, -0.1);
    for (let i = 0; i < 9; i++) {
      const q = p.add(new Vector3(0.04 + i * 0.01, -0.13, 0.04 + i * 0.012));
      b.add('block', new Vector3(0.03, 0.03, q.sub(p).Magnitude), CFrame.lookAt(p.add(q).div(2), q), gold, M.Metal);
      p = q;
    }
  },

  face_stars: (b) => {
    const pink = rgb(255, 90, 170);
    for (const side of [-1, 1]) {
      const c = at(side * 0.52, 0.02, -0.08);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * math.pi * 2 + math.pi / 2;
        b.add('block', new Vector3(0.18, 0.34, 0.04), c.mul(turn(0, 0, a - math.pi / 2)).mul(at(0, 0.14, 0)).mul(turn(0, 0, 0)), pink, M.Glass, 0.15);
      }
      b.add('cyl', new Vector3(0.32, 0.04, 0.32), c.mul(turn(math.pi / 2, 0, 0)), pink, M.Glass, 0.1);
      b.add('block', new Vector3(0.04, 0.04, 0.9), at(side * 0.86, 0.06, 0.38), rgb(255, 230, 245));
    }
    b.add('block', new Vector3(0.2, 0.05, 0.05), at(0, 0.08, -0.08), rgb(255, 230, 245));
  },

  face_hearts: (b) => {
    const red = rgb(235, 40, 80);
    const frame = rgb(255, 214, 90);
    for (const side of [-1, 1]) {
      const c = at(side * 0.52, 0.02, -0.08);
      for (const dx of [-0.11, 0.11]) b.add('cyl', new Vector3(0.3, 0.04, 0.3), c.mul(at(dx, 0.08, 0)).mul(turn(math.pi / 2, 0, 0)), red, M.Glass, 0.1).Reflectance = 0.25;
      b.add('block', new Vector3(0.3, 0.3, 0.04), c.mul(at(0, -0.05, 0)).mul(turn(0, 0, math.pi / 4)), red, M.Glass, 0.1).Reflectance = 0.25;
      b.add('block', new Vector3(0.04, 0.04, 0.9), at(side * 0.84, 0.08, 0.38), frame, M.Metal);
    }
    b.add('block', new Vector3(0.18, 0.05, 0.05), at(0, 0.12, -0.08), frame, M.Metal);
  },
};
