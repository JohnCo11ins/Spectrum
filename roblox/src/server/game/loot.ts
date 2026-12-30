import { CollectionService, Workspace } from '@rbxts/services';
import { asPlayer, fighters, type Fighter } from 'shared/roster';
import { placeArt } from '../world/dress';
import {
  DROP_EVERY,
  DROP_LATE,
  DROP_LATE_STAGE,
  DROP_FALL,
  DROP_FIRST,
  PICKUP_RADIUS,
  SACK_HEAL,
  TIER_NAMES,
  TIER_RGB,
  rollDrop,
  rollLoot,
  type LootRoll,
  type Tier,
} from 'shared/loot';
import { heightAt, type FarmPlan } from 'shared/mapgen';
import { remote } from 'shared/net';
import type { Rng } from 'shared/rng';
import { KIT_BOOST, KIT_BOOST_ATTR } from 'shared/kits';
import type { ZoneCircle } from 'shared/zone';
import type { Combat } from './combat';

/**
 * Battle royale loot (plan 10.03, 10.04): feed sacks and tiered upgrade crates on the farm's loot
 * spots, and supply drops that float down under a sack-cloth parachute from the crop-duster
 * every so often, inside the twister. Walk over one to take it. The client adds the glow, the
 * bobbing, the smoke flare and the plane (client/modefx.ts).
 */
const BURLAP = Color3.fromRGB(196, 164, 112);
const BURLAP_DARK = Color3.fromRGB(150, 118, 76);
const WOOD = Color3.fromRGB(160, 112, 66);
const WOOD_DARK = Color3.fromRGB(104, 70, 40);

interface Item {
  model: Model;
  roll: LootRoll;
  /** Supply drops: where it lands, and whether it has. */
  land?: Vector3;
  landed: boolean;
  /** Told who took it (Last Chopper Out's supplies). */
  onTaken?: (by: Fighter) => void;
}

function piece(model: Model, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material, shape?: Enum.PartType): Part {
  const p = new Instance('Part');
  p.Size = size;
  p.CFrame = cf;
  p.Color = color;
  p.Material = material;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanTouch = false;
  p.CanQuery = false;
  p.TopSurface = Enum.SurfaceType.Smooth;
  p.BottomSurface = Enum.SurfaceType.Smooth;
  if (shape) p.Shape = shape;
  p.Parent = model;
  return p;
}

/**
 * Up onto a low pad or platform a loot spot sits on (a coop's egg pad, a step), so the sack
 * or crate rests on it rather than sunk into it. Only a short lift: nothing lands on a roof.
 */
function onTop(at: Vector3): Vector3 {
  const farm = Workspace.FindFirstChild('Farm');
  if (!farm) return at;
  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Include;
  params.FilterDescendantsInstances = [farm];
  const hit = Workspace.Raycast(at.add(new Vector3(0, 4, 0)), new Vector3(0, -8, 0), params);
  return hit && hit.Position.Y > at.Y ? new Vector3(at.X, hit.Position.Y, at.Z) : at;
}

function tierColor(tier: number): Color3 {
  const [r, g, b] = TIER_RGB[tier];
  return Color3.fromRGB(r, g, b);
}

