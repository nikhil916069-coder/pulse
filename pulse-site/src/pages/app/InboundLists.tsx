// Incoming calls: appointments the agent booked and follow-ups callers left for the team.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarCheck, ClipboardList } from 'lucide-react'
import { app, fmtWhen, REQUEST_LABEL, type Booking, type SupportRequest } from '../../services/app'
import { Card, Empty, ErrorNote, Page } from '../../components/app/AppLayout'
import { Pill, cx } from '../../components/ui'
import { useSeo } from '../../hooks/useSeo'

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: d.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' })

function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: readonly (readonly [T, string, number])[]; label: string }) {
  return (
    <div className="flex w-fit gap-1 rounded-xl bg-mist p-1 text-[13.5px]" role="tablist" aria-label={label}>
      {items.map(([v, l, n]) => (
        <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)} className={value === v ? 'rounded-lg bg-white px-3 py-1.5 font-semibold shadow-sm' : 'px-3 py-1.5 text-mut'}>
          {l} <span className="tabular-nums text-mut">{n}</span>
        </button>
      ))}
    </div>
  )
}

export function Appointments() {
  useSeo('Appointments', 'Appointments booked on your calls.')
  const [list, setList] = useState<Booking[] | null>(null)
  const [tab, setTab] = useState<'upcoming' | 'past' | 'cancelled'>('upcoming')
  const [err, setErr] = useState('')
  useEffect(() => { void app.bookings().then(setList).catch((e) => setErr(e.message)) }, [])
  const t = today()
  const groups = useMemo(() => {
    const all = list ?? []
    const upcoming = all.filter((b) => b.status === 'confirmed' && b.date >= t).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
    const past = all.filter((b) => b.status === 'done' || (b.status === 'confirmed' && b.date < t))
    const cancelled = all.filter((b) => b.status === 'cancelled')
    return { upcoming, past, cancelled }
  }, [list, t])
  const setStatus = async (b: Booking, status: 'confirmed' | 'cancelled' | 'done') => {
    if (status === 'cancelled' && !confirm(`Cancel ${b.name}'s appointment on ${dayLabel(b.date)} at ${b.time}? The customer is not told automatically, so let them know.`)) return
    setErr('')
    try { await app.setBooking(b.id, status); setList((xs) => xs?.map((x) => (x.id === b.id ? { ...x, status } : x)) ?? null) } catch (e) { setErr((e as Error).message) }
  }
  const rows = groups[tab]

  return (
    <Page title="Appointments" lead="Everything your agent booked, moved or cancelled on calls. Customers get a confirmation message when one is set up.">
      <ErrorNote msg={err} />
      <Tabs label="Appointments" value={tab} onChange={setTab} items={[['upcoming', 'Upcoming', groups.upcoming.length], ['past', 'Past', groups.past.length], ['cancelled', 'Cancelled', groups.cancelled.length]] as const} />
      <div className="mt-4">
        {list === null ? <p className="py-10 text-center text-mut">Loading…</p> : !rows.length ? (
          <Empty icon={CalendarCheck} title={tab === 'upcoming' ? 'No upcoming appointments' : 'Nothing here'} text={tab === 'upcoming' ? 'When callers book with your agent, the appointment shows here with their name, number and service.' : 'Appointments move here once their day has passed or they are cancelled.'} />
        ) : (
          <Card className="overflow-hidden">
            {rows.map((b) => (
              <div key={b.id} className="flex flex-col gap-3 border-b border-hair px-5 py-4 last:border-0 sm:flex-row sm:items-center">
                <div className="w-36 shrink-0">
                  <p className="text-[14.5px] font-semibold">{dayLabel(b.date)}</p>
                  <p className="text-[13.5px] tabular-nums text-mut">{b.time}</p>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px] font-medium">{b.name} <a href={`tel:${b.phone}`} className="ml-1 text-[13.5px] font-normal text-ink-2 underline underline-offset-2">{b.phone}</a></p>
                  <p className="truncate text-[13.5px] text-mut">{b.programme || 'Appointment'}{b.address ? ` · ${b.address}` : ''}{b.call_id && <> · <Link to={`/app/calls/${b.call_id}`} className="underline">Open call</Link></>}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {b.status === 'cancelled' ? <Pill tone="bad">Cancelled</Pill> : b.status === 'done' ? <Pill tone="ok">Done</Pill> : tab === 'past' ? (
                    <button onClick={() => void setStatus(b, 'done')} className="h-9 rounded-lg border border-line px-3 text-[13px] font-medium hover:border-ink/30">Mark as done</button>
                  ) : (
                    <button onClick={() => void setStatus(b, 'cancelled')} className="h-9 rounded-lg border border-line px-3 text-[13px] font-medium text-bad hover:border-bad/40">Cancel</button>
                  )}
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>
    </Page>
  )
}

export function FollowUps() {
  useSeo('Follow-ups', 'What callers asked your team to do.')
  const [list, setList] = useState<SupportRequest[] | null>(null)
  const [tab, setTab] = useState<'open' | 'done'>('open')
  const [err, setErr] = useState('')
  useEffect(() => { void app.requests('all').then(setList).catch((e) => setErr(e.message)) }, [])
  const rows = (list ?? []).filter((r) => r.status === tab)
  const toggle = async (r: SupportRequest) => {
    const status = r.status === 'open' ? 'done' : 'open'
    setErr('')
    try { await app.setRequest(r.id, status); setList((xs) => xs?.map((x) => (x.id === r.id ? { ...x, status } : x)) ?? null) } catch (e) { setErr((e as Error).message) }
  }

  return (
    <Page title="Follow-ups" lead="Callbacks, complaints and requests your agent could not finish on the call. Call the customer back, then mark it done.">
      <ErrorNote msg={err} />
      <Tabs label="Follow-ups" value={tab} onChange={setTab} items={[['open', 'To do', (list ?? []).filter((r) => r.status === 'open').length], ['done', 'Done', (list ?? []).filter((r) => r.status === 'done').length]] as const} />
      <div className="mt-4">
        {list === null ? <p className="py-10 text-center text-mut">Loading…</p> : !rows.length ? (
          <Empty icon={ClipboardList} title={tab === 'open' ? 'Nothing to follow up' : 'Nothing done yet'} text={tab === 'open' ? 'When a caller asks for a callback, complains or needs something the agent cannot do, it shows here.' : 'Follow-ups you mark as done move here.'} />
        ) : (
          <Card className="overflow-hidden">
            {rows.map((r) => (
              <div key={r.id} className="flex gap-3 border-b border-hair px-5 py-4 last:border-0">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone={r.kind === 'complaint' || r.kind === 'refund' ? 'bad' : r.kind === 'callback' ? 'warn' : 'info'}>{REQUEST_LABEL[r.kind] ?? r.kind}</Pill>
                    <span className="text-[14px] font-medium">{r.name || 'Caller'}</span>
                    <a href={`tel:${r.phone}`} className="text-[13.5px] text-ink-2 underline underline-offset-2">{r.phone}</a>
                  </div>
                  <p className="mt-1.5 text-[14px] leading-relaxed text-ink/85">{r.details}</p>
                  <p className="mt-1 text-[12.5px] text-mut">{fmtWhen(r.created_at)}{r.call_id && <> · <Link to={`/app/calls/${r.call_id}`} className="underline">Open call</Link></>}</p>
                </div>
                <button onClick={() => void toggle(r)} className={cx('h-9 shrink-0 self-start rounded-lg border border-line px-3 text-[13px] font-medium hover:border-ink/30')}>{r.status === 'open' ? 'Mark as done' : 'Reopen'}</button>
              </div>
            ))}
          </Card>
        )}
      </div>
    </Page>
  )
}
