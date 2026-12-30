import { CollectionService, Players, RunService, Workspace } from '@rbxts/services';
import {
  Horde, HordeRun, ROTTERS, ROTTER_KINDS, WAVES, FENCE_HP, MAX_ALIVE, PILE_LEVELS, BEACON_HP, BEACON_MEND, PAD_RESPAWN, GAS_DAMAGE, GAS_RADIUS, GAS_SECONDS, SPIT_DAMAGE, SPIT_HIT, SPIT_SPEED,
  type Target,
} from 'shared/horde';
import { heightAt, type FarmPlan } from 'shared/mapgen';
import { FENCE_R, FENCE_SECTIONS, PAD_R, TOP_Y, fenceSection, onHelipad } from 'shared/mountain';
import { remote } from 'shared/net';
import { fighters, type Fighter } from 'shared/roster';
import { splashAt, type WeaponDef } from 'shared/weapons';
import { inCombat, type HordeTargets } from './combat';
import { shelterShare } from './sanctuary';
import { placeArt } from '../world/dress';
import { buildCamp, buildStumps } from './hilltop';
import { throwFlare } from './flares';
import { allow } from './limits';
import { DROP_BEACON, DROP_FROM, NIGHT_CALM, NIGHT_KINDS, NightRun, WEAK_SPEED, callSize, dropSpot, honkerSpot, nightEase, planNight, sectionSpot, weakBrutes, weakHealth, weakSection, type NightKind } from 'shared/hordeEvents';
import { KIT_BOOST_ATTR, boostShare } from 'shared/kits';
import type { Tier } from 'shared/loot';
import { SHIELD_ATTR } from 'shared/match';
import { WIRE_TAG } from 'shared/ballistics';
import { FLARE_GAP, FlareBag, sideOf, signSpots, trailMouth } from 'shared/nightwatch';

/**
 * Last Chopper Out on the server (phase 1): the fence, the floodlights and the helipad on top of
 * Chopper Hill, the Rotter crowd (shared/horde.ts) moved every frame, the waves and the rescue.
 *
 * Rotters have no parts on the server. Shots meet them as upright capsules (line, blast), and
 * every client is sent a compact snapshot ten times a second (the Horde remote) to draw them
 * from (client/modes/rotters.ts). Kills go out on HordeDie for the bursts.
 *
 * MatchState keys: hordePhase (setup, wave, break, inbound, landed, gone, test), hordeWave,
 * hordeWaves, hordeLeft (Rotters on the hill plus still to come this wave), hordeEnds (server time
 * the phase ends), hordeHeld (the last wave was beaten, though a few may still be about),
 * fenceUp (sections standing), chopperLand (server time it touches down),
 * chopperLift (server time it lifts off), beaconHp (the radio beacon's share left, 0 to 1), beaconAt
 * (where it stands), beaconHit (Rotters are at it now), hordeFrom (the sides the
 * next or current wave uses: 'north,east'), hordeEyes (where eyes light up on each, for its signs).
 *
 * bossFrom is where the Old Boar set off from (for its arrival on every screen).
 *
 * Studio: the Workspace attribute HordeWave = N opens the round on wave N. The Workspace attribute HordeKind (a kind's name, such as "brute") makes the test switch's
 * Rotters all that kind. The Workspace attribute HordeTest = N keeps N Rotters on the hill with no waves (the
 * frame-rate test), and prints how many there are and what they cost the server every 5 seconds.
 */
const SNAPSHOT_HZ = 10;
/** Bytes per Rotter in a snapshot: id, x, y, z, yaw, flags, health, kind. */
const BYTES = 12;
/** The test switch's ceiling. */
const TEST_MAX = 400;

export interface HordeHooks {
  /** Credit `by` with a Rotter. */
  killed: (by: Fighter) => void;
  /** The chopper lifted off: `saved` if anyone was on the pad and went with it. */
  rescued: (saved: boolean) => void;
  /** The beacon has gone dark: the hill is lost. */
  beaconLost: () => void;
  /** Times the team can still all go down together and carry on. */
  lives: () => number;
  /** From now on, anyone knocked out is back in this many seconds. */
  hurryBack: (seconds: number) => void;
  /** Say something to everyone (the feed and the announcer line). */
  say: (text: string) => void;
  /** Float a crate of `tier` down to `land` from `up` studs above. `taken` hears who fetched it; call what comes back to take it away. */
  drop: (land: Vector3, up: number, tier: Tier, taken: (by: Fighter) => void) => () => void;
  /** For the balance log: `by`'s weapon did `dealt` to a Rotter, and downed it if `ko`. */
  tally: (by: Fighter, weaponId: string, dealt: number, ko: boolean) => void;
}

/** How much of a Rotter's harm reaches `f`: none while the glow they came back with lasts, as with any other hit. */
function harmShare(f: Fighter): number {
  const shield = f.Character?.GetAttribute(SHIELD_ATTR);
  return typeIs(shield, 'number') && shield > Workspace.GetServerTimeNow() ? 0 : shelterShare(f);
}

function part(parent: Instance, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material, collide = true): Part {
  const p = new Instance('Part');
  p.Anchored = true;
  p.Size = size;
  p.CFrame = cf;
  p.Color = color;
  p.Material = material;
  p.CanCollide = collide;
  p.TopSurface = Enum.SurfaceType.Smooth;
  p.BottomSurface = Enum.SurfaceType.Smooth;
  p.Parent = parent;
  return p;
}

interface Section {
  model: Model;
  /** The invisible sheet that stops animals and explosives (other shots pass: WIRE_TAG). */
  panel: Part;
  /** The chain-link wires and the rails, which lean and fall with the panel. */
  mesh: BasePart[];
  /** Each mesh part's place relative to the standing panel. */
  rel: CFrame[];
  posts: Part[];
  /** The panel standing, for putting it back and leaning it. */
  upright: CFrame;
  /** 3 whole, 2 dented, 1 torn, 0 down: the look last shown. */
  look: number;
  /** How many of `mesh` (from the start) are chain-link segments, which a hole can tear out. */
  links: number;
  /** The modelled fence (art/props/hillfence.py), one per look (3, 2, 1). */
  art?: { looks: Model[] };
  /** Where on the panel (across, up) it gets dented and then torn: the same spot each round. */
  dent: Vector2;
}

/** Longest piece of chain-link wire: short pieces, so a dent can bend the mesh and a hole tear it. */
const LINK_PIECE = 3;
/** How far in (studs) the dent pushes the mesh, and the torn hole's radius. */
const DENT_DEPTH = 2.4;
/** Wire is cut into short pieces within this many studs of the dent. */
const DENT_ZONE = 5.5;
const HOLE_R = 2.4;

/** Studs between the chain-link wires (across the diagonal). */
const LINK = 1.7;