/** A tied feed sack, 2.4 studs wide, standing on `at`. */
function buildSack(model: Model, at: Vector3): Part {
  const body = piece(model, new Vector3(2.6, 2.8, 2.2), new CFrame(at.add(new Vector3(0, 1.4, 0))), BURLAP, Enum.Material.Fabric);
  const mesh = new Instance('SpecialMesh');
  mesh.MeshType = Enum.MeshType.Sphere;
  mesh.Parent = body;
  piece(model, new Vector3(0.7, 1.1, 1.1), new CFrame(at.add(new Vector3(0, 2.9, 0))).mul(CFrame.Angles(0, 0, math.pi / 2)), BURLAP_DARK, Enum.Material.Fabric, Enum.PartType.Cylinder);
  piece(model, new Vector3(0.25, 1.25, 1.25), new CFrame(at.add(new Vector3(0, 2.75, 0))).mul(CFrame.Angles(0, 0, math.pi / 2)), Color3.fromRGB(210, 60, 50), Enum.Material.SmoothPlastic, Enum.PartType.Cylinder);
  // A painted corn cob on the front, so it reads as feed.
  piece(model, new Vector3(0.5, 1.1, 0.15), new CFrame(at.add(new Vector3(0, 1.5, -1.05))), Color3.fromRGB(250, 200, 60), Enum.Material.SmoothPlastic);
  piece(model, new Vector3(0.7, 0.5, 0.12), new CFrame(at.add(new Vector3(0, 1.05, -1.04))), Color3.fromRGB(110, 170, 70), Enum.Material.SmoothPlastic);
  return body;
}

/** A plank crate `s` studs a side with a glowing band in its tier's colour. */
function buildCrate(model: Model, at: Vector3, s: number, tier: number): Part {
  const c = new CFrame(at.add(new Vector3(0, s / 2, 0)));
  const body = piece(model, new Vector3(s, s, s).mul(0.94), c, WOOD, Enum.Material.WoodPlanks);
  const e = s * 0.12;
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
    piece(model, new Vector3(e, s, e), c.mul(new CFrame((x * (s - e)) / 2, 0, (z * (s - e)) / 2)), WOOD_DARK, Enum.Material.Wood);
  for (const y of [-1, 1]) {
    piece(model, new Vector3(s, e, e), c.mul(new CFrame(0, (y * (s - e)) / 2, (s - e) / 2)), WOOD_DARK, Enum.Material.Wood);
    piece(model, new Vector3(s, e, e), c.mul(new CFrame(0, (y * (s - e)) / 2, -(s - e) / 2)), WOOD_DARK, Enum.Material.Wood);
    piece(model, new Vector3(e, e, s), c.mul(new CFrame((s - e) / 2, (y * (s - e)) / 2, 0)), WOOD_DARK, Enum.Material.Wood);
    piece(model, new Vector3(e, e, s), c.mul(new CFrame(-(s - e) / 2, (y * (s - e)) / 2, 0)), WOOD_DARK, Enum.Material.Wood);
  }
  const band = piece(model, new Vector3(s * 1.01, s * 0.14, s * 1.01), c, tierColor(tier), Enum.Material.Neon);
  band.Name = 'Band';
  const light = new Instance('PointLight');
  light.Color = tierColor(tier);
  light.Range = 8 + tier * 3;
  light.Brightness = 1.5;
  light.Shadows = false;
  light.Parent = band;
  return body;
}

/** A sack-cloth parachute over a supply drop, in its own model so it can be dropped on landing. */
function buildChute(model: Model, top: Vector3, s: number): void {
  const chute = new Instance('Model');
  chute.Name = 'Chute';
  const canopy = piece(chute, new Vector3(s * 3.4, s * 1.4, s * 3.4), new CFrame(top.add(new Vector3(0, s * 2.6, 0))), BURLAP, Enum.Material.Fabric);
  const mesh = new Instance('SpecialMesh');
  mesh.MeshType = Enum.MeshType.Sphere;
  mesh.Parent = canopy;
  // Patches sewn on, like a sack.
  piece(chute, new Vector3(s * 0.9, 0.2, s * 0.9), new CFrame(top.add(new Vector3(s * 0.6, s * 3.25, 0))), BURLAP_DARK, Enum.Material.Fabric);
  const corners = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (const [x, z] of corners) {
    const from = top.add(new Vector3((x * s) / 2, 0, (z * s) / 2));
    const to = top.add(new Vector3(x * s * 1.4, s * 2.3, z * s * 1.4));
    const len = to.sub(from).Magnitude;
    piece(chute, new Vector3(0.12, 0.12, len), CFrame.lookAt(from.add(to).div(2), to), Color3.fromRGB(230, 220, 190), Enum.Material.SmoothPlastic);
  }
  // The ready-made canopy (cream and red gores, scalloped hem, rigging), once uploaded.
  if (placeArt(chute, 'chute', new CFrame(top), undefined, s / 4.5))
    for (const p of chute.GetChildren()) if (p.IsA('BasePart')) p.Destroy();
  chute.Parent = model;
}

