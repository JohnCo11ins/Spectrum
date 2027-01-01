import { AssetService, CollectionService, Players, ReplicatedStorage, Workspace } from '@rbxts/services';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { TEAM_COLORS } from 'shared/net';
import { CROUCH_DROP } from 'shared/moves';
import { asFighter, asPlayer, type AIPlayer, type Fighter } from 'shared/roster';

/**
 * Spawning and dressing characters as their animal. The standard R15 rig stays underneath for
 * collisions and the Humanoid (health, walking, jumping); it is hidden, and the rigged animal
 * mesh (the Meshy Chicken, Pig and Cow, from ReplicatedStorage.Animals) is welded on top. If a
 * mesh can't load, a body made of parts stands in.
 */
export function animalOf(player: Fighter): AnimalId {
  const a = player.GetAttribute('Animal');
  for (const id of ANIMAL_IDS) if (id === a) return id;
  return 'Chicken';
}

type Kind = 'Block' | 'Ball' | 'Cylinder' | 'Wedge';

function piece(
  parent: Model,
  anchor: BasePart,
  size: Vector3,
  offset: CFrame,
  color: Color3,
  kind: Kind = 'Block',
  material: Enum.Material = Enum.Material.SmoothPlastic,
): BasePart {
  let p: BasePart;
  if (kind === 'Wedge') p = new Instance('WedgePart');
  else {
    const b = new Instance('Part');
    b.Shape =
      kind === 'Ball'
        ? Enum.PartType.Ball
        : kind === 'Cylinder'
          ? Enum.PartType.Cylinder
          : Enum.PartType.Block;
    p = b;
  }
  p.Name = 'AnimalPart';
  p.Size = size;
  p.Color = color;
  p.Material = material;
  p.CanCollide = false;
  p.Massless = true;
  p.CanTouch = false;
  p.TopSurface = Enum.SurfaceType.Smooth;
  p.BottomSurface = Enum.SurfaceType.Smooth;
  p.CFrame = anchor.CFrame.mul(offset);
  const weld = new Instance('WeldConstraint');
  weld.Part0 = anchor;
  weld.Part1 = p;
  weld.Parent = p;
  p.Parent = parent;
  return p;
}

const WHITE = Color3.fromRGB(245, 242, 235);
const BLACK = Color3.fromRGB(30, 28, 28);
const PINK = Color3.fromRGB(242, 160, 170);
const DEEP_PINK = Color3.fromRGB(220, 120, 135);
const RED = Color3.fromRGB(215, 40, 40);
const YELLOW = Color3.fromRGB(250, 190, 40);
const HORN = Color3.fromRGB(230, 220, 190);

function eyes(
  model: Model,
  head: BasePart,
  z: number,
  y: number,
  spread: number,
  size: number,
): void {
  for (const x of [-spread, spread]) {
    piece(model, head, new Vector3(size, size, size), new CFrame(x, y, z), WHITE, 'Ball');
    piece(
      model,
      head,
      new Vector3(size * 0.55, size * 0.55, size * 0.55),
      new CFrame(x, y, z - size * 0.3),
      BLACK,
      'Ball',
    );
  }
}

function chicken(m: Model, torso: BasePart, head: BasePart, team: Color3): void {
  piece(
    m,
    torso,
    new Vector3(3.4, 3.2, 3.8),
    new CFrame(0, -0.4, 0.2),
    WHITE,
    'Ball',
    Enum.Material.Fabric,
  );
  piece(
    m,
    torso,
    new Vector3(1.8, 1.6, 1.2),
    new CFrame(0, 0.2, 2),
    WHITE,
    'Wedge',
    Enum.Material.Fabric,
  ); // tail
  for (const x of [-1.8, 1.8])
    piece(
      m,
      torso,
      new Vector3(0.5, 1.8, 2.4),
      new CFrame(x, -0.3, 0.2).mul(CFrame.Angles(0.2, 0, 0)),
      WHITE,
      'Block',
      Enum.Material.Fabric,
    );
  piece(
    m,
    head,
    new Vector3(2.2, 2.2, 2.2),
    new CFrame(0, 0, 0),
    WHITE,
    'Ball',
    Enum.Material.Fabric,
  );
  piece(m, head, new Vector3(0.5, 1, 1.4), new CFrame(0, 1.3, 0), RED, 'Block');
  piece(m, head, new Vector3(0.9, 0.6, 1), new CFrame(0, -0.1, -1.3), YELLOW, 'Wedge');
  piece(m, head, new Vector3(0.4, 0.7, 0.4), new CFrame(0, -0.7, -1), RED, 'Ball'); // wattle
  eyes(m, head, -0.85, 0.25, 0.55, 0.45);
  piece(m, torso, new Vector3(2.6, 0.5, 2.6), new CFrame(0, 1, 0), team, 'Cylinder'); // team bandana
}

