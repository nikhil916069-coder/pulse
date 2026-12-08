# Integration Hub

Signed-in users connect their own tools from **Integrations** in the dashboard (`/app/integrations`). Every connection, webhook and API key belongs to one Pulse account (`user_id`). Nothing about it appears on the public site.

| Integration | How a user connects | What the platform admin must set up |
|---|---|---|
| Google Sheets | Sign in with Google (OAuth 2.0 + PKCE) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, redirect URI |
| Google Calendar | Sign in with Google (separate consent, calendar scope only) | same Google client |
| WhatsApp Business | Their own Meta app: token, Phone Number ID, WABA ID, app secret | nothing |
| HubSpot | Their own private app token (`pat-…`) | nothing |
| Salesforce | Sign in with Salesforce (OAuth 2.0 + PKCE) | `SALESFORCE_CLIENT_ID`, `SALESFORCE_CLIENT_SECRET`, callback |
| Custom CRM | Their API address, auth header and endpoints | nothing |
| Webhooks and REST API | Created inside Integrations → Webhooks and API | nothing |

Until the admin adds the Google or Salesforce client, those cards show **Needs setup** and cannot be connected. That state is honest: no fake connection is made.

## Platform setup

### 1. Encryption key (required)
```
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```
Put the result in `INTEGRATION_ENCRYPTION_KEY`. Credentials are stored as AES-256-GCM (`v1.iv.tag.data`). If the key is missing, one is derived from `JWT_SECRET` (with a warning). If you change the key, every saved connection becomes unreadable and users have to reconnect.

### 2. Google (Sheets and Calendar)
1. Google Cloud Console → APIs & Services → enable **Google Sheets API**, **Google Drive API** and **Google Calendar API**.
2. OAuth consent screen: External. Add the scopes `openid`, `email`, `.../auth/spreadsheets`, `.../auth/drive.metadata.readonly` and `.../auth/calendar`. Sheets and Calendar use sensitive scopes, so Google verification is needed before the app can be used by anyone outside the test users you list.
3. Credentials → the existing **Web application** client (the one used for Sign in with Google) → Authorized redirect URIs → add `https://<your domain>/oauth/google/callback`.
4. Set `GOOGLE_CLIENT_SECRET` (and `GOOGLE_CLIENT_ID` if it is not set yet). Leave `GOOGLE_REDIRECT_URI` empty to use `<PUBLIC_URL>/oauth/google/callback`.

### 3. Salesforce (optional)
Setup → App Manager → New Connected App → Enable OAuth. Callback `https://<your domain>/oauth/salesforce/callback`, scopes **api** and **refresh_token, offline_access**, require PKCE. Set `SALESFORCE_CLIENT_ID` and `SALESFORCE_CLIENT_SECRET`. For sandboxes use `SALESFORCE_LOGIN_URL=https://test.salesforce.com`.

### 4. A stable address
OAuth providers only accept redirect URIs registered in advance. The free Cloudflare quick tunnel gets a **new random address every time it restarts**, which breaks Google and Salesforce sign-in, and also breaks every user's WhatsApp receipt URL. Use a fixed domain (a named Cloudflare tunnel, or hosting with a domain) before switching these on for real users. Keep `PUBLIC_URL` in step with that domain.

## What each user sets up

### WhatsApp Business (per user)
1. In Meta Business: create an app with the WhatsApp product, add a phone number, and create a **System user** with a permanent token that has `whatsapp_business_messaging` and `whatsapp_business_management`.
2. In Pulse → Integrations → WhatsApp: paste the token, Phone Number ID, WABA ID and the app secret. Pulse checks them with Meta before saving.
3. Delivery receipts: Pulse shows a **Callback URL** (`/hooks/whatsapp/<id>`) and a **Verify token**. Paste both in Meta app → WhatsApp → Configuration → Webhook, then subscribe to `messages`. Receipts are accepted only with a valid `X-Hub-Signature-256` made with the user's app secret. A body that was already processed is ignored (replay protection), and a status never moves backwards (for example, read never becomes delivered).
4. Templates: only **approved** templates are listed. Each automation (call summary, appointment confirmation, follow-up by outcome) has an on/off switch, a template, and a mapping of `{{1}}`, `{{2}}`, … to call or booking values. Payment reminders are sent by hand only. A temporary Meta error is retried after 1, 10 and 60 minutes; permanent errors show as **Failed** and can be retried from the history.

### HubSpot
Settings → Integrations → Private apps → create one with `crm.objects.contacts.read` and `crm.objects.contacts.write`, then paste the token.

### Custom CRM
An `https://` API address that is reachable on the internet, an auth header and value, and the paths for test (GET), contacts (GET, a JSON list or `{data: [...]}`), call results (POST) and, optionally, new leads (POST).

## How it hooks into calling

