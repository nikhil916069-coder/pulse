import { useState } from 'react'
import { motion } from 'framer-motion'
import { Check, Minus } from 'lucide-react'
import { COMPARISON, PRICING } from '../../config/site'
import { Button, SectionHead, cx } from '../ui'

const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN')
const rate = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 })

export function PricingTable({ showComparison = false }: { showComparison?: boolean }) {
  const [mins, setMins] = useState(1500)
  const selfServe = PRICING.filter((p) => !p.from)

  return (
    <section id="pricing" className="py-24 sm:py-28">
      <div className="container-x">
        <SectionHead title="Pay only for the minutes you talk" lead="One flat rate per connected call minute. No monthly fee, no bundle to use up." />

        <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.5 }} className="mt-12 grid gap-4 md:grid-cols-3">
          {PRICING.map((p) => {
            const hi = p.highlighted
            const sales = Boolean(p.from)
            return (
              <div key={p.id} className={cx('flex flex-col rounded-3xl p-6', hi ? 'bg-ink text-white ring-1 ring-ink' : 'bg-white ring-1 ring-line')}>
                <div className="flex items-center justify-between">
                  <h3 className={cx('text-lg font-bold', hi && 'text-white')}>{p.name}</h3>
                  {hi && <span className="rounded-full bg-gold px-2.5 py-0.5 text-[12px] font-semibold text-ink">Most lifelike</span>}
                </div>
                <p className={cx('mt-1.5 text-[14px]', hi ? 'text-white/60' : 'text-mut')}>{p.blurb}</p>
                <div className="mt-6">
                  <p className={cx('text-[13.5px]', hi ? 'text-white/60' : 'text-mut', !sales && 'invisible')} aria-hidden={!sales}>as low as</p>
                  <p className="flex items-baseline gap-1.5">
                    <span className="font-head text-4xl font-bold">{rate(p.perMinute)}</span>
                    <span className={cx('text-[14px]', hi ? 'text-white/55' : 'text-mut')}>/ min</span>
                  </p>
                </div>
                <Button to={sales ? '/contact?topic=sales' : `/signup?plan=${p.id}`} variant={hi ? 'gold' : sales ? 'ghost' : 'primary'} className="mt-6 w-full">{p.cta}</Button>
                <ul className="mt-6 space-y-2.5 text-[14.5px]">
                  {p.features.map((f) => (
                    <li key={f} className="flex gap-2.5"><Check className={cx('mt-0.5 size-4 shrink-0', hi ? 'text-gold' : 'text-ok')} />{f}</li>
                  ))}
                </ul>
              </div>
            )
          })}
        </motion.div>

        <div className="mt-6 grid gap-6 rounded-3xl bg-mist p-6 ring-1 ring-line sm:p-8 lg:grid-cols-[1.3fr_1fr] lg:items-center">
          <div>
            <label htmlFor="mins" className="font-semibold">How many call minutes do you expect each month?</label>
            <div className="mt-4 flex items-center gap-4">
              <input id="mins" type="range" min={100} max={20000} step={100} value={mins} onChange={(e) => setMins(Number(e.target.value))} className="w-full accent-[#0E1030]" />
              <output htmlFor="mins" className="w-24 shrink-0 text-right font-mono text-[15px] font-semibold">{mins.toLocaleString('en-IN')}</output>
            </div>
          </div>
          <div aria-live="polite" className="space-y-2 rounded-2xl bg-white p-5 ring-1 ring-line">
            {selfServe.map((p) => (
              <p key={p.id} className="flex justify-between gap-4 text-[14.5px]"><span>{p.name}</span><span className="font-semibold">about {inr(mins * p.perMinute)} / month</span></p>
            ))}
            {mins >= 10000 && <p className="border-t border-hair pt-2 text-[14px] text-ink-2">At this volume Custom pricing will cost less. <a href="/contact?topic=sales" className="font-semibold underline underline-offset-4">Talk to sales</a></p>}
          </div>
        </div>
        <p className="mt-4 text-[13.5px] text-mut">Billed on connected talk time. Prices exclude GST.</p>

        {showComparison && (
          <div className="mt-20">
            <h3 className="text-2xl font-bold">Compare plans</h3>
            <div className="mt-6 overflow-x-auto rounded-2xl ring-1 ring-line">
              <table className="w-full min-w-[560px] border-collapse text-left text-[14.5px]">
                <thead>
                  <tr className="bg-mist">
                    <th scope="col" className="sticky left-0 z-10 bg-mist px-5 py-4 font-semibold">Feature</th>
                    {PRICING.map((p) => <th key={p.id} scope="col" className="px-5 py-4 font-semibold">{p.name}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {COMPARISON.map((r) => (
                    <tr key={r.feature} className="border-t border-line">
                      <th scope="row" className="sticky left-0 z-10 bg-white px-5 py-3.5 font-medium">{r.feature}</th>
                      {r.values.map((v, i) => (
                        <td key={i} className="px-5 py-3.5">
                          {v === true ? <Check className="size-4 text-ok" aria-label="Included" /> : v === false ? <Minus className="size-4 text-line" aria-label="Not included" /> : v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
