// Admin API (/api/admin): the whole platform at a glance. Only accounts with role 'admin' can use it.
import { Router, type NextFunction, type Response } from 'express'
import { config } from '../config.ts'
import { q, uid } from '../db.ts'
import { adminPasswordMatches, requireAuth, signAdminToken, verifyAdminToken, type AuthedRequest } from '../lib/auth.ts'
import { HttpError, fields, wrap } from '../lib/http.ts'
import { checkAdminPassword, clientIp } from '../lib/guard.ts'
import { readRecording } from '../lib/recorder.ts'
import { RATES, RATE_LABELS, SARVAM_CREDITS_BOUGHT, USD_INR } from '../lib/usage.ts'
import { cannotDial, createCall, ensureLead, finishCall } from '../lib/calls.ts'
import { endLiveCall } from '../lib/voicebridge.ts'
import { hangupPlivoCall } from '../lib/plivo.ts'
import { hangupTwilioCall } from '../lib/twilio.ts'
import { providerList } from '../lib/telephony.ts'
import { toE164 } from '../integrations/core.ts'

export const admin = Router()
admin.use(requireAuth)
admin.use((req: AuthedRequest, _res: Response, next: NextFunction) => {
  const u = q.get<{ role: string }>('SELECT role FROM users WHERE id = ?', req.userId!)
  if (u?.role !== 'admin') return next(new HttpError(403, 'Admins only.'))
  next()
})

/* ---------- second lock: the admin password from .env ---------- */
admin.post('/unlock', wrap((req: AuthedRequest, res) => {
  if (!process.env.ADMIN_PASSWORD) throw new HttpError(503, 'Admin login is not set up on this server.')
  checkAdminPassword(`unlock:${req.userId}`, req.body?.password, { global: false })
  res.json({ adminToken: signAdminToken(req.userId!), hours: 8 })
}))
admin.use((req: AuthedRequest, res: Response, next: NextFunction) => {
  const t = String(req.headers['x-admin-token'] ?? '')
  if (!process.env.ADMIN_PASSWORD) return res.status(403).json({ error: 'Admin login is not set up on this server.', code: 'admin_unset' })
  if (!t || !verifyAdminToken(t, req.userId!)) return res.status(403).json({ error: 'Enter the admin password to open the admin panel.', code: 'admin_locked' })
  next()
})

const PLAN_PRICE: Record<string, number> = { starter: 2999, pro: 9999, business: 24999, enterprise: 0 }
const sinceOf = (r: unknown) => (r === '7d' ? '-7 days' : r === '90d' ? '-90 days' : r === 'all' ? '-100 years' : '-30 days')

