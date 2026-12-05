# Security

## Secrets

- All keys live only in `pulse-server/.env`, which git ignores. `.env.example` lists the names with empty values.
- The browser never receives a key, an account id, a provider error or the business phone number.
  It talks only to this server's own `/api` routes on the same address.
- If a key is ever exposed, rotate it at the provider (Sarvam, Google AI Studio, Twilio, Exotel) and update `.env`.

## Customer data

- `pulse-server/data/` holds the database and call recordings. It is never committed; back it up privately.
- Every customer query is scoped to the signed-in account. Recordings are served only to their owner and to admins.

## What the server enforces

- **Sign-in:** HMAC-signed tokens with a session version per account. Changing the password signs out every other device.
- **Admin panel:** needs an admin account plus the admin password (`ADMIN_PASSWORD`, 16+ characters recommended).
  - Wrong passwords: 5 per address per 15 minutes, and 25 per hour in total.
  - Signing up with the admin email never grants admin.
- **Visitor addresses:** come from Cloudflare's `CF-Connecting-IP` only through the local tunnel. `X-Forwarded-For` is never trusted.
- **Phone webhooks:**
  - Twilio requests are signature-checked.
  - Every call URL carries a per-call secret.
  - Each call gets exactly one AI audio session, so a replayed link is refused.
- **Spend limits:**
  - Daily caps on test calls, per account and across all free accounts.
  - Campaigns stop when an account is no longer paid.
  - A global cap on simultaneous phone lines.
- **Headers:** strict Content-Security-Policy, no framing, `nosniff`, HSTS over https, small WebSocket frames only.

## Reporting

Found a problem? Contact the owner privately; please do not open a public issue.
