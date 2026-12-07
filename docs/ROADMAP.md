# Roadmap: 10 Sprints, 5 Gates

The order and gates follow the original production plan, adapted for the browser. Sprints 1 to 5
prove the game; Sprints 6 to 10 build it out and ship it. Dates stretch with team size; the order does not.

| # | Sprint | Goal | Gate |
| --- | --- | --- | --- |
| 1 | Foundations | Repo, CI merge gate, packages, dedicated server, test terrain, GDD/TDD | **Gate 1**: scope, budget and IP signed off |
| 2 | Movement core | Grey-box character that skis and jets and already feels fast; deterministic, prediction-ready; tuning console, debug overlay, route-timer map, ghost replays | |
| 3 | Netcode and first weapon | Prediction and reconciliation, interpolation, predicted projectiles, disc launcher, rapid-fire gun, server hit detection, network suite | **Gate 2**: movement 8/10 at 150 ms; no rubber-banding at 2% loss; 16 players at 60 Hz for 30 min |
| 4 | Core game loop | Classes, loadouts, Gear Booths, CTF, generators, turrets, HUD v1, grey-box CTF map, match flow, bots v0, 32 players | |
| 5 | Vertical slice | One map at final quality, art pipeline and validator, characters, effects, audio v1, budgets enforced in CI, external playtest | **Gate 3**: outside testers 8/10; recommended spec 120 fps at 1440p |
| 6 | Combat breadth | About 12 weapons, grenades, 6 packs, 6 deployables, damage model, bots v1, telemetry | |
| 7 | Vehicles | Hover bike, light fighter, transport; predicted driving; launch pads; counters | |
| 8 | Online services | Sign-in, Docker + Agones servers, matchmaking, server browser, parties, voice, fair play, profiles, community servers | |
| 9 | Content complete | 4 to 5 CTF maps, Arena, tutorial, time trials, front end, accessibility, closed alpha | **Gate 4**: feature complete; 64-player servers stable for hours |
| 10 | Beta and Early Access | Optimisation, betas, load tests, live-ops tools, store page, launch | **Gate 5**: load test at 2x peak, budgets met, retention targets |

## Browser-specific substitutions

| Original | Spectrum |
| --- | --- |
| Lumen / Virtual Shadow Maps / Nanite | Three.js PBR, shadow cascades, LODs, instancing, GPU particles |
| DLSS / FSR / TSR | Dynamic resolution scaling and FXAA/TAA post |
| Wwise / FMOD | Web Audio API with a priority mixer |
| Common UI (mouse + controller) | DOM/Canvas UI with the Gamepad API |
| Steamworks + EOS sign-in | Web sign-in (OAuth providers); Steam later if a desktop wrapper ships |
| Easy Anti-Cheat | Server authority, server-side sanity checks, replays with reports |
| Vivox / EOS Voice | WebRTC voice (team and proximity channels) |
| Steam Early Access | Web launch (own site/portal); desktop wrapper and Steam page optional |

Each sprint's results are recorded in `docs/sprints/SNN.md`.
