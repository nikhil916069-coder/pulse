// Plivo voice webhooks. Outgoing-call URLs carry a per-call secret; incoming calls are confirmed with Plivo's API.
import { Router } from 'express'
import { q } from '../db.ts'
import { config } from '../config.ts'
import { finishCall, safeSeconds, type AgentRow, type CallRow } from '../lib/calls.ts'
import { validToken } from '../lib/exotel.ts'
import { hangupXml, lookupLiveCall, streamXml } from '../lib/plivo.ts'
import { sarvamEnabled } from '../lib/sarvam.ts'
import { normPhone, routeInbound } from '../lib/inbound.ts'

export const plivo = Router()
const engineReady = (agent: AgentRow) => (agent.engine === 'gemini' ? Boolean(config.gemini.apiKey) : agent.engine === 'cartesia' ? Boolean(config.cartesia.apiKey) : agent.engine === 'deepgram' ? Boolean(config.deepgram.apiKey) : sarvamEnabled())
/** Plivo call states → ours. */
const mapStatus = (s: string, cause: string) => {
  const v = `${s} ${cause}`.toLowerCase()
  if (/busy/.test(v)) return 'busy'
  if (/no.?answer|timeout|not answered/.test(v)) return 'no-answer'
  if (/cancel/.test(v)) return 'canceled'
  if (/fail|reject|invalid|unallocated/.test(v)) return 'failed'
  return 'completed'
}

// Outgoing call answered: connect the audio to the agent.
plivo.post('/answer/:callId', (req, res) => {
  res.type('text/xml')
  const { callId } = req.params
  if (!validToken(callId, req.query.t)) return res.status(403).send(hangupXml())
  const call = q.get<CallRow>('SELECT * FROM calls WHERE id = ?', callId)
  const agent = call ? q.get<AgentRow>('SELECT * FROM agents WHERE id = ?', call.agent_id) : undefined
  if (!call || !agent || call.outcome || !engineReady(agent)) return res.send(hangupXml())
  const uuid = String(req.body?.CallUUID ?? '')
  q.run("UPDATE calls SET status = 'in-progress', provider_sid = COALESCE(NULLIF(?, ''), provider_sid) WHERE id = ? AND outcome IS NULL", uuid, callId)
  console.log('[plivo] answered, connecting audio to', agent.engine === 'gemini' ? 'Gemini Live' : agent.engine === 'cartesia' ? 'Cartesia' : agent.engine === 'deepgram' ? 'Deepgram' : 'Sarvam', callId)
  res.send(streamXml(callId))
})

// Outgoing call ended.
plivo.post('/hangup/:callId', (req, res) => {
  const { callId } = req.params
  if (!validToken(callId, req.query.t)) return res.status(403).end()
  res.status(204).end()
  const b = req.body ?? {}
  const status = mapStatus(String(b.CallStatus ?? ''), String(b.HangupCauseName ?? b.HangupCause ?? ''))
  console.log('[plivo] call ended', status, callId, b.HangupCauseName ?? '')
  setTimeout(() => { finishCall(callId, safeSeconds(b.Duration ?? b.BillDuration), status).catch((e) => console.error('[plivo] finish failed', e)) }, 2500)
})

// Plivo's report on the audio stream (started, stopped, failed).
plivo.post('/stream-status/:callId', (req, res) => {
  if (!validToken(req.params.callId, req.query.t)) return res.status(403).end()
  const b = req.body ?? {}
  console.log('[plivo] stream', String(b.Event ?? b.event ?? '?'), req.params.callId, b.Error ? `error: ${String(b.Error).slice(0, 200)}` : '')
  if (b.Error) q.run('UPDATE calls SET error = ? WHERE id = ?', `Audio stream: ${String(b.Error).slice(0, 250)}`, req.params.callId)
  res.status(204).end()
})

// Incoming call on the Plivo number (the number's application answer URL).
plivo.post('/inbound', async (req, res) => {
  res.type('text/xml')
  const b = req.body ?? {}
  const real = await lookupLiveCall(String(b.CallUUID ?? ''))
  if (!real) { console.warn('[plivo] inbound: could not confirm the call with Plivo'); return res.send(hangupXml()) }
  const route = routeInbound('plivo', normPhone(`+${real.to.replace(/\D/g, '')}`), normPhone(`+${real.from.replace(/\D/g, '')}`), String(b.CallUUID))
  if (!route.ok) return res.send(hangupXml())
  res.send(streamXml(route.callId))
})

// Incoming call ended.
plivo.post('/inbound-hangup', (req, res) => {
  res.status(204).end()
  const b = req.body ?? {}
  const call = q.get<{ id: string }>("SELECT id FROM calls WHERE provider = 'plivo' AND provider_sid = ? AND direction = 'inbound' AND outcome IS NULL", String(b.CallUUID ?? ''))
  if (!call) return
  setTimeout(() => { finishCall(call.id, safeSeconds(b.Duration ?? b.BillDuration), mapStatus(String(b.CallStatus ?? ''), String(b.HangupCauseName ?? ''))).catch((e) => console.error('[plivo] inbound finish failed', e)) }, 2500)
})
