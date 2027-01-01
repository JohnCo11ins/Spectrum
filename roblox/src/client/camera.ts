import { boardStatus, wheelStatus } from './ui/menus';
import { climbStep, newClimb } from 'shared/recoil';
import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import {
  assistFade,
  assistFor,
  edgeAngle,
  nearestHeight,
  landingDip,
  landingShake,
  speedWiden,
  tiltFor,
} from 'shared/camerafeel';
import { matchState } from 'shared/net';
import { AIM_ASSIST_SCALE, gyroFlips, gyroOn, motionScale, type StickCurve } from 'shared/settings';
import { WEAPONS } from 'shared/weapons';
import { aimZoom } from './aimarc';
import { onFootNow } from './foot';
import { moveStatus } from './controller';
import { pickerStatus } from './pickerStage';
import { noteSettings, playerSettings } from './settings';
import { weaponStatus } from './weapons';
import { freezeFrame, impulses, shake } from './camshake';
import { inputGate, inputKind, keyLabel, onAction } from './binds';
import { scopeStatus, touchLook } from './scopeState';
import { toast } from './ui/kit';
import { everyone } from 'shared/roster';
import { hiddenFromMe } from './vanish';

/**
 * The camera's feel (plan phase 8), layered on Roblox's own camera. Each frame Roblox places the
 * camera; this then adds the speed-widened field of view, a slight lag behind fast movement,
 * smoother wall collision, the smooth first/third person blend, shake, tilt, landing dips,
 * jetpack rumble, the knockout hit-stop and the battle royale drop view, and takes them all back
 * off before Roblox's next update, so its own camera never drifts. Inverted look, gamepad
 * sensitivity and gamepad aim assist turn the view itself and do stay.
 *
 * C (or the left stick click) swaps shoulders in third person.
 */
const player = Players.LocalPlayer;
const state = matchState();
const UNDO = 'CluckCamUndo';
const FEEL = 'CluckCamFeel';
const BLEND_SECONDS = 0.3;
const SHOULDER_X = 1.8;
/**
 * Wider heroes need the camera further out to the side, or the crosshair sits on their own head
 * (combat audit 4.01: Big Moo's head and jetpack filled the middle of the screen).
 */
const SHOULDER_BY: Record<string, number> = { Cow: 3.4, Pig: 2.5 };
const shoulderFor = (c: Model | undefined) => SHOULDER_BY[(c?.GetAttribute('Animal') as string | undefined) ?? ''] ?? SHOULDER_X;
const MAX_PITCH = 1.35;
/** How far a dragged thumb turns the view, in radians a pixel: the same as Roblox's own touch camera. */
const TOUCH_TURN = new Vector2(math.rad(1), math.rad(0.66));
/** Levelling the view (the LEVEL button) takes this long. */
const LEVEL_SECONDS = 0.25;

function gamepadActive(): boolean {
  const t = UserInputService.GetLastInputType();
  return t === Enum.UserInputType.Gamepad1 || t === Enum.UserInputType.Gamepad2;
}

function yawPitch(look: Vector3): [number, number] {
  return [math.atan2(-look.X, -look.Z), math.asin(math.clamp(look.Y, -1, 1))];
}

function lookOf(yaw: number, pitch: number): Vector3 {
  return CFrame.fromOrientation(pitch, yaw, 0).LookVector;
}

/** How far the look stick is pushed, 0 to 1. */
function lookStick(): number {
  for (const s of UserInputService.GetGamepadState(Enum.UserInputType.Gamepad1))
    if (s.KeyCode === Enum.KeyCode.Thumbstick2) return math.min(1, new Vector2(s.Position.X, s.Position.Y).Magnitude);
  return 0;
}

const CURVE_POWER: Record<StickCurve, number> = { standard: 1, precise: 1.8, linear: 0.75 };

/**
 * The player's dead zone and response on the look stick (UX audit C3): inside the dead zone the
 * view doesn't turn (a worn stick's drift), and past it the turn is reshaped by the curve.
 */