/* ---------- overview: money first ---------- */
admin.get('/overview', wrap((req, res) => {
  const since = sinceOf(req.query.range)
  const one = <T>(sql: string, ...p: (string | number)[]) => q.get<T>(sql, ...p)!
  const users = one<{ total: number; paying: number; active7: number; new30: number }>(`SELECT COUNT(*) total,
      SUM(CASE WHEN subscription != 'free' AND role != 'admin' THEN 1 ELSE 0 END) paying,
      SUM(CASE WHEN last_seen >= datetime('now','-7 days') THEN 1 ELSE 0 END) active7,
      SUM(CASE WHEN created_at >= datetime('now','-30 days') THEN 1 ELSE 0 END) new30 FROM users`)
  const calls = one<{ total: number; secs: number; live: number; recorded: number; booked: number }>(`SELECT COUNT(*) total, COALESCE(SUM(duration_sec),0) secs,
      SUM(CASE WHEN status = 'in-progress' THEN 1 ELSE 0 END) live, SUM(recording) recorded,
      SUM(CASE WHEN outcome = 'Booked' THEN 1 ELSE 0 END) booked FROM calls WHERE created_at >= datetime('now', ?)`, since)
  const spend = one<{ total: number }>("SELECT COALESCE(SUM(cost_inr),0) total FROM usage_events WHERE created_at >= datetime('now', ?)", since)
  const revenue = one<{ total: number }>("SELECT COALESCE(SUM(amount_inr),0) total FROM payments WHERE created_at >= datetime('now', ?)", since)
  const mrr = q.all<{ subscription: string; n: number }>("SELECT subscription, COUNT(*) n FROM users WHERE subscription != 'free' AND role != 'admin' GROUP BY subscription")
    .reduce((s, r) => s + (PLAN_PRICE[r.subscription] ?? 0) * r.n, 0)
  const agents = one<{ total: number; active: number; working: number }>(`SELECT COUNT(*) total, SUM(active) active,
      (SELECT COUNT(DISTINCT agent_id) FROM calls WHERE created_at >= datetime('now','-7 days')) working FROM agents`)
  const byProvider = q.all("SELECT kind, provider, SUM(units) units, SUM(units_out) units_out, MAX(unit) unit, ROUND(SUM(cost_inr), 2) cost, COUNT(*) n FROM usage_events WHERE created_at >= datetime('now', ?) GROUP BY kind, provider ORDER BY cost DESC", since)
  const daily = q.all(`WITH days AS (SELECT date('now', '-' || n || ' days') d FROM (WITH RECURSIVE c(n) AS (SELECT 0 UNION ALL SELECT n+1 FROM c WHERE n < 29) SELECT n FROM c))
    SELECT d AS day,
      (SELECT COUNT(*) FROM calls WHERE date(created_at) = d) calls,
      (SELECT COALESCE(SUM(duration_sec),0) FROM calls WHERE date(created_at) = d) secs,
      (SELECT ROUND(COALESCE(SUM(cost_inr),0), 2) FROM usage_events WHERE date(created_at) = d) spend,
      (SELECT COALESCE(SUM(amount_inr),0) FROM payments WHERE date(created_at) = d) revenue
    FROM days ORDER BY d`)
  const topUsers = q.all(`SELECT u.id, u.name, u.business, u.subscription, ROUND(COALESCE(SUM(e.cost_inr),0),2) cost,
      (SELECT COALESCE(SUM(duration_sec),0) FROM calls WHERE user_id = u.id AND created_at >= datetime('now', ?)) secs,
      (SELECT COALESCE(SUM(amount_inr),0) FROM payments WHERE user_id = u.id AND created_at >= datetime('now', ?)) revenue
    FROM users u LEFT JOIN usage_events e ON e.user_id = u.id AND e.created_at >= datetime('now', ?) GROUP BY u.id ORDER BY cost DESC LIMIT 8`, since, since, since)
  const openRequests = one<{ n: number }>("SELECT COUNT(*) n FROM upgrade_requests WHERE status = 'open'").n
  const minutes = calls.secs / 60
  // Credits: Sarvam bills 1 credit per rupee. Lifetime totals, so the balance left matches what was bought.
  const sarvamAll = one<{ total: number }>("SELECT COALESCE(SUM(cost_inr),0) total FROM usage_events WHERE provider = 'sarvam'").total
  const sarvamRange = one<{ total: number }>("SELECT COALESCE(SUM(cost_inr),0) total FROM usage_events WHERE provider = 'sarvam' AND created_at >= datetime('now', ?)", since).total
  const geminiRange = one<{ total: number; tin: number; tout: number }>("SELECT COALESCE(SUM(cost_inr),0) total, COALESCE(SUM(units),0) tin, COALESCE(SUM(units_out),0) tout FROM usage_events WHERE provider = 'gemini' AND created_at >= datetime('now', ?)", since)
  const phoneRange = one<{ total: number }>("SELECT COALESCE(SUM(cost_inr),0) total FROM usage_events WHERE kind = 'telephony' AND created_at >= datetime('now', ?)", since).total
  const outcomes = q.all("SELECT COALESCE(outcome, 'In progress') outcome, COUNT(*) n FROM calls WHERE created_at >= datetime('now', ?) GROUP BY 1 ORDER BY n DESC", since)
  const free = one<{ calls: number; cost: number }>(`SELECT COUNT(DISTINCT c.id) calls, COALESCE((SELECT SUM(e.cost_inr) FROM usage_events e JOIN users u2 ON u2.id = e.user_id WHERE u2.subscription = 'free' AND u2.role != 'admin' AND e.created_at >= datetime('now', ?)),0) cost
    FROM calls c JOIN users u ON u.id = c.user_id WHERE u.subscription = 'free' AND u.role != 'admin' AND c.created_at >= datetime('now', ?)`, since, since)
  const credits = {
    sarvamUsed: +sarvamRange.toFixed(2), sarvamUsedAll: +sarvamAll.toFixed(2), bought: SARVAM_CREDITS_BOUGHT,
    left: SARVAM_CREDITS_BOUGHT ? +(SARVAM_CREDITS_BOUGHT - sarvamAll).toFixed(2) : null,
    geminiInr: +geminiRange.total.toFixed(2), geminiUsd: +(geminiRange.total / USD_INR).toFixed(3), geminiTokensIn: geminiRange.tin, geminiTokensOut: geminiRange.tout,
    phoneInr: +phoneRange.toFixed(2), usdInr: USD_INR,
  }
  res.json({
    users, calls: { ...calls, minutes: +minutes.toFixed(1) }, agents, openRequests, mrr,
    money: { spend: +spend.total.toFixed(2), revenue: revenue.total, profit: +(revenue.total - spend.total).toFixed(2), costPerMinute: minutes ? +(spend.total / minutes).toFixed(2) : 0 },
    byProvider, daily, topUsers, credits, outcomes, free: { calls: free.calls, cost: +free.cost.toFixed(2) },
    rates: Object.entries(RATES).map(([k, v]) => ({ key: k, label: RATE_LABELS[k as keyof typeof RATES], value: v })),
  })
}))

