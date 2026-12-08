// Cartesia voice agent: Cartesia listens (Ink), thinks (its managed model) and speaks (Sonic) in one streaming
// connection. Same shape as startLiveAgent (Sarvam) and startGeminiLiveAgent: caller PCM in, agent PCM out at the
// session rate, with transcript, recording and cost written when the call ends. Only Cartesia runs these calls.
// The API key stays on the server: it is used only here, in server-to-server requests, never sent to the browser.
import WebSocket from 'ws'
import { config } from '../config.ts'
import { q } from '../db.ts'
import { recordingReady } from '../integrations/events.ts'
import { agentKit, type ToolDecl } from './agentkit.ts'
import { appendTurn, type AgentRow } from './calls.ts'
import type { LiveOptions } from './liveagent.ts'
import { createRecorder } from './recorder.ts'
import { addUsage } from './usage.ts'

const API = 'https://api.cartesia.ai'
const VERSION = '2026-08-14'
const headers = () => ({ Authorization: `Bearer ${config.cartesia.apiKey}`, 'Cartesia-Version': VERSION, 'Content-Type': 'application/json' })

/** Cartesia Sonic voices with Indian accents (the first is the default). Any voice ID from Cartesia's voice library can be pasted in the agent editor. Override the default with CARTESIA_VOICE in .env. */
export const CARTESIA_VOICES: [string, string, string][] = [
  ['4459a9a5-69d6-4680-b970-e13dc51845b6', 'Siya', 'Warm female'], ['32b0f12b-67c3-421d-8850-b46c019ced91', 'Anika', 'Bright female'], ['a81fccdc-5595-4dfc-ae76-4de6a515b8a2', 'Meera', 'Calm female'], ['47f3bbb1-e98f-4e0c-92c5-5f0325e1e206', 'Neha', 'Friendly female'], ['cb9c954d-bcaa-43ed-82bf-aeb5e88a3cb5', 'Kabir', 'Confident male'], ['4877b818-c7fe-4c89-b1cf-eadf8e23da72', 'Rohan', 'Relaxed male'], ['4cd9f881-58f7-4969-876a-00983214c362', 'Varun', 'Clear male'], ['910fb75e-1d20-4840-ac63-ac6b26a71bdc', 'Dev', 'Young male'],
]
export const isCartesiaVoice = (v?: string | null) => !!v && /^[0-9a-f-]{36}$/i.test(v)
export const cartesiaEnabled = () => Boolean(config.cartesia.apiKey)

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, { method, headers: headers(), body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000) })
  const text = await res.text()
  if (!res.ok) throw new Error(`Cartesia ${method} ${path} ${res.status}: ${text.slice(0, 200)}`)
  return (text ? JSON.parse(text) : {}) as T
}

/** Gemini-style tool parameters (type: 'OBJECT', 'STRING') to plain JSON Schema (type: 'object', 'string'). */
function toJsonSchema(s: any): any {
  if (Array.isArray(s)) return s.map(toJsonSchema)
  if (!s || typeof s !== 'object') return s
  const out: any = {}
  for (const [k, v] of Object.entries(s)) out[k] = k === 'type' && typeof v === 'string' ? v.toLowerCase() : (k === 'properties' || k === 'items' || typeof v === 'object') ? toJsonSchema(v) : v
  return out
}

/** Each booking tool is registered with Cartesia once (and again if its definition changes). */
async function toolIds(tools: ToolDecl[]): Promise<{ id: string }[]> {
  const ids: { id: string }[] = []
  for (const t of tools) {
    const def = { type: 'client', name: t.name, description: t.description, pre_tool_speech: 'auto', execution_mode: 'immediate', expects_response: true, parameters: toJsonSchema(t.parameters ?? { type: 'object', properties: {} }) }
    const spec = JSON.stringify(def)
    const saved = q.get<{ tool_id: string; spec: string }>('SELECT tool_id, spec FROM cartesia_tools WHERE name = ?', t.name)
    if (saved?.spec === spec) { ids.push({ id: saved.tool_id }); continue }
    try {
      const r = await api<{ id: string }>('POST', '/v1/agents/tools', def)
      q.run('INSERT INTO cartesia_tools (name, tool_id, spec) VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET tool_id = excluded.tool_id, spec = excluded.spec', t.name, r.id, spec)
      ids.push({ id: r.id })
    } catch (e) { console.warn('[cartesia] tool not registered:', t.name, (e as Error).message) }
  }
  return ids
}

