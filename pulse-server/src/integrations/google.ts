// Google Sheets and Google Calendar over OAuth 2.0 (authorization code + PKCE, offline access).
// Each user signs in with their own Google account; their refresh token is stored encrypted and refreshed on use.
import { createHash } from 'node:crypto'
import { config } from '../config.ts'
import { q } from '../db.ts'
import { businessProfile } from '../lib/business.ts'
import {
  connected, credsOf, integrationOf, logSync, ProviderError, providerJson, randomToken, saveConnection, saveSettings, setStatus, settingsOf, updateCreds,
  type IntegrationRow, type Provider,
} from './core.ts'
import { every, onEvent } from './events.ts'
import { emptyResult, getMapping, importLead, mapRow } from './leads.ts'

const SCOPES: Record<'google_sheets' | 'google_calendar', string> = {
  google_sheets: 'openid email https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.metadata.readonly',
  google_calendar: 'openid email https://www.googleapis.com/auth/calendar',
}
export type GoogleProvider = keyof typeof SCOPES
export const isGoogle = (p: string): p is GoogleProvider => p === 'google_sheets' || p === 'google_calendar'
export const googleReady = () => Boolean(config.integrations.googleClientId && config.integrations.googleClientSecret)
const redirectUri = () => config.integrations.googleRedirectUri || `${config.publicUrl}/oauth/google/callback`
const TZ = config.calling.timezone

/* ---------------- OAuth ---------------- */
/** Step 1: a one-time state (stored, 10 minutes) and a PKCE verifier; returns Google's consent page address. */
export function googleAuthUrl(userId: string, provider: GoogleProvider) {
  if (!googleReady()) throw new ProviderError('Google sign-in is not set up on this server yet. The platform admin needs to add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.', 503)
  const nonce = randomToken(24), verifier = randomToken(48)
  q.run('DELETE FROM oauth_states WHERE expires_at < ?', Date.now())
  q.run('INSERT INTO oauth_states (nonce, user_id, provider, verifier, expires_at) VALUES (?,?,?,?,?)', nonce, userId, provider, verifier, Date.now() + 10 * 60_000)
  const p = new URLSearchParams({
    client_id: config.integrations.googleClientId, redirect_uri: redirectUri(), response_type: 'code', scope: SCOPES[provider],
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state: nonce,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`
}

/** Takes the one-time state (it cannot be used twice) and returns who started the sign-in. */
export function consumeState(nonce: string, providers: string[]) {
  const s = q.get<{ user_id: string; provider: string; verifier: string; expires_at: number }>('SELECT * FROM oauth_states WHERE nonce = ?', nonce)
  q.run('DELETE FROM oauth_states WHERE nonce = ?', nonce)
  if (!s || s.expires_at < Date.now() || !providers.includes(s.provider)) return null
  return s
}

/** Step 2 (public callback): exchanges the code, checks the granted scopes, stores the tokens encrypted. */
export async function finishGoogle(nonce: string, code: string) {
  const s = consumeState(nonce, ['google_sheets', 'google_calendar'])
  if (!s) throw new ProviderError('This sign-in link expired. Start again from Integrations.', 400)
  const provider = s.provider as GoogleProvider
  const t = await providerJson<{ access_token: string; refresh_token?: string; expires_in: number; scope: string; id_token?: string }>('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: config.integrations.googleClientId, client_secret: config.integrations.googleClientSecret, redirect_uri: redirectUri(), grant_type: 'authorization_code', code_verifier: s.verifier }),
  }, 'Google')
  const need = SCOPES[provider].split(' ').filter((x) => x.startsWith('https://'))
  if (need.some((x) => !t.scope.split(' ').includes(x))) throw new ProviderError('Google did not grant every permission Pulse needs. Connect again and tick all the boxes.', 400)
  const old = credsOf<{ refresh_token?: string }>(integrationOf(s.user_id, provider))
  const refresh = t.refresh_token ?? old?.refresh_token
  if (!refresh) throw new ProviderError('Google did not return offline access. Remove Pulse from your Google account permissions and connect again.', 400)
  const info = await providerJson<{ email?: string; sub?: string }>('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${t.access_token}` } }, 'Google')
  saveConnection(s.user_id, provider, {
    creds: { access_token: t.access_token, refresh_token: refresh },
    expiresAt: new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString(), label: info.email ?? 'Google account', accountId: info.sub ?? null,
  })
  const row = integrationOf(s.user_id, provider)!
  logSync(row, 'connect', 'success')
  return { userId: s.user_id, provider }
}

