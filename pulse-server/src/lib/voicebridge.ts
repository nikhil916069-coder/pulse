// Live audio bridge for phone calls:
//   caller ⇄ Exotel Voicebot applet  (WebSocket, 8 kHz PCM)    ⇄ this bridge ⇄ the agent's engine
//   caller ⇄ Twilio Media Streams    (WebSocket, 8 kHz μ-law)  ⇄ this bridge ⇄ the agent's engine
// The engine is the agent's own and is never mixed: Sarvam agents (Sarvam STT, Sarvam model, Bulbul voice)
// or Gemini agents (Gemini Live hears and speaks directly).
import type { IncomingMessage } from 'node:http'
import type { Server } from 'node:http'
import { WebSocketServer, type WebSocket as ExoSocket } from 'ws'
import { config } from '../config.ts'
import { q, uid } from '../db.ts'
import { verifyToken } from './auth.ts'
import { isPaid } from '../routes/api.ts'
import { agentProfile, appendTurn, finishCall, greetingFor, type AgentRow, type CallRow } from './calls.ts'
import { callToken, validToken } from './exotel.ts'
import { redirectCall } from './twilio.ts'
import { addRequest } from './inbound.ts'
import { fromEdge } from './guard.ts'
import { agentKit } from './agentkit.ts'
import { sarvamEnabled } from './sarvam.ts'
import { startLiveAgent } from './liveagent.ts'
import { startGeminiLiveAgent } from './geminilive.ts'
import { startCartesiaAgent } from './cartesialive.ts'
import { startDeepgramAgent } from './deepgramlive.ts'


/** Gemini speaks 24 kHz PCM16; telephony is 8 kHz. Average every 3 samples (simple low-pass + decimate). */
export function downsample24to8(pcm: Buffer): Buffer {
  const n = Math.floor(pcm.length / 6)
  const out = Buffer.alloc(n * 2)
  for (let i = 0; i < n; i++) {
    const s = pcm.readInt16LE(i * 6) + pcm.readInt16LE(i * 6 + 2) + pcm.readInt16LE(i * 6 + 4)
    out.writeInt16LE(Math.round(s / 3), i * 2)
  }
  return out
}

/* G.711 μ-law <-> 16-bit PCM (Twilio Media Streams use μ-law). */
export function mulawToPcm(mu: Buffer): Buffer {
  const out = Buffer.alloc(mu.length * 2)
  for (let i = 0; i < mu.length; i++) {
    const u = ~mu[i] & 0xff
    let s = (((u & 0x0f) << 3) + 0x84) << ((u & 0x70) >> 4)
    s = u & 0x80 ? 0x84 - s : s - 0x84
    out.writeInt16LE(s, i * 2)
  }
  return out
}
export function pcmToMulaw(pcm: Buffer): Buffer {
  const out = Buffer.alloc(pcm.length >> 1)
  for (let i = 0; i < out.length; i++) {
    let s = pcm.readInt16LE(i * 2)
    const sign = s < 0 ? 0x80 : 0
    if (sign) s = -s
    s = Math.min(s, 32635) + 0x84
    let exp = 7
    for (let mask = 0x4000; (s & mask) === 0 && exp > 0; mask >>= 1) exp--
    out[i] = ~(sign | (exp << 4) | ((s >> (exp + 3)) & 0x0f)) & 0xff
  }
  return out
}

/** Socket messages are untrusted: anything that is not a JSON object becomes {} ("null", numbers, arrays, junk). */
const parseObject = (data: unknown): any => { try { const v = JSON.parse(String(data)); return v && typeof v === 'object' && !Array.isArray(v) ? v : {} } catch { return {} } }

