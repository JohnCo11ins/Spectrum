import {
  Debris,
  Players,
  RunService,
  TweenService,
  UserInputService,
  Workspace,
} from '@rbxts/services';
import { GRAVITY } from 'shared/movement';
import { remote } from 'shared/net';
import { WEAPONS, type WeaponDef, type WeaponId } from 'shared/weapons';
import { pickerStatus } from './pickerStage';

/**
 * Firing and weapon effects on the client. The shot is drawn the moment you click and the
 * request goes to the server, which decides what it hits; other players' shots arrive by
 * broadcast. Explosions are egg splats: a yolk-yellow flash, shell bits and a shake nearby.
 *
 * Controls: left mouse fire (hold for the Corn Popper), 1/2 or wheel to switch, R reload.
 * Gamepad: R2 fire, Y switch, X reload.
 */
export interface WeaponStatus {
  current: WeaponId;
  ammo: Map<WeaponId, number>;
  reloading: Map<WeaponId, boolean>;
  /** Seconds left on the hitmarker, and the last damage dealt. */
  hitmarker: number;
  lastDamage: number;
  /** Seconds left on the hurt flash. */
  hurt: number;
}

export const weaponStatus: WeaponStatus = {
  current: 'EggLauncher',
  ammo: new Map([
    ['EggLauncher', WEAPONS.EggLauncher.magazine],
    ['CornPopper', WEAPONS.CornPopper.magazine],
  ]),
  reloading: new Map(),
  hitmarker: 0,
  lastDamage: 0,
  hurt: 0,
};

const player = Players.LocalPlayer;
const fireRemote = remote('Fire');
const reloadRemote = remote('Reload');
const ORDER: WeaponId[] = ['EggLauncher', 'CornPopper'];

interface Visual {
  part: BasePart;
  def: WeaponDef;
  origin: Vector3;
  dir: Vector3;
  t: number;
  ignore?: Instance;
}

const visuals: Visual[] = [];
let nextFire = 0;
let triggerHeld = false;
let shake = 0;

function eggPart(def: WeaponDef): BasePart {
  const p = new Instance('Part');
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  if (def.id === 'EggLauncher') {
    p.Shape = Enum.PartType.Ball;
    p.Size = new Vector3(1.4, 1.4, 1.4);
    p.Color = Color3.fromRGB(250, 245, 230);
    p.Material = Enum.Material.SmoothPlastic;
    const mesh = new Instance('SpecialMesh');
    mesh.MeshType = Enum.MeshType.Sphere;
    mesh.Scale = new Vector3(1, 1, 1.3);
    mesh.Parent = p;
  } else {
    p.Size = new Vector3(0.35, 0.35, 0.9);
    p.Color = Color3.fromRGB(255, 220, 80);
    p.Material = Enum.Material.Neon;
  }
  const a0 = new Instance('Attachment');
  a0.Position = new Vector3(0, 0.2, 0);
  a0.Parent = p;
  const a1 = new Instance('Attachment');
  a1.Position = new Vector3(0, -0.2, 0);
  a1.Parent = p;
  const trail = new Instance('Trail');
  trail.Attachment0 = a0;
  trail.Attachment1 = a1;
  trail.Lifetime = def.id === 'EggLauncher' ? 0.25 : 0.08;
  trail.Color = new ColorSequence(
    def.id === 'EggLauncher' ? Color3.fromRGB(255, 250, 235) : Color3.fromRGB(255, 230, 120),
  );
  trail.Transparency = new NumberSequence(0.3, 1);
  trail.LightEmission = 0.5;
  trail.Parent = p;
  p.Parent = Workspace;
  return p;
}

function launch(id: WeaponId, origin: Vector3, dir: Vector3, ignore?: Instance): void {
  const def = WEAPONS[id];
  visuals.push({ part: eggPart(def), def, origin, dir, t: 0, ignore });
}

