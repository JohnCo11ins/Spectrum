import { Players, Workspace } from '@rbxts/services';
import { ANIMALS } from 'shared/animals';
import { GRAVITY } from 'shared/movement';
import { remote } from 'shared/net';
import {
  WEAPONS,
  damageTo,
  knockbackAt,
  splashAt,
  type WeaponDef,
  type WeaponId,
} from 'shared/weapons';
import { animalOf } from './characters';

/**
 * Server-side weapons. Clients ask to fire; the server checks the request (alive, rate, ammo,
 * a muzzle near the animal), simulates the projectile itself with raycasts, and decides hits,
 * damage and knockback. Clients draw the projectile from the broadcast, so everyone sees the
 * same shots; the shooter draws theirs at once and ignores its own echo.
 */
interface Shot {
  shooter: Player;
  def: WeaponDef;
  id: WeaponId;
  origin: Vector3;
  dir: Vector3;
  t: number;
  pos: Vector3;
}

interface Arsenal {
  mag: Map<WeaponId, number>;
  nextFire: number;
  reloadingUntil: number;
  reloading?: WeaponId;
}

export interface CombatRules {
  /** May `attacker` hurt `victim` right now (live phase, not a teammate)? Self is asked too. */
  canHurt: (attacker: Player, victim: Player) => boolean;
  /** `player` was just sent knockback. */
  knocked: (player: Player) => void;
}

const SELF_DAMAGE = 0.5;
/** Seconds after a hit during which a knockout still credits the attacker. */
export const CREDIT_SECONDS = 8;

export class Combat {
  private shots: Shot[] = [];
  private arsenals = new Map<Player, Arsenal>();
  private readonly projectileRemote = remote('Projectile');
  private readonly explosionRemote = remote('Explosion');
  private readonly hitRemote = remote('Hit');
  private readonly knockRemote = remote('Knockback');
  private readonly ammoRemote = remote('Ammo');

  constructor(private readonly rules: CombatRules) {
    remote('Fire').OnServerEvent.Connect((player, weapon, origin, direction) =>
      this.onFire(player, weapon, origin, direction),
    );
    remote('Reload').OnServerEvent.Connect((player, weapon) => {
      if (typeIs(weapon, 'string') && (weapon === 'EggLauncher' || weapon === 'CornPopper'))
        this.startReload(player, weapon);
    });
    Players.PlayerRemoving.Connect((p) => this.arsenals.delete(p));
  }

  /** Full magazines, e.g. on spawn. */
  rearm(player: Player): void {
    const mag = new Map<WeaponId, number>();
    mag.set('EggLauncher', WEAPONS.EggLauncher.magazine);
    mag.set('CornPopper', WEAPONS.CornPopper.magazine);
    this.arsenals.set(player, { mag, nextFire: 0, reloadingUntil: 0 });
    this.ammoRemote.FireClient(player, 'EggLauncher', WEAPONS.EggLauncher.magazine, false);
    this.ammoRemote.FireClient(player, 'CornPopper', WEAPONS.CornPopper.magazine, false);
  }

  clear(): void {
    this.shots = [];
  }

  private startReload(player: Player, id: WeaponId): void {
    const a = this.arsenals.get(player);
    if (!a || a.reloading !== undefined) return;
    const def = WEAPONS[id];
    if ((a.mag.get(id) ?? 0) >= def.magazine) return;
    a.reloading = id;
    a.reloadingUntil = os.clock() + def.reloadSeconds;
    this.ammoRemote.FireClient(player, id, a.mag.get(id) ?? 0, true);
  }

  private onFire(player: Player, weapon: unknown, origin: unknown, direction: unknown): void {
    if (!typeIs(weapon, 'string') || !typeIs(origin, 'Vector3') || !typeIs(direction, 'Vector3'))
      return;
    if (weapon !== 'EggLauncher' && weapon !== 'CornPopper') return;
    const id: WeaponId = weapon;
    const def = WEAPONS[id];
    const a = this.arsenals.get(player);
    const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const hum = player.Character?.FindFirstChildOfClass('Humanoid');
    if (!a || !root || !hum || hum.Health <= 0) return;
    if (direction.Magnitude < 0.5 || direction.Magnitude > 1.5) return;
    if (origin.sub(root.Position).Magnitude > 14) return;
    const now = os.clock();
    // A little slack for network jitter; sustained fire still can't beat the rate.
    if (now < a.nextFire - 0.05) return;
    if (a.reloading !== undefined) return;
    const left = a.mag.get(id) ?? 0;
    if (left <= 0) {
      this.startReload(player, id);
      return;
    }
    a.mag.set(id, left - 1);
    a.nextFire = math.max(now, a.nextFire) + def.fireInterval;
    this.ammoRemote.FireClient(player, id, left - 1, false);
    if (left - 1 <= 0) this.startReload(player, id);

    let dir = direction.Unit;
    if (def.spread > 0) {
      const s = math.rad(def.spread);
      dir = CFrame.lookAt(Vector3.zero, dir).mul(
        CFrame.Angles((math.random() - 0.5) * s, (math.random() - 0.5) * s, 0),
      ).LookVector;
    }
    this.shots.push({ shooter: player, def, id, origin, dir, t: 0, pos: origin });
    this.projectileRemote.FireAllClients(player.UserId, id, origin, dir);
  }

