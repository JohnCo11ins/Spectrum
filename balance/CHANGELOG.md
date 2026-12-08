# Balance changelog

Every balance change ships as a data-table change in `balance/*.csv` (exported with
`npm run balance:export`), with one line here. Newest first. Evidence is the telemetry report
(`npm run report:telemetry`) or a playtest.

## Cluckstorm (ADR-0003)

Each animal gets its own strength and weakness. The time-to-kill bands in `balance/report.md` hold:
every carried weapon still kills a Pig in 0.5–6 s.

- **Chicken** (Light): grenades 3 → 4, takeExplosive 1.1 → 1.15.
- **Pig** (Medium): health 110 → 115, grenades 4 → 3, takeBullet 1 → 0.9, takeEnergy 1 → 1.15.
- **Cow** (Heavy): health 165 → 170, grenades 5 → 4, takeExplosive 0.9 → 0.85.
- Movement (DT_ArmorMovement) is unchanged: the route-timer lines and the time-trial ghosts are
  built on it, and its light-to-heavy spread already fits the three animals.
- Evidence: none yet. This is a design pass for the retheme, to be checked against telemetry from
  the first farm playtest.

## Sprint 7

- New sheet `vehicles.csv`: Skimmer, Swift, Ferry. First-pass numbers (GDD 3, Vehicles).
- New weapon rows: Swift Blaster, Ferry Cannon, Roadkill, Vehicle Blast (category 3, vehicle).
- New structure row: Launch Pad.
- New weapon column **vehicleScale** (damage multiplier against vehicles, default 1). **Seeker**
  1 → 2.5. Evidence: `balance/report.md` showed the lock-on counter needed 5 hits (12 s) to destroy a
  Skimmer and 14 (39 s) for a Ferry. Now it takes 2 hits (3 s) and 6 (15 s).

## Sprint 6

- **Seeker** damage 70 → 50, homing 90 → 45°/s, splash 5 → 4 m, refire 2.5 → 3 s. Evidence: it took
  35% of kills in simulated bot matches with 45% accuracy. After the change it is at 21.7%.
- **Big Thump** direct damage 120 → 100. Evidence: one direct hit killed a Medium, outside the new
  time-to-kill band (0.5–6 s against a Medium). Now two hits kill a Medium or a Heavy, and still
  one hit kills a Light.
- New rows: Sizzler, Longshot, Seeker, Pip, Zapper, Grinder; grenades Shove, Fizzle, Tripwire; packs
  Repair, Ammo, Jammer; deployables Motion Sensor, Inventory Beacon, Remote Station, Force Field,
  Jump Pad. First-pass numbers (GDD 3).

## Sprint 4

- First pass for the six Sprint 4 weapons, three classes and three packs (GDD 3).