function pig(m: Model, torso: BasePart, head: BasePart, team: Color3): void {
  piece(
    m,
    torso,
    new Vector3(4.2, 3.6, 3.6),
    new CFrame(0, -0.5, 0.4).mul(CFrame.Angles(0, math.pi / 2, 0)),
    PINK,
    'Cylinder',
    Enum.Material.Fabric,
  );
  piece(
    m,
    head,
    new Vector3(2.8, 2.6, 2.6),
    new CFrame(0, -0.1, 0),
    PINK,
    'Ball',
    Enum.Material.Fabric,
  );
  piece(
    m,
    head,
    new Vector3(0.6, 1.2, 1.2),
    new CFrame(0, -0.3, -1.35).mul(CFrame.Angles(0, math.pi / 2, 0)),
    DEEP_PINK,
    'Cylinder',
  );
  for (const x of [-0.25, 0.25])
    piece(m, head, new Vector3(0.2, 0.3, 0.1), new CFrame(x, -0.3, -1.66), BLACK);
  for (const x of [-0.9, 0.9])
    piece(
      m,
      head,
      new Vector3(0.9, 0.9, 0.3),
      new CFrame(x, 1.2, -0.2).mul(CFrame.Angles(-0.4, 0, x * 0.5)),
      DEEP_PINK,
      'Wedge',
    );
  eyes(m, head, -1.05, 0.35, 0.6, 0.4);
  piece(m, torso, new Vector3(0.4, 0.4, 0.4), new CFrame(0, 0, 2.3), DEEP_PINK, 'Ball'); // curly tail
  piece(m, torso, new Vector3(3, 0.5, 3), new CFrame(0, 1.1, 0), team, 'Cylinder');
}

function cow(m: Model, torso: BasePart, head: BasePart, team: Color3): void {
  piece(
    m,
    torso,
    new Vector3(4.6, 3.8, 4.8),
    new CFrame(0, -0.4, 0.5),
    WHITE,
    'Block',
    Enum.Material.Fabric,
  );
  piece(
    m,
    torso,
    new Vector3(1.6, 1.4, 0.2),
    new CFrame(-1.2, 0.2, -1.9),
    BLACK,
    'Block',
    Enum.Material.Fabric,
  );
  piece(
    m,
    torso,
    new Vector3(0.2, 1.8, 2),
    new CFrame(2.31, -0.6, 0.8),
    BLACK,
    'Block',
    Enum.Material.Fabric,
  );
  piece(
    m,
    torso,
    new Vector3(0.2, 1.2, 1.4),
    new CFrame(-2.31, 0.3, 1.4),
    BLACK,
    'Block',
    Enum.Material.Fabric,
  );
  piece(
    m,
    head,
    new Vector3(2.6, 2.4, 2.6),
    new CFrame(0, 0, 0),
    WHITE,
    'Block',
    Enum.Material.Fabric,
  );
  piece(m, head, new Vector3(2.4, 1.2, 1), new CFrame(0, -0.6, -1.6), PINK, 'Block');
  for (const x of [-0.5, 0.5])
    piece(m, head, new Vector3(0.3, 0.3, 0.1), new CFrame(x, -0.5, -2.12), BLACK);
  for (const x of [-1, 1]) {
    piece(
      m,
      head,
      new Vector3(0.4, 1.2, 0.4),
      new CFrame(x * 1.1, 1.5, 0).mul(CFrame.Angles(0, 0, -x * 0.5)),
      HORN,
    );
    piece(
      m,
      head,
      new Vector3(1, 0.5, 0.2),
      new CFrame(x * 1.6, 0.5, 0.2),
      WHITE,
      'Block',
      Enum.Material.Fabric,
    );
  }
  eyes(m, head, -1.3, 0.4, 0.65, 0.45);
  const bell = piece(
    m,
    torso,
    new Vector3(0.8, 0.9, 0.8),
    new CFrame(0, 1, -1.9),
    YELLOW,
    'Ball',
    Enum.Material.Metal,
  );
  bell.Reflectance = 0.2;
  piece(m, torso, new Vector3(3.2, 0.5, 3.2), new CFrame(0, 1.3, 0), team, 'Cylinder');
}

