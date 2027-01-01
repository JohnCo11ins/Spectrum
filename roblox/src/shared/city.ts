import type { PlantSite, SiteId } from './badegg';
import { MOODS, cityMood, type CityMood } from './citylife';
import type { FarmPlan, Spot } from './mapgen';
import { Rng } from './rng';

/**
 * New Yolk City: the Bad Egg map, in plain grey blocks (phase 1: is it fun to play?). Streets,
 * squares and indoor lanes are rectangles; everything between them is building. The plan below is
 * the drawing in the city mode document, x to the east and y to the south in studs; the world
 * puts its middle at the origin.
 *
 * Every street has one floor, so the ground is a height for each (x, z): the street at 0, Fountain
 * Plaza 4 up, the metro 14 down, and ramps between. The four balconies are props over the street.
 * The attackers start in the south, the defenders in the north.
 */
type Rect = readonly [x0: number, y0: number, x1: number, y1: number];

export const CITY_HALF = 232;
/** The middle of the drawing. */
const MID_X = 194;
const MID_Y = 218;
/** Nobody gets over the rooftops: an unseen lid, lower than the lowest building. */
export const LID = 48;
const LOWEST = 56;
const TALLEST = 108;
/** Tall cover can't be climbed (a jump and a pull up reach about 11), low cover can be fired over. */
export const TALL = 16;
export const LOW = 4;
export const BALCONY = 16;
const PLAZA = 4;
const METRO = -14;
/** The metro's ceiling, over its platform. */
const METRO_TOP = -2;
/** Buildings start below the lowest floor, and stand this far out past the streets at the edge. */
const DEEP = -18;
const MARGIN = 14;

/** Where you can walk, by name; a blank name is part of the place beside it. */
const WALK: readonly (readonly [name: string, x0: number, y0: number, x1: number, y1: number])[] = [
  ['FIRE STATION', 150, 14, 234, 54],
  ['BAKERY STREET', 84, 24, 150, 46],
  ['', 84, 24, 108, 62],
  ['FOUNTAIN PLAZA', 26, 60, 124, 152],
  ['LADDER LANE', 234, 24, 300, 46],
  ['', 276, 24, 300, 72],
  ['BUS DEPOT', 262, 70, 362, 162],
  ['MAIN STREET', 174, 54, 206, 206],
  ['BANK LOBBY', 124, 96, 174, 118],
  ['POST OFFICE', 206, 104, 262, 126],
  ['CLOCK SQUARE', 154, 204, 252, 266],
  ['NOODLE ALLEY', 96, 206, 154, 224],
  ['', 96, 152, 114, 224],
  ['', 252, 222, 270, 240],
  ['METRO', 270, 200, 322, 242],
  ['', 282, 162, 300, 200],
  ['MAIN STREET', 218, 266, 252, 378],
  ['ARCH WALK', 26, 152, 50, 232],
  ['PARK GATE', 26, 230, 80, 248],
  ['', 58, 248, 80, 268],
  ['DUCK PARK', 24, 268, 82, 394],
  ['RIVER ROAD', 24, 394, 142, 420],
  ['TRAM YARD', 142, 376, 256, 426],
  ['CRANE ROAD', 256, 376, 364, 400],
  ['BUILDING SITE', 312, 272, 364, 400],
  ['LOADING GATE', 312, 252, 334, 272],
  ['', 312, 250, 362, 254],
  ['TRUCK RAMP', 338, 162, 362, 254],
  ['MARKET HALL', 82, 300, 218, 330],
  ['ARCADE', 252, 338, 312, 360],
];

/** What a street is made of underfoot, and what sort of walls stand along it. */
export type Under = 'road' | 'paving' | 'cobble' | 'marble' | 'boards' | 'tiles' | 'carpet' | 'grass' | 'dirt' | 'yard';
export type Along = 'shops' | 'homes' | 'works' | 'bank' | 'post' | 'market' | 'arcade' | 'metro';
/** One for each of WALK, in its order. */
const KIND: readonly (readonly [Under, Along])[] = [
  ['yard', 'works'], ['paving', 'shops'], ['paving', 'shops'], ['paving', 'shops'], ['road', 'works'], ['road', 'works'], ['yard', 'works'],
  ['paving', 'shops'], ['marble', 'bank'], ['boards', 'post'], ['cobble', 'shops'], ['cobble', 'shops'], ['cobble', 'shops'], ['tiles', 'shops'],
  ['tiles', 'metro'], ['tiles', 'shops'], ['paving', 'shops'], ['cobble', 'shops'], ['cobble', 'homes'], ['cobble', 'homes'], ['grass', 'homes'],
  ['paving', 'homes'], ['yard', 'works'], ['road', 'works'], ['dirt', 'works'], ['dirt', 'works'], ['dirt', 'works'], ['road', 'works'],
  ['tiles', 'market'], ['carpet', 'arcade'],
];
/** The indoor places under a building of their own, and how high their ceilings are. */
const HALLS = ['BANK LOBBY', 'POST OFFICE', 'MARKET HALL', 'ARCADE'];
export const CEILING = 20;

