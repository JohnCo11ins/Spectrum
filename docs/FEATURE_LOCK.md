# Feature lock (end of Sprint 9)

From the merge of Sprint 9, **no new features** go into `main` before launch. Sprint 10 is for
fixing, performance, balance, content polish and launch operations.

## What may still change

| Change | Allowed | How |
| --- | --- | --- |
| Bug and crash fixes | Yes | Normal PR; a test that fails before the fix |
| Performance work | Yes | Normal PR with before/after numbers against the budgets (TDD 8) |
| Balance | Yes | Data tables only (`DT_*.json`), with `npm run report:telemetry` before and after |
| Strings and translations | Yes | `client/src/i18n/*.json`; the parity test keeps tables in step |
| Art, audio and map polish | Yes | Asset checks and performance budgets must stay green |
| Turning a launch feature off | Yes, by flag | `SPECTRUM_FLAGS` on the server or `?flags=` in the client (no code change) |
| New feature, mode, weapon, vehicle or map | **No** | Goes on the post-launch list in ROADMAP.md |
| Protocol changes | Only for a fix | Bump `PROTOCOL_VERSION`; quick play matches versions |

Exceptions need the owner's approval, recorded in the PR.

## Launch features (all in `main` and enabled by default)

| Area | Feature | Sprint | Flag or setting |
| --- | --- | --- | --- |
| Movement | Skiing, jetting, energy, three armour classes | 2, 4 | - |
| Combat | 12 weapons, grenades, 6 packs, 6 deployables, damage types | 3, 4, 6 | `combat.Weapon.<Name>.Enabled` |
| Bases | Generators, stations, turrets, sensors, repair | 4, 6 | - |
| Vehicles | Skimmer, Ferry, Bomber, Launch Pads | 7 | `veh.<Name>.Enabled` |
| Modes | CTF; Arena (rounds, fixed loadouts) | 4, 9 | map pool |
| Maps | Frostline, Emberfall, Verdance, Duskreach (16/32/64 each); Kiln, Glade (Arena) | 5, 9 | `MAP_POOL` |
| Bots | Bots v1, bot fill | 6, 9 | `BOTS` |
| Online | Accounts, quick play, browser, parties, profiles, community servers | 8 | services config |
| Fair play | Server checks, reports, vote kick, bans | 8 | `chat.Enabled` and others in `flags.ts` |
| Voice and chat | Team voice, text chat, quick chat, pings, command map | 8, 9 | Settings |
| New players | Tutorial, protected new-player pool with bots | 9 | `POOL=new` |
| Practice | Time trials with developer ghosts and verified leaderboards; offline practice; test range | 2, 8, 9 | - |
| Front end | Play, tutorial, trials, store placeholder, settings, controls, feedback | 5, 9 | - |
| Accessibility | Rebinding, controller and aim assist (controller pool), FOV to 120, colour-blind modes, subtitles, reduced motion, HUD scale and toggles, crosshair editor | 9 | Settings |
| Audio | Effects, ambience, menu music, match sting, announcer | 5, 9 | Settings |
| Languages | English, French, German, Spanish | 9 | Settings |
| Closed alpha | Feedback button, crash reports, onboarding metrics | 9 | services config |

## Known gaps carried into Sprint 10 (fixes, not features)

- Arena bots engage slowly; many rounds end on time.
- Bots seldom take flags on Verdance (long layout).
- Heavy-armour autopilot can't finish two trial routes, so only Medium developer ghosts ship.
- French, German and Spanish tables are first drafts; they need a native speaker's review.
- The announcer is the browser's speech voice; recorded lines are an owner decision (OWNER_ACTIONS).
