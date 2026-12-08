// Public endpoints called by outside services, each with its own proof instead of a Pulse sign-in:
//  - OAuth callbacks: the one-time state ties the result to the user who started the sign-in.
//  - WhatsApp delivery receipts: Meta's HMAC signature with the user's app secret, plus replay protection.
import express, { Router } from 'express'
import { clean } from '../integrations/core.ts'
import { finishGoogle } from '../integrations/google.ts'
import { finishSalesforce } from '../integrations/crm.ts'
import { receiveStatuses, verifyHandshake } from '../integrations/whatsapp.ts'

export const hooks = Router()

/** Back to the Integrations page with a short, safe status in the address. */
const back = (provider: string, ok: boolean, msg?: string) =>
  `/app/integrations/${encodeURIComponent(provider)}?${new URLSearchParams(ok ? { connected: '1' } : { error: (msg ?? 'Connection failed.').slice(0, 200) })}`

hooks.get('/oauth/google/callback', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  const state = String(req.query.state ?? ''), code = String(req.query.code ?? '')
  if (req.query.error) return res.redirect(303, back('google', false, req.query.error === 'access_denied' ? 'You cancelled the Google sign-in.' : 'Google did not complete the sign-in.'))
  if (!/^[\w-]{20,80}$/.test(state) || !code || code.length > 1000) return res.redirect(303, back('google', false, 'The sign-in link was incomplete. Start again.'))
  try {
    const r = await finishGoogle(state, code)
    res.redirect(303, back(r.provider, true))
  } catch (e) { res.redirect(303, back('google', false, clean((e as Error).message))) }
})

hooks.get('/oauth/salesforce/callback', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  const state = String(req.query.state ?? ''), code = String(req.query.code ?? '')
  if (req.query.error) return res.redirect(303, back('salesforce', false, 'Salesforce did not complete the sign-in.'))
  if (!/^[\w-]{20,80}$/.test(state) || !code || code.length > 2000) return res.redirect(303, back('salesforce', false, 'The sign-in link was incomplete. Start again.'))
  try { await finishSalesforce(state, code); res.redirect(303, back('salesforce', true)) }
  catch (e) { res.redirect(303, back('salesforce', false, clean((e as Error).message))) }
})

hooks.get('/hooks/whatsapp/:id', (req, res) => {
  const ch = verifyHandshake(String(req.params.id), String(req.query['hub.mode'] ?? ''), String(req.query['hub.verify_token'] ?? ''), String(req.query['hub.challenge'] ?? ''))
  return ch ? res.type('text/plain').send(ch) : res.sendStatus(403)
})
// Raw body: the signature is computed over the exact bytes Meta sent.
hooks.post('/hooks/whatsapp/:id', express.raw({ type: '*/*', limit: '512kb' }), (req, res) => {
  const status = receiveStatuses(String(req.params.id), Buffer.isBuffer(req.body) ? req.body : Buffer.from(''), String(req.headers['x-hub-signature-256'] ?? ''))
  res.sendStatus(status)
})
