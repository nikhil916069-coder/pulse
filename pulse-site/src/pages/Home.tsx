import { Link } from 'react-router-dom'
import {
  ArrowRight, BookOpenText, Check, Languages, PhoneIncoming, PhoneOutgoing,
  Plug, ScrollText, ShieldCheck, Users, Wand2,
} from 'lucide-react'
import { FAQ } from '../config/site'
import { SampleBreakdown, SamplePhone, SamplePlayerProvider } from '../components/sections/SampleCalls'
import { Accordion, Button, cx } from '../components/ui'
import { PricingTable } from '../components/sections/PricingTable'
import { useSeo } from '../hooks/useSeo'

/* ---------- shared heading ---------- */
function Head({ title, lead, center = true, light = false }: { title: string; lead?: string; center?: boolean; light?: boolean }) {
  return (
    <div className={cx('max-w-2xl', center && 'mx-auto text-center')}>
      <h2 className={cx('text-[clamp(28px,3.4vw,42px)] leading-[1.1]', light ? 'text-white' : 'text-ink')}>{title}</h2>
      {lead && <p className={cx('mt-4 text-[17px] leading-relaxed', light ? 'text-white/65' : 'text-mut')}>{lead}</p>}
    </div>
  )
}

/* ---------- hero ---------- */
function Hero() {
  return (
    <section className="relative overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#EEEEF5_1px,transparent_1px),linear-gradient(to_bottom,#EEEEF5_1px,transparent_1px)] bg-[size:56px_56px] [mask-image:radial-gradient(70%_60%_at_50%_0%,#000_40%,transparent_100%)]" />
      <div aria-hidden className="pointer-events-none absolute right-[-10%] top-[-20%] size-[720px] rounded-full bg-[radial-gradient(closest-side,#ECEBFF,transparent)]" />
      <div className="container-x relative grid items-center gap-14 py-16 lg:grid-cols-[1.05fr_0.95fr] lg:py-20">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1 text-[13px] font-medium text-ink/80 shadow-[0_1px_2px_rgb(14_16_48/0.06)]">
            <span className="size-1.5 rounded-full bg-gold" />Voice AI for business calls
          </span>
          <h1 className="mt-6 max-w-[14ch] text-[clamp(40px,5.4vw,66px)] leading-[1.03] tracking-[-0.045em] text-ink">
            AI phone agents that talk like your best people.
          </h1>
          <p className="mt-6 max-w-[34rem] text-[18px] leading-relaxed text-mut">
            Pulse calls your leads, answers your phone line and books appointments, with natural voices, your own knowledge and your rules. Live in minutes.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button to="/signup" variant="primary" size="lg">Start free</Button>
            <Button to="/contact?topic=demo" variant="ghost" size="lg">Book a demo</Button>
          </div>
          <dl className="mt-12 grid max-w-md grid-cols-3 divide-x divide-line rounded-2xl border border-line bg-white/80 backdrop-blur">
            {[['~1.3 s', 'reply time'], ['24/7', 'always on'], ['11', 'Indian languages']].map(([v, l]) => (
              <div key={l} className="px-4 py-4"><dd className="font-head text-[22px] font-semibold text-ink">{v}</dd><dt className="mt-0.5 text-[12.5px] text-mut">{l}</dt></div>
            ))}
          </dl>
        </div>
        <SamplePhone />
      </div>
    </section>
  )
}

