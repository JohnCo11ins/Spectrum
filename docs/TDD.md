# Spectrum: Technical Design Document

Status: **draft for Gate 1 sign-off** · Sprint 1

## 1. Platform decision

The original plan targets Unreal Engine 5. Spectrum is built **for the browser** instead:

| Plan (UE5) | Spectrum |
| --- | --- |
| UE5 C++ modules Core, Movement, Combat, Net, UI, Online | TypeScript packages with the same split (below) |
| Win64 client, Linux dedicated server, editor | Browser client (WebGL2), Node.js headless server in Docker, Vite dev server as the "editor" loop |
| Engine version pinned | Toolchain pinned (section 9) |
| Lumen, Nanite, Niagara | Three.js PBR, LODs, instancing, custom shaders and GPU particles |
| Steam/EOS, Agones, Easy Anti-Cheat | Web sign-in, Agones on Kubernetes, server authority plus sanity checks |

## 2. Architecture

```
packages/
  core/     Shared simulation. Deterministic math, terrain, maps, data tables, flags, protocol.
            Pure TypeScript, no DOM or Node APIs: runs identically in browser and server.
  server/   Headless authoritative game server (Node 22, ws). Docker image.
  client/   Browser client (Vite + Three.js): rendering, input, UI, prediction.
  testkit/  Bot clients and network-condition emulation for automated tests.
tools/      Functional, smoke/soak and client-boot tests; dev runner.
```

Module layout as the game grows (mirrors the planned C++ modules):

| Module | Location |
| --- | --- |
| Core | `core/src/math`, `core/src/data`, `core/src/flags.ts` |
| Movement | `core/src/movement` (Sprint 2): shared by client prediction and server |
| Combat | `core/src/combat` (Sprint 3+): projectiles, damage; server-side hit resolution in `server/` |
| Net | `core/src/net` (protocol, codec), `server/src`, `client/src/net` |
| UI | `client/src/ui` (Sprint 4+) |
| Online | `services/` (Sprint 8): matchmaking, accounts, server browser, its own CI |

Rule: **no gameplay logic in the client that the server doesn't also run.** Rendering code may use
`Math.*`; simulation code must use `dmath` (section 4).

## 3. Movement model

- Custom movement component in `core/src/movement`, a pure function
  `step(state, input, dt, world) → state` at a **fixed 60 Hz** with substeps for fast motion.
- **Input frame** (compact struct sent unchanged over the network in Sprint 3): move axes (int8 x2),
  buttons bitfield (jump, ski, jet, fire, alt-fire, use), view yaw/pitch (quantised uint16), sequence
  number (uint16, wrapping).
- States: walking, skiing, airborne, jetting, with unit tests for every transition.
- Ski: gravity projected onto the slope plane; near-zero friction while ski is held; drag
  `k · v²` instead of a cap.
- Jetpack: energy pool, drain and regeneration; vertical thrust plus a smaller component from input.
- Collision: swept sphere-capsule vs. the bilinear heightfield (`Heightfield.sample/normal`) and
  oriented boxes; sweep-and-slide; downslope landings keep tangential velocity.
- Every value in `DT_ArmorMovement` (Light, Medium, Heavy rows).
- **Replay test** in the PR gate: record inputs, replay twice, assert bit-identical end state.

## 4. Determinism rules

Client prediction and replays need identical results on every machine.

1. IEEE-754 `+ - * /` and `Math.sqrt` are exactly rounded everywhere; transcendental `Math.*`
   functions are not. Simulation code uses `dmath.sin/cos/atan2/acos` (polynomial, fixed evaluation order).
2. No `Math.random()` in simulation: use `Rng` (seeded, integer state).
3. Iterate collections in a defined order (arrays, sorted ids), never object-key order from
   untrusted sources.
4. Positions sent on the wire are float32 (`Math.fround`) so both sides hold the same values.
5. The terrain is generated from data on both sides and verified by checksum on connect.

Verified today: the map generates bit-identical on Node and in Chromium (checksum `514512803`, also
inside the Docker image).

## 5. Netcode model

### Sprint 1 (in place)

- WebSocket transport, JSON messages, protocol version 1, `encode/decode` as the only codec entry points.
- Server: fixed 60 Hz tick, snapshots at 30 Hz, client timeout, per-client message rate and size limits,
  input validation (never trust the client), protocol-version check, max players.
- Messages tagged reliable or unreliable; the test conditioner drops unreliable ones to emulate loss.
- Clients `ack` every 10th snapshot from the network handler, not a timer, so background tabs (whose
  timers browsers throttle) stay connected. Sprint 3 uses the acked tick as the delta baseline.
- Clients connect only after shaders are compiled and the first frame is drawn.

### Sprint 3 (Gate 2)

- **Binary codec**: quantised position (1 cm), velocity, and rotation; delta-compressed snapshots against
  the last acknowledged baseline.
