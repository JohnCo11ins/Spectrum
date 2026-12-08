# Spectrum: Technical Design Document

Status: **Gate 1 draft, updated in Sprint 2** (movement and netcode sections reflect the code)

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

Built in Sprint 2 (`core/src/movement`). One pure function runs on the client (prediction, offline
play, ghosts) and the server (authority):

```ts
stepMovement(state: MoveState, input: InputFrame, params: ArmorMovement, world: MoveWorld, dt): StepEvents
```

- **Fixed 60 Hz**, with substeps so no substep moves more than 0.35 m (up to 16), which keeps
  collision stable at 300+ km/h.
- **Input frame**, 9 bytes packed: sequence (uint16, wrapping), move x/y (int8), buttons (jump, ski,
  jet, fire, alt-fire, use), view yaw (uint16 over a full turn), pitch (int16 over ±90°). The same bytes
  go over the network and into ghost files.
- **State**: feet position, velocity, energy, grounded flag and ground normal, mode, jump edge, air time.
  `packState` gives a flat number array used for snapshots, hashing and bit-exact comparison.
- **Modes**: walking, skiing, airborne, jetting, with a unit test for every transition.
- **Ski**: gravity projected onto the surface plane, Coulomb friction scaled by the normal load
  (`skiFriction`, near zero), drag `k · v² / mass` (no speed cap in normal play; `maxSpeed` is only a
  safety clamp). Small extra push from move input (`skiAccel`).
