import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Bot, Megaphone, PhoneOutgoing, Users } from 'lucide-react'
import { app, fmtDur, fmtWhen, type CallRec, type Lead, type Metrics } from '../../services/app'
import { Card, Page } from '../../components/app/AppLayout'
import { Button, Pill, outcomeTone } from '../../components/ui'
import { useSeo } from '../../hooks/useSeo'

// Outgoing calls: the AI calls your leads and contact lists. Numbers here count outgoing calls and browser tests only.
export default function Outbound() {
  useSeo('Outgoing calls', 'Calls your AI agents make to leads.')
  const [m, setM] = useState<Metrics | null>(null)
  const [calls, setCalls] = useState<CallRec[]>([])
  const [leads, setLeads] = useState<Lead[]>([])
  const [range, setRange] = useState('30d')
  useEffect(() => { void app.metrics(range, 'outbound').then(setM).catch(() => {}) }, [range])
  useEffect(() => { void app.calls().then((xs) => setCalls(xs.filter((c) => c.direction === 'outbound' || c.direction === 'web'))).catch(() => {}); void app.leads().then(setLeads).catch(() => {}) }, [])

  const pipeline = leads.filter((l) => !['Won', 'Lost'].includes(l.stage)).reduce((s, l) => s + l.value, 0)
  const max = Math.max(1, ...(m?.daily.map((d) => d.calls) ?? [1]))
  const stats = [
    ['Calls', m?.totalCalls ?? '–'], ['Connected', m?.connected ?? '–'], ['Qualified', m?.qualified ?? '–'],
    ['Booked', m?.booked ?? '–'], ['Conversion', m ? `${m.conversionRate}%` : '–'], ['Avg. length', m ? fmtDur(m.avgDurationSec) : '–'],
  ]

  return (
    <Page title="Outgoing calls" lead="Your AI agents call your leads, qualify them and book meetings. Add leads one by one or run a campaign for a whole list."
      actions={<><Button to="/app/leads" variant="ghost" size="sm">Add leads</Button><Button to="/app/campaigns" size="sm">Start a campaign</Button></>}>
      <div className="flex gap-1 rounded-xl bg-mist p-1 text-[13.5px] w-fit" role="tablist" aria-label="Date range">
        {['7d', '30d', '90d'].map((r) => (
          <button key={r} role="tab" aria-selected={range === r} onClick={() => setRange(r)} className={range === r ? 'rounded-lg bg-white px-3 py-1.5 font-semibold shadow-sm' : 'px-3 py-1.5 text-mut'}>
            {r === '7d' ? '7 days' : r === '30d' ? '30 days' : '90 days'}
          </button>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {stats.map(([l, v]) => (
          <Card key={l} className="p-4"><p className="text-[13px] text-mut">{l}</p><p className="mt-1 font-head text-[24px] font-semibold">{v}</p></Card>
        ))}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card className="p-5">
          <p className="font-semibold">Call volume</p>
          {m && m.daily.length ? (
            <div className="mt-6 flex h-40 items-end gap-2">
              {m.daily.map((d) => (
                <div key={d.day} className="flex h-full flex-1 flex-col items-center justify-end gap-2" title={`${d.day}: ${d.calls} calls, ${d.connected} connected`}>
                  <div className="relative w-full max-w-10 rounded-t-md bg-ink/10" style={{ height: `${(d.calls / max) * 100}%` }}>
                    <div className="absolute inset-x-0 bottom-0 rounded-t-md bg-ink" style={{ height: `${d.calls ? (d.connected / d.calls) * 100 : 0}%` }} />
                  </div>
                  <span className="truncate text-[11px] text-mut">{d.day.slice(5)}</span>
                </div>
              ))}
            </div>
          ) : <p className="mt-10 text-center text-[14px] text-mut">No calls in this period yet.</p>}
        </Card>
        <Card className="p-5">
          <p className="font-semibold">Pipeline</p>
          <p className="mt-1 text-[13px] text-mut">Open leads and their value</p>
          <p className="mt-4 font-head text-[30px] font-semibold">₹{pipeline.toLocaleString('en-IN')}</p>
          <div className="mt-4 space-y-2">
            {(['New', 'Contacted', 'Qualified', 'Meeting booked'] as const).map((s) => {
              const n = leads.filter((l) => l.stage === s).length
              return (
                <div key={s} className="flex items-center gap-3 text-[14px]">
                  <span className="w-32 text-mut">{s}</span>
                  <div className="h-2 flex-1 rounded-full bg-mist"><div className="h-2 rounded-full bg-ink-2" style={{ width: `${leads.length ? (n / leads.length) * 100 : 0}%` }} /></div>
                  <span className="w-6 text-right tabular-nums">{n}</span>
                </div>
              )
            })}
          </div>
        </Card>
      </div>

      <Card className="mt-6">
        <div className="flex items-center justify-between border-b border-hair px-5 py-4">
          <p className="font-semibold">Recent outgoing calls</p>
          <Link to="/app/outbound/calls" className="inline-flex items-center gap-1 text-[14px] font-medium text-ink-2">Call history <ArrowRight className="size-4" /></Link>
        </div>
        {calls.length ? calls.slice(0, 6).map((c) => (
          <Link key={c.id} to={`/app/calls/${c.id}`} className="flex items-center gap-4 border-b border-hair px-5 py-3.5 last:border-0 hover:bg-mist/60">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-mist"><PhoneOutgoing className="size-4 text-ink-2" /></span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14.5px] font-medium">{c.lead_name || c.contact_name || c.to_number}</p>
              <p className="truncate text-[13px] text-mut">{c.agent_name} · {fmtWhen(c.created_at)}</p>
            </div>
            {c.outcome ? <Pill tone={outcomeTone(c.outcome)}>{c.outcome}</Pill> : <span className="text-[13px] text-mut">{c.status}</span>}
          </Link>
        )) : (
          <div className="grid gap-3 p-5 sm:grid-cols-3">
            {[[Bot, 'Set up your agent', 'Give it a goal, an opening line and your knowledge.', '/app/agents'], [Users, 'Add your leads', 'Type them in or import a CSV, then call one.', '/app/leads'], [Megaphone, 'Run a campaign', 'Call a whole list, a few at a time.', '/app/campaigns']].map(([I, t, d, to]) => {
              const Icon = I as typeof Bot
              return (
                <Link key={t as string} to={to as string} className="rounded-xl border border-line p-4 hover:border-ink/30">
                  <Icon className="size-5 text-ink-2" /><p className="mt-3 font-semibold">{t as string}</p><p className="mt-1 text-[13.5px] text-mut">{d as string}</p>
                </Link>
              )
            })}
          </div>
        )}
      </Card>
    </Page>
  )
}
