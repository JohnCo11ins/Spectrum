import { VENTS, onMap } from './citylife';
import { CITY_HALF, LOW, cityHeight, citySolid, streetKind, type Along, type CityBox, type CityPlan, type Under } from './city';
import { Rng } from './rng';

/**
 * How New Yolk City looks (Bad Egg): every street, wall and indoor place, and the towers all
 * round. Things in the street get theirs one at a time (DRESS). Only looks: everything here is drawn over the grey map's own walls
 * and cover, which stay what you bump into and what shots hit, so the art can't change a fight.
 * Three rules keep it fair, and test/citylook.test.ts holds them:
 * - at player height, a piece is inside the cover it dresses, flat on the ground, or on a wall,
 * - anything that sticks out over a street is above everyone's head,
 * - walls and ground at player height are calm; bright things go higher.
 *
 * Every piece is plain blocks made by code, so nothing has to be uploaded. Data, not parts: the
 * server makes the parts (server/world/city.ts) and the tests read the same list.
 */
export type RGB = readonly [number, number, number];
export type Surface = 'plain' | 'brick' | 'stone' | 'plaster' | 'glass' | 'metal' | 'wood' | 'leaf' | 'road' | 'paving' | 'cloth' | 'water' | 'glow';

export type Breaks = 'glass' | 'fruit' | 'cloth' | 'metal' | 'hydrant';

export interface Piece {
  /** What it belongs to. */
  of: string;
  shape: 'block' | 'wedge' | 'cylinder' | 'ball';
  x: number;
  y: number;
  z: number;
  /** Size along its own x, y and z (a cylinder's length is its x). */
  w: number;
  h: number;
  d: number;
  /** Turned about y, then its own x, then its own z. */
  ry: number;
  rx: number;
  rz: number;
  color: RGB;
  surface: Surface;
  shadow: boolean;
  /** What it breaks like when it is shot; mended for the next round. Things you can hide behind never have this. */
  breaks?: Breaks;
  /** Pieces that break as one. */
  set?: number;
  /** Lit in the evening. */
  night?: 'window' | 'lamp';
  /** Hangs from its top edge and sways in the wind. */
  sway?: boolean;
  /** Words on its front (its own +z). */
  text?: string;
  ink?: RGB;
}

export interface CityLook {
  pieces: Piece[];
  /** Each building's finish, in the plan's order. */
  walls: { color: RGB; surface: Surface }[];
  /** Names of the cover that has art: its plain block is not drawn. */
  dressed: string[];
}

/** Places in the world, from the drawing. x0, z0, x1, z1. */
const at = (x0: number, y0: number, x1: number, y1: number) => [x0 - 194, y0 - 218, x1 - 194, y1 - 218] as const;
const PLAZA = at(26, 60, 124, 152);
const BAKERY = at(84, 24, 150, 46);

const C = {
  cream: [236, 224, 200], white: [244, 240, 230], iron: [52, 58, 62], glass: [92, 122, 140], dim: [70, 92, 108], lit: [255, 226, 160],
  stone: [206, 198, 182], pale: [224, 216, 198], road: [92, 94, 100], walk: [176, 172, 164], line: [226, 220, 200],
  gold: [246, 190, 62], leaf: [96, 142, 70], leaf2: [122, 164, 82], trunk: [112, 84, 62], water: [120, 190, 214],
  red: [190, 72, 58], teal: [58, 132, 130], navy: [54, 78, 118], mustard: [214, 158, 62], plum: [128, 76, 104], green: [74, 120, 84],
  taxi: [246, 196, 52], tyre: [38, 38, 42], wood: [156, 114, 76], dark: [44, 46, 52],
} satisfies Record<string, RGB>;

/** Soft wall colours, and what trims each. */
const STYLES: readonly { wall: RGB; surface: Surface; trim: RGB }[] = [
  { wall: [184, 120, 98], surface: 'brick', trim: C.cream },
  { wall: [222, 206, 176], surface: 'plaster', trim: C.white },
  { wall: [158, 172, 160], surface: 'plaster', trim: C.cream },
  { wall: [206, 160, 128], surface: 'brick', trim: C.white },
  { wall: [176, 188, 198], surface: 'stone', trim: C.white },
  { wall: [214, 184, 168], surface: 'plaster', trim: C.cream },
];
const AWNINGS: readonly RGB[] = [C.red, C.teal, C.mustard, C.navy, C.green, C.plum];
/** Every shop is a farm joke; no real names. */
const SHOPS = ['CLUCK & COLLECT', 'THE DAILY YOLK', 'HAY THERE BARBERS', 'COOP COFFEE', 'PECKING ORDER BOOKS', 'FOWL PLAY TOYS', 'MOO MOO SHOES', 'HOG WASH LAUNDRY', 'EGGS-ACTLY WATCHES', 'BARNYARD BAGELS', 'FEATHER & CO.', 'THE LAST STRAW HATS',
  'UDDERLY FRESH DAIRY', 'PIG IN A BLANKET BEDS', 'WOOL YOU BE MINE', 'CHICK FLICKS VIDEO', 'GOOSEBUMPS TAILOR', 'HOOF IT TRAVEL', 'NEST EGG SAVINGS', 'THE BARN OWL OPTICIAN', 'SHELL WE DANCE', 'PLUCKY FLORIST', 'RISE & BRINE PICKLES', 'TROUGH TIMES DINER'];

/** A stretch of a building's wall along a finished street. */
export interface Run {
  building: number;
  /** The middle of its foot, its way out, and how long it is. */
  x: number;
  z: number;
  nx: number;
  nz: number;
  w: number;
  /** What sort of street it stands on. */
  along: Along;
  /** The ceiling of an indoor place, if it is in one; and the foot of a wall that starts over the street. */
  ceil?: number;
  base?: number;
  /** The street's floor at its lowest and highest along it, and the roof. */
  low: number;
  high: number;
  top: number;
}

/** The colours underfoot. */
export const UNDER: Record<Under, { color: RGB; surface: Surface }> = {
  road: { color: [92, 94, 100], surface: 'road' }, paving: { color: [176, 172, 164], surface: 'paving' }, cobble: { color: [158, 150, 138], surface: 'paving' },
  marble: { color: [186, 176, 158], surface: 'plain' }, boards: { color: [164, 126, 88], surface: 'wood' }, tiles: { color: [168, 168, 160], surface: 'plain' },
  carpet: { color: [78, 66, 104], surface: 'cloth' }, grass: { color: [124, 158, 84], surface: 'leaf' }, dirt: { color: [168, 142, 110], surface: 'stone' }, yard: { color: [136, 134, 130], surface: 'stone' },
};

/** Is the street on a slope here? */
function sloping(x: number, z: number): boolean {
  const h = cityHeight(x, z);
  return h !== math.floor(h);
}

/** Every stretch of wall that faces a street. */
export function wallRuns(city: CityPlan): Run[] {
  const out: Run[] = [];
  const over = city.buildings.filter((b) => b.y0 > -10);
  /** What hangs over this spot: a building's underside, or nothing. */
  const roof = (x: number, z: number) => over.find((b) => math.abs(x - b.x) < b.w / 2 && math.abs(z - b.z) < b.d / 2)?.y0;
  city.buildings.forEach((b, building) => {
    const raised = b.y0 > -10;
    for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const long = nx === 0 ? b.w : b.d;
      const [ex, ez] = [b.x + (nx * b.w) / 2, b.z + (nz * b.d) / 2];
      const spot = (s: number): [number, number] => (nx === 0 ? [b.x - long / 2 + s, ez + nz * 0.5] : [ex + nx * 0.5, b.z - long / 2 + s]);
      let from = -1;
      for (let s = 0; s <= long; s++) {
        const [px, pz] = spot(s + 0.5);
        const open = s < long && !citySolid(px, pz) && !(raised && roof(px, pz) !== undefined);
        // A level stretch and a slope are two walls: shops stand on level ground.
        // So are two sorts of street, or indoors and out.
        const last = spot(s - 0.5);
        const turns = open && from >= 0 && ((s > from + 1 && sloping(...last) !== sloping(px, pz)) || roof(...last) !== roof(px, pz) || streetKind(...last)?.along !== streetKind(px, pz)?.along);
        if (open && from < 0) from = s;
        if ((open && !turns) || from < 0) continue;
        const mid = (from + s) / 2;
        let low = 999;
        let high = -999;
        for (let v = from; v < s; v++) {
          const h = cityHeight(...spot(v + 0.5));
          low = math.min(low, h);
          high = math.max(high, h);
        }
        if (s - from >= 2)
          out.push({ building, x: nx === 0 ? b.x - long / 2 + mid : ex, z: nx === 0 ? ez : b.z - long / 2 + mid, nx, nz, w: s - from, low, high, top: b.y1,
            along: streetKind(...spot(mid))?.along ?? 'shops', ceil: roof(...spot(mid)), base: raised ? b.y0 : undefined });
        from = turns ? s : -1;
      }
    }
  });
  return out;
}

interface Extra { breaks?: Breaks; set?: number; night?: Piece['night']; sway?: boolean; rx?: number; ry?: number; rz?: number; shape?: Piece['shape']; surface?: Surface; shadow?: boolean; text?: string; ink?: RGB }

class Kit {
  pieces: Piece[] = [];
  /** Shops opened so far: no two alike until every name is used. */
  shops = 0;
  firms = 0;
  /** Things that break as one, so far. */
  sets = 0;
  constructor(readonly rng: Rng) {}

  /** A piece by its middle and size. */
  put(of: string, x: number, y: number, z: number, w: number, h: number, d: number, color: RGB, e: Extra = {}): void {
    this.pieces.push({
      of, shape: e.shape ?? 'block', x, y, z, w, h, d, ry: e.ry ?? 0, rx: e.rx ?? 0, rz: e.rz ?? 0,
      color, surface: e.surface ?? 'plain', shadow: e.shadow ?? false, text: e.text, ink: e.ink, breaks: e.breaks, set: e.set, night: e.night, sway: e.sway,
    });
  }

