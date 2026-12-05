# Hosting Pulse on Cloudflare

Pulse is one server: it serves the website, the `/api` routes, the phone webhooks and the live voice sockets from a
single address. The browser only ever talks to that address. Twilio, Exotel, Sarvam and Gemini are reached
by the server only, and their keys stay in `pulse-server/.env`.

## What runs where

```
phone / browser ──https──▶ Cloudflare ──tunnel──▶ this laptop: pulse-server (port 8787)
                                                     ├─ website (pulse-site/dist)
                                                     ├─ /api, /api/admin
                                                     └─ /twilio, /exotel  (call webhooks + audio streams)
```

Cloudflare's free plan cannot run this server itself (it needs Node, SQLite and long-lived WebSockets).
The free way is a Cloudflare Tunnel from this laptop, so the laptop must be on for the site to work.
To run it without the laptop, move `pulse-server` to a small always-on machine (any Linux VPS) and run the
same tunnel there.

## Website on Cloudflare Pages (free, permanent *.pages.dev address)

Cloudflare Pages serves the website from Cloudflare and forwards `/api` and the live-voice socket to this
server through the tunnel (`pulse-site/functions`). Visitors only ever see the Pages address.

1. Cloudflare dashboard → Workers & Pages → Create → Pages → **Connect to Git** → pick this GitHub repo.
2. Build settings: **Root directory** `pulse-site`, **Build command** `npm run build`, **Output directory** `dist`.
3. Settings → Variables and secrets, add both as **encrypted** secrets:
   - `BACKEND_URL`: the tunnel address `host.cmd` prints (for example `https://xxxx.trycloudflare.com`)
   - `EDGE_SECRET`: copy the `EDGE_SECRET` value from `pulse-server/.env`
4. Deploy. Every push to GitHub redeploys the site automatically.

The free quick tunnel changes address when it restarts. When that happens, update `BACKEND_URL` in Pages and
choose **Retry deployment** (or push any change). Phone calls keep using the tunnel address directly (`PUBLIC_URL`).

## Today: quick tunnel (no account, address changes on restart)

```powershell
cloudflared tunnel --no-autoupdate --url http://localhost:8787
```

Copy the `https://….trycloudflare.com` address into `PUBLIC_URL` in `.env` and restart the server, so Twilio
and Exotel send calls back to the right place.

## Permanent private address (free, needs a domain on Cloudflare)

1. Add your domain to a free Cloudflare account.
2. On this laptop:

   ```powershell
   cloudflared tunnel login
   ```
   ```powershell
   cloudflared tunnel create pulse
   ```
   ```powershell
   cloudflared tunnel route dns pulse app.yourdomain.com
   ```
3. Create `%USERPROFILE%\.cloudflared\config.yml`:

   ```yaml
   tunnel: pulse
   credentials-file: C:\Users\<you>\.cloudflared\<tunnel-id>.json
   ingress:
     - hostname: app.yourdomain.com
       service: http://localhost:8787
     - service: http_status:404
   ```
4. Set `PUBLIC_URL=https://app.yourdomain.com` in `.env` and `NODE_ENV=production`, then run
   `npm start` and `cloudflared tunnel run pulse`. Install it as a Windows service so it starts by itself:
   `cloudflared service install`.

### Keep it private (Cloudflare Access, free for up to 50 people)

In Cloudflare Zero Trust, add a self-hosted application for `app.yourdomain.com` with an "Allow" policy for your
own email. Then add a second application with a **Bypass** policy for these paths, because the phone companies
cannot sign in:

- `app.yourdomain.com/twilio/*`
- `app.yourdomain.com/exotel/*`
- `app.yourdomain.com/audio/*`

Those paths are protected by the server itself (Twilio signatures and per-call secrets).

## Security already in the server

- Visitor addresses come from Cloudflare's `CF-Connecting-IP` only when the request arrives through the tunnel;
  `X-Forwarded-For` is never trusted, so login limits cannot be dodged.
- Admin password: 5 wrong tries per address per 15 minutes, 25 per hour in total.
- Strict Content-Security-Policy, no framing, HSTS over https, small WebSocket frames only.
- Customers never see provider errors, keys, account ids or phone-line details.