/** A valid access token, refreshed when it is about to expire. A refused refresh marks the connection expired. */
async function accessToken(row: IntegrationRow): Promise<string> {
  const c = credsOf<{ access_token: string; refresh_token: string }>(row)
  if (!c?.refresh_token) { setStatus(row, 'expired', 'Sign in to Google again.'); throw new ProviderError('The Google connection has expired. Reconnect it in Integrations.', 400, { expired: true }) }
  if (row.token_expires_at && Date.parse(row.token_expires_at) > Date.now() + 30_000) return c.access_token
  try {
    const t = await providerJson<{ access_token: string; expires_in: number }>('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: config.integrations.googleClientId, client_secret: config.integrations.googleClientSecret, refresh_token: c.refresh_token, grant_type: 'refresh_token' }),
    }, 'Google')
    updateCreds(row, { ...c, access_token: t.access_token }, new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString())
    return t.access_token
  } catch (e) {
    if ((e as ProviderError).expired || /invalid_grant/.test((e as Error).message)) {
      setStatus(row, 'expired', 'Google access was removed or expired.')
      throw new ProviderError('The Google connection has expired. Reconnect it in Integrations.', 400, { expired: true })
    }
    throw e
  }
}
async function gapi<T = Record<string, unknown>>(row: IntegrationRow, url: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const token = await accessToken(row)
  try {
    return await providerJson<T>(url, { ...init, headers: { ...(init.headers as Record<string, string> ?? {}), Authorization: `Bearer ${token}` } }, 'Google')
  } catch (e) {
    if ((e as ProviderError).expired) setStatus(row, 'expired', 'Google refused the saved access.')
    throw e
  }
}
/** Revokes the token at Google when the user disconnects (best effort). */
export async function revokeGoogle(row: IntegrationRow) {
  const c = credsOf<{ refresh_token?: string }>(row)
  if (c?.refresh_token) await providerJson('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: c.refresh_token }) }, 'Google').catch(() => {})
}
export async function testGoogle(row: IntegrationRow) {
  if (row.provider === 'google_sheets') await gapi(row, 'https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id)&q=' + encodeURIComponent("mimeType='application/vnd.google-apps.spreadsheet'"))
  else await gapi(row, 'https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=1')
  return 'Google answered and the saved access works.'
}

/* ---------------- Google Sheets ---------------- */
const need = (userId: string, p: Provider) => {
  const r = connected(userId, p)
  if (!r) throw new ProviderError('Connect this integration first.', 400)
  return r
}
const range = (sheet: string, cells: string) => encodeURIComponent(`'${sheet.replace(/'/g, "''")}'!${cells}`)

export async function listSpreadsheets(userId: string) {
  const r = await gapi<{ files?: { id: string; name: string; modifiedTime: string }[] }>(need(userId, 'google_sheets'),
    `https://www.googleapis.com/drive/v3/files?pageSize=100&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime)&q=${encodeURIComponent("mimeType='application/vnd.google-apps.spreadsheet' and trashed=false")}`)
  return (r.files ?? []).map((f) => ({ id: f.id, name: f.name, modified: f.modifiedTime }))
}
const sheetId = (id: string) => { if (!/^[\w-]{10,100}$/.test(id)) throw new ProviderError('Choose a spreadsheet from the list.', 400); return id }
export async function listWorksheets(userId: string, spreadsheetId: string) {
  const r = await gapi<{ properties?: { title: string }; sheets?: { properties: { title: string; gridProperties?: { rowCount: number } } }[] }>(need(userId, 'google_sheets'),
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId(spreadsheetId)}?fields=properties.title,sheets.properties(title,gridProperties.rowCount)`)
  return { title: r.properties?.title ?? '', sheets: (r.sheets ?? []).map((s) => ({ title: s.properties.title, rows: s.properties.gridProperties?.rowCount ?? 0 })) }
}
async function readRows(row: IntegrationRow, spreadsheetId: string, sheet: string, maxRows: number) {
  const r = await gapi<{ values?: string[][] }>(row, `https://sheets.googleapis.com/v4/spreadsheets/${sheetId(spreadsheetId)}/values/${range(sheet, `A1:Z${maxRows + 1}`)}?majorDimension=ROWS`)
  const values = r.values ?? []
  const headers = (values[0] ?? []).map((h, i) => String(h).trim() || `Column ${i + 1}`)
  const rows = values.slice(1).filter((v) => v.some((c) => String(c).trim())).map((v) => Object.fromEntries(headers.map((h, i) => [h, v[i] ?? ''])))
  return { headers, rows }
}
/** First rows of a worksheet plus a suggested mapping, so the user can check before importing. */
export async function previewSheet(userId: string, spreadsheetId: string, sheet: string) {
  const { headers, rows } = await readRows(need(userId, 'google_sheets'), spreadsheetId, sheet, 2000)
  const guess: Record<string, string> = {}
  for (const h of headers) {
    const k = h.toLowerCase()
    if (/phone|mobile|number|contact no|whatsapp/.test(k)) guess[h] ??= 'phone'
    else if (/e-?mail/.test(k)) guess[h] = 'email'
    else if (/company|business|organi[sz]ation/.test(k)) guess[h] = 'company'
    else if (/name/.test(k)) guess[h] = 'name'
    else if (/note|comment|remark/.test(k)) guess[h] = 'notes'
    else if (/value|amount|budget|deal/.test(k)) guess[h] = 'value'
  }
  return { headers, total: rows.length, sample: rows.slice(0, 10), suggested: guess }
}
/** Imports a worksheet into leads with a column mapping. Duplicates (same phone) are skipped. */
export async function importSheet(userId: string, o: { spreadsheetId: string; sheet: string; mapping: Record<string, string>; country: string }, kind = 'import') {
  const row = need(userId, 'google_sheets')
  if (!Object.values(o.mapping).includes('phone')) throw new ProviderError('Map one column to Phone before importing.', 400)
  const { rows } = await readRows(row, o.spreadsheetId, o.sheet, 5000)
  const res = emptyResult(), seen = new Set<string>()
  for (const r of rows) importLead(userId, mapRow(r, o.mapping), 'Google Sheets', o.country, seen, res)
  logSync(row, kind, res.invalid && !res.added ? 'failed' : res.invalid ? 'partial' : 'success', res.added, res.invalid, res.errors[0] ?? null)
  return res
}

const EXPORT_HEADERS = ['Date', 'Direction', 'Phone', 'Name', 'Agent', 'Outcome', 'What they wanted', 'Summary', 'Length (sec)', 'Call ID']
type ExportCall = { id: string; created_at: string; direction: string; to_number: string; lead_name: string | null; agent_name: string | null; outcome: string | null; intent: string | null; summary: string | null; duration_sec: number }
const callRows = (calls: ExportCall[]) => calls.map((c) => [c.created_at, c.direction.startsWith('in') ? 'Incoming' : 'Outgoing', c.to_number, c.lead_name ?? '', c.agent_name ?? '', c.outcome ?? '', c.intent ?? '', c.summary ?? '', c.duration_sec, c.id])
const exportQuery = `SELECT c.id, c.created_at, c.direction, c.to_number, c.outcome, c.intent, c.summary, c.duration_sec, a.name agent_name,
  (SELECT name FROM crm_leads l WHERE l.user_id = c.user_id AND l.phone = c.to_number LIMIT 1) lead_name
  FROM calls c LEFT JOIN agents a ON a.id = c.agent_id WHERE c.user_id = ? AND c.outcome IS NOT NULL AND c.direction IN ('inbound','outbound')`
async function appendRows(row: IntegrationRow, spreadsheetId: string, sheet: string, rows: (string | number)[][]) {
  const head = await gapi<{ values?: string[][] }>(row, `https://sheets.googleapis.com/v4/spreadsheets/${sheetId(spreadsheetId)}/values/${range(sheet, 'A1:J1')}`)
  if (!head.values?.[0]?.length) rows = [EXPORT_HEADERS, ...rows]
  await gapi(row, `https://sheets.googleapis.com/v4/spreadsheets/${sheetId(spreadsheetId)}/values/${range(sheet, 'A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', json: { values: rows } })
}
/** Manual export: every finished phone call of the last N days, appended to the chosen worksheet. */
export async function exportCalls(userId: string, o: { spreadsheetId: string; sheet: string; days: number }) {
  const row = need(userId, 'google_sheets')
  const calls = q.all<ExportCall>(`${exportQuery} AND c.created_at >= datetime('now', ?) ORDER BY c.created_at LIMIT 5000`, userId, `-${Math.min(365, Math.max(1, o.days))} days`)
  try {
    if (calls.length) await appendRows(row, o.spreadsheetId, o.sheet, callRows(calls))
    logSync(row, 'export', 'success', calls.length)
  } catch (e) { logSync(row, 'export', 'failed', 0, calls.length, (e as Error).message); throw e }
  return { exported: calls.length }
}

// Automatic export: each finished call is appended to the user's chosen worksheet, when switched on.
onEvent('google-sheets-export', async (userId, event, data) => {
  if (event !== 'call.completed' && event !== 'call.missed') return
  const row = connected(userId, 'google_sheets')
  const s = settingsOf<{ auto_export?: boolean; export_spreadsheet_id?: string; export_sheet?: string }>(row)
  if (!row || !s.auto_export || !s.export_spreadsheet_id || !s.export_sheet) return
  const call = q.get<ExportCall>(`${exportQuery} AND c.id = ?`, userId, String(data.call_id))
  if (!call) return
  try { await appendRows(row, s.export_spreadsheet_id, s.export_sheet, callRows([call])); logSync(row, 'auto-export', 'success', 1) }
  catch (e) { logSync(row, 'auto-export', 'failed', 0, 1, (e as Error).message) }
})

// Automatic import: re-reads the saved worksheet on the user's schedule. Only new phone numbers are added.
every('google-sheets-import', 5 * 60_000, async () => {
  const rows = q.all<IntegrationRow>("SELECT * FROM user_integrations WHERE provider = 'google_sheets' AND connection_status = 'connected'")
  for (const row of rows) {
    const s = settingsOf<{ auto_import?: boolean; import_spreadsheet_id?: string; import_sheet?: string; import_every_hours?: number; country?: string }>(row)
    if (!s.auto_import || !s.import_spreadsheet_id || !s.import_sheet) continue
    const last = q.get<{ t: string }>("SELECT MAX(created_at) t FROM integration_sync_logs WHERE integration_id = ? AND sync_type = 'auto-import'", row.id)?.t
    if (last && Date.parse(`${last.replace(' ', 'T')}Z`) > Date.now() - Math.max(1, s.import_every_hours ?? 6) * 3600_000) continue
    const mapping = getMapping(row.id, row.user_id)
    try { await importSheet(row.user_id, { spreadsheetId: s.import_spreadsheet_id, sheet: s.import_sheet, mapping, country: s.country ?? '91' }, 'auto-import') }
    catch (e) { logSync(row, 'auto-import', 'failed', 0, 0, (e as Error).message) }
  }
})

/* ---------------- Google Calendar ---------------- */
export async function listCalendars(userId: string) {
  const r = await gapi<{ items?: { id: string; summary: string; primary?: boolean; accessRole: string; timeZone?: string }[] }>(need(userId, 'google_calendar'),
    'https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=writer&maxResults=100')
  return (r.items ?? []).map((c) => ({ id: c.id, name: c.summary, primary: !!c.primary, timeZone: c.timeZone ?? null }))
}
type CalSettings = { calendar_id?: string; check_conflicts?: boolean; sync_bookings?: boolean; duration_min?: number }
const calId = (s: CalSettings) => encodeURIComponent(s.calendar_id || 'primary')
/** Wall-clock date + time in the business time zone → RFC 3339 with offset. */
export function zoned(date: string, time: string, addMinutes = 0) {
  const [y, m, d] = date.split('-').map(Number), [hh, mm] = time.split(':').map(Number)
  const asUtc = Date.UTC(y, m - 1, d, hh, mm + addMinutes)
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(asUtc)).map((p) => [p.type, p.value]))
  const offsetMin = Math.round((Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute) - asUtc) / 60000)
  return new Date(asUtc - offsetMin * 60000).toISOString()
}
const lengthFor = (userId: string, s: CalSettings) => Math.max(10, Math.min(480, s.duration_min || businessProfile(userId).slot_minutes || 30))

/** Is the slot free in the user's Google Calendar? Returns a reason when busy, null when free or when the calendar is not connected. */
export async function calendarConflict(userId: string, date: string, time: string, ignoreEventId?: string | null): Promise<string | null> {
  const row = connected(userId, 'google_calendar')
  const s = settingsOf<CalSettings>(row)
  if (!row || s.check_conflicts === false || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{1,2}:\d{2}$/.test(time)) return null
  const start = zoned(date, time), end = zoned(date, time, lengthFor(userId, s))
  try {
    const r = await gapi<{ items?: { id: string; transparency?: string; status?: string }[] }>(row,
      `https://www.googleapis.com/calendar/v3/calendars/${calId(s)}/events?singleEvents=true&timeMin=${encodeURIComponent(start)}&timeMax=${encodeURIComponent(end)}&maxResults=20&fields=items(id,transparency,status)`)
    const busy = (r.items ?? []).filter((e) => e.id !== ignoreEventId && e.status !== 'cancelled' && e.transparency !== 'transparent')
    return busy.length ? 'That time is already taken in the business calendar. Offer another time.' : null
  } catch (e) {
    // The call must go on if Google is down: the slot rules in Pulse still prevent double-booking between callers.
    logSync(row, 'availability', 'failed', 0, 1, (e as Error).message)
    return null
  }
}
export async function checkCalendar(userId: string, date: string, time: string) {
  need(userId, 'google_calendar')
  const reason = await calendarConflict(userId, date, time)
  return { free: !reason, reason }
}
export async function upcomingEvents(userId: string) {
  const row = need(userId, 'google_calendar'), s = settingsOf<CalSettings>(row)
  const r = await gapi<{ items?: { id: string; summary?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string }; htmlLink?: string }[] }>(row,
    `https://www.googleapis.com/calendar/v3/calendars/${calId(s)}/events?singleEvents=true&orderBy=startTime&maxResults=25&timeMin=${encodeURIComponent(new Date().toISOString())}`)
  return (r.items ?? []).map((e) => ({ id: e.id, title: e.summary ?? '(no title)', start: e.start?.dateTime ?? e.start?.date ?? '', end: e.end?.dateTime ?? e.end?.date ?? '' }))
}

