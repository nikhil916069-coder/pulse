import { motion } from 'framer-motion'
import { Lock, UserCog, Trash2, Clock, PhoneForwarded } from 'lucide-react'
import { SectionHead } from '../ui'

/** Add verified customer stories here. Leave empty until each quote is approved by the customer. */
export const TESTIMONIALS: { quote: string; name: string; role: string; company: string }[] = []

const FACTS = [
  { icon: Lock, t: 'Encrypted end to end', d: 'Call audio, transcripts and contact data are encrypted in transit and at rest.' },
  { icon: UserCog, t: 'Role-based access', d: 'Decide who can see recordings, edit agents or export contacts.' },
  { icon: Trash2, t: 'Recordings that expire', d: 'Set recordings to delete automatically after the period you choose.' },
  { icon: Clock, t: 'Respectful calling hours', d: 'Agents only dial inside the hours you allow and skip numbers marked do-not-disturb.' },
  { icon: PhoneForwarded, t: 'A person is always reachable', d: 'Callers can ask for a human, and the agent hands over with context.' },
]

export function Proof() {
  return (
    <section id="proof" className="py-24 sm:py-28">
      <div className="container-x">
        {TESTIMONIALS.length > 0 ? (
          <>
            <SectionHead title="From teams using Pulse" />
            <div className="mt-12 grid gap-6 md:grid-cols-2">
              {TESTIMONIALS.map((t, i) => (
                <figure key={i} className={i === 0 ? 'rounded-3xl bg-ink p-8 text-white md:row-span-2' : 'rounded-3xl bg-mist p-8 ring-1 ring-line'}>
                  <blockquote className="text-lg leading-relaxed">“{t.quote}”</blockquote>
                  <figcaption className="mt-6 text-[14.5px]"><span className="font-semibold">{t.name}</span><span className="opacity-60">, {t.role}, {t.company}</span></figcaption>
                </figure>
              ))}
            </div>
          </>
        ) : (
          <div className="grid gap-12 lg:grid-cols-[1fr_1.3fr] lg:gap-16">
            <div>
              <SectionHead title="Trust is built into the product" lead="Before you hand your customers to an AI, you should know how it treats them and their data." />
              <div className="mt-10 rounded-2xl border border-dashed border-line p-6 text-[14.5px] text-mut">
                Customer stories will appear here once they are verified with the businesses involved.
              </div>
            </div>
            <motion.ul initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.5 }} className="divide-y divide-line border-y border-line">
              {FACTS.map((f) => (
                <li key={f.t} className="flex gap-5 py-6">
                  <f.icon className="mt-0.5 size-5 shrink-0 text-ink-2" strokeWidth={1.8} />
                  <div><p className="font-semibold">{f.t}</p><p className="mt-1 text-mut">{f.d}</p></div>
                </li>
              ))}
            </motion.ul>
          </div>
        )}
      </div>
    </section>
  )
}
