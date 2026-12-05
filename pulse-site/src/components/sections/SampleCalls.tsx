// Recorded sample calls: a phone that plays the call with a live transcript, and a breakdown of what the agent did.
// Recordings are scripted examples voiced with Sarvam AI (see pulse-server/scripts/make-sample-calls.ts).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { CheckCircle2, Pause, Play, RotateCcw, Sparkles } from 'lucide-react'
import data from '../../data/sampleCalls.json'
import { Pill, cx, outcomeTone } from '../ui'

export type SampleTurn = { role: 'agent' | 'caller'; text: string; note?: string; start: number; end: number }
export type SampleCall = {
  id: string; title: string; industry: string; kind: string; business: string; outcome: string; score: number; summary: string
  agent: { name: string }; caller: { name: string }; turns: SampleTurn[]; duration: number; audio: string
}
const CALLS = data as SampleCall[]
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

type Player = { calls: SampleCall[]; call: SampleCall; pick: number; select: (i: number) => void; playing: boolean; toggle: () => void; seek: (t: number) => void; t: number; current: number; done: boolean }
const Ctx = createContext<Player | null>(null)
const usePlayer = () => useContext(Ctx)!

export function SamplePlayerProvider({ children }: { children: ReactNode }) {
  const audio = useRef<HTMLAudioElement | null>(null)
  const [pick, setPick] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(0)
  const call = CALLS[pick]

  useEffect(() => {
    const a = new Audio(call.audio)
    a.preload = 'metadata'
    audio.current = a
    let raf = 0
    const tick = () => { setT(a.currentTime); raf = requestAnimationFrame(tick) }
    a.onplay = () => { setPlaying(true); raf = requestAnimationFrame(tick) }
    a.onpause = () => { setPlaying(false); cancelAnimationFrame(raf); setT(a.currentTime) }
    a.onended = () => { setPlaying(false); cancelAnimationFrame(raf); setT(call.duration) }
    setT(0)
    return () => { a.pause(); cancelAnimationFrame(raf); a.src = '' }
  }, [call])

  const toggle = useCallback(() => {
    const a = audio.current
    if (!a) return
    if (a.paused) { if (a.ended || a.currentTime >= call.duration - 0.2) a.currentTime = 0; void a.play() } else a.pause()
  }, [call])
  const seek = useCallback((s: number) => { const a = audio.current; if (!a) return; a.currentTime = s; setT(s); if (a.paused) void a.play() }, [])
  const select = useCallback((i: number) => { setPick(i); setPlaying(false) }, [])
  // The line being spoken now, or the last one that finished.
  const current = useMemo(() => { let c = -1; call.turns.forEach((x, i) => { if (t >= x.start - 0.05) c = i }); return c }, [t, call])
  const done = t >= call.duration - 0.3

  return <Ctx.Provider value={{ calls: CALLS, call, pick, select, playing, toggle, seek, t, current, done }}>{children}</Ctx.Provider>
}