type BookingRow = { id: string; user_id: string; name: string; phone: string; programme: string | null; date: string; time: string; notes: string | null; address?: string | null; status: string; google_event_id: string | null; call_id: string | null }
// Bookings made by the agents (or changed in the dashboard) are mirrored into the chosen calendar.
onEvent('google-calendar-sync', async (userId, event, data) => {
  if (!event.startsWith('appointment.')) return
  const row = connected(userId, 'google_calendar'), s = settingsOf<CalSettings>(row)
  if (!row || s.sync_bookings === false) return
  const b = q.get<BookingRow>('SELECT * FROM bookings WHERE id = ? AND user_id = ?', String(data.booking_id), userId)
  if (!b) return
  const base = `https://www.googleapis.com/calendar/v3/calendars/${calId(s)}/events`
  const body = {
    summary: `${b.programme || 'Appointment'}: ${b.name}`,
    description: [`Phone: ${b.phone}`, b.address ? `Address: ${b.address}` : '', b.notes ? `Notes: ${b.notes}` : '', `Reference: ${b.id.slice(-6).toUpperCase()}`, 'Booked by your Pulse AI agent.'].filter(Boolean).join('\n'),
    start: { dateTime: zoned(b.date, b.time), timeZone: TZ }, end: { dateTime: zoned(b.date, b.time, lengthFor(userId, s)), timeZone: TZ },
    extendedProperties: { private: { pulse_booking_id: b.id } },
  }
  try {
    if (event === 'appointment.cancelled') {
      if (b.google_event_id) await gapi(row, `${base}/${encodeURIComponent(b.google_event_id)}`, { method: 'DELETE' }).catch((e) => { if (!/not found|deleted/i.test((e as Error).message)) throw e })
      q.run('UPDATE bookings SET google_event_id = NULL WHERE id = ? AND user_id = ?', b.id, userId)
    } else if (b.google_event_id) {
      await gapi(row, `${base}/${encodeURIComponent(b.google_event_id)}`, { method: 'PATCH', json: body })
    } else if (b.status === 'confirmed') {
      const ev = await gapi<{ id: string }>(row, base, { method: 'POST', json: body })
      q.run('UPDATE bookings SET google_event_id = ? WHERE id = ? AND user_id = ?', ev.id, b.id, userId)
    }
    logSync(row, event.replace('appointment.', 'event-'), 'success', 1)
  } catch (e) { logSync(row, event.replace('appointment.', 'event-'), 'failed', 0, 1, (e as Error).message) }
})

