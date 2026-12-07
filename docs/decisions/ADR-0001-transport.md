# ADR-0001: Transport for the vertical slice (WebSocket or WebTransport)

- **Status:** decided for Sprint 5 (WebSocket stays). Revisit on the triggers below.
- **Sprint:** 5 · **Owner of the follow-up:** the network programmer, with the owner's real-link run
- **Context tickets:** S03 open risk, S04 retro item 1

## Context

The game runs on WebSocket (TCP). A lost packet on TCP doesn't drop a message; it holds back
everything behind it until the retransmit arrives (head-of-line blocking). WebTransport would carry
snapshots and inputs as unreliable datagrams instead, which is what the protocol was designed for.
The network suite has two loss models:

- **Message emulator** (`lat150-loss2`): drops whole messages, like datagrams would.
- **TCP stall model** (`tcp150-loss*`, `StallProxy`): keeps bytes in order and stalls the stream
  for a retransmit on each lost segment (round trip plus 200 ms, the pessimistic case).

`tc netem` on a real link needs the `sch_netem` kernel module, which the build container doesn't have.

## Measurements (8 fighting bots, 90 s, 150 ms round trip)

| Build | Transport model | Loss | Mispredictions/min (worst bot) | Disc agreement | kbit/s per player |
| --- | --- | --- | --- | --- | --- |
| S04 | Datagrams (emulator) | 2% | 1.58 (2.67) | 100% (10/10) | 90 |
| S04 | WebSocket (stall model) | 1% | 2.33 (2.67) | 89.5% (17/19) | 89 |
| S04 | WebSocket (stall model) | 2% | 2.42 (3.33) | 88.9% (16/18) | 87 |
| S05 | Datagrams (emulator) | 2% | 1.92 (2.67) | 92.9% (13/14) | 90 |
| S05 | WebSocket (stall model) | 1% | 2.17 (2.67) | 84.6% (11/13) | 92 |
| S05 | WebSocket (stall model) | 2% | 2.33 (2.67) | 93.8% (15/16) | 91 |

S05 predicts the shooter's own splash exactly (self-splash in the player sim), which removes the
most visible knockback corrections; the worst bot on WebSocket at 2% loss is now under the
threshold of 3 mispredictions a minute. Disc agreement samples are small (13-19 hits per run): none
of these runs is significantly below 90% (the suite's binomial test, alpha 0.01).

## Options

1. **Stay on WebSocket** for the vertical slice and the Gate 3 playtest.
2. **Add WebTransport now**, with WebSocket as the fallback.
3. **WebRTC data channels** (unreliable mode) as the datagram transport.

## Decision

Option 1 for Sprint 5.

- The data says WebSocket is fine at 1% loss and at the threshold at 2%, which is what home Wi-Fi
  and most broadband deliver. The playtest is the next real check of how it feels.
- WebTransport needs HTTP/3 on the server. Node has no built-in HTTP/3, so it means a native library
  or a separate HTTP/3 proxy in front of the game server, plus certificates, plus a new build in the
  Docker image. A WebSocket fallback is needed anyway for browsers and networks without it. That's
  a sprint of risk in the sprint whose job is to lock the vertical slice.
- WebRTC brings signalling and ICE for a client-server game that doesn't need them.
- The protocol is already datagram-ready, so switching later is contained:
  - Inputs are sent with redundancy (the last few frames in every packet).
  - Snapshots are delta-coded against the snapshot the client acknowledged, so a dropped one costs
    nothing but freshness.
  - Since protocol v5, match state and scores ride in the snapshot too.
  - The reliable JSON messages (welcome, roster, events, results) would go on a reliable stream.

## Triggers to revisit (any one)

- The owner's real-link run (OWNER_ACTIONS.md: `tc netem` 2% loss on the cloud VM) shows the worst
  player above 3 mispredictions a minute, or disc agreement significantly below 90%.
- Gate 3 playtesters on Wi-Fi report rubber-banding or hits that didn't count (survey question 6).
- 64-player maps push snapshots above one datagram (about 1,200 bytes) often enough that loss
  would hurt WebSocket more than fragmentation hurts datagrams.

## If triggered (Sprint 6 plan)

1. A `Transport` interface in the client `Connection` and the server, with WebSocket as the first
   implementation (no behaviour change, its own PR).
2. WebTransport server behind a feature flag: snapshots and inputs as datagrams, JSON on one
   reliable bidirectional stream; snapshots above the datagram size go on the stream.
3. The client tries WebTransport first and falls back to WebSocket after one failed attempt.
4. The network suite gains a datagram-over-real-UDP scenario; the merge gate runs both transports.
