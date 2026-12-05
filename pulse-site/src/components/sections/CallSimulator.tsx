import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { CalendarDays, Pause, Phone, PhoneOff, Play, RotateCcw, User } from 'lucide-react'
import { Button, Pill, SectionHead, SimBadge, Waveform, cx } from '../ui'

type Line = { who: 'agent' | 'caller'; text: string; stage: number; ms: number }
const STAGES = ['Enquiry', 'Answers', 'Qualifies', 'Schedules', 'Wraps up']
const SCRIPT: Line[] = [
  { who: 'caller', stage: 0, ms: 2600, text: 'Hi, I saw your ad for teeth whitening. How much does it cost?' },
  { who: 'agent', stage: 1, ms: 3600, text: 'Hello! Whitening at Smile Studio starts at ₹6,500 for one in-clinic session, and it takes about an hour.' },
  { who: 'caller', stage: 1, ms: 2200, text: 'Does it hurt? I have sensitive teeth.' },
  { who: 'agent', stage: 1, ms: 3600, text: 'Most people feel mild sensitivity for a day. The dentist will check first and can use a gentler gel.' },
  { who: 'agent', stage: 2, ms: 3000, text: 'Is this for an upcoming event, or more of a general refresh?' },
  { who: 'caller', stage: 2, ms: 2400, text: 'My wedding is in five weeks.' },
  { who: 'agent', stage: 2, ms: 3200, text: 'Congratulations! Five weeks is ideal — enough time for a follow-up touch-up if needed.' },
  { who: 'agent', stage: 3, ms: 3000, text: 'I can book you this Saturday at 10:30 or 12:00. Which works better?' },
  { who: 'caller', stage: 3, ms: 1800, text: '10:30 is good.' },
  { who: 'agent', stage: 4, ms: 3400, text: 'Done — Saturday 10:30 with Dr. Iyer. I have sent the details on WhatsApp. Anything else?' },
  { who: 'caller', stage: 4, ms: 1600, text: 'No, thanks a lot!' },
]
const SLOTS = ['Sat 9:00', 'Sat 10:30', 'Sat 12:00', 'Sat 15:30']

const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

