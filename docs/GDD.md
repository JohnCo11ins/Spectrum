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

### Packs and deployables (Sprint 6)

| Pack | Classes | Effect |
| --- | --- | --- |
| Energy | all | Energy regenerates 50% faster |
| Boost | Light, Medium | 15% more jet force |
| Shield | Medium, Heavy | 20% less damage taken, energy regenerates 15% slower |
| Repair | all | 6 health a second, starting 4 s after the last hit |
| Ammo | all | 2 extra grenades; one comes back every 20 s |
| Jammer | Light, Medium | Hidden from motion sensors; turrets only see you inside 35% of their range; energy regenerates 10% slower |

| Deployable | Classes | Per player | Health | What it does |
| --- | --- | --- | --- | --- |
| Mini Turret | Medium, Heavy | 1 | 120 | Shoots enemies within 70 m (needs no base power) |
| Motion Sensor | all | 2 | 120 | Marks enemies within 60 m for the whole team (a diamond over their head) |
| Inventory Beacon | all | 1 | 100 | You respawn at it while it stands |
| Remote Station | Medium, Heavy | 1 | 250 | An inventory station anywhere (4 m reach) |
| Force Field | Medium, Heavy | 1 | 500 | An 8 m by 4 m wall, square to where you face; blocks movement |
| Jump Pad | Light, Medium | 1 | 150 | Launches anyone who steps on it 34 m/s straight up |

- Deployed structures are placed up to 6–8 m in front of you (Q), snapped to 1 cm and a quantised
  facing, so walls and pads are exactly the same on the server and in every client's prediction.
- Teammates can repair them with the Patch Beam; enemies destroy them; changing your deployable
  removes the old one.

### Sprint 6 arsenal: 12 carried weapons, 4 grenades (`DT_Weapons`, tuned in `balance/weapons.csv`)

The Sprint 4 six (below) plus:

| | Sizzler | Longshot | Seeker | Pip | Zapper | Grinder |
| --- | --- | --- | --- | --- | --- | --- |
| Role | Mid-range burst | Long range (Light) | Anti-air lock-on | Sidearm | Close defence | Heavy suppression |
| Damage | 16 energy × 3 | 80 energy at full charge | 50 explosive | 14 energy | 35 energy | 8 bullet |
| Refire | 3-round burst every 0.9 s | 1.2 s | 3 s | 4/s | 0.8 s | 20/s after a 0.75 s spin-up |
| Projectile | 150 m/s, flat | Hitscan 600 m | 55 m/s, turns 45°/s toward the nearest enemy in a 20° cone within 250 m | 120 m/s, flat | Hitscan 4.5 m | Hitscan 260 m, spread grows |
| Special | Small splash (1.5 m) | Drains up to 40 energy; damage scales with what it drained (fires from 25%) | Crosshair ring shows a lock | | 2600 knockback | Barrels spin down twice as fast as they spin up |

| Grenade | Pop (Hand Grenade) | Shove | Fizzle | Tripwire |
| --- | --- | --- | --- | --- |
| Effect | 60 explosive, 8 m | 8 damage, 4200 knockback, 10 m | 15 energy and drains 60 energy, 9 m | Mine: arms after 1.5 s, goes off when an enemy comes within 4 m, 75 explosive; lasts a minute |

Mid-air hits (a direct projectile hit on an airborne player) are counted per weapon in telemetry and
called out in the kill feed. There is no mid-air damage bonus: the decision waits for playtest
telemetry.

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
- Vehicles below 20% of kills (Sprint 7: 1.0% in simulated bot matches, `npm run report:telemetry`).
- **Time to kill (Sprint 6):** every carried weapon kills a Medium with direct hits in 0.5 to 6 s.
  `balance/report.md` flags any weapon outside the band.
- **Kill share** is measured by match telemetry (`npm run report:telemetry`). In 30 minutes of
  simulated 24-bot matches the worst weapon is the Seeker at 21.7% (Sprint 6 record).

### Vehicles (Sprint 7, `DT_Vehicles`, tuned in `balance/vehicles.csv`)

Vehicles get you across the map and through a defence. They must never replace infantry play.

