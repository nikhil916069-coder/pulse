import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { CalendarCheck, Database, FileSpreadsheet, Globe, Phone, Plug, SlidersHorizontal, Workflow } from 'lucide-react'
import { SectionHead, Waveform, cx } from '../ui'

const STEPS = [
  { title: 'Connect your leads', body: 'Bring contacts in from your CRM, website forms, CSV uploads or the API. New leads land in Pulse the moment they arrive.', icon: Plug },
  { title: 'Configure your AI agent', body: 'Pick a voice and language, write instructions in plain words, and set calling hours, retries and transfer rules.', icon: SlidersHorizontal },
  { title: 'Automate your workflow', body: 'The agent makes and receives calls, qualifies, books appointments, updates your CRM and sends you a daily report.', icon: Workflow },
]

function SourcesArt() {
  const sources = [
    { label: 'CRM', icon: Database, y: 40 },
    { label: 'Website forms', icon: Globe, y: 120 },
    { label: 'CSV upload', icon: FileSpreadsheet, y: 200 },
    { label: 'API', icon: Plug, y: 280 },
  ]
  return (
    <div className="relative h-full w-full">
      <svg viewBox="0 0 400 320" className="absolute inset-0 h-full w-full" aria-hidden>
        {sources.map((s, i) => (
          <g key={s.label}>
            <path d={`M150 ${s.y} C 220 ${s.y}, 220 160, 280 160`} fill="none" stroke="#E3E6EE" strokeWidth={2} />
            <motion.circle r={4} fill="#4B44D6"
              animate={{ cx: [150, 215, 280], cy: [s.y, (s.y + 160) / 2, 160], opacity: [0, 1, 0] }}
              transition={{ duration: 1.8, repeat: Infinity, delay: i * 0.45, ease: 'easeInOut' }} />
          </g>
        ))}
      </svg>
      {sources.map((s, i) => (
        <motion.div key={s.label} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 }}
          className="absolute left-[2%] flex w-[36%] -translate-y-1/2 items-center gap-2 rounded-xl bg-white px-3 py-2.5 text-[13px] font-semibold text-ink shadow-sm ring-1 ring-line"
          style={{ top: `${(s.y / 320) * 100}%` }}>
          <s.icon className="size-4 text-mut" />{s.label}
        </motion.div>
      ))}
      <div className="absolute right-[3%] top-1/2 flex w-[28%] -translate-y-1/2 flex-col items-center rounded-2xl bg-ink px-3 py-5 text-center text-white shadow-lg">
        <span className="grid size-10 place-items-center rounded-xl bg-gold text-white"><Phone className="size-5" /></span>
        <span className="mt-2 text-[13px] font-semibold">Pulse</span>
        <span className="text-[11.5px] text-white/60">Lead queue</span>
      </div>
    </div>
  )
}

function ConfigArt() {
  const [lang, setLang] = useState('Hinglish')
  return (
    <div className="mx-auto w-full max-w-sm rounded-2xl bg-white p-5 shadow-sm ring-1 ring-line">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-full bg-ink-2 font-head font-bold text-white">M</span>
        <div><p className="text-[14px] font-semibold text-ink">Meera</p><p className="text-[12.5px] text-mut">Warm, upbeat</p></div>
        <Waveform bars={14} className="ml-auto h-7" />
      </div>
      <p className="label mt-5 text-[12.5px] font-semibold text-mut">Language</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {['English', 'Hindi', 'Hinglish', 'Tamil'].map((l) => (
          <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l}
            className={cx('rounded-full px-3 py-1 text-[12.5px] font-semibold transition-colors', lang === l ? 'bg-ink text-white' : 'bg-hair text-mut hover:text-ink')}>{l}</button>
        ))}
      </div>
      <p className="mt-5 text-[12.5px] font-semibold text-mut">Instructions</p>
      <div className="mt-2 rounded-lg bg-mist p-3 text-[13px] leading-relaxed text-ink">
        Greet by first name. Ask budget and move-in date. Offer a site visit this weekend.
        <motion.span className="ml-0.5 inline-block h-3.5 w-px bg-ink align-middle" animate={{ opacity: [1, 0, 1] }} transition={{ duration: 1, repeat: Infinity }} />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 text-[12.5px]">
        <div className="rounded-lg ring-1 ring-line p-2.5"><p className="text-mut">Calling hours</p><p className="font-semibold text-ink">10:00 to 19:00</p></div>
        <div className="rounded-lg ring-1 ring-line p-2.5"><p className="text-mut">Retries</p><p className="font-semibold text-ink">2, after 3 hours</p></div>
      </div>
    </div>
  )
}

