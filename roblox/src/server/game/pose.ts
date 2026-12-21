import { remote } from 'shared/net';
import { finite } from './limits';
import { isWeaponId } from 'shared/weapons';
import { Move } from 'shared/rig';
import { setCrouched } from './characters';

/**
 * Relays each animal's aim pitch, movement state (walking, jetting, sliding, in the air) and weapon from
 * its owner to everyone, as attributes on the character, so all clients animate it the same way.
 */
export function startPoseRelay(): void {
  const last = new Map<Player, number>();
  remote('Pose').OnServerEvent.Connect((player, pitch, move, weapon) => {
    if (!typeIs(pitch, 'number') || !typeIs(move, 'number')) return;
    if (!finite(pitch) || !finite(move)) return; // NaN or infinity
    const now = os.clock();
    if (now - (last.get(player) ?? 0) < 0.04) return; // at most about 20 a second, with slack for jitter
    last.set(player, now);
    const character = player.Character;
    if (!character) return;
    character.SetAttribute('AimPitch', math.clamp(pitch, -1.4, 1.4));
    character.SetAttribute('Move', math.clamp(math.floor(move), 0, 4));
    // Sliding lowers the hit shape too (combat audit 2.10): shots over a sliding animal's back miss.
    setCrouched(character, math.floor(move) === Move.Crouch || math.floor(move) === Move.Slide);
    if (isWeaponId(weapon)) character.SetAttribute('Weapon', weapon);
  });
}
