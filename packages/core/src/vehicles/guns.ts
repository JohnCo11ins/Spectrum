import { weaponId } from '../combat/weapons.js';
import { VEHICLE_NAMES } from './vehicle.js';

/** The driver's gun per vehicle kind (DT_Weapons id), -1 for none: the Swift's twin blasters. */
const DRIVER_GUNS: Record<string, string> = { Swift: 'SwiftBlaster' };
/** The gunner seat's weapon per vehicle kind: the Ferry's belly cannon. */
const GUNNER_GUNS: Record<string, string> = { Ferry: 'FerryCannon' };

const ids = (t: Record<string, string>) => VEHICLE_NAMES.map((n) => (t[n] ? weaponId(t[n]!) : -1));
const DRIVER = ids(DRIVER_GUNS);
const GUNNER = ids(GUNNER_GUNS);

export const vehicleGun = (kind: number): number => DRIVER[kind] ?? -1;
export const gunnerGun = (kind: number): number => GUNNER[kind] ?? -1;