| Vehicle | Role | Seats | Health | Top speed | Weapon | Counters |
| --- | --- | --- | --- | --- | --- | --- |
| Skimmer (hover bike) | Fast solo transport, flag-runner support | 1, open | 300 | 223 km/h | none (roadkill) | Anything; the rider can be shot off |
| Swift (light fighter) | Air superiority, harassment | 1, closed | 400 | 342 km/h | Swift Blaster (energy, nose guns) | Seeker; 3 flares |
| Ferry (transport) | Squad drop-off, mobile gun | 5: pilot, belly gunner, 3 open benches | 900 | 187 km/h | Ferry Cannon (gunner, explosive) | Seeker, Big Thump, focused fire; 4 flares |

- **Launch Pads**, one per base: stand on yours and press E to pick a vehicle. A pad needs base power
  and must be clear. Team limits are Skimmer 4, Swift 2 and Ferry 1. Cooldowns per team are 20, 40
  and 60 s.
- **Seats:** E enters the nearest friendly vehicle's first free seat and exits again. While seated,
  1 to 5 switch seats and weapons are holstered. A flag carrier can't get in, and riders can't pick
  up flags.
- **Exits:** step off beside the vehicle when it is slow and grounded. Above 12 m/s or in the air
  you are ejected upward and keep your jet pack.
- **Driving:** the view steers. W/S throttle, A/D strafe, Shift boosts on a vehicle energy pool, and
  right mouse (or G) drops a flare. In the Ferry, Space climbs and C descends. Fliers never stall:
  their lift fades in with airspeed and their momentum swings toward the nose.
- **Damage:** explosives hit vehicles harder (×1.25 to 1.3), bullets and energy softer (×0.5 and
  ×0.8). The Seeker deals ×2.5 against vehicles (`vehicleScale` column): two hits destroy a Skimmer,
  six a Ferry. Crashes hurt the vehicle. Hitting an enemy above 14 to 20 m/s is a roadkill.
- **Destruction:** riders are thrown out, the wreck burns for 6 to 8 s and explodes (Vehicle Blast,
  9 m splash). An empty vehicle is removed after 45 to 60 s.
- **No-vehicle zones** cover each base's keep, generator hall and armory, up to 22 m above the
  ground. Vehicles bounce off them, so attackers bail out short of the flag.
- **Kill switches:** `veh.Skimmer.Enabled`, `veh.Swift.Enabled`, `veh.Ferry.Enabled` (default on).
  The pad menu greys out disabled vehicles.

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

**As built in Sprint 9** (`DT_Arena`, `DT_ArenaLoadouts`, `game/arena.ts`):

- Rounds of elimination: a 6 s freeze (everyone respawns at their side in the round's loadout and
  nobody can be hurt), then up to 120 s live with **no respawns**. The round goes to the last team
  standing; at the time limit, to the team with more players alive; otherwise it is a draw.
- First to 5 rounds wins (at most 9 rounds); the match then ends with the usual winner screen,
  scoreboard and vote between arena maps.
- **Fixed loadouts:** everyone plays the same loadout each round, in a rotation of six
  (Skirmish, Discs Only, Heavy Metal, Long Range, Brawl, Featherweight). No deployables; stations
  and the loadout menu are refused while a round runs.
- **Score:** kill 10; each player on the team that takes a round 25, plus 5 for being alive at the
  end. The scoreboard's Caps column reads Rounds.
- Round wins travel where CTF captures do (protocol and HUD unchanged); `round` events drive the
  HUD clock ("ROUND 3 · GET READY") and toasts.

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
- **Sprint 9 CTF maps.** All share Frostline's base kit (keep, generator hall, armory, turrets,
  sensor, launch pad), so the bases play the same and the terrain does the talking:
  - **Emberfall** (`ctf_emberfall`, theme ember): 2.4 km. Bases Cinderhold and Ashgate on mesas
    1.3 km apart above a sunken caldera. West: a long ski run; East: an ash ridge; Centre: down the
    Ash Ramp past the Ember Stack, crossing a lava ravine.
  - **Verdance** (`ctf_verdance`, theme grove): 2.8 km, the biggest map. Bases Thornwood and
    Fernhollow 1.6 km apart. Two long rolling meadows (the fastest ski lines in the game) and a
    causeway up to Tarn Hill in the middle, with a forested glen beside it.
  - **Duskreach** (`ctf_duskreach`, theme dusk): 2.56 km. Bases Gloamspire and Starfall 1.4 km
    apart on a high mesa. West Canyon: a sheltered ski line; the Rift: a cliff-walled shortcut;
    the Reach: an exposed ridge over the centre to the Gloamshard.
