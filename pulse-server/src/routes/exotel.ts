// Exotel webhooks. Exotel does not sign requests, so each call's URLs carry a per-call secret (?t=).
import { Router } from 'express'
import { q } from '../db.ts'
import { finishCall, safeSeconds, type CallRow } from '../lib/calls.ts'
import { indianE164, lookupExotelCall, streamUrl, validToken } from '../lib/exotel.ts'
import { normPhone, routeInbound } from '../lib/inbound.ts'

export const exotel = Router()

// Voicebot applet → "dynamic URL": Exotel asks where to stream this call. We find our call by CustomField.
exotel.all('/stream-url', async (req, res) => {
  const p = { ...req.query, ...(req.body ?? {}) } as Record<string, string>
  const callId = p.CustomField ?? ''
  // No CustomField: a customer rang an ExoPhone (incoming call). Confirm it with Exotel, then route it to the business.
  if (!callId) {
    const real = await lookupExotelCall(String(p.CallSid ?? ''))
    if (!real || !/inbound|incoming/i.test(real.direction)) { console.warn('[exotel] stream-url: could not confirm incoming call'); return res.status(404).json({ error: 'Unknown call.' }) }
    const route = routeInbound('exotel', normPhone(indianE164(real.to)), normPhone(indianE164(real.from)), String(p.CallSid))
    if (!route.ok) return res.status(404).json({ error: 'This number is not taking calls.' })
    return res.json({ url: streamUrl(route.callId) })
  }
  const call = callId ? q.get<CallRow>('SELECT * FROM calls WHERE id = ? AND provider_sid = ?', callId, p.CallSid ?? '') : undefined
  if (!call) { console.warn('[exotel] stream-url: unknown call', callId); return res.status(404).json({ error: 'Unknown call.' }) }
  res.json({ url: streamUrl(callId) })
})

// Call ended (StatusCallback, JSON or form).
exotel.post('/status/:callId', async (req, res) => {
  const { callId } = req.params
  if (!validToken(callId, req.query.t)) return res.status(403).end()
  res.status(204).end()
  const b = (req.body ?? {}) as Record<string, string>
  const status = String(b.Status ?? '').toLowerCase()
  const duration = safeSeconds(b.ConversationDuration ?? b.Duration)
  const mapped = status === 'completed' ? 'completed' : ['busy', 'no-answer', 'canceled', 'failed'].includes(status) ? status : 'completed'
  await finishCall(callId, duration, mapped).catch((e) => console.error('[exotel] finish failed', e))
})
