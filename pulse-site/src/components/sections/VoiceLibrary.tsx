import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Pause, Play, Volume2 } from 'lucide-react'
import { LANGUAGES, VOICES } from '../../config/site'
import type { VoiceProfile } from '../../types'
import { SectionHead, Waveform, cx } from '../ui'

const LANG_CODE: Record<string, string> = { English: 'en-IN', Hindi: 'hi-IN', Hinglish: 'en-IN', Tamil: 'ta-IN', Telugu: 'te-IN', Kannada: 'kn-IN', Marathi: 'mr-IN', Bengali: 'bn-IN' }
const line = (v: VoiceProfile) => `Hello, this is ${v.agentName}. I'm calling to help you find a time that works for you. Would tomorrow morning suit?`

export function VoiceLibrary() {
  const [filter, setFilter] = useState('All')
  const [playing, setPlaying] = useState<string | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const langs = useMemo(() => ['All', ...LANGUAGES.filter((l) => VOICES.some((v) => v.language === l))], [])
  const list = filter === 'All' ? VOICES : VOICES.filter((v) => v.language === filter)
  const ttsOk = typeof window !== 'undefined' && 'speechSynthesis' in window

  const stop = () => {
    audioRef.current?.pause(); audioRef.current = null
    if (ttsOk) window.speechSynthesis.cancel()
    setPlaying(null)
  }
  useEffect(() => () => stop(), []) // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (v: VoiceProfile) => {
    if (playing === v.id) return stop()
    stop()
    if (v.sampleUrl) {
      const a = new Audio(v.sampleUrl)
      a.onended = () => setPlaying(null)
      audioRef.current = a
      a.play().catch(() => setPlaying(null))
    } else if (ttsOk) {
      const u = new SpeechSynthesisUtterance(line(v))
      u.lang = LANG_CODE[v.language] ?? 'en-IN'
      u.rate = 0.98
      u.onend = () => setPlaying((p) => (p === v.id ? null : p))
      u.onerror = () => setPlaying((p) => (p === v.id ? null : p))
      window.speechSynthesis.speak(u)
    } else return
    setPlaying(v.id)
  }

  return (
    <section id="voices" aria-labelledby="voices-title" className="py-24 sm:py-28">
      <div className="container-x">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <div id="voices-title"><SectionHead title="Voices that sound like your best staff" lead="Each agent pairs a voice with a role, a speaking style and the languages your customers actually use." /></div>
          <div role="group" aria-label="Filter voices by language" className="flex flex-wrap gap-2">
            {langs.map((l) => (
              <button key={l} type="button" onClick={() => setFilter(l)} aria-pressed={filter === l}
                className={cx('rounded-full px-3.5 py-1.5 text-[13.5px] font-semibold transition-colors', filter === l ? 'bg-ink text-white' : 'bg-white text-mut ring-1 ring-inset ring-line hover:text-ink')}>{l}</button>
            ))}
          </div>
        </div>

        <motion.ul initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.5 }}
          className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((v) => {
            const on = playing === v.id
            return (
              <motion.li layout key={v.id}
                className={cx('flex flex-col rounded-2xl bg-white p-6 ring-1 transition-shadow', on ? 'shadow-lg ring-ink/20' : 'ring-line hover:shadow-md')}>
                <div className="flex items-start gap-4">
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl font-head text-xl font-bold text-white" style={{ background: v.color }}>{v.agentName[0]}</span>
                  <div className="min-w-0">
                    <h3 className="text-[19px] font-bold text-ink">{v.agentName}</h3>
                    <p className="text-[14px] text-mut">{v.role}</p>
                  </div>
                </div>
                <dl className="mt-5 flex gap-6 text-[13px]">
                  <div><dt className="text-mut">Language</dt><dd className="font-semibold text-ink">{v.language}</dd></div>
                  <div><dt className="text-mut">Style</dt><dd className="font-semibold text-ink">{v.style}</dd></div>
                </dl>
                <p className="mt-4 flex-1 text-[14.5px] leading-relaxed text-mut">{v.useCase}</p>
                <div className="mt-5 flex items-center gap-3 border-t border-hair pt-4">
                  <button type="button" onClick={() => toggle(v)} disabled={!v.sampleUrl && !ttsOk} aria-pressed={on}
                    className={cx('inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[13.5px] font-semibold transition-colors disabled:opacity-50', on ? 'bg-ink text-white' : 'bg-hair text-ink hover:bg-line')}>
                    {on ? <Pause className="size-3.5" /> : v.sampleUrl ? <Play className="size-3.5" /> : <Volume2 className="size-3.5" />}
                    {on ? 'Stop' : v.sampleUrl ? 'Play sample' : 'Preview with browser voice'}
                  </button>
                  <Waveform active={on} bars={16} className="h-7 flex-1 justify-end" color={on ? 'bg-gold' : 'bg-line'} />
                </div>
                {!v.sampleUrl && <p className="mt-2 text-[12px] text-mut">Recorded sample coming soon. The preview uses your browser's text-to-speech, not {v.agentName}'s real voice.</p>}
              </motion.li>
            )
          })}
        </motion.ul>
      </div>
    </section>
  )
}
