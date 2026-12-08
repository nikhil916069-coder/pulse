// Admin panel API (/api/admin). Two locks: the signed-in account must be an admin, and the admin password
// (ADMIN_PASSWORD on the server) must have been entered in this browser tab. The unlock lasts 8 hours.
import { auth } from './api'

export type Tok = { in: number; out: number }
export type AdminOverview = {
  users: { total: number; paying: number; active7: number; new30: number }
  calls: { total: number; secs: number; minutes: number; live: number; recorded: number; booked: number }
  agents: { total: number; active: number; working: number }
  openRequests: number; mrr: number
  money: { spend: number; revenue: number; profit: number; costPerMinute: number }
  byProvider: { kind: string; provider: string; units: number; units_out: number; unit: string; cost: number; n: number }[]
  daily: { day: string; calls: number; secs: number; spend: number; revenue: number }[]
  topUsers: { id: string; name: string; business: string; subscription: string; cost: number; secs: number; revenue: number }[]
  rates: { key: string; label: string; value: number }[]
  credits: { sarvamUsed: number; sarvamUsedAll: number; bought: number; left: number | null; geminiInr: number; geminiUsd: number; geminiTokensIn: number; geminiTokensOut: number; phoneInr: number; usdInr: number }
  outcomes: { outcome: string; n: number }[]
  free: { calls: number; cost: number }
}
export type AdminUser = { id: string; name: string; email: string; business: string; role: string; subscription: string; paid_until: string | null; created_at: string; last_seen: string | null; agents: number; calls: number; secs: number; leads: number; cost: number; paid: number; requested: string | null }
export type AdminCall = { id: string; user_id: string; user_name: string; business: string; subscription?: string; agent_name: string; direction: string; to_number: string; provider: string; status: string; outcome: string | null; summary: string | null; lead_score: number | null; duration_sec: number; recording: number; engines?: string | null; error?: string | null; created_at: string; cost: number }
export type CallStats = { total: number; accounts: number; interested: number; booked: number; qualified: number; callback: number; not_interested: number; no_answer: number; secs: number; cost: number }
export type AdminCalls = { rows: AdminCall[]; stats: CallStats; users: { id: string; name: string; business: string }[]; agents: { id: string; name: string; business: string }[] }
export type UsageLine = { kind: string; provider: string; units: number; units_out: number; exact: number; unit: string; cost_inr: number }
export type AdminCallDetail = AdminCall & { transcript: { role: 'agent' | 'caller'; text: string }[]; usage: UsageLine[] }
export type AdminAgent = { id: string; name: string; engine?: string; voice: string; language: string; objective: string; active: number; created_at: string; user_name: string; business: string; calls: number; secs: number; last_call: string | null; cost: number }
export type UsageRow = UsageLine & { created_at: string; call_id: string | null; user_name: string | null }
export type Payment = { id: string; user_id: string; amount_inr: number; plan: string; months: number; note: string | null; created_at: string; name: string; email: string; business: string }
export type UpgradeRequest = { id: string; user_id: string; plan: string; message: string | null; status: string; created_at: string; name: string; email: string; business: string }

const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''
const ADMIN_KEY = 'pulse.admin'
/** Fired when the server asks for the admin password again (expired, wrong account or not set). */
export const ADMIN_LOCK_EVENT = 'pulse:admin-lock'

export const adminLock = {
  token: () => sessionStorage.getItem(ADMIN_KEY),
  clear: () => sessionStorage.removeItem(ADMIN_KEY),
  async unlock(password: string) {
    const r = await ahttp<{ adminToken: string }>('/admin/unlock', { method: 'POST', body: JSON.stringify({ password }) })
    sessionStorage.setItem(ADMIN_KEY, r.adminToken)
  },
}

