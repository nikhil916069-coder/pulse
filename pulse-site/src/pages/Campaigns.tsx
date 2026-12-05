import { useState } from 'react'
import { Check, FileSpreadsheet, ArrowRight } from 'lucide-react'
import { Button, PageHero, Pill, SimBadge, cx } from '../components/ui'
import { useSeo } from '../hooks/useSeo'
import { HowItWorks } from '../components/sections/HowItWorks'
import { DashboardPreview } from '../components/sections/DashboardPreview'

const STEPS = ['Upload contacts', 'Map columns', 'Schedule', 'Launch'] as const
const ROWS = [
  ['Rohit Sharma', '98xxxx2140', 'Whitefield', '2BHK'],
  ['Priya Nair', '97xxxx8812', 'Sarjapur', '3BHK'],
  ['Aman Gupta', '99xxxx0457', 'HSR Layout', '2BHK'],
]
const COLS = ['Name', 'Phone', 'Locality', 'Requirement']
const FIELDS = ['contact.name', 'contact.phone', 'custom.locality', 'custom.bhk', 'Skip column']

function Stepper() {
  const [step, setStep] = useState(0)
  const [launched, setLaunched] = useState(false)
  const [map, setMap] = useState(['contact.name', 'contact.phone', 'custom.locality', 'custom.bhk'])

  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
        <p className="text-[15px] font-semibold">New campaign: Whitefield enquiries</p>
        <SimBadge />
      </div>
      <ol className="grid grid-cols-4 border-b border-line">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button onClick={() => { setStep(i); setLaunched(false) }} aria-current={step === i ? 'step' : undefined} className={cx('flex w-full flex-col items-start gap-1.5 px-3 py-3 text-left sm:flex-row sm:items-center sm:px-5', step === i ? 'bg-mist' : 'hover:bg-mist/60')}>
              <span className={cx('grid size-6 shrink-0 place-items-center rounded-full text-[12px] font-bold', i < step ? 'bg-ok text-white' : i === step ? 'bg-ink text-white' : 'bg-hair text-mut')}>
                {i < step ? <Check className="size-3.5" aria-hidden /> : i + 1}
              </span>
              <span className={cx('text-[12.5px] font-semibold sm:text-[14px]', i === step ? 'text-ink' : 'text-mut')}>{s}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="min-h-[300px] p-5 sm:p-7">
        {step === 0 && (
          <div>
            <div className="grid place-items-center rounded-xl border-2 border-dashed border-line px-6 py-10 text-center">
              <FileSpreadsheet className="size-8 text-mut" aria-hidden />
              <p className="mt-3 font-semibold">whitefield-enquiries.csv</p>
              <p className="text-[13.5px] text-mut">1,248 rows detected, 4 columns, 12 duplicates removed</p>
            </div>
            <p className="mt-4 text-[13.5px] text-mut">You can also pull contacts from HubSpot, Zoho CRM or a Google Sheet.</p>
          </div>
        )}
        {step === 1 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-[14px]">
              <thead>
                <tr className="text-mut">
                  {COLS.map((c, i) => (
                    <th key={c} className="pb-3 pr-3 font-normal">
                      <span className="block text-[12.5px]">{c}</span>
                      <select aria-label={`Map column ${c}`} className="field mt-1 h-9 py-0 text-[13px]" value={map[i]} onChange={(e) => setMap(map.map((m, j) => (j === i ? e.target.value : m)))}>
                        {FIELDS.map((f) => <option key={f}>{f}</option>)}
                      </select>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROWS.map((r) => (
                  <tr key={r[0]} className="border-t border-line">
                    {r.map((v, i) => <td key={i} className={cx('py-2.5 pr-3', map[i] === 'Skip column' && 'text-mut line-through')}>{v}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {step === 2 && (
          <div className="grid gap-5 sm:grid-cols-2">
            <div><label className="label" htmlFor="c-agent">Agent</label><select id="c-agent" className="field"><option>Meera, sales assistant</option><option>Kabir, lead qualification</option></select></div>
            <div><label className="label" htmlFor="c-start">Start date</label><input id="c-start" type="date" className="field" defaultValue="2026-12-08" /></div>
            <div><label className="label" htmlFor="c-hours">Calling window</label><select id="c-hours" className="field"><option>10:00 to 19:00</option><option>11:00 to 18:00</option></select></div>
            <div><label className="label" htmlFor="c-retry">Retries for unanswered calls</label><select id="c-retry" className="field"><option>2 retries, 3 hours apart</option><option>1 retry next day</option><option>No retries</option></select></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="c-conc">Simultaneous calls</label><input id="c-conc" type="range" min={1} max={20} defaultValue={8} className="w-full accent-[#0E1030]" /></div>
          </div>
        )}
        {step === 3 && (
          <div>
            <dl className="grid gap-x-8 gap-y-3 text-[14.5px] sm:grid-cols-2">
              {[['Contacts', '1,236'], ['Agent', 'Meera'], ['Window', '10:00 to 19:00, Mon to Sat'], ['DND check', 'Enabled']].map(([k, v]) => (
                <div key={k} className="flex justify-between border-b border-line pb-2"><dt className="text-mut">{k}</dt><dd className="font-semibold">{v}</dd></div>
              ))}
            </dl>
            <div className="mt-6 flex flex-wrap items-center gap-4">
              {launched ? <Pill tone="ok">Running in preview</Pill> : <Button onClick={() => setLaunched(true)} variant="gold">Launch campaign</Button>}
              <p className="text-[13px] text-mut">This is a walkthrough. Nothing is dialled.</p>
            </div>
          </div>
        )}
      </div>
      <div className="flex justify-between border-t border-line px-5 py-3.5">
        <Button variant="ghost" size="sm" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</Button>
        {step < 3 && <Button size="sm" onClick={() => setStep(step + 1)}>Next <ArrowRight className="size-4" aria-hidden /></Button>}
      </div>
    </div>
  )
}

export default function Campaigns() {
  useSeo('Campaigns', 'Upload a list, choose an agent and calling hours, and let Pulse work through thousands of contacts.')
  return (
    <>
      <PageHero title="Call a thousand contacts before lunch" lead="Campaigns let an AI agent work through a list on your schedule, retry the numbers that did not pick up, and log every outcome back to your CRM.">
        <div className="flex flex-wrap gap-3"><Button to="/signup">Start free</Button><Button to="/contact?topic=demo" variant="ghost">Book a demo</Button></div>
      </PageHero>
      <HowItWorks />
      <section className="container-x py-20">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.4fr] lg:gap-14">
          <div>
            <h2 className="text-[clamp(28px,3.6vw,42px)] font-bold leading-[1.08]">From spreadsheet to live calls in four steps</h2>
            <p className="mt-4 text-[17px] leading-relaxed text-mut">Click through the setup. Map your columns once and Pulse remembers them for the next upload.</p>
          </div>
          <Stepper />
        </div>
      </section>
      <DashboardPreview />
    </>
  )
}