- **Jetpack**: thrust force / mass upward plus a directional component from move input; energy drains
  while held and regenerates only while the jet is released (so you can't hover on regen).
- **Landing**: velocity into the surface is removed; the rest is kept, minus `landingPenalty` scaled
  by how steeply you hit. Glancing contacts (normal speed under 35% of total) redirect without loss,
  which is what makes curved terrain feel smooth.
- **Terrain surface**: collision uses a **smooth surface** over the heightfield grid
  (`Heightfield.sampleSmooth`): separable monotone cubic Hermite with Fritsch-Butland tangents. It has no
  creases at cell edges (bilinear did, which made fast skiers hop) and never overshoots the grid (Catmull-
  Rom did, which grew phantom lips on cliff edges). Normals are central differences of the same surface.
- **Base geometry**: oriented boxes; the player is a vertical cylinder; push-out along the shallowest
  axis with a 2 cm skin; standing on box tops works.
- **Ground snap**: stay attached over tiny bumps when within 6 cm and not moving away fast.
- **Tuning data**: every number in `DT_ArmorMovement` (22 fields × Light/Medium/Heavy) with schema ranges.
  `movementChecksum` proves client and server run the same row (checked at hello).
- **Replay test** in the PR gate: a recorded input stream replayed twice is bit-identical, and a golden
  snapshot pins the end state so any behaviour change shows up in review.
- **Route test** in the PR gate: the autopilot skis every line of the route-timer map with every class;
  all finish through their own gate, the lines' times differ by more than 3 s, a Light skier passes
  250 km/h, nobody ever goes below the surface, and no tick gains impossible speed.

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

### Sprint 2 (in place): protocol v2, server-authoritative movement

- Clients send **inputs, never positions**. Each `input` message carries the newest frame plus the
  previous three (`INPUT_REDUNDANCY` = 4), so a lost message costs nothing unless four in a row are lost.
- **Server** (`MovementAuthority`): queues frames newest-wins (redundant copies are dropped as stale),
  applies one movement step per frame from the 60 Hz tick, with a token bucket (bursts of 10) so a
  client can never move faster than real time. A client that goes quiet (background tab, stall) is
  stepped with an idle input after 200 ms so nobody hangs in mid-air. Falling out of the world respawns.
- **Snapshots** (30 Hz) carry each player's full packed state, the sequence of the last input applied
  (`ack`), view direction and a respawn counter.
- **Client prediction** (`Predictor`): every local input is applied at once and stored with the state it
  produced. A snapshot's state is compared with the stored state for its `ack`; any difference rewinds
  to the server state and replays the newer inputs. Because movement is deterministic, a clean link
  never corrects (tested), and a correction's visual jump fades out over about 100 ms.
- **Remote players**: a snapshot buffer drawn about 100 ms (6 ticks) in the past with Hermite
  interpolation through the snapshot velocities; up to 200 ms of extrapolation when packets are late;
  respawns snap.
- **Render interpolation**: the local player is drawn between the last two simulation ticks, so motion
  is smooth at any refresh rate.
- Measured: with 150 ms latency and 10 ms jitter but no loss, zero corrections. On the smoke test
  (4 bots, 150 ms, 2% loss, 40 s) about 1 correction per 1,100 checks per bot, largest 0.24 m.

### Sprint 3 (in place): protocol v3, combat netcode

- **Binary codec** for the two high-rate messages (`net/codec.ts`); everything else stays JSON.
  - Input packet: client clock, newest snapshot tick seen (the server's RTT estimate), the
    **view tick** (the server tick the client was drawing remote players at), then 1-4 input
    frames of 9 bytes.
  - Snapshot: tick, server tick p99, the client's RTT and input loss as the server sees them, our
    own state exact (23 float64s: prediction compares bit for bit), other players at 25 bytes each
    (24-bit positions at 1 cm, 16-bit velocities at 2 cm/s, quantised view, health, energy, weapon,
    life), projectiles at 20 bytes each.
  - Relevance: a client only receives projectiles within 300 m of it (plus its own); players are
    always sent.
  - Measured: about 145 kbit/s down per player with 8 fighting players, under 256 kbit/s peak with 16.
    Delta compression against the acked baseline is **deferred to Sprint 4** (needed for 32 players,
    not for 16).
- **Combat state is part of the predicted simulation** (`sim/player.ts`): movement plus weapon slot,
  cooldown, switch delay, spread, health, alive and the respawn timer. Spread is a deterministic hash
  of (player, shot number), so the client predicts exactly the shots the server will fire. Only the
  server applies damage and knockback (`applyChange`); the predictor resyncs combat-only differences
  without counting a movement correction.
- **Projectiles** (`combat/projectiles.ts`): deterministic ballistic step, substeps of at most 0.75 m
  so fast discs cannot tunnel, velocity inheritance from the table. Ids are `owner × 65536 + shot`,
  the same on client and server.
  - The client predicts its own discs instantly, flying them against the players as it sees them.
    When the server's copy arrives, the client blends its disc toward the server's path (cross-track
    only: along-track differences are timing, not error).
  - The server spawns the disc **fast-forwarded by the shooter's round trip, capped at 150 ms**
    (flag `net.Projectile.FastForward`). It judges **direct hits** against hitboxes rewound to the
    shooter's view time: `lag − fast-forward` ticks back for the whole flight, where `lag` is the
    shooter's view delay (100 ms interpolation plus half the round trip), capped at 400 ms.
  - **Splash and knockback** apply to whoever is there when the disc explodes on the server.
  - Why rewind the whole flight: fast-forward alone covers the round trip but not the 100 ms
    interpolation delay. With it alone, only 43% of the direct hits the shooter saw were confirmed at
    0 ms. With the rewind: 94.4% over a 30-minute, 16-bot soak at 150 ms and 2% loss (S03.md).
- **Hitscan** (`combat/hitscan.ts`): terrain march plus capsule test. The server keeps one second
  of hitbox history (60 ticks) and rewinds to the view tick of the input that fired, within 400 ms.
  Rewound positions are combined with today's alive state, so nobody is shot after they died.
- **No friendly fire**: teammates are neither hit nor pushed. The shooter's own splash still hurts
  (at 30%) and pushes at full strength, for disc jumps.
- **Death and respawn**: at 0 health a player drops their inputs, the respawn timer
  (`DT_Armor.respawnTicks`, 3 s) counts down inside the simulation, and the server respawns
  them at their team's spawn point farthest from enemies.
- **View tick per input**: each input packet carries the server tick the client was drawing remote
  players at for its newest frame; a redundant copy `k` frames older gets `viewTick − k`, so a lost
  first packet doesn't shift lag compensation.
- **Input recording** (`net/recording.ts`): with `RECORD_DIR` set, the server records every input
  and every server-side change (damage, knockback) per player life. `npm run replay -- <file>`
  re-simulates a life and checks it against the recorded end state, bit for bit.
- **Reconciliation smoothing** (flag `net.Reconcile.Smoothing`, default on): a correction's visual
  offset fades with a 35 ms half-life; larger than 6 m snaps. Off: always snap (for A/B tests).
- **Network debug overlay** (F6, flag `debug.Net.Overlay`): ping (ours and the server's), corrections
  per minute with a 60 s sparkline, loss each way, server tick p99, bandwidth, interpolation depth.
- **Transport risk (open)**: the network suite emulates loss as dropped messages, which is how UDP
  or WebTransport datagrams behave. Real WebSocket over TCP turns loss into head-of-line stalls
  instead. Sprint 4 measured it with a TCP stall model (below); WebTransport itself is still to do.

### Sprint 4 (in place): protocol v4, the match

- **Snapshots are delta-compressed** (`net/snapshot.ts`, one `SnapshotEncoder` per client, a
  `SnapshotDecoder` on the client).
  - The baseline is the newest snapshot the client acknowledged (the input packet's newest-snapshot
    tick, or the JSON ack from background tabs). With no usable baseline the snapshot is full.
  - Players, structures and flags are rows of quantised integers. Each present row sends a field
    mask and zig-zag varints of the change from the baseline row (angles wrap). Every present row is
    listed, so rows that vanish need no removal list.
  - Projectiles are sent **once**, at float32 with their age, plus a "gone" list. Clients fly them
    with the shared deterministic step (bouncing grenades included).
  - Our own state: a bitmask of the float64 fields that changed (prediction still compares exactly).
  - The client keeps 96 decoded snapshots; one whose baseline it no longer has is dropped (the next
    full one recovers).
  - Gameplay events (JSON) go out with the snapshots at 30 Hz, filtered per client: explosions and
    tracers only within 300 m or about the client, hits and repairs only to the two players
    involved; kills, flags, power and the rest to everyone.
  - Measured with 32 players on Frostline: about 500 bytes per snapshot, 183 kbit/s down per player
    including JSON (217 peak over a 20-minute match), budget 256.
- **Game layer** (`core/src/game`, pure and deterministic): `CtfGame` owns flags, structures, power,
  turrets, scores, match phases and the map vote, and returns events; the server applies them
  (`onGameEvent`). Structures are hit targets with ids from 256 (`STRUCTURE_ID_BASE`) and infinite
  mass (no knockback). Map structures are also collision boxes.
- **Loadouts** (`combat/armor.ts`): the server validates them (`validateLoadout`); a station
  applies one by respawning the player in place with the new class (the client switches prediction
  parameters at that life: `loadoutState` names the life). Packs scale the movement row
  (`loadoutMovement`); the flag carrier's scales come from `DT_CTF` (`carrierMovement`) and switch
  inside the shared step, so prediction stays exact while carrying.
- **Bots** (`ai/ctfBot.ts`): one brain for in-process server bots and the networked test bots. The
  server runs bots inside its tick (no sockets): 32 bots cost about 1 ms of tick p99.
- **Hello** now carries the loadout and a checksum of the armor, pack and deployable tables; the
  welcome adds the match state and the map pool. A map change sends `map`; the browser reloads on
  the new map and rejoins.
- **Transport measurement** (Sprint 4): `StallProxy` (`packages/testkit`) sits between the bots and
  the server and models TCP: in-order delivery, and every lost segment holds the stream for a
  retransmit (round trip plus Linux's 200 ms minimum timeout: the pessimistic case). Scenarios
  `tcp150-loss1` and `tcp150-loss2` run the same fighting bots through it (results in S04.md).
  `tc netem` would be closer to the truth but needs the `sch_netem` kernel module, which the
  development and CI containers don't have.

### Sprint 5 (in place): protocol v5, self-splash, the client

- **Protocol v5.** Match state and scores ride in the binary snapshot. The JSON `match` and
  `scores` messages are gone.
  - The match (phase, phase end tick, captures, power, winner, votes for up to 8 maps) is one more
    delta row.
  - The scoreboard is one row per player, sent only when it changes. Pings are shown in 10 ms
    steps with 15 ms hysteresis, so they don't churn. An unchanged scoreboard costs two bytes.
  - Measured with 32 players on Frostline: 504 bytes per snapshot and 150 kbit/s down per player
    (S04: 183).
- **Self-splash in the player sim** (flag `net.SelfSplash.InSim`, on by default; the welcome says
  whether the server uses it).
  - A player's own explosive shots also fly inside their `PlayerSim` (`own`, at most 8). Their
    splash on the shooter is applied there, through the same `applyChange` the server and the
    replayer use. It happens at the same input on the server and in prediction, so disc jumps no
    longer correct.
  - The server's projectile no longer splashes its owner. Self hits come back from the step
    (`PlayerStepEvents.selfHits`), and the server raises hit events and deaths from them.
  - Own shots are not on the wire: each side flies its own copy from the same shot. The predictor
    keeps `own` with each history entry and restores it on a reconcile. Recordings and tests pack
    them (`packPlayer(sim, true)`).
- **Transport:** WebSocket stays for the vertical slice. See
  [ADR-0001](decisions/ADR-0001-transport.md) for the measurements and the triggers to revisit.
- **Map change in place.** On a rotation the client rebuilds terrain, dressing, bases and collision
  without reloading the page, and stays connected.

### Sprint 6 (in place): protocol v6, combat breadth

- **Protocol v6.**
  - Structure rows carry a 4-bit kind (`kind & 15 | team << 4 | online << 5 | powered << 6`) for
    the five new deployed kinds: motion sensor, beacon, remote station, force field and jump pad.
  - Player rows gain a `spotted` bit (bit 7): an enemy motion sensor sees them.
  - Clients and servers from different builds refuse each other cleanly.
- **Deployed geometry in the movement world.**
  - Force fields (boxes) and jump pads are part of the `MoveWorld` that movement collides with.
    `setDeployed(world, pieces)` truncates `boxes` back to the map's `staticBoxes` and appends the
    deployed ones.
  - The server rebuilds it on deploy, removal, destruction, repair and match start
    (`CtfGame.syncWorld`). Clients and test bots rebuild it from each snapshot's structures before
    reconciling (`syncDeployedWorld`, keyed so it only rebuilds on change).
  - Placement snaps to 1 cm and walls face a quantised yaw (`dequantizeYaw(quantizeYaw(yaw))`), so
    the snapshot carries exactly the geometry the server uses. Prediction stays exact across pads
    and walls (server test: a networked jump pad launch with no correction).
- **New weapon mechanics in the shared step** (`stepCombat`, so prediction keeps them):
  - bursts with their own timer;
  - spin-up (+1 per held tick, −2 released);
  - power-scaled shots, which drain up to the energy cost and need 25% of it to fire;
  - pack health regen after a 4 s delay;
  - pack grenade refill.
  Every new field is in `CombatState` and packed with the player state.
- **Projectiles:**
  - homing steers with deterministic math (`dmath`) after 6 ticks;
  - armed proximity mines;
  - energy drain in splash results, applied through `applyChange`, like damage.
- **Sensors and jammers** are server-side rules (`CtfGame.stepSensors`); only the `spotted` bit
  goes on the wire.

### Sprint 7 (in place): protocol v7, vehicles

- **The driven vehicle lives in the driver's `PlayerSim`.** On the server, `sim.veh` *is* the
  vehicle's state object, so the driver's step moves it. Prediction, reconciliation, input
  redundancy and bug recordings cover vehicles with no new machinery. The client predicts its own
  vehicle exactly (core test: bit-for-bit, shots included).
- **Packed player:** movement (14) + combat (17) + seat (4: vehicle id, seat, Use held, slot bits
  held) + the vehicle (16, only while driving). The snapshot's own-state mask is a varint.
- **Other seats** are placed by the server every tick (`sitIn`) at the seat's position on the hull.
  Their client treats that as a silent resync (`Predictor.stats.seatChanges`, not corrections). The
  browser draws riders, its own included, at their seat on the vehicle as drawn that frame, so they
  never lag the hull.
- **Seat changes are server decisions.** A Use press on foot or a slot change while seated becomes
  a request (`StepEvents.useRequest`, `seatRequest`) that the server's `VehicleSystem` grants or
  ignores. A driver's exit (Use, death, the vehicle destroyed) happens inside the shared step, so
  the driver predicts its own ejection.
- **Hover physics:** four ray probes (terrain and box tops), spring and damper per probe, slope
  gravity, grip against sideways slip, a parking brake when empty. **Flight:** throttle and boost
  along the nose, lift `(speed + 1) / liftSpeed` capped at gravity (no stall), momentum turning
  toward the nose, quadratic drag sets top speed. Both substep at most 0.5 m per step and collide
  with terrain, boxes and no-vehicle zones. Crash damage is applied at most once per step.
- **Server authority** for everything that hurts: crash damage, roadkills (30-tick repeat guard,
  never teammates), hits on vehicles (lag-compensated: the hitbox history records vehicles),
  destruction and wreck blasts. Enclosed riders are not targets; shots hit the hull.
- **Counters:** a flare spawns a decoy target (`VEHICLE_FLARE_BASE + id`) that homing projectiles
  prefer for its burn time. `Target.noLock` hides the vehicle meanwhile. `vehicleScale` per
  weapon multiplies vehicle damage.
- **Protocol v7:** `{t:'vehicle', kind}` from clients; vehicle rows after flags in snapshots
  (16 bytes plus 5 seats; angles quantised like inputs); `vehicle` and `seat` events;
  `welcome.disabledVehicles`.
- **Remote vehicles** are interpolated at the remote render time (100 ms), with up to 8 ticks of
  extrapolation.
- **QA under latency** (`packages/server/test/vehicleQa.test.ts`): real WebSocket clients at
  150 ms ± 20 ms with 1% loss enter, switch seats, eject at speed, exit as the driver and roadkill.
  Every step is checked on both server and client.

### Interest management (Sprint 9)

- **Players by distance.** Each client gets every player within `interestMidM` (250 m) in every
  snapshot (30 Hz); beyond it every 2nd (15 Hz); beyond `interestFarM` (600 m) every 3rd (10 Hz).
  Flag carriers always update. Updates are staggered by player id. A skipped player is *held*:
  the encoder repeats the row the client already has (`SnapshotFrame.hold`), which costs two
  bytes and needs no protocol change. `RemoteBuffer` skips a moving player's identical sample, so
  the Hermite curve spans the gap instead of pausing.
- **Projectiles** were already filtered by distance (`RELEVANT_PROJECTILE_M2`) and the shooter.
- **Projectile broad phase.** `stepProjectile` keeps only the targets within the projectile's
  reach this tick (speed × dt plus gravity's pull, a sphere, so bounces are covered) before the
  exact capsule test. Results are identical (`projectileBroadPhase.test.ts` fuzzes every weapon
  against random players with and without it).
- **Effect at 64 players** (150 ms, 2 minutes): tick CPU p99 7.33 → 3.81 ms; down per player
  401 → 234 kbit/s; snapshots 1,110 → 746 bytes.

## 5a. Client architecture (Sprint 5)

- **Rendering.**
  - Assets are code recipes merged per material (docs/ART_PIPELINE.md), on the locked palette.
  - The terrain shader paints by slope and height.
  - Scatter is instanced and seeded per map.
  - Effects are GPU particles (`render/particles.ts`).
  - Characters are one skinned 13-bone rig with procedural animation.
- **Quality tiers** (`render/quality.ts`, chosen in Settings, applied on restart):

  | Tier | Pixel ratio cap | Shadows | Grade / bloom | Scatter | View distance |
  | --- | --- | --- | --- | --- | --- |
  | Low | 1 | off | off / off | 40% | 3 km |
  | Medium | 1 | 1024 | on / off | 70% | 4.5 km |
  | High | 1.5 | 2048 | on / on | 100% | 6 km |
  | Epic | 2 | 4096 | on / on | 100% | 6 km |

- **Audio** (`audio/engine.ts`).
  - Sound recipes are rendered once into buffers.
  - Buses: effects, interface and ambience feed master. Each has a volume in Settings.
  - World sounds use HRTF panning and are culled beyond 450 m.
  - 24 voices, chosen by priority (an explosion beats a footstep), then a limiter.
  - Wind follows speed on the ambience bus. The validator renders every sound and checks peak,
    length and naming.
- **UI framework** (`ui/framework.ts`).
  - `h()` builds DOM once. `Bound` caches every write, so the per-frame HUD touches the DOM only
    when a value changes; the boot test counts writes. `Pool` reuses children.
  - `ScreenStack` runs the menus. Up and down move between items; left and right change sliders
    and selects; OK activates; Back pops. It works the same from the keyboard, the mouse (hover
    focuses) and a controller (`PadN` codes from the game loop).
  - Settings are saved in localStorage (`spectrum.settings`).

## 6. Server hosting plan

- One match per container (`packages/server/Dockerfile`), health check `/healthz`, status `/status`,
  graceful shutdown on SIGTERM (finish match, notify clients).
- Sprint 3 to 7: one or two small cloud VMs for playtests (Docker).
- Sprint 8: **Agones on Kubernetes** fleets per region (US East, US West, EU West, EU Central), warm
  pools and autoscaling; Terraform for dev, staging and production; deploys from CI tags only.
- Client: static build on a CDN; versioned so clients and servers with mismatched protocols refuse each
  other cleanly.
- Hosting cost per concurrent player: estimated from measured CPU and bandwidth in TDD 12.
- Sprint 10: **browser-hosted matches**. The same server runs in a Web Worker in a player's tab.
  Friends join by invite link over WebRTC data channels. A Cloudflare Worker and Durable Object
  relay only the introductions. No server to run for small private matches. See
  `docs/BROWSER_HOSTING.md`.

## 7. Target specs

| Tier | Hardware (example) | Browser | Target |
| --- | --- | --- | --- |
| Minimum | Intel Iris Xe or equivalent integrated GPU, 8 GB RAM | Latest Chrome, Edge, Firefox, Safari 17+ | 60 fps at 1080p, Low |
| Recommended | GTX 1660 / RTX 3050-class GPU, 16 GB RAM | Latest Chrome or Edge | 120 fps at 1440p, High |
| High end | RTX 4070-class GPU | Latest Chrome or Edge | 144+ fps at 1440p, Epic |

Server: 1 vCPU per 32-player match; 2 vCPU per 64-player match.

## 8. Performance budgets

Enforced in CI from Sprint 5 by the `client-perf` job (`tools/perf-budget.mjs`): a 60 s flythrough
of Frostline with 32 players in headless Chromium at High. A PR that breaks a budget is fixed or needs
a budget exception from the tech lead.

- CI renders in software, so it can't measure GPU frame time. The frame-logic limit there is
  6 ms (`PERF_LOGIC_MS`).
- The owner runs the same tool on recommended-spec hardware with `PERF_LOGIC_MS=4` for the GPU and
  1440p numbers.

| Budget | Value |
| --- | --- |
| Client main-thread game logic per frame | < 4 ms (recommended spec) |
| GPU frame time | < 8 ms at 1440p recommended |
| Draw calls | < 1,500 |
| Visible triangles | < 3 M |
| JS heap | < 600 MB |
| Initial download | < 25 MB before first match; < 150 MB total cached |
| Server tick time (CPU, p99) | < 4 ms at 32 players; < 7 ms at 64 players (Sprint 8). The wall-clock p99 must also fit the 16.7 ms tick |
| Bandwidth per client | < 64 kbit/s up; < 256 kbit/s down at 32 players, < 384 kbit/s at 64 (Sprint 8). Interest management (Sprint 9) measures 234 kbit/s at 64 |
| Sprint 1 measured | Server tick avg 0.01 ms, max 1.7 ms with 4 bots |
| Sprint 2 measured | Server tick avg 0.1 ms, p99 0.4 ms, max 1.7 ms with 4 moving bots; one movement step about 1.5 µs |
| Sprint 5 measured (client, High, CI) | Draw calls max 464; triangles max 1.66 M; frame logic p95 1.3 ms; heap 101 MB; initial download 0.78 MB |
| Sprint 5 measured (server, 32 players) | Tick p99 2.0 ms; 150 kbit/s down per player |
| Sprint 9 measured | 64 players at 150 ms with interest management and the projectile broad phase: CPU p99 3.81 ms, wall p99 4.18 ms, 234 kbit/s down per player |
| Sprint 8 measured (server CPU time, capped at wall time) | 32 players: CPU p99 2.64 ms, wall p99 2.75 ms. 64 players at 150 ms: CPU p99 7.33 ms (over the 7 ms budget; interest management in Sprint 9), 357 kbit/s down per player (nightly `ctf-match-64`) |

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
| Unit | Math, terrain, data tables, flags, protocol, binary codec, fixed step, movement, replay, weapons, projectiles, splash, hitscan, hitbox history | `packages/*/test`, Vitest |
| Route | Autopilot skis all three lines with all classes; distinct times, 250 km/h, no glitches | `packages/core/test/routes.test.ts`; report `npm run report:routes` |
| Replication | Authority + prediction through a lossy pipe: exact on clean links, converges after bursts, speed-hack cap, idle steps | `packages/core/test/replication.test.ts` |
| Server integration | Join, teams, rejects, kicks, flood, max players, endpoints, tick rate, authoritative movement, respawn | `packages/server/test` |
| Functional map test | Built server loads the test terrain; 2 clients agree and see each other | `tools/functional-test.ts` |
| Network smoke | Built server + 4 playing bots, 150 ms, 2% loss, 5 min (CI): prediction agreement, p99 tick time | `tools/smoke-test.ts` |
| Network suite | Fighting bots on the built server per scenario: 0/80/150/250 ms, 1/2/5% loss, 20 ms jitter. Corrections and mispredictions per minute, disc hit agreement, tick rate, p99, bandwidth. Every PR (90 s per scenario, in parallel) and nightly (3 min each) | `tools/net-suite.ts`, `npm run test:net` |
| Network soak (nightly) | 16 fighting bots, 30 min, 150 ms + 2% loss: holds 60 Hz | `NET_SOAK=1 npm run test:net` |
| Combat integration | Disc direct hit and knockback, two-disc kill, respawn timer, chaingun kill through lag compensation, recording replays a death exactly | `packages/server/test/server.test.ts` |
| CTF rules | Loadout validation, bouncing and fused projectiles, flag take/drop/return/capture, power and turrets, match flow and vote, deployables | `packages/core/test/ctf.test.ts` |
| Snapshot codec | Full and delta round trips, baselines, projectiles sent once, malformed input, 32-player size budget | `packages/core/test/codec.test.ts` |
| CTF integration | Bots fill balanced teams and play; generator destroyed: turrets and stations unpowered, repaired: back; station loadout over the network | `packages/server/test/ctf.test.ts` |
| CTF match load | 32 players (6 networked) on Frostline: 60 Hz, p99 under 4 ms, bandwidth under 256 kbit/s, every PR (90 s); nightly the whole 20-minute match | `tools/match-test.ts`, `npm run test:match` |
| Sprint 6 content | Burst, spin-up, charged shot, homing, mine and drain mechanics; jump pad and force field on server and client worlds; sensors and jammer; beacon respawn and remote station; repair and ammo packs | `packages/core/test/combat.test.ts`, `packages/core/test/ctf.test.ts` |
| Sprint 6 networked | A deployed jump pad launches its owner with no prediction correction; a half-charged Longshot deals about half damage | `packages/server/test/server.test.ts` |
| Bots v1 and telemetry | Every bot kit is a valid loadout and together they cover the arsenal; weapon choice by range and target; a 150 s 16-bot match places deployables, fires 8+ weapons and writes its telemetry summary | `packages/core/test/bots.test.ts`, `packages/server/test/ctf.test.ts` |
| Balance tables | The data tables match the balance spreadsheets; the damage report is current | `tools/balance.ts`, `npm run balance:check` |
| Client boot | Built client in headless Chromium. It renders, connects, verifies the checksum, sees the other client and checks prediction. The offline skier reaches 150 km/h. It goes through the main menu and a saved setting, and checks the in-place map change after a short match | `tools/client-boot-test.mjs` |
| Client performance | Flythrough of Frostline with 32 players at High: draw calls, triangles, frame logic, heap, initial download (TDD 8) | `tools/perf-budget.mjs`, `npm run test:perf` (CI `client-perf`) |
| Assets | Every asset recipe and sound against its budget, naming and the locked palette; `art/report.md` is current | `tools/assets.ts`, `npm run assets:check` |
| Soak (nightly) | 8 bots, 15 min | `nightly.yml` |

## 11. Crash reporting and telemetry

- Server: uncaught exceptions write a JSON crash report (`crashes/`) and exit non-zero so the
  orchestrator restarts the container. Source maps ship with every build (the "symbols").
- Client: errors collected in `window.__spectrum.errors`; a Sentry DSN (owner action) hooks both
  sides to Sentry's free tier.
- **Match telemetry (Sprint 6).** The server counts each match (`server/src/telemetry.ts`):
  - per weapon: shots, player hits, damage, kills, mid-airs and structure damage;
  - kills, suicides and mid-air kills;
  - class, pack and deployable picks (one per life);
  - deploys, grenades, flag takes and structures destroyed.

  At match end the summary is logged (`match summary`) and appended to
  `$TELEMETRY_DIR/matches.jsonl`. `npm run report:telemetry` turns it into the kill-share table
  (target: no weapon above 25%). It reads a server's file, or with no argument simulates bot
  matches in-process (24 bots, Frostline, simulated time: 5 minutes of match in about 15 s). No
  personal data: players are not identified in the summary.

- **Closed alpha (Sprint 9).** The client reports to the services, never to a third party:
  - **Onboarding** (`POST /onboarding`, `client/src/online/onboarding.ts`): session start, tutorial
    start, each step, finish or skip, batched and sent with `sendBeacon`. The id is a random UUID
    in localStorage, not the account. `GET /admin/onboarding` gives the tutorial completion rate,
    how far players get, and day-7 return: of the clients first seen at least a week ago, the share
    seen again seven or more days later.
  - **Crashes** (`POST /crash`): uncaught errors and rejections, once per message per session. The
    services group them by signature (the message with numbers removed and the first stack frame
    without line and column) and count each client once a day. `GET /admin/crashes?days=7` lists
    signatures by occurrence: distinct clients that hit it over clients active in the window. Gate 4
    wants none above 1%.
  - **Feedback** (`POST /feedback`, the Feedback button): text plus build, map, quality tier and
    browser. `GET /admin/feedback`.
  - Review routine: docs/playtest/ALPHA.md.

## 12. Online services (Sprint 8)

### Pieces

| Piece | Where | What it does |
| --- | --- | --- |
| Services | `packages/services` (one Node process, SQLite on a volume) | Accounts and sign-in, profiles and stats, the server registry and browser, quick play, parties, community server keys, reports and bans |
| Game server link | `services/src/serverClient.ts`, used by `server` | Register, heartbeat every 5 s (status and the accounts on the server; bans come back as kicks), results, reports, join-ticket checks |
| Fleet | `deploy/k8s` (Agones), `deploy/terraform` (GKE) | One Fleet per region with a buffer of ready servers; `server/src/agones.ts` drives the GameServer lifecycle (Ready, Allocated on the first player, Shutdown when the session ends or sits empty) |
| Client | `client/src/online`, `ui/onlineMenu.ts`, `ui/social.ts` | Sign-in, browser, quick play, party, chat, Players screen, voice |

### Identity

- **Accounts are ours, sign-in is someone else's.** A browser game has no Steam or Epic
  overlay, so sign-in is OpenID Connect (authorization code with PKCE) against any provider in
  `OIDC_PROVIDERS` (Google, Discord, Microsoft, Epic Account Services, Steam via an OIDC bridge).
  The provider's identity links to a platform-neutral account id. Guests get an account with no
  identity and can link one later, keeping their stats.
- **Session token:** HMAC-signed, 30 days, renewed on `/me`; kept in `localStorage`.
- **Join ticket:** Ed25519-signed, 60 s, names the account, display name, server and party. Game
  servers verify it with the services' public key (no call per join). One connection per
  account; the name players see comes from the ticket.

### Endpoints

| Who | Endpoints |
| --- | --- |
| Anyone | `GET /healthz`, `/keys` (ticket public key), `/config` (providers, regions) |
| Players | `POST /auth/guest`, `POST /auth/:provider/start`, `GET /auth/:provider/callback`, `GET/PATCH /me`, `GET /profiles/:id`, `GET /leaderboard`, `GET /servers`, `POST /join`, `POST /matchmaking/quickplay`, `POST /parties`, `/parties/join`, `/parties/leave`, `GET /parties/mine`, `POST /community/keys` (accounts only), `POST /reports` |
| Game servers (fleet key or community key) | `POST /servers/register`, `/servers/:id/heartbeat`, `/servers/:id/results` (community results don't count), `/servers/:id/reports`, `DELETE /servers/:id` |
| Moderators (admin key) | `GET /admin/reports`, `POST /admin/reports/:id`, `POST /admin/bans` |

Rate limits are per client address (`TRUST_PROXY_HOPS` behind a load balancer); official game
servers are exempt. Production refuses to start with development secrets.

### Matchmaking

- **Quick play** picks an official server for the group: same protocol, not ending, more than
  two minutes left, room for the whole party. Own region first, then the fullest (to fill
  matches), then the most time left. Backfill is the default: running matches are preferred.
- **No room:** the services ask the region's Agones allocator for a server. Requests that arrive
  while an allocation is in flight wait for it and fill it (without this, a rush of 1,000 players
  started 143 servers for 1,000 players; with it, 32).
- **Reservations:** each ticket holds a slot for 60 s until the server reports the player.
- **Parties** (up to 4): the leader starts matches; members follow by polling and land on one
  team (`teamForNewcomer`).
- **Skill rating is not in yet.** Glicko-2 needs real match results to tune; the results upload
  carries what it needs (Sprint 9).

### Fair play

The server simulates everything that counts, so movement, fire rate, energy, ammo and hits can't
be changed by a client. What remains is checked or handled by people:

- **Blocked:** inputs beyond real time (token bucket), forged loadouts (validated against the
  tables and flags), mismatched data tables (refused at hello), message floods (kicked).
- **Detected:** more than a second's worth of inputs dropped within one second (a client running
  at twice real time) raises a fair-play flag:
  logged, the life saved as a replay, filed as a report by the server.
- **Players:** chat filtering and limits, mute (chat and voice), reports with the target's
  recent chat and a replay, team vote kick (majority of the team, 15-minute server ban).
- **Moderators:** reports with replays, bans that reach running servers within one heartbeat and
  switch off the player's community keys.
- **Not done:** a client-side anti-cheat (EAC/BattlEye) doesn't exist for browsers. Aim
  assistance is the remaining cheat a browser client can do; detection needs aim telemetry from
  playtests (owner decision, OWNER_ACTIONS Sprint 8).

### Voice

WebRTC between teammates who turned voice on, a full mesh, push to talk. The game server relays
offers, answers and ICE candidates between teammates only; the audio goes peer to peer (or
through TURN). A mesh of 16 with push to talk sends one stream per speaker. Proximity voice or
bigger channels would move to an SFU (LiveKit, for example). TURN servers (`ICE_SERVERS`) are an
owner action.

### Scale and recovery

- The services are one replica: the registry, parties and allocations live in memory. A restart
  loses parties and reservations; game servers re-register on their next heartbeat (404 → register)
  and players keep playing. Scale-out moves those to Redis and the accounts to Postgres.
- The load test (`npm run test:load`, CI every PR) runs 1,000 players through the real services
  with a simulated fleet: all placed, sign-in to match p99 0.8 s, 32 servers at 31.3 players each,
  scaled back to zero.

### Hosting cost per concurrent player (estimate)

From measured server CPU and bandwidth, with Google Cloud list prices (check the pricing
calculator before relying on them):

| Item | Assumption | Per player-hour |
| --- | --- | --- |
| Game server compute | 32-player match uses about 17% of a core (CPU p99 2.64 ms per 16.7 ms tick); planned at 1 vCPU per match. e2-standard-4 node ($0.134/h) runs 4 matches = 128 players | $0.0010 |
| Egress | 150 kbit/s down per player measured at 32 players (67.5 MB/h); premium tier internet egress at about $0.12/GB | $0.0081 |
| Warm buffer | 2 ready servers per region idle (4 regions): about 10% of compute at 1,000 players | $0.0001 |
| Services, database, load balancer | One small pod and a regional load balancer: about $40 a month, spread over 1,000 concurrent players | $0.0001 |
| **Total** | | **about $0.009** |

That is about $6.80 per concurrent player per month. Egress is nine tenths of it, so bandwidth
work (interest management, the standard network tier at about $0.085/GB) saves more than server
packing. At 64 players and 357 kbit/s the egress doubles: about $0.019 per player-hour. Spot
nodes cut compute by about 60%, but a preemption ends the match.


## 13. Sprint 9 systems

- **Map variants.** `map@16`, `map@32` (the authored map) and `map@64`: the server moves the bases
  and border (`variants` in the map JSON) and picks the variant from `maxPlayers`. Themes (frost,
  ember, grove, dusk) are data in `client/src/render/themes.ts`: lighting, terrain colours,
  scatter.
- **Arena.** `ArenaGame extends CtfGame` (core `game/arena.ts`); rounds, freeze time, fixed loadouts
  from `DT_ArenaLoadouts` (validated at load), no respawns in a live round. Round wins use the
  captures field, so protocol and HUD carry it without new fields; a `round` event marks freeze,
  live and end.
- **Time trials.** A run is its input stream (9 bytes a tick). The services replay it against the
  map (`verifyTrialRun`) and store the replayed time, so a forged time can't reach the board.
  Developer ghosts are recorded by the autopilot (`npm run ghosts`).
- **Pools.** A server's `POOL` (standard, new, controller) is in its heartbeat; quick play matches
  in one pool (`matchPool`): controller on request, new while every member has fewer than 15
  matches (falling back to standard when no new-player server has room). New-player servers fill
  with 16 bots by default. The welcome tells the client the pool; aim assist checks it.
- **Quick chat and pings** are JSON messages by key and position (`quick`, `mark`), relayed by the
  game server to the sender's team: nothing to moderate, rate limited (chat's gate; one ping per
  0.75 s), pings must be on the map.
- **Localisation.** String tables in `client/src/i18n/*.json`; `t(key, vars)`; a test keeps every
  table's keys and placeholders equal to English; `?lang=xx` is a pseudo-locale (accented, 40%
  longer) to find untranslated or clipped text.
- **Accessibility.** Colour-blind correction is a daltonise matrix (Viénot simulation in LMS)
  applied to the canvas as an SVG filter; reduced motion turns off speed FOV, landing dip, camera
  roll and CSS animation; the crosshair is an SVG drawn from settings; bindings are data
  (`input/bindings.ts`).
- **Audio.** Music is synthesised (`audio/music.ts`), so it ships no files; the announcer uses the
  browser's speech synthesis in the player's language, with captions.
