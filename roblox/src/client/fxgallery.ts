import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { matchState } from 'shared/net';
import { WEAPON_IDS, WEAPONS, type WeaponId } from 'shared/weapons';
import { blast, placeShot, releaseShot, shotHit, shotPart, shotPose, shotTick, tintShot, tracer, wakeShot } from './arsenalfx';
import { captureBurst } from './objectivefx';
import { bodyHit, eggBurst, fxParams, muzzleFlash } from './weaponfx';
import { hitFx } from './weaponhits';
import { startle } from './worldfx';

/**
 * Effects gallery for checking effects in Studio (plan 4.24, weapon effects plan 5.01); does
 * nothing in a live server. F7 plays the next weapon's whole sequence 30 studs in front of the
 * camera: the flash on the gun you're holding, the shot in flight (or its tracer), where it lands,
 * and a hit on each kind of animal beside it. After the twelve weapons come the capture burst and
 * the egg burst. Shift+F7 steps the weather and time of day, locally.
 */
const WEATHER = ['clear', 'drizzle', 'storm'];
const CLOCKS = [14, 19.5, 8];
const ANIMALS = ['Chicken', 'Pig', 'Cow'];

/** The ground (or whatever is there) under `at`. */
function groundUnder(at: Vector3): RaycastResult | undefined {
  return Workspace.Raycast(at.add(new Vector3(0, 20, 0)), new Vector3(0, -80, 0), fxParams());
}

/** Fly one of `id`'s shots from `from` to `to`, then land it there. */
function flyDemo(id: WeaponId, from: Vector3, to: Vector3, land: () => void): void {
  const def = WEAPONS[id];
  const part = shotPart(def, Players.LocalPlayer);
  tintShot(part, def);
  const dist = to.sub(from).Magnitude;
  // Slower than in a match, so it can be watched.
  const time = math.clamp(dist / math.min(def.projectileSpeed, 60), 0.4, 1.6);
  const lob = def.splashRadius > 0 ? dist * 0.25 : 0;
  let t = 0;
  let spin = 0;
  let woke = false;
  const step = RunService.RenderStepped.Connect((dt) => {
    t += dt;
    spin += dt * (def.splashRadius > 0 ? 9 : 25);
    const k = math.min(1, t / time);
    const pos = from.Lerp(to, k).add(new Vector3(0, math.sin(k * math.pi) * lob, 0));
    const ahead = from.Lerp(to, math.min(1, k + 0.02)).add(new Vector3(0, math.sin(math.min(1, k + 0.02) * math.pi) * lob, 0));
    placeShot(part, CFrame.lookAt(pos, ahead.sub(pos).Magnitude > 0.01 ? ahead : pos.add(to.sub(from))).mul(shotPose(id, spin)));
    shotTick(part, id, k * def.lifetime, def.lifetime);
    if (!woke) {
      wakeShot(part);
      woke = true;
    }
    if (k >= 1) {
      step.Disconnect();
      releaseShot(part);
      land();
    }
  });
}

/** Play `id`'s whole sequence at `at`. */
function showWeapon(id: WeaponId, cam: Camera, at: Vector3): void {
  const def = WEAPONS[id];
  const me = Players.LocalPlayer;
  muzzleFlash(me, id);
  const from = cam.CFrame.Position.add(cam.CFrame.RightVector.mul(2)).sub(new Vector3(0, 1, 0));
  const ground = groundUnder(at);
  const target = ground ? ground.Position : at;
  if (def.mode === 'projectile')
    flyDemo(id, from, target, () => {
      if (def.splashRadius > 0) blast(target, id, def.splashRadius);
      else if (ground) shotHit(id, ground);
    });
  else {
    tracer(id, from, [target], undefined, me);
    if (ground) shotHit(id, ground);
  }
  // A hit on each kind of animal, in a row beside it.
  const side = cam.CFrame.RightVector;
  ANIMALS.forEach((animal, i) => {
    task.delay(0.5 + i * 0.35, () => {
      const p = target.add(side.mul(8 + i * 4)).add(new Vector3(0, 2.5, 0));
      bodyHit(p, animal, def.damageType === 'bullet');
      hitFx(me.UserId, def.heal !== undefined && i === 0 ? 'heal' : 'direct', p, id);
    });
  });
}

export function startFxGallery(): void {
  if (!RunService.IsStudio()) return;
  let i = 0;
  let w = 0;
  UserInputService.InputBegan.Connect((input) => {
    // Studio itself marks F7 as handled, so `used` is ignored for this Studio-only key.
    if (input.KeyCode !== Enum.KeyCode.F7) return;
    const cam = Workspace.CurrentCamera;
    if (!cam) return;
    if (UserInputService.IsKeyDown(Enum.KeyCode.LeftShift)) {
      const state = matchState();
      const now = Workspace.GetServerTimeNow();
      state.SetAttribute('weatherFrom', WEATHER[w]);
      w = (w + 1) % WEATHER.size();
      state.SetAttribute('weather', WEATHER[w]);
      state.SetAttribute('weatherAt', now - 1000);
      state.SetAttribute('clock', CLOCKS[w]);
      state.SetAttribute('clockAt', now);
      state.SetAttribute('clockRate', 0);
      print(`[fx gallery] weather ${WEATHER[w]}, clock ${CLOCKS[w]}`);
      return;
    }
    const at = cam.CFrame.Position.add(cam.CFrame.LookVector.mul(30));
    const effects = WEAPON_IDS.size() + 2;
    const k = i % effects;
    i++;
    if (k < WEAPON_IDS.size()) {
      const id = WEAPON_IDS[k];
      showWeapon(id, cam, at);
      print(`[fx gallery] ${id}`);
    } else if (k === WEAPON_IDS.size()) {
      captureBurst(at, 0);
      print('[fx gallery] capture burst');
    } else {
      eggBurst(at, 8);
      print('[fx gallery] egg burst');
    }
    startle(at, 40);
  });
}
