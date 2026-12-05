import { Bot, Megaphone, PhoneIncoming, LineChart } from 'lucide-react'
import { Button, PageHero } from '../components/ui'
import { useSeo } from '../hooks/useSeo'
import { CallSimulator } from '../components/sections/CallSimulator'
import { Automations } from '../components/sections/Automations'
import { DashboardPreview } from '../components/sections/DashboardPreview'

const PILLARS = [
  { icon: Bot, title: 'Agents', body: 'Each agent has a voice, a language, a set of instructions and a list of things it is allowed to do. You write the brief in plain words; the agent follows it on every call.', to: '/voice-agents', link: 'Explore voice agents' },
  { icon: Megaphone, title: 'Campaigns', body: 'Upload a list or connect a CRM, pick calling hours and retry rules, and let the agent work through contacts while you watch outcomes arrive.', to: '/campaigns', link: 'See how campaigns run' },
  { icon: PhoneIncoming, title: 'Inbound', body: 'Point a number at an agent and every call gets answered on the first ring, with questions handled, bookings made and hard cases transferred to your team.', to: '/voice-agents', link: 'Inbound reception' },
  { icon: LineChart, title: 'Analytics', body: 'Every call is recorded, transcribed and summarised. Outcomes, sentiment and follow-ups are tagged so you can see what is working without listening to everything.', to: '/campaigns', link: 'Campaign reporting' },
]

export default function Product() {
  useSeo('Platform overview', 'How Pulse agents, campaigns, inbound calling and analytics fit together.')
  return (
    <>
      <PageHero
        title={<>One platform for every call your business makes and takes</>}
        lead="Pulse brings AI voice agents, outbound campaigns, inbound reception and call analytics into a single workspace, so your team spends time on conversations that need a person."
      >
        <div className="flex flex-wrap gap-3">
          <Button to="/signup">Start free</Button>
          <Button to="/contact?topic=demo" variant="ghost">Book a demo</Button>
        </div>
      </PageHero>

      <section className="container-x py-20 sm:py-24">
        <div className="grid gap-12 lg:grid-cols-[1fr_1.6fr] lg:gap-20">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <h2 className="text-[clamp(28px,3.6vw,42px)] font-bold leading-[1.08]">Four parts, designed to work as one</h2>
            <p className="mt-4 text-[17px] leading-relaxed text-mut">An agent you configure once can answer inbound calls in the morning and run a follow-up campaign in the afternoon. The data from both lands in the same place.</p>
          </div>
          <ol className="relative border-l border-line">
            {PILLARS.map((p, i) => (
              <li key={p.title} className="relative pb-12 pl-10 last:pb-0">
                <span className="absolute -left-[17px] top-0 grid size-8 place-items-center rounded-full bg-white ring-1 ring-line">
                  <p.icon className="size-4 text-ink" aria-hidden />
                </span>
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-[13px] text-mut">0{i + 1}</span>
                  <h3 className="text-2xl font-bold">{p.title}</h3>
                </div>
                <p className="mt-3 max-w-xl leading-relaxed text-mut">{p.body}</p>
                <Button to={p.to} variant="link" className="mt-3 text-[15px]">{p.link}</Button>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <CallSimulator />
      <div id="automations"><Automations /></div>
      <DashboardPreview />

      <section className="bg-ink text-white">
        <div className="container-x flex flex-col items-start justify-between gap-8 py-16 md:flex-row md:items-center">
          <div>
            <h2 className="text-[clamp(26px,3.4vw,38px)] font-bold text-white">Set up your first agent this afternoon</h2>
            <p className="mt-3 max-w-xl text-white/65">Start on the free trial, or talk to us about a guided rollout for your team.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button to="/signup" variant="gold">Start free</Button>
            <Button to="/contact?topic=sales" variant="light">Talk to sales</Button>
          </div>
        </div>
      </section>
    </>
  )
}
