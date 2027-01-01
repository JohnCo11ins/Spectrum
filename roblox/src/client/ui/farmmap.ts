import { HttpService, Players, Workspace } from '@rbxts/services';
import type { FarmMap, MapPlace } from 'shared/farmmap';
import { aroundYou, markFade } from 'shared/hud';
import { isVanished } from '../vanish';
import { everyone } from 'shared/roster';
import { matchState } from 'shared/net';
import { actionDown, cursorStatus, keyLabel, onAction } from '../binds';
import { inputKind } from '../holding';
import { livePings } from '../pings';
import { playerSettings } from '../settings';
import type { HudContext } from './context';
import { boardStatus } from './menus';
import { C, LAYER, TYPE, body, corner, isPhone, make, matchColor, plate, popIn, screen, sideColor, stroke, title } from './style';
import { markIcon, targets } from './top';
import { FENCE_R, FOOT_R, KILL_ZONE_R, PAD_R, PLATEAU_R, fenceSection } from 'shared/mountain';
import { rotterSpots } from '../modes/rotters';

/**
 * The farm from above (AAA audit 4.7, 4.8): a round map in the corner that turns with you, and
 * the whole farm while its key is held. Both show your team, its pings, the goals and the
 * twister's circle, and never an enemy nobody has pinged.
 */
const player = Players.LocalPlayer;
const state = matchState();

/** The round map's size in pixels and how far it sees, in studs. */
const ROUND = 150;
const ROUND_PHONE = 112;
const REACH = 170;
/** The full map's side in pixels. */
const FULL = 520;

const GROUND: Record<string, Color3> = {
  summer: Color3.fromRGB(112, 140, 70),
  autumn: Color3.fromRGB(150, 126, 66),
  winter: Color3.fromRGB(206, 214, 222),
  spring: Color3.fromRGB(128, 160, 84),
};
const WATER = Color3.fromRGB(88, 150, 190);
const PATH = Color3.fromRGB(206, 178, 130);
/** Rotters on the round map: their glowing-eye green. */
const ROTTER = Color3.fromRGB(150, 230, 70);
/** New Yolk City from above. */
const BLOCKS = Color3.fromRGB(62, 66, 74);
const STREET = Color3.fromRGB(150, 154, 160);
const SITE_A = Color3.fromRGB(214, 130, 30);
const SITE_B = Color3.fromRGB(50, 146, 166);
const FIELD = Color3.fromRGB(214, 178, 84);
const ROOF: Record<MapPlace['kind'], Color3> = {
  home: C.barn, barn: C.barn, house: Color3.fromRGB(236, 222, 196), windmill: C.woodDark,
  silo: Color3.fromRGB(176, 180, 184), glass: Color3.fromRGB(170, 214, 206), coop: C.wood, pond: WATER,
};

let readFrom: unknown;
let read: FarmMap | undefined;

/** The farm standing now, as the server described it. */
function farmMap(): FarmMap | undefined {
  const raw = Workspace.FindFirstChild('Farm')?.GetAttribute('Map');
  if (raw !== readFrom) {
    readFrom = raw;
    const [ok, got] = pcall(() => HttpService.JSONDecode(raw as string) as FarmMap);
    read = typeIs(raw, 'string') && ok ? got : undefined;
  }
  return read;
}

/** A place's name on this screen: the two home barns are yours and theirs. */
function placeName(p: MapPlace, mine: number): string {
  if (p.kind !== 'home') return p.name;
  return mine < 0 ? (p.team === 0 ? 'Red Barn' : 'Blue Barn') : p.team === mine ? 'Your barn' : 'Their barn';
}

