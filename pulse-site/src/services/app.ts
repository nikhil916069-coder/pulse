// Signed-in app: typed calls to pulse-server. Every request carries the session token; a 401 signs the user out.
import { auth, http } from './api'
import type { User } from '../types'

export type AgentRec = { id: string; name: string; objective: string; instructions: string; greeting: string; voice: string; language: string; transfer_number: string | null; active: number; created_at: string; engine?: 'sarvam' | 'gemini' | 'cartesia' | 'deepgram' }
export type AgentTemplate = { key: string; name: string; language: string; languageName: string; engine: 'gemini'; voice: string; about: string; added: boolean }
export type CallRec = {
  id: string; agent_id: string; agent_name: string | null; direction: string; to_number: string; provider: string; status: string
  outcome: string | null; summary: string | null; lead_score: number | null; duration_sec: number; recording: number; created_at: string
  lead_name?: string | null; contact_name?: string | null; intent?: string | null; human_needed?: number
}
export type CallBooking = { id: string; name: string; phone: string; programme: string | null; date: string; time: string; address: string | null; status: string }
export type SupportRequest = { id: string; call_id?: string | null; kind: string; name: string; phone: string; details: string; status: 'open' | 'done'; created_at: string }
export type CallDetail = CallRec & {
  transcript: { role: 'agent' | 'caller'; text: string }[]
  business_number?: string | null; requirement?: string | null; transferred?: number; bookings?: CallBooking[]; requests?: SupportRequest[]
}
export type InboundSummary = { totalCalls: number; answered: number; missed: number; aiResolved: number; transferred: number; totalSeconds: number; newEnquiries: number; newBookings: number; complaints: number; callbacks: number; openRequests: number }
export type InboundCall = { id: string; to_number: string; business_number: string | null; status: string; outcome: string | null; intent: string | null; summary: string | null; requirement: string | null; human_needed: number; transferred: number; duration_sec: number; recording: number; created_at: string; agent_name: string | null; lead_name: string | null }
export type BusinessNumber = { id: string; number: string; label: string; provider: string; active: number; agent_id: string | null; agent_name: string | null; agent_engine: string | null; can_transfer: number }
export type BusinessProfile = { about: string; greeting: string; hours: string; locations: string; contact: string; policies: string; faq: string; booking_info: string; open_days: string; open_hour: number; close_hour: number; slot_minutes: number; slot_capacity: number; updated_at?: string }
export type ServiceRec = { id: string; name: string; description: string; price: string; duration_min: number | null; active: number }
export type Booking = CallBooking & { call_id: string | null; notes: string | null; created_at: string }
export type Alert = { id: string; kind: string; title: string; body: string; link: string | null; read: number; created_at: string }
/** Labels for the follow-ups the agent records. */
export const REQUEST_LABEL: Record<string, string> = { callback: 'Call back', complaint: 'Complaint', refund: 'Refund', billing: 'Billing', support: 'Support', order: 'Order status', feedback: 'Feedback' }
export const STAGES = ['New', 'Contacted', 'Qualified', 'Meeting booked', 'Won', 'Lost'] as const
export type Stage = (typeof STAGES)[number]
export type Lead = { id: string; name: string; phone: string; email: string | null; company: string | null; source: string; stage: Stage; value: number; notes: string; last_call_id: string | null; last_outcome: string | null; created_at: string; updated_at: string }
export type Metrics = { totalCalls: number; connected: number; qualified: number; booked: number; conversionRate: number; avgDurationSec: number; daily: { day: string; calls: number; connected: number }[] }
export type Billing = { user: User; paid: boolean; month: { calls: number; minutes: number }; requests: { id: string; plan: string; status: string; created_at: string }[]; payments: { id: string; amount_inr: number; plan: string; months: number; created_at: string }[]; freeCallSeconds: number }
export const isPaidUser = (u: User | null) => Boolean(u && (u.role === 'admin' || (u.subscription && u.subscription !== 'free')))
export type CallingProvider = { id: string; label: string; about: string; ready: boolean }
export type CallingProviders = { default: string | null; providers: CallingProvider[] }
export type CampaignRec = { id: string; name: string; status: string; provider?: string | null; createdAt: string; agent: string; total: number; done: number; booked: number }

