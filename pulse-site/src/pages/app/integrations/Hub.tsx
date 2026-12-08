// Integration Hub: the user's own connections to Google Sheets, a CRM, WhatsApp, Google Calendar, webhooks and the API.
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, CalendarDays, FileSpreadsheet, MessageCircle, Search, Users, Webhook } from 'lucide-react'
import { hub, type Integration, type Overview, type Provider } from '../../../services/integrations'
import { Card, ErrorNote, Page } from '../../../components/app/AppLayout'
import { Button, Pill, cx } from '../../../components/ui'
import { useSeo } from '../../../hooks/useSeo'
import { isLive, NAMES, Note, Skeleton, StatusPill, when } from './shared'
import { CalendarPanel, CrmPanel, SheetsPanel, WhatsAppPanel } from './Panels'
import { DeveloperPanel } from './Developer'

type Key = 'sheets' | 'crm' | 'whatsapp' | 'calendar' | 'developer'
type CardDef = { key: Key; title: string; text: string; icon: typeof Users; group: 'Data' | 'Messaging' | 'Scheduling' | 'Developers'; providers: Provider[] }
const CARDS: CardDef[] = [
  { key: 'sheets', title: 'Google Sheets', text: 'Import customer lists from a spreadsheet and send every call result back to one.', icon: FileSpreadsheet, group: 'Data', providers: ['google_sheets'] },
  { key: 'crm', title: 'CRM', text: 'Bring in leads from HubSpot, Salesforce or your own CRM, and write call notes and lead status back.', icon: Users, group: 'Data', providers: ['hubspot', 'salesforce', 'crm_rest'] },
  { key: 'whatsapp', title: 'WhatsApp Business', text: 'Send call summaries, appointment confirmations and follow-ups with your approved templates.', icon: MessageCircle, group: 'Messaging', providers: ['whatsapp'] },
  { key: 'calendar', title: 'Google Calendar', text: 'Your agents check your calendar before booking, and every appointment lands in it.', icon: CalendarDays, group: 'Scheduling', providers: ['google_calendar'] },
  { key: 'developer', title: 'Webhooks and API', text: 'Send call and lead events to your own systems, and use API keys to read or add data.', icon: Webhook, group: 'Developers', providers: [] },
]
const KEY_OF: Record<string, Key> = { google_sheets: 'sheets', google_calendar: 'calendar', whatsapp: 'whatsapp', hubspot: 'crm', salesforce: 'crm', crm_rest: 'crm', sheets: 'sheets', calendar: 'calendar', crm: 'crm', developer: 'developer' }
const FILTERS = ['All', 'Connected', 'Not connected', 'Data', 'Messaging', 'Scheduling', 'Developers'] as const