async function ahttp<T>(path: string, init?: RequestInit): Promise<T> {
  const t = localStorage.getItem('pulse.token'), a = adminLock.token()
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(a ? { 'X-Admin-Token': a } : {}) },
  })
  if (res.status === 401 && t) { adminLock.clear(); auth.logout() }
  const data = await res.json().catch(() => null) as { error?: string; code?: string } | null
  if (res.status === 403 && (data?.code === 'admin_locked' || data?.code === 'admin_unset')) {
    adminLock.clear()
    window.dispatchEvent(new CustomEvent(ADMIN_LOCK_EVENT, { detail: data.error }))
  }
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`)
  return data as T
}

const json = (b: unknown) => ({ method: 'POST', body: JSON.stringify(b) })
export type AdminNumbers = { webhooks: { twilioIncoming: string; twilioStatus: string; exotelStreamUrl: string }; numbers: { id: string; number: string; label: string; provider: string; active: number; created_at: string; email: string; business: string; agent_name: string | null }[] }
export type CallFilter = { range: string; outcome?: string; user?: string; agent?: string; kind?: string; q?: string }
export type DialCall = { id: string; to_number: string; status: string; outcome: string | null; summary: string | null; duration_sec: number; provider: string; created_at: string; agent_name: string | null; transcript?: string }
export type DialInfo = { agents: { id: string; name: string; engine: string | null }[]; providers: { id: string; label: string }[]; default: string | null; active: DialCall | null; recent: DialCall[] }

export type AdminList = { id: string; name: string; status: string; provider: string | null; created_at: string; agent_name: string; agent_engine: string | null; total: number; done: number; interested: number; callback: number; not_interested: number; no_answer: number }
export type AdminListContact = { id: string; name: string; phone: string; city: string; status: string; attempts: number; outcome: string | null; call_id: string | null }
export type AdminLead = { id: string; name: string; phone: string; city: string | null; source: string; stage: string; interest: string | null; last_outcome: string | null; last_summary: string | null; lead_score: number | null; last_call_id: string | null; updated_at: string; calls: number }
export type AdminLeads = { rows: AdminLead[]; counts: { interest: string; n: number }[] }
export type AdminIncoming = {
  lines: { provider: string; number: string; assigned: boolean; mine: boolean; agent_id: string | null; active: boolean }[]
  agents: { id: string; name: string; engine: string | null }[]
  calls: { id: string; to_number: string; business_number: string | null; status: string; outcome: string | null; intent: string | null; summary: string | null; requirement: string | null; human_needed: number; duration_sec: number; recording: number; created_at: string; agent_name: string | null; lead_name: string | null }[]
}

export const adminApi = {
  lists: () => ahttp<AdminList[]>('/admin/campaigns'),
  createList: (b: { name: string; agent_id: string; provider?: string; contacts: { name: string; phone: string; city?: string }[] }) => ahttp<{ id: string; added: number; skipped: number }>('/admin/campaigns', json(b)),
  setList: (id: string, action: 'start' | 'pause') => ahttp(`/admin/campaigns/${id}/${action}`, json({})),
  listContacts: (id: string) => ahttp<AdminListContact[]>(`/admin/campaigns/${id}/contacts`),
  leads: (f: { interest?: string; q?: string; list?: string }) => ahttp<AdminLeads>(`/admin/leads?${new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][])}`),
  incoming: () => ahttp<AdminIncoming>('/admin/incoming'),
  setIncoming: (number: string, agent_id: string) => ahttp('/admin/incoming', { method: 'PUT', body: JSON.stringify({ number, agent_id }) }),
  dialInfo: () => ahttp<DialInfo>('/admin/dial'),
  dial: (b: { agent_id: string; phone: string; provider?: string }) => ahttp<DialCall>('/admin/dial', json(b)),
  dialStatus: (id: string) => ahttp<DialCall>(`/admin/dial/${id}`),
  endDial: (id: string) => ahttp<{ ended: boolean }>(`/admin/dial/${id}/end`, json({})),
  overview: (range: string) => ahttp<AdminOverview>(`/admin/overview?range=${range}`),
  users: () => ahttp<AdminUser[]>('/admin/users'),
  setPlan: (id: string, b: { plan: string; months?: string; amount?: string; note?: string }) => ahttp(`/admin/users/${id}/subscription`, json(b)),
  setRole: (id: string, role: string) => ahttp(`/admin/users/${id}/role`, json({ role })),
  requests: () => ahttp<UpgradeRequest[]>('/admin/requests'),
  closeRequest: (id: string) => ahttp(`/admin/requests/${id}/close`, json({})),
  payments: () => ahttp<Payment[]>('/admin/payments'),
  calls: (f: CallFilter) => ahttp<AdminCalls>(`/admin/calls?${new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][])}`),
  call: (id: string) => ahttp<AdminCallDetail>(`/admin/calls/${id}`),
  agents: () => ahttp<AdminAgent[]>('/admin/agents'),
  usage: (range: string) => ahttp<UsageRow[]>(`/admin/usage?range=${range}`),
  numbers: () => ahttp<AdminNumbers>('/admin/numbers'),
  addNumber: (b: { number: string; email: string; provider: string; label: string }) => ahttp('/admin/numbers', json(b)),
  setNumberActive: (id: string, active: boolean) => ahttp(`/admin/numbers/${id}`, { method: 'PATCH', body: JSON.stringify({ active }) }),
  removeNumber: (id: string) => ahttp(`/admin/numbers/${id}`, { method: 'DELETE' }),
  async recordingUrl(id: string) {
    const res = await fetch(`${API_URL}/admin/calls/${id}/recording`, { headers: { Authorization: `Bearer ${localStorage.getItem('pulse.token')}`, 'X-Admin-Token': adminLock.token() ?? '' } })
    if (res.status === 401) auth.logout()
    return res.ok ? URL.createObjectURL(await res.blob()) : null
  },
}
export const inr = (n: number, digits = 0) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
/** Small amounts need paise to be readable (a test call costs well under a rupee). */
export const inrAuto = (n: number) => inr(n, Math.abs(n) < 100 ? 2 : 0)
export const mins = (secs: number) => (secs >= 3600 ? `${(secs / 3600).toFixed(1)} h` : `${Math.round(secs / 60)} min`)
export const num = (n: number) => n.toLocaleString('en-IN')
export const KIND_LABEL: Record<string, string> = { stt: 'Speech-to-text', tts: 'Voice (text-to-speech)', llm: 'AI replies during calls', summary: 'Call summaries (after the call)', telephony: 'Phone minutes', live: 'Gemini Live voice (listen and reply)' }
export const PROVIDER_LABEL: Record<string, string> = { sarvam: 'Sarvam', gemini: 'Gemini', cartesia: 'Cartesia', deepgram: 'Deepgram', claude: 'Claude', twilio: 'Twilio', exotel: 'Exotel', plivo: 'Plivo' }
/** "12.4k tokens in · 820 out", "3 min", "1,240 characters". */
export function unitsText(l: { kind: string; units: number; units_out?: number; unit: string }) {
  if (l.unit === 'tokens') return `${num(l.units)} in · ${num(l.units_out ?? 0)} out tokens`
  if (l.unit === 'sec') return l.units >= 60 ? `${(l.units / 60).toFixed(1)} min` : `${l.units} sec`
  if (l.unit === 'chars') return `${num(l.units)} characters`
  return `${num(l.units)} ${l.unit}`
}
export const PLAN_PRICE: Record<string, number> = { starter: 2999, pro: 9999, business: 24999, enterprise: 0 }
/** "sarvam+gemini" → "Sarvam + Gemini backup", "gemini-live" → "Gemini Live". */
export const enginesText = (e?: string | null) => !e ? '–' : e === 'gemini-live' ? 'Gemini Live' : e === 'gemini-sarvam' ? 'Gemini + Sarvam voice' : e === 'sarvam' ? 'Sarvam' : e === 'cartesia' ? 'Cartesia' : e === 'deepgram' ? 'Deepgram' : e === 'sarvam+gemini' ? 'Sarvam + Gemini backup' : e
