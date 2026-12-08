// Twilio voice webhooks. Twilio only rings the number and streams the audio both ways to our bridge
// (lib/voicebridge.ts); the agent's own engine does the talking: Sarvam agents on Sarvam only,
// Gemini agents on Gemini Live only. There is no mixed "Twilio speech + other voice" path.
import { Router } from 'express'
import { q } from '../db.ts'
import { finishCall, safeSeconds, type AgentRow, type CallRow } from '../lib/calls.ts'
import { twiml, verifyTwilio } from '../lib/twilio.ts'
import { config } from '../config.ts'
import { callToken } from '../lib/exotel.ts'
import { sarvamEnabled } from '../lib/sarvam.ts'
import { addRequest, normPhone, routeInbound } from '../lib/inbound.ts'

export const twilio = Router()
twilio.use(verifyTwilio)

const load = (callId: string) => {
  const call = q.get<CallRow>('SELECT * FROM calls WHERE id = ?', callId)
  const agent = call ? q.get<AgentRow>('SELECT * FROM agents WHERE id = ?', call.agent_id) : undefined
  return { call, agent }
}
/** True when the server has the key for this agent's engine. */
const engineReady = (agent: AgentRow) => (agent.engine === 'gemini' ? Boolean(config.gemini.apiKey) : agent.engine === 'cartesia' ? Boolean(config.cartesia.apiKey) : agent.engine === 'deepgram' ? Boolean(config.deepgram.apiKey) : sarvamEnabled())

// Call answered: connect the audio to the live agent.
twilio.post('/voice/:callId', (req, res) => {
  res.type('text/xml')
  const { call, agent } = load(req.params.callId)
  if (!call || !agent) return res.send(twiml.hangup())
  if (req.body?.AnsweredBy && String(req.body.AnsweredBy).startsWith('machine')) return res.send(twiml.hangup()) // voicemail: retry later
  if (!engineReady(agent)) {
    console.warn('[twilio] no key for engine', agent.engine, 'call', call.id)
    return res.send(twiml.hangup())
  }
  if (call.outcome) return res.send(twiml.hangup()) // finished call: a replayed link does nothing
  q.run("UPDATE calls SET status = 'in-progress' WHERE id = ? AND outcome IS NULL", call.id)
  const t = callToken(call.id)
  console.log('[twilio] answered, connecting audio to', agent.engine === 'gemini' ? 'Gemini Live' : agent.engine === 'cartesia' ? 'Cartesia' : agent.engine === 'deepgram' ? 'Deepgram' : 'Sarvam', call.id)
  res.send(twiml.liveStream(`${config.publicUrl.replace(/^http/, 'ws')}/twilio/stream`, call.id, t, `${config.publicUrl}/twilio/stream-status/${call.id}?t=${t}`))
})

// Twilio's report on the audio stream: started, stopped or failed (with Twilio's reason).
twilio.post('/stream-status/:callId', (req, res) => {
  const b = req.body ?? {}
  console.log('[twilio] stream', String(b.StreamEvent ?? '?'), req.params.callId, b.StreamError ? `error: ${String(b.StreamError).slice(0, 200)}` : '')
  if (b.StreamError) q.run('UPDATE calls SET error = ? WHERE id = ?', `Audio stream: ${String(b.StreamError).slice(0, 250)}`, req.params.callId)
  res.status(204).end()
})

// Call progress (initiated, ringing, answered) and the end (completed, busy, no-answer, failed, canceled).
// Only the end finishes the call; a short wait lets the live agent save its last words first.
const FINAL = new Set(['completed', 'busy', 'no-answer', 'failed', 'canceled'])
twilio.post('/status/:callId', (req, res) => {
  const status = String(req.body?.CallStatus ?? 'completed')
  const duration = safeSeconds(req.body?.CallDuration)
  console.log('[twilio] call', status, req.params.callId, duration ? `${duration}s` : '')
  res.status(204).end()
  if (status === 'ringing') q.run("UPDATE calls SET status = 'dialing' WHERE id = ? AND outcome IS NULL", req.params.callId)
  if (FINAL.has(status)) setTimeout(() => { finishCall(req.params.callId, duration, status).catch((e) => console.error('[twilio] finish failed', e)) }, 2500)
})

/* ---------------- incoming calls ---------------- */
// Set this as the business number's "A call comes in" webhook in Twilio: POST <PUBLIC_URL>/twilio/inbound
// (and optionally "Call status changes": POST <PUBLIC_URL>/twilio/inbound-status). Requests must carry a valid
// Twilio signature: there is no per-call secret yet, because the call is new.
twilio.post('/inbound', (req, res) => {
  res.type('text/xml')
  const b = req.body ?? {}
  const route = routeInbound('twilio', normPhone(b.To), normPhone(b.From), String(b.CallSid ?? ''))
  if (!route.ok) return res.send(route.reason === 'finished' ? twiml.hangup() : twiml.busy())
  const t = callToken(route.callId)
  res.send(twiml.liveStream(`${config.publicUrl.replace(/^http/, 'ws')}/twilio/stream`, route.callId, t, `${config.publicUrl}/twilio/stream-status/${route.callId}?t=${t}`))
})

// Optional status webhook for incoming calls: the end of the call closes the record with Twilio's duration.
twilio.post('/inbound-status', (req, res) => {
  res.status(204).end()
  const b = req.body ?? {}
  const status = String(b.CallStatus ?? '')
  const call = q.get<{ id: string }>("SELECT id FROM calls WHERE provider = 'twilio' AND provider_sid = ? AND direction = 'inbound'", String(b.CallSid ?? ''))
  if (!call || !FINAL.has(status)) return
  setTimeout(() => { finishCall(call.id, safeSeconds(b.CallDuration), status).catch((e) => console.error('[twilio] inbound finish failed', e)) }, 2500)
})

// Hand-over to a person: the AI's stream ends and Twilio rings the agent's transfer number.
twilio.post('/transfer/:callId', (req, res) => {
  res.type('text/xml')
  const { call, agent } = load(req.params.callId)
  if (!call || !agent?.transfer_number) return res.send(twiml.hangup())
  const t = callToken(call.id)
  console.log('[twilio] transferring to a person', call.id)
  res.send(twiml.dial(agent.transfer_number, call.business_number || config.twilio.fromNumber, `${config.publicUrl}/twilio/transfer-done/${call.id}?t=${t}`))
})

// The result of the hand-over: answered (a person took the call) or not (a callback request for the team).
twilio.post('/transfer-done/:callId', (req, res) => {
  res.type('text/xml').send(twiml.hangup())
  const { call } = load(req.params.callId)
  if (!call) return
  const answered = String(req.body?.DialCallStatus ?? '') === 'completed'
  q.run('UPDATE calls SET transferred = ? WHERE id = ?', answered ? 2 : 3, call.id)
  if (answered) { q.run("UPDATE calls SET outcome = 'Transferred' WHERE id = ? AND outcome IS NOT NULL", call.id); return }
  console.log('[twilio] nobody answered the transfer', call.id)
  if (call.to_number.startsWith('+')) addRequest(call.user_id, call.id, 'callback', '', call.to_number, 'Asked to speak with a person, but nobody answered the transfer. Please call back.')
  q.run("UPDATE calls SET outcome = 'Callback' WHERE id = ? AND outcome IS NOT NULL", call.id)
})
