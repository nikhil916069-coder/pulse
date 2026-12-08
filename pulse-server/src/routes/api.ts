import { CARTESIA_VOICES, isCartesiaVoice } from '../lib/cartesialive.ts'
import { DEEPGRAM_VOICES, isDeepgramVoice } from '../lib/deepgramlive.ts'
import { randomUUID } from 'node:crypto'
// REST API used by the frontend. All routes except auth/leads/health need a Bearer token.
import { Router } from 'express'
import { aiProvider, features } from '../config.ts'
import { addStarterAgents, q, uid } from '../db.ts'
import { isGeminiVoice } from '../lib/geminilive.ts'
import { TEMPLATES } from '../lib/templates.ts'
import { SPEAKERS } from '../lib/liveagent.ts'
import { adminPasswordMatches, hashPassword, requireAuth, signAdminToken, signToken, verifyPassword, type AuthedRequest } from '../lib/auth.ts'
import { HttpError, fields, wrap } from '../lib/http.ts'
import { checkAdminPassword, clientIp } from '../lib/guard.ts'
import { cannotDial, createCall, ensureLead, type AgentRow } from '../lib/calls.ts'
import { pickProvider, providerList } from '../lib/telephony.ts'
import { readRecording } from '../lib/recorder.ts'
import { inboundApi } from './inbound.ts'
import { integrationsApi } from './integrations.ts'
import { emit } from '../integrations/events.ts'

export const api = Router()
type UserRow = { id: string; name: string; email: string; business: string; password_hash: string; plan: string; role: string; subscription: string; paid_until: string | null }
const publicUser = (u: UserRow) => ({ id: u.id, name: u.name, email: u.email, business: u.business, plan: u.plan, role: u.role, subscription: u.subscription, paidUntil: u.paid_until })
/** True when the account has an active paid subscription (admins always count as paid). */
export function isPaid(userId: string) {
  const u = q.get<{ role: string; subscription: string; paid_until: string | null }>('SELECT role, subscription, paid_until FROM users WHERE id = ?', userId)
  if (!u) return false
  if (u.role === 'admin') return true
  return u.subscription !== 'free' && (!u.paid_until || new Date(u.paid_until.replace(' ', 'T') + 'Z') > new Date())
}
const requirePaid = (req: AuthedRequest, what: string) => { if (!isPaid(uidOf(req))) throw new HttpError(402, `${what} is part of the paid plans. Upgrade from Billing to unlock it.`) }
const uidOf = (req: AuthedRequest) => req.userId!
/** The calling provider a customer picked (twilio / exotel), checked; empty = the server default. */
function providerOf(body: unknown) {
  const v = String((body as { provider?: unknown } | null)?.provider ?? '').trim().toLowerCase()
  if (!v) return null
  try { pickProvider(v); return v } catch (e) { throw new HttpError(400, (e as Error).message) }
}

/* ---------- health ---------- */
// Public: only says the server is up. Which keys and providers are set up is never shown to visitors.
api.get('/health', (_req, res) => res.json({ ok: true }))

/* ---------- auth ---------- */
const attempts = new Map<string, { n: number; t: number }>()
function rateLimit(key: string) {
  const now = Date.now(), a = attempts.get(key)
  if (attempts.size > 10000) for (const [k, v] of attempts) if (now - v.t > 15 * 60_000) attempts.delete(k)
  if (a && now - a.t < 15 * 60_000 && a.n >= 10) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.')
  attempts.set(key, a && now - a.t < 15 * 60_000 ? { n: a.n + 1, t: a.t } : { n: 1, t: now })
}

// The account named in ADMIN_EMAILS becomes admin only through the admin password (/auth/admin-login), never by signing up.
const ADMIN_SET = new Set((process.env.ADMIN_EMAILS ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean))
function applyAdmin(user: UserRow) {
  if (ADMIN_SET.has(user.email) && user.role !== 'admin') { q.run("UPDATE users SET role = 'admin' WHERE id = ?", user.id); user.role = 'admin' }
  return user
}

function strongPassword(pw: string) {
  if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) throw new HttpError(400, 'Use at least 8 characters with a letter and a number.')
}

