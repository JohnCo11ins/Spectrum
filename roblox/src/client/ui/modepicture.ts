import { ReplicatedStorage } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import type { PlaylistId } from 'shared/playlists';
import { AnimalRig, Move } from 'shared/rig';
import type { WeaponId } from 'shared/weapons';
import { HeldProp } from '../held';
import { art, type Tints, goldenEgg } from '../showfarm';
import { make } from './style';

/**
 * The picture on each mode's card in the lobby (AAA audit 7.4): the game's own heroes and
 * weapons, posed on a bit of the real farm and looked at through a small 3D window. They are set up once
 * and then hold still, so four of them cost next to nothing.
 */
interface Player3D {
  hero: AnimalId;
  gun?: WeaponId;
  x: number;
  y?: number;
  z: number;
  /** Radians: 0 faces the camera, more turns to the viewer's right. */
  face: number;
  move?: Move;
  lean?: number;
}
interface Scene {
  sky: [Color3, Color3];
  ground: Color3;
  cast: Player3D[];
  prop?: 'egg' | 'twister' | 'pen' | 'bales' | 'city';
  from: Vector3;
  at: Vector3;
}

const rgb = Color3.fromRGB;
const SCENES: Record<PlaylistId, Scene> = {
  teams: {
    sky: [rgb(255, 206, 130), rgb(226, 120, 78)], ground: rgb(120, 140, 66), prop: 'pen',
    // Everyone holds what they carry in a match (shared/kits.ts).
    cast: [
      { hero: 'Pig', gun: 'CornPopper', x: -3.4, z: 0, face: 0.85 }, { hero: 'Violet', gun: 'Haybaler', x: -5.4, z: -2.6, face: 0.7 },
      { hero: 'Cow', gun: 'Thresher', x: 3.8, z: -0.4, face: -0.85 }, { hero: 'Flint', gun: 'PeaRailgun', x: 5.8, z: -2.8, face: -0.7 },
    ],
    from: new Vector3(0, 4.4, 14), at: new Vector3(0, 2.8, 0),
  },
  solo: {
    sky: [rgb(255, 222, 150), rgb(236, 150, 70)], ground: rgb(176, 140, 84), prop: 'bales',
    cast: [
      { hero: 'Chicken', gun: 'EggLauncher', x: -0.4, y: 3.2, z: 2.4, face: 0.35, move: Move.Jet },
      { hero: 'Flint', gun: 'PeaRailgun', x: 4.8, z: -3, face: -0.7 }, { hero: 'Celeste', gun: 'StarCrossbow', x: -5.2, z: -3.4, face: 0.6 },
    ],
    from: new Vector3(0, 3, 14.5), at: new Vector3(0, 3.6, 0),
  },
  war: {
    sky: [rgb(150, 138, 176), rgb(232, 140, 92)], ground: rgb(104, 116, 64), prop: 'twister',
    cast: [
      { hero: 'Cow', gun: 'Thresher', x: -4.4, z: 1.6, face: 0.5 }, { hero: 'Pig', gun: 'CornPopper', x: -1.2, z: 0.4, face: 0.3 },
      { hero: 'Violet', gun: 'Haybaler', x: 1.9, z: -0.6, face: 0.15 }, { hero: 'Chicken', gun: 'EggLauncher', x: 4.6, z: -1.6, face: 0 },
    ],
    from: new Vector3(-1.5, 3.6, 15), at: new Vector3(0.6, 3.8, 0),
  },
  heist: {
    sky: [rgb(255, 214, 120), rgb(206, 96, 60)], ground: rgb(134, 96, 62), prop: 'egg',
    cast: [
      { hero: 'Violet', gun: 'Haybaler', x: -4.2, z: 0.6, face: 0.75, move: Move.Slide }, { hero: 'Pig', gun: 'PumpkinLobber', x: 4.6, z: -1.4, face: -0.6 },
    ],
    from: new Vector3(0, 3.8, 13), at: new Vector3(0, 2.6, 0),
  },
  zombie: {
    // Night on Chopper Hill: back to back behind the fence.
    sky: [rgb(40, 52, 92), rgb(120, 70, 96)], ground: rgb(52, 66, 44), prop: 'pen',
    cast: [
      { hero: 'Cow', gun: 'Thresher', x: -3, z: -1.6, face: 1.1 }, { hero: 'Flint', gun: 'PeaRailgun', x: 0, z: -0.6, face: 0 },
      { hero: 'Celeste', gun: 'StarCrossbow', x: 3.2, z: -1, face: -1.1 },
    ],
    from: new Vector3(0, 4, 16), at: new Vector3(0, 2.8, 0),
  },
  city: {
    // Fountain Plaza, with the stink egg on its way to Site A.
    sky: [rgb(96, 190, 232), rgb(214, 236, 240)], ground: rgb(150, 150, 152), prop: 'city',
    cast: [
      { hero: 'Violet', gun: 'Haybaler', x: -3.6, z: 0.8, face: 0.45 }, { hero: 'Chicken', gun: 'EggLauncher', x: 0.2, z: -1.2, face: 0.1 },
      { hero: 'Flint', gun: 'PeaRailgun', x: 4, z: 0.2, face: -0.5 },
    ],
    from: new Vector3(0, 3, 12), at: new Vector3(0, 3.5, 0),
  },
  everything: {
    sky: [rgb(255, 214, 140), rgb(230, 130, 74)], ground: rgb(120, 140, 66), prop: 'bales',
    cast: [{ hero: 'Pig', x: -3, z: 0, face: 0.4 }, { hero: 'Chicken', x: 0, z: 1.5, face: 0 }, { hero: 'Cow', x: 3.6, z: 0, face: -0.4 }],
    from: new Vector3(0, 3.8, 14), at: new Vector3(0, 2.8, 0),
  },
  storm: {
    sky: [rgb(130, 120, 160), rgb(220, 130, 96)], ground: rgb(104, 116, 64), prop: 'twister',
    cast: [{ hero: 'Chicken', gun: 'EggLauncher', x: -2, y: 2, z: 1, face: 0.3, move: Move.Jet }],
    from: new Vector3(0, 3.8, 14), at: new Vector3(0, 3.4, 0),
  },
  quick: {
    sky: [rgb(255, 224, 150), rgb(226, 140, 80)], ground: rgb(120, 140, 66), prop: 'pen',
    cast: [{ hero: 'Flint', gun: 'PeaRailgun', x: -2.4, z: 0, face: 0.6 }, { hero: 'Pig', gun: 'CornPopper', x: 2.8, z: 0, face: -0.6 }],
    from: new Vector3(0, 3.8, 13), at: new Vector3(0, 2.8, 0),
  },
};

