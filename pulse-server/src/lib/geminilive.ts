// Gemini Live voice agent: Gemini listens, thinks and speaks in one streaming connection (native audio), so it
// answers fast. Same shape as startLiveAgent (Sarvam): caller PCM in, agent PCM out at the session rate, with
// transcript, recording and the exact token cost written to the ledger when the call ends.
import WebSocket from 'ws'
import { config } from '../config.ts'
import { q } from '../db.ts'
import { recordingReady } from '../integrations/events.ts'
import { agentKit } from './agentkit.ts'
import { agentProfile, appendTurn, greetingFor, type AgentRow } from './calls.ts'
import type { LiveOptions } from './liveagent.ts'
import { createRecorder } from './recorder.ts'
import { addUsage } from './usage.ts'

const LIVE_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
/** Live model for Gemini agents. gemini-3.8-live answered fastest in our tests (about 1 s after the caller stops,
 *  against about 3.4 s for gemini-2.5-flash-native-audio). Change with GEMINI_AGENT_MODEL in .env. */
export const AGENT_MODEL = (process.env.GEMINI_AGENT_MODEL || 'gemini-3.8-live').trim()
/** Each live model family takes a different "no thinking" switch (or none at all). */
const thinkingFor = (m: string) => m.includes('2.5') ? { thinkingConfig: { thinkingBudget: 0 } } : /gemini-4|3\.1/.test(m) ? { thinkingConfig: { thinkingLevel: 'minimal' } } : {}

/** Gemini's prebuilt voices that suit an Indian sales call. */
export const GEMINI_VOICES = ['Puck', 'Charon', 'Fenrir', 'Orus', 'Kore', 'Aoede', 'Leda', 'Zephyr']
export const isGeminiVoice = (v?: string | null) => !!v && GEMINI_VOICES.includes(v)

/** Speaking style so a Gemini agent sounds like the Sarvam ones: an Indian caller, not an American assistant. */
const INDIAN_STYLE = `
Voice and style (important):
- You are an Indian person on a phone call. Speak with a natural Indian English accent and rhythm, warm and confident, like a good sales executive from India.
- Talk the way people in India really talk on calls: short sentences, simple words, friendly. Use common words like "ji", "achha", "haan", "bilkul", "theek hai", "sir", "ma'am" naturally, not in every line.
- If the caller speaks Hindi or Hinglish, reply in the same easy Hinglish (Hindi in Roman words mixed with English). If they speak another Indian language, follow them.
- Say numbers, prices and dates the Indian way: "five lakh", "twenty thousand rupees", "Saturday, 11 o'clock".
- Keep every reply to one or two short sentences, then let the caller talk. Never read lists. Never sound robotic.

Listening (important):
- Let the caller finish. If they asked a question, answer that exact question first, in plain words, before you say anything else.
- If you did not hear something clearly, ask them to repeat it ("Sorry ji, ek baar phir boliye?"). Never guess a number, name, date or place.
- Repeat back key details (name, date, time, budget) once to confirm them.`
const LANG_NAMES: Record<string, string> = { 'en-IN': 'Indian English (Hinglish is fine)', 'hi-IN': 'Hindi', 'ta-IN': 'Tamil', 'te-IN': 'Telugu', 'kn-IN': 'Kannada', 'ml-IN': 'Malayalam', 'mr-IN': 'Marathi', 'bn-IN': 'Bengali', 'gu-IN': 'Gujarati', 'pa-IN': 'Punjabi', 'od-IN': 'Odia' }
export const languageName = (code?: string) => LANG_NAMES[code ?? ''] ?? code ?? 'Indian English'

/** 24 kHz → 16 kHz (2 samples out per 3 in) or 8 kHz (1 per 3), keeping leftover samples between chunks. */
function resampler(rate: 8000 | 16000) {
  let rest: Buffer = Buffer.alloc(0)
  return (chunk: Buffer) => {
    const pcm = rest.length ? Buffer.concat([rest, chunk]) : chunk
    const groups = Math.floor(pcm.length / 6)
    rest = pcm.subarray(groups * 6)
    const out = Buffer.alloc(groups * (rate === 16000 ? 4 : 2))
    for (let g = 0; g < groups; g++) {
      const a = pcm.readInt16LE(g * 6), b = pcm.readInt16LE(g * 6 + 2), c = pcm.readInt16LE(g * 6 + 4)
      if (rate === 16000) { out.writeInt16LE(a, g * 4); out.writeInt16LE(Math.round((b + c) / 2), g * 4 + 2) }
      else out.writeInt16LE(Math.round((a + b + c) / 3), g * 2)
    }
    return out
  }
}

