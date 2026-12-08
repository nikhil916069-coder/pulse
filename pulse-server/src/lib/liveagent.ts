// Live voice agent built on Sarvam's streaming APIs, the same way Sarvam's own test agent works:
//   caller audio ──► Sarvam realtime speech-to-text (WebSocket, built-in voice detection)
//                ──► Gemini reply, streamed sentence by sentence
//                ──► Sarvam streaming text-to-speech (WebSocket, bulbul) ──► caller
// The caller can interrupt: when Sarvam hears them start speaking, the agent's audio stops at once.
// Used by phone streams (Exotel / Twilio, 8 kHz) and the website's "Talk to Meera" demo (16 kHz).
import WebSocket from 'ws'
import { config } from '../config.ts'
import { agentProfile, appendTurn, greetingFor, type AgentRow } from './calls.ts'
/** The conversation in turn form (kept for clean roll-back when a reply is interrupted). */
type GeminiContent = { role: 'user' | 'model'; parts: { text?: string }[] }
import { agentKit } from './agentkit.ts'
import { sarvamChatStream, sarvamLang, toOpenAiTools, type ChatMsg } from './sarvam.ts'
import type { Turn } from './claude.ts'
import { createRecorder } from './recorder.ts'
import { addUsage, tokens } from './usage.ts'
import { q } from '../db.ts'
import { recordingReady } from '../integrations/events.ts'