/** Draw the farm into a new square frame, `k` pixels to a stud, the farm's middle at its middle. */
function drawFarm(parent: Instance, map: FarmMap, k: number, names: boolean, mine: number): Frame {
  const side = map.half * 2 * k;
  const biome = state.GetAttribute('biome');
  const land = make('Frame', {
    Name: 'Land', BackgroundColor3: GROUND[tostring(biome)] ?? GROUND.autumn, BorderSizePixel: 0,
    AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(side, side),
  }, parent);
  const rect = (x: number, z: number, w: number, d: number, yaw: number, color: Color3, zi: number) =>
    make('Frame', {
      BackgroundColor3: color, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), ZIndex: zi,
      Position: new UDim2(0.5, x * k, 0.5, z * k), Size: UDim2.fromOffset(math.max(2, w * k), math.max(2, d * k)), Rotation: -math.deg(yaw),
    }, land);
  const ribbon = (pts: number[], w: number, color: Color3, zi: number) => {
    // (Not `i + 3 < size`: the compiler drops the + 3.)
    const last = pts.size() - 3;
    for (let i = 0; i < last; i += 2) {
      const dx = pts[i + 2] - pts[i];
      const dz = pts[i + 3] - pts[i + 1];
      rect((pts[i] + pts[i + 2]) / 2, (pts[i + 1] + pts[i + 3]) / 2, math.sqrt(dx * dx + dz * dz) + w, w, -math.atan2(dz, dx), color, zi);
    }
  };
  if (map.hill) drawHill(land, map.hill, k);
  if (map.city) {
    land.BackgroundColor3 = BLOCKS;
    for (const [x, z, w, d] of map.city.streets) rect(x, z, w, d, 0, STREET, 1);
    for (const [id, x, z, w, d] of map.city.sites) {
      const f = rect(x, z, w, d, 0, id === 'A' ? SITE_A : SITE_B, 2);
      title(f, { Text: id, Size: UDim2.fromScale(1, 1), TextColor3: C.light, ZIndex: 4 });
    }
    const put: Vector2[] = [];
    if (names)
      for (const [name, x, z] of map.city.names) {
        const at = new Vector2(x * k, z * k);
        if (put.some((o) => math.abs(o.X - at.X) < 84 && math.abs(o.Y - at.Y) < 14)) continue;
        put.push(at);
        title(land, {
          Text: name, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, at.X, 0.5, at.Y), Size: UDim2.fromOffset(0, 14),
          AutomaticSize: Enum.AutomaticSize.X, TextScaled: false, TextSize: 12, TextColor3: C.light, TextStrokeTransparency: 0.2, ZIndex: 4,
        });
      }
  }
  for (const [x, z, yaw, w, d] of map.fields) corner(rect(x, z, w, d, yaw, FIELD, 1), 2);
  ribbon(map.creek, 10, WATER, 2);
  for (const p of map.paths) ribbon(p, 9, PATH, 2);
  const written: [Vector2, number][] = [];
  for (const p of map.places) {
    const round = p.kind === 'pond' || p.kind === 'silo' || p.kind === 'windmill';
    const f = rect(p.x, p.z, p.w, p.d, p.yaw, p.team !== undefined ? matchColor(p.team, mine) : ROOF[p.kind], p.kind === 'pond' ? 2 : 3);
    if (round) corner(f, 999);
    if (p.kind !== 'pond') stroke(f, C.dark, 1, 0.3);
    if (!names || p.name === '') continue;
    const called = placeName(p, mine);
    const wide = called.size() * 3.7 + 2;
    const at = new Vector2(p.x * k, p.z * k + math.max(p.w, p.d) * k * 0.5 + 9);
    // Two names on top of each other read as neither: the first, more important one stays.
    if (written.some(([o, w]) => math.abs(o.X - at.X) < wide + w && math.abs(o.Y - at.Y) < 15)) continue;
    written.push([at, wide]);
    title(land, {
      Text: called, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, at.X, 0.5, at.Y), Size: UDim2.fromOffset(0, 16),
      AutomaticSize: Enum.AutomaticSize.X, TextScaled: false, TextSize: TYPE.small, TextColor3: C.light, TextStrokeTransparency: 0.2, ZIndex: 4,
    });
  }
  return land;
}

/**
 * Last Chopper Out's hill (playtest: the map was a plain circle): the forest, the cleared ring,
 * the plateau, the trails, the fence and the pad. Fallen sections and Rotters are pins.
 */
