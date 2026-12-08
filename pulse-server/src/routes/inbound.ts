// Incoming calls for the signed-in business: dashboard numbers, its phone numbers, knowledge base, services,
// follow-up requests and alerts. Mounted inside /api after sign-in; every query is scoped to the account.
import { Router } from 'express'
import { q, uid } from '../db.ts'
import type { AuthedRequest } from '../lib/auth.ts'
import { HttpError, fields, wrap } from '../lib/http.ts'
import { businessProfile } from '../lib/business.ts'
import { REQUEST_KINDS } from '../lib/inbound.ts'

export const inboundApi = Router()
const me = (req: unknown) => (req as AuthedRequest).userId!
const sinceOf = (r: unknown) => (r === '7d' ? '-7 days' : r === '90d' ? '-90 days' : '-30 days')

/* ---------- dashboard ---------- */
inboundApi.get('/inbound/summary', wrap((req, res) => {
  const userId = me(req), since = sinceOf(req.query.range)
  const s = q.get<Record<string, number | null>>(`SELECT COUNT(*) total,
      SUM(CASE WHEN outcome IS NOT NULL AND outcome != 'Missed' THEN 1 ELSE 0 END) answered,
      SUM(CASE WHEN outcome = 'Missed' OR status IN ('failed','busy','no-answer','canceled') THEN 1 ELSE 0 END) missed,
      SUM(CASE WHEN outcome IN ('Resolved','Booked') AND human_needed = 0 THEN 1 ELSE 0 END) ai_resolved,
      SUM(CASE WHEN transferred IN (1,2) THEN 1 ELSE 0 END) transferred,
      SUM(duration_sec) seconds
    FROM calls WHERE user_id = ? AND direction = 'inbound' AND created_at >= datetime('now', ?)`, userId, since)!
  // New enquiries: callers whose first call to this business falls in the period.
  const newCallers = q.get<{ n: number }>(`SELECT COUNT(*) n FROM (SELECT to_number, MIN(created_at) first FROM calls
      WHERE user_id = ? AND direction = 'inbound' AND to_number LIKE '+%' GROUP BY to_number) WHERE first >= datetime('now', ?)`, userId, since)!.n
  const bookings = q.get<{ n: number }>(`SELECT COUNT(*) n FROM bookings b JOIN calls c ON c.id = b.call_id
      WHERE b.user_id = ? AND c.direction = 'inbound' AND b.created_at >= datetime('now', ?)`, userId, since)!.n
  const reqs = q.all<{ kind: string; n: number }>("SELECT kind, COUNT(*) n FROM support_requests WHERE user_id = ? AND created_at >= datetime('now', ?) GROUP BY kind", userId, since)
  const count = (k: string) => reqs.find((r) => r.kind === k)?.n ?? 0
  res.json({
    totalCalls: s.total ?? 0, answered: s.answered ?? 0, missed: s.missed ?? 0, aiResolved: s.ai_resolved ?? 0, transferred: s.transferred ?? 0,
    totalSeconds: s.seconds ?? 0, newEnquiries: newCallers, newBookings: bookings, complaints: count('complaint'), callbacks: count('callback'),
    openRequests: q.get<{ n: number }>("SELECT COUNT(*) n FROM support_requests WHERE user_id = ? AND status = 'open'", userId)!.n,
  })
}))
inboundApi.get('/inbound/calls', wrap((req, res) => {
  res.json(q.all(`SELECT c.id, c.to_number, c.business_number, c.status, c.outcome, c.intent, c.summary, c.requirement, c.human_needed, c.transferred,
      c.duration_sec, c.recording, c.created_at, a.name AS agent_name,
      (SELECT name FROM crm_leads l WHERE l.user_id = c.user_id AND l.phone = c.to_number LIMIT 1) AS lead_name
    FROM calls c LEFT JOIN agents a ON a.id = c.agent_id WHERE c.user_id = ? AND c.direction = 'inbound' ORDER BY c.created_at DESC LIMIT 100`, me(req)))
}))

