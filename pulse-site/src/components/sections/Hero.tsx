import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { CalendarCheck, Mic, PhoneCall, Play, RotateCcw, Sparkles } from 'lucide-react'
import { LANGUAGES, VOICES } from '../../config/site'
import { Button, LiveDot, Pill, SimBadge, Waveform, cx } from '../ui'

/* Turns a free-text business task into an example agent configuration (client-side template, not AI). */
type Profile = { domain: string; questions: string[]; action: string; outcome: string; convo: [string, string][] }
function profileFor(task: string, agent: string, biz: string): Profile {
  const t = task.toLowerCase()
  if (/(flat|property|real|site visit|bhk|plot|villa)/.test(t))
    return { domain: 'Real estate', questions: ['Budget range', 'Preferred locality', 'Move-in timeline'], action: 'Book site visit', outcome: 'Site visit booked · Sat 11:00', convo: [['agent', `Hi, this is ${agent} from ${biz}. You enquired about a home with us — is now a good time?`], ['caller', 'Yes, I am looking for a 2BHK.'], ['agent', 'Great. Which area do you prefer, and what budget are you working with?'], ['caller', 'Whitefield, around 80 lakh.'], ['agent', 'We have two options that fit. Can I book a site visit for Saturday at 11?'], ['caller', 'Saturday works.']] }
  if (/(clinic|doctor|patient|dental|hospital|appointment|consult)/.test(t))
    return { domain: 'Healthcare', questions: ['Reason for visit', 'Preferred doctor', 'Preferred day'], action: 'Book consultation', outcome: 'Consultation booked · Thu 16:30', convo: [['agent', `Hello, you have reached ${biz}. This is ${agent}. How can I help?`], ['caller', 'I need a check-up this week.'], ['agent', 'Of course. Dr. Rao is free Thursday at 4:30 or Friday at 11. Which suits you?'], ['caller', 'Thursday, please.'], ['agent', 'Booked. I will send a reminder the day before.'], ['caller', 'Thank you.']] }
  if (/(admission|course|student|college|school|coaching)/.test(t))
    return { domain: 'Education', questions: ['Course of interest', 'Current qualification', 'Intake'], action: 'Book counselling call', outcome: 'Counselling booked · Mon 17:00', convo: [['agent', `Hi, this is ${agent} from ${biz}. Thanks for your interest in our programmes.`], ['caller', 'I wanted to know about fees.'], ['agent', 'Sure. Which course are you considering, and when would you like to start?'], ['caller', 'The MBA, next intake.'], ['agent', 'A counsellor can walk you through fees and scholarships. Is Monday at 5 good?'], ['caller', 'Yes.']] }
  if (/(order|cart|cod|delivery|shop|store)/.test(t))
    return { domain: 'E-commerce', questions: ['Confirm order', 'Delivery address', 'Preferred time'], action: 'Confirm order', outcome: 'Order confirmed · Evening delivery', convo: [['agent', `Hi, this is ${agent} from ${biz}, calling about your cash-on-delivery order.`], ['caller', 'Yes, I placed it yesterday.'], ['agent', 'Can I confirm the delivery address ends with Indiranagar?'], ['caller', 'That is right.'], ['agent', 'Would you like it delivered in the evening?'], ['caller', 'After 6, please.']] }
  return { domain: 'General', questions: ['Need', 'Budget', 'Decision timeline'], action: 'Book a meeting', outcome: 'Meeting booked · Tue 15:00', convo: [['agent', `Hi, this is ${agent} from ${biz}. You reached out to us recently — is now a good time?`], ['caller', 'Sure, go ahead.'], ['agent', 'What are you hoping to get done, and by when?'], ['caller', 'We need help within this month.'], ['agent', 'That fits. Could I set up a short call with our team on Tuesday at 3?'], ['caller', 'Works for me.']] }
}

const PRESETS = ['Call property enquiries and book site visits', 'Answer clinic calls and book consultations', 'Follow up on admission enquiries', 'Confirm cash-on-delivery orders']
type Status = 'ready' | 'dialing' | 'live' | 'done'

