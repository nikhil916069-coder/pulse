import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Search } from 'lucide-react'
import { auth, dashboard, IS_MOCK } from '../../services/api'
import type { CallOutcome, Campaign, Contact, DashboardMetrics } from '../../types'
import { Pill, SectionHead, SimBadge, cx, outcomeTone } from '../ui'

type Range = '7d' | '30d' | '90d'
const OUTCOMES: (CallOutcome | 'All')[] = ['All', 'Booked', 'Qualified', 'Callback', 'Not interested', 'No answer']
const fmt = (n: number) => n.toLocaleString('en-IN')
const dur = (s: number) => `${Math.floor(s / 60)}m ${String(Math.round(s % 60)).padStart(2, '0')}s`

function Skel({ className = '' }: { className?: string }) {
  return <span className={cx('block animate-pulse rounded bg-hair', className)} />
}

export function DashboardPreview() {
  const [range, setRange] = useState<Range>('7d')
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null)
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [contacts, setContacts] = useState<Contact[] | null>(null)
  const [query, setQuery] = useState('')
  const [outcome, setOutcome] = useState<CallOutcome | 'All'>('All')

  useEffect(() => {
    let live = true
    setMetrics(null)
    dashboard.metrics(range).then((m) => live && setMetrics(m))
    return () => { live = false }
  }, [range])

  useEffect(() => {
    let live = true
    dashboard.campaigns().then((c) => { if (live) { setCampaigns(c); setSelected((s) => s ?? c[0]?.id ?? null); if (!c.length) setContacts([]) } })
    return () => { live = false }
  }, [])

  useEffect(() => {
    if (!selected) return
    let live = true
    setContacts(null)
    dashboard.contacts(selected).then((c) => live && setContacts(c))
    return () => { live = false }
  }, [selected])

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (contacts ?? []).filter((c) => (outcome === 'All' || c.outcome === outcome) && (!q || c.name.toLowerCase().includes(q) || c.city.toLowerCase().includes(q)))
  }, [contacts, query, outcome])

  const stats = metrics && [
    { k: 'Total calls', v: fmt(metrics.totalCalls) },
    { k: 'Connected', v: fmt(metrics.connected) },
    { k: 'Qualified leads', v: fmt(metrics.qualified) },
    { k: 'Appointments booked', v: fmt(metrics.booked), accent: true },
    { k: 'Conversion rate', v: `${metrics.conversionRate}%` },
    { k: 'Avg call duration', v: dur(metrics.avgDurationSec) },
  ]
  const daily = metrics?.daily ?? []
  const max = Math.max(1, ...daily.map((d) => d.calls))
  const showEvery = Math.ceil(daily.length / 10)
  const camp = campaigns?.find((c) => c.id === selected)

  return (
    <section id="dashboard" aria-labelledby="dash-title" className="bg-ink py-24 sm:py-28">
      <div className="container-x">
        <div id="dash-title"><SectionHead light title="Every call, outcome and booking in one view" lead="Track campaigns as they run, drill into any contact and see what your agents are actually achieving." /></div>

        <motion.div initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.6 }}
          className="mt-12 overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-white/10">
          {/* browser chrome */}
          <div className="flex items-center gap-3 border-b border-line bg-mist px-4 py-2.5">
            <div className="flex gap-1.5" aria-hidden><span className="size-2.5 rounded-full bg-line" /><span className="size-2.5 rounded-full bg-line" /><span className="size-2.5 rounded-full bg-line" /></div>
            <div className="mx-auto hidden rounded-md bg-white px-3 py-1 font-mono text-[11.5px] text-mut ring-1 ring-line sm:block">app.getpros.ai/dashboard</div>
            {!IS_MOCK && auth.current() ? <Pill tone="ok" className="ml-auto sm:ml-0">Your live data</Pill> : <SimBadge className="ml-auto sm:ml-0" />}
          </div>

          {/* top bar */}
          <div className="flex flex-col gap-3 border-b border-line px-4 py-3 sm:flex-row sm:items-center sm:px-6">
            <label className="relative flex-1 sm:max-w-xs">
              <span className="sr-only">Search contacts by name or city</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-mut" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search contacts or cities"
                className="h-9 w-full rounded-lg bg-mist pl-9 pr-3 text-[13.5px] text-ink outline-none ring-1 ring-line placeholder:text-mut focus:ring-ink/30" />
            </label>
            <div role="group" aria-label="Date range" className="inline-flex self-start rounded-lg bg-mist p-0.5 ring-1 ring-line sm:ml-auto">
              {(['7d', '30d', '90d'] as Range[]).map((r) => (
                <button key={r} type="button" onClick={() => setRange(r)} aria-pressed={range === r}
                  className={cx('rounded-md px-3 py-1 text-[12.5px] font-semibold transition-colors', range === r ? 'bg-white text-ink shadow-sm' : 'text-mut hover:text-ink')}>
                  {r === '7d' ? 'Last 7 days' : r === '30d' ? '30 days' : '90 days'}
                </button>
              ))}
            </div>
          </div>

          {/* metrics */}
          <dl className="grid grid-cols-2 divide-line border-b border-line sm:grid-cols-3 lg:grid-cols-6 lg:divide-x">
            {(stats ?? Array.from({ length: 6 }, (_, i) => ({ k: String(i), v: '', accent: false }))).map((s) => (
              <div key={s.k} className="px-4 py-4 sm:px-6">
                {stats ? (<>
                  <dt className="text-[12.5px] text-mut">{s.k}</dt>
                  <dd className={cx('mt-1 font-head text-[22px] font-bold tabular-nums', s.accent ? 'text-[#A06F00]' : 'text-ink')}>{s.v}</dd>
                </>) : (<><Skel className="h-3 w-20" /><Skel className="mt-2.5 h-6 w-16" /></>)}
              </div>
            ))}
          </dl>

          <div className="grid lg:grid-cols-[1.5fr_1fr]">
            {/* chart */}
            <div className="border-b border-line p-4 sm:p-6 lg:border-b-0 lg:border-r">
              <div className="flex items-center justify-between">
                <h3 className="font-sans text-[14px] font-semibold text-ink">Daily calls</h3>
                <div className="flex gap-4 text-[12px] text-mut">
                  <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-ink/15" />Calls</span>
                  <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-ink" />Connected</span>
                </div>
              </div>
              <div className="mt-5 flex h-48 items-end gap-[3px]" role="img" aria-label={`Bar chart of daily calls and connected calls for the selected range`}>
                {metrics ? daily.map((d, i) => (
                  <div key={`${range}-${i}`} className="group relative flex h-full flex-1 flex-col justify-end" title={`${d.day}: ${d.calls} calls, ${d.connected} connected`}>
                    <motion.div className="relative w-full rounded-t-[3px] bg-ink/15" initial={{ height: 0 }} animate={{ height: `${(d.calls / max) * 100}%` }} transition={{ duration: 0.5, delay: i * 0.012 }}>
                      <motion.div className="absolute inset-x-0 bottom-0 rounded-t-[3px] bg-ink group-hover:bg-gold" initial={{ height: 0 }} animate={{ height: `${(d.connected / Math.max(1, d.calls)) * 100}%` }} transition={{ duration: 0.5, delay: 0.1 + i * 0.012 }} />
                    </motion.div>
                  </div>
                )) : Array.from({ length: 14 }, (_, i) => <Skel key={i} className="flex-1" />)}
              </div>
              <div className="mt-2 flex gap-[3px] text-[10.5px] text-mut">
                {daily.map((d, i) => <span key={i} className="flex-1 truncate text-center">{i % showEvery === 0 ? d.day : ''}</span>)}
              </div>
            </div>

            {/* campaigns */}
            <div className="border-b border-line p-4 sm:p-6 lg:border-b-0">
              <h3 className="font-sans text-[14px] font-semibold text-ink">Campaigns</h3>
              <ul className="mt-3 space-y-1.5">
                {campaigns ? campaigns.map((c) => {
                  const on = c.id === selected
                  const pct = Math.round((c.done / Math.max(1, c.total)) * 100)
                  return (
                    <li key={c.id}>
                      <button type="button" onClick={() => setSelected(c.id)} aria-pressed={on}
                        className={cx('w-full rounded-xl p-3 text-left transition-colors', on ? 'bg-mist ring-1 ring-line' : 'hover:bg-mist/60')}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[13.5px] font-semibold text-ink">{c.name}</span>
                          <Pill tone={outcomeTone(c.status)}>{c.status}</Pill>
                        </div>
                        <div className="mt-2 flex items-center gap-3">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-hair">
                            <motion.div className={cx('h-full rounded-full', on ? 'bg-gold' : 'bg-ink/70')} initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.6 }} />
                          </div>
                          <span className="w-24 text-right text-[11.5px] tabular-nums text-mut">{fmt(c.done)} / {fmt(c.total)}</span>
                        </div>
                      </button>
                    </li>
                  )
                }) : Array.from({ length: 4 }, (_, i) => <li key={i} className="p-3"><Skel className="h-3.5 w-40" /><Skel className="mt-3 h-1.5 w-full" /></li>)}
              </ul>
            </div>
          </div>

          {/* contacts */}
          <div className="border-t border-line">
            <div className="flex flex-col gap-3 px-4 pt-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <h3 className="font-sans text-[14px] font-semibold text-ink">Contacts{camp ? <span className="font-normal text-mut"> in {camp.name} · {camp.agent}</span> : null}</h3>
              <div role="group" aria-label="Filter by outcome" className="flex gap-1.5 overflow-x-auto pb-1">
                {OUTCOMES.map((o) => (
                  <button key={o} type="button" onClick={() => setOutcome(o)} aria-pressed={outcome === o}
                    className={cx('shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold transition-colors', outcome === o ? 'bg-ink text-white' : 'bg-hair text-mut hover:text-ink')}>{o}</button>
                ))}
              </div>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-[13.5px]">
                <thead className="border-y border-line bg-mist text-[12px] text-mut">
                  <tr>{['Name', 'Phone', 'City', 'Outcome', 'Duration', 'Called'].map((h) => <th key={h} scope="col" className="px-4 py-2.5 font-semibold sm:px-6">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-hair">
                  {contacts ? rows.slice(0, 8).map((c) => (
                    <tr key={c.id} className="hover:bg-mist/60">
                      <td className="px-4 py-3 font-semibold text-ink sm:px-6">{c.name}</td>
                      <td className="px-4 py-3 font-mono text-[12.5px] text-mut sm:px-6">{c.phone}</td>
                      <td className="px-4 py-3 text-ink sm:px-6">{c.city}</td>
                      <td className="px-4 py-3 sm:px-6"><Pill tone={outcomeTone(c.outcome)}>{c.outcome}</Pill></td>
                      <td className="px-4 py-3 tabular-nums text-mut sm:px-6">{dur(c.durationSec)}</td>
                      <td className="px-4 py-3 text-mut sm:px-6">{c.at}</td>
                    </tr>
                  )) : Array.from({ length: 5 }, (_, i) => (
                    <tr key={i}>{Array.from({ length: 6 }, (_, j) => <td key={j} className="px-4 py-3.5 sm:px-6"><Skel className="h-3.5 w-20" /></td>)}</tr>
                  ))}
                  {contacts && rows.length === 0 && (
                    <tr><td colSpan={6} className="px-6 py-10 text-center text-mut">No contacts match these filters.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            {contacts && rows.length > 8 && <p className="px-4 py-3 text-[12px] text-mut sm:px-6">Showing 8 of {rows.length} contacts</p>}
          </div>
        </motion.div>
      </div>
    </section>
  )
}
