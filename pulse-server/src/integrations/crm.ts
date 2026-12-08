// CRM connectors behind one interface: test, import leads, push a call result (note + status), push a new lead.
//  - HubSpot: the user's own private-app access token (Settings → Integrations → Private apps).
//  - Salesforce: OAuth 2.0 with the platform's connected app (SALESFORCE_CLIENT_ID / SECRET), PKCE, refresh tokens.
//  - Custom REST CRM: the user's own base URL and auth header; every request goes through the SSRF-safe client.
import { createHash } from 'node:crypto'
import { config } from '../config.ts'
import { q } from '../db.ts'
import {
  CRM_PROVIDERS, checkUrl, clean, connected, credsOf, integrationOf, logSync, ProviderError, providerJson, randomToken, safeRequest, saveConnection, saveSettings, setStatus, settingsOf, toE164, updateCreds,
  type IntegrationRow, type Provider,
} from './core.ts'
import { consumeState } from './google.ts'
import { onEvent } from './events.ts'
import { emptyResult, getMapping, importLead, mapRow, type ImportResult, type LeadInput } from './leads.ts'

export type CallResult = { call_id: string; phone: string; customer_name: string; outcome: string; summary: string; intent?: string | null; direction: string; duration_sec: number; created_at: string }
type CrmSettings = { export_calls?: boolean; push_new_leads?: boolean; update_status?: boolean; status_property?: string; status_map?: Record<string, string>; create_missing?: boolean; country?: string }

const HS = 'https://api.hubapi.com'
const HUBSPOT_STATUS: Record<string, string> = { 'No answer': 'ATTEMPTED_TO_CONTACT', Booked: 'OPEN_DEAL', Qualified: 'CONNECTED', Interested: 'CONNECTED', Callback: 'BAD_TIMING', 'Not interested': 'UNQUALIFIED', Resolved: 'CONNECTED', Complaint: 'CONNECTED', Transferred: 'CONNECTED', Missed: 'ATTEMPTED_TO_CONTACT' }
export const DEFAULT_SETTINGS: Record<string, CrmSettings> = {
  hubspot: { export_calls: true, update_status: true, status_property: 'hs_lead_status', status_map: HUBSPOT_STATUS, create_missing: true, push_new_leads: false },
  salesforce: { export_calls: true, update_status: false, status_map: {}, create_missing: false, push_new_leads: false },
  crm_rest: { export_calls: true, push_new_leads: false },
}

/* ---------------- connect ---------------- */
export async function connectHubSpot(userId: string, token: string) {
  token = token.trim() || credsOf<{ token: string }>(integrationOf(userId, 'hubspot'))?.token || ''
  if (!/^pat-[a-z0-9]{2,4}-[\w-]{20,}$/i.test(token)) throw new ProviderError('Paste the access token of a HubSpot private app. It starts with "pat-".', 400)
  const auth = { Authorization: `Bearer ${token}` }
  await providerJson(`${HS}/crm/v3/objects/contacts?limit=1&properties=phone`, { headers: auth }, 'HubSpot')
  const acct = await providerJson<{ portalId?: number; uiDomain?: string }>(`${HS}/account-info/v3/details`, { headers: auth }, 'HubSpot').catch(() => ({} as { portalId?: number }))
  const old = integrationOf(userId, 'hubspot')
  saveConnection(userId, 'hubspot', { creds: { token }, label: acct.portalId ? `HubSpot account ${acct.portalId}` : 'HubSpot', accountId: acct.portalId ? String(acct.portalId) : null, settings: old ? {} : DEFAULT_SETTINGS.hubspot })
  logSync(integrationOf(userId, 'hubspot')!, 'connect', 'success')
}

