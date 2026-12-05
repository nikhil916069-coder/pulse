import { Link, useParams } from 'react-router-dom'
import { Button, SimBadge, cx } from '../components/ui'
import { useSeo } from '../hooks/useSeo'
import { INDUSTRIES } from '../config/site'

export default function IndustryDetail() {
  const { slug } = useParams()
  const ind = INDUSTRIES.find((i) => i.slug === slug)
  useSeo(ind ? `${ind.name} AI voice agents` : 'Industry not found', ind?.useCase)

  if (!ind) {
    return (
      <section className="container-x py-28 text-center">
        <h1 className="text-4xl font-extrabold">We could not find that industry</h1>
        <p className="mx-auto mt-4 max-w-md text-mut">The page may have moved. Browse all industries to find a close match.</p>
        <Button to="/industries" className="mt-8">See all industries</Button>
      </section>
    )
  }
  const others = INDUSTRIES.filter((i) => i.slug !== ind.slug)

  return (
    <>
      <section className="border-b border-line bg-mist">
        <div className="container-x py-16 sm:py-20">
          <Link to="/industries" className="text-[14px] font-semibold text-mut hover:text-ink">All industries</Link>
          <h1 className="mt-4 max-w-3xl text-[clamp(36px,5.2vw,60px)] font-extrabold leading-[1.02]">{ind.tagline}</h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-mut"><span className="font-semibold text-ink">{ind.name}.</span> {ind.useCase}</p>
          <div className="mt-8 flex flex-wrap gap-3"><Button to="/signup">Start free</Button><Button to="/contact?topic=demo" variant="ghost">Book a demo</Button></div>
        </div>
      </section>

      <section className="container-x grid gap-14 py-20 lg:grid-cols-2 lg:gap-20">
        <div>
          <h2 className="text-[clamp(26px,3.2vw,36px)] font-bold">How the workflow runs</h2>
          <ol className="mt-8">
            {ind.workflow.map((w, i) => (
              <li key={w} className="relative flex gap-5 pb-8 last:pb-0">
                {i < ind.workflow.length - 1 && <span className="absolute left-[15px] top-8 h-[calc(100%-32px)] w-px bg-line" aria-hidden />}
                <span className={cx('grid size-8 shrink-0 place-items-center rounded-full font-mono text-[13px] font-bold', i === 0 ? 'bg-gold text-white' : 'bg-ink text-white')}>{i + 1}</span>
                <p className="pt-1 text-[16.5px] font-medium">{w}</p>
              </li>
            ))}
          </ol>
          <h2 className="mt-16 text-[clamp(22px,2.6vw,28px)] font-bold">What teams aim for</h2>
          <ul className="mt-5 space-y-3">
            {ind.outcomes.map((o) => (
              <li key={o} className="flex items-start gap-3 text-[16px]"><span className="mt-2 size-2 shrink-0 rounded-full bg-gold" aria-hidden />{o}</li>
            ))}
          </ul>
        </div>

        <div className="lg:pt-2">
          <div className="rounded-2xl bg-ink p-5 sm:p-7">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-white">Sample call</p>
              <SimBadge light />
            </div>
            <div className="mt-6 space-y-4">
              {ind.sampleScript.map((l, i) => (
                <div key={i} className={cx('flex flex-col', l.who === 'agent' ? 'items-start' : 'items-end')}>
                  <span className="mb-1 text-[12px] text-white/50">{l.who === 'agent' ? 'AI agent' : 'Caller'}</span>
                  <p className={cx('max-w-[85%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed', l.who === 'agent' ? 'rounded-tl-sm bg-white/10 text-white' : 'rounded-tr-sm bg-gold text-white')}>{l.text}</p>
                </div>
              ))}
            </div>
            <p className="mt-6 text-[12.5px] text-white/45">An illustrative script, not a recording of a real customer.</p>
          </div>
        </div>
      </section>

      <section className="border-t border-line bg-mist">
        <div className="container-x py-14">
          <h2 className="text-xl font-bold">Other industries</h2>
          <ul className="mt-5 flex flex-wrap gap-2">
            {others.map((o) => (
              <li key={o.slug}><Link to={`/industries/${o.slug}`} className="inline-block rounded-full bg-white px-4 py-2 text-[14.5px] font-semibold ring-1 ring-line hover:ring-ink">{o.name}</Link></li>
            ))}
          </ul>
        </div>
      </section>
    </>
  )
}