- **Player-count variants (Sprint 9).** Every CTF map has 16-, 32- and 64-player layouts. The
  authored map is the 32-player one; `variants` in the map file moves the bases (and their pads)
  toward or away from the centre and narrows or widens the mountain ring. A server picks the
  variant for its `maxPlayers` (16 or fewer: `@16`; 33 or more: `@64`), e.g. `ctf_frostline@64`.
  16-player flags are 40% closer, 64-player flags about 20% further apart.
- **Arena maps (Sprint 9).** 800 m square, about 500 m playable, spawns and cover only:
  - **Kiln** (`arena_kiln`, ember): a sunken volcanic bowl; teams start on opposite rims, the
    floor is open but for the Chimney and a ring of basalt cover.
  - **Glade** (`arena_glade`, grove): a terraced forest clearing; a high terrace, a ski chute and
    kickers link the tiers round a sunken glade.

## 6. Bots

- v0 (Sprint 4, done): roles (half attack, a quarter defend, a quarter sap generators); follow the
  map's authored routes, ski downhill, jet over obstacles and around blocks; take and carry flags,
  return dropped ones; destroy the enemy generator and repair their own with the Patch Beam; aim with
  imperfect lead that gets worse with target speed. They fill empty slots and leave as people join.
- v1 (Sprint 6, done):
  - **Role kits** (`ai/botLoadouts.ts`) cover every weapon, grenade, pack and deployable.
  - **Weapon choice** is scored from each weapon's data: range, splash, homing, spin-up, burst and
    charge.
  - **Aim:** they lead by projectile speed (half as much for homing shots). Their miss distance is
    capped in metres, so long-range hitscan is usable.
  - **Grenades:** thrown on a low arc. Defenders mine the flag stand.
  - **Deployables:** defenders place theirs by the flag, sappers drop a beacon near the enemy
    base, and attackers set jump pads outside home.
  - **Repair:** defenders repair any damaged team structure.
  - **Escort:** they ride alongside their carrier.
  - **Capping:** they hop onto flag stands, start the route home from the right waypoint and
    thrust home while carrying.
- Vehicles (Sprint 7, done):
  - **Skimmer drivers:** about half the attackers walk to their Launch Pad when they spawn near it,
    take a Skimmer if the team limit allows, drive their route with boost pulses and bail out
    110 m short of the enemy flag, when stuck or below 25% health. Refusals back them off for 30 s.
  - **Ferry riders:** attackers and sappers board a friendly piloted Ferry waiting within 40 m. The
    belly gunner shoots enemies; riders hop off near the enemy base or after 10 s parked. Bots
    don't fly the Swift or pilot the Ferry.
  - **Threat-aware carriers:** a carrier picks the route home with the fewest enemies near it.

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
| Interact (inventory station, Launch Pad, enter/exit vehicle) | E | X / Square |
| Vehicle: boost / flare / climb / descend | Shift / right mouse or G / Space / C | LT / RB / A / B |
| Vehicle: change seat | 1 to 5 | - |
| Loadout menu | B | Start |
| Scoreboard | Tab (hold) | Back / Select (hold) |
| Quick chat / ping / command map | Z / F / M | D-pad up / left / right (in quick chat: up next line, down send) |
| First / third person | V | - |
| Respawn | R | - |
| Chat / team chat (online) | Enter / Y | - |
| Push to talk (team voice) | X (Settings: Z, Caps Lock, Left Alt) | - |
| Vote yes / no (vote kick) | F9 / F10 | - |

Every keyboard and mouse action can be rebound (Settings → Key bindings, two keys each; a key does
one thing, so binding it moves it off any other action).

