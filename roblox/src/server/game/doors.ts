import { Workspace } from '@rbxts/services';
import { DOORS, DOOR_AHEAD, DOOR_HEALTH, DOOR_SIZE, crossesDoor } from 'shared/abilities';
import type { Fighter } from 'shared/roster';

/**
 * Big Moo's Barn Door (AAA audit 5.4): a see-through sheet in front of whoever holds it. It has no
 * effect on bodies, only on lines: shots from the other side stop on it like on a wall and wear
 * it down, and shots from its own side leave it out. How it looks is up to each screen
 * (client/abilities.ts).
 */
interface Door {
  part: Part;
  health: number;
  ends: number;
}

export class Doors {
  private readonly held = new Map<Fighter, Door>();
  private readonly folder: Folder;

  constructor(
    private readonly isAlly: (a: Fighter, b: Fighter) => boolean,
    /** A door came down before its time was up, or at the end of it. */
    private readonly gone: (who: Fighter) => void,
  ) {
    this.folder = new Instance('Folder');
    this.folder.Name = DOORS;
    this.folder.Parent = Workspace;
  }

  raise(who: Fighter, root: BasePart, seconds: number): void {
    this.drop(who);
    const part = new Instance('Part');
    part.Name = 'BarnDoorShield';
    part.Size = new Vector3(DOOR_SIZE[0], DOOR_SIZE[1], DOOR_SIZE[2]);
    part.Transparency = 1;
    part.CanCollide = false;
    part.CanTouch = false;
    part.CanQuery = true;
    part.CastShadow = false;
    part.Massless = true;
    part.SetAttribute('By', who.UserId);
    part.SetAttribute('Team', who.GetAttribute('Team'));
    part.SetAttribute('Health', 1);
    part.CFrame = root.CFrame.mul(new CFrame(0, 0.8, -DOOR_AHEAD));
    const weld = new Instance('WeldConstraint');
    weld.Part0 = root;
    weld.Part1 = part;
    weld.Parent = part;
    part.Parent = this.folder;
    this.held.set(who, { part, health: DOOR_HEALTH, ends: os.clock() + seconds });
  }

  holding(who: Fighter): boolean {
    return this.held.has(who);
  }

  drop(who: Fighter): void {
    const d = this.held.get(who);
    if (!d) return;
    this.held.delete(who);
    d.part.Destroy();
    this.gone(who);
  }

  /** The doors `who`'s shots pass through: their own and their team's. */
  openTo(who: Fighter): Instance[] {
    const out: Instance[] = [];
    for (const [f, d] of this.held) if (f === who || this.isAlly(who, f)) out.push(d.part);
    return out;
  }

  /** Is `part` a door? Then it takes `amount`, and gives way when it has had enough. */
  strike(part: Instance, amount: number): boolean {
    for (const [f, d] of this.held) {
      if (d.part !== part) continue;
      d.health -= amount;
      // In tenths: a sprayer would otherwise send this a dozen times a second.
      d.part.SetAttribute('Health', math.ceil(math.max(0, d.health / DOOR_HEALTH) * 10) / 10);
      if (d.health <= 0) this.drop(f);
      return true;
    }
    return false;
  }

  /** Does a door of the other side stand between `from` and `to`? */
  between(who: Fighter, from: Vector3, to: Vector3): boolean {
    for (const [f, d] of this.held) {
      if (f === who || this.isAlly(who, f)) continue;
      const a = d.part.CFrame.PointToObjectSpace(from);
      const b = d.part.CFrame.PointToObjectSpace(to);
      if (crossesDoor([a.X, a.Y, a.Z], [b.X, b.Y, b.Z])) return true;
    }
    return false;
  }

  step(now: number): void {
    for (const [f, d] of this.held) {
      const hum = f.Character?.FindFirstChildOfClass('Humanoid');
      if (now >= d.ends || !hum || hum.Health <= 0 || !d.part.IsDescendantOf(Workspace)) this.drop(f);
    }
  }

  clear(): void {
    for (const [f] of this.held) this.drop(f);
  }
}
