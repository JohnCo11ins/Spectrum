import { ContentProvider, ReplicatedStorage } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import type { ModeId } from 'shared/modes';
import { WEAPON_ART, WEAPON_SKINS, WEAPON_TINT, type WeaponId } from 'shared/weapons';
import { AnimalRig, Move } from 'shared/rig';
import { C, corner, make, stroke } from './style';

/**
 * The icon set (plan 9.02): every icon is a small 3D model in a round badge, framed and lit the
 * same way, so weapons and animals look exactly like the things in the game and nothing needs an
 * uploaded image. Weapons and animals use their real painted models; modes, pickups and
 * objectives are little models built here from farm shapes (eggs, hay, flags, a twister).
 *
 * A badge is a Frame you can place and size like any other; the model inside is still (a
 * ViewportFrame that never changes costs nothing per frame).
 */
export type GlyphId =
  | 'egg' // golden egg (the heist)
  | 'crackedEgg' // a knockout
  | 'haystack' // the hill
  | 'twister' // the battle royale storm
  | 'flag' // a team or base
  | 'crown' // the winner
  | 'corn' // health pickup
  | 'crate' // ammo pickup
  | 'fuel' // jetpack pickup
  | 'jetpack'
  | 'heart'
  | 'clock'
  | 'boot'; // speed

const MODE_GLYPH: Record<ModeId, GlyphId> = {
  battle_royale: 'twister',
  royale_teams: 'twister',
  king_of_the_hill: 'haystack',
  free_for_all: 'crackedEgg',
  team_4v4: 'flag',
  team_8v8: 'flag',
  capture_the_flag: 'egg',
};

function part(model: Model, props: Partial<WritableInstanceProperties<Part>>): Part {
  // A ball that isn't round (an egg, a cob) needs a sphere mesh: Ball parts are always round.
  const size = props.Size;
  const oval = props.Shape === Enum.PartType.Ball && size !== undefined && (size.X !== size.Y || size.Y !== size.Z);
  const p = make('Part', {
    Anchored: true, CanCollide: false, Material: Enum.Material.SmoothPlastic, TopSurface: Enum.SurfaceType.Smooth,
    BottomSurface: Enum.SurfaceType.Smooth, ...props, Shape: oval ? Enum.PartType.Block : props.Shape ?? Enum.PartType.Block,
  }, model);
  if (oval) make('SpecialMesh', { MeshType: Enum.MeshType.Sphere }, p);
  return p;
}

function egg(model: Model, at: CFrame, color: Color3, size = 1): void {
  const p = part(model, { Size: new Vector3(1.6, 2, 1.6).mul(size), CFrame: at, Color: color });
  make('SpecialMesh', { MeshType: Enum.MeshType.Sphere }, p);
}

