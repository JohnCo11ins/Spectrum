/**
 * Readable names for data-table rows (the ids in DT_* stay as they are).
 * Anything not listed is split at its capitals: "RemoteStation" -> "Remote Station".
 */
const LABEL: Record<string, string> = {
  HandGrenade: 'Pop',
  InventoryBeacon: 'Inventory Beacon',
};

export const itemLabel = (id: string): string =>
  LABEL[id] ?? id.replace(/([a-z])([A-Z])/g, '$1 $2');

/** One line per item for menus: what it does (shown under the option). */
export const ITEM_HINT: Record<string, string> = {
  Ringer: 'Discs: the all-rounder. Shoot your feet to disc-jump.',
  Buzzline: 'Chaingun. Spread grows; good against Heavies.',
  Bouncer: 'Bouncing grenades that rest until touched.',
  BigThump: 'Heavy mortar with a landing ring.',
  PatchBeam: 'Repairs teammates and structures.',
  Sizzler: 'Three-round energy burst, fast bolts.',
  Longshot: 'Energy sniper: damage scales with the energy it drains.',
  Seeker: 'Homing missile: locks on enemies in front of you.',
  Pip: 'Sidearm: quick, light, reliable.',
  Zapper: 'Melee shock: huge knockback up close.',
  Grinder: 'Heavy chaingun: spins up, then shreds.',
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
