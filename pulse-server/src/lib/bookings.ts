// Counselling-session bookings made by the agent during a live call (Gemini Live tool call → here).
import { businessProfile, checkSlot, normTime, slotRule, todayIn } from './business.ts'
import { q, uid } from '../db.ts'
import type { CallRow } from './calls.ts'
import { emit } from '../integrations/events.ts'
import { calendarConflict } from '../integrations/google.ts'

/** Gemini Live tool definitions offered on every live call. */
export const bookingTools = [
  {
    name: 'check_availability',
    description: 'Check whether a meeting slot with the team is free before offering it. Use before booking.',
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
    description: 'Book a meeting with the team once the caller has agreed to a specific date and time. Confirm the details back to the caller afterwards.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: "Caller's name" },
        date: { type: 'STRING', description: 'Date as YYYY-MM-DD' },
        time: { type: 'STRING', description: '24-hour time as HH:MM' },
        programme: { type: 'STRING', description: 'What the meeting is about, in a few words' },
        notes: { type: 'STRING', description: 'Anything useful for the team from this call' },
      },
      required: ['name', 'date', 'time'],
    },
  },
]

/** Today's date and the business's booking hours, for the agent's prompt. */
export function todayLine(userId: string) {
  return `${todayIn().line} ${slotRule(businessProfile(userId))}`
}

/** Runs one tool call from the agent and returns the result Gemini should hear. */
export async function runBookingTool(call: CallRow, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const date = String(args.date ?? ''), time = String(args.time ?? '')
  if (name === 'check_availability') {
    const problem = checkSlot(call.user_id, date, time) ?? await calendarConflict(call.user_id, date, normTime(time))
    return problem ? { available: false, reason: problem } : { available: true }
  }
  if (name === 'book_session') {
    const problem = checkSlot(call.user_id, date, time) ?? await calendarConflict(call.user_id, date, normTime(time))
    if (problem) return { booked: false, reason: problem }
    const person = String(args.name ?? '').trim()
    if (!person) return { booked: false, reason: "Ask for the caller's name first." }
    const id = uid('bkg')
    q.run('INSERT INTO bookings (id, user_id, call_id, agent_id, name, phone, programme, date, time, notes) VALUES (?,?,?,?,?,?,?,?,?,?)',
      id, call.user_id, call.id, call.agent_id, person, call.to_number, String(args.programme ?? '') || null, date, normTime(time), String(args.notes ?? '') || null)
    console.log('[bookings] booked', id, date, normTime(time))
    if (call.id && !String(call.direction ?? '').startsWith('web')) emit(call.user_id, 'appointment.created', { booking_id: id, call_id: call.id, name: person, phone: call.to_number, service: String(args.programme ?? '') || null, date, time: normTime(time) })
    return { booked: true, booking_id: id, date, time: normTime(time), message: 'Booked. Confirm the day and time back to the caller and tell them the team will call at that time.' }
  }
  return { error: `Unknown tool ${name}` }
}
