// WhatsApp Business Cloud API (Meta's official Graph API). Each user connects their own WhatsApp Business number:
// access token, Phone Number ID, WhatsApp Business Account ID and (for delivery receipts) their Meta app secret.
// Only approved message templates are sent, and only for the automations the user switched on.
import { config } from '../config.ts'
import { db, q, uid } from '../db.ts'
import { businessName } from '../lib/business.ts'
import {
  clean, connected, credsOf, firstTime, hmacHex, integrationOf, logSync, ProviderError, providerJson, randomToken, safeEqual, saveConnection, saveSettings, setStatus, settingsOf, toE164,
  type IntegrationRow,
} from './core.ts'
import { every, onEvent } from './events.ts'

const GRAPH = 'https://graph.facebook.com/v21.0'
db.exec(`
CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  integration_id TEXT REFERENCES user_integrations(id) ON DELETE SET NULL,
  to_number TEXT NOT NULL, template TEXT NOT NULL, language TEXT NOT NULL, variables TEXT NOT NULL DEFAULT '[]',
  purpose TEXT NOT NULL, call_id TEXT, booking_id TEXT, lead_id TEXT, wamid TEXT,
  status TEXT NOT NULL DEFAULT 'queued', error TEXT, attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_wam_user ON whatsapp_messages(user_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_wam_wamid ON whatsapp_messages(wamid) WHERE wamid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_wam_due ON whatsapp_messages(status, next_attempt_at);
`)

type Creds = { access_token: string; phone_number_id: string; waba_id: string; app_secret?: string }
export const PURPOSES = ['call_summary', 'appointment_confirmation', 'follow_up', 'payment_reminder'] as const
export type Purpose = (typeof PURPOSES)[number]
/** Values a template variable can be filled with. */
export const VARIABLES = ['customer_name', 'business_name', 'agent_name', 'summary', 'outcome', 'appointment_date', 'appointment_time', 'service', 'reference', 'amount', 'due_date', 'custom'] as const
export type Automation = { enabled?: boolean; template?: string; language?: string; variables?: string[]; custom?: string; outcomes?: string[] }
type WaSettings = { verify_token?: string } & Partial<Record<Purpose, Automation>>

const idOk = (s: string) => /^\d{5,30}$/.test(s)
/** Connects (or reconnects) with the user's own credentials, after Meta confirms them. */
export async function connectWhatsApp(userId: string, b: Record<string, unknown>) {
  const old = credsOf<Creds>(integrationOf(userId, 'whatsapp'))
  const c: Creds = {
    access_token: String(b.access_token ?? '').trim() || old?.access_token || '',
    phone_number_id: String(b.phone_number_id ?? '').trim(), waba_id: String(b.waba_id ?? '').trim(),
    app_secret: String(b.app_secret ?? '').trim() || old?.app_secret || undefined,
  }
  if (!c.access_token || c.access_token.length < 20 || c.access_token.length > 1000) throw new ProviderError('Paste the permanent access token from your Meta app (System user token).', 400)
  if (!idOk(c.phone_number_id) || !idOk(c.waba_id)) throw new ProviderError('Phone Number ID and WhatsApp Business Account ID are long numbers from WhatsApp Manager → API setup.', 400)
  if (c.app_secret && !/^[a-f0-9]{32}$/i.test(c.app_secret)) throw new ProviderError('The app secret is 32 letters and numbers (Meta app → Settings → Basic).', 400)
  const auth = { Authorization: `Bearer ${c.access_token}` }
  const phone = await providerJson<{ display_phone_number?: string; verified_name?: string }>(`${GRAPH}/${c.phone_number_id}?fields=display_phone_number,verified_name`, { headers: auth }, 'Meta')
  await providerJson(`${GRAPH}/${c.waba_id}/message_templates?limit=1&fields=name`, { headers: auth }, 'Meta')
  const s = settingsOf<WaSettings>(integrationOf(userId, 'whatsapp'))
  const id = saveConnection(userId, 'whatsapp', {
    creds: c, label: [phone.verified_name, phone.display_phone_number].filter(Boolean).join(' · ') || 'WhatsApp Business', accountId: c.phone_number_id,
    settings: { verify_token: s.verify_token || randomToken(18) },
  })
  logSync(integrationOf(userId, 'whatsapp')!, 'connect', 'success')
  return id
}
export async function testWhatsApp(row: IntegrationRow) {
  const c = credsOf<Creds>(row)
  if (!c) throw new ProviderError('Reconnect WhatsApp: the saved credentials are missing.', 400)
  try { await providerJson(`${GRAPH}/${c.phone_number_id}?fields=display_phone_number`, { headers: { Authorization: `Bearer ${c.access_token}` } }, 'Meta') }
  catch (e) { if ((e as ProviderError).expired) setStatus(row, 'expired', 'Meta refused the access token.'); throw e }
  return c.app_secret ? 'Meta accepted the token. Delivery receipts are verified with your app secret.' : 'Meta accepted the token. Add your app secret to receive delivery receipts.'
}
export function webhookInfo(row: IntegrationRow | null) {
  if (!row) return null
  return { callback_url: `${config.publicUrl}/hooks/whatsapp/${row.id}`, verify_token: settingsOf<WaSettings>(row).verify_token ?? null, receipts: Boolean(credsOf<Creds>(row)?.app_secret) }
}