/** Things in the street: `low` ones can be seen and fired over. */
const COVER: readonly (readonly [name: string, x0: number, y0: number, x1: number, y1: number, low?: true])[] = [
  ['fountain', 62, 90, 86, 114],
  ['news kiosk', 100, 72, 110, 84],
  ['planter', 34, 74, 50, 78, true],
  ['planter', 60, 134, 78, 138, true],
  ['taxi', 88, 126, 97, 144, true],
  ['statue', 28, 100, 40, 112],
  ['flower stall', 28, 140, 42, 148],
  ['bus 1', 280, 92, 290, 126],
  ['bus 2', 320, 88, 330, 122],
  ['ticket booth', 346, 98, 358, 110],
  ['tyre stack', 302, 146, 312, 154],
  ['benches', 334, 138, 350, 142, true],
  ['pillar', 303, 80, 308, 85],
  ['parked bus', 176, 120, 186, 154],
  ['taxi', 195, 72, 204, 90, true],
  ['delivery van', 192, 164, 204, 182],
  ['newsstand', 178, 186, 188, 194],
  ['road works', 188, 58, 200, 66],
  ['clock tower', 194, 226, 210, 242],
  ['hot dog cart', 162, 228, 172, 238],
  ['tram shelter', 222, 252, 240, 260],
  ['bollards', 232, 210, 246, 214, true],
  ['car', 222, 284, 231, 302, true],
  ['garbage truck', 236, 310, 248, 336],
  ['skip', 220, 346, 232, 358],
  ['sign lorry', 234, 366, 250, 374],
  ['hedge', 26, 290, 52, 298],
  ['hedge', 58, 318, 80, 326],
  ['bandstand', 34, 344, 54, 362],
  ['ice cream van', 62, 372, 78, 384],
  ['crates', 38, 176, 48, 186],
  ['bins', 28, 204, 38, 212],
  ['gate post', 44, 230, 50, 240],
  ['pipe stack', 318, 368, 342, 374],
  ['site cabin', 344, 330, 362, 342],
  ['cement mixer', 318, 308, 332, 320],
  ['digger', 340, 288, 352, 302],
  ['pallets', 340, 192, 350, 200],
  ['scaffold stair', 352, 224, 362, 234],
  ['ticket gates', 284, 214, 288, 234],
  ['bench', 302, 222, 314, 226, true],
  ['fruit stall', 100, 310, 114, 320],
  ['fish stall', 128, 302, 142, 314],
  ['cheese stall', 156, 314, 170, 328],
  ['bread stall', 186, 302, 200, 314],
  ['arcade machines', 276, 338, 284, 350],
  ['fire engine', 184, 18, 212, 28],
  ['hose cart', 178, 42, 190, 50],
  ['tram', 184, 396, 226, 406],
  ['bus shelter', 144, 390, 150, 404],
  ['fence panel', 262, 386, 270, 400],
  ['teller desks', 144, 96, 150, 109],
  ['parcel wall', 232, 113, 238, 126],
  ['van', 96, 404, 114, 414],
  ['bakery van', 118, 36, 136, 46],
  ['ladder truck', 252, 24, 270, 33],
  ['noodle cart', 112, 206, 122, 214],
  ['cable drums', 290, 380, 300, 388],
  ['phone boxes', 198, 92, 206, 100],
  ['cash machines', 162, 109, 168, 118],
  ['ivy trellis', 26, 156, 36, 162],
  ['billboard', 152, 210, 156, 218],
  ['cafe umbrellas', 184, 246, 196, 254, true],
];

