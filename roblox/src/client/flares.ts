import { RunService } from '@rbxts/services';
import { WEAPONS, type WeaponId } from 'shared/weapons';
import { placeShot, releaseShot, shotPart, wakeShot } from './arsenalfx';

/** Flares in the air: only the look of them. The server says where each one bursts and who it finds. */
interface Flying { part: BasePart; from: Vector3; way: Vector3; far: number; speed: number; t: number }
let flying: Flying[] = [];

RunService.RenderStepped.Connect((dt) => {
  if (flying.size() === 0) return;
  for (const f of flying) {
    f.t += dt;
    const at = f.from.add(f.way.mul(math.min(f.far, f.t * f.speed)));
    placeShot(f.part, CFrame.lookAt(at, at.add(f.way)));
  }
  flying = flying.filter((f) => {
    if (f.t * f.speed < f.far) return true;
    releaseShot(f.part);
    return false;
  });
});

/** Send a flare from the pistol to where it will burst. */
export function throwFlare(id: WeaponId, from: Vector3, to: Vector3): void {
  const way = to.sub(from);
  if (way.Magnitude < 1) return;
  const part = shotPart(WEAPONS[id]);
  placeShot(part, CFrame.lookAt(from, to));
  wakeShot(part);
  flying.push({ part, from, way: way.Unit, far: way.Magnitude, speed: WEAPONS[id].projectileSpeed, t: 0 });
}