function block(world: Instance, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material, shape: Enum.PartType = Enum.PartType.Block): Part {
  return make('Part', { Anchored: true, Size: size, CFrame: cf, Color: color, Material: material, Shape: shape }, world);
}

const HOME = new CFrame();
const at = (x: number, y: number, z: number, turn = 0) => new CFrame(x, y, z).mul(CFrame.Angles(0, turn, 0));

/** The farm's own models behind the heroes (John, Dec 18: no placeholder shapes). */
function dress(world: Instance, kind: Scene['prop'], leaf: Color3): void {
  const put = (name: string, cf: CFrame, scale = 1, tints?: Tints) => art(world, name, cf, tints, scale, 1, ['snow'], HOME);
  if (kind === 'city') {
    // The real thing, sent by the server (server/world/city.ts), and the egg at their feet.
    const card = ReplicatedStorage.WaitForChild('CityCard', 60)?.Clone();
    if (card) card.Parent = world;
    const egg = block(world, new Vector3(2, 2.6, 2), at(-0.9, 1.3, 3.4), rgb(122, 168, 62), Enum.Material.SmoothPlastic);
    make('SpecialMesh', { MeshType: Enum.MeshType.Sphere }, egg);
    return;
  }
  const tree = { leaves: leaf, leafcard: leaf.Lerp(rgb(60, 60, 30), 0.25) };
  const cloth = (c: Color3) => ({ teamcloth: c });
  const red = rgb(200, 60, 48);
  const blue = rgb(62, 118, 206);
  put('farhill', at(-60, -24, -190), 0.5, { hill: leaf.Lerp(rgb(120, 140, 80), 0.6), farleaves: leaf });
  put('farhill', at(120, -24, -200, 2), 0.5, { hill: leaf.Lerp(rgb(120, 140, 80), 0.6), farleaves: leaf });
  if (kind === 'pen') {
    // Your barn and theirs, and the fence between them.
    for (const s of [-1, 1]) {
      put('homebarn', at(s * 24, 0, -52, math.pi - s * 0.35), 0.42);
      put('barnbanner', at(s * 12.5, 8.5, -12, -s * 0.3), 0.7, cloth(s < 0 ? blue : red));
      put('basepole', at(s * 12.5, -2, -12.4), 0.5, cloth(s < 0 ? blue : red));
    }
    put('fencerail', at(0, 0, -13), 0.8);
  } else if (kind === 'bales') {
    put('balesquare', at(-9, 0, -12, 0.3), 0.8);
    put('baleround', at(10, 0, -13, 1), 0.75);
    put('oaktree', at(-19, 0, -34), 0.9, tree);
    put('silo', at(19, 0, -44), 0.5);
  } else if (kind === 'twister') {
    for (let i = 0; i < 18; i++) {
      const w = 1.4 + i * i * 0.045 + i * 0.35;
      const d = block(world, new Vector3(1.3, w, w), new CFrame(8 + math.sin(i * 0.5) * 0.7, 0.6 + i * 0.95, -20).mul(CFrame.Angles(0, 0, math.pi / 2 + math.sin(i) * 0.1)), rgb(84, 76, 96).Lerp(rgb(160, 148, 160), i / 18), Enum.Material.Sand, Enum.PartType.Cylinder);
      d.Transparency = 0.25;
    }
    put('barn0', at(-18, 0, -40, math.pi + 0.5), 0.6);
    put('balesquare', at(-11, 0, -13, 0.4), 0.7);
    put('fencerail', at(6, 0, -12), 0.7);
  } else {
    // The golden egg on its stage, in the barn.
    put('eggstage', at(0.2, 0, -5, math.pi), 0.42, cloth(rgb(200, 150, 50)));
    goldenEgg(world, at(0.2, 3.1, -5), 1.1, HOME);
    put('homebarn', at(0, 0, -44, math.pi), 0.62);
    put('balesquare', at(-11, 0, -14, 0.4), 0.7);
    put('baleround', at(11, 0, -14, 1), 0.65);
  }
}

