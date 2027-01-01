import { CollectionService, ReplicatedStorage, Workspace } from '@rbxts/services';
import { fighters, type Fighter } from 'shared/roster';
import { remote } from 'shared/net';

/**
 * Things on the farm that react to being shot (plan 6.15, 6.16):
 *   "Breakable" parts (crates, barrels, fence rails, pumpkins, glass) lose a point of Health per
 *   hit; glass cracks first, then shatters. Broken parts are removed and every client plays the
 *   break (props fx). Blasts break everything breakable in reach.
 *   "Hay" puffs straw when hit.
 *   "Beehive" models: shooting one sets the bees on everyone near it who the shooter can hurt,
 *   credited to the shooter, for a few seconds.
 */
const STIR_SECONDS = 8;
const STING_RADIUS = 16;
const STING_PER_SECOND = 6;

export type Sting = (attacker: Fighter, victim: Fighter, amount: number, at: Vector3) => void;

interface Swarm {
  hive: Model;
  attacker: Fighter;
  left: number;
  tick: number;
}

interface Mend {
  part: BasePart;
  parent: Instance;
  color: Color3;
  material: Enum.Material;
  transparency: number;
  health: number;
  /** It was lit in the evening. */
  window: boolean;
}

/** An empty window: what you see of the dark shop behind it. */
const EMPTY = Color3.fromRGB(34, 36, 42);
/** The most breaks shown at once when the stink egg goes off; the rest just break. */
const SHOWN = 10;

export class Breakables {
  private readonly remote = remote('Prop');
  private swarms: Swarm[] = [];
  /** What broke and is put back for the next round (Bad Egg's streets), as it was. */
  private broken: Mend[] = [];

  constructor(private readonly sting: Sting) {}

  /** A shot struck `part` at `at`. */
  strike(part: Instance, at: Vector3, attacker: Fighter): void {
    if (!part.IsA('BasePart') || !part.IsDescendantOf(Workspace)) return;
    if (CollectionService.HasTag(part, 'Hay')) this.remote.FireAllClients('straw', at, part.Size, part.Color, 'hay');
    if (CollectionService.HasTag(part, 'Breakable')) this.damage(part, attacker);
    const hive = this.hiveOf(part);
    if (hive) this.stir(hive, attacker);
  }

  /** An explosion at `at` with `radius`. */
  blast(at: Vector3, radius: number, attacker: Fighter): void {
    const params = new OverlapParams();
    params.FilterType = Enum.RaycastFilterType.Include;
    const farm = Workspace.FindFirstChild('Farm');
    if (!farm) return;
    params.FilterDescendantsInstances = [farm];
    const hives = new Set<Model>();
    for (const part of Workspace.GetPartBoundsInRadius(at, radius, params)) {
      if (CollectionService.HasTag(part, 'Breakable')) this.damage(part, attacker, true);
      const hive = this.hiveOf(part);
      if (hive) hives.add(hive);
    }
    for (const h of hives) this.stir(h, attacker);
  }

  /** The stink egg went off at `at`: everything that breaks in reach does, for the looks of it. */
  wreck(at: Vector3, radius: number): void {
    const look = Workspace.FindFirstChild('Farm')?.FindFirstChild('Look');
    if (!look) return;
    const params = new OverlapParams();
    params.FilterType = Enum.RaycastFilterType.Include;
    params.FilterDescendantsInstances = [look];
    const hit = Workspace.GetPartBoundsInRadius(at, radius, params).filter((p) => CollectionService.HasTag(p, 'Breakable'));
    hit.forEach((p, i) => p.Parent && this.smash(p, i < SHOWN));
  }

  /** Put everything that broke back as it was: a new round, or the map is going. */
  private mend(): void {
    for (const m of this.broken) {
      if (!m.parent.IsDescendantOf(Workspace)) {
        m.part.Destroy();
        continue;
      }
      m.part.Color = m.color;
      m.part.Material = m.material;
      m.part.Transparency = m.transparency;
      m.part.CanQuery = true;
      m.part.SetAttribute('Health', m.health);
      m.part.Parent = m.parent;
      if (m.window) CollectionService.AddTag(m.part, 'Window');
    }
    this.broken = [];
  }

  /** Remember how it was, the first time it is touched this round. */
  private note(part: BasePart, health: number): void {
    if (this.broken.some((m) => m.part === part)) return;
    const window = CollectionService.HasTag(part, 'Window');
    this.broken.push({ part, parent: part.Parent!, color: part.Color, material: part.Material, transparency: part.Transparency, health, window });
    // Its glass is cracked or gone: no lamp behind it any more.
    if (window) CollectionService.RemoveTag(part, 'Window');
  }

