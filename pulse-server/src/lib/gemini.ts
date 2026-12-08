// Google Gemini via the Generative Language REST API (works with free-tier keys from aistudio.google.com).
import { config } from '../config.ts'
import type { AgentProfile, CallSummary, Turn } from './claude.ts'
import { phoneSystemPrompt, summarySchema, summarySystem, transcriptText } from './prompts.ts'

type Part = { text?: string }
type Usage = { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number }
type GeminiResponse = { candidates?: { content?: { parts?: Part[] }; finishReason?: string }[]; error?: { message: string }; usageMetadata?: Usage }
/** Gemini bills thinking tokens as output. */
const count = (u?: Usage) => u?.promptTokenCount != null ? { in: u.promptTokenCount, out: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), exact: true } : null


/** Backup model used when the main one is overloaded (503) or rate-limited (429) — common on the free tier. */
const FALLBACK_MODEL = (process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash').trim()

async function generate(body: Record<string, unknown>, model = config.gemini.model, onUsage?: (u: { in: number; out: number; exact: boolean }) => void): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
  // Gemini 2.x and 3.x name the "thinking" switch differently; keep whichever matches this model.
  const gen = (body.generationConfig ?? {}) as Record<string, unknown>
  if (gen.thinkingConfig) gen.thinkingConfig = model.includes('gemini-2') ? { thinkingBudget: 0 } : { thinkingLevel: 'minimal' }
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.gemini.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(6000), // a caller is waiting on the line
    })
  } catch (err) {
    if (model !== FALLBACK_MODEL) { console.warn(`[ai:gemini] ${model} timed out, retrying on ${FALLBACK_MODEL}`); return generate(body, FALLBACK_MODEL, onUsage) }
    throw err
  }
  if ((res.status === 503 || res.status === 429 || res.status === 500) && model !== FALLBACK_MODEL) {
    console.warn(`[ai:gemini] ${model} returned ${res.status}, retrying on ${FALLBACK_MODEL}`)
    return generate(body, FALLBACK_MODEL, onUsage)
  }
  const data = (await res.json().catch(() => ({}))) as GeminiResponse
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${data.error?.message ?? 'request failed'}`)
  const u = count(data.usageMetadata); if (u) onUsage?.(u)
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim()
  if (!text) throw new Error(`Gemini returned no text (finishReason=${data.candidates?.[0]?.finishReason ?? 'unknown'})`)
  return text
}

export async function geminiReply(agent: AgentProfile, history: Turn[]): Promise<{ text: string; end: boolean }> {
  const contents = history.map((t) => ({ role: t.role === 'caller' ? 'user' : 'model', parts: [{ text: t.text }] }))
  if (contents[0]?.role !== 'user') contents.unshift({ role: 'user', parts: [{ text: '(The call has connected.)' }] })
  if (contents.at(-1)?.role === 'model') contents.push({ role: 'user', parts: [{ text: '(silence)' }] })
  const text = await generate({
    systemInstruction: { parts: [{ text: phoneSystemPrompt(agent) }] },
    contents,
    // Live phone call: no 'thinking' and short replies, so the agent answers in about a second.
    generationConfig: { maxOutputTokens: 120, temperature: 0.6, thinkingConfig: {} },
  })
  return { text: text.replace('[END]', '').trim() || 'Sorry, could you say that again?', end: text.includes('[END]') }
}

export type GeminiPart = { text?: string; functionCall?: { name: string; args?: Record<string, unknown>; id?: string }; thoughtSignature?: string; thought?: boolean; usage?: { in: number; out: number; exact: boolean } }
export type GeminiContent = { role: 'user' | 'model'; parts: (GeminiPart | { functionResponse: { name: string; response: Record<string, unknown>; id?: string } })[] }

/** Streams one model turn as raw parts (text pieces and function calls), for the live voice agent. */
export async function* geminiStreamParts(systemPrompt: string, contents: GeminiContent[], tools: object[], signal?: AbortSignal, model = config.gemini.model): AsyncGenerator<GeminiPart> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.gemini.apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      ...(tools.length ? { tools: [{ functionDeclarations: tools }] } : {}),
      generationConfig: { maxOutputTokens: 220, temperature: 0.3, thinkingConfig: model.includes('gemini-2') ? { thinkingBudget: 0 } : { thinkingLevel: 'minimal' } },
    }),
    signal,
  })
  if (!res.ok || !res.body) {
    if ((res.status === 503 || res.status === 429 || res.status === 500) && model !== FALLBACK_MODEL) { yield* geminiStreamParts(systemPrompt, contents, tools, signal, FALLBACK_MODEL); return }
    throw new Error(`Gemini stream ${res.status}: ${(await res.text()).slice(0, 200)}`)
  }
  let last: { in: number; out: number; exact: boolean } | null = null
  const dec = new TextDecoder()
  let buf = ''
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buf += dec.decode(chunk, { stream: true })
    let nl
    while ((nl = buf.indexOf(String.fromCharCode(10))) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1)
      if (!line.startsWith('data:')) continue
      let d: { candidates?: { content?: { parts?: GeminiPart[] } }[]; usageMetadata?: Usage }
      try { d = JSON.parse(line.slice(5)) } catch { continue }
      const u = count(d.usageMetadata); if (u) last = u
      for (const p of d.candidates?.[0]?.content?.parts ?? []) if (!p.thought) yield p
    }
  }
  if (last) yield { usage: last }
}

export async function geminiSummary(agent: AgentProfile, transcript: Turn[]): Promise<CallSummary> {
  let usage: CallSummary['usage']
  const text = await generate({
    systemInstruction: { parts: [{ text: summarySystem(agent) }] },
    contents: [{ role: 'user', parts: [{ text: `Transcript:\n${transcriptText(agent, transcript)}` }] }],
    generationConfig: {
      maxOutputTokens: 600,
      responseMimeType: 'application/json',
      responseSchema: { ...summarySchema, additionalProperties: undefined },
    },
  }, undefined, (u) => { usage = u })
  return { ...(JSON.parse(text) as CallSummary), usage }
}

/** One JSON answer from Gemini (used for incoming-call summaries of Gemini agents). */
export async function geminiJson(system: string, user: string, schema: Record<string, unknown>, onUsage?: (u: { in: number; out: number; exact: boolean }) => void) {
  const text = await generate({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: { maxOutputTokens: 800, responseMimeType: 'application/json', responseSchema: schema },
  }, undefined, onUsage)
  return JSON.parse(text) as Record<string, unknown>
}
