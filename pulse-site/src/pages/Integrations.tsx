import { useState } from 'react'
import { PageHero, cx } from '../components/ui'
import { useSeo } from '../hooks/useSeo'
import { INTEGRATIONS } from '../config/site'
import { IntegrationsMap } from '../components/sections/IntegrationsMap'
import { DeveloperApi } from '../components/sections/DeveloperApi'

export default function Integrations() {
  useSeo('Integrations', 'Connect Pulse to your CRM, calendar, WhatsApp and spreadsheets, or build on the API.')
  const kinds = ['All', ...Array.from(new Set(INTEGRATIONS.map((i) => i.kind)))]
  const [kind, setKind] = useState('All')
  const list = kind === 'All' ? INTEGRATIONS : INTEGRATIONS.filter((i) => i.kind === kind)
  return (
    <>
      <PageHero title="Works with the tools you already use" lead="Calls create contacts, book slots, send follow-ups and update deal stages, without anyone copying notes by hand." />
      <IntegrationsMap />
      <section className="container-x py-20">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <h2 className="text-[clamp(26px,3.4vw,38px)] font-bold">All integrations</h2>
          <div role="group" aria-label="Filter by category" className="flex flex-wrap gap-2">
            {kinds.map((k) => (
              <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)} className={cx('rounded-full px-3.5 py-1.5 text-[14px] font-semibold ring-1 ring-inset', kind === k ? 'bg-ink text-white ring-ink' : 'bg-white text-ink ring-line hover:bg-mist')}>{k}</button>
            ))}
          </div>
        </div>
        <ul className="mt-8 divide-y divide-line border-y border-line">
          {list.map((i) => (
            <li key={i.name} className="grid gap-1 py-5 sm:grid-cols-[220px_140px_1fr] sm:items-center sm:gap-6">
              <span className="font-head text-lg font-bold">{i.name}</span>
              <span className="text-[13.5px] text-mut">{i.kind}</span>
              <span className="text-[15px] text-mut">{i.desc}</span>
            </li>
          ))}
        </ul>
      </section>
      <DeveloperApi />
    </>
  )
}
