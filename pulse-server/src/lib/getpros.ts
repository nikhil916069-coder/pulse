// GetPros.ai support agent: its instructions, knowledge base and tools.
// Source of truth: knowledge/getpros/ (from the GetPros Vapi pack, checked against getpros.ai on 4 Dec 2026).
// When the owner changes a price or policy, edit those files and restart the server.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { db, q } from '../db.ts'

const DIR = join(import.meta.dirname, '..', '..', 'knowledge', 'getpros')
const read = (f: string) => readFileSync(join(DIR, f), 'utf8')

/** Customer booking stays closed until GetPros opens it; the tools refuse bookings while this is false. */
export const BOOKING_OPEN = (process.env.BOOKING_OPEN ?? 'false').trim().toLowerCase() === 'true'

/* ---------- catalogue ---------- */
type Service = { name: string; low: number; high: number; category: string }
const catalogue = JSON.parse(read('catalogue.json')) as { categories: { category: string; services: { name: string; low: number; high: number }[] }[] }
const services = new Map<string, Service>()
for (const c of catalogue.categories) for (const s of c.services) services.set(s.name.toLowerCase(), { ...s, category: c.category })
export function findService(name: string) {
  const key = String(name || '').toLowerCase().trim()
  if (!key) return null
  if (services.has(key)) return services.get(key)!
  for (const [k, v] of services) if (k.includes(key) || key.includes(k)) return v
  return null
}

/* ---------- the agent's instructions ---------- */
/** The services document with each price line shortened ("Drain Clearing: 120 to 320"): it halves the prompt,
 *  which makes the first word of every reply about five times faster. Notes and safety lines are kept whole. */
function compactServices() {
  return read('kb2-services-prices.md')
    .split(/\r?\n/)
    .map((l) => l.replace(/^- (.+?): typically (\d[\d,]*) to (\d[\d,]*) US dollars, plus the 5 percent service fee\.$/, '- $1: $2 to $3'))
    .filter((l) => l.trim())
    .join('\n')
}