/** Settings the user may change (validated). */
export function saveGoogleSettings(userId: string, provider: GoogleProvider, b: Record<string, unknown>) {
  const row = integrationOf(userId, provider)
  if (!row) throw new ProviderError('Connect this integration first.', 400)
  const bool = (k: string) => (b[k] === undefined ? undefined : b[k] === true)
  const str = (k: string, max = 200) => (b[k] === undefined ? undefined : String(b[k] ?? '').slice(0, max))
  const patch: Record<string, unknown> = provider === 'google_sheets'
    ? { auto_export: bool('auto_export'), export_spreadsheet_id: str('export_spreadsheet_id'), export_sheet: str('export_sheet'), export_spreadsheet_name: str('export_spreadsheet_name'),
        auto_import: bool('auto_import'), import_spreadsheet_id: str('import_spreadsheet_id'), import_sheet: str('import_sheet'), import_spreadsheet_name: str('import_spreadsheet_name'),
        import_every_hours: b.import_every_hours === undefined ? undefined : Math.min(168, Math.max(1, Math.round(Number(b.import_every_hours) || 6))),
        country: b.country === undefined ? undefined : String(b.country).replace(/\D/g, '').slice(0, 3) || '91' }
    : { calendar_id: str('calendar_id', 300), calendar_name: str('calendar_name'), check_conflicts: bool('check_conflicts'), sync_bookings: bool('sync_bookings'),
        duration_min: b.duration_min === undefined ? undefined : Math.min(480, Math.max(0, Math.round(Number(b.duration_min) || 0))) }
  for (const k of Object.keys(patch)) if (patch[k] === undefined) delete patch[k]
  saveSettings(row, patch)
}
