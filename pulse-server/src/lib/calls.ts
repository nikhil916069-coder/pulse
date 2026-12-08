import { GETPROS_GREETING } from './getpros.ts'
// Call lifecycle: start (Twilio or simulation), record turns, finish (summary, notifications), campaign dialler.
import { config } from '../config.ts'
import { q, uid } from '../db.ts'
import { summarizeCall, type AgentProfile, type Turn } from './claude.ts'
import { defaultProvider, dialWith, pickProvider } from './telephony.ts'
import { notifyOwner, sendWebhook } from './notify.ts'
import { emit } from '../integrations/events.ts'
import { summarizeInbound } from './inboundsummary.ts'
import { addUsage, tokens } from './usage.ts'

export type AgentRow = { id: string; user_id: string; name: string; voice: string; language: string; objective: string; instructions: string; greeting: string; transfer_number: string | null; active: number; knowledge?: string | null; demo?: number; client?: string | null; engine?: string | null; cartesia_agent_id?: string | null }
export type CallRow = { id: string; user_id: string; agent_id: string; contact_id: string | null; campaign_id: string | null; to_number: string; provider: string; status: string; transcript: string; created_at: string; outcome: string | null; direction?: string; business_number?: string | null; transferred?: number; provider_sid?: string | null }

export function agentProfile(agent: AgentRow): AgentProfile {
  const user = q.get<{ business: string }>('SELECT business FROM users WHERE id = ?', agent.user_id)
  return { name: agent.name, objective: agent.objective, instructions: agent.instructions, business: agent.client || user?.business || 'our company', knowledge: agent.knowledge ?? null, language: agent.language.startsWith('hi') ? 'Hindi (Hinglish is fine)' : 'English' }
}
/** Opening line: a knowledge pack's own greeting (GetPros), else the agent's greeting, else a default. */
export const greetingFor = (agent: AgentRow, business: string) =>
  agent.knowledge === 'getpros' ? GETPROS_GREETING
    : agent.greeting || `Hello, this is ${agent.name} calling from ${business}. Is now a good time to talk for a minute?`

export function appendTurn(callId: string, turn: Turn) {
  const row = q.get<{ transcript: string }>('SELECT transcript FROM calls WHERE id = ?', callId)
  if (!row) return []
  const t = JSON.parse(row.transcript) as Turn[]
  t.push(turn)
  q.run('UPDATE calls SET transcript = ? WHERE id = ?', JSON.stringify(t), callId)
  return t
}

/** Seconds from a webhook: a finite whole number between 0 and 2 hours, else 0. */
export const safeSeconds = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(Math.max(n, 0), 7200) : 0 }

/** Real phone lines in use right now (not browser tests or simulations). */
export const linesInUse = () => q.get<{ n: number }>("SELECT COUNT(*) n FROM calls WHERE provider IN ('twilio','exotel','plivo') AND status IN ('dialing','in-progress') AND outcome IS NULL")!.n
/** Refuses a manual call when all phone lines are busy or the account is calling too fast. Returns the reason, or null. */
export function cannotDial(userId: string) {
  if (linesInUse() >= MAX_TOTAL_CALLS) return 'All phone lines are busy. Try again in a minute.'
  const lastHour = q.get<{ n: number }>("SELECT COUNT(*) n FROM calls WHERE user_id = ? AND provider IN ('twilio','exotel','plivo') AND created_at >= datetime('now', '-1 hour')", userId)!.n
  if (lastHour >= MANUAL_CALLS_PER_HOUR) return `You can place up to ${MANUAL_CALLS_PER_HOUR} calls an hour. Use a campaign for bigger lists.`
  return null
}
const MANUAL_CALLS_PER_HOUR = Number(process.env.MANUAL_CALLS_PER_HOUR || 60)
/** All calls together (outgoing and incoming) never use more than this many phone lines at once. */
export const MAX_TOTAL_CALLS = Number(process.env.MAX_TOTAL_CALLS || 10)