```
Google Sheets / CRM import → leads → campaigns → AI calls
   → call.completed → CRM note + lead status, Sheets row, WhatsApp summary/follow-up, webhooks
   → agent books → Google Calendar conflict check → booking → calendar event + WhatsApp confirmation, webhooks
```
- Agents check the user's Google Calendar before offering or booking a time. If Google is down, the call continues and Pulse's own slot rules still prevent double booking.
- When the WhatsApp appointment confirmation is switched on, it replaces the plain SMS confirmation.
- Browser test calls are never sent to integrations.
- Every automation has its own switch in the integration's settings.

## Webhooks
Events: `call.started`, `call.completed`, `call.failed`, `call.missed`, `call.transferred`, `call.recording.ready`, `call.transcript.ready`, `lead.created`, `lead.updated`, `appointment.created`, `appointment.rescheduled`, `appointment.cancelled`, `campaign.started`, `campaign.completed`.

Each delivery is a POST with JSON `{ id, event, created_at, data }` and these headers:

- `Pulse-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`
- `Pulse-Event`, `Pulse-Event-Id` (use it to ignore duplicates), `Pulse-Delivery`, `Pulse-Timestamp`

Receivers should check the signature over the raw body and reject timestamps older than about 5 minutes. A delivery counts as failed when the receiver answers with anything other than 2xx, answers too late (10 s timeout), or answers with a redirect (redirects are not followed). Failed deliveries are retried after 1, 5, 30, 120 and 360 minutes (6 attempts in all). Every attempt is logged for 30 days and can be retried by hand. The signing secret is shown once; **New secret** rotates it immediately.

## REST API (`/v1`)
Keys are created in Integrations → Webhooks and API → API keys. A key looks like `pls_live_…` and is shown once. Pulse stores only its SHA-256 hash and a prefix. Each key has the permissions you choose (`calls:read`, `calls:write`, `leads:read`, `leads:write`, `appointments:read`) and an optional expiry.

```
curl https://<your domain>/v1/calls?limit=10 -H "Authorization: Bearer pls_live_…"
```

| Method | Path | Permission |
|---|---|---|
| GET | `/v1/me` | any |
| GET | `/v1/calls?limit=&since=&direction=` | calls:read |
| GET | `/v1/calls/:id`, `/v1/calls/:id/recording` | calls:read |
| POST | `/v1/calls` `{agent_id, phone}` or `{agent_id, lead_id}` (paid plans) | calls:write |
| GET | `/v1/leads?limit=&stage=`, `/v1/leads/:id` | leads:read |
| POST | `/v1/leads` (409 if the phone exists) | leads:write |
| PATCH | `/v1/leads/:id` | leads:write |
| GET | `/v1/appointments?from=YYYY-MM-DD&limit=` | appointments:read |

Limits: 60 requests a minute per key (`X-RateLimit-*` headers, `429` with `Retry-After`). After 20 failed authentications an IP is locked out for 15 minutes. Every request is logged and shown under Usage.

## Security summary
- **Per-user isolation:** every query is scoped by `user_id`. Another user's IDs return 404. The tests cover webhooks, deliveries, leads and keys.
- **Secrets:** OAuth tokens, WhatsApp, HubSpot and custom CRM credentials, and webhook signing secrets are encrypted at rest. API keys are hashed. None of these is ever sent back to the browser. New secrets are shown once.
- **OAuth:** a one-time `state` (10 minutes, deleted on use) plus PKCE S256. Pulse checks that every requested scope was granted. A refused refresh marks the connection **Connection expired**.
- **Outbound requests to addresses users type (webhooks, custom CRM):** `https` only, no credentials in the URL, private and internal hosts refused. The DNS answer is checked again at connect time, which defeats DNS rebinding. Redirects are not followed, the timeout is 10 s and responses are capped at 256 KB.
- **Incoming webhooks:** HMAC signature over the raw body, compared in constant time, plus replay protection.
- **Throttling:** sync, test and send actions are rate-limited per user. Logs and errors are cleaned of tokens and query strings.

## Tests
```
npm run test:integrations
```
The test starts a throwaway server on an empty database, plus local stand-ins for Google, Meta, HubSpot and Salesforce (`INTEGRATIONS_MOCK_URL`, development only), and a local webhook receiver. It covers OAuth (state, replay, PKCE, scopes), encrypted storage, Sheets import with dedupe, export, token refresh and expiry, calendar conflicts, WhatsApp connect, failure, retry, signed receipts, replay and no-downgrade, HubSpot, Salesforce and custom CRM import and export, webhook signing, failure, retry and rotation, address safety as in production, API key hashing, permissions, revocation and rate limit, cross-user isolation, and the existing dashboard endpoints.

What the stand-ins cannot prove is that the real providers accept these exact requests. That needs real credentials (see "Still needs credentials" in the release notes).
