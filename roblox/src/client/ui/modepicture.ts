import { ReplicatedStorage } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import type { PlaylistId } from 'shared/playlists';
import { AnimalRig, Move } from 'shared/rig';
import type { WeaponId } from 'shared/weapons';
import { HeldProp } from '../held';
import { make } from './style';

/**
 * The picture on each mode's card in the lobby (AAA audit 7.4): the game's own heroes and
 * weapons, posed on a bit of farm and looked at through a small 3D window. They are set up once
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
  prop?: 'egg' | 'twister' | 'pen' | 'bales';
  from: Vector3;
  at: Vector3;
}

const rgb = Color3.fromRGB;
const SCENES: Record<PlaylistId, Scene> = {
  teams: {
    sky: [rgb(255, 206, 130), rgb(226, 120, 78)], ground: rgb(120, 140, 66), prop: 'pen',
    cast: [
      { hero: 'Pig', gun: 'PumpkinLobber', x: -3.4, z: 0, face: 0.85 }, { hero: 'Violet', gun: 'PeaRailgun', x: -5.4, z: -2.6, face: 0.7 },
      { hero: 'Cow', gun: 'CornPopper', x: 3.8, z: -0.4, face: -0.85 }, { hero: 'Flint', gun: 'ChiliSizzler', x: 5.8, z: -2.8, face: -0.7 },
    ],
    from: new Vector3(0, 4.4, 14), at: new Vector3(0, 2.8, 0),
  },
  solo: {
    sky: [rgb(255, 222, 150), rgb(236, 150, 70)], ground: rgb(176, 140, 84), prop: 'bales',
    cast: [
      { hero: 'Chicken', gun: 'EggLauncher', x: -0.4, y: 3.2, z: 2.4, face: 0.35, move: Move.Jet },
      { hero: 'Flint', gun: 'CornPopper', x: 4.8, z: -3, face: -0.7 }, { hero: 'Cow', gun: 'PumpkinLobber', x: -5.2, z: -3.4, face: 0.6 },
    ],
    from: new Vector3(0, 3, 14.5), at: new Vector3(0, 3.6, 0),
  },
  war: {
    sky: [rgb(150, 138, 176), rgb(232, 140, 92)], ground: rgb(104, 116, 64), prop: 'twister',
    cast: [
      { hero: 'Cow', gun: 'CornPopper', x: -4.4, z: 1.6, face: 0.5 }, { hero: 'Pig', gun: 'EggLauncher', x: -1.2, z: 0.4, face: 0.3 },
      { hero: 'Violet', gun: 'PeaRailgun', x: 1.9, z: -0.6, face: 0.15 }, { hero: 'Chicken', gun: 'CornPopper', x: 4.6, z: -1.6, face: 0 },
    ],
    from: new Vector3(-1.5, 3.6, 15), at: new Vector3(0.6, 3.8, 0),
  },
  heist: {
    sky: [rgb(255, 214, 120), rgb(206, 96, 60)], ground: rgb(134, 96, 62), prop: 'egg',
    cast: [
      { hero: 'Violet', gun: 'CornPopper', x: -4.2, z: 0.6, face: 0.75, move: Move.Slide }, { hero: 'Pig', gun: 'PumpkinLobber', x: 4.6, z: -1.4, face: -0.6 },
    ],
    from: new Vector3(0, 3.8, 13), at: new Vector3(0, 2.6, 0),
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
    cast: [{ hero: 'Flint', gun: 'ChiliSizzler', x: -2.4, z: 0, face: 0.6 }, { hero: 'Pig', gun: 'EggLauncher', x: 2.8, z: 0, face: -0.6 }],
    from: new Vector3(0, 3.8, 13), at: new Vector3(0, 2.8, 0),
  },
};

function block(world: Instance, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material, shape: Enum.PartType = Enum.PartType.Block): Part {
  return make('Part', { Anchored: true, Size: size, CFrame: cf, Color: color, Material: material, Shape: shape }, world);
}

function dress(world: Instance, kind: Scene['prop']): void {
  const red = rgb(176, 62, 48);
  const white = rgb(240, 230, 210);
  const straw = rgb(226, 190, 96);
  const bale = (x: number, z: number, y = 1.1) => block(world, new Vector3(4, 2.2, 2.6), new CFrame(x, y, z).mul(CFrame.Angles(0, x * 0.1, 0)), straw, Enum.Material.Fabric);
  if (kind === 'pen') {
    // Two barns facing each other across a fence.
    for (const s of [-1, 1]) {
      block(world, new Vector3(9, 8, 7), new CFrame(s * 10, 4, -13), s < 0 ? red : rgb(62, 108, 176), Enum.Material.WoodPlanks);
      for (const t of [-1, 1]) block(world, new Vector3(5.8, 0.6, 7.6), new CFrame(s * 10 + t * 2.4, 9.3, -13).mul(CFrame.Angles(0, 0, -t * 0.62)), rgb(82, 62, 54), Enum.Material.Wood);
      block(world, new Vector3(3, 4.6, 0.3), new CFrame(s * 10, 2.3, -9.4), white, Enum.Material.WoodPlanks);
    }
    for (let x = -6; x <= 6; x += 3) block(world, new Vector3(0.4, 2.6, 0.4), new CFrame(x, 1.3, -8), white, Enum.Material.Wood);
    for (const y of [1, 2]) block(world, new Vector3(13, 0.4, 0.2), new CFrame(0, y, -8), white, Enum.Material.Wood);
  } else if (kind === 'bales') {
    bale(-9, -7);
    bale(8.6, -8);
    bale(8.2, -8, 3.3);
    bale(-2.6, -10);
    bale(1.8, -10);
    bale(-0.4, -10, 3.3);
  } else if (kind === 'twister') {
    for (let i = 0; i < 11; i++) {
      const w = 1.6 + i * 1.15;
      const d = block(world, new Vector3(1.5, w, w), new CFrame(7 + math.sin(i * 0.8) * 0.9, 0.8 + i * 1.35, -16).mul(CFrame.Angles(0, 0, math.pi / 2 + math.sin(i) * 0.14)), rgb(92, 84, 104).Lerp(rgb(170, 156, 166), i / 11), Enum.Material.SmoothPlastic, Enum.PartType.Cylinder);
      d.Transparency = 0.12;
    }
    bale(-9, -8);
  } else {
    // The golden egg on its stand, with light round it.
    block(world, new Vector3(0.8, 4.6, 4.6), new CFrame(0.2, 0.4, -2.4).mul(CFrame.Angles(0, 0, math.pi / 2)), rgb(120, 84, 56), Enum.Material.Wood, Enum.PartType.Cylinder);
    const egg = block(world, new Vector3(3, 3, 3), new CFrame(0.2, 2.8, -2.4), rgb(255, 200, 50), Enum.Material.SmoothPlastic);
    make('SpecialMesh', { MeshType: Enum.MeshType.Sphere, Scale: new Vector3(1, 1.3, 1) }, egg);
    const shine = block(world, new Vector3(0.8, 1.3, 0.3), new CFrame(-0.5, 3.6, -1.1), rgb(255, 246, 206), Enum.Material.Neon);
    make('SpecialMesh', { MeshType: Enum.MeshType.Sphere }, shine);
    bale(-9, -8);
    bale(9, -8);
    block(world, new Vector3(34, 14, 1), new CFrame(0, 7, -13), red, Enum.Material.WoodPlanks);
    for (const s of [-1, 1]) for (const t of [-1, 1]) block(world, new Vector3(0.7, 13, 0.3), new CFrame(s * 6, 6, -12.3).mul(CFrame.Angles(0, 0, t * 0.7)), white, Enum.Material.WoodPlanks);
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
  block(world, new Vector3(80, 1, 60), new CFrame(0, -0.5, -10), scene.ground, Enum.Material.Grass);
  dress(world, scene.prop);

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
