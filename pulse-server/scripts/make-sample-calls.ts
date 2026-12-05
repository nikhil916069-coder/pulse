// Builds the website's sample calls: each scripted turn is spoken with a Sarvam voice, joined with natural
// pauses into one recording (MP3), and the exact start/end time of every line is saved for the synced transcript.
// Run:  node --env-file=.env scripts/make-sample-calls.ts
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sarvamTts, wavToPcm, pcmToWav } from '../src/lib/sarvam.ts'

const here = dirname(fileURLToPath(import.meta.url))
const RATE = 22050
const SITE = resolve(here, '../../pulse-site')
const OUT_AUDIO = resolve(SITE, 'public/samples')
const OUT_DATA = resolve(SITE, 'src/data/sampleCalls.json')
type Turn = { role: 'agent' | 'caller'; text: string; note?: string; start?: number; end?: number }
type Call = { id: string; agent: { speaker: string }; caller: { speaker: string }; turns: Turn[]; duration?: number; audio?: string }

const calls = JSON.parse(readFileSync(resolve(here, 'sample-calls.json'), 'utf8')) as Call[]
mkdirSync(OUT_AUDIO, { recursive: true })
const silence = (sec: number) => Buffer.alloc(Math.round(sec * RATE) * 2)

for (const call of calls) {
  const parts: Buffer[] = [silence(0.4)]
  let t = 0.4
  for (const [i, turn] of call.turns.entries()) {
    const speaker = turn.role === 'agent' ? call.agent.speaker : call.caller.speaker
    const pcm = wavToPcm(await sarvamTts(turn.text, { speaker, language: 'en-IN', rate: RATE }))
    const dur = pcm.length / 2 / RATE
    turn.start = +t.toFixed(2); turn.end = +(t + dur).toFixed(2)
    parts.push(pcm); t += dur
    const gap = i === call.turns.length - 1 ? 0.6 : turn.role === 'caller' ? 0.55 : 0.4 // the agent replies about half a second after the caller
    parts.push(silence(gap)); t += gap
    process.stdout.write('.')
  }
  call.duration = +t.toFixed(2)
  const wavPath = resolve(OUT_AUDIO, `${call.id}.wav`)
  writeFileSync(wavPath, pcmToWav(Buffer.concat(parts), RATE))
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wavPath, '-ac', '1', '-b:a', '64k', resolve(OUT_AUDIO, `${call.id}.mp3`)])
  rmSync(wavPath)
  call.audio = `/samples/${call.id}.mp3`
  console.log(` ${call.id}: ${call.duration}s`)
}
writeFileSync(OUT_DATA, JSON.stringify(calls, null, 2) + '\n')
console.log('Wrote', OUT_DATA)
