// Incoming calls setup: a guided list of everything the AI receptionist needs, in order.
// The agent answers callers only from what is written here and books only inside these hours.
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check, Pencil, Plus, Trash2 } from 'lucide-react'
import { app, type AgentRec, type BusinessNumber, type BusinessProfile, type ServiceRec } from '../../services/app'
import { Card, ErrorNote, Page } from '../../components/app/AppLayout'
import { Button, Pill, cx } from '../../components/ui'
import { useSeo } from '../../hooks/useSeo'

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
type TextKey = 'about' | 'hours' | 'locations' | 'contact' | 'policies' | 'faq' | 'booking_info' | 'greeting'
const TEXT: Record<TextKey, { label: string; hint: string; rows: number; max: number }> = {
  about: { label: 'About the business', hint: 'What you do, who you serve, what makes you different.', rows: 4, max: 4000 },
  hours: { label: 'Working hours', hint: 'For example: Monday to Saturday, 9 am to 6 pm. Closed on Sundays and public holidays.', rows: 2, max: 800 },
  locations: { label: 'Locations and service areas', hint: 'Branch addresses, areas you cover, parking or landmarks.', rows: 3, max: 2000 },
  contact: { label: 'Contact details callers may get', hint: 'Email, WhatsApp, website.', rows: 2, max: 800 },
  policies: { label: 'Policies', hint: 'Cancellation, rescheduling, refunds, payment methods, warranty. The agent follows these exactly.', rows: 5, max: 6000 },
  faq: { label: 'Frequently asked questions', hint: 'One question and answer per line works well: Q: Do you bring supplies? A: Yes, all included.', rows: 7, max: 10000 },
  booking_info: { label: 'How bookings work', hint: 'What callers should know: advance payment, what to keep ready, how long it takes.', rows: 3, max: 2000 },
  greeting: { label: 'Greeting', hint: 'The first thing callers hear. Leave empty for: “Hello! Thank you for calling …, how can I help you today?”', rows: 2, max: 300 },
}

type SetupState = { p: BusinessProfile | null; services: ServiceRec[] | null; numbers: BusinessNumber[] | null; agents: AgentRec[] }
/** The six things incoming calls need; shared with the overview and home pages. */
export function setupSteps({ p, services, numbers, agents }: SetupState) {
  const days = (p?.open_days ?? '').split(',').filter(Boolean)
  const answering = agents.find((a) => a.id === numbers?.find((n) => n.agent_id)?.agent_id)
  return [
    { id: 'business', title: 'Your business', done: Boolean(p?.about.trim() && p?.hours.trim()) },
    { id: 'services', title: 'Services and prices', done: Boolean(services?.length) },
    { id: 'answers', title: 'Policies and common questions', done: Boolean(p?.policies.trim() || p?.faq.trim()) },
    { id: 'hours', title: 'Appointment hours', done: Boolean(p && days.length && p.close_hour > p.open_hour) },
    { id: 'agent', title: 'Who answers', done: Boolean((answering ?? agents[0])?.transfer_number) },
    { id: 'number', title: 'Business phone number', done: Boolean(numbers?.some((n) => n.active && n.agent_id)) },
  ]
}

