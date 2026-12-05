# GetPros Pulse — backend (`pulse-server`)

Node.js 24+ · Express 5 · built-in SQLite (`node:sqlite`) · Gemini or Claude for the AI · Twilio Voice (REST).
TypeScript runs directly on Node (no build step).

## Run it

```
cd pulse-server
npm install
copy .env.example .env      # then fill in your own keys
npm run dev                 # http://localhost:8787  — health check: /api/health
```

Run the website alongside it (`pulse-site/.env` already points to `http://localhost:8787/api`):

```
cd pulse-site
npm run dev
```

## Keys (`.env`)

| Variable | Needed for | Where to get it |
|---|---|---|
| `JWT_SECRET` | Sign-in tokens (required) | Any long random string — `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `GEMINI_API_KEY` | AI agent replies + call summaries (free tier works) | aistudio.google.com/apikey |
| `GEMINI_MODEL` | Gemini model | Default `gemini-2.5-flash` |
| `AI_PROVIDER` | `auto` (Gemini if its key is set, else Claude), `gemini` or `claude` | – |
| `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` | Optional: use Claude instead | platform.claude.com → API keys |
| `VOICE_PROVIDER` | `auto` (Exotel if configured, else Twilio), `exotel` or `twilio` | – |
| `EXOTEL_ACCOUNT_SID`, `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_SUBDOMAIN` | Real calls in India via Exotel | Exotel dashboard → Settings → API |
| `EXOTEL_CALLER_ID`, `EXOTEL_APP_ID` | Your ExoPhone and the call flow to run | Exotel → ExoPhones, App Bazaar (see below) |
| `GEMINI_LIVE_MODEL`, `GEMINI_LIVE_VOICE`, `MAX_CALL_SECONDS` | Voice model for Exotel calls | Defaults work with a Gemini key |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Real phone calls (Twilio) | console.twilio.com — buy a voice-capable number |
| `PUBLIC_URL` | Twilio webhooks | Your server's public HTTPS URL (ngrok/cloudflared in development) |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Booking confirmations on WhatsApp (optional) | Meta for Developers → WhatsApp → API setup |
| `OUTBOUND_WEBHOOK_URL`, `OUTBOUND_WEBHOOK_SECRET` | Send call results to your CRM/Zapier (optional) | Your endpoint |
| `CALLING_*`, `MAX_CONCURRENT_CALLS`, `MAX_CALL_TURNS` | Calling rules | Defaults: 10:00–19:00 Asia/Kolkata, 2 concurrent |

What works with which keys:

- **No keys** — everything runs; calls are **simulated** (scripted conversations, marked `provider: "simulation"`).
- **+ Gemini (or Anthropic)** — the agent's replies, summaries, outcomes and lead scores come from the AI.
- **+ Twilio + PUBLIC_URL** — real outbound calls. The agent greets, listens (Twilio speech recognition), the AI writes each reply, Twilio speaks it. Campaigns dial only within calling hours.

## Exotel setup (India)

Exotel calls use **Gemini Live**: it hears the caller and speaks back directly, streamed both ways over a WebSocket.

1. In Exotel, get an ExoPhone (KYC done) and copy the Account SID, API key, API token and subdomain from Settings → API.
2. If the **Voicebot** applet isn't in App Bazaar, ask Exotel support to enable bidirectional Voicebot streaming on your account.
3. App Bazaar → create a flow: **Voicebot** applet → **Hangup**. In the Voicebot applet choose the dynamic URL option and enter
   `<PUBLIC_URL>/exotel/stream-url` (e.g. `https://abcd.trycloudflare.com/exotel/stream-url`). Save, and copy the flow's App ID.
4. Fill the `EXOTEL_*` keys in `.env`, restart, and check `/api/health` shows `"voice":"exotel"`.

```
POST /api/calls ─► Exotel rings the number ─► flow runs the Voicebot applet
                   GET  /exotel/stream-url        → { url: wss://…/exotel/stream?call=…&t=<per-call secret> }
                   WSS  /exotel/stream            caller audio ⇄ Gemini Live ⇄ agent audio (8 kHz PCM), transcript saved live
                   POST /exotel/status/:id?t=…    call ended → AI summary → outcome, webhook, WhatsApp
```

Exotel doesn't sign its requests, so every URL it receives carries a per-call secret. The agent hangs up by itself after its goodbye.