export type Template = { name: string; language: string; category: string; variables: number; body: string }
export async function listTemplates(userId: string): Promise<Template[]> {
  const row = connected(userId, 'whatsapp')
  const c = credsOf<Creds>(row)
  if (!row || !c) throw new ProviderError('Connect WhatsApp first.', 400)
  const r = await providerJson<{ data?: { name: string; language: string; status: string; category: string; components?: { type: string; text?: string }[] }[] }>(
    `${GRAPH}/${c.waba_id}/message_templates?limit=200&fields=name,language,status,category,components`, { headers: { Authorization: `Bearer ${c.access_token}` } }, 'Meta')
  return (r.data ?? []).filter((t) => t.status === 'APPROVED').map((t) => {
    const body = t.components?.find((x) => x.type === 'BODY')?.text ?? ''
    const n = new Set([...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1])).size
    return { name: t.name, language: t.language, category: t.category, variables: n, body }
  })
}

/** Queues and sends one template message. Paid by the user's own Meta account, so it only runs on their request or automation. */
export async function sendTemplate(userId: string, m: { to: string; template: string; language: string; variables: string[]; purpose: string; call_id?: string | null; booking_id?: string | null; lead_id?: string | null }) {
  const row = connected(userId, 'whatsapp')
  if (!row) throw new ProviderError('Connect WhatsApp first.', 400)
  const to = toE164(m.to)
  if (!to) throw new ProviderError('The customer phone number is not valid.', 400)
  if (!/^[a-z0-9_]{1,512}$/.test(m.template) || !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(m.language)) throw new ProviderError('Choose an approved template.', 400)
  const vars = m.variables.slice(0, 20).map((v) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {5,}/g, '    ').trim().slice(0, 900) || '-')
  const id = uid('wam')
  q.run('INSERT INTO whatsapp_messages (id, user_id, integration_id, to_number, template, language, variables, purpose, call_id, booking_id, lead_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    id, userId, row.id, to, m.template, m.language, JSON.stringify(vars), m.purpose.slice(0, 40), m.call_id ?? null, m.booking_id ?? null, m.lead_id ?? null)
  await attempt(id)
  return q.get<{ id: string; status: string; error: string | null }>('SELECT id, status, error FROM whatsapp_messages WHERE id = ?', id)!
}

