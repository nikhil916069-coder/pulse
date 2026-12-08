// Deepgram voice agent: Deepgram listens (Flux/Nova), thinks (a Deepgram-managed model) and speaks (Aura) in one
// streaming connection. Same shape as startLiveAgent (Sarvam), startGeminiLiveAgent and startCartesiaAgent: caller PCM
// in, agent PCM out at the session rate, with transcript, recording and cost written when the call ends.
// Only Deepgram runs these calls. The API key stays on the server: it is used only here, never sent to the browser.
import WebSocket from 'ws'
import { config } from '../config.ts'
import { q } from '../db.ts'
import { recordingReady } from '../integrations/events.ts'
import { agentKit } from './agentkit.ts'
import { appendTurn, type AgentRow } from './calls.ts'
import type { LiveOptions } from './liveagent.ts'
import { createRecorder } from './recorder.ts'
import { addUsage } from './usage.ts'

const URL = 'wss://agent.deepgram.com/v1/agent/converse'

/** Deepgram Aura-2 voices (the first is the default). Any Aura model name can be pasted in the agent editor. Override the default with DEEPGRAM_VOICE in .env. */
export const DEEPGRAM_VOICES: [string, string, string][] = [
  ['aura-2-thalia-en', 'Thalia', 'Clear female'], ['aura-2-andromeda-en', 'Andromeda', 'Casual female'], ['aura-2-helena-en', 'Helena', 'Caring female'], ['aura-2-asteria-en', 'Asteria', 'Bright female'],
  ['aura-2-apollo-en', 'Apollo', 'Confident male'], ['aura-2-arcas-en', 'Arcas', 'Natural male'], ['aura-2-orion-en', 'Orion', 'Calm male'], ['aura-2-zeus-en', 'Zeus', 'Deep male'],
]
export const isDeepgramVoice = (v?: string | null) => !!v && /^aura-/i.test(v)
export const deepgramEnabled = () => Boolean(config.deepgram.apiKey)

/** Gemini-style tool parameters (type: 'OBJECT', 'STRING') to plain JSON Schema (type: 'object', 'string'). */
function toJsonSchema(s: any): any {
  if (Array.isArray(s)) return s.map(toJsonSchema)
  if (!s || typeof s !== 'object') return s
  const out: any = {}
  for (const [k, v] of Object.entries(s)) out[k] = k === 'type' && typeof v === 'string' ? v.toLowerCase() : typeof v === 'object' ? toJsonSchema(v) : v
  return out
}