type RestCreds = { base_url: string; auth_header: string; auth_value: string; test_path: string; import_path: string; export_path: string; lead_path: string }
const path = (p: unknown) => { const s = String(p ?? '').trim(); if (s && !/^\/[\w\-./?=&%]*$/.test(s)) throw new ProviderError('Paths start with / and contain only letters, numbers and / - _ . ? = &', 400); return s.slice(0, 200) }
export async function connectRest(userId: string, b: Record<string, unknown>) {
  const old = credsOf<RestCreds>(integrationOf(userId, 'crm_rest'))
  const base = checkUrl(String(b.base_url ?? ''))
  if ('error' in base) throw new ProviderError(base.error, 400)
  const header = String(b.auth_header ?? 'Authorization').trim() || 'Authorization'
  if (!/^[A-Za-z][\w-]{1,60}$/.test(header) || /^(host|content-length|cookie|transfer-encoding|connection)$/i.test(header)) throw new ProviderError('Use a normal header name such as Authorization or X-API-Key.', 400)
  const c: RestCreds = {
    base_url: base.url.replace(/\/$/, ''), auth_header: header, auth_value: String(b.auth_value ?? '').trim() || old?.auth_value || '',
    test_path: path(b.test_path) || '/', import_path: path(b.import_path), export_path: path(b.export_path), lead_path: path(b.lead_path),
  }
  if (!c.auth_value || c.auth_value.length > 2000) throw new ProviderError('Enter the API key or token for your CRM.', 400)
  await restCall(c, 'GET', c.test_path)
  saveConnection(userId, 'crm_rest', { creds: c, label: new URL(c.base_url).hostname, accountId: null, settings: integrationOf(userId, 'crm_rest') ? {} : DEFAULT_SETTINGS.crm_rest })
  logSync(integrationOf(userId, 'crm_rest')!, 'connect', 'success')
}
async function restCall(c: RestCreds, method: string, p: string, body?: unknown) {
  const r = await safeRequest(c.base_url + p, { method, headers: { [c.auth_header]: c.auth_value, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, timeoutMs: 15000 })
  if (r.status === 401 || r.status === 403) throw new ProviderError(`Your CRM refused the key (${r.status}). Check the API key and header name.`, 400, { expired: true })
  if (r.status < 200 || r.status >= 300) throw new ProviderError(`Your CRM answered ${r.status}.`, 502, { transient: r.status >= 500 || r.status === 429 })
  try { return r.body ? JSON.parse(r.body) : {} } catch { return {} }
}

/* Salesforce OAuth (web server flow with PKCE) */
export const salesforceReady = () => Boolean(config.integrations.salesforceClientId && config.integrations.salesforceClientSecret)
const sfRedirect = () => config.integrations.salesforceRedirectUri || `${config.publicUrl}/oauth/salesforce/callback`
export function salesforceAuthUrl(userId: string) {
  if (!salesforceReady()) throw new ProviderError('Salesforce is not set up on this server yet. The platform admin needs to add SALESFORCE_CLIENT_ID and SALESFORCE_CLIENT_SECRET.', 503)
  const nonce = randomToken(24), verifier = randomToken(48)
  q.run('INSERT INTO oauth_states (nonce, user_id, provider, verifier, expires_at) VALUES (?,?,?,?,?)', nonce, userId, 'salesforce', verifier, Date.now() + 10 * 60_000)
  const p = new URLSearchParams({ response_type: 'code', client_id: config.integrations.salesforceClientId, redirect_uri: sfRedirect(), scope: 'api refresh_token id', state: nonce, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })
  return `${config.integrations.salesforceLoginUrl}/services/oauth2/authorize?${p}`
}
export async function finishSalesforce(nonce: string, code: string) {
  const s = consumeState(nonce, ['salesforce'])
  if (!s) throw new ProviderError('This sign-in link expired. Start again from Integrations.', 400)
  const t = await providerJson<{ access_token: string; refresh_token?: string; instance_url: string; id: string }>(`${config.integrations.salesforceLoginUrl}/services/oauth2/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: config.integrations.salesforceClientId, client_secret: config.integrations.salesforceClientSecret, redirect_uri: sfRedirect(), code_verifier: s.verifier }),
  }, 'Salesforce')
  if (!t.refresh_token) throw new ProviderError('Salesforce did not grant offline access. Add the "refresh_token" scope to the connected app.', 400)
  if (!/^https:\/\/[\w.-]+\.(salesforce|force|my\.salesforce)\.com$/.test(t.instance_url) && config.nodeEnv === 'production') throw new ProviderError('Salesforce returned an unexpected instance address.', 400)
  const info = await providerJson<{ username?: string; organization_id?: string }>(t.id, { headers: { Authorization: `Bearer ${t.access_token}` } }, 'Salesforce').catch(() => ({} as { username?: string; organization_id?: string }))
  saveConnection(s.user_id, 'salesforce', { creds: { access_token: t.access_token, refresh_token: t.refresh_token, instance_url: t.instance_url }, label: info.username ?? 'Salesforce', accountId: info.organization_id ?? null, settings: integrationOf(s.user_id, 'salesforce') ? {} : DEFAULT_SETTINGS.salesforce })
  logSync(integrationOf(s.user_id, 'salesforce')!, 'connect', 'success')
  return { userId: s.user_id }
}
type SfCreds = { access_token: string; refresh_token: string; instance_url: string }
async function sf<T = Record<string, unknown>>(row: IntegrationRow, p: string, init: RequestInit & { json?: unknown } = {}, retried = false): Promise<T> {
  const c = credsOf<SfCreds>(row)
  if (!c) throw new ProviderError('Reconnect Salesforce.', 400, { expired: true })
  try {
    return await providerJson<T>(`${c.instance_url}/services/data/v60.0${p}`, { ...init, headers: { ...(init.headers as Record<string, string> ?? {}), Authorization: `Bearer ${c.access_token}` } }, 'Salesforce')
  } catch (e) {
    if (!(e as ProviderError).expired || retried) throw e
    try {
      const t = await providerJson<{ access_token: string }>(`${config.integrations.salesforceLoginUrl}/services/oauth2/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: c.refresh_token, client_id: config.integrations.salesforceClientId, client_secret: config.integrations.salesforceClientSecret }),
      }, 'Salesforce')
      updateCreds(row, { ...c, access_token: t.access_token }, null)
      return sf<T>(integrationOf(row.user_id, 'salesforce')!, p, init, true)
    } catch { setStatus(row, 'expired', 'Salesforce access expired.'); throw new ProviderError('The Salesforce connection has expired. Reconnect it in Integrations.', 400, { expired: true }) }
  }
}

