import {
  Players,
  RunService,
  UserInputService,
  Workspace,
} from '@rbxts/services';
import { GRAVITY } from 'shared/movement';
import { remote } from 'shared/net';
import { WEAPONS, type WeaponDef, type WeaponId } from 'shared/weapons';
import { pickerStatus } from './pickerStage';
import { eggBurst, muzzleFlash, muzzlePoint, popHit } from './weaponfx';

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
  /** Called on each of our own shots (the crosshair kicks). */
  onFire?: (id: WeaponId) => void;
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
  /** Drawn from the barrel: the gap to the true path, closed over the first moments of flight. */
  offset: Vector3;
  spin: number;
}

const visuals: Visual[] = [];
let nextFire = 0;
let triggerHeld = false;
let shake = 0;

function shotPart(def: WeaponDef): BasePart {
  const p = new Instance('Part');
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  const egg = def.id === 'EggLauncher';
  if (egg) {
    // A real egg shape: rounder at one end, a warm off-white with a little sheen.
    p.Shape = Enum.PartType.Ball;
    p.Size = new Vector3(1.4, 1.4, 1.4);
    p.Color = Color3.fromRGB(250, 243, 226);
    p.Material = Enum.Material.SmoothPlastic;
    p.Reflectance = 0.05;
    const mesh = new Instance('SpecialMesh');
    mesh.MeshType = Enum.MeshType.Sphere;
    mesh.Scale = new Vector3(0.85, 0.85, 1.15);
    mesh.Parent = p;
  } else {
    // A popped kernel: a puffy cream ball with a glowing butter core for the tracer.
    p.Shape = Enum.PartType.Ball;
    p.Size = new Vector3(0.45, 0.45, 0.45);
    p.Color = Color3.fromRGB(255, 236, 160);
    p.Material = Enum.Material.Neon;
  }
  const a0 = new Instance('Attachment');
  a0.Position = new Vector3(0, egg ? 0.35 : 0.1, 0);
  a0.Parent = p;
  const a1 = new Instance('Attachment');
  a1.Position = new Vector3(0, egg ? -0.35 : -0.1, 0);
  a1.Parent = p;
  const trail = new Instance('Trail');
  trail.Attachment0 = a0;
  trail.Attachment1 = a1;
  trail.FaceCamera = true;
  if (egg) {
    // A soft cream streak with a gold edge, thinning to nothing.
    trail.Lifetime = 0.3;
    trail.Color = new ColorSequence(Color3.fromRGB(255, 252, 240), Color3.fromRGB(255, 205, 110));
    trail.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.25), new NumberSequenceKeypoint(1, 1)]);
    trail.WidthScale = new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(1, 0.1)]);
    trail.LightEmission = 0.35;
  } else {
    trail.Lifetime = 0.07;
    trail.Color = new ColorSequence(Color3.fromRGB(255, 250, 215), Color3.fromRGB(255, 190, 60));
    trail.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.1), new NumberSequenceKeypoint(1, 1)]);
    trail.LightEmission = 1;
  }
  trail.Parent = p;
  p.Parent = Workspace;
  return p;
}

function launch(id: WeaponId, origin: Vector3, dir: Vector3, shooter?: Player): void {
  const def = WEAPONS[id];
  // The server fires from the animal's shoulder; the shot is drawn leaving the gun's barrel.
  const barrel = muzzlePoint(shooter, id);
  const offset = barrel && barrel.sub(origin).Magnitude < 12 ? barrel.sub(origin) : Vector3.zero;
  muzzleFlash(shooter, id);
  visuals.push({ part: shotPart(def), def, origin, dir, t: 0, ignore: shooter?.Character, offset, spin: math.random() * 6 });
}

function splat(at: Vector3, id: WeaponId): void {
  const def = WEAPONS[id];
  const r = def.splashRadius > 0 ? def.splashRadius : 2;
  eggBurst(at, r);
  const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  if (root) {
    const d = root.Position.sub(at).Magnitude;
    if (d < r * 4) shake = math.max(shake, (1 - d / (r * 4)) * 0.6);
  }
}

export function aimRay(): { origin: Vector3; dir: Vector3 } | undefined {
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
  launch(id, aim.origin, aim.dir, player);
  weaponStatus.onFire?.(id);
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
    const settle = math.max(0, 1 - v.t / 0.12);
    const pos = v.origin
      .add(v.dir.mul(v.def.projectileSpeed * v.t))
      .sub(new Vector3(0, 0.5 * g * v.t * v.t, 0))
      .add(v.offset.mul(settle * settle));
    let stop = v.t >= v.def.lifetime;
    if (v.t > dt) {
      const params = new RaycastParams();
      params.FilterType = Enum.RaycastFilterType.Exclude;
      const cam = Workspace.CurrentCamera;
      params.FilterDescendantsInstances = v.ignore && cam ? [v.ignore, cam] : cam ? [cam] : [];
      const hit = Workspace.Raycast(prev, pos.sub(prev), params);
      if (hit) {
        stop = true;
        // Eggs burst where the server says; popcorn just pops where it lands.
        if (v.def.splashRadius <= 0) popHit(hit);
      }
    }
    if (stop) {
      v.part.Destroy();
      visuals.remove(i);
      continue;
    }
    const vel = v.dir.mul(v.def.projectileSpeed).sub(new Vector3(0, g * v.t, 0));
    v.spin += dt * (v.def.splashRadius > 0 ? 9 : 25);
    // The egg wobbles end over end a little as it flies; popcorn tumbles.
    v.part.CFrame = CFrame.lookAt(pos, pos.add(vel)).mul(CFrame.Angles(math.sin(v.spin) * 0.35, 0, v.spin));
  }
}

export function startWeapons(): void {
  remote('Projectile').OnClientEvent.Connect(
    (shooter: unknown, id: unknown, origin: unknown, dir: unknown) => {
      if (shooter === player.UserId) return;
      if (!typeIs(origin, 'Vector3') || !typeIs(dir, 'Vector3')) return;
      if (id !== 'EggLauncher' && id !== 'CornPopper') return;
      const who = typeIs(shooter, 'number') ? Players.GetPlayerByUserId(shooter) : undefined;
      launch(id, origin, dir, who);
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