  /** On a wall: `u` along it, `y` up from the world's zero, standing out from `o0` to `o1`. */
  on(r: Run, u: number, y: number, w: number, h: number, o0: number, o1: number, color: RGB, e: Extra = {}): void {
    const o = (o0 + o1) / 2;
    const ry = math.atan2(r.nx, r.nz);
    // Along the wall, as the piece's own x points once turned.
    const [ax, az] = [math.cos(ry), -math.sin(ry)];
    this.put('wall', r.x + ax * u + r.nx * o, y, r.z + az * u + r.nz * o, w, h, o1 - o0, color, { ...e, ry });
  }
}

// ---- buildings -------------------------------------------------------------------------------

/** Lowest thing that may stick out over a street, over its floor. */
export const HEAD = 9.5;
const SHOP_TOP = 17;
const STOREY = 11;

/** The walls of each indoor place: its colour, its trim, and the band along the foot. */
const ROOMS: Partial<Record<Along, { wall: RGB; trim: RGB; foot: RGB; surface: Surface }>> = {
  bank: { wall: [186, 174, 150], trim: [196, 168, 104], foot: [122, 104, 84], surface: 'plain' },
  post: { wall: [160, 172, 154], trim: [84, 118, 96], foot: [96, 120, 104], surface: 'plaster' },
  market: { wall: [182, 182, 168], trim: [92, 138, 134], foot: [110, 150, 146], surface: 'plain' },
  arcade: { wall: [92, 82, 122], trim: [70, 60, 96], foot: [60, 52, 82], surface: 'plaster' },
  metro: { wall: [176, 178, 170], trim: [214, 158, 62], foot: [84, 112, 124], surface: 'plain' },
};

/** A wall indoors: calm panels up to the ceiling. */
function room(k: Kit, r: Run, ceil: number): void {
  const c = ROOMS[r.along] ?? ROOMS.market!;
  const tall = ceil - r.low;
  k.on(r, 0, (r.low + ceil) / 2, r.w, tall, 0, 0.15, c.wall, { surface: c.surface });
  k.on(r, 0, (r.low + r.high + 2.4) / 2, r.w, r.high + 2.4 - r.low, 0, 0.3, c.foot, { surface: 'stone' });
  k.on(r, 0, ceil - 0.6, r.w, 1.2, 0, 0.9, c.trim, { surface: 'plain' });
  k.on(r, 0, ceil - (r.along === 'metro' ? 3 : 9.2), r.w, 0.5, 0, 0.3, r.along === 'arcade' ? [236, 120, 190] : c.trim, { surface: r.along === 'arcade' ? 'glow' : 'plain' });
  const posts = math.floor(r.w / 12);
  for (let i = 0; i < posts; i++) k.on(r, -r.w / 2 + (r.w / posts) * (i + 0.5), (r.low + ceil) / 2, r.along === 'bank' ? 1.8 : 1, tall, 0, 0.55, r.along === 'bank' ? [206, 196, 174] : c.trim, { surface: 'plain' });
}

/** Level with the street where people live: doors, shuttered windows, no shops. */
function home(k: Kit, r: Run, foot: number, bays: number, trim: RGB, n: number): void {
  const bay = r.w / bays;
  for (let i = 0; i < bays; i++) {
    const u = -r.w / 2 + bay * (i + 0.5);
    const c = AWNINGS[(n + 3) % AWNINGS.size()];
    if (i % 4 === 1) {
      k.on(r, u, foot + 5.2, 5.4, 10.4, 0, 0.35, trim, { surface: 'stone' });
      k.on(r, u, foot + 4.8, 4.2, 9.2, 0, 0.45, c, { surface: 'wood' });
      k.on(r, u, foot + 11.2, 6.4, 0.7, 0, 1.8, trim, { surface: 'stone' });
      continue;
    }
    k.on(r, u, foot + 8, 4.6, 7.4, 0, 0.3, trim);
    k.on(r, u, foot + 8, 3.7, 6.5, 0, 0.45, C.dim, { surface: 'glass' });
    for (const e of [-3.2, 3.2]) k.on(r, u + e, foot + 8, 1.5, 7.2, 0, 0.4, c, { surface: 'wood' });
  }
}

const FIRMS = ['FOWL FREIGHT', 'HEN & SONS STORAGE', 'COCKADOODLE CABLES', 'BALE & CO. MOVERS', 'BIG PIG BUILDERS', 'TROTTER TYRES'];

/** Yards and depots: roller doors and high small windows. */
function works(k: Kit, r: Run, foot: number, bays: number, trim: RGB, busy: (u: number, y: number, w: number, h: number) => boolean): void {
  const bay = r.w / bays;
  for (let i = 0; i < bays; i++) {
    const u = -r.w / 2 + bay * (i + 0.5);
    const w = bay - 2.2;
    if (i % 3 !== 1) {
      k.on(r, u, foot + 5.9, w + 0.8, 11.8, 0, 0.3, trim, { surface: 'stone' });
      k.on(r, u, foot + 5.5, w, 11, 0, 0.42, r.z < -150 && r.along === 'works' && math.abs(r.x) < 50 ? [176, 76, 64] : [150, 156, 158], { surface: 'metal' });
      for (const v of [2.5, 5, 7.5]) k.on(r, u, foot + v, w, 0.25, 0, 0.5, [122, 128, 132], { surface: 'metal' });
    } else {
      k.on(r, u, foot + 10.5, w, 3.4, 0, 0.3, trim);
      k.on(r, u, foot + 10.5, w - 0.8, 2.6, 0, 0.45, C.dim, { surface: 'glass' });
    }
  }
  if (r.w >= 30 && !busy(0, foot + 14.7, 26, 3)) k.on(r, 0, foot + 14.7, 26, 3, 0, 0.7, [84, 92, 96], { surface: 'metal', text: FIRMS[k.firms++ % FIRMS.size()], ink: C.cream });
  k.on(r, 0, foot + SHOP_TOP, r.w, 0.9, 0, 0.8, trim, { surface: 'stone' });
}

