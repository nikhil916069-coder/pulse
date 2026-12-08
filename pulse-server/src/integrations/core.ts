// Integration Hub core: tables, credential encryption, per-user records, activity logs and safe outbound HTTP.
// Every integration row belongs to one user (user_id). Nothing here is shared between accounts.
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'
import { lookup } from 'node:dns'
import { request as httpsRequest } from 'node:https'
import { request as httpRequest } from 'node:http'
import { isIP } from 'node:net'
import { config } from '../config.ts'
import { db, q, uid } from '../db.ts'

/* ---------------- tables ---------------- */
db.exec(`
CREATE TABLE IF NOT EXISTS user_integrations (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL, connection_status TEXT NOT NULL DEFAULT 'disconnected',
  external_account_id TEXT, account_label TEXT, encrypted_credentials TEXT, token_expires_at TEXT,
  settings TEXT NOT NULL DEFAULT '{}', last_sync_at TEXT, last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, provider)
);
CREATE TABLE IF NOT EXISTS integration_sync_logs (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  integration_id TEXT REFERENCES user_integrations(id) ON DELETE CASCADE, provider TEXT NOT NULL,
  sync_type TEXT NOT NULL, status TEXT NOT NULL, records_processed INTEGER NOT NULL DEFAULT 0, records_failed INTEGER NOT NULL DEFAULT 0,
  error_message TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_isl_user ON integration_sync_logs(user_id, provider, created_at);
CREATE TABLE IF NOT EXISTS integration_field_mappings (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  integration_id TEXT NOT NULL REFERENCES user_integrations(id) ON DELETE CASCADE,
  source_field TEXT NOT NULL, destination_field TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (integration_id, source_field)
);
CREATE TABLE IF NOT EXISTS oauth_states (
  nonce TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider TEXT NOT NULL,
  verifier TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS hook_events_seen (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
`)
// Records pulled from an outside system remember where they came from, so a second import updates instead of duplicating.
for (const col of ['external_source TEXT', 'external_id TEXT']) {
  try { db.exec(`ALTER TABLE crm_leads ADD COLUMN ${col}`) } catch { /* already there */ }
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_external ON crm_leads(user_id, external_source, external_id) WHERE external_id IS NOT NULL')
try { db.exec('ALTER TABLE bookings ADD COLUMN google_event_id TEXT') } catch { /* already there */ }

/* ---------------- encryption (AES-256-GCM) ---------------- */
const KEY: Buffer = (() => {
  const raw = (process.env.INTEGRATION_ENCRYPTION_KEY ?? '').trim()
  if (raw) {
    const k = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64')
    if (k.length !== 32) throw new Error('INTEGRATION_ENCRYPTION_KEY must be 32 bytes (base64 or 64 hex characters).')
    return k
  }
  if (!config.jwtSecret) throw new Error('Set INTEGRATION_ENCRYPTION_KEY (or JWT_SECRET) before using integrations.')
  console.warn('[integrations] INTEGRATION_ENCRYPTION_KEY is not set: using a key derived from JWT_SECRET. Set a separate key in production.')
  return Buffer.from(hkdfSync('sha256', config.jwtSecret, 'pulse', 'integration-credentials', 32))
})()

export function encrypt(value: unknown): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', KEY, iv)
  const data = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()])
  return `v1.${iv.toString('base64url')}.${c.getAuthTag().toString('base64url')}.${data.toString('base64url')}`
}
export function decrypt<T = Record<string, string>>(blob: string | null | undefined): T | null {
  if (!blob) return null
  const [v, iv, tag, data] = blob.split('.')
  if (v !== 'v1' || !iv || !tag || !data) return null
  try {
    const d = createDecipheriv('aes-256-gcm', KEY, Buffer.from(iv, 'base64url'))
    d.setAuthTag(Buffer.from(tag, 'base64url'))
    return JSON.parse(Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8')) as T
  } catch { return null }
}
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const hmacHex = (secret: string, s: string) => createHmac('sha256', secret).update(s).digest('hex')
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url')

/* ---------------- providers ---------------- */
export const PROVIDERS = ['google_sheets', 'google_calendar', 'whatsapp', 'hubspot', 'salesforce', 'crm_rest'] as const
export type Provider = (typeof PROVIDERS)[number]
export const CRM_PROVIDERS: Provider[] = ['hubspot', 'salesforce', 'crm_rest']
export type Status = 'connected' | 'disconnected' | 'expired' | 'error' | 'syncing'

export type IntegrationRow = {
  id: string; user_id: string; provider: Provider; connection_status: Status; external_account_id: string | null; account_label: string | null
  encrypted_credentials: string | null; token_expires_at: string | null; settings: string; last_sync_at: string | null; last_error: string | null
  created_at: string; updated_at: string
}
export const isProvider = (p: string): p is Provider => (PROVIDERS as readonly string[]).includes(p)

/** The user's row for a provider (only ever looked up together with the user's own id). */
export const integrationOf = (userId: string, provider: Provider) =>
  q.get<IntegrationRow>('SELECT * FROM user_integrations WHERE user_id = ? AND provider = ?', userId, provider) ?? null
export const connected = (userId: string, provider: Provider) => {
  const r = integrationOf(userId, provider)
  return r && (r.connection_status === 'connected' || r.connection_status === 'syncing') ? r : null
}
export const settingsOf = <T = Record<string, unknown>>(row: IntegrationRow | null): T => {
  try { return JSON.parse(row?.settings || '{}') as T } catch { return {} as T }
}
export const credsOf = <T = Record<string, string>>(row: IntegrationRow | null) => decrypt<T>(row?.encrypted_credentials)

/** Creates or replaces the user's connection for a provider. Credentials are encrypted before they reach the database. */
export function saveConnection(userId: string, provider: Provider, c: { creds: unknown; label?: string | null; accountId?: string | null; expiresAt?: string | null; settings?: Record<string, unknown> }) {
  const old = integrationOf(userId, provider)
  const settings = JSON.stringify({ ...settingsOf(old), ...(c.settings ?? {}) })
  if (old) {
    q.run("UPDATE user_integrations SET connection_status = 'connected', encrypted_credentials = ?, account_label = ?, external_account_id = ?, token_expires_at = ?, settings = ?, last_error = NULL, updated_at = datetime('now') WHERE id = ? AND user_id = ?",
      encrypt(c.creds), c.label ?? null, c.accountId ?? null, c.expiresAt ?? null, settings, old.id, userId)
    return old.id
  }
  const id = uid('int')
  q.run("INSERT INTO user_integrations (id, user_id, provider, connection_status, encrypted_credentials, account_label, external_account_id, token_expires_at, settings) VALUES (?,?,?,?,?,?,?,?,?)",
    id, userId, provider, 'connected', encrypt(c.creds), c.label ?? null, c.accountId ?? null, c.expiresAt ?? null, settings)
  return id
}
export function updateCreds(row: IntegrationRow, creds: unknown, expiresAt: string | null) {
  q.run("UPDATE user_integrations SET encrypted_credentials = ?, token_expires_at = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?", encrypt(creds), expiresAt, row.id, row.user_id)
}
export function setStatus(row: IntegrationRow, status: Status, error?: string | null) {
  q.run("UPDATE user_integrations SET connection_status = ?, last_error = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?", status, error ? clean(error) : null, row.id, row.user_id)
}
export function saveSettings(row: IntegrationRow, patch: Record<string, unknown>) {
  q.run("UPDATE user_integrations SET settings = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?", JSON.stringify({ ...settingsOf(row), ...patch }), row.id, row.user_id)
}
/** Disconnect: credentials are wiped, settings kept so a reconnect picks up where the user left off. */
export function disconnect(row: IntegrationRow) {
  q.run("UPDATE user_integrations SET connection_status = 'disconnected', encrypted_credentials = NULL, token_expires_at = NULL, last_error = NULL, updated_at = datetime('now') WHERE id = ? AND user_id = ?", row.id, row.user_id)
}

/** One line of activity history. Messages are cleaned so tokens or URLs with secrets never land in the log. */
export function logSync(row: Pick<IntegrationRow, 'id' | 'user_id' | 'provider'>, syncType: string, status: 'success' | 'failed' | 'partial', processed = 0, failed = 0, error?: string | null) {
  q.run('INSERT INTO integration_sync_logs (id, user_id, integration_id, provider, sync_type, status, records_processed, records_failed, error_message) VALUES (?,?,?,?,?,?,?,?,?)',
    uid('isl'), row.user_id, row.id, row.provider, syncType, status, processed, failed, error ? clean(error) : null)
  if (status !== 'failed') q.run("UPDATE user_integrations SET last_sync_at = datetime('now') WHERE id = ? AND user_id = ?", row.id, row.user_id)
  q.run("DELETE FROM integration_sync_logs WHERE user_id = ? AND created_at < datetime('now', '-90 days')", row.user_id)
}
/** Strips anything that looks like a credential from text before it is stored or shown. */
export function clean(s: string) {
  return String(s)
    .replace(/(Bearer|token|key|secret|password|access_token|refresh_token|code)(["'\s:=]+)[\w\-.~+/]{8,}/gi, '$1$2[hidden]')
    .replace(/(pat|pls|whsec|EAA)[\w-]{10,}/g, '[hidden]')
    .replace(/https?:\/\/[^\s"']*[?&][^\s"']*/g, (u) => u.split('?')[0])
    .slice(0, 500)
}

/** Error thrown by a provider call, with a message safe to show the user. */
export class ProviderError extends Error {
  status: number; expired: boolean; transient: boolean
  constructor(message: string, status = 502, opts: { expired?: boolean; transient?: boolean } = {}) {
    super(clean(message)); this.status = status; this.expired = !!opts.expired; this.transient = !!opts.transient
  }
}

/* ---------------- official API hosts (overridable only for local tests) ---------------- */
const MOCK = config.nodeEnv !== 'production' ? (process.env.INTEGRATIONS_MOCK_URL ?? '').replace(/\/$/, '') : ''
/** https://sheets.googleapis.com/v4/... → the real host, or a local mock server during development tests. */
export const official = (url: string) => (MOCK ? url.replace(/^https:\/\/([^/]+)/, `${MOCK}/$1`) : url)

/** JSON request to a fixed, official provider API (never a user-supplied host). */
export async function providerJson<T = Record<string, unknown>>(url: string, init: RequestInit & { json?: unknown } = {}, label = 'The provider'): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.json !== undefined) headers.set('Content-Type', 'application/json')
  let res: Response
  try {
    res = await fetch(official(url), { ...init, headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.body, signal: AbortSignal.timeout(20000), redirect: 'error' })
  } catch (e) { throw new ProviderError(`${label} could not be reached. Try again in a minute.`, 502, { transient: true }) }
  const text = await res.text()
  let body: Record<string, unknown> = {}
  try { body = text ? JSON.parse(text) : {} } catch { /* not JSON */ }
  if (!res.ok) {
    const err = body.error as Record<string, unknown> | string | undefined
    const msg = typeof err === 'string' ? `${err}${body.error_description ? `: ${body.error_description}` : ''}` : String(err?.message ?? body.message ?? res.statusText)
    throw new ProviderError(`${label} said: ${msg}`, res.status === 401 || res.status === 403 ? 400 : 502,
      { expired: res.status === 401 || err === 'invalid_grant', transient: res.status === 429 || res.status >= 500 })
  }
  return body as T
}

/* ---------------- safe outbound HTTP for user-supplied URLs (webhooks, custom CRM) ---------------- */
const allowPrivate = config.nodeEnv !== 'production' && process.env.WEBHOOK_ALLOW_PRIVATE === 'true'

/** The eight 16-bit groups of an IPv6 address, or null if it cannot be read. */
function ipv6Hextets(ip: string): number[] | null {
  let a = ip.toLowerCase().split('%')[0]
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(a)
  if (v4) { const p = v4[1].split('.').map(Number); a = a.slice(0, -v4[1].length) + `${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}` }
  const [head, tail] = a.split('::')
  const hp = head ? head.split(':') : [], tp = tail ? tail.split(':') : []
  const parts = a.includes('::') ? [...hp, ...Array(8 - hp.length - tp.length).fill('0'), ...tp] : hp
  if (parts.length !== 8) return null
  const n = parts.map((x) => parseInt(x, 16))
  return n.every((x) => Number.isInteger(x) && x >= 0 && x <= 0xffff) ? n : null
}
/** True for loopback, private, link-local, CGNAT, multicast and other non-public addresses. */
export function privateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const h = ipv6Hextets(ip)
    if (!h) return true
    // IPv4-mapped (::ffff:a.b.c.d, also written ::ffff:7f00:1) and the old IPv4-compatible form (::a.b.c.d): judge the IPv4 inside.
    if (h.slice(0, 5).every((x) => x === 0) && (h[5] === 0xffff || h[5] === 0)) {
      if (h[5] === 0 && h[6] === 0 && h[7] <= 1) return true // :: and ::1
      return h[5] === 0 || privateAddress(`${h[6] >> 8}.${h[6] & 255}.${h[7] >> 8}.${h[7] & 255}`)
    }
    const f = h[0]
    return (f & 0xffc0) === 0xfe80 || (f & 0xfe00) === 0xfc00 || (f & 0xff00) === 0xff00 // link-local, unique-local, multicast
      || (f === 0x64 && h[1] === 0xff9b) || (f === 0x2001 && h[1] === 0x0db8) || f === 0x2002 || (f === 0x2001 && h[1] === 0) // NAT64, documentation, 6to4, Teredo
  }
  const p = ip.split('.').map(Number)
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const [a, b] = p
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 192 && b === 0 && p[2] === 0) || (a === 198 && (b === 18 || b === 19)) || (a === 192 && b === 0 && p[2] === 2) || (a === 198 && b === 51) || (a === 203 && b === 0 && p[2] === 113)
}

/** Checks a URL a user typed: https only, no credentials in it, no internal hosts. Returns the normalised URL or a reason. */
export function checkUrl(raw: string): { url: string } | { error: string } {
  let u: URL
  try { u = new URL(raw.trim()) } catch { return { error: 'Enter a full address that starts with https://' } }
  if (u.protocol !== 'https:' && !(allowPrivate && u.protocol === 'http:')) return { error: 'The address must start with https://' }
  if (u.username || u.password) return { error: 'Do not put a user name or password in the address. Use the header settings instead.' }
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (!allowPrivate && (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || (isIP(host) && privateAddress(host))))
    return { error: 'That address points to a private network. Use a public address.' }
  if (u.port && !['443', '8443'].includes(u.port) && Number(u.port) < 1024) return { error: 'Use port 443 or a port above 1024.' }
  if (u.toString().length > 500) return { error: 'The address is too long.' }
  return { url: u.toString() }
}

export type SafeResponse = { status: number; body: string; headers: Record<string, string | string[] | undefined> }
/** POST/GET to a user-supplied URL. The address is checked again at connect time (the DNS answer itself is
 *  validated), redirects are not followed, responses are capped, and the request times out after 10 seconds. */
export function safeRequest(rawUrl: string, opts: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {}): Promise<SafeResponse> {
  const checked = checkUrl(rawUrl)
  if ('error' in checked) return Promise.reject(new ProviderError(checked.error, 400))
  const u = new URL(checked.url)
  const req = u.protocol === 'http:' ? httpRequest : httpsRequest
  return new Promise((resolve, reject) => {
    const r = req(u, {
      method: opts.method ?? 'GET',
      headers: { 'User-Agent': 'Pulse-Integrations/1.0', ...(opts.headers ?? {}), ...(opts.body ? { 'Content-Length': Buffer.byteLength(opts.body).toString() } : {}) },
      timeout: opts.timeoutMs ?? 10000,
      lookup: (hostname, options, cb) => {
        lookup(hostname, { ...(options as object), all: true }, (err, addresses) => {
          if (err) return (cb as (e: Error | null, a: string, f?: number) => void)(err, '', 4)
          const list = (addresses as unknown as { address: string; family: number }[])
          const bad = !allowPrivate && list.some((a) => privateAddress(a.address))
          if (bad || !list.length) return (cb as (e: Error | null, a: string, f?: number) => void)(new Error('blocked-address'), '', 4)
          if ((options as { all?: boolean }).all) return (cb as unknown as (e: null, a: unknown) => void)(null, list)
          ;(cb as (e: null, a: string, f: number) => void)(null, list[0].address, list[0].family)
        })
      },
    }, (res) => {
      const chunks: Buffer[] = []; let size = 0
      res.on('data', (c: Buffer) => { size += c.length; if (size <= 256 * 1024) chunks.push(c) })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), headers: res.headers }))
      res.on('error', reject)
    })
    r.on('timeout', () => r.destroy(new Error('timeout')))
    r.on('error', (e) => reject(new ProviderError(
      e.message === 'blocked-address' ? 'That address points to a private network. Use a public address.'
        : e.message === 'timeout' ? 'The server did not answer within 10 seconds.' : 'The server could not be reached.', 400, { transient: e.message !== 'blocked-address' })))
    if (opts.body) r.write(opts.body)
    r.end()
  })
}

/* ---------------- incoming webhook replay protection ---------------- */
/** Returns false if this exact event was already processed (same body hash), so a captured request cannot be replayed. */
export function firstTime(eventKey: string) {
  const now = Date.now()
  q.run('DELETE FROM hook_events_seen WHERE created_at < ?', now - 7 * 86400_000)
  try { q.run('INSERT INTO hook_events_seen (id, created_at) VALUES (?, ?)', sha256(eventKey), now); return true } catch { return false }
}

/* ---------------- phone numbers from outside systems ---------------- */
/** Turns "98765 43210", "0091-98765-43210" or "+1 (415) 555 0100" into +E.164. Numbers without a country code get the default one. */
export function toE164(raw: unknown, defaultCountry = '91'): string | null {
  let s = String(raw ?? '').trim()
  if (!s) return null
  s = s.replace(/[^\d+]/g, '')
  if (s.startsWith('00')) s = `+${s.slice(2)}`
  if (!s.startsWith('+')) {
    const d = s.replace(/^0+/, '')
    s = d.length > 10 && d.startsWith(defaultCountry) ? `+${d}` : `+${defaultCountry}${d}`
  }
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null
}
