import { AssetService, Players, ReplicatedStorage } from '@rbxts/services';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { TEAM_COLORS } from 'shared/net';

/**
 * Spawning and dressing characters as their animal. The standard R15 rig stays underneath for
 * collisions and the Humanoid (health, walking, jumping); it is hidden, and the rigged animal
 * mesh (the Meshy Chicken, Pig and Cow, from ReplicatedStorage.Animals) is welded on top. If a
 * mesh can't load, a body made of parts stands in.
 */
export function animalOf(player: Player): AnimalId {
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
const MESH_IDS: Record<AnimalId, string> = {
  Chicken: 'rbxassetid://80619855833702',
  Pig: 'rbxassetid://126650957452002',
  Cow: 'rbxassetid://103741363415719',
};

/** How tall each animal stands, in studs. */
const HEIGHT: Record<AnimalId, number> = { Chicken: 5.4, Pig: 6, Cow: 6.8 };

const meshCache = new Map<AnimalId, MeshPart>();

function loadMesh(animal: AnimalId): MeshPart | undefined {
  const cached = meshCache.get(animal);
  if (cached) return cached;
  const [ok, result] = pcall(() =>
    AssetService.CreateMeshPartAsync(Content.fromUri(MESH_IDS[animal]), {
      CollisionFidelity: Enum.CollisionFidelity.Box,
      RenderFidelity: Enum.RenderFidelity.Automatic,
    }),
  );
  if (!ok || !typeIs(result, 'Instance') || !result.IsA('MeshPart')) {
    warn(`[characters] couldn't load the ${animal} mesh: ${result}`);
    return undefined;
  }
  meshCache.set(animal, result);
  return result;
}

/** The rigged mesh body at its game size, not yet placed anywhere. */
function buildBody(animal: AnimalId): Model | undefined {
  const template = ReplicatedStorage.FindFirstChild('Animals')?.FindFirstChild(animal);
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
  old.Destroy();
  mesh.Anchored = false;
  mesh.CanCollide = false;
  mesh.CanTouch = false;
  mesh.Massless = true;
  mesh.Parent = model;
  model.PrimaryPart = mesh;
  model.ScaleTo(model.GetScale() * (HEIGHT[animal] / mesh.Size.Y));
  // Every client animates every animal itself (client/animals.ts and shared/rig.ts), so the
  // bodies carry no Animator and the imported clips aren't used.
  model.FindFirstChildOfClass('AnimationController')?.Destroy();
  model.FindFirstChild('Anims')?.Destroy();
  return model;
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
 * In Studio, ready-made bodies for the animation test room (client/showcase.ts), in
 * ReplicatedStorage.AnimalBodies.
 */
export function publishTestBodies(): void {
  const folder = new Instance('Folder');
  folder.Name = 'AnimalBodies';
  for (const animal of ANIMAL_IDS) {
    const body = buildBody(animal);
    if (!body) continue;
    body.Name = animal;
    body.Parent = folder;
  }
  folder.Parent = ReplicatedStorage;
}

/** Team colour as an outline that walls still hide. */
function teamOutline(body: Model, color: Color3): void {
  const h = new Instance('Highlight');
  h.FillTransparency = 1;
  h.OutlineColor = color;
  h.OutlineTransparency = 0.2;
  h.DepthMode = Enum.HighlightDepthMode.Occluded;
  h.Parent = body;
}

/** Hide the base rig and weld the animal on. */
export function dress(character: Model, animal: AnimalId, team: number): void {
  for (const d of character.GetDescendants()) {
    if (d.IsA('BasePart') && d.Name !== 'HumanoidRootPart') d.Transparency = 1;
    else if (d.IsA('Decal')) d.Destroy();
    else if (d.IsA('Accessory') || d.IsA('Shirt') || d.IsA('Pants') || d.IsA('ShirtGraphic'))
      d.Destroy();
  }
  const torso = character.FindFirstChild('UpperTorso') as BasePart | undefined;
  const head = character.FindFirstChild('Head') as BasePart | undefined;
  const root = character.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  const humanoid = character.FindFirstChildOfClass('Humanoid');
  if (!torso || !head || !root || !humanoid) return;
  const color = team >= 0 ? TEAM_COLORS[team] : Color3.fromRGB(255, 210, 60);
  const mesh = meshBody(animal, root, humanoid);
  if (mesh) {
    if (team >= 0) teamOutline(mesh, color);
    mesh.Parent = character;
    return;
  }
  const body = new Instance('Model');
  body.Name = 'Animal';
  if (animal === 'Chicken') chicken(body, torso, head, color);
  else if (animal === 'Pig') pig(body, torso, head, color);
  else cow(body, torso, head, color);
  body.Parent = character;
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
  const animal = animalOf(player);
  const def = ANIMALS[animal];
  humanoid.MaxHealth = def.health;
  humanoid.Health = def.health;
  humanoid.WalkSpeed = def.walkSpeed;
  humanoid.UseJumpPower = true;
  humanoid.JumpPower = 50;
  humanoid.BreakJointsOnDeath = false;
  humanoid.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.Subject;
  humanoid.HealthDisplayType = Enum.HumanoidHealthDisplayType.AlwaysOff;
  character.SetAttribute('Animal', animal);
  character.SetAttribute('Team', team);
  dress(character, animal, team);
  character.PivotTo(new CFrame(at.add(new Vector3(0, 4, 0))));
  // The client simulates its own animal (smooth movement); the server validates each step.
  root.SetNetworkOwner(player);
  return character;
}