function splat(at: Vector3, id: WeaponId): void {
  const def = WEAPONS[id];
  const r = def.splashRadius > 0 ? def.splashRadius : 2;
  const flash = new Instance('Part');
  flash.Shape = Enum.PartType.Ball;
  flash.Anchored = true;
  flash.CanCollide = false;
  flash.CanQuery = false;
  flash.CastShadow = false;
  flash.Material = Enum.Material.Neon;
  flash.Color = Color3.fromRGB(255, 200, 50);
  flash.Size = new Vector3(2, 2, 2);
  flash.CFrame = new CFrame(at);
  flash.Parent = Workspace;
  const light = new Instance('PointLight');
  light.Color = Color3.fromRGB(255, 210, 120);
  light.Range = r * 2;
  light.Brightness = 4;
  light.Parent = flash;
  TweenService.Create(flash, new TweenInfo(0.35, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
    Size: new Vector3(r * 1.6, r * 1.6, r * 1.6),
    Transparency: 1,
  }).Play();
  TweenService.Create(light, new TweenInfo(0.35), { Brightness: 0 }).Play();
  Debris.AddItem(flash, 0.4);

  const holder = new Instance('Attachment');
  holder.WorldPosition = at;
  holder.Parent = Workspace.Terrain;
  const shells = new Instance('ParticleEmitter');
  shells.Color = new ColorSequence(Color3.fromRGB(255, 252, 240));
  shells.Size = new NumberSequence(0.5, 0.2);
  shells.Speed = new NumberRange(25, 50);
  shells.SpreadAngle = new Vector2(180, 180);
  shells.Lifetime = new NumberRange(0.5, 0.9);
  shells.Acceleration = new Vector3(0, -GRAVITY * 0.5, 0);
  shells.RotSpeed = new NumberRange(-300, 300);
  shells.Rate = 0;
  shells.Parent = holder;
  shells.Emit(28);
  const yolk = shells.Clone();
  yolk.Color = new ColorSequence(Color3.fromRGB(255, 190, 30));
  yolk.Size = new NumberSequence(1.1, 0.4);
  yolk.Speed = new NumberRange(10, 25);
  yolk.Parent = holder;
  yolk.Emit(14);
  Debris.AddItem(holder, 1.5);

  const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  if (root) {
    const d = root.Position.sub(at).Magnitude;
    if (d < r * 4) shake = math.max(shake, (1 - d / (r * 4)) * 0.6);
  }
}

function aimRay(): { origin: Vector3; dir: Vector3 } | undefined {
  const cam = Workspace.CurrentCamera;
  const character = player.Character;
  const root = character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  if (!cam || !character || !root) return undefined;
  // What's under the crosshair, ignoring our own animal.
  const params = new RaycastParams();
  params.FilterDescendantsInstances = [character];
  params.FilterType = Enum.RaycastFilterType.Exclude;
  const camRay = Workspace.Raycast(cam.CFrame.Position, cam.CFrame.LookVector.mul(2000), params);
  const target = camRay
    ? camRay.Position
    : cam.CFrame.Position.add(cam.CFrame.LookVector.mul(2000));
  const muzzle = root.Position.add(root.CFrame.RightVector.mul(1.6)).add(new Vector3(0, 1.4, 0));
  const dir = target.sub(muzzle);
  if (dir.Magnitude < 1) return { origin: muzzle, dir: cam.CFrame.LookVector };
  return { origin: muzzle, dir: dir.Unit };
}

function tryFire(): void {
  const id = weaponStatus.current;
  const def = WEAPONS[id];
  const hum = player.Character?.FindFirstChildOfClass('Humanoid');
  if (!hum || hum.Health <= 0) return;
  const now = os.clock();
  if (now < nextFire || weaponStatus.reloading.get(id)) return;
  const left = weaponStatus.ammo.get(id) ?? 0;
  if (left <= 0) {
    reloadRemote.FireServer(id);
    return;
  }
  const aim = aimRay();
  if (!aim) return;
  nextFire = now + def.fireInterval;
  weaponStatus.ammo.set(id, left - 1);
  launch(id, aim.origin, aim.dir, player.Character);
  fireRemote.FireServer(id, aim.origin, aim.dir);
}

function selectWeapon(id: WeaponId): void {
  weaponStatus.current = id;
  nextFire = math.max(nextFire, os.clock() + 0.25); // a short swap delay
}

function cycle(step: number): void {
  const i = ORDER.indexOf(weaponStatus.current);
  selectWeapon(ORDER[(i + step + ORDER.size()) % ORDER.size()]);
}