## Sarvam AI voices

Set `SARVAM_API_KEY` (dashboard.sarvam.ai → API keys) and calls speak with a Sarvam Bulbul voice.

| Variable | Default | Meaning |
|---|---|---|
| `SARVAM_SPEAKER` | `anushka` | Voice: anushka, manisha, vidya, arya, abhilash, karun, hitesh |
| `SARVAM_LANGUAGE` | `en-IN` | Default language; the agent's own `language` wins when set |
| `VOICE_ENGINE` | `auto` | Streamed calls: `sarvam`, `gemini-live`, or `auto` (Sarvam when its key is set) |

- **Twilio (turns mode):** Twilio still recognises the caller's speech; each reply is spoken by Sarvam and played with `<Play>` from `/audio/<id>.wav` (clips expire after 10 minutes). If Sarvam fails, Twilio's own voice is used for that line.
- **Live agent (`src/lib/liveagent.ts`)** — works like Sarvam's own test agent: caller audio streams to Sarvam realtime speech-to-text (saaras:v4, built-in voice detection, language detected automatically), Gemini streams the reply sentence by sentence into Sarvam streaming text-to-speech, and the agent stops the moment the caller starts talking. Used by:
  - **Exotel / Twilio streams** (`VOICE_ENGINE=sarvam` or `auto` with a Sarvam key).
  - **The website's "Talk to Meera now" button** — `ws://<server>/agent/ws`, browser mic at 16 kHz, 3-minute limit, only from `CORS_ORIGINS`. `DEMO_AGENT_ID` picks the agent it uses.
- The booking tools are only on Gemini Live calls for now.

## Booking on live calls

On live (Gemini Live) calls the agent has two tools, defined in `src/lib/bookings.ts`:
`check_availability(date, time)` and `book_session(name, date, time, programme?, notes?)`.
The server checks every request before saving: valid date and time, not in the past, Monday–Saturday,
inside calling hours (`CALLING_START_HOUR`–`CALLING_END_HOUR`), on the hour or half hour, and not already taken.
When a slot doesn't work, the agent gets the reason and offers another. Bookings are saved with the caller's
number and listed at `GET /api/bookings`.

## How a real Twilio call works

```
POST /api/calls ─► Twilio dials ─► POST /twilio/voice/:id      greeting + <Gather speech>
                                   POST /twilio/voice/:id/turn  caller speech → AI → <Say> + <Gather>   (loop)
                                   POST /twilio/status/:id      call ended → AI summary → outcome, webhook, WhatsApp
```

Twilio requests are verified with `X-Twilio-Signature`. Saying "human"/"manager" transfers the call when the agent has a `transfer_number`.

## API (all JSON, prefix `/api`)

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | – | Status and which integrations are on |
| POST | `/auth/signup` | – | `{name,email,business,password,plan?}` → `{user, token}` |
| POST | `/auth/login` | – | `{email,password}` → `{user, token}` |
| GET | `/auth/me` | ✓ | Current user |
| POST | `/leads` | – | Contact/demo form |
| GET/POST | `/agents` | ✓ | List / create agents |
| PUT/DELETE | `/agents/:id` | ✓ | Update / delete |
| GET/POST | `/campaigns` | ✓ | List / create `{name, agentId, contacts:[{name,phone,city}]}` |
| POST | `/campaigns/:id/start` · `/pause` | ✓ | Run or pause the dialler |
| GET | `/contacts?campaign=` | ✓ | Contacts with latest outcome |
| GET/POST | `/calls` | ✓ | List / start a single call `{agentId, to}` |
| GET | `/calls/:id` | ✓ | Call with transcript and summary |
| GET | `/analytics?range=7d|30d|90d` | ✓ | Dashboard metrics |
| GET | `/bookings` | ✓ | Counselling sessions the agent booked on calls |
| PATCH | `/bookings/:id` | ✓ | `{status: confirmed|cancelled|done}` |

Auth: `Authorization: Bearer <token>`. Phone numbers must be E.164 (`+919876543210`).

## Not built yet

Payments/subscriptions, Google Calendar booking, CRM-specific connectors (use the outbound webhook for now), inbound phone numbers, and a full logged-in app UI. The SQLite file in `data/` is fine for one server; move to Postgres before scaling out.
