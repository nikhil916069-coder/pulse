# Pulse

AI voice agents for Indian businesses. Agents answer and make calls, qualify leads, book appointments
and log every call with its recording, transcript and summary.

| Folder | What it is |
|---|---|
| [`pulse-server`](pulse-server) | Node 24 + Express 5 + SQLite. API, admin panel, phone webhooks, live voice bridge |
| [`pulse-site`](pulse-site) | React 19 + Vite + Tailwind. Marketing site, customer app and admin panel; `functions/` forwards to the server on Cloudflare Pages |
| [`host.cmd`](host.cmd) / [`host.ps1`](host.ps1) | Puts the app online through a Cloudflare tunnel in one step |

## How it fits together

```
browser / phone ──https──▶ Cloudflare tunnel ──▶ pulse-server :8787
                                                   ├─ website (pulse-site/dist)
                                                   ├─ /api, /api/admin
                                                   └─ /twilio, /exotel  (outgoing + incoming call webhooks, live audio)
pulse-server ──▶ Sarvam AI · Gemini Live · Twilio · Exotel   (keys stay on the server)
```

Each agent runs on exactly one voice engine, never mixed:

- **Sarvam:** Sarvam speech-to-text, Sarvam 105B and the Bulbul voice
- **Gemini Live:** Gemini hears and speaks directly

Phone calls go out through Twilio or Exotel, and customers can ring a business's own number: its agent answers
from the business's knowledge base, books appointments, records complaints and hands over to a person when needed
(see [`pulse-server/INBOUND.md`](pulse-server/INBOUND.md)). Adding another calling platform means one entry in
`pulse-server/src/lib/telephony.ts`.

## Run it locally

```powershell
cd pulse-server
npm install
copy .env.example .env    # then fill in your own keys
npm run dev               # http://localhost:8787
```

```powershell
cd pulse-site
npm install
npm run build             # pulse-server serves the built site
```

## Put it online

```powershell
.\host.cmd
```

The script builds the site, opens a free Cloudflare tunnel, points `PUBLIC_URL` at it and starts the server.

The website can also run on **Cloudflare Pages** (free, permanent `*.pages.dev` address). Pages forwards `/api` and the
voice socket to the server through the tunnel, so the browser never talks to the server directly.
See [`pulse-server/HOSTING.md`](pulse-server/HOSTING.md) for the Pages setup and for using your own domain.

## Security

See [`SECURITY.md`](SECURITY.md). Never commit `.env`, the `data/` folder (database and call recordings) or logs;
`.gitignore` blocks them.