/** Creates a call record and dials it via Exotel or Twilio when configured, otherwise a clearly-marked simulation. */
export async function createCall(opts: { userId: string; agentId: string; to: string; contactId?: string | null; campaignId?: string | null; provider?: string | null }) {
  const id = uid('call')
  const provider = pickProvider(opts.provider)
  q.run('INSERT INTO calls (id, user_id, agent_id, contact_id, campaign_id, to_number, provider, status) VALUES (?,?,?,?,?,?,?,?)',
    id, opts.userId, opts.agentId, opts.contactId ?? null, opts.campaignId ?? null, opts.to, provider, 'dialing')
  if (opts.contactId) q.run("UPDATE contacts SET status = 'calling', attempts = attempts + 1 WHERE id = ?", opts.contactId)
  emit(opts.userId, 'call.started', { call_id: id, direction: 'outbound', phone: opts.to, agent_id: opts.agentId, campaign_id: opts.campaignId ?? null })

  if (provider !== 'simulation') {
    try {
      const sid = await dialWith(provider, opts.to, id)
      q.run('UPDATE calls SET provider_sid = ? WHERE id = ?', sid, id)
    } catch (err) {
      console.error('[calls] dial failed:', err)
      // The customer sees a plain message; the provider's own words go to the admin panel only (calls.error).
      const why = String((err as Error).message ?? err).replace(/https?:\/\/\S+/g, '').slice(0, 300)
      q.run("UPDATE calls SET status = 'failed', outcome = 'No answer', summary = ?, error = ?, ended_at = datetime('now') WHERE id = ?",
        'The call could not be placed. Check the number and try again; if it keeps failing, contact support.', why, id)
      if (opts.contactId) q.run("UPDATE contacts SET status = 'failed' WHERE id = ?", opts.contactId)
      emit(opts.userId, 'call.failed', { call_id: id, direction: 'outbound', phone: opts.to, reason: 'The call could not be placed.' })
    }
  } else {
    simulateCall(id)
  }
  return id
}

/** Simulation mode: a scripted conversation so the product works end to end before Twilio keys are added. */
function simulateCall(callId: string) {
  const call = q.get<CallRow>('SELECT * FROM calls WHERE id = ?', callId)!
  const agent = q.get<AgentRow>('SELECT * FROM agents WHERE id = ?', call.agent_id)!
  const business = agentProfile(agent).business
  const scripts: Turn[][] = [
    [{ role: 'agent', text: greetingFor(agent, business) }, { role: 'caller', text: 'Yes, go ahead.' }, { role: 'agent', text: `Great. ${agent.objective}. Would Saturday at 11 work for you?` }, { role: 'caller', text: 'Saturday works, book it.' }, { role: 'agent', text: 'Done, you are booked for Saturday at 11. Goodbye!' }],
    [{ role: 'agent', text: greetingFor(agent, business) }, { role: 'caller', text: 'I am busy now, call me tomorrow evening.' }, { role: 'agent', text: 'No problem, I will call tomorrow evening. Goodbye.' }],
    [{ role: 'agent', text: greetingFor(agent, business) }, { role: 'caller', text: 'Not interested, thanks.' }, { role: 'agent', text: 'Understood, thank you for your time. Goodbye.' }],
    [],
  ]
  const script = scripts[Math.floor(Math.random() * scripts.length)]
  q.run("UPDATE calls SET status = 'in-progress', transcript = ? WHERE id = ?", JSON.stringify(script), callId)
  setTimeout(() => { void finishCall(callId, script.length ? 40 + Math.floor(Math.random() * 120) : 0) }, 3000 + Math.random() * 3000)
}

