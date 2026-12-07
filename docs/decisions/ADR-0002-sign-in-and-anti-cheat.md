# ADR-0002: Sign-in and anti-cheat for a browser game

- **Status:** decided for Sprint 8. Revisit if a desktop build (Steam) is planned.
- **Sprint:** 8 · **Owner of the follow-up:** the owner (providers, anti-cheat budget)
- **Context:** the guide's Sprint 8 asks for Steamworks and Epic Online Services sign-in, Easy
  Anti-Cheat or BattlEye, and EOS Voice or Vivox.

## Context

Those SDKs are native libraries for desktop and console games. Spectrum runs in a browser tab:

- **Steamworks** needs the Steam client and a native process. There is no browser API.
- **EOS** has no browser SDK. Epic Account Services offers OpenID Connect sign-in on the web, but
  not the rest (friends overlay, presence through the launcher).
- **EAC and BattlEye** are kernel or user-mode drivers that inspect the game process. A browser
  can't load them, and a web page can't inspect the browser.
- **Vivox and EOS Voice** have no web SDKs for this use; WebRTC is built into every browser.

## Decision

1. **Sign-in: OpenID Connect** (code flow with PKCE) against any provider configured in
   `OIDC_PROVIDERS`: Google, Discord, Microsoft, Epic Account Services. Steam accounts can come
   through an OpenID bridge if players ask for it. Our own platform-neutral account id; guests can
   play at once and link a provider later. Join tickets are signed by our services (Ed25519).
2. **Anti-cheat: authority instead of inspection.** The server runs the only simulation that
   counts (movement, fire rate, energy, ammo, hits, line of sight for turrets), so the cheats
   kernel anti-cheat exists to stop have nothing to change. On top: blocks for input rate, forged
   loadouts and edited data tables; detection flags with replays; reports with replays; vote kick;
   bans that reach running servers. Aim assistance remains possible, as in any game; detecting it
   needs aim statistics from real players (owner action, Sprint 8).
3. **Voice: WebRTC** between teammates, signalled through the game server, push to talk,
   per-player mute. TURN for strict networks (owner action). An SFU when proximity voice or bigger
   channels are wanted.

## Consequences

- No platform fees or SDK agreements; any browser works.
- Friends lists and invites are ours to build (parties by code in Sprint 8; friends with the
  account work, later).
- The exit criterion "anti-cheat active on all official servers; a test cheat client is detected
  or blocked" is met by the server checks and `packages/server/test/cheats.test.ts`, not by EAC.
- A Steam desktop release would revisit 1 and 2: Steam sign-in and EAC through Steamworks.
