# Browser-hosted matches

Play with friends from a link, with no game server to run. One player's browser hosts the
match; friends open the invite link and join. This is how the game is played from the static
Cloudflare Pages site.

## For players

1. Open the game and press **Host a match**. The page reloads as the host. The main menu shows
   an invite link like `https://…/?join=K7MX2Q`.
2. Press **Copy invite link** and send it to your friends. The pause menu (Esc) has the same
   button mid-match.
3. Friends click the link: the game loads, connects to your match, and they press **Play**.

Bots fill the empty slots (`?bots=8` by default; add `&bots=4` to the host's address to change
it). Keep the host's tab open: closing it ends the match. A reload keeps the same invite code, so
friends reconnect on their own.

## How it works

- **The host's tab runs the real game server** (`@spectrum/server`) in a Web Worker
  (`packages/client/src/host/worker.ts`). It is the same authoritative 60 Hz simulation as a
  dedicated server: client prediction, lag compensation and bots are unchanged.
  `GameServer.startEmbedded()` starts it without listening. `GameServer.connect(socket)` admits
  a player over any transport (`PlayerSocket`).
- **Friends connect over WebRTC data channels** (reliable and ordered, so they behave like the
  WebSocket a dedicated server uses). Game traffic goes directly between browsers.
- **The invite relay** (`packages/signal`) only introduces browsers to each other. It is a
  Cloudflare Worker with one Durable Object per invite code. A guest's offer and the host's
  answer and ICE candidates pass through it, a few kB per join. The host keeps a hibernating
  socket open so new friends can join mid-match, which costs nothing while idle. The Node copy
  (`npm run dev:signal`, port 8788) runs locally and in tests.
- **NAT traversal** uses public STUN servers (Cloudflare and Google). Most home networks connect
  directly. Some strict networks (symmetric NAT, some corporate or mobile networks) need a TURN
  relay, which is not set up yet: those friends see "Couldn't reach the host".
- **The host's own client** talks to the worker in memory, with no network in between, so the
  host plays at 0 ping. Friends get the round trip to the host's home connection.

Limits: the host's upload carries every friend's snapshots, a few tens of kbit/s per friend.
A home connection handles 8 to 15 players comfortably. Host matches use the 16-player map
variants. Dedicated servers (`docs/COMMUNITY_SERVER.md`) remain the way to run 32 and 64-player
matches.

## Configuration

| Setting | Where | Default |
| --- | --- | --- |
| Relay address | `?signal=wss://…` or `VITE_SIGNAL_URL` at build time | `wss://spectrum-signal.johnco11ins.workers.dev`; `ws://<page host>:8788` on localhost and LAN addresses |
| Bots in a hosted match | `?bots=N` on the host's address | 8 |
| Test range in the browser | `?host=1&range=1`: target dummies to shoot, no match end | off |

## Deploying the relay

`.github/workflows/signal.yml` deploys `packages/signal` with wrangler on every push to `main`
that changes it (or on demand from the Actions tab). It needs:

1. A **workers.dev subdomain** on the Cloudflare account. Open *Workers & Pages* in the Cloudflare
   dashboard once and one is created.
2. The **`CLOUDFLARE_API_TOKEN`** repository secret, with **Account → Workers Scripts → Edit**
   added to the token used for Pages.

The relay is live at `https://spectrum-signal.johnco11ins.workers.dev` (opening it shows
"Spectrum signalling relay"). The client uses it by default on any non-local address
(`PUBLIC_SIGNAL_URL` in `packages/client/src/host/protocol.ts`).

## Tests

- `packages/signal/test/relay.test.ts`: the relay's rules (introductions, relaying, refusals).
- `packages/server/test/embedded.test.ts`: the server with no listener, over in-memory sockets.
- `npm run test:host` (nightly, and in `npm run gate:full`): two headless Chromium browsers. One presses Host a match,
  the other opens the invite link and connects over WebRTC; chat goes both ways. A third page
  hosts a test range and fires at a dummy: hits, damage numbers and a kill must come back from
  the server in its tab.

![Hosted test range: damage numbers rise over the dummy](media/s10/hosted-range-damage.webp)
