import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Bot, Mic, Phone, PhoneOff, Plus } from 'lucide-react'
import { app, type AgentRec, type AgentTemplate } from '../../services/app'
import { useLiveAgent } from '../../services/liveAgent'
import { Card, Empty, ErrorNote, Page } from '../../components/app/AppLayout'
import { Button, cx } from '../../components/ui'
import { LiveCall, ProviderPicker, useProviders } from '../../components/app/Calling'
import { useSeo } from '../../hooks/useSeo'
import { auth } from '../../services/api'
import { isPaidUser } from '../../services/app'
import { UpgradeCard } from './Billing'

export const VOICES = [
  ['priya', 'Priya', 'Warm, clear'], ['neha', 'Neha', 'Friendly'], ['kavya', 'Kavya', 'Calm'], ['shreya', 'Shreya', 'Bright'], ['pooja', 'Pooja', 'Soft'],
  ['rahul', 'Rahul', 'Confident'], ['rohan', 'Rohan', 'Relaxed'], ['aditya', 'Aditya', 'Deep'], ['amit', 'Amit', 'Steady'], ['kabir', 'Kabir', 'Energetic'],
] as const
const LANGS = [['en-IN', 'English (India)'], ['hi-IN', 'Hindi'], ['ta-IN', 'Tamil'], ['te-IN', 'Telugu'], ['kn-IN', 'Kannada'], ['ml-IN', 'Malayalam'], ['mr-IN', 'Marathi'], ['bn-IN', 'Bengali'], ['gu-IN', 'Gujarati'], ['pa-IN', 'Punjabi']] as const
export const GEMINI_VOICES = [
  ['Puck', 'Puck', 'Upbeat male'], ['Charon', 'Charon', 'Deep male'], ['Fenrir', 'Fenrir', 'Bold male'], ['Orus', 'Orus', 'Firm male'],
  ['Kore', 'Kore', 'Clear female'], ['Aoede', 'Aoede', 'Breezy female'], ['Leda', 'Leda', 'Young female'], ['Zephyr', 'Zephyr', 'Bright female'],
] as const
export const CARTESIA_VOICES = [['4459a9a5-69d6-4680-b970-e13dc51845b6', 'Siya', 'Warm female'], ['32b0f12b-67c3-421d-8850-b46c019ced91', 'Anika', 'Bright female'], ['a81fccdc-5595-4dfc-ae76-4de6a515b8a2', 'Meera', 'Calm female'], ['47f3bbb1-e98f-4e0c-92c5-5f0325e1e206', 'Neha', 'Friendly female'], ['cb9c954d-bcaa-43ed-82bf-aeb5e88a3cb5', 'Kabir', 'Confident male'], ['4877b818-c7fe-4c89-b1cf-eadf8e23da72', 'Rohan', 'Relaxed male'], ['4cd9f881-58f7-4969-876a-00983214c362', 'Varun', 'Clear male'], ['910fb75e-1d20-4840-ac63-ac6b26a71bdc', 'Dev', 'Young male']] as const
export const DEEPGRAM_VOICES = [['aura-2-thalia-en', 'Thalia', 'Clear female'], ['aura-2-andromeda-en', 'Andromeda', 'Casual female'], ['aura-2-helena-en', 'Helena', 'Caring female'], ['aura-2-asteria-en', 'Asteria', 'Bright female'], ['aura-2-apollo-en', 'Apollo', 'Confident male'], ['aura-2-arcas-en', 'Arcas', 'Natural male'], ['aura-2-orion-en', 'Orion', 'Calm male'], ['aura-2-zeus-en', 'Zeus', 'Deep male']] as const
const isVoiceId = (v?: string) => !!v && /^[0-9a-f-]{36}$/i.test(v)
const ENGINES = [
  { id: 'sarvam', name: 'Sarvam AI', text: 'Only Sarvam: Sarvam listens, Sarvam 105B thinks, Bulbul speaks, Sarvam writes the summary.' },
  { id: 'gemini', name: 'Gemini Live', text: 'Only Gemini: one live model listens, thinks and speaks, in an Indian speaking style. Gemini writes the summary.' },
  { id: 'cartesia', name: 'Cartesia', text: 'Only Cartesia: Ink listens, Cartesia’s model thinks, Sonic speaks. Lifelike voices with very fast replies.' },
  { id: 'deepgram', name: 'Deepgram', text: 'Only Deepgram: Deepgram listens, its managed model thinks, Aura speaks. Very accurate listening and quick replies.' },
] as const
const voiceName = (v: string) => [...VOICES, ...GEMINI_VOICES, ...CARTESIA_VOICES, ...DEEPGRAM_VOICES].find((x) => x[0] === v)?.[1] ?? v
export const engineName = (e?: string) => (e === 'gemini' ? 'Gemini Live' : e === 'cartesia' ? 'Cartesia' : e === 'deepgram' ? 'Deepgram' : 'Sarvam AI')
const engineTone = (e?: string) => (e === 'gemini' ? 'bg-gold-soft text-gold-2' : e === 'cartesia' ? 'bg-ink text-white' : e === 'deepgram' ? 'bg-ok-soft text-ok' : 'bg-mist text-ink-2')

