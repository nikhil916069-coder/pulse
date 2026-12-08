import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Bot, CalendarCheck, Download, PhoneCall, PhoneIncoming, PhoneOutgoing, Search, User } from 'lucide-react'
import { app, fmtDur, fmtWhen, REQUEST_LABEL, type CallDetail, type CallRec } from '../../services/app'
import { Card, Empty, ErrorNote, Page } from '../../components/app/AppLayout'
import { Pill, cx, outcomeTone } from '../../components/ui'
import { useSeo } from '../../hooks/useSeo'


const OUTCOMES = ['All', 'Interested', 'Booked', 'Resolved', 'Qualified', 'Callback', 'Complaint', 'Transferred', 'Unresolved', 'Not interested', 'No answer', 'Missed']
const DIRECTIONS = [['all', 'All calls'], ['inbound', 'Incoming'], ['outbound', 'Outgoing'], ['web', 'Browser tests']] as const
const dirOf = (d: string) => (d.startsWith('web') ? 'web' : d)
/** Which service a call belongs to: browser tests count with the service they rehearse. */
const serviceOf = (d: string) => (d === 'inbound' || d === 'web-inbound' ? 'inbound' : 'outbound')

export function CallsList({ service }: { service?: 'inbound' | 'outbound' }) {
  useSeo(service === 'inbound' ? 'Incoming call history' : service === 'outbound' ? 'Outgoing call history' : 'Calls', 'Every call your agents made or answered.')
  const [calls, setCalls] = useState<CallRec[] | null>(null)
  const [err, setErr] = useState('')
  const [qText, setQ] = useState('')
  const [outcome, setOutcome] = useState('All')
  const [params, setParams] = useSearchParams()
  const direction = service ? 'all' : params.get('direction') ?? 'all'
  useEffect(() => { void app.calls().then(setCalls).catch((e) => setErr(e.message)) }, [])
  const match = (c: CallRec, o: string) => o === 'All' || (o === 'Interested' ? c.outcome === 'Booked' || c.outcome === 'Qualified' : c.outcome === o)
  const inDir = (c: CallRec) => (service ? serviceOf(c.direction) === service : direction === 'all' || dirOf(c.direction) === direction)
  const rows = useMemo(() => (calls ?? []).filter((c) => inDir(c) && match(c, outcome) &&
    `${c.lead_name ?? ''} ${c.contact_name ?? ''} ${c.to_number} ${c.agent_name ?? ''} ${c.summary ?? ''}`.toLowerCase().includes(qText.toLowerCase())), [calls, qText, outcome, direction, service])

  return (
    <Page title={service === 'inbound' ? 'Incoming call history' : service === 'outbound' ? 'Outgoing call history' : 'Calls'} lead={service === 'inbound' ? 'Every call to your business number: recording, transcript, what the caller wanted and what happened.' : service === 'outbound' ? 'Every call your agents made to leads, with recording, transcript and result.' : 'Listen to recordings, read transcripts and see what each caller wanted.'}>
      <ErrorNote msg={err} />
      {calls && calls.some(inDir) && (
        <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Results">
          {OUTCOMES.map((o) => {
            const n = calls.filter((c) => inDir(c) && match(c, o)).length
            if ((!n && o !== 'All' && o !== outcome) || (service === 'inbound' && o === 'Interested')) return null
            return (
              <button key={o} onClick={() => setOutcome(o)} aria-pressed={outcome === o}
                className={cx('shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[13.5px] transition', outcome === o ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink/80 hover:border-ink/30')}>
                {o === 'Callback' ? 'Call back' : o} <span className={cx('ml-1 tabular-nums', outcome === o ? 'text-white/70' : 'text-mut')}>{n}</span>
              </button>
            )
          })}
        </div>
      )}
      <div className="flex flex-col gap-3 sm:flex-row">
        {!service && <select className="field sm:w-48" aria-label="Direction" value={direction} onChange={(e) => { setParams(e.target.value === 'all' ? {} : { direction: e.target.value }); setOutcome('All') }}>
          {DIRECTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>}
        <label className="relative flex-1">
          <span className="sr-only">Search calls</span>
          <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-mut" />
          <input className="field pl-10" placeholder="Search by name, number or summary" value={qText} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <div className="mt-5">
        {calls === null ? <p className="py-10 text-center text-mut">Loading calls…</p> : !rows.length ? (
          <Empty icon={PhoneCall} title={calls.some(inDir) ? 'No calls match' : 'No calls yet'} text={calls.some(inDir) ? 'Try a different search or outcome.' : service === 'inbound' ? 'Calls to your business number show up here. Try one in your browser from Setup, as a customer.' : 'Call a lead from Leads or run a campaign. Calls show up here with their recording and transcript.'} />
        ) : (
          <Card className="overflow-hidden">
            <div className="hidden grid-cols-[1.4fr_1fr_0.7fr_0.6fr_0.9fr] gap-4 border-b border-hair bg-mist/60 px-5 py-3 text-[12.5px] font-medium text-mut md:grid">
              <span>Contact</span><span>Agent</span><span>Length</span><span>Score</span><span>Outcome</span>
            </div>
            {rows.map((c) => (
              <Link key={c.id} to={`/app/calls/${c.id}`} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 border-b border-hair px-5 py-3.5 last:border-0 hover:bg-mist/50 md:grid-cols-[1.4fr_1fr_0.7fr_0.6fr_0.9fr]">
                <div className="min-w-0">
                  <p className="truncate text-[14.5px] font-medium">{c.lead_name || c.contact_name || c.to_number}</p>
                  <p className="flex items-center gap-1.5 truncate text-[12.5px] text-mut">{c.direction === 'inbound' ? <PhoneIncoming className="size-3.5 shrink-0" aria-label="Incoming" /> : c.direction === 'outbound' ? <PhoneOutgoing className="size-3.5 shrink-0" aria-label="Outgoing" /> : null}{c.direction.startsWith('web') ? (c.direction === 'web-inbound' ? 'Browser test, as a caller' : 'Browser test') : c.to_number} · {fmtWhen(c.created_at)}{c.intent ? ` · ${c.intent}` : ''}</p>
                </div>
                <span className="hidden truncate text-[14px] md:block">{c.agent_name ?? '–'}</span>
                <span className="hidden text-[14px] tabular-nums md:block">{fmtDur(c.duration_sec)}</span>
                <span className="hidden text-[14px] tabular-nums md:block">{c.lead_score ?? '–'}</span>
                <span className="justify-self-end md:justify-self-start">{c.outcome ? <Pill tone={outcomeTone(c.outcome)}>{c.outcome}</Pill> : <span className="text-[13px] capitalize text-mut">{c.status}</span>}</span>
              </Link>
            ))}
          </Card>
        )}
      </div>
    </Page>
  )
}

export function CallDetailPage() {
  const { id = '' } = useParams()
  const [c, setC] = useState<CallDetail | null>(null)
  const [audio, setAudio] = useState<string | null>(null)
  const [err, setErr] = useState('')
  useSeo('Call', 'Call recording and transcript.')
  useEffect(() => {
    let url: string | null = null
    void app.call(id).then(async (d) => { setC(d); if (d.recording) { url = await app.recordingUrl(id); setAudio(url) } }).catch((e) => setErr(e.message))
    // Summaries arrive a few seconds after a call ends: check again shortly if it is missing.
    const t = setTimeout(() => void app.call(id).then((d) => setC((old) => (old && !old.summary ? d : old))).catch(() => {}), 6000)
    return () => { clearTimeout(t); if (url) URL.revokeObjectURL(url) }
  }, [id])

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-8 sm:py-10">
      <Link to={!c ? '/app' : serviceOf(c.direction) === 'inbound' ? '/app/inbound/calls' : '/app/outbound/calls'} className="inline-flex items-center gap-1.5 text-[14px] font-medium text-mut hover:text-ink"><ArrowLeft className="size-4" />{!c ? 'Back' : serviceOf(c.direction) === 'inbound' ? 'Incoming call history' : 'Outgoing call history'}</Link>
      <ErrorNote msg={err} />
      {c && (
        <>
          <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-[26px] sm:text-[30px]">{c.to_number === 'Browser test' ? 'Browser test call' : c.to_number}</h1>
              {c.direction === 'inbound' && <p className="mt-1 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-2"><PhoneIncoming className="size-4" />Called your number {c.business_number}</p>}
              <p className="mt-1 text-[14.5px] text-mut">{c.agent_name} · {fmtWhen(c.created_at)} · {fmtDur(c.duration_sec)}</p>
            </div>
            {c.outcome && <Pill tone={outcomeTone(c.outcome)}>{c.outcome}</Pill>}
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_340px]">
            <div className="space-y-4">
              <Card className="p-5">
                <div className="flex items-center justify-between">
                  <p className="font-semibold">Recording</p>
                  {audio && <a href={audio} download={`call-${c.id}.wav`} className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-2"><Download className="size-4" />Download</a>}
                </div>
                {audio ? <audio controls src={audio} className="mt-4 w-full" /> : <p className="mt-3 text-[14px] text-mut">{c.recording ? 'Loading recording…' : 'No recording for this call. Calls made through the live voice agent are recorded automatically.'}</p>}
              </Card>
              <Card className="p-5">
                <p className="font-semibold">Transcript</p>
                {c.transcript.length ? (
                  <ol className="mt-4 space-y-3">
                    {c.transcript.map((t, i) => (
                      <li key={i} className={cx('flex gap-3', t.role === 'caller' && 'flex-row-reverse')}>
                        <span className={cx('grid size-8 shrink-0 place-items-center rounded-full', t.role === 'agent' ? 'bg-ink text-white' : 'bg-mist text-ink')}>{t.role === 'agent' ? <Bot className="size-4" /> : <User className="size-4" />}</span>
                        <p className={cx('max-w-[80%] rounded-2xl px-3.5 py-2.5 text-[14.5px] leading-relaxed', t.role === 'agent' ? 'rounded-tl-md bg-mist' : 'rounded-tr-md bg-ink text-white')}>{t.text}</p>
                      </li>
                    ))}
                  </ol>
                ) : <p className="mt-3 text-[14px] text-mut">Nothing was said on this call.</p>}
              </Card>
            </div>
            <div className="space-y-4">
              <Card className="p-5">
                <p className="font-semibold">AI summary</p>
                <p className="mt-2 text-[14.5px] leading-relaxed text-ink/85">{c.summary ?? 'Writing the summary…'}</p>
                {c.requirement && <p className="mt-3 rounded-xl bg-mist px-3.5 py-2.5 text-[13.5px]"><span className="font-semibold">What they need: </span>{c.requirement}</p>}
              </Card>
              {(c.bookings?.length ?? 0) > 0 && (
                <Card className="p-5">
                  <p className="font-semibold">Booked on this call</p>
                  <ul className="mt-3 space-y-2.5">{c.bookings!.map((b) => (
                    <li key={b.id} className="flex gap-3 text-[14px]"><CalendarCheck className="mt-0.5 size-4 shrink-0 text-ok" /><div><p className="font-medium">{b.programme || 'Appointment'} · {b.date}, {b.time}</p><p className="text-[13px] text-mut">{b.name} · {b.phone}{b.address ? ` · ${b.address}` : ''} · {b.status}</p></div></li>
                  ))}</ul>
                </Card>
              )}
              {(c.requests?.length ?? 0) > 0 && (
                <Card className="p-5">
                  <p className="font-semibold">Follow-ups for your team</p>
                  <ul className="mt-3 space-y-3">{c.requests!.map((r) => (
                    <li key={r.id} className="text-[14px]"><div className="flex items-center gap-2"><Pill tone={r.kind === 'complaint' || r.kind === 'refund' ? 'bad' : 'warn'}>{REQUEST_LABEL[r.kind] ?? r.kind}</Pill><span className="text-[12.5px] text-mut">{r.status === 'done' ? 'Done' : 'Open'}</span></div><p className="mt-1.5 text-ink/85">{r.details}</p></li>
                  ))}</ul>
                </Card>
              )}
              <Card className="p-5">
                <dl className="space-y-3 text-[14px]">
                  {(c.direction.includes('inbound')
                    ? [['Reason for calling', c.intent ?? '–'], ['Needs a person', c.human_needed ? 'Yes' : 'No'], ['Sent to a person', c.transferred === 2 ? 'Yes, answered' : c.transferred === 3 ? 'Nobody answered' : c.transferred === 1 ? 'Yes' : 'No'], ['Status', c.status], ['Line', c.provider]]
                    : [['Lead score', c.lead_score != null ? `${c.lead_score} / 100` : '–'], ['Status', c.status], ['Direction', c.direction === 'web' ? 'Browser test' : c.direction], ['Line', c.provider]]).map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4"><dt className="text-mut">{k}</dt><dd className="font-medium capitalize">{v}</dd></div>
                  ))}
                </dl>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