function drawHill(land: Frame, trails: number[][], k: number): void {
  const disc = (r: number, color: Color3, zi: number, line?: Color3, width = 2) => {
    const f = make('Frame', {
      BackgroundColor3: color, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), ZIndex: zi,
      Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(r * 2 * k, r * 2 * k), BackgroundTransparency: line && color === C.dark ? 1 : 0,
    }, land);
    corner(f, 999);
    if (line) stroke(f, line, width, 0);
    return f;
  };
  disc(FOOT_R, Color3.fromRGB(46, 74, 50), 1);
  disc(KILL_ZONE_R, Color3.fromRGB(112, 104, 78), 1);
  disc(PLATEAU_R, Color3.fromRGB(126, 128, 104), 1);
  for (const t of trails) {
    const last = t.size() - 3;
    for (let i = 0; i < last; i += 2) {
      const dx = t[i + 2] - t[i];
      const dz = t[i + 3] - t[i + 1];
      make('Frame', {
        BackgroundColor3: PATH, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), ZIndex: 2,
        Position: new UDim2(0.5, ((t[i] + t[i + 2]) / 2) * k, 0.5, ((t[i + 1] + t[i + 3]) / 2) * k),
        Size: UDim2.fromOffset(math.sqrt(dx * dx + dz * dz) * k + 3, 3), Rotation: math.deg(math.atan2(dz, dx)),
      }, land);
    }
  }
  disc(FENCE_R, C.dark, 3, Color3.fromRGB(196, 200, 204), 2);
  const pad = disc(PAD_R, Color3.fromRGB(70, 74, 78), 3, C.hay, 1.5);
  title(pad, { Text: 'H', Size: UDim2.fromScale(1, 1), TextColor3: C.hay, ZIndex: 4 });
}

/** An arrow pointing up: where you are and which way you face. */
function youArrow(parent: Instance, size: number): Frame {
  const f = make('Frame', { Name: 'You', BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(size, size), ZIndex: 12 }, parent);
  for (const [w, color, zi] of [[0.4, C.dark, 12], [0.24, C.hay, 13]] as const)
    for (const s of [-1, 1]) {
      const leg = make('Frame', { BackgroundColor3: color, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5 + s * 0.2, 0.5), Size: UDim2.fromScale(w, 1), Rotation: -s * 28, ZIndex: zi }, f);
      corner(leg, 3);
    }
  return f;
}

/** The moving things on a map, each kept from frame to frame by name. */
class Pins {
  private readonly pins = new Map<string, Frame>();
  private seen = new Set<string>();

  constructor(private readonly parent: Frame) {}

  /** At (x, y) from the middle. A `glyph` gets its picture, anything else a dot. */
  put(key: string, x: number, y: number, color: Color3, size: number, glyph?: 'haystack' | 'egg' | 'twister' | 'here' | 'crate', fade = 0, letter?: string): void {
    this.seen.add(key);
    let f = this.pins.get(key);
    if (!f) {
      if (glyph) f = markIcon({ glyph, letter, color }, size, this.parent);
      else {
        f = make('Frame', { BorderSizePixel: 0, Size: UDim2.fromOffset(size, size) }, this.parent);
        corner(f, 999);
        stroke(f, C.dark, 1.5);
      }
      f.AnchorPoint = new Vector2(0.5, 0.5);
      f.ZIndex = glyph ? 9 : 10;
      this.pins.set(key, f);
    }
    f.Position = new UDim2(0.5, x, 0.5, y);
    const ring = f.FindFirstChildOfClass('UIStroke');
    if (glyph) {
      if (ring) ring.Color = color;
    } else {
      f.BackgroundColor3 = color;
      f.BackgroundTransparency = fade;
      if (ring) ring.Transparency = fade;
    }
  }

  sweep(): void {
    for (const [k, f] of this.pins)
      if (!this.seen.has(k)) {
        f.Destroy();
        this.pins.delete(k);
      }
    this.seen = new Set<string>();
  }
}

function num(key: string): number | undefined {
  const v = state.GetAttribute(key);
  return typeIs(v, 'number') ? v : undefined;
}

/** The twister's circle now, and the next one, as rings on a drawn farm. */
class Circles {
  private readonly now: Frame;
  private readonly coming: Frame;