type Dialect = 'exotel' | 'twilio' | 'plivo'
const sidKey = (d: Dialect) => (d === 'twilio' ? 'streamSid' : d === 'plivo' ? 'streamId' : 'stream_sid')
const mulaw = (d: Dialect) => d === 'twilio' || d === 'plivo'
const encodeOut = (d: Dialect, pcm: Buffer) => (mulaw(d) ? pcmToMulaw(pcm) : pcm).toString('base64')
const decodeIn = (d: Dialect, b64: string) => (mulaw(d) ? mulawToPcm(Buffer.from(b64, 'base64')).toString('base64') : b64)
/** Audio and clear messages in each provider's own format (Plivo: playAudio / clearAudio). */
const mediaMsg = (d: Dialect, sid: string, pcm: Buffer) => (d === 'plivo'
  ? { event: 'playAudio', media: { contentType: 'audio/x-mulaw', sampleRate: 8000, payload: encodeOut(d, pcm) } }
  : { event: 'media', [sidKey(d)]: sid, media: { payload: encodeOut(d, pcm) } })
const clearMsg = (d: Dialect, sid: string) => (d === 'plivo' ? { event: 'clearAudio', streamId: sid } : { event: 'clear', [sidKey(d)]: sid })

/** System prompt for a live voice call: the shared phone prompt, with hang-up done by a tool instead of a text token. */
export function livePrompt(agent: AgentRow) {
  return agentKit(agent).prompt
}

/** Attaches the /exotel/stream WebSocket endpoint to the HTTP server. */
export function attachVoiceBridge(server: Server) {
  // Small frames only: audio chunks and short JSON. Stops oversized frames before any check runs.
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 })
  server.on('upgrade', (req: IncomingMessage, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://x')
    if (url.pathname === '/exotel/stream') {
      const callId = url.searchParams.get('call') ?? ''
      if (!validToken(callId, url.searchParams.get('t'))) { console.warn('[bridge] rejected stream: bad token'); return socket.destroy() }
      return wss.handleUpgrade(req, socket, head, (ws) => runPhoneCall(ws, 'exotel', callId))
    }
    if (url.pathname === '/plivo/stream') {
      const callId = url.searchParams.get('call') ?? ''
      if (!validToken(callId, url.searchParams.get('t'))) { console.warn('[bridge] rejected Plivo stream: bad token'); return socket.destroy() }
      return wss.handleUpgrade(req, socket, head, (ws) => { console.log('[bridge] Plivo stream opened', callId); runPhoneCall(ws, 'plivo', callId) })
    }
    if (url.pathname === '/agent/ws') {
      const origin = req.headers.origin ?? ''
      // Allowed: the configured site origins, the public URL, or the same host the server is answering on.
      const sameHost = (() => { try { return new URL(origin).host === req.headers.host } catch { return false } })()
      if (origin && !sameHost && !fromEdge(req) && !config.corsOrigins.includes(origin) && origin !== config.publicUrl) { console.warn('[live] rejected demo from', origin); return socket.destroy() }
      // Live AI calls are for signed-in accounts only. The open visitor demo stays off unless PUBLIC_DEMO=true.
      if (url.searchParams.get('mode') !== 'test' && process.env.PUBLIC_DEMO !== 'true') { console.warn('[live] refused visitor demo (sign-in required)'); return socket.destroy() }
      return wss.handleUpgrade(req, socket, head, (ws) => (url.searchParams.get('mode') === 'test' ? runTestCall(ws) : runWebDemo(ws, url.searchParams.get('agent'))))
    }
    if (url.pathname === '/twilio/stream') {
      // Twilio stream URLs can't carry a query string: the call id and secret arrive as <Parameter>s in the 'start' message.
      console.log('[bridge] Twilio stream connecting from', String(req.headers['user-agent'] ?? '?').slice(0, 40))
      return wss.handleUpgrade(req, socket, head, (ws) => {
        console.log('[bridge] Twilio stream opened')
        ws.on('close', (code) => console.log('[bridge] Twilio stream closed', code))
        const timer = setTimeout(() => ws.close(), 10000)
        ws.once('message', function first(data) {
          let m: any
          m = parseObject(data)
          if (m.event === 'connected') return ws.once('message', first)
          clearTimeout(timer)
          const p = m.start?.customParameters ?? {}
          if (m.event !== 'start' || !validToken(p.call, p.t)) { console.warn('[bridge] rejected Twilio stream: bad token'); return ws.close() }
          runPhoneCall(ws, 'twilio', p.call, m.start.streamSid)
        })
      })
    }
    socket.destroy()
  })
}

