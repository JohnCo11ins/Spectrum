# Handoff: Cluckstorm (Spectrum) → Roblox

This is for a Claude Code session running on the owner's own PC, taking over from a cloud session
(December 2026). It covers what the owner wants, what exists, every platform and service in use,
the working rules, what is verified and what isn't, and what to do next. Read it all once, then
`roblox/README.md` and `roblox/docs/DESIGN.md`.

---

## 1. The goal, in the owner's words

> "Let's do the Roblox prototype first, I want this to be an exceptional game. A farm themed
> battle royale, with king of the hill, free for all, 4v4, 8v8 and capture the flag. Chicken, Pig,
> Cow themes remain intact. Visually stunning, endlessly replayable. These are our goals."

What that means in practice:

- **Platform:** Roblox, built in TypeScript with roblox-ts and synced into Studio with Rojo. The
  browser game (below) is not abandoned, but it is on hold while the Roblox prototype proves out.
- **Modes:** battle royale (headline), King of the Hill, free-for-all, 4v4, 8v8, capture the flag.
- **Animals:** Chicken (light, fast, fragile), Pig (all-rounder), Cow (heavy, tough, slow, hard
  to knock back). These three must stay.
- **The signature:** jetpacks and sliding (Tribes-style "skiing" down hills for speed). This is
  what makes the game different from every other Roblox shooter. Movement feel is the top priority.
- **Visually stunning:** Future lighting, atmosphere, weather, swaying grass, real PBR models (the
  Meshy animals and weapons already exist for the browser game). Parts-built placeholders are only
  for the prototype.
- **Endlessly replayable:** seeded maps (new farm each round: terrain, layout, time of day,
  weather), modifiers and playlists, cosmetic-only progression, social features.

### Why Roblox (the decision history)

The owner first built a browser game. Hosting was the sticking point: free Cloudflare hosting
works for the static client and a small relay, but real dedicated game servers at scale cost money
and work (an Oracle Cloud free-tier ARM server pack was started, then shelved). The owner asked
why development felt cumbersome compared with other FPS games, considered Unreal Engine 5, and
then asked about Roblox. On Roblox, servers, matchmaking, hosting, scaling, voice, payments and
distribution are free and handled by the platform, so the work goes into the game itself. The
owner chose to do the Roblox prototype first.

The owner is not a programmer by trade. They make the calls on look, feel and direction; explain
things plainly and recommend rather than list options.

---

## 2. Where things are

### Repository

- GitHub: **`JohnCo11ins/Spectrum`** (the remote may still say an older name; GitHub redirects).
- Default branch `main`. Latest main: `0595009` "S11: Cluckstorm barnyard retheme (#15)".
- **Roblox work: branch `feature/roblox-prototype`** (two commits on top of main):
  - `dd7bab5` roblox-ts project and the game rules for all six modes
  - `0eafc78` playable server and client for all six modes
  - plus this handoff doc.
  - **No pull request is open for it yet.** Open one only when the owner asks.
- Other branches:
  - `feature/barnyard-audio-2` (`a3820b5`, based on main): finished barnyard audio for the
    *browser* game. Gate passed. **No PR opened yet**; the owner hasn't asked. See section 6.
  - `feature/barnyard-audio`: an older copy of the same work based on pre-merge commits.
    Superseded by `-2`; can be deleted when the owner agrees.
  - Older sprint branches (`feature/S03-…`, `S09-…`, `S10-…`, `cluckstorm-theme`) are merged history.

### Layout