const END_TOKEN = /\[\s*END\s*\]/g
type TurnState = { ended: boolean; said: string; transfer: boolean }
const STT_URL = 'wss://api.sarvam.ai/speech-to-text-realtime/ws'
const TTS_URL = 'wss://api.sarvam.ai/text-to-speech/ws'
const SUPPORTED = new Set(['en-IN', 'hi-IN', 'bn-IN', 'ta-IN', 'te-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'gu-IN', 'pa-IN', 'od-IN'])

export const SPEAKERS = new Set(['priya', 'neha', 'pooja', 'kavya', 'ritu', 'shreya', 'rahul', 'rohan', 'amit', 'aditya', 'dev', 'kabir'])

export type LiveEvents = {
  /** 16-bit mono PCM at the session's sample rate, ready to play. */
  onAudio: (pcm: Buffer) => void
  /** Stop playing whatever audio is queued (the caller interrupted). */
  onClear: () => void
  onTranscript?: (role: 'agent' | 'caller', text: string) => void
  onEnd: (why: string) => void
  /** Hand the call to a person (inbound calls on a line that can transfer). Resolves once the phone line has taken over. */
  onTransfer?: () => Promise<unknown> | void
}
/** Options every live engine takes. inbound: the caller rang the business; canTransfer: the line can hand the call to a person. */
export type LiveOptions = { rate: 8000 | 16000; callId?: string; maxSeconds?: number; inbound?: boolean; canTransfer?: boolean } & LiveEvents

/** Sarvam voice agent: Sarvam speech-to-text, Sarvam 105B for replies, Sarvam Bulbul voice. Sarvam only, nothing else. */
export function startLiveAgent(agent: AgentRow, opts: LiveOptions) {
  const key = config.sarvam.apiKey
  const profile = agentProfile(agent)
  const kit = agentKit(agent, { inbound: opts.inbound, callId: opts.callId, canTransfer: opts.canTransfer })
  // Sarvam ends a call with a text token (Gemini has an end_call tool instead).
  const prompt = opts.inbound ? `${kit.prompt}
- When the call is over, finish your goodbye with the exact token [END].` : kit.prompt
  const history: Turn[] = []
  const contents: GeminiContent[] = []   // the conversation turn by turn
  const msgs: ChatMsg[] = [{ role: 'system', content: prompt }]   // the same conversation for Sarvam's chat model
  const openAiTools = toOpenAiTools(kit.tools)
  let language = SUPPORTED.has(sarvamLang(agent.language)) ? sarvamLang(agent.language) : 'en-IN'
  let closed = false
  let replyId = 0                 // bumps when a new reply starts or the caller interrupts; stale audio is dropped
  let speakingUntil = 0           // when the agent's queued audio finishes playing
  // The opening line is always said in full: a "Hello?" as the person picks up must not cut it off.
  let greeting = true
  let abort: AbortController | null = null
  let tts: WebSocket | null = null
  const t0 = new Map<number, number>()
  // The agent's own voice when it is a Sarvam bulbul:v3 speaker, otherwise the server default.
  const voice = SPEAKERS.has(agent.voice?.toLowerCase()) ? agent.voice.toLowerCase() : config.sarvam.speaker.toLowerCase()
  const rec = opts.callId ? createRecorder(opts.rate) : null
  // Usage for the cost ledger: caller audio sent to speech-to-text, characters spoken, model tokens.
  const tok = () => ({ in: 0, out: 0, exact: true })
  const used = { sttBytes: 0, ttsChars: 0, sarvam: tok() }
  /** Adds one reply's tokens: the provider's own count when it sent one, otherwise an estimate. */
  const addTok = (t: { in: number; out: number; exact: boolean }, got: { in: number; out: number; exact: boolean } | null, estIn: number, estOut: number) => {
    if (got) { t.in += got.in; t.out += got.out } else { t.in += estIn; t.out += estOut; t.exact = false }
  }
  const chars = (v: unknown) => JSON.stringify(v).length

  const record = (role: 'agent' | 'caller', text: string) => {
    history.push({ role, text })
    contents.push({ role: role === 'caller' ? 'user' : 'model', parts: [{ text }] })
    msgs.push({ role: role === 'caller' ? 'user' : 'assistant', content: text })
    if (opts.callId) appendTurn(opts.callId, { role, text })
    opts.onTranscript?.(role, text)
  }

  /* ---------- speech-to-text ---------- */
  const sttParams = new URLSearchParams({
    language_code: 'auto', model: 'saaras:v4', stream_type: 'fast', endpointing: 'vad',
    sample_rate: String(opts.rate), encoding: 'linear16', silence_duration_ms: '450', min_speech_duration_ms: '200',
  })
  const stt = new WebSocket(`${STT_URL}?${sttParams}`, { headers: { 'api-subscription-key': key } })
  let pendingIn = Buffer.alloc(0)
  const FRAME = opts.rate / 10 * 2 // 100 ms of audio
  stt.on('message', (raw) => {
    let m: any
    try { m = JSON.parse(String(raw)) } catch { return }
    if (m.event === 'vad.speech_start') {
      warm()
      if (!greeting && (Date.now() < speakingUntil || abort)) interrupt()
    } else if (m.event === 'transcript.final') {
      const text = String(m.text ?? m.transcript ?? '').trim()
      if (m.language && SUPPORTED.has(m.language)) language = m.language
      // During the opening line, what the person says ("Hello?") is noted, and the agent answers after the line ends.
      if (text && greeting) record('caller', text)
      else if (text) void reply(text)
    } else if (m.event === 'error') {
      console.warn('[live] speech-to-text error:', m.code, m.message)
      if (m.is_fatal) finish('speech service error')
    }
  })
  stt.on('open', () => console.log('[live] listening', opts.callId ?? 'web demo'))
  stt.on('close', (code) => { if (!closed) { console.warn('[live] speech-to-text closed', code); finish('speech service closed') } })
  stt.on('error', (e) => console.warn('[live] speech-to-text connection error:', e.message))

  /* ---------- text-to-speech: one socket per reply, the next one opened ahead of time ---------- */
  // Sarvam drops a text-to-speech socket that sits unused, so a spare is opened when the caller starts
  // talking (ready by the time they finish) and only reused while fresh.
  let spare: Promise<WebSocket> | null = null, spareAt = 0
  const warm = () => { if (!spare || Date.now() - spareAt > 8000) { spare = openTts(); spareAt = Date.now(); spare.catch(() => { spare = null }) } }
  const openTts = () => new Promise<WebSocket>((resolve, reject) => {
    const ws = new WebSocket(`${TTS_URL}?model=${encodeURIComponent(config.sarvam.ttsModel)}&send_completion_event=true`, { headers: { 'api-subscription-key': key } })
    ws.once('open', () => resolve(ws))
    ws.once('error', reject)
  })
  const takeTts = async () => {
    const s = Date.now() - spareAt < 8000 ? spare : null
    spare = null
    let ws = s ? await s.catch(() => null) : null
    if (!ws || ws.readyState !== WebSocket.OPEN) ws = await openTts()
    return ws
  }

  /** Speaks text that arrives in pieces; returns when Sarvam has sent all the audio. */
  const speak = async (mine: number, pieces: AsyncIterable<string>) => {
    const ws = await takeTts()
    tts = ws
    let full = ''
    const done = new Promise<void>((resolve) => {
      ws.on('message', (raw) => {
        if (mine !== replyId) return
        let m: any
        try { m = JSON.parse(String(raw)) } catch { return }
        if (m.type === 'audio' && m.data?.audio) {
          if (t0.has(mine)) { console.log(`[live] first audio after ${Date.now() - t0.get(mine)!} ms`); t0.delete(mine) }
          const pcm = Buffer.from(m.data.audio, 'base64')
          speakingUntil = Math.max(speakingUntil, Date.now()) + (pcm.length / 2 / opts.rate) * 1000
          rec?.agent(pcm)
          opts.onAudio(pcm)
        } else if (m.type === 'event' && m.data?.event_type === 'final') resolve()
        else if (m.type === 'error') { console.warn('[live] text-to-speech error:', m.data?.message); resolve() }
      })
      ws.once('close', (code) => { if (code !== 1000 && code !== 1005) console.warn('[live] text-to-speech closed', code); resolve() })
    })
    ws.send(JSON.stringify({ type: 'config', data: {
      language_code: language, speaker: voice, pace: config.sarvam.pace,
      speech_sample_rate: opts.rate, output_audio_codec: 'linear16', min_buffer_size: 80, max_chunk_length: 250,
    } }))
    let buf = '', sentFirst = false
    const send = (raw: string) => { const text = raw.replace(END_TOKEN, ''); if (text.trim() && mine === replyId) { used.ttsChars += text.length; ws.send(JSON.stringify({ type: 'text', data: { text } })) } }
    for await (const piece of pieces) {
      if (mine !== replyId) break
      buf += piece; full += piece
      // Hand over each finished sentence so speech starts before the whole reply is written.
      // Only whole sentences (never comma pieces), so the voice reads them in one smooth flow without gaps between words.
      const cut = Math.max(buf.lastIndexOf('. '), buf.lastIndexOf('? '), buf.lastIndexOf('! '), buf.lastIndexOf('। '))
      if (cut > (sentFirst ? 60 : 20)) { send(buf.slice(0, cut + 1)); buf = buf.slice(cut + 1); sentFirst = true }
    }
    send(buf)
    if (mine === replyId) ws.send(JSON.stringify({ type: 'flush' }))
    await done
    try { ws.close() } catch { /* closed */ }
    if (tts === ws) tts = null
    return full
  }

  const once = async function* (text: string) { yield text }

  /** One agent turn: streams text to the voice, runs any tool calls, and continues until the model is done. */
  const runTool = async (name: string, args: Record<string, unknown>) => {
    // Some tools look outside (for example the business's Google Calendar), so results may arrive asynchronously.
    const response = await kit.runTool(name, args, opts.callId ?? null)
    console.log('[live] tool', name, response.error ? 'error' : 'ok')
    return response
  }
  const emit = function* (text: string, state: TurnState) {
    if (text.includes('[END]')) state.ended = true
    const out = text.replace('[END]', '')
    state.said += out
    if (out) yield out
  }

  /** Sarvam's chat model (fastest). Falls back to Gemini if it fails before saying anything. */
  const sarvamTurn = async function* (mine: number, signal: AbortSignal, state: TurnState) {
    for (let round = 0; round < 4 && mine === replyId; round++) {
      let text = '', calls: { id: string; name: string; args: Record<string, unknown> }[] = []
      const estIn = tokens(chars(msgs) + chars(openAiTools))
      let got: { in: number; out: number; exact: boolean } | null = null
      for await (const c of sarvamChatStream(msgs, openAiTools, signal)) {
        if (c.usage) got = c.usage
        if (c.text) { text += c.text; yield* emit(c.text, state) }
        if (c.toolCalls) calls = c.toolCalls
      }
      addTok(used.sarvam, got, estIn, tokens(text.length + chars(calls)))
      if (!calls.length) return
      msgs.push({ role: 'assistant', content: text || null, tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) })
      for (const c of calls) {
        const result = await runTool(c.name, c.args)
        if (result.transfer === true) state.transfer = true
        msgs.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(result) })
      }
      state.said += ' '
    }
  }

  // Sarvam engine: Sarvam's own chat model writes every reply. No other AI is ever used on a Sarvam call.
  const agentTurn = (mine: number, signal: AbortSignal, state: TurnState) => sarvamTurn(mine, signal, state)

  const reply = async (callerText: string) => {
    const mine = ++replyId
    record('caller', callerText)
    t0.set(mine, Date.now())
    abort?.abort()
    abort = new AbortController()
    const state: TurnState = { ended: false, said: '', transfer: false }
    const before = contents.length
    try {
      await speak(mine, agentTurn(mine, abort.signal, state))
      if (mine !== replyId) return
      // The end token can arrive split across streamed pieces, so check the whole reply too.
      if (/\[\s*END\s*\]/.test(state.said)) state.ended = true
      const said = state.said.replace(END_TOKEN, '').replace(/\s+/g, ' ').trim()
      // Keep the tool exchange in context, then record what was spoken.
      if (said) { history.push({ role: 'agent', text: said }); contents.push({ role: 'model', parts: [{ text: said }] }); msgs.push({ role: 'assistant', content: said }); if (opts.callId) appendTurn(opts.callId, { role: 'agent', text: said }); opts.onTranscript?.('agent', said) }
      abort = null
      const afterSpeech = Math.max(0, speakingUntil - Date.now())
      if (state.transfer) setTimeout(() => { void Promise.resolve(opts.onTransfer?.()).catch(() => {}).finally(() => finish('transferred to a person')) }, afterSpeech + 400)
      else if (state.ended) setTimeout(() => finish('agent ended the call'), afterSpeech + 600)
    } catch (e) {
      if (mine === replyId && (e as Error).name !== 'AbortError') console.warn('[live] reply failed:', (e as Error).message)
      if (contents.length > before && contents.at(-1)?.role === 'model' && !said(contents.at(-1))) contents.length = before
    }
  }
  const said = (c?: GeminiContent) => Boolean(c?.parts.some((p) => 'text' in p && p.text))

  const interrupt = () => {
    replyId++
    abort?.abort(); abort = null
    if (tts) { try { tts.close() } catch { /* closed */ } tts = null }
    speakingUntil = 0
    rec?.clear()
    opts.onClear()
  }

  const finish = (why: string) => {
    if (closed) return
    closed = true
    replyId++
    clearTimeout(limit)
    abort?.abort()
    for (const s of [stt, tts]) try { s?.close() } catch { /* closed */ }
    spare?.then((s) => s.close()).catch(() => {})
    console.log('[live] ended', opts.callId ?? 'web demo', why)
    if (opts.callId) {
      const c = opts.callId
      addUsage({ callId: c, kind: 'stt', provider: 'sarvam', units: used.sttBytes / 2 / opts.rate })
      addUsage({ callId: c, kind: 'tts', provider: 'sarvam', units: used.ttsChars })
      addUsage({ callId: c, kind: 'llm', provider: 'sarvam', units: used.sarvam.in, unitsOut: used.sarvam.out, exact: used.sarvam.exact })
      q.run("UPDATE calls SET engines = 'sarvam' WHERE id = ?", c)
    }
    try { if (rec && opts.callId && rec.save(opts.callId)) { q.run('UPDATE calls SET recording = 1 WHERE id = ?', opts.callId); recordingReady(opts.callId) } } catch (e) { console.warn('[live] could not save recording:', (e as Error).message) }
    opts.onEnd(why)
  }
  const limit = setTimeout(() => finish('time limit'), (opts.maxSeconds ?? config.geminiLive.maxCallSeconds) * 1000)

  // Open with the greeting straight away (no AI step needed).
  const opening = kit.greeting
  void (async () => {
    const mine = replyId
    t0.set(mine, Date.now())
    // Recorded first, so the agent always knows exactly what it opened with.
    record('agent', opening)
    try { await speak(mine, once(opening)) }
    catch (e) { console.warn('[live] greeting failed:', (e as Error).message) }
    // Let the line finish playing on the phone before the person can interrupt.
    setTimeout(() => { greeting = false }, Math.max(0, speakingUntil - Date.now()))
  })()

  return {
    /** Feed caller audio: 16-bit mono PCM at the session rate, any chunk size. */
    pushAudio(pcm: Buffer) {
      if (closed) return
      rec?.caller(pcm)
      if (stt.readyState !== WebSocket.OPEN) return
      used.sttBytes += pcm.length
      pendingIn = Buffer.concat([pendingIn, pcm])
      while (pendingIn.length >= FRAME) {
        stt.send(JSON.stringify({ event: 'audio_input', audio: pendingIn.subarray(0, FRAME).toString('base64') }))
        pendingIn = pendingIn.subarray(FRAME)
      }
    },
    close: (why = 'closed') => finish(why),
    get transcript() { return history },
  }
}
