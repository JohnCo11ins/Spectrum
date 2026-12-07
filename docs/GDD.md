# Spectrum: Game Design Document

Status: **draft for Gate 1 sign-off** · Sprint 1 · Names follow [NAMES.md](NAMES.md); code uses the
generic names. Every number here is a starting value that lives in a data table and is tuned in
playtests; none is hard-coded.

## 1. Core loop

Spawn at your base → pick a class and loadout at a Gear Booth → ski and jet across the map → attack
or defend the banner, base systems and routes → capture, return or hold → respawn and repeat. A match
lasts 20 minutes or ends at the capture limit.

## 2. Movement

Movement is the heart of the game (Pillar 1). It runs in a fixed 60 Hz simulation shared by client and
server, so it can be predicted online and replayed exactly.

### States

| State | Entered when | Feel |
| --- | --- | --- |
| **Walking** | On ground, ski not held | Responsive, fairly slow (about 7 m/s Light), high friction |
| **Skiing** | On ground, ski held | Near-zero friction; gravity projected onto the slope accelerates you; speed-dependent drag instead of a hard cap |
| **Airborne** | Not touching ground | Ballistic with tunable air control |
| **Jetting** | Jet held with energy above 0 | Upward thrust plus a smaller directional push from move input |

### Rules

- **Energy:** one pool per player that jetting drains and that regenerates over time. Heavy weapons
  (Longshot) and EMP also use it. The flag carrier regenerates more slowly.
- **Ski physics:** acceleration = gravity projected onto the surface; friction while skiing is near
  zero; drag grows with speed squared, so top speed comes from terrain, not a cap.
- **Landing:** landing on a downslope keeps momentum (velocity projected onto the surface); landing on
  flat ground or an upslope costs speed in proportion to the impact angle. No fall damage at launch.
- **Collision:** sweep-and-slide against the smoothed terrain and base geometry; no snagging on small
  bumps.
- **Air control:** tunable strength per class; enough to adjust a line, not enough to turn in mid-air.
- **Speed targets:** experienced players reach **250 km/h+** on the test map without glitches.
- **Camera:** first person by default, third person on V. Field of view widens from 80° to about 100° as
  speed approaches 250 km/h; a slight roll into turns; a short dip on hard landings. Wind and jet hiss
  are procedural audio that follow speed and thrust.

### Armor classes (`DT_ArmorMovement`)

| Value | Light (Dart) | Medium (Vanguard) | Heavy (Bastion) |
| --- | --- | --- | --- |
| Health | 75 | 110 | 165 |
| Energy | 100 | 90 | 80 |
| Mass (kg) | 90 | 120 | 180 |
| Jet thrust (relative) | 1.15 | 1.0 | 0.85 |
| Air control | 0.35 | 0.25 | 0.15 |
| Ground speed (m/s) | 7.5 | 6.5 | 5.5 |
| Weapon slots | 3 | 3 | 4 |
| Exclusive | Longshot | — | Big Thump, Grinder |

Silhouettes must read from 300 m: Light is slim with a small pack; Medium has a broad pack;
Heavy is bulky with an oversized pack and chunky boots.

## 3. Combat

- **Projectiles first.** Most weapons fire visible projectiles that inherit part of the shooter's
  velocity (`inheritance` in the data table). Leading shots is the core skill.
- **Server-authoritative hits.** Direct hits, splash, knockback and damage are decided on the server.
  The shooter sees their projectile instantly (client prediction); the server fast-forwards its copy
  by the shooter's latency (capped at 150 ms).
- **Hitscan weapons** (Buzzline) use server rewind: the server keeps one second of hitbox history and
  checks the shot at the shooter's view time.
- **Splash jumping:** self-damage is low and knockback is full, so discs under your feet launch you.
- **Mid-airs:** hitting an airborne player with a direct projectile plays a special sound, a kill-feed
  callout and counts toward stats.

- **No friendly fire.** Teammates cannot hurt or push each other; your own splash still does.
- **Health and respawn** (`DT_Armor`): Light 75, Medium 110, Heavy 165 health; 3 s respawn at
  your team's spawn point farthest from enemies.
- **Damage types** (Sprint 4): explosive, bullet, energy. Each class takes a multiplier per type
  (`DT_Armor` `take*`): Light takes 110% explosive; Heavy takes 90% explosive and 115% bullet, so
  chaingun fire is the answer to Heavies. Packs can scale damage taken (Shield Pack 80%).

### Classes and loadouts (Sprint 4, `DT_Armor`, `DT_Packs`, `DT_Deployables`)

| | Light | Medium | Heavy |
| --- | --- | --- | --- |
| Health | 75 | 110 | 165 |
| Weapon slots | 3 | 3 | 4 |
| Grenades | 3 | 4 | 5 |
| Packs | Energy, Boost | Energy, Boost, Shield | Energy, Shield |
| Deployable | none | Mini Turret | Mini Turret |
| Default weapons | Ringer, Buzzline, Patch Beam | Ringer, Buzzline, Bouncer | Ringer, Buzzline, Big Thump, Patch Beam |