function facade(k: Kit, r: Run, city: CityPlan, n: number): void {
  if (r.ceil !== undefined) return room(k, r, r.ceil);
  const s = STYLES[r.building % STYLES.size()];
  const deck = city.balconies.find((b) => math.abs(b.x - r.x) < b.w / 2 + r.w / 2 + 1 && math.abs(b.z - r.z) < b.d / 2 + r.w / 2 + 1);
  const ramped = r.high - r.low > 0.5;
  // A building over an indoor place starts at its ceiling.
  const raised = r.base !== undefined;
  const foot = r.base === undefined ? r.high : r.base - SHOP_TOP;
  // A darker foot all along, down to the lowest floor.
  if (!raised) k.on(r, 0, (r.low + foot + 1.6) / 2, r.w, foot + 1.6 - r.low, 0, 0.35, [s.wall[0] * 0.62, s.wall[1] * 0.62, s.wall[2] * 0.62], { surface: 'stone' });
  const bays = math.max(1, math.floor(r.w / 12));
  const bay = r.w / bays;
  const mid = (i: number) => -r.w / 2 + bay * (i + 0.5);
  const level = !ramped && !raised && r.w >= 12;
  const shop = level && r.along === 'shops';
  /** Is a place's name, or a balcony you can stand on, in the way? */
  const busy = (u: number, y: number, w: number, h: number): boolean => {
    const ry = math.atan2(r.nx, r.nz);
    const [px, pz] = [r.x + math.cos(ry) * u, r.z - math.sin(ry) * u];
    for (const q of city.signs)
      if (q.nx === r.nx && q.nz === r.nz && math.abs((q.x - r.x) * r.nx + (q.z - r.z) * r.nz) < 1 && math.abs(q.y - y) < 2.5 + h / 2 && math.sqrt((q.x - px) ** 2 + (q.z - pz) ** 2) < q.w / 2 + w / 2) return true;
    return deck !== undefined && math.abs(y - deck.y1) < 9 && math.abs(px - deck.x) < deck.w / 2 + w && math.abs(pz - deck.z) < deck.d / 2 + w;
  };
  /** Is something tall parked against the shop, where its awning would hang? */
  const blocked = (u: number, w: number): boolean => {
    const ry = math.atan2(r.nx, r.nz);
    const [px, pz] = [r.x + math.cos(ry) * u + r.nx * 2.5, r.z - math.sin(ry) * u + r.nz * 2.5];
    const [hw, hd] = r.nx === 0 ? [w / 2, 2.5] : [2.5, w / 2];
    return [...city.cover.filter((b) => b.y1 - b.y0 > LOW + 5), ...city.balconies, ...city.ramps.filter((b) => b.name === 'stairs')].some((b) => math.abs(b.x - px) < b.w / 2 + hw && math.abs(b.z - pz) < b.d / 2 + hd);
  };
  if (level && r.along === 'homes') home(k, r, foot, bays, s.trim, n);
  if (level && r.along === 'works') works(k, r, foot, bays, s.trim, busy);
  if (raised) k.on(r, 0, r.base! + 0.6, r.w, 1.2, 0, 1, s.trim, { surface: 'stone', shadow: true });
  // The name over the door of an indoor place.
  const name = raised ? streetKind(r.x - r.nx, r.z - r.nz)?.name : undefined;
  if (name !== undefined && name !== '' && r.w >= 12) k.on(r, 0, r.base! + 3.2, math.min(r.w - 2, name.size() * 2.1), 3.4, 0, 0.8, [46, 72, 70], { surface: 'wood', text: name, ink: C.cream });
  if (shop) {
    for (let i = 0; i <= bays; i++) {
      const u = math.clamp(-r.w / 2 + bay * i, -r.w / 2 + 0.6, r.w / 2 - 0.6);
      k.on(r, u, foot + 6.3, 1.2, 12.6, 0, 0.6, s.trim, { surface: 'stone' });
      if (i % 3 === 1) {
        k.on(r, u, foot + 10.7, 0.3, 0.3, 0.6, 2, C.iron, { surface: 'metal' });
        k.on(r, u, foot + 11.6, 1.3, 1.5, 1.3, 2.6, C.lit, { surface: 'glow', shape: 'ball', night: 'lamp' });
      }
    }
    const door = k.rng.int(0, bays);
    for (let i = 0; i < bays; i++) {
      const w = bay - 2.6;
      if (i === door) {
        k.on(r, mid(i), foot + 5.2, 5.6, 10.4, 0, 0.3, s.trim);
        k.on(r, mid(i), foot + 4.9, 4.6, 9.6, 0, 0.45, AWNINGS[n % AWNINGS.size()], { surface: 'wood' });
        k.on(r, mid(i), foot + 6.6, 3.2, 4.6, 0, 0.55, C.dim, { surface: 'glass' });
      } else {
        k.on(r, mid(i), foot + 6.2, w, 8.6, 0, 0.3, s.trim);
        k.on(r, mid(i), foot + 6.2, w - 0.9, 7.7, 0, 0.45, C.dim, { surface: 'glass', breaks: 'glass', night: (n + i) % 3 === 0 ? undefined : 'window' });
        k.on(r, mid(i), foot + 8.3, w - 0.9, 0.3, 0, 0.55, s.trim);
      }
    }
    // Shops two or three bays wide, each with its board, and a striped awning on every other.
    let i = 0;
    while (i < bays) {
      const span = bays - i <= 3 ? bays - i : 2;
      const u = (mid(i) + mid(i + span - 1)) / 2;
      const w = bay * span - 0.8;
      const shopNo = k.shops;
      const c = AWNINGS[shopNo % AWNINGS.size()];
      if (!busy(u, foot + 14.6, w, 3.4)) {
        k.on(r, u, foot + 14.7, w, 3.2, 0, 0.8, c, { surface: 'wood', text: SHOPS[shopNo % SHOPS.size()], ink: C.white });
        if (shopNo % 2 === 0 && !blocked(u, w)) {
          const stripes = math.max(2, math.floor((w - 1) / 2.6));
          const sw = (w - 1) / stripes;
          for (let j = 0; j < stripes; j++) {
            const su = u - (w - 1) / 2 + sw * (j + 0.5);
            k.on(r, su, foot + 12, sw, 0.25, 0.3, 4.6, j % 2 === 0 ? c : C.white, { rx: 0.38, surface: 'cloth', shadow: true });
          }
        }
      }
      k.shops++;
      i += span;
    }
    k.on(r, 0, foot + SHOP_TOP, r.w, 0.9, 0, 1.1, s.trim, { surface: 'stone' });
  }
  // Storeys of windows up to the roof.
  const first = foot + SHOP_TOP + (raised ? 5 : 1.5);
  const storeys = math.floor((r.top - first - 2.5) / STOREY);
  const wide = r.building % 3 === 1;
  for (let f = 0; f < storeys; f++) {
    const y = first + STOREY * f + 5.4;
    for (let i = 0; i < bays; i++) {
      const w = math.min(bay - 2, wide ? 7 : 4.6);
      if (w < 2 || busy(mid(i), y, w, 7)) continue;
      // (High up the frames are too small to see from the street.)
      if (f < 3) k.on(r, mid(i), y, w, 7, 0, 0.3, s.trim);
      k.on(r, mid(i), y, w - 0.9, 6.1, 0, 0.45, k.rng.range(0, 1) < 0.12 ? C.lit : C.glass, { surface: 'glass', night: (i * 7 + f * 5 + n * 3) % 10 < 3 ? 'window' : undefined });
      if (f === 0 && (i + n) % 3 === 0) {
        // A flower box on the first sill.
        k.on(r, mid(i), y - 3.9, w, 1, 0, 1.5, C.wood, { surface: 'wood' });
        k.on(r, mid(i), y - 3.1, w - 0.4, 0.9, 0.2, 1.4, i % 2 === 0 ? C.leaf : C.leaf2, { surface: 'leaf' });
      }
    }
    if (f > 0) k.on(r, 0, y - 5.4, r.w, 0.5, 0, 0.5, s.trim, { surface: 'stone' });
  }
  // The roof's edge.
  k.on(r, 0, r.top - 0.9, r.w, 1.8, 0, 1.6, s.trim, { surface: 'stone', shadow: true });
  // A water tank on some roofs, seen over the edge.
  if (r.w >= 24 && n % 4 === 0) {
    const u = r.w * 0.28;
    for (const e of [-2.6, 2.6]) k.on(r, u + e, r.top + 3, 0.7, 6, -5.6, -4.9, C.iron, { surface: 'metal' });
    for (const e of [-2.6, 2.6]) k.on(r, u + e, r.top + 3, 0.7, 6, -10.6, -9.9, C.iron, { surface: 'metal' });
    k.on(r, u, r.top + 10.5, 9, 9, -12.2, -3.2, C.wood, { shape: 'cylinder', rz: math.pi / 2, surface: 'wood', shadow: true });
    k.on(r, u, r.top + 15, 9.6, 4.6, -12.5, -2.9, C.iron, { shape: 'ball', surface: 'metal' });
  }
  // A fire escape here and there, well over everyone's head.
  if (r.w >= 20 && n % 3 === 1 && !raised)
    for (let f = 1; f < math.min(storeys, 5); f++) {
      const y = first + STOREY * f + 0.9;
      const u = mid(math.floor(bays / 2));
      k.on(r, u, y, 9, 0.3, 0.2, 3.4, C.iron, { surface: 'metal', shadow: true });
      k.on(r, u, y + 2.6, 9, 0.2, 3.2, 3.4, C.iron, { surface: 'metal' });
      for (const e of [-4.4, 0, 4.4]) k.on(r, u + e, y + 1.3, 0.2, 2.6, 3.2, 3.4, C.iron, { surface: 'metal' });
      if (f > 1) k.on(r, u, y - STOREY / 2, 1.4, math.sqrt(STOREY ** 2 + 49), 2, 2.2, C.iron, { surface: 'metal', rz: f % 2 === 0 ? 0.56 : -0.56 });
    }
}

// ---- cover -----------------------------------------------------------------------------------

/** Dresses a piece of cover: everything stays inside its box at player height. */
type Dresser = (k: Kit, b: CityBox, n: number) => void;

/** Parts of a box, by shares of it: middle and size, 0 to 1 from its west, foot and north. */
const inBox = (k: Kit, b: CityBox, of: string) => (u: number, v: number, t: number, w: number, h: number, d: number, color: RGB, e: Extra = {}) =>
  k.put(of, b.x - b.w / 2 + u * b.w, b.y0 + v, b.z - b.d / 2 + t * b.d, w, h, d, color, e);

const planter: Dresser = (k, b) => {
  const p = inBox(k, b, 'planter');
  p(0.5, 1.2, 0.5, b.w, 2.4, b.d, C.stone, { surface: 'stone', shadow: true });
  p(0.5, 2.5, 0.5, b.w, 0.3, b.d, C.pale, { surface: 'stone' });
  p(0.5, 3.3, 0.5, b.w - 0.8, LOW - 2.6, b.d - 0.8, C.leaf, { surface: 'leaf' });
  // Two slim trees: their leaves start higher than anyone on a balcony looks down through.
  for (const u of [0.22, 0.78]) {
    p(u, 10.5, 0.5, 13, 0.8, 0.8, C.trunk, { shape: 'cylinder', rz: math.pi / 2, surface: 'wood' });
    p(u, 20, 0.5, 8, 8, 8, C.leaf, { shape: 'ball', surface: 'leaf', shadow: true });
    p(u, 24, 0.5, 5.6, 5.6, 5.6, C.leaf2, { shape: 'ball', surface: 'leaf' });
  }
};

/** A low car along z, as wide and long as its box. */
const taxi: Dresser = (k, b) => {
  const p = inBox(k, b, 'taxi');
  const long = b.d;
  const w = b.w - 0.3;
  p(0.5, 1.75, 0.5, w, 1.9, long - 0.2, C.taxi, { shadow: true });
  p(0.5, 0.75, 0.5, w - 0.7, 0.6, long - 1, C.dark);
  p(0.5, 3.15, 0.53, w - 0.9, 1.3, long * 0.42, C.dim, { surface: 'glass', shadow: true });
  p(0.5, 3.15, 0.53 - 0.27, w - 0.9, 1.3, long * 0.12, C.dim, { shape: 'wedge', surface: 'glass' });
  p(0.5, 3.15, 0.53 + 0.27, w - 0.9, 1.3, long * 0.12, C.dim, { shape: 'wedge', ry: math.pi, surface: 'glass' });
  p(0.5, 2.78, 0.1, w - 1.4, 0.22, long * 0.14, [232, 180, 40]);
  p(0.5, 3.85, 0.53, w - 1, 0.28, long * 0.44, C.taxi);
  for (const t of [0.34, 0.54, 0.73]) p(0.5, 3.15, t, w - 0.8, 1.3, 0.4, C.taxi);
  for (const t of [0.19, 0.81]) for (const u of [0.07, 0.93]) {
    p(u, 1.15, t, 1.1, 2.3, 2.3, C.tyre, { shape: 'cylinder' });
    p(u, 1.15, t, 1.2, 1.2, 1.2, C.stone, { shape: 'cylinder', surface: 'metal' });
  }
  // A checked stripe down each side.
  for (const u of [0.013, 0.987]) for (let i = 0; i < 8; i++) p(u, 2.15, 0.3 + i * 0.055, 0.06, 0.45, 0.5, i % 2 === 0 ? C.dark : C.white);
  for (const u of [0.18, 0.82]) {
    p(u, 1.95, 0.006, 1.5, 0.6, 0.12, C.lit, { surface: 'glow' });
    p(u, 1.95, 0.994, 1.3, 0.5, 0.12, C.red);
  }
  p(0.5, 1, 0.01, w - 0.4, 0.5, 0.3, C.stone, { surface: 'metal' });
  p(0.5, 1, 0.99, w - 0.4, 0.5, 0.3, C.stone, { surface: 'metal' });
  p(0.5, 4.35, 0.5, 2.8, 0.75, 0.9, C.white, { text: 'TAXI', ink: C.dark });
};