const RETRY_MIN = [1, 10, 60]
async function attempt(messageId: string) {
  const m = q.get<{ id: string; user_id: string; to_number: string; template: string; language: string; variables: string; attempts: number; status: string }>('SELECT * FROM whatsapp_messages WHERE id = ?', messageId)
  if (!m || !['queued', 'retrying'].includes(m.status)) return
  const row = connected(m.user_id, 'whatsapp'), c = credsOf<Creds>(row)
  if (!row || !c) { q.run("UPDATE whatsapp_messages SET status = 'failed', error = 'WhatsApp is not connected.', next_attempt_at = NULL, updated_at = datetime('now') WHERE id = ?", m.id); return }
  const vars = JSON.parse(m.variables) as string[]
  const n = m.attempts + 1
  try {
    const r = await providerJson<{ messages?: { id: string }[] }>(`${GRAPH}/${c.phone_number_id}/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${c.access_token}` },
      json: { messaging_product: 'whatsapp', to: m.to_number.replace('+', ''), type: 'template', template: { name: m.template, language: { code: m.language }, ...(vars.length ? { components: [{ type: 'body', parameters: vars.map((text) => ({ type: 'text', text })) }] } : {}) } },
    }, 'Meta')
    q.run("UPDATE whatsapp_messages SET status = 'sent', wamid = ?, attempts = ?, error = NULL, next_attempt_at = NULL, updated_at = datetime('now') WHERE id = ?", r.messages?.[0]?.id ?? null, n, m.id)
  } catch (e) {
    const err = e as ProviderError
    if (err.expired) setStatus(row, 'expired', 'Meta refused the access token.')
    const retry = err.transient && n <= RETRY_MIN.length
    q.run("UPDATE whatsapp_messages SET status = ?, attempts = ?, error = ?, next_attempt_at = ?, updated_at = datetime('now') WHERE id = ?",
      retry ? 'retrying' : 'failed', n, clean(err.message), retry ? Date.now() + RETRY_MIN[n - 1] * 60_000 : null, m.id)
    if (!retry) logSync(row, 'message', 'failed', 0, 1, err.message)
  }
}
export async function retryMessage(userId: string, id: string) {
  const r = q.run("UPDATE whatsapp_messages SET status = 'retrying', attempts = 0, next_attempt_at = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ? AND status = 'failed'", Date.now(), id, userId)
  if (!r.changes) throw new ProviderError('Only failed messages can be retried.', 400)
  await attempt(id)
  return q.get('SELECT id, status, error FROM whatsapp_messages WHERE id = ?', id)
}
every('whatsapp-retries', 30_000, async () => {
  for (const m of q.all<{ id: string }>("SELECT id FROM whatsapp_messages WHERE status = 'retrying' AND next_attempt_at <= ? LIMIT 30", Date.now())) await attempt(m.id)
})

/* ---------------- automations ---------------- */
type Ctx = Partial<Record<(typeof VARIABLES)[number], string>>
const fill = (a: Automation, ctx: Ctx) => (a.variables ?? []).map((v) => (v === 'custom' ? a.custom ?? '' : ctx[v as keyof Ctx] ?? ''))
async function runAutomation(userId: string, purpose: Purpose, to: string, ctx: Ctx, refs: { call_id?: string; booking_id?: string }) {
  const row = connected(userId, 'whatsapp')
  const a = settingsOf<WaSettings>(row)[purpose]
  if (!row || !a?.enabled || !a.template || !a.language) return false
  // One message per purpose per call or booking, even if an event is published twice.
  const dup = refs.call_id ? q.get('SELECT 1 FROM whatsapp_messages WHERE user_id = ? AND purpose = ? AND call_id = ?', userId, purpose, refs.call_id)
    : refs.booking_id ? q.get("SELECT 1 FROM whatsapp_messages WHERE user_id = ? AND purpose = ? AND booking_id = ? AND created_at >= datetime('now', '-2 minutes')", userId, purpose, refs.booking_id) : null
  if (dup) return true
  await sendTemplate(userId, { to, template: a.template, language: a.language, variables: fill(a, ctx), purpose, ...refs }).catch((e) => console.warn('[whatsapp] automation failed:', clean((e as Error).message)))
  return true
}
/** Is a customer confirmation going out by WhatsApp for this user? (Then the plain SMS confirmation is skipped.) */
export function confirmsByWhatsApp(userId: string) {
  const a = settingsOf<WaSettings>(connected(userId, 'whatsapp')).appointment_confirmation
  return Boolean(a?.enabled && a.template)
}

