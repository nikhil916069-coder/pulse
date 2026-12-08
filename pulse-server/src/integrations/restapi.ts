// Pulse REST API for the user's own systems: API keys (hashed, shown once), scoped permissions, per-key rate limits
// and usage logs. Keys reach only the data of the user who created them.
import express, { type NextFunction, type Request, type Response } from 'express'
import { db, q, uid } from '../db.ts'
import { HttpError, wrap } from '../lib/http.ts'
import { readRecording } from '../lib/recorder.ts'
import { randomToken, sha256, toE164 } from './core.ts'
import { emit } from './events.ts'
import { emptyResult, importLead } from './leads.ts'

db.exec(`
CREATE TABLE IF NOT EXISTS user_api_keys (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key_name TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, key_prefix TEXT NOT NULL, permissions TEXT NOT NULL DEFAULT '[]',
  last_used_at TEXT, expires_at TEXT, revoked_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_keys_user ON user_api_keys(user_id);
CREATE TABLE IF NOT EXISTS api_usage_logs (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, key_id TEXT REFERENCES user_api_keys(id) ON DELETE SET NULL,
  method TEXT NOT NULL, path TEXT NOT NULL, status INTEGER NOT NULL, duration_ms INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_usage_user ON api_usage_logs(user_id, created_at);
`)

export const PERMISSIONS = ['calls:read', 'calls:write', 'leads:read', 'leads:write', 'appointments:read'] as const
export type Permission = (typeof PERMISSIONS)[number]
export const RATE_PER_MINUTE = 60
const MAX_KEYS = 10

/** Creates a key. The full key is returned once; only its SHA-256 hash and a short prefix are stored. */
export function createKey(userId: string, name: string, permissions: string[], days: number | null) {
  const n = name.trim().slice(0, 60)
  if (!n) throw new HttpError(400, 'Give the key a name, for example "Zapier" or "Website".')
  const perms = [...new Set(permissions)].filter((p): p is Permission => (PERMISSIONS as readonly string[]).includes(p))
  if (!perms.length) throw new HttpError(400, 'Choose at least one permission.')
  if (q.get<{ n: number }>("SELECT COUNT(*) n FROM user_api_keys WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > datetime('now'))", userId)!.n >= MAX_KEYS)
    throw new HttpError(400, `You can have up to ${MAX_KEYS} active keys. Revoke one you no longer use.`)
  const key = `pls_live_${randomToken(32)}`
  const id = uid('key')
  const expires = days ? new Date(Date.now() + days * 86400_000).toISOString().slice(0, 19).replace('T', ' ') : null
  q.run('INSERT INTO user_api_keys (id, user_id, key_name, key_hash, key_prefix, permissions, expires_at) VALUES (?,?,?,?,?,?,?)', id, userId, n, sha256(key), key.slice(0, 16), JSON.stringify(perms), expires)
  return { id, key, prefix: key.slice(0, 16), name: n, permissions: perms, expires_at: expires }
}
export const listKeys = (userId: string) => q.all('SELECT id, key_name, key_prefix, permissions, last_used_at, expires_at, revoked_at, created_at FROM user_api_keys WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', userId)
  .map((k) => ({ ...k, permissions: JSON.parse(String(k.permissions)) }))
export function revokeKey(userId: string, id: string) {
  const r = q.run("UPDATE user_api_keys SET revoked_at = datetime('now') WHERE id = ? AND user_id = ? AND revoked_at IS NULL", id, userId)
  if (!r.changes) throw new HttpError(404, 'Key not found or already revoked.')
}
export const usage = (userId: string) => ({
  recent: q.all('SELECT u.method, u.path, u.status, u.duration_ms, u.created_at, k.key_name FROM api_usage_logs u LEFT JOIN user_api_keys k ON k.id = u.key_id WHERE u.user_id = ? ORDER BY u.created_at DESC LIMIT 100', userId),
  today: q.get<{ n: number }>("SELECT COUNT(*) n FROM api_usage_logs WHERE user_id = ? AND created_at >= datetime('now', 'start of day')", userId)!.n,
  month: q.get<{ n: number }>("SELECT COUNT(*) n FROM api_usage_logs WHERE user_id = ? AND created_at >= datetime('now', '-30 days')", userId)!.n,
})

