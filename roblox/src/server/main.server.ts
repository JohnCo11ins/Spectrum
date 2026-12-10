import { Players } from '@rbxts/services';
import { publishBodies } from './game/characters';
import { startPoseRelay } from './game/pose';
import { Rounds } from './game/round';
import { prepareWeaponArt } from './game/weaponArt';

// Cluckstorm server: characters spawn only when the round says so.
Players.CharacterAutoLoads = false;
Players.RespawnTime = 0;
startPoseRelay();
task.spawn(publishBodies);
task.spawn(prepareWeaponArt);
new Rounds().start();
print('[cluckstorm] server started');
