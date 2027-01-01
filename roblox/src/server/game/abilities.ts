import { Debris, Workspace } from '@rbxts/services';
import {
  ABILITIES, ABILITY_AT, ABILITY_READY, ABILITY_SLACK, ABILITY_UNTIL, CARRY_SHARE, MUD, MUD_GAP, MUD_RADIUS, MUD_RUSH, MUD_SECONDS,
  RUSH_KNOCK, RUSH_REACH, VANISH_UNTIL, abilityReady, rushThrow,
} from 'shared/abilities';
import { ANIMALS } from 'shared/animals';
import { CARRYING_ATTR } from 'shared/flag';
import { STREET_RUSH, WEARS_EGG } from 'shared/roll';
import { remote } from 'shared/net';
import { asFighter, bodies, fighters, type Fighter } from 'shared/roster';
import { isWeaponId, type WeaponId } from 'shared/weapons';
import { animalOf } from './characters';
import type { Combat } from './combat';
import { allow, finiteVector } from './limits';
import { clearCircles, layCircle } from './sanctuary';

/**
 * The server's side of the heroes' abilities (AAA audit 5.1 to 5.6). One way in for players and AI
 * animals alike: `use` checks that the animal is up and its wait is over, stamps the character so
 * every screen can draw it and count it down, and starts whatever it does to others. Moving the
 * body is the owner's job: the player's own screen, or the AI animal's brain.
 */
interface Rush {
  who: Fighter;
  body: Model;
  ends: number;
  /** Everyone already knocked aside: once each. */
  struck: Set<Fighter>;
  lastMud?: Vector3;
}

export class Abilities {
  private readonly rushes: Rush[] = [];
  private readonly mud: Folder;

  constructor(private readonly combat: Combat) {
    this.mud = new Instance('Folder');
    this.mud.Name = MUD;
    this.mud.Parent = Workspace;
    remote('Ability').OnServerEvent.Connect((player, dir, weapon) => {
      if (!allow(player, 'Ability', 3, 4)) return;
      this.use(asFighter(player), typeIs(dir, 'Vector3') && finiteVector(dir) ? dir : undefined, isWeaponId(weapon) ? weapon : undefined);
    });
  }

  ready(who: Fighter): boolean {
    const at = who.Character?.GetAttribute(ABILITY_READY);
    return abilityReady(Workspace.GetServerTimeNow(), typeIs(at, 'number') ? at : undefined);
  }

  /** Use `who`'s ability if they may. `weapon` is the one in hand, for Quick Draw. */
  use(who: Fighter, dir?: Vector3, weapon?: WeaponId): boolean {
    const body = who.Character;
    const root = body?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const hum = body?.FindFirstChildOfClass('Humanoid');
    if (!body || !root || !hum || hum.Health <= 0) return false;
    const now = Workspace.GetServerTimeNow();
    const at = body.GetAttribute(ABILITY_READY);
    if (!abilityReady(now, typeIs(at, 'number') ? at : undefined, ABILITY_SLACK)) return false;
    const def = ABILITIES[animalOf(who)];
    // Nobody carries the stink egg in unseen (Bad Egg).
    if (def.id === 'vanish' && body.GetAttribute(WEARS_EGG) === true) return false;
    if (def.id === 'quickDraw') {
      if (!weapon || !this.combat.quickDraw(who, weapon, def.seconds)) return false;
    } else if (def.id === 'barnDoor') this.combat.doors.raise(who, root, def.seconds);
    else if (def.id === 'vanish') body.SetAttribute(VANISH_UNTIL, now + def.seconds);
    else if (def.id === 'sanctuary') {
      if (!layCircle(who, root, def.seconds, (f) => this.combat.sameSide(who, f))) return false;
    } else if (def.id === 'mudRush') {
      const share = who.GetAttribute(CARRYING_ATTR) === true ? CARRY_SHARE : 1;
      this.rushes.push({ who, body, ends: os.clock() + def.seconds * share * (this.combat.onFoot() ? STREET_RUSH : 1), struck: new Set() });
    }
    body.SetAttribute(ABILITY_UNTIL, now + def.seconds);
    body.SetAttribute(ABILITY_READY, now + def.cooldown);
    // Last: every screen plays the effect when this one changes.
    body.SetAttribute(ABILITY_AT, now);
    if (dir) body.SetAttribute('AbilityDir', dir);
    return true;
  }

