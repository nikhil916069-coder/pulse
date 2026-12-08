// Twilio Programmable Voice via its REST API (no SDK) + TwiML helpers + webhook signature check.
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { config } from '../config.ts'
import { callToken, validToken } from './exotel.ts'

const API = 'https://api.twilio.com/2010-04-01'
const authHeader = () => 'Basic ' + Buffer.from(`${config.twilio.accountSid}:${config.twilio.authToken}`).toString('base64')

export async function startOutboundCall(to: string, callId: string): Promise<string> {
  const t = callToken(callId)
  const body = new URLSearchParams({
    To: to,
    From: config.twilio.fromNumber,
    Url: `${config.publicUrl}/twilio/voice/${callId}?t=${t}`,
    StatusCallback: `${config.publicUrl}/twilio/status/${callId}?t=${t}`,
  })
  // Only the basic fields: trial accounts refuse extras (progress events, timeout, machine detection).
  // No answering-machine detection either way: it makes the person hear seconds of silence after picking up.
  const res = await fetch(`${API}/Accounts/${config.twilio.accountSid}/Calls.json`, {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
  const data = (await res.json()) as { sid?: string; message?: string }
  if (!res.ok || !data.sid) throw new Error(`Twilio: ${data.message ?? res.status}`)
  return data.sid
}

/** Points a live call at new instructions (used to hand an AI call to a person). */
export async function redirectCall(callSid: string, url: string) {
  const res = await fetch(`${API}/Accounts/${config.twilio.accountSid}/Calls/${encodeURIComponent(callSid)}.json`, {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ Url: url, Method: 'POST' }),
  })
  if (!res.ok) throw new Error(`Twilio redirect ${res.status}: ${((await res.json().catch(() => ({}))) as { message?: string }).message ?? ''}`)
}

/** Hangs up a call, ringing or live. */
export async function hangupTwilioCall(callSid: string) {
  const res = await fetch(`${API}/Accounts/${config.twilio.accountSid}/Calls/${encodeURIComponent(callSid)}.json`, {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ Status: 'completed' }),
  })
  if (!res.ok) throw new Error(`Twilio hangup ${res.status}`)
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const twiml = {
  /** Stream the call audio both ways to our WebSocket bridge (the agent's own engine), then hang up when the stream ends. */
  liveStream: (wsUrl: string, callId: string, token: string, statusUrl: string) =>
    `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><Stream url="${esc(wsUrl)}" statusCallback="${esc(statusUrl)}" statusCallbackMethod="POST"><Parameter name="call" value="${esc(callId)}"/><Parameter name="t" value="${esc(token)}"/></Stream></Connect><Hangup/></Response>`,
  hangup: () => `<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`,
  /** Busy tone: the caller hears the line is engaged (no other voice speaks on the call). */
  busy: () => `<?xml version="1.0" encoding="UTF-8"?><Response><Reject reason="busy"/></Response>`,
  /** Rings a team member and connects the caller; Twilio reports the result to actionUrl. */
  dial: (number: string, callerId: string, actionUrl: string) =>
    `<?xml version="1.0" encoding="UTF-8"?><Response><Dial timeout="25" answerOnBridge="true"${callerId ? ` callerId="${esc(callerId)}"` : ''} action="${esc(actionUrl)}" method="POST"><Number>${esc(number)}</Number></Dial></Response>`,
}

/** Rejects requests that were not signed by Twilio (X-Twilio-Signature). */
export function verifyTwilio(req: Request, res: Response, next: NextFunction) {
  if (!config.twilio.validateSignature) return next()
  const sig = req.header('X-Twilio-Signature') ?? ''
  const url = config.publicUrl + req.originalUrl
  const params = (req.body ?? {}) as Record<string, string>
  const tail = Object.keys(params).sort().map((k) => k + params[k]).join('')
  const given = Buffer.from(sig, 'base64')
  // Twilio may sign the URL with or without the default port, so accept either form (as Twilio's own SDKs do).
  const host = new URL(url)
  const withPort = host.port ? url : url.replace(host.host, host.host + (host.protocol === 'https:' ? ':443' : ':80'))
  const ok = [url, withPort].some((u) => {
    const expected = createHmac('sha1', config.twilio.authToken).update(u + tail).digest()
    return given.length === expected.length && timingSafeEqual(given, expected)
  })
  // Trial accounts can send requests whose signature doesn't match the fields that arrive. Each call's
  // URLs also carry a per-call secret only Twilio knows, so accept that when the signature fails.
  const callId = /^\/twilio\/(?:voice|status|stream-status|transfer|transfer-done)\/([^/?]+)/.exec(req.originalUrl)?.[1] ?? ''
  if (!ok && !validToken(callId, req.query.t)) { console.warn('[twilio] bad signature', req.path); return res.status(403).send('Invalid signature') }
  next()
}