- A loadout is the class, one weapon per slot, a grenade, a pack and a deployable. The server
  validates every request against the tables (`validateLoadout`); weapons list the classes that may
  carry them (Big Thump is Heavy only).
- **Inventory stations** apply a loadout at once (full health and energy, you keep a carried flag),
  only while the base has power and you stand within 4 m. Anywhere else the choice applies at your
  next respawn.
- **Packs:** Energy Pack regenerates energy 50% faster; Boost Pack adds 15% jet force (Light,
  Medium); Shield Pack takes 20% less damage but regenerates energy 15% slower (Medium, Heavy).
- **Mini Turret:** one per player, placed up to 6 m in front of you with Q; 120 health, 70 m range.

### Sprint 4 arsenal (`DT_Weapons`, tuned in `balance/weapons.csv`)

| | Ringer | Buzzline | Bouncer | Big Thump | Patch Beam | Hand Grenade |
| --- | --- | --- | --- | --- | --- | --- |
| Role | All-round discs | Finishing, anti-Heavy | Area denial | Base siege (Heavy) | Repair | Utility |
| Damage | 50 explosive | 7 bullet | 45 explosive | 120 explosive | none | 60 explosive |
| Refire | 1.1 s | 12/s | 0.8 s | 2 s | 15/s | 0.8 s |
| Projectile | 82 m/s, flat | Hitscan 280 m | 48 m/s, bounces, 1.8 s fuse | 58 m/s arc, explodes on contact | Beam 25 m | 30 m/s, bounces, 1.6 s fuse |
| Splash | 6.5 m | none | 7.5 m | 16 m | none | 8 m |
| Special | Disc jumps | Spread grows | Rests on the ground, goes off when touched | Landing ring for the shooter and everyone it will land near | Repairs teammates and structures (4 per tick) | G / middle mouse; class carries 3-5 |

Hits and time to kill per class are in `balance/report.md` (generated). First-pass numbers for the
Sprint 4 playtest, changed only in the spreadsheets.

### Sprint 3 prototype loadout (`DT_Weapons`, historical)

| | Ringer (disc launcher) | Buzzline (rapid-fire) |
| --- | --- | --- |
| Slot | 1 | 2 |
| Damage | 50 direct; splash falls off to 15% at 6.5 m | 7 per bullet |
| Refire | 1.1 s | 12 rounds per second |
| Projectile | 82 m/s, no gravity, inherits 50% of your velocity | Hitscan, 280 m range |
| Knockback | 1400 (full on yourself: disc jumps) | 45 per bullet |
| Self-damage | 30% of splash | none |
| Spread | none | 0.5° growing 0.22° per shot to 4°, recovers over time |
| Switch time | 0.3 s for either | |

A Light dies to two direct discs; a Medium needs two discs and splash, or one disc and some chaingun.
These are first-pass numbers for Gate 2 playtests, changed only in the data table.

### Launch arsenal

| Weapon | Type | Role | Notes |
| --- | --- | --- | --- |
| Disc launcher (Ringer) | Projectile, splash | All-round | The reference weapon; expected to lead kill share |
| Rapid-fire (Buzzline) | Hitscan | Finishing, anti-air | Spread grows with sustained fire |
| Grenade launcher (Bouncer) | Bouncing projectile | Area denial | Timed fuse |
| Mortar (Big Thump) | Arcing heavy projectile | Base siege | Heavy only; landing indicator for the shooter |
| Repair tool (Patch Beam) | Beam | Support | Repairs cores, turrets, deployables, teammates |
| Burst rifle (Sizzler) | Projectile burst | Mid-range | |
| Energy sniper (Longshot) | Hitscan | Long range | Light only; damage scales with energy drained |
| Missile launcher (Seeker) | Lock-on projectile | Anti-vehicle, anti-air | Flares break lock |
| Sidearm (Pip) | Projectile | Backup | |
| Melee shock (Zapper) | Melee | Close defence | Big knockback |
| Heavy chaingun (Grinder) | Hitscan | Heavy suppression | Spin-up time |

Grenades: frag (Pop), concussion knockback (Shove), EMP energy drain (Fizzle), proximity mine
(Tripwire). Packs: energy, shield, repair, ammo, sensor jammer, deployable turret. Deployables: small
turret, motion sensor, inventory beacon, force-field wall, remote station (per-team limits).

### Balance targets

- No single weapon above 25% of kills over a week of playtests, except the disc launcher.
- Vehicles below 20% of kills.
- Time-to-kill targets per class are set in Sprint 6 from telemetry.

## 4. Modes

### Capture the Flag (Banner Rally): main mode

- Two bases, each with a banner on a stand, Prism Cores (generators), turrets, sensors, Gear Booths
  and vehicle pads.
- Grab the enemy banner and touch it to your stand while yours is home to score.
- A dropped banner returns when an owner touches it or after 30 s.
- The flag carrier has reduced energy regeneration and a speed limit on jet thrust (tunable).
- Destroying a Prism Core powers down that base's turrets, sensors, booths and pads until it's repaired.
- 20 minutes or 5 captures; warm-up, scoreboard, map vote; mid-match join onto the team that needs players.
- Player counts: 16, 32 and 64 with map variants (spawns and flag distance adjusted).

