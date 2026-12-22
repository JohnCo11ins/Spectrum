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
  Celeste: [92, 56, 140],
};

/** The folder in a painted mesh where its own skin waits (it only shows as a direct child). */
const NATURAL = 'NaturalSkin';
const painted = new Map<string, EditableImage>();
const wanted = new Map<MeshPart, string>();
const pending = new Map<string, (() => void)[]>();
let unavailable = false;
/**
 * At most this many colourways painted on one screen. Roblox gives a game little memory for edited
 * images (sixteen full-size ones fitted when measured). Your own animal is painted regardless;
 * past this others keep their natural colours.
 */
const BUDGET = 10;
/** How big a painted skin is kept: your own sharper than everyone else's. */
const OWN_SIZE = 1024;
const SKIN_SIZE = 512;

/** A picture loaded for editing, shrunk to at most `size` across. */
function load(content: Content, size: number): EditableImage | undefined {
  const [ok, full] = pcall(() => AssetService.CreateEditableImageAsync(content));
  if (!ok || !full) return undefined;
  if (full.Size.X <= size) return full;
  const [made, small] = pcall(() => {
    const img = AssetService.CreateEditableImage({ Size: new Vector2(size, size) });
    img?.DrawImageTransformed(Vector2.zero, new Vector2(size / full.Size.X, size / full.Size.Y), 0, full, {
      CombineType: Enum.ImageCombineType.Overwrite,
      PivotPoint: Vector2.zero,
      // The typings leave this shape out.
    } as unknown as DrawImageTransformedOptions);
    return img;
  });
  full.Destroy();
  return made ? small : undefined;
}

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

function paint(source: SurfaceAppearance, animal: AnimalId, id: string, tint: Color3, size: number): EditableImage | undefined {
  const p = PATTERNS[id];
  const image = load(source.ColorMapContent, size);
  if (!image) {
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
  const out = buffer.create(w * h * 4);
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
        // Team gear (straps and trim) is marked in the alpha channel. A picture straight on a mesh
        // isn't tinted by it, so the team colour is painted in here.
        const gear = buffer.readu8(buf, i + 3) / 255;
        buffer.writeu8(buf, i + 3, 255);
        if (gear > 0.02) {
          buffer.writeu8(buf, i, math.floor(r * (1 - gear + gear * tint.R)));
          buffer.writeu8(buf, i + 1, math.floor(g * (1 - gear + gear * tint.G)));
          buffer.writeu8(buf, i + 2, math.floor(b * (1 - gear + gear * tint.B)));
          if (gear > 0.5) continue;
        }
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
    buffer.copy(out, y0 * w * 4, buf, 0, w * n * 4);
    task.wait();
  }
  // The picture came back empty (short of image memory): keep the natural coat, and try again
  // the next time someone wears this.
  image.Destroy();
  if (recoloured === 0) return undefined;
  // Written once, into a picture of its own: ones shrunk or painted in pieces sometimes drew black
  // although their pixels were right, and writing them again didn't help.
  const [made, clean] = pcall(() => AssetService.CreateEditableImage({ Size: new Vector2(w, h) }));
  if (!made || !clean) return undefined;
  clean.WritePixelsBuffer(Vector2.zero, clean.Size, out);
  return clean;
}

/** An animal's own skin, whether it is showing or waiting under a colourway. */
export function naturalSkin(mesh: Instance): SurfaceAppearance | undefined {
  return mesh.FindFirstChildWhichIsA('SurfaceAppearance') ?? mesh.FindFirstChild(NATURAL)?.FindFirstChildWhichIsA('SurfaceAppearance');
}

const follows = new Map<MeshPart, RBXScriptConnection>();
/** Which painted picture each mesh is wearing. */
const wearing = new Map<MeshPart, string>();

/** Show a painted picture on the mesh, or its own skin again. */
function show(mesh: MeshPart, key?: string): void {
  const skin = naturalSkin(mesh);
  if (!skin) return;
  const image = key !== undefined ? painted.get(key) : undefined;
  // The typings don't have TextureContent yet.
  const face = mesh as unknown as { TextureContent: Content };
  if (key === undefined || !image) {
    wearing.delete(mesh);
    skin.Parent = mesh;
    face.TextureContent = Content.none;
    return;
  }
  let rest = mesh.FindFirstChild(NATURAL);
  if (!rest) {
    rest = new Instance('Folder');
    rest.Name = NATURAL;
    rest.Parent = mesh;
  }
  wearing.set(mesh, key);
  face.TextureContent = Content.fromObject(image);
  skin.Parent = rest;
}

/** Make room for a picture by dropping one nobody is wearing. */
function room(): boolean {
  if (painted.size() + pending.size() < BUDGET) return true;
  const used = new Set<string>();
  for (const [, key] of wearing) used.add(key);
  for (const [key, image] of painted)
    if (!used.has(key)) {
      painted.delete(key);
      image.Destroy();
      return true;
    }
  return false;
}

/**
 * Dress a mesh in a colourway ('pat_natural' puts the original skin back). The painted picture goes
 * straight on the mesh. Skins built while the game runs (CreateSurfaceAppearanceAsync) are not used:
 * partway through a visit Roblox can stop drawing them, and the animals turn to black mirrors.
 */
export function applyPattern(mesh: MeshPart, animal: AnimalId, id: string, own = true): void {
  const skin = naturalSkin(mesh);
  if (!skin) return;
  if (!wanted.has(mesh)) {
    // Team colours are set on the skin (still found under the mesh while it waits): paint them in.
    follows.set(mesh, skin.GetPropertyChangedSignal('Color').Connect(() => {
      const now = wanted.get(mesh);
      if (now !== undefined && PATTERNS[now]) applyPattern(mesh, animal, now, own);
    }));
    mesh.Destroying.Connect(() => {
      wanted.delete(mesh);
      wearing.delete(mesh);
      follows.get(mesh)?.Disconnect();
      follows.delete(mesh);
    });
  }
  wanted.set(mesh, id);
  if (!PATTERNS[id] || unavailable) return show(mesh);
  const tint = skin.Color;
  const key = `${animal}:${id}:${tint.ToHex()}`;
  if (painted.has(key)) return show(mesh, key);
  const want = () => {
    if (mesh.Parent && wanted.get(mesh) === id && skin.Color === tint) show(mesh, key);
  };
  const queue = pending.get(key);
  if (queue) {
    queue.push(want);
    return;
  }
  if (!room() && !own) return show(mesh);
  pending.set(key, [want]);
  task.spawn(() => {
    const image = paint(skin, animal, id, tint, own ? OWN_SIZE : SKIN_SIZE);
    if (image) painted.set(key, image);
    const waiting = pending.get(key) ?? [];
    pending.delete(key);
    for (const f of waiting) f();
  });
}