/**
 * The uploaded animal meshes. Rojo can't set a MeshPart's mesh while syncing, so the models in
 * ReplicatedStorage.Animals (assets/Animals.rbxm) arrive with an empty MeshPart that still holds
 * the bones and the PBR SurfaceAppearance; the mesh itself is loaded here by asset id.
 */
/** Heroes borrowing another's body while their own is made: the template comes from there too. */
const BODY_FROM: Partial<Record<AnimalId, AnimalId>> = {};

const MESH_IDS: Record<AnimalId, string> = {
  Chicken: 'rbxassetid://82899276445763',
  Pig: 'rbxassetid://94957635329677',
  Cow: 'rbxassetid://85734519152386',
  Violet: 'rbxassetid://76137633866185',
  Flint: 'rbxassetid://80069034824832',
  Celeste: 'rbxassetid://100458808586276',
};

/**
 * Violet's face masks (Face_laugh, Face_surprised, Face_smirk): one mesh, three textures on the
 * SurfaceAppearances in the template. Loaded the same way as the bodies.
 */
const FACE_MESH_ID: Partial<Record<AnimalId, string>> = {
  Violet: 'rbxassetid://114596223041875',
  Celeste: 'rbxassetid://96332431997511',
  // Flint only blinks (art/rival/face.py).
  Flint: 'rbxassetid://89144044243479',
};

/**
 * Each animal's hit box (width, height, depth in studs), fitted to the visible body rather than
 * the hidden human-sized rig, so a hit lands where a player sees the animal.
 */
/** On a hit box: its animal's neck joint, in the box's own space. */
export const NECK_ATTR = 'Neck';
const HITBOX: Record<AnimalId, Vector3> = {
  Chicken: new Vector3(2.8, 4.4, 2.5),
  Pig: new Vector3(4.3, 5, 3.3),
  Cow: new Vector3(5.6, 7, 4.5),
  Violet: new Vector3(2.4, 6, 2),
  Flint: new Vector3(2.5, 6.3, 2.1),
  Celeste: new Vector3(2.4, 6, 2),
};

/** Accent colours for free-for-all, one per player, so everyone is easy to tell apart. */
const FFA_COLORS = [
  Color3.fromRGB(255, 200, 40),
  Color3.fromRGB(170, 90, 230),
  Color3.fromRGB(60, 200, 120),
  Color3.fromRGB(255, 120, 190),
  Color3.fromRGB(40, 200, 220),
  Color3.fromRGB(255, 140, 40),
  Color3.fromRGB(150, 220, 60),
  Color3.fromRGB(240, 240, 240),
];
let ffaNext = 0;
const ffaColor = new Map<number, Color3>();

/** The colour that marks a player: their team's, or their own accent in free-for-all. */
export function markColor(who: Fighter, team: number): Color3 {
  if (team >= 0) return TEAM_COLORS[team];
  let c = ffaColor.get(who.UserId);
  if (!c) {
    c = FFA_COLORS[ffaNext % FFA_COLORS.size()];
    ffaNext++;
    ffaColor.set(who.UserId, c);
    const player = asPlayer(who);
    player?.AncestryChanged.Connect(() => {
      if (!player.Parent) ffaColor.delete(player.UserId);
    });
  }
  return c;
}

/** An AI animal has left: forget its colour. */
export function forgetColor(id: number): void {
  ffaColor.delete(id);
}

/** How tall each animal stands, in studs. */
const HEIGHT: Record<AnimalId, number> = { Chicken: 5, Pig: 5.6, Cow: 7.4, Violet: 6.2, Flint: 6.5, Celeste: 6.2 };

/**
 * Width and depth stretch per animal, so the three read apart as silhouettes (art style guide):
 * a narrow chicken, a round pig and a broad cow.
 */
const SHAPE: Record<AnimalId, Vector3> = {
  Chicken: new Vector3(0.87, 1, 0.9),
  Pig: new Vector3(1.2, 1, 1.12),
  Cow: new Vector3(1.13, 1, 1.08),
  Violet: new Vector3(1, 1, 1),
  Flint: new Vector3(1, 1, 1),
  Celeste: new Vector3(1, 1, 1),
};