api.post('/auth/signup', wrap((req, res) => {
  const f = fields(req.body, { name: { required: true, max: 80 }, email: { required: true, email: true, max: 160 }, business: { required: true, max: 120 }, password: { required: true, min: 8, max: 200 }, plan: { max: 20 } })
  rateLimit(`signup:${clientIp(req)}`)
  strongPassword(f.password)
  const email = f.email.toLowerCase()
  if (q.get('SELECT 1 FROM users WHERE email = ?', email)) throw new HttpError(409, 'An account with this email already exists.')
  const id = uid('usr')
  q.run('INSERT INTO users (id, name, email, business, password_hash, plan) VALUES (?,?,?,?,?,?)', id, f.name, email, f.business, hashPassword(f.password), f.plan || 'starter')
  // Starter agent so the account works immediately.
  addStarterAgents(id)
  const user = q.get<UserRow>('SELECT * FROM users WHERE id = ?', id)!
  res.status(201).json({ user: publicUser(user), token: signToken(id) })
}))

api.post('/auth/login', wrap((req, res) => {
  const f = fields(req.body, { email: { required: true, email: true }, password: { required: true } })
  rateLimit(`login:${f.email.toLowerCase()}`)
  rateLimit(`login-ip:${clientIp(req)}`)
  const user = q.get<UserRow>('SELECT * FROM users WHERE email = ?', f.email.toLowerCase())
  if (!user || !verifyPassword(f.password, user.password_hash)) throw new HttpError(401, 'Email or password is incorrect.')
  res.json({ user: publicUser(user), token: signToken(user.id) })
}))

/* ---------- Sign in with Google ---------- */
const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID ?? '').trim()
api.get('/public-config', (_req, res) => { res.json({ googleClientId: GOOGLE_CLIENT_ID || null }) })
/** The Google button gives the browser an ID token; Google checks its signature and we check it was made for this site. */
api.post('/auth/google', wrap(async (req, res) => {
  if (!GOOGLE_CLIENT_ID) throw new HttpError(503, 'Google sign-in is not set up yet.')
  rateLimit(`google:${clientIp(req)}`)
  const credential = String(req.body?.credential ?? '')
  if (!credential || credential.length > 4096) throw new HttpError(400, 'Missing Google sign-in token.')
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`, { signal: AbortSignal.timeout(8000) })
  const g = await r.json().catch(() => ({})) as { aud?: string; iss?: string; email?: string; email_verified?: string | boolean; name?: string; given_name?: string; exp?: string }
  const okIssuer = g.iss === 'accounts.google.com' || g.iss === 'https://accounts.google.com'
  if (!r.ok || g.aud !== GOOGLE_CLIENT_ID || !okIssuer || !g.email || String(g.email_verified) !== 'true' || Number(g.exp) * 1000 < Date.now())
    throw new HttpError(401, 'Google sign-in failed. Try again.')
  const email = g.email.toLowerCase()
  let user = q.get<UserRow>('SELECT * FROM users WHERE email = ?', email)
  if (!user) {
    const id = uid('usr'), name = (g.name || email.split('@')[0]).slice(0, 80)
    // Google accounts get a random password; they can sign in with Google or set one from Settings > Forgot password later.
    q.run('INSERT INTO users (id, name, email, business, password_hash, plan) VALUES (?,?,?,?,?,?)', id, name, email, `${(g.given_name || name).slice(0, 60)}'s business`, hashPassword(randomUUID()), 'starter')
    addStarterAgents(id)
    user = q.get<UserRow>('SELECT * FROM users WHERE id = ?', id)!
  }
  res.json({ user: publicUser(user), token: signToken(user.id) })
}))

/** Admin panel login with the admin password alone (ADMIN_PASSWORD in .env). Signs in as the admin account. */
api.post('/auth/admin-login', wrap((req, res) => {
  if (!process.env.ADMIN_PASSWORD) throw new HttpError(503, 'Admin login is not set up on this server.')
  checkAdminPassword(`admin-login:${clientIp(req)}`, req.body?.password)
  const list = [...ADMIN_SET]
  const user = (list.length ? q.get<UserRow>(`SELECT * FROM users WHERE email IN (${list.map(() => '?').join(',')}) ORDER BY created_at LIMIT 1`, ...list) : undefined)
    ?? q.get<UserRow>("SELECT * FROM users WHERE role = 'admin' ORDER BY created_at LIMIT 1")
  if (!user) throw new HttpError(409, 'There is no admin account yet. Sign up once with the admin email first.')
  applyAdmin(user)
  if (user.role !== 'admin') q.run("UPDATE users SET role = 'admin' WHERE id = ?", user.id)
  user.role = 'admin'
  console.log('[admin] admin panel opened with the admin password from', clientIp(req))
  res.json({ user: publicUser(user), token: signToken(user.id), adminToken: signAdminToken(user.id) })
}))

