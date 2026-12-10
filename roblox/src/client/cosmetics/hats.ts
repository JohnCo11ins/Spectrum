import { Build, M, at, rgb, turn } from './kit';

/**
 * Hats (plan 11.01), designed in head widths with the origin on the top of the head, Y up and
 * the animal facing -Z. Each fits all three animals because the wearer scales it to the head.
 */

const STRAW = rgb(222, 190, 116);
const STRAW_DARK = rgb(184, 148, 80);
const GOLD = rgb(255, 196, 52);

type HatFn = (b: Build) => void;

export const HATS: Record<string, HatFn> = {
  hat_none: () => {},

  hat_straw: (b) => {
    const tilt = turn(-0.12, 0, 0.06);
    b.add('cyl', new Vector3(1.95, 0.05, 1.95), tilt.mul(at(0, 0.02, 0)), STRAW, M.Fabric);
    b.add('cyl', new Vector3(2.0, 0.035, 2.0), tilt.mul(at(0, 0.0, 0)), STRAW_DARK, M.Fabric);
    b.add('cyl', new Vector3(1.0, 0.42, 1.0), tilt.mul(at(0, 0.23, 0)), STRAW, M.Fabric);
    b.add('egg', new Vector3(1.0, 0.24, 1.0), tilt.mul(at(0, 0.44, 0)), STRAW, M.Fabric);
    b.add('cyl', new Vector3(1.03, 0.11, 1.03), tilt.mul(at(0, 0.09, 0)), rgb(178, 46, 40), M.Fabric);
    // A wheat stalk tucked in the band.
    b.add('block', new Vector3(0.03, 0.5, 0.03), tilt.mul(at(0.48, 0.3, -0.15)).mul(turn(0.2, 0, -0.35)), STRAW_DARK, M.Fabric);
    b.add('egg', new Vector3(0.08, 0.2, 0.08), tilt.mul(at(0.57, 0.55, -0.2)).mul(turn(0.2, 0, -0.35)), rgb(232, 196, 96), M.Fabric);
  },

  hat_beanie: (b) => {
    const knit = rgb(46, 150, 140);
    b.add('egg', new Vector3(1.08, 0.8, 1.08), at(0, 0.12, 0.02), knit, M.Fabric);
    b.add('cyl', new Vector3(1.12, 0.24, 1.12), at(0, -0.02, 0.02), knit.Lerp(rgb(0, 0, 0), 0.2), M.Fabric);
    for (let i = 0; i < 3; i++) b.add('cyl', new Vector3(1.13, 0.035, 1.13), at(0, -0.1 + i * 0.08, 0.02), rgb(240, 232, 214), M.Fabric);
    b.add('ball', new Vector3(0.34, 0.34, 0.34), at(0, 0.56, 0.02), rgb(240, 232, 214), M.Fabric);
  },

  hat_cap: (b) => {
    const blue = rgb(40, 82, 160);
    b.add('egg', new Vector3(1.04, 0.62, 1.04), at(0, 0.06, 0.04), blue, M.Fabric);
    b.add('block', new Vector3(0.82, 0.045, 0.6), at(0, -0.01, -0.6).mul(turn(0.12, 0, 0)), blue.Lerp(rgb(0, 0, 0), 0.25), M.Fabric);
    b.add('egg', new Vector3(0.82, 0.05, 0.3), at(0, -0.01, -0.88).mul(turn(0.12, 0, 0)), blue.Lerp(rgb(0, 0, 0), 0.25), M.Fabric);
    b.add('ball', new Vector3(0.1, 0.1, 0.1), at(0, 0.37, 0.04), blue, M.Fabric);
    // A cream patch with a little red barn on the front.
    b.add('egg', new Vector3(0.42, 0.28, 0.06), at(0, 0.14, -0.45).mul(turn(-0.5, 0, 0)), rgb(244, 234, 210), M.Fabric);
    b.add('block', new Vector3(0.16, 0.12, 0.02), at(0, 0.13, -0.49).mul(turn(-0.5, 0, 0)), rgb(186, 46, 38), M.Fabric);
  },

  hat_pail: (b) => {
    const tin = rgb(186, 192, 198);
    b.add('cyl', new Vector3(0.98, 0.78, 0.98), turn(0.1, 0, -0.12).mul(at(0, 0.34, 0)), tin, M.Metal);
    b.add('cyl', new Vector3(1.06, 0.08, 1.06), turn(0.1, 0, -0.12).mul(at(0, -0.03, 0)), tin.Lerp(rgb(255, 255, 255), 0.2), M.Metal);
    b.add('cyl', new Vector3(1.02, 0.06, 1.02), turn(0.1, 0, -0.12).mul(at(0, 0.5, 0)), tin.Lerp(rgb(0, 0, 0), 0.15), M.Metal);
    // The handle, swung down to one side.
    for (let i = 0; i < 7; i++) {
      const a = (i / 6) * math.pi;
      b.add('block', new Vector3(0.05, 0.05, 0.2), turn(0.1, 0, -0.12).mul(at(0.53, 0.1 - math.sin(a) * 0.35, math.cos(a) * 0.5)).mul(turn(a, 0, 0)), tin.Lerp(rgb(0, 0, 0), 0.3), M.Metal);
    }
  },

  hat_cowboy: (b) => {
    const leather = rgb(140, 88, 48);
    const dark = rgb(92, 56, 30);
    b.add('egg', new Vector3(1.95, 0.09, 1.6), at(0, 0.02, 0), leather, M.Fabric);
    for (const side of [-1, 1]) b.add('egg', new Vector3(0.62, 0.09, 1.5), at(side * 0.82, 0.16, 0).mul(turn(0, 0, side * 0.75)), leather, M.Fabric);
    b.add('egg', new Vector3(0.92, 0.7, 0.86), at(0, 0.32, 0), leather, M.Fabric);
    b.add('block', new Vector3(0.04, 0.2, 0.6), at(0, 0.62, 0), dark, M.Fabric);
    b.add('cyl', new Vector3(0.93, 0.1, 0.87), at(0, 0.12, 0), dark, M.Fabric);
    b.add('ball', new Vector3(0.1, 0.1, 0.1), at(0.44, 0.12, -0.12), GOLD, M.Metal);
  },

  hat_flowers: (b) => {
    const petals = [rgb(255, 160, 190), rgb(255, 252, 244), rgb(196, 160, 255), rgb(255, 214, 90)];
    b.hoop(at(0, 0.02, 0), 0.5, 18, 0.1, 0.08, rgb(80, 140, 60), M.Grass);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * math.pi * 2;
      const c = new CFrame(math.cos(a) * 0.52, 0.06, math.sin(a) * 0.52).mul(turn(0, -a, 0)).mul(turn(0, 0, -0.5));
      const col = petals[i % petals.size()];
      for (let k = 0; k < 5; k++) {
        const t = (k / 5) * math.pi * 2;
        b.add('egg', new Vector3(0.1, 0.17, 0.05), c.mul(turn(0, math.pi / 2, 0)).mul(at(math.cos(t) * 0.09, math.sin(t) * 0.09, 0)).mul(turn(0, 0, t - math.pi / 2)), col, M.Fabric);
      }
      b.add('ball', new Vector3(0.09, 0.09, 0.09), c.mul(at(0.02, 0, 0)), rgb(250, 200, 50), M.SmoothPlastic);
      b.add('egg', new Vector3(0.16, 0.04, 0.08), new CFrame(math.cos(a + 0.35) * 0.5, 0.02, math.sin(a + 0.35) * 0.5).mul(turn(0, -a, 0.3)), rgb(96, 160, 70), M.Grass);
    }
  },

  hat_chef: (b) => {
    const white = rgb(250, 250, 246);
    b.add('cyl', new Vector3(0.98, 0.34, 0.98), at(0, 0.15, 0), white, M.Fabric);
    b.add('egg', new Vector3(1.32, 0.78, 1.32), at(0, 0.62, 0), white, M.Fabric);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * math.pi * 2;
      b.add('ball', new Vector3(0.55, 0.55, 0.55), at(math.cos(a) * 0.38, 0.78, math.sin(a) * 0.38), white, M.Fabric);
    }
    b.add('cyl', new Vector3(1.0, 0.03, 1.0), at(0, 0.3, 0), rgb(226, 226, 220), M.Fabric);
  },

  hat_top: (b) => {
    const black = rgb(28, 26, 30);
    b.add('cyl', new Vector3(1.55, 0.06, 1.4), at(0, 0.02, 0), black, M.SmoothPlastic);
    b.add('cyl', new Vector3(0.94, 1.0, 0.88), at(0, 0.53, 0), black, M.SmoothPlastic);
    b.add('cyl', new Vector3(0.96, 0.15, 0.9), at(0, 0.13, 0), rgb(140, 24, 40), M.Fabric);
    b.add('cyl', new Vector3(0.96, 0.03, 0.9), at(0, 1.02, 0), rgb(50, 48, 54), M.SmoothPlastic);
    // A playing card tucked in the band.
    b.add('block', new Vector3(0.02, 0.3, 0.2), at(0.48, 0.25, 0.05).mul(turn(0, 0, -0.15)), rgb(250, 248, 240));
    b.add('block', new Vector3(0.025, 0.08, 0.08), at(0.49, 0.26, 0.05).mul(turn(0, 0, -0.15)).mul(turn(math.pi / 4, 0, 0)), rgb(200, 30, 40));
  },

  hat_viking: (b) => {
    const steel = rgb(150, 156, 164);
    const bronze = rgb(176, 120, 60);
    b.add('egg', new Vector3(1.08, 0.86, 1.08), at(0, 0.08, 0), steel, M.Metal);
    b.add('cyl', new Vector3(1.11, 0.13, 1.11), at(0, -0.02, 0), bronze, M.Metal);
    b.add('block', new Vector3(0.12, 0.5, 0.06), at(0, 0.2, -0.5), bronze, M.Metal);
    b.add('block', new Vector3(0.08, 0.06, 1.08), at(0, 0.42, 0), bronze, M.Metal);
    for (const side of [-1, 1]) {
      let p = new Vector3(side * 0.5, 0.2, 0);
      let dir = new Vector3(side, 0.35, 0).Unit;
      let w = 0.24;
      for (let k = 0; k < 6; k++) {
        const len = 0.16;
        const c = CFrame.lookAt(p, p.add(dir)).mul(at(0, 0, -len / 2));
        b.add('tube', new Vector3(w, w, len + 0.02), c, rgb(240, 230, 200), M.SmoothPlastic);
        p = p.add(dir.mul(len));
        dir = dir.add(new Vector3(0, 0.35, 0)).Unit;
        w *= 0.82;
      }
      b.add('ball', new Vector3(w, w, w), new CFrame(p), rgb(240, 230, 200));
    }
  },

  hat_tricorn: (b) => {
    const black = rgb(32, 28, 30);
    b.add('egg', new Vector3(0.98, 0.56, 0.98), at(0, 0.14, 0), black, M.Fabric);
    b.add('cyl', new Vector3(1.5, 0.05, 1.5), at(0, 0.02, 0), black, M.Fabric);
    // Three upturned brim walls make the triangle, one corner pointing forward.
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * math.pi * 2 + math.pi / 2 + math.pi / 3;
      const mid = new CFrame(math.cos(a) * 0.52, 0.2, math.sin(a) * 0.52).mul(turn(0, -a + math.pi / 2, 0));
      b.add('block', new Vector3(1.35, 0.5, 0.05), mid.mul(turn(-0.3, 0, 0)), black, M.Fabric);
      b.add('block', new Vector3(1.35, 0.05, 0.07), mid.mul(turn(-0.3, 0, 0)).mul(at(0, 0.25, 0)), GOLD, M.Metal);
    }
    b.add('egg', new Vector3(0.14, 0.1, 0.7), at(0.3, 0.5, 0.1).mul(turn(0.7, 0.4, 0)), rgb(250, 248, 240), M.Fabric);
    b.add('ball', new Vector3(0.16, 0.16, 0.16), at(0.36, 0.42, -0.42), rgb(200, 30, 40), M.Fabric);
  },

  hat_crown: (b) => {
    const velvet = rgb(150, 24, 40);
    const fur = rgb(246, 240, 228);
    b.add('egg', new Vector3(0.88, 0.62, 0.88), at(0, 0.16, 0), velvet, M.Fabric);
    b.hoop(at(0, 0.12, 0), 0.47, 16, 0.06, 0.28, GOLD, M.Metal);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * math.pi * 2;
      b.add('ball', new Vector3(0.17, 0.17, 0.17), at(math.cos(a) * 0.5, -0.03, math.sin(a) * 0.5), fur, M.Fabric);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * math.pi * 2;
      const d = i % 2 === 0 ? 0.32 : 0.23;
      const c = new CFrame(math.cos(a) * 0.48, 0.26, math.sin(a) * 0.48).mul(turn(0, -a, 0));
      b.add('block', new Vector3(0.04, d, d), c.mul(turn(math.pi / 4, 0, 0)), GOLD, M.Metal);
      b.add('ball', new Vector3(0.08, 0.08, 0.08), c.mul(at(0, d * 0.71 + 0.02, 0)), fur);
      if (i % 2 === 0) b.add('block', new Vector3(0.04, 0.1, 0.1), c.mul(at(0.03, 0.12, 0)).mul(turn(math.pi / 4, 0, 0)), [rgb(225, 35, 60), rgb(40, 120, 255), rgb(40, 190, 110), rgb(225, 35, 60)][i / 2], M.Glass);
    }
    b.add('ball', new Vector3(0.14, 0.14, 0.14), at(0, 0.5, 0), GOLD, M.Metal);
    b.add('block', new Vector3(0.035, 0.14, 0.035), at(0, 0.62, 0), GOLD, M.Metal);
    b.add('block', new Vector3(0.1, 0.035, 0.035), at(0, 0.63, 0), GOLD, M.Metal);
  },
};
