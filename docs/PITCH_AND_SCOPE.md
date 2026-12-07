# Spectrum: Pitch, Pillars and Scope

Status: **draft for Gate 1 sign-off** · Owner: JohnCo11ins · Sprint 1

## Pitch

**Spectrum is a fast, team-based jetpack shooter you play in the browser.** Players ski down
candy-bright slopes at highway speed, jet back into the sky on a pool of energy, and fight over
flags with projectile weapons that reward reading an opponent's arc. It looks like a Saturday-morning
cartoon and plays like a sport: easy to start, with a very high skill ceiling, and one click to join
a match from any link.

## Pillars

Every feature must serve at least one pillar; anything that fights a pillar is cut.

1. **Momentum is everything.** Skiing and jetting are the core verbs. Speed is earned through terrain,
   not handed out by a stat. Nothing should ever stop a player dead without a clear reason.
2. **Skill shots feel fair.** Projectiles are readable and predictable; hits are decided by the
   server but feel instant to the shooter at 150 ms latency.
3. **Teams win, not heroes.** CTF with bases, generators, turrets and roles (offence, defence,
   repair, transport) gives every player a job beyond kills.
4. **Joyful and readable.** Vivid, smooth cartoon art: team colours, silhouettes and effects stay
   readable at 250 km/h and 500 m.
5. **Zero friction to play.** A browser link drops you into a match in under a minute: no install,
   no launcher, mouse/keyboard and controller.

## Audience

- Players of classic jetpack/ski arena shooters who want a modern, living version.
- Movement-shooter and party-shooter players drawn by the look and the browser access.
- Content creators: mid-air kills, long routes and flag runs make great clips.

## Scope list

### Launch (Early Access)

| Area | Content |
| --- | --- |
| Movement | Walk, ski, airborne, jet; energy; three armor classes; air control |
| Modes | Capture the Flag (16/32/64 players), Arena (4v4 to 8v8), Tutorial, Time Trials |
| Maps | 4 to 5 CTF maps with player-count variants; 2 to 3 Arena maps |
| Combat | About 12 weapons, 4 grenade/mine types, 6 packs, 6 deployables |
| Bases | Generators, power network, turrets, sensors, inventory stations, vehicle pads |
| Vehicles | Hover bike, light fighter, transport |
| Bots | Bots for all ground roles; bot fill for quiet hours |
| Online | Sign-in, quick play matchmaking, server browser, parties, voice, profiles and stats |
| Fair play | Server authority, server-side sanity checks, reports with replays |
| Community | Community server package with docs |
| Accessibility | Full rebinding, controller support, FOV slider to 120, colour-blind modes, subtitles, motion reduction |

### Post-launch (planned, not committed)

Seasonal maps and modes, ranked play, clans with tags, map editor, cosmetic store, spectator/caster
tools, bots that fly vehicles, more vehicles, native desktop wrapper, localisation beyond the first
languages.

### Never

Pay-to-win items or stat boosts, loot boxes, single-player campaign, battle-royale mode, NFTs or
crypto, realistic military setting.

## Budget (one-developer plus AI build, browser)

The original plan assumes 18 to 25 people. This project runs with a much smaller team, so the order of
sprints is kept and dates stretch. The costs below are estimates for planning; the owner confirms them.

| Item | When | Estimate |
| --- | --- | --- |
| GitHub (private repo, Actions minutes) | Now | Free tier to about $4 a month |
| Domain name | Sprint 5 | About $15 a year |
| Static client hosting/CDN | Sprint 5 | Free tier |
| Playtest game servers (1 to 2 small cloud VMs) | Sprint 3 onward | $10 to $40 a month |
| Crash reporting (Sentry free tier) | Sprint 1 onward | Free |
| Production servers (autoscaled, 4 regions) | Sprint 8 onward | Measured in Sprint 8 as cost per concurrent player |
| Trademark search and registration | Before Gate 3 | $250 to $2,000 depending on countries |
| Composed music, voice lines, final character art | Sprint 5 to 9 | Owner decision (contractors or licensed packs) |

## Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Browser networking: WebSocket is TCP, so packet loss stalls later packets | Gate 2 feel at 2% loss | Redundant inputs, delta snapshots, WebTransport datagrams where supported (Sprint 3) |
| WebGL performance with 32 to 64 players and effects | Gate 3 budgets | Budgets enforced in CI from Sprint 5; instancing; LODs; scalability presets |
| Final art quality without a dedicated art team | Gate 3 look | Strong style guide; procedural and shader-driven art; licensed/commissioned assets where needed |
| Playtest numbers (Gates 2 to 5 need real players) | Can't pass gates without people | Discord from Sprint 5; bots fill gaps; owner recruits testers |
| Name conflicts ("Spectrum" is a common word) | Rebrand cost | Trademark search before Gate 3 (see NAMES.md) |