/* ---------------- /v1 ---------------- */
type KeyReq = Request & { apiUser?: string; apiKey?: { id: string; permissions: Permission[] } }
const windows = new Map<string, { n: number; t: number }>()
const failures = new Map<string, { n: number; t: number }>()

function authenticate(req: KeyReq, res: Response, next: NextFunction) {
  const ip = req.socket.remoteAddress ?? 'unknown'
  const f = failures.get(ip)
  if (f && Date.now() - f.t < 15 * 60_000 && f.n >= 20) return res.status(429).json({ error: 'Too many failed attempts. Try again later.' })
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '').trim() ?? ''
  const row = /^pls_live_[\w-]{40,}$/.test(token)
    ? q.get<{ id: string; user_id: string; permissions: string; expires_at: string | null; revoked_at: string | null; last_used_at: string | null }>('SELECT * FROM user_api_keys WHERE key_hash = ?', sha256(token)) : undefined
  if (!row || row.revoked_at || (row.expires_at && row.expires_at < new Date().toISOString().slice(0, 19).replace('T', ' '))) {
    failures.set(ip, f && Date.now() - f.t < 15 * 60_000 ? { n: f.n + 1, t: f.t } : { n: 1, t: Date.now() })
    return res.status(401).json({ error: row?.revoked_at ? 'This API key was revoked.' : row ? 'This API key has expired.' : 'Missing or invalid API key. Send it as: Authorization: Bearer pls_live_…' })
  }
  // Rate limit per key: fixed one-minute window.
  const now = Date.now(), w = windows.get(row.id)
  const cur = w && now - w.t < 60_000 ? { n: w.n + 1, t: w.t } : { n: 1, t: now }
  windows.set(row.id, cur)
  if (windows.size > 5000) for (const [k, v] of windows) if (now - v.t > 60_000) windows.delete(k)
  res.setHeader('X-RateLimit-Limit', String(RATE_PER_MINUTE))
  res.setHeader('X-RateLimit-Remaining', String(Math.max(0, RATE_PER_MINUTE - cur.n)))
  res.setHeader('X-RateLimit-Reset', String(Math.ceil((cur.t + 60_000) / 1000)))
  if (cur.n > RATE_PER_MINUTE) { res.setHeader('Retry-After', String(Math.ceil((cur.t + 60_000 - now) / 1000))); return res.status(429).json({ error: `Rate limit: ${RATE_PER_MINUTE} requests a minute per key.` }) }
  req.apiUser = row.user_id
  req.apiKey = { id: row.id, permissions: JSON.parse(row.permissions) }
  if (!row.last_used_at || Date.parse(`${row.last_used_at.replace(' ', 'T')}Z`) < now - 60_000) q.run("UPDATE user_api_keys SET last_used_at = datetime('now') WHERE id = ?", row.id)
  const t0 = now
  res.on('finish', () => {
    q.run('INSERT INTO api_usage_logs (id, user_id, key_id, method, path, status, duration_ms) VALUES (?,?,?,?,?,?,?)', uid('use'), row.user_id, row.id, req.method, req.path.slice(0, 200), res.statusCode, Date.now() - t0)
  })
  next()
}
const need = (p: Permission) => (req: KeyReq, res: Response, next: NextFunction) =>
  req.apiKey?.permissions.includes(p) ? next() : res.status(403).json({ error: `This key does not have the ${p} permission.` })
const me = (req: Request) => (req as KeyReq).apiUser!
const limit = (v: unknown, d = 50) => Math.min(200, Math.max(1, Math.round(Number(v) || d)))

export const v1 = express.Router()
v1.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next() })
v1.use(authenticate)

v1.get('/me', (req, res) => {
  const u = q.get<{ business: string }>('SELECT business FROM users WHERE id = ?', me(req))
  res.json({ business: u?.business ?? null, permissions: (req as KeyReq).apiKey!.permissions, rate_limit_per_minute: RATE_PER_MINUTE })
})