interface Ramp {
  at: Rect;
  /** Which way it runs, and its floor at the low-numbered and the high-numbered end. */
  along: 'x' | 'y';
  from: number;
  to: number;
}
const RAMPS: readonly Ramp[] = [
  { at: [84, 50, 108, 60], along: 'y', from: 0, to: PLAZA },
  { at: [124, 96, 136, 118], along: 'x', from: PLAZA, to: 0 },
  { at: [96, 152, 114, 168], along: 'y', from: PLAZA, to: 0 },
  { at: [26, 152, 50, 168], along: 'y', from: PLAZA, to: 0 },
  { at: [252, 222, 270, 240], along: 'x', from: 0, to: METRO },
  { at: [282, 162, 300, 200], along: 'y', from: 0, to: METRO },
];
const PLAZA_AT: Rect = [26, 60, 124, 152];
const METRO_AT: Rect = [270, 200, 322, 242];

/** Balconies, each with the stairs up to it (which climb northwards). */
const BALCONIES: readonly { at: Rect; stairs: Rect; rail: 'x0' | 'x1' }[] = [
  { at: [106, 160, 114, 186], stairs: [106, 186, 114, 206], rail: 'x0' },
  { at: [114, 90, 124, 122], stairs: [114, 122, 124, 142], rail: 'x0' },
  { at: [262, 106, 272, 140], stairs: [262, 140, 272, 160], rail: 'x1' },
  { at: [352, 272, 364, 298], stairs: [352, 298, 364, 318], rail: 'x0' },
];

const PLANT: Record<SiteId, Rect> = { A: [54, 84, 94, 122], B: [292, 88, 318, 132] };
const START: readonly [number, number][] = [[188, 388], [196, 37]];

export interface CityBox {
  name: string;
  /** A floor: what it is made of. */
  under?: Under;
  x: number;
  z: number;
  /** Size across (x) and deep (z). */
  w: number;
  d: number;
  /** Its foot and its top. */
  y0: number;
  y1: number;
  /** A ramp: which end is high. */
  up?: '+x' | '-x' | '+z' | '-z';
}

export interface CitySign {
  text: string;
  x: number;
  y: number;
  z: number;
  /** Out from the wall. */
  nx: number;
  nz: number;
  w: number;
}

export interface CityPlan {
  floors: CityBox[];
  ramps: CityBox[];
  buildings: CityBox[];
  cover: CityBox[];
  balconies: CityBox[];
  rails: CityBox[];
  signs: CitySign[];
  sites: PlantSite[];
  lamps: [number, number, number][];
  /** Every street, for the map: x, z, width, depth. */
  streets: [number, number, number, number][];
  places: { name: string; x: number; z: number; w: number; d: number }[];
}

const inside = (r: Rect, x: number, y: number) => x >= r[0] && x < r[2] && y >= r[1] && y < r[3];

/** The ramp at a point of the drawing, as an index, or -1. */
function rampAt(x: number, y: number): number {
  for (let i = 0; i < RAMPS.size(); i++) if (inside(RAMPS[i].at, x, y)) return i;
  return -1;
}

/** The floor at a point of the drawing. */
function floorAt(x: number, y: number): number {
  const i = rampAt(x, y);
  if (i >= 0) {
    const r = RAMPS[i];
    const [a, b, v] = r.along === 'x' ? [r.at[0], r.at[2], x] : [r.at[1], r.at[3], y];
    return r.from + ((r.to - r.from) * (v - a)) / (b - a);
  }
  if (inside(PLAZA_AT, x, y)) return PLAZA;
  if (inside(METRO_AT, x, y)) return METRO;
  return 0;
}

function street(x: number, y: number): boolean {
  for (const [, x0, y0, x1, y1] of WALK) if (x >= x0 && x < x1 && y >= y0 && y < y1) return true;
  return false;
}

/** A point of the drawing, in the world. */
export function cityAt(x: number, y: number): [number, number] {
  return [x - MID_X, y - MID_Y];
}

/** What sort of street this spot in the world is. */
export function streetKind(x: number, z: number): { under: Under; along: Along; name: string } | undefined {
  const [px, py] = [x + MID_X, z + MID_Y];
  const i = WALK.findIndex(([, x0, y0, x1, y1]) => px >= x0 && px < x1 && py >= y0 && py < y1);
  return i < 0 ? undefined : { under: KIND[i][0], along: KIND[i][1], name: WALK[i][0] };
}

