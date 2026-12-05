// Call recordings: mixes caller and agent audio (16-bit mono PCM) onto one timeline and saves a WAV.
// Caller audio arrives in real time, so its position is the clock; agent audio is placed where it started playing.
import { mkdirSync, existsSync, writeFileSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { config } from '../config.ts'
import { pcmToWav } from './sarvam.ts'

const DIR = resolve(dirname(config.dbPath), 'recordings')
const MAX_SECONDS = 20 * 60

export const recordingPath = (callId: string) => join(DIR, `${callId.replace(/[^\w-]/g, '')}.wav`)
export const readRecording = (callId: string) => (existsSync(recordingPath(callId)) ? readFileSync(recordingPath(callId)) : null)

export function createRecorder(rate: number) {
  const started = Date.now()
  const caller: Buffer[] = []
  let callerBytes = 0
  const agent: { at: number; pcm: Buffer }[] = []
  let agentCursor = 0 // byte offset where the next agent chunk starts
  const limit = MAX_SECONDS * rate * 2

  return {
    caller(pcm: Buffer) { if (callerBytes < limit) { caller.push(pcm); callerBytes += pcm.length } },
    agent(pcm: Buffer) {
      const now = Math.floor(((Date.now() - started) / 1000) * rate) * 2
      const at = Math.max(agentCursor, now)
      if (at < limit) { agent.push({ at, pcm }); agentCursor = at + pcm.length }
    },
    /** Agent audio queued after this moment was never heard (caller interrupted): drop it. */
    clear() {
      const now = Math.floor(((Date.now() - started) / 1000) * rate) * 2
      for (const a of agent) if (a.at + a.pcm.length > now) a.pcm = a.pcm.subarray(0, Math.max(0, now - a.at) & ~1)
      agentCursor = now
    },
    save(callId: string): boolean {
      const len = Math.min(limit, Math.max(callerBytes, ...agent.map((a) => a.at + a.pcm.length), 0))
      if (len < rate) return false // under half a second: nothing worth keeping
      const mix = new Int32Array(len / 2)
      let o = 0
      for (const c of caller) { for (let i = 0; i + 1 < c.length && o < mix.length; i += 2) mix[o++] += c.readInt16LE(i) }
      for (const a of agent) { let p = a.at / 2; for (let i = 0; i + 1 < a.pcm.length && p < mix.length; i += 2) mix[p++] += a.pcm.readInt16LE(i) }
      const out = Buffer.alloc(len)
      for (let i = 0; i < mix.length; i++) out.writeInt16LE(Math.max(-32768, Math.min(32767, mix[i])), i * 2)
      mkdirSync(DIR, { recursive: true })
      writeFileSync(recordingPath(callId), pcmToWav(out, rate))
      return true
    },
  }
}