const CALL_FIELDS = "c.id, CASE WHEN c.direction LIKE '%inbound' THEN 'inbound' ELSE 'outbound' END direction, c.to_number phone, c.status, c.outcome, c.intent, c.summary, c.requirement, c.lead_score, c.duration_sec, c.agent_id, a.name agent_name, c.campaign_id, c.recording has_recording, c.created_at, c.ended_at"
v1.get('/calls', need('calls:read'), (req, res) => {
  const dir = req.query.direction === 'inbound' ? "AND c.direction = 'inbound'" : req.query.direction === 'outbound' ? "AND c.direction = 'outbound'" : "AND c.direction IN ('inbound','outbound')"
  const since = typeof req.query.since === 'string' && /^\d{4}-\d{2}-\d{2}/.test(req.query.since) ? req.query.since.slice(0, 19).replace('T', ' ') : '1970-01-01'
  res.json({ data: q.all(`SELECT ${CALL_FIELDS} FROM calls c LEFT JOIN agents a ON a.id = c.agent_id WHERE c.user_id = ? ${dir} AND c.created_at >= ? ORDER BY c.created_at DESC LIMIT ?`, me(req), since, limit(req.query.limit)) })
})
v1.get('/calls/:id', need('calls:read'), (req, res) => {
  const c = q.get<Record<string, unknown>>(`SELECT ${CALL_FIELDS}, c.transcript FROM calls c LEFT JOIN agents a ON a.id = c.agent_id WHERE c.id = ? AND c.user_id = ?`, String(req.params.id), me(req))
  if (!c) return res.status(404).json({ error: 'Call not found.' })
  res.json({ ...c, has_recording: Boolean(c.has_recording), transcript: JSON.parse(String(c.transcript)) })
})
v1.get('/calls/:id/recording', need('calls:read'), (req, res) => {
  const c = q.get('SELECT id FROM calls WHERE id = ? AND user_id = ?', String(req.params.id), me(req))
  const wav = c ? readRecording(String(req.params.id)) : null
  if (!wav) return res.status(404).json({ error: 'No recording for this call.' })
  res.type('audio/wav').send(wav)
})
v1.post('/calls', need('calls:write'), wrap(async (req, res) => {
  // Starting a call costs money, so it needs the explicit calls:write permission and a paid account.
  const { createCall, cannotDial } = await import('../lib/calls.ts')
  const { isPaid } = await import('../routes/api.ts')
  const userId = me(req)
  if (!isPaid(userId)) throw new HttpError(402, 'Calling by phone is part of the paid plans.')
  const agent = q.get<{ id: string }>('SELECT id FROM agents WHERE id = ? AND user_id = ?', String(req.body?.agent_id ?? ''), userId)
  if (!agent) throw new HttpError(400, 'agent_id must be one of your agents.')
  const lead = req.body?.lead_id ? q.get<{ id: string; phone: string }>('SELECT id, phone FROM crm_leads WHERE id = ? AND user_id = ?', String(req.body.lead_id), userId) : null
  const phone = lead?.phone ?? toE164(req.body?.phone, '91')
  if (!phone) throw new HttpError(400, 'Send lead_id, or phone in international format (+919876543210).')
  const busy = cannotDial(userId); if (busy) throw new HttpError(429, busy)
  const id = await createCall({ userId, agentId: agent.id, to: phone })
  if (lead) q.run("UPDATE crm_leads SET last_call_id = ?, stage = CASE WHEN stage = 'New' THEN 'Contacted' ELSE stage END, updated_at = datetime('now') WHERE id = ? AND user_id = ?", id, lead.id, userId)
  res.status(202).json({ id, status: 'dialing' })
}))