/* ---------- users ---------- */
admin.get('/users', wrap((_req, res) => {
  res.json(q.all(`SELECT u.id, u.name, u.email, u.business, u.role, u.subscription, u.paid_until, u.created_at, u.last_seen,
      (SELECT COUNT(*) FROM agents WHERE user_id = u.id) agents,
      (SELECT COUNT(*) FROM calls WHERE user_id = u.id) calls,
      (SELECT COALESCE(SUM(duration_sec),0) FROM calls WHERE user_id = u.id) secs,
      (SELECT COUNT(*) FROM crm_leads WHERE user_id = u.id) leads,
      (SELECT ROUND(COALESCE(SUM(cost_inr),0),2) FROM usage_events WHERE user_id = u.id) cost,
      (SELECT COALESCE(SUM(amount_inr),0) FROM payments WHERE user_id = u.id) paid,
      (SELECT plan FROM upgrade_requests WHERE user_id = u.id AND status = 'open' LIMIT 1) requested
    FROM users u ORDER BY u.created_at DESC LIMIT 1000`))
}))
/** Activate or change a subscription. A payment line is recorded when an amount is given. */
admin.post('/users/:id/subscription', wrap((req: AuthedRequest, res) => {
  const f = fields(req.body, { plan: { required: true, oneOf: ['free', 'standard', 'premium', 'custom', 'starter', 'pro', 'business', 'enterprise'] }, months: { max: 3 }, amount: { max: 9 }, note: { max: 300 } })
  const id = String(req.params.id)
  if (!q.get('SELECT 1 FROM users WHERE id = ?', id)) throw new HttpError(404, 'User not found.')
  if (f.plan === 'free') {
    q.run("UPDATE users SET subscription = 'free', paid_until = NULL WHERE id = ?", id)
  } else {
    const months = Math.min(36, Math.max(1, Number(f.months || 1) | 0))
    const amount = Math.max(0, Number(f.amount || 0) | 0)
    q.run(`UPDATE users SET subscription = ?, plan = ?, paid_until = datetime(CASE WHEN paid_until > datetime('now') THEN paid_until ELSE datetime('now') END, '+' || ? || ' months') WHERE id = ?`, f.plan, f.plan, months, id)
    if (amount) q.run('INSERT INTO payments (id, user_id, amount_inr, plan, months, note, created_by) VALUES (?,?,?,?,?,?,?)', uid('pay'), id, amount, f.plan, months, f.note || null, req.userId!)
    q.run("UPDATE upgrade_requests SET status = 'done' WHERE user_id = ? AND status = 'open' AND plan != 'phone-number'", id)
  }
  res.json(q.get('SELECT id, subscription, paid_until FROM users WHERE id = ?', id))
}))
admin.post('/users/:id/role', wrap((req: AuthedRequest, res) => {
  const role = String(req.body?.role ?? '')
  if (!['user', 'admin'].includes(role)) throw new HttpError(400, 'role must be user or admin.')
  if (String(req.params.id) === req.userId && role !== 'admin') throw new HttpError(400, 'You cannot remove your own admin access.')
  q.run('UPDATE users SET role = ? WHERE id = ?', role, String(req.params.id))
  res.json({ ok: true })
}))
admin.get('/requests', wrap((_req, res) => {
  res.json(q.all(`SELECT r.*, u.name, u.email, u.business FROM upgrade_requests r JOIN users u ON u.id = r.user_id ORDER BY r.status = 'open' DESC, r.created_at DESC LIMIT 200`))
}))
admin.post('/requests/:id/close', wrap((req, res) => { q.run("UPDATE upgrade_requests SET status = 'closed' WHERE id = ?", String(req.params.id)); res.json({ ok: true }) }))
admin.get('/payments', wrap((_req, res) => {
  res.json(q.all('SELECT p.*, u.name, u.email, u.business FROM payments p JOIN users u ON u.id = p.user_id ORDER BY p.created_at DESC LIMIT 500'))
}))