export function AgentsList() {
  useSeo('Your agents', 'Your AI voice agents.')
  const [agents, setAgents] = useState<AgentRec[] | null>(null)
  const [err, setErr] = useState('')
  const [templates, setTemplates] = useState<AgentTemplate[]>([])
  const [adding, setAdding] = useState('')
  const load = () => { void app.agents().then(setAgents).catch((e) => setErr(e.message)); void app.agentTemplates().then(setTemplates).catch(() => {}) }
  useEffect(load, [])
  async function add(key: string) {
    setAdding(key); setErr('')
    try { await app.addTemplate(key); load() } catch (x) { setErr((x as Error).message) } finally { setAdding('') }
  }
  return (
    <Page title="Your agents" lead="Each agent has its own goal, voice and rules. Open one to edit it or talk to it." actions={<Button to="/app/agents/new" size="sm"><Plus className="size-4" />Create an agent</Button>}>
      <ErrorNote msg={err} />
      {agents === null ? <p className="py-10 text-center text-mut">Loading…</p> : !agents.length ? (
        <Empty icon={Bot} title="No agents yet" text="Create your first AI agent. It takes about two minutes." action={<Button to="/app/agents/new">Create an agent</Button>} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {agents.map((a) => (
            <Link key={a.id} to={`/app/agents/${a.id}`} className="min-w-0 rounded-2xl border border-line bg-white p-5 hover:border-ink/30">
              <div className="flex items-center gap-3">
                <span className="grid size-11 place-items-center rounded-full bg-ink font-semibold text-white">{a.name[0]}</span>
                <div className="min-w-0 flex-1"><p className="truncate font-semibold">{a.name}</p><p className="text-[13px] text-mut">{voiceName(a.voice)} voice · {a.language}</p></div>
                <span className={cx('shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-semibold', engineTone(a.engine))}>{engineName(a.engine)}</span>
              </div>
              <p className="mt-4 line-clamp-2 text-[14px] text-ink/80">{a.objective}</p>
              <p className="mt-4 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-2"><Mic className="size-4" />Edit and test</p>
            </Link>
          ))}
        </div>
      )}
      {templates.length > 0 && (
        <section className="mt-10" aria-labelledby="tpl-h">
          <h2 id="tpl-h" className="text-[20px]">Ready-made agents by language</h2>
          <p className="mt-1 text-[14px] text-mut">Gemini Live agents that speak each language the way people there talk. Add one, then edit its goal and knowledge.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((t) => (
              <div key={t.key} className="flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-white p-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-mist text-[14px] font-semibold">{t.name[0]}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{t.name} <span className="font-normal text-mut">· {t.languageName}</span></p>
                  <p className="truncate text-[12.5px] text-mut">{t.about}</p>
                  <span className={cx('mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold', engineTone(t.engine))}>{engineName(t.engine)}</span>
                </div>
                {t.added ? <span className="shrink-0 text-[13px] text-mut">Added</span>
                  : <Button size="sm" variant="ghost" disabled={adding === t.key} onClick={() => void add(t.key)} className="shrink-0">{adding === t.key ? 'Adding' : 'Add'}</Button>}
              </div>
            ))}
          </div>
        </section>
      )}
    </Page>
  )
}