let cached = ''
/** System prompt = the GetPros prompt + all four knowledge documents (about 13k tokens; Gemini caches it). */
export function getprosPrompt() {
  if (cached) return cached
  const base = read('system-prompt.md')
    .replace('CUSTOMER_BOOKING = CLOSED', `CUSTOMER_BOOKING = ${BOOKING_OPEN ? 'OPEN' : 'CLOSED'}`)
    .replace(/## Your knowledge base[\s\S]*?(?=\n## )/, `## Your knowledge base
Your knowledge base is the four documents at the end of these instructions: company and policies, all 226 services with typical prices, a customer FAQ, and booking, safety and escalation rules. Check them before you answer any question about a specific service, a price or a policy. Never state a price that is not in them. If something is not there, say you will have the team confirm it.
`)
  const today = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date())
  cached = `${base}

## Call facts
- Today is ${today} (US Eastern time).
- Start the call with a short greeting as the GetPros support assistant and ask how you can help.
- To end the call after the caller says goodbye, say a short goodbye and then use end_call if you have it, otherwise end your reply with [END].

# KNOWLEDGE BASE

## Document 1: Company, how it works and policies
${read('kb1-company-policies.md')}

## Document 2: All services and typical prices
Each line is "service: low to high" in US dollars, a typical range. Always add the 5 percent customer service fee when you give a price.
${compactServices()}

## Document 3: Customer FAQ
${read('kb3-faq.md')}

## Document 4: Booking, safety, escalation and privacy rules
${read('kb4-booking-safety.md')}`
  return cached
}

export const GETPROS_GREETING = 'Hi, thanks for calling GetPros. This is the GetPros support assistant. How can I help you today?'

/* ---------- tools (Gemini function declarations) ---------- */
const S = (description?: string) => ({ type: 'STRING', ...(description ? { description } : {}) })
export const getprosTools = [
  {
    name: 'register_interest',
    description: "Register a caller's interest in GetPros while customer booking is closed during early access, so they are told when booking opens in their area. Call only after reading the contact back and the caller agreeing to be contacted. Never invent values.",
    parameters: { type: 'OBJECT', properties: {
      first_name: S("Caller's first name as given"),
      contact: S('WhatsApp number with country code, or email address, confirmed back to the caller'),
      zip_code: S('US ZIP code where the service is needed'),
      service_needed: S("Service from the GetPros catalogue, or the caller's own words"),
      notes: S('Short description of the job, no payment or personal ID data'),
      language: S('Language of the call, for example en or es'),
      consent_to_contact: { type: 'BOOLEAN', description: 'True only if the caller agreed to be contacted about launch' },
    }, required: ['first_name', 'contact', 'zip_code', 'service_needed', 'consent_to_contact'] },
  },
  {
    name: 'escalate_to_human',
    description: 'Hand the case to the GetPros team for follow-up. Use for damage, injury, complaints, disputes, fee waivers, legal threats, data requests, distressed callers, unanswerable questions, or when the caller asks for a person. Collect and confirm a callback contact first.',
    parameters: { type: 'OBJECT', properties: {
      reason: { type: 'STRING', enum: ['safety_or_injury', 'property_damage', 'complaint_about_pro', 'payment_or_refund_dispute', 'fee_waiver_request', 'legal_or_media', 'data_request', 'vulnerable_caller', 'unanswered_question', 'asked_for_human', 'repeated_failure', 'other'] },
      summary: S('Two or three sentences on what happened and what the caller wants. No card or ID numbers.'),
      first_name: S(),
      contact: S('WhatsApp number or email, confirmed back to the caller'),
      urgency: { type: 'STRING', enum: ['low', 'normal', 'high'] },
    }, required: ['reason', 'summary', 'first_name', 'contact'] },
  },
  {
    name: 'create_booking',
    description: 'Submit a booking request ONLY when customer booking is OPEN and the caller has said yes to a read-back summary. Returns a reference on success or an error that must be told to the caller honestly. Never call with invented or placeholder values.',
    parameters: { type: 'OBJECT', properties: {
      customer_name: S(), whatsapp_number: S('With country code, confirmed digit by digit'), service_name: S('Exact service name from the catalogue'),
      address_line: S(), city: S(), zip_code: S(), preferred_date: S('YYYY-MM-DD, confirmed out loud'),
      preferred_window: S('Rough time such as morning or 2pm to 4pm'), access_notes: S('Never an alarm code'), language: S(),
    }, required: ['customer_name', 'whatsapp_number', 'service_name', 'address_line', 'city', 'zip_code', 'preferred_date'] },
  },
]

/* ---------- storage ---------- */
db.exec(`
CREATE TABLE IF NOT EXISTS early_access_interest (
  id INTEGER PRIMARY KEY AUTOINCREMENT, first_name TEXT NOT NULL, contact TEXT NOT NULL, zip_code TEXT NOT NULL,
  service_needed TEXT NOT NULL, notes TEXT, language TEXT, call_id TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS escalations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, reason TEXT NOT NULL, urgency TEXT NOT NULL DEFAULT 'normal', summary TEXT NOT NULL,
  first_name TEXT NOT NULL, contact TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', call_id TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS booking_requests (
  reference TEXT PRIMARY KEY, status TEXT NOT NULL, customer_name TEXT NOT NULL, whatsapp_number TEXT NOT NULL,
  service_name TEXT NOT NULL, category TEXT, estimate_low INTEGER, estimate_high INTEGER, address_line TEXT NOT NULL,
  city TEXT NOT NULL, zip_code TEXT NOT NULL, preferred_date TEXT NOT NULL, preferred_window TEXT, access_notes TEXT,
  language TEXT, call_id TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);`)

/* ---------- validation ---------- */
const FORBIDDEN = /(card[_ ]?number|\bcvv\b|\bcvc\b|password|\botp\b|one[- ]time code|routing number|\biban\b|\bssn\b|social security|security code|alarm code|\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b)/i
const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '')
const isEmail = (s: unknown) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s ?? '').trim())
const isPhone = (s: unknown) => { const d = digits(s); return d.length >= 10 && d.length <= 15 }
const isZip = (s: unknown) => /^\d{5}(-\d{4})?$/.test(String(s ?? '').trim())
const mask = (s: string) => (isEmail(s) ? s.replace(/^(.).*(@.*)$/, '$1***$2') : ((d) => (d.length < 5 ? '***' : d.slice(0, 2) + '****' + d.slice(-2)))(digits(s)))
const missing = (a: Record<string, unknown>, keys: string[]) => keys.filter((k) => a[k] === undefined || a[k] === null || a[k] === '')
const str = (v: unknown) => (v === undefined || v === null ? null : String(v))

/** Runs one tool call and returns what the agent should hear. */
export function runGetprosTool(name: string, a: Record<string, unknown>, callId: string | null): Record<string, unknown> {
  try {
    if (FORBIDDEN.test(JSON.stringify(a))) return { error: 'Rejected: the details contain payment, password or ID data. Never collect these. Tell the caller GetPros never takes card details by phone.' }

    if (name === 'register_interest') {
      const miss = missing(a, ['first_name', 'contact', 'zip_code', 'service_needed'])
      if (miss.length) return { error: `Missing: ${miss.join(', ')}. Ask the caller for these. Do not invent them.` }
      if (a.consent_to_contact !== true) return { error: 'The caller has not agreed to be contacted. Ask whether we may contact them when booking opens before registering.' }
      if (!isPhone(a.contact) && !isEmail(a.contact)) return { error: 'That contact is not a valid phone number with country code or email. Ask the caller to repeat it.' }
      if (!isZip(a.zip_code)) return { error: 'That is not a valid US ZIP code. Ask the caller to repeat it. GetPros currently serves the United States only.' }
      const svc = findService(String(a.service_needed))
      q.run('INSERT INTO early_access_interest (first_name, contact, zip_code, service_needed, notes, language, call_id) VALUES (?,?,?,?,?,?,?)',
        String(a.first_name), String(a.contact).trim(), String(a.zip_code).trim(), svc ? svc.name : String(a.service_needed), str(a.notes), str(a.language), callId)
      console.log('[getpros] interest', a.zip_code, svc ? svc.name : a.service_needed, mask(String(a.contact)))
      return { result: svc
        ? `Registered. Tell the caller they are on the list for ${svc.name} in ${a.zip_code}, and they will be told when booking opens there. Do not give a date.`
        : `Registered. The request "${a.service_needed}" does not match a listed service exactly; tell the caller they are on the list and the team will review what they need. Do not promise the service is offered.` }
    }

    if (name === 'create_booking') {
      if (!BOOKING_OPEN) return { error: 'Customer booking is not open yet during early access. Do not book. Tell the caller honestly and offer to register their interest instead.' }
      const miss = missing(a, ['customer_name', 'whatsapp_number', 'service_name', 'address_line', 'city', 'zip_code', 'preferred_date'])
      if (miss.length) return { error: `Missing: ${miss.join(', ')}. Ask the caller. Do not invent them.` }
      if (!isPhone(a.whatsapp_number)) return { error: 'That WhatsApp number is not valid. Ask for it again with the country code.' }
      if (!isZip(a.zip_code)) return { error: 'That is not a valid US ZIP code. Ask again.' }
      const date = String(a.preferred_date)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return { error: 'The date is not a valid calendar date. Confirm the exact date with the caller.' }
      if (Date.parse(date + 'T23:59:59Z') < Date.now()) return { error: 'That date is in the past. Ask the caller for a future date.' }
      const svc = findService(String(a.service_name))
      if (!svc) return { error: 'That is not a GetPros service. Tell the caller it is not currently offered. Do not promise it will be added.' }
      const reference = 'GP-' + Date.now().toString(36).toUpperCase().slice(-6)
      q.run('INSERT INTO booking_requests (reference, status, customer_name, whatsapp_number, service_name, category, estimate_low, estimate_high, address_line, city, zip_code, preferred_date, preferred_window, access_notes, language, call_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        reference, 'awaiting_customer_confirmation', String(a.customer_name), '+' + digits(a.whatsapp_number), svc.name, svc.category, svc.low, svc.high,
        String(a.address_line), String(a.city), String(a.zip_code).trim(), date, str(a.preferred_window), str(a.access_notes), str(a.language), callId)
      console.log('[getpros] booking', reference, svc.name, a.zip_code)
      return { result: `Booking request created. Reference ${reference}. Typical range ${svc.low} to ${svc.high} dollars plus the 5 percent service fee; the pro confirms the final price. WhatsApp summary: not_configured. Tell the caller it is confirmed only once they confirm the WhatsApp message. Nothing is charged now.` }
    }

    if (name === 'escalate_to_human') {
      const miss = missing(a, ['reason', 'summary', 'first_name', 'contact'])
      if (miss.length) return { error: `Missing: ${miss.join(', ')}. Get a first name and a confirmed callback contact first.` }
      if (!isPhone(a.contact) && !isEmail(a.contact)) return { error: 'The callback contact is not a valid phone number or email. Ask the caller to repeat it.' }
      q.run('INSERT INTO escalations (reason, urgency, summary, first_name, contact, call_id) VALUES (?,?,?,?,?,?)',
        String(a.reason), String(a.urgency ?? 'normal'), String(a.summary).slice(0, 2000), String(a.first_name), String(a.contact).trim(), callId)
      console.warn('[getpros] ESCALATION', a.urgency ?? 'normal', a.reason, mask(String(a.contact)))
      return { result: 'Escalated. Tell the caller the team has their details and will contact them. Do not promise a time.' }
    }
    return { error: `Unknown tool ${name}.` }
  } catch (e) {
    console.error('[getpros] tool error', name, (e as Error).message)
    return { error: 'The system could not save this right now. Tell the caller honestly and offer that the team will follow up by email at info@getpros.ai.' }
  }
}