/**
 * Stretch a skinned mesh sideways: the part's size scales the skin, and each bone's rest position
 * moves by the same amount so the skin still lines up with its skeleton.
 */
function reshape(mesh: MeshPart, shape: Vector3): void {
  const frame = mesh.CFrame;
  const targets = new Map<Bone, CFrame>();
  for (const d of mesh.GetDescendants()) {
    if (!d.IsA('Bone')) continue;
    const world = d.WorldCFrame;
    const rel = frame.PointToObjectSpace(world.Position).mul(shape);
    targets.set(d, world.Rotation.add(frame.PointToWorldSpace(rel)));
  }
  mesh.Size = mesh.Size.mul(shape);
  // Parents before children (descendant order), so each bone lands at its absolute target.
  for (const d of mesh.GetDescendants()) {
    const t = d.IsA('Bone') ? targets.get(d) : undefined;
    if (t && d.IsA('Bone')) d.WorldCFrame = t;
  }
  mesh.SetAttribute('Shape', shape);
}

const meshCache = new Map<string, MeshPart>();

function loadMesh(animal: AnimalId, id = MESH_IDS[animal]): MeshPart | undefined {
  const cached = meshCache.get(id);
  if (cached) return cached;
  if (id === '') return undefined;
  const [ok, result] = pcall(() =>
    AssetService.CreateMeshPartAsync(Content.fromUri(id), {
      CollisionFidelity: Enum.CollisionFidelity.Box,
      RenderFidelity: Enum.RenderFidelity.Automatic,
    }),
  );
  if (!ok || !typeIs(result, 'Instance') || !result.IsA('MeshPart')) {
    warn(`[characters] couldn't load the ${animal} mesh: ${result}`);
    return undefined;
  }
  meshCache.set(id, result);
  return result;
}

/**
 * Soft parts with their own bones (comb, ears, bell), added in Blender after the template was
 * made. Each is placed from Head: position in template studs, then XYZ Euler angles.
 * The client swings them on springs (shared/jiggle.ts).
 */
const SOFT_BONES: Record<AnimalId, Record<string, number[]>> = {
  Chicken: { Comb: [0.0991, 2.2487, -0.1009, -0.5714, -0.41665, 0.23089] },
  Pig: {
    LeftEar: [-1.4845, 2.0291, -0.3025, 1.39814, -0.17586, 1.15903],
    RightEar: [1.5477, 1.934, -0.4446, 1.42354, 0.10261, -1.15558],
  },
  Cow: {
    Bell: [-0.1652, -0.3848, -1.9695, -3.06325, -0.04529, 0.04897],
    LeftEar: [-1.182, 1.1626, -0.2694, 1.68622, -0.01328, 1.51776],
    RightEar: [1.1807, 1.0458, -0.3929, 1.68242, -0.0869, -1.59469],
  },
  Violet: {},
  Flint: {},
  Celeste: {},
};

function addSoftBones(animal: AnimalId, mesh: MeshPart): void {
  const head = mesh.FindFirstChild('Head', true);
  if (!head || !head.IsA('Bone')) return;
  for (const [name, [x, y, z, rx, ry, rz]] of pairs(SOFT_BONES[animal])) {
    if (mesh.FindFirstChild(name, true)) continue;
    const bone = new Instance('Bone');
    bone.Name = name;
    let at = new CFrame(x, y, z).mul(CFrame.fromEulerAnglesXYZ(rx, ry, rz));
    let up: Instance | undefined = head;
    // The bell hangs on the chest strap: the same place, but it doesn't swing round with the head.
    if (name === 'Bell')
      while (up && up.IsA('Bone') && up.Name !== 'Spine') {
        at = up.CFrame.mul(at);
        up = up.Parent;
      }
    bone.CFrame = at;
    bone.Parent = up ?? head;
  }
}