  constructor(land: Frame) {
    const ring = (color: Color3, thickness: number) => {
      const f = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Visible: false, ZIndex: 6 }, land);
      corner(f, 99999);
      stroke(f, color, thickness);
      return f;
    };
    this.now = ring(Color3.fromRGB(170, 90, 220), 3);
    this.coming = ring(C.light, 2);
  }

  step(ctx: HudContext, k: number): void {
    const on = ctx.mode?.objective === 'survival' && ctx.phase === 'live';
    const set = (f: Frame, x?: number, z?: number, r?: number) => {
      f.Visible = on && x !== undefined && z !== undefined && r !== undefined && r < 1e5;
      if (!f.Visible) return;
      f.Position = new UDim2(0.5, x! * k, 0.5, z! * k);
      f.Size = UDim2.fromOffset(r! * 2 * k, r! * 2 * k);
    };
    set(this.now, num('zoneX'), num('zoneZ'), num('zoneR'));
    if (state.GetAttribute('zoneFinal') === true) this.coming.Visible = false;
    else set(this.coming, num('zoneNextX'), num('zoneNextZ'), num('zoneNextR'));
  }
}

/** Teammates standing now, and where. */
function mates(ctx: HudContext): [Player, Vector3][] {
  const out: [Player, Vector3][] = [];
  if (!ctx.mode || ctx.mode.teams <= 0 || ctx.myTeam < 0) return out;
  for (const p of everyone()) {
    // Vanished: off the map for everyone, her own team too.
    if (p === player || p.GetAttribute('Team') !== ctx.myTeam || isVanished(p.Character)) continue;
    const r = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    if (r && (p.Character?.FindFirstChildOfClass('Humanoid')?.Health ?? 0) > 0) out.push([p, r.Position]);
  }
  return out;
}

/** Heading in radians clockwise from north (-Z). */
function headingOf(look: Vector3): number {
  return math.atan2(look.X, -look.Z);
}

/** Tapped open on a touch screen, or switched on by a press when held keys aren't wanted. */
let latched = false;

export class RoundMap {
  private readonly root: Frame;
  private readonly spin: Frame;
  private readonly pins: Pins;
  private readonly size = isPhone() ? ROUND_PHONE : ROUND;
  private readonly k = this.size / 2 / REACH;
  private land?: Frame;
  private circles?: Circles;
  private shownFor?: string;
  private readonly home: UDim2;

