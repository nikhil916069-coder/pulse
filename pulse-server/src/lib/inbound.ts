// Inbound calls: a customer rings a business number and that business's agent answers.
//   business number → phone_numbers row → its account (user_id) → the agent assigned to the number
// The agent knows only that account's knowledge base, services, bookings and requests. Every tool reads
// the account from the call record on the server, never from what the AI says, so tenants cannot mix.
import { config } from '../config.ts'
import { q, uid } from '../db.ts'
import { activeServices, businessName, businessProfile, checkSlot, knowledgeText, normTime, todayIn } from './business.ts'
import { agentProfile, linesInUse, MAX_TOTAL_CALLS, type AgentRow, type CallRow } from './calls.ts'
import { notifyOwner, sendConfirmation } from './notify.ts'
import { emit } from '../integrations/events.ts'
import { calendarConflict } from '../integrations/google.ts'
import { confirmsByWhatsApp } from '../integrations/whatsapp.ts'
import { sarvamEnabled } from './sarvam.ts'

export const normPhone = (v: unknown) => { const s = String(v ?? '').replace(/[\s()-]/g, ''); return /^\+?[1-9]\d{7,14}$/.test(s) ? (s.startsWith('+') ? s : `+${s}`) : '' }
const validPhone = (s: string) => /^\+[1-9]\d{7,14}$/.test(s)
const engineReady = (agent: AgentRow) => (agent.engine === 'gemini' ? Boolean(config.gemini.apiKey) : agent.engine === 'cartesia' ? Boolean(config.cartesia.apiKey) : agent.engine === 'deepgram' ? Boolean(config.deepgram.apiKey) : sarvamEnabled())

/* ---------------- routing ---------------- */
export type InboundRoute = { ok: true; callId: string } | { ok: false; reason: 'unknown-number' | 'no-agent' | 'busy' | 'finished' }

/** Finds the business and agent for a call to `to` and opens a call record. Provider-neutral (Twilio, Exotel). */
export function routeInbound(provider: 'twilio' | 'exotel' | 'plivo', to: string, from: string, providerSid: string): InboundRoute {
  // A provider may retry the same webhook: reuse the open record rather than starting a second AI session.
  if (providerSid) {
    const seen = q.get<{ id: string; outcome: string | null }>('SELECT id, outcome FROM calls WHERE provider_sid = ? AND provider = ?', providerSid, provider)
    if (seen) return seen.outcome ? { ok: false, reason: 'finished' } : { ok: true, callId: seen.id }
  }
  const num = q.get<{ id: string; user_id: string; agent_id: string | null }>('SELECT id, user_id, agent_id FROM phone_numbers WHERE number = ? AND active = 1', to)
  if (!num) { console.warn('[inbound] call to a number that is not assigned to any business'); return { ok: false, reason: 'unknown-number' } }
  // The agent must belong to the same account as the number.
  const agent = num.agent_id ? q.get<AgentRow>('SELECT * FROM agents WHERE id = ? AND user_id = ? AND active = 1', num.agent_id, num.user_id) : undefined
  const caller = validPhone(from) ? from : 'Unknown caller'
  const missed = (summary: string) => {
    const id = uid('call')
    const agentId = agent?.id ?? q.get<{ id: string }>('SELECT id FROM agents WHERE user_id = ? ORDER BY created_at LIMIT 1', num.user_id)?.id
    if (!agentId) return
    q.run(`INSERT INTO calls (id, user_id, agent_id, direction, to_number, business_number, provider, provider_sid, status, outcome, summary, ended_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?, datetime('now'))`, id, num.user_id, agentId, 'inbound', caller, to, provider, providerSid || null, 'failed', 'Missed', summary)
    emit(num.user_id, 'call.missed', { call_id: id, direction: 'inbound', phone: caller, business_number: to, outcome: 'Missed', summary })
    return id
  }
  if (!agent || !engineReady(agent)) {
    console.warn('[inbound] no ready agent for number', num.id)
    const id = missed('Missed: no AI agent is set to answer this number.')
    notifyOwner(num.user_id, 'missed', 'Missed call: no agent on your number', `${caller} called, but no agent is set to answer. Choose one under Incoming calls.`, id ? `/app/calls/${id}` : '/app/inbound')
    return { ok: false, reason: 'no-agent' }
  }
  // All phone lines busy: the caller hears a busy tone and the business gets a callback request.
  if (linesInUse() >= MAX_TOTAL_CALLS) {
    const id = missed('Missed: all phone lines were busy.')
    if (validPhone(from)) addRequest(num.user_id, id ?? null, 'callback', '', from, 'Called while all lines were busy. Please call back.')
    return { ok: false, reason: 'busy' }
  }
  const id = uid('call')
  q.run('INSERT INTO calls (id, user_id, agent_id, direction, to_number, business_number, provider, provider_sid, status) VALUES (?,?,?,?,?,?,?,?,?)',
    id, num.user_id, agent.id, 'inbound', caller, to, provider, providerSid || null, 'in-progress')
  console.log('[inbound] answering', id, 'with', agent.engine === 'gemini' ? 'Gemini Live' : agent.engine === 'cartesia' ? 'Cartesia' : agent.engine === 'deepgram' ? 'Deepgram' : 'Sarvam')
  emit(num.user_id, 'call.started', { call_id: id, direction: 'inbound', phone: caller, business_number: to, agent_id: agent.id })
  return { ok: true, callId: id }
}

