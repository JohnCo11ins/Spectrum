import { RunService, Workspace } from '@rbxts/services';
import { Horde, HordeRun, ROTTERS, WAVES, FENCE_HP, MAX_ALIVE, type Target } from 'shared/horde';
import { heightAt, type FarmPlan } from 'shared/mapgen';
import { FENCE_R, FENCE_SECTIONS, PAD_R, TOP_Y, fenceSection } from 'shared/mountain';
import { remote } from 'shared/net';
import { fighters, type Fighter } from 'shared/roster';
import { splashAt, type WeaponDef } from 'shared/weapons';
import { inCombat, type HordeTargets } from './combat';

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
 * the phase ends), fenceUp (sections standing), chopperLand (server time it touches down),
 * chopperLift (server time it lifts off).
 *
 * Studio: the Workspace attribute HordeTest = N keeps N Rotters on the hill with no waves (the
 * frame-rate test), and prints how many there are and what they cost the server every 5 seconds.
 */
const SNAPSHOT_HZ = 10;
/** Bytes per Rotter in a snapshot: id, x, y, z, yaw, flags, health. */
const BYTES = 11;
/** The test switch's ceiling. */
const TEST_MAX = 400;

export interface HordeHooks {
  /** Credit `by` with a Rotter. */
  killed: (by: Fighter) => void;
  /** The chopper lifted off with everyone. */
  rescued: () => void;
  /** Say something to everyone (the feed and the announcer line). */
  say: (text: string) => void;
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
  panel: Part;
  posts: Part[];
  /** The panel standing, for putting it back and leaning it. */
  upright: CFrame;
  /** 3 whole, 2 dented, 1 torn, 0 down: the look last shown. */
  look: number;
}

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
  private readonly snap = remote('Horde');
  private readonly die = remote('HordeDie');

  constructor(
    private readonly state: Instance,
    private readonly hooks: HordeHooks,
  ) {}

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
    const test = RunService.IsStudio() ? Workspace.GetAttribute('HordeTest') : undefined;
    this.testing = typeIs(test, 'number') && test > 0 ? math.min(math.floor(test), TEST_MAX) : 0;
    if (this.testing > 0) {
      this.run.test(this.testing);
      print(`[horde] test switch: keeping ${this.testing} Rotters on the hill, no waves`);
    }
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
    this.lastPhase = '';
    for (const k of ['hordePhase', 'hordeWave', 'hordeWaves', 'hordeLeft', 'hordeEnds', 'fenceUp', 'chopperLand', 'chopperLift'])
      this.state.SetAttribute(k, undefined);
    // Empty snapshot: clients drop every Rotter they are drawing.
    this.snap.FireAllClients(buffer.create(2));
  }

  // ---------------------------------------------------------------- the hilltop

  private buildFence(folder: Folder): void {
    const steel = Color3.fromRGB(150, 156, 160);
    const half = math.pi / FENCE_SECTIONS;
    const chord = 2 * FENCE_R * math.sin(half);
    for (let i = 0; i < FENCE_SECTIONS; i++) {
      const s = fenceSection(i);
      const model = new Instance('Model');
      model.Name = `Fence${i}`;
      const y = TOP_Y;
      // The panel: chain-link stands in as a see-through steel sheet. Shots pass through it.
      const facing = CFrame.lookAt(new Vector3(s.x, y + 4.5, s.z), new Vector3(0, y + 4.5, 0));
      const upright = facing;
      const panel = part(model, new Vector3(chord, 8, 0.25), upright, steel, Enum.Material.DiamondPlate);
      panel.Transparency = 0.45;
      panel.CanQuery = false;
      panel.CastShadow = false;
      panel.Name = 'Panel';
      // A top rail, and a post at each end of the section.
      const rail = part(model, new Vector3(chord, 0.35, 0.35), upright.mul(new CFrame(0, 4.1, 0)), steel, Enum.Material.Metal);
      rail.CanQuery = false;
      const posts: Part[] = [];
      for (const side of [-1, 1]) {
        const a = s.angle + side * half;
        const post = part(model, new Vector3(9.5, 0.6, 0.6), new CFrame(math.cos(a) * FENCE_R, y + 4.6, math.sin(a) * FENCE_R).mul(CFrame.Angles(0, 0, math.pi / 2)), steel, Enum.Material.Metal);
        post.Shape = Enum.PartType.Cylinder;
        posts.push(post);
      }
      model.Parent = folder;
      this.sections.push({ model, panel, posts, upright, look: 3 });
    }
  }

  private buildPad(folder: Folder): void {
    const pad = part(folder, new Vector3(0.6, PAD_R * 2, PAD_R * 2), new CFrame(0, TOP_Y + 0.1, 0).mul(CFrame.Angles(0, 0, math.pi / 2)), Color3.fromRGB(78, 82, 84), Enum.Material.Concrete);
    pad.Shape = Enum.PartType.Cylinder;
    pad.Name = 'Helipad';
    const yellow = Color3.fromRGB(240, 194, 74);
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
      const head = base.add(new Vector3(0, 18, 0));
      const aim = head.add(out.mul(60)).sub(new Vector3(0, 24, 0));
      const lamp = part(folder, new Vector3(3, 1.6, 1.2), CFrame.lookAt(head, aim), Color3.fromRGB(255, 244, 214), Enum.Material.Neon, false);
      const light = new Instance('SpotLight');
      light.Face = Enum.NormalId.Front;
      light.Angle = 75;
      light.Range = 90;
      light.Brightness = 4;
      light.Color = Color3.fromRGB(255, 240, 210);
      light.Shadows = false;
      light.Parent = lamp;
    }
  }

  /** Lean, darken and finally drop the fence sections as they lose health. */
  private showFence(): void {
    const h = this.horde;
    if (!h) return;
    for (let i = 0; i < this.sections.size(); i++) {
      const sec = this.sections[i];
      const left = h.fence[i] / FENCE_HP;
      const look = left <= 0 ? 0 : left < 0.34 ? 1 : left < 0.67 ? 2 : 3;
      if (look === sec.look) continue;
      sec.look = look;
      if (look === 0) {
        // Down: flat on the ground, inward, and nothing stops anyone any more.
        sec.panel.CFrame = sec.upright.mul(new CFrame(0, -4.2, -4)).mul(CFrame.Angles(math.rad(-84), 0, 0));
        sec.panel.CanCollide = false;
        sec.panel.Color = Color3.fromRGB(96, 98, 100);
        for (const p of sec.model.GetChildren()) if (p.IsA('BasePart') && p !== sec.panel && !sec.posts.includes(p as Part)) p.Destroy();
        sec.posts.forEach((p, k) => (p.CFrame = p.CFrame.mul(CFrame.Angles(0, 0, math.rad(k === 0 ? 18 : -14)))));
      } else {
        // Pushed in a little more each time.
        const lean = (3 - look) * 7;
        sec.panel.CFrame = sec.upright.mul(new CFrame(0, -4, 0)).mul(CFrame.Angles(math.rad(-lean), 0, 0)).mul(new CFrame(0, 4, 0));
        sec.panel.Color = look === 2 ? Color3.fromRGB(132, 136, 138) : Color3.fromRGB(112, 110, 104);
      }
    }
  }

  // ---------------------------------------------------------------- every frame

  step(dt: number, live: boolean): void {
    const h = this.horde;
    const run = this.run;
    if (!h || !run) return;
    if (live) {
      const t0 = os.clock();
      const orders = run.step(dt, h.size());
      for (const o of orders) h.spawn(o.trail, 'shambler', o.hp, o.speed, this.testing > 0 ? TEST_MAX : MAX_ALIVE);
      const targets: Target[] = [];
      const byId = new Map<number, Fighter>();
      for (const f of fighters()) {
        const root = f.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
        const hum = f.Character?.FindFirstChildOfClass('Humanoid');
        if (!root || !hum || hum.Health <= 0) continue;
        targets.push({ id: f.UserId, x: root.Position.X, y: root.Position.Y - 2.5, z: root.Position.Z });
        byId.set(f.UserId, f);
      }
      for (const e of h.step(dt, targets)) {
        if (e.kind === 'bite') {
          const f = byId.get(e.target);
          const hum = f?.Character?.FindFirstChildOfClass('Humanoid');
          if (!f || !hum || hum.Health <= 0) continue;
          hum.Health = math.max(0, hum.Health - e.damage);
          inCombat(f);
          // For the respawn card's "why" (UX audit K14).
          if (hum.Health <= 0) f.SetAttribute('FellHow', 'rotters');
        } else if (e.kind === 'fenceDown') this.hooks.say(h.standing() > 0 ? `The fence is down on one side! ${h.standing()} of ${FENCE_SECTIONS} sections left.` : 'The whole fence is down!');
      }
      this.showFence();
      if (run.phase === 'gone') {
        this.hooks.rescued();
        return;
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

  /** The round's state for the HUD and the chopper, as attributes. */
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
      this.state.SetAttribute('hordeEnds', now + math.max(0, run.timeLeft));
      if (run.phase === 'wave') this.hooks.say(run.wave === WAVES.size() ? `Last wave! They're coming up every trail.` : `Wave ${run.wave} of ${WAVES.size()}: Rotters on the trails!`);
      else if (run.phase === 'break' && was === 'wave') this.hooks.say(`Wave ${run.wave} held. Catch your breath.`);
      else if (run.phase === 'inbound') {
        this.state.SetAttribute('chopperLand', now + run.timeLeft);
        this.hooks.say('Radio: "Chopper inbound! Hold the pad!"');
      } else if (run.phase === 'landed') {
        this.state.SetAttribute('chopperLift', now + run.timeLeft);
        this.hooks.say('The chopper is down! Get to the pad!');
      }
    }
    this.state.SetAttribute('hordeLeft', h.size() + (run.phase === 'wave' ? run.left : 0));
    this.state.SetAttribute('fenceUp', h.standing());
  }

  /** Every Rotter in 11 bytes: id u16, x y z i16 in quarter studs, yaw u8, flags u8, health u8. */
  private send(): void {
    const h = this.horde;
    if (!h) return;
    const n = h.size();
    const b = buffer.create(2 + n * BYTES);
    buffer.writeu16(b, 0, n);
    let o = 2;
    const STATES = { climb: 0, fence: 1, inside: 2, chase: 3, return: 4 };
    for (const [, r] of h.rotters) {
      buffer.writeu16(b, o, r.id);
      buffer.writei16(b, o + 2, math.clamp(math.floor(r.x * 4 + 0.5), -32768, 32767));
      buffer.writei16(b, o + 4, math.clamp(math.floor(r.y * 4 + 0.5), -32768, 32767));
      buffer.writei16(b, o + 6, math.clamp(math.floor(r.z * 4 + 0.5), -32768, 32767));
      const turn = math.pi * 2;
      buffer.writeu8(b, o + 8, math.floor((((r.yaw % turn) + turn) % turn) / turn * 256) % 256);
      buffer.writeu8(b, o + 9, (r.attacking ? 1 : 0) + STATES[r.state] * 2);
      buffer.writeu8(b, o + 10, math.clamp(math.floor((r.hp / r.maxHp) * 255), 0, 255));
      o += BYTES;
    }
    this.snap.FireAllClients(b);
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
    const dealt = math.min(amount, r.hp);
    const pos = new Vector3(r.x, r.y + 2.5, r.z);
    const ko = h.damage(id, amount);
    mark(ko, dealt);
    if (ko) {
      this.die.FireAllClients(id, pos, def.id);
      this.hooks.killed(by);
    }
    return true;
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
