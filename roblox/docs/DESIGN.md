# Cluckstorm on Roblox: design and prototype plan

## Goals

1. **Visually stunning.** Bright cartoon farm with real light: Future lighting, atmosphere, volumetric
   clouds, wind through grass and wheat, feathers, mud and hay in every hit.
2. **Endlessly replayable.** A high movement skill ceiling, many modes, maps that change every
   match, modifiers, and progression worth chasing.
3. **Chicken, Pig and Cow stay the heart of it.** Three animals, three ways to play.

Hosting, accounts, friends, parties, voice and payments come from Roblox, at no cost to us.

## The animals

| | Chicken | Pig | Cow |
| --- | --- | --- | --- |
| Role | Fast flanker | All-rounder | Tank |
| Health | 75 | 115 | 170 |
| Movement | Fastest; best jetpack; a flap that softens landings | Balanced; best slides | Slowest; heavy, hard to knock back |
| Signature ability (later) | Flutter: a short glide | Mud Slide: a slippery trail | Stampede: a short charge that knocks back |

Health and damage-taken multipliers carry over from the web game (`balance/armor.csv`).

## Movement: the signature

- **Sliding** (hold Shift): friction drops to almost nothing, so slopes turn into speed.
  Speed comes from reading the terrain.
- **Jetpack** (hold Space in the air): thrust from an energy bar that refills on the ground. Jet
  to the top of a hill, slide down the far side, jet again.
- **Air control** is light, so routes and timing matter.

The rules live in one shared module (`movement.ts`). The client runs it for its own animal,
and the server uses its limits to reject impossible speeds and teleports.

## Modes

| Mode | Name in game | Players | Win condition | Respawn |
| --- | --- | --- | --- | --- |
| Battle royale | **Last Hen Standing** | 24 solo (duos and trios later) | Last animal alive; a closing twister | No |
| King of the hill | **King of the Haystack** | 2 teams of 4 to 6 | 250 points; the hill moves every 60 s | Yes |
| Free for all | **Barnyard Brawl** | up to 12 | First to 25 knockouts, or the most in 10 min | Yes |
| Team brawl 4v4 | **Pen Fight** | 4 v 4 | First team to 50 knockouts, or the most in 10 min | Yes |
| Team brawl 8v8 | **Big Pen Fight** | 8 v 8 | First team to 75 knockouts, or the most in 12 min | Yes |
| Capture the flag | **Golden Egg Heist** | 8 v 8 | 3 captures, or the most in 15 min | Yes |

All six run on one match framework. A mode is a data row (team count, sizes, limits) plus a
small rules module (scoring, objective). That keeps new modes and playlists cheap.

### Battle royale details

- Animals drop from a hay-bale airship that crosses the map on a random line.
- **The twister**: a safe circle that shrinks in phases (wait, close, wait, close). Outside, the
  wind hurts more each phase.
- Loot in haystacks, crates, silos and barns: weapons, straw armor, healing (corn, carrots, milk).

## Replayability

1. **Maps that change every match.** One seed sets the terrain, field layout, props, time of day
   and weather (harvest sunset, rain and slippery mud, fog, a snowy winter farm). Hand-built
   landmarks keep places recognisable.
2. **Movement mastery.** Sliding and jetting routes reward practice the way skiing does in Tribes.
3. **Modes, playlists and modifiers.** For example Low Gravity Moon Farm, Egg Rain, One-Hit
   Wonders, and Stampede (Cows only).
4. **Progression.** Levels for each animal; cosmetic hats, trails, egg skins and emotes; a
   seasonal track; daily and weekly challenges. Cosmetics only, nothing pay-to-win.
5. **Social.** Parties, private servers, spectating, a kill cam and end-of-match highlights.

## Visual target

- Lighting technology `Future`, with `Atmosphere`, `Clouds`, `Bloom`, `SunRays` and color grading.
  Each weather preset is one table of these values.
- Terrain grass with decoration, `GlobalWind` moving grass and particles, and wheat fields as
  meshes that sway.
- The Meshy animals and weapons with PBR materials (`SurfaceAppearance`), a lower detail
  automatically at distance, and instance streaming on the big battle royale map.
- Targets: 60 fps on a mid-range PC, 30 fps on a mid-range phone.

## Architecture

- **roblox-ts**: the game is written in TypeScript and compiled to Luau. **Rojo** syncs the files
  into Roblox Studio, so all code lives in git as text.
- `src/shared`: pure game rules with no Roblox APIs (classes, weapons, modes, scoring, the
  twister, the hill, the golden egg, movement). Unit tests run in Node (`npm test`).
- `src/server`: the authority over health, damage, scoring, loot, the twister and objectives.
  Projectiles are simulated on the server. Hits are checked against where players were when the
  shot was fired, from a short position history.
- `src/client`: the movement controller and camera, weapon effects, the HUD.
- Roblox's own physics moves each player's animal on that player's device (low latency). The
  server checks every step against the movement limits and puts back animals that break them.

## What needs a computer with Roblox Studio

- Running Rojo (`rojo serve`) and the Studio plugin to sync the code.
- Playtesting: Studio's local server with several players, and live tests with friends.
- Importing the Meshy animals and weapons, uploading audio, and publishing the game.

The code, rules and tests are built and checked in the cloud. Studio work happens on your
computer through Remote Control.

## Prototype plan (about two weeks)

| Step | Where | Result |
| --- | --- | --- |
| 1 | Cloud | Project scaffold; rules, modes and movement with tests; server and client code that compiles |
| 2 | Your PC | First Studio playtest: tune sliding and jetpack feel, the Egg Launcher, a generated farm map, lighting |
| 3 | Both | All modes on the framework; Barnyard Brawl, King of the Haystack and Golden Egg Heist playable; a battle royale twister test |
| 4 | Your PC | Meshy animals imported and animated, HUD polish, a playtest with friends, then the decision |