const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''
const json = (body: unknown) => ({ body: JSON.stringify(body) })

export const app = {
  token: () => localStorage.getItem('pulse.token'),
  /** Refreshes the stored user (role and plan can change on the server). */
  me: () => http<{ user: User }>('/auth/me').then((r) => { localStorage.setItem('pulse.session', JSON.stringify(r.user)); return r.user }),
  billing: () => http<Billing>('/billing'),
  requestUpgrade: (plan: string, message: string) => http('/billing/request', { method: 'POST', ...json({ plan, message }) }),
  updateMe: (b: { name: string; business: string }) => http<{ user: User }>('/auth/me', { method: 'PATCH', ...json(b) }).then((r) => { localStorage.setItem('pulse.session', JSON.stringify(r.user)); return r.user }),
  /** Other devices are signed out; this one keeps working with the fresh token the server returns. */
  changePassword: async (current: string, next: string) => {
    const r = await http<{ ok: boolean; token?: string }>('/auth/password', { method: 'POST', ...json({ current, next }) })
    if (r.token) localStorage.setItem('pulse.token', r.token)
    return r
  },

  metrics: (range = '30d', direction?: 'inbound' | 'outbound') => http<Metrics>(`/analytics?range=${range}${direction ? `&direction=${direction}` : ''}`),
  agents: () => http<AgentRec[]>('/agents'),
  saveAgent: (a: Partial<AgentRec>) => (a.id ? http<AgentRec>(`/agents/${a.id}`, { method: 'PUT', ...json(a) }) : http<AgentRec>('/agents', { method: 'POST', ...json(a) })),
  deleteAgent: (id: string) => http(`/agents/${id}`, { method: 'DELETE' }),
  agentTemplates: () => http<AgentTemplate[]>('/agents/templates'),
  addTemplate: (key: string) => http<AgentRec>(`/agents/templates/${key}`, { method: 'POST', body: '{}' }),

  calls: () => http<CallRec[]>('/calls'),
  call: (id: string) => http<CallDetail>(`/calls/${id}`),
  startCall: (agentId: string, to: string, provider?: string) => http<{ id: string; provider: string }>('/calls', { method: 'POST', ...json({ agentId, to, provider }) }),
  callingProviders: () => http<CallingProviders>('/calling/providers'),
  /** The recording needs the auth header, so it is fetched as a blob and played from an object URL. */
  async recordingUrl(id: string) {
    const res = await fetch(`${API_URL}/calls/${id}/recording`, { headers: { Authorization: `Bearer ${app.token()}` } })
    if (res.status === 401) auth.logout()
    return res.ok ? URL.createObjectURL(await res.blob()) : null
  },

  leads: () => http<Lead[]>('/crm/leads'),
  addLead: (l: Partial<Lead>) => http<Lead>('/crm/leads', { method: 'POST', ...json(l) }),
  importLeads: (leads: Partial<Lead>[]) => http<{ added: number; skipped: number }>('/crm/leads/import', { method: 'POST', ...json({ leads }) }),
  updateLead: (id: string, l: Partial<Lead>) => http<Lead>(`/crm/leads/${id}`, { method: 'PATCH', ...json(l) }),
  deleteLead: (id: string) => http(`/crm/leads/${id}`, { method: 'DELETE' }),
  callLead: (id: string, agentId: string, provider?: string) => http<{ id: string; provider: string }>(`/crm/leads/${id}/call`, { method: 'POST', ...json({ agentId, provider }) }),

  inboundSummary: (range = '30d') => http<InboundSummary>(`/inbound/summary?range=${range}`),
  inboundCalls: () => http<InboundCall[]>('/inbound/calls'),
  numbers: () => http<BusinessNumber[]>('/inbound/numbers'),
  numberRequest: () => http<{ id: string; message: string; created_at: string } | null>('/inbound/number-request'),
  requestNumber: (message: string) => http('/inbound/number-request', { method: 'POST', ...json({ message }) }),
  setNumberAgent: (id: string, agentId: string) => http(`/inbound/numbers/${id}`, { method: 'PUT', ...json({ agentId }) }),
  business: () => http<BusinessProfile>('/business'),
  saveBusiness: (b: BusinessProfile) => http<BusinessProfile>('/business', { method: 'PUT', ...json(b) }),
  services: () => http<ServiceRec[]>('/services'),
  saveService: (s: Partial<ServiceRec>) => (s.id ? http<ServiceRec>(`/services/${s.id}`, { method: 'PUT', ...json(s) }) : http<ServiceRec>('/services', { method: 'POST', ...json(s) })),
  deleteService: (id: string) => http(`/services/${id}`, { method: 'DELETE' }),
  requests: (status: 'open' | 'done' | 'all' = 'open') => http<SupportRequest[]>(`/requests?status=${status}`),
  setRequest: (id: string, status: 'open' | 'done') => http(`/requests/${id}`, { method: 'PATCH', ...json({ status }) }),
  bookings: () => http<Booking[]>('/bookings'),
  setBooking: (id: string, status: 'confirmed' | 'cancelled' | 'done') => http(`/bookings/${id}`, { method: 'PATCH', ...json({ status }) }),
  alerts: () => http<{ unread: number; items: Alert[] }>('/notifications'),
  readAlerts: () => http('/notifications/read', { method: 'POST', body: '{}' }),

  campaigns: () => http<CampaignRec[]>('/campaigns'),
  createCampaign: (b: { name: string; agentId: string; provider?: string; contacts: { name: string; phone: string; city?: string }[] }) => http<{ id: string; added: number; skipped: number }>('/campaigns', { method: 'POST', ...json(b) }),
  campaignAction: (id: string, action: 'start' | 'pause') => http(`/campaigns/${id}/${action}`, { method: 'POST' }),
}

