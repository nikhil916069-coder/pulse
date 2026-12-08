// End-to-end tests for the Integration Hub. Run: npm run test:integrations
//
// Starts a throwaway Pulse server on its own empty database, plus a local stand-in for Google, Meta (WhatsApp),
// HubSpot and Salesforce. The server reaches the stand-in through INTEGRATIONS_MOCK_URL, which only works outside
// production. No real provider is contacted and no real credentials are used: every token below is fake.
// A local receiver plays the customer's webhook endpoint (WEBHOOK_ALLOW_PRIVATE=true, also development-only).
// A second check runs the address safety rules without that flag, as production would.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const PORT = 8790, MOCK_PORT = 8791, HOOK_PORT = 8792
const BASE = `http://127.0.0.1:${PORT}`
const dir = mkdtempSync(join(tmpdir(), 'pulse-int-'))
const DB = join(dir, 'pulse.db')
const JWT = randomBytes(32).toString('hex')
let passed = 0, failed = 0
const check = (name: string, ok: unknown, extra?: unknown) => {
  if (ok) { passed++; console.log(`  ok   ${name}`) } else { failed++; console.log(`  FAIL ${name}`, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)) }
}
const section = (s: string) => console.log(`\n${s}`)
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/* ---------------- stand-in providers ---------------- */
const seen: { method: string; path: string; body: string; auth: string }[] = []
const ctl = { refreshFails: false, waSendFailOnce: 0 as 0 | 400 | 500, hubspotDown: false }
const body = (req: IncomingMessage) => new Promise<string>((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b)) })
const mock: Server = createServer(async (req, res) => {
  const b = await body(req), url = new URL(req.url ?? '/', 'http://x'), p = url.pathname, auth = String(req.headers.authorization ?? '')
  seen.push({ method: req.method ?? '', path: p + url.search, body: b, auth })
  const json = (status: number, data: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)) }
  // Google OAuth
  if (p === '/oauth2.googleapis.com/token') {
    const f = new URLSearchParams(b)
    if (f.get('grant_type') === 'authorization_code') {
      if (f.get('code') !== 'good-code' || !f.get('code_verifier')) return json(400, { error: 'invalid_grant' })
      const scope = f.get('redirect_uri') ? 'openid email https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.metadata.readonly https://www.googleapis.com/auth/calendar' : ''
      return json(200, { access_token: 'g-access-1', refresh_token: 'g-refresh-1', expires_in: 3600, scope })
    }
    if (f.get('grant_type') === 'refresh_token') return ctl.refreshFails ? json(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }) : json(200, { access_token: 'g-access-2', expires_in: 3600 })
  }
  if (p === '/oauth2.googleapis.com/revoke') return json(200, {})
  if (p === '/openidconnect.googleapis.com/v1/userinfo') return json(200, { email: 'owner@example.test', sub: 'g-123' })
  if (p.startsWith('/www.googleapis.com/') || p.startsWith('/sheets.googleapis.com/')) {
    if (!/^Bearer g-access-\d$/.test(auth)) return json(401, { error: { message: 'Invalid Credentials' } })
    if (p === '/www.googleapis.com/drive/v3/files') return json(200, { files: [{ id: 'sheet_abcdefghijk', name: 'Customers', modifiedTime: '2026-12-01T00:00:00Z' }] })
    if (p === '/sheets.googleapis.com/v4/spreadsheets/sheet_abcdefghijk') return json(200, { properties: { title: 'Customers' }, sheets: [{ properties: { title: 'Leads', gridProperties: { rowCount: 10 } } }] })
    if (p.startsWith('/sheets.googleapis.com/v4/spreadsheets/sheet_abcdefghijk/values/') && req.method === 'GET') {
      if (p.includes('A1%3AZ') || p.includes('A1:Z')) return json(200, { values: [['Full name', 'Mobile', 'Email'], ['Asha Rao', '9876500001', 'asha@example.test'], ['Ravi K', '+91 98765 00002', ''], ['Asha again', '98765-00001', ''], ['No phone', '', ''], ['Bad phone', '12', '']] })
      return json(200, { values: [] }) // A1 header check for export: empty, so Pulse writes headers
    }
    if (p.endsWith(':append')) return json(200, { updates: { updatedRows: 1 } })
    if (p === '/www.googleapis.com/calendar/v3/users/me/calendarList') return json(200, { items: [{ id: 'primary@example.test', summary: 'Work', primary: true, accessRole: 'owner' }] })
    if (p.startsWith('/www.googleapis.com/calendar/v3/calendars/') && p.endsWith('/events') && req.method === 'GET') {
      const busy = (url.searchParams.get('timeMin') ?? '').includes('T04:30') // 10:00 in India
      return json(200, { items: busy ? [{ id: 'evt1', status: 'confirmed', summary: 'Dentist', start: { dateTime: '2027-01-11T10:00:00+05:30' } }, { id: 'evt2', transparency: 'transparent', status: 'confirmed' }] : [{ id: 'evt3', transparency: 'transparent', status: 'confirmed', summary: 'Free time', start: { date: '2027-01-11' } }] })
    }
  }
  // Meta Graph (WhatsApp)
  if (p.startsWith('/graph.facebook.com/v21.0/')) {
    if (auth !== 'Bearer EAAtestwhatsapptoken0001') return json(401, { error: { message: 'Invalid OAuth access token.', code: 190 } })
    if (p === '/graph.facebook.com/v21.0/1234567890' && req.method === 'GET') return json(200, { display_phone_number: '+91 90000 00000', verified_name: 'Sparkle' })
    if (p === '/graph.facebook.com/v21.0/9876543210/message_templates') return json(200, { data: [
      { name: 'call_summary', language: 'en', status: 'APPROVED', category: 'UTILITY', components: [{ type: 'BODY', text: 'Hi {{1}}, thanks for calling {{2}}. {{3}}' }] },
      { name: 'draft_one', language: 'en', status: 'PENDING', category: 'MARKETING', components: [] },
    ] })
    if (p === '/graph.facebook.com/v21.0/1234567890/messages') {
      if (ctl.waSendFailOnce) { const s = ctl.waSendFailOnce; ctl.waSendFailOnce = 0; return json(s, { error: { message: s === 500 ? 'Service temporarily unavailable' : '(#131026) Message undeliverable' } }) }
      return json(200, { messages: [{ id: `wamid.${randomUUID()}` }] })
    }
  }
  // HubSpot
  if (p.startsWith('/api.hubapi.com/')) {
    if (ctl.hubspotDown) return json(503, { message: 'Service unavailable' })
    if (auth !== 'Bearer pat-tst-fakefakefakefakefake0000') return json(401, { message: 'Authentication credentials not found.' })
    if (p === '/api.hubapi.com/account-info/v3/details') return json(200, { portalId: 4242 })
    if (p === '/api.hubapi.com/crm/v3/objects/contacts' && req.method === 'GET') return json(200, { results: [
      { id: 'h1', properties: { firstname: 'Meena', lastname: 'S', phone: '+919876500010', email: 'meena@example.test' } },
      { id: 'h2', properties: { firstname: 'Kiran', lastname: '', phone: '', mobilephone: '9876500011' } },
      { id: 'h3', properties: { firstname: 'Asha', lastname: 'Dup', phone: '+919876500001' } },
    ] })
    if (p === '/api.hubapi.com/crm/v3/objects/contacts/search') return json(200, { results: JSON.parse(b).filterGroups?.[0]?.filters?.[0]?.value === '+919876500010' ? [{ id: 'h1' }] : [] })
    if (p === '/api.hubapi.com/crm/v3/objects/contacts' && req.method === 'POST') return json(201, { id: 'h-new' })
    if (p === '/api.hubapi.com/crm/v3/objects/notes') return json(201, { id: 'n1' })
    if (p.startsWith('/api.hubapi.com/crm/v3/objects/contacts/')) return json(200, { id: 'h1' })
  }
  // Salesforce
  if (p === '/login.salesforce.com/services/oauth2/token') {
    const f = new URLSearchParams(b)
    if (f.get('grant_type') === 'authorization_code') return f.get('code') === 'sf-code' ? json(200, { access_token: 'sf-access', refresh_token: 'sf-refresh', instance_url: 'https://acme.my.salesforce.com', id: 'https://login.salesforce.com/id/00D1/0051' }) : json(400, { error: 'invalid_grant' })
    return json(200, { access_token: 'sf-access-2' })
  }
  if (p === '/login.salesforce.com/id/00D1/0051') return json(200, { username: 'admin@acme.test', organization_id: '00D1' })
  if (p.startsWith('/acme.my.salesforce.com/services/data/v60.0/')) {
    if (p.endsWith('/query')) return json(200, { records: [{ Id: '00Q1', FirstName: 'Sana', LastName: 'M', Phone: '+919876500020' }] })
    return json(200, { totalSize: 0, records: [] })
  }
  // A custom REST CRM (user-supplied address)
  if (p === '/crm/me') return req.headers['x-api-key'] === 'rest-secret' ? json(200, { ok: true }) : json(401, { error: 'bad key' })
  if (p === '/crm/contacts') return json(200, { data: [{ id: 'r1', name: 'Rest Person', phone: '+919876500030' }] })
  if (p === '/crm/activities' || p === '/crm/leads') return json(201, { ok: true })
  json(404, { error: { message: `mock has no route ${req.method} ${p}` } })
})