api.get('/auth/me', requireAuth, wrap((req, res) => {
  const user = q.get<UserRow>('SELECT * FROM users WHERE id = ?', uidOf(req))
  if (!user) throw new HttpError(404, 'Account not found.')
  res.json({ user: publicUser(user) })
}))

/* ---------- public lead form ---------- */
api.post('/leads', wrap((req, res) => {
  const f = fields(req.body, { name: { required: true, max: 100 }, email: { required: true, email: true, max: 160 }, phone: { max: 30 }, company: { max: 120 }, topic: { max: 40 }, message: { max: 4000 } })
  rateLimit(`lead:${clientIp(req)}`)
  q.run('INSERT INTO leads (id, name, email, phone, company, topic, message) VALUES (?,?,?,?,?,?,?)', uid('lead'), f.name, f.email, f.phone, f.company, f.topic, f.message)
  res.status(201).json({ ok: true })
}))

/* ---------- everything below requires auth ---------- */
// Public: client agents shown in the website's live phone demo.
api.use(requireAuth)
// Every signed-in change counts against a per-account budget, so a stolen session or a runaway script cannot flood the server.
const writes = new Map<string, { n: number; t: number }>()
api.use((req, _res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next()
  const key = uidOf(req), now = Date.now(), w = writes.get(key)
  if (writes.size > 20000) for (const [k, v] of writes) if (now - v.t > 60_000) writes.delete(k)
  if (w && now - w.t < 60_000) { if (++w.n > 120) return next(new HttpError(429, 'Too many changes in a minute. Wait a moment and try again.')) }
  else writes.set(key, { n: 1, t: now })
  next()
})

/* calling providers: names and status only (never keys or numbers) */
api.get('/calling/providers', (_req, res) => res.json(providerList()))
api.use((req: AuthedRequest, _res, next) => { try { q.run("UPDATE users SET last_seen = datetime('now') WHERE id = ?", uidOf(req)) } catch { /* ignore */ } next() })

/* billing: plan, usage this month, upgrade requests (payments are recorded by an admin for now) */
api.get('/billing', wrap((req, res) => {
  const user = q.get<UserRow>('SELECT * FROM users WHERE id = ?', uidOf(req))!
  const month = q.get<{ calls: number; secs: number }>("SELECT COUNT(*) calls, COALESCE(SUM(duration_sec),0) secs FROM calls WHERE user_id = ? AND created_at >= date('now','start of month')", user.id)!
  const requests = q.all('SELECT id, plan, status, created_at FROM upgrade_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 5', user.id)
  const payments = q.all('SELECT id, amount_inr, plan, months, created_at FROM payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 12', user.id)
  res.json({ user: publicUser(user), paid: isPaid(user.id), month: { calls: month.calls, minutes: Math.round(month.secs / 6) / 10 }, requests, payments, freeCallSeconds: 30 })
}))
api.post('/billing/request', wrap((req, res) => {
  const f = fields(req.body, { plan: { required: true, oneOf: ['standard', 'premium', 'custom'] }, message: { max: 1000 } })
  rateLimit(`upgrade:${uidOf(req)}`)
  if (q.get("SELECT 1 FROM upgrade_requests WHERE user_id = ? AND status = 'open' AND plan != 'phone-number'", uidOf(req))) throw new HttpError(409, 'You already have an upgrade request open. Our team will contact you shortly.')
  q.run('INSERT INTO upgrade_requests (id, user_id, plan, message) VALUES (?,?,?,?)', uid('upg'), uidOf(req), f.plan, f.message || null)
  res.status(201).json({ ok: true })
}))

