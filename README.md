# Spectrum

A vivid, cartoon-styled **jetpack CTF shooter** for the browser. Ski down slopes at highway speed, jet
into the sky, and fight over the banner with projectile weapons, in smooth, colourful art that reads
at 250 km/h.

> Status: **Sprint 2 (Movement core)**: ski, jet and walk on shared deterministic movement, with
> server authority, client prediction, a route-timer map with ghosts, and a tuning console.
> See [docs/sprints/S02.md](docs/sprints/S02.md) (Sprint 1: [S01.md](docs/sprints/S01.md)).

![Skiing the Ridge at 225 km/h](docs/media/s02/ridge-third-person.webp)

## Quick start

```bash
npm ci
npm run dev        # dedicated server on :7777 + client on http://localhost:5173
```

Open http://localhost:5173 in two tabs to see two connected players. Click to play: **WASD** move,
**Space** ski (hold), **right mouse / Left Shift** jet, **C** jump, **R** respawn, **V** third person.
Full steps and URL options: [docs/BUILD.md](docs/BUILD.md).

## Layout

| Path | What |
| --- | --- |
| `packages/core` | Shared deterministic simulation: math, terrain, maps, data tables, feature flags, protocol |
| `packages/server` | Headless authoritative game server (Node, WebSocket), Docker image |
| `packages/client` | Browser client (Three.js) |
| `packages/testkit` | Bot clients and network-condition emulation |
| `tools` | Functional, smoke/soak and client-boot tests |
| `docs` | Design, technical and process documents |

## Docs

- [Pitch, pillars and scope](docs/PITCH_AND_SCOPE.md) · [Name and setting options](docs/NAMES.md)
- [Game design (GDD)](docs/GDD.md) · [Art direction](docs/ART_DIRECTION.md)
- [Technical design (TDD)](docs/TDD.md) · [Coding standard](docs/CODING_STANDARD.md)
- [How every sprint runs](docs/WORKFLOW.md) · [Roadmap](docs/ROADMAP.md)
- [Owner actions](docs/OWNER_ACTIONS.md)

## Merge gate

Every pull request must pass `.github/workflows/ci.yml`: format, typecheck, unit/integration tests,
builds, server container health check, functional map test, client boot test in headless Chromium,
and a 5-minute network smoke test (headless server + 4 bots at 150 ms latency, 2% loss).
Run it locally with `npm run gate`.