/** Finalises a call: AI summary, contact status, webhook and optional WhatsApp confirmation. Idempotent. */
const finishing = new Set<string>()
export async function finishCall(callId: string, durationSec: number, status = 'completed') {
  // Several reports can arrive for one call (status webhook, stream end): only the first one finishes it.
  if (finishing.has(callId)) return
  finishing.add(callId)
  try { await finishOnce(callId, durationSec, status) } finally { finishing.delete(callId) }
}
async function finishOnce(callId: string, durationSec: number, status: string) {
  const call = q.get<CallRow>('SELECT * FROM calls WHERE id = ?', callId)
  if (!call || call.outcome) return
  const agent = q.get<AgentRow>('SELECT * FROM agents WHERE id = ?', call.agent_id)
  if (!agent) return
  if (call.direction === 'inbound' || call.direction === 'web-inbound') return finishInbound(call, agent, durationSec, status)
  const transcript = JSON.parse(call.transcript) as Turn[]
  // Summary by the agent's own engine: Sarvam agents by Sarvam, Gemini agents by Gemini. Exact token counts when reported.
  const s = await summarizeCall(agentProfile(agent), transcript, agent.engine ?? 'sarvam')
  if (s.provider) addUsage({ callId, userId: call.user_id, kind: 'summary', provider: s.provider, exact: !!s.usage?.exact,
    units: s.usage?.in ?? tokens(JSON.stringify(transcript).length + 1500), unitsOut: s.usage?.out ?? 150 })
  if (call.provider === 'twilio' || call.provider === 'exotel' || call.provider === 'plivo') addUsage({ callId, userId: call.user_id, kind: 'telephony', provider: call.provider, units: durationSec })
  q.run("UPDATE calls SET status = ?, outcome = ?, summary = ?, lead_score = ?, duration_sec = ?, ended_at = datetime('now') WHERE id = ?",
    status, s.outcome, s.summary, s.lead_score, durationSec, callId)
  syncLead(call, s.outcome, s.summary, s.lead_score)
  if (call.contact_id) q.run('UPDATE contacts SET status = ? WHERE id = ?', s.outcome === 'No answer' ? 'retry' : 'done', call.contact_id)
  const payload = { call_id: callId, campaign_id: call.campaign_id, to: call.to_number, outcome: s.outcome, summary: s.summary, lead_score: s.lead_score, duration_sec: durationSec, provider: call.provider }
  await sendWebhook('call.completed', payload)
  // The user's own integrations (webhooks, CRM, Sheets, WhatsApp follow-ups) take it from here. Browser tests are not published.
  if (call.direction === 'outbound') publishCall(call, agent, { outcome: s.outcome, summary: s.summary, lead_score: s.lead_score, duration_sec: durationSec, status, transcript })
}

/** Publishes a finished phone call to the user's integrations: completed (or failed/missed/transferred) and transcript ready. */
function publishCall(call: CallRow, agent: AgentRow, r: { outcome: string; summary: string; duration_sec: number; status: string; transcript: Turn[]; lead_score?: number | null; intent?: string | null; requirement?: string | null; human_needed?: boolean; transferred?: boolean }) {
  const name = q.get<{ name: string }>('SELECT name FROM crm_leads WHERE user_id = ? AND phone = ? LIMIT 1', call.user_id, call.to_number)?.name ?? ''
  const data = {
    call_id: call.id, direction: call.direction === 'inbound' ? 'inbound' : 'outbound', phone: call.to_number, customer_name: name.startsWith('Caller ') ? '' : name,
    agent_id: agent.id, agent_name: agent.name, campaign_id: call.campaign_id, business_number: call.business_number ?? null,
    outcome: r.outcome, summary: r.summary, intent: r.intent ?? null, requirement: r.requirement ?? null, lead_score: r.lead_score ?? null,
    human_needed: r.human_needed ?? false, duration_sec: r.duration_sec,
  }
  const event = r.outcome === 'Missed' ? 'call.missed' : r.status === 'failed' && !r.transcript.length ? 'call.failed' : 'call.completed'
  emit(call.user_id, event, data)
  if (r.transferred) emit(call.user_id, 'call.transferred', data)
  if (r.transcript.length) emit(call.user_id, 'call.transcript.ready', { call_id: call.id, turns: r.transcript.length, summary: r.summary })
}

/** Incoming call: summary by the agent's own engine, checked against what really happened (bookings, requests,
 *  transfers), the caller saved as a customer, and the owner told when a person must act. */