  /** The current use is over before its time (the door broke, or was put away). */
  ended(who: Fighter): void {
    who.Character?.SetAttribute(ABILITY_UNTIL, undefined);
  }

  step(): void {
    const now = os.clock();
    for (let i = this.rushes.size() - 1; i >= 0; i--) {
      const r = this.rushes[i];
      const root = r.body.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      const hum = r.body.FindFirstChildOfClass('Humanoid');
      if (now >= r.ends || !root || !hum || hum.Health <= 0 || r.who.Character !== r.body) {
        this.rushes.remove(i);
        continue;
      }
      this.shove(r, root);
      this.spill(r, root);
    }
  }

  /** Enemies close in front of a rush are thrown to their side of it. */
  private shove(r: Rush, root: BasePart): void {
    const v = root.AssemblyLinearVelocity;
    const flat = new Vector3(v.X, 0, v.Z);
    // Stopped against a wall: nothing left to shove with.
    if (flat.Magnitude < 22) return;
    const way = flat.Unit;
    for (const f of fighters()) {
      if (f === r.who || r.struck.has(f) || !this.combat.mayHurt(r.who, f)) continue;
      const at = f.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      const hum = f.Character?.FindFirstChildOfClass('Humanoid');
      if (!at || !hum || hum.Health <= 0) continue;
      const to = at.Position.sub(root.Position);
      if (math.abs(to.Y) > 6 || new Vector3(to.X, 0, to.Z).Magnitude > RUSH_REACH || to.Dot(way) < -1.5) continue;
      if (this.combat.blocked(r.who, root.Position, at.Position)) continue;
      r.struck.add(f);
      const [x, z] = rushThrow(to.X, to.Z, way.X, way.Z);
      const push = RUSH_KNOCK / ANIMALS[animalOf(f)].mass;
      this.combat.shove(r.who, f, MUD_RUSH, way, new Vector3(x * push, push * 0.5, z * push));
    }
  }

  /** A trail of mud on the ground behind. */
  private spill(r: Rush, root: BasePart): void {
    if (r.lastMud && root.Position.sub(r.lastMud).Magnitude < MUD_GAP) return;
    const params = new RaycastParams();
    params.FilterType = Enum.RaycastFilterType.Exclude;
    params.FilterDescendantsInstances = [...bodies(), this.mud];
    params.RespectCanCollide = true;
    const hit = Workspace.Raycast(root.Position, new Vector3(0, -7, 0), params);
    if (!hit || hit.Normal.Y < 0.6 || hit.Material === Enum.Material.Water) return;
    r.lastMud = root.Position;
    // Only where it is and whose: each screen draws the splat itself.
    const p = new Instance('Part');
    p.Name = 'MudPatch';
    p.Anchored = true;
    p.CanCollide = false;
    p.CanTouch = false;
    p.CanQuery = false;
    p.CastShadow = false;
    p.Transparency = 1;
    p.Size = new Vector3(MUD_RADIUS * 2, 0.1, MUD_RADIUS * 2);
    p.CFrame = new CFrame(hit.Position, hit.Position.add(hit.Normal)).mul(CFrame.Angles(-math.pi / 2, 0, 0));
    p.SetAttribute('By', r.who.UserId);
    p.SetAttribute('Team', r.who.GetAttribute('Team'));
    p.Parent = this.mud;
    Debris.AddItem(p, MUD_SECONDS);
  }

  clear(): void {
    this.rushes.clear();
    this.mud.ClearAllChildren();
    clearCircles();
  }
}