/* account */
api.patch('/auth/me', wrap((req, res) => {
  const f = fields(req.body, { name: { required: true, max: 80 }, business: { required: true, max: 120 } })
  q.run('UPDATE users SET name = ?, business = ? WHERE id = ?', f.name, f.business, uidOf(req))
  res.json({ user: publicUser(q.get<UserRow>('SELECT * FROM users WHERE id = ?', uidOf(req))!) })
}))
api.post('/auth/password', wrap((req, res) => {
  const f = fields(req.body, { current: { required: true }, next: { required: true, max: 200 } })
  rateLimit(`pw:${uidOf(req)}`)
  const user = q.get<UserRow>('SELECT * FROM users WHERE id = ?', uidOf(req))
  if (!user || !verifyPassword(f.current, user.password_hash)) throw new HttpError(400, 'Current password is incorrect.')
  strongPassword(f.next)
  // New password signs out every other device; this one gets a fresh token.
  q.run('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?', hashPassword(f.next), user.id)
  res.json({ ok: true, token: signToken(user.id) })
}))

/* agents */
api.get('/agents', wrap((req, res) => res.json(q.all('SELECT * FROM agents WHERE user_id = ? ORDER BY created_at', uidOf(req)))))
const agentRules = { name: { required: true, max: 40 }, objective: { required: true, max: 400 }, instructions: { max: 6000 }, greeting: { max: 400 }, voice: { max: 60 }, language: { max: 10 }, transfer_number: { phone: true }, engine: { oneOf: ['sarvam', 'gemini', 'cartesia', 'deepgram'] } }
/** Each engine has its own voices: Sarvam Bulbul speakers or Gemini prebuilt voices. */
const voiceFor = (engine: string, voice: string) => engine === 'deepgram' ? (isDeepgramVoice(voice) ? voice : DEEPGRAM_VOICES[0][0]) : engine === 'cartesia' ? (isCartesiaVoice(voice) ? voice : CARTESIA_VOICES[0][0]) : engine === 'gemini' ? (isGeminiVoice(voice) ? voice : 'Puck') : (SPEAKERS.has(voice?.toLowerCase()) ? voice.toLowerCase() : 'priya')
api.post('/agents', wrap((req, res) => {
  const f = fields(req.body, agentRules)
  const id = uid('agt')
  const engine = f.engine || 'sarvam'
  q.run('INSERT INTO agents (id, user_id, name, objective, instructions, greeting, voice, language, transfer_number, client, knowledge, engine) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    id, uidOf(req), f.name, f.objective, f.instructions, f.greeting, voiceFor(engine, f.voice), f.language || 'en-IN', f.transfer_number || null, null, null, engine)
  res.status(201).json(q.get('SELECT * FROM agents WHERE id = ?', id))
}))
/* ready-made language agents */
api.get('/agents/templates', wrap((req, res) => {
  const mine = q.all<{ name: string; language: string }>('SELECT name, language FROM agents WHERE user_id = ?', uidOf(req))
  res.json(TEMPLATES.map((t) => ({ key: t.key, name: t.name, language: t.language, languageName: t.languageName, engine: t.engine, voice: t.voice, about: t.about,
    added: mine.some((m) => m.name === t.name && m.language === t.language) })))
}))
api.post('/agents/templates/:key', wrap((req, res) => {
  const t = TEMPLATES.find((x) => x.key === String(req.params.key))
  if (!t) throw new HttpError(404, 'No such ready-made agent.')
  const business = q.get<{ business: string }>('SELECT business FROM users WHERE id = ?', uidOf(req))?.business || 'our team'
  const id = uid('agt')
  q.run('INSERT INTO agents (id, user_id, name, objective, instructions, greeting, voice, language, engine) VALUES (?,?,?,?,?,?,?,?,?)', id, uidOf(req), t.name,
    'Qualify new enquiries and book a call with our team', `${t.about}. Ask about their need, budget and timeline, then offer a call with our team.`,
    t.greeting(t.name, business), t.voice, t.language, t.engine)
  res.status(201).json(q.get('SELECT * FROM agents WHERE id = ?', id))
}))
api.put('/agents/:id', wrap((req, res) => {
  const a = q.get<AgentRow>('SELECT * FROM agents WHERE id = ? AND user_id = ?', String(req.params.id), uidOf(req))
  if (!a) throw new HttpError(404, 'Agent not found.')
  const f = fields({ ...a, ...req.body }, agentRules)
  const engine = f.engine || 'sarvam'
  q.run('UPDATE agents SET name=?, objective=?, instructions=?, greeting=?, voice=?, language=?, transfer_number=?, engine=? WHERE id=?', f.name, f.objective, f.instructions, f.greeting, voiceFor(engine, f.voice), f.language, f.transfer_number || null, engine, a.id)
  res.json(q.get('SELECT * FROM agents WHERE id = ?', a.id))
}))
api.delete('/agents/:id', wrap((req, res) => {
  const r = q.run('DELETE FROM agents WHERE id = ? AND user_id = ? AND id NOT IN (SELECT agent_id FROM campaigns)', String(req.params.id), uidOf(req))
  if (!r.changes) throw new HttpError(409, 'Agent not found, or it is used by a campaign.')
  res.status(204).end()
}))

/* campaigns */
api.get('/campaigns', wrap((req, res) => {
  const rows = q.all(`SELECT c.id, c.name, c.status, c.provider, c.created_at AS createdAt, a.name AS agent,
      (SELECT COUNT(*) FROM contacts WHERE campaign_id = c.id) AS total,
      (SELECT COUNT(*) FROM contacts WHERE campaign_id = c.id AND status IN ('done','failed')) AS done,
      (SELECT COUNT(*) FROM calls WHERE campaign_id = c.id AND outcome = 'Booked') AS booked
    FROM campaigns c JOIN agents a ON a.id = c.agent_id WHERE c.user_id = ? ORDER BY c.created_at DESC`, uidOf(req))
  res.json(rows)
}))
api.post('/campaigns', wrap((req, res) => {
  requirePaid(req, 'Uploading numbers to call')
  const f = fields(req.body, { name: { required: true, max: 120 }, agentId: { required: true } })
  if (!q.get('SELECT 1 FROM agents WHERE id = ? AND user_id = ?', f.agentId, uidOf(req))) throw new HttpError(400, 'agentId does not match one of your agents.')
  const contacts = Array.isArray(req.body?.contacts) ? (req.body.contacts as { name?: string; phone?: string; city?: string }[]) : []
  if (!contacts.length || contacts.length > 10_000) throw new HttpError(400, 'Provide between 1 and 10,000 contacts.')
  const id = uid('cmp')
  q.run('INSERT INTO campaigns (id, user_id, agent_id, name, status, provider) VALUES (?,?,?,?,?,?)', id, uidOf(req), f.agentId, f.name, 'Scheduled', providerOf(req.body))
  let added = 0
  for (const c of contacts) {
    const phone = String(c.phone ?? '').replace(/[\s-]/g, '')
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) continue
    q.run('INSERT INTO contacts (id, user_id, campaign_id, name, phone, city) VALUES (?,?,?,?,?,?)', uid('ct'), uidOf(req), id, String(c.name ?? '').slice(0, 100) || 'Unknown', phone, String(c.city ?? '').slice(0, 60))
    ensureLead(uidOf(req), phone, { name: String(c.name ?? ''), city: String(c.city ?? ''), source: `List: ${f.name}`, campaignId: id })
    added++
  }
  if (!added) { q.run('DELETE FROM campaigns WHERE id = ?', id); throw new HttpError(400, 'No valid phone numbers. Use international format, e.g. +919876543210.') }
  res.status(201).json({ id, added, skipped: contacts.length - added })
}))
for (const [action, status] of [['start', 'Running'], ['pause', 'Paused']] as const) {
  api.post(`/campaigns/:id/${action}`, wrap((req, res) => {
    if (action === 'start') requirePaid(req, 'Running a calling campaign')
    const r = q.run("UPDATE campaigns SET status = ? WHERE id = ? AND user_id = ? AND status != 'Completed'", status, String(req.params.id), uidOf(req))
    if (!r.changes) throw new HttpError(404, 'Campaign not found or already completed.')
    if (action === 'start') emit(uidOf(req), 'campaign.started', { campaign_id: String(req.params.id) })
    res.json({ ok: true, status })
  }))
}