function PipelineArt() {
  const stages = [
    { icon: Phone, title: 'Call connected', sub: 'Priya S. · 2m 14s' },
    { icon: Database, title: 'CRM updated', sub: 'Stage: Qualified' },
    { icon: CalendarCheck, title: 'Visit booked', sub: 'Sat, 11:00 am' },
  ]
  return (
    <div className="mx-auto flex w-full max-w-sm flex-col">
      {stages.map((s, i) => (
        <div key={s.title} className="flex flex-col items-center">
          {i > 0 && (
            <div className="relative h-8 w-px bg-line">
              <motion.span className="absolute left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-gold" animate={{ top: ['0%', '100%'] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.3 }} />
            </div>
          )}
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.25 }}
            className="flex w-full items-center gap-3 rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-line">
            <span className={cx('grid size-9 place-items-center rounded-lg', i === 2 ? 'bg-ok-soft text-ok' : 'bg-hair text-ink')}><s.icon className="size-4" /></span>
            <div><p className="text-[14px] font-semibold text-ink">{s.title}</p><p className="text-[12.5px] text-mut">{s.sub}</p></div>
          </motion.div>
        </div>
      ))}
      <p className="mt-4 text-center text-[12.5px] text-mut">Daily report sent to your inbox at 7 pm</p>
    </div>
  )
}

const ART = [SourcesArt, ConfigArt, PipelineArt]

export function HowItWorks() {
  const [active, setActive] = useState(0)
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    if (paused) return
    const t = setInterval(() => setActive((a) => (a + 1) % STEPS.length), 5000)
    return () => clearInterval(t)
  }, [paused])
  const Art = ART[active]
  return (
    <section id="how-it-works" aria-labelledby="how-title" className="bg-mist py-24 sm:py-28">
      <div className="container-x">
        <div id="how-title"><SectionHead title="Live in an afternoon, not a quarter" lead="Three steps from a list of numbers to a calendar full of booked conversations." /></div>
        <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.5 }}
          className="mt-14 grid items-center gap-10 lg:grid-cols-[1fr_1.1fr]"
          onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
          <ol className="space-y-3">
            {STEPS.map((s, i) => {
              const on = i === active
              return (
                <li key={s.title}>
                  <button type="button" onClick={() => setActive(i)} onMouseEnter={() => setActive(i)} aria-current={on ? 'step' : undefined}
                    className={cx('group relative w-full overflow-hidden rounded-2xl p-5 text-left transition-colors sm:p-6', on ? 'bg-white shadow-sm ring-1 ring-line' : 'hover:bg-white/60')}>
                    <div className="flex gap-4">
                      <span className={cx('font-mono text-[13px] font-semibold', on ? 'text-gold' : 'text-mut')}>{String(i + 1).padStart(2, '0')}</span>
                      <div>
                        <h3 className="flex items-center gap-2 text-[19px] font-bold text-ink"><s.icon className="size-4.5 text-mut" />{s.title}</h3>
                        <p className={cx('mt-2 text-[15px] leading-relaxed text-mut', !on && 'hidden sm:block sm:line-clamp-1')}>{s.body}</p>
                      </div>
                    </div>
                    {on && !paused && <motion.span key={active} className="absolute bottom-0 left-0 h-0.5 bg-gold" initial={{ width: '0%' }} animate={{ width: '100%' }} transition={{ duration: 5, ease: 'linear' }} />}
                  </button>
                </li>
              )
            })}
          </ol>
          <div className="relative flex h-[340px] items-center rounded-3xl bg-white/60 p-5 ring-1 ring-line sm:h-[380px] sm:p-8" aria-live="polite">
            <AnimatePresence mode="wait">
              <motion.div key={active} className="flex h-full w-full items-center" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.3 }}>
                <Art />
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.div>
      </div>
    </section>
  )
}
