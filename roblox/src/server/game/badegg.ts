import { Workspace } from '@rbxts/services';
import {
  BOOM_POINTS, BadEgg, DEFUSE_POINTS, DEFUSE_SECONDS, PLANT_POINTS, PLANT_SECONDS,
  type BadEggEvent, type Body, type RoundEnd,
} from 'shared/badegg';
import { cityHeight, nearestOpen } from 'shared/city';
import { ABILITY_UNTIL } from 'shared/abilities';
import { CARRYING_ATTR } from 'shared/flag';
import type { FarmPlan } from 'shared/mapgen';
import type { MatchPlayer } from 'shared/match';
import type { MomentKind } from 'shared/moments';
import type { Rng } from 'shared/rng';
import { WEARS_EGG } from 'shared/roll';
import { fighterById, fighters, isAI, type Fighter } from 'shared/roster';
import { clearAsks } from './asks';
import { rolling } from './roll';

/**
 * Bad Egg on the server: where everyone is goes into the rules (shared/badegg.ts), and what comes
 * out goes to every screen as MatchState attributes:
 *   badStage (ready, live, planted, over), badRound, badAttack (the attacking team),
 *   badEgg (none, carried, dropped, planted, defused, blown), badCarrier (UserId), badPos, badSite,
 *   badWork (plant, defuse), badWorker, badWorkAt (server time it began), badWorkFor (seconds it takes),
 *   badAt (server time this stage ends), badWon (team) and badHow (wipe, boom, defused, time)
 * and the egg itself as a part: on the carrier's back, or on the ground.
 */
/** Slower than this across the ground is standing still. */
const STILL = 3;
/** Seconds after a shot before hands are free to plant or defuse. */
const AFTER_SHOT = 0.35;
const EGG_COLOR = Color3.fromRGB(122, 168, 62);

export interface BadEggHooks {
  broadcast: (text: string) => void;
  /** When an animal last fired (os.clock). */
  fired: (f: Fighter) => number;
  moment: (f: Fighter, kind: MomentKind) => void;
  won: (team: number, by: number, how: RoundEnd, attackers: number) => void;
  /** Objective points for somebody. */
  points: (f: Fighter, n: number) => void;
  /** The pause is over: set up the next round. */
  next: () => void;
  /** The get-ready is over. */
  go: () => void;
  /** The egg went off here. */
  boom: (at: Vector3) => void;
}

export class BadEggMode {
  rules?: BadEgg;
  private part?: BasePart;
  private weld?: WeldConstraint;
  private wornBy?: Model;

  constructor(
    private readonly state: Instance,
    private readonly hooks: BadEggHooks,
  ) {}

  active(): boolean {
    return this.rules !== undefined;
  }

  /** Waiting for GO, in this mode. */
  ready(): boolean {
    return this.rules?.stage === 'ready';
  }

  /** A round is being played. */
  fighting(): boolean {
    return this.rules?.stage === 'live' || this.rules?.stage === 'planted';
  }

  /** Which end of the city `team` starts at: 0 the attackers', 1 the defenders'. */
  end(team: number): number {
    return this.rules?.attacking(team) ? 0 : 1;
  }

  clock(): number {
    const t = this.rules?.timeLeft ?? 0;
    return t === math.huge ? 0 : math.max(0, t);
  }

  setup(plan: FarmPlan, rng: Rng): void {
    this.rules = new BadEgg(rng, plan.city?.sites ?? [], (x, y, z) => {
      const [nx, nz] = nearestOpen(x, z);
      // On a balcony it stays up there: people can walk to it.
      const floor = cityHeight(nx, nz);
      const moved = math.abs(nx - x) + math.abs(nz - z) > 0.1;
      return [nx, moved ? floor + 3 : math.max(floor + 1, y), nz];
    });
    this.begin();
  }

  clear(): void {
    this.rules = undefined;
    this.drop();
    this.part?.Destroy();
    this.part = undefined;
    for (const k of ['badStage', 'badRound', 'badAttack', 'badEgg', 'badCarrier', 'badPos', 'badSite', 'badWork', 'badWorker', 'badWorkAt', 'badWorkFor', 'badAt', 'badWon', 'badHow'])
      this.state.SetAttribute(k, undefined);
  }

