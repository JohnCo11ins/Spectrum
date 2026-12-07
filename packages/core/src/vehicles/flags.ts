import { defineFlag, type FlagDef } from '../flags.js';
import { VEHICLE_NAMES } from './vehicle.js';

/**
 * One kill switch per vehicle (`veh.<Name>.Enabled`). A vehicle flips on once it
 * passes the vehicle QA plan (TDD 9: enter, exit, seat switching, ejection and
 * roadkills under latency); a server can still turn one off.
 */
export const VEHICLE_FLAGS: readonly FlagDef[] = VEHICLE_NAMES.map((n) =>
  defineFlag({
    name: `veh.${n}.Enabled`,
    default: true,
    description: `${n} can be requested at Launch Pads`,
    sprint: 7,
  }),
);
