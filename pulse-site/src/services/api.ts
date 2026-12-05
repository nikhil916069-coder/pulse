// API service layer. UI code calls these functions only — never fetch() directly.
// With VITE_API_URL set (see .env.example) it talks to pulse-server; without it, everything runs on mock data.
// Dashboard previews show the signed-in user's real data, and mock data to visitors who are not signed in.
import type { Campaign, Contact, DashboardMetrics, User } from '../types'
import { mockCampaigns, mockContacts, mockMetrics } from './mock'

const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '')
export const IS_MOCK = !API_URL

const SESSION_KEY = 'pulse.session'
const TOKEN_KEY = 'pulse.token'
const delay = <T,>(v: T, ms = 350) => new Promise<T>((r) => setTimeout(() => r(v), ms))
const token = () => localStorage.getItem(TOKEN_KEY)

export async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const t = token()
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(init?.headers ?? {}) },
  })
  if (res.status === 401 && t) auth.logout()
  const data = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) throw new Error((data as { error?: string } | null)?.error ?? `Request failed (${res.status})`)
  return data as T
}
const live = () => !IS_MOCK && Boolean(token())

/* ---------- auth ---------- */
type AuthResponse = { user: User; token: string }
function storeSession(r: AuthResponse) {
  localStorage.setItem(TOKEN_KEY, r.token)
  localStorage.setItem(SESSION_KEY, JSON.stringify(r.user))
  return r.user
}
export const auth = {
  async login(email: string, password: string): Promise<User> {
    if (!IS_MOCK) return storeSession(await http<AuthResponse>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }))
    const user: User = { id: 'u_demo', name: email.split('@')[0], email, business: 'Your business' }
    localStorage.setItem(SESSION_KEY, JSON.stringify(user))
    return delay(user)
  },
  async signup(input: { name: string; email: string; business: string; password: string; plan?: string }): Promise<User> {
    if (!IS_MOCK) return storeSession(await http<AuthResponse>('/auth/signup', { method: 'POST', body: JSON.stringify(input) }))
    const user: User = { id: 'u_demo', name: input.name, email: input.email, business: input.business }
    localStorage.setItem(SESSION_KEY, JSON.stringify(user))
    return delay(user)
  },
  /** Admin panel: the admin password alone signs in as the admin account and unlocks the panel. */
  async adminLogin(password: string): Promise<User> {
    const r = await http<AuthResponse & { adminToken: string }>('/auth/admin-login', { method: 'POST', body: JSON.stringify({ password }) })
    sessionStorage.setItem('pulse.admin', r.adminToken)
    return storeSession(r)
  },
  /** Sign in (or sign up) with a Google ID token from the Google button. */
  async google(credential: string): Promise<User> {
    return storeSession(await http<AuthResponse>('/auth/google', { method: 'POST', body: JSON.stringify({ credential }) }))
  },
  current(): User | null {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') } catch { return null }
  },
  logout() { localStorage.removeItem(SESSION_KEY); localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem('pulse.admin') },
}

/* ---------- dashboard ---------- */
const shortDay = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d).toLocaleDateString('en', { weekday: 'short' }) : d)
export const dashboard = {
  async metrics(range: '7d' | '30d' | '90d' = '7d'): Promise<DashboardMetrics> {
    if (!live()) return delay(mockMetrics(range))
    const m = await http<DashboardMetrics>(`/analytics?range=${range}`)
    return { ...m, daily: m.daily.map((d) => ({ ...d, day: shortDay(d.day) })) }
  },
  campaigns: (): Promise<Campaign[]> => (live() ? http('/campaigns') : delay(mockCampaigns)),
  contacts: (campaignId?: string): Promise<Contact[]> =>
    live() ? http(`/contacts${campaignId ? `?campaign=${encodeURIComponent(campaignId)}` : ''}`) : delay(mockContacts(campaignId)),
}

/* ---------- lead forms ---------- */
export const leads = {
  /** Demo / contact requests. Mock mode only validates and resolves; nothing is sent. */
  submit: (payload: Record<string, string>): Promise<{ ok: true }> =>
    IS_MOCK ? delay({ ok: true as const }, 600) : http('/leads', { method: 'POST', body: JSON.stringify(payload) }),
}

/* ---------- backend status ---------- */
export const system = {
  health: () => (IS_MOCK ? Promise.resolve(null) : http<{ ok: boolean; features: Record<string, boolean> }>('/health')),
}