/* ---------- how it works: a real sequence ---------- */
function Steps() {
  const steps = [
    ['Create your agent', 'Write its goal, add your prices and FAQs, pick a voice. Test it by talking to it in your browser.'],
    ['Connect your leads', 'Add leads by hand, import a CSV, or send new website enquiries straight in. Point your phone line at it for inbound calls.'],
    ['Watch the results', 'Every call is recorded, transcribed and summarised. Leads move through your pipeline on their own.'],
  ]
  return (
    <section className="border-t border-line py-24">
      <div className="container-x">
        <Head title="Live in three steps" lead="No developers, no scripts to code. Most teams make their first real call the same day." />
        <ol className="mt-14 grid gap-px overflow-hidden rounded-3xl border border-line bg-line md:grid-cols-3">
          {steps.map(([t, d], i) => (
            <li key={t} className="bg-white p-8">
              <span className="font-head text-[15px] font-semibold text-gold">{String(i + 1).padStart(2, '0')}</span>
              <h3 className="mt-4 text-[19px] text-ink">{t}</h3>
              <p className="mt-2 leading-relaxed text-mut">{d}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

/* ---------- built on ---------- */
function Built() {
  return (
    <section className="border-y border-line bg-paper">
      <div className="container-x flex flex-col items-center gap-4 py-8 sm:flex-row sm:justify-between">
        <p className="text-[14px] text-mut">Built on proven voice and AI infrastructure</p>
        <ul className="flex flex-wrap items-center justify-center gap-x-10 gap-y-3 text-[15px] font-semibold tracking-tight text-ink/50">
          <li>Sarvam AI</li><li>Google Gemini</li><li>Exotel</li><li>Twilio</li>
        </ul>
      </div>
    </section>
  )
}

/* ---------- channels ---------- */
function Channels() {
  const cards = [
    { icon: PhoneOutgoing, title: 'Instant calls', text: 'A new lead fills your form and the agent calls within a minute, qualifies them and books a slot.' },
    { icon: Users, title: 'Bulk campaigns', text: 'Upload a list and call thousands of contacts on a schedule, with retries and calling-hour rules.' },
    { icon: PhoneIncoming, title: 'Inbound line', text: 'Every call to your number is answered on the first ring, day or night, and handed to a person when needed.' },
  ]
  return (
    <section className="py-24">
      <div className="container-x">
        <Head title="One agent, three ways to reach people" />
        <div className="mt-14 grid gap-5 md:grid-cols-3">
          {cards.map(({ icon: I, title, text }) => (
            <div key={title} className="rounded-3xl border border-line bg-white p-8">
              <span className="grid size-11 place-items-center rounded-xl bg-gold-soft text-gold-2"><I className="size-5" /></span>
              <h3 className="mt-6 text-[19px] text-ink">{title}</h3>
              <p className="mt-2 leading-relaxed text-mut">{text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ---------- build your agent ---------- */
function Builder() {
  const parts = [
    { icon: ScrollText, title: 'Script and goal', text: 'Describe the goal in plain words. Add the questions to ask and how strict the agent should be.' },
    { icon: BookOpenText, title: 'Your knowledge', text: 'Upload prices, policies and FAQs. The agent answers only from them and never makes things up.' },
    { icon: Languages, title: 'Voice and language', text: 'Pick a voice and pace. The agent follows the caller when they switch language.' },
    { icon: Plug, title: 'Actions', text: 'Book slots, register interest, update your CRM, send WhatsApp messages or hand off to a person.' },
  ]
  return (
    <section className="bg-mist py-24">
      <div className="container-x grid items-center gap-14 lg:grid-cols-2">
        <div>
          <Head title="Build an agent that knows your business" lead="Everything that makes a great phone agent, set up from one screen." center={false} />
          <div className="mt-10 grid gap-x-8 gap-y-8 sm:grid-cols-2">
            {parts.map(({ icon: I, title, text }) => (
              <div key={title}>
                <I className="size-5 text-ink-2" />
                <h3 className="mt-3 text-[17px] text-ink">{title}</h3>
                <p className="mt-1.5 text-[15px] leading-relaxed text-mut">{text}</p>
              </div>
            ))}
          </div>
        </div>
        {/* agent settings preview */}
        <div className="rounded-3xl border border-line bg-white p-6 shadow-[0_30px_70px_-45px_rgb(14_16_48/0.4)]">
          <div className="flex items-center justify-between border-b border-hair pb-4">
            <div><p className="font-semibold text-ink">Sales assistant</p><p className="text-[13px] text-mut">Example agent</p></div>
            <span className="rounded-full bg-gold-soft px-2.5 py-1 text-[12px] font-semibold text-gold-2">Live</span>
          </div>
          <dl className="divide-y divide-hair text-[14px]">
            {[
              ['Goal', 'Call new enquiries within a minute, qualify them and book a meeting'],
              ['Knowledge', 'Price list, product brochure and FAQs'],
              ['Voice', 'Priya, English and Hindi'],
              ['Actions', 'Book meeting, update CRM, send WhatsApp'],
              ['Rules', 'Calls 10 am to 7 pm, hands angry callers to a person'],
            ].map(([k, v]) => (
              <div key={k} className="grid grid-cols-[96px_1fr] gap-4 py-3.5"><dt className="text-mut">{k}</dt><dd className="text-ink">{v}</dd></div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  )
}

/* ---------- results ---------- */
function Results() {
  return (
    <section className="py-24">
      <div className="container-x">
        <div className="grid overflow-hidden rounded-[32px] bg-ink lg:grid-cols-[1.1fr_0.9fr]">
          <div className="p-8 sm:p-14">
            <h2 className="text-[clamp(26px,3vw,36px)] leading-[1.15] text-white">More conversations, more sales, no extra hires</h2>
            <p className="mt-4 max-w-lg text-[16px] leading-relaxed text-white/65">
              Leads go cold in minutes. Pulse calls every one of them while they are still interested, follows up when they ask, and puts the hot ones straight into your CRM.
            </p>
            <ul className="mt-8 space-y-3 text-[15px] text-white/85">
              {['Every call recorded, transcribed and summarised', 'Each lead scored and moved through your pipeline', 'You decide what the agent says, and what it never says'].map((t) => (
                <li key={t} className="flex items-start gap-2.5"><Check className="mt-0.5 size-4 shrink-0 text-gold" />{t}</li>
              ))}
            </ul>
          </div>
          <div className="grid grid-cols-2 gap-px bg-white/10">
            {[['< 1 min', 'from form to first call'], ['~1.3 s', 'reply time on a call'], ['100%', 'of calls recorded'], ['24/7', 'inbound answering']].map(([v, l]) => (
              <div key={l} className="flex flex-col justify-end bg-ink p-6 sm:p-8"><p className="font-head text-[28px] font-semibold text-white sm:text-[36px]">{v}</p><p className="mt-1 text-[14px] text-white/60">{l}</p></div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

/* ---------- voices ---------- */
const VOICES = [
  ['Priya', 'Warm, clear'], ['Neha', 'Friendly, upbeat'], ['Kavya', 'Calm, gentle'], ['Shreya', 'Bright, quick'],
  ['Rahul', 'Confident, direct'], ['Rohan', 'Easy, relaxed'], ['Aditya', 'Deep, steady'],
] as const
function Voices() {
  return (
    <section className="border-y border-line bg-mist py-24">
      <div className="container-x">
        <Head title="Natural voices, or your own" lead="Choose from 37 Sarvam AI voices, set the speaking pace, or create a custom voice for your brand." />
        <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {VOICES.map(([name, tone]) => (
            <div key={name} className="flex items-center gap-4 rounded-2xl border border-line bg-white p-5">
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-mist font-head text-[16px] font-semibold text-ink">{name[0]}</span>
              <div><p className="font-semibold text-ink">{name}</p><p className="text-[13px] text-mut">{tone}</p></div>
            </div>
          ))}
          <div className="flex items-center gap-4 rounded-2xl border border-dashed border-ink/30 bg-white p-5">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-ink text-white"><Wand2 className="size-5" /></span>
            <div><p className="font-semibold text-ink">Custom voice</p><p className="text-[13px] text-mut">Your brand, your voice</p></div>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ---------- safety ---------- */
function Trust() {
  return (
    <section className="py-24">
      <div className="container-x grid gap-10 lg:grid-cols-3">
        {[
          { icon: ShieldCheck, title: 'Your rules, every call', text: 'Each agent follows its own rules: what it may say, what it must escalate, and what it never collects.' },
          { icon: BookOpenText, title: 'No made-up answers', text: 'Agents answer from the knowledge you give them. If it isn’t there, they offer a follow-up from your team.' },
          { icon: Users, title: 'Humans when it matters', text: 'Complaints, disputes and sensitive requests go to your team with a summary and a confirmed contact.' },
        ].map(({ icon: I, title, text }) => (
          <div key={title} className="border-t border-line pt-6">
            <I className="size-5 text-ink-2" />
            <h3 className="mt-4 text-[18px] text-ink">{title}</h3>
            <p className="mt-2 leading-relaxed text-mut">{text}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

function Faq() {
  return (
    <section className="border-t border-line py-24">
      <div className="container-x grid gap-12 lg:grid-cols-[0.8fr_1.2fr]">
        <Head title="Questions, answered" lead="Can’t find what you need? Talk to our team." center={false} />
        <Accordion items={FAQ.slice(0, 7)} />
      </div>
    </section>
  )
}

function FinalCta() {
  return (
    <section className="pb-24">
      <div className="container-x">
        <div className="flex flex-col items-start justify-between gap-8 rounded-[32px] bg-ink px-10 py-14 sm:flex-row sm:items-center sm:px-14">
          <div>
            <h2 className="text-[clamp(26px,3vw,36px)] text-white">Put your first AI agent on the phone today</h2>
            <p className="mt-3 text-[16px] text-white/65">Start free, or book a demo and we’ll set it up with you.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button to="/signup" size="lg" className="bg-white !text-ink hover:bg-white/90">Start free</Button>
            <Link to="/contact?topic=demo" className="inline-flex h-12 items-center gap-2 rounded-xl px-5 font-semibold text-white ring-1 ring-white/25 hover:bg-white/10">Book a demo <ArrowRight className="size-4" /></Link>
          </div>
        </div>
      </div>
    </section>
  )
}

export default function Home() {
  useSeo('', 'AI phone agents that call your leads, answer your line and book appointments, with natural voices and your own knowledge.')
  return (
    <SamplePlayerProvider>
      <Hero />
      <SampleBreakdown />
      <Built />
      <Channels />
      <Steps />
      <Builder />
      <Results />
      <Voices />
      <PricingTable />
      <Trust />
      <Faq />
      <FinalCta />
    </SamplePlayerProvider>
  )
}