/** The ground and the light of each season, over a scene's own (the card for the next farm, AAA audit 8.1). */
const SEASONS: Record<string, { ground: Color3; sky: Color3; share: number }> = {
  winter: { ground: rgb(232, 238, 246), sky: rgb(176, 204, 236), share: 0.75 },
  spring: { ground: rgb(128, 176, 88), sky: rgb(176, 220, 250), share: 0.45 },
  summer: { ground: rgb(118, 158, 70), sky: rgb(140, 200, 246), share: 0.4 },
  autumn: { ground: rgb(150, 122, 62), sky: rgb(250, 176, 96), share: 0.35 },
};

export function modePicture(id: PlaylistId, parent: Instance, props: Partial<WritableInstanceProperties<Frame>>, season?: string): Frame {
  const base = SCENES[id];
  const s = season !== undefined ? SEASONS[season] : undefined;
  const scene: Scene = s ? { ...base, ground: base.ground.Lerp(s.ground, s.share), sky: [base.sky[0].Lerp(s.sky, s.share), base.sky[1].Lerp(s.sky, s.share * 0.5)] } : base;
  const f = make('Frame', { Name: 'Picture', BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, ...props }, parent);
  make('UIGradient', { Color: new ColorSequence(scene.sky[0], scene.sky[1]), Rotation: 90 }, f);
  const vp = make('ViewportFrame', {
    BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: f.ZIndex, Ambient: rgb(168, 150, 140), LightColor: rgb(255, 232, 196), LightDirection: new Vector3(-0.5, -0.8, -0.6),
  }, f);
  make('UICorner', { CornerRadius: new UDim(0, 9) }, vp);
  const cam = make('Camera', { FieldOfView: 38, CFrame: CFrame.lookAt(scene.from, scene.at) }, vp);
  vp.CurrentCamera = cam;
  const world = make('WorldModel', {}, vp);
  if (scene.prop !== 'city') block(world, new Vector3(300, 1, 220), new CFrame(0, -0.5, -90), scene.ground, Enum.Material.Grass);
  task.spawn(() => {
    // The farm's models come with the game, not before it.
    ReplicatedStorage.WaitForChild('Props', 30);
    if (f.Parent) dress(world, scene.prop, season === 'winter' ? rgb(90, 110, 90) : season === 'autumn' ? rgb(206, 120, 44) : rgb(96, 142, 58));
  });
  task.spawn(() => {
    const bodies = ReplicatedStorage.WaitForChild('AnimalBodies', 60);
    if (!bodies) return;
    for (const c of scene.cast) {
      const template = bodies.WaitForChild(c.hero, 20);
      template?.WaitForChild('AnimalPart', 20);
      if (!f.Parent) return;
      if (!template || !template.IsA('Model')) continue;
      const body = template.Clone();
      const mesh = body.FindFirstChild('AnimalPart');
      if (!mesh || !mesh.IsA('BasePart')) continue;
      for (const d of body.GetDescendants()) if (d.IsA('BasePart')) d.Anchored = true;
      body.PrimaryPart = mesh;
      body.Parent = world;
      const rig = new AnimalRig(c.hero, mesh, new CFrame(), 0);
      const held = new HeldProp(body, rig);
      const base = new CFrame(c.x, (c.y ?? 0) + mesh.Size.Y / 2, c.z);
      const move = c.move ?? Move.Walk;
      // Long enough for the pose to settle and the weapon's model to arrive, then it holds still.
      for (let i = 0; i < 24 && f.Parent; i++) {
        rig.step({
          dt: 0.06, velocity: move === Move.Slide ? new Vector3(0, 0, -30) : Vector3.zero, move, grounded: move !== Move.Jet,
          aimYaw: 0, aimPitch: 0, rootYaw: 0, dead: false,
        });
        mesh.CFrame = base.mul(CFrame.Angles(0, math.pi + c.face, 0)).mul(rig.body);
        if (c.gun) held.set(c.gun);
        held.step(mesh.CFrame);
        task.wait(0.05);
      }
    }
  });
  return f;
}
