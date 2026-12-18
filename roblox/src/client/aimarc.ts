import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { GRAVITY } from 'shared/movement';
import { WEAPONS, type WeaponDef } from 'shared/weapons';
import { DEFAULT_SETTINGS } from 'shared/settings';
import { pickerStatus } from './pickerStage';
import { aimRay, hostile, stopInspect, weaponStatus } from './weapons';
import { hiddenFromMe } from './vanish';
import { bodies, fighters } from 'shared/roster';
import { playerSettings } from './settings';
import { SCOPE_FOV, scopeStatus, touchAim } from './scopeState';

/**
 * Aiming the Egg Launcher: hold the right mouse button (or L1 on a gamepad) to zoom in a little
 * and see where the egg will fly, as a dotted arc ending in a ring the size of its splash on
 * whatever it would hit. The path is the same sum the server uses, so it lands where shown.
 */

const DOTS = 28;
const STEP = 0.06; // seconds of flight between dots

/** The aiming zoom: how far in (0..1) and to what field of view. */
export const aimZoom = { amount: 0, fov: DEFAULT_SETTINGS.aimFov };

const player = Players.LocalPlayer;

/**
 * Exploding weapons get the path and the splash ring (a straight line for ones that don't drop:
 * launch phase 4, item 81); they and the railgun get the zoom.
 */
const lobbed = (def: WeaponDef) => def.splashRadius > 0;
const zooms = (def: WeaponDef) => lobbed(def) || def.id === 'PeaRailgun';

const RING = Color3.fromRGB(255, 196, 60);
const RIM = Color3.fromRGB(255, 240, 200);
/** Someone is in the ring: the red every warning uses. */
const CAUGHT = Color3.fromRGB(255, 70, 50);

/** Is an enemy you can see standing inside the splash at `at`? (AAA audit 6.17) */
function catches(at: Vector3, radius: number, cam: Camera): boolean {
  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Exclude;
  params.FilterDescendantsInstances = [...bodies(), cam];
  for (const f of fighters()) {
    if (!hostile(f.UserId)) continue;
    const root = f.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const hum = f.Character?.FindFirstChildOfClass('Humanoid');
    if (!root || !hum || hum.Health <= 0 || hiddenFromMe(f.Character) || root.Position.sub(at).Magnitude >= radius) continue;
    const eye = cam.CFrame.Position;
    // Behind a wall they aren't given away.
    if (!Workspace.Raycast(eye, root.Position.sub(eye), params)) return true;
  }
  return false;
}

function dot(): Part {
  const p = new Instance('Part');
  p.Shape = Enum.PartType.Ball;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.Material = Enum.Material.Neon;
  p.Color = Color3.fromRGB(255, 236, 190);
  p.Size = new Vector3(0.28, 0.28, 0.28);
  return p;
}

