import { useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Building2, Stethoscope, GraduationCap, ShoppingBag, Landmark, Car, Briefcase, ConciergeBell, ArrowRight, type LucideIcon } from 'lucide-react'
import { INDUSTRIES } from '../../config/site'
import { SectionHead, cx } from '../ui'

const ICONS: Record<string, LucideIcon> = {
  'real-estate': Building2, healthcare: Stethoscope, education: GraduationCap, ecommerce: ShoppingBag,
  'financial-services': Landmark, automotive: Car, recruitment: Briefcase, hospitality: ConciergeBell,
}

/** Line-art tile: the industry icon sitting on a simple drawn horizon with call arcs. */
function Art({ slug, large = false }: { slug: string; large?: boolean }) {
  const Icon = ICONS[slug] ?? Building2
  return (
    <div className={cx('relative grid place-items-center overflow-hidden rounded-2xl bg-mist ring-1 ring-line', large ? 'h-52' : 'size-12')}>
      {large && (
        <svg viewBox="0 0 320 200" className="absolute inset-0 size-full" fill="none" aria-hidden>
          <path d="M0 150 H320" stroke="#E3E6EE" />
          <path d="M20 150 V120 H60 V150 M240 150 V100 H290 V150" stroke="#D5DAE6" />
          {[38, 58, 78].map((r) => <path key={r} d={`M${160 - r} 100 A${r} ${r} 0 0 1 ${160 + r} 100`} stroke={r === 38 ? '#4B44D6' : '#D5DAE6'} strokeDasharray={r === 78 ? '3 6' : undefined} />)}
        </svg>
      )}
      <span className={cx('relative grid place-items-center rounded-xl bg-white ring-1 ring-line', large ? 'size-16' : 'size-full ring-0 bg-transparent')}>
        <Icon className={cx(large ? 'size-8' : 'size-5', 'text-ink-2')} strokeWidth={1.6} />
      </span>
    </div>
  )
}

export function IndustriesGrid({ limit }: { limit?: number }) {
  const list = limit ? INDUSTRIES.slice(0, limit) : INDUSTRIES
  const [sel, setSel] = useState(0)
  const cur = list[sel] ?? list[0]
  return (
    <section id="industries" className="py-24 sm:py-28">
      <div className="container-x">
        <SectionHead title="Built around how your industry sells" lead="Each agent ships with a workflow shaped for the calls your team makes every day." />
        <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.5 }} className="mt-12 grid gap-6 lg:grid-cols-[1fr_1.4fr]">
          <div role="tablist" aria-label="Industries" className="grid grid-cols-2 gap-2 self-start sm:grid-cols-2">
            {list.map((ind, i) => (
              <button key={ind.slug} role="tab" aria-selected={i === sel} aria-controls="ind-panel" onClick={() => setSel(i)}
                className={cx('flex items-center gap-3 rounded-2xl p-3 text-left transition-colors', i === sel ? 'bg-ink text-white' : 'bg-white ring-1 ring-line hover:bg-mist')}>
                <span className={cx('grid size-10 shrink-0 place-items-center rounded-xl', i === sel ? 'bg-white/10' : 'bg-mist')}>
                  {(() => { const I = ICONS[ind.slug] ?? Building2; return <I className={cx('size-5', i === sel ? 'text-gold' : 'text-ink-2')} strokeWidth={1.7} /> })()}
                </span>
                <span className="text-[14.5px] font-semibold">{ind.name}</span>
              </button>
            ))}
          </div>

          <article id="ind-panel" role="tabpanel" className="rounded-3xl bg-white p-6 ring-1 ring-line sm:p-8">
            <Art slug={cur.slug} large />
            <h3 className="mt-6 text-2xl font-bold">{cur.tagline}</h3>
            <p className="mt-3 text-mut leading-relaxed">{cur.useCase}</p>
            <ol className="mt-6 flex flex-wrap items-center gap-y-2 text-[13.5px]" aria-label="Workflow">
              {cur.workflow.map((s, i) => (
                <li key={s} className="flex items-center">
                  <span className={cx('rounded-full px-3 py-1.5 font-medium', i === cur.workflow.length - 1 ? 'bg-gold-soft text-[#3A33B8]' : 'bg-mist text-ink-2')}>{s}</span>
                  {i < cur.workflow.length - 1 && <span className="mx-1.5 h-px w-4 bg-line" aria-hidden />}
                </li>
              ))}
            </ol>
            <Link to={`/industries/${cur.slug}`} className="mt-7 inline-flex items-center gap-1.5 font-semibold text-ink underline-offset-4 hover:underline">
              Learn more about {cur.name.toLowerCase()} <ArrowRight className="size-4" />
            </Link>
          </article>
        </motion.div>
      </div>
    </section>
  )
}
