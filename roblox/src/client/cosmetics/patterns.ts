import { AssetService } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';

/**
 * Colourways (plan 11.08): the animal's painted skin recoloured on this client. Only pixels
 * close to the animal's own body colour change (white feathers, pink skin, the cow's white
 * coat), keeping their shading, so beaks, combs, eyes, hooves and the painted-on harness stay as
 * they were. Each animal and colourway is painted once and reused.
 *
 * This needs Roblox's in-experience image editing ("Allow Mesh / Image APIs" in the game's
 * security settings). Without it the animal simply keeps its natural colours.
 */

type Kind = 'solid' | 'spots' | 'patch' | 'streak' | 'stars';
interface Pat {
  base: [number, number, number];
  second?: [number, number, number];
  kind: Kind;
}

export const PATTERNS: Record<string, Pat> = {
  pat_ginger: { base: [222, 128, 58], kind: 'solid' },
  pat_chocolate: { base: [112, 70, 44], kind: 'solid' },
  pat_snowy: { base: [250, 252, 255], second: [200, 222, 245], kind: 'streak' },
  pat_midnight: { base: [52, 50, 60], kind: 'solid' },
  pat_spotted: { base: [246, 236, 222], second: [64, 46, 38], kind: 'spots' },
  pat_highland: { base: [186, 100, 46], second: [140, 66, 30], kind: 'streak' },
  pat_patchwork: { base: [236, 200, 150], second: [168, 92, 60], kind: 'patch' },
  pat_mint: { base: [170, 232, 200], second: [240, 250, 244], kind: 'spots' },
  pat_golden: { base: [255, 204, 80], second: [255, 240, 170], kind: 'streak' },
  pat_galaxy: { base: [40, 36, 92], second: [250, 246, 255], kind: 'stars' },
};

/** The body colour each animal's skin is painted in (what gets recoloured). */
const SKIN: Record<AnimalId, [number, number, number]> = {
  Chicken: [232, 232, 230],
  Pig: [240, 182, 176],
  Cow: [232, 234, 234],
  // Violet's suit purple: patterns go on her outfit.
  Violet: [92, 56, 140],
  // Flint's black leather: patterns go on the duster.
  Flint: [46, 42, 42],
};

const originals = new Map<MeshPart, SurfaceAppearance>();
const painted = new Map<string, SurfaceAppearance>();
const wanted = new Map<MeshPart, string>();
const pending = new Map<string, ((sa?: SurfaceAppearance) => void)[]>();
let unavailable = false;
/**
 * At most this many colourways painted on one screen. Each is a full-size editable image, and a
 * 64-animal Barnyard War with AI in every colourway ran past Roblox's image memory budget
 * (playtest #153), which also added to its stutter. Your own animal is painted regardless; past
 * the budget other animals keep their natural colours.
 */
const BUDGET = 3;
const otherMaps = new Map<AnimalId, Record<string, Content>>();

function hash(x: number, y: number): number {
  const n = math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - math.floor(n);
}

/** The colourway's colour at a spot on the skin (u, v from 0 to 1). */
function colourAt(p: Pat, u: number, v: number): [number, number, number] {
  const second = p.second ?? p.base;
  let k = 0;
  if (p.kind === 'spots') {
    // Round spots on a jittered grid.
    const g = 14;
    const cx = math.floor(u * g);
    const cy = math.floor(v * g);
    const ox = (cx + 0.5 + (hash(cx, cy) - 0.5) * 0.5) / g;
    const oy = (cy + 0.5 + (hash(cy, cx) - 0.5) * 0.5) / g;
    const r = (0.18 + hash(cx + 7, cy) * 0.22) / g;
    if (hash(cx, cy + 3) < 0.55) k = math.clamp((r - math.sqrt((u - ox) ** 2 + (v - oy) ** 2)) * g * 30, 0, 1);
  } else if (p.kind === 'patch') {
    const g = 6;
    k = hash(math.floor(u * g + math.sin(v * 9) * 0.3), math.floor(v * g + math.sin(u * 7) * 0.3)) < 0.45 ? 1 : 0;
  } else if (p.kind === 'streak') {
    // Long shaggy strands.
    k = math.clamp(math.sin(u * 260 + math.sin(v * 40) * 3) * 0.5 + 0.5, 0, 1) * 0.6;
  } else if (p.kind === 'stars') {
    const g = 90;
    const cx = math.floor(u * g);
    const cy = math.floor(v * g);
    k = hash(cx, cy) > 0.93 ? 1 : 0;
    if (k === 0) {
      // A soft purple nebula through the dark.
      const n = math.sin(u * 13 + math.sin(v * 7) * 2) * math.sin(v * 11 + math.sin(u * 5) * 2);
      const t = math.clamp(n, 0, 1) * 0.5;
      return [p.base[0] + (150 - p.base[0]) * t, p.base[1] + (70 - p.base[1]) * t, p.base[2] + (190 - p.base[2]) * t];
    }
  }
  return [p.base[0] + (second[0] - p.base[0]) * k, p.base[1] + (second[1] - p.base[1]) * k, p.base[2] + (second[2] - p.base[2]) * k];
}

/** Whether an image came back with nothing in it, which makes a black, mirror-like animal. */
function blank(image: EditableImage): boolean {
  const [ok, buf] = pcall(() => image.ReadPixelsBuffer(new Vector2(0, math.floor(image.Size.Y / 2)), new Vector2(image.Size.X, 1)));
  if (!ok) return true;
  for (let i = 0; i < image.Size.X * 4; i++) if (buffer.readu8(buf, i) > 0) return false;
  return true;
}

