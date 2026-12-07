# Owner Actions

Things only the project owner (a person) can do. Each is tied to the sprint and gate that needs it.
The development work does not wait on these unless marked **blocking**.

## Gate 1 (end of Sprint 1)

| Action | Blocking? | Notes |
| --- | --- | --- |
| Review and sign off GDD, TDD, scope list and budget | **Yes, Gate 1** | Approve or request changes on the Sprint 1 pull request |
| Choose a working title (see NAMES.md) | No | "Spectrum" is fine until Gate 3 |
| Make the repository private | No | GitHub → Settings → General → Danger Zone → Change visibility → Private |
| Turn on branch protection for `main` | **Yes, Gate 1** | GitHub → Settings → Branches → Add classic branch protection rule, pattern `main`: tick **Require a pull request before merging** (approvals: 0 while you're the only contributor; raise to 1 plus code-owner review when someone joins), **Require status checks to pass** + **Require branches to be up to date**, add checks `verify`, `network-smoke`, `server-image`, tick **Do not allow bypassing the above settings**. The checks appear in the search box after CI has run once on PR #1. (Claude's GitHub access can't change repository settings.) |
| Form the company, register the working title, IP assignment and work-for-hire contracts for anyone contributing; start a license register | **Yes, Gate 1** (legal) | Needs a lawyer or a formation service; not something Claude can do |
| Optional: create a Sentry project and add its DSN as a repository secret `SENTRY_DSN` | No | Turns on crash reporting for client and server |

## Sprint 2

| Action | Blocking? | Notes |
| --- | --- | --- |
| Movement playtest: 5 experienced FPS players rate movement 1 to 10 (exit criterion: average 7+) | Sprint 2 exit criterion | Run `MAP=route_timer npm run dev` (or host the built client and server), have each player try all three lines with each armor class for 15 minutes, then ask: "How good does moving feel, 1 to 10?" and "What felt wrong?". Use `?lag=150&loss=0.02` for half the session. Record the scores in `docs/sprints/S02.md`. Players can export their run times (Export CSV) and best ghosts from the route panel. |
| Decide the Chute/Ridge risk labels | No | The Ridge ended up fastest (see S02.md, "Design change"); confirm or ask for a map change |

## Gate 2 (end of Sprint 3)

| Action | Blocking? | Notes |
| --- | --- | --- |
| Movement playtest **at 150 ms**: 5 experienced FPS players rate movement 1 to 10 (Gate 2: average 8+) | **Yes, Gate 2** | As the Sprint 2 playtest, but everyone plays online through `?lag=150&jitter=20&loss=0.02` (or a real server in another region), with discs and chaingun. Ask "How good does moving feel, 1 to 10?", "Did you ever get pulled back?", and "Did your disc hits count when they looked like hits?". F6 shows corrections per minute while they play. Record scores in `docs/sprints/S03.md`. |
| Rent one small cloud VM in another region; run 8 to 16 player tests twice a week | Gate 2 (recommended) | Run the Docker image (`docs/BUILD.md`) with `RECORD_DIR=/data/recordings` so any "that should have hit" report can be replayed exactly (`npm run replay`). Also gives a real lossy link: the network suite emulates loss as dropped messages, while real WebSocket over TCP stalls instead (see TDD 5). |
| Add the six `network-suite (…)` checks to branch protection | No | GitHub → Settings → Branches → edit the `main` rule → required checks. They appear after CI runs on the Sprint 3 PR. |
| Gate 2 go / no-go | **Yes** | Read `docs/sprints/S03.md` (criteria and measurements) and the playtest scores |

## Sprint 4

| Action | Blocking? | Notes |
| --- | --- | --- |
| CTF playtest: 8+ people (bots fill the rest) play a full 20-minute match and rate it 1 to 10 (exit criterion: 7+) | Sprint 4 exit criterion | Host the built server with `BOTS=32` (Docker: `docker run -e BOTS=32 -p 7777:7777 spectrum-server`) and send everyone the client link with `?server=ws://<host>:7777`. Ask afterwards: "How fun was the match, 1 to 10?", "Did you always know where to go?" (compass, flags, routes), "Did taking out or repairing the generator matter?", and "Anything confusing in the loadout menu?". Try one match on a controller. Record scores in `docs/sprints/S04.md`. |
| Add the `ctf-match` check to branch protection | No | GitHub → Settings → Branches → edit the `main` rule → required checks; it appears after CI runs on the Sprint 4 PR |
| Real lossy-link test | Recommended before Gate 3 | The TCP stall model (S04.md) says WebSocket alone is borderline at 2% loss. On the cloud VM from Gate 2, `sudo tc qdisc add dev eth0 root netem delay 75ms 10ms loss 2%`, then run `npm run test:net` against it from another machine; send the numbers back so the WebTransport decision is made on real data |

## Gate 3 (end of Sprint 5)

| Action | Blocking? | Notes |
| --- | --- | --- |
| External playtest: 12 to 24 outside testers under NDA rate the game (Gate 3: 8/10 or better) | **Yes, Gate 3** | Follow [playtest/PLAYTEST_KIT.md](playtest/PLAYTEST_KIT.md): host setup, a 75-minute session script, the survey and the scoring. Paste the results template into `docs/sprints/S05.md`. |
| Recommended-spec performance check: 120 fps at 1440p (Gate 3) | **Yes, Gate 3** | On a GTX 1660 / RTX 3050-class machine with 16 GB RAM, latest Chrome, display at 2560×1440, from a checkout: `npm ci && npm run build && npm install --no-save playwright && PERF_LOGIC_MS=4 PERF_TIER=high npm run test:perf`, but with a visible browser and the GPU in use. Simplest is to open the built client with `?flythrough=60&quality=high` against `BOTS=31 npm run dev:server` and read the fps in the top-left readout. Send back `artifacts/perf-high.json` or the readings. The tool checks every budget except GPU time, which needs the real GPU. |
| Add the `client-perf` check to branch protection | No | GitHub → Settings → Branches → edit the `main` rule → required checks; it appears after CI runs on the Sprint 5 PR |
| Real lossy-link test (carried from Sprint 4) | Recommended for Gate 3 | As in Sprint 4. The result decides ADR-0001's trigger: WebTransport moves into Sprint 6 if the worst player shows more than 3 mispredictions a minute at 2% loss |
| Decide on final character art, music and voice | No | Audio v1 and the recipe characters are enough for Gate 3. Contractors or licensed packs go through `art/import/` and the asset validator |
| Gate 3 go / no-go | **Yes** | Read `docs/sprints/S05.md`, the playtest results and the performance check |

## Sprint 6

| Action | Blocking? | Notes |
| --- | --- | --- |
| A week of playtests with telemetry (exit criterion: no weapon above 25% of kills, except the Ringer) | Sprint 6 exit criterion | Run the playtest server with `TELEMETRY_DIR=/data/telemetry` (Docker: mount a volume there). Each match appends a line to `matches.jsonl`. At the end of the week, `npm run report:telemetry -- /path/to/matches.jsonl` prints the kill-share table. Paste it into `docs/sprints/S06.md`. Bots already pass (Seeker at 21.7%) |
| Decide on a mid-air damage bonus | No | Mid-airs are counted per weapon in telemetry. A bonus would be one data-table column; decide after the playtest week |
| Character art (carried from Gate 3) | No | The recipe classes are near-final; imported art goes through `art/import/` and the validator |

## Sprint 7

| Action | Blocking? | Notes |
| --- | --- | --- |
| Vehicle playtest: rate the vehicles out of 10 (exit criterion: 7 or more) | Sprint 7 exit criterion | One session with 8 or more people on Frostline, 20 minutes. Ask each tester to fly the Swift, drive the Skimmer and ride or pilot the Ferry, then score "vehicles are fun" from 1 to 10. Record the average and the comments in `docs/sprints/S07.md`. Keep `TELEMETRY_DIR` on so the vehicle kill share (target under 20%) comes from real matches |
| ~~Decide the 64-player network budget~~ | Done | Decided in Sprint 8: separate 64-player budgets (7 ms CPU, 384 kbit/s), interest management before launch |

## Sprint 8

| Action | Blocking? | Notes |
| --- | --- | --- |
| **Approve merging PR #7 (Sprint 7)** | Blocks merging Sprint 8 | The Sprint 8 branch is stacked on Sprint 7. Once #7 is merged, Sprint 8 is rebased onto `main` |
| Cloud project and billing | Sign-in-to-match in each region (exit criterion) | Google Cloud project with GKE, Artifact Registry and a GCS bucket for Terraform state. Then `terraform -chdir=deploy/terraform init -backend-config=envs/dev.backend.hcl` and `apply -var-file=envs/dev.tfvars`, and `deploy/install-agones.sh <region>` for each region (BUILD.md, TDD 12) |
| Domains and TLS | Same | A domain for the client (CDN), one for the services (`api.`) and a wildcard for game servers behind the regional TLS proxy (`*.us-east.play.`). Players' browsers need `wss://` |
| Sign-in providers | Players keep accounts across devices | Create OAuth apps (Google, Discord, and Epic Account Services if wanted) with the redirect `https://api.<domain>/auth/<provider>/callback`. Put client ids and secrets in `OIDC_PROVIDERS` as a Kubernetes secret, never in the repo |
| Production secrets | Services refuse to start without them | `SESSION_SECRET` (32+ random bytes), `FLEET_KEY`, `ADMIN_KEY`, `TICKET_KEY_PEM` (`openssl genpkey -algorithm ed25519`), `ALLOWED_ORIGINS` (the client's domain). Stored as Kubernetes secrets |
| TURN server for voice | Voice for players behind strict networks | A managed TURN service (Cloudflare Calls, Twilio, or coturn on a small VM). Set `ICE_SERVERS` on the fleets |
| Run the sign-in-to-match check in each region | Sprint 8 exit criterion | After deploying: from a machine near each region, `tools/client-online-test.mjs` against the real services, or by hand: time from **Play as guest** to the first frame in a match. The local run takes 37 s with a party (headless, software rendering; most of it is loading the match twice and the party poll) |
| Anti-cheat decision | No | No client anti-cheat exists for browsers (TDD 12, fair play). Decide whether aim-assistance detection (statistics from playtest telemetry) is worth building before the alpha |
| Moderators | Before the closed alpha | Someone to work the report queue (`GET /admin/reports` with the admin key) |

## Later

| Sprint | Action |
| --- | --- |
| 5 | Buy a domain; open a Discord; recruit 30 to 50 external testers under NDA (the Gate 3 playtest needs 12 to 24 of them); trademark search |
| 6 to 9 | Music, voice lines and final character art (the decision is in Gate 3 above) |
| 9 | Closed alpha with 200 to 1,000 players |
| 10 | Store page, EULA, privacy policy, age ratings, payment provider if selling cosmetics; launch marketing |
