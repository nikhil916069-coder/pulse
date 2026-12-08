// Integration Hub API for the signed-in user (mounted under /api after requireAuth). Every query is scoped to req.userId.
import { Router, type Request } from 'express'
import { q, uid } from '../db.ts'
import type { AuthedRequest } from '../lib/auth.ts'
import { HttpError, wrap } from '../lib/http.ts'
import {
  checkUrl, credsOf, disconnect, encrypt, integrationOf, isProvider, logSync, PROVIDERS, ProviderError, randomToken, setStatus, settingsOf,
  type IntegrationRow, type Provider,
} from '../integrations/core.ts'
import { EVENTS, retryDelivery, testWebhook, type WebhookRow } from '../integrations/events.ts'
import {
  checkCalendar, exportCalls, googleAuthUrl, googleReady, importSheet, isGoogle, listCalendars, listSpreadsheets, listWorksheets, previewSheet, revokeGoogle, saveGoogleSettings, testGoogle, upcomingEvents,
} from '../integrations/google.ts'
import { connectWhatsApp, listTemplates, PURPOSES, retryMessage, saveWhatsAppSettings, sendTemplate, testWhatsApp, VARIABLES, webhookInfo } from '../integrations/whatsapp.ts'
import { connectHubSpot, connectRest, DEFAULT_SETTINGS, exportRecent, importCrm, mappingFor, salesforceAuthUrl, salesforceReady, saveCrmSettings, testCrm } from '../integrations/crm.ts'
import { cleanMapping, LEAD_FIELDS, saveMapping } from '../integrations/leads.ts'
import { createKey, listKeys, PERMISSIONS, RATE_PER_MINUTE, revokeKey, usage } from '../integrations/restapi.ts'
import { config } from '../config.ts'

export const integrationsApi = Router()
const me = (req: Request) => (req as AuthedRequest).userId!
const provider = (req: Request): Provider => { const p = String(req.params.provider); if (!isProvider(p)) throw new HttpError(404, 'Unknown integration.'); return p }
const own = (req: Request, p = provider(req)) => { const r = integrationOf(me(req), p); if (!r) throw new HttpError(400, 'Connect this integration first.'); return r }
/** Provider errors become clean 4xx/5xx answers; the message is already free of secrets. */
const run = <T>(fn: (req: Request) => Promise<T> | T) => wrap(async (req, res) => {
  try { res.json(await fn(req)) } catch (e) { if (e instanceof ProviderError) throw new HttpError(e.status, e.message); throw e }
})
// Slow or paid operations (imports, exports, tests, sends) get their own tighter budget per user.
const heavy = new Map<string, { n: number; t: number }>()
const throttle = (req: Request, max = 20) => {
  const k = me(req), now = Date.now(), w = heavy.get(k)
  if (w && now - w.t < 60_000) { if (++w.n > max) throw new HttpError(429, 'Too many sync requests. Wait a minute and try again.') } else heavy.set(k, { n: 1, t: now })
}

