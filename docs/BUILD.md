# Build and Run

These steps take a fresh clone to a running game. They are checked at every gate.

## Requirements

- **Node.js 22** (see `.nvmrc`; `nvm use` picks it up) and npm 10+
- **Git LFS** (`git lfs install`) for binary assets
- A modern browser with WebGL2 (Chrome, Edge, Firefox or Safari 17+)
- Optional: Docker, to build and run the server container

## First run

```bash
git clone https://github.com/JohnCo11ins/Spectrum.git
cd Spectrum
git lfs install && git lfs pull
npm ci
npm run dev
```

Open **http://localhost:5173**. `npm run dev` starts both the dedicated server (ws://localhost:7777,
restarts on code changes) and the client dev server (hot reload). The server runs a Capture the Flag
match on Frostline. Open a second tab to see two connected players, or fill the match with bots:
`BOTS=32 MATCH_WARMUP=5 npm run dev` (bots leave as people join).

The main menu opens over the live scene. Enter a name, then **Play** (or **Practice offline**).
**Settings** holds quality, field of view, mouse sensitivity, invert Y, volumes and control hints;
they are saved in the browser, and a quality change applies on the next start. **Esc** (or
controller Start) pauses.

In the game: **WASD** move, **Space** ski (hold), **right mouse / Left Shift** jet, **C** jump,
**left mouse** fire, **1-4 or wheel** weapon, **G / middle mouse** grenade, **Q** deploy,
**E** at a station or **B** anywhere: class and loadout, **Tab** scoreboard, **R** respawn,
**V** third person, **F3** movement debug, **F4** free camera, **F6** network overlay. A controller
(standard mapping) works too; the Controls screen lists its buttons and drives the menus.

To try the three lines of the route-timer map on the server: `MAP=route_timer npm run dev`. To tune
movement without a server: http://localhost:5173/?offline=1&map=route_timer, then press **T**.

### Test range

`npm run range` starts the server as a weapon and vehicle test range on Frostline: seven target
dummies (Light, Medium and Heavy, some strafing) stand 25 to 200 m in front of the Sunflare base,
and a damage meter shows the last hit, damage over five seconds and the total (**F8** resets it).
The base's stations and Launch Pad work as usual, so any loadout and vehicle can be tried; turrets
ignore the dummies and the match doesn't end. Any server can be a range with `RANGE=1`.

### Online services (Sprint 8)

Run the services next to the game server, and point both the server and the client at them:

```bash
npm run dev:services                                    # http://localhost:8080
SERVICES_URL=http://localhost:8080 SERVICES_KEY=dev-fleet-key REQUIRE_TICKET=1 npm run dev
```

Then open http://localhost:5173/?services=http://localhost:8080. The main menu shows **Play
online**: sign in as a guest, see the server in the browser, quick play, make a party (share the
code with a second tab), and press **Enter** or **Y** in game to chat. With **Settings → Team
voice** on, teammates in two tabs talk with push to talk (**X**). Production builds take the
address at build time instead: `VITE_SERVICES_URL=https://... npm run build`.

The services keep their data in `spectrum.db` (SQLite) next to where they run; delete it to start
over. Provider sign-in needs `OIDC_PROVIDERS` (TDD 12). Community servers: docs/COMMUNITY_SERVER.md.


## Client URL options

