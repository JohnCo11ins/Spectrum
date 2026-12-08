/**
 * Readable names for data-table rows (the ids in DT_* stay as they are).
 * Anything not listed is split at its capitals: "RemoteStation" -> "Remote Station".
 */
const LABEL: Record<string, string> = {
  // Cluckstorm weapons (ADR-0003); the ids stay as they are.
  Ringer: 'Egg Launcher',
  Buzzline: 'Corn Popper',
  Bouncer: 'Pumpkin Lobber',
  BigThump: 'Milk-Churn Mortar',
  PatchBeam: 'Watering Can',
  Sizzler: 'Chili Blaster',
  Longshot: 'Peashooter',
  Seeker: 'Turnip Rocket',
  Pip: 'Seed Spitter',
  Zapper: 'Fence Zapper',
  Grinder: 'Hay Baler',
  HandGrenade: 'Pop',
  InventoryBeacon: 'Inventory Beacon',
};

export const itemLabel = (id: string): string =>
  LABEL[id] ?? id.replace(/([a-z])([A-Z])/g, '$1 $2');

/** One line per item for menus: what it does (shown under the option). */
export const ITEM_HINT: Record<string, string> = {
  Ringer: 'Splatting eggs: the all-rounder. Shoot your feet to egg-jump.',
  Buzzline: 'Popcorn chaingun. Spread grows; good against Cows.',
  Bouncer: 'Lobbed pumpkins that bounce and rest until touched.',
  BigThump: 'Heavy milk-churn mortar with a landing ring.',
  PatchBeam: 'Waters teammates and structures back to health.',
  Sizzler: 'Three-round chili burst, fast bolts.',
  Longshot: 'Pea sniper: damage scales with the energy it drains.',
  Seeker: 'Homing turnip: locks on enemies in front of you.',
  Pip: 'Sidearm: quick, light, reliable seeds.',
  Zapper: 'Electric fence shock: huge knockback up close.',
  Grinder: 'Hay baler: spins up, then shreds.',
  HandGrenade: 'Frag grenade.',
  Shove: 'Knockback grenade: launches everyone nearby.',
  Fizzle: 'EMP grenade: drains energy.',
  Tripwire: 'Proximity mine: arms after 1.5 s.',
  EnergyPack: 'Energy regenerates 50% faster.',
  BoostPack: '15% more jet force.',
  ShieldPack: 'Take 20% less damage; energy regenerates slower.',
  RepairPack: 'Health regenerates after 4 s without damage.',
  AmmoPack: 'Two extra grenades; one back every 20 s.',
  JammerPack: 'Hidden from sensors; turrets see you only up close.',
  MiniTurret: 'A small turret that guards where you put it.',
  MotionSensor: 'Spots enemies within 60 m for your team.',
  InventoryBeacon: 'You respawn at it while it stands.',
  RemoteStation: 'Change loadout here, no base power needed.',
  ForceField: 'A solid 8 m wall, facing where you look.',
  JumpPad: 'Launches anyone standing on it straight up.',
};