  begin(): void {
    this.rules?.begin();
    clearAsks();
    this.drop();
    this.part?.Destroy();
    this.part = undefined;
    this.state.SetAttribute('badWon', undefined);
    this.state.SetAttribute('badHow', undefined);
    this.publish();
  }

  go(seat: (f: Fighter) => MatchPlayer | undefined): void {
    if (!this.rules) return;
    this.tell(this.rules.go(this.standing(seat)));
    this.publish();
  }

  step(dt: number, seat: (f: Fighter) => MatchPlayer | undefined): void {
    const r = this.rules;
    if (!r) return;
    const was = r.stage;
    const events = r.step(dt, this.standing(seat));
    if (events.size() > 0 || r.stage !== was) {
      this.publish();
      this.tell(events);
    }
    if (r.stage === 'ready' && r.timeLeft <= 0) this.hooks.go();
    this.place();
  }

  /** Everyone still in this round, as the rules want to know it. */
  private standing(seat: (f: Fighter) => MatchPlayer | undefined): Body[] {
    const out: Body[] = [];
    const now = Workspace.GetServerTimeNow();
    for (const f of fighters()) {
      const mp = seat(f);
      if (!mp || !mp.alive) continue;
      const body = f.Character;
      const root = body?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      const hum = body?.FindFirstChildOfClass('Humanoid');
      // (A body still being made at the start of a round counts as in, where it will be.)
      if (!body || !root || !hum) {
        if (this.ready()) out.push({ id: f.UserId, team: mp.team, person: !isAI(f), x: 0, y: 0, z: 0, still: false, busy: true });
        continue;
      }
      if (hum.Health <= 0) continue;
      const v = root.AssemblyLinearVelocity;
      const power = body.GetAttribute(ABILITY_UNTIL);
      const p = root.Position;
      out.push({
        id: f.UserId,
        team: mp.team,
        person: !isAI(f),
        x: p.X,
        y: p.Y,
        z: p.Z,
        still: new Vector3(v.X, 0, v.Z).Magnitude < STILL && math.abs(v.Y) < STILL,
        busy: os.clock() - this.hooks.fired(f) < AFTER_SHOT || rolling(body) || (typeIs(power, 'number') && now < power),
      });
    }
    return out;
  }

  private tell(events: BadEggEvent[]): void {
    for (const e of events) {
      const who = e.kind === 'next' ? undefined : fighterById(e.player);
      const name = who?.DisplayName ?? 'Someone';
      if (e.kind === 'dropped') this.hooks.broadcast(`${name} dropped the stink egg!`);
      else if (e.kind === 'taken') this.hooks.broadcast(`${name} picked up the stink egg.`);
      else if (e.kind === 'planted') {
        this.hooks.broadcast(`${name} set the stink egg at ${e.site}!`);
        if (who) {
          bump(who, 'EggPlays');
          this.hooks.points(who, PLANT_POINTS);
        }
      } else if (e.kind === 'won') {
        this.state.SetAttribute('badWon', e.team);
        this.state.SetAttribute('badHow', e.how);
        if (e.how === 'defused' && who) {
          this.hooks.broadcast(`${name} made the stink egg safe!`);
          bump(who, 'EggPlays');
          this.hooks.points(who, DEFUSE_POINTS);
          this.hooks.moment(who, 'capture');
        } else this.hooks.broadcast(HOW[e.how]);
        const egg = this.rules?.egg;
        if (e.how === 'boom' && egg) this.hooks.boom(new Vector3(egg.x, egg.y, egg.z));
        if (e.how === 'boom' && who) this.hooks.points(who, BOOM_POINTS);
        this.hooks.won(e.team, e.player, e.how, this.rules?.attackers ?? 0);
      } else if (e.kind === 'next') this.hooks.next();
    }
  }