/* ---------------- test ---------------- */
export async function testCrm(row: IntegrationRow) {
  try {
    if (row.provider === 'hubspot') await providerJson(`${HS}/crm/v3/objects/contacts?limit=1`, { headers: { Authorization: `Bearer ${credsOf<{ token: string }>(row)?.token}` } }, 'HubSpot')
    else if (row.provider === 'salesforce') await sf(row, '/limits')
    else { const c = credsOf<RestCreds>(row); if (!c) throw new ProviderError('Reconnect your CRM.', 400); await restCall(c, 'GET', c.test_path) }
  } catch (e) { if ((e as ProviderError).expired) setStatus(row, 'expired', (e as Error).message); throw e }
  return 'The CRM answered and the saved access works.'
}

/* ---------------- import ---------------- */
const DEFAULT_MAPS: Record<string, Record<string, string>> = {
  hubspot: { firstname: 'name', lastname: 'name', phone: 'phone', mobilephone: 'phone', email: 'email', company: 'company' },
  salesforce: { FirstName: 'name', LastName: 'name', Phone: 'phone', MobilePhone: 'phone', Email: 'email', Company: 'company', Description: 'notes' },
  crm_rest: { name: 'name', phone: 'phone', email: 'email', company: 'company', notes: 'notes' },
}
export const mappingFor = (row: IntegrationRow) => { const m = getMapping(row.id, row.user_id); return Object.keys(m).length ? m : DEFAULT_MAPS[row.provider] ?? {} }