/* ---------------- overview ---------------- */
function publicView(row: IntegrationRow | null, p: Provider) {
  const available = isGoogle(p) ? googleReady() : p === 'salesforce' ? salesforceReady() : true
  const base = { provider: p, available, status: row?.connection_status ?? 'disconnected', account: row?.account_label ?? null, last_sync_at: row?.last_sync_at ?? null, last_error: row?.last_error ?? null, connected_at: row?.created_at ?? null }
  if (!row) return { ...base, settings: p in DEFAULT_SETTINGS ? DEFAULT_SETTINGS[p] : {} }
  const settings = settingsOf<Record<string, unknown>>(row)
  delete settings.verify_token // shown only in the WhatsApp webhook panel
  return { ...base, settings, ...(p === 'crm_rest' ? { rest: restPublic(row) } : {}) }
}
const restPublic = (row: IntegrationRow) => {
  const c = credsOf<Record<string, string>>(row)
  return c ? { base_url: c.base_url, auth_header: c.auth_header, test_path: c.test_path, import_path: c.import_path, export_path: c.export_path, lead_path: c.lead_path } : null
}
integrationsApi.get('/integrations', run((req) => {
  const rows = q.all<IntegrationRow>('SELECT * FROM user_integrations WHERE user_id = ?', me(req))
  const by = new Map(rows.map((r) => [r.provider, r]))
  const hooks = q.get<{ n: number; active: number | null }>('SELECT COUNT(*) n, SUM(is_active) active FROM webhook_endpoints WHERE user_id = ?', me(req))!
  const keys = q.get<{ n: number }>("SELECT COUNT(*) n FROM user_api_keys WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > datetime('now'))", me(req))!.n
  const failing = q.get<{ n: number }>("SELECT COUNT(*) n FROM webhook_delivery_logs WHERE user_id = ? AND delivery_status = 'failed' AND created_at >= datetime('now', '-1 day')", me(req))!.n
  return { integrations: PROVIDERS.map((p) => publicView(by.get(p) ?? null, p)), developer: { webhooks: hooks.n, active_webhooks: hooks.active ?? 0, api_keys: keys, failing_deliveries: failing } }
}))
integrationsApi.get('/integrations/:provider', run((req) => {
  const p = provider(req), row = integrationOf(me(req), p)
  return { ...publicView(row, p), ...(p === 'whatsapp' ? { webhook: webhookInfo(row) } : {}), ...(row && ['hubspot', 'salesforce', 'crm_rest'].includes(p) ? { mapping: mappingFor(row) } : {}), lead_fields: LEAD_FIELDS }
}))
integrationsApi.get('/integrations/:provider/logs', run((req) => {
  provider(req)
  return q.all('SELECT id, sync_type, status, records_processed, records_failed, error_message, created_at FROM integration_sync_logs WHERE user_id = ? AND provider = ? ORDER BY created_at DESC LIMIT 100', me(req), String(req.params.provider))
}))
integrationsApi.post('/integrations/:provider/test', run(async (req) => {
  throttle(req)
  const row = own(req)
  if (!credsOf(row)) throw new HttpError(400, 'This integration is disconnected. Connect it again.')
  try {
    const message = isGoogle(row.provider) ? await testGoogle(row) : row.provider === 'whatsapp' ? await testWhatsApp(row) : await testCrm(row)
    setStatus(row, 'connected'); logSync(row, 'test', 'success')
    return { ok: true, message }
  } catch (e) {
    const err = e as ProviderError
    setStatus(row, err.expired ? 'expired' : 'error', err.message); logSync(row, 'test', 'failed', 0, 0, err.message)
    throw e
  }
}))
integrationsApi.delete('/integrations/:provider', run(async (req) => {
  const row = own(req)
  if (isGoogle(row.provider)) await revokeGoogle(row)
  disconnect(row); logSync(row, 'disconnect', 'success')
  return { ok: true }
}))

/* ---------------- connect ---------------- */
integrationsApi.post('/integrations/:provider/connect', run(async (req) => {
  throttle(req, 10)
  const p = provider(req), b = (req.body ?? {}) as Record<string, unknown>
  if (isGoogle(p)) return { redirect: googleAuthUrl(me(req), p) }
  if (p === 'salesforce') return { redirect: salesforceAuthUrl(me(req)) }
  if (p === 'whatsapp') await connectWhatsApp(me(req), b)
  else if (p === 'hubspot') await connectHubSpot(me(req), String(b.token ?? ''))
  else if (p === 'crm_rest') await connectRest(me(req), b)
  return { ok: true }
}))

/* ---------------- settings ---------------- */
integrationsApi.put('/integrations/:provider/settings', run((req) => {
  const p = provider(req), b = (req.body ?? {}) as Record<string, unknown>
  if (isGoogle(p)) saveGoogleSettings(me(req), p, b)
  else if (p === 'whatsapp') saveWhatsAppSettings(me(req), b)
  else saveCrmSettings(me(req), p, b)
  if (b.mapping !== undefined) saveMapping(own(req, p).id, me(req), cleanMapping(b.mapping))
  return publicView(integrationOf(me(req), p), p)
}))

/* ---------------- Google Sheets ---------------- */
const sheetArgs = (b: Record<string, unknown>) => ({ spreadsheetId: String(b.spreadsheet_id ?? ''), sheet: String(b.sheet ?? '').slice(0, 100) })
integrationsApi.get('/integrations/google_sheets/spreadsheets', run((req) => listSpreadsheets(me(req))))
integrationsApi.get('/integrations/google_sheets/spreadsheets/:id', run((req) => listWorksheets(me(req), String(req.params.id))))
integrationsApi.post('/integrations/google_sheets/preview', run((req) => { throttle(req); const a = sheetArgs(req.body ?? {}); return previewSheet(me(req), a.spreadsheetId, a.sheet) }))
integrationsApi.post('/integrations/google_sheets/import', run(async (req) => {
  throttle(req, 6)
  const b = (req.body ?? {}) as Record<string, unknown>, a = sheetArgs(b), mapping = cleanMapping(b.mapping)
  const country = String(b.country ?? '91').replace(/\D/g, '').slice(0, 3) || '91'
  const res = await importSheet(me(req), { ...a, mapping, country })
  // Remember the choice so automatic import (if switched on) reads the same sheet with the same columns.
  const row = own(req, 'google_sheets')
  saveMapping(row.id, me(req), mapping)
  saveGoogleSettings(me(req), 'google_sheets', { import_spreadsheet_id: a.spreadsheetId, import_sheet: a.sheet, import_spreadsheet_name: String(b.spreadsheet_name ?? ''), country })
  return res
}))
integrationsApi.post('/integrations/google_sheets/export', run((req) => {
  throttle(req, 6)
  const b = (req.body ?? {}) as Record<string, unknown>
  return exportCalls(me(req), { ...sheetArgs(b), days: Number(b.days ?? 30) })
}))

