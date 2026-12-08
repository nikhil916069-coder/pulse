// A business's own knowledge: profile (about, hours, policies, FAQ...), services with prices, and booking rules.
// Everything is read by user_id, so an agent only ever sees its own business.
import { config } from '../config.ts'
import { q } from '../db.ts'

export type BusinessProfile = {
  user_id: string; about: string; greeting: string; hours: string; locations: string; contact: string
  policies: string; faq: string; booking_info: string
  open_days: string; open_hour: number; close_hour: number; slot_minutes: number; slot_capacity: number; updated_at?: string
}
export type Service = { id: string; user_id: string; name: string; description: string; price: string; duration_min: number | null; active: number; created_at: string }

/** The business profile, with defaults when the owner has not filled it in yet (same hours as before: Mon–Sat 10:00–19:00). */
export function businessProfile(userId: string): BusinessProfile {
  return q.get<BusinessProfile>('SELECT * FROM business_profiles WHERE user_id = ?', userId) ?? {
    user_id: userId, about: '', greeting: '', hours: '', locations: '', contact: '', policies: '', faq: '', booking_info: '',
    open_days: '1,2,3,4,5,6', open_hour: config.calling.startHour, close_hour: config.calling.endHour, slot_minutes: 30, slot_capacity: 1,
  }
}
export const activeServices = (userId: string) => q.all<Service>('SELECT * FROM services WHERE user_id = ? AND active = 1 ORDER BY name LIMIT 100', userId)
export const businessName = (userId: string) => q.get<{ business: string }>('SELECT business FROM users WHERE id = ?', userId)?.business || 'our business'

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const pad = (n: number) => String(n).padStart(2, '0')
export const openDays = (p: BusinessProfile) => p.open_days.split(',').map(Number).filter((d) => d >= 0 && d <= 6)
export const slotRule = (p: BusinessProfile) => `Appointments: ${openDays(p).map((d) => DAY[d]).join(', ') || 'no days set'}, ${pad(p.open_hour)}:00 to ${pad(p.close_hour)}:00, every ${p.slot_minutes} minutes.`

/** Today in the business timezone, for the agent's prompt. */
export function todayIn(): { iso: string; line: string } {
  const tz = config.calling.timezone
  const d = new Date()
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long' }).format(d)
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
  return { iso, line: `Today is ${day}, ${iso}, and the time is ${time} (${tz}).` }
}

export const normTime = (t: string) => t.trim().replace(/^(\d):/, '0$1:')

/** Checks one appointment slot against the business's own rules and existing bookings. Returns the problem, or null when it is free. */
export function checkSlot(userId: string, date: string, time: string, ignoreBookingId?: string): string | null {
  const p = businessProfile(userId)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return 'That date is not valid. Ask for the date again.'
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim())
  if (!m) return 'That time is not valid. Ask for the time again.'
  const h = Number(m[1]), min = Number(m[2])
  const fromOpen = (h - p.open_hour) * 60 + min
  if (h < p.open_hour || h * 60 + min >= p.close_hour * 60) return `Appointments run ${pad(p.open_hour)}:00 to ${pad(p.close_hour)}:00. Offer a time in that window.`
  if (fromOpen % p.slot_minutes !== 0) return `Appointments start every ${p.slot_minutes} minutes from ${pad(p.open_hour)}:00. Offer the nearest start time.`
  const today = todayIn().iso
  if (date < today) return 'That date has passed. Offer a later date.'
  if (date === today) {
    const now = new Intl.DateTimeFormat('en-GB', { timeZone: config.calling.timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
    if (normTime(time) <= now) return 'That time has already passed today. Offer a later time or another day.'
  }
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay()
  if (!openDays(p).includes(weekday)) return `The business does not take appointments on ${DAY[weekday]}s. ${slotRule(p)}`
  const taken = q.get<{ n: number }>("SELECT COUNT(*) n FROM bookings WHERE user_id = ? AND date = ? AND time = ? AND status = 'confirmed' AND id != ?", userId, date, normTime(time), ignoreBookingId ?? '')!.n
  if (taken >= Math.max(1, p.slot_capacity)) return `That slot is already full. Offer ${p.slot_minutes} minutes earlier or later.`
  return null
}

const cap = (s: string, n: number) => (s.length > n ? s.slice(0, n) + ' …' : s)

/** The business's knowledge in plain text for the agent's instructions (bounded in size). */
export function knowledgeText(userId: string): string {
  const p = businessProfile(userId)
  const services = activeServices(userId)
  const parts: string[] = [`Business name: ${businessName(userId)}`]
  const add = (title: string, v: string, n = 3000) => { if (v.trim()) parts.push(`${title}:\n${cap(v.trim(), n)}`) }
  add('About the business', p.about)
  add('Working hours', p.hours, 800)
  add('Locations and service areas', p.locations, 1500)
  add('Contact details', p.contact, 600)
  if (services.length) parts.push('Services (name, price, duration, description):\n' + services.map((s) =>
    `- ${s.name}${s.price ? ` | price: ${s.price}` : ' | price: not listed'}${s.duration_min ? ` | about ${s.duration_min} min` : ''}${s.description ? ` | ${cap(s.description, 300)}` : ''}`).join('\n'))
  add('Policies (refunds, cancellations, rescheduling, payments, warranty)', p.policies, 4000)
  add('Frequently asked questions', p.faq, 6000)
  add('How bookings work', p.booking_info, 1500)
  parts.push(slotRule(p))
  return parts.join('\n\n')
}