/* ---------- calls and agents across all accounts ---------- */
/** All calls with filters: range, outcome, account, agent, kind (web test or phone) and a search on number or summary. */
admin.get('/calls', wrap((req, res) => {
  const where: string[] = ["c.created_at >= datetime('now', ?)"], p: (string | number)[] = [sinceOf(req.query.range)]
  const outcome = String(req.query.outcome ?? '')
  if (outcome === 'interested') where.push("c.outcome IN ('Booked','Qualified')")
  else if (outcome === 'none') where.push('c.outcome IS NULL')
  else if (outcome) { where.push('c.outcome = ?'); p.push(outcome) }
  if (req.query.user) { where.push('c.user_id = ?'); p.push(String(req.query.user)) }
  if (req.query.agent) { where.push('c.agent_id = ?'); p.push(String(req.query.agent)) }
  if (req.query.kind === 'web') where.push("c.provider = 'web'")
  else if (req.query.kind === 'phone') where.push("c.provider IN ('twilio','exotel','plivo')")
  const term = String(req.query.q ?? '').trim().slice(0, 80)
  if (term) { where.push('(c.to_number LIKE ? OR c.summary LIKE ? OR u.name LIKE ? OR u.business LIKE ?)'); p.push(...Array(4).fill(`%${term}%`)) }
  const w = where.join(' AND ')
  const from = 'FROM calls c LEFT JOIN users u ON u.id = c.user_id LEFT JOIN agents a ON a.id = c.agent_id'
  const rows = q.all(`SELECT c.id, c.user_id, u.name AS user_name, u.business, u.subscription, a.name AS agent_name, c.direction, c.to_number, c.provider, c.status, c.outcome,
      c.summary, c.lead_score, c.duration_sec, c.recording, c.engines, c.created_at,
      (SELECT ROUND(COALESCE(SUM(cost_inr),0),2) FROM usage_events WHERE call_id = c.id) cost
    ${from} WHERE ${w} ORDER BY c.created_at DESC LIMIT 500`, ...p)
  const stats = q.get(`SELECT COUNT(*) total, COUNT(DISTINCT c.user_id) accounts,
      SUM(CASE WHEN c.outcome IN ('Booked','Qualified') THEN 1 ELSE 0 END) interested,
      SUM(CASE WHEN c.outcome = 'Booked' THEN 1 ELSE 0 END) booked, SUM(CASE WHEN c.outcome = 'Qualified' THEN 1 ELSE 0 END) qualified,
      SUM(CASE WHEN c.outcome = 'Callback' THEN 1 ELSE 0 END) callback, SUM(CASE WHEN c.outcome = 'Not interested' THEN 1 ELSE 0 END) not_interested,
      SUM(CASE WHEN c.outcome = 'No answer' THEN 1 ELSE 0 END) no_answer, COALESCE(SUM(c.duration_sec),0) secs,
      (SELECT ROUND(COALESCE(SUM(e.cost_inr),0),2) FROM usage_events e WHERE e.call_id IN (SELECT c.id ${from} WHERE ${w})) cost
    ${from} WHERE ${w}`, ...p, ...p)
  const users = q.all("SELECT DISTINCT u.id, u.name, u.business FROM users u JOIN calls c ON c.user_id = u.id ORDER BY u.name LIMIT 500")
  const agents = q.all('SELECT DISTINCT a.id, a.name, u.business FROM agents a JOIN calls c ON c.agent_id = a.id LEFT JOIN users u ON u.id = a.user_id ORDER BY a.name LIMIT 500')
  res.json({ rows, stats, users, agents })
}))
admin.get('/calls/:id', wrap((req, res) => {
  const row = q.get<Record<string, unknown>>(`SELECT c.*, u.name AS user_name, u.business, a.name AS agent_name FROM calls c
    LEFT JOIN users u ON u.id = c.user_id LEFT JOIN agents a ON a.id = c.agent_id WHERE c.id = ?`, String(req.params.id))
  if (!row) throw new HttpError(404, 'Call not found.')
  const usage = q.all('SELECT kind, provider, units, units_out, exact, unit, cost_inr FROM usage_events WHERE call_id = ? ORDER BY cost_inr DESC', String(req.params.id))
  res.json({ ...row, transcript: JSON.parse(String(row.transcript)), usage })
}))
admin.get('/calls/:id/recording', wrap((req, res) => {
  const wav = readRecording(String(req.params.id))
  if (!wav) throw new HttpError(404, 'No recording for this call.')
  res.setHeader('Cache-Control', 'private, no-store')
  res.type('audio/wav').send(wav)
}))
admin.get('/agents', wrap((_req, res) => {
  res.json(q.all(`SELECT a.id, a.name, a.engine, a.voice, a.language, a.objective, a.active, a.created_at, u.name AS user_name, u.business,
      (SELECT COUNT(*) FROM calls WHERE agent_id = a.id) calls,
      (SELECT COALESCE(SUM(duration_sec),0) FROM calls WHERE agent_id = a.id) secs,
      (SELECT MAX(created_at) FROM calls WHERE agent_id = a.id) last_call,
      (SELECT ROUND(COALESCE(SUM(e.cost_inr),0),2) FROM usage_events e JOIN calls c ON c.id = e.call_id WHERE c.agent_id = a.id) cost
    FROM agents a LEFT JOIN users u ON u.id = a.user_id ORDER BY calls DESC, a.created_at DESC LIMIT 1000`))
}))
admin.get('/usage', wrap((req, res) => {
  const since = sinceOf(req.query.range)
  res.json(q.all(`SELECT e.created_at, e.kind, e.provider, e.units, e.units_out, e.exact, e.unit, e.cost_inr, e.call_id, u.name AS user_name
    FROM usage_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.created_at >= datetime('now', ?) ORDER BY e.created_at DESC LIMIT 500`, since))
}))