  constructor(canvas: Frame) {
    const phone = isPhone();
    // Under the corner buttons; on a phone, under TALK.
    this.home = phone ? UDim2.fromOffset(12, 112) : UDim2.fromOffset(16, 60);
    this.root = make('Frame', { Name: 'RoundMap', BackgroundTransparency: 1, Position: this.home, Size: UDim2.fromOffset(this.size, this.size), Visible: false }, canvas);
    // A CanvasGroup is the only thing that cuts turned frames to a circle.
    const disc = make('CanvasGroup', { BackgroundColor3: C.panelBottom, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), GroupTransparency: 0.08 }, this.root);
    corner(disc, 999);
    this.spin = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, disc);
    const over = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 5 }, this.root);
    corner(over, 999);
    stroke(over, C.cream, 3, 0.1);
    this.pins = new Pins(over);
    youArrow(over, 13);
    if (inputKind() === 'touch' || phone) {
      const tap = make('TextButton', { Text: '', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 20 }, this.root);
      tap.Activated.Connect(() => (latched = !latched));
    }
  }

  /** `away` slides it off to the left: 0 in place, 1 gone. */
  step(ctx: HudContext, on: boolean, away: number): void {
    const map = farmMap();
    const show = on && map !== undefined && ctx.root !== undefined && ctx.cam !== undefined && ctx.alive && playerSettings().minimap;
    this.root.Visible = show;
    if (!show || !map || !ctx.root || !ctx.cam) return;
    this.root.Position = this.home.add(UDim2.fromOffset(-away * (this.size + 40), 0));
    const key = `${readFrom}/${ctx.myTeam}`;
    if (this.shownFor !== key) {
      this.shownFor = key;
      this.land?.Destroy();
      this.land = drawFarm(this.spin, map, this.k, false, ctx.myTeam);
      this.circles = new Circles(this.land);
    }
    const here = ctx.root.Position;
    const heading = headingOf(ctx.cam.CFrame.LookVector);
    this.spin.Rotation = -math.deg(heading);
    this.land!.Position = new UDim2(0.5, -here.X * this.k, 0.5, -here.Z * this.k);
    this.circles!.step(ctx, this.k);
    const rim = this.size / 2 - 9;
    const put = (id: string, at: Vector3, color: Color3, size: number, glyph?: 'haystack' | 'egg' | 'twister' | 'here' | 'crate', fade?: number, keep = false, letter?: string) => {
      const [x, y] = aroundYou((at.X - here.X) * this.k, (at.Z - here.Z) * this.k, heading);
      const far = math.sqrt(x * x + y * y) / rim;
      // Goals and pings wait at the rim; a teammate out of range just isn't on it.
      if (far > 1 && !keep) return;
      const s = far > 1 ? 1 / far : 1;
      this.pins.put(id, x * s, y * s, color, size, glyph, fade, letter);
    };
    for (const t of targets(ctx)) if (t.marker) put(t.key, t.at, t.color, t.dim ? 16 : 20, t.glyph, undefined, true, t.letter);
    const ally = sideColor(true).Lerp(C.light, 0.3);
    for (const [p, at] of mates(ctx)) put(`p${p.UserId}`, at, ally, 8);
    for (const p of livePings()) put(p.key, p.at, p.color, 11, undefined, 1 - markFade(p.until - os.clock()), true);
    if (map.hill) {
      // Fallen and failing fence sections, then the nearest Rotters (at most 60 dots).
      const looks = tostring(state.GetAttribute('fenceLooks') ?? '');
      for (let i = 0; i < looks.size(); i++) {
        const look = tonumber(looks.sub(i + 1, i + 1)) ?? 3;
        if (look >= 2) continue;
        const s = fenceSection(i);
        put(`fence${i}`, new Vector3(s.x, 0, s.z), look === 0 ? C.bad : C.hay, 7);
      }
      const near = rotterSpots().filter((r) => (r.X - here.X) ** 2 + (r.Z - here.Z) ** 2 < REACH * REACH);
      near.sort((a, b) => (a.X - here.X) ** 2 + (a.Z - here.Z) ** 2 < (b.X - here.X) ** 2 + (b.Z - here.Z) ** 2);
      for (let i = 0; i < math.min(near.size(), 60); i++) put(`rot${i}`, near[i], ROTTER, 5);
    }
    this.pins.sweep();
  }
}

/** Where you've been is drawn as a line; a jump this long is a new life, not a walk. */
const STRIDE = 14;
const JUMP = 160;
const TRAIL = 90;

export class FullMap {
  private readonly panel: Frame;
  private readonly holder: Frame;
  private readonly heading: TextLabel;
  private readonly note: TextLabel;
  private readonly pins: Pins;
  private readonly you: Frame;
  private land?: Frame;
  private circles?: Circles;
  private shownFor?: string;
  private k = 1;
  private trail: Vector3[] = [];
  private readonly trailLines: Frame[] = [];
  private drawnTo = -1;
  private open = false;