export default function IntegrationsHub() {
  useSeo('Integrations', 'Connect Pulse to the tools you already use.')
  const [data, setData] = useState<Overview | null>(null)
  const [err, setErr] = useState('')
  const [qText, setQ] = useState('')
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All')
  useEffect(() => { void hub.overview().then(setData).catch((e) => setErr(e.message)) }, [])
  const by = useMemo(() => new Map((data?.integrations ?? []).map((i) => [i.provider, i])), [data])
  const isOn = (c: CardDef) => (c.key === 'developer' ? Boolean(data && (data.developer.active_webhooks || data.developer.api_keys)) : c.providers.some((p) => isLive(by.get(p))))
  const shown = CARDS.filter((c) => (filter === 'All' || (filter === 'Connected' ? isOn(c) : filter === 'Not connected' ? !isOn(c) : c.group === filter))
    && `${c.title} ${c.text} ${c.providers.map((p) => NAMES[p]).join(' ')}`.toLowerCase().includes(qText.trim().toLowerCase()))

  return (
    <Page title="Integrations" lead="Connect the tools you already use. Each connection belongs to your account only, and you can switch every automation on or off.">
      <ErrorNote msg={err} />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <label className="relative lg:w-72">
          <span className="sr-only">Search integrations</span>
          <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-mut" />
          <input className="field pl-10" placeholder="Search integrations" value={qText} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:px-0" role="group" aria-label="Filter">
          {FILTERS.map((f) => (
            <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f}
              className={cx('shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[13.5px] transition', filter === f ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink/80 hover:border-ink/30')}>{f}</button>
          ))}
        </div>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {!data && !err ? Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-56" />) : shown.map((c) => {
          const Icon = c.icon
          const live = c.providers.filter((p) => isLive(by.get(p)))
          const problem = c.providers.map((p) => by.get(p)).find((i) => i && (i.status === 'expired' || i.status === 'error'))
          const main = by.get(live[0] ?? problem?.provider ?? c.providers[0])
          return (
            <Card key={c.key} className="flex flex-col p-5">
              <div className="flex items-start gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-mist text-ink"><Icon className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">{c.title}</h2>
                  <div className="mt-1">
                    {c.key === 'developer'
                      ? <Pill tone={isOn(c) ? (data?.developer.failing_deliveries ? 'warn' : 'ok') : 'mute'}>{isOn(c) ? (data?.developer.failing_deliveries ? `${data.developer.failing_deliveries} failed deliveries today` : 'In use') : 'Not set up'}</Pill>
                      : problem && !live.length ? <StatusPill i={problem} /> : <StatusPill i={main} />}
                  </div>
                </div>
              </div>
              <p className="mt-3 flex-1 text-[14px] leading-relaxed text-mut">{c.text}</p>
              <p className="mt-3 truncate text-[13px] text-mut">
                {c.key === 'developer' ? `${data?.developer.active_webhooks ?? 0} active webhooks · ${data?.developer.api_keys ?? 0} API keys`
                  : live.length ? `${live.map((p) => (c.key === 'crm' ? NAMES[p] : by.get(p)?.account || NAMES[p])).join(', ')} · Last sync ${when(by.get(live[0])?.last_sync_at ?? null)}`
                  : main && !main.available ? 'Waiting for the platform admin to enable it.' : 'Not connected yet.'}
              </p>
              <Button to={`/app/integrations/${c.key}`} size="sm" variant={live.length || isOn(c) ? 'ghost' : 'primary'} className="mt-4 w-full">{live.length || isOn(c) ? 'Manage' : 'Set up'}</Button>
            </Card>
          )
        })}
      </div>
      {data && !shown.length && <p className="py-10 text-center text-[14px] text-mut">No integration matches. Clear the search or pick another filter.</p>}
    </Page>
  )
}

export function IntegrationDetail() {
  const { key = '' } = useParams()
  const k = KEY_OF[key]
  const card = CARDS.find((c) => c.key === k)
  const [params, setParams] = useSearchParams()
  useSeo(card ? `${card.title} integration` : 'Integration', 'Manage this integration.')
  const [list, setList] = useState<Integration[] | null>(null)
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  const reload = () => { setTick((t) => t + 1); void hub.overview().then((o) => setList(o.integrations)).catch((e) => setErr(e.message)) }
  useEffect(reload, [])
  // Coming back from Google or Salesforce sign-in.
  const flash = params.get('connected') ? { tone: 'ok' as const, text: 'Connected. You can now choose what to sync.' } : params.get('error') ? { tone: 'bad' as const, text: params.get('error')! } : null
  const dismiss = () => setParams({}, { replace: true })
  if (!card) return <Page title="Integration not found"><Button to="/app/integrations" size="sm">Back to integrations</Button></Page>
  const by = new Map((list ?? []).map((i) => [i.provider, i]))
  const props = { list: by, onChanged: reload, tick }
  return (
    <Page title={card.title} lead={card.text}>
      <Link to="/app/integrations" className="-mt-2 mb-4 inline-flex items-center gap-1.5 text-[14px] font-medium text-mut hover:text-ink"><ArrowLeft className="size-4" />All integrations</Link>
      <ErrorNote msg={err} />
      {flash && <div className="mb-4 flex items-start gap-3"><div className="flex-1"><Note tone={flash.tone}>{flash.text}</Note></div><Button size="sm" variant="ghost" onClick={dismiss}>Dismiss</Button></div>}
      {k === 'developer' ? <DeveloperPanel /> : !list ? <div className="space-y-4"><Skeleton className="h-24" /><Skeleton className="h-64" /></div>
        : k === 'sheets' ? <SheetsPanel {...props} /> : k === 'calendar' ? <CalendarPanel {...props} /> : k === 'whatsapp' ? <WhatsAppPanel {...props} />
        : <CrmPanel {...props} initial={(['hubspot', 'salesforce', 'crm_rest'] as Provider[]).includes(key as Provider) ? key as Provider : undefined} />}
    </Page>
  )
}
