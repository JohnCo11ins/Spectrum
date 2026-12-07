# Art pipeline

Status: Sprint 5. How art gets into Spectrum, what the validator checks, and the budgets.

## Recipes, not files

Every asset is a **recipe**: a TypeScript function in `packages/client/src/assets/` that builds the
model from primitives (rounded boxes, capsules, faceted spheres) and **named swatches** from the
locked palette. Why:

- **Tiny downloads.** The whole asset library is about 30 kB of JavaScript. The same art as GLB
  files would be megabytes, against a 25 MB first-load budget (TDD 8).
- **Reviewable.** An art change is a diff and a gallery screenshot in a PR, like any other change.
- **On palette by construction.** Recipes can only ask for swatches; the validator rejects
  anything else.
- **No large-file storage needed.** The repository's Git LFS host isn't reachable from CI or the
  dev containers yet, and recipes need none.

Imported files (an outside artist's glTF, KTX2 textures, recorded audio) go in `art/import/` and
through the same validator (naming, type, size). The loader for them arrives with the first
imported asset; until then the folder is empty.

## Making an asset

1. Write a recipe in `assets/props.ts`, `structures.ts`, `character.ts` or `weapons.ts`. Use
   `Builder` (`assets/kit.ts`): add parts with a swatch material each; `build(name)` merges them
   into one mesh per material, so a 40-part prop costs 3 or 4 draw calls. Moving parts (turret
   heads, spinners) are their own `Builder` output, added as named children.
2. Add an entry to `assets/manifest.ts`: id, category, team or not, budget, description.
3. Look at it: `npm run dev -w @spectrum/client`, then open `/gallery.html?filter=<prefix>`
   (drag to orbit, `&spin` to turn).
4. `npm run assets:report` writes `art/report.md`; commit it with the recipe.

## What the validator checks (`npm run assets:check`, CI and the gate)

| Rule | Why |
| --- | --- |
| Id is `<category>_<snake_case>` (prop, struct, char, weapon, fx, sfx, tex), unique, and the built object carries it | Finding assets in code, profiles and reports |
| Triangles, draw calls and materials within the asset's budget | Frame budgets (TDD 8): 1,500 draw calls and 3 M triangles for the whole frame |
| Largest dimension within `maxSize` | Catches unit mistakes (a rock 100 times too big) |
| Every material comes from a swatch; every colour is a palette colour | Colour discipline (ART_DIRECTION.md) |
| Team orange and cyan only on team assets; hazard magenta only on hazard assets | Reserved colours must keep their meaning |
| `art/report.md` matches the manifest | The report in the repository is always the current one |

## Budgets by category

| Category | Triangles | Draw calls | Notes |
| --- | --- | --- | --- |
| Props | 200–1,200 | 1–4 | Instanced on the map: one draw call per material for every copy |
| Structures | 200–2,500 | 4–8 | About 16 per base; state glow is one extra material per structure |
| Characters | 6,000 (Heavy 6,500) | 7 | Skinned, 13 bones, merged per material: 32 players ≈ 224 draw calls |
| Weapons | 1,500 | 5 | First person and in hand |

## Scatter rules (decoration without collision)

Map scatter (trees, boulders, ice, drifts) is decorative only: players fly through it. The scatter
pass (`render/dressing.ts`) keeps it off the play space: at least 55 m from bot routes and ski runs
(20 m on the border slopes), 110–140 m from bases, 25 m from landmarks, and trees only on slopes
under 30°. Collision for trees and rocks is a Sprint 6 decision (it needs the server).

## Characters

One rig for the three armor classes (`assets/character.ts`): proportions, plates and chest
stripes (one, two, three) tell Light, Medium and Heavy apart at a glance; team colour is on the
chest, shoulders, helmet top and skis. Thirteen bones; animation is procedural
(`render/avatar.ts`): idle, run cycle, ski tuck with a lean into turns, jet pose with trailing
legs, air tuck, blended so mode changes never pop.
