// AI layer: picks the provider (Claude or Gemini) and handles failures with safe fallbacks.
// Callers use agentReply() and summarizeCall() only.
import Anthropic from '@anthropic-ai/sdk'
import { aiProvider, config } from '../config.ts'
import { geminiReply, geminiSummary } from './gemini.ts'
import { sarvamEnabled, sarvamSummary } from './sarvam.ts'
import { phoneSystemPrompt, summarySchema, summarySystem, transcriptText } from './prompts.ts'

export type Turn = { role: 'agent' | 'caller'; text: string }
export type AgentProfile = { name: string; objective: string; instructions: string; business: string; language: string; knowledge?: string | null }
export type CallSummary = { outcome: 'Booked' | 'Qualified' | 'Callback' | 'Not interested' | 'No answer'; summary: string; lead_score: number; usage?: { in: number; out: number; exact: boolean }; provider?: string }

/* ---------- Claude ---------- */
let client: Anthropic | null = null
const getClient = () => (client ??= new Anthropic({ apiKey: config.anthropic.apiKey }))

async function claudeReply(agent: AgentProfile, history: Turn[]) {
  const messages: Anthropic.MessageParam[] = history.map((t) => ({ role: t.role === 'caller' ? 'user' : 'assistant', content: t.text }))
  if (messages[0]?.role !== 'user') messages.unshift({ role: 'user', content: '(The call has connected.)' })
  if (messages.at(-1)?.role === 'assistant') messages.push({ role: 'user', content: '(silence)' }) // no assistant prefill
  const res = await getClient().beta.messages.create({
    model: config.anthropic.model,
    max_tokens: 1024,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low' }, // phone latency matters more than depth
    system: phoneSystemPrompt(agent),
    messages,
  } as Anthropic.Beta.MessageCreateParamsNonStreaming)
  if (res.stop_reason === 'refusal') return { text: 'I am sorry, I can not help with that on this call. Someone from our team will follow up. Goodbye.', end: true }
  const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join(' ').trim()
  return { text: text.replace('[END]', '').trim() || 'Sorry, could you say that again?', end: text.includes('[END]') }
}

async function claudeSummary(agent: AgentProfile, transcript: Turn[]): Promise<CallSummary> {
  const res = await getClient().beta.messages.create({
    model: config.anthropic.model,
    max_tokens: 2048,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: summarySchema } },
    system: summarySystem(agent),
    messages: [{ role: 'user', content: `Transcript:\n${transcriptText(agent, transcript)}` }],
  } as Anthropic.Beta.MessageCreateParamsNonStreaming)
  const out = res.content.find((b) => b.type === 'text')
  if (res.stop_reason === 'refusal' || !out || out.type !== 'text') throw new Error(`no summary (stop_reason=${res.stop_reason})`)
  return JSON.parse(out.text) as CallSummary
}

const describe = (err: unknown) => (err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err instanceof Error ? err.message : String(err))

/* ---------- public API ---------- */
/** Next thing the agent says on the call. */
export async function agentReply(agent: AgentProfile, history: Turn[]): Promise<{ text: string; end: boolean }> {
  const provider = aiProvider()
  if (provider === 'none') return { text: 'Thank you for your time. A member of our team will call you back shortly. Goodbye.', end: true }
  try {
    return provider === 'gemini' ? await geminiReply(agent, history) : await claudeReply(agent, history)
  } catch (err) {
    console.error(`[ai:${provider}] reply failed:`, describe(err))
    return { text: 'Sorry, I am having trouble right now. Someone from our team will call you back. Goodbye.', end: true }
  }
}

/** Structured outcome + summary of a finished call. */
/** engine: the agent's engine. Sarvam agents are summarised by Sarvam, Gemini agents by Gemini: engines are never mixed. */
export async function summarizeCall(agent: AgentProfile, transcript: Turn[], engine?: string | null): Promise<CallSummary> {
  if (!transcript.some((t) => t.role === 'caller')) return { outcome: 'No answer', summary: 'The contact did not speak on the call.', lead_score: 0 }
  if (engine === 'cartesia') return cartesiaSummary(transcript)
  if (engine === 'deepgram') return cartesiaSummary(transcript, 'deepgram')
  if (engine === 'sarvam' && sarvamEnabled()) {
    try {
      const s = await sarvamSummary(agent, transcript)
      s.lead_score = Math.max(0, Math.min(100, Math.round(Number(s.lead_score) || 0)))
      return { ...s, provider: 'sarvam' }
    } catch (err) {
      console.error('[ai:sarvam] summary failed:', describe(err))
      return { outcome: 'Callback', summary: 'Call completed; automatic summary failed.', lead_score: 50 }
    }
  }
  const provider = aiProvider()
  if (provider === 'none') return { outcome: 'Callback', summary: 'Call completed. AI summary unavailable because no AI key (GEMINI_API_KEY or ANTHROPIC_API_KEY) is set.', lead_score: 50 }
  try {
    const s = provider === 'gemini' ? await geminiSummary(agent, transcript) : await claudeSummary(agent, transcript)
    s.provider = provider
    s.lead_score = Math.max(0, Math.min(100, Math.round(Number(s.lead_score) || 0)))
    return s
  } catch (err) {
    console.error(`[ai:${provider}] summary failed:`, describe(err))
    return { outcome: 'Callback', summary: 'Call completed; automatic summary failed.', lead_score: 50 }
  }
}

/** Cartesia agents: Cartesia has no text model of its own, and engines are never mixed, so the summary is built
 *  from the transcript itself: what the caller said, and the outcome from the agent's closing words. */
export function cartesiaSummary(transcript: Turn[], provider = 'cartesia'): CallSummary {
  const caller = transcript.filter((t) => t.role === 'caller').map((t) => t.text).join(' ')
  const agent = transcript.filter((t) => t.role === 'agent').slice(-3).map((t) => t.text).join(' ').toLowerCase()
  const all = `${agent} ${caller.toLowerCase()}`
  const outcome: CallSummary['outcome'] = /(booked|confirmed|scheduled|see you on)/.test(agent) ? 'Booked'
    : /(not interested|no thanks|don't call|do not call)/.test(all) ? 'Not interested'
    : /(call (me )?back|later|busy)/.test(all) ? 'Callback' : 'Qualified'
  const score = { Booked: 85, Qualified: 60, Callback: 45, 'Not interested': 10, 'No answer': 0 }[outcome]
  return { outcome, summary: `The caller said: ${caller.slice(0, 600)}`, lead_score: score, provider }
}