/** Is there building at this spot in the world, rather than street? */
export function citySolid(x: number, z: number): boolean {
  return !street(x + MID_X, z + MID_Y);
}

/** The floor of the city at a point in the world. */
export function cityHeight(x: number, z: number): number {
  return floorAt(x + MID_X, z + MID_Y);
}

/** The fastest anyone goes on foot: Eggbert's dash, with room to spare. */
export const STREET_SPEED = 110;

/** Could somebody's middle be at this spot? Not in a wall, over the roofs, under the street or off the map. */
export function cityAllowed(x: number, y: number, z: number): boolean {
  const px = x + MID_X;
  const py = z + MID_Y;
  // (A shoulder can lean a little into a wall, so only well inside one counts.)
  let inside = false;
  for (const d of [0, 2, -2]) if (street(px + d, py) || street(px, py + d)) inside = true;
  return inside && y < LID && y > floorAt(px, py) - 4;
}

/** Is this spot in the world open street, at least `gap` from any wall or cover? */
export function cityOpen(x: number, z: number, gap = 0): boolean {
  const px = x + MID_X;
  const py = z + MID_Y;
  for (const [dx, dy] of gap > 0 ? [[0, 0], [gap, 0], [-gap, 0], [0, gap], [0, -gap], [gap, gap], [gap, -gap], [-gap, gap], [-gap, -gap]] : [[0, 0]])
    if (!street(px + dx, py + dy)) return false;
  for (const [, x0, y0, x1, y1] of COVER) if (px > x0 - gap && px < x1 + gap && py > y0 - gap && py < y1 + gap) return false;
  for (const b of BALCONIES) {
    const s = b.stairs;
    if (px > s[0] - gap && px < s[2] + gap && py > s[1] - gap && py < s[3] + gap) return false;
  }
  return true;
}

/** The nearest open spot to a point in the world, for an egg that fell somewhere nobody can stand. */
export function nearestOpen(x: number, z: number, gap = 2): [number, number] {
  if (cityOpen(x, z, gap)) return [x, z];
  for (let r = 2; r < 200; r += 2)
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * math.pi * 2;
      const [nx, nz] = [x + math.cos(a) * r, z + math.sin(a) * r];
      if (cityOpen(nx, nz, gap)) return [nx, nz];
    }
  return [x, z];
}

/** Every line the drawing has across (or down) it, in order, with none twice. */
function lines(of: (r: Rect) => [number, number], lo: number, hi: number): number[] {
  const all: number[] = [lo, hi];
  for (const [, x0, y0, x1, y1] of WALK) for (const v of of([x0, y0, x1, y1])) all.push(v);
  for (const r of [...RAMPS.map((m) => m.at), PLAZA_AT, METRO_AT]) for (const v of of(r)) all.push(v);
  // (Insertion: a boolean sort doesn't run under the tests' Node shim.)
  const out: number[] = [];
  for (const v of all) {
    let i = out.size();
    while (i > 0 && out[i - 1] > v) i--;
    if (i > 0 && out[i - 1] === v) continue;
    out.insert(i, v);
  }
  return out;
}

const box = (name: string, r: Rect, y0: number, y1: number, up?: CityBox['up']): CityBox => ({
  name, x: (r[0] + r[2]) / 2 - MID_X, z: (r[1] + r[3]) / 2 - MID_Y, w: r[2] - r[0], d: r[3] - r[1], y0, y1, up,
});