/* contacts */
api.get('/contacts', wrap((req, res) => {
  const campaign = typeof req.query.campaign === 'string' ? req.query.campaign : null
  const rows = q.all(`SELECT ct.id, ct.name, ct.phone, ct.city, ct.status,
      COALESCE((SELECT outcome FROM calls WHERE contact_id = ct.id ORDER BY created_at DESC LIMIT 1), 'Pending') AS outcome,
      COALESCE((SELECT duration_sec FROM calls WHERE contact_id = ct.id ORDER BY created_at DESC LIMIT 1), 0) AS durationSec,
      COALESCE((SELECT created_at FROM calls WHERE contact_id = ct.id ORDER BY created_at DESC LIMIT 1), ct.created_at) AS at
    FROM contacts ct WHERE ct.user_id = ? ${campaign ? 'AND ct.campaign_id = ?' : ''} ORDER BY at DESC LIMIT 500`, ...(campaign ? [uidOf(req), campaign] : [uidOf(req)]))
  res.json(rows)
}))

/* calls */
// Counselling sessions the agent booked during calls (newest first).
api.get('/bookings', wrap((req, res) => {
  res.json(q.all('SELECT * FROM bookings WHERE user_id = ? ORDER BY date DESC, time DESC LIMIT 500', uidOf(req)))
}))
api.patch('/bookings/:id', wrap((req, res) => {
  const status = String(req.body?.status ?? '')
  if (!['confirmed', 'cancelled', 'done'].includes(status)) throw new HttpError(400, 'status must be confirmed, cancelled or done.')
  const r = q.run('UPDATE bookings SET status = ? WHERE id = ? AND user_id = ?', status, String(req.params.id), uidOf(req))
  if (!r.changes) throw new HttpError(404, 'Booking not found.')
  if (status === 'cancelled') emit(uidOf(req), 'appointment.cancelled', { booking_id: String(req.params.id), cancelled_by: 'business' })
  res.json({ ok: true })
}))