**Development keys:** F4 free camera, F1 slope bands, F2 net stats,
F3 movement debug overlay, F6 network overlay, T tuning console (offline), G race your ghost on route
maps (GDD target: grenade). Sprint 3 gave 1/2 back to weapon slots; offline, the armor class is now
picked in the tuning console.

**Why Space skis and C jumps:** skiing is held for most of a match, so it gets the biggest key; jumping
is a rare, deliberate action (popping off a crest), so it sits under a finger that is otherwise free.

## 7a. Playing online (Sprint 8)

- **Getting into a match:** Play online → sign in (as a guest, or with an account that keeps stats
  across devices) → **Quick play** puts you, and your party, into the fullest running match in your
  region, or starts a new server. The **server browser** lists official and community servers with
  map, region and players.
- **Parties:** up to four. The leader starts matches; everyone lands on the same team.
- **Profile:** matches, wins, K/D, captures, mid-air kills and time played. Only official servers
  count.
- **Talking:** all chat and team chat; team voice with push to talk (off until turned on in
  Settings). Everyone can mute anyone, for chat and voice.
- **Fair play:** the server decides everything that counts, so speed, fire-rate and teleport cheats
  have nothing to change. **Esc → Players** reports a player (cheating, abuse, griefing, name); the
  report carries a replay. A team can vote a player out (most of the team, 15 minutes off that
  server). Moderators ban; a ban reaches running matches within seconds.
- **Community servers:** players with an account can host their own servers with house rules
  (docs/COMMUNITY_SERVER.md). They are listed in the browser, marked as community, and their
  results don't count.

## 7b. Front end, accessibility and team talk (Sprint 9)

- **Main menu:** Tutorial (the first button until it has been finished or skipped), Play online,
  Practice, Time trials, Store (placeholder: looks only, after launch), Settings, Controls,
  Feedback. Profile, quick play, browser and parties are under Play online (7a).
- **Settings:** language (English, French, German, Spanish); video (quality, FOV 65 to 120);
  controls (sensitivity, invert, aim assist, key bindings); accessibility (colour-blind correction
  for protanopia, deuteranopia and tritanopia; subtitles; reduced motion: no speed FOV, landing dip,
  camera roll or UI animation); audio (master, effects, interface, ambience, music, announcer, voice);
  HUD (scale, opacity, kill feed, compass, speedometer); crosshair editor (cross, dot, circle or
  chevron; size, gap, thickness, colour, outline, centre dot) with a live preview.
- **Aim assist** works only with a controller on controller-pool servers (quick play puts a
  controller player there). Mouse players never meet it.
- **Quick chat (Z):** ten fixed lines (Need help, Our flag is taken, Attacking, Defending, Carrier
  here, Generator down, On my way, Thanks, Nice shot, Sorry) to the team, shown in each reader's
  language.
- **Ping (F):** marks the enemy under the crosshair, or the ground; teammates see it on screen,
  on the compass and on the map for 8 seconds.
- **Command map (M):** the map from above with bases, flags, teammates and pings; click to ping,
  shift-click to mark danger.
- **Announcer and music:** a line for every match event (flags, generators, match start and end,
  rounds, mid-airs, double kills, last alive), spoken in the player's language and captioned when
  subtitles are on; a menu theme and a match-start fanfare.
- **New players:** the tutorial (walk, ski, jet, land on a downslope, lead a shot, grab a flag);
  then quick play keeps an account in the protected new-player pool for its first 15 matches,
  with bots filling the teams. A party with one experienced player goes to the standard pool.

## 8. Presentation

See [ART_DIRECTION.md](ART_DIRECTION.md) (palette locked in Sprint 5). Front end (Sprint 5): main menu
over the live scene, settings (quality, field of view, sensitivity, invert Y, volumes, hints), pause,
controls; keyboard, mouse and controller throughout. Audio v1 (Sprint 5) has weapons, turrets,
explosions, movement, interface sounds and wind; music and the announcer wait for the owner's
decision on contractors or licensed packs. Audio target: distinct in-flight sounds for each projectile, wind by
speed, mortar whistle, announcer for banner events, priority mixing.