/* ---------- business phone numbers: which account (and so which agent) answers each number ---------- */
// Only admins assign numbers, so one business can never take over another business's calls.
admin.get('/numbers', wrap((_req, res) => {
  res.json({
    webhooks: { twilioIncoming: `${config.publicUrl}/twilio/inbound`, twilioStatus: `${config.publicUrl}/twilio/inbound-status`, exotelStreamUrl: `${config.publicUrl}/exotel/stream-url` },
    numbers: q.all(`SELECT n.id, n.number, n.label, n.provider, n.active, n.created_at, u.email, u.business, a.name AS agent_name
      FROM phone_numbers n JOIN users u ON u.id = n.user_id LEFT JOIN agents a ON a.id = n.agent_id ORDER BY n.created_at DESC`),
  })
}))
admin.post('/numbers', wrap((req, res) => {
  const f = fields(req.body, { number: { required: true, phone: true }, email: { required: true, email: true }, provider: { oneOf: ['twilio', 'exotel', 'plivo'] }, label: { max: 60 } })
  const user = q.get<{ id: string }>('SELECT id FROM users WHERE email = ?', f.email.toLowerCase())
  if (!user) throw new HttpError(404, 'No account with that email.')
  if (q.get('SELECT 1 FROM phone_numbers WHERE number = ?', f.number)) throw new HttpError(409, 'That number is already assigned.')
  const agent = q.get<{ id: string }>('SELECT id FROM agents WHERE user_id = ? AND active = 1 ORDER BY created_at LIMIT 1', user.id)
  const id = uid('num')
  q.run('INSERT INTO phone_numbers (id, user_id, agent_id, provider, number, label) VALUES (?,?,?,?,?,?)', id, user.id, agent?.id ?? null, f.provider || 'twilio', f.number, f.label)
  q.run("UPDATE upgrade_requests SET status = 'done' WHERE user_id = ? AND plan = 'phone-number' AND status = 'open'", user.id)
  res.status(201).json({ id })
}))
admin.patch('/numbers/:id', wrap((req, res) => {
  const r = q.run('UPDATE phone_numbers SET active = ? WHERE id = ?', req.body?.active ? 1 : 0, String(req.params.id))
  if (!r.changes) throw new HttpError(404, 'Number not found.')
  res.json({ ok: true })
}))
admin.delete('/numbers/:id', wrap((req, res) => {
  const r = q.run('DELETE FROM phone_numbers WHERE id = ?', String(req.params.id))
  if (!r.changes) throw new HttpError(404, 'Number not found.')
  res.status(204).end()
}))

/* ---------- call one person: the admin's own agents, one call at a time ---------- */
const DIAL_FIELDS = "c.id, c.to_number, c.status, c.outcome, c.summary, c.duration_sec, c.provider, c.created_at, a.name AS agent_name"
/** The admin's call that is still ringing or talking (a call older than 20 minutes is treated as stuck, not active). */
const activeDial = (userId: string) => q.get<Record<string, unknown>>(`SELECT ${DIAL_FIELDS}, c.transcript FROM calls c LEFT JOIN agents a ON a.id = c.agent_id
  WHERE c.user_id = ? AND c.direction = 'outbound' AND c.outcome IS NULL AND c.status IN ('dialing','in-progress') AND c.created_at >= datetime('now', '-20 minutes') ORDER BY c.created_at DESC LIMIT 1`, userId)
