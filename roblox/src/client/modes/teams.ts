import { RunService, Workspace } from '@rbxts/services';
import { TEAM_COLORS } from 'shared/net';
import { fxScale } from '../fxbudget';
import { FX } from '../fxstyle';
import { TEX, emitter, fade, grow } from '../weaponfx';
import { deco, ground, num, state } from './kit';

/**
 * Pen Fight milestones (plan 10.13): when a team reaches a quarter, half and three quarters of
 * the knockouts it needs, rockets go up from its base and burst in its colour (the banner comes
 * from the server's announcer).
 */
function rocket(from: Vector3, height: number, color: Color3, delay: number): void {
  task.delay(delay, () => {
    const shell = deco(Workspace, new Vector3(0.8, 0.8, 0.8), color, Enum.Material.Neon, Enum.PartType.Ball);
    const a0 = new Instance('Attachment');
    a0.Parent = shell;
    const sparks = emitter(a0, {
      texture: TEX.sparks, color: FX.butter, size: grow(0.9, 0), lifetime: [0.4, 0.7], speed: [2, 5], spread: 20, light: 1,
    });
    sparks.EmissionDirection = Enum.NormalId.Bottom;
    sparks.Rate = 60;
    const whistle = new Instance('Sound');
    whistle.SoundId = 'rbxasset://sounds/action_falling.ogg';
    whistle.PlaybackSpeed = 2.2;
    whistle.Volume = 0.35;
    whistle.Parent = shell;
    whistle.Play();
    const drift = new Vector3(math.random(-12, 12), 0, math.random(-12, 12));
    const t0 = os.clock();
    const rise = 1.1;
    let conn: RBXScriptConnection | undefined;
    conn = RunService.RenderStepped.Connect(() => {
      const t = math.min(1, (os.clock() - t0) / rise);
      const eased = 1 - (1 - t) * (1 - t);
      shell.CFrame = new CFrame(from.add(new Vector3(0, height * eased, 0)).add(drift.mul(t)));
      if (t < 1) return;
      conn?.Disconnect();
      sparks.Rate = 0;
      shell.Transparency = 1;
      const burstAt = new Instance('Attachment');
      burstAt.WorldPosition = shell.Position;
      burstAt.Parent = Workspace.Terrain;
      const stars = emitter(burstAt, {
        texture: TEX.glint, color: new ColorSequence(color, color.Lerp(Color3.fromRGB(255, 255, 255), 0.35)), size: grow(3.2, 0.6), transparency: fade(0, 1),
        lifetime: [1.2, 2], speed: [35, 45], spread: 180, drag: 2.5, accel: new Vector3(0, -8, 0), light: 1,
      });
      const glitter = emitter(burstAt, {
        texture: TEX.sparks, color: FX.gold, size: grow(1, 0), lifetime: [1.5, 2.5], speed: [15, 30], spread: 180, drag: 2, accel: new Vector3(0, -10, 0), light: 1,
      });
      stars.Emit(math.floor(70 * fxScale()) + 20);
      glitter.Emit(math.floor(40 * fxScale()) + 10);
      const flash = new Instance('PointLight');
      flash.Color = color;
      flash.Range = 60;
      flash.Brightness = 6;
      flash.Parent = burstAt;
      const pop = new Instance('Sound');
      pop.SoundId = 'rbxasset://sounds/impact_explosion_03.mp3';
      pop.PlaybackSpeed = 1.5;
      pop.Volume = 0.5;
      pop.RollOffMaxDistance = 1500;
      pop.Parent = shell;
      pop.Play();
      task.spawn(() => {
        for (let i = 0; i < 15; i++) {
          flash.Brightness = 6 * (1 - i / 15);
          task.wait(0.04);
        }
      });
      task.delay(3, () => {
        burstAt.Destroy();
        shell.Destroy();
      });
    });
  });
}

export function startTeams(): void {
  let last = tostring(state.GetAttribute('milestone') ?? '');
  state.GetAttributeChangedSignal('milestone').Connect(() => {
    const v = tostring(state.GetAttribute('milestone') ?? '');
    if (v === last || v === '') return;
    last = v;
    const team = tonumber(v.split(':')[0]) ?? 0;
    const x = num(`base${team}X`);
    const z = num(`base${team}Z`);
    const base = new Vector3(x, ground(x, z), z);
    for (let i = 0; i < 6; i++) rocket(base.add(new Vector3(math.random(-15, 15), 2, math.random(-15, 15))), 70 + math.random(0, 30), i % 2 === 0 ? TEAM_COLORS[team] : FX.gold, i * 0.35);
  });
}