function stickScale(deadzone: number, curve: StickCurve): number {
  // The stick is scrolling the scoreboard (AAA audit 4.21).
  if (boardStatus.open || wheelStatus.open) return 0;
  const m = lookStick();
  if (m < deadzone) return 0;
  const n = (m - deadzone) / math.max(1e-3, 1 - deadzone);
  return math.clamp(n ** CURVE_POWER[curve] / math.max(n, 0.05), 0, 2.5);
}

function wrap(a: number): number {
  while (a > math.pi) a -= 2 * math.pi;
  while (a < -math.pi) a += 2 * math.pi;
  return a;
}

/** How far a body reaches either side of its middle, and below and above it, in studs. */
const BODY_HALF = 1.1;
const BODY_LOW = -1.6;
const BODY_HIGH = 1.9;

/** The nearest point on an enemy inside the weapon's assist cone, if any can be seen. */
export function assistTarget(cam: CFrame, cone: number, range: number, ignore: Instance[]): Vector3 | undefined {
  const aim = cam.LookVector;
  const slope = aim.Y / math.max(0.05, new Vector2(aim.X, aim.Z).Magnitude);
  const myTeam = player.GetAttribute('Team');
  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Exclude;
  params.FilterDescendantsInstances = ignore;
  let best: Vector3 | undefined;
  let bestAngle = cone;
  for (const p of everyone()) {
    if (p === player) continue;
    const team = p.GetAttribute('Team');
    if (typeIs(myTeam, 'number') && myTeam >= 0 && team === myTeam) continue;
    const c = p.Character;
    const hum = c?.FindFirstChildOfClass('Humanoid');
    const root = c?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    if (!c || !hum || hum.Health <= 0 || !root || hiddenFromMe(c)) continue;
    const r = root.Position;
    const flat = new Vector2(r.X - cam.Position.X, r.Z - cam.Position.Z).Magnitude;
    const at = new Vector3(r.X, nearestHeight(cam.Position.Y, flat, slope, r.Y + BODY_LOW, r.Y + BODY_HIGH), r.Z);
    const to = at.sub(cam.Position);
    const d = to.Magnitude;
    if (d > range || d < 1) continue;
    const angle = math.acos(math.clamp(to.Unit.Dot(cam.LookVector), -1, 1));
    if (angle >= bestAngle) continue;
    const hit = Workspace.Raycast(cam.Position, to, params);
    if (hit && !hit.Instance.IsDescendantOf(c)) continue;
    best = at;
    bestAngle = angle;
  }
  return best;
}

/** Is another living enemy within a fight's reach? */
function enemyNear(): boolean {
  const me = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  if (!me) return false;
  const team = player.GetAttribute('Team');
  for (const p of everyone()) {
    if (p === player || (typeIs(team, 'number') && team >= 0 && p.GetAttribute('Team') === team)) continue;
    const root = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const hum = p.Character?.FindFirstChildOfClass('Humanoid');
    if (root && hum && hum.Health > 0 && !hiddenFromMe(p.Character) && root.Position.sub(me.Position).Magnitude < 90) return true;
  }
  return false;
}

/**
 * Point the camera the way the server turned a new animal (its SpawnLook): toward the fight and
 * clear of walls (playtest #41, #154). Without this the camera kept the last view, so a fresh
 * spawn often began staring at a hillside. Also called when a show hands back the camera.
 */
export function faceSpawn(): boolean {
  const cam = Workspace.CurrentCamera;
  const character = player.Character;
  const root = character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  const look = character?.GetAttribute('SpawnLook');
  if (!cam || !root || !typeIs(look, 'Vector3') || cam.CameraType !== Enum.CameraType.Custom) return false;
  const flat = new Vector3(look.X, 0, look.Z);
  if (flat.Magnitude < 0.1) return true;
  const dir = flat.Unit;
  const focus = root.Position.add(new Vector3(0, 2, 0));
  cam.CFrame = CFrame.lookAt(focus.sub(dir.mul(12)).add(new Vector3(0, 3, 0)), focus.add(dir.mul(20)));
  return true;
}