admin.get('/dial', wrap((req: AuthedRequest, res) => {
  const { providers, default: def } = providerList()
  res.json({
    agents: q.all("SELECT id, name, engine FROM agents WHERE user_id = ? AND active = 1 ORDER BY created_at DESC", req.userId!),
    providers: providers.filter((p) => p.ready).map((p) => ({ id: p.id, label: p.label })), default: def,
    active: activeDial(req.userId!) ?? null,
    recent: q.all(`SELECT ${DIAL_FIELDS} FROM calls c LEFT JOIN agents a ON a.id = c.agent_id WHERE c.user_id = ? AND c.direction = 'outbound' AND c.provider != 'simulation' ORDER BY c.created_at DESC LIMIT 15`, req.userId!),
  })
}))
admin.post('/dial', wrap(async (req: AuthedRequest, res) => {
  const me = req.userId!
  const f = fields(req.body, { agent_id: { required: true, max: 40 }, phone: { required: true, max: 20 }, provider: { oneOf: ['twilio', 'exotel', 'plivo'] } })
  const agent = q.get<{ id: string }>('SELECT id FROM agents WHERE id = ? AND user_id = ? AND active = 1', f.agent_id, me)
  if (!agent) throw new HttpError(400, 'Choose one of your own agents.')
  const phone = toE164(f.phone, '91')
  if (!phone) throw new HttpError(400, 'Enter a valid phone number, for example 9876543210 or +919876543210.')
  const busy = activeDial(me)
  if (busy) throw new HttpError(409, 'A call is already in progress. Wait for it to end before calling someone else.')
  const limit = cannotDial(me); if (limit) throw new HttpError(429, limit)
  const id = await createCall({ userId: me, agentId: agent.id, to: phone, provider: f.provider || null })
  console.log('[admin] personal call placed', id)
  res.status(201).json(q.get(`SELECT ${DIAL_FIELDS}, c.transcript FROM calls c LEFT JOIN agents a ON a.id = c.agent_id WHERE c.id = ?`, id))
}))
/** Ends the admin's call now: hangs up with the phone provider and closes the AI side. Summary and recording are kept. */
admin.post('/dial/:id/end', wrap(async (req: AuthedRequest, res) => {
  const c = q.get<{ id: string; provider: string; provider_sid: string | null; outcome: string | null; created_at: string }>(
    'SELECT id, provider, provider_sid, outcome, created_at FROM calls WHERE id = ? AND user_id = ?', String(req.params.id), req.userId!)
  if (!c) throw new HttpError(404, 'Call not found.')
  if (c.outcome) return res.json({ ended: true, already: true })
  const streamClosed = endLiveCall(c.id)
  let hungUp = false
  if (c.provider_sid) {
    try {
      if (c.provider === 'plivo') { await hangupPlivoCall(c.provider_sid); hungUp = true }
      else if (c.provider === 'twilio') { await hangupTwilioCall(c.provider_sid); hungUp = true }
    } catch (e) { console.warn('[admin] hangup failed', c.id, (e as Error).message) }
  }
  console.log('[admin] call ended by admin', c.id, { streamClosed, hungUp })
  // The provider's hang-up webhook normally closes the call. If none arrives, close it here so the panel is free again.
  setTimeout(() => {
    const still = q.get<{ outcome: string | null }>('SELECT outcome FROM calls WHERE id = ?', c.id)
    if (still && !still.outcome) {
      const secs = Math.max(0, Math.round((Date.now() - Date.parse(c.created_at.replace(' ', 'T') + 'Z')) / 1000))
      void finishCall(c.id, secs).catch((e) => console.warn('[admin] finish after end failed', e))
    }
  }, 8000)
  res.json({ ended: streamClosed || hungUp })
}))
admin.get('/dial/:id', wrap((req: AuthedRequest, res) => {
  const c = q.get(`SELECT ${DIAL_FIELDS}, c.transcript FROM calls c LEFT JOIN agents a ON a.id = c.agent_id WHERE c.id = ? AND c.user_id = ?`, String(req.params.id), req.userId!)
  if (!c) throw new HttpError(404, 'Call not found.')
  res.json(c)
}))

