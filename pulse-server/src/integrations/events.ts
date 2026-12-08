// Event bus: something happened in a user's account (a call ended, a lead was added, an appointment was booked).
// Each event goes to that user's webhooks and to the automations the user switched on. Never to another account.
import { db, q, uid } from '../db.ts'
import { clean, decrypt, hmacHex, ProviderError, safeRequest } from './core.ts'

export const EVENTS = [
  'call.started', 'call.completed', 'call.failed', 'call.missed', 'call.transferred', 'call.recording.ready', 'call.transcript.ready',
  'lead.created', 'lead.updated', 'appointment.created', 'appointment.rescheduled', 'appointment.cancelled', 'campaign.started', 'campaign.completed',
] as const
export type EventName = (typeof EVENTS)[number] | 'webhook.test'

db.exec(`
CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint_url TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', signing_secret TEXT NOT NULL, secret_hint TEXT NOT NULL,
  subscribed_events TEXT NOT NULL DEFAULT '[]', is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_wh_user ON webhook_endpoints(user_id);
CREATE TABLE IF NOT EXISTS webhook_delivery_logs (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  webhook_id TEXT NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL, event_name TEXT NOT NULL, payload TEXT NOT NULL,
  response_status INTEGER, delivery_status TEXT NOT NULL DEFAULT 'pending', attempt_count INTEGER NOT NULL DEFAULT 0,
  error TEXT, next_attempt_at INTEGER, last_attempt_at TEXT, duration_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_whd_user ON webhook_delivery_logs(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_whd_due ON webhook_delivery_logs(delivery_status, next_attempt_at);
`)

type Handler = (userId: string, event: EventName, data: Record<string, unknown>) => Promise<void> | void
const handlers: { name: string; fn: Handler }[] = []
/** Integrations register what they do with events (export a call to Sheets, message the customer, ...). */
export function onEvent(name: string, fn: Handler) { handlers.push({ name, fn }) }

/** Publishes an event for one user. Never throws: a failing integration must not break a call. */
export function emit(userId: string | null | undefined, event: EventName, data: Record<string, unknown>) {
  if (!userId) return
  try { queueWebhooks(userId, event, data) } catch (e) { console.error('[events] webhook queue failed:', (e as Error).message) }
  if (event === 'webhook.test') return
  for (const h of handlers) {
    void Promise.resolve().then(() => h.fn(userId, event, data)).catch((e) => console.error(`[events] ${h.name} failed on ${event}:`, clean((e as Error).message)))
  }
}

/* ---------------- webhooks: signed delivery with retries ---------------- */
export type WebhookRow = { id: string; user_id: string; endpoint_url: string; description: string; signing_secret: string; secret_hint: string; subscribed_events: string; is_active: number; created_at: string; updated_at: string }
const RETRY_MINUTES = [1, 5, 30, 120, 360]   // after attempt 1..5; attempt 6 is the last
export const MAX_ATTEMPTS = RETRY_MINUTES.length + 1

function queueWebhooks(userId: string, event: EventName, data: Record<string, unknown>, onlyWebhookId?: string) {
  const hooks = q.all<WebhookRow>('SELECT * FROM webhook_endpoints WHERE user_id = ? AND is_active = 1', userId)
    .filter((h) => (onlyWebhookId ? h.id === onlyWebhookId : (JSON.parse(h.subscribed_events) as string[]).some((e) => e === '*' || e === event)))
  const ids: string[] = []
  for (const h of hooks) {
    const eventId = uid('evt')
    const payload = JSON.stringify({ id: eventId, event, created_at: new Date().toISOString(), data })
    const id = uid('whd')
    q.run('INSERT INTO webhook_delivery_logs (id, user_id, webhook_id, event_id, event_name, payload, next_attempt_at) VALUES (?,?,?,?,?,?,?)', id, userId, h.id, eventId, event, payload, Date.now())
    ids.push(id)
    void deliver(id)
  }
  return ids
}
/** Sends a test event to one webhook and waits for the answer. */
export async function testWebhook(userId: string, webhookId: string) {
  const [id] = queueWebhooks(userId, 'webhook.test', { message: 'This is a test event from Pulse.' }, webhookId)
  if (!id) throw new ProviderError('Turn the webhook on before testing it.', 400)
  await deliver(id)
  return q.get<{ delivery_status: string; response_status: number | null; error: string | null; duration_ms: number | null }>('SELECT delivery_status, response_status, error, duration_ms FROM webhook_delivery_logs WHERE id = ? AND user_id = ?', id, userId)!
}

const inFlight = new Map<string, Promise<void>>()
/** One delivery attempt. Signature: Pulse-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body"> using the endpoint's secret.
 *  A delivery already being sent is not sent twice: callers share the running attempt and wait for its result. */