export class Loot {
  private items: Item[] = [];
  private folder?: Folder;
  private dropTimer = DROP_FIRST;
  private readonly feed = remote('Feed');

  constructor(
    private readonly combat: Combat,
    private readonly onDrop: (at: Vector3) => void,
  ) {}

  clear(): void {
    this.folder?.Destroy();
    this.folder = undefined;
    this.items = [];
    this.dropTimer = DROP_FIRST;
  }

  /** Fill the farm's loot spots (battle royale only). */
  setup(plan: FarmPlan, rng: Rng): void {
    this.clear();
    this.makeFolder();
    for (const spot of plan.loot) {
      const at = onTop(new Vector3(spot.x, heightAt(plan, spot.x, spot.z), spot.z));
      this.place(rollLoot(rng), at);
    }
  }

  private makeFolder(): void {
    this.folder = new Instance('Folder');
    this.folder.Name = 'Loot';
    this.folder.Parent = Workspace;
  }

  /** One crate of `tier` floating down to `land` from `up` studs over it (Last Chopper Out). Returns how to take it away. */
  dropAt(land: Vector3, up: number, tier: Tier, onTaken: (by: Fighter) => void): () => void {
    if (!this.folder) this.makeFolder();
    const item = this.place({ kind: 'drop', tier }, land.add(new Vector3(0, up, 0)), land);
    item.onTaken = onTaken;
    return () => {
      const i = this.items.indexOf(item);
      if (i < 0) return;
      this.items.remove(i);
      item.model.Destroy();
    };
  }

  private place(roll: LootRoll, at: Vector3, land?: Vector3): Item {
    const model = new Instance('Model');
    model.Name = roll.kind === 'sack' ? 'FeedSack' : roll.kind === 'drop' ? 'SupplyDrop' : 'LootCrate';
    const size = roll.kind === 'drop' ? 4.5 : 3;
    const body = roll.kind === 'sack' ? buildSack(model, at) : buildCrate(model, at, size, roll.tier);
    // The ready-made sack or crate over the plain pieces, once uploaded (object overhaul 4.05):
    // the crate's glowing tier band stays, and the plain body stays as the (invisible) pivot.
    const art = roll.kind === 'sack' ? 'feedsack' : 'lootcrate';
    if (placeArt(model, art, new CFrame(at), undefined, roll.kind === 'sack' ? 1 : size / 3)) {
      for (const p of model.GetChildren()) {
        if (!p.IsA('BasePart') || p === body || p.Name === 'Band') continue;
        p.Destroy();
      }
      body.Transparency = 1;
    }
    if (roll.kind === 'drop') buildChute(model, at.add(new Vector3(0, 4.5, 0)), 4.5);
    model.PrimaryPart = body;
    // Arrive on clients whole (the farm streams in): the glow needs every piece.
    model.ModelStreamingMode = Enum.ModelStreamingMode.Atomic;
    model.SetAttribute('Kind', roll.kind);
    model.SetAttribute('Tier', roll.tier);
    if (land) model.SetAttribute('Land', land);
    model.Parent = this.folder;
    CollectionService.AddTag(model, 'Loot');
    const item: Item = { model, roll, land, landed: land === undefined };
    this.items.push(item);
    return item;
  }