/** Builds a little model for a glyph, centred on the origin, about 2 studs tall. */
function glyphModel(id: GlyphId): Model {
  const m = new Instance('Model');
  const gold = Color3.fromRGB(255, 200, 60);
  const hay = Color3.fromRGB(226, 186, 92);
  switch (id) {
    case 'egg':
      egg(m, new CFrame(), gold);
      break;
    case 'crackedEgg':
      part(m, { Shape: Enum.PartType.Ball, Size: new Vector3(1.7, 1.7, 1.7), CFrame: new CFrame(0, -0.35, 0), Color: C.cream });
      part(m, { Size: new Vector3(2, 0.9, 2), CFrame: new CFrame(0, 0.5, 0), Transparency: 1 });
      // Jagged top: little cream teeth round the rim, and a yolk in the middle.
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * math.pi * 2;
        part(m, { Size: new Vector3(0.45, 0.5, 0.2), CFrame: CFrame.Angles(0, a, 0).mul(new CFrame(0, 0.3, -0.72)).mul(CFrame.Angles(0, 0, math.rad(45))), Color: C.cream });
      }
      part(m, { Shape: Enum.PartType.Ball, Size: new Vector3(0.9, 0.9, 0.9), CFrame: new CFrame(0, 0.15, 0), Color: Color3.fromRGB(255, 170, 30) });
      break;
    case 'haystack':
      part(m, { Shape: Enum.PartType.Cylinder, Size: new Vector3(1.1, 2.2, 2.2), CFrame: new CFrame(0, -0.4, 0).mul(CFrame.Angles(0, 0, math.pi / 2)), Color: hay, Material: Enum.Material.Fabric });
      part(m, { Shape: Enum.PartType.Ball, Size: new Vector3(1.9, 1.5, 1.9), CFrame: new CFrame(0, 0.35, 0), Color: hay, Material: Enum.Material.Fabric });
      part(m, { Size: new Vector3(0.12, 1, 0.12), CFrame: new CFrame(0, 1.3, 0), Color: C.wood });
      part(m, { Size: new Vector3(0.6, 0.35, 0.05), CFrame: new CFrame(0.32, 1.6, 0), Color: C.barn });
      break;
    case 'twister':
      for (let i = 0; i < 6; i++) {
        const r = 0.35 + i * 0.22;
        part(m, { Shape: Enum.PartType.Cylinder, Size: new Vector3(0.32, r * 2, r * 2), CFrame: new CFrame(math.sin(i) * 0.12, -1 + i * 0.36, 0).mul(CFrame.Angles(0, 0, math.pi / 2)), Color: Color3.fromRGB(150 + i * 12, 160 + i * 10, 175 + i * 8), Transparency: 0.1 });
      }
      break;
    case 'flag':
      part(m, { Size: new Vector3(0.14, 2.4, 0.14), CFrame: new CFrame(-0.6, 0, 0), Color: C.creamDark });
      part(m, { Size: new Vector3(1.3, 0.8, 0.08), CFrame: new CFrame(0.05, 0.75, 0), Color: C.barn });
      break;
    case 'crown':
      part(m, { Shape: Enum.PartType.Cylinder, Size: new Vector3(0.6, 1.9, 1.9), CFrame: CFrame.Angles(0, 0, math.pi / 2), Color: gold, Material: Enum.Material.Metal });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * math.pi * 2;
        part(m, { Size: new Vector3(0.4, 0.7, 0.18), CFrame: CFrame.Angles(0, a, 0).mul(new CFrame(0, 0.55, -0.82)).mul(CFrame.Angles(0, 0, math.rad(45))), Color: gold, Material: Enum.Material.Metal });
      }
      break;
    case 'corn':
      part(m, { Shape: Enum.PartType.Ball, Size: new Vector3(0.9, 2.1, 0.9), Color: Color3.fromRGB(250, 205, 60) });
      part(m, { Size: new Vector3(0.5, 1.4, 0.2), CFrame: new CFrame(0.35, -0.3, 0.2).mul(CFrame.Angles(0, 0, math.rad(-20))), Color: Color3.fromRGB(110, 170, 70) });
      part(m, { Size: new Vector3(0.5, 1.4, 0.2), CFrame: new CFrame(-0.35, -0.3, 0.2).mul(CFrame.Angles(0, 0, math.rad(20))), Color: Color3.fromRGB(90, 150, 60) });
      break;
    case 'crate':
      part(m, { Size: new Vector3(1.8, 1.6, 1.6), Color: Color3.fromRGB(170, 120, 70), Material: Enum.Material.Wood });
      part(m, { Size: new Vector3(1.9, 0.25, 1.7), CFrame: new CFrame(0, 0.55, 0), Color: C.woodDark });
      part(m, { Size: new Vector3(1.9, 0.25, 1.7), CFrame: new CFrame(0, -0.55, 0), Color: C.woodDark });
      break;
    case 'fuel':
    case 'jetpack':
      for (const x of [-0.45, 0.45]) {
        part(m, { Shape: Enum.PartType.Cylinder, Size: new Vector3(1.8, 0.8, 0.8), CFrame: new CFrame(x, 0, 0).mul(CFrame.Angles(0, 0, math.pi / 2)), Color: Color3.fromRGB(40, 110, 110), Material: Enum.Material.Metal });
        part(m, { Shape: Enum.PartType.Ball, Size: new Vector3(0.8, 0.8, 0.8), CFrame: new CFrame(x, 0.9, 0), Color: Color3.fromRGB(40, 110, 110), Material: Enum.Material.Metal });
        part(m, { Shape: Enum.PartType.Ball, Size: new Vector3(0.5, 0.7, 0.5), CFrame: new CFrame(x, -1.15, 0), Color: Color3.fromRGB(255, 160, 40), Material: Enum.Material.Neon });
      }
      break;
    case 'heart':
      part(m, { Shape: Enum.PartType.Ball, Size: new Vector3(1.2, 1.2, 0.8), CFrame: new CFrame(-0.45, 0.3, 0), Color: C.bad });
      part(m, { Shape: Enum.PartType.Ball, Size: new Vector3(1.2, 1.2, 0.8), CFrame: new CFrame(0.45, 0.3, 0), Color: C.bad });
      part(m, { Size: new Vector3(1.25, 1.25, 0.7), CFrame: new CFrame(0, -0.25, 0).mul(CFrame.Angles(0, 0, math.rad(45))), Color: C.bad });
      break;
    case 'clock':
      part(m, { Shape: Enum.PartType.Cylinder, Size: new Vector3(0.3, 2, 2), CFrame: CFrame.Angles(0, math.pi / 2, 0), Color: C.cream });
      part(m, { Size: new Vector3(0.12, 0.75, 0.1), CFrame: new CFrame(0, 0.3, -0.2), Color: C.shadow });
      part(m, { Size: new Vector3(0.55, 0.12, 0.1), CFrame: new CFrame(0.22, 0, -0.2), Color: C.shadow });
      break;
    case 'boot':
      part(m, { Size: new Vector3(0.8, 1.6, 0.8), CFrame: new CFrame(-0.2, 0.2, 0), Color: C.wood });
      part(m, { Size: new Vector3(1.6, 0.6, 0.8), CFrame: new CFrame(0.2, -0.7, 0), Color: C.wood });
      break;
  }
  return m;
}