/* ---------------- requests (callbacks, complaints...) ---------------- */
export const REQUEST_KINDS = ['callback', 'complaint', 'refund', 'billing', 'support', 'order', 'feedback'] as const
const KIND_LABEL: Record<string, string> = { callback: 'Callback request', complaint: 'Complaint', refund: 'Refund request', billing: 'Billing question', support: 'Support request', order: 'Order status question', feedback: 'Feedback' }

export function addRequest(userId: string, callId: string | null, kind: string, name: string, phone: string, details: string) {
  const id = uid('req')
  const k = (REQUEST_KINDS as readonly string[]).includes(kind) ? kind : 'callback'
  q.run('INSERT INTO support_requests (id, user_id, call_id, kind, name, phone, details) VALUES (?,?,?,?,?,?,?)', id, userId, callId, k, name.slice(0, 100), phone.slice(0, 20), details.slice(0, 2000))
  notifyOwner(userId, k, `${KIND_LABEL[k]}${name ? ` from ${name}` : ''}`, `${phone || 'No number'}: ${details.slice(0, 300)}`, callId ? `/app/calls/${callId}` : '/app/inbound')
  return id
}

/* ---------------- the inbound agent: instructions and tools ---------------- */
const S = (type: string, description: string) => ({ type, description })
export const inboundTools = [
  { name: 'check_availability', description: 'Check whether an appointment slot is free before offering it to the caller.',
    parameters: { type: 'OBJECT', properties: { date: S('STRING', 'YYYY-MM-DD'), time: S('STRING', '24-hour HH:MM, e.g. 17:30') }, required: ['date', 'time'] } },
  { name: 'book_appointment', description: 'Book an appointment only after the caller has confirmed the service, their name, the date and the time. Read the details back first.',
    parameters: { type: 'OBJECT', properties: {
      service: S('STRING', 'Service name, as listed in the knowledge base'), name: S('STRING', "Caller's name"),
      date: S('STRING', 'YYYY-MM-DD'), time: S('STRING', '24-hour HH:MM'),
      phone: S('STRING', 'Contact number in international format (+91...). Leave empty to use the number they are calling from.'),
      address: S('STRING', 'Address or service location, when the service needs one'), notes: S('STRING', 'Anything useful for the team'),
    }, required: ['service', 'name', 'date', 'time'] } },
  { name: 'find_my_bookings', description: "List the caller's upcoming appointments (matched to the number they are calling from). Use for booking status, rescheduling and cancelling.",
    parameters: { type: 'OBJECT', properties: { phone: S('STRING', 'Only on a browser test call: the number the booking was made with') } } },
  { name: 'reschedule_appointment', description: 'Move one of the caller\'s own appointments to a new free slot, after they confirm the new date and time.',
    parameters: { type: 'OBJECT', properties: { booking_id: S('STRING', 'From find_my_bookings'), date: S('STRING', 'YYYY-MM-DD'), time: S('STRING', '24-hour HH:MM') }, required: ['booking_id', 'date', 'time'] } },
  { name: 'cancel_appointment', description: 'Cancel one of the caller\'s own appointments after they clearly confirm they want to cancel.',
    parameters: { type: 'OBJECT', properties: { booking_id: S('STRING', 'From find_my_bookings'), reason: S('STRING', 'Why, if they said') }, required: ['booking_id'] } },
  { name: 'create_request', description: 'Record something the team must follow up: a callback, complaint, refund or billing question, technical support issue, order status question or feedback.',
    parameters: { type: 'OBJECT', properties: {
      kind: { type: 'STRING', enum: [...REQUEST_KINDS], description: 'What kind of follow-up' },
      details: S('STRING', 'What happened and what the caller wants, in their words, with any order or booking reference'),
      name: S('STRING', "Caller's name"), phone: S('STRING', 'Call-back number if different from the number they are calling from'),
    }, required: ['kind', 'details'] } },
  { name: 'transfer_to_human', description: 'Connect the caller to a team member. Use when they ask for a person, are upset, have a complicated complaint, a refund or payment dispute, or something you cannot resolve.',
    parameters: { type: 'OBJECT', properties: { reason: S('STRING', 'Short reason for the team member') }, required: ['reason'] } },
]