api.get('/calls', wrap((req, res) => {
  const rows = q.all(`SELECT c.id, c.agent_id, a.name AS agent_name, c.campaign_id, c.direction, c.to_number, c.provider, c.status, c.outcome, c.summary, c.lead_score, c.duration_sec, c.recording, c.created_at, c.intent, c.human_needed,
      (SELECT name FROM crm_leads l WHERE l.user_id = c.user_id AND l.phone = c.to_number LIMIT 1) AS lead_name,
      (SELECT name FROM contacts ct WHERE ct.id = c.contact_id) AS contact_name
    FROM calls c LEFT JOIN agents a ON a.id = c.agent_id WHERE c.user_id = ? ORDER BY c.created_at DESC LIMIT 300`, uidOf(req))
  res.json(rows)
}))
api.get('/calls/:id/recording', wrap((req, res) => {
  const row = q.get('SELECT 1 FROM calls WHERE id = ? AND user_id = ?', String(req.params.id), uidOf(req))
  const wav = row ? readRecording(String(req.params.id)) : null
  if (!wav) throw new HttpError(404, 'No recording for this call.')
  res.setHeader('Cache-Control', 'private, no-store')
  res.type('audio/wav').send(wav)
}))
api.get('/calls/:id', wrap((req, res) => {
  const row = q.get<Record<string, unknown>>(`SELECT id, agent_id, contact_id, campaign_id, direction, to_number, business_number, provider, status, outcome, summary, lead_score,
      intent, requirement, human_needed, transferred, duration_sec, recording, transcript, created_at, ended_at FROM calls WHERE id = ? AND user_id = ?`, String(req.params.id), uidOf(req))
  if (!row) throw new HttpError(404, 'Call not found.')
  const agent = q.get<{ name: string }>('SELECT name FROM agents WHERE id = ?', String(row.agent_id))
  // What the call produced: appointments booked and follow-ups for the team.
  const bookings = q.all('SELECT id, name, phone, programme, date, time, address, status FROM bookings WHERE call_id = ? AND user_id = ?', String(row.id), uidOf(req))
  const requests = q.all('SELECT id, kind, name, phone, details, status, created_at FROM support_requests WHERE call_id = ? AND user_id = ?', String(row.id), uidOf(req))
  res.json({ ...row, agent_name: agent?.name ?? null, transcript: JSON.parse(String(row.transcript)), bookings, requests })
}))
api.post('/calls', wrap(async (req, res) => {
  requirePaid(req, 'Calling phone numbers')
  const f = fields(req.body, { agentId: { required: true }, to: { required: true, phone: true }, name: { max: 100 } })
  const agent = q.get<AgentRow>('SELECT * FROM agents WHERE id = ? AND user_id = ?', f.agentId, uidOf(req))
  if (!agent) throw new HttpError(400, 'agentId does not match one of your agents.')
  const provider = providerOf(req.body)
  const busyReason = cannotDial(uidOf(req)); if (busyReason) throw new HttpError(429, busyReason)
  const id = await createCall({ userId: uidOf(req), agentId: agent.id, to: f.to, provider })
  res.status(202).json({ id, provider: q.get<{ provider: string }>('SELECT provider FROM calls WHERE id = ?', id)?.provider })
}))