| Parameter | Example | Effect |
| --- | --- | --- |
| `server` | `?server=ws://10.0.0.5:7777` | Connect to another server |
| `name` | `?name=Ace` | Player name |
| `offline` | `?offline=1` | Play without a server (enables the tuning console, T) |
| `map` | `?map=route_timer` | Map to load (`ctf_frostline`, `test_terrain`, `route_timer`); online, the server's map wins |
| `armor` | `?armor=Light` | Armor class: `Light`, `Medium`, `Heavy` |
| `view` | `?view=third` | Start in third person |
| `autopilot` | `?autopilot=Ridge` | Route maps: the autopilot skis a line (demos, screenshots, boot test) |
| `lag`, `jitter`, `loss` | `?lag=150&jitter=10&loss=0.02` | Emulate a bad connection (round-trip ms, ms, fraction) |
| `cam` | `?cam=300,130,-20,-90,-18` | Start in the free camera at x,y,z with yaw/pitch in degrees |
| `look` | `?look=0,-4` | Starting view direction for the player, yaw/pitch in degrees |
| `flag.<name>` | `?flag.debug.Terrain.SlopeBands=1` | Turn a feature flag on |
| `nooverlay` | `?nooverlay=1` | Skip the main menu and go straight into the game (screenshots, tests) |
| `quality` | `?quality=low` | Quality tier for this visit: `low`, `medium`, `high`, `epic` (TDD 5a); overrides Settings |
| `perf` | `?perf=1` | Record every frame's timings and renderer counters into `window.__spectrum.perf` |
| `flythrough` | `?flythrough=60` | Fly the map's benchmark path for that many seconds while recording (the `client-perf` job) |
| `autofire` | `?autofire=0` | Hold the trigger with slot 0 or 1 (boot test, demos; headless browsers have no mouse) |
| `services` | `?services=http://localhost:8080` | Online services: sign-in, server browser, quick play, parties (overrides `VITE_SERVICES_URL`) |

Standard local test for anything replicated: two tabs with `?lag=150&loss=0.02`, F6 open.

## Production builds

```bash
npm run build                 # client -> packages/client/dist, server -> packages/server/dist/server.mjs
npm start -w @spectrum/server # run the built server (PORT, MAP, SPECTRUM_FLAGS, LOG_LEVEL env vars)
npm run preview -w @spectrum/client
```

## Dedicated server in Docker (Linux)

```bash
docker build -f packages/server/Dockerfile -t spectrum-server .
docker run --rm -p 7777:7777 spectrum-server
curl localhost:7777/healthz   # {"ok":true}
curl localhost:7777/status    # tick rate, players, tick times
```

