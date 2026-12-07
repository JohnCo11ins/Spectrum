# Coding Standard

## Language and formatting

- TypeScript, `strict` plus `noUncheckedIndexedAccess`. No `any` without a comment explaining why.
- Prettier formats everything (`npm run format`); CI fails on unformatted code. 2-space indent, single
  quotes, 100 columns.
- ES modules everywhere; relative imports inside a package use the `.js` extension
  (`./terrain/map.js`); cross-package imports use the package name (`@spectrum/core`).

## Naming

| Thing | Style | Example |
| --- | --- | --- |
| Types, classes, interfaces | PascalCase | `Heightfield`, `MapDef` |
| Functions, variables, members | camelCase | `loadMap`, `tickRate` |
| Constants that are true constants | UPPER_SNAKE | `PROTOCOL_VERSION` |
| Files | camelCase `.ts` | `gameServer.ts` |
| Data tables | `DT_<Name>.json`, rows in PascalCase | `DT_ArmorMovement.json` → `Light` |
| Feature flags | `area.Feature.Name` | `net.Reconcile.Smoothing` |
| Branches | `feature/S03-short-name`, `fix/123-short-name` | |

## Architecture rules

1. **Simulation lives in `@spectrum/core`** and is pure: no DOM, no Node APIs, no wall-clock time, no
   `Math.random()`, no transcendental `Math.*` (use `dmath`). It takes inputs and a `dt` and returns
   state.
2. **The server is authoritative.** The client predicts and renders; the server decides. Validate every
   client message (`decodeClient` returns `null` for anything malformed).
3. **No hard-coded tunables.** Gameplay numbers live in `packages/core/src/data/*.json` with a schema
   in `tables.ts` that checks ranges at load.
4. **Unfinished features ship dark.** New behaviour goes behind a flag in `flags.ts` (default off)
   until it meets its acceptance criteria.
5. **Rendering is separate from simulation.** Client code reads simulation state and draws it; it never
   changes simulation state except through input frames.
6. **Every replicated feature has a network test** (bots through the conditioner at 150 ms, 2% loss).

## Tests

- Unit tests next to the package (`packages/<pkg>/test/*.test.ts`), named for behaviour
  ("rejects a protocol mismatch").
- Pin deterministic outputs with snapshots (terrain checksum, hash values) so accidental changes fail
  loudly; update snapshots deliberately in the same PR as the change, with a note.
- No sleeps longer than needed; tests must pass reliably on a loaded CI runner.

## Comments and docs

- Comment *why*, not *what*. Every module starts with a short doc comment on its purpose.
- When behaviour changes, update the GDD/TDD section in the same PR.

## Pull requests

- One task per PR, ideally under 400 changed lines of code (data and generated files excluded).
- Fill in the template: what, why, how to test, screenshots/video, performance impact.