/** Each hero's backdrop: a bright two-tone sky behind its face. */
export const HERO_BACKDROP: Record<AnimalId, [Color3, Color3]> = {
  Chicken: [Color3.fromRGB(255, 236, 150), Color3.fromRGB(255, 176, 64)],
  Pig: [Color3.fromRGB(255, 212, 222), Color3.fromRGB(240, 120, 156)],
  Cow: [Color3.fromRGB(196, 230, 255), Color3.fromRGB(84, 156, 232)],
};

/** Each weapon's card colour, from its muzzle flash or splat: light at the top, deep at the bottom. */
const WEAPON_BACKDROP: Record<WeaponId, Color3> = {
  EggLauncher: Color3.fromRGB(255, 214, 110),
  CornPopper: Color3.fromRGB(255, 226, 90),
  Thresher: Color3.fromRGB(255, 170, 70),
  PeaRailgun: Color3.fromRGB(130, 220, 100),
  TurnipSeeker: Color3.fromRGB(200, 140, 245),
  PumpkinLobber: Color3.fromRGB(255, 140, 50),
  BigThump: Color3.fromRGB(150, 190, 235),
  ChiliSizzler: Color3.fromRGB(255, 100, 70),
  SunflowerPip: Color3.fromRGB(255, 210, 60),
  BeeZapper: Color3.fromRGB(255, 220, 70),
  PatchCan: Color3.fromRGB(130, 200, 255),
  Haybaler: Color3.fromRGB(235, 200, 120),
};

/** Glyphs (modes, pickups, objectives): a warm sunny badge. */
const GLYPH_BACKDROP: [Color3, Color3] = [Color3.fromRGB(255, 246, 214), Color3.fromRGB(250, 200, 110)];

