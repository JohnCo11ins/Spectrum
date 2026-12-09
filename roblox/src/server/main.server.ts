import { Players, RunService } from '@rbxts/services';
import { publishTestBodies } from './game/characters';
import { startPoseRelay } from './game/pose';
import { Rounds } from './game/round';

// Cluckstorm server: characters spawn only when the round says so.
Players.CharacterAutoLoads = false;
Players.RespawnTime = 0;
startPoseRelay();
if (RunService.IsStudio()) task.spawn(publishTestBodies);
new Rounds().start();
print('[cluckstorm] server started');