/** The streets and the buildings between them, as few big boxes as will cover the drawing exactly. */
function blocks(rng: Rng): { floors: CityBox[]; ramps: CityBox[]; buildings: CityBox[] } {
  const xs = lines((r) => [r[0], r[2]], 24 - MARGIN, 364 + MARGIN);
  const ys = lines((r) => [r[1], r[3]], 14 - MARGIN, 426 + MARGIN);
  const nx = xs.size() - 1;
  const ny = ys.size() - 1;
  // What each cell is: 'b' building, 'r<n>' a ramp, or its floor's height.
  const kind: string[][] = [];
  // Floors of different stuff are different blocks.
  const unders: Under[] = ['road', 'paving', 'cobble', 'marble', 'boards', 'tiles', 'carpet', 'grass', 'dirt', 'yard'];
  const under = (x: number, y: number) => unders.indexOf(streetKind(x - MID_X, y - MID_Y)!.under);
  for (let j = 0; j < ny; j++) {
    const row: string[] = [];
    for (let i = 0; i < nx; i++) {
      const [x, y] = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2];
      const ramp = rampAt(x, y);
      row.push(!street(x, y) ? 'b' : ramp >= 0 ? `r${ramp}` : `${under(x, y)}${floorAt(x, y)}`);
    }
    kind.push(row);
  }
  const floors: CityBox[] = [];
  const ramps: CityBox[] = [];
  const buildings: CityBox[] = [];
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = kind[j][i];
      if (k === '') continue;
      let i1 = i + 1;
      while (i1 < nx && kind[j][i1] === k) i1++;
      let j1 = j + 1;
      for (; j1 < ny; j1++) {
        let whole = true;
        for (let c = i; c < i1; c++) if (kind[j1][c] !== k) whole = false;
        if (!whole) break;
      }
      for (let r = j; r < j1; r++) for (let c = i; c < i1; c++) kind[r][c] = '';
      const at: Rect = [xs[i], ys[j], xs[i1], ys[j1]];
      if (k === 'b') buildings.push(box('building', at, DEEP, math.floor(rng.range(LOWEST, TALLEST))));
      else if (k.sub(1, 1) === 'r') {
        const r = RAMPS[tonumber(k.sub(2))!];
        const up = r.along === 'x' ? (r.to > r.from ? '+x' : '-x') : r.to > r.from ? '+z' : '-z';
        ramps.push(box('ramp', at, math.min(r.from, r.to), math.max(r.from, r.to), up));
        // Something under it, so nobody can fall through its thin end.
        floors.push(box('floor', at, math.min(r.from, r.to) - 4, math.min(r.from, r.to)));
      } else {
        const h = tonumber(k.sub(2))!;
        floors.push({ ...box('floor', at, h - 4, h), under: unders[tonumber(k.sub(1, 1))!] });
        // The metro has a building on top of it.
        if (h === METRO) buildings.push(box('building', at, METRO_TOP, math.floor(rng.range(LOWEST, TALLEST))));
      }
    }
  // The indoor places are the ground floors of buildings.
  for (const [name, x0, y0, x1, y1] of WALK) if (HALLS.includes(name)) buildings.push(box('hall', [x0, y0, x1, y1], CEILING, math.floor(rng.range(LOWEST, LOWEST + 20))));
  return { floors, ramps, buildings };
}

/** A place's name on its two longest walls, up where cover doesn't hide it. */
function signs(): CitySign[] {
  const out: CitySign[] = [];
  for (const [name, x0, y0, x1, y1] of WALK) {
    if (name === '') continue;
    const found: [number, CitySign][] = [];
    const sides: [number, number][] = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    for (const [dx, dy] of sides) {
      const across = dx === 0;
      // The longest run of wall along this side of the rectangle.
      const [a, b] = across ? [x0, x1] : [y0, y1];
      const edge = dx < 0 ? x0 : dx > 0 ? x1 : dy < 0 ? y0 : y1;
      let best: [number, number] = [0, 0];
      let from = a;
      for (let v = a; v <= b; v++) {
        const [px, py] = across ? [v + 0.5, edge + dy * 0.5] : [edge + dx * 0.5, v + 0.5];
        if (v === b || street(px, py)) {
          if (v - from > best[1] - best[0]) best = [from, v];
          from = v + 1;
        }
      }
      const run = best[1] - best[0];
      if (run < 14) continue;
      const mid = (best[0] + best[1]) / 2;
      const [px, py] = across ? [mid, edge] : [edge, mid];
      const low = floorAt(px - dx * 1.5, py - dy * 1.5);
      // Under the metro's ceiling there is less room.
      const y = low < 0 ? low + 8.5 : HALLS.includes(name) ? 15.5 : low + 22.5;
      const w = math.min(run - 4, math.max(16, name.size() * 2.6));
      found.push([run, { text: name, x: px - MID_X, y, z: py - MID_Y, nx: -dx, nz: -dy, w }]);
    }
    for (let n = 0; n < 2 && found.size() > 0; n++) {
      let top = 0;
      for (let i = 1; i < found.size(); i++) if (found[i][0] > found[top][0]) top = i;
      out.push(found[top][1]);
      found.remove(top);
    }
  }
  return out;
}