/* analytics */
api.get('/analytics', wrap((req, res) => {
  const range = req.query.range === '90d' ? 90 : req.query.range === '30d' ? 30 : 7
  const since = `-${range} days`
  // Incoming and outgoing are two separate services: each dashboard asks for its own numbers.
  const dir = req.query.direction === 'inbound' ? "AND direction = 'inbound'" : req.query.direction === 'outbound' ? "AND direction = 'outbound'" : ''
  const agg = q.get<{ total: number; connected: number; qualified: number; booked: number; avg: number | null }>(`SELECT COUNT(*) total,
      SUM(CASE WHEN outcome IS NOT NULL AND outcome != 'No answer' THEN 1 ELSE 0 END) connected,
      SUM(CASE WHEN outcome IN ('Qualified','Booked') THEN 1 ELSE 0 END) qualified,
      SUM(CASE WHEN outcome = 'Booked' THEN 1 ELSE 0 END) booked,
      AVG(CASE WHEN duration_sec > 0 THEN duration_sec END) avg
    FROM calls WHERE user_id = ? AND created_at >= datetime('now', ?) ${dir}`, uidOf(req), since)!
  const bucket = range === 7 ? "strftime('%Y-%m-%d', created_at)" : range === 30 ? "strftime('%Y-W%W', created_at)" : "strftime('%Y-%m', created_at)"
  const daily = q.all<{ day: string; calls: number; connected: number }>(`SELECT ${bucket} day, COUNT(*) calls,
      SUM(CASE WHEN outcome IS NOT NULL AND outcome != 'No answer' THEN 1 ELSE 0 END) connected
    FROM calls WHERE user_id = ? AND created_at >= datetime('now', ?) ${dir} GROUP BY day ORDER BY day`, uidOf(req), since)
  const connected = agg.connected ?? 0
  res.json({
    totalCalls: agg.total ?? 0, connected, qualified: agg.qualified ?? 0, booked: agg.booked ?? 0,
    conversionRate: connected ? +(((agg.booked ?? 0) / connected) * 100).toFixed(1) : 0,
    avgDurationSec: Math.round(agg.avg ?? 0), daily,
  })
}))

/* ---------- CRM leads ---------- */
const STAGES = ['New', 'Contacted', 'Qualified', 'Meeting booked', 'Won', 'Lost']
const leadRules = { name: { required: true, max: 100 }, phone: { required: true, phone: true }, email: { email: true, max: 160 }, company: { max: 120 }, source: { max: 40 }, stage: { oneOf: STAGES }, value: { max: 12 }, notes: { max: 4000 } }
const leadOf = (req: AuthedRequest) => {
  const l = q.get<Record<string, unknown>>('SELECT * FROM crm_leads WHERE id = ? AND user_id = ?', String(req.params.id), uidOf(req))
  if (!l) throw new HttpError(404, 'Lead not found.')
  return l
}
const money = (v: string) => { const n = Math.round(Number(v || 0)); if (!Number.isFinite(n) || n < 0) throw new HttpError(400, 'value must be a positive number.'); return n }

