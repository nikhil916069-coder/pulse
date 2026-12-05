import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Check, Minus } from 'lucide-react'
import { COMPARISON, PRICING, YEARLY_DISCOUNT } from '../../config/site'
import { Button, SectionHead, cx } from '../ui'

const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN')
const num = (s: string) => Number(s.replace(/[^\d]/g, '')) || 0

export function PricingTable({ showComparison = false }: { showComparison?: boolean }) {
  const [yearly, setYearly] = useState(false)
  const [mins, setMins] = useState(1500)
  const pct = Math.round(YEARLY_DISCOUNT * 100)
  const price = (m: number) => (yearly ? m * (1 - YEARLY_DISCOUNT) : m)

  const estimate = useMemo(() => {
    const opts = PRICING.filter((p) => p.monthly !== null).map((p) => {
      const inc = num(p.includedMinutes), rate = num(p.perMinute)
      return { plan: p, cost: price(p.monthly as number) + Math.max(0, mins - inc) * rate }
    })
    const best = opts.reduce((a, b) => (b.cost < a.cost ? b : a))
    return mins > 15000 ? null : best
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mins, yearly])

  return (
    <section id="pricing" className="py-24 sm:py-28">
      <div className="container-x">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <SectionHead title="Pay for the minutes you use" lead="Every plan includes a monthly bundle of call minutes. Go over and you pay a flat per-minute rate." />
          <div role="group" aria-label="Billing period" className="inline-flex self-start rounded-xl bg-mist p-1 ring-1 ring-line sm:self-auto">
            {[false, true].map((y) => (
              <button key={String(y)} aria-pressed={yearly === y} onClick={() => setYearly(y)}
                className={cx('rounded-lg px-4 py-2 text-[14px] font-semibold transition-colors', yearly === y ? 'bg-white text-ink shadow-sm' : 'text-mut hover:text-ink')}>
                {y ? <>Yearly <span className="ml-1 text-[12.5px] text-ok">save {pct}%</span></> : 'Monthly'}
              </button>
            ))}
          </div>
        </div>

        <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.5 }} className="mt-12 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {PRICING.map((p) => {
            const hi = p.highlighted
            const sales = p.monthly === null
            return (
              <div key={p.id} className={cx('flex flex-col rounded-3xl p-6', hi ? 'bg-ink text-white ring-1 ring-ink' : 'bg-white ring-1 ring-line')}>
                <div className="flex items-center justify-between">
                  <h3 className={cx('text-lg font-bold', hi && 'text-white')}>{p.name}</h3>
                  {hi && <span className="rounded-full bg-gold px-2.5 py-0.5 text-[12px] font-semibold text-ink">Most chosen</span>}
                </div>
                <p className={cx('mt-1.5 text-[14px]', hi ? 'text-white/60' : 'text-mut')}>{p.blurb}</p>
                <p className="mt-6 flex items-baseline gap-1.5">
                  <span className="font-head text-4xl font-bold">{sales ? 'Custom' : inr(price(p.monthly as number))}</span>
                  {!sales && <span className={cx('text-[14px]', hi ? 'text-white/55' : 'text-mut')}>/ month{yearly && ', billed yearly'}</span>}
                </p>
                <p className={cx('mt-2 text-[13.5px]', hi ? 'text-white/70' : 'text-ink-2')}>{p.includedMinutes} included · {p.perMinute}</p>
                <Button to={sales ? '/contact?topic=sales' : `/signup?plan=${p.id}`} variant={hi ? 'gold' : sales ? 'ghost' : 'primary'} className="mt-6 w-full">
                  {sales ? 'Talk to sales' : 'Start free'}
                </Button>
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
          <div aria-live="polite" className="rounded-2xl bg-white p-5 ring-1 ring-line">
            {estimate ? (
              <>
                <p className="text-[14px] text-mut">Best fit</p>
                <p className="mt-0.5 text-xl font-bold">{estimate.plan.name}</p>
                <p className="mt-2 text-[14.5px] text-ink-2">About <span className="font-semibold">{inr(estimate.cost)}</span> / month including extra minutes</p>
              </>
            ) : (
              <>
                <p className="text-xl font-bold">Enterprise</p>
                <p className="mt-2 text-[14.5px] text-ink-2">At this volume, volume pricing will cost less. <a href="/contact?topic=sales" className="font-semibold underline underline-offset-4">Talk to sales</a></p>
              </>
            )}
          </div>
        </div>
        <p className="mt-4 text-[13.5px] text-mut">Prices shown are placeholders for this preview.</p>

        {showComparison && (
          <div className="mt-20">
            <h3 className="text-2xl font-bold">Compare plans</h3>
            <div className="mt-6 overflow-x-auto rounded-2xl ring-1 ring-line">
              <table className="w-full min-w-[640px] border-collapse text-left text-[14.5px]">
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
