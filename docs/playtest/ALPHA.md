# Closed alpha kit (Sprint 9)

The closed alpha measures Gate 4: do new players finish the tutorial, do they come back, and does
the game crash. Everything is collected by our own services; nothing goes to a third party.

## Running it

1. Deploy the services and fleets (OWNER_ACTIONS, Sprint 8). Add a **new-player fleet** with
   `POOL=new` (bots fill it: `BOTS=16` by default) and, if controller players are expected, a
   fleet with `POOL=controller`.
2. Point the client at the services (`VITE_SERVICES_URL`). The client then sends onboarding events,
   crash reports and feedback there.
3. Invite 200 to 1,000 players. Tell them about the **Feedback** button on the main menu and the
   pause menu.

## Daily review (15 minutes)

All three need the admin key: `curl -H "Authorization: Bearer $ADMIN_KEY" https://api.<domain>/...`

| Check | Endpoint | What to look for |
| --- | --- | --- |
| Crashes | `GET /admin/crashes?days=7` | Any signature with `occurrence` above **0.01** is a release blocker (Gate 4). File it with the message, build and stack; fix it with a test |
| Tutorial | `GET /admin/onboarding` | `tutorial.rate` (target **0.70**); `tutorial.reached` shows the step where players stop: tune that step's text or rule (`TUTORIAL_RULES` in core) |
| Return | `GET /admin/onboarding` | `retention.d7Rate` once `cohortClients` is large enough (a week after the first invites). Record it as the baseline; there is no target |
| Feedback | `GET /admin/feedback` | Read everything. Tag each item (bug, feel, balance, UI, other) in the tracker |
| Reports | `GET /admin/reports` | Moderators work the queue (Sprint 8) |

Server crashes are separate: each writes a JSON report to `crashes/` and the container restarts
(TDD 11); check the fleet's restart count and the reports daily.

## Privacy

- The client id is a random UUID in the browser's storage, not the account, name or IP address.
- Feedback stores the account id only when the player is signed in, plus build, map, quality tier
  and browser user agent.
- Crash reports hold the error message and stack (our code only), the build and the client id.
- The privacy policy (Sprint 10, owner action) must describe these three before the open launch.

## Gate 4 record

Fill in at the end of the alpha:

| Criterion | Target | Result |
| --- | --- | --- |
| Tutorial completion | 70% of alpha players | |
| Day-7 return | Recorded as a baseline | |
| Crash bugs | None above 1% occurrence | |
| 64-player servers | 4+ hours, no crashes, no memory growth | Local soak: see docs/sprints/S09.md; weekly CI soak |