function TestCall({ agentId, engine }: { agentId: string; engine?: string }) {
  const live = useLiveAgent()
  const on = live.status === 'live' || live.status === 'connecting'
  const paid = isPaidUser(auth.current())
  const limit = paid ? 600 : 30
  const [left, setLeft] = useState(limit)
  // As a customer ringing the business (incoming-call agent with the knowledge base) or as an outgoing sales call.
  const [params] = useSearchParams()
  const [inbound, setInbound] = useState(params.get('test') === 'inbound')
  const box = useRef<HTMLDivElement>(null)
  // Arriving from incoming-call setup: bring the test panel into view.
  useEffect(() => { if (params.get('test')) box.current?.scrollIntoView({ block: 'center' }) }, [params])
  useEffect(() => {
    if (live.status !== 'live') { setLeft(limit); return }
    const t0 = Date.now()
    const t = setInterval(() => setLeft(Math.max(0, limit - Math.floor((Date.now() - t0) / 1000))), 250)
    return () => clearInterval(t)
  }, [live.status, limit])
  return (
    <Card className="p-5 lg:sticky lg:top-6">
      <div ref={box} className="flex items-center justify-between gap-3"><p className="font-semibold">Talk to this agent</p><span className={cx('rounded-full px-2.5 py-1 text-[11.5px] font-semibold', engineTone(engine))}>{engineName(engine)}</span></div>
      <p className="mt-1 text-[13.5px] text-mut">A real call in your browser, saved in Calls with the recording, transcript and summary.{!paid && ' Free plan: calls end after 30 seconds.'}</p>
      <div role="radiogroup" aria-label="Kind of test call" className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-mist p-1 text-[13px]">
        {([[false, 'It calls a lead'], [true, 'A customer calls you']] as const).map(([v, label]) => (
          <button key={label} type="button" role="radio" aria-checked={inbound === v} disabled={on} onClick={() => setInbound(v)}
            className={cx('rounded-lg px-2 py-1.5 font-medium transition', inbound === v ? 'bg-white shadow-sm' : 'text-mut hover:text-ink')}>{label}</button>
        ))}
      </div>
      {inbound && <p className="mt-2 text-[12.5px] text-mut">Plays a customer ringing your business number. The agent answers from <Link to="/app/inbound/setup" className="underline">your incoming-call setup</Link> and can book appointments.</p>}
      <div className="mt-4 h-64 space-y-2 overflow-y-auto rounded-xl bg-mist p-3" aria-live="polite">
        {!live.lines.length && <p className="pt-20 text-center text-[13.5px] text-mut">{live.status === 'connecting' ? 'Connecting…' : live.error || 'Press the button and say hello.'}</p>}
        {live.lines.map((l, i) => (
          <div key={i} className={cx('flex', l.role === 'agent' ? 'justify-start' : 'justify-end')}>
            <p className={cx('max-w-[85%] rounded-2xl px-3 py-2 text-[13.5px]', l.role === 'agent' ? 'bg-white ring-1 ring-line' : 'bg-ink text-white')}>{l.text}</p>
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-center gap-3">
        {on ? <Button variant="ghost" className="!text-bad" onClick={live.stop}><PhoneOff className="size-4" />End call</Button>
          : <Button onClick={() => void live.start(agentId, { token: app.token() ?? '', inbound })}><Phone className="size-4" />Start test call</Button>}
        {live.status === 'live' && <span className="text-[13px] text-mut">{live.speaking ? 'Agent speaking' : 'Listening'} · <span className={cx('tabular-nums', left <= 10 && 'font-semibold text-bad')}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} left</span></span>}
        {live.status === 'ended' && !paid && <Link to="/app/billing" className="text-[13.5px] font-medium text-ink-2 underline">Upgrade for longer calls</Link>}
        {live.status === 'ended' && live.callId && <Link to={`/app/calls/${live.callId}`} className="text-[13.5px] font-medium text-ink-2 underline">Open the saved call</Link>}
      </div>
    </Card>
  )
}

export function AgentEditor() {
  const { id } = useParams()
  const isNew = !id || id === 'new'
  const nav = useNavigate()
  useSeo(isNew ? 'Create an agent' : 'Edit agent', 'Set up your AI agent.')
  const [a, setA] = useState<Partial<AgentRec>>({ name: '', objective: '', instructions: '', greeting: '', voice: 'priya', language: 'en-IN', engine: 'sarvam' })
  const [savedEngine, setSavedEngine] = useState<string | undefined>('sarvam')
  const [err, setErr] = useState('')
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  const [phone, setPhone] = useState('')
  const lines = useProviders()
  const [liveId, setLiveId] = useState('')
  useEffect(() => { if (!isNew) void app.agents().then((all) => { const f = all.find((x) => x.id === id); if (f) { setA(f); setSavedEngine(f.engine ?? 'sarvam') } else setErr('Agent not found.') }) }, [id, isNew])
  const set = (k: keyof AgentRec) => (e: { target: { value: string } }) => { setSaved(''); setA((o) => ({ ...o, [k]: e.target.value })) }

  async function save(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true)
    try { const r = await app.saveAgent(a); setSaved('Saved.'); setSavedEngine(a.engine ?? 'sarvam'); if (isNew) nav(`/app/agents/${r.id}`, { replace: true }) } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  async function phoneCall() {
    if (!a.id) return
    setErr(''); setSaved('')
    try { const r = await app.startCall(a.id, phone, lines.pick || undefined); setLiveId(r.id) } catch (x) { setErr((x as Error).message) }
  }
  async function remove() {
    if (!a.id || !confirm(`Delete ${a.name}? This cannot be undone.`)) return
    try { await app.deleteAgent(a.id); nav('/app/agents') } catch (x) { setErr((x as Error).message) }
  }

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-8 sm:py-10">
      <Link to="/app/agents" className="inline-flex items-center gap-1.5 text-[14px] font-medium text-mut hover:text-ink"><ArrowLeft className="size-4" />Your agents</Link>
      <h1 className="mt-4 text-[26px] sm:text-[30px]">{isNew ? 'Create an agent' : a.name || 'Agent'}</h1>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
        <form onSubmit={save} className="space-y-5">
          <Card className="space-y-4 p-5">
            <p className="font-semibold">Basics</p>
            <div><label className="label" htmlFor="a-name">Agent name</label><input id="a-name" className="field" required maxLength={40} placeholder="Meera" value={a.name} onChange={set('name')} /></div>
            <div><label className="label" htmlFor="a-goal">Goal of the call</label><textarea id="a-goal" className="field" rows={2} required maxLength={400} placeholder="Qualify new enquiries and book a site visit" value={a.objective} onChange={set('objective')} /></div>
            <div><label className="label" htmlFor="a-greet">Opening line for outgoing calls</label><input id="a-greet" className="field" maxLength={400} placeholder="Hi, this is Meera from Sunrise Homes. Is now a good time?" value={a.greeting} onChange={set('greeting')} /></div>
          </Card>
          <Card className="space-y-4 p-5">
            <p className="font-semibold">Knowledge and rules</p>
            <div>
              <label className="label" htmlFor="a-ins">What the agent should know and do</label>
              <textarea id="a-ins" className="field" rows={9} maxLength={6000} placeholder={'Prices, products, opening hours, FAQs.\nQuestions to ask: budget, timeline, location.\nNever promise discounts. Hand angry callers to a person.'} value={a.instructions} onChange={set('instructions')} />
              <p className="mt-1 text-right text-[12px] text-mut">{(a.instructions ?? '').length} / 6000</p>
            </div>
            <div><label className="label" htmlFor="a-transfer">Team phone for incoming call transfers (optional)</label><input id="a-transfer" className="field" placeholder="+919876543210" value={a.transfer_number ?? ''} onChange={set('transfer_number')} /></div>
          </Card>
          <Card className="space-y-4 p-5">
            <p className="font-semibold">Voice engine</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label="Voice engine">
              {ENGINES.map((e) => (
                <button type="button" key={e.id} role="radio" aria-checked={(a.engine ?? 'sarvam') === e.id}
                  onClick={() => { setSaved(''); setA((o) => ({ ...o, engine: e.id, voice: e.id === 'deepgram' ? (/^aura-/.test(o.voice ?? '') ? o.voice : DEEPGRAM_VOICES[0][0]) : e.id === 'cartesia' ? (isVoiceId(o.voice) ? o.voice : CARTESIA_VOICES[0][0]) : e.id === 'gemini' ? (GEMINI_VOICES.some((v) => v[0] === o.voice) ? o.voice : 'Puck') : (VOICES.some((v) => v[0] === o.voice) ? o.voice : 'priya') })) }}
                  className={cx('rounded-xl border p-3.5 text-left', (a.engine ?? 'sarvam') === e.id ? 'border-ink ring-1 ring-ink' : 'border-line hover:border-ink/30')}>
                  <p className="text-[14.5px] font-semibold">{e.name}</p><p className="mt-0.5 text-[12.5px] text-mut">{e.text}</p>
                </button>
              ))}
            </div>
            <p className="pt-1 font-semibold">Voice and language</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Voice">
              {(a.engine === 'deepgram' ? DEEPGRAM_VOICES : a.engine === 'cartesia' ? CARTESIA_VOICES : a.engine === 'gemini' ? GEMINI_VOICES : VOICES).map(([v, n, t]) => (
                <button type="button" key={v} role="radio" aria-checked={a.voice === v} onClick={() => setA((o) => ({ ...o, voice: v }))}
                  className={cx('rounded-xl border p-2.5 text-left', a.voice === v ? 'border-ink bg-ink text-white' : 'border-line hover:border-ink/30')}>
                  <p className="text-[14px] font-semibold">{n}</p><p className={cx('text-[12px]', a.voice === v ? 'text-white/70' : 'text-mut')}>{t}</p>
                </button>
              ))}
            </div>
            {a.engine === 'cartesia' && (
              <label className="block text-[13px]">
                <span className="font-medium">Or paste any Cartesia voice ID</span>
                <input value={a.voice ?? ''} onChange={(e) => setA((o) => ({ ...o, voice: e.target.value.trim() }))} placeholder="e.g. db6b0ed5-d5d3-463d-ae85-518a07d3c2b4"
                  className="mt-1 w-full rounded-xl border border-line px-3 py-2 font-mono text-[13px]" />
                <span className="mt-1 block text-mut">Pick a voice in Cartesia's voice library (play.cartesia.ai), copy its ID and paste it here.</span>
              </label>
            )}
            <div><label className="label" htmlFor="a-lang">Main language</label><select id="a-lang" className="field" value={a.language} onChange={set('language')}>{LANGS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select><p className="mt-1 text-[12.5px] text-mut">The agent follows the caller if they switch language.</p></div>
          </Card>
          <ErrorNote msg={err} />
          {saved && <p role="status" className="rounded-xl bg-ok-soft px-4 py-3 text-[14px] text-ok">{saved}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>{isNew ? 'Create agent' : 'Save changes'}</Button>
            {!isNew && <button type="button" onClick={remove} className="ml-auto h-11 rounded-xl px-3 text-[14px] text-bad hover:bg-bad-soft">Delete agent</button>}
          </div>
        </form>
        <div className="space-y-4">
          {isNew ? <Card className="p-5 text-[14px] text-mut">Create the agent first, then you can talk to it here.</Card> : (
            <>
              {a.id && (a.engine ?? 'sarvam') !== savedEngine && <p className="mb-3 rounded-xl bg-warn-soft px-4 py-3 text-[13.5px] text-warn">Save the agent to test it on {engineName(a.engine)}.</p>}
              {a.id && <TestCall engine={savedEngine} agentId={a.id} />}
              {!isPaidUser(auth.current()) ? <UpgradeCard title="Call real phone numbers" text="Paid plans can call any number and upload Excel lists." /> : <Card className="p-5">
                <p className="font-semibold">Call a phone number</p>
                <p className="mt-1 text-[13px] text-mut">{a.name || 'The agent'} talks on its own engine ({engineName(savedEngine)}). Save changes before calling.</p>
                <div className="mt-3"><ProviderPicker p={lines} /></div>
                <div className="mt-3 flex gap-2"><input className="field" type="tel" inputMode="tel" placeholder="+919876543210" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Phone number" /><Button variant="ghost" onClick={phoneCall} disabled={!/^\+[1-9]\d{7,14}$/.test(phone.replace(/[\s-]/g, ''))}>Call</Button></div>
                {liveId && <div className="mt-3"><LiveCall key={liveId} id={liveId} onClose={() => setLiveId('')} /></div>}
              </Card>}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