/* ---------------- the customer's webhook receiver ---------------- */
const received: { headers: IncomingMessage['headers']; body: string }[] = []
let hookStatus = 200
const hookServer: Server = createServer(async (req, res) => { const b = await body(req); received.push({ headers: req.headers, body: b }); res.writeHead(hookStatus); res.end('ok') })

/* ---------------- helpers ---------------- */
const b64 = (s: string) => Buffer.from(s).toString('base64url')
const tokenFor = (sub: string) => { const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })), now = Math.floor(Date.now() / 1000), p = b64(JSON.stringify({ sub, v: 0, iat: now, exp: now + 3600 })); return `${h}.${p}.${createHmac('sha256', JWT).update(`${h}.${p}`).digest('base64url')}` }
type R = { status: number; data: any; headers: Headers }
async function call(user: string | null, method: string, path: string, data?: unknown, extra: Record<string, string> = {}): Promise<R> {
  const res = await fetch(BASE + path, { method, redirect: 'manual', headers: { ...(user ? { Authorization: `Bearer ${tokenFor(user)}` } : {}), ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}), ...extra }, body: data !== undefined ? JSON.stringify(data) : undefined })
  const text = await res.text(); let d: any = text; try { d = JSON.parse(text) } catch { /* text */ }
  return { status: res.status, data: d, headers: res.headers }
}
const api = (u: string, m: string, p: string, d?: unknown) => call(u, m, `/api${p}`, d)
const v1 = (key: string, m: string, p: string, d?: unknown) => call(null, m, `/v1${p}`, d, { Authorization: `Bearer ${key}` })

