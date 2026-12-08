# How Every Sprint Runs

This is the standing contract for everyone (people and AI) who works on Spectrum.

**The rule that matters most: main is always buildable and playable.** Anything that would break it
stays on a branch or behind a feature flag.

## Cadence

Each sprint is a 10 to 14 week milestone, run as 2-week iterations.

| When | What happens |
| --- | --- |
| Day 1 | Sprint kickoff: goal, scope, owners, risks, exit criteria read aloud |
| Every 2 weeks | Iteration planning, then a demo of what landed on main |
| Daily | Standup: done, next, blocked |
| Weekly | Internal playtest on the latest main build |
| Last 5 working days | Stabilisation: no new features; bug fixing, performance, docs |
| Last day | Sprint demo, exit-criteria review, retro, release tag |

## Branches

Trunk-based development with short-lived branches.

- `main`: the only long-lived branch. Protected: no direct pushes, merges only through approved pull
  requests with green CI.
- `feature/S<sprint>-<short-name>` (for example `feature/S03-predicted-projectiles`): one task, ideally
  under 3 days of work, never over 2 weeks.
- `fix/<ticket>-<short-name>`: bug fixes.
- `release/sprint-NN`: cut from main at the start of stabilisation; only fixes go in, merged back to main.
- Binary assets (`.glb`, `.png`, `.wav`, ...) are lockable in Git LFS. **Lock before you edit a binary
  asset** (`git lfs lock path`) and unlock when merged.
- Unfinished features merge early behind a feature flag (default off): see `packages/core/src/flags.ts`.

## From task to main

1. Pick a ticket; check it has acceptance criteria. If not, ask the owner first.
2. `git checkout main && git pull`
3. `git checkout -b feature/S03-predicted-projectiles`
4. Lock any binary assets you will touch: `git lfs lock assets/weapons/disc.glb`
5. Write the code and content. Follow [CODING_STANDARD.md](CODING_STANDARD.md).
6. Write or update tests: unit tests for logic; a functional test for gameplay; a network test for
   anything replicated.
7. Test locally: `npm run dev`, two browser tabs plus the dedicated server, with network emulation on
   (150 ms, 2% loss; see BUILD.md).
8. Rebase on main daily: `git fetch && git rebase origin/main`. Fix conflicts on your branch.
9. Push and open a pull request using the template.
10. CI runs the merge gate. Fix every failure; never ask to merge red.
11. Get review: at least 1 approval, plus the code owner for netcode, movement, online services or build
    files.
12. **Squash merge** with the message `S03: Predicted disc projectiles (#412)`. Delete the branch and
    release LFS locks.
13. Check the next nightly build and post what changed and how to try it.

## The CI merge gate

Required on every pull request (`.github/workflows/ci.yml`):

- [x] Formatting (Prettier) and typecheck (TypeScript strict)
- [x] Unit and integration tests
- [x] Client and server build
- [x] Server container builds and passes its health check
- [x] Functional test: test terrain on the built server with 2 clients
- [x] Client boot test in headless Chromium
- [x] Multi-browser online and hosted-match tests: nightly (`nightly.yml`) and `npm run gate:full`,
  not on every pull request. They run whole matches in several software-rendered browsers, which
  a two-core CI runner can't do reliably
- [x] Network smoke test: headless server plus 4 bots for 5 minutes at 150 ms, 2% loss; no crashes or desyncs
- [ ] Asset validation (naming, sizes, budgets, broken references): from Sprint 5
- [ ] Performance check on the benchmark map: from Sprint 5

## Definition of done (any ticket)

- Acceptance criteria met and shown in a build from main
- Works on a dedicated server with simulated latency, not just offline
- Tests written; no new warnings; no performance budget broken
- Tunable values in data tables, not hard-coded
- Docs or design notes updated where behaviour changed

## Closing a sprint

1. Five working days before the end, cut `release/sprint-NN` from main. Only fixes go in.
2. Run the full regression checklist and the sprint's exit criteria on the release build.
3. Every fix lands on the release branch and is merged back to main the same day.
4. On the last day: `git tag -a sprint-NN -m "Sprint NN demo build" && git push --tags`. The release
   workflow archives the build and its source maps.
5. Run the demo from the tagged build; record each exit criterion as pass or fail in
   `docs/sprints/SNN.md`.
6. Retro: turn the top three problems into tickets for the next sprint.
7. Unfinished work goes back to the backlog, and its feature flag stays off.