/** The rigged mesh body at its game size, not yet placed anywhere. */
function buildBody(animal: AnimalId): Model | undefined {
  const template = ReplicatedStorage.FindFirstChild('Animals')?.FindFirstChild(BODY_FROM[animal] ?? animal);
  if (!template || !template.IsA('Model')) return undefined;
  const base = loadMesh(animal);
  if (!base) return undefined;
  const model = template.Clone();
  model.Name = 'Animal';
  const old = model.FindFirstChild('Mesh_0') as MeshPart | undefined;
  if (!old) return undefined;
  const mesh = base.Clone();
  mesh.Name = 'AnimalPart';
  mesh.Size = old.Size;
  mesh.CFrame = old.CFrame;
  for (const c of old.GetChildren()) c.Parent = mesh;
  addSoftBones(animal, mesh);
  old.Destroy();
  addFaces(animal, model, mesh);
  mesh.Anchored = false;
  mesh.CanCollide = false;
  mesh.CanTouch = false;
  mesh.Massless = true;
  mesh.Parent = model;
  model.PrimaryPart = mesh;
  model.ScaleTo(model.GetScale() * (HEIGHT[animal] / mesh.Size.Y));
  reshape(mesh, SHAPE[animal]);
  // Every client animates every animal itself (client/animals.ts and shared/rig.ts), so the
  // bodies carry no Animator and the imported clips aren't used.
  model.FindFirstChildOfClass('AnimationController')?.Destroy();
  model.FindFirstChild('Anims')?.Destroy();
  return model;
}

/**
 * Violet's face masks: each empty Face_ part in the template gets the uploaded face mesh, keeps its
 * SurfaceAppearance, and is welded on unseen. Every client shows one at a time on the Head bone
 * (client/eyes.ts).
 */
function addFaces(animal: AnimalId, model: Model, body: MeshPart): void {
  const id = FACE_MESH_ID[animal];
  const base = id !== undefined ? loadMesh(animal, id) : undefined;
  for (const old of model.GetChildren()) {
    if (!old.IsA('MeshPart') || old.Name.sub(1, 5) !== 'Face_') continue;
    if (!base) {
      old.Destroy();
      continue;
    }
    const face = base.Clone();
    face.Name = old.Name;
    face.Size = old.Size;
    face.CFrame = old.CFrame;
    for (const c of old.GetChildren()) c.Parent = face;
    old.Destroy();
    face.Anchored = false;
    face.CanCollide = false;
    face.CanTouch = false;
    face.CanQuery = false;
    face.CastShadow = false;
    face.Massless = true;
    face.Transparency = 1;
    const weld = new Instance('WeldConstraint');
    weld.Part0 = body;
    weld.Part1 = face;
    weld.Parent = face;
    face.Parent = model;
  }
}

/** The rigged mesh body, standing on the ground under `root`. */
function meshBody(animal: AnimalId, root: BasePart, humanoid: Humanoid): Model | undefined {
  const model = buildBody(animal);
  const mesh = model?.PrimaryPart;
  if (!model || !mesh) return undefined;
  // Feet on the ground: the Humanoid holds the root at HipHeight above it.
  const feet = root.CFrame.mul(new CFrame(0, -(humanoid.HipHeight + root.Size.Y / 2), 0));
  model.PivotTo(feet.mul(new CFrame(0, mesh.Size.Y / 2, 0)));
  const weld = new Instance('WeldConstraint');
  weld.Part0 = root;
  weld.Part1 = mesh;
  weld.Parent = mesh;
  return model;
}

/**
 * Ready-made bodies in ReplicatedStorage.AnimalBodies, for the animal picker's stage
 * (client/pickerStage.ts) and the Studio animation test room (client/showcase.ts).
 */
export function publishBodies(): void {
  const folder = new Instance('Folder');
  folder.Name = 'AnimalBodies';
  for (const animal of ANIMAL_IDS) {
    const body = buildBody(animal);
    if (!body) continue;
    body.Name = animal;
    tintGear(body, TEAM_COLORS[0]);
    body.Parent = folder;
  }
  folder.Parent = ReplicatedStorage;
}

/**
 * Team gear in the player's colour: the skins mark the harness straps and jetpack trim in their
 * alpha channel (AlphaMode TintMask), so tinting the SurfaceAppearance colours only those.
 */
function tintGear(body: Instance, color: Color3): void {
  for (const d of body.GetDescendants())
    if (d.IsA('SurfaceAppearance') && d.Parent?.Name.sub(1, 5) !== 'Face_') d.Color = color;
}

/** A thin outline in the player's colour, hidden by walls, on top of the team gear. */
function teamOutline(body: Model, color: Color3): void {
  const h = new Instance('Highlight');
  h.FillTransparency = 1;
  h.OutlineColor = color;
  h.OutlineTransparency = 0.5;
  h.DepthMode = Enum.HighlightDepthMode.Occluded;
  h.Parent = body;
}