let server: ChildProcess | null = null
function startServer() {
  server = spawn(process.execPath, ['src/index.ts'], {
    cwd: join(import.meta.dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_ENV: 'development', PORT: String(PORT), DATABASE_PATH: DB, JWT_SECRET: JWT,
      PUBLIC_URL: BASE, INTEGRATION_ENCRYPTION_KEY: randomBytes(32).toString('base64'), INTEGRATIONS_MOCK_URL: `http://127.0.0.1:${MOCK_PORT}`, WEBHOOK_ALLOW_PRIVATE: 'true',
      GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'test-secret', SALESFORCE_CLIENT_ID: 'sf-test', SALESFORCE_CLIENT_SECRET: 'sf-secret',
    },
  })
  let log = ''
  server.stdout?.on('data', (c) => (log += c)); server.stderr?.on('data', (c) => (log += c))
  server.on('exit', (code) => { if (code && code !== 0) console.log(`server exited ${code}\n${log.slice(-2000)}`) })
  return () => log
}

async function main() {
  await new Promise<void>((r) => mock.listen(MOCK_PORT, '127.0.0.1', r))
  await new Promise<void>((r) => hookServer.listen(HOOK_PORT, '127.0.0.1', r))
  const logs = startServer()
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${BASE}/api/health`)).status < 500) break } catch { /* starting */ } await wait(250) }

  // Users and data, written straight into the test database the server just created.
  const db = new DatabaseSync(DB)
  db.exec('PRAGMA busy_timeout = 5000')
  // One user per section: the hub limits each account to a few sync calls a minute, and that limit is real.
  const users = ['usr_test_a', 'usr_test_b', 'usr_test_c', 'usr_test_d', 'usr_test_a2', 'usr_test_e', 'usr_test_f', 'usr_test_g', 'usr_test_h']
  for (const u of users) db.prepare("INSERT INTO users (id, name, email, business, password_hash) VALUES (?, ?, ?, 'Test Co', 'x')").run(u, u, `${u}@example.test`)
  const [A, B, C, D, A2, E, F, G, H] = users
  db.prepare("INSERT INTO agents (id, user_id, name, objective) VALUES ('agt_a', ?, 'Meera', 'Help')").run(A)
  db.prepare("INSERT INTO agents (id, user_id, name, objective) VALUES ('agt_a2', ?, 'Meera', 'Help')").run(A2)
  db.prepare("INSERT INTO calls (id, user_id, agent_id, direction, to_number, provider, status, outcome, summary) VALUES ('call_a1', ?, 'agt_a2', 'outbound', '+919876500010', 'twilio', 'completed', 'Interested', 'Wants a quote')").run(A2)
  db.prepare("INSERT INTO agents (id, user_id, name, objective) VALUES ('agt_c', ?, 'Gunny', 'Help')").run(C)
  db.prepare("INSERT INTO calls (id, user_id, agent_id, direction, to_number, provider, status, outcome, summary) VALUES ('call_c1', ?, 'agt_c', 'outbound', '+919876500010', 'twilio', 'completed', 'Interested', 'Wants a quote')").run(C)

  /* ---------- overview ---------- */
  section('Overview and sign-in')
  let r = await call(null, 'GET', '/api/integrations')
  check('integrations need a Pulse sign-in (401)', r.status === 401)
  r = await api(A, 'GET', '/integrations')
  check('overview lists six providers, all disconnected', r.status === 200 && r.data.integrations.length === 6 && r.data.integrations.every((i: any) => i.status === 'disconnected'), r.data)
  check('overview never contains credentials', !JSON.stringify(r.data).match(/encrypted|access_token|refresh_token|app_secret/))

  /* ---------- Google Sheets ---------- */
  section('Google Sheets (OAuth, import with dedupe, export, token refresh, expiry)')
  r = await api(A, 'POST', '/integrations/google_sheets/connect')
  const consent = new URL(r.data.redirect)
  check('connect returns Google consent page with PKCE and state', consent.host === 'accounts.google.com' && consent.searchParams.get('code_challenge_method') === 'S256' && !!consent.searchParams.get('state'), r.data)
  const state = consent.searchParams.get('state')!
  r = await call(null, 'GET', `/oauth/google/callback?state=${state}&code=bad-code`)
  check('a refused code ends in an error redirect', r.status === 303 && /error=/.test(r.headers.get('location') ?? ''), r.headers.get('location'))
  r = await call(null, 'GET', `/oauth/google/callback?state=${state}&code=good-code`)
  check('a used state cannot be replayed', /expired/.test(decodeURIComponent(r.headers.get('location') ?? '')), r.headers.get('location'))
  const state2 = new URL((await api(A, 'POST', '/integrations/google_sheets/connect')).data.redirect).searchParams.get('state')!
  r = await call(null, 'GET', `/oauth/google/callback?state=${state2}&code=good-code`)
  check('callback connects and returns to the integration page', /\/app\/integrations\/google_sheets\?connected=1/.test(r.headers.get('location') ?? ''), r.headers.get('location'))
  const raw = db.prepare("SELECT encrypted_credentials c FROM user_integrations WHERE user_id = ? AND provider = 'google_sheets'").get(A) as { c: string }
  check('tokens are stored encrypted (AES-GCM v1 format, no plain token)', raw.c.startsWith('v1.') && !raw.c.includes('g-refresh-1'))
  r = await api(A, 'GET', '/integrations/google_sheets')
  check('status connected with account label', r.data.status === 'connected' && r.data.account === 'owner@example.test', r.data)
  r = await api(A, 'GET', '/integrations/google_sheets/spreadsheets')
  check('lists spreadsheets', r.status === 200 && r.data[0]?.id === 'sheet_abcdefghijk', r.data)
  r = await api(A, 'POST', '/integrations/google_sheets/preview', { spreadsheet_id: 'sheet_abcdefghijk', sheet: 'Leads' })
  check('preview suggests Mobile → phone and Full name → name', r.data.suggested?.Mobile === 'phone' && r.data.suggested?.['Full name'] === 'name' && r.data.total === 5, r.data)
  r = await api(A, 'POST', '/integrations/google_sheets/import', { spreadsheet_id: 'sheet_abcdefghijk', spreadsheet_name: 'Customers', sheet: 'Leads', mapping: { 'Full name': 'name' }, country: '91' })
  check('import without a phone column is refused', r.status === 400, r.data)
  r = await api(A, 'POST', '/integrations/google_sheets/import', { spreadsheet_id: 'sheet_abcdefghijk', spreadsheet_name: 'Customers', sheet: 'Leads', mapping: { 'Full name': 'name', Mobile: 'phone', Email: 'email' }, country: '91' })
  check('import adds 2, skips 1 in-sheet duplicate, flags 2 invalid', r.data.added === 2 && r.data.duplicates === 1 && r.data.invalid === 2, r.data)
  r = await api(A, 'POST', '/integrations/google_sheets/import', { spreadsheet_id: 'sheet_abcdefghijk', spreadsheet_name: 'Customers', sheet: 'Leads', mapping: { 'Full name': 'name', Mobile: 'phone' }, country: '91' })
  check('importing again adds nothing (dedupe by phone)', r.data.added === 0 && r.data.duplicates === 3, r.data)
  const s3 = new URL((await api(A2, 'POST', '/integrations/google_sheets/connect')).data.redirect).searchParams.get('state')!
  await call(null, 'GET', `/oauth/google/callback?state=${s3}&code=good-code`)
  r = await api(A2, 'POST', '/integrations/google_sheets/export', { spreadsheet_id: 'sheet_abcdefghijk', sheet: 'Leads', days: 30 })
  const append = seen.filter((s) => s.path.includes(':append')).pop()
  check('export appends finished calls with a header row', r.data.exported === 1 && append && JSON.parse(append.body).values[0][0] === 'Date', { r: r.data, append: append?.body })
  db.prepare("UPDATE user_integrations SET token_expires_at = '2000-01-01T00:00:00Z' WHERE user_id = ? AND provider = 'google_sheets'").run(A2)
  r = await api(A2, 'GET', '/integrations/google_sheets/spreadsheets')
  check('an expired access token is refreshed automatically', r.status === 200 && seen.some((s) => s.auth === 'Bearer g-access-2'))
  db.prepare("UPDATE user_integrations SET token_expires_at = '2000-01-01T00:00:00Z' WHERE user_id = ? AND provider = 'google_sheets'").run(A2)
  ctl.refreshFails = true
  r = await api(A2, 'POST', '/integrations/google_sheets/test')
  const st = (await api(A2, 'GET', '/integrations/google_sheets')).data
  check('a revoked refresh token marks the connection "expired"', r.status === 400 && st.status === 'expired', { r: r.data, st: st.status })
  ctl.refreshFails = false
  r = await api(A2, 'GET', '/integrations/google_sheets/logs')
  check('activity log records connect, export and the failed test', ['connect', 'export', 'test'].every((t) => r.data.some((l: any) => l.sync_type === t)), r.data.map((l: any) => l.sync_type))
  r = await api(A2, 'DELETE', '/integrations/google_sheets')
  const after = db.prepare("SELECT connection_status s, encrypted_credentials c FROM user_integrations WHERE user_id = ? AND provider = 'google_sheets'").get(A2) as { s: string; c: string | null }
  check('disconnect wipes stored credentials', r.status < 300 && after.s === 'disconnected' && !after.c, after)

  /* ---------- Google Calendar ---------- */
  section('Google Calendar (conflict check)')
  const cs = new URL((await api(E, 'POST', '/integrations/google_calendar/connect')).data.redirect).searchParams.get('state')!
  r = await call(null, 'GET', `/oauth/google/callback?state=${cs}&code=good-code`)
  check('calendar connects through its own OAuth', /google_calendar\?connected=1/.test(r.headers.get('location') ?? ''), r.headers.get('location'))
  r = await api(E, 'GET', '/integrations/google_calendar/calendars')
  check('lists writable calendars', r.data[0]?.id === 'primary@example.test', r.data)
  r = await api(E, 'PUT', '/integrations/google_calendar/settings', { calendar_id: 'primary@example.test', check_conflicts: true, sync_bookings: true, duration_min: 30 })
  check('saves calendar settings', r.status === 200, r.data)
  r = await api(E, 'POST', '/integrations/google_calendar/check', { date: '2027-01-11', time: '10:00' })
  check('a busy slot is reported as taken', r.data.free === false, r.data)
  r = await api(E, 'POST', '/integrations/google_calendar/check', { date: '2027-01-11', time: '11:00' })
  check('a slot with only "free" events is free', r.data.free === true, r.data)

  /* ---------- WhatsApp ---------- */
  section('WhatsApp Business (credentials check, templates, send, failure and retry, signed receipts, replay)')
  r = await api(B, 'POST', '/integrations/whatsapp/connect', { access_token: 'EAAwrongtoken000000000000', phone_number_id: '1234567890', waba_id: '9876543210' })
  check('a wrong token is rejected by Meta and nothing is saved', r.status >= 400 && (await api(B, 'GET', '/integrations/whatsapp')).data.status === 'disconnected', r.data)
  const appSecret = randomBytes(16).toString('hex')
  r = await api(B, 'POST', '/integrations/whatsapp/connect', { access_token: 'EAAtestwhatsapptoken0001', phone_number_id: '1234567890', waba_id: '9876543210', app_secret: appSecret })
  check('valid credentials connect', r.status === 200, r.data)
  const wa = (await api(B, 'GET', '/integrations/whatsapp')).data
  check('webhook callback URL and verify token are provided', /\/hooks\/whatsapp\/[\w-]+$/.test(wa.webhook?.callback_url) && wa.webhook?.verify_token && wa.webhook?.receipts === true, wa.webhook)
  const hookPath = new URL(wa.webhook.callback_url).pathname
  r = await call(null, 'GET', `${hookPath}?hub.mode=subscribe&hub.verify_token=${wa.webhook.verify_token}&hub.challenge=12345`)
  check('Meta handshake with the right verify token returns the challenge', r.status === 200 && String(r.data) === '12345', r.data)
  r = await call(null, 'GET', `${hookPath}?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345`)
  check('handshake with a wrong verify token is refused', r.status === 403)
  r = await api(B, 'GET', '/integrations/whatsapp/templates')
  check('only approved templates are listed, with variable count', r.data.length === 1 && r.data[0].variables === 3, r.data)
  ctl.waSendFailOnce = 400
  r = await api(B, 'POST', '/integrations/whatsapp/send', { phone: '+919876500040', template: 'call_summary', language: 'en', variables: ['Asha', 'Sparkle', 'Thanks'], purpose: 'follow_up' })
  check('a permanent Meta error marks the message failed', r.data.status === 'failed' && /undeliverable/.test(r.data.error), r.data)
  const failedId = r.data.id
  r = await api(B, 'POST', `/integrations/whatsapp/messages/${failedId}/retry`)
  check('retrying a failed message sends it', r.data.status === 'sent', r.data)
  ctl.waSendFailOnce = 500
  r = await api(B, 'POST', '/integrations/whatsapp/send', { phone: '+919876500041', template: 'call_summary', language: 'en', variables: ['A', 'B', 'C'], purpose: 'follow_up' })
  check('a temporary Meta error schedules an automatic retry', r.data.status === 'retrying', r.data)
  const wamid = (db.prepare('SELECT wamid FROM whatsapp_messages WHERE id = ?').get(failedId) as { wamid: string }).wamid
  const receipt = (status: string) => JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { statuses: [{ id: wamid, status, timestamp: String(Date.now()) }] } }] }] })
  const sign = (b: string, secret = appSecret) => `sha256=${createHmac('sha256', secret).update(b).digest('hex')}`
  const post = (b: string, sig: string) => fetch(BASE + hookPath, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sig }, body: b })
  check('a receipt with a forged signature is refused (401)', (await post(receipt('read'), sign(receipt('read'), 'f'.repeat(32)))).status === 401)
  check('a receipt with no signature is refused (401)', (await post(receipt('read'), '')).status === 401)
  check('a correctly signed receipt is accepted', (await post(receipt('read'), sign(receipt('read')))).status === 200)
  const statusNow = () => (db.prepare('SELECT status FROM whatsapp_messages WHERE id = ?').get(failedId) as { status: string }).status
  check('message status becomes "read"', statusNow() === 'read', statusNow())
  check('a replayed receipt is acknowledged but ignored', (await post(receipt('read'), sign(receipt('read')))).status === 200)
  await post(receipt('delivered'), sign(receipt('delivered')))
  check('a late "delivered" never downgrades "read"', statusNow() === 'read', statusNow())

  /* ---------- CRM ---------- */
  section('CRM (HubSpot, Salesforce, custom REST)')
  r = await api(C, 'POST', '/integrations/hubspot/connect', { token: 'pat-tst-wrongwrongwrongwrong0000' })
  check('HubSpot: a wrong token is rejected', r.status >= 400, r.data)
  r = await api(C, 'POST', '/integrations/hubspot/connect', { token: 'pat-tst-fakefakefakefakefake0000' })
  check('HubSpot: a private app token connects', r.status === 200 && (await api(C, 'GET', '/integrations/hubspot')).data.account?.includes('4242'), r.data)
  r = await api(C, 'POST', '/integrations/hubspot/import')
  check('HubSpot: imports contacts (mobile used when phone is empty)', r.data.added === 3, r.data)
  r = await api(C, 'POST', '/integrations/hubspot/import')
  check('HubSpot: re-import does not duplicate', r.data.added === 0, r.data)
  r = await api(C, 'PUT', '/integrations/hubspot/settings', { export_calls: true, update_status: true, status_property: 'hs_lead_status', status_map: { Interested: 'OPEN_DEAL' } })
  r = await api(C, 'POST', '/integrations/hubspot/export', { days: 7 })
  check('HubSpot: export writes a note and updates lead status', r.data.exported === 1 && seen.some((s) => s.path.includes('/crm/v3/objects/notes')) && seen.some((s) => s.method === 'PATCH' && s.body.includes('OPEN_DEAL')), r.data)
  ctl.hubspotDown = true
  r = await api(C, 'POST', '/integrations/hubspot/export', { days: 7 })
  check('HubSpot: a provider outage is reported, not hidden', r.data.failed === 1 && r.data.exported === 0, r.data)
  ctl.hubspotDown = false
  r = await api(F, 'POST', '/integrations/salesforce/connect')
  const sfState = new URL(r.data.redirect).searchParams.get('state')!
  r = await call(null, 'GET', `/oauth/salesforce/callback?state=${sfState}&code=sf-code`)
  check('Salesforce: OAuth callback connects', /salesforce\?connected=1/.test(r.headers.get('location') ?? ''), r.headers.get('location'))
  r = await api(F, 'POST', '/integrations/salesforce/import')
  check('Salesforce: imports leads with SOQL', r.data.added === 1, r.data)
  r = await api(G, 'POST', '/integrations/crm_rest/connect', { base_url: `http://127.0.0.1:${MOCK_PORT}/crm`, auth_header: 'X-API-Key', auth_value: 'wrong', test_path: '/me' })
  check('Custom CRM: a failing test call is not saved as connected', r.status >= 400, r.data)
  r = await api(G, 'POST', '/integrations/crm_rest/connect', { base_url: `http://127.0.0.1:${MOCK_PORT}/crm`, auth_header: 'X-API-Key', auth_value: 'rest-secret', test_path: '/me', import_path: '/contacts', export_path: '/activities' })
  check('Custom CRM: connects after a successful test call', r.status === 200, r.data)
  r = await api(G, 'POST', '/integrations/crm_rest/import')
  check('Custom CRM: imports from the user\'s endpoint', r.data.added === 1, r.data)

  /* ---------- Webhooks ---------- */
  section('Webhooks (signature, events, failure, retry, isolation)')
  r = await api(H, 'POST', '/webhooks', { url: `http://127.0.0.1:${HOOK_PORT}/pulse`, description: 'Test', events: ['lead.created', 'call.completed'] })
  check('creating a webhook returns the signing secret once', r.status === 201 || r.status === 200, r.data)
  const hook = r.data, secret = hook.secret as string
  check('the list never shows the secret again', !JSON.stringify((await api(H, 'GET', '/webhooks')).data).includes(secret))
  received.length = 0
  r = await api(H, 'POST', `/webhooks/${hook.id}/test`)
  const got = received[0]
  const sigHeader = String(got?.headers['pulse-signature'] ?? '')
  const [, t, v] = /t=(\d+),v1=([a-f0-9]{64})/.exec(sigHeader) ?? []
  check('test delivery arrives with a valid HMAC signature', r.data.delivery_status === 'delivered' && v === createHmac('sha256', secret).update(`${t}.${got.body}`).digest('hex'), { r: r.data, sigHeader })
  check('delivery carries event name and id headers', got?.headers['pulse-event'] === 'webhook.test' && !!got?.headers['pulse-event-id'])
  received.length = 0
  r = await api(H, 'POST', '/crm/leads', { name: 'Webhook Lead', phone: '+919876500050' })
  for (let i = 0; i < 30 && !received.some((x) => x.headers['pulse-event'] === 'lead.created'); i++) await wait(150)
  check('a real event (lead.created) is delivered', received.some((x) => x.headers['pulse-event'] === 'lead.created' && JSON.parse(x.body).data?.phone === '+919876500050'), received.map((x) => x.headers['pulse-event']))
  hookStatus = 500; received.length = 0
  r = await api(H, 'POST', `/webhooks/${hook.id}/test`)
  check('a 500 from the receiver is recorded as a failure with retry scheduled', r.data.delivery_status === 'retrying' && r.data.response_status === 500, r.data)
  const dl = (await api(H, 'GET', `/webhooks/deliveries?webhook_id=${hook.id}`)).data.find((d: any) => d.delivery_status === 'retrying')
  check('the delivery log shows the next attempt time', dl && dl.next_attempt_at > Date.now(), dl)
  hookStatus = 200
  r = await api(H, 'POST', `/webhooks/deliveries/${dl.id}/retry`)
  const after2 = (await api(H, 'GET', `/webhooks/deliveries/${dl.id}`)).data
  check('a manual retry delivers it', after2.delivery_status === 'delivered' && after2.attempt_count === 2, after2)
  const rot = await api(H, 'POST', `/webhooks/${hook.id}/rotate`)
  received.length = 0; await api(H, 'POST', `/webhooks/${hook.id}/test`)
  const [, t2, v2] = /t=(\d+),v1=([a-f0-9]{64})/.exec(String(received[0]?.headers['pulse-signature'])) ?? []
  check('after rotating, deliveries are signed with the new secret only', rot.data.secret !== secret && v2 === createHmac('sha256', rot.data.secret).update(`${t2}.${received[0].body}`).digest('hex'))
  r = await api(H, 'POST', '/webhooks', { url: 'ftp://example.com/x', events: ['lead.created'] })
  check('a non-http(s) address is refused', r.status === 400, r.data)
  r = await api(H, 'POST', '/webhooks', { url: 'https://user:pass@example.com/x', events: ['lead.created'] })
  check('an address with a password in it is refused', r.status === 400, r.data)
  r = await api(D, 'GET', '/webhooks')
  check('another user sees none of these webhooks', r.data.webhooks.length === 0)
  check('another user cannot change, test or delete it (404)', (await api(D, 'PATCH', `/webhooks/${hook.id}`, { active: false })).status === 404 && (await api(D, 'POST', `/webhooks/${hook.id}/test`)).status === 404 && (await api(D, 'DELETE', `/webhooks/${hook.id}`)).status === 404)
  check('another user cannot read or retry its deliveries (404)', (await api(D, 'GET', `/webhooks/deliveries/${dl.id}`)).status === 404 && (await api(D, 'POST', `/webhooks/deliveries/${dl.id}/retry`)).status === 404)
  check('another user cannot read this user\'s integrations', (await api(D, 'GET', '/integrations/hubspot')).data.status === 'disconnected')

  /* ---------- API keys ---------- */
  section('REST API keys (hashing, permissions, revocation, rate limit, isolation)')
  r = await api(D, 'POST', '/api-keys', { name: 'Reader', permissions: ['leads:read', 'calls:read'], expires_days: 30 })
  const key = r.data.key as string
  check('a key is created and shown once', /^pls_live_[\w-]{40,}$/.test(key), r.data)
  const stored = db.prepare('SELECT key_hash, key_prefix FROM user_api_keys WHERE id = ?').get(r.data.id) as { key_hash: string; key_prefix: string }
  check('only a hash and prefix are stored', stored.key_hash.length === 64 && !stored.key_hash.includes(key) && key.startsWith(stored.key_prefix))
  check('the key list never includes the key', !JSON.stringify((await api(D, 'GET', '/api-keys')).data).includes(key))
  r = await v1(key, 'GET', '/me')
  check('GET /v1/me works with the key', r.status === 200 && r.headers.get('x-ratelimit-limit') === '60', r.data)
  r = await v1('pls_live_' + 'x'.repeat(43), 'GET', '/me')
  check('an unknown key gets 401', r.status === 401)
  r = await call(null, 'GET', '/v1/me')
  check('no key gets 401', r.status === 401)
  r = await v1(key, 'POST', '/leads', { name: 'X', phone: '+919876500060' })
  check('a read-only key cannot add leads (403)', r.status === 403, r.data)
  r = await v1(key, 'POST', '/calls', { agent_id: 'agt_a', phone: '+919876500061' })
  check('a key without calls:write cannot start calls (403)', r.status === 403, r.data)
  const aLead = (db.prepare('SELECT id FROM crm_leads WHERE user_id = ? LIMIT 1').get(A) as { id: string }).id
  r = await v1(key, 'GET', `/leads/${aLead}`)
  check('a key cannot read another user\'s lead (404)', r.status === 404)
  r = await v1(key, 'GET', '/leads')
  check('lead list only has the key owner\'s leads', r.status === 200 && r.data.data.length === 0, r.data)
  const w = await api(D, 'POST', '/api-keys', { name: 'Writer', permissions: ['leads:write', 'leads:read'], expires_days: null })
  r = await v1(w.data.key, 'POST', '/leads', { name: 'Api Lead', phone: '9876500070' })
  check('a write key adds a lead (201)', r.status === 201 && r.data.phone === '+919876500070', r.data)
  r = await v1(w.data.key, 'POST', '/leads', { name: 'Again', phone: '+919876500070' })
  check('a duplicate phone returns 409', r.status === 409, r.data)
  r = await v1(w.data.key, 'PATCH', `/leads/${aLead}`, { stage: 'Won' })
  check('a key cannot edit another user\'s lead (404)', r.status === 404)
  await api(D, 'DELETE', `/api-keys/${w.data.id}`)
  r = await v1(w.data.key, 'GET', '/me')
  check('a revoked key stops working at once (401)', r.status === 401 && /revoked/.test(r.data.error), r.data)
  check('another user cannot revoke this user\'s key (404)', (await api(A, 'DELETE', `/api-keys/${(await api(D, 'GET', '/api-keys')).data.keys[0].id}`)).status === 404)
  let limited = 0
  for (let i = 0; i < 62; i++) if ((await v1(key, 'GET', '/me')).status === 429) limited++
  check('the 61st request in a minute gets 429', limited >= 1, { limited })
  r = await api(D, 'GET', '/api-keys/usage')
  check('usage is logged per request', r.data.today >= 60, r.data.today)

  /* ---------- existing features still work ---------- */
  section('Existing features')
  for (const p of ['/agents', '/calls', '/crm/leads', '/inbound/summary', '/inbound/calls', '/bookings']) {
    r = await api(A, 'GET', p)
    check(`GET /api${p} still answers`, r.status === 200, { status: r.status, data: r.data })
  }
  check('server log has no unhandled errors', !/Unhandled|TypeError|ReferenceError/.test(logs()), logs().slice(-1500))
  db.close()
}