  step(dt: number): void {
    const now = os.clock();
    for (const [player, a] of this.arsenals) {
      if (a.reloading !== undefined && now >= a.reloadingUntil) {
        const id = a.reloading;
        a.mag.set(id, WEAPONS[id].magazine);
        a.reloading = undefined;
        this.ammoRemote.FireClient(player, id, WEAPONS[id].magazine, false);
      }
    }

    const keep: Shot[] = [];
    for (const s of this.shots) {
      const t = s.t + dt;
      const g = GRAVITY * s.def.gravityScale;
      const ahead = s.origin
        .add(s.dir.mul(s.def.projectileSpeed * t))
        .sub(new Vector3(0, 0.5 * g * t * t, 0));
      const params = new RaycastParams();
      const ignore: Instance[] = [];
      if (s.shooter.Character) ignore.push(s.shooter.Character);
      params.FilterDescendantsInstances = ignore;
      params.FilterType = Enum.RaycastFilterType.Exclude;
      const hit = Workspace.Raycast(s.pos, ahead.sub(s.pos), params);
      if (hit) {
        const victim = this.playerFromPart(hit.Instance);
        if (victim && s.def.directDamage > 0)
          this.hurt(s.shooter, victim, s.def.directDamage, s.def, s.dir, hit.Position);
        if (s.def.splashRadius > 0) this.explode(hit.Position, s);
        continue;
      }
      if (t >= s.def.lifetime) {
        if (s.def.splashRadius > 0) this.explode(ahead, s);
        continue;
      }
      s.t = t;
      s.pos = ahead;
      keep.push(s);
    }
    this.shots = keep;
  }

  private playerFromPart(part: Instance): Player | undefined {
    let node: Instance | undefined = part;
    while (node && node !== Workspace) {
      if (node.IsA('Model')) {
        const p = Players.GetPlayerFromCharacter(node);
        if (p) return p;
      }
      node = node.Parent;
    }
    return undefined;
  }

  private explode(at: Vector3, s: Shot): void {
    this.explosionRemote.FireAllClients(at, s.id);
    for (const p of Players.GetPlayers()) {
      const root = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (!root) continue;
      const offset = root.Position.sub(at);
      const dist = offset.Magnitude;
      if (dist >= s.def.splashRadius) continue;
      // A direct hit takes the direct damage and the splash, as in the browser game.
      let dmg = splashAt(s.def, dist);
      if (p === s.shooter) dmg *= SELF_DAMAGE;
      if (dmg > 0) this.hurt(s.shooter, p, dmg, s.def, undefined, root.Position);
      const push = knockbackAt(s.def, ANIMALS[animalOf(p)], dist);
      if (push > 0 && (p === s.shooter || this.rules.canHurt(s.shooter, p))) {
        const away = dist > 0.1 ? offset.Unit : new Vector3(0, 1, 0);
        // Lift a little so knockback launches rather than shoves into the ground.
        const v = away.add(new Vector3(0, 0.45, 0)).Unit.mul(push);
        this.rules.knocked(p);
        this.knockRemote.FireClient(p, v);
      }
    }
  }

  /** Apply `amount` of `def`'s damage type to `victim`, credited to `attacker`. */
  hurt(
    attacker: Player,
    victim: Player,
    amount: number,
    def: WeaponDef,
    dir: Vector3 | undefined,
    at?: Vector3,
  ): void {
    if (!this.rules.canHurt(attacker, victim)) return;
    const hum = victim.Character?.FindFirstChildOfClass('Humanoid');
    if (!hum || hum.Health <= 0) return;
    const dmg = damageTo(ANIMALS[animalOf(victim)], def.damageType, amount);
    hum.Health = math.max(0, hum.Health - dmg);
    if (attacker !== victim) {
      victim.SetAttribute('LastAttacker', attacker.UserId);
      victim.SetAttribute('LastAttackedAt', os.clock());
      if (dir && def.knockback > 0 && def.splashRadius <= 0) {
        const push = knockbackAt(def, ANIMALS[animalOf(victim)], 0);
        this.rules.knocked(victim);
        this.knockRemote.FireClient(victim, dir.mul(push));
      }
    }
    const rounded = math.floor(dmg + 0.5);
    // For the hit feedback: a direct hit (it has a travel direction) or splash, whether it
    // knocked them out, and where, so the number can pop up on the spot.
    const kind = dir ? 'direct' : 'splash';
    const ko = hum.Health <= 0;
    const where = at ?? (victim.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined)?.Position;
    const args = [attacker.UserId, victim.UserId, rounded, kind, ko, where, def.damageType] as const;
    this.hitRemote.FireClient(attacker, ...args);
    if (attacker !== victim) this.hitRemote.FireClient(victim, ...args);
  }
}