export async function importCrm(userId: string, provider: Provider, kind = 'import'): Promise<ImportResult> {
  const row = connected(userId, provider)
  if (!row) throw new ProviderError('Connect this CRM first.', 400)
  const mapping = mappingFor(row), country = settingsOf<CrmSettings>(row).country ?? '91'
  // Phone fields: the first one with a value wins (HubSpot phone, then mobile).
  const phoneKeys = Object.entries(mapping).filter(([, d]) => d === 'phone').map(([s]) => s)
  const single = Object.fromEntries(Object.entries(mapping).filter(([, d]) => d !== 'phone'))
  const toLead = (rec: Record<string, unknown>, id: string): LeadInput => ({ ...mapRow(rec, single), phone: phoneKeys.map((k) => rec[k]).find((v) => v != null && v !== ''), external_id: id })
  const res = emptyResult(), seen = new Set<string>()
  const source = provider === 'hubspot' ? 'HubSpot' : provider === 'salesforce' ? 'Salesforce' : 'CRM'
  q.run("UPDATE user_integrations SET connection_status = 'syncing' WHERE id = ? AND user_id = ?", row.id, userId)
  try {
    if (provider === 'hubspot') {
      const token = credsOf<{ token: string }>(row)!.token
      const props = [...new Set([...Object.keys(mapping), 'phone', 'mobilephone'])].join(',')
      let after: string | undefined
      for (let page = 0; page < 20; page++) {
        const r = await providerJson<{ results: { id: string; properties: Record<string, unknown> }[]; paging?: { next?: { after: string } } }>(
          `${HS}/crm/v3/objects/contacts?limit=100&properties=${encodeURIComponent(props)}${after ? `&after=${after}` : ''}`, { headers: { Authorization: `Bearer ${token}` } }, 'HubSpot')
        for (const c of r.results) importLead(userId, toLead(c.properties, c.id), source, country, seen, res, true)
        after = r.paging?.next?.after
        if (!after) break
      }
    } else if (provider === 'salesforce') {
      const fields = [...new Set(['Id', ...Object.keys(mapping).filter((k) => /^[A-Za-z_]\w{0,79}$/.test(k))])].join(', ')
      let next: string | undefined = `/query?q=${encodeURIComponent(`SELECT ${fields} FROM Lead WHERE IsConverted = false ORDER BY LastModifiedDate DESC LIMIT 2000`)}`
      while (next) {
        const r: { records: Record<string, unknown>[]; nextRecordsUrl?: string } = await sf(row, next)
        for (const rec of r.records) importLead(userId, toLead(rec, String(rec.Id)), source, country, seen, res, true)
        next = r.nextRecordsUrl?.replace(/^\/services\/data\/v[\d.]+/, '')
      }
    } else {
      const c = credsOf<RestCreds>(row)!
      if (!c.import_path) throw new ProviderError('Add an import path (a GET address that returns your contacts as JSON) in the settings.', 400)
      const body = await restCall(c, 'GET', c.import_path)
      const list = (Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : Array.isArray(body?.results) ? body.results : Array.isArray(body?.contacts) ? body.contacts : []) as Record<string, unknown>[]
      for (const rec of list.slice(0, 5000)) importLead(userId, toLead(rec, String(rec.id ?? rec.Id ?? '') || ''), source, country, seen, res, true)
    }
    setStatus(row, 'connected')
    logSync(row, kind, res.invalid && !res.added && !res.updated ? 'failed' : res.invalid ? 'partial' : 'success', res.added + res.updated, res.invalid, res.errors[0] ?? null)
    return res
  } catch (e) {
    const err = e as ProviderError
    setStatus(row, err.expired ? 'expired' : 'error', err.message)
    logSync(row, kind, 'failed', res.added + res.updated, 0, err.message)
    throw e
  }
}