/** Where a team waits for GO: two rows, clear of cover. Index 0 the attackers', 1 the defenders'. */
function starts(): Spot[][] {
  return START.map(([x, y]) => {
    const spots: Spot[] = [];
    for (const dy of [0, 8, -8])
      for (const dx of [0, 9, -9, 18, -18, 27, -27]) {
        const [wx, wz] = [x + dx - MID_X, y + dy - MID_Y];
        if (spots.size() < 10 && cityOpen(wx, wz, 2.5)) spots.push({ x: wx, z: wz });
      }
    return spots;
  });
}

/** The two painted squares, with their floors. */
export function citySites(): PlantSite[] {
  const sites: PlantSite[] = [];
  for (const id of ['A', 'B'] as const) {
    const [x0, y0, x1, y1] = PLANT[id];
    sites.push({ id, x0: x0 - MID_X, z0: y0 - MID_Y, x1: x1 - MID_X, z1: y1 - MID_Y, y: floorAt(x0, y0) });
  }
  return sites;
}

export function cityPlan(seed: number): CityPlan {
  const { floors, ramps, buildings } = blocks(new Rng(seed));
  const cover: CityBox[] = [];
  for (const [name, x0, y0, x1, y1, low] of COVER) {
    // On a ramp it stands on the lowest corner and is as tall as it should be from the highest.
    const at = [floorAt(x0, y0), floorAt(x1 - 0.01, y0), floorAt(x0, y1 - 0.01), floorAt(x1 - 0.01, y1 - 0.01)];
    cover.push(box(name, [x0, y0, x1, y1], math.min(at[0], at[1], at[2], at[3]), math.max(at[0], at[1], at[2], at[3]) + (low ? LOW : TALL)));
  }
  const balconies: CityBox[] = [];
  const rails: CityBox[] = [];
  for (const b of BALCONIES) {
    const foot = floorAt((b.stairs[0] + b.stairs[2]) / 2, b.stairs[3] + 1);
    const top = foot + BALCONY;
    balconies.push(box('balcony', b.at, top - 1, top));
    ramps.push(box('stairs', b.stairs, foot, top, '-z'));
    const [x0, y0, x1, y1] = b.at;
    rails.push(box('rail', b.rail === 'x0' ? [x0, y0, x0 + 0.6, y1] : [x1 - 0.6, y0, x1, y1], top, top + 3));
  }
  return {
    floors, ramps, buildings, cover, balconies, rails, signs: signs(), sites: citySites(),
    lamps: [
      ...[[280, 212], [312, 212], [280, 234], [312, 234]].map(([x, y]): [number, number, number] => [x - MID_X, METRO_TOP - 1, y - MID_Y]),
      ...[[140, 107], [162, 107], [220, 115], [248, 115], [99, 315], [133, 315], [167, 315], [201, 315], [267, 349], [297, 349]].map(([x, y]): [number, number, number] => [x - MID_X, CEILING - 0.9, y - MID_Y]),
    ],
    streets: WALK.map(([, x0, y0, x1, y1]) => [(x0 + x1) / 2 - MID_X, (y0 + y1) / 2 - MID_Y, x1 - x0, y1 - y0]),
    places: WALK.filter(([name]) => name !== '').map(([name, x0, y0, x1, y1]) => ({ name, x: (x0 + x1) / 2 - MID_X, z: (y0 + y1) / 2 - MID_Y, w: x1 - x0, d: y1 - y0 })),
  };
}

/** The whole plan, in the shape every other map's comes in, with none of the farm in it. */
export function planCity(seed: number, mood: CityMood = cityMood(seed)): FarmPlan {
  return {
    seed,
    half: CITY_HALF,
    // (An afternoon with the sun still over the roofs: lower than that and the plaza is all shade.)
    clock: MOODS[mood].clock,
    weather: MOODS[mood].weather,
    mood,
    biome: 'summer',
    props: [],
    spawns: starts(),
    hillSites: [],
    flagBases: [],
    loot: [],
    waves: [],
    creek: [],
    paths: [],
    lanes: [],
    fields: [],
    borders: [],
    rocks: [],
    mud: [],
    flowers: [],
    bridges: [],
    rimTrees: [],
    backdrop: [],
    name: 'New Yolk City',
    pastures: [],
    pads: [],
    city: cityPlan(seed),
  };
}