const fountain: Dresser = (k, b) => {
  const p = inBox(k, b, 'fountain');
  const top = b.y1 - b.y0;
  // A block of stone with water down all four sides, as big as the cover it is.
  p(0.5, 1.1, 0.5, b.w, 2.2, b.d, C.pale, { surface: 'stone', shadow: true });
  p(0.5, 2.35, 0.5, b.w - 0.1, 0.3, b.d - 0.1, C.stone, { surface: 'stone' });
  p(0.5, top / 2 + 1, 0.5, b.w - 2, top - 2.5, b.d - 2, C.stone, { surface: 'stone', shadow: true });
  for (const [u, t, w, d] of [[0.5, 0.032, b.w - 7, 0.4], [0.5, 0.968, b.w - 7, 0.4], [0.032, 0.5, 0.4, b.d - 7], [0.968, 0.5, 0.4, b.d - 7]] as const)
    p(u, top / 2 + 0.9, t, w, top - 2.6, d, C.water, { surface: 'water' });
  // Falling in ribbons, with foam where it lands.
  const ribs = 7;
  for (let i = 0; i < ribs; i++) {
    const s = 0.2 + (0.6 * i) / (ribs - 1);
    const c: RGB = i % 2 === 0 ? [176, 220, 234] : [146, 206, 226];
    for (const e of [0.022, 0.978]) {
      p(s, top / 2 + 0.9, e, 0.9 + (i % 3) * 0.3, top - 2.8, 0.3, c, { surface: 'water' });
      p(e, top / 2 + 0.9, s, 0.3, top - 2.8, 0.9 + (i % 3) * 0.3, c, { surface: 'water' });
    }
  }
  for (const e of [0.03, 0.97]) {
    p(0.5, 2.6, e, b.w - 7, 0.9, 0.9, C.white);
    p(e, 2.6, 0.5, 0.9, 0.9, b.d - 7, C.white);
  }
  for (const u of [0.09, 0.91]) for (const t of [0.09, 0.91]) p(u, top / 2 + 1, t, 3.4, top - 2.4, 3.4, C.pale, { surface: 'stone' });
  p(0.5, top - 0.4, 0.5, b.w, 0.8, b.d, C.pale, { surface: 'stone', shadow: true });
  // The golden egg, up where the whole plaza sees it.
  p(0.5, top + 0.15, 0.5, b.w - 3, 0.3, b.d - 3, C.water, { surface: 'water' });
  p(0.5, top + 1.4, 0.5, 2.8, 9, 9, C.pale, { shape: 'cylinder', rz: math.pi / 2, surface: 'stone', shadow: true });
  p(0.5, top + 3.3, 0.5, 1.2, 6.4, 6.4, C.stone, { shape: 'cylinder', rz: math.pi / 2, surface: 'stone' });
  p(0.5, top + 9.4, 0.5, 9.6, 12.6, 9.6, C.gold, { shape: 'ball', surface: 'metal', shadow: true });
};

const kiosk: Dresser = (k, b) => {
  const p = inBox(k, b, 'kiosk');
  const top = b.y1 - b.y0;
  p(0.5, 6.6, 0.5, b.w - 0.6, 13.2, b.d - 0.6, C.green, { surface: 'wood', shadow: true });
  p(0.5, 0.6, 0.5, b.w, 1.2, b.d, C.iron);
  p(0.5, top - 1.4, 0.5, b.w, 2.4, b.d, C.white, { shadow: true, text: 'THE DAILY YOLK', ink: C.dark });
  p(0.5, top + 0.15, 0.5, b.w + 1.6, 0.7, b.d + 1.6, C.green, { surface: 'wood', shadow: true });
  for (const [t, ry] of [[0.985, 0], [0.015, math.pi]] as const) {
    p(0.5, 7.4, t, 6.4, 5, 0.2, C.dim, { ry, surface: 'glass' });
    p(0.5, 4.6, t, 7.4, 0.5, 0.35, C.cream, { ry, surface: 'wood' });
  }
  // Racks of papers: muted, so nobody hides in the pattern.
  for (const u of [0.025, 0.975]) {
    p(u, 6.4, 0.5, 0.2, 6, b.d - 2.4, C.dark);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) p(u, 5 + j * 2.8, 0.25 + i * 0.25, 0.4, 2, 1.9, i % 2 === j ? C.cream : C.stone);
  }
};

const statue: Dresser = (k, b) => {
  const p = inBox(k, b, 'statue');
  const top = b.y1 - b.y0;
  const bronze: RGB = [118, 146, 128];
  p(0.5, 1, 0.5, b.w, 2, b.d, C.pale, { surface: 'stone', shadow: true });
  p(0.5, top / 2, 0.5, b.w - 1, top - 1.6, b.d - 1, C.stone, { surface: 'stone', shadow: true });
  p(0.5, top - 0.5, 0.5, b.w, 1, b.d, C.pale, { surface: 'stone' });
  p(0.975, 9.4, 0.5, 7.4, 2.6, 0.2, C.iron, { ry: math.pi / 2, text: 'OUR FOUNDING FEATHER', ink: C.gold });
  // A proud rooster, looking over the plaza.
  for (const t of [0.42, 0.58]) p(0.5, top + 1, t, 2, 0.6, 0.6, bronze, { shape: 'cylinder', rz: math.pi / 2, surface: 'metal' });
  p(0.47, top + 4.2, 0.5, 6.4, 5.4, 5, bronze, { shape: 'ball', surface: 'metal', shadow: true });
  p(0.66, top + 7.2, 0.5, 2.4, 6, 2.4, bronze, { rz: -0.3, surface: 'metal' });
  p(0.72, top + 10.4, 0.5, 3, 3, 3, bronze, { shape: 'ball', surface: 'metal' });
  p(0.7, top + 12.2, 0.5, 2.4, 1.5, 0.6, bronze, { surface: 'metal' });
  p(0.87, top + 10.2, 0.5, 1.4, 0.7, 0.8, C.gold, { surface: 'metal' });
  for (const a of [0.4, 0.8, 1.2]) p(0.2, top + 6.4, 0.5, 1.2, 6, 1, bronze, { rz: a, surface: 'metal' });
};

const flowers: Dresser = (k, b) => {
  const p = inBox(k, b, 'flower stall');
  const top = b.y1 - b.y0;
  p(0.5, 6.5, 0.42, b.w - 0.4, 13, b.d * 0.8, C.teal, { surface: 'wood', shadow: true });
  p(0.5, 1.5, 0.5, b.w, 3, b.d, C.wood, { surface: 'wood', shadow: true });
  const blooms: RGB[] = [[224, 170, 176], [236, 212, 150], [226, 226, 214], [190, 168, 204]];
  for (let i = 0; i < 6; i++) p(0.09 + i * 0.164, 3.7, 0.9, 1.9, 1.5, 1.4, blooms[i % 4], { surface: 'leaf', breaks: 'fruit' });
  const stripes = 7;
  for (let i = 0; i < stripes; i++) p((i + 0.5) / stripes, top - 1.6, 0.6, b.w / stripes, 0.3, b.d + 2, i % 2 === 0 ? C.teal : C.white, { rx: 0.2, surface: 'cloth', shadow: true });
  p(0.5, top + 0.6, 0.4, b.w * 0.8, 2.2, 0.5, C.white, { text: 'BLOOMING HENS', ink: C.teal });
};

const van: Dresser = (k, b) => {
  const p = inBox(k, b, 'bakery van');
  const top = b.y1 - b.y0;
  // Along x, its cab to the east.
  p(0.4, top / 2 + 0.7, 0.5, b.w * 0.8, top - 1.6, b.d - 0.2, C.cream, { shadow: true });
  p(0.895, 5.2, 0.5, b.w * 0.2, 7.6, b.d - 0.4, C.red, { shadow: true });
  p(0.87, 11.4, 0.5, b.w * 0.2, 5, b.d - 0.8, C.dim, { surface: 'glass', shadow: true });
  p(0.85, 14.4, 0.5, b.w * 0.2, 1.2, b.d - 0.4, C.red);
  p(0.975, 11.4, 0.5, 0.3, 4.6, 0.3, C.red);
  p(0.988, 2, 0.5, 0.5, 1.2, b.d - 0.3, C.stone, { surface: 'metal' });
  p(0.99, 5.4, 0.5, 0.3, 2.2, b.d * 0.45, C.dark, { surface: 'metal' });
  for (const v of [4.8, 5.4, 6]) p(0.994, v, 0.5, 0.25, 0.2, b.d * 0.42, C.stone, { surface: 'metal' });
  for (const t of [0.16, 0.84]) p(0.985, 5.4, t, 0.5, 1.8, 1.8, C.lit, { shape: 'cylinder', surface: 'glow' });
  p(0.989, 8.2, 0.5, 4.4, 1.1, 0.2, C.cream, { ry: math.pi / 2, text: 'BAGELS', ink: C.red });
  p(0.5, 0.9, 0.5, b.w - 0.6, 1, b.d - 1, C.dark);
  p(0.4, 4.2, 0.5, b.w * 0.8 + 0.06, 1, b.d - 0.12, C.red);
  for (const u of [0.18, 0.82]) for (const t of [0.07, 0.93]) p(u, 1.9, t, 1.2, 3.8, 3.8, C.tyre, { shape: 'cylinder', ry: math.pi / 2 });
  for (const [t, ry] of [[0.997, 0], [0.003, math.pi]] as const) p(0.4, 10, t, b.w * 0.7, 3.2, 0.12, C.cream, { ry, text: 'BARNYARD BAGELS', ink: C.red });
};

