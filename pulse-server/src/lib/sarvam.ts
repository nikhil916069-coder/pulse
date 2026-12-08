// Sarvam AI speech: speech-to-text (Saarika) and text-to-speech (Bulbul) for Indian languages.
// Docs: https://docs.sarvam.ai  ·  auth header: api-subscription-key
import { randomUUID } from 'node:crypto'
import { config } from '../config.ts'

const API = 'https://api.sarvam.ai'
const headers = () => ({ 'api-subscription-key': config.sarvam.apiKey })

export const sarvamEnabled = () => Boolean(config.sarvam.apiKey)

/** Sarvam language codes are BCP-47 with an Indian region (en-IN, hi-IN, ta-IN …). */
export function sarvamLang(lang: string) {
  const base = (lang || 'en').toLowerCase().split('-')[0]
  return `${base}-IN`
}

/** Wraps 16-bit mono PCM in a WAV header. */
export function pcmToWav(pcm: Buffer, rate: number) {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8)
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22)
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34)
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([h, pcm])
}

/** Returns the PCM samples inside a WAV file (finds the 'data' chunk). */
export function wavToPcm(wav: Buffer) {
  let off = 12
  while (off + 8 <= wav.length) {
    const id = wav.toString('ascii', off, off + 4), size = wav.readUInt32LE(off + 4)
    if (id === 'data') return wav.subarray(off + 8, Math.min(wav.length, off + 8 + size))
    off += 8 + size + (size % 2)
  }
  return wav.subarray(44)
}

/** Text-to-speech. Returns a WAV file (16-bit mono) at `rate` Hz. */
export async function sarvamTts(text: string, opts: { language?: string; speaker?: string; rate?: number } = {}): Promise<Buffer> {
  const res = await fetch(`${API}/text-to-speech`, {
    method: 'POST',
    headers: { ...headers(), 'content-type': 'application/json' },
    body: JSON.stringify({
      text: text.slice(0, 1500),
      target_language_code: sarvamLang(opts.language ?? config.sarvam.language),
      speaker: (opts.speaker ?? config.sarvam.speaker).toLowerCase(),
      model: config.sarvam.ttsModel,
      pace: config.sarvam.pace,
      speech_sample_rate: opts.rate ?? 8000,
    }),
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw new Error(`Sarvam TTS ${res.status}: ${(await res.text()).slice(0, 600)}`)
  const data = (await res.json()) as { audios?: string[] }
  const parts = (data.audios ?? []).map((b64) => wavToPcm(Buffer.from(b64, 'base64')))
  if (!parts.length) throw new Error('Sarvam TTS returned no audio')
  return pcmToWav(Buffer.concat(parts), opts.rate ?? 8000)
}

/** Speech-to-text for one utterance of 8 kHz PCM. language 'unknown' lets Sarvam detect it. */
export async function sarvamStt(pcm: Buffer, rate = 8000, language = 'unknown'): Promise<{ transcript: string; language: string }> {
  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(pcmToWav(pcm, rate))], { type: 'audio/wav' }), 'speech.wav')
  form.append('model', config.sarvam.sttModel)
  form.append('language_code', language)
  const res = await fetch(`${API}/speech-to-text`, { method: 'POST', headers: headers(), body: form, signal: AbortSignal.timeout(10000) })
  if (!res.ok) throw new Error(`Sarvam STT ${res.status}: ${(await res.text()).slice(0, 600)}`)
  const data = (await res.json()) as { transcript?: string; language_code?: string }
  return { transcript: (data.transcript ?? '').trim(), language: data.language_code ?? language }
}

/* ---------- short-lived audio files for Twilio <Play> ---------- */
const clips = new Map<string, { wav: Buffer; expires: number }>()
/** Stores a clip for 10 minutes and returns its unguessable id. */
export function storeClip(wav: Buffer) {
  const now = Date.now()
  for (const [k, v] of clips) if (v.expires < now) clips.delete(k)
  const id = randomUUID()
  clips.set(id, { wav, expires: now + 10 * 60_000 })
  return id
}
export const getClip = (id: string) => clips.get(id)?.wav

/* ---------- Sarvam chat model (OpenAI-style), streamed, with tool calls ---------- */
export type ChatMsg =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[] }
  | { role: 'tool'; tool_call_id: string; content: string }
export type ChatChunk = { text?: string; toolCalls?: { id: string; name: string; args: Record<string, unknown> }[]; usage?: { in: number; out: number; exact: boolean } }

/** Converts Gemini-style declarations (OBJECT/STRING) into OpenAI-style function tools. */
export function toOpenAiTools(decls: { name: string; description: string; parameters: unknown }[]) {
  const lower = (v: unknown): unknown => Array.isArray(v) ? v.map(lower)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'type' && typeof x === 'string' ? x.toLowerCase() : lower(x)]))
    : v
  return decls.map((d) => ({ type: 'function', function: { name: d.name, description: d.description, parameters: lower(d.parameters) } }))
}

