import { Accordion, Button, PageHero } from '../components/ui'
import { useSeo } from '../hooks/useSeo'
import { PricingTable } from '../components/sections/PricingTable'

const BILLING = [
  { q: 'Is there a free trial?', a: 'Yes. Every self-serve plan starts with a trial so you can build an agent and place test calls before paying.' },
  { q: 'What counts as a minute?', a: 'Connected talk time, rounded up to the next full minute per call. Unanswered dials and busy signals are not charged.' },
  { q: 'Is there a monthly fee?', a: 'No. You pay only for connected call minutes at your plan’s rate: ₹6 on Standard, ₹7.8 on Premium.' },
  { q: 'Can I change plans later?', a: 'Yes. The new per-minute rate applies to calls from the day you switch.' },
  { q: 'Do prices include GST?', a: 'Listed prices exclude GST, which is added at checkout. Invoices are GST-compliant.' },
  { q: 'When does the Custom rate apply?', a: 'For high call volumes. Rates start at ₹4 a minute and our team helps you set up. Talk to sales for a quote.' },
]

export default function Pricing() {
  useSeo('Pricing', 'Pay per call minute: ₹6 Standard, ₹7.8 Premium, from ₹4 for high volumes.')
  return (
    <>
      <PageHero title="Pricing that grows with your call volume" lead="One flat rate per connected call minute. Start free, and pay only for the minutes your agents talk." />
      <PricingTable showComparison />
      <section className="container-x grid gap-12 py-20 lg:grid-cols-[1fr_2fr]">
        <div>
          <h2 className="text-[clamp(26px,3.2vw,36px)] font-bold">Billing questions</h2>
          <p className="mt-3 text-mut">Anything else, write to us and a person will reply.</p>
        </div>
        <Accordion items={BILLING} />
      </section>
      <section className="container-x pb-20">
        <div className="flex flex-col items-start justify-between gap-6 rounded-3xl bg-ink p-8 text-white sm:p-12 md:flex-row md:items-center">
          <div>
            <h2 className="text-[clamp(24px,3vw,34px)] font-bold text-white">Need higher volume or custom compliance?</h2>
            <p className="mt-2 max-w-xl text-white/65">We will put together a plan with dedicated numbers, SSO and volume pricing.</p>
          </div>
          <Button to="/contact?topic=sales" variant="gold">Contact sales</Button>
        </div>
      </section>
    </>
  )
}