  /** Each server tick while a battle royale is live. */
  step(dt: number, plan: FarmPlan, rng: Rng, zone: ZoneCircle | undefined): void {
    if (!this.folder) return;
    // Supply drops: somewhere inside the twister, on a timer; more often in the last circles,
    // when the few still in need something to fight over (launch phase 5, item 52).
    const late = zone !== undefined && zone.stage >= DROP_LATE_STAGE;
    if (late) this.dropTimer = math.min(this.dropTimer, DROP_LATE);
    this.dropTimer -= dt;
    if (this.dropTimer <= 0 && zone) {
      this.dropTimer = late ? DROP_LATE : DROP_EVERY;
      const a = rng.range(0, math.pi * 2);
      const r = math.sqrt(rng.next()) * zone.radius * 0.6;
      const x = zone.x + math.cos(a) * r;
      const z = zone.z + math.sin(a) * r;
      const land = new Vector3(x, heightAt(plan, x, z), z);
      this.place(rollDrop(rng), land.add(new Vector3(0, 220, 0)), land);
      this.onDrop(land);
    }
    this.settle(dt);
  }

  /** Bring drops down, and hand things to whoever walks over them. */
  settle(dt: number): void {
    for (const item of this.items) {
      if (item.landed || !item.land) continue;
      const pivot = item.model.GetPivot();
      const y = math.max(item.land.Y, pivot.Position.Y - DROP_FALL * dt);
      item.model.PivotTo(pivot.add(new Vector3(0, y - pivot.Position.Y, 0)));
      // Pivot is the crate's centre: it's down when the crate's foot reaches the ground.
      if (item.model.GetPivot().Position.Y - 2.25 <= item.land.Y + 0.05) {
        item.landed = true;
        item.model.SetAttribute('Landed', true);
        const chute = item.model.FindFirstChild('Chute');
        if (chute) task.delay(0.1, () => chute.Destroy());
      }
    }
    for (const p of fighters()) {
      const root = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      const hum = p.Character?.FindFirstChildOfClass('Humanoid');
      if (!root || !hum || hum.Health <= 0) continue;
      for (let i = this.items.size() - 1; i >= 0; i--) {
        const item = this.items[i];
        if (!item.landed) continue;
        const at = item.model.GetPivot().Position;
        const flat = new Vector2(at.X - root.Position.X, at.Z - root.Position.Z).Magnitude;
        if (flat > PICKUP_RADIUS || math.abs(at.Y - root.Position.Y) > 8) continue;
        // Feed sacks wait for someone who needs them.
        if (item.roll.kind === 'sack' && hum.Health >= hum.MaxHealth) continue;
        this.take(p, hum, item);
        this.items.remove(i);
      }
    }
  }

  private take(p: Fighter, hum: Humanoid, item: Item): void {
    const who = asPlayer(p);
    const r = item.roll;
    if (r.kind === 'sack') {
      hum.Health = math.min(hum.MaxHealth, hum.Health + SACK_HEAL);
      this.combat.refill(p);
      if (who) this.feed.FireClient(who, `Feed sack: +${SACK_HEAL} health and full ammo`);
    } else {
      // Everyone keeps their own kit: a crate makes it hit harder for the rest of this life.
      const was = p.GetAttribute(KIT_BOOST_ATTR);
      const now = this.combat.upgrade(p, KIT_BOOST[r.tier]);
      if (r.kind === 'drop') hum.Health = hum.MaxHealth;
      const pct = math.floor(now * 100 + 0.5);
      if (who)
        this.feed.FireClient(
          who,
          typeIs(was, 'number') && was >= KIT_BOOST[r.tier]
            ? `${TIER_NAMES[r.tier]} crate: full ammo. Your weapons already hit ${pct}% harder`
            : `${TIER_NAMES[r.tier]} upgrade! Your weapons hit ${pct}% harder, and full ammo`,
        );
    }
    item.onTaken?.(p);
    // Leave the spot with a puff (the client sees the model go and bursts it).
    item.model.SetAttribute('Taken', true);
    item.model.Destroy();
  }
}