function paint(source: SurfaceAppearance, animal: AnimalId, id: string): SurfaceAppearance | undefined {
  const p = PATTERNS[id];
  const [ok, image] = pcall(() => AssetService.CreateEditableImageAsync(source.ColorMapContent));
  if (!ok || !image) {
    // No image editing at all (the game setting is off), or out of image memory: only the
    // first means never trying again.
    if (painted.size() === 0) unavailable = true;
    return undefined;
  }
  const w = image.Size.X;
  const h = image.Size.Y;
  const skin = SKIN[animal];
  const skinLum = skin[0] * 0.3 + skin[1] * 0.59 + skin[2] * 0.11;
  const rows = 32;
  let recoloured = 0;
  for (let y0 = 0; y0 < h; y0 += rows) {
    const n = math.min(rows, h - y0);
    const buf = image.ReadPixelsBuffer(new Vector2(0, y0), new Vector2(w, n));
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const r = buffer.readu8(buf, i);
        const g = buffer.readu8(buf, i + 1);
        const b = buffer.readu8(buf, i + 2);
        const lum = r * 0.3 + g * 0.59 + b * 0.11;
        if (lum < 40) continue;
        // Is this the body colour, only lighter or darker? Compare the colour's direction.
        const s = lum / skinLum;
        const dr = r / s - skin[0];
        const dg = g / s - skin[1];
        const db = b / s - skin[2];
        if (dr * dr + dg * dg + db * db > 900) continue;
        recoloured++;
        const c = colourAt(p, x / w, (y0 + y) / h);
        buffer.writeu8(buf, i, math.clamp(math.floor(c[0] * s), 0, 255));
        buffer.writeu8(buf, i + 1, math.clamp(math.floor(c[1] * s), 0, 255));
        buffer.writeu8(buf, i + 2, math.clamp(math.floor(c[2] * s), 0, 255));
      }
    }
    image.WritePixelsBuffer(new Vector2(0, y0), new Vector2(w, n), buf);
    task.wait();
  }
  // The picture came back empty (short of image memory): keep the natural coat, and try again
  // the next time someone wears this.
  if (recoloured === 0) {
    image.Destroy();
    return undefined;
  }
  // Every map of a made-up skin must be an editable image: the animal's other maps are loaded
  // once and shared by all its colourways. All of them or none: a skin missing its shine or bumps
  // looks wrong, and used to be kept for the whole visit.
  let maps = otherMaps.get(animal);
  if (!maps) {
    maps = {};
    const loaded: EditableImage[] = [];
    let whole = true;
    for (const [key, content] of [
      ['NormalMap', source.NormalMapContent],
      ['MetalnessMap', source.MetalnessMapContent],
      ['RoughnessMap', source.RoughnessMapContent],
    ] as const) {
      if (content.SourceType === Enum.ContentSourceType.None) continue;
      const [got, img] = pcall(() => AssetService.CreateEditableImageAsync(content));
      if (got && img) loaded.push(img);
      if (!got || !img || blank(img)) {
        whole = false;
        break;
      }
      maps[key] = Content.fromObject(img);
    }
    if (!whole) {
      for (const img of loaded) img.Destroy();
      image.Destroy();
      return undefined;
    }
    otherMaps.set(animal, maps);
  }
  const options: Record<string, Content> = { ColorMap: Content.fromObject(image) };
  for (const [k, v] of pairs(maps)) options[k] = v;
  const [made, sa] = pcall(() => AssetService.CreateSurfaceAppearanceAsync(options));
  if (!made || !sa) {
    unavailable = true;
    return undefined;
  }
  sa.AlphaMode = source.AlphaMode;
  return sa;
}

/** Dress a mesh in a colourway ('pat_natural' puts the original skin back). */
export function applyPattern(mesh: MeshPart, animal: AnimalId, id: string, own = true): void {
  const current = mesh.FindFirstChildWhichIsA('SurfaceAppearance');
  if (!current) return;
  if (!originals.has(mesh)) {
    originals.set(mesh, current);
    mesh.Destroying.Connect(() => {
      originals.delete(mesh);
      wanted.delete(mesh);
    });
  }
  const original = originals.get(mesh)!;
  wanted.set(mesh, id);
  const swap = (to: SurfaceAppearance) => {
    const now = mesh.FindFirstChildWhichIsA('SurfaceAppearance');
    if (now === to) return;
    to.Color = now?.Color ?? original.Color;
    if (now && now !== original) now.Destroy();
    else if (now) now.Parent = undefined;
    to.Parent = mesh;
  };
  if (!PATTERNS[id] || unavailable) {
    swap(original);
    return;
  }
  const key = `${animal}:${id}`;
  const done = painted.get(key);
  if (done) {
    swap(done.Clone());
    return;
  }
  const want = (sa?: SurfaceAppearance) => {
    if (!mesh.Parent || wanted.get(mesh) !== id) return;
    swap(sa ? sa.Clone() : original);
  };
  const queue = pending.get(key);
  if (queue) {
    queue.push(want);
    return;
  }
  if (!own && painted.size() + pending.size() >= BUDGET) {
    swap(original);
    return;
  }
  pending.set(key, [want]);
  task.spawn(() => {
    const sa = paint(original, animal, id);
    if (sa) painted.set(key, sa);
    for (const f of pending.get(key) ?? []) f(sa);
    pending.delete(key);
  });
}