  constructor() {
    const canvas = screen('CluckstormMap', LAYER.map);
    this.panel = plate(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(FULL + 40, FULL + 92), Visible: false }, undefined);
    this.heading = title(this.panel, { Position: UDim2.fromOffset(20, 10), Size: new UDim2(1, -40, 0, 30), TextColor3: C.hay });
    this.holder = make('Frame', { BackgroundColor3: C.dark, BorderSizePixel: 0, Position: UDim2.fromOffset(20, 48), Size: UDim2.fromOffset(FULL, FULL), ClipsDescendants: true }, this.panel);
    const over = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 8 }, this.holder);
    this.pins = new Pins(over);
    this.you = youArrow(over, 18);
    title(over, { Text: 'N', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 4), Size: UDim2.fromOffset(26, 22), TextColor3: C.hay, BackgroundColor3: C.dark, BackgroundTransparency: 0.2, ZIndex: 11 });
    this.note = body(this.panel, { AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 20, 1, -6), Size: new UDim2(1, -40, 0, 18), TextColor3: C.muted });
    if (isPhone()) {
      const shut = make('TextButton', { Text: '', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 30 }, this.panel);
      shut.Activated.Connect(() => (latched = false));
    }
    onAction('map', () => {
      if (playerSettings().boardToggle) latched = !latched;
    });
  }

  step(ctx: HudContext, on: boolean): void {
    const map = farmMap();
    this.remember(ctx);
    const key = `${readFrom}/${ctx.myTeam}`;
    if (!on) latched = false;
    const want = on && map !== undefined && !boardStatus.open && !cursorStatus.free && (latched || (!playerSettings().boardToggle && actionDown('map')));
    if (want !== this.open) {
      this.open = want;
      this.panel.Visible = want;
      if (want) popIn(this.panel);
    }
    if (!want || !map) return;
    if (this.shownFor !== key) {
      this.shownFor = key;
      this.land?.Destroy();
      this.k = FULL / (map.half * 2);
      this.land = drawFarm(this.holder, map, this.k, true, ctx.myTeam);
      this.circles = new Circles(this.land);
      this.trailLines.clear();
      this.drawnTo = -1;
      this.heading.Text = map.name.upper();
    }
    const twister = ctx.mode?.objective === 'survival';
    this.note.Text = `Gold line: where you've been${twister ? '  ·  Purple: the twister  ·  White: where it closes next' : `  ·  ${keyLabel('ping')} pings a spot for your team`}`;
    this.circles!.step(ctx, this.k);
    this.drawTrail();
    if (ctx.root && ctx.cam) {
      const p = ctx.root.Position;
      this.you.Visible = ctx.alive;
      this.you.Position = new UDim2(0.5, p.X * this.k, 0.5, p.Z * this.k);
      this.you.Rotation = math.deg(headingOf(ctx.cam.CFrame.LookVector));
    }
    const put = (id: string, at: Vector3, color: Color3, size: number, glyph?: 'haystack' | 'egg' | 'twister' | 'here' | 'crate', fade?: number) =>
      this.pins.put(id, at.X * this.k, at.Z * this.k, color, size, glyph, fade);
    for (const t of targets(ctx)) if (t.marker) put(t.key, t.at, t.color, t.dim ? 22 : 28, t.glyph);
    const ally = sideColor(true).Lerp(C.light, 0.3);
    for (const [p, at] of mates(ctx)) put(`p${p.UserId}`, at, ally, 10);
    for (const p of livePings()) put(p.key, p.at, p.color, 14, undefined, 1 - markFade(p.until - os.clock()));
    this.pins.sweep();
  }

  /** Keep where you've been this life. */
  private remember(ctx: HudContext): void {
    if (!ctx.root || !ctx.alive || ctx.phase !== 'live') {
      if (this.trail.size() > 0) this.forget();
      return;
    }
    const p = ctx.root.Position;
    const last = this.trail[this.trail.size() - 1];
    if (last) {
      const d = new Vector2(p.X - last.X, p.Z - last.Z).Magnitude;
      if (d < STRIDE) return;
      if (d > JUMP) this.forget();
    }
    this.trail.push(p);
    if (this.trail.size() > TRAIL) {
      this.trail.remove(0);
      this.drawnTo = -1;
    }
  }

  private forget(): void {
    this.trail = [];
    this.drawnTo = -1;
  }

  private drawTrail(): void {
    if (this.drawnTo === this.trail.size()) return;
    this.drawnTo = this.trail.size();
    const lines = math.max(this.trail.size() - 1, this.trailLines.size());
    for (let i = 0; i < lines; i++) {
      const a = this.trail[i];
      const b = this.trail[i + 1];
      let f = this.trailLines[i];
      if (!a || !b) {
        if (f) f.Visible = false;
        continue;
      }
      if (!f) {
        f = make('Frame', { BackgroundColor3: C.hay, BackgroundTransparency: 0.15, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), ZIndex: 5 }, this.land);
        this.trailLines.push(f);
      }
      const d = new Vector2(b.X - a.X, b.Z - a.Z);
      f.Visible = true;
      f.Position = new UDim2(0.5, ((a.X + b.X) / 2) * this.k, 0.5, ((a.Z + b.Z) / 2) * this.k);
      f.Size = UDim2.fromOffset(d.Magnitude * this.k + 1, 2);
      f.Rotation = math.deg(math.atan2(d.Y, d.X));
    }
  }
}