async function finishInbound(call: CallRow, agent: AgentRow, durationSec: number, status: string) {
  const transcript = JSON.parse(call.transcript) as Turn[]
  const profile = agentProfile(agent)
  const s = await summarizeInbound(profile, transcript, agent.engine ?? 'sarvam')
  if (s.provider) addUsage({ callId: call.id, userId: call.user_id, kind: 'summary', provider: s.provider, exact: !!s.usage?.exact,
    units: s.usage?.in ?? tokens(JSON.stringify(transcript).length + 1500), unitsOut: s.usage?.out ?? 150 })
  if (call.provider === 'twilio' || call.provider === 'exotel' || call.provider === 'plivo') addUsage({ callId: call.id, userId: call.user_id, kind: 'telephony', provider: call.provider, units: durationSec })
  // Facts win over the AI's reading: a booking only counts if one was saved, a transfer only if one was made.
  const fresh = q.get<{ transferred: number }>('SELECT transferred FROM calls WHERE id = ?', call.id)
  const booked = q.get<{ n: number }>("SELECT COUNT(*) n FROM bookings WHERE call_id = ? AND status = 'confirmed'", call.id)!.n
  const moved = call.to_number.startsWith('+') ? q.get<{ n: number }>('SELECT COUNT(*) n FROM bookings WHERE user_id = ? AND phone = ? AND updated_at >= ?', call.user_id, call.to_number, call.created_at)!.n : 0
  const reqs = q.all<{ kind: string; name: string }>('SELECT kind, name FROM support_requests WHERE call_id = ?', call.id)
  let outcome = s.outcome
  if (outcome === 'Booked' && !booked && !moved) outcome = 'Resolved'
  if (booked) outcome = 'Booked'
  if (reqs.some((r) => r.kind === 'complaint')) outcome = booked ? outcome : 'Complaint'
  else if (reqs.length && !booked) outcome = 'Callback'
  if (fresh?.transferred === 1 || fresh?.transferred === 2) outcome = 'Transferred'
  if (fresh?.transferred === 3) outcome = 'Callback'
  if (outcome === 'Transferred' && !fresh?.transferred) outcome = 'Unresolved'
  const humanNeeded = s.human_needed || reqs.length > 0 || Boolean(fresh?.transferred) || outcome === 'Unresolved'
  q.run("UPDATE calls SET status = ?, outcome = ?, intent = ?, summary = ?, requirement = ?, human_needed = ?, duration_sec = ?, ended_at = datetime('now') WHERE id = ?",
    status, outcome, s.intent, s.summary, s.requirement || null, humanNeeded ? 1 : 0, durationSec, call.id)
  if (call.direction !== 'inbound') return // browser tests stop here: no customer record, no alerts, no integrations
  // Requests opened by the phone line itself (busy lines, a transfer nobody answered) get the caller's name and what they wanted.
  q.run("UPDATE support_requests SET name = CASE WHEN name = '' THEN ? ELSE name END, details = details || ? WHERE call_id = ? AND details LIKE 'Asked to speak with a person%'",
    s.caller_name || '', ` What they called about: ${s.summary}`, call.id)
  // The caller becomes (or stays) a customer record in the CRM.
  if (call.to_number.startsWith('+') && outcome !== 'Missed') {
    const name = q.get<{ name: string }>('SELECT name FROM bookings WHERE call_id = ? LIMIT 1', call.id)?.name || reqs.find((r) => r.name)?.name || s.caller_name || ''
    const lead = q.get<{ id: string; name: string }>('SELECT id, name FROM crm_leads WHERE user_id = ? AND phone = ? LIMIT 1', call.user_id, call.to_number)
    if (!lead) {
      const leadId = uid('lead')
      q.run("INSERT INTO crm_leads (id, user_id, name, phone, source, stage, notes) VALUES (?,?,?,?,?,?,?)", leadId, call.user_id, name || `Caller ${call.to_number}`, call.to_number, 'Incoming call', 'New', s.requirement || '')
      emit(call.user_id, 'lead.created', { lead_id: leadId, name: name || null, phone: call.to_number, source: 'Incoming call' })
    }
    else if (name && lead.name.startsWith('Caller ')) q.run('UPDATE crm_leads SET name = ? WHERE id = ?', name, lead.id)
    syncLead(call, outcome, s.summary, null)
  }
  // Requests and bookings already told the owner; a call that needs a person but left nothing else gets its own alert.
  if (humanNeeded && !reqs.length && !booked && fresh?.transferred !== 2 && outcome !== 'Missed')
    notifyOwner(call.user_id, 'follow-up', `Call needs follow-up: ${s.intent}`, `${call.to_number}: ${s.summary}`, `/app/calls/${call.id}`)
  await sendWebhook('call.completed', { call_id: call.id, direction: 'inbound', from: call.to_number, business_number: call.business_number, outcome, intent: s.intent, summary: s.summary, requirement: s.requirement, human_needed: humanNeeded, duration_sec: durationSec, provider: call.provider })
  publishCall(call, agent, { outcome, summary: s.summary, intent: s.intent, requirement: s.requirement || null, human_needed: humanNeeded, duration_sec: durationSec, status, transcript, transferred: fresh?.transferred === 1 || fresh?.transferred === 2 })
}

