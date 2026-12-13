import { Players } from '@rbxts/services';
import { startRoster } from 'shared/roster';
import { publishBodies } from './game/characters';
import { startPoseRelay } from './game/pose';
import { Rounds } from './game/round';
import { prepareWeaponArt } from './game/weaponArt';
import { startSettingsStore } from './game/settingsStore';
import { startProfiles } from './game/profile';
import { startFeedback } from './game/feedback';
import { startHealth } from './game/health';

// Cluckstorm server: characters spawn only when the round says so.
startRoster();
Players.CharacterAutoLoads = false;
Players.RespawnTime = 0;
startPoseRelay();
startSettingsStore();
startProfiles();
startFeedback();
startHealth();
task.spawn(publishBodies);
task.spawn(prepareWeaponArt);
const rounds = new Rounds();
rounds.start();
print('[cluckstorm] server started');
