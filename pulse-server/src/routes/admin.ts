// Admin API (/api/admin): the whole platform at a glance. Only accounts with role 'admin' can use it.
import { Router, type NextFunction, type Response } from 'express'
import { q, uid } from '../db.ts'
import { adminPasswordMatches, requireAuth, signAdminToken, verifyAdminToken, type AuthedRequest } from '../lib/auth.ts'
import { HttpError, fields, wrap } from '../lib/http.ts'
import { checkAdminPassword, clientIp } from '../lib/guard.ts'
import { readRecording } from '../lib/recorder.ts'
import { RATES, RATE_LABELS, SARVAM_CREDITS_BOUGHT, USD_INR } from '../lib/usage.ts'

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
  const f = fields(req.body, { plan: { required: true, oneOf: ['free', 'starter', 'pro', 'business', 'enterprise'] }, months: { max: 3 }, amount: { max: 9 }, note: { max: 300 } })
  const id = String(req.params.id)
  if (!q.get('SELECT 1 FROM users WHERE id = ?', id)) throw new HttpError(404, 'User not found.')
  if (f.plan === 'free') {
    q.run("UPDATE users SET subscription = 'free', paid_until = NULL WHERE id = ?", id)
  } else {
    const months = Math.min(36, Math.max(1, Number(f.months || 1) | 0))
    const amount = Math.max(0, Number(f.amount || 0) | 0)
    q.run(`UPDATE users SET subscription = ?, plan = ?, paid_until = datetime(CASE WHEN paid_until > datetime('now') THEN paid_until ELSE datetime('now') END, '+' || ? || ' months') WHERE id = ?`, f.plan, f.plan, months, id)
    if (amount) q.run('INSERT INTO payments (id, user_id, amount_inr, plan, months, note, created_by) VALUES (?,?,?,?,?,?,?)', uid('pay'), id, amount, f.plan, months, f.note || null, req.userId!)
    q.run("UPDATE upgrade_requests SET status = 'done' WHERE user_id = ? AND status = 'open'", id)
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
  else if (req.query.kind === 'phone') where.push("c.provider IN ('twilio','exotel')")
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
