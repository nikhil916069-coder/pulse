import { useState } from 'react'
import { motion } from 'framer-motion'
import { Calendar, Sheet, MessageCircle, Users, Cloud, Contact, Webhook, Code2, type LucideIcon } from 'lucide-react'
import { INTEGRATIONS } from '../../config/site'
import { Button, SectionHead, cx } from '../ui'

const ICONS: Record<string, LucideIcon> = {
  'Google Calendar': Calendar, 'Google Sheets': Sheet, WhatsApp: MessageCircle, HubSpot: Users,
  Salesforce: Cloud, 'Zoho CRM': Contact, Webhooks: Webhook, 'REST API': Code2,
}

const W = 800, H = 480, CX = W / 2, CY = H / 2, RX = 310, RY = 180
const nodes = INTEGRATIONS.map((it, i) => {
  const a = (i / INTEGRATIONS.length) * Math.PI * 2 - Math.PI / 2
  return { ...it, x: CX + Math.cos(a) * RX, y: CY + Math.sin(a) * RY }
})

export function IntegrationsMap() {
  const [active, setActive] = useState<number | null>(null)
  const cur = active === null ? null : nodes[active]
  return (
    <section id="integrations" className="py-24 sm:py-28">
      <div className="container-x">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <SectionHead title="Plugs into the tools you already run" lead="Calendars, CRMs, sheets and messaging. Anything else connects through webhooks or the API." />
          <Button to="/integrations" variant="ghost">See all integrations</Button>
        </div>

        <motion.div initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }} transition={{ duration: 0.6 }} className="relative mt-14 hidden md:block">
          <div className="relative mx-auto aspect-[800/480] max-w-4xl">
            <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full" aria-hidden>
              <style>{`@keyframes pulse-flow{to{stroke-dashoffset:-24}}`}</style>
              {nodes.map((n, i) => (
                <line key={n.name} x1={CX} y1={CY} x2={n.x} y2={n.y}
                  stroke={active === i ? '#4B44D6' : '#C9CFDD'} strokeWidth={active === i ? 2 : 1.25}
                  strokeDasharray="4 8" style={{ animation: 'pulse-flow 1.6s linear infinite', transition: 'stroke .2s' }} />
              ))}
            </svg>
            <div className="absolute grid size-28 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-gold text-center shadow-[0_0_0_10px_rgb(75_68_214/.12)]" style={{ left: '50%', top: '50%' }}>
              {cur ? (
                <span className="px-3 text-[12px] font-semibold leading-tight text-ink">{cur.kind}</span>
              ) : (
                <span className="font-head text-lg font-extrabold text-ink">Pulse</span>
              )}
            </div>
            {nodes.map((n, i) => {
              const Icon = ICONS[n.name] ?? Code2
              return (
                <button key={n.name}
                  onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(i)} onBlur={() => setActive(null)}
                  onClick={() => setActive(i)}
                  aria-describedby="int-desc"
                  className={cx('absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-xl bg-white px-3.5 py-2.5 text-[14px] font-semibold ring-1 transition-shadow focus-visible:outline-none',
                    active === i ? 'ring-gold shadow-lg' : 'ring-line shadow-sm')}
                  style={{ left: `${(n.x / W) * 100}%`, top: `${(n.y / H) * 100}%` }}
                >
                  <Icon className="size-4 text-ink-2" />{n.name}
                </button>
              )
            })}
          </div>
          <p id="int-desc" aria-live="polite" className="mx-auto mt-6 h-6 max-w-xl text-center text-mut">
            {cur ? <><span className="font-semibold text-ink">{cur.name}.</span> {cur.desc}</> : 'Hover or focus an integration to see what it does.'}
          </p>
        </motion.div>

        <ul className="mt-10 divide-y divide-line border-y border-line md:hidden">
          {INTEGRATIONS.map((n) => {
            const Icon = ICONS[n.name] ?? Code2
            return (
              <li key={n.name} className="flex gap-4 py-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-mist"><Icon className="size-5 text-ink-2" /></span>
                <div><p className="font-semibold">{n.name} <span className="ml-1 text-[13px] font-normal text-mut">{n.kind}</span></p><p className="text-[14.5px] text-mut">{n.desc}</p></div>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