Server environment variables: `PORT` (default 7777), `MAP` (default `ctf_frostline`; CTF maps
rotate through the end-of-match vote), `BOTS` (fill up to this many players with bots; default 0),
`MATCH_WARMUP` (warm-up seconds, default 20), `MATCH_SECONDS` (match length, default 1200),
`MATCH_END` (end screen and vote, default 25 s; tests shorten both), `STRUCTURES=0` (flags only: no generators, stations or turrets; the network and smoke suites use it so turrets don't push the measured targets), `SPECTRUM_FLAGS`
(`debug.Net.Stats=1,net.Projectile.FastForward=0,...`), `LOG_LEVEL` (`debug|info|warn|error`),
`RECORD_DIR` (input recordings, off when unset), `TELEMETRY_DIR` (one JSON line per finished match in
`matches.jsonl`, off when unset; `npm run report:telemetry -- <file>` reads it). Weapons can be
turned off with flags, for example `SPECTRUM_FLAGS=combat.Weapon.Seeker.Enabled=0`.

## Tests (the CI merge gate, locally)

```bash
npm run gate                  # everything below, in order
npm run format:check
npm run balance:check         # data tables match the balance spreadsheets
npm run assets:check          # every asset and sound within budget, on palette; art/report.md current
npm run typecheck
npm test                      # unit + server integration
npm run build
npm run test:functional       # test terrain on the built server, 2 clients
npm run test:smoke            # 4 bots, 150 ms, 2% loss (SMOKE_SECONDS=300 in CI; default 30)
npm run test:boot             # client in headless Chromium (needs Playwright; CI installs it)
```

Multi-browser tests (nightly in CI, not in the merge gate; `npm run gate:full` runs the gate plus
these). They run whole matches in several browsers with software rendering, which a two-core CI
runner can't do reliably:

```bash
npm run test:online           # services + ticketed server + 2 browsers: sign-in, party, quick play, chat, voice
npm run test:host             # a match hosted in a tab, a friend over WebRTC, the hosted test range
```

Online services load test (CI job `services-load` on every PR, about 35 s):

```bash
npm run test:load                                  # 1,000 players over 30 s, 4 regions, simulated fleet
LOAD_PLAYERS=5000 ARRIVAL_SECONDS=60 npm run test:load
```

It checks that every player is placed and connects with a valid ticket, sign-in to match stays
under 60 s, servers are allocated only when the running ones are full, parties stay together and
the fleet scales back to zero.

Client performance budgets (CI job `client-perf`; not in `gate`, it takes about two minutes):

```bash
npm run build
npm run test:perf                                  # High tier, 60 s flythrough of Frostline, 32 players
PERF_TIER=epic PERF_SECONDS=90 npm run test:perf
PERF_LOGIC_MS=4 PERF_TIER=high npm run test:perf   # the recommended-spec limit, on real hardware
```

The report lands in `artifacts/perf-<tier>.json` (and the CI job summary).

Network suite (CI runs each scenario as its own job on every PR, and the full matrix plus a 16-bot,
30-minute soak nightly):

```bash
npm run build -w @spectrum/server
npm run test:net                                  # all scenarios, 8 fighting bots, 40 s each
NET_SCENARIOS=lat150-loss2 NET_SECONDS=90 npm run test:net
NET_SOAK=1 npm run test:net                       # 16 bots, 30 min, 150 ms + 2% loss
```

Reports land in `artifacts/net-suite.json` and `.md` (also the CI job summary).

`NET_SCENARIOS=tcp150-loss2 npm run test:net` runs the bots through a TCP stall proxy instead of the
message emulator: what loss does to a real WebSocket (see TDD 5, transport).

CTF match load test (CI on every PR; nightly the whole 20-minute match):

```bash
npm run test:match                                # 32 players (6 networked), 90 s on Frostline
MATCH_SOAK=1 npm run test:match                   # a whole 20-minute match plus the end screen
MATCH_PLAYERS=64 MATCH_LAG=150 npm run test:match # 64 players, networked clients at 150 ms (Sprint 7)
```

The match report includes vehicle launches, wrecks, roadkills and peak riders. The vehicle QA plan
(enter, seat switch, ejection, driver exit, roadkill at 150 ms with 1% loss) is part of `npm test`
(`packages/server/test/vehicleQa.test.ts`).

## Balance spreadsheets

Weapon, armor, pack, turret and structure numbers live in `balance/*.csv` (open them in any
spreadsheet app). After editing:

```bash
npm run balance:export        # writes packages/core/src/data/DT_*.json and balance/report.md
```

`balance/report.md` shows hits and time to kill per weapon and class, splash, and how long
structures take to destroy and repair. CI fails if the JSON tables differ from the spreadsheets.

## Art and the asset gallery

```bash
npm run dev -w @spectrum/client      # then open http://localhost:5173/gallery.html?filter=char_
npm run assets:report                # rewrite art/report.md after changing a recipe
```

How assets are made, and what the validator checks: [ART_PIPELINE.md](ART_PIPELINE.md).

## Playtests

Running the Gate 3 external playtest: [playtest/PLAYTEST_KIT.md](playtest/PLAYTEST_KIT.md).

## Bug replays

Start the server with `RECORD_DIR=artifacts/recordings` and it writes one recording per player life
(inputs plus every server-side hit). Replay one exactly, in a debugger if you like:

```bash
npm run replay -- artifacts/recordings/player3-life2-1765000000000.json
```

Reports and screenshots land in `artifacts/`.

## Troubleshooting

- **"Map mismatch" in the client**: client and server are from different builds. Rebuild both.
- **Port 7777 in use**: `PORT=7788 npm run dev:server` and open the client with
  `?server=ws://localhost:7788`.