const crates: Dresser = (k, b) => {
  const p = inBox(k, b, 'crates');
  const half = (b.y1 - b.y0) / 2;
  for (const v of [0, 1]) {
    p(0.5, half * (v + 0.5), 0.5, b.w - 0.3 - v * 0.3, half - 0.1, b.d - 0.3 - v * 0.3, v === 0 ? C.wood : [170, 128, 88], { surface: 'wood', shadow: true });
    for (const h of [0.5, half - 0.5]) p(0.5, half * v + h, 0.5, b.w - v * 0.3, 0.8, b.d - v * 0.3, [128, 92, 62], { surface: 'wood' });
  }
  p(0.5, half * 1.5, 0.5, b.w - 0.4, 2, b.d - 0.4, C.cream, { text: 'FRESH EGGS', ink: C.red });
};

const bins: Dresser = (k, b) => {
  const p = inBox(k, b, 'bins');
  const top = b.y1 - b.y0;
  p(0.5, top / 2, 0.5, b.w - 0.4, top - 0.6, b.d - 0.4, [96, 122, 108], { surface: 'metal', shadow: true });
  for (const v of [0.5, top * 0.45, top - 0.5]) p(0.5, v, 0.5, b.w, 0.9, b.d, [72, 94, 84], { surface: 'metal' });
  p(0.985, top * 0.7, 0.5, 5, 2, 0.16, C.white, { ry: math.pi / 2, text: 'SCRAPS', ink: C.green });
};

const trellis: Dresser = (k, b) => {
  const p = inBox(k, b, 'ivy trellis');
  const top = b.y1 - b.y0;
  p(0.5, top / 2, 0.5, b.w - 0.5, top, b.d - 0.5, C.leaf, { surface: 'leaf', shadow: true });
  for (const u of [0.03, 0.35, 0.65, 0.97]) p(u, top / 2, 0.5, 0.5, top + 0.3, b.d, C.wood, { surface: 'wood' });
  for (const v of [2, 6, 10, 14]) p(0.5, v, 0.5, b.w, 0.4, b.d - 0.06, C.wood, { surface: 'wood' });
};

const noodle: Dresser = (k, b) => {
  const p = inBox(k, b, 'noodle cart');
  const top = b.y1 - b.y0;
  p(0.5, 2.6, 0.5, b.w, 4, b.d, C.red, { surface: 'wood', shadow: true });
  p(0.5, 7.6, 0.5, b.w - 1, 11, b.d - 1, [150, 64, 54], { surface: 'wood', shadow: true });
  p(0.5, 4.8, 0.5, b.w, 0.4, b.d, C.wood, { surface: 'wood' });
  p(0.5, top - 1.5, 0.5, b.w, 2.6, b.d, C.cream, { text: 'OODLES', ink: C.red });
  p(0.5, top + 0.3, 0.5, b.w + 1.6, 0.6, b.d + 1.6, C.red, { surface: 'wood', shadow: true });
  for (const u of [0.2, 0.8]) p(u, 1.3, 0.5, b.d - 0.2, 2.4, 2.4, C.tyre, { shape: 'cylinder', ry: math.pi / 2 });
};

/**
 * A box worked along its longer side, whichever way it lies: `l` along it and `s` across, 0 to 1,
 * `v` up from its foot. `side` puts words on a long side (-1 or 1), `nose` on a short one, `wheel`
 * turns a cylinder's ends to the long sides.
 */
function lengthways(k: Kit, b: CityBox) {
  const turned = b.w > b.d;
  const [long, wide] = turned ? [b.w, b.d] : [b.d, b.w];
  const spot = (l: number, s: number): [number, number] => (turned ? [b.x + (l - 0.5) * b.w, b.z + (s - 0.5) * b.d] : [b.x + (s - 0.5) * b.w, b.z + (l - 0.5) * b.d]);
  const p = (l: number, v: number, s: number, ln: number, h: number, wd: number, color: RGB, e: Extra = {}) => {
    const [x, z] = spot(l, s);
    k.put(b.name, x, b.y0 + v, z, turned ? ln : wd, h, turned ? wd : ln, color, e);
  };
  const wheel = (l: number, s: number, size: number, hub: RGB = C.stone) => {
    const [x, z] = spot(l, s);
    k.put(b.name, x, b.y0 + size / 2, z, 1, size, size, C.tyre, { shape: 'cylinder', ry: turned ? math.pi / 2 : 0 });
    k.put(b.name, x, b.y0 + size / 2, z, 1.12, size * 0.5, size * 0.5, hub, { shape: 'cylinder', ry: turned ? math.pi / 2 : 0, surface: 'metal' });
  };
  const side = (to: number, l: number, v: number, ln: number, h: number, color: RGB, e: Extra = {}) => {
    const [x, z] = spot(l, 0.5 + to * (0.5 - 0.04 / wide));
    k.put(b.name, x, b.y0 + v, z, ln, h, 0.16, color, { ...e, ry: (turned ? 0 : math.pi / 2) + (to < 0 ? math.pi : 0) });
  };
  const nose = (to: number, v: number, wd: number, h: number, color: RGB, e: Extra = {}) => {
    const [x, z] = spot(0.5 + to * (0.5 - 0.04 / long), 0.5);
    k.put(b.name, x, b.y0 + v, z, wd, h, 0.16, color, { ...e, ry: (turned ? math.pi / 2 : 0) + (to < 0 ? math.pi : 0) });
  };
  return { p, wheel, side, nose, long, wide, top: b.y1 - b.y0 };
}

/** A double-decker or a tram: two belts of windows and its number. */
const bus = (body: RGB, band: RGB, words: string): Dresser => (k, b) => {
  const { p, wheel, side, nose, long, wide, top } = lengthways(k, b);
  p(0.5, top / 2 + 0.5, 0.5, long - 0.2, top - 1.2, wide - 0.3, body, { shadow: true });
  p(0.5, 0.8, 0.5, long - 1, 0.9, wide - 1, C.dark);
  p(0.5, top * 0.56, 0.5, long, 0.5, wide - 0.1, band);
  for (const to of [-1, 1]) {
    side(to, 0.5, top * 0.38, long - 3, top * 0.2, C.dim, { surface: 'glass' });
    side(to, 0.5, top * 0.78, long - 2.4, top * 0.2, C.dim, { surface: 'glass' });
    side(to, 0.5, top * 0.62, long * 0.5, 1.3, band, { text: words, ink: C.white });
    nose(to, top * 0.36, wide - 1.6, top * 0.24, C.dim, { surface: 'glass' });
    nose(to, top * 0.78, wide - 1.6, top * 0.2, C.dim, { surface: 'glass' });
    nose(to, top * 0.62, wide * 0.55, 1.3, C.dark, { text: '12 THE ROOST', ink: C.gold });
    for (const s of [0.16, 0.84]) p(to < 0 ? 0.003 : 0.997, 2.6, s, 0.2, 0.9, 1.3, to > 0 ? C.lit : C.red, { surface: to > 0 ? 'glow' : 'plain' });
  }
  const bars = math.floor(long / 5);
  for (let i = 1; i < bars; i++) p(i / bars, top * 0.58, 0.5, 0.4, top * 0.62, wide - 0.06, body);
  for (const l of [0.16, 0.84]) for (const s of [0.05, 0.95]) wheel(l, s, 3.4);
};

/** A lorry or a van: a box behind a cab. `way` is the end its cab is at. */
const lorry = (body: RGB, cab: RGB, words: string, ink: RGB, way = 1): Dresser => (k, b) => {
  const { p, wheel, side, nose, long, wide, top } = lengthways(k, b);
  const at = (l: number) => (way > 0 ? l : 1 - l);
  p(at(0.38), top / 2 + 0.8, 0.5, long * 0.75, top - 1.7, wide - 0.2, body, { shadow: true });
  p(at(0.88), top * 0.3, 0.5, long * 0.23, top * 0.48, wide - 0.4, cab, { shadow: true });
  p(at(0.865), top * 0.72, 0.5, long * 0.2, top * 0.38, wide - 0.8, C.dim, { surface: 'glass', shadow: true });
  p(at(0.865), top * 0.93, 0.5, long * 0.22, top * 0.08, wide - 0.4, cab);
  p(0.5, 0.9, 0.5, long - 0.6, 1, wide - 1, C.dark);
  p(at(0.38), 3.6, 0.5, long * 0.75 + 0.06, 0.8, wide - 0.1, cab);
  for (const to of [-1, 1]) side(to, at(0.38), top * 0.62, long * 0.66, 2.8, body, { text: words, ink });
  nose(way, 2, wide - 0.4, 1, C.stone, { surface: 'metal' });
  nose(way, 4.4, wide * 0.5, 1.8, C.dark, { surface: 'metal' });
  for (const s of [0.14, 0.86]) p(at(0.99), 4.4, s, 0.3, 1.4, 1.4, C.lit, { surface: 'glow' });
  for (const l of [0.18, 0.84]) for (const s of [0.06, 0.94]) wheel(at(l), s, 3.6);
};