/** Keeps the CRM in step: the lead with this number gets the call's outcome and moves stage. */
const STAGE_FOR: Record<string, string> = { Booked: 'Meeting booked', Qualified: 'Qualified', Callback: 'Contacted', 'Not interested': 'Lost', Resolved: 'Contacted', Complaint: 'Contacted', Transferred: 'Contacted' }
/** How interested the person sounded, from the call's outcome (and score for a qualified call). */
export function interestFor(outcome: string, score?: number | null): string | null {
  if (outcome === 'Booked') return 'Hot'
  if (outcome === 'Qualified') return (score ?? 0) >= 70 ? 'Hot' : 'Warm'
  if (['Callback', 'Resolved', 'Transferred', 'Complaint', 'Unresolved'].includes(outcome)) return 'Warm'
  if (outcome === 'Not interested') return 'Cold'
  return null
}
/** Every number we call is a lead: makes one if this account has none for the number yet. Returns its id. */
export function ensureLead(userId: string, phone: string, o: { name?: string; city?: string; source: string; campaignId?: string | null }) {
  const found = q.get<{ id: string }>('SELECT id FROM crm_leads WHERE user_id = ? AND phone = ? ORDER BY updated_at DESC LIMIT 1', userId, phone)
  if (found) return found.id
  const id = uid('lead')
  q.run("INSERT INTO crm_leads (id, user_id, name, phone, source, stage, city, campaign_id, interest) VALUES (?,?,?,?,?,'New',?,?,'Not called')",
    id, userId, (o.name || '').slice(0, 100) || `Caller ${phone}`, phone, o.source.slice(0, 80), (o.city || '').slice(0, 60), o.campaignId ?? null)
  emit(userId, 'lead.created', { lead_id: id, name: o.name || null, phone, source: o.source })
  return id
}
function syncLead(call: CallRow, outcome: string, summary?: string | null, score?: number | null) {
  if (!call.to_number.startsWith('+')) return
  // Outgoing calls: the number becomes a lead even when it came from a typed number or the admin's own call.
  if (call.direction === 'outbound') {
    const ct = call.contact_id ? q.get<{ name: string; city: string }>('SELECT name, city FROM contacts WHERE id = ?', call.contact_id) : undefined
    const list = call.campaign_id ? q.get<{ name: string }>('SELECT name FROM campaigns WHERE id = ?', call.campaign_id)?.name : undefined
    ensureLead(call.user_id, call.to_number, { name: ct?.name === 'Unknown' ? '' : ct?.name, city: ct?.city, source: list ? `List: ${list}` : 'Outbound call', campaignId: call.campaign_id })
  }
  const lead = q.get<{ id: string; stage: string; interest: string | null }>('SELECT id, stage, interest FROM crm_leads WHERE user_id = ? AND phone = ? ORDER BY updated_at DESC LIMIT 1', call.user_id, call.to_number)
  if (!lead) return
  const keep = ['Won', 'Lost'].includes(lead.stage) // closed leads stay where the user put them
  const stage = keep ? lead.stage : STAGE_FOR[outcome] ?? (lead.stage === 'New' ? 'Contacted' : lead.stage)
  // No answer keeps what we already knew; a first unanswered call shows "Not reached".
  const interest = interestFor(outcome, score) ?? (!lead.interest || lead.interest === 'Not called' ? 'Not reached' : lead.interest)
  q.run("UPDATE crm_leads SET last_call_id = ?, last_outcome = ?, stage = ?, interest = ?, last_summary = COALESCE(?, last_summary), lead_score = COALESCE(?, lead_score), updated_at = datetime('now') WHERE id = ?",
    call.id, outcome, stage, interest, summary ?? null, score ?? null, lead.id)
  emit(call.user_id, 'lead.updated', { lead_id: lead.id, stage, previous_stage: lead.stage, last_outcome: outcome, call_id: call.id })
}