/* ---------- business phone numbers (assigned by an admin; the owner picks the agent) ---------- */
inboundApi.get('/inbound/numbers', wrap((req, res) => {
  res.json(q.all(`SELECT n.id, n.number, n.label, n.provider, n.active, n.agent_id, a.name AS agent_name, a.engine AS agent_engine, a.transfer_number IS NOT NULL AS can_transfer
    FROM phone_numbers n LEFT JOIN agents a ON a.id = n.agent_id AND a.user_id = n.user_id WHERE n.user_id = ? ORDER BY n.created_at`, me(req)))
}))
inboundApi.put('/inbound/numbers/:id', wrap((req, res) => {
  const agentId = String(req.body?.agentId ?? '')
  if (agentId && !q.get('SELECT 1 FROM agents WHERE id = ? AND user_id = ?', agentId, me(req))) throw new HttpError(400, 'Choose one of your agents.')
  const r = q.run('UPDATE phone_numbers SET agent_id = ? WHERE id = ? AND user_id = ?', agentId || null, String(req.params.id), me(req))
  if (!r.changes) throw new HttpError(404, 'Number not found.')
  res.json({ ok: true })
}))

// A business without a number asks for one; the admin sees it with the upgrade requests and assigns a number.
inboundApi.get('/inbound/number-request', wrap((req, res) => {
  res.json(q.get("SELECT id, message, created_at FROM upgrade_requests WHERE user_id = ? AND plan = 'phone-number' AND status = 'open' ORDER BY created_at DESC LIMIT 1", me(req)) ?? null)
}))
inboundApi.post('/inbound/number-request', wrap((req, res) => {
  const f = fields(req.body, { message: { max: 500 } })
  if (q.get("SELECT 1 FROM upgrade_requests WHERE user_id = ? AND plan = 'phone-number' AND status = 'open'", me(req))) throw new HttpError(409, 'Your request is already with our team. We will contact you shortly.')
  if (q.get<{ n: number }>("SELECT COUNT(*) n FROM upgrade_requests WHERE user_id = ? AND plan = 'phone-number' AND created_at >= datetime('now', '-1 day')", me(req))!.n >= 3) throw new HttpError(429, 'Too many requests today. Try again tomorrow.')
  q.run('INSERT INTO upgrade_requests (id, user_id, plan, message) VALUES (?,?,?,?)', uid('upg'), me(req), 'phone-number', f.message || 'Please connect a business phone number for incoming calls.')
  res.status(201).json({ ok: true })
}))