export function CallSimulator() {
  const [idx, setIdx] = useState(-1) // index of last revealed line
  const [playing, setPlaying] = useState(false)
  const [secs, setSecs] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const done = idx >= SCRIPT.length - 1
  const cur = idx >= 0 ? SCRIPT[idx] : null
  const stage = cur?.stage ?? -1
  const booked = idx >= 9

  useEffect(() => {
    if (!playing || done) return
    const t = setTimeout(() => setIdx((i) => i + 1), idx < 0 ? 600 : SCRIPT[idx].ms)
    return () => clearTimeout(t)
  }, [playing, idx, done])
  useEffect(() => { if (done) { const t = setTimeout(() => setPlaying(false), SCRIPT[idx].ms); return () => clearTimeout(t) } }, [done, idx])
  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => setSecs((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [playing])
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }) }, [idx])

  const restart = () => { setIdx(-1); setSecs(0); setPlaying(true) }
  const toggle = () => { if (done) restart(); else setPlaying((p) => !p) }
  const speaking = playing && cur ? cur.who : null
  const callState = idx < 0 && !playing ? 'Not started' : done && !playing ? 'Ended' : playing ? 'Live' : 'Paused'

  return (
    <section id="demo" className="scroll-mt-20 bg-mist py-24 sm:py-28" aria-labelledby="demo-title">
      <div className="container-x">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <SectionHead title={<span id="demo-title">Listen in on a call.</span>} lead="A patient asks about a treatment. The agent answers, qualifies, and books a slot — then hands your team a summary." />
          <div className="flex items-center gap-2">
            <SimBadge />
            <span className="text-[13px] text-mut">Scripted demo, not a real call</span>
          </div>
        </div>

        <div className="mt-12 grid gap-4 lg:grid-cols-[200px_minmax(0,1fr)_300px]">
          {/* timeline */}
          <ol className="hidden flex-col gap-1 lg:flex" aria-label="Conversation timeline">
            {STAGES.map((s, i) => (
              <li key={s} className={cx('relative flex items-center gap-3 rounded-xl px-3 py-3 text-[14px] transition-colors', i === stage ? 'bg-white font-semibold text-ink shadow-sm ring-1 ring-line' : i < stage ? 'text-ink' : 'text-mut')}>
                <span className={cx('grid size-6 place-items-center rounded-full text-[11.5px] font-bold', i < stage || (done && i === stage) ? 'bg-ok text-white' : i === stage ? 'bg-gold text-white' : 'bg-white text-mut ring-1 ring-line')}>{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>

          {/* call */}
          <div className="overflow-hidden rounded-[20px] bg-ink text-white">
            <div className="flex flex-wrap items-center gap-4 border-b border-white/10 p-5">
              <div className="flex items-center gap-3">
                <span className={cx('relative grid size-12 place-items-center rounded-2xl bg-gold font-head text-lg font-bold text-ink', speaking === 'agent' && 'ring-4 ring-gold/30')}>A</span>
                <div><p className="font-semibold">Ananya · AI receptionist</p><p className="text-[12.5px] text-white/55">Smile Studio Dental</p></div>
              </div>
              <div className="ml-auto flex items-center gap-4">
                <span className="font-mono text-[15px] tabular-nums text-white/80" aria-label="Call duration">{fmt(secs)}</span>
                <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold', callState === 'Live' ? 'bg-ok/15 text-[#B9B5FF]' : 'bg-white/10 text-white/65')} role="status">
                  {callState === 'Live' ? <Phone className="size-3.5" /> : <PhoneOff className="size-3.5" />}{callState}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-px bg-white/10">
              {(['agent', 'caller'] as const).map((who) => (
                <div key={who} className="bg-ink p-4">
                  <p className="flex items-center gap-2 text-[12.5px] text-white/60">
                    {who === 'agent' ? 'AI agent' : 'Customer'}
                    {speaking === who && <span className="font-semibold text-gold">speaking</span>}
                  </p>
                  <Waveform active={speaking === who} bars={26} color={who === 'agent' ? 'bg-gold' : 'bg-sky'} className="mt-2 h-9" />
                </div>
              ))}
            </div>

            <div ref={listRef} className="h-[340px] space-y-3 overflow-y-auto p-5" aria-live="polite" aria-label="Call transcript">
              {idx < 0 && (
                <div className="grid h-full place-items-center text-center">
                  <div>
                    <p className="text-white/60">Press play to start the simulated call.</p>
                    <Button variant="gold" size="sm" className="mt-4" onClick={restart}><Play className="size-4" />Play call</Button>
                  </div>
                </div>
              )}
              <AnimatePresence initial={false}>
                {SCRIPT.slice(0, idx + 1).map((l, i) => (
                  <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className={cx('flex gap-2.5', l.who === 'caller' && 'flex-row-reverse')}>
                    <span className={cx('mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-bold', l.who === 'agent' ? 'bg-gold text-white' : 'bg-white/15')}>{l.who === 'agent' ? 'A' : <User className="size-3.5" />}</span>
                    <p className={cx('max-w-[78%] rounded-2xl px-3.5 py-2.5 text-[14px] leading-snug', l.who === 'agent' ? 'rounded-tl-md bg-white/10' : 'rounded-tr-md bg-sky/20')}>{l.text}</p>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>

            <div className="flex items-center gap-2 border-t border-white/10 p-4">
              <Button variant="gold" size="sm" onClick={toggle} aria-label={playing ? 'Pause call' : 'Play call'}>
                {playing ? <Pause className="size-4" /> : <Play className="size-4" />}{playing ? 'Pause' : done ? 'Replay' : idx >= 0 ? 'Resume' : 'Play call'}
              </Button>
              <Button variant="light" size="sm" onClick={restart}><RotateCcw className="size-4" />Restart</Button>
              <div className="ml-auto hidden h-1.5 w-40 overflow-hidden rounded-full bg-white/10 sm:block" aria-hidden>
                <div className="h-full bg-gold transition-all duration-500" style={{ width: `${((idx + 1) / SCRIPT.length) * 100}%` }} />
              </div>
            </div>
          </div>

          {/* outcome */}
          <aside className="flex flex-col gap-4">
            <div className="rounded-[20px] bg-white p-5 ring-1 ring-line">
              <p className="flex items-center gap-2 font-semibold"><CalendarDays className="size-4 text-ink-2" />Dr. Iyer · this Saturday</p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {SLOTS.map((s) => {
                  const offered = stage >= 3 && (s === 'Sat 10:30' || s === 'Sat 12:00')
                  const chosen = booked && s === 'Sat 10:30'
                  return (
                    <div key={s} className={cx('rounded-lg px-2 py-2 text-center text-[13px] font-medium ring-1 transition-all duration-300', chosen ? 'bg-ok text-white ring-ok' : offered ? 'bg-gold-soft text-ink ring-gold' : s === 'Sat 9:00' ? 'bg-hair text-mut/60 ring-transparent line-through' : 'bg-white text-mut ring-line')}>
                      {s}
                    </div>
                  )
                })}
              </div>
              <p className="mt-3 text-[12.5px] text-mut">{booked ? 'Slot confirmed and held in Google Calendar.' : stage >= 3 ? 'Offering open slots…' : 'Live availability from your calendar.'}</p>
            </div>

            <div className="flex-1 rounded-[20px] bg-white p-5 ring-1 ring-line">
              <div className="flex items-center justify-between"><p className="font-semibold">Call outcome</p>{done ? <Pill tone="ok">Booked</Pill> : <Pill tone="mute">In progress</Pill>}</div>
              <dl className="mt-4 space-y-2.5 text-[13.5px]">
                {[
                  ['Intent', stage >= 0 ? 'Teeth whitening' : '—'],
                  ['Concern', idx >= 2 ? 'Sensitive teeth' : '—'],
                  ['Timeline', idx >= 5 ? 'Wedding in 5 weeks' : '—'],
                  ['Lead score', idx >= 6 ? 'Hot · 86/100' : '—'],
                  ['Duration', fmt(secs)],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3"><dt className="text-mut">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
                ))}
              </dl>
              <AnimatePresence>
                {done && (
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-4 rounded-lg bg-mist p-3 text-[13px] leading-relaxed text-ink-2">
                    Summary: Bride-to-be, sensitive teeth, booked whitening Sat 10:30 with Dr. Iyer. Send pre-visit care tips.
                  </motion.p>
                )}
              </AnimatePresence>
            </div>
          </aside>
        </div>
      </div>
    </section>
  )
}