/* ---------------- Google Calendar ---------------- */
integrationsApi.get('/integrations/google_calendar/calendars', run((req) => listCalendars(me(req))))
integrationsApi.get('/integrations/google_calendar/upcoming', run((req) => upcomingEvents(me(req))))
integrationsApi.post('/integrations/google_calendar/check', run((req) => { throttle(req); return checkCalendar(me(req), String(req.body?.date ?? ''), String(req.body?.time ?? '')) }))

/* ---------------- WhatsApp ---------------- */
integrationsApi.get('/integrations/whatsapp/templates', run((req) => listTemplates(me(req))))
integrationsApi.get('/integrations/whatsapp/messages', run((req) => q.all(
  'SELECT id, to_number, template, purpose, status, error, attempts, call_id, booking_id, created_at, updated_at FROM whatsapp_messages WHERE user_id = ? ORDER BY created_at DESC LIMIT 100', me(req))))
integrationsApi.post('/integrations/whatsapp/messages/:id/retry', run((req) => { throttle(req); return retryMessage(me(req), String(req.params.id)) }))
integrationsApi.post('/integrations/whatsapp/send', run((req) => {
  throttle(req, 10)
  const b = (req.body ?? {}) as Record<string, unknown>
  const lead = b.lead_id ? q.get<{ id: string; phone: string }>('SELECT id, phone FROM crm_leads WHERE id = ? AND user_id = ?', String(b.lead_id), me(req)) : null
  if (b.lead_id && !lead) throw new HttpError(404, 'Lead not found.')
  const purpose = PURPOSES.includes(String(b.purpose) as never) ? String(b.purpose) : 'manual'
  return sendTemplate(me(req), { to: lead?.phone ?? String(b.phone ?? ''), template: String(b.template ?? ''), language: String(b.language ?? ''), variables: Array.isArray(b.variables) ? b.variables.map(String) : [], purpose, lead_id: lead?.id ?? null })
}))
integrationsApi.get('/integrations/whatsapp/options', run(() => ({ purposes: PURPOSES, variables: VARIABLES })))

/* ---------------- CRM ---------------- */
integrationsApi.post('/integrations/:provider/import', run((req) => {
  throttle(req, 6)
  const p = provider(req)
  if (!['hubspot', 'salesforce', 'crm_rest'].includes(p)) throw new HttpError(404, 'Unknown CRM.')
  return importCrm(me(req), p)
}))
integrationsApi.post('/integrations/:provider/export', run((req) => {
  throttle(req, 6)
  const p = provider(req)
  if (!['hubspot', 'salesforce', 'crm_rest'].includes(p)) throw new HttpError(404, 'Unknown CRM.')
  return exportRecent(me(req), p, Number(req.body?.days ?? 7))
}))

