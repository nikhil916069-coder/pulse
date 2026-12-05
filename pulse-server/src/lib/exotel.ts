// Exotel (Indian telephony): outbound calls via the Calls/connect API, connected to a
// Voicebot applet that streams the call audio to our WebSocket bridge (lib/voicebridge.ts).
import { createHmac, timingSafeEqual } from 'node:crypto'
import { config } from '../config.ts'

/** Exotel requests are not signed, so every URL we hand Exotel carries a per-call secret. */
export function callToken(callId: string) {
  return createHmac('sha256', config.jwtSecret).update(`exotel:${callId}`).digest('base64url').slice(0, 32)
}
export function validToken(callId: string, token: unknown) {
  if (typeof token !== 'string' || !callId) return false
  const a = Buffer.from(token), b = Buffer.from(callToken(callId))
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Places the call. Exotel rings `to`, then runs the App Bazaar flow (greeting → Voicebot applet). */
export async function startExotelCall(to: string, callId: string): Promise<string> {
  const { accountSid, apiKey, apiToken, subdomain, callerId, appId } = config.exotel
  const body = new URLSearchParams({
    From: to,
    CallerId: callerId,
    Url: `http://my.exotel.com/${accountSid}/exoml/start_voice/${appId}`,
    CallType: 'trans',
    CustomField: callId,
    TimeLimit: String(config.geminiLive.maxCallSeconds),
    TimeOut: '30',
    StatusCallback: `${config.publicUrl}/exotel/status/${callId}?t=${callToken(callId)}`,
    'StatusCallbackEvents[0]': 'terminal',
    StatusCallbackContentType: 'application/json',
  })
  const res = await fetch(`https://${subdomain}/v1/Accounts/${accountSid}/Calls/connect.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${apiKey}:${apiToken}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
  const text = await res.text()
  let data: { Call?: { Sid?: string }; RestException?: { Message?: string } } = {}
  try { data = JSON.parse(text) } catch { /* Exotel sometimes answers in XML on errors */ }
  if (!res.ok || !data.Call?.Sid) throw new Error(`Exotel: ${data.RestException?.Message ?? text.slice(0, 200) ?? res.status}`)
  return data.Call.Sid
}

/** The wss:// address the Voicebot applet should stream this call to. */
export function streamUrl(callId: string) {
  const base = config.publicUrl.replace(/^http/, 'ws')
  return `${base}/exotel/stream?call=${encodeURIComponent(callId)}&t=${callToken(callId)}`
}