const tones = (c: Color3): [Color3, Color3] => [c.Lerp(new Color3(1, 1, 1), 0.45), c.Lerp(new Color3(0, 0, 0), 0.12)];

/**
 * A round badge holding a ViewportFrame, ready for a model (icon overhaul, phase 1): a bright
 * two-tone backdrop, a soft sheen across the top, the model lit warmly from in front, and a ring.
 */
function badge(parent: Instance | undefined, size: number, ring: Color3 | undefined, backdrop: [Color3, Color3] = GLYPH_BACKDROP): [Frame, ViewportFrame] {
  const f = make('Frame', { Size: UDim2.fromOffset(size, size), BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, Name: 'Icon' });
  corner(f, size);
  make('UIGradient', { Color: new ColorSequence(backdrop[0], backdrop[1]), Rotation: 90 }, f);
  if (ring) stroke(f, ring, math.max(1.5, size / 22));
  // A pale glow behind the subject, so it stands out from the backdrop.
  const glow = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.45), Size: UDim2.fromScale(0.8, 0.8), BorderSizePixel: 0, ZIndex: f.ZIndex }, f);
  corner(glow, size);
  make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.45), new NumberSequenceKeypoint(1, 1)]), Rotation: 90 }, glow);
  const vp = make('ViewportFrame', {
    Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1, Ambient: Color3.fromRGB(215, 205, 195),
    LightColor: Color3.fromRGB(255, 248, 235), LightDirection: new Vector3(0.35, -0.55, -1), ZIndex: f.ZIndex,
  }, f);
  addCutout(f);
  // Sheen: a soft white band across the top, like a glossy button.
  const sheen = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), Size: new UDim2(0.82, 0, 0.42, 0), AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.05), BorderSizePixel: 0, ZIndex: f.ZIndex }, f);
  corner(sheen, size);
  make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.72), new NumberSequenceKeypoint(1, 1)]), Rotation: 90 }, sheen);
  if (parent) f.Parent = parent;
  return [f, vp];
}

/** Roblox's own round cut-out: white, opaque at the corners, clear in a circle that fills it. */
const CUTOUT = 'rbxasset://textures/AvatarEditorImages/CircleCutoutLarge.png';

/**
 * The colour behind a badge: the panels it sits on, blended through their transparency. A badge
 * floating over the world (less than two thirds covered) gets nothing.
 */
function surroundOf(f: Frame): Color3 | undefined {
  const set = f.GetAttribute('Surround');
  if (typeIs(set, 'Color3')) return set;
  let r = 0, g = 0, b = 0, left = 1;
  let p = f.Parent;
  while (p && p.IsA('GuiObject') && left > 0.02) {
    const a = (1 - p.BackgroundTransparency) * left;
    if (a > 0 && !p.IsA('ScrollingFrame') && !p.IsA('ImageLabel') && !p.IsA('ImageButton')) {
      r += p.BackgroundColor3.R * a;
      g += p.BackgroundColor3.G * a;
      b += p.BackgroundColor3.B * a;
      left -= a;
    }
    p = p.Parent;
  }
  if (left > 0.35) return undefined;
  // What shows through the last of it is the dim barn or field: take it as dark brown.
  const k = 1 / (1 - left);
  return new Color3(r * k, g * k, b * k).Lerp(Color3.fromRGB(40, 26, 20), left);
}

/**
 * A ViewportFrame can't be clipped to a circle (neither a rounded corner nor a CanvasGroup clips
 * it), so a hero's shoulders would poke out of a round badge's corners. A round cut-out in the
 * colour of the panel behind covers them; it finds that colour when the badge is placed.
 */
export function addCutout(f: Frame): void {
  const mask = make('ImageLabel', {
    Name: 'Mask', Image: CUTOUT, BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: f.ZIndex, Visible: false,
  }, f);
  const fit = () => {
    const c = surroundOf(f);
    mask.Visible = c !== undefined;
    if (c) mask.ImageColor3 = c;
  };
  f.AncestryChanged.Connect(fit);
  fit();
}