export function startDeepgramAgent(agent: AgentRow, opts: LiveOptions) {
  const kit = agentKit(agent, { inbound: opts.inbound, callId: opts.callId, canTransfer: opts.canTransfer })
  const rec = opts.callId ? createRecorder(opts.rate) : null
  const startedAt = Date.now()
  let closed = false, ready = false
  let early: Buffer[] = []
  let carry: Buffer = Buffer.alloc(0)
  let playUntil = 0
  let transferAt: ReturnType<typeof setTimeout> | null = null
  let wantTransfer = false, wantHangup = false

  const say = (role: 'agent' | 'caller', text: string) => { const t = text.trim(); if (!t) return; if (opts.callId) appendTurn(opts.callId, { role, text: t }); opts.onTranscript?.(role, t) }
  const live = new WebSocket(URL, { headers: { Authorization: `Token ${config.deepgram.apiKey}` } })
  const send = (m: object) => { if (live.readyState === WebSocket.OPEN) live.send(JSON.stringify(m)) }

  const finish = (why: string) => {
    if (closed) return
    closed = true
    clearTimeout(limit); clearInterval(keepAlive)
    if (transferAt) clearTimeout(transferAt)
    try { live.close() } catch { /* closed */ }
    console.log('[deepgram] ended', opts.callId ?? 'demo', why)
    if (opts.callId) {
      addUsage({ callId: opts.callId, kind: 'live', provider: 'deepgram', units: Math.round((Date.now() - startedAt) / 1000) })
      q.run("UPDATE calls SET engines = 'deepgram' WHERE id = ?", opts.callId)
      try { if (rec?.save(opts.callId)) { q.run('UPDATE calls SET recording = 1 WHERE id = ?', opts.callId); recordingReady(opts.callId) } } catch (e) { console.warn('[deepgram] could not save recording:', (e as Error).message) }
    }
    opts.onEnd(why)
  }
  const limit = setTimeout(() => finish('time limit'), (opts.maxSeconds ?? config.geminiLive.maxCallSeconds) * 1000)
  const keepAlive = setInterval(() => send({ type: 'KeepAlive' }), 8000)

  const afterSpeech = (extra: number, fn: () => void) => {
    if (transferAt) clearTimeout(transferAt)
    transferAt = setTimeout(() => { if (!closed) fn() }, Math.max(0, playUntil - Date.now()) + extra)
  }
  const doTransfer = () => void Promise.resolve(opts.onTransfer?.()).catch(() => {}).finally(() => finish('transferred to a person'))

  const functions = [
    ...kit.tools.map(t => ({ name: t.name, description: t.description, parameters: toJsonSchema(t.parameters ?? { type: 'object', properties: {} }) })),
    { name: 'end_call', description: 'Hang up after saying goodbye, when the conversation is complete.', parameters: { type: 'object', properties: {} } },
  ]
  const lang = (agent.language || 'en-IN').split('-')[0]

  live.on('open', () => send({
    type: 'Settings',
    audio: { input: { encoding: 'linear16', sample_rate: opts.rate }, output: { encoding: 'linear16', sample_rate: opts.rate, container: 'none' } },
    agent: {
      listen: { provider: { type: 'deepgram', model: config.deepgram.listenModel, language: lang === 'en' ? 'en' : 'multi' } },
      think: { provider: { type: config.deepgram.thinkProvider, model: config.deepgram.thinkModel }, prompt: `${kit.prompt}\n- When the call is over, say goodbye and then call end_call.`.slice(0, 24000), functions },
      speak: { provider: { type: 'deepgram', speed: Math.min(1.5, Math.max(0.7, config.deepgram.speed)), model: isDeepgramVoice(agent.voice) ? agent.voice : (config.deepgram.voice || DEEPGRAM_VOICES[0][0]) } },
      greeting: kit.greeting,
    },
  }))

  live.on('message', (data, isBinary) => {
    if (isBinary) {
      let pcm: Buffer = Buffer.concat([carry, data as Buffer])
      const even = pcm.length - (pcm.length % 2)
      carry = pcm.subarray(even); pcm = pcm.subarray(0, even)
      if (pcm.length) { playUntil = Math.max(playUntil, Date.now()) + (pcm.length / 2 / opts.rate) * 1000; rec?.agent(pcm); opts.onAudio(pcm) }
      return
    }
    let m: any
    try { m = JSON.parse(String(data)) } catch { return }
    switch (m.type) {
      case 'SettingsApplied':
        ready = true
        for (const pcm of early) live.send(pcm)
        early = []
        break
      case 'UserStartedSpeaking':
        carry = Buffer.alloc(0); playUntil = 0; rec?.clear(); opts.onClear()
        break
      case 'ConversationText':
        say(m.role === 'user' ? 'caller' : 'agent', String(m.content ?? ''))
        break
      case 'AgentAudioDone':
        if (wantHangup) afterSpeech(400, () => finish('agent ended the call'))
        else if (wantTransfer) afterSpeech(300, doTransfer)
        break
      case 'FunctionCallRequest':
        for (const f of m.functions ?? []) {
          if (f.client_side === false) continue
          void (async () => {
            if (f.name === 'end_call') { wantHangup = true; send({ type: 'FunctionCallResponse', id: f.id, name: f.name, content: '{"ok":true}' }); afterSpeech(1500, () => finish('agent ended the call')); return }
            let args: Record<string, unknown> = {}
            try { args = typeof f.arguments === 'string' ? JSON.parse(f.arguments || '{}') : (f.arguments ?? {}) } catch { /* bad args */ }
            const res = await Promise.resolve(kit.runTool(f.name, args, opts.callId ?? null)).catch(() => ({ error: 'The tool failed. Apologise and offer a callback.' } as Record<string, unknown>))
            if (closed) return
            send({ type: 'FunctionCallResponse', id: f.id, name: f.name, content: JSON.stringify(res).slice(0, 16000) })
            if ((res as Record<string, unknown>).transfer === true) { wantTransfer = true; afterSpeech(6000, doTransfer) }
          })()
        }
        break
      case 'Error':
        console.warn('[deepgram] error:', String(m.code ?? ''), String(m.description ?? m.message ?? '').slice(0, 200))
        break
      case 'Warning':
        console.warn('[deepgram] warning:', String(m.description ?? '').slice(0, 200))
        break
    }
  })
  live.on('unexpected-response', (_req, res) => { console.warn('[deepgram] connection refused', res.statusCode); finish('ai unavailable') })
  live.on('close', (code, reason) => { if (!closed) { console.log('[deepgram] connection closed', code, String(reason).slice(0, 160)); finish(code === 1000 ? 'agent ended the call' : 'ai disconnected') } })
  live.on('error', (e) => console.warn('[deepgram] connection error:', e.message))

  return {
    /** Caller audio: 16-bit mono PCM at the session rate. */
    pushAudio(pcm: Buffer) {
      if (closed) return
      rec?.caller(pcm)
      if (ready) { if (live.readyState === WebSocket.OPEN) live.send(pcm) }
      else if (early.length < 80) early.push(pcm)
    },
    close: (why = 'closed') => finish(why),
  }
}