  /** Something that will be mended breaks, and everything that breaks with it. */
  private smash(part: BasePart, show: boolean): void {
    const kind = (part.GetAttribute('Kind') as string | undefined) ?? 'crate';
    if (show) this.remote.FireAllClients('break', part.Position, part.Size, part.Color, kind);
    const set = part.GetAttribute('Set');
    const all = typeIs(set, 'number') ? (CollectionService.GetTagged(`BreakSet${set}`) as BasePart[]) : [part];
    for (const p of all) {
      this.note(p, (p.GetAttribute('Health') as number | undefined) ?? 1);
      if (kind === 'glass' && p.Size.Y > 4) {
        // An empty frame, dark inside. The wall behind it is still there.
        p.Color = EMPTY;
        p.Material = Enum.Material.SmoothPlastic;
        p.Transparency = 0;
        p.CanQuery = false;
      } else p.Parent = undefined;
    }
  }

  private damage(part: BasePart, attacker: Fighter, smash = false): void {
    const health = (part.GetAttribute('Health') as number | undefined) ?? 1;
    const kind = (part.GetAttribute('Kind') as string | undefined) ?? 'crate';
    const left = smash ? 0 : health - 1;
    const mends = part.GetAttribute('Mends') === true;
    if (left > 0) {
      if (mends) this.note(part, health);
      part.SetAttribute('Health', left);
      if (kind === 'glass') {
        // Cracked: frosted and cloudy until the next hit.
        part.Transparency = 0.15;
        part.Color = part.Color.Lerp(new Color3(1, 1, 1), 0.5);
        part.Material = Enum.Material.Ice;
        this.remote.FireAllClients('crack', part.Position, part.Size, part.Color, kind);
      }
      return;
    }
    if (mends) {
      this.smash(part, true);
      return;
    }
    this.remote.FireAllClients('break', part.Position, part.Size, part.Color, kind);
    this.leaveStubs(part);
    part.Destroy();
    void attacker;
  }

  /** A fence rail breaks off at the posts: leave a splintered stub on each one (plan 6.01). */
  private leaveStubs(part: BasePart): void {
    const name = part.GetAttribute('Stub') as string | undefined;
    const span = part.GetAttribute('StubSpan') as number | undefined;
    if (name === undefined || span === undefined) return;
    const art = ReplicatedStorage.FindFirstChild('Props')?.FindFirstChild(name);
    if (!art || !art.IsA('Model')) return;
    const scale = (part.GetAttribute('StubScale') as number | undefined) ?? 1;
    for (const side of [-1, 1]) {
      const stub = art.Clone();
      if (scale !== 1) stub.ScaleTo(scale);
      // The stub's splinters point along its +X, so the far end's is turned round.
      stub.PivotTo(part.CFrame.mul(new CFrame((side * span) / 2, 0, 0)).mul(CFrame.Angles(0, side > 0 ? math.pi : 0, 0)));
      for (const p of stub.GetChildren())
        if (p.IsA('BasePart')) {
          p.Anchored = true;
          p.CanCollide = false;
          p.CanQuery = false;
          p.CanTouch = false;
        }
      stub.Name = 'RailStub';
      stub.Parent = part.Parent;
    }
  }

  private hiveOf(part: Instance): Model | undefined {
    const m = part.FindFirstAncestorWhichIsA('Model');
    return m && CollectionService.HasTag(m, 'Beehive') ? m : undefined;
  }

  private stir(hive: Model, attacker: Fighter): void {
    const existing = this.swarms.find((s) => s.hive === hive);
    if (existing) {
      existing.left = STIR_SECONDS;
      existing.attacker = attacker;
      return;
    }
    this.swarms.push({ hive, attacker, left: STIR_SECONDS, tick: 0 });
    this.setAngry(hive, true);
  }

  private setAngry(hive: Model, angry: boolean): void {
    const bees = hive.FindFirstChild('Bees', true);
    if (bees && bees.IsA('ParticleEmitter')) {
      bees.Rate = angry ? 120 : 6;
      bees.Speed = angry ? new NumberRange(8, 16) : new NumberRange(2, 4);
      bees.Lifetime = angry ? new NumberRange(1.5, 2.2) : new NumberRange(1.5, 2.5);
      bees.Drag = angry ? 0.6 : 2;
    }
    hive.SetAttribute('Angry', angry);
  }

  step(dt: number): void {
    const keep: Swarm[] = [];
    for (const s of this.swarms) {
      if (!s.hive.Parent) continue;
      s.left -= dt;
      s.tick += dt;
      if (s.tick >= 0.5) {
        s.tick -= 0.5;
        const centre = s.hive.GetPivot().Position;
        for (const p of fighters()) {
          const root = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
          if (root && root.Position.sub(centre).Magnitude < STING_RADIUS)
            this.sting(s.attacker, p, STING_PER_SECOND * 0.5, root.Position);
        }
      }
      if (s.left <= 0) this.setAngry(s.hive, false);
      else keep.push(s);
    }
    this.swarms = keep;
  }

  clear(): void {
    this.mend();
    this.swarms = [];
  }
}