/** A hut, a booth, a cabinet: solid, with a window, a base, a roof and a name. */
const booth = (body: RGB, trim: RGB, words: string, surface: Surface = 'wood', glass = true): Dresser => (k, b) => {
  const { p, side, nose, long, wide, top } = lengthways(k, b);
  p(0.5, top / 2, 0.5, long - 0.5, top - 0.4, wide - 0.5, body, { surface, shadow: true });
  p(0.5, 0.6, 0.5, long, 1.2, wide, [trim[0] * 0.6, trim[1] * 0.6, trim[2] * 0.6]);
  p(0.5, top - 1.3, 0.5, long - 0.1, 2.4, wide - 0.1, trim);
  p(0.5, top + 0.2, 0.5, long + 1, 0.6, wide + 1, body, { surface, shadow: true });
  for (const to of [-1, 1]) {
    side(to, 0.5, top - 1.3, long - 0.4, 2.2, trim, { text: words, ink: C.cream });
    if (!glass) continue;
    side(to, 0.5, 7.4, long * 0.62, 4.6, C.dim, { surface: 'glass' });
    nose(to, 7.4, wide * 0.55, 4.6, C.dim, { surface: 'glass' });
    side(to, 0.5, 4.8, long * 0.7, 0.4, trim);
  }
};

/** A market stall: a full counter, a back wall and a striped roof. */
const stall = (cloth: RGB, goods: readonly RGB[], words: string): Dresser => (k, b) => {
  const { p, side, long, wide, top } = lengthways(k, b);
  p(0.5, 2, 0.5, long, 4, wide, C.wood, { surface: 'wood', shadow: true });
  p(0.5, top / 2, 0.5, long - 1.2, top - 1, wide - 3, C.cream, { surface: 'wood', shadow: true });
  for (const to of [0.07, 0.93]) for (let i = 0; i < 4; i++) p(0.14 + i * 0.24, 4.4, to, long * 0.2, 1, 1.5, goods[i % goods.size()], { surface: 'leaf', breaks: 'fruit' });
  const n = 6;
  for (let i = 0; i < n; i++) p((i + 0.5) / n, top - 1.2, 0.5, long / n, 2.2, wide, i % 2 === 0 ? cloth : C.white, { surface: 'cloth', shadow: true });
  for (const to of [-1, 1]) side(to, 0.5, top - 4, long * 0.7, 2, cloth, { text: words, ink: C.white });
};

/** Solid layers, one on another: pallets, tyres, parcels. */
const stack = (layers: number, a: RGB, b2: RGB, surface: Surface): Dresser => (k, b) => {
  const { p, long, wide, top } = lengthways(k, b);
  const h = top / layers;
  p(0.5, top / 2, 0.5, long - 0.7, top - 0.1, wide - 0.7, [a[0] * 0.7, a[1] * 0.7, a[2] * 0.7], { surface });
  for (let i = 0; i < layers; i++) p(0.5, h * (i + 0.5), 0.5, long - (i % 2) * 0.3, h - 0.25, wide - (i % 2) * 0.3, i % 2 === 0 ? a : b2, { surface, shadow: i === layers - 1 });
};

const bench: Dresser = (k, b) => {
  const { p, long, wide } = lengthways(k, b);
  p(0.5, 1, 0.5, long - 0.4, 2, wide - 0.4, C.stone, { surface: 'stone' });
  p(0.5, 2.15, 0.5, long, 0.4, wide, C.wood, { surface: 'wood', shadow: true });
  p(0.5, 3.1, 0.5, long, 1.8, wide - 1, C.wood, { surface: 'wood', shadow: true });
};

const hedge: Dresser = (k, b) => {
  const { p, long, wide, top } = lengthways(k, b);
  p(0.5, top / 2, 0.5, long - 0.2, top, wide - 0.2, C.leaf, { surface: 'leaf', shadow: true });
  p(0.5, top - 0.6, 0.5, long, 1.6, wide, C.leaf2, { surface: 'leaf' });
  p(0.5, 0.5, 0.5, long, 1, wide, C.trunk, { surface: 'wood' });
};

const clock: Dresser = (k, b) => {
  const { p, top } = lengthways(k, b);
  const brick: RGB = [176, 112, 90];
  p(0.5, 1.5, 0.5, b.d, 3, b.w, C.pale, { surface: 'stone', shadow: true });
  p(0.5, top / 2 + 1, 0.5, b.d - 1, top - 2, b.w - 1, brick, { surface: 'brick', shadow: true });
  p(0.5, top - 0.5, 0.5, b.d, 1, b.w, C.pale, { surface: 'stone' });
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.put(b.name, b.x + (x * (b.w - 1.6)) / 2, b.y0 + top / 2, b.z + (z * (b.d - 1.6)) / 2, 1.6, top, 1.6, C.pale, { surface: 'stone' });
  // The tower itself, over everyone's head, with a face each way.
  p(0.5, top + 11, 0.5, 11, 22, 11, brick, { surface: 'brick', shadow: true });
  for (const v of [top + 0.8, top + 21.6]) p(0.5, v, 0.5, 12.4, 1.2, 12.4, C.pale, { surface: 'stone' });
  const mid = b.y0 + top + 15;
  for (let i = 0; i < 4; i++) {
    const ry = (i * math.pi) / 2;
    const [ox, oz] = [math.sin(ry), math.cos(ry)];
    k.put(b.name, b.x + ox * 5.6, mid, b.z + oz * 5.6, 0.5, 9, 9, C.gold, { shape: 'cylinder', ry: ry + math.pi / 2, surface: 'metal' });
    k.put(b.name, b.x + ox * 5.8, mid, b.z + oz * 5.8, 0.5, 8, 8, C.white, { shape: 'cylinder', ry: ry + math.pi / 2 });
    k.put(b.name, b.x + ox * 6.15, mid + 1.3, b.z + oz * 6.15, 0.5, 3.2, 0.2, C.dark, { ry });
    k.put(b.name, b.x + ox * 6.15 + oz * 0.9, mid, b.z + oz * 6.15 - ox * 0.9, 2.2, 0.5, 0.2, C.dark, { ry });
  }
  p(0.5, top + 25, 0.5, 10, 7, 10, C.teal, { shape: 'ball', surface: 'metal', shadow: true });
  p(0.5, top + 30.5, 0.5, 2.2, 3, 2.2, C.gold, { shape: 'ball', surface: 'metal' });
};

const car: Dresser = (k, b, n) => {
  const from = k.pieces.size();
  taxi(k, b, n);
  // The same car in blue, without the sign and the checks.
  const made = k.pieces;
  const keep: Piece[] = [];
  for (let i = 0; i < made.size(); i++) {
    const p = made[i];
    if (i >= from && (p.text !== undefined || (p.w === 0.06 && p.h === 0.45))) continue;
    if (i >= from && p.color[0] > 225 && p.color[2] < 60) p.color = [96, 132, 168];
    keep.push(p);
  }
  k.pieces = keep;
};

const digger: Dresser = (k, b) => {
  const { p, side, long, wide, top } = lengthways(k, b);
  const yellow: RGB = [226, 170, 58];
  for (const s of [0.13, 0.87]) p(0.5, 2, s, long - 0.2, 4, wide * 0.26, C.tyre, { shadow: true });
  p(0.5, 2, 0.5, long - 1.4, 3, wide * 0.5, C.dark);
  p(0.5, 7, 0.5, long - 0.4, 6, wide - 0.4, yellow, { shadow: true });
  p(0.5, 12.6, 0.5, long - 1, 5.6, wide - 1, C.dim, { surface: 'glass', shadow: true });
  p(0.5, top - 0.4, 0.5, long - 0.4, 0.8, wide - 0.4, yellow);
  for (const l of [0.06, 0.5, 0.94]) p(l, 12.6, 0.5, 0.5, 5.6, wide - 0.7, yellow);
  for (const to of [-1, 1]) side(to, 0.5, 7, long * 0.7, 2, yellow, { text: 'BIG PIG', ink: C.dark });
  // Its arm, up out of the way.
  p(0.5, top + 7, 0.5, 1.6, 15, 1.6, yellow, { surface: 'metal', shadow: true });
  p(0.5, top + 14, 0.5, 9, 1.5, 1.5, yellow, { surface: 'metal' });
};

const pipes: Dresser = (k, b) => {
  const { p, long, wide, top } = lengthways(k, b);
  p(0.5, top / 2, 0.5, long - 1, top - 0.3, wide - 0.9, [120, 112, 104], { surface: 'stone' });
  const r = wide / 2;
  const rows = math.floor(top / r);
  const turned = b.w > b.d;
  for (let i = 0; i < rows; i++) for (const s of [0.25, 0.75]) {
    const [x, z] = turned ? [b.x, b.z + (s - 0.5) * b.d] : [b.x + (s - 0.5) * b.w, b.z];
    const tall = top / rows;
    k.put(b.name, x, b.y0 + tall * (i + 0.5), z, long, tall, tall, [176, 166, 152], { shape: 'cylinder', ry: turned ? 0 : math.pi / 2, surface: 'stone', shadow: true });
  }
};

const bollards: Dresser = (k, b) => {
  const { p, long, wide } = lengthways(k, b);
  p(0.5, 2, 0.5, long - 0.6, 3.6, wide - 0.8, C.stone, { surface: 'stone', shadow: true });
  p(0.5, 3.85, 0.5, long, 0.3, wide, C.pale, { surface: 'stone' });
  for (let i = 0; i < 5; i++) p(0.1 + i * 0.2, 1.9, 0.5, 1.2, 3.6, wide, C.iron, { surface: 'metal' });
};

const umbrellas: Dresser = (k, b) => {
  const { p, long, wide } = lengthways(k, b);
  p(0.5, 1.9, 0.5, long, 3.8, wide, C.wood, { surface: 'wood', shadow: true });
  p(0.5, 3.9, 0.5, long, 0.24, wide, C.cream);
  for (const l of [0.25, 0.75]) {
    p(l, 8.4, 0.5, 0.3, 9, 0.3, C.iron, { surface: 'metal' });
    p(l, 13, 0.5, 6.4, 2.2, 6.4, l < 0.5 ? C.red : C.teal, { shape: 'ball', surface: 'cloth', shadow: true, breaks: 'cloth' });
  }
};