function stepVisuals(dt: number): void {
  for (let i = visuals.size() - 1; i >= 0; i--) {
    const v = visuals[i];
    const prev = v.part.Position;
    v.t += dt;
    const g = GRAVITY * v.def.gravityScale;
    const pos = v.origin
      .add(v.dir.mul(v.def.projectileSpeed * v.t))
      .sub(new Vector3(0, 0.5 * g * v.t * v.t, 0));
    let stop = v.t >= v.def.lifetime;
    if (v.t > dt) {
      const params = new RaycastParams();
      params.FilterType = Enum.RaycastFilterType.Exclude;
      params.FilterDescendantsInstances = v.ignore ? [v.ignore] : [];
      if (Workspace.Raycast(prev, pos.sub(prev), params)) stop = true;
    }
    if (stop) {
      v.part.Destroy();
      visuals.remove(i);
      continue;
    }
    const vel = v.dir.mul(v.def.projectileSpeed).sub(new Vector3(0, g * v.t, 0));
    v.part.CFrame = CFrame.lookAt(pos, pos.add(vel));
  }
}

export function startWeapons(): void {
  remote('Projectile').OnClientEvent.Connect(
    (shooter: unknown, id: unknown, origin: unknown, dir: unknown) => {
      if (shooter === player.UserId) return;
      if (!typeIs(origin, 'Vector3') || !typeIs(dir, 'Vector3')) return;
      if (id !== 'EggLauncher' && id !== 'CornPopper') return;
      const who = typeIs(shooter, 'number') ? Players.GetPlayerByUserId(shooter) : undefined;
      launch(id, origin, dir, who?.Character);
    },
  );
  remote('Explosion').OnClientEvent.Connect((at: unknown, id: unknown) => {
    if (typeIs(at, 'Vector3') && (id === 'EggLauncher' || id === 'CornPopper')) splat(at, id);
  });
  remote('Ammo').OnClientEvent.Connect((id: unknown, left: unknown, reloading: unknown) => {
    if ((id !== 'EggLauncher' && id !== 'CornPopper') || !typeIs(left, 'number')) return;
    weaponStatus.ammo.set(id, left);
    weaponStatus.reloading.set(id, reloading === true);
  });
  remote('Hit').OnClientEvent.Connect((attacker: unknown, victim: unknown, damage: unknown) => {
    if (!typeIs(damage, 'number')) return;
    if (attacker === player.UserId && victim !== player.UserId) {
      weaponStatus.hitmarker = 0.25;
      weaponStatus.lastDamage = damage;
    }
    if (victim === player.UserId) {
      weaponStatus.hurt = 0.4;
      shake = math.max(shake, 0.25);
    }
  });

  UserInputService.InputBegan.Connect((input, processed) => {
    // Clicks in the animal picker are for its buttons, not the trigger.
    if (processed || pickerStatus.open) return;
    const k = input.KeyCode;
    if (input.UserInputType === Enum.UserInputType.MouseButton1 || k === Enum.KeyCode.ButtonR2) {
      triggerHeld = true;
      tryFire();
    } else if (k === Enum.KeyCode.One) selectWeapon('EggLauncher');
    else if (k === Enum.KeyCode.Two) selectWeapon('CornPopper');
    else if (k === Enum.KeyCode.Q || k === Enum.KeyCode.ButtonY) cycle(1);
    else if (k === Enum.KeyCode.R || k === Enum.KeyCode.ButtonX)
      reloadRemote.FireServer(weaponStatus.current);
  });
  UserInputService.InputEnded.Connect((input) => {
    if (
      input.UserInputType === Enum.UserInputType.MouseButton1 ||
      input.KeyCode === Enum.KeyCode.ButtonR2
    )
      triggerHeld = false;
  });
  UserInputService.InputChanged.Connect((input, processed) => {
    if (!processed && input.UserInputType === Enum.UserInputType.MouseWheel)
      cycle(input.Position.Z > 0 ? -1 : 1);
  });
  player.CharacterAdded.Connect(() => {
    weaponStatus.current = 'EggLauncher';
  });

  RunService.RenderStepped.Connect((dt) => {
    if (triggerHeld && weaponStatus.current === 'CornPopper') tryFire();
    stepVisuals(dt);
    weaponStatus.hitmarker = math.max(0, weaponStatus.hitmarker - dt);
    weaponStatus.hurt = math.max(0, weaponStatus.hurt - dt);
    if (shake > 0) {
      const cam = Workspace.CurrentCamera;
      if (cam) {
        const s = shake * 0.03;
        cam.CFrame = cam.CFrame.mul(
          CFrame.Angles((math.random() - 0.5) * s, (math.random() - 0.5) * s, 0),
        );
      }
      shake = math.max(0, shake - dt * 2);
    }
  });
}