/** Hide the base rig and weld the animal on. */
export function dress(character: Model, animal: AnimalId, team: number, color: Color3): void {
  for (const d of character.GetDescendants()) {
    if (d.IsA('BasePart') && d.Name !== 'HumanoidRootPart') {
      d.Transparency = 1;
      d.CanQuery = false; // shots hit the fitted hit box below instead
      // Never drawn or touched: nothing for physics or shadows to work on (launch phase 6, item 115).
      d.CanTouch = false;
      d.CastShadow = false;
    }
    else if (d.IsA('Decal')) d.Destroy();
    else if (d.IsA('Accessory') || d.IsA('Shirt') || d.IsA('Pants') || d.IsA('ShirtGraphic'))
      d.Destroy();
  }
  const torso = character.FindFirstChild('UpperTorso') as BasePart | undefined;
  const head = character.FindFirstChild('Head') as BasePart | undefined;
  const root = character.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  const humanoid = character.FindFirstChildOfClass('Humanoid');
  if (!torso || !head || !root || !humanoid) return;
  const mesh = meshBody(animal, root, humanoid);
  if (mesh) {
    for (const d of mesh.GetDescendants())
      if (d.IsA('BasePart')) {
        d.CanQuery = false;
        d.CanTouch = false;
        // Small trim casts shadows nobody can see (item 115).
        const s = d.Size;
        if (math.max(s.X, s.Y, s.Z) < 1.2) d.CastShadow = false;
      }
    tintGear(mesh, color);
    teamOutline(mesh, color);
    mesh.Parent = character;
    addHitbox(character, root, humanoid, animal, mesh);
    return;
  }
  const body = new Instance('Model');
  body.Name = 'Animal';
  if (animal === 'Chicken') chicken(body, torso, head, color);
  else if (animal === 'Pig') pig(body, torso, head, color);
  else cow(body, torso, head, color);
  body.Parent = character;
}

/** The fitted hit box: invisible, massless, welded to the root with its base on the ground. */
function addHitbox(character: Model, root: BasePart, humanoid: Humanoid, animal: AnimalId, mesh: Instance): void {
  const size = HITBOX[animal];
  const box = new Instance('Part');
  box.Name = 'Hitbox';
  box.Size = size;
  box.Transparency = 1;
  box.CanCollide = false;
  box.CanTouch = false;
  box.CanQuery = true;
  box.Massless = true;
  const groundY = -(humanoid.HipHeight + root.Size.Y / 2);
  box.CFrame = root.CFrame.mul(new CFrame(0, groundY + size.Y / 2, 0));
  // Where the neck is, for head hits (shared/hits.ts headBox).
  const neck = mesh.FindFirstChild('Head', true);
  if (neck && neck.IsA('Bone')) box.SetAttribute(NECK_ATTR, box.CFrame.PointToObjectSpace(neck.WorldPosition));
  const weld = new Instance('WeldConstraint');
  weld.Part0 = root;
  weld.Part1 = box;
  weld.Parent = box;
  box.Parent = character;
}

/**
 * Crouching lowers the hit shape as far as it lowers the body everyone sees (AAA audit 3.7): the
 * top comes down, the base stays on the ground, and the head box goes with the neck.
 */
export function setCrouched(character: Model, on: boolean): void {
  const box = character.FindFirstChild('Hitbox');
  if (!box || !box.IsA('BasePart') || (box.GetAttribute('Low') === true) === on) return;
  const animal = character.GetAttribute('Animal');
  const id = ANIMAL_IDS.find((a) => a === animal);
  const weld = box.FindFirstChildOfClass('WeldConstraint');
  const root = character.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  if (id === undefined || !weld || !root) return;
  const drop = CROUCH_DROP[id] * (on ? 1 : -1);
  const at = root.CFrame.ToObjectSpace(box.CFrame);
  weld.Enabled = false;
  box.Size = box.Size.sub(new Vector3(0, drop, 0));
  box.CFrame = root.CFrame.mul(new CFrame(0, -drop / 2, 0)).mul(at);
  weld.Enabled = true;
  const neck = box.GetAttribute(NECK_ATTR);
  if (typeIs(neck, 'Vector3')) box.SetAttribute(NECK_ATTR, neck.sub(new Vector3(0, drop / 2, 0)));
  box.SetAttribute('Low', on);
}

/**
 * Spawn `player` as their animal at `at`. Returns the new character, or undefined if the player
 * left during loading.
 */
