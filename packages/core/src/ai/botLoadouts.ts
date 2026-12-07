import { DEPLOYABLE_NAMES, PACK_NAMES, type Loadout } from '../combat/armor.js';
import type { ArmorClass } from '../movement/params.js';
import { weaponId } from '../combat/weapons.js';
import { hashFloat } from '../math/rng.js';
import type { BotRole } from './ctfBot.js';

interface Kit {
  armor: ArmorClass;
  weapons: string[];
  grenade: string;
  pack: string;
  deployable: string;
}

/**
 * Bot loadouts by role (bots v1). Each role has a few kits so a team of bots
 * shows the whole arsenal; the bot's seed picks one. Every kit passes
 * validateLoadout (tested).
 */
export const BOT_KITS: Record<BotRole, Kit[]> = {
  // Fast cappers: light or medium, a finisher, energy for the run.
  attack: [
    {
      armor: 'Light',
      weapons: ['Ringer', 'Buzzline', 'Sizzler'],
      grenade: 'HandGrenade',
      pack: 'EnergyPack',
      deployable: 'JumpPad',
    },
    {
      armor: 'Light',
      weapons: ['Longshot', 'Pip', 'Sizzler'],
      grenade: 'Shove',
      pack: 'BoostPack',
      deployable: 'None',
    },
    {
      armor: 'Medium',
      weapons: ['Ringer', 'Seeker', 'Pip'],
      grenade: 'HandGrenade',
      pack: 'EnergyPack',
      deployable: 'JumpPad',
    },
    {
      armor: 'Medium',
      weapons: ['Bouncer', 'Buzzline', 'Sizzler'],
      grenade: 'Shove',
      pack: 'EnergyPack',
      deployable: 'JumpPad',
    },
  ],
  // Holders: heavy firepower and repairs near the flag, deployables around it.
  defend: [
    {
      armor: 'Heavy',
      weapons: ['Grinder', 'BigThump', 'Ringer', 'PatchBeam'],
      grenade: 'Tripwire',
      pack: 'ShieldPack',
      deployable: 'MiniTurret',
    },
    {
      armor: 'Heavy',
      weapons: ['Seeker', 'BigThump', 'Buzzline', 'PatchBeam'],
      grenade: 'Fizzle',
      pack: 'RepairPack',
      deployable: 'ForceField',
    },
    {
      armor: 'Medium',
      weapons: ['Pip', 'Zapper', 'PatchBeam'],
      grenade: 'Tripwire',
      pack: 'RepairPack',
      deployable: 'MotionSensor',
    },
  ],
  // Base raiders: jam the turrets, drop a beacon near the enemy base.
  sapper: [
    {
      armor: 'Medium',
      weapons: ['Ringer', 'Buzzline', 'Bouncer'],
      grenade: 'Fizzle',
      pack: 'JammerPack',
      deployable: 'InventoryBeacon',
    },
    {
      armor: 'Light',
      weapons: ['Pip', 'Sizzler', 'Ringer'],
      grenade: 'HandGrenade',
      pack: 'JammerPack',
      deployable: 'InventoryBeacon',
    },
  ],
};

export function kitLoadout(k: Kit): Loadout {
  return {
    armor: k.armor,
    weapons: k.weapons.map(weaponId),
    grenade: weaponId(k.grenade),
    pack: PACK_NAMES.indexOf(k.pack),
    deployable: DEPLOYABLE_NAMES.indexOf(k.deployable),
  };
}

/** The loadout a bot with this role and seed spawns with. */
export function botLoadout(role: BotRole, seed: number): Loadout {
  const kits = BOT_KITS[role];
  return kitLoadout(kits[Math.floor(hashFloat(seed, 3, 7) * kits.length) % kits.length]!);
}