/** Striped boards round a hole in the road, or a fence. */
const boards = (a: RGB, c: RGB): Dresser => (k, b) => {
  const { p, long, wide, top } = lengthways(k, b);
  const rows = 4;
  p(0.5, top / 2, 0.5, long - 0.4, top, wide - 0.4, C.stone, { surface: 'stone', shadow: true });
  for (let i = 0; i < rows; i++) p(0.5, (top / rows) * (i + 0.5), 0.5, long, top / rows - 0.8, wide, i % 2 === 0 ? a : c, { surface: 'wood' });
};

const bandstand: Dresser = (k, b) => {
  const { p, long, wide, top } = lengthways(k, b);
  p(0.5, 1.5, 0.5, long, 3, wide, C.pale, { surface: 'stone', shadow: true });
  p(0.5, top / 2, 0.5, long - 1.6, top - 2, wide - 1.6, [150, 176, 160], { surface: 'wood', shadow: true });
  for (const l of [0.05, 0.5, 0.95]) for (const s of [0.05, 0.95]) p(l, top / 2, s, 1, top - 1, 1, C.white);
  p(0.5, top - 0.5, 0.5, long, 1, wide, C.white);
  p(0.5, top + 1.5, 0.5, long * 0.96, 8, wide * 0.96, C.red, { shape: 'ball', surface: 'metal', shadow: true });
  p(0.5, top + 6.2, 0.5, 1.6, 2, 1.6, C.gold, { shape: 'ball', surface: 'metal' });
};

const mixer: Dresser = (k, b) => {
  const { p, long, wide, top } = lengthways(k, b);
  p(0.5, 2, 0.5, long, 4, wide, C.mustard, { surface: 'metal', shadow: true });
  p(0.5, top / 2 + 1, 0.5, long * 0.8, top - 2, wide * 0.8, [190, 176, 156], { surface: 'metal', shadow: true });
  for (const v of [6, 10, 14]) p(0.5, v, 0.5, long - 0.5, 1.6, wide - 0.5, v === 10 ? C.cream : C.mustard, { surface: 'metal' });
  p(0.5, top - 0.5, 0.5, long * 0.9, 1, wide * 0.9, C.iron, { surface: 'metal' });
};

const DRESS: Record<string, Dresser> = {
  'bus 1': bus([186, 68, 60], C.cream, 'CLUCK & RIDE'), 'bus 2': bus([66, 116, 122], C.cream, 'CLUCK & RIDE'), 'parked bus': bus([186, 68, 60], C.cream, 'CLUCK & RIDE'),
  tram: bus([86, 124, 92], C.cream, 'NEW YOLK TRAMWAYS'),
  'delivery van': lorry([222, 210, 188], [92, 122, 150], 'HEN-TO-DOOR', C.navy), 'garbage truck': lorry([104, 138, 110], [214, 158, 62], 'CITY SCRAPS', C.cream, -1),
  'sign lorry': lorry([196, 190, 178], C.red, 'SIGNS OF THE TIMES', C.dark), 'ice cream van': lorry([240, 222, 214], [212, 142, 156], 'MOO WHIP', C.plum),
  van: lorry([176, 188, 198], C.navy, 'FOWL FREIGHT', C.navy), 'ladder truck': lorry([184, 62, 54], [184, 62, 54], 'LADDER 9', C.cream, -1), 'fire engine': lorry([184, 62, 54], [184, 62, 54], 'NEW YOLK FIRE', C.cream),
  'ticket booth': booth(C.navy, C.mustard, 'TICKETS'), newsstand: booth(C.green, C.iron, 'THE DAILY YOLK'), 'hot dog cart': booth(C.red, C.mustard, 'CORN DOGS'),
  'tram shelter': booth([120, 142, 138], C.iron, 'CLOCK SQUARE', 'metal'), 'bus shelter': booth([120, 142, 138], C.iron, 'TRAM YARD', 'metal'),
  'site cabin': booth([214, 176, 92], C.iron, 'SITE OFFICE', 'metal'), 'phone boxes': booth(C.red, [150, 48, 42], 'TELEPHONE'), 'cash machines': booth([92, 112, 128], C.navy, 'NEST EGGS', 'metal'),
  'arcade machines': booth([66, 58, 92], [204, 96, 156], 'EGG INVADERS', 'plain'), 'hose cart': booth([184, 62, 54], C.iron, 'HOSES', 'metal', false), 'gate post': booth(C.stone, C.iron, 'DUCK PARK', 'stone', false),
  'teller desks': booth([136, 104, 74], [196, 168, 104], 'TELLERS'), billboard: booth([96, 84, 74], C.red, 'EAT CORN', 'wood', false),
  'fruit stall': stall(C.green, [[200, 84, 66], [222, 160, 70], [140, 170, 84]], 'FRUIT'), 'fish stall': stall(C.navy, [[170, 190, 200], [206, 150, 134]], 'FISH'),
  'cheese stall': stall(C.mustard, [[238, 206, 110], [236, 226, 190]], 'CHEESE'), 'bread stall': stall(C.red, [[206, 158, 98], [180, 126, 76]], 'BREAD'),
  'tyre stack': stack(6, C.tyre, [58, 58, 62], 'plain'), pallets: stack(8, C.wood, [176, 134, 92], 'wood'), 'parcel wall': stack(5, [190, 152, 108], [206, 172, 128], 'wood'),
  'cable drums': stack(4, C.wood, C.iron, 'wood'), skip: stack(3, [196, 148, 60], [176, 130, 50], 'metal'), 'scaffold stair': stack(5, [150, 156, 160], C.wood, 'metal'),
  'ticket gates': stack(3, [150, 160, 166], C.navy, 'metal'), pillar: stack(1, C.pale, C.stone, 'stone'),
  'road works': boards([220, 130, 60], C.white), 'fence panel': boards([196, 176, 140], [176, 156, 120]),
  benches: bench, bench, hedge, 'clock tower': clock, car, digger, 'pipe stack': pipes, bollards, 'cafe umbrellas': umbrellas, bandstand, 'cement mixer': mixer,
  planter, taxi, fountain, 'news kiosk': kiosk, statue, 'flower stall': flowers, 'bakery van': van, crates, bins, 'ivy trellis': trellis, 'noodle cart': noodle,
};

// ---- the ground ------------------------------------------------------------------------------

/** Flat on the floor: nothing to trip on. */
function flat(k: Kit, x0: number, z0: number, x1: number, z1: number, lift: number, color: RGB, surface: Surface = 'plain'): void {
  const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
  k.put('ground', x, cityHeight(x, z) + lift, z, x1 - x0, 0.04, z1 - z0, color, { surface });
}

/** A road up the drawing between its pavements: kerbs and a broken line. */
function street(k: Kit, x0: number, y0: number, x1: number, y1: number): void {
  flat(k, x0 - 194, y0 - 218, x1 - 194, y1 - 218, 0.03, C.road, 'road');
  for (const x of [x0, x1]) flat(k, x - 194 - 0.25, y0 - 218, x - 194 + 0.25, y1 - 218, 0.06, C.pale, 'stone');
  const mid = (x0 + x1) / 2 - 194;
  for (let y = y0 + 6; y < y1 - 6; y += 9) flat(k, mid - 0.25, y - 218, mid + 0.25, y - 214, 0.06, C.line);
}

function ground(k: Kit): void {
  const [x0, z0, x1, z1] = PLAZA;
  flat(k, x0, z0, x1, z1, 0.02, [196, 184, 162], 'paving');
  // Bands of paler stone, lined up with the fountain, and a border.
  const [fx, fz] = [74 - 194, 102 - 218];
  for (const s of [-1, 1]) {
    flat(k, fx + s * 20 - 1, fz - 22, fx + s * 20 + 1, fz + 22, 0.05, C.pale);
    flat(k, fx - 19, fz + s * 21 - 1, fx + 19, fz + s * 21 + 1, 0.05, C.pale);
  }
  flat(k, x0 + 1, z0 + 1, x1 - 1, z0 + 2, 0.05, C.pale);
  flat(k, x0 + 1, z1 - 2, x1 - 1, z1 - 1, 0.05, C.pale);
  // Bakery Street: a road between two pavements.
  const [bx0, bz0, bx1, bz1] = BAKERY;
  flat(k, bx0 + 24, bz0 + 4, bx1, bz1 - 4, 0.05, C.road, 'road');
  for (const z of [bz0 + 4, bz1 - 4]) flat(k, bx0 + 24, z - 0.25, bx1, z + 0.25, 0.08, C.pale, 'stone');
  for (let x = bx0 + 28; x < bx1 - 4; x += 8) flat(k, x, (bz0 + bz1) / 2 - 0.25, x + 4, (bz0 + bz1) / 2 + 0.25, 0.08, C.line);
  // Main Street, both halves of it, and the lorries' way.
  street(k, 180, 56, 200, 204);
  street(k, 224, 268, 246, 376);
  for (const y of [96, 198, 276, 366]) for (let i = 0; i < 5; i++) {
    const x = y < 250 ? 181.5 + i * 3.8 : 225.5 + i * 4.2;
    flat(k, x - 194, y - 220.5, x - 191.8, y - 215.5, 0.08, C.line);
  }
  for (const [x0b, y0b, x1b, y1b] of [[258, 387.5, 300, 388.1], [236, 34.7, 298, 35.3]]) flat(k, x0b - 194, y0b - 218, x1b - 194, y1b - 218, 0.05, C.line);
  // The park's paths and its pond, which is paint: you can walk on it.
  flat(k, 50 - 194, 270 - 218, 57 - 194, 392 - 218, 0.03, [196, 176, 140], 'stone');
  flat(k, 58 - 194, 311 - 218, 80 - 194, 317 - 218, 0.04, [196, 176, 140], 'stone');
  // Grates, and puddles on a wet evening (server/world/city.ts shows those).
  for (const [x, y] of VENTS) {
    const at = onMap(x, y);
    k.put('ground', at[0], cityHeight(at[0], at[1]) + 0.05, at[1], 2.6, 0.1, 2.6, C.iron, { surface: 'metal' });
  }
  k.put('ground', 69 - 194, 0.06, 346 - 218, 0.06, 17, 17, C.pale, { shape: 'cylinder', rz: math.pi / 2, surface: 'stone' });
  k.put('ground', 69 - 194, 0.09, 346 - 218, 0.06, 15, 15, C.water, { shape: 'cylinder', rz: math.pi / 2, surface: 'water' });
  // Rails in the tram yard, sunk flush; the metro's yellow line; bays in the depot.
  for (const y of [399, 403]) flat(k, 156 - 194, y - 218 - 0.2, 252 - 194, y - 218 + 0.2, 0.05, C.iron, 'metal');
  flat(k, 272 - 194, 205 - 218, 320 - 194, 206 - 218, 0.05, C.mustard);
  for (const x of [276, 296, 314, 334]) flat(k, x - 194 - 0.2, 88 - 218, x - 194 + 0.2, 130 - 218, 0.05, C.line);
  // A star of darker stone in Clock Square, and the bank's carpet.
  k.put('ground', 202 - 194, 0.05, 234 - 218, 0.06, 36, 36, C.pale, { shape: 'cylinder', rz: math.pi / 2, surface: 'stone' });
  k.put('ground', 202 - 194, 0.08, 234 - 218, 0.06, 31, 31, [172, 160, 142], { shape: 'cylinder', rz: math.pi / 2, surface: 'paving' });
  flat(k, 137 - 194, 103 - 218, 173 - 194, 111 - 218, 0.03, [150, 74, 70], 'cloth');
  for (const [x, z] of [[132, 35], [44, 210], [105, 196], [136, 220]] as const) k.put('ground', x - 194, 0.1, z - 218, 0.06, 3.4, 3.4, C.iron, { shape: 'cylinder', rz: math.pi / 2, surface: 'metal' });
}