api.get('/crm/leads', wrap((req, res) => res.json(q.all('SELECT * FROM crm_leads WHERE user_id = ? ORDER BY updated_at DESC LIMIT 2000', uidOf(req)))))
api.post('/crm/leads', wrap((req, res) => {
  const f = fields(req.body, leadRules)
  const id = uid('ld')
  q.run('INSERT INTO crm_leads (id, user_id, name, phone, email, company, source, stage, value, notes) VALUES (?,?,?,?,?,?,?,?,?,?)',
    id, uidOf(req), f.name, f.phone, f.email || null, f.company || null, f.source || 'Manual', f.stage || 'New', money(f.value), f.notes)
  emit(uidOf(req), 'lead.created', { lead_id: id, name: f.name, phone: f.phone, email: f.email || null, company: f.company || null, source: f.source || 'Manual' })
  res.status(201).json(q.get('SELECT * FROM crm_leads WHERE id = ?', id))
}))
api.post('/crm/leads/import', wrap((req, res) => {
  requirePaid(req, 'Uploading a lead file')
  const rows = Array.isArray(req.body?.leads) ? (req.body.leads as Record<string, unknown>[]) : []
  if (!rows.length || rows.length > 5000) throw new HttpError(400, 'Provide between 1 and 5,000 leads.')
  let added = 0
  for (const r of rows) {
    const phone = String(r.phone ?? '').replace(/[\s-]/g, '')
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) continue
    const leadId = uid('ld')
    q.run('INSERT INTO crm_leads (id, user_id, name, phone, email, company, source) VALUES (?,?,?,?,?,?,?)', leadId, uidOf(req),
      String(r.name ?? '').slice(0, 100) || 'Unknown', phone, String(r.email ?? '').slice(0, 160) || null, String(r.company ?? '').slice(0, 120) || null, 'Import')
    emit(uidOf(req), 'lead.created', { lead_id: leadId, name: String(r.name ?? '').slice(0, 100) || 'Unknown', phone, source: 'Import' })
    added++
  }
  res.status(201).json({ added, skipped: rows.length - added })
}))
api.patch('/crm/leads/:id', wrap((req, res) => {
  const l = leadOf(req)
  const f = fields({ ...l, ...req.body, value: String(req.body?.value ?? l.value) }, leadRules)
  q.run("UPDATE crm_leads SET name=?, phone=?, email=?, company=?, source=?, stage=?, value=?, notes=?, updated_at=datetime('now') WHERE id=?",
    f.name, f.phone, f.email || null, f.company || null, f.source || 'Manual', f.stage || 'New', money(f.value), f.notes, String(l.id))
  emit(uidOf(req), 'lead.updated', { lead_id: l.id, stage: f.stage || 'New', previous_stage: l.stage })
  res.json(q.get('SELECT * FROM crm_leads WHERE id = ?', String(l.id)))
}))
api.delete('/crm/leads/:id', wrap((req, res) => {
  const l = leadOf(req)
  q.run('DELETE FROM crm_leads WHERE id = ?', String(l.id))
  res.status(204).end()
}))
api.post('/crm/leads/:id/call', wrap(async (req, res) => {
  requirePaid(req, 'Calling leads by phone')
  const l = leadOf(req)
  const agentId = String(req.body?.agentId ?? '')
  const agent = q.get<AgentRow>('SELECT * FROM agents WHERE id = ? AND user_id = ?', agentId, uidOf(req))
  if (!agent) throw new HttpError(400, 'Choose one of your agents.')
  const busyReason = cannotDial(uidOf(req)); if (busyReason) throw new HttpError(429, busyReason)
  const id = await createCall({ userId: uidOf(req), agentId: agent.id, to: String(l.phone), provider: providerOf(req.body) })
  q.run("UPDATE crm_leads SET last_call_id = ?, stage = CASE WHEN stage = 'New' THEN 'Contacted' ELSE stage END, updated_at = datetime('now') WHERE id = ?", id, String(l.id))
  res.status(202).json({ id, provider: q.get<{ provider: string }>('SELECT provider FROM calls WHERE id = ?', id)?.provider })
}))

/* ---------- incoming calls: dashboard, numbers, knowledge base, services, requests, alerts ---------- */
api.use(inboundApi)
/* ---------- Integration Hub: Sheets, CRM, WhatsApp, Calendar, webhooks, API keys ---------- */
api.use(integrationsApi)
