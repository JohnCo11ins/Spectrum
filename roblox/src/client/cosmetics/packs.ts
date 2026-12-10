import { Build, M, at, rgb, turn } from './kit';

/**
 * Jetpack skins (plan 11.03): covers built over each animal's painted-on jetpack. Every skin is
 * a cover for one tank (drawn on both tanks, mirrored) and a piece for the gap between them.
 *
 * Both are designed in a unit box, which the wearer stretches to the real tank (or gap):
 * X across the back (-0.5 to 0.5), Y up (-0.5 bottom to 0.5 top) and Z away from the back.
 * Tank covers stay a little wider than the tank (about 1.15) and leave the bottom tenth open,
 * where the painted nozzle and the flames are.
 */

export interface PackSkin {
  /** One tank's cover; side is 1 for the right tank and -1 for the left. */
  tank: (b: Build, side: number) => void;
  centre?: (b: Build) => void;
}

const dark = (c: Color3, k: number) => c.Lerp(rgb(0, 0, 0), k);
const light = (c: Color3, k: number) => c.Lerp(rgb(255, 255, 255), k);

export const PACKS: Record<string, PackSkin> = {
  pack_standard: { tank: () => {} },

  pack_milkcan: {
    tank: (b) => {
      const tin = rgb(205, 210, 216);
      b.add('cyl', new Vector3(1.18, 0.62, 1.18), at(0, -0.12, 0), tin, M.Metal);
      b.add('egg', new Vector3(1.18, 0.34, 1.18), at(0, 0.18, 0), tin, M.Metal);
      b.add('cyl', new Vector3(0.62, 0.18, 0.62), at(0, 0.36, 0), tin, M.Metal);
      b.add('cyl', new Vector3(0.74, 0.07, 0.74), at(0, 0.46, 0), dark(tin, 0.15), M.Metal);
      b.add('cyl', new Vector3(1.22, 0.05, 1.22), at(0, -0.41, 0), dark(tin, 0.2), M.Metal);
      b.add('cyl', new Vector3(1.2, 0.13, 1.2), at(0, -0.14, 0), rgb(50, 110, 190));
      b.add('cyl', new Vector3(1.205, 0.035, 1.205), at(0, -0.14, 0), rgb(244, 236, 214));
    },
    centre: (b) => {
      b.add('block', new Vector3(1.1, 0.12, 0.3), at(0, 0.12, 0), rgb(150, 104, 62), M.Wood);
      b.add('egg', new Vector3(0.55, 0.42, 0.12), at(0, 0.12, 0.2), rgb(244, 236, 214));
      b.add('egg', new Vector3(0.42, 0.3, 0.13), at(0, 0.12, 0.21), rgb(50, 110, 190));
    },
  },

  pack_barrel: {
    tank: (b) => {
      const oak = rgb(146, 96, 56);
      b.add('egg', new Vector3(1.2, 1.0, 1.2), at(0, 0.02, 0), oak, M.WoodPlanks);
      b.add('cyl', new Vector3(1.12, 0.9, 1.12), at(0, 0.02, 0), oak, M.WoodPlanks);
      for (const y of [-0.3, 0.02, 0.34]) b.add('cyl', new Vector3(1.17 - math.abs(y) * 0.12, 0.06, 1.17 - math.abs(y) * 0.12), at(0, y, 0), rgb(52, 48, 46), M.Metal);
      b.add('cyl', new Vector3(1.0, 0.03, 1.0), at(0, 0.48, 0), dark(oak, 0.3), M.Wood);
    },
    centre: (b) => {
      for (const a of [0.45, -0.45]) b.add('block', new Vector3(1.3, 0.16, 0.18), turn(0, 0, a), rgb(128, 84, 48), M.WoodPlanks);
      b.add('cyl', new Vector3(0.22, 0.2, 0.22), at(0, 0, 0.12).mul(turn(math.pi / 2, 0, 0)), rgb(60, 56, 54), M.Metal);
    },
  },

  pack_watering: {
    tank: (b, side) => {
      const green = rgb(62, 146, 84);
      b.add('cyl', new Vector3(1.16, 0.8, 1.16), at(0, -0.02, 0), green, M.Metal);
      b.add('egg', new Vector3(1.16, 0.24, 1.16), at(0, 0.38, 0), light(green, 0.1), M.Metal);
      b.add('cyl', new Vector3(1.2, 0.06, 1.2), at(0, -0.4, 0), dark(green, 0.25), M.Metal);
      // A spout reaching up and out past the shoulder, with its rose.
      b.add('tube', new Vector3(0.14, 0.14, 0.8), at(side * 0.62, 0.2, 0).mul(turn(0, side * math.pi / 2, 0)).mul(turn(0.75, 0, 0)), green, M.Metal);
      b.add('cyl', new Vector3(0.32, 0.1, 0.32), at(side * 0.92, 0.5, 0).mul(turn(0, 0, -side * 0.8)), rgb(196, 196, 202), M.Metal);
    },
    centre: (b) => {
      b.add('block', new Vector3(0.12, 0.7, 0.14), at(-0.3, 0.3, 0), rgb(62, 146, 84), M.Metal);
      b.add('block', new Vector3(0.12, 0.7, 0.14), at(0.3, 0.3, 0), rgb(62, 146, 84), M.Metal);
      b.add('block', new Vector3(0.72, 0.12, 0.14), at(0, 0.62, 0), rgb(62, 146, 84), M.Metal);
      b.add('egg', new Vector3(0.36, 0.5, 0.1), at(0, -0.05, 0.12), rgb(250, 220, 70));
      b.add('ball', new Vector3(0.2, 0.2, 0.12), at(0, -0.05, 0.16), rgb(180, 110, 40));
    },
  },

  pack_beehive: {
    tank: (b) => {
      const straw = rgb(214, 172, 92);
      const rings: [number, number][] = [
        [1.18, -0.36], [1.22, -0.2], [1.18, -0.04], [1.06, 0.12], [0.88, 0.27], [0.62, 0.4], [0.32, 0.5],
      ];
      for (const [w, y] of rings) b.add('egg', new Vector3(w, 0.2, w), at(0, y, 0), straw.Lerp(rgb(150, 110, 50), (y + 0.4) * 0.18), M.Fabric);
      b.add('egg', new Vector3(0.3, 0.16, 0.1), at(0, -0.3, 0.56), rgb(40, 26, 14));
    },
    centre: (b) => {
      // Honeycomb and a few bees.
      for (let i = 0; i < 7; i++) {
        const a = (i / 6) * math.pi * 2;
        const c = i === 6 ? at(0, 0.05, 0.1) : at(math.cos(a) * 0.24, 0.05 + math.sin(a) * 0.22, 0.1);
        b.add('cyl', new Vector3(0.22, 0.08, 0.22), c.mul(turn(math.pi / 2, 0, 0)), rgb(240, 176, 30), M.Glass, 0.1);
      }
      for (let i = 0; i < 3; i++) {
        const bee = at(-0.35 + i * 0.35, 0.5 + (i % 2) * 0.12, 0.4);
        b.add('egg', new Vector3(0.14, 0.11, 0.18), bee, rgb(250, 200, 40));
        b.add('block', new Vector3(0.145, 0.115, 0.04), bee, rgb(30, 26, 22));
        b.add('egg', new Vector3(0.14, 0.03, 0.08), bee.mul(at(0, 0.07, 0)).mul(turn(0, 0, 0.4)), rgb(240, 250, 255), M.Glass, 0.4);
      }
    },
  },

  pack_tractor: {
    tank: (b) => {
      const red = rgb(198, 46, 36);
      b.add('cyl', new Vector3(1.16, 0.86, 1.16), at(0, 0.02, 0), red, M.Metal);
      for (let i = 0; i < 6; i++) b.add('cyl', new Vector3(1.24, 0.035, 1.24), at(0, -0.28 + i * 0.1, 0), dark(red, 0.35), M.Metal);
      b.add('cyl', new Vector3(1.0, 0.08, 1.0), at(0, 0.48, 0), rgb(60, 56, 54), M.Metal);
      b.add('ball', new Vector3(0.24, 0.24, 0.24), at(0, 0.18, 0.58), rgb(255, 214, 90), M.Neon);
    },
    centre: (b) => {
      b.add('block', new Vector3(1.0, 0.8, 0.8), at(0, 0, 0), rgb(198, 46, 36), M.Metal);
      b.add('block', new Vector3(0.8, 0.6, 0.06), at(0, 0, 0.42), rgb(210, 210, 214), M.DiamondPlate);
      for (let i = 0; i < 5; i++) b.add('block', new Vector3(0.8, 0.04, 0.08), at(0, -0.24 + i * 0.12, 0.45), rgb(60, 56, 54), M.Metal);
      b.add('cyl', new Vector3(0.2, 0.9, 0.2), at(0.22, 0.85, 0), rgb(70, 66, 64), M.Metal);
      b.add('cyl', new Vector3(0.28, 0.06, 0.28), at(0.22, 1.32, 0).mul(turn(0, 0, 0.35)), rgb(60, 56, 54), M.Metal);
    },
  },

  pack_pumpkin: {
    tank: (b, side) => {
      const orange = rgb(236, 128, 30);
      for (let i = 0; i < 5; i++) {
        const x = -0.4 + i * 0.2;
        b.add('egg', new Vector3(0.42, 0.86, 1.2 - math.abs(x) * 0.6), at(x * 1.15, 0.02, 0), i % 2 === 0 ? orange : dark(orange, 0.12), M.SmoothPlastic);
      }
      b.add('cyl', new Vector3(0.14, 0.24, 0.14), at(0, 0.5, 0).mul(turn(0, 0, side * 0.3)), rgb(90, 110, 40), M.Wood);
      for (const s of [-1, 1]) b.add('wedge', new Vector3(0.06, 0.16, 0.2), at(s * 0.2, 0.12, 0.58).mul(turn(0, math.pi / 2, 0)), rgb(255, 210, 90), M.Neon);
      b.add('block', new Vector3(0.5, 0.1, 0.06), at(0, -0.12, 0.58), rgb(255, 210, 90), M.Neon);
    },
    centre: (b) => {
      b.add('tube', new Vector3(0.12, 0.12, 1.2), at(0, 0.3, 0).mul(turn(0, math.pi / 2, 0)), rgb(80, 120, 40), M.Grass);
      for (const x of [-0.25, 0.25]) b.add('egg', new Vector3(0.4, 0.06, 0.32), at(x, 0.4, 0.1).mul(turn(0.3, 0, x)), rgb(90, 150, 50), M.Grass);
    },
  },

  pack_rocket: {
    tank: (b, side) => {
      b.add('cyl', new Vector3(1.14, 0.62, 1.14), at(0, -0.12, 0), rgb(244, 244, 246));
      b.add('cyl', new Vector3(1.16, 0.1, 1.16), at(0, 0.1, 0), rgb(210, 40, 40));
      for (let k = 0; k < 5; k++) b.add('cyl', new Vector3(1.0 - k * 0.2, 0.08, 1.0 - k * 0.2), at(0, 0.2 + k * 0.07, 0), rgb(210, 40, 40));
      b.add('cyl', new Vector3(0.32, 0.04, 0.32), at(0, -0.08, 0.57).mul(turn(math.pi / 2, 0, 0)), rgb(110, 190, 240), M.Glass, 0.2);
      b.add('wedge', new Vector3(0.06, 0.34, 0.4), at(side * 0.66, -0.34, 0).mul(turn(0, side * math.pi / 2, 0)), rgb(210, 40, 40));
      b.add('wedge', new Vector3(0.06, 0.34, 0.4), at(0, -0.34, 0.66), rgb(210, 40, 40));
    },
    centre: (b) => {
      b.add('block', new Vector3(1.0, 0.7, 0.4), at(0, 0, 0), rgb(60, 90, 150), M.Metal);
      b.add('cyl', new Vector3(0.4, 0.05, 0.4), at(0, 0.05, 0.22).mul(turn(math.pi / 2, 0, 0)), rgb(250, 210, 60), M.Neon);
      b.add('cyl', new Vector3(0.5, 0.04, 0.5), at(0, 0.05, 0.21).mul(turn(math.pi / 2, 0, 0)), rgb(200, 200, 210), M.Metal);
    },
  },

  pack_radio: {
    tank: (b) => {
      const wood = rgb(122, 76, 44);
      b.add('cyl', new Vector3(1.16, 0.88, 1.16), at(0, 0.02, 0), wood, M.Wood);
      b.add('cyl', new Vector3(0.84, 0.04, 0.84), at(0, 0.05, 0.57).mul(turn(math.pi / 2, 0, 0)), rgb(214, 190, 150), M.Fabric);
      for (let i = 0; i < 4; i++) b.add('block', new Vector3(0.05, 0.7, 0.04), at(-0.24 + i * 0.16, 0.05, 0.6), rgb(150, 100, 60), M.Wood);
      b.add('cyl', new Vector3(1.2, 0.06, 1.2), at(0, 0.46, 0), rgb(222, 180, 80), M.Metal);
    },
    centre: (b) => {
      b.add('block', new Vector3(1.0, 0.8, 0.6), at(0, 0.05, 0), rgb(122, 76, 44), M.Wood);
      b.add('egg', new Vector3(1.0, 0.4, 0.6), at(0, 0.45, 0), rgb(122, 76, 44), M.Wood);
      b.add('block', new Vector3(0.6, 0.14, 0.04), at(0, 0.25, 0.32), rgb(255, 210, 120), M.Neon);
      for (const x of [-0.25, 0.25]) b.add('cyl', new Vector3(0.18, 0.06, 0.18), at(x, -0.15, 0.32).mul(turn(math.pi / 2, 0, 0)), rgb(222, 180, 80), M.Metal);
      b.add('block', new Vector3(0.04, 1.2, 0.04), at(0.35, 1.0, 0).mul(turn(0, 0, -0.3)), rgb(200, 200, 206), M.Metal);
      b.add('ball', new Vector3(0.1, 0.1, 0.1), at(0.53, 1.57, 0), rgb(220, 40, 40));
    },
  },

  pack_rainbow: {
    tank: (b) => {
      const bands = [rgb(232, 60, 60), rgb(245, 140, 40), rgb(250, 210, 50), rgb(80, 190, 90), rgb(60, 140, 230), rgb(120, 80, 200)];
      bands.forEach((c, i) => b.add('cyl', new Vector3(1.16, 0.14, 1.16), at(0, -0.33 + i * 0.13, 0), c));
      b.add('egg', new Vector3(1.16, 0.26, 1.16), at(0, 0.42, 0), rgb(252, 252, 255));
      for (const [x, z] of [[-0.35, 0.3], [0.35, 0.3], [0, 0.45], [0, -0.3]] as const) b.add('ball', new Vector3(0.5, 0.4, 0.5), at(x, -0.42, z), rgb(252, 252, 255));
    },
    centre: (b) => {
      for (const [x, y, s] of [[-0.3, 0, 0.6], [0.3, 0, 0.6], [0, 0.2, 0.75]] as const) b.add('ball', new Vector3(s, s * 0.8, s * 0.7), at(x, y, 0), rgb(252, 252, 255));
    },
  },

  pack_golden: {
    tank: (b) => {
      const gold = rgb(255, 200, 60);
      b.add('egg', new Vector3(1.2, 1.05, 1.2), at(0, 0.04, 0), gold, M.Metal).Reflectance = 0.25;
      b.add('cyl', new Vector3(1.18, 0.05, 1.18), at(0, -0.1, 0), rgb(255, 236, 160), M.Neon);
    },
    centre: (b) => {
      b.add('egg', new Vector3(0.7, 0.85, 0.4), at(0, 0.05, 0), rgb(255, 200, 60), M.Metal).Reflectance = 0.3;
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * math.pi * 2 + math.pi / 4;
        b.add('block', new Vector3(0.06, 0.2, 0.04), at(math.cos(a) * 0.5, 0.05 + math.sin(a) * 0.5, 0.15).mul(turn(0, 0, a)), rgb(255, 255, 230), M.Neon);
      }
    },
  },
};
