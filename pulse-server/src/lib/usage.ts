// Cost ledger: every paid API use (speech-to-text, voice, AI model, phone minutes) is written to usage_events with its
// cost in rupees. Sarvam bills in credits (1 credit = ₹1), so a Sarvam cost in rupees is also the credits used.
// Default rates are Sarvam's Pay-as-you-go list prices (sarvam.ai/api-pricing) and Gemini's paid-tier prices (Gemini Live: estimate).
// Override any of them in .env when you move to a Sarvam plan with lower rates.
import { q, uid } from '../db.ts'

const num = (k: string, d: number) => { const v = Number(process.env[k]); return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) ? v : d }

export const USD_INR = num('USD_INR', 88)
export const RATES = {
  sarvam_stt_per_min: num('RATE_SARVAM_STT_PER_MIN', 0.49),           // real-time speech-to-text, ₹ per minute of caller audio
  sarvam_tts_per_1k_chars: num('RATE_SARVAM_TTS_PER_1K_CHARS', 3),     // Bulbul v3 voice, ₹ per 1,000 characters
  sarvam_llm_in_per_1m: num('RATE_SARVAM_LLM_IN_PER_1M', 10),          // Sarvam 105B, ₹ per 1M input tokens
  sarvam_llm_out_per_1m: num('RATE_SARVAM_LLM_OUT_PER_1M', 25),        // Sarvam 105B, ₹ per 1M output tokens
  gemini_in_usd_per_1m: num('RATE_GEMINI_IN_USD_PER_1M', 0.75),        // Gemini 3.6 Flash (live replies), US$ per 1M input tokens
  gemini_out_usd_per_1m: num('RATE_GEMINI_OUT_USD_PER_1M', 3.75),      // Gemini 3.6 Flash, US$ per 1M output tokens
  gemini_live_in_usd_per_1m: num('RATE_GEMINI_LIVE_IN_USD_PER_1M', 3),    // Gemini Live native audio, US$ per 1M input tokens (audio)
  gemini_live_out_usd_per_1m: num('RATE_GEMINI_LIVE_OUT_USD_PER_1M', 12),  // Gemini Live native audio, US$ per 1M output tokens (audio)
  twilio_per_min: num('RATE_TWILIO_PER_MIN', 3.5),                     // phone line, ₹ per started minute
  exotel_per_min: num('RATE_EXOTEL_PER_MIN', 1.2),
  plivo_per_min: num('RATE_PLIVO_PER_MIN', 0.75),
  deepgram_agent_usd_per_min: num('RATE_DEEPGRAM_AGENT_USD_PER_MIN', 0.08), // Deepgram Voice Agent, US$ per minute
  cartesia_agent_usd_per_min: num('RATE_CARTESIA_AGENT_USD_PER_MIN', 0.08), // Cartesia Managed Agent (voice + model), US$ per minute
}
export const RATE_LABELS: Record<keyof typeof RATES, string> = {
  sarvam_stt_per_min: 'Sarvam speech-to-text (₹ per minute)',
  sarvam_tts_per_1k_chars: 'Sarvam Bulbul v3 voice (₹ per 1,000 characters)',
  sarvam_llm_in_per_1m: 'Sarvam 105B input (₹ per 1M tokens)',
  sarvam_llm_out_per_1m: 'Sarvam 105B output (₹ per 1M tokens)',
  gemini_in_usd_per_1m: 'Gemini text model input (US$ per 1M tokens)',
  gemini_out_usd_per_1m: 'Gemini text model output (US$ per 1M tokens)',
  gemini_live_in_usd_per_1m: 'Gemini Live voice input (US$ per 1M tokens)',
  gemini_live_out_usd_per_1m: 'Gemini Live voice output (US$ per 1M tokens)',
  twilio_per_min: 'Twilio phone line (₹ per minute)',
  exotel_per_min: 'Exotel phone line (₹ per minute)',
  plivo_per_min: 'Plivo phone line (₹ per minute)',
  deepgram_agent_usd_per_min: 'Deepgram voice agent (US$ per minute)',
  cartesia_agent_usd_per_min: 'Cartesia voice agent (US$ per minute)',
}
/** Credits bought from Sarvam so far (set SARVAM_CREDITS_BOUGHT in .env to see the balance left). */
export const SARVAM_CREDITS_BOUGHT = num('SARVAM_CREDITS_BOUGHT', 0)

export type UsageKind = 'stt' | 'tts' | 'llm' | 'summary' | 'telephony' | 'live'
const UNIT: Record<UsageKind, string> = { stt: 'sec', tts: 'chars', llm: 'tokens', summary: 'tokens', telephony: 'sec', live: 'tokens' }

/** Rupee cost of one usage line. For model lines, units = input tokens and unitsOut = output tokens. */
export function costOf(kind: UsageKind, provider: string, units: number, unitsOut = 0) {
  if (kind === 'stt') return (units / 60) * RATES.sarvam_stt_per_min
  if (kind === 'tts') return (units / 1000) * RATES.sarvam_tts_per_1k_chars
  if (kind === 'llm' || kind === 'summary') {
    if (provider === 'gemini') return ((units * RATES.gemini_in_usd_per_1m + unitsOut * RATES.gemini_out_usd_per_1m) / 1e6) * USD_INR
    return (units * RATES.sarvam_llm_in_per_1m + unitsOut * RATES.sarvam_llm_out_per_1m) / 1e6
  }
  if (kind === 'live' && provider === 'deepgram') return (units / 60) * RATES.deepgram_agent_usd_per_min * USD_INR
  if (kind === 'live' && provider === 'cartesia') return (units / 60) * RATES.cartesia_agent_usd_per_min * USD_INR
  if (kind === 'live') return ((units * RATES.gemini_live_in_usd_per_1m + unitsOut * RATES.gemini_live_out_usd_per_1m) / 1e6) * USD_INR
  if (kind === 'telephony') return Math.ceil(units / 60) * (provider === 'exotel' ? RATES.exotel_per_min : provider === 'plivo' ? RATES.plivo_per_min : RATES.twilio_per_min)
  return 0
}

/** Records one usage line. userId is looked up from the call when not given. exact = counts came from the provider's reply. */
export function addUsage(opts: { callId?: string | null; userId?: string | null; kind: UsageKind; provider: string; units: number; unitsOut?: number; exact?: boolean }) {
  const units = Math.max(0, Math.round(opts.units)), unitsOut = Math.max(0, Math.round(opts.unitsOut ?? 0))
  if (!units && !unitsOut) return
  let userId = opts.userId ?? null
  if (!userId && opts.callId) userId = q.get<{ user_id: string }>('SELECT user_id FROM calls WHERE id = ?', opts.callId)?.user_id ?? null
  try {
    q.run('INSERT INTO usage_events (id, user_id, call_id, kind, provider, units, units_out, exact, unit, cost_inr) VALUES (?,?,?,?,?,?,?,?,?,?)',
      uid('use'), userId, opts.callId ?? null, opts.kind, opts.provider, units, unitsOut, opts.exact ? 1 : 0, UNIT[opts.kind], +costOf(opts.kind, opts.provider, units, unitsOut).toFixed(5))
  } catch (e) { console.warn('[usage] not recorded:', (e as Error).message) }
}
/** Rough token count (about 4 characters per token), used when a provider does not report its own count. */
export const tokens = (chars: number) => Math.ceil(chars / 4)

/** Token counts for one model reply: exact when the provider reported them. */
export type TokenCount = { in: number; out: number; exact: boolean }