- **Client prediction and reconciliation**: inputs sent every tick with sequence numbers and the last 3
  to 4 inputs repeated (redundancy against loss); ring buffer of unacknowledged inputs; on mismatch
  beyond a tolerance, rewind to server state and replay; small corrections smoothed over 100 ms.
- **Remote players**: snapshot buffer with about 100 ms interpolation delay; brief extrapolation when
  packets are late.
- **Projectiles**: pooled, deterministic ballistic step; client predicts its own shot; server spawns
  the authoritative one fast-forwarded by the shooter's latency (capped 150 ms); client blends.
- **Hitscan**: server keeps 1 s of hitbox history and rewinds to the shooter's view time.
- **Transport risk**: TCP head-of-line blocking makes WebSocket stall under loss. Mitigations, in
  order: input redundancy and generous interpolation buffer; **WebTransport datagrams** (unreliable,
  unordered) where the browser supports it, falling back to WebSocket; WebRTC data channels as a last
  resort. This is the main technical risk for Gate 2 and is measured by the network suite.

## 6. Server hosting plan

- One match per container (`packages/server/Dockerfile`), health check `/healthz`, status `/status`,
  graceful shutdown on SIGTERM (finish match, notify clients).
- Sprint 3 to 7: one or two small cloud VMs for playtests (Docker).
- Sprint 8: **Agones on Kubernetes** fleets per region (US East, US West, EU West, EU Central), warm
  pools and autoscaling; Terraform for dev, staging and production; deploys from CI tags only.
- Client: static build on a CDN; versioned so clients and servers with mismatched protocols refuse each
  other cleanly.
- Hosting cost per concurrent player is measured and recorded at Sprint 8.

## 7. Target specs

| Tier | Hardware (example) | Browser | Target |
| --- | --- | --- | --- |
| Minimum | Intel Iris Xe or equivalent integrated GPU, 8 GB RAM | Latest Chrome, Edge, Firefox, Safari 17+ | 60 fps at 1080p, Low |
| Recommended | GTX 1660 / RTX 3050-class GPU, 16 GB RAM | Latest Chrome or Edge | 120 fps at 1440p, High |
| High end | RTX 4070-class GPU | Latest Chrome or Edge | 144+ fps at 1440p, Epic |

Server: 1 vCPU per 32-player match; 2 vCPU per 64-player match.

## 8. Performance budgets

Enforced in CI from Sprint 5 (an automated flythrough of the benchmark map in headless Chromium with a
GPU runner); a PR that breaks one is fixed or needs a budget exception from the tech lead.

| Budget | Value |
| --- | --- |
| Client main-thread game logic per frame | < 4 ms (recommended spec) |
| GPU frame time | < 8 ms at 1440p recommended |
| Draw calls | < 1,500 |
| Visible triangles | < 3 M |
| JS heap | < 600 MB |
| Initial download | < 25 MB before first match; < 150 MB total cached |
| Server tick time | < 4 ms at 32 players, < 8 ms at 64 players |
| Bandwidth per client | < 64 kbit/s up, < 256 kbit/s down at 32 players |
| Sprint 1 measured | Server tick avg 0.01 ms, max 1.7 ms with 4 bots |

## 9. Toolchain pin

Recorded here so every machine and CI runner builds the same thing. Upgrades are their own PR.

| Tool | Version |
| --- | --- |
| Node.js | 22.x (`.nvmrc`) |
| TypeScript | 5.9 |
| Three.js | 0.187 |
| Vite | 8.4 |
| Vitest | 5.1 |
| ws | 8.23 |
| esbuild | 0.28 |
| Playwright (CI boot test) | 1.63.0 |

## 10. Testing

| Test | What | Where |
| --- | --- | --- |
| Unit | Math, terrain, data tables, flags, protocol, fixed step | `packages/*/test`, Vitest |
| Server integration | Join, teams, rejects, kicks, flood, max players, endpoints, tick rate | `packages/server/test` |
| Functional map test | Built server loads the test terrain; 2 clients agree and see each other | `tools/functional-test.ts` |
| Network smoke | Built server + 4 bots, 150 ms, 2% loss, 5 min (CI) | `tools/smoke-test.ts` |
| Client boot | Built client in headless Chromium: renders, connects, checksum, sees other client | `tools/client-boot-test.mjs` |
| Soak (nightly) | 8 bots, 15 min | `nightly.yml` |

## 11. Crash reporting and telemetry

- Server: uncaught exceptions write a JSON crash report (`crashes/`) and exit non-zero so the
  orchestrator restarts the container. Source maps ship with every build (the "symbols").
- Client: errors collected in `window.__spectrum.errors`; a Sentry DSN (owner action) hooks both
  sides to Sentry's free tier.
- Telemetry events (kills, weapon use, mid-airs, class picks) arrive in Sprint 6.
