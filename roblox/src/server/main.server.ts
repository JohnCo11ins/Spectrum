import { Players } from '@rbxts/services';
import { publishBodies } from './game/characters';
import { startPoseRelay } from './game/pose';
import { Rounds } from './game/round';

// Cluckstorm server: characters spawn only when the round says so.
Players.CharacterAutoLoads = false;
Players.RespawnTime = 0;
startPoseRelay();
task.spawn(publishBodies);
new Rounds().start();
print('[cluckstorm] server started');