```
Spectrum/
  roblox/                 ← the Roblox game (this work)
    README.md             setup, controls, layout
    docs/DESIGN.md        full design
    docs/HANDOFF.md       this file
    default.project.json  Rojo project (also sets Lighting.Technology=Future, StreamingEnabled)
    src/shared/           pure rules, no Roblox APIs, unit-tested in Node
    src/server/           rounds, world building, characters, combat, movement guard
    src/client/           movement controller, weapons + effects, HUD
    test/                 vitest tests for src/shared (30 tests)
  packages/               the browser game (npm workspaces)
    core/                 deterministic sim: movement, weapons, CTF rules, data tables
    server/               Node dedicated server (WebSocket), Docker image
    client/               Three.js browser client (Vite)
    services/             accounts, profiles, stats, matchmaking, server browser
    signal/               Cloudflare Worker: invite relay for browser-hosted matches
    testkit/              shared test helpers
  art/import/             Meshy glTF models (char_chicken/pig/cow.glb, 11 weapon_*.glb)
  balance/                CSV balance tables → `npm run balance:export`
  docs/                   GDD, TDD, BUILD, WORKFLOW, OWNER_ACTIONS, ADRs, sprint records, media
  tools/                  test harnesses, perf budget, replay, reports
  .github/workflows/      ci, nightly, pages, signal, release, soak
```

---

## 3. Platforms and services