  private publish(): void {
    const r = this.rules;
    if (!r) return;
    const s = this.state;
    const now = Workspace.GetServerTimeNow();
    s.SetAttribute('badRound', r.round);
    s.SetAttribute('badAttack', r.attackers);
    s.SetAttribute('badAt', now + this.clock());
    s.SetAttribute('badCarrier', r.egg.carrier);
    s.SetAttribute('badSite', r.egg.site);
    s.SetAttribute('badEgg', r.egg.state);
    s.SetAttribute('badWorker', r.work?.who);
    s.SetAttribute('badWorkAt', r.work ? now - r.work.done : undefined);
    s.SetAttribute('badWorkFor', r.work ? (r.work.kind === 'plant' ? PLANT_SECONDS : DEFUSE_SECONDS) : undefined);
    s.SetAttribute('badWork', r.work?.kind);
    s.SetAttribute('badStage', r.stage);
    for (const f of fighters()) {
      const has = r.egg.state === 'carried' && f.UserId === r.egg.carrier;
      const was = f.GetAttribute(CARRYING_ATTR) === true;
      if (has !== was) f.SetAttribute(CARRYING_ATTR, has ? true : undefined);
    }
  }

  /** The egg itself: on a back, on the ground, or nowhere. */
  private place(): void {
    const r = this.rules;
    if (!r) return;
    const e = r.egg;
    if (e.state === 'none' || e.state === 'blown') {
      this.drop();
      this.part?.Destroy();
      this.part = undefined;
      return;
    }
    const egg = (this.part ??= makeEgg());
    if (e.state === 'carried') {
      const body = fighterById(e.carrier)?.Character;
      const root = body?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (!body || !root || this.wornBy === body) return;
      this.drop();
      // High on the back, clear of the shoulders.
      egg.CFrame = root.CFrame.mul(new CFrame(0, 1.2, 1.9));
      egg.Anchored = false;
      const weld = new Instance('WeldConstraint');
      weld.Part0 = root;
      weld.Part1 = egg;
      weld.Parent = egg;
      this.weld = weld;
      this.wornBy = body;
      body.SetAttribute(WEARS_EGG, true);
      return;
    }
    if (this.wornBy || !egg.Anchored) this.drop();
    const floor = e.state === 'dropped' ? e.y - 1.6 : e.y + 1.5;
    egg.CFrame = new CFrame(e.x, floor, e.z);
    const pos = this.state.GetAttribute('badPos');
    if (!typeIs(pos, 'Vector3') || pos.sub(egg.Position).Magnitude > 0.05) this.state.SetAttribute('badPos', egg.Position);
  }

  private drop(): void {
    this.weld?.Destroy();
    this.weld = undefined;
    this.wornBy?.SetAttribute(WEARS_EGG, undefined);
    this.wornBy = undefined;
    if (this.part) this.part.Anchored = true;
  }
}

const HOW: Record<RoundEnd, string> = {
  wipe: 'A whole team is out!',
  boom: 'The stink egg went off!',
  defused: 'The stink egg is safe!',
  time: 'Out of time: the stink egg was never set.',
};

function makeEgg(): BasePart {
  const egg = new Instance('Part');
  egg.Name = 'StinkEgg';
  egg.Shape = Enum.PartType.Ball;
  egg.Size = new Vector3(2.2, 2.2, 2.2);
  egg.Anchored = true;
  egg.CanCollide = false;
  egg.CanQuery = false;
  egg.CanTouch = false;
  egg.Massless = true;
  egg.Material = Enum.Material.SmoothPlastic;
  egg.Color = EGG_COLOR;
  const mesh = new Instance('SpecialMesh');
  mesh.MeshType = Enum.MeshType.Sphere;
  mesh.Scale = new Vector3(1, 1.3, 1);
  mesh.Parent = egg;
  egg.Parent = Workspace;
  return egg;
}

function bump(f: Fighter, key: string): void {
  const v = f.GetAttribute(key);
  f.SetAttribute(key, (typeIs(v, 'number') ? v : 0) + 1);
}
