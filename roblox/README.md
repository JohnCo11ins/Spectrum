# Cluckstorm on Roblox (prototype)

A farm-themed jetpack shooter on Roblox with six modes: Last Hen Standing (battle royale),
King of the Haystack, Barnyard Brawl (free-for-all), Pen Fight (4v4), Big Pen Fight (8v8) and
Golden Egg Heist (capture the flag). You play as a Chicken, Pig or Cow. Every round grows a new
farm from a seed, with its own time of day and weather. The design is in
[docs/DESIGN.md](docs/DESIGN.md); the state of the work and next steps are in
[docs/HANDOFF.md](docs/HANDOFF.md).

Written in TypeScript with [roblox-ts](https://roblox-ts.com), which compiles to Luau, and
synced into Roblox Studio with [Rojo](https://rojo.space).

## Run it in Studio

You need Node.js 20 or newer, Roblox Studio, and Rojo.

1. Install Rojo. Pick one:
   - the **Rojo** extension for VS Code (it installs Rojo and runs it for you), or
   - [Rokit](https://github.com/rojo-rbx/rokit): `rokit add rojo-rbx/rojo`.
2. In Studio, install the Rojo plugin: run `rojo plugin install`, or get "Rojo" from the
   Creator Store.
3. In this folder:
   ```
   npm install
   npm run watch        # roblox-ts recompiles on every save
   rojo serve           # in a second terminal
   ```
4. In Studio, open a new **Baseplate**, delete the Baseplate part, open the Rojo plugin and
   click **Connect**. The scripts, lighting and settings sync in.
5. Press **Play**. In Studio a match starts with one player, so you can play alone. For real
   matches use **Test → Clients and Servers** with 2 or more players.

To make a place file without Studio open: `npm run build && rojo build -o cluckstorm.rbxl`.

## Controls

| | Keyboard and mouse | Gamepad |
|---|---|---|
| Move | WASD | Left stick |
| Jump, then hold to jet | Space | A |
| Slide (hold, best downhill) | Shift | L2 |
| Fire | Left mouse (hold for Corn Popper) | R2 |
| Switch weapon | 1, 2, Q or wheel | Y |
| Reload | R | X |
| First / third person | V | R3 |
| Animal picker | Tab | |
| Animation test room (Studio only) | T or F7 | |

## Layout

```
src/shared/   pure game rules, no Roblox APIs, tested in Node (npm test)
  animals     Chicken, Pig, Cow
  movement    jetpack, air control, sliding, the server's speed check
  weapons     Egg Launcher, Corn Popper, splash, damage types, knockback
  modes       the six modes as data
  match       waiting → countdown → live → ended, teams, respawns, eliminations, winners
  zone        the twister (battle royale circle)
  hill        King of the Haystack
  flag        Golden Egg Heist
  mapgen      seeded farm: hills, buildings, cover, spawns, objectives, loot, sky
  net         remote names and the replicated match state
src/server/   rounds, world building, characters, combat, movement guard
src/client/   movement controller, weapons and effects, HUD
test/         vitest tests for src/shared
```

The server owns health, damage, scoring and objectives. Each player's client simulates its own
animal for smooth movement; the server checks every move against the speed limit and puts back
anything impossible.

## Checks

```
npm run check     # compile to Luau, then run the rule tests
```

## Not yet in the prototype

- Art: the buildings and animals are made of parts. The rigged Chicken, Pig and Cow and the
  weapon models from the browser game are the next step: upload them as MeshParts with
  SurfaceAppearance.
- Audio: Roblox only plays uploaded sounds. The browser game's barnyard sounds and hoedown
  music can be rendered to files and uploaded.
- Battle royale loot, the remaining weapons, bots, mobile touch controls, matchmaking between
  servers (TeleportService and MemoryStore), progression and cosmetics.