/* ---------- bulk calls: the admin's own lists (CSV, Excel or typed numbers), called one by one by the dialler ---------- */
admin.get('/campaigns', wrap((req: AuthedRequest, res) => {
  res.json(q.all(`SELECT c.id, c.name, c.status, c.provider, c.created_at, a.name AS agent_name, a.engine AS agent_engine,
      (SELECT COUNT(*) FROM contacts WHERE campaign_id = c.id) AS total,
      (SELECT COUNT(*) FROM contacts WHERE campaign_id = c.id AND status IN ('done','failed')) AS done,
      (SELECT COUNT(*) FROM calls WHERE campaign_id = c.id AND outcome IN ('Booked','Qualified')) AS interested,
      (SELECT COUNT(*) FROM calls WHERE campaign_id = c.id AND outcome = 'Callback') AS callback,
      (SELECT COUNT(*) FROM calls WHERE campaign_id = c.id AND outcome = 'Not interested') AS not_interested,
      (SELECT COUNT(*) FROM calls WHERE campaign_id = c.id AND outcome = 'No answer') AS no_answer
    FROM campaigns c JOIN agents a ON a.id = c.agent_id WHERE c.user_id = ? ORDER BY c.created_at DESC LIMIT 50`, req.userId!))
}))
admin.post('/campaigns', wrap((req: AuthedRequest, res) => {
  const me = req.userId!
  const f = fields(req.body, { name: { required: true, max: 120 }, agent_id: { required: true, max: 40 }, provider: { oneOf: ['twilio', 'exotel', 'plivo'] } })
  if (!q.get('SELECT 1 FROM agents WHERE id = ? AND user_id = ? AND active = 1', f.agent_id, me)) throw new HttpError(400, 'Choose one of your own agents.')
  const rows = Array.isArray(req.body?.contacts) ? (req.body.contacts as { name?: unknown; phone?: unknown; city?: unknown }[]) : []
  if (!rows.length || rows.length > 10_000) throw new HttpError(400, 'Add between 1 and 10,000 numbers.')
  const id = uid('cmp')
  q.run('INSERT INTO campaigns (id, user_id, agent_id, name, status, provider) VALUES (?,?,?,?,?,?)', id, me, f.agent_id, f.name, 'Running', f.provider || null)
  const seen = new Set<string>()
  let added = 0
  for (const r of rows) {
    const phone = toE164(String(r.phone ?? ''), '91')
    if (!phone || seen.has(phone)) continue
    seen.add(phone)
    const name = String(r.name ?? '').slice(0, 100), city = String(r.city ?? '').slice(0, 60)
    q.run('INSERT INTO contacts (id, user_id, campaign_id, name, phone, city) VALUES (?,?,?,?,?,?)', uid('ct'), me, id, name || 'Unknown', phone, city)
    ensureLead(me, phone, { name, city, source: `List: ${f.name}`, campaignId: id })
    added++
  }
  if (!added) { q.run('DELETE FROM campaigns WHERE id = ?', id); throw new HttpError(400, 'No valid phone numbers. Use 10-digit Indian numbers or +country code.') }
  console.log('[admin] bulk list started', id, added, 'numbers')
  res.status(201).json({ id, added, skipped: rows.length - added })
}))
for (const [action, status] of [['start', 'Running'], ['pause', 'Paused']] as const) {
  admin.post(`/campaigns/:id/${action}`, wrap((req: AuthedRequest, res) => {
    const r = q.run("UPDATE campaigns SET status = ? WHERE id = ? AND user_id = ? AND status != 'Completed'", status, String(req.params.id), req.userId!)
    if (!r.changes) throw new HttpError(404, 'List not found or already finished.')
    res.json({ ok: true, status })
  }))
}
admin.get('/campaigns/:id/contacts', wrap((req: AuthedRequest, res) => {
  res.json(q.all(`SELECT ct.id, ct.name, ct.phone, ct.city, ct.status, ct.attempts,
      (SELECT outcome FROM calls WHERE contact_id = ct.id ORDER BY created_at DESC LIMIT 1) AS outcome,
      (SELECT id FROM calls WHERE contact_id = ct.id ORDER BY created_at DESC LIMIT 1) AS call_id
    FROM contacts ct WHERE ct.campaign_id = ? AND ct.user_id = ? ORDER BY ct.created_at LIMIT 2000`, String(req.params.id), req.userId!))
}))