/* ---------- knowledge base ---------- */
const profileRules = {
  about: { max: 4000 }, greeting: { max: 300 }, hours: { max: 800 }, locations: { max: 2000 }, contact: { max: 800 },
  policies: { max: 6000 }, faq: { max: 10000 }, booking_info: { max: 2000 },
}
inboundApi.get('/business', wrap((req, res) => res.json(businessProfile(me(req)))))
inboundApi.put('/business', wrap((req, res) => {
  const f = fields(req.body, profileRules)
  const b = (req.body ?? {}) as Record<string, unknown>
  const int = (k: string, min: number, max: number, dflt: number) => { const n = Math.round(Number(b[k] ?? dflt)); if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${k} must be between ${min} and ${max}.`); return n }
  const days = Array.isArray(b.open_days) ? b.open_days : String(b.open_days ?? '').split(',')
  const openDays = [...new Set(days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort().join(',')
  const open = int('open_hour', 0, 23, 10), close = int('close_hour', 1, 24, 19)
  if (close <= open) throw new HttpError(400, 'Closing time must be after opening time.')
  const slot = int('slot_minutes', 10, 240, 30), capacity = int('slot_capacity', 1, 50, 1)
  q.run(`INSERT INTO business_profiles (user_id, about, greeting, hours, locations, contact, policies, faq, booking_info, open_days, open_hour, close_hour, slot_minutes, slot_capacity, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET about=excluded.about, greeting=excluded.greeting, hours=excluded.hours, locations=excluded.locations, contact=excluded.contact,
      policies=excluded.policies, faq=excluded.faq, booking_info=excluded.booking_info, open_days=excluded.open_days, open_hour=excluded.open_hour,
      close_hour=excluded.close_hour, slot_minutes=excluded.slot_minutes, slot_capacity=excluded.slot_capacity, updated_at=excluded.updated_at`,
    me(req), f.about, f.greeting, f.hours, f.locations, f.contact, f.policies, f.faq, f.booking_info, openDays, open, close, slot, capacity)
  res.json(businessProfile(me(req)))
}))

/* ---------- services and prices ---------- */
const serviceRules = { name: { required: true, max: 120 }, description: { max: 1000 }, price: { max: 120 }, duration_min: { max: 4 } }
const duration = (v: string) => { if (!v) return null; const n = Math.round(Number(v)); if (!Number.isFinite(n) || n < 1 || n > 1440) throw new HttpError(400, 'Duration must be 1 to 1440 minutes.'); return n }
inboundApi.get('/services', wrap((req, res) => res.json(q.all('SELECT * FROM services WHERE user_id = ? ORDER BY active DESC, name', me(req)))))
inboundApi.post('/services', wrap((req, res) => {
  if (q.get<{ n: number }>('SELECT COUNT(*) n FROM services WHERE user_id = ?', me(req))!.n >= 100) throw new HttpError(400, 'Up to 100 services.')
  const f = fields(req.body, serviceRules)
  const id = uid('svc')
  q.run('INSERT INTO services (id, user_id, name, description, price, duration_min) VALUES (?,?,?,?,?,?)', id, me(req), f.name, f.description, f.price, duration(f.duration_min))
  res.status(201).json(q.get('SELECT * FROM services WHERE id = ?', id))
}))
inboundApi.put('/services/:id', wrap((req, res) => {
  const old = q.get<Record<string, unknown>>('SELECT * FROM services WHERE id = ? AND user_id = ?', String(req.params.id), me(req))
  if (!old) throw new HttpError(404, 'Service not found.')
  const f = fields({ ...old, ...req.body }, serviceRules)
  const active = req.body?.active === undefined ? Number(old.active) : req.body.active ? 1 : 0
  q.run('UPDATE services SET name = ?, description = ?, price = ?, duration_min = ?, active = ? WHERE id = ?', f.name, f.description, f.price, duration(f.duration_min), active, String(old.id))
  res.json(q.get('SELECT * FROM services WHERE id = ?', String(old.id)))
}))
inboundApi.delete('/services/:id', wrap((req, res) => {
  const r = q.run('DELETE FROM services WHERE id = ? AND user_id = ?', String(req.params.id), me(req))
  if (!r.changes) throw new HttpError(404, 'Service not found.')
  res.status(204).end()
}))

/* ---------- follow-up requests (callbacks, complaints...) ---------- */
inboundApi.get('/requests', wrap((req, res) => {
  const status = req.query.status === 'done' ? 'done' : req.query.status === 'all' ? null : 'open'
  res.json(q.all(`SELECT * FROM support_requests WHERE user_id = ? ${status ? 'AND status = ?' : ''} ORDER BY created_at DESC LIMIT 300`, ...(status ? [me(req), status] : [me(req)])))
}))
inboundApi.patch('/requests/:id', wrap((req, res) => {
  const status = String(req.body?.status ?? '')
  if (!['open', 'done'].includes(status)) throw new HttpError(400, 'status must be open or done.')
  const r = q.run('UPDATE support_requests SET status = ? WHERE id = ? AND user_id = ?', status, String(req.params.id), me(req))
  if (!r.changes) throw new HttpError(404, 'Request not found.')
  res.json({ ok: true })
}))
export const requestKinds = REQUEST_KINDS

/* ---------- alerts ---------- */
inboundApi.get('/notifications', wrap((req, res) => {
  res.json({
    unread: q.get<{ n: number }>('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read = 0', me(req))!.n,
    items: q.all('SELECT id, kind, title, body, link, read, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', me(req)),
  })
}))
inboundApi.post('/notifications/read', wrap((req, res) => {
  q.run('UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0', me(req))
  res.json({ ok: true })
}))