/* ---------------- webhooks ---------------- */
const hookView = (h: WebhookRow) => ({ id: h.id, url: h.endpoint_url, description: h.description, events: JSON.parse(h.subscribed_events), active: Boolean(h.is_active), secret_hint: h.secret_hint, created_at: h.created_at, updated_at: h.updated_at })
const hookOf = (req: Request) => { const h = q.get<WebhookRow>('SELECT * FROM webhook_endpoints WHERE id = ? AND user_id = ?', String(req.params.id), me(req)); if (!h) throw new HttpError(404, 'Webhook not found.'); return h }
const events = (raw: unknown) => {
  const list = (Array.isArray(raw) ? raw : []).map(String).filter((e) => e === '*' || (EVENTS as readonly string[]).includes(e))
  if (!list.length) throw new HttpError(400, 'Choose at least one event.')
  return [...new Set(list)]
}
const url = (raw: unknown) => { const c = checkUrl(String(raw ?? '')); if ('error' in c) throw new HttpError(400, c.error); return c.url }
const newSecret = () => { const s = `whsec_${randomToken(32)}`; return { s, enc: encrypt({ secret: s }), hint: `${s.slice(0, 10)}…${s.slice(-4)}` } }
integrationsApi.get('/webhooks', run((req) => ({ webhooks: q.all<WebhookRow>('SELECT * FROM webhook_endpoints WHERE user_id = ? ORDER BY created_at DESC', me(req)).map(hookView), events: EVENTS })))
integrationsApi.post('/webhooks', run((req) => {
  if (q.get<{ n: number }>('SELECT COUNT(*) n FROM webhook_endpoints WHERE user_id = ?', me(req))!.n >= 10) throw new HttpError(400, 'You can have up to 10 webhooks.')
  const b = (req.body ?? {}) as Record<string, unknown>, sec = newSecret(), id = uid('wh')
  q.run('INSERT INTO webhook_endpoints (id, user_id, endpoint_url, description, signing_secret, secret_hint, subscribed_events) VALUES (?,?,?,?,?,?,?)',
    id, me(req), url(b.url), String(b.description ?? '').slice(0, 120), sec.enc, sec.hint, JSON.stringify(events(b.events)))
  // The secret is shown once, now. Afterwards only its hint is visible; rotate to get a new one.
  return { ...hookView(q.get<WebhookRow>('SELECT * FROM webhook_endpoints WHERE id = ?', id)!), secret: sec.s }
}))
integrationsApi.patch('/webhooks/:id', run((req) => {
  const h = hookOf(req), b = (req.body ?? {}) as Record<string, unknown>
  q.run("UPDATE webhook_endpoints SET endpoint_url = ?, description = ?, subscribed_events = ?, is_active = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?",
    b.url === undefined ? h.endpoint_url : url(b.url), b.description === undefined ? h.description : String(b.description).slice(0, 120),
    b.events === undefined ? h.subscribed_events : JSON.stringify(events(b.events)), b.active === undefined ? h.is_active : b.active === true ? 1 : 0, h.id, me(req))
  return hookView(q.get<WebhookRow>('SELECT * FROM webhook_endpoints WHERE id = ?', h.id)!)
}))
integrationsApi.post('/webhooks/:id/rotate', run((req) => {
  const h = hookOf(req), sec = newSecret()
  q.run("UPDATE webhook_endpoints SET signing_secret = ?, secret_hint = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?", sec.enc, sec.hint, h.id, me(req))
  return { secret: sec.s, secret_hint: sec.hint }
}))
integrationsApi.delete('/webhooks/:id', run((req) => { const h = hookOf(req); q.run('DELETE FROM webhook_endpoints WHERE id = ? AND user_id = ?', h.id, me(req)); return { ok: true } }))
integrationsApi.post('/webhooks/:id/test', run(async (req) => { throttle(req); const h = hookOf(req); try { return await testWebhook(me(req), h.id) } catch (e) { if (e instanceof ProviderError) throw new HttpError(e.status, e.message); throw e } }))
integrationsApi.get('/webhooks/deliveries', run((req) => {
  const wh = typeof req.query.webhook_id === 'string' ? req.query.webhook_id : null
  return q.all(`SELECT d.id, d.webhook_id, w.endpoint_url url, d.event_name, d.response_status, d.delivery_status, d.attempt_count, d.error, d.last_attempt_at, d.next_attempt_at, d.duration_ms, d.created_at
    FROM webhook_delivery_logs d JOIN webhook_endpoints w ON w.id = d.webhook_id WHERE d.user_id = ? ${wh ? 'AND d.webhook_id = ?' : ''} ORDER BY d.created_at DESC LIMIT 100`, ...(wh ? [me(req), wh] : [me(req)]))
}))
integrationsApi.get('/webhooks/deliveries/:id', run((req) => {
  const d = q.get<{ payload: string }>('SELECT id, event_name, payload, response_status, delivery_status, attempt_count, error FROM webhook_delivery_logs WHERE id = ? AND user_id = ?', String(req.params.id), me(req))
  if (!d) throw new HttpError(404, 'Delivery not found.')
  return { ...d, payload: JSON.parse(d.payload) }
}))
integrationsApi.post('/webhooks/deliveries/:id/retry', run(async (req) => { throttle(req); await retryDelivery(me(req), String(req.params.id)); return q.get('SELECT id, delivery_status, response_status, error, attempt_count FROM webhook_delivery_logs WHERE id = ? AND user_id = ?', String(req.params.id), me(req)) }))

/* ---------------- API keys ---------------- */
integrationsApi.get('/api-keys', run((req) => ({ keys: listKeys(me(req)), permissions: PERMISSIONS, rate_limit_per_minute: RATE_PER_MINUTE, base_url: `${config.publicUrl}/v1` })))
integrationsApi.post('/api-keys', run((req) => {
  const b = (req.body ?? {}) as Record<string, unknown>
  const days = b.expires_days == null || b.expires_days === '' ? null : Math.min(730, Math.max(1, Math.round(Number(b.expires_days) || 90)))
  return createKey(me(req), String(b.name ?? ''), Array.isArray(b.permissions) ? b.permissions.map(String) : [], days)
}))
integrationsApi.delete('/api-keys/:id', run((req) => { revokeKey(me(req), String(req.params.id)); return { ok: true } }))
integrationsApi.get('/api-keys/usage', run((req) => usage(me(req))))
