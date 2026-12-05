// Counselling-session bookings made by the agent during a live call (Gemini Live tool call → here).
import { config } from '../config.ts'
import { q, uid } from '../db.ts'
import type { CallRow } from './calls.ts'

/** Gemini Live tool definitions offered on every live call. */
export const bookingTools = [
  {
    name: 'check_availability',
    description: 'Check whether a counselling-session slot is free before offering it. Use before booking.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date: { type: 'STRING', description: 'Date as YYYY-MM-DD' },
        time: { type: 'STRING', description: '24-hour time as HH:MM, e.g. 17:30' },
      },
      required: ['date', 'time'],
    },
  },
  {
    name: 'book_session',
    description: 'Book a free counselling session once the caller has agreed to a specific date and time. Confirm the details back to the caller afterwards.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: "Caller's name" },
        date: { type: 'STRING', description: 'Date as YYYY-MM-DD' },
        time: { type: 'STRING', description: '24-hour time as HH:MM' },
        programme: { type: 'STRING', description: 'Programme they are interested in, e.g. MBA, data science' },
        notes: { type: 'STRING', description: 'Anything useful for the counsellor (goals, questions, budget)' },
      },
      required: ['name', 'date', 'time'],
    },
  },
]

/** Today's date in the calling timezone, for the agent's prompt ("Thursday, 2026-12-04"). */
export function todayLine() {
  const tz = config.calling.timezone
  const d = new Date()
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long' }).format(d)
  return `Today is ${day}, ${iso} (${tz}). Counselling sessions run ${pad(config.calling.startHour)}:00–${pad(config.calling.endHour)}:00, every 30 minutes, Monday to Saturday.`
}
const pad = (n: number) => String(n).padStart(2, '0')

function checkSlot(userId: string, date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return 'That date is not valid. Ask for the date again.'
  const m = /^(\d{1,2}):(\d{2})$/.exec(time)
  if (!m) return 'That time is not valid. Ask for the time again.'
  const h = Number(m[1]), min = Number(m[2])
  if (min % 30 !== 0) return 'Sessions start on the hour or half hour. Offer the nearest one.'
  if (h < config.calling.startHour || h >= config.calling.endHour) return `Sessions run ${pad(config.calling.startHour)}:00 to ${pad(config.calling.endHour)}:00. Offer a time in that window.`
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: config.calling.timezone }).format(new Date())
  if (date < today) return 'That date has passed. Offer a later date.'
  if (date === today) {
    const now = new Intl.DateTimeFormat('en-GB', { timeZone: config.calling.timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
    if (normTime(time) <= now) return 'That time has already passed today. Offer a later time or another day.'
  }
  if (new Date(`${date}T12:00:00Z`).getUTCDay() === 0) return 'Sessions are not held on Sundays. Offer Monday to Saturday.'
  const taken = q.get('SELECT id FROM bookings WHERE user_id = ? AND date = ? AND time = ? AND status = ?', userId, date, normTime(time), 'confirmed')
  if (taken) return 'That slot is already booked. Offer 30 minutes earlier or later.'
  return null
}
const normTime = (t: string) => t.replace(/^(\d):/, '0$1:')

/** Runs one tool call from the agent and returns the result Gemini should hear. */
export function runBookingTool(call: CallRow, name: string, args: Record<string, unknown>): Record<string, unknown> {
  const date = String(args.date ?? ''), time = String(args.time ?? '')
  if (name === 'check_availability') {
    const problem = checkSlot(call.user_id, date, time)
    return problem ? { available: false, reason: problem } : { available: true }
  }
  if (name === 'book_session') {
    const problem = checkSlot(call.user_id, date, time)
    if (problem) return { booked: false, reason: problem }
    const person = String(args.name ?? '').trim()
    if (!person) return { booked: false, reason: "Ask for the caller's name first." }
    const id = uid('bkg')
    q.run('INSERT INTO bookings (id, user_id, call_id, agent_id, name, phone, programme, date, time, notes) VALUES (?,?,?,?,?,?,?,?,?,?)',
      id, call.user_id, call.id, call.agent_id, person, call.to_number, String(args.programme ?? '') || null, date, normTime(time), String(args.notes ?? '') || null)
    console.log('[bookings] booked', id, date, normTime(time))
    return { booked: true, booking_id: id, date, time: normTime(time), message: 'Booked. Confirm the day and time back to the caller and tell them a counsellor will call at that time.' }
  }
  return { error: `Unknown tool ${name}` }
}