/* ---------- leads: everyone the admin's agents called or who called in, with how interested they were ---------- */
admin.get('/leads', wrap((req: AuthedRequest, res) => {
  const where = ['l.user_id = ?'], args: string[] = [req.userId!]
  const interest = String(req.query.interest ?? '')
  if (['Hot', 'Warm', 'Cold', 'Not reached', 'Not called'].includes(interest)) { where.push('l.interest = ?'); args.push(interest) }
  const term = String(req.query.q ?? '').trim().slice(0, 60)
  if (term) { where.push('(l.name LIKE ? OR l.phone LIKE ?)'); args.push(`%${term}%`, `%${term}%`) }
  const list = String(req.query.list ?? '')
  if (list) { where.push('l.campaign_id = ?'); args.push(list) }
  const rows = q.all(`SELECT l.id, l.name, l.phone, l.city, l.source, l.stage, l.interest, l.last_outcome, l.last_summary, l.lead_score, l.last_call_id, l.updated_at,
      (SELECT COUNT(*) FROM calls c WHERE c.user_id = l.user_id AND c.to_number = l.phone) AS calls
    FROM crm_leads l WHERE ${where.join(' AND ')} ORDER BY l.updated_at DESC LIMIT 1000`, ...args)
  const counts = q.all("SELECT COALESCE(interest, 'Not called') AS interest, COUNT(*) AS n FROM crm_leads WHERE user_id = ? GROUP BY 1", req.userId!)
  res.json({ rows, counts })
}))

/* ---------- incoming calls on the server's own phone lines, answered by one of the admin's agents ---------- */
const ownLines = () => [
  config.plivo.number && { provider: 'plivo', number: toE164(config.plivo.number, '91') },
  config.twilio.fromNumber && { provider: 'twilio', number: toE164(config.twilio.fromNumber, '91') },
  config.exotel.callerId && { provider: 'exotel', number: toE164(config.exotel.callerId, '91') },
].filter((l): l is { provider: string; number: string } => !!l && !!l.number)
admin.get('/incoming', wrap((req: AuthedRequest, res) => {
  const me = req.userId!
  const lines = ownLines().map((l) => {
    const row = q.get<{ id: string; user_id: string; agent_id: string | null; active: number; owner: string | null }>(
      'SELECT n.id, n.user_id, n.agent_id, n.active, u.email AS owner FROM phone_numbers n LEFT JOIN users u ON u.id = n.user_id WHERE n.number = ?', l.number)
    return { ...l, assigned: !!row, mine: row?.user_id === me, agent_id: row?.user_id === me ? row.agent_id : null, active: row ? !!row.active : false }
  })
  res.json({
    lines,
    agents: q.all('SELECT id, name, engine FROM agents WHERE user_id = ? AND active = 1 ORDER BY created_at DESC', me),
    calls: q.all(`SELECT c.id, c.to_number, c.business_number, c.status, c.outcome, c.intent, c.summary, c.requirement, c.human_needed, c.duration_sec, c.recording, c.created_at,
        a.name AS agent_name, (SELECT name FROM crm_leads l WHERE l.user_id = c.user_id AND l.phone = c.to_number LIMIT 1) AS lead_name
      FROM calls c LEFT JOIN agents a ON a.id = c.agent_id WHERE c.user_id = ? AND c.direction = 'inbound' ORDER BY c.created_at DESC LIMIT 100`, me),
  })
}))
/** Turns incoming calls on for one of the server's lines: the chosen agent answers every call to it. agent_id '' turns it off. */
admin.put('/incoming', wrap((req: AuthedRequest, res) => {
  const me = req.userId!
  const line = ownLines().find((l) => l.number === String(req.body?.number ?? ''))
  if (!line) throw new HttpError(400, 'That number is not one of the server\'s phone lines.')
  const agentId = String(req.body?.agent_id ?? '')
  if (agentId && !q.get('SELECT 1 FROM agents WHERE id = ? AND user_id = ? AND active = 1', agentId, me)) throw new HttpError(400, 'Choose one of your own agents.')
  const row = q.get<{ id: string; user_id: string }>('SELECT id, user_id FROM phone_numbers WHERE number = ?', line.number)
  if (row && row.user_id !== me) throw new HttpError(409, 'This number is assigned to a customer account. Remove it under Numbers first.')
  if (row) q.run('UPDATE phone_numbers SET agent_id = ?, active = ? WHERE id = ?', agentId || null, agentId ? 1 : 0, row.id)
  else if (agentId) q.run('INSERT INTO phone_numbers (id, user_id, agent_id, provider, number, label) VALUES (?,?,?,?,?,?)', uid('num'), me, agentId, line.provider, line.number, 'Admin line')
  console.log('[admin] incoming line', line.provider, agentId ? 'on' : 'off')
  res.json({ ok: true })
}))