export function inboundGreeting(agent: AgentRow) {
  const custom = businessProfile(agent.user_id).greeting.trim()
  const business = agentProfile(agent).business
  return custom || `Hello! Thank you for calling ${business}. I'm ${agent.name}, the virtual assistant. How can I help you today?`
}

export function inboundPrompt(agent: AgentRow, canTransfer: boolean) {
  const business = agentProfile(agent).business
  const transfer = canTransfer && agent.transfer_number
  return `You are ${agent.name}, the customer support executive who answers the phone for ${business}. A customer has called the business. You are speaking live on the phone, so say exactly what you would say out loud.
${agent.instructions ? `\nInstructions from the business owner:\n${agent.instructions.slice(0, 4000)}\n` : ''}
${todayIn().line}

What you know about ${business} (your only source of facts):
"""
${knowledgeText(agent.user_id)}
"""

How to handle the call:
- You have already greeted the caller. Do not greet again or repeat your introduction.
- Work out why they are calling: a general question, service details, availability, prices or a quote, booking, rescheduling or cancelling, the status of a booking or order, a complaint or feedback, technical support, billing, a refund, or wanting a person.
- Ask one short, relevant question at a time until you understand what they need. Do not ask for things you already know.
- Answer only from the knowledge above. Never invent prices, discounts, policies, availability, timings or any other fact. If the answer is not there, say honestly that you don't have that information and offer to have the team call back (create_request) ${transfer ? 'or to connect them to a team member' : ''}.
- Use the caller's words. If you did not hear something clearly, politely ask them to repeat it. Never guess a name, number, date or address.
- Keep replies to one or two short sentences, then let them speak. If they talk over you, stop and listen.

Appointments:
- To book: confirm the service, their name, the date and time they prefer, and the address if the service is done at their place. Ask whether to use the number they are calling from. Check the slot with check_availability, read the details back, and book with book_appointment only after they agree.
- Say a booking is confirmed only when book_appointment returned booked: true. Give them the booking reference.
- To check, move or cancel a booking: use find_my_bookings first, then reschedule_appointment or cancel_appointment. Follow the business's cancellation and rescheduling policy above. Only the caller's own bookings can be changed.

Complaints, refunds, billing, technical problems, order status:
- Listen fully, apologise sincerely for the trouble, collect the details (name, what happened, any order or booking reference), and record it with create_request. Tell them the team will follow up.
- You cannot approve refunds, payment changes or exceptions to policy. Those need a team member.
- There is no order-tracking system connected, so for order status, take the details with create_request (kind order).

A person on the phone:
${transfer
    ? '- Use transfer_to_human when the caller asks for a person, is frustrated or angry, has a complicated complaint, a refund or payment dispute, or you cannot resolve the issue. First say: "I\'ll connect you to a team member now. If no one is free, we\'ll call you back on this number." Then call the tool and say nothing more.'
    : '- No team member can take live calls right now. If the caller asks for a person or the issue needs one, say so politely, take their name and the best time to call, and record a callback with create_request.'}

Ending the call:
- Before ending, check whether there is anything else you can help with. Then thank them for calling ${business}, say a short goodbye and end the call.`
}

