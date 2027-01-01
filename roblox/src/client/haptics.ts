import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { remote } from 'shared/net';
import { BUZZES, buzzWave, type Buzz } from 'shared/buzz';
import { WEAPONS } from 'shared/weapons';
import { impulses } from './camshake';
import { usingPad } from './holding';
import { moveStatus } from './controller';
import { onSettings, playerSettings, tryBuzz } from './settings';
import { weaponStatus } from './weapons';

/**
 * Vibration for controllers and phones (launch phase 3, item 110; AAA audit 12.12 and 12.13), with
 * Roblox's HapticEffect, which reaches both. Each thing that can be felt has a shape of its own
 * (shared/buzz.ts): light ticks for your own shots, landing, a full reload and the jetpack catching,
 * firmer ones for hits, and a long one for going down. Off, or softer, in Settings.
 */
const player = Players.LocalPlayer;
const made = new Map<Buzz, HapticEffect>();
let playing: { rank: number; until: number } = { rank: 0, until: 0 };

export function buzz(id: Buzz, force = 1): void {
  const s = playerSettings();
  if (!s.vibration) return;
  if (!usingPad() && !(UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled)) return;
  const b = BUZZES[id];
  // A light tick never cuts off a knock that matters more.
  const now = os.clock();
  if (now < playing.until && b.rank < playing.rank) return;
  playing = { rank: b.rank, until: now + b.wave[b.wave.size() - 1][0] / 1000 };
  pcall(() => {
    let e = made.get(id);
    if (!e) {
      e = new Instance('HapticEffect');
      e.Name = `Buzz_${id}`;
      e.Type = Enum.HapticEffectType.Custom;
      e.Parent = Workspace;
      made.set(id, e);
    }
    e.Stop();
    e.SetWaveformKeys(buzzWave(id, s.vibrationPower * force).map(([ms, v]) => new FloatCurveKey(ms, v, Enum.KeyInterpolationMode.Linear)));
    e.Play();
  });
}

export function startHaptics(): void {
  remote('Hit').OnClientEvent.Connect((attacker: unknown, victim: unknown, damage: unknown, kind: unknown, ko: unknown) => {
    if (kind === 'heal' || !typeIs(damage, 'number') || damage <= 0 || attacker === victim) return;
    if (victim === player.UserId) buzz(ko === true ? 'down' : 'hurt');
    else if (attacker === player.UserId) buzz(ko === true ? 'knockout' : 'hit');
  });
  tryBuzz.fn = () => buzz('hurt');
  onSettings((s) => {
    if (!s.vibration) for (const [, e] of made) e.Stop();
  });

  let firedAt = impulses.firedAt;
  let jetting = false;
  let fall = 0;
  const loading = new Set<string>();
  RunService.Heartbeat.Connect(() => {
    if (impulses.firedAt !== firedAt) {
      firedAt = impulses.firedAt;
      buzz('shot', math.clamp(0.5 + WEAPONS[weaponStatus.current].kick * 0.4, 0.5, 1.6));
    }
    if (moveStatus.thrusting !== jetting) {
      jetting = moveStatus.thrusting;
      if (jetting) buzz('jet');
    }
    const hum = player.Character?.FindFirstChildOfClass('Humanoid');
    const root = hum?.RootPart;
    if (hum && root && hum.Health > 0) {
      if (hum.FloorMaterial === Enum.Material.Air) fall = math.max(fall, -root.AssemblyLinearVelocity.Y);
      else {
        if (fall > 22) buzz('land', math.clamp(fall / 60, 0.5, 1.5));
        fall = 0;
      }
    } else fall = 0;
    for (const [id, on] of weaponStatus.reloading) {
      if (on) loading.add(id);
      else if (loading.has(id)) {
        loading.delete(id);
        // Called off part way: nothing to say.
        if (id === weaponStatus.current && (weaponStatus.ammo.get(id) ?? 0) >= WEAPONS[id].magazine) buzz('reload');
      }
    }
  });
}
