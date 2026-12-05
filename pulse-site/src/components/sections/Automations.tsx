import { useState, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import {
  PhoneOutgoing, CalendarCheck, Database, MessageCircle, RotateCw, FileText, Filter,
  Braces, Workflow, PhoneForwarded, BookOpen, Check, type LucideIcon,
} from 'lucide-react'
import { SectionHead, Pill, cx } from '../ui'

type Item = { id: string; label: string; icon: LucideIcon; desc: string; view: () => ReactNode }

const Row = ({ k, v }: { k: string; v: ReactNode }) => (
  <div className="flex items-center justify-between gap-4 border-b border-hair py-2.5 text-[14px] last:border-0">
    <span className="text-mut">{k}</span><span className="font-semibold text-ink">{v}</span>
  </div>
)
const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <div className={cx('rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgb(14_16_48/.06),0_12px_32px_-12px_rgb(14_16_48/.18)] ring-1 ring-line', className)}>{children}</div>
)

const ITEMS: Item[] = [
  {
    id: 'follow-up', label: 'Automated lead follow-up', icon: PhoneOutgoing,
    desc: 'A new form fill triggers a call while the lead still remembers why they enquired.',
    view: () => (
      <Card className="w-full max-w-sm">
        {[['Form submitted', '10:42:05', 'mute'], ['Call placed', '10:42:31', 'info'], ['Connected', '10:42:38', 'ok']].map(([a, t, tone], i) => (
          <div key={a} className="flex items-center gap-3 py-2">
            <span className={cx('grid size-7 place-items-center rounded-full text-[12px] font-bold', i === 2 ? 'bg-ok-soft text-ok' : 'bg-hair text-ink-2')}>{i + 1}</span>
            <span className="flex-1 text-[14px] font-medium">{a}</span>
            <span className={cx('font-mono text-[12.5px]', tone === 'ok' ? 'text-ok' : 'text-mut')}>{t}</span>
          </div>
        ))}
        <p className="mt-3 rounded-lg bg-mist px-3 py-2 text-[13px] text-mut">26 seconds from enquiry to ring</p>
      </Card>
    ),
  },
  {
    id: 'booking', label: 'AI appointment booking', icon: CalendarCheck,
    desc: 'The agent reads your live calendar and confirms a slot before the call ends.',
    view: () => (
      <Card className="w-full max-w-sm">
        <p className="text-[13px] text-mut">Thursday, 12 Dec</p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {['10:00', '11:30', '13:00', '15:30', '16:30', '18:00'].map((t, i) => (
            <span key={t} className={cx('rounded-lg py-2 text-center text-[13.5px] font-semibold', i === 4 ? 'bg-ink text-white' : i % 3 === 1 ? 'bg-hair text-mut line-through' : 'ring-1 ring-line')}>{t}</span>
          ))}
        </div>
        <div className="mt-4 flex items-center gap-2 text-[13.5px] font-semibold text-ok"><Check className="size-4" />Booked with Dr. Rao, 16:30</div>
      </Card>
    ),
  },
  {
    id: 'crm', label: 'CRM updates', icon: Database,
    desc: 'Outcome, notes and next step are written to the contact record without anyone typing.',
    view: () => (
      <Card className="w-full max-w-sm">
        <p className="font-semibold">Rohit Sharma</p>
        <Row k="Stage" v={<span><span className="text-mut line-through">New</span> <span className="ml-1">Site visit</span></span>} />
        <Row k="Budget" v="₹80–90 lakh" />
        <Row k="Last activity" v="AI call, 3m 12s" />
        <Row k="Owner" v="Priya (sales)" />
      </Card>
    ),
  },
  {
    id: 'whatsapp', label: 'WhatsApp notifications', icon: MessageCircle,
    desc: 'Brochures, confirmations and reminders go out on WhatsApp right after the call.',
    view: () => (
      <div className="w-full max-w-sm space-y-2.5 rounded-2xl bg-[#ECE7DF] p-4">
        <div className="ml-auto max-w-[85%] rounded-xl rounded-tr-sm bg-[#DCF5D0] px-3.5 py-2.5 text-[14px] text-ink shadow-sm">
          Hi Rohit, your site visit at Palm Grove is confirmed for Sat, 11:00. Brochure attached.
          <span className="mt-1 block text-right text-[11px] text-mut">11:04</span>
        </div>
        <div className="ml-auto flex max-w-[85%] items-center gap-2 rounded-xl bg-white px-3.5 py-2.5 text-[13.5px] shadow-sm">
          <FileText className="size-4 text-ink-2" />PalmGrove-2BHK.pdf
        </div>
        <div className="max-w-[60%] rounded-xl rounded-tl-sm bg-white px-3.5 py-2.5 text-[14px] shadow-sm">Thanks, see you then</div>
      </div>
    ),
  },
  {
    id: 'retries', label: 'Automated retries', icon: RotateCw,
    desc: 'Unanswered numbers are retried on your schedule, inside allowed calling hours.',
    view: () => (
      <Card className="w-full max-w-md">
        <div className="relative pl-6">
          <span className="absolute left-[7px] top-2 bottom-2 w-px bg-line" />
          {[['Attempt 1', 'Today 10:15', 'No answer', 'bad'], ['Attempt 2', 'Today 14:15', 'Busy', 'warn'], ['Attempt 3', 'Tomorrow 11:00', 'Connected', 'ok']].map(([a, t, o, tone]) => (
            <div key={a} className="relative flex items-center justify-between py-2.5">
              <span className={cx('absolute -left-6 size-[15px] rounded-full border-2 border-white', tone === 'ok' ? 'bg-ok' : tone === 'warn' ? 'bg-warn' : 'bg-bad')} />
              <div><p className="text-[14px] font-semibold">{a}</p><p className="text-[12.5px] text-mut">{t}</p></div>
              <Pill tone={tone as 'ok'}>{o}</Pill>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[12.5px] text-mut">No calls before 9:00 or after 21:00</p>
      </Card>
    ),
  },
  {
    id: 'summaries', label: 'Call summaries', icon: FileText,
    desc: 'Every call ends with a short, readable summary your team can scan in seconds.',
    view: () => (
      <Card className="w-full max-w-sm">
        <div className="flex items-center justify-between"><p className="font-semibold">Call summary</p><Pill tone="ok">Booked</Pill></div>
        <ul className="mt-3 space-y-2 text-[14px] text-ink-2">
          <li>Looking for a 2BHK near Whitefield, moving in March.</li>
          <li>Budget around ₹85 lakh, home loan pre-approved.</li>
          <li>Site visit booked for Saturday 11:00.</li>
        </ul>
        <p className="mt-4 text-[12.5px] text-mut">Hinglish · 3m 12s</p>
      </Card>
    ),
  },
  {
    id: 'qualify', label: 'Lead qualification', icon: Filter,
    desc: 'The agent asks your questions, scores the answers and flags who is ready to buy.',
    view: () => (
      <Card className="w-full max-w-sm">
        {[['Budget', 90], ['Timeline', 75], ['Decision maker', 100], ['Intent', 60]].map(([k, v]) => (
          <div key={k} className="py-1.5">
            <div className="flex justify-between text-[13.5px]"><span className="text-mut">{k}</span><span className="font-semibold">{v}</span></div>
            <div className="mt-1 h-1.5 rounded-full bg-hair"><div className="h-full rounded-full bg-ink-2" style={{ width: `${v}%` }} /></div>
          </div>
        ))}
        <div className="mt-4 flex items-baseline justify-between border-t border-hair pt-3"><span className="text-[14px] text-mut">Lead score</span><span className="font-head text-3xl font-bold">81</span></div>
      </Card>
    ),
  },
  {
    id: 'api', label: 'Custom API actions', icon: Braces,
    desc: 'Let the agent call your own endpoints mid-conversation, such as checking order status.',
    view: () => (
      <pre className="w-full max-w-md overflow-x-auto rounded-2xl bg-ink-3 p-5 font-mono text-[13px] leading-[1.7] text-white/80">
{`{
  "action": "check_order_status",
  "method": "GET",
  "url": "https://shop.example/orders/{order_id}",
  "args": { "order_id": "ORD-20931" }
}`}
        <span className="mt-3 block text-[#9FE0B4]">{'// 200 OK · "Out for delivery"'}</span>
      </pre>
    ),
  },
  {
    id: 'workflow', label: 'Workflow automation', icon: Workflow,
    desc: 'Chain triggers, conditions and actions so each outcome leads somewhere useful.',
    view: () => (
      <div className="flex w-full max-w-sm flex-col items-center gap-0 text-[14px]">
        {['When call ends', 'If outcome is Qualified', 'Assign to sales, notify on WhatsApp'].map((s, i) => (
          <div key={s} className="flex w-full flex-col items-center">
            {i > 0 && <span className="h-6 w-px bg-line" />}
            <div className={cx('w-full rounded-xl px-4 py-3 text-center font-semibold', i === 1 ? 'bg-gold-soft text-[#3A33B8]' : 'bg-white ring-1 ring-line')}>{s}</div>
          </div>
        ))}
      </div>
    ),
  },
  {
    id: 'transfer', label: 'Human call transfer', icon: PhoneForwarded,
    desc: 'When a caller needs a person, the agent warm-transfers with a summary already shared.',
    view: () => (
      <div className="flex w-full max-w-md items-center gap-3">
        <Card className="flex-1 !p-4 text-center"><p className="text-[12.5px] text-mut">AI agent</p><p className="font-semibold">Meera</p></Card>
        <div className="flex flex-col items-center text-[11.5px] text-mut"><PhoneForwarded className="size-5 text-gold" />handoff</div>
        <Card className="flex-1 !p-4 text-center"><p className="text-[12.5px] text-mut">Sales manager</p><p className="font-semibold">Anil</p></Card>
        <span className="sr-only">Summary shared: caller wants a bulk order discount</span>
      </div>
    ),
  },
  {
    id: 'kb', label: 'AI knowledge base', icon: BookOpen,
    desc: 'Upload price lists, FAQs and policies. The agent answers from them and nothing else.',
    view: () => (
      <Card className="w-full max-w-sm">
        <p className="text-[13px] text-mut">Caller asked</p>
        <p className="mt-1 font-semibold">“Do you deliver to Pune?”</p>
        <p className="mt-4 text-[13px] text-mut">Answer drawn from</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {['shipping-policy.pdf', 'faq.docx'].map((f) => <span key={f} className="rounded-md bg-hair px-2 py-1 font-mono text-[12px]">{f}</span>)}
        </div>
      </Card>
    ),
  },
]

export function Automations() {
  const [sel, setSel] = useState(0)
  const cur = ITEMS[sel]
  return (
    <section id="automations" className="py-24 sm:py-28">
      <div className="container-x">
        <SectionHead title="The call is only the start" lead="Pulse handles what happens around every conversation, so nothing waits on someone remembering to do it." />
        <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.5 }} className="mt-12 grid gap-6 lg:grid-cols-[300px_1fr]">
          <div role="tablist" aria-label="Automations" aria-orientation="vertical" className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-2 lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:px-0 lg:pb-0">
            {ITEMS.map((it, i) => {
              const on = i === sel
              return (
                <button
                  key={it.id} role="tab" id={`auto-tab-${it.id}`} aria-selected={on} aria-controls="auto-panel" tabIndex={on ? 0 : -1}
                  onClick={() => setSel(i)}
                  onKeyDown={(e) => {
                    const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
                    if (d) { e.preventDefault(); const n = (i + d + ITEMS.length) % ITEMS.length; setSel(n); document.getElementById(`auto-tab-${ITEMS[n].id}`)?.focus() }
                  }}
                  className={cx('flex shrink-0 items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-[14.5px] font-medium transition-colors',
                    on ? 'bg-ink text-white' : 'bg-mist text-ink-2 hover:bg-hair lg:bg-transparent')}
                >
                  <it.icon className={cx('size-[18px]', on ? 'text-gold' : 'text-mut')} />{it.label}
                </button>
              )
            })}
          </div>
          <div id="auto-panel" role="tabpanel" aria-labelledby={`auto-tab-${cur.id}`} className="flex min-h-[440px] flex-col overflow-hidden rounded-3xl bg-mist ring-1 ring-line">
            <div className="p-7 sm:p-9">
              <h3 className="text-2xl font-bold">{cur.label}</h3>
              <p className="mt-2 max-w-lg text-mut">{cur.desc}</p>
            </div>
            <motion.div key={cur.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="flex flex-1 items-center justify-center px-6 pb-9 sm:px-9">
              {cur.view()}
            </motion.div>
          </div>
        </motion.div>
      </div>
    </section>
  )
}