function AgentBuilder() {
  const [name, setName] = useState('Meera')
  const [lang, setLang] = useState('Hinglish')
  const [voice, setVoice] = useState(VOICES[0].id)
  const [task, setTask] = useState(PRESETS[0])
  const [status, setStatus] = useState<Status>('ready')
  const [shown, setShown] = useState(0)
  const timers = useRef<number[]>([])
  const p = useMemo(() => profileFor(task, name || 'your agent', 'Sharma Realty'), [task, name])
  const v = VOICES.find((x) => x.id === voice)!

  const clear = () => { timers.current.forEach(clearTimeout); timers.current = [] }
  useEffect(() => () => clear(), [])
  useEffect(() => { clear(); setStatus('ready'); setShown(0) }, [task, name, lang, voice])

  const run = () => {
    clear(); setShown(0); setStatus('dialing')
    timers.current.push(window.setTimeout(() => setStatus('live'), 1100))
    p.convo.forEach((_, i) => timers.current.push(window.setTimeout(() => setShown(i + 1), 1400 + i * 1100)))
    timers.current.push(window.setTimeout(() => setStatus('done'), 1600 + p.convo.length * 1100))
  }

  const statusLabel = { ready: 'Ready to test', dialing: 'Dialling…', live: 'On call', done: 'Call complete' }[status]

  return (
    <div className="relative rounded-[22px] bg-white p-1.5 shadow-[0_40px_90px_-40px_rgb(14_16_48/0.45)] ring-1 ring-line">
      <div className="grid overflow-hidden rounded-[18px] md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        {/* config */}
        <div className="space-y-4 bg-mist p-5">
          <div className="flex items-center justify-between">
            <p className="font-head text-[17px] font-bold">Build an agent</p>
            <SimBadge />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 sm:col-span-1">
              <label className="label" htmlFor="hb-name">Agent name</label>
              <input id="hb-name" className="field" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="label" htmlFor="hb-lang">Language</label>
              <select id="hb-lang" className="field" value={lang} onChange={(e) => setLang(e.target.value)}>{LANGUAGES.map((l) => <option key={l}>{l}</option>)}</select>
            </div>
          </div>
          <fieldset>
            <legend className="label">Voice</legend>
            <div className="flex flex-wrap gap-1.5">
              {VOICES.slice(0, 4).map((x) => (
                <button key={x.id} type="button" onClick={() => setVoice(x.id)} aria-pressed={voice === x.id}
                  className={cx('inline-flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-[13px] font-medium ring-1 transition', voice === x.id ? 'bg-ink text-white ring-ink' : 'bg-white ring-line hover:ring-ink/30')}>
                  <span className="grid size-6 place-items-center rounded-full font-head text-[11px] font-bold text-white" style={{ background: x.color }}>{x.agentName[0]}</span>
                  {x.style.split(',')[0]}
                </button>
              ))}
            </div>
          </fieldset>
          <div>
            <label className="label" htmlFor="hb-task">What should it do?</label>
            <textarea id="hb-task" className="field min-h-[76px] resize-none" value={task} maxLength={140} onChange={(e) => setTask(e.target.value)} placeholder="e.g. Call new leads and book demos" />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PRESETS.slice(1).map((pr) => (
                <button key={pr} type="button" onClick={() => setTask(pr)} className="rounded-md bg-white px-2 py-1 text-[12px] text-mut ring-1 ring-line hover:text-ink">{pr.split(' ').slice(0, 3).join(' ')}</button>
              ))}
            </div>
          </div>
          <div className="rounded-xl bg-white p-3 ring-1 ring-line">
            <p className="text-[12.5px] text-mut">Generated plan · {p.domain}</p>
            <ul className="mt-2 space-y-1 text-[13.5px]">
              {p.questions.map((q) => <li key={q} className="flex items-center gap-2"><span className="size-1.5 rounded-full bg-gold" />Asks: {q.toLowerCase()}</li>)}
              <li className="flex items-center gap-2 font-semibold"><CalendarCheck className="size-3.5 text-ok" />Then: {p.action.toLowerCase()}</li>
            </ul>
          </div>
        </div>

        {/* call preview */}
        <div className="flex min-h-[460px] flex-col bg-ink p-5 text-white">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-2xl font-head text-lg font-bold" style={{ background: v.color }}>{(name || 'A')[0].toUpperCase()}</span>
            <div className="min-w-0">
              <p className="truncate font-semibold">{name || 'Your agent'}</p>
              <p className="text-[12.5px] text-white/55">{lang} · {v.style}</p>
            </div>
            <span className={cx('ml-auto inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold', status === 'live' ? 'bg-ok/15 text-[#B9B5FF]' : status === 'done' ? 'bg-gold/15 text-gold' : 'bg-white/10 text-white/70')} role="status" aria-live="polite">
              {status === 'live' && <LiveDot />}{statusLabel}
            </span>
          </div>
          <Waveform active={status === 'live'} bars={40} className="mt-5 h-12 w-full justify-between" />
          <div className="mt-4 flex-1 space-y-2 overflow-hidden" aria-live="polite">
            {status === 'ready' && <p className="pt-10 text-center text-[14px] text-white/50">Press “Run test call” to hear how {name || 'your agent'} would handle this task.</p>}
            {status === 'dialing' && <p className="pt-10 text-center text-[14px] text-white/60">Dialling a test contact…</p>}
            <AnimatePresence initial={false}>
              {p.convo.slice(0, shown).map(([who, text], i) => (
                <motion.div key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cx('flex', who === 'agent' ? 'justify-start' : 'justify-end')}>
                  <p className={cx('max-w-[86%] rounded-2xl px-3 py-2 text-[13.5px] leading-snug', who === 'agent' ? 'rounded-bl-md bg-white/10' : 'rounded-br-md bg-gold text-white')}>{text}</p>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
          <AnimatePresence>
            {status === 'done' && (
              <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-3 flex items-center gap-3 rounded-xl bg-white px-3 py-2.5 text-ink">
                <CalendarCheck className="size-5 text-ok" />
                <div className="text-[13px]"><p className="font-semibold">{p.outcome}</p><p className="text-mut">Summary saved · CRM updated · WhatsApp sent</p></div>
                <Pill tone="ok" className="ml-auto">Booked</Pill>
              </motion.div>
            )}
          </AnimatePresence>
          <div className="mt-4 flex gap-2">
            <Button variant="gold" size="sm" className="flex-1" onClick={run} disabled={status === 'dialing' || status === 'live'}>
              {status === 'done' ? <RotateCcw className="size-4" /> : <Play className="size-4" />}{status === 'done' ? 'Run again' : 'Run test call'}
            </Button>
            <Button variant="light" size="sm" to={`/signup?agent=${encodeURIComponent(name)}`}>Save agent</Button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function Hero() {
  return (
    <section className="relative overflow-hidden" aria-labelledby="hero-title">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[560px] bg-[radial-gradient(60%_60%_at_80%_0%,rgb(75_68_214/0.10),transparent_70%),radial-gradient(50%_50%_at_10%_10%,rgb(75_68_214/0.08),transparent_70%)]" />
      <div className="container-x relative grid items-center gap-12 pb-20 pt-12 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.15fr)] lg:pb-28 lg:pt-16">
        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }}>
          <a href="#demo" className="inline-flex items-center gap-2 rounded-full bg-mist py-1 pl-1 pr-3 text-[13px] font-medium text-ink-2 ring-1 ring-line hover:ring-ink/20">
            <span className="inline-flex items-center gap-1 rounded-full bg-ink px-2 py-0.5 text-[11.5px] font-semibold text-white"><Sparkles className="size-3" />New</span>
            Agents now switch language mid-call
          </a>
          <h1 id="hero-title" className="mt-6 text-[clamp(40px,5.4vw,66px)] font-extrabold leading-[0.98] tracking-[-0.035em]">
            Your AI voice workforce.
            <span className="mt-1 block text-ink/45">Built to work around the clock.</span>
          </h1>
          <p className="mt-6 max-w-[34rem] text-[18px] leading-relaxed text-mut">
            Automate conversations, qualify leads, manage customer calls, and turn every interaction into a measurable business outcome.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button to="/signup" variant="gold" size="lg"><Mic className="size-4" />Build your AI agent</Button>
            <Button to="/#demo" variant="ghost" size="lg"><PhoneCall className="size-4" />Explore live demo</Button>
          </div>
          <dl className="mt-10 grid max-w-md grid-cols-3 gap-6 border-t border-line pt-6 text-[13px] text-mut">
            <div><dt>Languages</dt><dd className="font-head text-[22px] font-bold text-ink">8</dd></div>
            <div><dt>Always on</dt><dd className="font-head text-[22px] font-bold text-ink">24/7</dd></div>
            <div><dt>Setup time</dt><dd className="font-head text-[22px] font-bold text-ink">~10 min</dd></div>
          </dl>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.15, ease: [0.2, 0.8, 0.2, 1] }}>
          <AgentBuilder />
        </motion.div>
      </div>
    </section>
  )
}