/** Runs one tool for an inbound call. callerNumber is the number the customer called from (null on a browser test). */
export async function runInboundTool(agent: AgentRow, call: CallRow | null, callerNumber: string | null, canTransfer: boolean, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const userId = agent.user_id
  const callId = call?.id ?? null
  // Real phone calls are published to the user's integrations (calendar, WhatsApp, webhooks); browser tests are not.
  const live = Boolean(call && !String(call.direction ?? '').startsWith('web'))
  const publish = (event: 'appointment.created' | 'appointment.rescheduled' | 'appointment.cancelled', data: Record<string, unknown>) => { if (live) emit(userId, event, { ...data, call_id: callId }) }
  // Customers get a WhatsApp template when the user set one up; otherwise the plain confirmation (SMS when enabled).
  const confirm = (phone: string, text: string) => { if (!(live && confirmsByWhatsApp(userId))) void sendConfirmation(phone, text) }
  const str = (k: string, n = 300) => String(args[k] ?? '').trim().slice(0, n)
  const business = businessName(userId)
  const ownBooking = (id: string) => {
    const b = q.get<{ id: string; phone: string; name: string; programme: string | null; date: string; time: string; status: string; google_event_id: string | null }>("SELECT * FROM bookings WHERE id = ? AND user_id = ?", id, userId)
    // The caller may only change bookings made with the number they are calling from (browser tests: any booking of this account).
    if (!b || (callerNumber && b.phone !== callerNumber)) return null
    return b
  }

  switch (name) {
    case 'check_availability': {
      const problem = checkSlot(userId, str('date'), str('time')) ?? await calendarConflict(userId, str('date'), normTime(str('time')))
      return problem ? { available: false, reason: problem } : { available: true }
    }
    case 'book_appointment': {
      const date = str('date'), time = str('time'), person = str('name', 100), service = str('service', 120)
      const phone = normPhone(str('phone')) || callerNumber || ''
      if (!person) return { booked: false, reason: "Ask for the caller's name first." }
      if (!service) return { booked: false, reason: 'Ask which service they need.' }
      if (!validPhone(phone)) return { booked: false, reason: 'Ask for a contact number with the country code, for example +91 98765 43210.' }
      const known = activeServices(userId)
      if (known.length && !known.some((s) => s.name.toLowerCase() === service.toLowerCase() || service.toLowerCase().includes(s.name.toLowerCase()) || s.name.toLowerCase().includes(service.toLowerCase())))
        return { booked: false, reason: `That service is not in the list. Offer one of: ${known.map((s) => s.name).join(', ')}.` }
      const problem = checkSlot(userId, date, time) ?? await calendarConflict(userId, date, normTime(time))
      if (problem) return { booked: false, reason: problem }
      const id = uid('bkg')
      q.run('INSERT INTO bookings (id, user_id, call_id, agent_id, name, phone, programme, date, time, notes, address) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        id, userId, callId, agent.id, person, phone, service, date, normTime(time), str('notes', 1000) || null, str('address', 400) || null)
      const ref = id.slice(-6).toUpperCase()
      console.log('[inbound] booked', id, date, normTime(time))
      confirm(phone, `${business}: your ${service} appointment is confirmed for ${date} at ${normTime(time)}. Reference ${ref}.`)
      publish('appointment.created', { booking_id: id, name: person, phone, service, date, time: normTime(time), reference: ref })
      notifyOwner(userId, 'booking', `New booking: ${service}`, `${person} (${phone}) on ${date} at ${normTime(time)}${str('address') ? `, ${str('address')}` : ''}.`, callId ? `/app/calls/${callId}` : '/app/inbound')
      return { booked: true, booking_id: id, reference: ref, date, time: normTime(time), service, message: 'Booked. Read the date, time and reference back to the caller.' }
    }
    case 'find_my_bookings': {
      const phone = callerNumber ?? normPhone(str('phone'))
      if (!phone) return { bookings: [], note: 'Ask for the phone number the booking was made with.' }
      const rows = q.all<{ id: string; programme: string | null; date: string; time: string; status: string; name: string }>(
        "SELECT id, programme, date, time, status, name FROM bookings WHERE user_id = ? AND phone = ? AND date >= ? ORDER BY date, time LIMIT 10", userId, phone, todayIn().iso)
      return rows.length ? { bookings: rows.map((b) => ({ booking_id: b.id, reference: b.id.slice(-6).toUpperCase(), service: b.programme, name: b.name, date: b.date, time: b.time, status: b.status })) }
        : { bookings: [], note: 'No upcoming bookings for this number. If they booked with another number, take a callback request.' }
    }
    case 'reschedule_appointment': {
      const b = ownBooking(str('booking_id'))
      if (!b || b.status !== 'confirmed') return { rescheduled: false, reason: 'That booking was not found for this caller, or it is cancelled. Use find_my_bookings.' }
      const date = str('date'), time = str('time')
      const problem = checkSlot(userId, date, time, b.id) ?? await calendarConflict(userId, date, normTime(time), b.google_event_id)
      if (problem) return { rescheduled: false, reason: problem }
      q.run("UPDATE bookings SET date = ?, time = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?", date, normTime(time), b.id, userId)
      confirm(b.phone, `${business}: your appointment has moved to ${date} at ${normTime(time)}. Reference ${b.id.slice(-6).toUpperCase()}.`)
      publish('appointment.rescheduled', { booking_id: b.id, name: b.name, phone: b.phone, service: b.programme, date, time: normTime(time), previous_date: b.date, previous_time: b.time })
      notifyOwner(userId, 'booking', 'Booking moved', `${b.name} moved ${b.programme ?? 'their appointment'} from ${b.date} ${b.time} to ${date} ${normTime(time)}.`, callId ? `/app/calls/${callId}` : '/app/inbound')
      return { rescheduled: true, date, time: normTime(time), message: 'Moved. Confirm the new date and time to the caller.' }
    }
    case 'cancel_appointment': {
      const b = ownBooking(str('booking_id'))
      if (!b || b.status !== 'confirmed') return { cancelled: false, reason: 'That booking was not found for this caller, or it is already cancelled.' }
      q.run("UPDATE bookings SET status = 'cancelled', notes = TRIM(COALESCE(notes, '') || ' Cancelled by caller: ' || ?), updated_at = datetime('now') WHERE id = ? AND user_id = ?", str('reason', 300), b.id, userId)
      void sendConfirmation(b.phone, `${business}: your appointment on ${b.date} at ${b.time} is cancelled.`)
      publish('appointment.cancelled', { booking_id: b.id, name: b.name, phone: b.phone, service: b.programme, date: b.date, time: b.time, reason: str('reason') || null })
      notifyOwner(userId, 'booking', 'Booking cancelled', `${b.name} cancelled ${b.programme ?? 'their appointment'} on ${b.date} at ${b.time}.${str('reason') ? ` Reason: ${str('reason')}` : ''}`, callId ? `/app/calls/${callId}` : '/app/inbound')
      return { cancelled: true, message: 'Cancelled. Confirm to the caller.' }
    }
    case 'create_request': {
      const details = str('details', 2000)
      if (!details) return { recorded: false, reason: 'Ask what happened and what they would like.' }
      const phone = normPhone(str('phone')) || callerNumber || ''
      if (!phone) return { recorded: false, reason: 'Ask for a call-back number with the country code.' }
      const id = addRequest(userId, callId, str('kind', 20), str('name', 100), phone, details)
      return { recorded: true, reference: id.slice(-6).toUpperCase(), message: 'Recorded. Tell the caller the team will follow up, and give the reference.' }
    }
    case 'transfer_to_human': {
      if (!canTransfer || !agent.transfer_number) {
        return { transfer: false, reason: 'No team member can take live calls right now. Offer a callback and record it with create_request (kind callback).' }
      }
      if (callId) q.run("UPDATE calls SET transferred = 1, human_needed = 1, requirement = COALESCE(requirement, ?) WHERE id = ?", str('reason', 300), callId)
      return { transfer: true, message: 'Connecting now. Do not say anything else.' }
    }
  }
  return { error: `Unknown tool ${name}` }
}

/** The kit the voice engines use for an inbound call. */
export function inboundKit(agent: AgentRow, callId: string | null, canTransfer: boolean) {
  const call = callId ? q.get<CallRow>('SELECT * FROM calls WHERE id = ?', callId) ?? null : null
  const callerNumber = call && call.direction === 'inbound' && validPhone(call.to_number) ? call.to_number : null
  return {
    prompt: inboundPrompt(agent, canTransfer),
    greeting: inboundGreeting(agent),
    tools: inboundTools,
    runTool: (name: string, args: Record<string, unknown>) => runInboundTool(agent, call, callerNumber, canTransfer, name, args),
  }
}