**As built in Sprint 4** (`DT_CTF`, `game/ctf.ts`; every number is in the table):

- Warm-up 20 s, starting once 2 players are in; everyone respawns at their base when the match starts.
- Touch the enemy flag (2.2 m) to take it. The carrier moves at 75% top speed with 70% energy regen
  and 90% jet force. Dying drops the flag with a small toss; it returns to its stand when an owner
  touches it or after 30 s. Capture by touching your stand (3 m) while your flag is home.
- 20 minutes or 5 captures; the winner screen and the scoreboard show for 25 s while players vote
  for the next map, then the most-voted map loads (no votes or a tie: the next map in the rotation).
- **Power:** a team has power while any of its generators is online. Without power, its turrets and
  inventory stations stop (sensors too). A destroyed structure comes back online when repaired to 50%.
- **Base turrets** (400 health, 140 m) lead their target imperfectly and need a clear line of sight.
- **Score:** capture 100, flag return 15, kill 10, destroying a structure 25, 5 per 100 health repaired.
- **Team balance:** people join the smaller team (at most one apart); bots fill to the server's bot
  target and leave as people arrive.

### Arena

4v4 to 8v8, small maps without vehicles, rounds with fixed loadouts per round, competitive scoring.

### Tutorial and Time Trials

Interactive tutorial (walk, ski, jet, land on downslopes, lead a shot, grab a banner). Time-trial
courses with developer ghosts and leaderboards.

## 5. Maps

- CTF maps about 2 km across, two mirrored bases with Prism Core rooms, three routes between flags,
  landmarks every 300 to 500 m so players can navigate at speed.
- Every map goes grey-box → playtest → art → performance pass. Art never changes playtested routes.
- **Proving Grounds** (Sprint 1 test terrain): rolling hills, a slope gallery of 10/20/30/40°, a ski
  run with rollers, three kickers and two placeholder bases.
- **Frostline** (`ctf_frostline`, Sprint 4 grey-box): 2.56 km square, point-symmetric (team 1's half
  is team 0's rotated 180°). Bases Sunflare (south) and Tidewave (north), flags 1.47 km apart. Each
  base: a keep with the flag pad on its deck, a generator hall with one door, an armory with two
  stations, a third station by the generator, two turrets and a sensor mast. Three routes (West,
  Centre around the Spire, East) with landmarks along each.

## 6. Bots

- v0 (Sprint 4, done): roles (half attack, a quarter defend, a quarter sap generators); follow the
  map's authored routes, ski downhill, jet over obstacles and around blocks; take and carry flags,
  return dropped ones; destroy the enemy generator and repair their own with the Patch Beam; aim with
  imperfect lead that gets worse with target speed. They fill empty slots and leave as people join.
- v1 (Sprint 6): choose loadouts by role, defend, repair, place deployables, lead by projectile speed.
- Vehicles (Sprint 7): drive the Skimmer, ride the Ferry.

## 7. Controls (defaults)

| Action | Mouse and keyboard | Controller |
| --- | --- | --- |
| Move | WASD | Left stick |
| Look | Mouse | Right stick (aim assist only in controller pools) |
| Jet | Right mouse or Left Shift | Left trigger |
| Ski | Space (hold) | A / Cross (hold) |
| Jump | C | B / Circle |
| Fire | Left mouse | Right trigger |
| Switch weapon | 1 to 4, wheel | Y / Triangle |
| Grenade / pack / deploy | G or middle mouse / (passive) / Q | RB / - / LB |
| Interact (inventory station) | E | X / Square |
| Loadout menu | B | Start |
| Scoreboard | Tab (hold) | Back / Select (hold) |
| Quick chat / ping | V / middle mouse | D-pad |

**Development keys** (grey-box builds only; they move to the options menu later): R respawn,
V first/third person (GDD target: quick chat), F4 free camera, F1 slope bands, F2 net stats,
F3 movement debug overlay, F6 network overlay, T tuning console (offline), G race your ghost on route
maps (GDD target: grenade). Sprint 3 gave 1/2 back to weapon slots; offline, the armor class is now
picked in the tuning console.

**Why Space skis and C jumps:** skiing is held for most of a match, so it gets the biggest key; jumping
is a rare, deliberate action (popping off a crest), so it sits under a finger that is otherwise free.

## 8. Presentation

See [ART_DIRECTION.md](ART_DIRECTION.md) (palette locked in Sprint 5). Front end (Sprint 5): main menu
over the live scene, settings (quality, field of view, sensitivity, invert Y, volumes, hints), pause,
controls; keyboard, mouse and controller throughout. Audio v1 (Sprint 5) has weapons, turrets,
explosions, movement, interface sounds and wind; music and the announcer wait for the owner's
decision on contractors or licensed packs. Audio target: distinct in-flight sounds for each projectile, wind by
speed, mortar whistle, announcer for banner events, priority mixing.
