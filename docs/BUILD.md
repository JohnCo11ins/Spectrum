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
restarts on code changes) and the client dev server (hot reload). Open a second tab to see two
connected players.

Click to play: **WASD** move, **Space** ski (hold), **right mouse / Left Shift** jet, **C** jump,
**left mouse** fire, **1/2 or wheel** Ringer (discs) / Buzzline (chaingun), **R** respawn,
**V** third person, **F3** movement debug, **F4** free camera, **F6** network overlay.

To try the three lines of the route-timer map on the server: `MAP=route_timer npm run dev`. To tune
movement without a server: http://localhost:5173/?offline=1&map=route_timer, then press **T**.


## Client URL options

| Parameter | Example | Effect |
| --- | --- | --- |
| `server` | `?server=ws://10.0.0.5:7777` | Connect to another server |
| `name` | `?name=Ace` | Player name |
| `offline` | `?offline=1` | Play without a server (enables the tuning console, T) |
| `map` | `?map=route_timer` | Map to load (`test_terrain`, `route_timer`); online, the server's map wins |
| `armor` | `?armor=Light` | Armor class: `Light`, `Medium`, `Heavy` |
| `view` | `?view=third` | Start in third person |
| `autopilot` | `?autopilot=Ridge` | Route maps: the autopilot skis a line (demos, screenshots, boot test) |
| `lag`, `jitter`, `loss` | `?lag=150&jitter=10&loss=0.02` | Emulate a bad connection (round-trip ms, ms, fraction) |
| `cam` | `?cam=300,130,-20,-90,-18` | Start in the free camera at x,y,z with yaw/pitch in degrees |
| `look` | `?look=0,-4` | Starting view direction for the player, yaw/pitch in degrees |
| `flag.<name>` | `?flag.debug.Terrain.SlopeBands=1` | Turn a feature flag on |
| `nooverlay` | `?nooverlay=1` | Hide the start overlay (screenshots) |
| `quality` | `?quality=low` | No shadows or antialiasing, pixel ratio 1 (slow machines, CI) |
| `autofire` | `?autofire=0` | Hold the trigger with slot 0 or 1 (boot test, demos; headless browsers have no mouse) |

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

Server environment variables: `PORT` (default 7777), `MAP` (default `test_terrain`),
`SPECTRUM_FLAGS` (`debug.Net.Stats=1,net.Projectile.FastForward=0,...`), `LOG_LEVEL`
(`debug|info|warn|error`), `RECORD_DIR` (input recordings, off when unset).

## Tests (the CI merge gate, locally)

```bash
npm run gate                  # everything below, in order
npm run format:check
npm run typecheck
npm test                      # unit + server integration
npm run build
npm run test:functional       # test terrain on the built server, 2 clients
npm run test:smoke            # 4 bots, 150 ms, 2% loss (SMOKE_SECONDS=300 in CI; default 30)
npm run test:boot             # client in headless Chromium (needs Playwright; CI installs it)
```

Network suite (CI runs each scenario as its own job on every PR, and the full matrix plus a 16-bot,
30-minute soak nightly):

```bash
npm run build -w @spectrum/server
npm run test:net                                  # all scenarios, 8 fighting bots, 40 s each
NET_SCENARIOS=lat150-loss2 NET_SECONDS=90 npm run test:net
NET_SOAK=1 npm run test:net                       # 16 bots, 30 min, 150 ms + 2% loss
```

Reports land in `artifacts/net-suite.json` and `.md` (also the CI job summary).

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
