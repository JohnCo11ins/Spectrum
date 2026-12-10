import { Players } from '@rbxts/services';
import { publishBodies } from './game/characters';
import { startPoseRelay } from './game/pose';
import { Rounds } from './game/round';
import { startBots } from './game/bots';
import { prepareWeaponArt } from './game/weaponArt';
import { startSettingsStore } from './game/settingsStore';
import { startProfiles } from './game/profile';

// Cluckstorm server: characters spawn only when the round says so.
Players.CharacterAutoLoads = false;
Players.RespawnTime = 0;
startPoseRelay();
startSettingsStore();
startProfiles();
task.spawn(publishBodies);
task.spawn(prepareWeaponArt);
const rounds = new Rounds();
rounds.start();
startBots(() => rounds.spawnPoints());
print('[cluckstorm] server started');