const LEAD_FIELDS = 'id, name, phone, email, company, source, stage, value, notes, last_call_id, last_outcome, created_at, updated_at'
v1.get('/leads', need('leads:read'), (req, res) => {
  const stage = typeof req.query.stage === 'string' ? req.query.stage.slice(0, 40) : null
  res.json({ data: q.all(`SELECT ${LEAD_FIELDS} FROM crm_leads WHERE user_id = ? ${stage ? 'AND stage = ?' : ''} ORDER BY updated_at DESC LIMIT ?`, ...(stage ? [me(req), stage, limit(req.query.limit)] : [me(req), limit(req.query.limit)])) })
})
v1.get('/leads/:id', need('leads:read'), (req, res) => {
  const l = q.get(`SELECT ${LEAD_FIELDS} FROM crm_leads WHERE id = ? AND user_id = ?`, String(req.params.id), me(req))
  return l ? res.json(l) : res.status(404).json({ error: 'Lead not found.' })
})
v1.post('/leads', need('leads:write'), (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>
  const phone = toE164(b.phone, String(b.country_code ?? '91').replace(/\D/g, '') || '91')
  if (!phone) return res.status(400).json({ error: 'phone is required, in international format (+919876543210).' })
  const dup = q.get<{ id: string }>('SELECT id FROM crm_leads WHERE user_id = ? AND phone = ?', me(req), phone)
  if (dup) return res.status(409).json({ error: 'A lead with this phone number already exists.', id: dup.id })
  const r = emptyResult()
  importLead(me(req), { name: b.name, phone, email: b.email, company: b.company, notes: b.notes, value: b.value }, String(b.source ?? 'API').slice(0, 40) || 'API', '91', new Set(), r)
  if (!r.added) return res.status(400).json({ error: r.errors[0] ?? 'Lead not created.' })
  res.status(201).json(q.get(`SELECT ${LEAD_FIELDS} FROM crm_leads WHERE user_id = ? AND phone = ?`, me(req), phone))
})
const STAGES = ['New', 'Contacted', 'Qualified', 'Meeting booked', 'Won', 'Lost']
v1.patch('/leads/:id', need('leads:write'), (req, res) => {
  const l = q.get<Record<string, unknown>>('SELECT * FROM crm_leads WHERE id = ? AND user_id = ?', String(req.params.id), me(req))
  if (!l) return res.status(404).json({ error: 'Lead not found.' })
  const b = (req.body ?? {}) as Record<string, unknown>
  if (b.stage !== undefined && !STAGES.includes(String(b.stage))) return res.status(400).json({ error: `stage must be one of: ${STAGES.join(', ')}.` })
  const email = b.email === undefined ? l.email : String(b.email || '').slice(0, 160) || null
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) return res.status(400).json({ error: 'email is not valid.' })
  q.run("UPDATE crm_leads SET name = ?, email = ?, company = ?, stage = ?, notes = ?, value = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?",
    b.name === undefined ? String(l.name) : String(b.name).slice(0, 100) || String(l.name), email as string | null,
    b.company === undefined ? (l.company as string | null) : String(b.company).slice(0, 120) || null, b.stage === undefined ? String(l.stage) : String(b.stage),
    b.notes === undefined ? String(l.notes) : String(b.notes).slice(0, 4000), b.value === undefined ? Number(l.value) : Math.max(0, Math.round(Number(b.value) || 0)), String(l.id), me(req))
  emit(me(req), 'lead.updated', { lead_id: l.id, changes: Object.keys(b).filter((k) => ['name', 'email', 'company', 'stage', 'notes', 'value'].includes(k)) })
  res.json(q.get(`SELECT ${LEAD_FIELDS} FROM crm_leads WHERE id = ?`, String(l.id)))
})
v1.get('/appointments', need('appointments:read'), (req, res) => {
  const from = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? req.query.from : '0000-00-00'
  res.json({ data: q.all('SELECT id, call_id, name, phone, programme service, date, time, address, status, created_at FROM bookings WHERE user_id = ? AND date >= ? ORDER BY date, time LIMIT ?', me(req), from, limit(req.query.limit, 100)) })
})
v1.use((_req: Request, res: Response) => res.status(404).json({ error: 'Not found. See the API reference in Integrations.' }))