/* ---------- Phone call (Twilio or Exotel, 8 kHz): the agent's own engine only ---------- */
// Sarvam agents run on Sarvam (speech, model, voice); Gemini agents run on Gemini Live. Never mixed.
/** Calls that already had their audio stream: each call gets exactly one AI session. */
const usedStreams = new Set<string>()
/** Live phone calls by call id, so the admin panel can end one. */
const liveCalls = new Map<string, (why: string) => void>()
/** Ends the AI side of a live phone call (closes the audio stream). False when the call has no live stream here. */
export function endLiveCall(callId: string, why = 'ended by admin') { const end = liveCalls.get(callId); if (!end) return false; end(why); return true }
function runPhoneCall(exo: ExoSocket, dialect: Dialect, callId: string, initialSid = '') {
  const call = q.get<CallRow>('SELECT * FROM calls WHERE id = ?', callId)
  const agent = call ? q.get<AgentRow>('SELECT * FROM agents WHERE id = ?', call.agent_id) : undefined
  const gemini = agent?.engine === 'gemini', cartesia = agent?.engine === 'cartesia', deepgram = agent?.engine === 'deepgram'
  // A stream is accepted once, for a call that is ringing or just answered: a replayed link cannot restart the AI.
  if (call && (call.outcome || !['dialing', 'in-progress'].includes(call.status) || usedStreams.has(callId))) { console.warn('[live] refused stream for finished or active call', callId); return exo.close() }
  if (!call || !agent || (gemini ? !config.gemini.apiKey : cartesia ? !config.cartesia.apiKey : deepgram ? !config.deepgram.apiKey : !sarvamEnabled())) { console.warn('[live] no call/agent/voice key for', callId); return exo.close() }
  if (usedStreams.size > 20000) usedStreams.clear()
  usedStreams.add(callId)
  q.run("UPDATE calls SET status = 'in-progress' WHERE id = ?", callId)
  let streamSid = initialSid
  const sendExo = (msg: object) => { if (exo.readyState === exo.OPEN) exo.send(JSON.stringify(msg)) }
  let out = Buffer.alloc(0)
  // Incoming calls: the business's agent answers with its knowledge base, and on Twilio can hand the call to a person.
  const inbound = call.direction === 'inbound'
  const canTransfer = inbound && dialect === 'twilio' && Boolean(call.provider_sid && agent.transfer_number)
  const startedAt = Date.now()
  const session = (gemini ? startGeminiLiveAgent : cartesia ? startCartesiaAgent : deepgram ? startDeepgramAgent : startLiveAgent)(agent, {
    rate: 8000, callId, inbound, canTransfer,
    onTransfer: canTransfer ? () => transferToPerson(call) : undefined,
    onAudio: (pcm) => {
      out = Buffer.concat([out, pcm])
      const usable = out.length - (out.length % 320)
      if (usable && (streamSid || dialect === 'plivo')) { sendExo(mediaMsg(dialect, streamSid, out.subarray(0, usable))); out = out.subarray(usable) }
    },
    onClear: () => { out = Buffer.alloc(0); sendExo(clearMsg(dialect, streamSid)) },
    onEnd: () => {
      try { exo.close() } catch { /* closed */ }
      // Outgoing calls are closed by the provider's status webhook. Incoming calls may have no status webhook,
      // so close them here too (finishCall runs once, whichever comes first).
      if (inbound) setTimeout(() => { finishCall(callId, Math.round((Date.now() - startedAt) / 1000)).catch((e) => console.warn('[live] inbound finish failed', e)) }, 3000)
    },
  })
  exo.on('message', (data) => {
    let m: any
    m = parseObject(data)
    if (m.event === 'start') streamSid = m.stream_sid ?? m.start?.stream_sid ?? m.start?.streamSid ?? m.start?.streamId ?? m.streamId ?? streamSid
    else if (m.event === 'media' && m.media?.payload) session.pushAudio(Buffer.from(decodeIn(dialect, m.media.payload), 'base64'))
    else if (m.event === 'stop') session.close('caller hung up')
  })
  liveCalls.set(callId, (why) => { session.close(why); try { exo.close() } catch { /* closed */ } })
  exo.on('close', () => { liveCalls.delete(callId); session.close('stream closed') })
}