/* ---------- formatting ---------- */
export const fmtDur = (s: number) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '–')
export const fmtWhen = (iso: string) => {
  const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z')
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}
export const fmtMoney = (n: number) => `₹${n.toLocaleString('en-IN')}`
/** Simple CSV reader for name,phone,email,company style files (handles quoted cells). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows = text.trim().split(/\r?\n/).map((line) => (line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim()))
  const head = (rows.shift() ?? []).map((h) => h.toLowerCase())
  return rows.filter((r) => r.some(Boolean)).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])))
}

/** Reads a CSV or Excel (.xlsx) file of contacts into { name, phone, ... } rows.
 *  Finds the phone and name columns by their header, and adds +91 to 10-digit Indian numbers. */
export async function readContactsFile(file: File): Promise<{ rows: Record<string, string>[]; headers: string[] }> {
  let table: string[][]
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import('read-excel-file/browser')
    const data = await readSheet(file)
    table = data.map((r) => r.map((c) => (c == null ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c)).trim()))
  } else if (/\.(csv|txt)$/i.test(file.name)) {
    const text = await file.text()
    table = text.trim().split(/\r?\n/).map((line) => (line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim()))
  } else throw new Error('Choose a .xlsx or .csv file. Older .xls files: open in Excel and save as .xlsx.')
  const headers = (table.shift() ?? []).map((h) => h.toLowerCase().trim())
  const find = (re: RegExp) => headers.findIndex((h) => re.test(h))
  const phoneCol = find(/phone|mobile|number|contact|whatsapp/)
  const nameCol = find(/name|customer|client/)
  if (phoneCol < 0) throw new Error('No phone column found. Name a column "phone" or "mobile".')
  const rows = table.filter((r) => r.some(Boolean)).map((r) => {
    const o: Record<string, string> = Object.fromEntries(headers.map((h, i) => [h, r[i] ?? '']))
    let phone = (r[phoneCol] ?? '').replace(/[\s()-]/g, '')
    if (/^\d{10}$/.test(phone)) phone = '+91' + phone
    else if (/^91\d{10}$/.test(phone)) phone = '+' + phone
    else if (/^0\d{10}$/.test(phone)) phone = '+91' + phone.slice(1)
    return { ...o, name: nameCol >= 0 ? r[nameCol] ?? '' : '', phone }
  })
  return { rows, headers }
}
export const validPhone = (p: string) => /^\+[1-9]\d{7,14}$/.test(p)
