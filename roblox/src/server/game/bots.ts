import { CollectionService, Players, RunService, Workspace } from '@rbxts/services';
import { ANIMAL_IDS, ANIMALS, type AnimalId } from 'shared/animals';
import { remote } from 'shared/net';
import { WEAPONS, type WeaponId } from 'shared/weapons';
import { dress } from './characters';

/**
 * Benchmark bots (plan 12.13), Studio only. Setting the Workspace attribute DevBots to a
 * number fills the farm with that many stand-in animals that run about, jet, slide and shoot
 * at each other, so a full 24-animal match can be measured on one machine. They are drawn by
 * every client exactly like players' animals (tagged "Bot"), and their shots are sent out the
 * same way real shots are, splats and all, but they deal no damage and never score.
 * Setting DevBots to 0 (or clearing it) removes them.
 */

interface Bot {
  model: Model;
  root: BasePart;
  hum: Humanoid;
  animal: AnimalId;
  id: number;
  goal: Vector3;
  home: Vector3;
  move: number;
  until: number;
  nextShot: number;
}

const GUNS: WeaponId[] = ['EggLauncher', 'CornPopper', 'EggLauncher', 'Thresher'];
const COLORS = [Color3.fromRGB(235, 92, 64), Color3.fromRGB(70, 140, 235), Color3.fromRGB(240, 200, 60), Color3.fromRGB(120, 210, 90)];

function makeBot(i: number, at: Vector3): Bot | undefined {
  const [ok, model] = pcall(() => Players.CreateHumanoidModelFromDescription(new Instance('HumanoidDescription'), Enum.HumanoidRigType.R15));
  if (!ok || !model) return undefined;
  const animal = ANIMAL_IDS[i % ANIMAL_IDS.size()];
  const hum = model.FindFirstChildOfClass('Humanoid')!;
  const root = model.FindFirstChild('HumanoidRootPart') as BasePart;
  model.Name = `Bot${i + 1}`;
  hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
  hum.HealthDisplayType = Enum.HumanoidHealthDisplayType.AlwaysOff;
  hum.WalkSpeed = ANIMALS[animal].walkSpeed;
  hum.MaxHealth = ANIMALS[animal].health;
  hum.Health = hum.MaxHealth;
  const team = i % 2;
  const color = COLORS[i % COLORS.size()];
  model.SetAttribute('Animal', animal);
  model.SetAttribute('Team', team);
  model.SetAttribute('Color', color);
  model.SetAttribute('Weapon', GUNS[i % GUNS.size()]);
  dress(model, animal, team, color);
  model.PivotTo(new CFrame(at.add(new Vector3(0, 4, 0))));
  CollectionService.AddTag(model, 'Bot');
  model.Parent = Workspace;
  root.SetNetworkOwner(undefined);
  return { model, root, hum, animal, id: -(i + 1), goal: at, home: at, move: 0, until: 0, nextShot: os.clock() + math.random() * 2 };
}

export function startBots(spawnPoints: () => Vector3[]): void {
  if (!RunService.IsStudio()) return;
  const bots: Bot[] = [];
  const projectile = remote('Projectile');
  const explosion = remote('Explosion');
  const tracer = remote('Tracer');

  const setCount = () => {
    const want = Workspace.GetAttribute('DevBots');
    const n = typeIs(want, 'number') ? math.clamp(math.floor(want), 0, 40) : 0;
    while (bots.size() > n) bots.pop()!.model.Destroy();
    // Around the first player, so the whole fight is on screen (the worst case for drawing).
    const spots = spawnPoints();
    const me = Players.GetPlayers()[0]?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    if (me) spots.sort((a, b) => a.sub(me.Position).Magnitude < b.sub(me.Position).Magnitude);
    for (let i = bots.size(); i < n && spots.size() > 0; i++) {
      const b = makeBot(i, spots[i % math.min(spots.size(), n)]);
      if (b) bots.push(b);
    }
  };
  Workspace.GetAttributeChangedSignal('DevBots').Connect(setCount);
  setCount();

  RunService.Heartbeat.Connect((dt) => {
    const now = os.clock();
    for (let i = bots.size() - 1; i >= 0; i--) {
      const b = bots[i];
      if (!b.model.Parent || !b.root.Parent) {
        bots.remove(i);
        continue;
      }
      // Pick something to do for a few seconds: run somewhere, jet, or slide.
      if (now > b.until) {
        const roll = math.random();
        b.move = roll < 0.55 ? 0 : roll < 0.8 ? 1 : 2;
        b.until = now + 1.5 + math.random() * 3;
        const a = math.random() * math.pi * 2;
        // Wander, but stay within about 90 studs of where it started.
        b.goal = b.home.add(new Vector3(math.cos(a), 0, math.sin(a)).mul(20 + math.random() * 70));
        b.model.SetAttribute('Move', b.move);
      }
      const flat = new Vector3(b.goal.X - b.root.Position.X, 0, b.goal.Z - b.root.Position.Z);
      const dir = flat.Magnitude > 1 ? flat.Unit : Vector3.zero;
      b.hum.Move(dir);
      if (dir.Magnitude > 0) b.root.CFrame = CFrame.lookAt(b.root.Position, b.root.Position.add(dir));
      if (b.move === 1) b.root.AssemblyLinearVelocity = new Vector3(dir.X * 30, b.root.Position.Y < b.home.Y + 30 ? 18 : 0, dir.Z * 30);
      else if (b.move === 2) b.root.AssemblyLinearVelocity = new Vector3(dir.X * 55, b.root.AssemblyLinearVelocity.Y, dir.Z * 55);
      b.model.SetAttribute('AimPitch', math.sin(now * 0.7 + i) * 0.3);
      // Shoot at another bot now and then.
      if (now > b.nextShot && bots.size() > 1) {
        b.nextShot = now + 0.6 + math.random() * 1.2;
        const other = bots[(i + 1 + math.random(0, bots.size() - 2)) % bots.size()];
        if (other === b) continue;
        const gun = b.model.GetAttribute('Weapon') as WeaponId;
        const def = WEAPONS[gun];
        const origin = b.root.Position.add(new Vector3(0, 1.5, 0));
        const to = other.root.Position;
        const d = to.sub(origin).Unit;
        if (def.projectileSpeed > 0 && def.splashRadius > 0) {
          projectile.FireAllClients(b.id, gun, origin, d, 0);
          const flight = to.sub(origin).Magnitude / def.projectileSpeed;
          task.delay(math.min(flight, 2), () => explosion.FireAllClients(to, gun));
        } else if (def.projectileSpeed > 0) projectile.FireAllClients(b.id, gun, origin, d, 0);
        else tracer.FireAllClients(b.id, gun, origin, [to]);
      }
    }
  });
}
