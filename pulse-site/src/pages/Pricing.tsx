import { Accordion, Button, PageHero } from '../components/ui'
import { useSeo } from '../hooks/useSeo'
import { PricingTable } from '../components/sections/PricingTable'

const BILLING = [
  { q: 'Is there a free trial?', a: 'Yes. Every self-serve plan starts with a trial so you can build an agent and place test calls before paying.' },
  { q: 'What counts as a minute?', a: 'Connected talk time, rounded up to the next full minute per call. Unanswered dials and busy signals are not charged.' },
  { q: 'What happens if I use more than my included minutes?', a: 'Calls keep running and extra minutes are billed at your plan’s per-minute rate on the next invoice. You can set a monthly spending cap.' },
  { q: 'Can I change plans later?', a: 'Upgrade at any time and the difference is prorated. Downgrades take effect at the start of the next billing cycle.' },
  { q: 'Do prices include GST?', a: 'Listed prices exclude GST, which is added at checkout. Invoices are GST-compliant.' },
  { q: 'How does yearly billing work?', a: 'Pay for twelve months upfront at a discounted rate. Included minutes still reset each month.' },
]

export default function Pricing() {
  useSeo('Pricing', 'Simple plans with included call minutes. Start free and scale as your call volume grows.')
  return (
    <>
      <PageHero title="Pricing that grows with your call volume" lead="Every plan includes a monthly bundle of minutes. Start free, and only pay for extra minutes when you use them." />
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