/* ---------------- campaign dialler ---------------- */
function withinCallingHours() {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: config.calling.timezone }).format(new Date()))
  return h >= config.calling.startHour && h < config.calling.endHour
}

let ticking = false
const accountPaid = (userId: string) => {
  const u = q.get<{ role: string; subscription: string; paid_until: string | null }>('SELECT role, subscription, paid_until FROM users WHERE id = ?', userId)
  return !!u && (u.role === 'admin' || (u.subscription !== 'free' && (!u.paid_until || new Date(u.paid_until.replace(' ', 'T') + 'Z') > new Date())))
}
export function startDialler() {
  setInterval(async () => {
    if (ticking) return
    ticking = true
    try {
      const running = q.all<{ id: string; user_id: string; agent_id: string; provider: string | null }>("SELECT id, user_id, agent_id, provider FROM campaigns WHERE status = 'Running'")
      // Calls whose end was never reported (lost webhook, server restart) are closed so they stop holding a line.
      const stale = q.all<{ id: string; user_id: string; direction: string; to_number: string }>("SELECT id, user_id, direction, to_number FROM calls WHERE outcome IS NULL AND status IN ('dialing','in-progress') AND provider != 'web' AND created_at < datetime('now', ?)", `-${config.geminiLive.maxCallSeconds + 180} seconds`)
      for (const s of stale) q.run("UPDATE calls SET status = 'failed', outcome = CASE WHEN direction = 'inbound' THEN 'Missed' ELSE 'No answer' END, summary = 'The call ended without a final report from the phone line.', ended_at = datetime('now') WHERE id = ? AND outcome IS NULL", s.id)
      for (const s of stale) emit(s.user_id, s.direction === 'inbound' ? 'call.missed' : 'call.failed', { call_id: s.id, direction: s.direction, phone: s.to_number, outcome: s.direction === 'inbound' ? 'Missed' : 'No answer', summary: 'The call ended without a final report from the phone line.' })
      // All calls together never use more than MAX_TOTAL_CALLS phone lines at once.
      let busy = linesInUse()
      for (const c of running) {
        // A campaign stops calling when its account is no longer on a paid plan.
        if (!accountPaid(c.user_id)) { q.run("UPDATE campaigns SET status = 'Paused' WHERE id = ?", c.id); continue }
        if (busy >= MAX_TOTAL_CALLS) break
        const active = q.get<{ n: number }>("SELECT COUNT(*) n FROM calls WHERE campaign_id = ? AND status IN ('dialing','in-progress')", c.id)!.n
        const next = q.get<{ id: string; phone: string }>("SELECT id, phone FROM contacts WHERE campaign_id = ? AND (status = 'pending' OR (status = 'retry' AND attempts < 3)) ORDER BY attempts, created_at LIMIT 1", c.id)
        if (!next && active === 0) { q.run("UPDATE campaigns SET status = 'Completed' WHERE id = ?", c.id); emit(c.user_id, 'campaign.completed', { campaign_id: c.id }); continue }
        // Real calls respect calling hours; simulation runs any time so you can test.
        if (!next || active >= config.calling.maxConcurrent || (defaultProvider() && !withinCallingHours())) continue
        // A campaign whose provider was switched off pauses instead of stopping the other campaigns.
        busy++
        try { await createCall({ userId: c.user_id, agentId: c.agent_id, to: next.phone, contactId: next.id, campaignId: c.id, provider: c.provider }) }
        catch (err) { console.warn('[dialler] campaign paused:', (err as Error).message); q.run("UPDATE campaigns SET status = 'Paused' WHERE id = ?", c.id) }
      }
    } catch (err) { console.error('[dialler]', err) } finally { ticking = false }
  }, 4000)
}