export function spawnAnimal(player: Player, at: Vector3, team: number): Model | undefined {
  if (player.Parent !== Players) return undefined;
  // A blank description: no accessories or clothes to strip, and it loads faster.
  player.LoadCharacterWithHumanoidDescription(new Instance('HumanoidDescription'));
  const character = player.Character;
  if (!character) return undefined;
  character.FindFirstChild('Health')?.Destroy(); // no passive regeneration
  const humanoid = character.WaitForChild('Humanoid') as Humanoid;
  const root = character.WaitForChild('HumanoidRootPart') as BasePart;
  const animal = animalOf(asFighter(player));
  const def = ANIMALS[animal];
  humanoid.MaxHealth = def.health;
  humanoid.Health = def.health;
  humanoid.WalkSpeed = def.walkSpeed;
  humanoid.UseJumpPower = true;
  humanoid.JumpPower = 50;
  humanoid.BreakJointsOnDeath = false;
  humanoid.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None; // client/tags.ts draws names
  humanoid.HealthDisplayType = Enum.HumanoidHealthDisplayType.AlwaysOff;
  character.SetAttribute('Animal', animal);
  character.SetAttribute('Team', team);
  const color = markColor(asFighter(player), team);
  character.SetAttribute('Color', color);
  dress(character, animal, team, color);
  character.PivotTo(new CFrame(at.add(new Vector3(0, 4, 0))));
  // The client simulates its own animal (smooth movement); the server validates each step.
  // (Held still by a farm being built, it can't have an owner yet: round.ts gives it one on release.)
  if (!root.Anchored) root.SetNetworkOwner(player);
  return character;
}

/** The plain R15 body every AI animal is built on, made ahead so spawning doesn't wait. */
const spareBodies: Model[] = [];
function blankBody(): Model | undefined {
  const ready = spareBodies.pop();
  if (ready) return ready;
  const [ok, model] = pcall(() =>
    Players.CreateHumanoidModelFromDescription(new Instance('HumanoidDescription'), Enum.HumanoidRigType.R15),
  );
  return ok ? model : undefined;
}

/** Keep a few blank bodies ready (the first round fills 60 places at once). */
export function stockBodies(n: number): void {
  task.spawn(() => {
    while (spareBodies.size() < n) {
      const [ok, model] = pcall(() =>
        Players.CreateHumanoidModelFromDescription(new Instance('HumanoidDescription'), Enum.HumanoidRigType.R15),
      );
      if (!ok || !model) break;
      spareBodies.push(model);
      task.wait();
    }
  });
}

/**
 * An AI animal's body: the same rig, health and dressing as a player's, run by the server
 * (server/ai). Tagged "Bot" so every client draws and animates it like anyone else's.
 */
export function spawnAIAnimal(ai: AIPlayer, at: Vector3, team: number): Model | undefined {
  const old = ai.Character;
  const character = blankBody();
  if (!character) return undefined;
  old?.Destroy();
  const humanoid = character.FindFirstChildOfClass('Humanoid')!;
  const root = character.FindFirstChild('HumanoidRootPart') as BasePart;
  const animal = animalOf(ai);
  const def = ANIMALS[animal];
  character.Name = ai.DisplayName;
  character.FindFirstChild('Health')?.Destroy();
  character.FindFirstChild('Animate')?.Destroy();
  humanoid.MaxHealth = def.health;
  humanoid.Health = def.health;
  humanoid.WalkSpeed = def.walkSpeed;
  humanoid.UseJumpPower = true;
  humanoid.JumpPower = 50;
  humanoid.BreakJointsOnDeath = false;
  humanoid.AutoRotate = false;
  humanoid.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
  humanoid.HealthDisplayType = Enum.HumanoidHealthDisplayType.AlwaysOff;
  character.SetAttribute('Animal', animal);
  character.SetAttribute('Team', team);
  character.SetAttribute('AI', true);
  const color = markColor(ai, team);
  character.SetAttribute('Color', color);
  dress(character, animal, team, color);
  character.PivotTo(new CFrame(at.add(new Vector3(0, 4, 0))));
  CollectionService.AddTag(character, 'Bot');
  // The farm streams in to each player bit by bit, which would send far-off AI bodies without
  // their animal mesh, and they'd never animate. Like a person's character, each AI body is
  // sent whole to everyone, always.
  character.ModelStreamingMode = Enum.ModelStreamingMode.Persistent;
  character.Parent = Workspace;
  root.SetNetworkOwner(undefined);
  ai.setCharacter(character);
  return character;
}