export function startAimArc(): void {
  const folder = new Instance('Folder');
  folder.Name = 'AimArc';
  const dots: Part[] = [];
  for (let i = 0; i < DOTS; i++) {
    const d = dot();
    d.Parent = folder;
    dots.push(d);
  }
  // The landing ring: a thin disc with a brighter rim.
  const ring = new Instance('Part');
  ring.Shape = Enum.PartType.Cylinder;
  ring.Anchored = true;
  ring.CanCollide = false;
  ring.CanQuery = false;
  ring.CanTouch = false;
  ring.CastShadow = false;
  ring.Material = Enum.Material.Neon;
  ring.Color = RING;
  ring.Transparency = 0.9;
  ring.Parent = folder;
  const rim = ring.Clone();
  rim.Transparency = 0.35;
  rim.Color = RIM;
  rim.Parent = folder;

  // An open band round the edge, drawn over anything, that thickens and turns red with someone inside.
  const edge = new Instance('CylinderHandleAdornment');
  edge.Adornee = ring;
  edge.Color3 = RING;
  edge.AlwaysOnTop = false;
  edge.ZIndex = 1;
  edge.Parent = folder;
  let caught = false;
  let caughtAt = 0;
  let heat = 0;

  let zoom = 0;
  // Aim as a toggle (UX audit C6): a press starts it and the next stops it; so do dying and swapping.
  let latched = false;
  let latchedFor = weaponStatus.current;
  const isAimInput = (input: InputObject) =>
    input.UserInputType === Enum.UserInputType.MouseButton2 || input.KeyCode === Enum.KeyCode.ButtonL2;
  UserInputService.InputBegan.Connect((input, processed) => {
    if (processed || !isAimInput(input) || !playerSettings().aimToggle) return;
    latched = !latched;
    latchedFor = weaponStatus.current;
  });

  // The phone's AIM button: each tap turns aiming on or off, like the toggle setting.
  let tapsSeen = touchAim.taps;
  let tapped = false;
  let tappedFor = weaponStatus.current;

  RunService.RenderStepped.Connect((dt) => {
    const cam = Workspace.CurrentCamera;
    const hum = player.Character?.FindFirstChildOfClass('Humanoid');
    if (touchAim.taps !== tapsSeen) {
      tapsSeen = touchAim.taps;
      tapped = !tapped;
      tappedFor = weaponStatus.current;
    }
    if (tapped && (hum === undefined || hum.Health <= 0 || tappedFor !== weaponStatus.current)) tapped = false;
    // The left trigger aims, as in most shooters (UX audit C4).
    if (latched && (hum === undefined || hum.Health <= 0 || latchedFor !== weaponStatus.current)) latched = false;
    const held = playerSettings().aimToggle
      ? latched
      : UserInputService.IsMouseButtonPressed(Enum.UserInputType.MouseButton2) ||
        UserInputService.IsGamepadButtonDown(Enum.UserInputType.Gamepad1, Enum.KeyCode.ButtonL2);
    const aiming =
      (held || tapped) && !pickerStatus.open && zooms(WEAPONS[weaponStatus.current]) && hum !== undefined && hum.Health > 0;

    if (aiming) stopInspect();
    // A gentle zoom while aiming, eased in and out. The picker owns the camera while it's open.
    // client/camera.ts owns the field of view and blends this zoom in.
    if (!pickerStatus.open) {
      zoom = math.clamp(zoom + (aiming ? dt : -dt) * 6, 0, 1);
      aimZoom.amount = zoom * zoom * (3 - 2 * zoom);
      // The railgun's scope (scope.ts) takes it deeper once the lens is up.
      aimZoom.fov = weaponStatus.current === 'PeaRailgun' ? 34 + (SCOPE_FOV - 34) * scopeStatus.lens : playerSettings().aimFov;
    }
    scopeStatus.wanted = aiming && weaponStatus.current === 'PeaRailgun';

    const aim = aiming && lobbed(WEAPONS[weaponStatus.current]) ? aimRay() : undefined;
    if (!aim || !cam) {
      folder.Parent = undefined;
      return;
    }
    folder.Parent = cam;
    const def = WEAPONS[weaponStatus.current];
    const params = new RaycastParams();
    params.FilterType = Enum.RaycastFilterType.Exclude;
    params.FilterDescendantsInstances = player.Character ? [player.Character, cam] : [cam];
    const g = GRAVITY * def.gravityScale;
    const at = (t: number) =>
      aim.origin.add(aim.dir.mul(def.projectileSpeed * t)).sub(new Vector3(0, 0.5 * g * t * t, 0));

    let prev = aim.origin;
    let landed: RaycastResult | undefined;
    let shown = 0;
    for (let i = 1; i <= DOTS; i++) {
      const t = i * STEP;
      if (t > def.lifetime) break;
      const p = at(t);
      const hit = Workspace.Raycast(prev, p.sub(prev), params);
      if (hit) {
        landed = hit;
        break;
      }
      // Dots shrink and fade a little towards the far end, and drift along so the arc reads as motion.
      const d = dots[shown];
      const k = shown / DOTS;
      const slide = (os.clock() * 2) % 1;
      d.Position = at((i - 1 + slide) * STEP);
      d.Size = Vector3.one.mul(0.3 - k * 0.12);
      d.Transparency = 0.15 + k * 0.5;
      shown++;
      prev = p;
    }
    for (let i = shown; i < DOTS; i++) dots[i].Position = new Vector3(0, -1e4, 0);

    if (landed) {
      const flat = CFrame.lookAt(landed.Position, landed.Position.add(landed.Normal)).mul(
        CFrame.Angles(0, math.pi / 2, 0),
      );
      const r = def.splashRadius;
      const pulse = 1 + math.sin(os.clock() * (caught ? 14 : 6)) * 0.04;
      if (os.clock() - caughtAt > 0.08) {
        caughtAt = os.clock();
        caught = catches(landed.Position, r, cam);
      }
      heat += ((caught ? 1 : 0) - heat) * math.min(1, dt * 16);
      ring.Color = RING.Lerp(CAUGHT, heat);
      ring.Transparency = 0.9 - 0.03 * heat;
      rim.Color = RIM.Lerp(CAUGHT, heat);
      edge.Color3 = ring.Color;
      edge.Transparency = 0.25 - 0.2 * heat;
      edge.Height = 0.12 + 0.2 * heat;
      edge.Radius = r * pulse;
      edge.InnerRadius = r * pulse - (0.22 + 0.55 * heat);
      // The ring lies along its X axis; the band's own axis is Z.
      edge.CFrame = CFrame.Angles(0, math.pi / 2, 0);
      ring.Size = new Vector3(0.04, r * 2 * pulse, r * 2 * pulse);
      ring.CFrame = flat.mul(new CFrame(0.05, 0, 0));
      rim.Size = new Vector3(0.05, 1.2, 1.2);
      rim.CFrame = flat.mul(new CFrame(0.08, 0, 0));
    } else {
      ring.Position = new Vector3(0, -1e4, 0);
      rim.Position = new Vector3(0, -1e4, 0);
    }
  });
}
