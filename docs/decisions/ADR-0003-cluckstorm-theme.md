# ADR-0003: Cluckstorm, the barnyard retheme

- **Status:** approved by the owner (December 2026). Overrides the Sprint 9 feature lock and the
  Sprint 5 palette lock for this work only.
- **Owner of the follow-up:** the owner (look approval for each animal; trademark check on the name)

## Context

Playtests of the hosted build said it "looks rough". The owner asked for a full overhaul of
terrain, characters and weapon skins around a barnyard theme: each loadout class is a cartoon
animal standing on its hind legs, with exaggerated expressions, and the animal's size matches its
weapons. Each class trades speed against toughness.

## Decision

1. **Name: Cluckstorm.** Spectrum stays the code name: package names, `@spectrum/*` imports and
   storage keys don't change, so nothing breaks for existing players or tooling. Only text players
   see (title, logo, menus, store copy, docs headers) says Cluckstorm. A web search found no game
   by that name; that is not trademark clearance.
2. **Three classes as animals.** Internal ids stay `Light`, `Medium` and `Heavy`, so the protocol,
   data tables and saved loadouts keep working. Only display names and models change.

   | Id | Animal | Role | Size | Weapon family |
   | --- | --- | --- | --- | --- |
   | Light | Chicken | Fast flag runner, fragile | Small | Egg blaster, pecker SMG |
   | Medium | Pig | All-rounder | Medium | Slop launcher, corn-cob rifle |
   | Heavy | Cow | Tank, extra pack slot | Large | Milk-churn mortar, hay-bale cannon |

   Speed, jet energy and health are retuned in `balance/*.csv` (then `npm run balance:export`), so
   the gap between classes is wider and easier to read than before.
3. **Movement stays.** Jetpacks and skiing are the game. Every animal wears a jetpack harness.
4. **Art comes from Meshy** (text to 3D, then rigging and animation through its API), not from the
   procedural recipes in `client/src/assets`. Each animal is a rigged, textured glTF in
   `art/import/`, compressed and checked against the performance budgets (TDD 8). The owner
   approves each animal's turnaround before it goes in the game.
5. **Faces are textures.** Meshy rigs bodies, not faces. Expressions (idle, angry, hurt, shocked,
   victory) are swappable eye and mouth textures, with squash and stretch on hits, jumps and
   landings, so faces stay readable at range.
6. **The locked palette is lifted for characters, weapons and the farm.** Team colours stay as
   they are (and stay out of environment art), so colour-blind modes and team reads keep working.
7. **The flag becomes a golden egg.** CTF rules don't change.

## Consequences

- New features are going in after the lock. The exception is recorded here and in each PR, as
  FEATURE_LOCK.md requires.
- Meshy costs credits (about 20 for a preview, 10 for a textured refine, 5 for a rig and 3 for
  each animation). Pilot one animal first, then do the other two once its look is approved.
- Imported models are heavier than the procedural ones. The asset checks and the frame-time
  budget decide polygon counts (target: about 20k triangles per animal at high, with a lower LOD).
- Old maps (Frostline, Emberfall, Verdance, Duskreach) need farm versions or a farm skin before
  launch. Terrain is a separate PR.