/** The phone with the recorded call. */
export function SamplePhone() {
  const p = usePlayer()
  const { call } = p
  const scroller = useRef<HTMLDivElement>(null)
  const shown = call.turns.slice(0, p.current + 1)
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }) }, [p.current])
  const speaking = p.playing && p.current >= 0 && p.t <= call.turns[p.current].end
  const who = p.current >= 0 ? call.turns[p.current].role : 'agent'
  const note = p.current >= 0 ? [...call.turns.slice(0, p.current + 1)].reverse().find((x) => x.note)?.note : undefined

  return (
    <div className="flex flex-col items-center">
      <div className="mb-5 flex flex-wrap justify-center gap-2" role="tablist" aria-label="Sample calls">
        {p.calls.map((c, i) => (
          <button key={c.id} role="tab" aria-selected={i === p.pick} onClick={() => p.select(i)}
            className={cx('rounded-full px-3.5 py-1.5 text-[13px] font-medium ring-1 transition', i === p.pick ? 'bg-ink text-white ring-ink' : 'bg-white text-ink/75 ring-line hover:ring-ink/30')}>
            {c.industry}
          </button>
        ))}
      </div>

      <div className="relative">
        <div className="relative w-[300px] rounded-[46px] bg-ink-3 p-3 shadow-[0_50px_100px_-40px_rgb(14_16_48/0.55)] sm:w-[320px]">
          <div className="absolute left-1/2 top-3 z-10 h-6 w-28 -translate-x-1/2 rounded-b-2xl bg-ink-3" aria-hidden />
          <div className="flex h-[580px] flex-col overflow-hidden rounded-[36px] bg-white">
            <div className="flex items-center justify-between px-7 pt-3 text-[12px] font-semibold text-ink"><span>9:41</span><span className="h-2.5 w-4 rounded-sm bg-ink" aria-hidden /></div>
            <div className="mt-5 flex flex-col items-center px-6 text-center">
              <div className="relative">
                {speaking && <span className="absolute inset-0 rounded-full bg-gold/25 motion-safe:animate-ping" aria-hidden />}
                <span className="relative grid size-16 place-items-center rounded-full bg-ink font-head text-[22px] font-semibold text-white">{call.agent.name[0]}</span>
              </div>
              <p className="mt-3 text-[17px] font-semibold text-ink">{call.agent.name} · AI agent</p>
              <p className="text-[12.5px] text-mut">{call.business}</p>
              <p className="mt-1.5 text-[12.5px] font-medium tabular-nums text-gold-2" role="status">
                {p.done ? 'Call ended' : p.playing ? `${speaking ? (who === 'agent' ? `${call.agent.name} speaking` : `${call.caller.name} speaking`) : 'Listening'} · ${clock(p.t)}` : p.t > 0 ? `Paused · ${clock(p.t)}` : `${call.kind} · ${clock(call.duration)}`}
              </p>
            </div>

            <div ref={scroller} className="mx-3.5 mt-4 flex-1 space-y-2 overflow-y-auto rounded-2xl bg-mist p-3" aria-live="polite">
              {!shown.length && <p className="px-3 pt-16 text-center text-[13.5px] leading-relaxed text-mut">Press play to hear a recorded sample call. The transcript follows along.</p>}
              {shown.map((x, i) => (
                <motion.div key={`${call.id}-${i}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={cx('flex', x.role === 'agent' ? 'justify-start' : 'justify-end')}>
                  <p className={cx('max-w-[86%] rounded-2xl px-3 py-2 text-[12.5px] leading-snug', x.role === 'agent' ? 'rounded-bl-md bg-white text-ink ring-1 ring-line' : 'rounded-br-md bg-ink text-white')}>{x.text}</p>
                </motion.div>
              ))}
              {p.done && (
                <div className="rounded-xl border border-ok/20 bg-ok-soft px-3 py-2 text-[12px] text-ok"><CheckCircle2 className="mr-1 inline size-3.5" />{call.outcome} · saved to CRM</div>
              )}
            </div>

            <div className="px-6 pt-3">
              <div className="h-1 overflow-hidden rounded-full bg-hair"><div className="h-1 rounded-full bg-ink" style={{ width: `${Math.min(100, (p.t / call.duration) * 100)}%` }} /></div>
            </div>
            <div className="flex items-center justify-center gap-4 pb-7 pt-3">
              <button onClick={p.toggle} aria-label={p.playing ? 'Pause sample call' : p.done ? 'Play again' : 'Play sample call'}
                className="grid size-14 place-items-center rounded-full bg-ink text-white shadow-lg transition hover:bg-ink-2">
                {p.playing ? <Pause className="size-6" /> : p.done ? <RotateCcw className="size-6" /> : <Play className="ml-0.5 size-6" />}
              </button>
            </div>
          </div>
        </div>
      </div>
      <div className="mt-4 h-[86px] w-[300px] sm:w-[320px]" aria-live="polite">
        <AnimatePresence mode="wait">
          <motion.div key={note ?? 'idle'} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }}
            className="rounded-2xl border border-line bg-white px-4 py-3 shadow-[0_12px_30px_-20px_rgb(14_16_48/0.35)]">
            <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-gold-2"><Sparkles className="size-3.5" />What the agent is doing</p>
            <p className="mt-0.5 line-clamp-2 text-[13.5px] leading-snug text-ink">{note && p.t > 0 ? note : 'Press play to follow the call step by step'}</p>
          </motion.div>
        </AnimatePresence>
      </div>
      <p className="mt-3 max-w-[320px] text-center text-[12px] text-mut">Sample call with a scripted caller. Both voices are generated with Sarvam AI.</p>
    </div>
  )
}

/** Step-by-step breakdown of the selected call, synced with the phone. */
export function SampleBreakdown() {
  const p = usePlayer()
  const { call } = p
  const steps = call.turns.map((x, i) => ({ ...x, i })).filter((x) => x.note)
  return (
    <section id="sample-call" className="border-t border-line bg-mist py-20 sm:py-24">
      <div className="container-x">
        <div className="max-w-2xl">
          <h2 className="text-[clamp(28px,3.4vw,42px)] leading-[1.1] text-ink">How the call turned into a {call.outcome === 'Booked' ? 'booking' : 'qualified lead'}</h2>
          <p className="mt-4 text-[17px] leading-relaxed text-mut">{call.title}: each step the agent took, and what Pulse saved at the end. Click a step to hear it.</p>
        </div>
        <div className="mt-12 grid gap-6 lg:grid-cols-[1.25fr_0.75fr]">
          <ol className="overflow-hidden rounded-3xl border border-line bg-white">
            {steps.map((s) => {
              const active = p.current === s.i || (p.current > s.i && p.current < (steps.find((n) => n.i > s.i)?.i ?? Infinity))
              const past = p.current > s.i
              return (
                <li key={s.i}>
                  <button onClick={() => p.seek(s.start)} className={cx('flex w-full items-start gap-4 border-b border-hair px-5 py-4 text-left transition last:border-0 sm:px-6', active ? 'bg-gold-soft' : 'hover:bg-mist/60')}>
                    <span className={cx('mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold', active ? 'bg-gold text-white' : past ? 'bg-ink text-white' : 'bg-hair text-mut')}>{past && !active ? '✓' : steps.indexOf(s) + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold text-ink">{s.note}</span>
                      <span className="mt-1 block text-[13.5px] leading-relaxed text-mut">“{s.text}”</span>
                    </span>
                    <span className="shrink-0 text-[12.5px] tabular-nums text-mut">{clock(s.start)}</span>
                  </button>
                </li>
              )
            })}
          </ol>
          <div className="space-y-4">
            <div className="rounded-3xl border border-line bg-white p-6">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-ink">Saved after the call</p>
                <Pill tone={outcomeTone(call.outcome)}>{call.outcome}</Pill>
              </div>
              <dl className="mt-5 space-y-3 text-[14px]">
                <div className="flex justify-between"><dt className="text-mut">Lead</dt><dd className="font-medium text-ink">{call.caller.name}</dd></div>
                <div className="flex justify-between"><dt className="text-mut">Lead score</dt><dd className="font-medium text-ink">{call.score} / 100</dd></div>
                <div className="flex justify-between"><dt className="text-mut">Call length</dt><dd className="font-medium text-ink">{clock(call.duration)}</dd></div>
              </dl>
              <div className="mt-5 rounded-2xl bg-mist p-4">
                <p className="text-[12.5px] font-medium text-mut">AI summary</p>
                <p className="mt-1 text-[14px] leading-relaxed text-ink">{call.summary}</p>
              </div>
            </div>
            <div className="rounded-3xl bg-ink p-6 text-white">
              <p className="font-semibold">Talk to your own agent live</p>
              <p className="mt-1.5 text-[14px] leading-relaxed text-white/65">Create a free account, set up your agent, and test it in your browser. Every test call is recorded and transcribed like this one.</p>
              <a href="/signup" className="mt-4 inline-flex h-10 items-center rounded-xl bg-white px-4 text-[14px] font-semibold text-ink hover:bg-white/90">Start free</a>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
