import { useState } from 'react'
import { Button, PageHero, Pill, Waveform, SimBadge, cx } from '../components/ui'
import { useSeo } from '../hooks/useSeo'
import { LANGUAGES } from '../config/site'
import { VoiceLibrary } from '../components/sections/VoiceLibrary'
import { FaqSection } from '../components/sections/FaqSection'

const TABS = ['Instructions', 'Guardrails', 'Transfer rules', 'Calling hours'] as const
type Tab = (typeof TABS)[number]

function Toggle({ label, defaultOn = false }: { label: string; defaultOn?: boolean }) {
  const [on, setOn] = useState(defaultOn)
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-3">
      <span className="text-[15px]">{label}</span>
      <button type="button" role="switch" aria-checked={on} onClick={() => setOn(!on)} className={cx('relative h-6 w-11 shrink-0 rounded-full transition-colors', on ? 'bg-ink' : 'bg-line')}>
        <span className={cx('absolute top-0.5 size-5 rounded-full bg-white shadow transition-all', on ? 'left-[22px]' : 'left-0.5')} />
        <span className="sr-only">{label}</span>
      </button>
    </label>
  )
}

function SettingsPanel() {
  const [tab, setTab] = useState<Tab>('Instructions')
  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-line shadow-[0_30px_60px_-30px_rgba(22,33,62,.25)]">
      <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-3">
          <span className="grid size-8 place-items-center rounded-full bg-ink-2 text-sm font-bold text-white">M</span>
          <div>
            <p className="text-[15px] font-semibold">Meera, sales assistant</p>
            <p className="text-[12.5px] text-mut">Hinglish, warm and upbeat</p>
          </div>
        </div>
        <SimBadge />
      </div>
      <div role="tablist" aria-label="Agent settings" className="flex gap-1 overflow-x-auto border-b border-line px-3">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx('whitespace-nowrap border-b-2 px-3 py-3 text-[14px] font-semibold', tab === t ? 'border-gold text-ink' : 'border-transparent text-mut hover:text-ink')}>{t}</button>
        ))}
      </div>
      <div role="tabpanel" className="p-5 sm:p-6">
        {tab === 'Instructions' && (
          <div>
            <label className="label" htmlFor="va-brief">Agent brief</label>
            <textarea id="va-brief" className="field min-h-40 font-mono text-[13px] leading-relaxed" defaultValue={`You are Meera, calling on behalf of Sunrise Homes.\nGoal: confirm interest in the enquiry and book a site visit.\nAsk budget, preferred locality and move-in timeline.\nKeep answers under two sentences. Switch to Hindi if the caller does.`} />
            <p className="mt-2 text-[13px] text-mut">Plain language works best. The agent reads this before every call.</p>
          </div>
        )}
        {tab === 'Guardrails' && (
          <div className="divide-y divide-line">
            <Toggle label="Never quote prices outside the approved list" defaultOn />
            <Toggle label="Say it is an AI assistant when asked" defaultOn />
            <Toggle label="End the call politely if the person asks not to be called" defaultOn />
            <Toggle label="Avoid discussing competitors" />
          </div>
        )}
        {tab === 'Transfer rules' && (
          <ul className="space-y-3">
            {[['Caller asks for a person', 'Sales desk'], ['Budget above ₹1 crore', 'Senior advisor'], ['Complaint or refund', 'Support team']].map(([when, to]) => (
              <li key={when} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-mist px-4 py-3 text-[14.5px]">
                <span>When <strong className="font-semibold">{when.toLowerCase()}</strong></span>
                <Pill tone="info">Transfer to {to}</Pill>
              </li>
            ))}
          </ul>
        )}
        {tab === 'Calling hours' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="label" htmlFor="va-from">Start</label><input id="va-from" type="time" className="field" defaultValue="10:00" /></div>
            <div><label className="label" htmlFor="va-to">End</label><input id="va-to" type="time" className="field" defaultValue="19:00" /></div>
            <div className="sm:col-span-2 flex flex-wrap gap-2">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => (
                <span key={d} className={cx('rounded-lg px-3 py-1.5 text-[13.5px] font-semibold', i < 6 ? 'bg-ink text-white' : 'bg-hair text-mut')}>{d}</span>
              ))}
            </div>
            <p className="sm:col-span-2 text-[13px] text-mut">Outbound calls respect the contact's local time and your DND list.</p>
          </div>
        )}
      </div>
    </div>
  )
}

export default function VoiceAgents() {
  useSeo('AI voice agents', 'Natural voices in eight Indian languages, with instructions, guardrails and transfer rules you control.')
  return (
    <>
      <PageHero title="Voices that sound like your best team member" lead="Choose a voice, set the language and tone, and write what the agent should do in plain words. Agents switch language mid-call when the caller does.">
        <div className="flex flex-wrap items-center gap-6">
          <Waveform bars={36} />
          <div className="flex flex-wrap gap-2">
            {LANGUAGES.map((l) => <span key={l} className="rounded-full bg-white px-3 py-1 text-[13.5px] ring-1 ring-line">{l}</span>)}
          </div>
        </div>
      </PageHero>
      <VoiceLibrary />
      <section className="bg-mist">
        <div className="container-x grid items-center gap-12 py-20 lg:grid-cols-[1fr_1.25fr] lg:gap-16">
          <div>
            <h2 className="text-[clamp(28px,3.6vw,42px)] font-bold leading-[1.08]">You decide how the agent behaves</h2>
            <p className="mt-4 text-[17px] leading-relaxed text-mut">Instructions shape the conversation. Guardrails set the limits. Transfer rules decide when a person takes over, and calling hours keep outreach respectful.</p>
            <ul className="mt-6 space-y-2 text-[15.5px]">
              <li>Changes apply to the next call, no redeploy needed</li>
              <li>Every edit is versioned so you can roll back</li>
              <li>Test any change with a call to your own phone first</li>
            </ul>
            <Button to="/signup" className="mt-8">Build an agent</Button>
          </div>
          <SettingsPanel />
        </div>
      </section>
      <FaqSection />
    </>
  )
}