/* ---------------- export: call results ---------------- */
async function hubspotFind(token: string, phone: string) {
  const auth = { Authorization: `Bearer ${token}` }
  for (const prop of ['phone', 'mobilephone']) {
    const r = await providerJson<{ results: { id: string }[] }>(`${HS}/crm/v3/objects/contacts/search`, { method: 'POST', headers: auth, json: { filterGroups: [{ filters: [{ propertyName: prop, operator: 'EQ', value: phone }] }], limit: 1 } }, 'HubSpot')
    if (r.results[0]) return r.results[0].id
  }
  return null
}
export async function exportResult(row: IntegrationRow, c: CallResult) {
  const s = { ...DEFAULT_SETTINGS[row.provider], ...settingsOf<CrmSettings>(row) }
  const note = `AI call (${c.direction.startsWith('in') ? 'incoming' : 'outgoing'}, ${Math.round(c.duration_sec / 60)} min). Outcome: ${c.outcome}.${c.intent ? ` Wanted: ${c.intent}.` : ''}\n${c.summary}`
  if (row.provider === 'hubspot') {
    const token = credsOf<{ token: string }>(row)!.token, auth = { Authorization: `Bearer ${token}` }
    let id = await hubspotFind(token, c.phone)
    if (!id && s.create_missing) {
      const [first, ...rest] = (c.customer_name || '').split(' ')
      id = (await providerJson<{ id: string }>(`${HS}/crm/v3/objects/contacts`, { method: 'POST', headers: auth, json: { properties: { phone: c.phone, firstname: first || '', lastname: rest.join(' ') } } }, 'HubSpot')).id
    }
    if (!id) return 'skipped'
    await providerJson(`${HS}/crm/v3/objects/notes`, { method: 'POST', headers: auth, json: { properties: { hs_timestamp: new Date().toISOString(), hs_note_body: note }, associations: [{ to: { id }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }] }] } }, 'HubSpot')
    const status = s.status_map?.[c.outcome]
    if (s.update_status && s.status_property && status) await providerJson(`${HS}/crm/v3/objects/contacts/${id}`, { method: 'PATCH', headers: auth, json: { properties: { [s.status_property]: status } } }, 'HubSpot')
    return 'done'
  }
  if (row.provider === 'salesforce') {
    const digits = c.phone.replace(/\D/g, '')
    const found = await sf<{ searchRecords?: { Id: string; attributes: { type: string } }[] }>(row, `/search?q=${encodeURIComponent(`FIND {${digits.slice(-10)}} IN PHONE FIELDS RETURNING Lead(Id), Contact(Id) LIMIT 1`)}`)
    let who = found.searchRecords?.[0]
    if (!who && s.create_missing) {
      const [first, ...rest] = (c.customer_name || 'Unknown').split(' ')
      const r = await sf<{ id: string }>(row, '/sobjects/Lead', { method: 'POST', json: { FirstName: rest.length ? first : '', LastName: rest.join(' ') || first || 'Unknown', Company: 'Unknown', Phone: c.phone, LeadSource: 'Phone Inquiry' } })
      who = { Id: r.id, attributes: { type: 'Lead' } }
    }
    if (!who) return 'skipped'
    await sf(row, '/sobjects/Task', { method: 'POST', json: { WhoId: who.Id, Subject: `AI call: ${c.outcome}`.slice(0, 255), Description: note.slice(0, 32000), Status: 'Completed', ActivityDate: c.created_at.slice(0, 10), TaskSubtype: 'Call' } })
    const status = s.status_map?.[c.outcome]
    if (s.update_status && status && who.attributes.type === 'Lead') await sf(row, `/sobjects/Lead/${who.Id}`, { method: 'PATCH', json: { Status: status } })
    return 'done'
  }
  const rc = credsOf<RestCreds>(row)!
  if (!rc.export_path) return 'skipped'
  await restCall(rc, 'POST', rc.export_path, { event: 'call.completed', ...c })
  return 'done'
}
/** Manual export of the last N days of finished calls. */
export async function exportRecent(userId: string, provider: Provider, days: number) {
  const row = connected(userId, provider)
  if (!row) throw new ProviderError('Connect this CRM first.', 400)
  const calls = recentResults(userId, days)
  let done = 0, failed = 0, first: string | null = null
  for (const c of calls) {
    try { if ((await exportResult(row, c)) === 'done') done++ } catch (e) { failed++; first ??= (e as Error).message; if ((e as ProviderError).expired) break }
  }
  logSync(row, 'export', failed && !done ? 'failed' : failed ? 'partial' : 'success', done, failed, first)
  return { exported: done, failed, skipped: calls.length - done - failed }
}
function recentResults(userId: string, days: number): CallResult[] {
  return q.all<CallResult>(`SELECT c.id call_id, c.to_number phone, COALESCE((SELECT name FROM crm_leads l WHERE l.user_id = c.user_id AND l.phone = c.to_number LIMIT 1), '') customer_name,
    c.outcome, COALESCE(c.summary, '') summary, c.intent, c.direction, c.duration_sec, c.created_at FROM calls c
    WHERE c.user_id = ? AND c.outcome IS NOT NULL AND c.direction IN ('inbound','outbound') AND c.to_number LIKE '+%' AND c.created_at >= datetime('now', ?) ORDER BY c.created_at LIMIT 500`,
    userId, `-${Math.min(90, Math.max(1, days))} days`)
}

