import { ReplicatedStorage } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import type { ModeId } from 'shared/modes';
import { WEAPON_ART, WEAPON_SKINS, WEAPON_TINT, type WeaponId } from 'shared/weapons';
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

/** A round badge holding a ViewportFrame, ready for a model. */
function badge(parent: Instance | undefined, size: number, ring: Color3 | undefined): [Frame, ViewportFrame] {
  const f = make('Frame', { Size: UDim2.fromOffset(size, size), BackgroundColor3: C.cream, BorderSizePixel: 0, Name: 'Icon' });
  corner(f, size);
  if (ring) stroke(f, ring, math.max(1.5, size / 22));
  const vp = make('ViewportFrame', {
    Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1, Ambient: Color3.fromRGB(170, 160, 150),
    LightColor: Color3.fromRGB(255, 245, 230), LightDirection: new Vector3(-0.5, -1, -0.6), ZIndex: f.ZIndex,
  }, f);
  if (parent) f.Parent = parent;
  return [f, vp];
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

/** An icon of a weapon's real model, side-on with the barrel to the right. Falls back to a crate. */
export function weaponIcon(id: WeaponId, size: number, parent?: Instance, ring?: Color3): Frame {
  const [f, vp] = badge(parent, size, ring);
  const folder = ReplicatedStorage.FindFirstChild('Weapons');
  const fill = () => {
    vp.ClearAllChildren();
    const template = folder?.FindFirstChild(WEAPON_ART[id]);
    if (!template || !template.IsA('BasePart') || folder?.GetAttribute('Ready') !== true) {
      frameModel(vp, glyphModel('crate'), math.rad(-25));
      return;
    }
    const m = new Instance('Model');
    const p = template.Clone();
    p.Anchored = true;
    p.CFrame = new CFrame();
    p.Parent = m;
    const [tr, tg, tb] = WEAPON_TINT[id] ?? [255, 255, 255];
    const [r, g, b] = WEAPON_SKINS.ws_classic.tint;
    for (const d of p.GetDescendants())
      if (d.IsA('SurfaceAppearance')) d.Color = Color3.fromRGB((r * tr) / 255, (g * tg) / 255, (b * tb) / 255);
    // The barrel points along +Z: look from the side so it points right.
    frameModel(vp, m, math.rad(-90 + 15), 0.95);
  };
  fill();
  if (folder && folder.GetAttribute('Ready') !== true) {
    const c = folder.GetAttributeChangedSignal('Ready').Connect(() => {
      c.Disconnect();
      if (f.Parent) fill();
    });
  }
  return f;
}

/** An icon of an animal's real body, three-quarter view. Falls back to an egg. */
export function animalIcon(id: AnimalId, size: number, parent?: Instance, ring?: Color3, tint?: Color3): Frame {
  const [f, vp] = badge(parent, size, ring);
  const fill = () => {
    vp.ClearAllChildren();
    const bodies = ReplicatedStorage.FindFirstChild('AnimalBodies');
    const template = bodies?.FindFirstChild(id);
    if (!template || !template.IsA('Model')) {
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
    body.PivotTo(new CFrame());
    // Head and shoulders: frame the top of the body a little closer.
    frameModel(vp, body, math.rad(205), 1.05);
  };
  fill();
  if (!ReplicatedStorage.FindFirstChild('AnimalBodies'))
    task.spawn(() => {
      ReplicatedStorage.WaitForChild('AnimalBodies', 30);
      if (f.Parent) fill();
    });
  return f;
}
