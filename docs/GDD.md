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
- **Health and respawn** (`DT_ArmorCombat`): Light 75, Medium 110, Heavy 165 health; 3 s respawn at
  your team's spawn point farthest from enemies.

### Sprint 3 prototype loadout (`DT_Weapons`)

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

## 6. Bots

- v0 (Sprint 4): walk/ski authored routes, jet over obstacles, grab and run banners, shoot with simple
  leading.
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
| Grenade / pack / deploy | G / F / E | Bumpers |
| Interact | E | X / Square |
| Quick chat / ping | V / middle mouse | D-pad |

**Development keys** (grey-box builds only; they move to the options menu later): R respawn,
V first/third person (GDD target: quick chat), F4 free camera, F1 slope bands, F2 net stats,
F3 movement debug overlay, F6 network overlay, T tuning console (offline), G race your ghost on route
maps (GDD target: grenade). Sprint 3 gave 1/2 back to weapon slots; offline, the armor class is now
picked in the tuning console.

**Why Space skis and C jumps:** skiing is held for most of a match, so it gets the biggest key; jumping
is a rare, deliberate action (popping off a crest), so it sits under a finger that is otherwise free.

## 8. Presentation

See [ART_DIRECTION.md](ART_DIRECTION.md). Audio: distinct in-flight sounds for each projectile, wind by
speed, mortar whistle, announcer for banner events, priority mixing.