/** Ceilings of the indoor places: pale, with beams across. */
function ceilings(k: Kit, city: CityPlan): void {
  for (const b of city.buildings) {
    if (b.y0 < -10) continue;
    const c = ROOMS[streetKind(b.x, b.z)?.along ?? 'market'] ?? ROOMS.market!;
    k.put('ceiling', b.x, b.y0 - 0.06, b.z, b.w, 0.1, b.d, [c.wall[0] * 0.92, c.wall[1] * 0.92, c.wall[2] * 0.92]);
    const long = b.w > b.d;
    const beams = math.floor((long ? b.w : b.d) / 12);
    for (let i = 1; i < beams; i++) {
      const o = -0.5 + i / beams;
      k.put('ceiling', b.x + (long ? o * b.w : 0), b.y0 - 0.5, b.z + (long ? 0 : o * b.d), long ? 0.9 : b.w, 0.9, long ? b.d : 0.9, c.trim);
    }
  }
}

// ---- at the kerb -----------------------------------------------------------------------------

/** Parking meters and hydrants by the kerb, x and y in the drawing: thin and low, so there is no hiding behind one. */
export const METERS: readonly (readonly [number, number])[] = [[205, 106], [203, 140], [203, 154], [219, 302], [218, 328], [221, 334], [249, 292], [137, 44], [142, 26]];
export const HYDRANTS: readonly (readonly [number, number])[] = [[176, 98], [249, 282], [112, 27], [271, 377], [157, 259]];

function kerb(k: Kit): void {
  for (const [px, py] of METERS) {
    const [x, z] = [px - 194, py - 218];
    const e: Extra = { surface: 'metal', breaks: 'metal', set: ++k.sets };
    k.put('kerb', x, 1.5, z, 0.3, 3, 0.3, C.iron, e);
    k.put('kerb', x, 3.5, z, 0.8, 1.2, 0.5, C.teal, e);
  }
  for (const [px, py] of HYDRANTS) {
    const [x, z] = [px - 194, py - 218];
    const e: Extra = { breaks: 'hydrant', set: ++k.sets };
    k.put('kerb', x, 1, z, 0.9, 2, 0.9, C.red, e);
    k.put('kerb', x, 2.1, z, 0.9, 0.8, 0.9, C.mustard, { ...e, shape: 'ball' });
  }
}

// ---- over the lanes --------------------------------------------------------------------------

function overhead(k: Kit): void {
  // Arch Walk's arches, from wall to wall over your head, with ivy on top.
  for (const y of [180, 200, 220]) {
    const z = y - 218;
    k.put('arch', 38 - 194, 17, z, 24, 2.6, 3, C.pale, { surface: 'stone', shadow: true });
    k.put('arch', 38 - 194, 18.8, z, 23.6, 1, 3.6, C.leaf, { surface: 'leaf', shadow: true });
    for (const s of [-1, 1]) k.put('arch', 38 - 194 + s * 9.6, 13.7, z, 3, 4, 4.8, C.pale, { shape: 'wedge', ry: (s * math.pi) / 2, rz: math.pi, surface: 'stone' });
  }
  // Lanterns on lines across Noodle Alley.
  for (const y of [174, 186, 198]) {
    k.put('lanterns', 105 - 194, 27, y - 218, 18, 0.12, 0.12, C.iron);
    for (const x of [-5, 0, 5]) k.put('lanterns', 105 - 194 + x, 25.6, y - 218, 2, 2.4, 2, C.red, { shape: 'ball', surface: 'glow', breaks: 'glass' });
  }
  for (const x of [122, 134, 146]) {
    k.put('lanterns', x - 194, 27, 215 - 218, 0.12, 0.12, 18, C.iron);
    for (const z of [-5, 0, 5]) k.put('lanterns', x - 194, 25.6, 215 - 218 + z, 2, 2.4, 2, C.red, { shape: 'ball', surface: 'glow', breaks: 'glass' });
  }
  // Bunting over the plaza, from side to side.
  for (const y of [72, 128]) {
    k.put('bunting', 75 - 194, 36, y - 218, 98, 0.14, 0.14, C.iron);
    for (let i = 0; i < 20; i++) k.put('bunting', 28.5 - 194 + i * 4.9, 34.9, y - 218, 2.2, 2, 0.12, [C.red, C.cream, C.teal, C.mustard][i % 4] as RGB, { sway: true });
  }
}

// ---- the skyline -----------------------------------------------------------------------------

/** Towers out past the edge, simple because nobody gets near: a few blocks and a belt of glass a storey. */
function skyline(k: Kit): void {
  const rng = k.rng;
  const SKINS: readonly (readonly [RGB, RGB])[] = [[[176, 196, 210], [112, 146, 170]], [[222, 206, 180], [140, 150, 156]], [[196, 160, 140], [120, 132, 144]], [[160, 180, 178], [96, 130, 138]], [[208, 212, 214], [128, 156, 176]]];
  const tower = (x: number, z: number, w: number, high: number, kind: number) => {
    const [skin, glass] = SKINS[kind % SKINS.size()];
    // Each step: how much of the width, and up to what share of the height.
    const steps: (readonly [number, number])[] = kind === 0 ? [[1, 1]] : kind === 1 ? [[1, 0.6], [0.72, 0.85], [0.44, 1]] : kind === 2 ? [[1, 0.78], [0.6, 1]] : kind === 3 ? [[1, 0.5], [0.8, 1]] : [[1, 0.94], [0.5, 1]];
    let from = -18;
    for (const [share, to] of steps) {
      const top = high * to;
      const s = w * share;
      k.put('tower', x, (from + top) / 2, z, s, top - from, s, skin, { surface: 'plain' });
      // Belts only where anyone could see them: over the roofs of the streets.
      for (let y = math.max(from + 9, 62); y < top - 6; y += 13) k.put('tower', x, y, z, s + 0.8, 6.4, s + 0.8, glass, { surface: 'glass' });
      from = top;
    }
    if (kind === 0) k.put('tower', x, high + 2, z, w * 1.06, 4, w * 1.06, glass);
    if (kind === 1 || kind === 4) k.put('tower', x, high + 14, z, 1.6, 28, 1.6, C.iron);
    if (kind === 2) k.put('tower', x, high + 6, z, 12, w * 0.3, w * 0.3, C.red, { shape: 'cylinder', rz: math.pi / 2 });
  };
  const count = 26;
  for (let i = 0; i < count; i++) {
    const a = ((i + rng.range(-0.25, 0.25)) / count) * math.pi * 2;
    // North is kept for the landmark.
    if (math.abs(math.sin(a) + 1) < 0.06) continue;
    const far = CITY_HALF + rng.range(70, 190);
    tower(math.cos(a) * far, math.sin(a) * far, rng.range(38, 58), rng.range(130, 225), i % 5);
  }
  // Yolk Tower, due north of everything: a golden egg on top, so you always know which way you face.
  const [lx, lz] = [-60, -CITY_HALF - 70];
  tower(lx, lz, 60, 232, 1);
  k.put('landmark', lx, 236, lz, 34, 5, 34, C.pale);
  k.put('landmark', lx, 262, lz, 34, 46, 34, C.gold, { shape: 'ball', surface: 'metal' });
}

export function cityLook(city: CityPlan, seed: number): CityLook {
  const k = new Kit(new Rng(seed + 77));
  const runs = wallRuns(city);
  const walls = city.buildings.map((_, i) => ({ color: STYLES[i % STYLES.size()].wall, surface: STYLES[i % STYLES.size()].surface }));
  runs.forEach((r, n) => facade(k, r, city, n));
  const dressed: string[] = [];
  city.cover.forEach((b, n) => {
    const dress = DRESS[b.name];
    if (!dress) return;
    if (!dressed.includes(b.name)) dressed.push(b.name);
    dress(k, b, n);
  });
  ground(k);
  ceilings(k, city);
  kerb(k);
  overhead(k);
  skyline(k);
  return { pieces: k.pieces, walls, dressed };
}
