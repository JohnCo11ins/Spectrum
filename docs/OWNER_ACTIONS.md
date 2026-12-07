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

## Later

| Sprint | Action |
| --- | --- |
| 2 | Recruit 5 experienced FPS players to rate movement (exit criterion: 7/10) |
| 3 | Rent one small cloud VM in another region for playtests; run twice-weekly 8 to 16 player tests (Gate 2) |
| 5 | Buy a domain; open a Discord; recruit 30 to 50 external testers under NDA (Gate 3); trademark search |
| 5 to 9 | Decide on music, voice lines and final character art (contractors or licensed packs) |
| 8 | Cloud account for production servers (Kubernetes); sign-in providers; anti-cheat decision |
| 9 | Closed alpha with 200 to 1,000 players |
| 10 | Store page, EULA, privacy policy, age ratings, payment provider if selling cosmetics; launch marketing |
