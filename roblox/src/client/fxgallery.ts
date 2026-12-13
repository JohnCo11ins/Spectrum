import { RunService, UserInputService, Workspace } from '@rbxts/services';
import { matchState } from 'shared/net';
import { WEAPON_IDS, WEAPONS } from 'shared/weapons';
import { blast, tracer } from './arsenalfx';
import { captureBurst } from './objectivefx';
import { eggBurst } from './weaponfx';
import { startle } from './worldfx';

/**
 * Effects gallery for checking effects in Studio (plan 4.24); does nothing in a live server.
 * F7 fires the next effect 30 studs in front of the camera (each weapon's blast or tracer, then
 * the capture burst and the egg burst). Shift+F7 steps the weather and time of day, locally.
 */
const WEATHER = ['clear', 'drizzle', 'storm'];
const CLOCKS = [14, 19.5, 8];

export function startFxGallery(): void {
  if (!RunService.IsStudio()) return;
  let i = 0;
  let w = 0;
  UserInputService.InputBegan.Connect((input, used) => {
    if (used || input.KeyCode !== Enum.KeyCode.F7) return;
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
      const def = WEAPONS[id];
      if (def.mode === 'projectile') blast(at, id, def.splashRadius > 0 ? def.splashRadius : 2);
      else tracer(id, cam.CFrame.Position.add(cam.CFrame.RightVector.mul(2)).sub(new Vector3(0, 1, 0)), [at]);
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