/* ---------------- automations ---------------- */
onEvent('crm-export', async (userId, event, data) => {
  if (event !== 'call.completed' && event !== 'call.missed') return
  const phone = String(data.phone ?? '')
  if (!phone.startsWith('+')) return
  for (const p of CRM_PROVIDERS) {
    const row = connected(userId, p)
    if (!row || settingsOf<CrmSettings>(row).export_calls === false) continue
    const c: CallResult = { call_id: String(data.call_id), phone, customer_name: String(data.customer_name ?? ''), outcome: String(data.outcome ?? ''), summary: String(data.summary ?? ''), intent: (data.intent as string) ?? null, direction: String(data.direction ?? 'outbound'), duration_sec: Number(data.duration_sec ?? 0), created_at: new Date().toISOString() }
    try { const r = await exportResult(row, c); if (r === 'done') logSync(row, 'auto-export', 'success', 1) }
    catch (e) { if ((e as ProviderError).expired) setStatus(row, 'expired', (e as Error).message); logSync(row, 'auto-export', 'failed', 0, 1, (e as Error).message) }
  }
})
onEvent('crm-push-lead', async (userId, event, data) => {
  if (event !== 'lead.created') return
  for (const p of CRM_PROVIDERS) {
    const row = connected(userId, p)
    if (!row || !settingsOf<CrmSettings>(row).push_new_leads) continue
    const source = String(data.source ?? '')
    if ((p === 'hubspot' && source === 'HubSpot') || (p === 'salesforce' && source === 'Salesforce') || (p === 'crm_rest' && source === 'CRM')) continue // came from this CRM
    const phone = toE164(data.phone)
    if (!phone) continue
    const name = String(data.name ?? ''), [first, ...rest] = name.split(' ')
    try {
      if (p === 'hubspot') {
        const token = credsOf<{ token: string }>(row)!.token
        if (await hubspotFind(token, phone)) continue
        await providerJson(`${HS}/crm/v3/objects/contacts`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, json: { properties: { phone, firstname: first || '', lastname: rest.join(' '), ...(data.email ? { email: String(data.email) } : {}), ...(data.company ? { company: String(data.company) } : {}) } } }, 'HubSpot')
      } else if (p === 'salesforce') {
        await sf(row, '/sobjects/Lead', { method: 'POST', json: { FirstName: rest.length ? first : '', LastName: rest.join(' ') || first || 'Unknown', Company: String(data.company ?? '') || 'Unknown', Phone: phone, Email: data.email ? String(data.email) : undefined } })
      } else {
        const c = credsOf<RestCreds>(row)!
        if (!c.lead_path) continue
        await restCall(c, 'POST', c.lead_path, { event: 'lead.created', ...data, phone })
      }
      logSync(row, 'push-lead', 'success', 1)
    } catch (e) { logSync(row, 'push-lead', 'failed', 0, 1, clean((e as Error).message)) }
  }
})

export function saveCrmSettings(userId: string, provider: Provider, b: Record<string, unknown>) {
  const row = integrationOf(userId, provider)
  if (!row) throw new ProviderError('Connect this CRM first.', 400)
  const bool = (k: string) => (b[k] === undefined ? undefined : b[k] === true)
  const map: Record<string, string> = {}
  if (b.status_map && typeof b.status_map === 'object') for (const [k, v] of Object.entries(b.status_map as Record<string, unknown>)) if (typeof v === 'string' && k.length < 40 && v.length < 80) map[k] = v.trim()
  const patch: Record<string, unknown> = {
    export_calls: bool('export_calls'), push_new_leads: bool('push_new_leads'), update_status: bool('update_status'), create_missing: bool('create_missing'),
    status_property: b.status_property === undefined ? undefined : String(b.status_property).replace(/[^\w]/g, '').slice(0, 80),
    status_map: b.status_map === undefined ? undefined : map,
    country: b.country === undefined ? undefined : String(b.country).replace(/\D/g, '').slice(0, 3) || '91',
  }
  for (const k of Object.keys(patch)) if (patch[k] === undefined) delete patch[k]
  saveSettings(row, patch)
}