export function startGeminiLiveAgent(agent: AgentRow, opts: LiveOptions) {
  const kit = agentKit(agent, { inbound: opts.inbound, callId: opts.callId, canTransfer: opts.canTransfer })
  const voice = isGeminiVoice(agent.voice) ? agent.voice : config.geminiLive.voice
  const rec = opts.callId ? createRecorder(opts.rate) : null
  const toRate = resampler(opts.rate)
  const startedAt = Date.now()
  const used = { in: 0, out: 0, exact: false, callerBytes: 0, agentBytes: 0 }
  let closed = false, ready = false, callerSpoke = false
  let agentText = '', callerText = ''
  let playUntil = 0                    // when the agent audio already sent finishes playing on the caller's side
  let transferAt: ReturnType<typeof setTimeout> | null = null
  let early: Buffer[] = []   // caller audio that arrives before the connection is ready

  const flushCaller = () => { const t = callerText.trim(); callerText = ''; if (!t) return; if (opts.callId) appendTurn(opts.callId, { role: 'caller', text: t }); opts.onTranscript?.('caller', t) }
  const flushAgent = () => { const t = agentText.trim(); agentText = ''; if (!t) return; if (opts.callId) appendTurn(opts.callId, { role: 'agent', text: t }); opts.onTranscript?.('agent', t) }

  const live = new WebSocket(`${LIVE_URL}?key=${encodeURIComponent(config.gemini.apiKey)}`)
  const send = (m: object) => { if (live.readyState === WebSocket.OPEN) live.send(JSON.stringify(m)) }
  const sendAudio = (pcm: Buffer) => send({ realtimeInput: { audio: { data: pcm.toString('base64'), mimeType: `audio/pcm;rate=${opts.rate}` } } })

  const finish = (why: string) => {
    if (closed) return
    closed = true
    clearTimeout(limit)
    if (transferAt) clearTimeout(transferAt)
    flushCaller(); flushAgent()
    try { live.close() } catch { /* closed */ }
    console.log('[gemini-live] ended', opts.callId ?? 'demo', why)
    if (opts.callId) {
      // Gemini Live bills audio tokens (about 25 a second each way); exact counts when Gemini reported them.
      const estIn = Math.round((used.callerBytes / 2 / opts.rate) * 25), estOut = Math.round((used.agentBytes / 2 / opts.rate) * 25)
      addUsage({ callId: opts.callId, kind: 'live', provider: 'gemini', units: used.exact ? used.in : estIn, unitsOut: used.exact ? used.out : estOut, exact: used.exact })
      q.run("UPDATE calls SET engines = 'gemini-live' WHERE id = ?", opts.callId)
      try { if (rec?.save(opts.callId)) { q.run('UPDATE calls SET recording = 1 WHERE id = ?', opts.callId); recordingReady(opts.callId) } } catch (e) { console.warn('[gemini-live] could not save recording:', (e as Error).message) }
    }
    opts.onEnd(why)
  }
  const limit = setTimeout(() => finish('time limit'), (opts.maxSeconds ?? config.geminiLive.maxCallSeconds) * 1000)

  live.on('open', () => send({
    setup: {
      model: `models/${AGENT_MODEL}`,
      generationConfig: { responseModalities: ['AUDIO'], ...thinkingFor(AGENT_MODEL), speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
      systemInstruction: { parts: [{ text: `${kit.prompt}${opts.inbound ? '\n- When the call is over, say goodbye and then call end_call.' : ''}\n${INDIAN_STYLE}\n\n- Speak at a brisk, lively pace, a little faster than normal, with no long pauses between words.

Main language for this call: ${languageName(agent.language)}. Start in it; switch only if the caller does.` }] },
      tools: [{ functionDeclarations: [{ name: 'end_call', description: 'Hang up the call after saying goodbye.' }, ...kit.tools] }],
      // Let the caller finish their sentence (a short thinking pause does not cut them off), then reply.
      realtimeInputConfig: { automaticActivityDetection: { startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH', endOfSpeechSensitivity: 'END_SENSITIVITY_LOW', prefixPaddingMs: 150, silenceDurationMs: 550 } },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    },
  }))

  live.on('message', (data) => {
    let m: any
    try { m = JSON.parse(String(data)) } catch { return }
    if (m.setupComplete) {
      ready = true
      const greeting = kit.greeting
      send({ clientContent: { turns: [{ role: 'user', parts: [{ text: `The call has just connected. Greet the person now, in your Indian style, by saying: "${greeting}"` }] }], turnComplete: true } })
      for (const pcm of early) sendAudio(pcm)
      early = []
      return
    }
    if (m.usageMetadata) {
      used.exact = true
      used.in += m.usageMetadata.promptTokenCount ?? 0
      used.out += m.usageMetadata.responseTokenCount ?? m.usageMetadata.candidatesTokenCount ?? 0
    }
    const sc = m.serverContent
    if (sc) {
      if (sc.interrupted) { rec?.clear(); opts.onClear(); flushAgent(); playUntil = 0 }
      for (const p of sc.modelTurn?.parts ?? []) {
        if (!p.inlineData?.data) continue
        if (callerText) flushCaller()
        const pcm = toRate(Buffer.from(p.inlineData.data, 'base64'))
        if (pcm.length) { used.agentBytes += pcm.length; playUntil = Math.max(playUntil, Date.now()) + (pcm.length / 2 / opts.rate) * 1000; rec?.agent(pcm); opts.onAudio(pcm) }
      }
      if (sc.inputTranscription?.text) { if (agentText) flushAgent(); callerText += sc.inputTranscription.text; callerSpoke = true }
      if (sc.outputTranscription?.text) agentText += sc.outputTranscription.text
      if (sc.turnComplete) { flushAgent(); if (wantTransfer) scheduleTransfer(300) }
    }
    const calls: { id: string; name: string; args?: Record<string, unknown> }[] = m.toolCall?.functionCalls ?? []
    const work = calls.filter((f) => f.name !== 'end_call')
    if (work.length) {
      void (async () => {
        // Tools may look outside (the business's Google Calendar), so their answers are awaited before replying.
        const responses = await Promise.all(work.map(async (f) => ({ id: f.id, name: f.name, response: await Promise.resolve(kit.runTool(f.name, f.args ?? {}, opts.callId ?? null)).catch(() => ({ error: 'The tool failed. Apologise and offer a callback.' } as Record<string, unknown>)) })))
        if (closed) return
        send({ toolResponse: { functionResponses: responses } })
        // Hand-over to a person: wait for the agent's last words to finish playing, then let the phone line take the call.
        if (responses.some((r) => r.response.transfer === true)) { wantTransfer = true; scheduleTransfer(6000) }
      })()
    }
    const end = calls.find((f) => f.name === 'end_call')
    if (end && !callerSpoke && Date.now() - startedAt < 20000) {
      send({ toolResponse: { functionResponses: [{ id: end.id, name: 'end_call', response: { result: 'Not yet: the caller has not answered. Keep listening.' } }] } })
    } else if (end) {
      flushAgent()
      setTimeout(() => finish('agent ended the call'), 2500)   // let the goodbye finish playing
    }
  })
  let wantTransfer = false
  function scheduleTransfer(extra: number) {
    if (transferAt) clearTimeout(transferAt)
    transferAt = setTimeout(() => {
      if (closed) return
      flushAgent()
      void Promise.resolve(opts.onTransfer?.()).catch(() => {}).finally(() => finish('transferred to a person'))
    }, Math.max(0, playUntil - Date.now()) + extra)
  }
  live.on('close', (code, reason) => { if (!closed) { console.warn('[gemini-live] closed', code, String(reason).slice(0, 160)); finish('ai disconnected') } })
  live.on('error', (e) => console.warn('[gemini-live] connection error:', e.message))

  return {
    /** Caller audio: 16-bit mono PCM at the session rate. */
    pushAudio(pcm: Buffer) {
      if (closed) return
      rec?.caller(pcm)
      used.callerBytes += pcm.length
      if (ready) sendAudio(pcm)
      else if (early.length < 50) early.push(pcm)
    },
    close: (why = 'closed') => finish(why),
  }
}
