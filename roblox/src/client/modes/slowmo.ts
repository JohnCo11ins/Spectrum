import { Lighting, TweenService, Workspace } from '@rbxts/services';
import { animTime } from '../animals';

/**
 * A slow-motion moment (plan 10.17, 10.18) on this screen only: every animal's animations and
 * every particle slow right down, colours drain a little and the edges soften, then it all
 * eases back. The game itself keeps its pace (the server runs everyone's physics), so this is
 * for big moments when nobody is mid-fight: a capture, the end of a round.
 */
let busy = false;

export function slowMo(seconds: number, factor: number): void {
  if (busy) return;
  busy = true;
  animTime.scale = factor;
  const emitters: ParticleEmitter[] = [];
  for (const d of Workspace.GetDescendants())
    if (d.IsA('ParticleEmitter') && d.TimeScale === 1) {
      d.TimeScale = factor;
      emitters.push(d);
    }
  const grade = new Instance('ColorCorrectionEffect');
  grade.Name = 'CluckstormSlowMo';
  grade.SetAttribute('Cluckstorm', true); // (the sky clears out any effect not marked as ours)
  grade.Parent = Lighting;
  const blur = new Instance('BlurEffect');
  blur.Size = 0;
  blur.SetAttribute('Cluckstorm', true);
  blur.Parent = Lighting;
  const into = new TweenInfo(0.25, Enum.EasingStyle.Quad, Enum.EasingDirection.Out);
  TweenService.Create(grade, into, { Saturation: -0.35, Contrast: 0.12, TintColor: Color3.fromRGB(255, 244, 225) }).Play();
  TweenService.Create(blur, into, { Size: 5 }).Play();
  task.delay(seconds, () => {
    const out = new TweenInfo(0.5, Enum.EasingStyle.Quad, Enum.EasingDirection.InOut);
    TweenService.Create(grade, out, { Saturation: 0, Contrast: 0, TintColor: new Color3(1, 1, 1) }).Play();
    TweenService.Create(blur, out, { Size: 0 }).Play();
    animTime.scale = 1;
    for (const e of emitters) if (e.Parent) e.TimeScale = 1;
    task.delay(0.55, () => {
      grade.Destroy();
      blur.Destroy();
      busy = false;
    });
  });
}