| Platform | What it's used for | Status / notes |
| --- | --- | --- |
| **GitHub** (`JohnCo11ins/Spectrum`) | Code, PRs, Actions CI | Cloud session could only use REST via `gh api` (GraphQL blocked) and could not change repo settings. Locally `gh` should work normally if the owner is logged in. |
| **GitHub Actions** | `ci.yml` (merge gate: verify, network suite, server image, client perf), `nightly.yml` (heavy browser tests `test:online` and `test:host` moved here in #15), `pages.yml`, `signal.yml`, `release.yml`, `soak.yml` | Runners are 2-core; Chrome hit ~14 GB and crashed running the hosted-match tests there, which is why they moved to nightly. Nothing for `roblox/` runs in CI yet (see next steps). |
| **Cloudflare Pages** | Hosts the browser client. Production: **https://spectrum-5ek.pages.dev** (every merge to main); a preview per PR | Deployed by `pages.yml` with the `CLOUDFLARE_API_TOKEN` repo secret. Project `spectrum`. |
| **Cloudflare Workers** | Invite relay for browser-hosted matches: **https://spectrum-signal.johnco11ins.workers.dev** (Durable Object per invite code) | Deployed by `signal.yml`. Don't run `wrangler` inside the repo by hand. |
| **Meshy** (meshy.ai) | Text-to-3D, rigging and animation for the Chicken, Pig, Cow and 11 barnyard weapons | Costs credits (~20 preview, 10 refine, 5 rig, 3 per animation). Output glTFs are in `art/import/`. See ADR-0003. The API key was supplied through the cloud environment's credential store; it is not in the repo. |
| **Roblox / Roblox Studio** | The new game platform | Studio runs on the owner's PC. No game has been published yet; no Roblox group, place IDs or asset IDs exist yet. |
| **roblox-ts** (npm `roblox-ts` ^3) | TypeScript → Luau compiler | Installed via `npm install` in `roblox/`. |
| **Rojo** | Syncs `roblox/` into Studio | Not available in the cloud (install was blocked). Install on the PC: VS Code "Rojo" extension, or Rokit (`rokit add rojo-rbx/rojo`), plus the Studio plugin (`rojo plugin install`). |
| **Node.js** | Toolchain | Browser game wants Node ≥ 22 (`.nvmrc`); `roblox/` works on 20+. |
| **vitest, Playwright, Vite, Three.js, Prettier, TypeScript** | Tests, browser tests, client build, rendering, formatting | Standard npm devDependencies. |
| **Oracle Cloud (free tier)** | Considered for free dedicated servers for the browser game | **On hold.** Superseded by the Roblox direction unless the owner revisits it. Nothing was deployed. |
| **Sentry** | Optional crash reporting for the browser game (`SENTRY_DSN` secret) | Optional, not known to be set up. |

Secrets: never ask the owner to paste keys into chat. Repository secrets live in GitHub Settings;
local secrets belong in environment variables or a git-ignored file, never in commits.

---

## 4. The browser game, briefly (context, on hold)

"Spectrum" is the code name; "Cluckstorm" is the player-facing name since PR #15 (ADR-0003).
It is a cartoon jetpack CTF shooter for the browser: Node authoritative server, Three.js client,
deterministic shared sim, client prediction with lag compensation, 64-player support, bots,
vehicles, 11 weapons, grenades, packs and deployables, tutorial, time trials, arena mode, online
services, browser-hosted matches over WebRTC with a Cloudflare relay, and the Cluckstorm retheme
(Meshy animals and weapons, farm map Cluckridge, golden egg flag). Sprints S01 to S11 are recorded
in `docs/sprints/` and merged PRs #4 to #15. Internal class ids stay `Light`/`Medium`/`Heavy`.

Its rules and tuning are the reference for the Roblox port: animal stats, weapon feel and the
egg-splat look came from there. Don't delete or break it.

---

## 5. The Roblox prototype: what exists

Everything below **compiles to Luau** (`npx rbxtsc`) and the shared rules pass **30 unit tests**
(`npx vitest run`). **None of it has run inside Roblox yet.** The first Studio session is where
reality starts.

### Shared rules (`src/shared`, pure, tested)

| File | Contents |
| --- | --- |
| `animals.ts` | Chicken 75 HP / walk 22 / mass 0.8 / jet 270; Pig 115 / 19 / 1.0 / 250; Cow 170 / 16 / 1.4 / 232. Jet energy, drain, regen, air control, slide friction, drag, damage-type multipliers (Cow takes 0.85× explosive, Chicken 1.15×). |
| `movement.ts` | Gravity 196.2 (Roblox default), `MAX_SPEED` 420. `updateJet` (8% reserve to restart), `extraAccel` (jet up + 35% tilt toward input, air control, quadratic drag), `slideAccel`, `simulateSlope`, `plausibleMove` (server speed check). |
| `weapons.ts` | Egg Launcher (0.75 s, 6 rounds, speed 190, gravity 0.35, 45 direct + 40 splash, radius 11, knockback 95) and Corn Popper (0.09 s, 60 rounds, speed 700, 7 damage, 2.5° spread). `splashAt`, `damageTo`, `knockbackAt`, `projectileAt`. |
| `modes.ts` | Six modes as data: Last Hen Standing (BR, 24 solo, no respawn, 15 min), King of the Haystack (6v6, 250 pts, 10 min), Barnyard Brawl (FFA 12, 25 KOs), Pen Fight (4v4, 50 KOs), Big Pen Fight (8v8, 75 KOs, 12 min), Golden Egg Heist (8v8 CTF, 3 caps, 15 min). |
| `match.ts` | `Match` state machine: waiting → countdown (10 s) → live → ended. Team balancing, knockouts (no credit for team kills), respawn timers, BR eliminations with placings, score limits, time limits, ties → draw. Emits events the server broadcasts. |
| `zone.ts` | The twister: 5 seeded shrinking stages (wait 60→20 s, shrink 50→20 s, damage 2→25/s), each circle inside the last. |
| `hill.ts` | One live haystack among the map's sites, moves every 60 s to a different site; 1 point/s for sole occupancy; contested/empty score nothing. |
| `flag.ts` | Golden eggs: take, carry, drop on knockout, owners return by touch, thieves re-take, auto-return after 20 s, capture only while your own egg is home. |
| `mapgen.ts` | `planFarm(seed)`: rolling height field (slopes kept under ~10° per octave, raised rim), two coops (egg bases), 1–2 barns with silos, windmill on high ground, pond, 5 hill haystacks, 26 cover props, 2–3 orchards, spawns (around coops in team modes, scattered otherwise), ~40+ loot spots, time of day and weather. `heightAt`, `slopeAt`. |
| `rng.ts` | Park–Miller seeded RNG. |
| `net.ts` | Remote names (`ChooseAnimal`, `Fire`, `Reload`, `Projectile`, `Explosion`, `Hit`, `Knockback`, `Feed`, `Ammo`), created under `ReplicatedStorage.Net`; match state as attributes on `ReplicatedStorage.MatchState`; team colours and names (Red Barn, Blue Barn). |

### Server (`src/server`)

- `main.server.ts`: `CharacterAutoLoads = false`, starts `Rounds`.
- `game/round.ts`: the round loop. Picks the next mode (rotation, skipping modes too small for the
  player count), new seed → `buildTerrain`, `buildProps`, `applyLighting`, new `Match`, objectives.
  Twister wall = 64 thin ForceField panels; hill = neon ring and beacon; golden eggs = glowing
  parts. Spawns (BR drops from 260 studs up; FFA picks the spawn farthest from others), death →
  knockout with kill credit (last attacker within 8 s), egg events, end banner, 9 s pause, next
  round. Publishes state attributes at 10 Hz. **In Studio a match starts with 1 player** (solo
  testing).
- `game/characters.ts`: loads a blank R15 character, hides it, welds on a parts-built Chicken, Pig
  or Cow with a team-coloured bandana, sets health and walk speed from the animal, gives the client
  network ownership of its character.
- `game/combat.ts`: validates `Fire` (alive, rate, ammo, muzzle within 14 studs, direction
  length), simulates projectiles with raycasts, direct + splash damage, damage types, 0.5× self
  damage, knockback sent to the victim's client, reloads, kill credit attributes.
- `game/guard.ts`: movement check for client-simulated characters, using time since the last
  accepted position; snaps back impossible moves; grace windows for spawn and knockback.
- `world/terrain.ts`: Smooth Terrain from the height field in 12-stud columns (grass, leafy grass
  fields, ground on steep slopes), pond with mud and water.
- `world/props.ts`: barn (gambrel roof, open doors, hayloft), silo with ladder, team coops with
  egg pad, haystacks and hill stacks, windmill (blades tagged `Spin`), apple trees, fences,
  tractors. Tags: `Spin`, `HillSite`, `EggBase`.
- `world/lighting.ts`: five weather looks (clear, hazy, overcast, drizzle, storm) × time of day:
  Atmosphere, Sky, Bloom, SunRays, ColorCorrection, DepthOfField, Clouds, GlobalWind.

### Client (`src/client`)

- `controller.ts`: walking is the normal Humanoid. Jetting, sliding and knockback switch to "free"
  movement: `PlatformStand`, an `AlignOrientation` keeps the animal upright facing the camera,
  `extraAccel` is added to velocity each `Stepped`, low-friction physical properties while
  sliding. Jet particles. Shift-lock style facing and camera offset.
- `weapons.ts`: instant local projectile visuals, sends `Fire`; draws other players' shots;
  egg-splat explosions (flash, light, shell and yolk particles), screen shake, hitmarker and hurt
  flash state; 1/2/Q/wheel switch, R reload, gamepad R2/Y/X.
- `hud.ts`: mode, clock, team scores, objective line per mode, crosshair, hit numbers, health and
  jet bars, speed readout while free, ammo, news feed, animal picker (Tab; opens itself between
  lives and before the match, frees the mouse), winner banner, world markers for the haystack
  and eggs.
- `main.client.ts`: hides default health and backpack UI, starts everything, spins windmills.

### Controls

WASD move · Space jump then hold to jet · Shift slide · Left mouse fire (hold for Corn Popper) ·
1/2/Q/wheel switch · R reload · Tab animal picker. Gamepad: A jet, L2 slide, R2 fire, Y switch,
X reload.

---

## 6. Verified vs not verified

**Verified (cloud):**
- `npx rbxtsc` compiles with no errors; `npx vitest run` passes 30 tests.
- The browser game's root `npm run gate` still passes with `roblox/` in the repo.
- Barnyard audio branch: sounds play in the browser game, spectrograms checked, gate passed (291 tests).

**Not verified (needs Studio), roughly in order of risk:**
1. **Movement feel.** The PlatformStand "free" mode is the biggest unknown: the character may sink
   (root part touching the ground) while sliding, flip, jitter, or fight the Humanoid when switching
   back. The jump-then-jet hand-off and the slide friction values need tuning by feel.
2. **Runtime errors.** Nothing has executed. Expect a first round of fixes from Studio's Output.
3. **The guard** may snap back honest players (fast slides, BR drop, knockback) or be too loose.
4. **Terrain build time** (~10–12k `FillBlock` calls at start of each round) and whether players
   spawn before terrain finishes.
5. **Visual result** of terrain, props, lighting presets, twister wall, markers.
6. Spawning inside props, eggs on their pads, hill marker heights, the zone wall size.
7. HUD layout at different screen sizes.
8. Projectile hits against the parts-built bodies (raycast should find `AnimalPart`s and walk up to
   the character).

**Known gaps and differences from DESIGN.md:**
- DESIGN.md says hits are lag-compensated from a position history. **Not implemented.** Server
  raycasts against current positions. Fine for splash eggs; matters for Corn Popper.
- No BR loot yet (loot spots are generated but nothing spawns there). Everyone has both weapons.
- No sounds (Roblox only plays uploaded audio).
- Animals and buildings are parts placeholders; the R15 rig underneath doesn't animate the animal.
- No bots, no mobile touch controls (jet/slide/fire buttons), no cross-server matchmaking, no
  progression, no DataStore saving, no modifiers.
- Eliminated BR players have no spectator camera.
- Nothing for `roblox/` runs in GitHub Actions.

---

## 7. What to do next

### Immediately: first Studio session (prototype plan step 2)

1. On the PC: `cd roblox && npm install && npm run watch`, and in a second terminal `rojo serve`.
2. Studio: new Baseplate, delete the Baseplate part, Rojo plugin → Connect, Play.
3. Read the Output window; fix runtime errors first.
4. With the owner playing: tune movement until it feels great (jet, slide, air control, landing,
   knockback). Change numbers in `src/shared/animals.ts` / `movement.ts` and keep the tests passing.
5. Check each mode starts and ends (Studio Test → Clients and Servers, 2–4 players, for team modes
   and CTF). Force a mode while testing if needed (add a Studio-only override in `round.ts`).
6. Screenshots: the owner can share them; judge the look of terrain, lighting and props.

### Next (prototype steps 3–4)

- **Art:** import the Meshy animals (`art/import/char_*.glb`) and weapons as MeshParts with
  SurfaceAppearance through Studio's 3D Importer; rig/animate (Meshy rigs and animations exist).
  Replace `characters.ts` bodies; keep the R15/Humanoid gameplay rig or switch to a custom rig.
  Faces are swappable textures (ADR-0003). Then real farm building meshes, wheat fields, fences.
- **Audio:** render the browser game's synthesized barnyard sounds and hoedown music
  (`feature/barnyard-audio-2`: `packages/client/src/audio/`) to files, upload them, wire up
  clucks/oinks/moos, weapon sounds, splats, UI stings, ambience and music.
- **BR loot** at the generated loot spots (health, ammo, more weapons), more weapons from the
  browser game's set, grenades.
- **Lag compensation** for hitscan-like weapons (position history on the server).
- **Bots** to fill matches, **mobile controls**, **spectating**.
- **Matchmaking and lobby:** a lobby place, TeleportService + MemoryStore queues per mode, private
  servers. **Progression:** DataStore profiles, animal levels, cosmetics (hats, trails, egg skins,
  emotes), daily/weekly challenges, a season track. Cosmetics only, never pay-to-win.
- **Modifiers/playlists:** Low Gravity Moon Farm, Egg Rain, One-Hit Wonders, Stampede (Cows only).
- **CI for roblox/:** add a job to `ci.yml` that runs `npm ci && npm run check` in `roblox/`.
- **Publishing:** the owner creates the experience (and ideally a Roblox group), sets permissions,
  thumbnails, maturity questionnaire. Then a friends playtest and the go/no-go decision.

### Open items from the browser side

- Barnyard audio PR from `feature/barnyard-audio-2` (open only when the owner asks; merge only with
  explicit approval).
- Hosted-match memory blow-up on 2-core machines (Chrome to 14 GB): unexplained; not known whether
  main does the same. On hold.
- Oracle server pack: on hold.
- Owner actions listed in `docs/OWNER_ACTIONS.md` (playtests, branch protection, legal, trademark
  check on "Cluckstorm").

---

## 8. Working rules (keep these)

**Git and GitHub**
- Work on feature branches; never commit to `main` directly. Push with `git push -u origin <branch>`.
- **Don't open PRs unless the owner asks. Merge only with the owner's explicit approval** (squash
  merge). Don't force-push; make a new branch instead if history needs rewriting.
- Commit message trailer used so far:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  ```
  (The cloud session also added a `Claude-Session:` line with its session URL; a local session
  uses its own attribution guidance.) PR bodies end with
  "🤖 Generated with [Claude Code](https://claude.com/claude-code)".
- No model identifiers in commits, PR text or code comments.

**Before committing**
- Browser game: `npm run gate` must pass (format, balance, assets, typecheck, tests, build,
  functional, smoke, boot). `npm run gate:full` adds the heavy online/host browser tests. Kill
  stray Vite on port 5199 first (`pkill -f "vite --port 5199"`). Never run `npx tsc -b`.
- Run `npx prettier --write` on changed files (root `.prettierignore` skips `roblox/out` and
  `roblox/include`).
- Roblox: `cd roblox && npm run check` (compile + tests).

**Media**
- Screenshots/video for docs: WebP in `docs/media/sNN/`, under 300 kB each. Never commit PNG.

**Privacy and secrets**
- Keep the owner's personal details out of commits, requests and outside services.
- Never ask for secrets in chat.

**Machine limits (cloud only)**: the cloud container OOM-killed concurrent browsers. On the PC this
may not apply, but don't run several heavy browser test jobs at once without checking.

---

## 9. roblox-ts gotchas learned the hard way

- No `Math`: use Luau's `math` (`math.pi`, `math.huge`, `math.floor`, `math.clamp`, `math.rad`,
  `math.deg`). `test/setup.ts` polyfills `math` and `Array.prototype.size()` for Node tests.
- Arrays and strings use `.size()`, not `.length`.
- No `workspace` global: `import { Workspace } from '@rbxts/services'`.
- Reserved identifiers (compile errors): `next`, `type`, `select`, `end`, `until`, and other Luau
  keywords and globals. Rename variables (`nextR`, `kind`, `selectWeapon`, `face`, `graceEnd`).
- No getters/setters on classes: use methods.
- Interface members called as callbacks must be written as properties (`canHurt: (a, b) => boolean`),
  not method signatures, or passing arrow functions fails ("non-method where method was expected").
- `tsconfig.json` must `include: ["src"]` (tests and `vitest.config.ts` live outside `rootDir`).
- `Array.sort` comparators return a boolean (Luau `table.sort` style).
- Lighting `Technology` can't be set from scripts: it's in `default.project.json`.
- Vector3 `==` compares by value in Luau.

---

## 10. Where to look for more

- `roblox/README.md`: setup, controls, layout.
- `roblox/docs/DESIGN.md`: design, replayability, visual target, architecture, prototype plan.
- `docs/decisions/ADR-0003-cluckstorm-theme.md`: the retheme and Meshy art decisions.
- `docs/GDD.md`, `docs/TDD.md`: the browser game's design and technical docs.
- `docs/WORKFLOW.md`, `docs/BUILD.md`, `docs/CODING_STANDARD.md`: process and build.
- `docs/OWNER_ACTIONS.md`: what only the owner can do.
- `docs/BROWSER_HOSTING.md`, `docs/PLAY_ONLINE.md`: the hosted browser game and the relay.
- `art/report.md`: the art and audio record.