export default function Setup() {
  useSeo('Set up incoming calls', 'Everything your AI receptionist needs.')
  const [p, setP] = useState<BusinessProfile | null>(null)
  const [services, setServices] = useState<ServiceRec[] | null>(null)
  const [numbers, setNumbers] = useState<BusinessNumber[] | null>(null)
  const [agents, setAgents] = useState<AgentRec[]>([])
  const [dirty, setDirty] = useState(false)
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    const fail = (e: Error) => setErr(e.message)
    void app.business().then(setP).catch(fail)
    void app.services().then(setServices).catch(fail)
    void app.numbers().then(setNumbers).catch(fail)
    void app.agents().then(setAgents).catch(fail)
  }, [])
  // Links like /app/inbound/setup#number land on that step once the page has loaded.
  const loaded = Boolean(p)
  useEffect(() => { if (loaded && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' }) }, [loaded])
  // Warn before leaving with unsaved text.
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])
  const set = <K extends keyof BusinessProfile>(k: K, v: BusinessProfile[K]) => { setP((x) => (x ? { ...x, [k]: v } : x)); setSaved(''); setDirty(true) }
  const days = (p?.open_days ?? '').split(',').filter(Boolean).map(Number)
  const toggleDay = (d: number) => set('open_days', (days.includes(d) ? days.filter((x) => x !== d) : [...days, d]).sort().join(','))
  const save = async () => {
    if (!p) return
    setBusy(true); setErr('')
    try { setP(await app.saveBusiness(p)); setDirty(false); setSaved('Saved. Your agent uses this from the next call.') } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const text = (k: TextKey) => (
    <Field key={k} label={TEXT[k].label} hint={TEXT[k].hint} id={`kb-${k}`} count={`${String(p?.[k] ?? '').length} / ${TEXT[k].max}`}>
      <textarea id={`kb-${k}`} className="field min-h-0 py-2.5" rows={TEXT[k].rows} maxLength={TEXT[k].max} value={String(p?.[k] ?? '')} onChange={(e) => set(k, e.target.value)} />
    </Field>
  )

  const steps = [...setupSteps({ p, services, numbers, agents }), { id: 'test', title: 'Try it as a caller', done: false }]
  const doneCount = steps.filter((s) => s.done).length
  const testAgent = agents.find((a) => a.id === numbers?.find((n) => n.agent_id)?.agent_id) ?? agents[0]

  return (
    <Page title="Set up incoming calls" lead="Fill these in once. Your agent answers callers only from what you write here. When something is missing it says so and takes a callback instead of guessing.">
      <ErrorNote msg={err} />
      {!p ? <p className="py-10 text-center text-mut">Loading…</p> : (
        <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
          <nav aria-label="Setup steps" className="lg:sticky lg:top-6 lg:self-start">
            <p className="text-[13px] text-mut"><span className="font-semibold text-ink">{doneCount} of 6</span> done</p>
            <div className="mt-2 h-1.5 rounded-full bg-mist"><div className="h-1.5 rounded-full bg-ok transition-[width]" style={{ width: `${(doneCount / 6) * 100}%` }} /></div>
            <ol className="mt-4 hidden space-y-0.5 lg:block">
              {steps.map((s, i) => (
                <li key={s.id}><a href={`#${s.id}`} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[14px] hover:bg-mist">
                  <StepDot n={i + 1} done={s.done} /><span className={cx(s.done && 'text-mut')}>{s.title}</span>
                </a></li>
              ))}
            </ol>
          </nav>

          <div className="min-w-0 space-y-5">
            <Step n={1} {...steps[0]} lead="What callers usually ask first: what you do, where you are and when you are open.">
              {text('about')}{text('hours')}{text('locations')}{text('contact')}
            </Step>
            <Step n={2} {...steps[1]} lead="The agent quotes these prices and books only these services. Changes here save on their own.">
              <Services list={services} setList={setServices} />
            </Step>
            <Step n={3} {...steps[2]} lead="Rules the agent follows exactly, and ready answers for common questions.">
              {text('policies')}{text('faq')}{text('booking_info')}
            </Step>
            <Step n={4} {...steps[3]} lead="The agent offers only free slots inside these hours and never double-books.">
              <div>
                <p className="text-[13px] font-medium">Open on</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Open days">
                  {DAYS.map((d, i) => (
                    <button key={d} type="button" aria-pressed={days.includes(i)} onClick={() => toggleDay(i)}
                      className={cx('h-9 w-11 rounded-lg border text-[13px] font-medium', days.includes(i) ? 'border-ink bg-ink text-white' : 'border-line text-mut hover:border-ink/30')}>{d}</button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Num label="Opens at" suffix=":00" value={p.open_hour} min={0} max={23} onChange={(v) => set('open_hour', v)} />
                <Num label="Closes at" suffix=":00" value={p.close_hour} min={1} max={24} onChange={(v) => set('close_hour', v)} />
                <Num label="Slot length" suffix="min" value={p.slot_minutes} min={10} max={240} onChange={(v) => set('slot_minutes', v)} />
                <Num label="Bookings per slot" value={p.slot_capacity} min={1} max={50} onChange={(v) => set('slot_capacity', v)} />
              </div>
            </Step>
            <Step n={5} {...steps[4]} lead="How the call opens, which agent answers and where it sends callers who want a person.">
              {text('greeting')}
              <WhoAnswers agents={agents} setAgents={setAgents} numbers={numbers} setNumbers={setNumbers} onError={setErr} />
            </Step>
            <Step n={6} {...steps[5]} lead="We connect a phone number to your account. Your agent then answers every call on it, day and night.">
              <NumberStatus numbers={numbers} />
            </Step>
            <Step n={7} {...steps[6]} lead="Talk to your agent in the browser as if you were a customer. Nothing is dialled.">
              {testAgent ? (
                <div className="flex flex-wrap items-center gap-3">
                  <Button to={`/app/agents/${testAgent.id}?test=inbound`} size="sm">Call {testAgent.name} as a customer</Button>
                  {dirty && <span className="text-[13px] text-warn">Save your changes first so the agent knows them.</span>}
                </div>
              ) : <Button to="/app/agents/new" size="sm">Create an agent first</Button>}
            </Step>

            <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center justify-end gap-3 rounded-2xl border border-line bg-white/95 px-4 py-3 shadow-sm backdrop-blur lg:bottom-4">
              <span className="text-[13px] text-mut" role="status">{saved || (dirty ? 'You have unsaved changes.' : 'Everything is saved.')}</span>
              <Button onClick={() => void save()} disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save changes'}</Button>
            </div>
          </div>
        </div>
      )}
    </Page>
  )
}

function StepDot({ n, done }: { n: number; done: boolean }) {
  return <span className={cx('grid size-6 shrink-0 place-items-center rounded-full text-[12px] font-semibold', done ? 'bg-ok text-white' : 'border border-line text-mut')}>{done ? <Check className="size-3.5" aria-label="Done" /> : n}</span>
}

function Step({ n, id, title, done, lead, children }: { n: number; id: string; title: string; done: boolean; lead: string; children: ReactNode }) {
  return (
    <Card className="p-5">
      <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-6">
        <div className="flex items-start gap-3">
          <StepDot n={n} done={done} />
          <div className="min-w-0"><h2 id={`${id}-h`} className="font-semibold leading-6">{title}</h2><p className="text-[13.5px] text-mut">{lead}</p></div>
        </div>
        <div className="mt-4 space-y-5 sm:pl-9">{children}</div>
      </section>
    </Card>
  )
}

function WhoAnswers({ agents, setAgents, numbers, setNumbers, onError }: {
  agents: AgentRec[]; setAgents: (f: (a: AgentRec[]) => AgentRec[]) => void
  numbers: BusinessNumber[] | null; setNumbers: (f: (n: BusinessNumber[] | null) => BusinessNumber[] | null) => void; onError: (m: string) => void
}) {
  const agent = agents.find((a) => a.id === numbers?.find((n) => n.agent_id)?.agent_id) ?? agents[0]
  const [transfer, setTransfer] = useState(agent?.transfer_number ?? '')
  const [note, setNote] = useState('')
  useEffect(() => { setTransfer(agent?.transfer_number ?? ''); setNote('') }, [agent?.id, agent?.transfer_number])
  if (!agents.length) return <p className="text-[14px] text-mut">You have no agents yet. <Link to="/app/agents/new" className="font-medium text-ink-2 underline">Create one</Link>, then come back here.</p>
  const pick = async (n: BusinessNumber, agentId: string) => {
    const a = agents.find((x) => x.id === agentId)
    setNumbers((xs) => xs?.map((x) => (x.id === n.id ? { ...x, agent_id: agentId || null, agent_name: a?.name ?? null, agent_engine: a?.engine ?? null, can_transfer: a?.transfer_number ? 1 : 0 } : x)) ?? null)
    try { await app.setNumberAgent(n.id, agentId) } catch (e) { onError((e as Error).message) }
  }
  const saveTransfer = async () => {
    if (!agent) return
    setNote('')
    try {
      const a = await app.saveAgent({ id: agent.id, transfer_number: transfer.trim() || null })
      setAgents((xs) => xs.map((x) => (x.id === a.id ? a : x))); setNote('Saved.')
    } catch (e) { setNote((e as Error).message) }
  }
  return (
    <div className="space-y-4">
      {numbers?.length ? numbers.map((n) => (
        <div key={n.id}>
          <label className="text-[13px] font-medium" htmlFor={`agent-${n.id}`}>Agent answering {n.number}</label>
          <select id={`agent-${n.id}`} className="field mt-1" value={n.agent_id ?? ''} onChange={(e) => void pick(n, e.target.value)}>
            <option value="">No one (callers hear a busy tone)</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
      )) : <p className="text-[13.5px] text-mut">Once your number is connected, you choose its agent here. Until then, {agent?.name} answers your browser tests.</p>}
      {agent && (
        <div>
          <label className="text-[13px] font-medium" htmlFor="transfer">Team phone for callers who want a person</label>
          <div className="mt-1 flex gap-2">
            <input id="transfer" className="field" type="tel" inputMode="tel" autoComplete="off" placeholder="+919876543210" maxLength={20} value={transfer} onChange={(e) => { setTransfer(e.target.value); setNote('') }} />
            <Button size="sm" variant="ghost" className="h-11 shrink-0" onClick={() => void saveTransfer()} disabled={transfer.trim() === (agent.transfer_number ?? '')}>Save</Button>
          </div>
          <p className="mt-1 text-[12.5px] text-mut" role="status">{note || `Used by ${agent.name}. Optional: without it, the agent takes a callback request and alerts you.`}</p>
        </div>
      )}
    </div>
  )
}

function NumberStatus({ numbers }: { numbers: BusinessNumber[] | null }) {
  const [req, setReq] = useState<{ created_at: string } | null | undefined>(undefined)
  const [msg, setMsg] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { void app.numberRequest().then(setReq).catch(() => setReq(null)) }, [])
  if (numbers === null || req === undefined) return <p className="text-[14px] text-mut">Loading…</p>
  if (numbers.length) return (
    <ul className="space-y-2">
      {numbers.map((n) => (
        <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3.5">
          <div><a href={`tel:${n.number}`} className="font-head text-[18px] font-semibold tabular-nums">{n.number}</a>{n.label && <p className="text-[13px] text-mut">{n.label}</p>}</div>
          <Pill tone={n.active && n.agent_id ? 'ok' : 'warn'}>{!n.active ? 'Paused' : n.agent_id ? `Answered by ${n.agent_name}` : 'Choose an agent in step 5'}</Pill>
        </li>
      ))}
    </ul>
  )
  if (req) return <p className="rounded-xl bg-mist p-4 text-[14px]">Your request is with our team (sent {new Date(`${req.created_at.replace(' ', 'T')}Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}). We will contact you to connect a number.</p>
  const send = async () => {
    setNote(''); setBusy(true)
    try { await app.requestNumber(msg.trim()); setReq({ created_at: new Date().toISOString().slice(0, 19).replace('T', ' ') }) } catch (e) { setNote((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div>
      <label htmlFor="num-msg" className="text-[13px] font-medium">Anything we should know? (optional)</label>
      <textarea id="num-msg" className="field mt-1 min-h-0 py-2" rows={2} maxLength={500} placeholder="For example: we want a Bengaluru number, or we already have a number and want calls forwarded." value={msg} onChange={(e) => setMsg(e.target.value)} />
      <div className="mt-2 flex flex-wrap items-center gap-3"><Button size="sm" onClick={() => void send()} disabled={busy}>Request a number</Button>{note && <span className="text-[13px] text-bad" role="alert">{note}</span>}</div>
    </div>
  )
}

function Field({ label, hint, id, count, children }: { label: string; hint: string; id: string; count?: string; children: ReactNode }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3"><label htmlFor={id} className="text-[14px] font-semibold">{label}</label>{count && <span className="text-[12px] tabular-nums text-mut">{count}</span>}</div>
      <p className="mb-2 mt-0.5 text-[13px] text-mut">{hint}</p>
      {children}
    </div>
  )
}

function Num({ label, value, min, max, suffix, onChange }: { label: string; value: number; min: number; max: number; suffix?: string; onChange: (v: number) => void }) {
  const id = `num-${label.replace(/\s/g, '')}`
  return (
    <div>
      <label htmlFor={id} className="text-[13px] font-medium">{label}</label>
      <div className="relative mt-1">
        <input id={id} type="number" inputMode="numeric" className={cx('field', suffix && 'pr-12')} min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
        {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-mut">{suffix}</span>}
      </div>
    </div>
  )
}

/* ---------- services and prices (saved one by one) ---------- */
const blank: Partial<ServiceRec> = { name: '', price: '', duration_min: null, description: '' }
function Services({ list, setList }: { list: ServiceRec[] | null; setList: (f: (x: ServiceRec[] | null) => ServiceRec[] | null) => void }) {
  const [edit, setEdit] = useState<Partial<ServiceRec> | null>(null)
  const [err, setErr] = useState('')
  const save = async () => {
    if (!edit) return
    setErr('')
    try {
      const s = await app.saveService(edit)
      setList((xs) => (edit.id ? xs?.map((x) => (x.id === s.id ? s : x)) ?? [s] : [...(xs ?? []), s]))
      setEdit(null)
    } catch (e) { setErr((e as Error).message) }
  }
  const remove = async (s: ServiceRec) => {
    if (!confirm(`Remove ${s.name}? The agent will stop offering it.`)) return
    try { await app.deleteService(s.id); setList((xs) => xs?.filter((x) => x.id !== s.id) ?? null) } catch (e) { setErr((e as Error).message) }
  }
  return (
    <div>
      <ErrorNote msg={err} />
      {list === null ? <p className="text-[14px] text-mut">Loading…</p> : list.length > 0 && (
        <ul className="divide-y divide-hair rounded-xl border border-line px-4">
          {list.map((s) => (
            <li key={s.id} className="flex items-start gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-[14.5px] font-medium">{s.name} <span className="font-normal text-mut">· {s.price || 'No price listed'}{s.duration_min ? ` · ${s.duration_min} min` : ''}</span></p>
                {s.description && <p className="mt-0.5 text-[13.5px] text-mut">{s.description}</p>}
              </div>
              <button onClick={() => setEdit(s)} className="grid size-8 place-items-center rounded-lg hover:bg-mist" aria-label={`Edit ${s.name}`}><Pencil className="size-4" /></button>
              <button onClick={() => void remove(s)} className="grid size-8 place-items-center rounded-lg text-bad hover:bg-mist" aria-label={`Remove ${s.name}`}><Trash2 className="size-4" /></button>
            </li>
          ))}
        </ul>
      )}
      {list && !list.length && !edit && <p className="text-[14px] text-mut">No services yet. Without a list, the agent can describe your business but will not quote prices.</p>}
      {edit ? (
        <div className="mt-3 grid gap-3 rounded-xl bg-mist p-4 sm:grid-cols-[1.4fr_1fr_0.6fr]">
          <label className="text-[13px] font-medium">Service<input className="field mt-1" maxLength={120} value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Deep cleaning (2BHK)" /></label>
          <label className="text-[13px] font-medium">Price<input className="field mt-1" maxLength={120} value={edit.price ?? ''} onChange={(e) => setEdit({ ...edit, price: e.target.value })} placeholder="₹4,999" /></label>
          <label className="text-[13px] font-medium">Minutes<input className="field mt-1" type="number" min={1} max={1440} value={edit.duration_min ?? ''} onChange={(e) => setEdit({ ...edit, duration_min: e.target.value ? Number(e.target.value) : null })} /></label>
          <label className="text-[13px] font-medium sm:col-span-3">What is included<textarea className="field mt-1 min-h-0 py-2" rows={2} maxLength={1000} value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
          <div className="flex gap-2 sm:col-span-3"><Button size="sm" onClick={() => void save()} disabled={!edit.name?.trim()}>{edit.id ? 'Save service' : 'Add service'}</Button><Button size="sm" variant="ghost" onClick={() => setEdit(null)}>Cancel</Button></div>
        </div>
      ) : <Button size="sm" variant="ghost" className="mt-3" onClick={() => setEdit({ ...blank })}><Plus className="size-4" />Add a service</Button>}
    </div>
  )
}