/** Hands an incoming Twilio call to the agent's transfer number. If Twilio refuses, the team gets a callback request. */
async function transferToPerson(call: CallRow) {
  try {
    await redirectCall(String(call.provider_sid), `${config.publicUrl}/twilio/transfer/${call.id}?t=${callToken(call.id)}`)
  } catch (e) {
    console.warn('[live] transfer failed:', (e as Error).message)
    q.run('UPDATE calls SET transferred = 3 WHERE id = ?', call.id)
    if (call.to_number.startsWith('+')) addRequest(call.user_id, call.id, 'callback', '', call.to_number, 'Asked to speak with a person, but the transfer could not be placed. Please call back.')
  }
}

/* ---------- website demo: browser mic ⇄ Sarvam live agent (16 kHz) ---------- */
// Browser sends binary 16-bit PCM at 16 kHz; we send back binary PCM audio and JSON text events.
function runWebDemo(ws: ExoSocket, agentId: string | null) {
  const pick = agentId || process.env.DEMO_AGENT_ID
  const agent = (pick ? q.get<AgentRow>('SELECT * FROM agents WHERE id = ? AND active = 1', pick) : undefined)
    ?? q.get<AgentRow>('SELECT * FROM agents WHERE active = 1 ORDER BY created_at DESC LIMIT 1')
  const send = (o: object) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(o)) }
  if (!agent || !sarvamEnabled() || !config.gemini.apiKey) { send({ type: 'end', reason: 'The demo agent is not set up on the server.' }); return ws.close() }
  send({ type: 'ready', agent: agent.name })
  const session = startLiveAgent(agent, {
    rate: 16000, maxSeconds: 180,
    onAudio: (pcm) => { if (ws.readyState === ws.OPEN) ws.send(pcm) },
    onClear: () => send({ type: 'clear' }),
    onTranscript: (role, text) => send({ type: 'transcript', role, text }),
    onEnd: (why) => { send({ type: 'end', reason: why }); setTimeout(() => ws.close(), 300) },
  })
  ws.on('message', (data, isBinary) => { if (isBinary) session.pushAudio(Buffer.from(data as Buffer)) })
  ws.on('close', () => session.close('visitor left'))
}