/* ---------------- address safety rules as in production (no WEBHOOK_ALLOW_PRIVATE) ---------------- */
function ssrfChecks() {
  section('Address safety without the development flag')
  const code = `
    const { checkUrl, privateAddress, safeRequest, encrypt, decrypt } = await import(${JSON.stringify(new URL('../src/integrations/core.ts', import.meta.url).href)})
    const out = {}
    for (const u of ['http://example.com/x','https://localhost/x','https://127.0.0.1/x','https://10.0.0.5/x','https://192.168.1.1/x','https://169.254.169.254/latest/meta-data','https://[::1]/x','https://[::ffff:127.0.0.1]/x','https://service.internal/x','https://example.com:22/x','https://example.com/hook'])
      out[u] = 'error' in checkUrl(u) ? 'blocked' : 'allowed'
    out.privateCGNAT = privateAddress('100.64.1.1'); out.publicIp = privateAddress('8.8.8.8')
    try { await safeRequest('https://127.0.0.1:8443/x'); out.direct = 'sent' } catch (e) { out.direct = e.message }
    const box = encrypt('secret-value'); out.roundTrip = decrypt(box) === 'secret-value'
    const parts = box.split('.'); parts[3] = Buffer.from('tampered').toString('base64url')
    out.tamper = decrypt(parts.join('.')) === null ? 'rejected' : 'accepted'
    console.log(JSON.stringify(out))`
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: join(import.meta.dirname, '..'), env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_ENV: 'production', DATABASE_PATH: join(dir, 'ssrf.db'), JWT_SECRET: JWT, INTEGRATION_ENCRYPTION_KEY: randomBytes(32).toString('base64') }, encoding: 'utf8' })
  let o: Record<string, unknown> = {}
  try { o = JSON.parse(r.stdout.trim().split('\n').pop() ?? '{}') } catch { console.log(r.stdout, r.stderr) }
  for (const [u, v] of Object.entries(o).filter(([k]) => k.includes('://'))) check(`${u} is ${u === 'https://example.com/hook' ? 'allowed' : 'blocked'}`, u === 'https://example.com/hook' ? v === 'allowed' : v === 'blocked', v)
  check('CGNAT range counts as private, 8.8.8.8 does not', o.privateCGNAT === true && o.publicIp === false)
  check('safeRequest refuses a private address', /private network/.test(String(o.direct)), o.direct)
  check('encryption round-trips', o.roundTrip === true)
  check('tampered ciphertext is rejected (GCM auth tag)', o.tamper === 'rejected', o.tamper)
}

try {
  ssrfChecks()
  await main()
} catch (e) { failed++; console.error('test run crashed:', e) }
finally {
  server?.kill(); mock.close(); hookServer.close()
  await wait(300)
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* Windows may hold the file briefly */ }
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}