export function deliver(deliveryId: string): Promise<void> {
  const running = inFlight.get(deliveryId)
  if (running) return running
  const p = attemptDelivery(deliveryId).finally(() => inFlight.delete(deliveryId))
  inFlight.set(deliveryId, p)
  return p
}
async function attemptDelivery(deliveryId: string) {
  {
    const d = q.get<{ id: string; user_id: string; webhook_id: string; event_name: string; event_id: string; payload: string; attempt_count: number; delivery_status: string }>('SELECT * FROM webhook_delivery_logs WHERE id = ?', deliveryId)
    if (!d || d.delivery_status === 'delivered') return
    const h = q.get<WebhookRow>('SELECT * FROM webhook_endpoints WHERE id = ? AND user_id = ?', d.webhook_id, d.user_id)
    if (!h || !h.is_active) { q.run("UPDATE webhook_delivery_logs SET delivery_status = 'failed', error = 'The webhook is turned off or deleted.', next_attempt_at = NULL WHERE id = ?", d.id); return }
    const secret = decrypt<{ secret: string }>(h.signing_secret)?.secret
    if (!secret) { q.run("UPDATE webhook_delivery_logs SET delivery_status = 'failed', error = 'Signing secret missing. Rotate the secret.', next_attempt_at = NULL WHERE id = ?", d.id); return }
    const ts = Math.floor(Date.now() / 1000)
    const attempt = d.attempt_count + 1
    const t0 = Date.now()
    let status = 0, error: string | null = null
    try {
      const r = await safeRequest(h.endpoint_url, {
        method: 'POST', body: d.payload,
        headers: { 'Content-Type': 'application/json', 'Pulse-Event': d.event_name, 'Pulse-Event-Id': d.event_id, 'Pulse-Delivery': d.id, 'Pulse-Timestamp': String(ts), 'Pulse-Signature': `t=${ts},v1=${hmacHex(secret, `${ts}.${d.payload}`)}` },
      })
      status = r.status
      if (status < 200 || status >= 300) error = status >= 300 && status < 400 ? `Redirect (${status}) not followed. Use the final address.` : `The endpoint answered ${status}.`
    } catch (e) { error = (e as Error).message }
    const ok = !error
    const next = ok || attempt >= MAX_ATTEMPTS ? null : Date.now() + RETRY_MINUTES[attempt - 1] * 60_000
    q.run("UPDATE webhook_delivery_logs SET attempt_count = ?, response_status = ?, delivery_status = ?, error = ?, next_attempt_at = ?, last_attempt_at = datetime('now'), duration_ms = ? WHERE id = ?",
      attempt, status || null, ok ? 'delivered' : next ? 'retrying' : 'failed', error ? clean(error) : null, next, Date.now() - t0, d.id)
  }
}

/** Manual retry from the dashboard: one more attempt now, whatever the earlier ones did. */
export async function retryDelivery(userId: string, deliveryId: string) {
  const r = q.run("UPDATE webhook_delivery_logs SET delivery_status = 'retrying', next_attempt_at = ? WHERE id = ? AND user_id = ? AND delivery_status != 'delivered'", Date.now(), deliveryId, userId)
  if (!r.changes) throw new ProviderError('Delivery not found, or it was already delivered.', 404)
  if ((q.get<{ attempt_count: number }>('SELECT attempt_count FROM webhook_delivery_logs WHERE id = ?', deliveryId)?.attempt_count ?? 0) >= MAX_ATTEMPTS)
    q.run('UPDATE webhook_delivery_logs SET attempt_count = ? WHERE id = ?', MAX_ATTEMPTS - 1, deliveryId)
  await deliver(deliveryId)
}

/* ---------------- background work ---------------- */
type Job = { name: string; everyMs: number; run: () => Promise<void> | void; last: number; running?: boolean }
const jobs: Job[] = []
export function every(name: string, everyMs: number, run: () => Promise<void> | void) { jobs.push({ name, everyMs, run, last: 0 }) }
every('webhook-retries', 20_000, async () => {
  const due = q.all<{ id: string }>("SELECT id FROM webhook_delivery_logs WHERE delivery_status IN ('pending','retrying') AND next_attempt_at <= ? ORDER BY next_attempt_at LIMIT 50", Date.now())
  for (const d of due) await deliver(d.id)
  q.run("DELETE FROM webhook_delivery_logs WHERE created_at < datetime('now', '-30 days')")
})
let started = false
export function startIntegrationJobs() {
  if (started) return
  started = true
  setInterval(() => {
    const now = Date.now()
    for (const j of jobs) {
      if (j.running || now - j.last < j.everyMs) continue
      j.last = now; j.running = true
      void Promise.resolve().then(j.run).catch((e) => console.error(`[jobs] ${j.name}:`, clean((e as Error).message))).finally(() => { j.running = false })
    }
  }, 5000).unref()
}

/** A call recording was saved: tell the user's systems (real phone calls only, not browser tests). */
export function recordingReady(callId: string) {
  const c = q.get<{ user_id: string; direction: string; duration_sec: number }>('SELECT user_id, direction, duration_sec FROM calls WHERE id = ?', callId)
  if (c && !c.direction.startsWith('web')) emit(c.user_id, 'call.recording.ready', { call_id: callId, recording: `/v1/calls/${callId}/recording` })
}
