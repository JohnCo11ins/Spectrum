# Host a Spectrum Server

This guide is for players who want to run their own Spectrum server: for a clan, a league, a LAN
party or a server with house rules. It needs no help from the Spectrum team.

You need:

- A computer or cloud server that stays on, with **one CPU core** for a 32-player match (two for
  64) and 512 MB of memory. Linux, Windows and macOS all work.
- **Docker**, or **Node.js 22** or newer.
- An open port that players can reach: 7777 TCP by default.
- To be listed in the in-game server browser: a Spectrum account. A guest can't host.

## 1. Get the server

Download `spectrum-community-server-<version>.tar.gz` from the release page and unpack it.
Use the version your players run: the game refuses to join a server with another protocol.

The folder holds:

| File | What it is |
| --- | --- |
| `server.mjs` | The dedicated server (one file, no installation) |
| `server.env.example` | Every setting, with notes. Copy it to `server.env` |
| `docker-compose.yml` | Runs the official image with your `server.env` |
| `admin.sh` | Admin commands: players, say, kick, ban, change map |
| `COMMUNITY_SERVER.md` | This guide |

## 2. Get a server key (to be listed)

1. In the game, open **Play online** and sign in with an account.
2. Under **Host a server**, press **Get a server key**.
3. Copy the two lines it shows (`SERVICES_URL` and `SERVICES_KEY`) into `server.env`. The key is
   shown once. Keep it secret: anyone with it can list servers under your name. You can have three
   keys. A ban on your account switches your keys off.

Without a key the server still runs. Players then join by address (see step 5) and it is not in
the browser.

## 3. Fill in `server.env`

```sh
cp server.env.example server.env
```

The settings you will want to change:

| Setting | Example | Notes |
| --- | --- | --- |
| `SERVER_NAME` | `Frost Giants CTF` | Shown in the browser. Up to 48 characters |
| `REGION` | `eu-west` | `us-east`, `us-west`, `eu-west` or `eu-central` |
| `PUBLIC_ADDRESS` | `ws://203.0.113.10:7777` | The address players connect to: your public IP or a domain, and the port |
| `MAP`, `MAP_POOL` | `ctf_frostline` | The first map, and the maps in the end-of-match vote |
| `MAX_PLAYERS` | `24` | People plus bots, up to 64 |
| `BOTS` | `8` | Bots fill empty slots and leave as people join |
| `MATCH_SECONDS` | `1200` | Match length |
| `REQUIRE_TICKET` | `1` | `1`: players come through the server browser (bans and names are checked). `0`: anyone with the address may join |
| `ADMIN_TOKEN` | a long random string | Turns on the admin commands. Make one with `openssl rand -hex 24` |
| `SPECTRUM_FLAGS` | `combat.Weapon.Ringer.Enabled=false` | House rules: switch weapons, vehicles or packs off |

## 4. Start it

With Docker:

```sh
docker compose up -d
docker compose logs -f
```

Or with Node.js:

```sh
set -a; . ./server.env; set +a
node --enable-source-maps --single-threaded-gc server.mjs
```

The log shows `server started` and then `registered with services`. Check it from another
machine: `curl http://<your address>:7777/healthz` answers `{"ok":true}`, and
`/status` shows the map, the players and the tick time.

Stopping the server (Ctrl+C or `docker compose down`) takes it out of the browser at once.

## 5. Players join

- **Listed servers:** players find yours under **Play online → Servers** and click it.
- **By address:** with `REQUIRE_TICKET=0`, players can open the game with
  `?server=ws://<your address>:7777` at the end of its web address.

### Secure connections (wss://)

The game's website is served over HTTPS, and browsers then refuse plain `ws://` connections to
other machines. A listed server needs a `wss://` address. The simplest way is Caddy in front of
the server on a domain you own; it gets the certificate itself:

```
# Caddyfile
play.example.com {
	reverse_proxy localhost:7777
}
```

Then set `PUBLIC_ADDRESS=wss://play.example.com` and `TRUST_PROXY=1`, and open ports 80 and
443 instead of 7777.

## 6. Run it day to day

`admin.sh` talks to the server's admin API with your `ADMIN_TOKEN`:

```sh
export ADMIN_TOKEN=...            # the same value as in server.env
./admin.sh players                # who is on, with ids, teams and pings
./admin.sh say "Map change in 2 minutes"
./admin.sh kick 7 "AFK"
./admin.sh ban 7 1440 "Team killing"   # minutes; this server only
./admin.sh map ctf_frostline
```

On another machine, set `SERVER=http://<address>:7777` as well. The admin API is plain HTTP:
over the internet, only use it through the TLS proxy above.

- **Players police the server too:** teams can vote-kick (most of the team must agree; the player
  stays off for 15 minutes), and everyone can mute and report from **Esc → Players**. Reports go
  to the Spectrum moderators with a replay, whoever hosts the server.
- **Results:** matches on community servers count for nothing in player profiles, so they can
  run any rules.
- **Updates:** when a new version of the game comes out, download the matching package or change
  `SPECTRUM_VERSION` for Docker and restart. Players on the new version won't see old servers.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Not in the browser | Check the log for `registered with services`. A `401` means the key is wrong or switched off. The server must also run the version the players run |
| Listed, but joining fails | `PUBLIC_ADDRESS` must be reachable from outside: check port forwarding and the firewall. On the HTTPS website it must be `wss://` |
| `join refused: ticket is for another server` | Two servers share one key and id. Give each server its own key |
| Voice works on a LAN only | Set `ICE_SERVERS` to a STUN server, and a TURN server for players behind strict networks |
| Ticks over budget in `/status` | One core per 32 players. Fewer bots, a lower `MAX_PLAYERS`, or a bigger machine |