export class HordeMode implements HordeTargets {
  private horde?: Horde;
  private run?: HordeRun;
  private plan?: FarmPlan;
  private folder?: Folder;
  private sections: Section[] = [];
  private sendClock = 0;
  private statClock = 0;
  private stepCost = 0;
  private steps = 0;
  private testing = 0;
  private lastPhase = '';
  /** When the chopper lifted off (os.clock), and whether anyone was aboard. */
  private leftAt = -1;
  private aboard = false;
  /** When the beacon went dark, and when it was last hit (os.clock). */
  private darkAt = -1;
  private beaconHitAt = -99;
  private lastEnds = 0;
  private lastLives = -1;
  private readonly snap = remote('Horde');
  private readonly die = remote('HordeDie');
  /** The specials' moves for every client to show (plan phase 5): honk, spit, pop, charge. */
  private readonly act = remote('HordeAct');

  /** The round's events (pacing plan phase 4), and what the one under way is about. */
  private night?: NightRun;
  private nightRand = new Random();
  /** The next event's place, picked as its wave starts so the pilot's line can be fetched in time. */
  private spot?: { side: string; at?: Vector3; section?: number; trail?: number };
  /** The Brutes, or the Honker, it sent. */
  private nightIds: number[] = [];
  private takeCrate?: () => void;
  private livesAtWave = 0;

  /** Flares left this wave (plan 4.06), and the folder they burn in. */
  private readonly flares = new FlareBag();

  constructor(
    private readonly state: Instance,
    private readonly hooks: HordeHooks,
  ) {
    remote('Flare').OnServerEvent.Connect((p, look) => this.flare(p, look));
  }

  /** A player throws a flare along `look` (plan 4.06): only on the hill, during the round, a few a wave. */
  private flare(p: Player, look: unknown): void {
    if (!this.folder || !this.run || !typeIs(look, 'Vector3') || look.Magnitude < 0.5 || look.Magnitude > 1.5) return;
    if (this.run.phase === 'gone' || !allow(p, 'Flare', 1 / FLARE_GAP, 1)) return;
    const head = (p.Character?.FindFirstChild('Head') ?? p.Character?.FindFirstChild('HumanoidRootPart')) as BasePart | undefined;
    const hum = p.Character?.FindFirstChildOfClass('Humanoid');
    if (!head || !hum || hum.Health <= 0 || !this.flares.take(p.UserId)) return;
    const dir = look.Unit;
    throwFlare(this.folder, head.Position.add(new Vector3(dir.X, 0, dir.Z).mul(2.5)).add(new Vector3(0, 1, 0)), dir);
    p.SetAttribute('Flares', this.flares.left(p.UserId));
  }

  /** Everyone's flares back to full (each wave, and a new round). */
  private refillFlares(): void {
    this.flares.refill();
    for (const p of Players.GetPlayers()) p.SetAttribute('Flares', this.flares.left(p.UserId));
  }

  /** Is a zombie survival round set up? */
  active(): boolean {
    return this.horde !== undefined;
  }

  /** Build the fence, lights and pad for a new round on `plan` (Chopper Hill). */
  setup(plan: FarmPlan): void {
    this.clear();
    const m = plan.mountain;
    if (!m) return;
    this.plan = plan;
    const rng = new Random(plan.seed);
    this.horde = new Horde(m.trails, (x, z) => heightAt(plan, x, z), () => rng.NextNumber());
    this.run = new HordeRun(m.trails.size(), () => rng.NextNumber());
    const folder = new Instance('Folder');
    folder.Name = 'Hilltop';
    folder.Parent = Workspace.FindFirstChild('Farm') ?? Workspace;
    this.folder = folder;
    this.buildFence(folder);
    this.buildPad(folder);
    this.buildLights(folder);
    buildCamp(folder, plan);
    // The lookout tower is no safe perch: Rotters at its foot can reach whoever is up there.
    for (const c of m.camp) if (c.kind === 'tower') this.horde.perches.push({ x: c.x, z: c.z, r: 7 });
    buildStumps(folder, plan);
    const test = RunService.IsStudio() ? Workspace.GetAttribute('HordeTest') : undefined;
    this.testing = typeIs(test, 'number') && test > 0 ? math.min(math.floor(test), TEST_MAX) : 0;
    if (this.testing > 0) {
      const kind = Workspace.GetAttribute('HordeKind');
      this.run.test(this.testing, ROTTER_KINDS.find((k) => k === kind) ?? 'shambler');
      print(`[horde] test switch: keeping ${this.testing} Rotters on the hill, no waves`);
    }
    // The camp's generator powers the beacon (not in the frame-rate test, which has no end).
    const gen = m.camp.find((c) => c.kind === 'generator');
    if (gen && this.testing <= 0) {
      this.horde.beacon = { x: gen.x, z: gen.z, hp: BEACON_HP, safe: false };
      this.state.SetAttribute('beaconAt', new Vector3(gen.x, TOP_Y, gen.z));
    }
    // Its own dice, so events don't change which way the waves come.
    this.nightRand = new Random(plan.seed + 7);
    const only = RunService.IsStudio() ? Workspace.GetAttribute('HordeEvent') : undefined;
    this.night = this.testing > 0 ? undefined : new NightRun(planNight(() => this.nightRand.NextNumber(), NIGHT_KINDS.find((k) => k === only)));
    const first = RunService.IsStudio() ? Workspace.GetAttribute('HordeWave') : undefined;
    if (typeIs(first, 'number')) this.run.skipTo(first);
    this.state.SetAttribute('hordeWaves', WAVES.size());
    this.state.SetAttribute('hordeWave', 0);
    this.publish(true);
  }

  clear(): void {
    this.horde = undefined;
    this.run = undefined;
    this.plan = undefined;
    this.folder?.Destroy();
    this.folder = undefined;
    this.sections = [];
    this.night = undefined;
    this.spot = undefined;
    this.nightIds = [];
    this.takeCrate?.();
    this.takeCrate = undefined;
    for (const f of fighters()) f.SetAttribute('Mending', undefined);
    this.lastPhase = '';
    this.leftAt = -1;
    this.aboard = false;
    this.darkAt = -1;
    this.beaconHitAt = -99;
    this.lastLives = -1;
    this.fenceDirty = true;
    this.kills = 0;
    for (const f of fighters()) f.SetAttribute('Rescued', undefined);
    this.flares.refill();
    for (const p of Players.GetPlayers()) p.SetAttribute('Flares', undefined);
    this.bossId = 0;
    for (const f of fighters()) f.SetAttribute('Gassed', undefined);
    for (const k of ['hordePhase', 'hordeWave', 'hordeWaves', 'hordeLeft', 'hordeHeld', 'hordeEnds', 'fenceUp', 'chopperLand', 'chopperLift', 'lives', 'fenceLooks', 'bossHp', 'bossName', 'bossFrom', 'beaconHp', 'beaconAt', 'beaconHit', 'hordeFrom', 'hordeEyes', 'night', 'nightOn', 'nightSide', 'nightAt', 'nightSoon'])
      this.state.SetAttribute(k, undefined);
    // Empty snapshot: clients drop every Rotter they are drawing.
    this.snap.FireAllClients(buffer.create(2));
  }

