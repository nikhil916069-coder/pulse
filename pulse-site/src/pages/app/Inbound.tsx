// Incoming calls: what the AI receptionist handled on the business number, what needs the owner, and setup.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarCheck, Check, PhoneIncoming, PhoneMissed, UserRound } from 'lucide-react'
import { app, fmtDur, fmtWhen, REQUEST_LABEL, type AgentRec, type Booking, type BusinessNumber, type BusinessProfile, type InboundCall, type InboundSummary, type ServiceRec, type SupportRequest } from '../../services/app'
import { Card, Empty, ErrorNote, Page } from '../../components/app/AppLayout'
import { Button, Pill, cx, outcomeTone } from '../../components/ui'
import { useSeo } from '../../hooks/useSeo'
import { setupSteps } from './Setup'

const RANGES = [['7d', '7 days'], ['30d', '30 days'], ['90d', '90 days']] as const
const talkTime = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.round(s / 60)} min`)
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())

export default function Inbound() {
  useSeo('Incoming calls', 'Calls your AI agent answered on your business number.')
  const [range, setRange] = useState('30d')
  const [sum, setSum] = useState<InboundSummary | null>(null)
  const [calls, setCalls] = useState<InboundCall[] | null>(null)
  const [reqs, setReqs] = useState<SupportRequest[]>([])
  const [numbers, setNumbers] = useState<BusinessNumber[] | null>(null)
  const [agents, setAgents] = useState<AgentRec[]>([])
  const [bookings, setBookings] = useState<Booking[]>([])
  const [profile, setProfile] = useState<BusinessProfile | null>(null)
  const [services, setServices] = useState<ServiceRec[]>([])
  const [err, setErr] = useState('')

  useEffect(() => { void app.inboundSummary(range).then(setSum).catch((e) => setErr(e.message)) }, [range])
  useEffect(() => {
    const fail = (e: Error) => setErr(e.message)
    void app.inboundCalls().then(setCalls).catch(fail)
    void app.requests('open').then(setReqs).catch(fail)
    void app.numbers().then(setNumbers).catch(fail)
    void app.agents().then(setAgents).catch(fail)
    void app.bookings().then(setBookings).catch(() => {})
    void app.business().then(setProfile).catch(() => {})
    void app.services().then(setServices).catch(() => {})
  }, [])

  const upcoming = useMemo(() => bookings.filter((b) => b.status === 'confirmed' && b.date >= today()).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, 6), [bookings])
  const done = async (r: SupportRequest) => {
    setReqs((x) => x.filter((y) => y.id !== r.id))
    try { await app.setRequest(r.id, 'done'); setSum((s) => (s ? { ...s, openRequests: Math.max(0, s.openRequests - 1) } : s)) } catch (e) { setErr((e as Error).message); setReqs((x) => [r, ...x]) }
  }
  const pickAgent = async (n: BusinessNumber, agentId: string) => {
    const a = agents.find((x) => x.id === agentId)
    setNumbers((xs) => xs?.map((x) => (x.id === n.id ? { ...x, agent_id: agentId || null, agent_name: a?.name ?? null, agent_engine: a?.engine ?? null, can_transfer: a?.transfer_number ? 1 : 0 } : x)) ?? null)
    try { await app.setNumberAgent(n.id, agentId) } catch (e) { setErr((e as Error).message) }
  }

  const stats: [string, string | number][] = sum ? [
    ['Incoming calls', sum.totalCalls], ['Answered', sum.answered], ['Missed', sum.missed], ['Solved by AI', sum.aiResolved], ['Sent to a person', sum.transferred],
    ['Talk time', talkTime(sum.totalSeconds)], ['New enquiries', sum.newEnquiries], ['New appointments', sum.newBookings], ['Complaints', sum.complaints], ['Callback requests', sum.callbacks],
  ] : []
  const setup = setupSteps({ p: profile, services, numbers, agents })
  const setupDone = setup.filter((s) => s.done).length

  return (
    <Page title="Incoming calls" lead="Your AI agent answers your business number, helps callers and books appointments. Anything that needs you shows up here."
      actions={<><Button to="/app/inbound/setup#test" variant="ghost" size="sm">Test as a caller</Button><Button to="/app/inbound/setup" size="sm">Setup</Button></>}>
      <ErrorNote msg={err} />
      <div className="flex w-fit gap-1 rounded-xl bg-mist p-1 text-[13.5px]" role="tablist" aria-label="Date range">
        {RANGES.map(([r, label]) => (
          <button key={r} role="tab" aria-selected={range === r} onClick={() => setRange(r)} className={range === r ? 'rounded-lg bg-white px-3 py-1.5 font-semibold shadow-sm' : 'px-3 py-1.5 text-mut'}>{label}</button>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {(stats.length ? stats : Array.from({ length: 10 }, (_, i) => [String(i), '–'] as [string, string])).map(([l, v]) => (
          <Card key={l} className="p-4"><p className="text-[13px] text-mut">{stats.length ? l : ' '}</p><p className="mt-1 font-head text-[24px] font-semibold tabular-nums">{v}</p></Card>
        ))}
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-[1.35fr_1fr]">
        <div className="min-w-0 space-y-4">
          <Card className="p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="font-semibold">Needs your attention</p>
              <div className="flex items-center gap-3">{reqs.length > 0 && <span className="rounded-full bg-warn-soft px-2.5 py-0.5 text-[12.5px] font-semibold text-warn">{reqs.length} open</span>}<Link to="/app/inbound/requests" className="text-[13.5px] font-medium text-ink-2 underline underline-offset-4">All follow-ups</Link></div>
            </div>
            {!reqs.length ? <p className="mt-3 text-[14px] text-mut">Nothing open. Callbacks, complaints and refund requests from callers will appear here.</p> : (
              <ul className="mt-3 divide-y divide-hair">
                {reqs.slice(0, 6).map((r) => (
                  <li key={r.id} className="flex gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Pill tone={r.kind === 'complaint' || r.kind === 'refund' ? 'bad' : r.kind === 'callback' ? 'warn' : 'info'}>{REQUEST_LABEL[r.kind] ?? r.kind}</Pill>
                        <span className="text-[14px] font-medium">{r.name || 'Caller'}</span>
                        <a href={`tel:${r.phone}`} className="text-[13.5px] text-ink-2 underline underline-offset-2">{r.phone}</a>
                      </div>
                      <p className="mt-1.5 text-[14px] leading-relaxed text-ink/85">{r.details}</p>
                      <p className="mt-1 text-[12.5px] text-mut">{fmtWhen(r.created_at)}{r.call_id && <> · <Link to={`/app/calls/${r.call_id}`} className="underline">Open call</Link></>}</p>
                    </div>
                    <button onClick={() => void done(r)} className="h-9 shrink-0 self-start rounded-lg border border-line px-3 text-[13px] font-medium hover:border-ink/30"><Check className="mr-1 inline size-3.5" />Done</button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between px-5 pt-5"><p className="font-semibold">Recent incoming calls</p><Link to="/app/inbound/calls" className="text-[13.5px] font-medium text-ink-2 underline underline-offset-4">Call history</Link></div>
            {calls === null ? <p className="px-5 py-8 text-[14px] text-mut">Loading…</p> : !calls.length ? (
              <p className="px-5 pb-5 pt-3 text-[14px] text-mut">No incoming calls yet. Once your number is connected, every call shows here with its recording, transcript and summary.</p>
            ) : (
              <ul className="mt-2">
                {calls.slice(0, 10).map((c) => (
                  <li key={c.id}>
                    <Link to={`/app/calls/${c.id}`} className="flex items-start gap-3 border-t border-hair px-5 py-3.5 hover:bg-mist/50">
                      <span className={cx('mt-0.5 grid size-8 shrink-0 place-items-center rounded-full', c.outcome === 'Missed' ? 'bg-bad-soft text-bad' : 'bg-mist text-ink')}>{c.outcome === 'Missed' ? <PhoneMissed className="size-4" /> : <PhoneIncoming className="size-4" />}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-[14.5px] font-medium">{c.lead_name && !c.lead_name.startsWith('Caller ') ? c.lead_name : c.to_number}</p>
                          {c.outcome ? <Pill tone={outcomeTone(c.outcome)}>{c.outcome}</Pill> : <span className="text-[13px] text-mut">On the line</span>}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[13.5px] text-mut">{c.intent ? `${c.intent}. ` : ''}{c.summary ?? ''}</p>
                        <p className="mt-1 text-[12.5px] text-mut">{fmtWhen(c.created_at)} · {fmtDur(c.duration_sec)}{c.human_needed ? ' · Needs a person' : ''}</p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <Card className="p-5">
            <p id="numbers" className="font-semibold">Your business number</p>
            {numbers === null ? <p className="mt-3 text-[14px] text-mut">Loading…</p> : !numbers.length ? (
              <div className="mt-2 text-[14px] text-mut">
                <p>No number is connected to your account yet. We connect a phone number for you, then your agent answers every call on it, day and night.</p>
                <div className="mt-4 flex flex-wrap gap-2"><Button to="/app/inbound/setup#number" size="sm">Request a number</Button><Button to="/app/inbound/setup#test" variant="ghost" size="sm">Try it in your browser</Button></div>
              </div>
            ) : (
              <ul className="mt-3 space-y-3">
                {numbers.map((n) => (
                  <li key={n.id} className="rounded-xl border border-line p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <a href={`tel:${n.number}`} className="font-head text-[18px] font-semibold tabular-nums">{n.number}</a>
                      <Pill tone={n.active && n.agent_id ? 'ok' : 'warn'}>{!n.active ? 'Paused' : n.agent_id ? 'Answering' : 'No agent'}</Pill>
                    </div>
                    {n.label && <p className="text-[13px] text-mut">{n.label}</p>}
                    <label className="mt-3 block text-[13px] font-medium" htmlFor={`agent-${n.id}`}>Answered by</label>
                    <select id={`agent-${n.id}`} className="field mt-1" value={n.agent_id ?? ''} onChange={(e) => void pickAgent(n, e.target.value)}>
                      <option value="">No one (callers hear a busy tone)</option>
                      {agents.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.engine === 'gemini' ? 'Gemini Live' : a.engine === 'cartesia' ? 'Cartesia' : a.engine === 'deepgram' ? 'Deepgram' : 'Sarvam'}</option>)}
                    </select>
                    {n.agent_id && !n.can_transfer && <p className="mt-2 text-[12.5px] text-mut">Add a <Link to="/app/inbound/setup#agent" className="underline">team phone</Link> so callers can reach a person. Until then, the agent takes a callback request.</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between gap-3"><p className="font-semibold">Coming up</p><Link to="/app/inbound/appointments" className="text-[13.5px] font-medium text-ink-2 underline underline-offset-4">All appointments</Link></div>
            {!upcoming.length ? <p className="mt-3 text-[14px] text-mut">No upcoming appointments.</p> : (
              <ul className="mt-3 space-y-2.5">
                {upcoming.map((b) => (
                  <li key={b.id} className="flex items-start gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ok-soft text-ok"><CalendarCheck className="size-4" /></span>
                    <div className="min-w-0 text-[14px]">
                      <p className="font-medium">{new Date(`${b.date}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}, {b.time} · {b.programme || 'Appointment'}</p>
                      <p className="truncate text-[13px] text-mut">{b.name} · {b.phone}{b.address ? ` · ${b.address}` : ''}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {setupDone < 6 && (
            <Card className="p-5">
              <div className="flex items-center justify-between gap-3"><p className="font-semibold">Setup</p><span className="text-[13px] text-mut">{setupDone} of 6 done</span></div>
              <ul className="mt-3 space-y-2.5">
                {setup.map((s) => (
                  <li key={s.id}>
                    <Link to={`/app/inbound/setup#${s.id}`} className="flex items-center gap-3 text-[14px] hover:underline">
                      <span className={cx('grid size-6 shrink-0 place-items-center rounded-full', s.done ? 'bg-ok text-white' : 'border border-line text-mut')}>{s.done ? <Check className="size-3.5" /> : <UserRound className="size-3" />}</span>
                      <span className={cx('flex-1', s.done && 'text-mut')}>{s.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Button to="/app/inbound/setup" size="sm" className="mt-4 w-full">Continue setup</Button>
            </Card>
          )}
        </div>
      </div>
      {calls && !calls.length && numbers && !numbers.length && (
        <div className="mt-6"><Empty icon={PhoneIncoming} title="Try your receptionist before going live" text="Talk to your agent in the browser as a customer would. It answers from your business info and books real appointments." action={<Button to="/app/inbound/setup#test" size="sm">Try it now</Button>} /></div>
      )}
    </Page>
  )
}