/** Give a badge the colour of what is behind it, for one that floats or sits on a gradient. */
export function setSurround(icon: Frame, color: Color3): void {
  icon.SetAttribute('Surround', color);
  const mask = icon.FindFirstChild('Mask') as ImageLabel | undefined;
  if (mask) {
    mask.ImageColor3 = color;
    mask.Visible = true;
  }
}

/** Light a viewport from in front of its camera, up and to the left, the way the stage is lit. */
function lightFromCamera(vp: ViewportFrame, cam: Camera): void {
  const c = cam.CFrame;
  vp.LightDirection = c.LookVector.add(c.UpVector.mul(-0.6)).add(c.RightVector.mul(0.35)).Unit;
}

/** Frame a model in a viewport: the camera looks at it from the front, a little above, filling the badge. */
function frameModel(vp: ViewportFrame, model: Model, yaw: number, fill = 0.82): void {
  model.Parent = vp;
  const [cf, size] = model.GetBoundingBox();
  const cam = make('Camera', { FieldOfView: 30 }, vp);
  vp.CurrentCamera = cam;
  const radius = size.Magnitude / 2;
  const dist = radius / math.tan(math.rad(cam.FieldOfView / 2)) / fill;
  const dir = CFrame.Angles(0, yaw, 0).mul(CFrame.Angles(math.rad(-12), 0, 0)).LookVector.mul(-1);
  cam.CFrame = CFrame.lookAt(cf.Position.add(dir.mul(dist)), cf.Position);
  lightFromCamera(vp, cam);
}

/** An icon for a glyph (modes, pickups, objectives). */
export function glyphIcon(id: GlyphId, size: number, parent?: Instance, ring?: Color3): Frame {
  const [f, vp] = badge(parent, size, ring);
  frameModel(vp, glyphModel(id), math.rad(-25));
  return f;
}

export function modeIcon(mode: ModeId, size: number, parent?: Instance, ring?: Color3): Frame {
  return glyphIcon(MODE_GLYPH[mode] ?? 'flag', size, parent, ring);
}

/** A weapon's real painted model, ready to frame; undefined until the weapons have loaded. */
function weaponModel(id: WeaponId): Model | undefined {
  const folder = ReplicatedStorage.FindFirstChild('Weapons');
  const template = folder?.FindFirstChild(WEAPON_ART[id]);
  if (!template || !template.IsA('BasePart') || folder?.GetAttribute('Ready') !== true) return undefined;
  const m = new Instance('Model');
  const p = template.Clone();
  p.Anchored = true;
  p.CFrame = new CFrame();
  p.Parent = m;
  const [tr, tg, tb] = WEAPON_TINT[id] ?? [255, 255, 255];
  const [r, g, b] = WEAPON_SKINS.ws_classic.tint;
  for (const d of p.GetDescendants())
    if (d.IsA('SurfaceAppearance')) d.Color = Color3.fromRGB((r * tr) / 255, (g * tg) / 255, (b * tb) / 255);
  return m;
}

/**
 * A still ViewportFrame draws once and doesn't notice a mesh or texture that finishes downloading
 * later, which left a weapon badge blank now and then. Wait for the model's assets, then put it
 * back in its viewport so it draws again.
 */
function redrawWhenLoaded(model: Model): void {
  task.spawn(() => {
    const parent = model.Parent;
    pcall(() => ContentProvider.PreloadAsync([model]));
    // Assets can still be settling while the game starts up: draw again a few times after.
    for (const wait of [0, 1, 2, 4, 8]) {
      if (wait > 0) task.wait(wait);
      if (!parent || model.Parent !== parent) return;
      model.Parent = undefined;
      model.Parent = parent;
    }
  });
}

/** Run `fill` now, and again once the weapon models arrive if they haven't yet. */
function whenWeapons(f: Frame, fill: () => void): void {
  fill();
  const folder = ReplicatedStorage.FindFirstChild('Weapons');
  if (folder && folder.GetAttribute('Ready') !== true) {
    const c = folder.GetAttributeChangedSignal('Ready').Connect(() => {
      c.Disconnect();
      if (f.Parent) fill();
    });
  }
}