  // ---------------------------------------------------------------- the hilltop

  private buildFence(hill: Folder): void {
    // Tagged as a whole: bullets go through it, explosives burst on it (shared/ballistics.ts).
    const folder = new Instance('Folder');
    folder.Name = 'Fence';
    folder.Parent = hill;
    CollectionService.AddTag(folder, WIRE_TAG);
    const steel = Color3.fromRGB(176, 182, 186);
    const half = math.pi / FENCE_SECTIONS;
    const chord = 2 * FENCE_R * math.sin(half);
    const tall = 8;
    for (let i = 0; i < FENCE_SECTIONS; i++) {
      const s = fenceSection(i);
      const model = new Instance('Model');
      model.Name = `Fence${i}`;
      // Where the crowd will push it in: somewhere in the middle, low down.
      const hash = math.sin(i * 12.9898 + 78.233) * 43758.5453;
      const f = hash - math.floor(hash);
      const dent = new Vector2((f - 0.5) * chord * 0.6, -1 + ((f * 7.13) % 1) * 2.5);
      const y = TOP_Y;
      // Faces the middle; the sheet stops animals (and explosives), and isn't drawn.
      const upright = CFrame.lookAt(new Vector3(s.x, y + tall / 2 + 0.5, s.z), new Vector3(0, y + tall / 2 + 0.5, 0));
      const panel = part(model, new Vector3(chord, tall, 0.25), upright, steel, Enum.Material.SmoothPlastic);
      panel.Transparency = 1;
      // (Only counts once it is down and no longer solid.)
      panel.CanQuery = false;
      panel.CastShadow = false;
      panel.Name = 'Panel';
      const mesh: BasePart[] = [];
      const rel: CFrame[] = [];
      const wire = (size: Vector3, at: CFrame, material = Enum.Material.Metal) => {
        const w = part(model, size, upright.mul(at), steel, material, false);
        w.CanQuery = false;
        w.CastShadow = false;
        mesh.push(w);
        rel.push(at);
      };
      // Chain link: two sets of diagonal wires across the panel, clipped to its edges.
      const hw = chord / 2;
      const hh = tall / 2;
      const step = LINK * math.sqrt(2);
      for (const dir of [1, -1]) {
        // Lines v = dir * u + c, for c across the whole panel.
        for (let c = -hw - hh; c <= hw + hh; c += step) {
          // Where the line meets the panel's edges.
          let u0 = -hw;
          let u1 = hw;
          // v within [-hh, hh]: u within [(-hh - c) / dir, (hh - c) / dir].
          const a = (-hh - c) / dir;
          const b = (hh - c) / dir;
          u0 = math.max(u0, math.min(a, b));
          u1 = math.min(u1, math.max(a, b));
          if (u1 - u0 < 0.3) continue;
          // In short pieces only round the spot that will dent and tear (plan 3.04); long ones
          // elsewhere, which keeps the part count down for phones.
          const cuts: number[] = [u0];
          for (let u = u0 + LINK_PIECE / math.sqrt(2); u < u1 - 0.3; u += LINK_PIECE / math.sqrt(2)) {
            const v = dir * u + c;
            if ((u - dent.X) ** 2 + (v - dent.Y) ** 2 < DENT_ZONE * DENT_ZONE) cuts.push(u);
            else if (cuts.size() > 0 && (cuts[cuts.size() - 1] - dent.X) ** 2 + (dir * cuts[cuts.size() - 1] + c - dent.Y) ** 2 < DENT_ZONE * DENT_ZONE) cuts.push(u);
          }
          cuts.push(u1);
          for (let k = 0; k < cuts.size() - 1; k++) {
            const ua = cuts[k];
            const ub = cuts[k + 1];
            const p0 = new Vector3(ua, dir * ua + c, 0);
            const p1 = new Vector3(ub, dir * ub + c, 0);
            const mid = p0.add(p1).div(2);
            const len = p1.sub(p0).Magnitude;
            wire(new Vector3(len + 0.05, 0.09, 0.09), new CFrame(mid).mul(CFrame.Angles(0, 0, math.atan2(p1.Y - p0.Y, p1.X - p0.X))));
          }
        }
      }
      const links = mesh.size();
      // A top rail and a bottom tension wire.
      wire(new Vector3(chord, 0.32, 0.32), new CFrame(0, hh, 0));
      wire(new Vector3(chord, 0.12, 0.12), new CFrame(0, -hh + 0.1, 0));
      const posts: Part[] = [];
      for (const side of [-1, 1]) {
        const a = s.angle + side * half;
        const post = part(model, new Vector3(tall + 1.5, 0.6, 0.6), new CFrame(math.cos(a) * FENCE_R, y + (tall + 1.5) / 2, math.sin(a) * FENCE_R).mul(CFrame.Angles(0, 0, math.pi / 2)), steel, Enum.Material.Metal);
        post.Shape = Enum.PartType.Cylinder;
        posts.push(post);
      }
      model.Parent = folder;
      const art = this.fenceArt(model, upright, posts, y);
      if (art) {
        // The model shows it all: the plain wires go, and the posts only stand there to be bumped into.
        for (const w of mesh) w.Destroy();
        mesh.clear();
        rel.clear();
        for (const p of posts) {
          p.Transparency = 1;
          p.CastShadow = false;
        }
      }
      this.sections.push({ model, panel, mesh, rel, posts, upright, look: 3, links: art ? 0 : links, dent, art });
    }
  }

  /** One section's models, the whole one showing. Undefined (and the plain wires stay) until they are uploaded. */
  private fenceArt(model: Model, upright: CFrame, posts: Part[], y: number): Section['art'] {
    const looks = [3, 2, 1].mapFiltered((k) => placeArt(model, `fencewire${k}`, upright));
    const ends = posts.mapFiltered((p) => placeArt(model, 'fenceend', CFrame.lookAt(new Vector3(p.Position.X, y, p.Position.Z), new Vector3(0, y, 0))));
    const all = [...looks, ...ends];
    if (looks.size() < 3 || ends.size() < posts.size()) {
      for (const m of all) m.Destroy();
      return undefined;
    }
    for (const m of all)
      for (const d of m.GetDescendants())
        if (d.IsA('BasePart')) {
          d.CanCollide = false;
          d.CanQuery = false;
          d.CanTouch = false;
        }
    looks[1].Parent = undefined;
    looks[2].Parent = undefined;
    return { looks };
  }

