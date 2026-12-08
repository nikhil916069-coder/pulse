// Integration Hub: typed calls for the signed-in user's own integrations. Secrets never come back from the server:
// only status, account names and settings. New API keys and webhook secrets are returned once, at creation.
import { http } from './api'

const json = (body: unknown) => ({ body: JSON.stringify(body) })
const post = <T = unknown>(path: string, body: unknown = {}) => http<T>(path, { method: 'POST', ...json(body) })

export type Provider = 'google_sheets' | 'google_calendar' | 'whatsapp' | 'hubspot' | 'salesforce' | 'crm_rest'
export type Status = 'connected' | 'disconnected' | 'expired' | 'error' | 'syncing'
export type Integration = {
  provider: Provider; available: boolean; status: Status; account: string | null; last_sync_at: string | null; last_error: string | null; connected_at: string | null
  settings: Record<string, unknown>; rest?: Record<string, string> | null
}
export type IntegrationDetail = Integration & { webhook?: { callback_url: string; verify_token: string | null; receipts: boolean } | null; mapping?: Record<string, string>; lead_fields: string[] }
export type Overview = { integrations: Integration[]; developer: { webhooks: number; active_webhooks: number; api_keys: number; failing_deliveries: number } }
export type SyncLog = { id: string; sync_type: string; status: 'success' | 'failed' | 'partial'; records_processed: number; records_failed: number; error_message: string | null; created_at: string }
export type ImportResult = { added: number; updated: number; duplicates: number; invalid: number; errors: string[] }
export type Preview = { headers: string[]; total: number; sample: Record<string, string>[]; suggested: Record<string, string> }
export type Template = { name: string; language: string; category: string; variables: number; body: string }
export type WaMessage = { id: string; to_number: string; template: string; purpose: string; status: string; error: string | null; attempts: number; created_at: string; updated_at: string }
export type Webhook = { id: string; url: string; description: string; events: string[]; active: boolean; secret_hint: string; created_at: string; updated_at: string; secret?: string }
export type Delivery = { id: string; webhook_id: string; url: string; event_name: string; response_status: number | null; delivery_status: 'pending' | 'retrying' | 'delivered' | 'failed'; attempt_count: number; error: string | null; last_attempt_at: string | null; next_attempt_at: number | null; duration_ms: number | null; created_at: string }
export type ApiKey = { id: string; key_name: string; key_prefix: string; permissions: string[]; last_used_at: string | null; expires_at: string | null; revoked_at: string | null; created_at: string }
export type Usage = { recent: { method: string; path: string; status: number; duration_ms: number; created_at: string; key_name: string | null }[]; today: number; month: number }

export const hub = {
  overview: () => http<Overview>('/integrations'),
  get: (p: Provider) => http<IntegrationDetail>(`/integrations/${p}`),
  logs: (p: Provider) => http<SyncLog[]>(`/integrations/${p}/logs`),
  connect: (p: Provider, body: Record<string, unknown> = {}) => post<{ ok?: boolean; redirect?: string }>(`/integrations/${p}/connect`, body),
  test: (p: Provider) => post<{ ok: boolean; message: string }>(`/integrations/${p}/test`),
  disconnect: (p: Provider) => http(`/integrations/${p}`, { method: 'DELETE' }),
  saveSettings: (p: Provider, body: Record<string, unknown>) => http<Integration>(`/integrations/${p}/settings`, { method: 'PUT', ...json(body) }),
  // Google Sheets
  spreadsheets: () => http<{ id: string; name: string; modified: string }[]>('/integrations/google_sheets/spreadsheets'),
  worksheets: (id: string) => http<{ title: string; sheets: { title: string; rows: number }[] }>(`/integrations/google_sheets/spreadsheets/${encodeURIComponent(id)}`),
  preview: (spreadsheet_id: string, sheet: string) => post<Preview>('/integrations/google_sheets/preview', { spreadsheet_id, sheet }),
  importSheet: (b: { spreadsheet_id: string; spreadsheet_name: string; sheet: string; mapping: Record<string, string>; country: string }) => post<ImportResult>('/integrations/google_sheets/import', b),
  exportSheet: (b: { spreadsheet_id: string; sheet: string; days: number }) => post<{ exported: number }>('/integrations/google_sheets/export', b),
  // Google Calendar
  calendars: () => http<{ id: string; name: string; primary: boolean }[]>('/integrations/google_calendar/calendars'),
  upcoming: () => http<{ id: string; title: string; start: string; end: string }[]>('/integrations/google_calendar/upcoming'),
  checkSlot: (date: string, time: string) => post<{ free: boolean; reason: string | null }>('/integrations/google_calendar/check', { date, time }),
  // WhatsApp
  templates: () => http<Template[]>('/integrations/whatsapp/templates'),
  messages: () => http<WaMessage[]>('/integrations/whatsapp/messages'),
  retryMessage: (id: string) => post(`/integrations/whatsapp/messages/${id}/retry`),
  send: (b: { lead_id?: string; phone?: string; template: string; language: string; variables: string[]; purpose: string }) => post<{ id: string; status: string; error: string | null }>('/integrations/whatsapp/send', b),
  // CRM
  importCrm: (p: Provider) => post<ImportResult>(`/integrations/${p}/import`),
  exportCrm: (p: Provider, days: number) => post<{ exported: number; failed: number; skipped: number }>(`/integrations/${p}/export`, { days }),
  // Webhooks
  webhooks: () => http<{ webhooks: Webhook[]; events: string[] }>('/webhooks'),
  createWebhook: (b: { url: string; description: string; events: string[] }) => post<Webhook>('/webhooks', b),
  updateWebhook: (id: string, b: Partial<{ url: string; description: string; events: string[]; active: boolean }>) => http<Webhook>(`/webhooks/${id}`, { method: 'PATCH', ...json(b) }),
  rotateWebhook: (id: string) => post<{ secret: string; secret_hint: string }>(`/webhooks/${id}/rotate`),
  deleteWebhook: (id: string) => http(`/webhooks/${id}`, { method: 'DELETE' }),
  testWebhook: (id: string) => post<{ delivery_status: string; response_status: number | null; error: string | null; duration_ms: number | null }>(`/webhooks/${id}/test`),
  deliveries: (webhookId?: string) => http<Delivery[]>(`/webhooks/deliveries${webhookId ? `?webhook_id=${encodeURIComponent(webhookId)}` : ''}`),
  retryDelivery: (id: string) => post(`/webhooks/deliveries/${id}/retry`),
  // API keys
  keys: () => http<{ keys: ApiKey[]; permissions: string[]; rate_limit_per_minute: number; base_url: string }>('/api-keys'),
  createKey: (b: { name: string; permissions: string[]; expires_days: number | null }) => post<{ id: string; key: string; prefix: string }>('/api-keys', b),
  revokeKey: (id: string) => http(`/api-keys/${id}`, { method: 'DELETE' }),
  usage: () => http<Usage>('/api-keys/usage'),
}