/* ---------- signed-in test call: the account's own agent, saved with transcript, recording and summary ---------- */
// The first message must be {type:'auth', token, agent}; the token never goes in the URL.
const FREE_CALL_SECONDS = 30
const TEST_CALLS_PER_DAY = Number(process.env.TEST_CALLS_PER_DAY || 20)
/** All free accounts together: a daily ceiling on free test calls, so mass sign-ups cannot drain the AI credits. */
const FREE_TEST_CALLS_PER_DAY = Number(process.env.FREE_TEST_CALLS_PER_DAY || 300)
function runTestCall(ws: ExoSocket) {
  const send = (o: object) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(o)) }
  const timer = setTimeout(() => ws.close(), 5000)
  ws.once('message', (data, isBinary) => {
    clearTimeout(timer)
    let m: any = {}
    if (!isBinary) m = parseObject(data)
    const userId = m.type === 'auth' && typeof m.token === 'string' ? verifyToken(m.token) : null
    if (!userId) { send({ type: 'end', reason: 'Sign in again to make a test call.' }); return ws.close() }
    const agent = q.get<AgentRow>('SELECT * FROM agents WHERE id = ? AND user_id = ?', String(m.agent ?? ''), userId)
    if (!agent) { send({ type: 'end', reason: 'Agent not found.' }); return ws.close() }
    // Two separate engines, never mixed: Gemini Live agents use only Gemini; Sarvam agents use only Sarvam.
    const gemini = agent.engine === 'gemini', cartesia = agent.engine === 'cartesia', deepgram = agent.engine === 'deepgram'
    if (deepgram && !config.deepgram.apiKey) { send({ type: 'end', reason: 'Deepgram is not set up on the server.' }); return ws.close() }
    if (cartesia && !config.cartesia.apiKey) { send({ type: 'end', reason: 'Cartesia is not set up on the server.' }); return ws.close() }
    if (gemini && !config.gemini.apiKey) { send({ type: 'end', reason: 'Gemini is not set up on the server.' }); return ws.close() }
    if (!gemini && !cartesia && !deepgram && !sarvamEnabled()) { send({ type: 'end', reason: 'Sarvam voice is not set up on the server.' }); return ws.close() }
    // Protects AI credits: a daily cap on browser test calls per account.
    const today = q.get<{ n: number }>("SELECT COUNT(*) n FROM calls WHERE user_id = ? AND provider = 'web' AND created_at >= datetime('now', '-1 day')", userId)?.n ?? 0
    if (today >= TEST_CALLS_PER_DAY) { send({ type: 'end', reason: `Daily limit reached: ${TEST_CALLS_PER_DAY} test calls a day. Try again tomorrow.` }); return ws.close() }
    // Free accounts: 30-second test calls. Paid accounts: up to 10 minutes.
    const paid = isPaid(userId)
    if (!paid) {
      const freeToday = q.get<{ n: number }>("SELECT COUNT(*) n FROM calls c JOIN users u ON u.id = c.user_id WHERE c.provider = 'web' AND u.role != 'admin' AND (u.subscription = 'free' OR (u.paid_until IS NOT NULL AND u.paid_until < datetime('now'))) AND c.created_at >= datetime('now', '-1 day')")?.n ?? 0
      if (freeToday >= FREE_TEST_CALLS_PER_DAY) { console.warn('[live] free test-call ceiling reached'); send({ type: 'end', reason: 'Free test calls are busy right now. Try again later, or upgrade for priority.' }); return ws.close() }
    }
    const callId = uid('call')
    // inbound: the owner plays a customer ringing the business, to test the incoming-call agent before going live.
    const inbound = m.inbound === true
    q.run("INSERT INTO calls (id, user_id, agent_id, direction, to_number, provider, status) VALUES (?,?,?,?,?,?,?)", callId, userId, agent.id, inbound ? 'web-inbound' : 'web', 'Browser test', 'web', 'in-progress')
    const startedAt = Date.now()
    const limit = paid ? 600 : FREE_CALL_SECONDS
    send({ type: 'ready', agent: agent.name, callId, limit, engine: gemini ? 'gemini' : cartesia ? 'cartesia' : deepgram ? 'deepgram' : 'sarvam' })
    let done = false
    // Each agent runs on its own engine: Sarvam (Meera) or Gemini Live (Gunnybhai).
    const session = (gemini ? startGeminiLiveAgent : cartesia ? startCartesiaAgent : deepgram ? startDeepgramAgent : startLiveAgent)(agent, {
      rate: 16000, maxSeconds: limit, callId, inbound,
      onAudio: (pcm) => { if (ws.readyState === ws.OPEN) ws.send(pcm) },
      onClear: () => send({ type: 'clear' }),
      onTranscript: (role, text) => send({ type: 'transcript', role, text }),
      onEnd: (why) => {
        if (done) return
        done = true
        send({ type: 'end', reason: why, callId }); setTimeout(() => ws.close(), 300)
        void finishCall(callId, Math.round((Date.now() - startedAt) / 1000)).catch((e) => console.warn('[test] summary failed', e))
      },
    })
    ws.on('message', (d, bin) => { if (bin) session.pushAudio(Buffer.from(d as Buffer)) })
    ws.on('close', () => session.close('caller left'))
  })
}