  private buildPad(folder: Folder): void {
    const pad = part(folder, new Vector3(0.6, PAD_R * 2, PAD_R * 2), new CFrame(0, TOP_Y + 0.1, 0).mul(CFrame.Angles(0, 0, math.pi / 2)), Color3.fromRGB(78, 82, 84), Enum.Material.Concrete);
    pad.Shape = Enum.PartType.Cylinder;
    pad.Name = 'Helipad';
    const yellow = Color3.fromRGB(240, 194, 74);
    const made = placeArt(folder, 'helipad', new CFrame(0, TOP_Y, 0), { paint: yellow }) !== undefined;
    if (made) pad.Transparency = 1;
    if (!made) {
      // The painted ring and the H.
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * math.pi * 2;
        const r = PAD_R - 2.5;
        const dash = part(folder, new Vector3(3.2, 0.1, 0.8), CFrame.lookAt(new Vector3(math.cos(a) * r, TOP_Y + 0.45, math.sin(a) * r), new Vector3(0, TOP_Y + 0.45, 0)).mul(CFrame.Angles(0, math.pi / 2, 0)), yellow, Enum.Material.SmoothPlastic, false);
        dash.CanQuery = false;
      }
      for (const [size, x, z] of [
        [new Vector3(1.6, 0.1, 12), -4, 0],
        [new Vector3(1.6, 0.1, 12), 4, 0],
        [new Vector3(8, 0.1, 1.6), 0, 0],
      ] as [Vector3, number, number][]) {
        const p = part(folder, size, new CFrame(x, TOP_Y + 0.45, z), yellow, Enum.Material.SmoothPlastic, false);
        p.CanQuery = false;
      }
    }
    // Lamps round the pad's edge, red, so it can be found from anywhere on the hill.
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * math.pi * 2;
      const lamp = part(folder, new Vector3(0.8, 0.5, 0.8), new CFrame(math.cos(a) * (PAD_R + 0.5), TOP_Y + 0.5, math.sin(a) * (PAD_R + 0.5)), Color3.fromRGB(255, 70, 50), Enum.Material.Neon, false);
      lamp.CanQuery = false;
    }
  }

  /** Floodlights on poles just inside the fence, aimed out over the kill zone. */
  private buildLights(folder: Folder): void {
    const n = 8;
    for (let k = 0; k < n; k++) {
      const a = ((k + 0.25) / n) * math.pi * 2;
      const base = new Vector3(math.cos(a) * (FENCE_R - 5), TOP_Y, math.sin(a) * (FENCE_R - 5));
      const pole = part(folder, new Vector3(0.7, 18, 0.7), new CFrame(base.add(new Vector3(0, 9, 0))), Color3.fromRGB(70, 66, 60), Enum.Material.Metal);
      pole.Name = 'Floodlight';
      const out = new Vector3(math.cos(a), 0, math.sin(a));
      if (placeArt(folder, 'floodpole', CFrame.lookAt(base, base.add(out)))) pole.Transparency = 1;
      const head = base.add(new Vector3(0, 18, 0));
      const aim = head.add(out.mul(60)).sub(new Vector3(0, 24, 0));
      const lamp = part(folder, new Vector3(3, 1.6, 1.2), CFrame.lookAt(head, aim), Color3.fromRGB(255, 244, 214), Enum.Material.Neon, false);
      lamp.CanQuery = false;
      // Found by name on each client, to flicker when the fence near it falls (plan 4.09).
      lamp.Name = 'FloodLamp';
      const light = new Instance('SpotLight');
      light.Face = Enum.NormalId.Front;
      light.Angle = 75;
      light.Range = 90;
      light.Brightness = 4;
      light.Color = Color3.fromRGB(255, 240, 210);
      light.Shadows = false;
      light.Parent = lamp;
      // A second lamp on each pole lights the hilltop itself (playtest: it stayed dark).
      const inward = part(folder, new Vector3(2, 1.2, 1), CFrame.lookAt(head.sub(new Vector3(0, 1.4, 0)), new Vector3(0, TOP_Y, 0)), Color3.fromRGB(255, 236, 196), Enum.Material.Neon, false);
      inward.CanQuery = false;
      inward.Name = 'FloodLamp';
      const glow = new Instance('SpotLight');
      glow.Face = Enum.NormalId.Front;
      glow.Angle = 100;
      glow.Range = 70;
      glow.Brightness = 2.2;
      glow.Color = Color3.fromRGB(255, 226, 180);
      glow.Shadows = false;
      glow.Parent = inward;
    }
    // A warm wash over the pad.
    const over = part(folder, new Vector3(1, 1, 1), new CFrame(0, TOP_Y + 26, 0), Color3.fromRGB(0, 0, 0), Enum.Material.SmoothPlastic, false);
    over.Transparency = 1;
    over.Name = 'FloodWash';
    over.CanQuery = false;
    const wash = new Instance('PointLight');
    wash.Range = 60;
    wash.Brightness = 1.4;
    wash.Color = Color3.fromRGB(255, 220, 170);
    wash.Shadows = false;
    wash.Parent = over;
  }

  /** Lean, darken and finally drop the fence sections as they lose health. */
  /** Rotters downed this round. */
  private kills = 0;

  /** The round so far, for the balance log. */
  summary(): { wave: number; kills: number; fenceLost: number } {
    const h = this.horde;
    return { wave: this.run?.wave ?? 0, kills: this.kills, fenceLost: h ? FENCE_SECTIONS - h.standing() : 0 };
  }

  /** A section changed its look since fenceLooks was last published. */
  private fenceDirty = true;

  private showFence(): void {
    const h = this.horde;
    if (!h) return;
    for (let i = 0; i < this.sections.size(); i++) {
      const sec = this.sections[i];
      const left = h.fence[i] / FENCE_HP;
      const look = left <= 0 ? 0 : left < 0.34 ? 1 : left < 0.67 ? 2 : 3;
      if (look === sec.look) continue;
      sec.look = look;
      let at: CFrame;
      if (look === 0) {
        // Down: flat on the ground, fallen inward, and nothing stops anyone any more.
        at = sec.upright.mul(new CFrame(0, -4.2, -4.2)).mul(CFrame.Angles(math.rad(-86), 0, 0));
        sec.panel.CanCollide = false;
        // (The modelled posts are shared with the sections either side, so they stay standing.)
        if (!sec.art) sec.posts.forEach((p, k) => (p.CFrame = p.CFrame.mul(CFrame.Angles(0, 0, math.rad(k === 0 ? 18 : -14)))));
      } else {
        // Pushed in a little more each time, pivoting on its foot.
        const lean = (3 - look) * 8;
        at = sec.upright.mul(new CFrame(0, -4, 0)).mul(CFrame.Angles(math.rad(-lean), 0, 0)).mul(new CFrame(0, 4, 0));
      }
      sec.panel.CFrame = at;
      this.fenceDirty = true;
      if (sec.art) {
        // The version that suits: whole, dented, or torn (which is also the one that falls).
        sec.art.looks.forEach((m, k) => {
          const on = k === 3 - math.max(look, 1);
          if (on) m.PivotTo(at);
          m.Parent = on ? sec.model : undefined;
        });
        continue;
      }
      const tint = look === 3 ? Color3.fromRGB(176, 182, 186) : look === 2 ? Color3.fromRGB(150, 150, 146) : Color3.fromRGB(122, 112, 100);
      // Dented in where the crowd pushes (plan 3.04), then torn open there: the wire round the
      // hole curls in further and the middle of it is gone.
      const hurt = 3 - math.max(look, 1);
      const torn = look <= 1;
      const bent = sec.rel.map((r, k) => {
        const p = r.Position;
        const d2 = (p.X - sec.dent.X) ** 2 + (p.Y - sec.dent.Y) ** 2;
        const push = hurt > 0 ? DENT_DEPTH * (hurt / 2) * math.exp(-d2 / 10) + (torn ? 1.1 * math.exp(-d2 / 14) : 0) : 0;
        if (k < sec.links) sec.mesh[k].Transparency = torn && d2 < HOLE_R * HOLE_R ? 1 : 0;
        return new CFrame(0, 0, -push).mul(r);
      });
      Workspace.BulkMoveTo(sec.mesh, bent.map((r) => at.mul(r)), Enum.BulkMoveMode.FireCFrameChanged);
      for (const m of sec.mesh) m.Color = tint;
    }
  }

  // ---------------------------------------------------------------- events (pacing plan phase 4)

  /** Where `kind` would happen in the wave now starting. */
  private pickSpot(kind: NightKind): HordeMode['spot'] {
    const h = this.horde;
    const run = this.run;
    const plan = this.plan;
    if (!h || !run || !plan) return undefined;
    const rand = () => this.nightRand.NextNumber();
    if (kind === 'weak') {
      const trail = run.open[math.floor(rand() * run.open.size())];
      const section = weakSection(plan, trail, h.fence);
      if (section < 0) return undefined;
      const s = sectionSpot(section);
      return { side: sideOf(s.x, s.z), at: new Vector3(s.x, TOP_Y + 6, s.z), section, trail };
    }
    if (kind === 'drop') {
      const s = dropSpot(plan, run.open, rand);
      return { side: sideOf(s.x, s.z), at: new Vector3(s.x, s.y, s.z) };
    }
    if (kind === 'honker') {
      const s = honkerSpot(plan, run.open, rand);
      return s && { side: sideOf(s.x, s.z), at: new Vector3(s.x, s.y, s.z), trail: s.trail };
    }
    return { side: '' };
  }

  private stepNight(dt: number, h: Horde, run: HordeRun, anyoneUp: boolean): void {
    const night = this.night;
    if (!night) return;
    const busy = !anyoneUp || h.beaconShare() < NIGHT_CALM || this.hooks.lives() < this.livesAtWave || this.darkAt >= 0;
    let move = night.step(dt, run.phase, run.wave, busy);
    const kind = night.now;
    if (move === undefined && kind !== undefined && !night.warning) {
      // Done early?
      const left = this.nightIds.filter((id) => h.rotters.has(id)).size();
      if (kind === 'weak' && left === 0) {
        move = night.finish();
        this.hooks.say('The Brutes are down! The fence held.');
      } else if (kind === 'weak' && h.fence[this.spot?.section ?? 0] <= 0) move = night.finish();
      else if (kind === 'honker' && left === 0) {
        move = night.finish();
        this.hooks.say('The Honker is down! No more are coming from there.');
      }
    }
    if (move === 'warn' && kind !== undefined) this.startNight(kind, h, run);
    else if (move === 'start') {
      this.state.SetAttribute('nightOn', true);
      if (kind === 'honker' && this.spot?.at && this.spot.trail !== undefined) {
        const r = h.spawnPerched(this.spot.trail, this.spot.at.X, this.spot.at.Y, this.spot.at.Z);
        if (r) this.nightIds = [r.id];
      }
    } else if (move === 'end') this.endNight(h);
  }

  private startNight(kind: NightKind, h: Horde, run: HordeRun): void {
    // The place was picked as the wave began: the section may have fallen since.
    if (!this.spot || (this.spot.section !== undefined && h.fence[this.spot.section] <= 0)) this.spot = this.pickSpot(kind);
    const spot = this.spot;
    if (!spot) {
      this.night?.finish();
      return;
    }
    this.nightIds = [];
    run.ease(nightEase(kind, run.players));
    this.state.SetAttribute('nightSide', spot.side);
    // (Not where the Honker is: finding it is the job.)
    this.state.SetAttribute('nightAt', kind === 'honker' ? undefined : spot.at);
    this.state.SetAttribute('nightOn', false);
    this.state.SetAttribute('night', kind);
    if (kind === 'power') this.refillFlares();
    else if (kind === 'weak' && spot.trail !== undefined) {
      // They set off now, to be at the fence halfway through.
      for (let k = 0; k < weakBrutes(run.players); k++) {
        const r = h.spawn(spot.trail, 'brute', weakHealth(run.players), WEAK_SPEED, TEST_MAX);
        if (!r) continue;
        r.goal = spot.section ?? -1;
        this.nightIds.push(r.id);
      }
    } else if (kind === 'drop' && spot.at)
      this.takeCrate = this.hooks.drop(spot.at, DROP_FROM, 2, (by) => {
        this.takeCrate = undefined;
        h.mendBeacon(DROP_BEACON);
        this.refillFlares();
        this.hooks.say(`${by.DisplayName} got the supplies! Flares for everyone, and the beacon is stronger.`);
        if (this.night?.now === 'drop') {
          this.night.finish();
          this.endNight(h);
        }
      });
  }

  private endNight(h: Horde): void {
    // A Honker nobody found goes quiet and slips away.
    if (this.state.GetAttribute('night') === 'honker') for (const id of this.nightIds) h.rotters.delete(id);
    this.nightIds = [];
    this.takeCrate?.();
    this.takeCrate = undefined;
    this.spot = undefined;
    for (const k of ['night', 'nightOn', 'nightSide', 'nightAt', 'nightSoon']) this.state.SetAttribute(k, undefined);
  }

  // ---------------------------------------------------------------- every frame

  step(dt: number, live: boolean): void {
    const h = this.horde;
    const run = this.run;
    if (!h || !run) return;
    if (live) {
      const t0 = os.clock();
      run.players = this.playing();
      const boss = this.bossId !== 0 ? h.rotters.get(this.bossId) : undefined;
      if (this.anyoneDown()) run.trouble();
      const orders = run.step(dt, h.size(), boss && boss.hp / boss.maxHp);
      // The last waves' crowds climb over at about 9 to a section (and on through the rescue).
      h.pileLevels = run.wave > 0 && WAVES[math.min(run.wave, WAVES.size()) - 1].overTop ? 1 : PILE_LEVELS;
      for (const o of orders) {
        const r = h.spawn(o.trail, o.kind, o.hp, o.speed, this.testing > 0 || ROTTERS[o.kind].boss ? TEST_MAX : MAX_ALIVE);
        if (r && ROTTERS[o.kind].boss) {
          this.bossId = r.id;
          this.state.SetAttribute('bossFrom', new Vector3(r.x, r.y, r.z));
          this.hooks.say(`${ROTTERS[o.kind].name} is coming up the hill! Everyone on it!`);
        }
      }
      const targets: Target[] = [];
      const byId = new Map<number, Fighter>();
      for (const f of fighters()) {
        const root = f.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
        const hum = f.Character?.FindFirstChildOfClass('Humanoid');
        if (!root || !hum || hum.Health <= 0) continue;
        targets.push({ id: f.UserId, x: root.Position.X, y: root.Position.Y - 2.5, z: root.Position.Z });
        byId.set(f.UserId, f);
      }
      // The chopper has found the hill once it's down: the beacon has done its job.
      h.team = this.playing();
      if (h.beacon) h.beacon.safe = run.phase === 'landed' || run.phase === 'gone';
      const beaconWas = h.beaconShare();
      this.stepNight(dt, h, run, targets.size() > 0);
      const moves = h.step(dt, targets);
      for (const [id, f] of byId) {
        const share = h.mending.get(id);
        f.SetAttribute('Mending', share !== undefined ? math.floor(share * 20) / 20 : undefined);
      }
      if (h.beaconShare() < beaconWas) {
        this.beaconHitAt = os.clock();
        run.trouble();
      }
      for (const e of moves) {
        if (e.kind === 'bite') {
          const f = byId.get(e.target);
          const hum = f?.Character?.FindFirstChildOfClass('Humanoid');
          if (!f || !hum || hum.Health <= 0) continue;
          hum.Health = math.max(0, hum.Health - e.damage * harmShare(f));
          inCombat(f);
          // So the bitten player hears it.
          const bitten = Players.GetPlayerByUserId(e.target);
          if (bitten) this.act.FireClient(bitten, 'bite', e.by);
          // For the respawn card's "why" (UX audit K14).
          if (hum.Health <= 0) f.SetAttribute('FellHow', 'rotters');
        } else if (e.kind === 'pop') this.gas(new Vector3(e.x, e.y, e.z), byId, e.by);
        else if (e.kind === 'honk') this.act.FireAllClients('honk', e.by, new Vector3(e.x, e.y + 3, e.z));
        else if (e.kind === 'call') {
          this.act.FireAllClients('honk', e.by, new Vector3(e.x, e.y + 3, e.z), true);
          const w = WAVES[run.wave - 1];
          for (let k = 0; k < callSize(run.players) && !run.held(); k++) h.spawn(e.trail, k % 3 === 2 ? 'runner' : 'shambler', w.hp, w.speed);
        } else if (e.kind === 'charge') this.act.FireAllClients('charge', e.by);
        else if (e.kind === 'beacon') {
          if (e.band === 3) this.darkAt = os.clock();
          this.hooks.say(e.band === 1 ? 'The beacon is half gone! Get the Rotters off it.' : e.band === 2 ? 'The beacon is failing! Lose it and the hill is lost.' : 'The beacon has gone dark!');
        }
        else if (e.kind === 'spit') this.spit(e.by, new Vector3(e.x, e.y, e.z), new Vector3(e.tx, e.ty + 2.5, e.tz), e.target, byId);
        else if (e.kind === 'fenceDown') {
          run.trouble();
          this.hooks.say(h.standing() > 0 ? `The fence is down on one side! ${h.standing()} of ${FENCE_SECTIONS} sections left.` : 'The whole fence is down!');
        }
      }
      this.showFence();
      // Dark: a moment for the lights to die, then the round is lost.
      if (this.darkAt >= 0) {
        if (os.clock() - this.darkAt > 3) {
          this.hooks.beaconLost();
          return;
        }
      } else if (run.phase === 'gone') {
        // Lift-off: whoever is on the pad goes with it. The round ends a few seconds later, so
        // everyone sees it fly away (playtest: it ended the moment it left).
        if (this.leftAt < 0) {
          this.leftAt = os.clock();
          // Each player is rescued or not on their own (playtest: one on the pad saved everyone).
          let saved = 0;
          for (const f of fighters()) {
            if (f.GetAttribute('Spectating') === true || f.GetAttribute('InLobby') === true) continue;
            const t = targets.find((x) => x.id === f.UserId);
            const on = t !== undefined && onHelipad(t.x, t.y, t.z);
            f.SetAttribute('Rescued', on);
            if (on) saved++;
          }
          this.aboard = saved > 0;
          this.hooks.say(saved === 0 ? 'The chopper left without anyone!' : `Lift-off! ${saved} made it out.`);
        } else if (os.clock() - this.leftAt > 5) {
          this.hooks.rescued(this.aboard);
          return;
        }
      }
      this.stepCost += os.clock() - t0;
      this.steps++;
    }
    this.sendClock += dt;
    if (this.sendClock >= 1 / SNAPSHOT_HZ) {
      this.sendClock = 0;
      this.send();
      this.publish(false);
    }
    if (this.testing > 0) {
      this.statClock += dt;
      if (this.statClock >= 5) {
        const ms = this.steps > 0 ? (this.stepCost / this.steps) * 1000 : 0;
        print(`[horde] ${h.size()} Rotters, server step ${math.floor(ms * 100) / 100} ms, snapshot ${h.size() * BYTES + 2} bytes`);
        this.statClock = 0;
        this.stepCost = 0;
        this.steps = 0;
      }
    }
  }

  /** How many are playing, up or waiting to come back: waves grow with them. */
  private playing(): number {
    let n = 0;
    for (const f of fighters()) if (f.GetAttribute('Spectating') !== true && f.GetAttribute('InLobby') !== true) n++;
    return math.max(1, n);
  }

  /** Is anyone who's playing knocked out just now? */
  private anyoneDown(): boolean {
    return fighters().some((f) => {
      if (f.GetAttribute('Spectating') === true || f.GetAttribute('InLobby') === true) return false;
      return f.Character?.FindFirstChildOfClass('Humanoid')?.Health === 0;
    });
  }

  /** Tell everyone where the next wave comes from, for its signs (client/modes/nightwatch.ts). */
  private showSides(run: HordeRun): void {
    const plan = this.plan;
    if (!plan || this.testing > 0) return;
    const sides: string[] = [];
    const eyes: string[] = [];
    for (const t of run.open) {
      const spots = signSpots(plan, t);
      const mouth = trailMouth(plan, t);
      if (!mouth) continue;
      sides.push(sideOf(mouth.x, mouth.z));
      eyes.push(spots.map((p) => `${math.round(p.x)},${math.round(p.y)},${math.round(p.z)}`).join(';'));
    }
    this.state.SetAttribute('hordeEyes', eyes.join('/'));
    this.state.SetAttribute('hordeFrom', sides.join(','));
  }

  private publish(force: boolean): void {
    const run = this.run;
    const h = this.horde;
    if (!run || !h) return;
    const now = Workspace.GetServerTimeNow();
    if (force || run.phase !== this.lastPhase) {
      const was = this.lastPhase;
      this.lastPhase = run.phase;
      this.state.SetAttribute('hordePhase', run.phase);
      this.state.SetAttribute('hordeWave', run.wave);
      this.state.SetAttribute('hordeHeld', run.heldClean);
      this.state.SetAttribute('hordeEnds', now + math.max(0, run.timeLeft));
      if (run.phase === 'setup' || run.phase === 'break') this.showSides(run);
      if (run.phase === 'wave' || run.phase === 'setup') this.refillFlares();
      const due = run.phase === 'wave' ? this.night?.planned(run.wave) : undefined;
      if (due !== undefined) {
        this.livesAtWave = this.hooks.lives();
        // A crate still out there from the last one is finished with first.
        if (this.night?.finish()) this.endNight(h);
        this.spot = this.pickSpot(due);
        this.state.SetAttribute('nightSoon', `${due}:${this.spot?.side ?? ''}`);
      }
      // Holding a wave gives some of the beacon back.
      if (was === 'wave' && run.phase === 'break' && run.heldClean) h.mendBeacon(BEACON_MEND);
      if (run.phase === 'wave') this.hooks.say(run.wave === WAVES.size() ? `Last wave! They're coming up every trail.` : `Wave ${run.wave} of ${WAVES.size()}: Rotters on the trails!`);
      else if (run.phase === 'break' && was === 'wave')
        this.hooks.say(run.coasting() ? `Wave ${run.wave} held without a scratch! The next one is coming early.` : run.heldClean ? `Wave ${run.wave} held. Catch your breath.` : `Wave ${run.wave} is over, but a few are still climbing.`);
      else if (run.phase === 'inbound') {
        this.state.SetAttribute('chopperLand', now + run.timeLeft);
        this.hooks.say(run.heldClean ? 'The Old Boar is hurt! The chopper is on its way: hold on!' : 'The chopper is on its way: hold on!');
      } else if (run.phase === 'landed') {
        this.state.SetAttribute('chopperLift', now + run.timeLeft);
        this.hooks.hurryBack(PAD_RESPAWN);
        this.hooks.say('The chopper is down! Get to the pad!');
      }
    }
    // Kept in step while the match counts down (playtest: "First wave in 0:00").
    const ends = now + math.max(0, run.timeLeft);
    if (math.abs(ends - this.lastEnds) > 0.5) {
      this.lastEnds = ends;
      this.state.SetAttribute('hordeEnds', ends);
    }
    const lives = this.hooks.lives();
    if (this.lastLives >= 0 && lives < this.lastLives) {
      run.setBack();
      this.hooks.say(lives > 0 ? `Everyone's down! Back up in a moment: ${lives + 1} chances left.` : 'Everyone is down! Last chance: once more and the hill is lost.');
    }
    this.lastLives = lives;
    this.state.SetAttribute('lives', lives);
    this.state.SetAttribute('hordeLeft', h.size() + (run.phase === 'wave' ? run.left : 0));
    this.state.SetAttribute('fenceUp', h.standing());
    this.state.SetAttribute('beaconHp', h.beacon ? math.ceil(h.beaconShare() * 200) / 200 : undefined);
    this.state.SetAttribute('beaconHit', h.beacon !== undefined && os.clock() - this.beaconHitAt < 1);
    // The boss's health bar (5.09): its share left while it's on the hill.
    const boss = this.bossId !== 0 ? h.rotters.get(this.bossId) : undefined;
    if (!boss) this.bossId = 0;
    this.state.SetAttribute('bossHp', boss ? math.floor((boss.hp / boss.maxHp) * 1000) / 1000 : undefined);
    this.state.SetAttribute('bossName', boss ? ROTTERS[boss.kind].name : undefined);
    // Each section's look, 0 (down) to 3 (whole), for the minimap.
    if (this.fenceDirty) {
      this.fenceDirty = false;
      this.state.SetAttribute('fenceLooks', this.sections.map((s) => tostring(s.look)).join(''));
    }
  }

  /** Every Rotter in 11 bytes: id u16, x y z i16 in quarter studs, yaw u8, flags u8, health u8. */
  private send(): void {
    const h = this.horde;
    if (!h) return;
    const n = h.size();
    const b = buffer.create(2 + n * BYTES);
    buffer.writeu16(b, 0, n);
    let o = 2;
    const STATES = { climb: 0, fence: 1, inside: 2, chase: 3, return: 4, fly: 5, perch: 6 };
    for (const [, r] of h.rotters) {
      buffer.writeu16(b, o, r.id);
      buffer.writei16(b, o + 2, math.clamp(math.floor(r.x * 4 + 0.5), -32768, 32767));
      buffer.writei16(b, o + 4, math.clamp(math.floor(r.y * 4 + 0.5), -32768, 32767));
      buffer.writei16(b, o + 6, math.clamp(math.floor(r.z * 4 + 0.5), -32768, 32767));
      const turn = math.pi * 2;
      buffer.writeu8(b, o + 8, math.floor((((r.yaw % turn) + turn) % turn) / turn * 256) % 256);
      // +16: on the pile at the fence, or leaping it (the client plays the clamber); +32 flinching from a hit.
      buffer.writeu8(b, o + 9, (r.attacking ? 1 : 0) + STATES[r.state] * 2 + (r.lift > 0 && r.state !== 'perch' ? 16 : 0) + (r.flinch > 0 || r.stagger > 0 ? 32 : 0));
      buffer.writeu8(b, o + 10, math.clamp(math.floor((r.hp / r.maxHp) * 255), 0, 255));
      buffer.writeu8(b, o + 11, math.max(0, ROTTER_KINDS.indexOf(r.kind)));
      o += BYTES;
    }
    this.snap.FireAllClients(b);
  }

  /** How far the nearest Rotter is from (x, z), for picking where to come back. */
  nearest(x: number, z: number): number {
    let best = math.huge;
    if (this.horde) for (const [, r] of this.horde.rotters) best = math.min(best, math.sqrt((r.x - x) ** 2 + (r.z - z) ** 2));
    return best;
  }

  /** Someone is back on their feet at (x, z): give them room. */
  startle(x: number, z: number): void {
    this.horde?.startle(x, z);
  }

  // ---------------------------------------------------------------- shots (combat.ts asks)

  line(from: Vector3, dir: Vector3, reach: number, radius: number): { id: number; at: Vector3; dist: number; head: boolean }[] {
    const out: { id: number; at: Vector3; dist: number; head: boolean }[] = [];
    const h = this.horde;
    if (!h || reach <= 0) return out;
    // In the flat: where the line enters each Rotter's circle, then whether it is at body height there.
    const fx = dir.X;
    const fz = dir.Z;
    const flat = fx * fx + fz * fz;
    for (const [, r] of h.rotters) {
      const def = ROTTERS[r.kind];
      const rad = def.radius + radius;
      const ox = from.X - r.x;
      const oz = from.Z - r.z;
      let t: number;
      if (flat < 1e-6) {
        // Straight up or down.
        if (ox * ox + oz * oz > rad * rad) continue;
        t = dir.Y > 0 ? r.y - from.Y : from.Y - (r.y + def.height);
        if (t < 0) t = 0;
      } else {
        const b = ox * fx + oz * fz;
        const c = ox * ox + oz * oz - rad * rad;
        const disc = b * b - flat * c;
        if (disc < 0) continue;
        t = (-b - math.sqrt(disc)) / flat;
        if (t < 0) t = c <= 0 ? 0 : (-b + math.sqrt(disc)) / flat;
        if (t < 0) continue;
      }
      if (t > reach) continue;
      const y = from.Y + dir.Y * t;
      if (y < r.y - radius || y > r.y + def.height + radius) continue;
      out.push({ id: r.id, at: from.add(dir.mul(t)), dist: t, head: y > r.y + def.height - 1.3 });
    }
    out.sort((a, b) => a.dist < b.dist);
    return out;
  }

  /** `by` hit Rotter `id` for `amount`. Returns whether it landed. */
  hit(by: Fighter, id: number, amount: number, def: WeaponDef, at: Vector3, crit: boolean, mark: (ko: boolean, dealt: number) => void): boolean {
    const h = this.horde;
    const r = h?.rotters.get(id);
    if (!h || !r || amount <= 0) return false;
    // The supplies' upgrade counts against Rotters too.
    const full = amount * boostShare(by.GetAttribute(KIT_BOOST_ATTR));
    const dealt = math.min(full, r.hp);
    const pos = new Vector3(r.x, r.y + 2.5, r.z);
    const kind = r.kind;
    const ko = h.damage(id, full);
    mark(ko, dealt);
    this.hooks.tally(by, def.id, dealt, ko);
    if (ko) this.kills++;
    if (ko) {
      this.die.FireAllClients(id, pos, def.id, kind);
      this.hooks.killed(by);
      if (ROTTERS[kind].boss) {
        // Worth finishing off, though the chopper is already coming.
        const waiting = this.run?.phase === 'wave' || this.run?.phase === 'inbound';
        if (waiting) h.mendBeacon(BEACON_MEND);
        this.hooks.say(`${ROTTERS[kind].name} is down!${waiting ? ' The beacon burns brighter.' : ''}`);
      }
      // Shot, a Bloater still bursts: better far off than at your feet.
      if (ROTTERS[kind].pops) this.gas(pos, undefined, id);
    }
    return true;
  }

  /** The boss on the hill, if any (for its health bar). */
  private bossId = 0;

  /**
   * A Bloater's cloud at `at` (5.06): everyone in it is blinded and slowed for a few seconds (the
   * client draws both, from the "Gassed" attribute: the server time it clears) and takes a little.
   */
  private gas(at: Vector3, byId: Map<number, Fighter> | undefined, id: number): void {
    // Burst on its own: the clients still see it go.
    if (byId) this.die.FireAllClients(id, at, '', 'bloater');
    this.act.FireAllClients('pop', id, at);
    const clears = Workspace.GetServerTimeNow() + GAS_SECONDS;
    for (const f of fighters()) {
      const root = f.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      const hum = f.Character?.FindFirstChildOfClass('Humanoid');
      if (!root || !hum || hum.Health <= 0 || root.Position.sub(at).Magnitude > GAS_RADIUS) continue;
      f.SetAttribute('Gassed', clears);
      hum.Health = math.max(0, hum.Health - GAS_DAMAGE * harmShare(f));
      inCombat(f);
      if (hum.Health <= 0) f.SetAttribute('FellHow', 'rotters');
    }
  }

  /**
   * A Spitter's glob (5.08): it flies at where you stood; if you're still near there when it lands,
   * it hurts. Every client draws it from the HordeAct remote.
   */
  private spit(id: number, from: Vector3, to: Vector3, target: number, byId: Map<number, Fighter>): void {
    const flight = to.sub(from).Magnitude / SPIT_SPEED;
    this.act.FireAllClients('spit', id, from, to, flight);
    task.delay(flight, () => {
      if (!this.horde) return;
      const f = byId.get(target);
      const root = f?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      const hum = f?.Character?.FindFirstChildOfClass('Humanoid');
      if (!f || !root || !hum || hum.Health <= 0 || root.Position.sub(to).Magnitude > SPIT_HIT) return;
      hum.Health = math.max(0, hum.Health - SPIT_DAMAGE * harmShare(f));
      inCombat(f);
      if (hum.Health <= 0) f.SetAttribute('FellHow', 'rotters');
    });
  }

  /** A blast at `at`: every Rotter in reach takes its share. Returns whether any did. */
  blast(by: Fighter, at: Vector3, def: WeaponDef, mark: (ko: boolean, dealt: number, where: Vector3) => void): boolean {
    const h = this.horde;
    if (!h || def.splashRadius <= 0) return false;
    let any = false;
    const struck: [number, number, Vector3][] = [];
    for (const [, r] of h.rotters) {
      const middle = new Vector3(r.x, r.y + 2.4, r.z);
      const d = middle.sub(at).Magnitude;
      if (d >= def.splashRadius + ROTTERS[r.kind].radius) continue;
      const dmg = splashAt(def, math.max(0, d - ROTTERS[r.kind].radius));
      if (dmg > 0) struck.push([r.id, dmg, middle]);
    }
    for (const [id, dmg, where] of struck) if (this.hit(by, id, dmg, def, where, false, (ko, dealt) => mark(ko, dealt, where))) any = true;
    return any;
  }
}