export function startCamera(): void {
  // A fresh animal: once the server has turned it, look where it looks.
  player.CharacterAdded.Connect((character) => {
    // The body and the camera settle over the first few frames: try until it takes.
    const turn = () =>
      task.spawn(() => {
        for (let i = 0; i < 12; i++) {
          if (player.Character !== character || faceSpawn()) return;
          task.wait(0.1);
        }
      });
    if (character.GetAttribute('SpawnLook') !== undefined) turn();
    const conn = character.GetAttributeChangedSignal('SpawnLook').Connect(turn);
    task.delay(3, () => conn.Disconnect());
  });
  let offset = new CFrame();
  let applied = false;
  let lookBefore: Vector3 | undefined;
  let fov = playerSettings().fov;
  // Automatic swapping (AAA audit 3.12): swapped over for now, and how long the player's own side has been clear.
  let swapped = false;
  let clearT = 0;
  let wallCheck = 0;
  let shoulderX = SHOULDER_X;
  let widen = 1;
  let smoothDist = -1;
  let smoothRoot: Vector3 | undefined;
  let wasFirst = moveStatus.firstPerson;
  let blendFrom: CFrame | undefined;
  let blendT = BLEND_SECONDS;
  let lastFinal: CFrame | undefined;
  let prevVy = 0;
  let dip = 0;
  let dipVel = 0;
  let roll = 0;
  let frozen: CFrame | undefined;
  let knockouts = (player.GetAttribute('Knockouts') as number | undefined) ?? 0;
  let dropView = 0;
  // The drop view is for the first fall of a life, and over as soon as you look about (AAA audit 3.16).
  let dropFor: Model | undefined;
  let dropState: 'ready' | 'on' | 'done' = 'ready';
  let lookedBy = 0;
  let walkY: number | undefined;
  let gyroLast: CFrame | undefined;
  const climb = newClimb();
  // Which view suits which weapon, said once each (UX audit M24).
  const hinted = new Set<string>();
  let hintFor = '';
  RunService.Heartbeat.Connect(() => {
    const id = weaponStatus.current;
    const hum = player.Character?.FindFirstChildOfClass('Humanoid');
    if (id === hintFor || !hum || hum.Health <= 0 || state.GetAttribute('phase') !== 'live') return;
    hintFor = id;
    const def = WEAPONS[id];
    const first = moveStatus.firstPerson;
    const lobbed = def.mode === 'projectile' && def.splashRadius > 0;
    let line: string | undefined;
    if (id === 'PeaRailgun' && !first) line = `It aims best in first person: press ${keyLabel('view')}`;
    else if (lobbed && first && !onFootNow()) line = `Lobbed shots are easier to judge in third person: press ${keyLabel('view')}`;
    if (line === undefined || hinted.has(id)) return;
    hinted.add(id);
    toast(def.displayName.upper(), line);
  });

  // Kept between visits (AAA audit 3.11). Pressed while the camera has swapped by itself, it keeps that side.
  onAction('shoulder', () => {
    if (swapped) swapped = false;
    noteSettings({ shoulder: playerSettings().shoulder === 'right' ? 'left' : 'right' });
  });

  // Weight on knockouts: a few frames held still and a small punch in.
  player.GetAttributeChangedSignal('Knockouts').Connect(() => {
    const k = (player.GetAttribute('Knockouts') as number | undefined) ?? 0;
    // Only for the last enemy about: with others still shooting, a stopped view costs the next
    // fight (AAA audit 2.9). Shorter or none for players who turned motion down (2.10).
    if (k > knockouts && !enemyNear()) freezeFrame(0.09 * motionScale(playerSettings().shake));
    knockouts = k;
  });

  // Before Roblox moves the camera: take off last frame's additions.
  RunService.BindToRenderStep(UNDO, Enum.RenderPriority.Camera.Value - 1, () => {
    const cam = Workspace.CurrentCamera;
    if (!cam) return;
    if (applied && cam.CameraType === Enum.CameraType.Custom) cam.CFrame = cam.CFrame.mul(offset.Inverse());
    applied = false;
    offset = new CFrame();
    lookBefore = cam.CameraType === Enum.CameraType.Custom ? cam.CFrame.LookVector : undefined;
  });

  // After Roblox has placed the camera: add the feel.
  RunService.BindToRenderStep(FEEL, Enum.RenderPriority.Camera.Value + 1, (dt) => {
    const cam = Workspace.CurrentCamera;
    if (!cam) return;
    const settings = playerSettings();
    // Three choices (AAA audit 10.19): shakes and dips, the view leaning and floating, and the rush of speed.
    const shakes = motionScale(settings.shake);
    const tilts = motionScale(settings.tilt);
    const rush = motionScale(settings.speedFx);
    impulses.trauma = math.max(0, impulses.trauma - dt * 1.6);
    impulses.hitStop = math.max(0, impulses.hitStop - dt);
    impulses.fovPunch = math.max(0, impulses.fovPunch - dt * 5);
    const fovPunch = impulses.fovPunch;

    const character = player.Character;
    const hum = character?.FindFirstChildOfClass('Humanoid');
    const root = character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const alive = hum !== undefined && root !== undefined && hum.Health > 0;
    const v = alive ? root.AssemblyLinearVelocity : Vector3.zero;

    // Field of view: the player's choice, widened with speed, narrowed by aiming. The picker
    // stage sets its own.
    if (!pickerStatus.open && !inputGate.blocked) {
      // Held steady while shooting or aiming, so a flick turns the crosshair the same distance
      // at any speed (combat audit 4.02); it eases back once the shooting stops.
      const fighting = os.clock() - impulses.firedAt < 0.8 || aimZoom.amount > 0.05;
      widen += ((fighting ? 0 : 1) - widen) * math.min(1, dt * (fighting ? 8 : 2));
      const want = settings.fov + speedWiden(alive ? v.Magnitude : 0) * rush * widen;
      fov += (want - fov) * math.min(1, dt * 6);
      const punched = fov - 4 * fovPunch * shakes;
      cam.FieldOfView = punched + (aimZoom.fov - punched) * aimZoom.amount;
    }

    // Nothing here ever asks for a Fixed camera, but a match has started with one now and then: the
    // view stuck in the sky and the keys steering nothing. Hand it back to the player.
    if (cam.CameraType === Enum.CameraType.Fixed && alive) {
      cam.CameraType = Enum.CameraType.Custom;
      cam.CameraSubject = hum;
    }
    if (cam.CameraType !== Enum.CameraType.Custom || pickerStatus.open || !alive) {
      smoothDist = -1;
      smoothRoot = undefined;
      lastFinal = undefined;
      return;
    }

    // Look speed: the player's own, eased toward their aiming speed while aiming (item 87). The mouse
    // and a controller each have theirs, and the railgun's scope another (AAA audit 10.2, 10.3).
    const scoped = weaponStatus.current === 'PeaRailgun';
    const aimed = (speed: number) => 1 + (speed - 1) * aimZoom.amount;
    const look = settings.sensitivity * aimed(scoped ? settings.scopeSensitivity : settings.aimSensitivity);
    if (math.abs(UserInputService.MouseDeltaSensitivity - look) > 1e-3) UserInputService.MouseDeltaSensitivity = look;

    const first = moveStatus.firstPerson;
    const focus = cam.Focus.Position;
    let base = cam.CFrame;
    // A thumb that landed on FIRE and moved (AAA audit 12.1): taken every frame, so none is saved up.
    const dragX = touchLook.x;
    const dragY = touchLook.y;
    touchLook.x = 0;
    touchLook.y = 0;

    // Turning the view itself (kept): inverted look, gamepad sensitivity, aim assist.
    if (lookBefore) {
      const [y0, p0] = yawPitch(lookBefore);
      const [y1, p1] = yawPitch(base.LookVector);
      let dy = wrap(y1 - y0);
      let dp = p1 - p0;
      const pad = gamepadActive();
      const touch = !pad && inputKind() === 'touch';
      if (touch) {
        dy -= dragX * TOUCH_TURN.X;
        dp -= dragY * TOUCH_TURN.Y;
        // Roblox leaves touch out of its own look speed, so the player's is put in here.
        dy *= look;
        dp *= look;
      }
      if (settings.invertY) dp = -dp;
      if (pad) {
        const k = stickScale(settings.deadzone, settings.stickCurve);
        const aim = aimed(scoped ? settings.scopeSensitivity : settings.padAimSensitivity);
        dy *= settings.padSensitivity * aim * k;
        dp *= settings.padSensitivityY * aim * k;
      } else if (settings.sensitivityY !== settings.sensitivity) dp *= settings.sensitivityY / settings.sensitivity;
      if (dropState === 'on') lookedBy += math.abs(dy) + math.abs(dp);
      let yaw = y0 + dy;
      let pitch = p0 + dp;
      if (pad || touch) {
        const assist = assistFor(WEAPONS[weaponStatus.current]);
        // The player's strength (UX audit C2): off, low, normal or strong.
        // Touch has a strength of its own, and half the pull: mostly a slowdown (AAA audit 12.2).
        const power = AIM_ASSIST_SCALE[touch ? settings.touchAssist : settings.aimAssist];
        const target = power > 0 ? assistTarget(base, assist.cone, assist.range, [character!, cam]) : undefined;
        if (target) {
          // Friction: the view turns slower while it is over an enemy.
          const away = target.sub(base.Position);
          const fade = assistFade(away.Magnitude, assist.range);
          const friction = math.min(0.9, assist.friction * power * fade);
          yaw = y0 + dy * (1 - friction);
          pitch = p0 + dp * (1 - friction);
          // Magnetism: a gentle pull toward them, stronger while the stick is moving.
          const [ty, tp] = yawPitch(away.Unit);
          const half = math.atan2(BODY_HALF, away.Magnitude);
          const turning = math.abs(dy) + math.abs(dp) > 1e-4;
          const pull = assist.magnet * power * fade * dt * (touch ? (turning ? 0.5 : 0) : turning ? 1 : 0.35);
          yaw += math.clamp(edgeAngle(wrap(ty - yaw), half), -pull, pull);
          pitch += math.clamp(tp - pitch, -pull, pull);
        }
      }
      // Tilt the phone to fine-tune aim (UX audit C13): the change in the phone's turn since last frame.
      // Only when asked: while aiming unless the player picks otherwise (AAA audit 12.11).
      const firing = touchLook.firing || os.clock() - impulses.firedAt < 0.4;
      if (settings.gyroAim && UserInputService.GyroscopeEnabled && gyroOn(settings.gyroWhen, aimZoom.amount > 0.3, firing)) {
        const [ok, rot] = pcall(() => UserInputService.GetDeviceRotation()[1]);
        if (ok && typeIs(rot, 'CFrame')) {
          if (gyroLast) {
            const [rx, ry] = gyroLast.Inverse().mul(rot).ToEulerAnglesYXZ();
            yaw += math.clamp(ry, -0.2, 0.2) * 1.2 * settings.gyroSpeed;
            pitch += math.clamp(rx, -0.2, 0.2) * 1.2 * settings.gyroSpeed * (gyroFlips(settings) ? -1 : 1);
          }
          gyroLast = rot;
        }
      } else gyroLast = undefined;
      // LEVEL: back to the horizon after tilting has carried the view up or down (12.10).
      if (os.clock() - touchLook.levelAt < LEVEL_SECONDS) pitch -= pitch * math.min(1, dt * 14);
      // The scope's breathing drift (combat audit 4.04), kept like any other turn.
      yaw += scopeStatus.driftYaw;
      pitch += scopeStatus.driftPitch;
      scopeStatus.driftYaw = 0;
      scopeStatus.driftPitch = 0;
      // A sprayed weapon climbs and settles (AAA audit 2.20); pulling down against it counts.
      pitch += math.rad(climbStep(climb, impulses.climb, math.deg(p0 - pitch), dt));
      impulses.climb = 0;
      // And the sideways pattern, kept like any other turn.
      yaw -= math.rad(impulses.sway);
      impulses.sway = 0;
      pitch = math.clamp(pitch, -MAX_PITCH, MAX_PITCH);
      if (math.abs(wrap(yaw - y1)) > 1e-5 || math.abs(pitch - p1) > 1e-5) {
        const look = lookOf(yaw, pitch);
        const dist = base.Position.sub(focus).Magnitude;
        const pos = first ? base.Position : focus.sub(look.mul(dist));
        base = CFrame.lookAt(pos, pos.add(look));
        cam.CFrame = base;
      }
    }

    // Shoulder: eased across when swapped.
    if (!first) {
      const own = settings.shoulder === 'left' ? -1 : 1;
      if (!settings.autoShoulder) swapped = false;
      else if (os.clock() >= wallCheck) {
        wallCheck = os.clock() + 0.1;
        const params = new RaycastParams();
        params.FilterType = Enum.RaycastFilterType.Exclude;
        params.FilterDescendantsInstances = [character!, cam];
        params.RespectCanCollide = true;
        const head = root.Position.add(new Vector3(0, 1.5, 0));
        const right = new Vector3(base.RightVector.X, 0, base.RightVector.Z);
        const open = (side: number) => Workspace.Raycast(head, right.mul(side * (shoulderFor(character) + 1.6)), params) === undefined;
        if (open(own)) clearT += 0.1;
        else {
          clearT = 0;
          if (open(-own)) swapped = true;
        }
        if (clearT >= 1) swapped = false;
      }
      const shoulder = swapped ? -own : own;
      shoulderX += (shoulderFor(character) * shoulder - shoulderX) * math.min(1, dt * 10);
      hum.CameraOffset = new Vector3(shoulderX, hum.CameraOffset.Y, hum.CameraOffset.Z);
    }

    let pos = base.Position;
    let rot = base.Rotation;

    if (!first) {
      // Wall collision: Roblox pulls the camera in at once (so it never shows through a wall);
      // easing it back out stops it popping in and out along fences and barn walls.
      const away = pos.sub(focus);
      const d = away.Magnitude;
      if (d > 1) {
        if (smoothDist < 0 || d < smoothDist) smoothDist = d;
        else smoothDist += (d - smoothDist) * math.min(1, dt * 4);
        pos = focus.add(away.Unit.mul(smoothDist));
      }
      // A slight lag behind fast movement, caught up within a moment.
      smoothRoot = smoothRoot ? smoothRoot.Lerp(root.Position, math.min(1, dt * 14)) : root.Position;
      // Walking over bumps and up and down hills: the height follows a little softer, so the view
      // doesn't bob with every step of the ground (item 93). Flying and falling stay tight.
      if (!moveStatus.free && hum.FloorMaterial !== Enum.Material.Air) {
        walkY = walkY === undefined ? root.Position.Y : walkY + (root.Position.Y - walkY) * math.min(1, dt * 7);
        walkY = math.clamp(walkY, root.Position.Y - 1.5, root.Position.Y + 1.5);
      } else walkY = undefined;
      let lag = smoothRoot.sub(root.Position).mul(0.3 * tilts);
      if (lag.Magnitude > 2) lag = lag.Unit.mul(2);
      pos = pos.add(lag);
      if (walkY !== undefined) pos = pos.add(new Vector3(0, (walkY - root.Position.Y) * 0.8 * tilts, 0));
    } else smoothDist = -1;

    // First/third person: blend from where the camera was instead of cutting.
    if (first !== wasFirst) {
      wasFirst = first;
      blendFrom = lastFinal;
      blendT = 0;
    }
    if (blendFrom && blendT < BLEND_SECONDS) {
      blendT += dt;
      const k = math.clamp(blendT / BLEND_SECONDS, 0, 1);
      const e = k * k * (3 - 2 * k);
      pos = blendFrom.Position.Lerp(pos, e);
      rot = blendFrom.Rotation.Lerp(rot, e);
    }

    // Landing: a dip and a shake scaled by how fast the fall was.
    if (v.Y - prevVy > 25 && prevVy < -30) {
      dipVel -= landingDip(-prevVy) * 14 * shakes;
      shake(landingShake(-prevVy));
    }
    prevVy = v.Y;
    dipVel += (-dip * 160 - dipVel * 18) * dt;
    dip += dipVel * dt;
    pos = pos.add(new Vector3(0, dip, 0));

    // Tilt into slides and sharp turns.
    const side = v.Dot(rot.RightVector);
    const wantRoll = moveStatus.free || moveStatus.sliding ? tiltFor(side, moveStatus.sliding) * tilts : 0;
    roll += (wantRoll - roll) * math.min(1, dt * 6);

    // Battle royale drop (8.16): high above the farm, pull the camera up and back for a map view.
    const survival = state.GetAttribute('mode') === 'battle_royale' || state.GetAttribute('mode') === 'royale_teams';
    let wantDrop = 0;
    if (character !== dropFor) {
      dropFor = character;
      dropState = 'ready';
      lookedBy = 0;
      dropView = 0;
    }
    if (dropState === 'on' && (lookedBy > math.rad(4) || moveStatus.thrusting || hum.FloorMaterial !== Enum.Material.Air)) dropState = 'done';
    // Waiting in the sky for GO it's up there already, so letting go doesn't move the camera.
    const waiting = root.Anchored;
    if (survival && !first && (v.Y < -5 || waiting) && dropState !== 'done') {
      const params = new RaycastParams();
      params.FilterType = Enum.RaycastFilterType.Exclude;
      params.FilterDescendantsInstances = [character!];
      const below = Workspace.Raycast(root.Position, new Vector3(0, -400, 0), params);
      const h = below ? root.Position.Y - below.Position.Y : 400;
      wantDrop = math.clamp((h - 50) / 80, 0, 1);
      if (waiting && dropState === 'ready') dropView = wantDrop;
      if (wantDrop > 0) dropState = 'on';
    }
    // Eased up gently; handed back a good deal quicker.
    dropView += (wantDrop - dropView) * math.min(1, dt * (dropState === 'done' ? 6 : 2));
    if (dropView > 0.01) {
      const flat = new Vector3(rot.LookVector.X, 0, rot.LookVector.Z);
      const back = flat.Magnitude > 1e-3 ? flat.Unit : new Vector3(0, 0, -1);
      const high = root.Position.sub(back.mul(40)).add(new Vector3(0, 55, 0));
      const view = CFrame.lookAt(high, root.Position.add(back.mul(30)));
      pos = pos.Lerp(view.Position, dropView);
      rot = rot.Lerp(view.Rotation, dropView);
    }

    // Shake and jetpack rumble: small turns, noise-driven so they feel like a shudder, not jitter.
    const t = os.clock();
    const s = impulses.trauma * impulses.trauma * shakes;
    const rumble = moveStatus.thrusting ? 0.0035 * shakes : 0;
    const rx = (math.noise(t * 25, 1.3) * 0.06 * s) + math.noise(t * 40, 7.1) * rumble;
    const ry = (math.noise(t * 25, 4.7) * 0.06 * s) + math.noise(t * 40, 9.9) * rumble;
    const rz = math.noise(t * 25, 8.2) * 0.04 * s + roll;

    let final = new CFrame(pos).mul(rot).mul(CFrame.Angles(rx, ry, rz));

    // Never let the additions push the camera into a wall.
    if (!first) {
      const params = new RaycastParams();
      params.FilterType = Enum.RaycastFilterType.Exclude;
      params.FilterDescendantsInstances = [character!, cam];
      const to = final.Position.sub(focus);
      const hit = to.Magnitude > 0.1 ? Workspace.Raycast(focus, to, params) : undefined;
      if (hit && hit.Instance.CanCollide)
        final = new CFrame(hit.Position.sub(to.Unit.mul(0.5))).mul(final.Rotation);
    }

    // Hit-stop: hold the frame still for a moment.
    if (impulses.hitStop > 0) {
      frozen = frozen ?? lastFinal ?? final;
      final = frozen;
    } else frozen = undefined;

    offset = cam.CFrame.Inverse().mul(final);
    cam.CFrame = final;
    applied = true;
    lastFinal = final;
  });
}
