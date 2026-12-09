import { remote } from 'shared/net';
import { WEAPONS, type WeaponId } from 'shared/weapons';

/**
 * Relays each animal's aim pitch, movement state (walking, jetting, sliding, in the air) and weapon from
 * its owner to everyone, as attributes on the character, so all clients animate it the same way.
 */
export function startPoseRelay(): void {
  const last = new Map<Player, number>();
  remote('Pose').OnServerEvent.Connect((player, pitch, move, weapon) => {
    if (!typeIs(pitch, 'number') || !typeIs(move, 'number')) return;
    if (pitch !== pitch || move !== move) return; // NaN
    const now = os.clock();
    if (now - (last.get(player) ?? 0) < 0.05) return; // at most 20 a second
    last.set(player, now);
    const character = player.Character;
    if (!character) return;
    character.SetAttribute('AimPitch', math.clamp(pitch, -1.4, 1.4));
    character.SetAttribute('Move', math.clamp(math.floor(move), 0, 3));
    if (typeIs(weapon, 'string') && WEAPONS[weapon as WeaponId] !== undefined) character.SetAttribute('Weapon', weapon);
  });
}
