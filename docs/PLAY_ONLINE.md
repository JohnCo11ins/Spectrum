# Playing from a link

The game client is published to Cloudflare Pages by `.github/workflows/pages.yml`:

- **Production** (every merge to `main`): https://spectrum-5ek.pages.dev
- **Previews:** every pull request gets its own link (in the workflow's job summary).

Opening the link loads the game in the browser. With no server, the tutorial, practice against
bots and the time trials all work.

## Multiplayer

Matches run on the game server, which has to be on an always-on machine (Cloudflare Pages only
serves files). Add the server's address to the link and send it to friends:

```
https://spectrum-5ek.pages.dev/?server=wss://play.example.com
```

Without the online services the server takes anyone (no sign-in) and bots fill empty slots.

### Option A: a small VPS (about $5-10 a month)

On any Linux machine with Docker:

```
docker build -f packages/server/Dockerfile -t spectrum-server .
docker run -d --restart unless-stopped -p 7777:7777 -e BOTS=16 spectrum-server
```

Browsers on an `https://` page need `wss://`, so put TLS in front: a Cloudflare Tunnel (below)
or a reverse proxy such as Caddy (`play.example.com { reverse_proxy localhost:7777 }`).

### Option B: your own computer through a Cloudflare Tunnel (free)

No port forwarding. With Node 22 and the repository:

```
npm ci && npm run build -w @spectrum/server
BOTS=16 node packages/server/dist/server.mjs
```

In another terminal, a quick tunnel gives a temporary `https://<random>.trycloudflare.com`
address:

```
cloudflared tunnel --url http://localhost:7777
```

Send `https://spectrum-5ek.pages.dev/?server=wss://<random>.trycloudflare.com`. For a fixed
address on your own domain, create a named tunnel in the Cloudflare dashboard (Zero Trust →
Networks → Tunnels) and point `play.yourdomain.com` at `http://localhost:7777`.

The server only runs while that computer and the server process are up.