/** Streams one reply from Sarvam's chat model. Yields text pieces, then any tool calls once complete. */
export async function* sarvamChatStream(messages: ChatMsg[], tools: object[], signal?: AbortSignal): AsyncGenerator<ChatChunk> {
  const res = await fetch(`${API}/v1/chat/completions`, {
    method: 'POST',
    headers: { ...headers(), 'content-type': 'application/json' },
    body: JSON.stringify({ model: config.sarvam.chatModel, stream: true, temperature: 0.5, max_tokens: 300, reasoning_effort: null, messages, ...(tools.length ? { tools } : {}) }),
    signal,
  })
  if (!res.ok || !res.body) throw new Error(`Sarvam chat ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const calls: { id: string; name: string; args: string }[] = []
  const dec = new TextDecoder()
  let buf = ''
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buf += dec.decode(chunk, { stream: true })
    let nl
    while ((nl = buf.indexOf(String.fromCharCode(10))) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1)
      if (!line.startsWith('data:') || line === 'data: [DONE]') continue
      let d: any
      try { d = JSON.parse(line.slice(5)) } catch { continue }
      if (d.usage?.prompt_tokens != null) yield { usage: { in: d.usage.prompt_tokens, out: d.usage.completion_tokens ?? 0, exact: true } }
      const delta = d.choices?.[0]?.delta ?? {}
      if (delta.content) yield { text: delta.content }
      for (const tc of delta.tool_calls ?? []) {
        const i = tc.index ?? 0
        calls[i] ??= { id: tc.id ?? `call_${i}`, name: '', args: '' }
        if (tc.id) calls[i].id = tc.id
        if (tc.function?.name) calls[i].name += tc.function.name
        if (tc.function?.arguments) calls[i].args += tc.function.arguments
      }
    }
  }
  if (calls.length) yield { toolCalls: calls.filter(Boolean).map((c) => { let args = {}; try { args = JSON.parse(c.args || '{}') } catch { /* bad args */ } return { id: c.id, name: c.name, args } }) }
}

/** Call summary written by Sarvam's own chat model (used for Sarvam agents, so their calls never touch another AI). */
export async function sarvamSummary(agent: import('./claude.ts').AgentProfile, transcript: import('./claude.ts').Turn[]): Promise<import('./claude.ts').CallSummary> {
  const { summarySystem, transcriptText } = await import('./prompts.ts')
  const res = await fetch(`${API}/v1/chat/completions`, {
    method: 'POST',
    headers: { ...headers(), 'content-type': 'application/json' },
    body: JSON.stringify({
      model: config.sarvam.chatModel, temperature: 0.1, max_tokens: 400, reasoning_effort: null,
      messages: [
        { role: 'system', content: `${summarySystem(agent)}\nReply with JSON only, no other text: {"outcome": one of "Booked" | "Qualified" | "Callback" | "Not interested" | "No answer", "summary": "two sentences in English", "lead_score": 0-100}` },
        { role: 'user', content: `Transcript:\n${transcriptText(agent, transcript)}` },
      ],
    }),
    signal: AbortSignal.timeout(20000),
  })
  const data = await res.json().catch(() => ({})) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number }; error?: { message?: string } }
  if (!res.ok) throw new Error(`Sarvam summary ${res.status}: ${data.error?.message ?? 'failed'}`)
  const text = data.choices?.[0]?.message?.content ?? ''
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  const s = JSON.parse(json) as import('./claude.ts').CallSummary
  const outcomes = ['Booked', 'Qualified', 'Callback', 'Not interested', 'No answer']
  if (!outcomes.includes(s.outcome)) s.outcome = 'Callback'
  return { ...s, usage: data.usage?.prompt_tokens != null ? { in: data.usage.prompt_tokens, out: data.usage.completion_tokens ?? 0, exact: true } : undefined }
}

/** One JSON answer from Sarvam's chat model (used for incoming-call summaries of Sarvam agents). */
export async function sarvamJson(system: string, user: string) {
  const res = await fetch(`${API}/v1/chat/completions`, {
    method: 'POST',
    headers: { ...headers(), 'content-type': 'application/json' },
    body: JSON.stringify({ model: config.sarvam.chatModel, temperature: 0.1, max_tokens: 600, reasoning_effort: null, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    signal: AbortSignal.timeout(20000),
  })
  const data = await res.json().catch(() => ({})) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number }; error?: { message?: string } }
  if (!res.ok) throw new Error(`Sarvam ${res.status}: ${data.error?.message ?? 'failed'}`)
  const text = data.choices?.[0]?.message?.content ?? ''
  const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as Record<string, unknown>
  return { json, usage: data.usage?.prompt_tokens != null ? { in: data.usage.prompt_tokens, out: data.usage.completion_tokens ?? 0, exact: true } : undefined }
}
