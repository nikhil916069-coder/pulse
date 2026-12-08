// Plivo: rings the number and streams the call audio (8 kHz μ-law, both ways) to our bridge (lib/voicebridge.ts).
// The agent's own engine does the talking: Sarvam agents on Sarvam only, Gemini agents on Gemini Live only.
// Outgoing calls: every URL we give Plivo carries a per-call secret (?t=). Incoming calls: the call is confirmed
// with Plivo's own API (the live call must exist on our account) before the AI answers.
import { config } from '../config.ts'
import { callToken } from './exotel.ts'

const API = () => `https://api.plivo.com/v1/Account/${config.plivo.authId}`
const auth = () => 'Basic ' + Buffer.from(`${config.plivo.authId}:${config.plivo.authToken}`).toString('base64')
/** Plivo wants numbers as digits with the country code and no plus sign. */
const digits = (n: string) => n.replace(/\D/g, '')

async function plivo<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${API()}${path}`, {
    method: init.method ?? 'GET',
    headers: { Authorization: auth(), ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15000),
  })
  const text = await res.text()
  let data: Record<string, unknown> = {}
  try { data = text ? JSON.parse(text) : {} } catch { /* not JSON */ }
  if (!res.ok) throw new Error(`Plivo (${res.status}): ${String(data.error ?? data.message ?? text).slice(0, 200)}`)
  return data as T
}

const base = () => config.publicUrl
export const streamUrl = (callId: string) => `${base().replace(/^http/, 'ws')}/plivo/stream?call=${encodeURIComponent(callId)}&t=${callToken(callId)}`

/** Places an outgoing call. Plivo rings `to`, then asks our answer URL what to do (stream to the agent). */
export async function startPlivoCall(to: string, callId: string): Promise<string> {
  const t = callToken(callId)
  const r = await plivo<{ request_uuid?: string | string[] }>('/Call/', {
    method: 'POST',
    body: {
      from: digits(config.plivo.number), to: digits(to),
      answer_url: `${base()}/plivo/answer/${callId}?t=${t}`, answer_method: 'POST',
      hangup_url: `${base()}/plivo/hangup/${callId}?t=${t}`, hangup_method: 'POST',
      ring_timeout: 30, time_limit: config.geminiLive.maxCallSeconds,
    },
  })
  const id = Array.isArray(r.request_uuid) ? r.request_uuid[0] : r.request_uuid
  if (!id) throw new Error('Plivo did not return a call id.')
  return id
}

/** Hangs up a call: a live call by its call UUID, or a call still ringing by its request UUID. */
export async function hangupPlivoCall(uuid: string) {
  try { await plivo(`/Call/${encodeURIComponent(uuid)}/`, { method: 'DELETE' }) }
  catch { await plivo(`/Request/${encodeURIComponent(uuid)}/`, { method: 'DELETE' }) }
}

/** XML that connects the call's audio to our bridge, both ways. */
export function streamXml(callId: string) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
  const t = callToken(callId)
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Stream bidirectional="true" keepCallAlive="true" contentType="audio/x-mulaw;rate=8000" statusCallbackUrl="${esc(`${base()}/plivo/stream-status/${callId}?t=${t}`)}" statusCallbackMethod="POST">${esc(streamUrl(callId))}</Stream></Response>`
}
export const hangupXml = () => '<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>'

/** Confirms an incoming call with Plivo: it must be a live call on our account. */
export async function lookupLiveCall(callUuid: string): Promise<{ from: string; to: string; direction: string } | null> {
  if (!/^[\w-]{20,64}$/.test(callUuid)) return null
  try {
    const c = await plivo<{ from?: string; to?: string; direction?: string; call_direction?: string }>(`/Call/${callUuid}/?status=live`)
    return { from: String(c.from ?? ''), to: String(c.to ?? ''), direction: String(c.direction ?? c.call_direction ?? '') }
  } catch { return null }
}

/** Points the Plivo number at Pulse: one Plivo application (answer + hangup URLs), linked to the number. */
export async function linkPlivoNumber(): Promise<{ appId: string; number: string; answerUrl: string }> {
  const answerUrl = `${base()}/plivo/inbound`, hangupUrl = `${base()}/plivo/inbound-hangup`
  const apps = await plivo<{ objects?: { app_id: string; app_name: string }[] }>('/Application/?limit=20')
  const existing = apps.objects?.find((a) => a.app_name === 'Pulse')
  const body = { answer_url: answerUrl, answer_method: 'POST', hangup_url: hangupUrl, hangup_method: 'POST' }
  let appId = existing?.app_id
  if (appId) await plivo(`/Application/${appId}/`, { method: 'POST', body })
  else appId = String((await plivo<{ app_id: string }>('/Application/', { method: 'POST', body: { app_name: 'Pulse', ...body } })).app_id)
  const number = digits(config.plivo.number)
  await plivo(`/Number/${number}/`, { method: 'POST', body: { app_id: appId } })
  return { appId, number: `+${number}`, answerUrl }
}

/** Account check without placing a call: balance and whether the number belongs to this account. */
export async function plivoStatus() {
  const acct = await plivo<{ cash_credits?: string; account_type?: string; name?: string }>('/')
  let owns = false
  try { await plivo(`/Number/${digits(config.plivo.number)}/`); owns = true } catch { owns = false }
  return { credits: acct.cash_credits ?? null, type: acct.account_type ?? null, ownsNumber: owns }
}