/**
 * A weapon on a wide card in its own colour (icon overhaul, phase 3): the gun big and side-on,
 * turned a little toward you, lit warmly, with a glow behind it and a gloss across the top.
 * Weapons are long, so a wide card shows them far better than a circle.
 */
export function weaponCard(id: WeaponId, width: number, height: number, parent?: Instance, popOut = true): Frame {
  const [light, deep] = tones(WEAPON_BACKDROP[id] ?? Color3.fromRGB(255, 214, 110));
  const f = make('Frame', { Name: 'WeaponCard', Size: UDim2.fromOffset(width, height), BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0 });
  corner(f, 14);
  make('UIGradient', { Color: new ColorSequence(light, deep), Rotation: 90 }, f);
  const glow = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.4), Size: UDim2.fromScale(0.75, 0.7), BorderSizePixel: 0 }, f);
  corner(glow, height);
  make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.6), new NumberSequenceKeypoint(1, 1)]), Rotation: 90 }, glow);
  // The gun stands above the name band and breaks out over the card's top edge, big and bold.
  // (A small card in a grid keeps the gun inside it instead.)
  const vp = make('ViewportFrame', {
    Size: popOut ? new UDim2(1, -12, 1, 4) : new UDim2(1, -10, 1, -18), Position: popOut ? UDim2.fromOffset(6, -24) : UDim2.fromOffset(5, 2), BackgroundTransparency: 1, ZIndex: 7,
    Ambient: Color3.fromRGB(215, 205, 195), LightColor: Color3.fromRGB(255, 248, 235),
  }, f);
  const sheen = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), Size: new UDim2(1, -12, 0.4, 0), Position: UDim2.fromOffset(6, 4), BorderSizePixel: 0 }, f);
  corner(sheen, 10);
  make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.8), new NumberSequenceKeypoint(1, 1)]), Rotation: 90 }, sheen);
  whenWeapons(f, () => {
    vp.ClearAllChildren();
    const m = weaponModel(id) ?? glyphModel('crate');
    m.Parent = vp;
    redrawWhenLoaded(m);
    const [cf, size] = m.GetBoundingBox();
    const cam = make('Camera', { FieldOfView: 20 }, vp);
    vp.CurrentCamera = cam;
    // Side-on, the barrel to the right, turned 28 degrees toward you and seen from a little above.
    const dir = CFrame.Angles(0, math.rad(-90 + 24), 0).mul(CFrame.Angles(math.rad(-6), 0, 0)).LookVector.mul(-1);
    // Fit every corner of the model into the view exactly, with a small margin.
    const look = CFrame.lookAt(dir, Vector3.zero);
    const tanV = math.tan(math.rad(cam.FieldOfView / 2));
    const tanH = tanV * (vp.AbsoluteSize.X > 0 ? vp.AbsoluteSize.X / math.max(1, vp.AbsoluteSize.Y) : (popOut ? (width - 12) / (height + 4) : (width - 10) / (height - 18)));
    let dist = 0;
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) {
          const o = cf.VectorToWorldSpace(new Vector3((sx * size.X) / 2, (sy * size.Y) / 2, (sz * size.Z) / 2));
          const toward = o.Dot(dir);
          dist = math.max(dist, math.abs(o.Dot(look.RightVector)) / tanH + toward, math.abs(o.Dot(look.UpVector)) / tanV + toward);
        }
    dist *= 1.02;
    // Tilted barrel-up a touch, the way a hero shot holds it.
    cam.CFrame = CFrame.lookAt(cf.Position.add(dir.mul(dist)), cf.Position).mul(CFrame.Angles(0, 0, math.rad(-9)));
    lightFromCamera(vp, cam);
  });
  if (parent) f.Parent = parent;
  return f;
}