onEvent('whatsapp-automations', async (userId, event, data) => {
  if (!connected(userId, 'whatsapp')) return
  if (event === 'call.completed') {
    const to = String(data.phone ?? '')
    if (!/^\+\d{8,15}$/.test(to) || ['No answer', 'Missed'].includes(String(data.outcome))) return
    const ctx: Ctx = { customer_name: String(data.customer_name ?? '') || 'there', business_name: businessName(userId), agent_name: String(data.agent_name ?? ''), summary: String(data.summary ?? ''), outcome: String(data.outcome ?? '') }
    await runAutomation(userId, 'call_summary', to, ctx, { call_id: String(data.call_id) })
    const f = settingsOf<WaSettings>(connected(userId, 'whatsapp')).follow_up
    if (f?.outcomes?.includes(String(data.outcome))) await runAutomation(userId, 'follow_up', to, ctx, { call_id: String(data.call_id) })
  }
  if (event === 'appointment.created' || event === 'appointment.rescheduled') {
    const b = q.get<{ id: string; name: string; phone: string; programme: string | null; date: string; time: string }>('SELECT * FROM bookings WHERE id = ? AND user_id = ?', String(data.booking_id), userId)
    if (!b) return
    await runAutomation(userId, 'appointment_confirmation', b.phone, { customer_name: b.name, business_name: businessName(userId), appointment_date: b.date, appointment_time: b.time, service: b.programme ?? 'appointment', reference: b.id.slice(-6).toUpperCase() }, { booking_id: b.id })
  }
})

/** Validated automation settings from the dashboard. */
export function saveWhatsAppSettings(userId: string, b: Record<string, unknown>) {
  const row = integrationOf(userId, 'whatsapp')
  if (!row) throw new ProviderError('Connect WhatsApp first.', 400)
  const patch: Record<string, Automation> = {}
  for (const p of PURPOSES) {
    const a = b[p] as Automation | undefined
    if (!a || typeof a !== 'object') continue
    patch[p] = {
      enabled: a.enabled === true, template: String(a.template ?? '').slice(0, 512), language: String(a.language ?? '').slice(0, 10),
      variables: (Array.isArray(a.variables) ? a.variables : []).map(String).filter((v) => (VARIABLES as readonly string[]).includes(v)).slice(0, 10),
      custom: String(a.custom ?? '').slice(0, 500), outcomes: (Array.isArray(a.outcomes) ? a.outcomes : []).map(String).slice(0, 12),
    }
  }
  saveSettings(row, patch)
}

/* ---------------- delivery receipts (public webhook, per user) ---------------- */
const RANK: Record<string, number> = { queued: 0, retrying: 0, sent: 1, delivered: 2, read: 3, failed: 4 }
/** GET: Meta's verification handshake. Returns the challenge only when the user's verify token matches. */
export function verifyHandshake(integrationId: string, mode: string, token: string, challenge: string) {
  const row = q.get<IntegrationRow>("SELECT * FROM user_integrations WHERE id = ? AND provider = 'whatsapp'", integrationId)
  const expected = settingsOf<WaSettings>(row ?? null).verify_token
  return row && mode === 'subscribe' && expected && safeEqual(token, expected) && /^[\w-]{1,100}$/.test(challenge) ? challenge : null
}
/** POST: status updates. The X-Hub-Signature-256 must match the user's app secret; replays are ignored. */
export function receiveStatuses(integrationId: string, raw: Buffer, signature: string) {
  const row = q.get<IntegrationRow>("SELECT * FROM user_integrations WHERE id = ? AND provider = 'whatsapp'", integrationId)
  const secret = credsOf<Creds>(row ?? null)?.app_secret
  if (!row || !secret) return 401
  if (!/^sha256=[a-f0-9]{64}$/.test(signature) || !safeEqual(signature, `sha256=${hmacHex(secret, raw.toString('utf8'))}`)) return 401
  if (!firstTime(`wa:${integrationId}:${raw.toString('utf8')}`)) return 200
  let body: { entry?: { changes?: { value?: { statuses?: { id: string; status: string; errors?: { title?: string; message?: string }[] }[] } }[] }[] }
  try { body = JSON.parse(raw.toString('utf8')) } catch { return 400 }
  for (const e of body.entry ?? []) for (const ch of e.changes ?? []) for (const st of ch.value?.statuses ?? []) {
    const m = q.get<{ id: string; status: string }>('SELECT id, status FROM whatsapp_messages WHERE wamid = ? AND user_id = ?', String(st.id), row.user_id)
    if (!m || !(st.status in RANK) || (RANK[st.status] <= RANK[m.status] && st.status !== 'failed')) continue
    const err = st.status === 'failed' ? clean(st.errors?.map((x) => x.message || x.title).filter(Boolean).join('; ') || 'WhatsApp could not deliver the message.') : null
    q.run("UPDATE whatsapp_messages SET status = ?, error = COALESCE(?, error), updated_at = datetime('now') WHERE id = ?", st.status, err, m.id)
  }
  return 200
}