/** The Pulse agent's saved settings, copied to its Cartesia agent at the start of every call, so saved changes always apply. */
let speedOk = true   // turned off if Cartesia rejects the speed field
async function syncAgent(agent: AgentRow, prompt: string, greeting: string, tools: ToolDecl[]): Promise<string> {
  try { return await syncAgentOnce(agent, prompt, greeting, tools) }
  catch (e) { if (speedOk && / 4(00|22):/.test((e as Error).message)) { console.warn('[cartesia] speed not accepted, using normal speed:', (e as Error).message.slice(0, 160)); speedOk = false; return syncAgentOnce(agent, prompt, greeting, tools) } throw e }
}
async function syncAgentOnce(agent: AgentRow, prompt: string, greeting: string, tools: ToolDecl[]) {
  const cfg = {
    instructions: prompt,
    initial_message: greeting,
    initial_message_interruptions: 'ignore',
    model: { id: config.cartesia.model },
    language: { primary: (agent.language || 'en-IN').split('-')[0] },
    audio: { output: { voice_id: isCartesiaVoice(agent.voice) ? agent.voice : (config.cartesia.voice || CARTESIA_VOICES[0][0]), ...(speedOk ? { speed: Math.min(1.5, Math.max(0.6, config.cartesia.speed)) } : {}) } },
    tools: await toolIds(tools),
    system_tools: { end_call: { description: 'Hang up after saying goodbye, when the conversation is complete.', pre_tool_speech: 'off' } },
    timezone: config.calling.timezone,
  }
  const name = `Pulse ${agent.name}`.slice(0, 64)
  if (agent.cartesia_agent_id) {
    try { await api('PATCH', `/v1/agents/${agent.cartesia_agent_id}`, { name, config: cfg }); return agent.cartesia_agent_id }
    catch (e) { if (!/ 404:/.test((e as Error).message)) throw e }   // deleted on Cartesia's side: make a new one
  }
  const r = await api<{ id: string }>('POST', '/v1/agents', { name, config: cfg })
  q.run('UPDATE agents SET cartesia_agent_id = ? WHERE id = ?', r.id, agent.id)
  return r.id
}

/** 8 kHz ⇄ 16 kHz for phone calls: Cartesia gets 16 kHz PCM either way. */
const up = (pcm: Buffer) => { const n = pcm.length >> 1, out = Buffer.alloc(n * 4); for (let i = 0; i < n; i++) { const a = pcm.readInt16LE(i * 2), b = i + 1 < n ? pcm.readInt16LE(i * 2 + 2) : a; out.writeInt16LE(a, i * 4); out.writeInt16LE((a + b) >> 1, i * 4 + 2) } return out }
const down = (pcm: Buffer) => { const n = pcm.length >> 2, out = Buffer.alloc(n * 2); for (let i = 0; i < n; i++) out.writeInt16LE((pcm.readInt16LE(i * 4) + pcm.readInt16LE(i * 4 + 2)) >> 1, i * 2); return out }

