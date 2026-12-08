// Home: the two services side by side. Incoming = customers call your number and the AI answers.
// Outgoing = the AI calls your leads. Each card shows where it stands and the next thing to do.
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, PhoneIncoming, PhoneOutgoing } from 'lucide-react'
import { auth } from '../../services/api'
import { app, type AgentRec, type BusinessNumber, type BusinessProfile, type InboundSummary, type Lead, type Metrics, type ServiceRec } from '../../services/app'
import { Card, Page } from '../../components/app/AppLayout'
import { Button, cx } from '../../components/ui'
import { useSeo } from '../../hooks/useSeo'
import { setupSteps } from './Setup'

export default function Overview() {
  useSeo('Home', 'Your Pulse workspace.')
  const user = auth.current()
  const [inb, setInb] = useState<InboundSummary | null>(null)
  const [out, setOut] = useState<Metrics | null>(null)
  const [leads, setLeads] = useState<Lead[] | null>(null)
  const [p, setP] = useState<BusinessProfile | null>(null)
  const [services, setServices] = useState<ServiceRec[] | null>(null)
  const [numbers, setNumbers] = useState<BusinessNumber[] | null>(null)
  const [agents, setAgents] = useState<AgentRec[] | null>(null)
  useEffect(() => {
    const quiet = () => {}
    void app.inboundSummary('30d').then(setInb).catch(quiet)
    void app.metrics('30d', 'outbound').then(setOut).catch(quiet)
    void app.leads().then(setLeads).catch(quiet)
    void app.business().then(setP).catch(quiet)
    void app.services().then(setServices).catch(quiet)
    void app.numbers().then(setNumbers).catch(quiet)
    void app.agents().then(setAgents).catch(quiet)
  }, [])

  const steps = setupSteps({ p, services, numbers, agents: agents ?? [] })
  const done = steps.filter((s) => s.done).length
  const next = steps.find((s) => !s.done)
  const live = numbers?.find((n) => n.active && n.agent_id)
  const openLeads = leads?.filter((l) => !['Won', 'Lost'].includes(l.stage)).length
  const v = (x: number | undefined) => (x === undefined ? '–' : x)

  return (
    <Page title={`Hello, ${user?.name?.split(' ')[0] ?? 'there'}`} lead="Pulse runs two services for you. Pick one to work on. Numbers are for the last 30 days.">
      {agents && !agents.length && (
        <Card className="mb-5 flex flex-col gap-3 border-ink/20 p-5 sm:flex-row sm:items-center">
          <div className="flex-1"><p className="font-semibold">Start by creating your AI agent</p><p className="text-[14px] text-mut">Both services use it: it answers your number and it calls your leads.</p></div>
          <Button to="/app/agents/new" size="sm">Create an agent</Button>
        </Card>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <Service icon={PhoneIncoming} title="Incoming calls" to="/app/inbound"
          text="Customers call your business number. Your agent answers from your business info, books appointments and passes on what needs you."
          status={live ? `Answering ${live.number}` : numbers?.length ? 'Number connected, no agent chosen' : 'No business number yet'} ok={Boolean(live)}
          stats={[['Calls', v(inb?.totalCalls)], ['Appointments', v(inb?.newBookings)], ['To follow up', v(inb?.openRequests)]]}
          footer={done < 6 ? (
            <div>
              <div className="flex items-center justify-between text-[13px]"><span className="text-mut">Setup {done} of 6</span>{next && <Link to={`/app/inbound/setup#${next.id}`} className="font-medium text-ink-2 underline underline-offset-2">Next: {next.title}</Link>}</div>
              <div className="mt-2 h-1.5 rounded-full bg-mist"><div className="h-1.5 rounded-full bg-ok" style={{ width: `${(done / 6) * 100}%` }} /></div>
            </div>
          ) : <p className="flex items-center gap-1.5 text-[13px] text-ok"><Check className="size-4" />Setup complete</p>}
          actions={<><Button to="/app/inbound" size="sm">Open incoming calls</Button>{done < 6 && <Button to="/app/inbound/setup" variant="ghost" size="sm">Continue setup</Button>}</>} />

        <Service icon={PhoneOutgoing} title="Outgoing calls" to="/app/outbound"
          text="Your agent calls your leads and contact lists, qualifies them and books meetings. Results land in your leads."
          status={openLeads ? `${openLeads} open lead${openLeads === 1 ? '' : 's'}` : leads ? 'No leads yet' : '–'} ok={Boolean(openLeads)}
          stats={[['Calls', v(out?.totalCalls)], ['Connected', v(out?.connected)], ['Booked', v(out?.booked)]]}
          footer={<p className="text-[13px] text-mut">{leads?.length ? 'Call a lead from Leads, or a whole list from Campaigns.' : 'Add leads by hand or import a CSV to start calling.'}</p>}
          actions={<><Button to="/app/outbound" size="sm">Open outgoing calls</Button><Button to={leads?.length ? '/app/campaigns' : '/app/leads'} variant="ghost" size="sm">{leads?.length ? 'Start a campaign' : 'Add leads'}</Button></>} />
      </div>
    </Page>
  )
}

function Service({ icon: Icon, title, to, text, status, ok, stats, footer, actions }: {
  icon: typeof PhoneIncoming; title: string; to: string; text: string; status: string; ok: boolean
  stats: [string, string | number][]; footer: ReactNode; actions: ReactNode
}) {
  return (
    <Card className="flex flex-col p-6">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-ink text-white"><Icon className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <Link to={to} className="group inline-flex items-center gap-1.5"><h2 className="font-head text-[20px] font-semibold">{title}</h2><ArrowRight className="size-4 text-mut transition group-hover:translate-x-0.5" /></Link>
          <p className={cx('mt-0.5 flex items-center gap-1.5 text-[13px]', ok ? 'text-ok' : 'text-mut')}><span className={cx('size-1.5 rounded-full', ok ? 'bg-ok' : 'bg-line')} />{status}</p>
        </div>
      </div>
      <p className="mt-3 text-[14px] leading-relaxed text-mut">{text}</p>
      <dl className="mt-5 grid grid-cols-3 gap-3">
        {stats.map(([l, n]) => <div key={l} className="rounded-xl bg-mist px-3 py-2.5"><dt className="text-[12.5px] text-mut">{l}</dt><dd className="font-head text-[22px] font-semibold tabular-nums">{n}</dd></div>)}
      </dl>
      <div className="mt-5 flex-1">{footer}</div>
      <div className="mt-5 flex flex-wrap gap-2">{actions}</div>
    </Card>
  )
}
