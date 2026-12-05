import { GETPROS_GREETING } from './getpros.ts'
// Call lifecycle: start (Twilio or simulation), record turns, finish (summary, notifications), campaign dialler.
import { config } from '../config.ts'
import { q, uid } from '../db.ts'
import { summarizeCall, type AgentProfile, type Turn } from './claude.ts'
import { defaultProvider, dialWith, pickProvider } from './telephony.ts'
import { sendWebhook, sendWhatsApp } from './notify.ts'
import { addUsage, tokens } from './usage.ts'

export type AgentRow = { id: string; user_id: string; name: string; voice: string; language: string; objective: string; instructions: string; greeting: string; transfer_number: string | null; active: number; knowledge?: string | null; demo?: number; client?: string | null; engine?: string | null }
export type CallRow = { id: string; user_id: string; agent_id: string; contact_id: string | null; campaign_id: string | null; to_number: string; provider: string; status: string; transcript: string; created_at: string; outcome: string | null }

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
const linesInUse = () => q.get<{ n: number }>("SELECT COUNT(*) n FROM calls WHERE provider IN ('twilio','exotel') AND status IN ('dialing','in-progress') AND outcome IS NULL")!.n
/** Refuses a manual call when all phone lines are busy or the account is calling too fast. Returns the reason, or null. */
export function cannotDial(userId: string) {
  if (linesInUse() >= MAX_TOTAL_CALLS) return 'All phone lines are busy. Try again in a minute.'
  const lastHour = q.get<{ n: number }>("SELECT COUNT(*) n FROM calls WHERE user_id = ? AND provider IN ('twilio','exotel') AND created_at >= datetime('now', '-1 hour')", userId)!.n
  if (lastHour >= MANUAL_CALLS_PER_HOUR) return `You can place up to ${MANUAL_CALLS_PER_HOUR} calls an hour. Use a campaign for bigger lists.`
  return null
}
const MANUAL_CALLS_PER_HOUR = Number(process.env.MANUAL_CALLS_PER_HOUR || 60)

/** Creates a call record and dials it via Exotel or Twilio when configured, otherwise a clearly-marked simulation. */
export async function createCall(opts: { userId: string; agentId: string; to: string; contactId?: string | null; campaignId?: string | null; provider?: string | null }) {
  const id = uid('call')
  const provider = pickProvider(opts.provider)
  q.run('INSERT INTO calls (id, user_id, agent_id, contact_id, campaign_id, to_number, provider, status) VALUES (?,?,?,?,?,?,?,?)',
    id, opts.userId, opts.agentId, opts.contactId ?? null, opts.campaignId ?? null, opts.to, provider, 'dialing')
  if (opts.contactId) q.run("UPDATE contacts SET status = 'calling', attempts = attempts + 1 WHERE id = ?", opts.contactId)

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
export async function finishCall(callId: string, durationSec: number, status = 'completed') {
  const call = q.get<CallRow>('SELECT * FROM calls WHERE id = ?', callId)
  if (!call || call.outcome) return
  const agent = q.get<AgentRow>('SELECT * FROM agents WHERE id = ?', call.agent_id)
  if (!agent) return
  const transcript = JSON.parse(call.transcript) as Turn[]
  // Summary by the agent's own engine: Sarvam agents by Sarvam, Gemini agents by Gemini. Exact token counts when reported.
  const s = await summarizeCall(agentProfile(agent), transcript, agent.engine ?? 'sarvam')
  if (s.provider) addUsage({ callId, userId: call.user_id, kind: 'summary', provider: s.provider, exact: !!s.usage?.exact,
    units: s.usage?.in ?? tokens(JSON.stringify(transcript).length + 1500), unitsOut: s.usage?.out ?? 150 })
  if (call.provider === 'twilio' || call.provider === 'exotel') addUsage({ callId, userId: call.user_id, kind: 'telephony', provider: call.provider, units: durationSec })
  q.run("UPDATE calls SET status = ?, outcome = ?, summary = ?, lead_score = ?, duration_sec = ?, ended_at = datetime('now') WHERE id = ?",
    status, s.outcome, s.summary, s.lead_score, durationSec, callId)
  syncLead(call, s.outcome)
  if (call.contact_id) q.run('UPDATE contacts SET status = ? WHERE id = ?', s.outcome === 'No answer' ? 'retry' : 'done', call.contact_id)
  const payload = { call_id: callId, campaign_id: call.campaign_id, to: call.to_number, outcome: s.outcome, summary: s.summary, lead_score: s.lead_score, duration_sec: durationSec, provider: call.provider }
  await sendWebhook('call.completed', payload)
  if (s.outcome === 'Booked' && call.provider !== 'simulation') await sendWhatsApp(call.to_number, `Thanks for speaking with ${agent.name}. ${s.summary}`)
}

/** Keeps the CRM in step: the lead with this number gets the call's outcome and moves stage. */
const STAGE_FOR: Record<string, string> = { Booked: 'Meeting booked', Qualified: 'Qualified', Callback: 'Contacted', 'Not interested': 'Lost' }
function syncLead(call: CallRow, outcome: string) {
  if (!call.to_number.startsWith('+')) return
  const lead = q.get<{ id: string; stage: string }>('SELECT id, stage FROM crm_leads WHERE user_id = ? AND phone = ? ORDER BY updated_at DESC LIMIT 1', call.user_id, call.to_number)
  if (!lead) return
  const keep = ['Won', 'Lost'].includes(lead.stage) // closed leads stay where the user put them
  const stage = keep ? lead.stage : STAGE_FOR[outcome] ?? (lead.stage === 'New' ? 'Contacted' : lead.stage)
  q.run("UPDATE crm_leads SET last_call_id = ?, last_outcome = ?, stage = ?, updated_at = datetime('now') WHERE id = ?", call.id, outcome, stage, lead.id)
}

/* ---------------- campaign dialler ---------------- */
function withinCallingHours() {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: config.calling.timezone }).format(new Date()))
  return h >= config.calling.startHour && h < config.calling.endHour
}

let ticking = false
const MAX_TOTAL_CALLS = Number(process.env.MAX_TOTAL_CALLS || 10)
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
      const stale = q.all<{ id: string }>("SELECT id FROM calls WHERE outcome IS NULL AND status IN ('dialing','in-progress') AND provider != 'web' AND created_at < datetime('now', ?)", `-${config.geminiLive.maxCallSeconds + 180} seconds`)
      for (const s of stale) q.run("UPDATE calls SET status = 'failed', outcome = 'No answer', summary = 'The call ended without a final report from the phone line.', ended_at = datetime('now') WHERE id = ? AND outcome IS NULL", s.id)
      // All calls together never use more than MAX_TOTAL_CALLS phone lines at once.
      let busy = linesInUse()
      for (const c of running) {
        // A campaign stops calling when its account is no longer on a paid plan.
        if (!accountPaid(c.user_id)) { q.run("UPDATE campaigns SET status = 'Paused' WHERE id = ?", c.id); continue }
        if (busy >= MAX_TOTAL_CALLS) break
        const active = q.get<{ n: number }>("SELECT COUNT(*) n FROM calls WHERE campaign_id = ? AND status IN ('dialing','in-progress')", c.id)!.n
        const next = q.get<{ id: string; phone: string }>("SELECT id, phone FROM contacts WHERE campaign_id = ? AND (status = 'pending' OR (status = 'retry' AND attempts < 3)) ORDER BY attempts, created_at LIMIT 1", c.id)
        if (!next && active === 0) { q.run("UPDATE campaigns SET status = 'Completed' WHERE id = ?", c.id); continue }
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