export function startCartesiaAgent(agent: AgentRow, opts: LiveOptions) {
  const kit = agentKit(agent, { inbound: opts.inbound, callId: opts.callId, canTransfer: opts.canTransfer })
  const rec = opts.callId ? createRecorder(opts.rate) : null
  const startedAt = Date.now()
  let closed = false, ready = false
  let live: WebSocket | null = null
  let early: Buffer[] = []
  let carry: Buffer = Buffer.alloc(0)  // odd bytes left over between agent audio chunks
  let playUntil = 0
  let transferAt: ReturnType<typeof setTimeout> | null = null
  const turns = new Map<string, { role: string; text: string }>()

  const say = (role: 'agent' | 'caller', text: string) => { const t = text.trim(); if (!t) return; if (opts.callId) appendTurn(opts.callId, { role, text: t }); opts.onTranscript?.(role, t) }
  const send = (m: object) => { if (live?.readyState === WebSocket.OPEN) live.send(JSON.stringify(m)) }
  const sendAudio = (pcm: Buffer) => send({ type: 'audio_input', audio: (opts.rate === 8000 ? up(pcm) : pcm).toString('base64') })

  const finish = (why: string) => {
    if (closed) return
    closed = true
    clearTimeout(limit)
    if (transferAt) clearTimeout(transferAt)
    for (const t of turns.values()) say(t.role === 'user' ? 'caller' : 'agent', t.text)
    turns.clear()
    try { live?.close() } catch { /* closed */ }
    console.log('[cartesia] ended', opts.callId ?? 'demo', why)
    if (opts.callId) {
      addUsage({ callId: opts.callId, kind: 'live', provider: 'cartesia', units: Math.round((Date.now() - startedAt) / 1000) })
      q.run("UPDATE calls SET engines = 'cartesia' WHERE id = ?", opts.callId)
      try { if (rec?.save(opts.callId)) { q.run('UPDATE calls SET recording = 1 WHERE id = ?', opts.callId); recordingReady(opts.callId) } } catch (e) { console.warn('[cartesia] could not save recording:', (e as Error).message) }
    }
    opts.onEnd(why)
  }
  const limit = setTimeout(() => finish('time limit'), (opts.maxSeconds ?? config.geminiLive.maxCallSeconds) * 1000)

  let wantTransfer = false
  const scheduleTransfer = (extra: number) => {
    if (transferAt) clearTimeout(transferAt)
    transferAt = setTimeout(() => { if (!closed) void Promise.resolve(opts.onTransfer?.()).catch(() => {}).finally(() => finish('transferred to a person')) }, Math.max(0, playUntil - Date.now()) + extra)
  }

  void (async () => {
    let agentId: string
    try { agentId = await syncAgent(agent, `${kit.prompt}\n- When the call is over, say goodbye and then end the call.`, kit.greeting, kit.tools) }
    catch (e) { console.warn('[cartesia] could not prepare the agent:', (e as Error).message); return finish('ai unavailable') }
    if (closed) return
    live = new WebSocket(`wss://api.cartesia.ai/v1/agents/websocket/${agentId}?cartesia_version=${VERSION}`, { headers: { 'X-API-Key': config.cartesia.apiKey, 'Cartesia-Version': VERSION } })
    live.on('open', () => send({ type: 'session_create', audio: { input_format: 'pcm_16000', continuous_input: true } }))
    live.on('message', (data) => {
      let m: any
      try { m = JSON.parse(String(data)) } catch { return }
      switch (m.type) {
        case 'session_ready':
          ready = true
          for (const pcm of early) sendAudio(pcm)
          early = []
          break
        case 'audio_output': {
          let pcm: Buffer = Buffer.concat([carry, Buffer.from(m.audio ?? '', 'base64')])
          const even = pcm.length - (pcm.length % (opts.rate === 8000 ? 4 : 2))
          carry = pcm.subarray(even); pcm = pcm.subarray(0, even)
          if (opts.rate === 8000) pcm = down(pcm)
          if (pcm.length) { playUntil = Math.max(playUntil, Date.now()) + (pcm.length / 2 / opts.rate) * 1000; rec?.agent(pcm); opts.onAudio(pcm) }
          break
        }
        case 'audio_output_clear':
          carry = Buffer.alloc(0); playUntil = 0; rec?.clear(); opts.onClear()
          break
        case 'turn_started':
          turns.set(String(m.turn), { role: m.role, text: '' })
          break
        case 'turn_output_text_delta': {
          const t = turns.get(String(m.turn)) ?? { role: m.role ?? 'agent', text: '' }
          t.text += m.text ?? m.delta ?? ''
          turns.set(String(m.turn), t)
          break
        }
        case 'turn_ended': {
          const t = turns.get(String(m.turn))
          turns.delete(String(m.turn))
          const text = m.text ?? t?.text ?? ''
          say((m.role ?? t?.role) === 'user' ? 'caller' : 'agent', text)
          if (wantTransfer && (m.role ?? t?.role) !== 'user') scheduleTransfer(300)
          break
        }
        case 'client_tool_call':
          void (async () => {
            const res = await Promise.resolve(kit.runTool(m.tool_name, m.parameters ?? {}, opts.callId ?? null)).catch(() => ({ error: 'The tool failed. Apologise and offer a callback.' } as Record<string, unknown>))
            if (closed) return
            if (m.expects_response !== false) send({ type: 'client_tool_result', tool_call_id: m.tool_call_id, result: JSON.stringify(res).slice(0, 16000), is_error: 'error' in res })
            if ((res as Record<string, unknown>).transfer === true) { wantTransfer = true; scheduleTransfer(6000) }
          })()
          break
        case 'error':
          console.warn('[cartesia] error:', String(m.message ?? m.title ?? '').slice(0, 160))
          break
      }
    })
    live.on('close', (code, reason) => { if (!closed) { console.log('[cartesia] connection closed', code, String(reason).slice(0, 160)); finish(code === 1000 ? 'agent ended the call' : 'ai disconnected') } })
    live.on('error', (e) => console.warn('[cartesia] connection error:', e.message))
  })()

  return {
    /** Caller audio: 16-bit mono PCM at the session rate. */
    pushAudio(pcm: Buffer) {
      if (closed) return
      rec?.caller(pcm)
      if (ready) sendAudio(pcm)
      else if (early.length < 80) early.push(pcm)
    },
    close: (why = 'closed') => finish(why),
  }
}
