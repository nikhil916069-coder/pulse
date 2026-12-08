// Summary of an incoming call: why the customer called, what they need, how it ended and whether a person is needed.
// Written by the agent's own engine (Sarvam agents by Sarvam, Gemini agents by Gemini), never mixed.
import { config } from '../config.ts'
import type { AgentProfile, Turn } from './claude.ts'
import { geminiJson } from './gemini.ts'
import { sarvamEnabled, sarvamJson } from './sarvam.ts'
import { transcriptText } from './prompts.ts'

export const INBOUND_OUTCOMES = ['Resolved', 'Booked', 'Transferred', 'Callback', 'Complaint', 'Unresolved', 'Missed'] as const
export const INTENTS = ['General enquiry', 'Service information', 'Availability', 'Pricing or quote', 'Booking', 'Reschedule', 'Cancellation', 'Booking status', 'Order status',
  'Complaint', 'Feedback', 'Technical support', 'Billing', 'Refund', 'Wants a person', 'Other'] as const
export type InboundSummary = { outcome: string; intent: string; summary: string; requirement: string; human_needed: boolean; caller_name?: string; usage?: { in: number; out: number; exact: boolean }; provider?: string }

const schema = {
  type: 'OBJECT',
  properties: {
    outcome: { type: 'STRING', enum: [...INBOUND_OUTCOMES] },
    intent: { type: 'STRING', enum: [...INTENTS] },
    summary: { type: 'STRING' },
    requirement: { type: 'STRING' },
    human_needed: { type: 'BOOLEAN' },
    caller_name: { type: 'STRING' },
  },
  required: ['outcome', 'intent', 'summary', 'requirement', 'human_needed'],
}

const system = (a: AgentProfile) => `You review incoming customer calls answered by ${a.name}, the AI phone assistant of ${a.business}.
Return JSON:
- outcome: Resolved (question answered or request handled), Booked (an appointment was booked or moved), Transferred (handed to a person), Callback (the team must call back), Complaint (a complaint was recorded), Unresolved (the caller's need was not met), Missed (the caller said nothing useful or hung up at once).
- intent: the main reason for the call.
- summary: two sentences in English the business owner can act on.
- requirement: what the customer wants, in one short line (service, date, problem, reference numbers).
- human_needed: true if a team member must act (refund, dispute, complaint, callback, anything unresolved).
- caller_name: the caller's name if they said it, else an empty string.
Use only what is in the transcript. Never invent details.`

export async function summarizeInbound(a: AgentProfile, transcript: Turn[], engine: string | null | undefined): Promise<InboundSummary> {
  if (!transcript.some((t) => t.role === 'caller')) return { outcome: 'Missed', intent: 'Other', summary: 'The caller did not speak, or hung up before saying anything.', requirement: '', human_needed: false }
  const user = `Transcript:\n${transcriptText(a, transcript)}`
  const clean = (o: Record<string, unknown>, extra: Partial<InboundSummary>): InboundSummary => ({
    outcome: (INBOUND_OUTCOMES as readonly string[]).includes(String(o.outcome)) ? String(o.outcome) : 'Unresolved',
    intent: (INTENTS as readonly string[]).includes(String(o.intent)) ? String(o.intent) : 'Other',
    summary: String(o.summary ?? '').slice(0, 800) || 'Call completed.',
    requirement: String(o.requirement ?? '').slice(0, 400),
    human_needed: o.human_needed === true || o.human_needed === 'true',
    caller_name: String(o.caller_name ?? '').replace(/[^\p{L}\p{M} .'-]/gu, '').trim().slice(0, 80),
    ...extra,
  })
  const fallback: InboundSummary = { outcome: 'Unresolved', intent: 'Other', summary: 'Call completed; the automatic summary failed. Read the transcript.', requirement: '', human_needed: true }
  if (engine === 'cartesia' || engine === 'deepgram') {
    const caller = transcript.filter((t) => t.role === 'caller').map((t) => t.text).join(' ')
    return { outcome: 'Unresolved', intent: 'Other', summary: `The caller said: ${caller.slice(0, 700)}`, requirement: '', human_needed: true, provider: engine }
  }
  try {
    if (engine === 'gemini') {
      if (!config.gemini.apiKey) return fallback
      let usage: InboundSummary['usage']
      const o = await geminiJson(system(a), user, schema, (u) => { usage = u })
      return clean(o, { usage, provider: 'gemini' })
    }
    if (!sarvamEnabled()) return fallback
    const intents = INTENTS.map((x) => `"${x}"`).join(' | '), outcomes = INBOUND_OUTCOMES.map((x) => `"${x}"`).join(' | ')
    const r = await sarvamJson(`${system(a)}\nReply with JSON only: {"outcome": ${outcomes}, "intent": ${intents}, "summary": "...", "requirement": "...", "human_needed": true or false, "caller_name": "name or empty"}`, user)
    return clean(r.json, { usage: r.usage, provider: 'sarvam' })
  } catch (e) {
    console.error('[inbound] summary failed:', (e as Error).message)
    return fallback
  }
}