/** An icon of a weapon's real model, side-on with the barrel to the right. Falls back to a crate. */
export function weaponIcon(id: WeaponId, size: number, parent?: Instance, ring?: Color3): Frame {
  const [f, vp] = badge(parent, size, ring, tones(WEAPON_BACKDROP[id] ?? Color3.fromRGB(255, 214, 110)));
  whenWeapons(f, () => {
    vp.ClearAllChildren();
    const m = weaponModel(id);
    // The barrel points along +Z: look from the side, a little from the front, so it points right.
    if (m) {
      frameModel(vp, m, math.rad(-90 + 28), 1.05);
      redrawWhenLoaded(m);
    }
    else frameModel(vp, glyphModel('crate'), math.rad(-25));
  });
  return f;
}

/** An icon of an animal's real body, three-quarter view. Falls back to an egg. */
export function animalIcon(id: AnimalId, size: number, parent?: Instance, ring?: Color3, tint?: Color3): Frame {
  const [f, vp] = badge(parent, size, ring, HERO_BACKDROP[id]);
  const fill = () => {
    vp.ClearAllChildren();
    const bodies = ReplicatedStorage.FindFirstChild('AnimalBodies');
    const template = bodies?.FindFirstChild(id);
    const src = template?.FindFirstChild('AnimalPart');
    if (!template || !template.IsA('Model') || !src || !src.IsA('BasePart')) {
      frameModel(vp, glyphModel('egg'), 0);
      return;
    }
    const body = template.Clone();
    for (const d of body.GetDescendants()) {
      if (d.IsA('BasePart')) d.Anchored = true;
      else if (d.IsA('Script') || d.IsA('LocalScript')) d.Destroy();
    }
    if (tint)
      for (const d of body.GetDescendants())
        if (d.IsA('BasePart') && d.Name === 'Pennant') d.Color = tint;
    // Bones only bend inside a WorldModel: pose the hero at rest (arms down, not the T of the model
    // file) by letting the game's own rig settle for a moment.
    const world = make('WorldModel', {}, vp);
    const mesh = body.FindFirstChild('AnimalPart') as BasePart;
    body.PrimaryPart = mesh;
    const h = mesh.Size.Y;
    const base = new CFrame(0, h / 2, 0);
    body.PivotTo(base);
    body.Parent = world;
    const rig = new AnimalRig(id, mesh, new CFrame(), 0);
    for (let k = 0; k < 12; k++) {
      rig.step({ dt: 0.05, velocity: Vector3.zero, move: Move.Walk, grounded: true, aimYaw: 0, aimPitch: 0, rootYaw: 0, dead: false });
      mesh.CFrame = base.mul(CFrame.Angles(0, math.pi + math.rad(12), 0)).mul(rig.body);
    }
    redrawWhenLoaded(body);
    // A close-up of the face (icon overhaul): the top of the head at the top of the badge, the
    // chin near the bottom, the camera level with the eyes.
    const top = base.Position.Y + h / 2;
    const head = mesh.FindFirstChild('Head', true);
    const neck = head && head.IsA('Bone') ? head.TransformedWorldCFrame.Position : mesh.Position.add(new Vector3(0, h * 0.15, 0));
    const chin = neck.Y - (top - neck.Y) * 0.7;
    const mid = new Vector3(neck.X, (top + chin) / 2, neck.Z);
    const cam = make('Camera', { FieldOfView: 30 }, vp);
    vp.CurrentCamera = cam;
    const half = ((top - chin) / 2) * 1.06;
    const dist = half / math.tan(math.rad(15));
    cam.CFrame = CFrame.lookAt(mid.add(new Vector3(0, half * 0.08, dist)), mid);
    lightFromCamera(vp, cam);
  };
  fill();
  if (!ReplicatedStorage.FindFirstChild('AnimalBodies'))
    task.spawn(() => {
      ReplicatedStorage.WaitForChild('AnimalBodies', 30);
      if (f.Parent) fill();
    });
  return f;
}
