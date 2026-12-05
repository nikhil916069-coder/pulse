import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CheckCircle2, Mail } from 'lucide-react'
import { Button, cx } from '../components/ui'
import { useSeo } from '../hooks/useSeo'
import { BRAND } from '../config/site'
import { IS_MOCK, leads } from '../services/api'

const TOPICS = { demo: 'Book a demo', sales: 'Sales and pricing', support: 'Product support', partnership: 'Partnership' } as const
type Topic = keyof typeof TOPICS
type Fields = { name: string; email: string; phone: string; company: string; topic: Topic; message: string }

const validate = (f: Fields) => {
  const e: Partial<Record<keyof Fields, string>> = {}
  if (!f.name.trim()) e.name = 'Please enter your name.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) e.email = 'Enter a valid work email.'
  if (f.phone && !/^[+\d][\d\s-]{7,16}$/.test(f.phone)) e.phone = 'Enter a valid phone number, or leave it blank.'
  if (!f.company.trim()) e.company = 'Please enter your company name.'
  if (f.message.trim().length < 10) e.message = 'A sentence or two helps us prepare (10 characters minimum).'
  return e
}

export default function Contact() {
  useSeo('Contact', 'Book a demo, ask about pricing or get support from the Pulse team.')
  const [params] = useSearchParams()
  const initial = params.get('topic')
  const [f, setF] = useState<Fields>({ name: '', email: '', phone: '', company: '', topic: initial && initial in TOPICS ? (initial as Topic) : 'demo', message: '' })
  const [errors, setErrors] = useState<ReturnType<typeof validate>>({})
  const [status, setStatus] = useState<'idle' | 'sending' | 'done' | 'error'>('idle')

  const set = (k: keyof Fields) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  async function submit(e: FormEvent) {
    e.preventDefault()
    const errs = validate(f)
    setErrors(errs)
    if (Object.keys(errs).length) {
      document.getElementById(`ct-${Object.keys(errs)[0]}`)?.focus()
      return
    }
    setStatus('sending')
    try { await leads.submit({ ...f, source: 'contact' }); setStatus('done') } catch { setStatus('error') }
  }

  const field = (k: 'name' | 'email' | 'phone' | 'company', label: string, type = 'text', auto?: string, optional = false) => (
    <div>
      <label className="label" htmlFor={`ct-${k}`}>{label}{optional && <span className="font-normal text-mut"> (optional)</span>}</label>
      <input id={`ct-${k}`} type={type} autoComplete={auto} className="field" value={f[k]} onChange={set(k)} aria-invalid={!!errors[k]} aria-describedby={errors[k] ? `ct-${k}-err` : undefined} />
      {errors[k] && <p id={`ct-${k}-err`} className="mt-1.5 text-[13.5px] text-bad">{errors[k]}</p>}
    </div>
  )

  return (
    <section className="container-x py-16 sm:py-20">
      <div className="grid gap-12 lg:grid-cols-[1.4fr_1fr] lg:gap-16">
        <div>
          <h1 className="text-[clamp(36px,5vw,56px)] font-extrabold leading-[1.03]">Talk to the Pulse team</h1>
          <p className="mt-4 max-w-xl text-lg text-mut">Tell us a little about your calls and we will come back with a plan, not a pitch.</p>

          {status === 'done' ? (
            <div className="mt-10 rounded-2xl bg-ok-soft p-8" role="status">
              <CheckCircle2 className="size-8 text-ok" aria-hidden />
              <h2 className="mt-4 text-2xl font-bold">Thanks, {f.name.split(' ')[0]}</h2>
              <p className="mt-2 text-ink-2">{IS_MOCK ? 'Your message was validated, but in preview mode it is not sent anywhere yet.' : `We have your message and will reply to ${f.email} within one business day.`}</p>
              <Button variant="ghost" className="mt-6" onClick={() => { setStatus('idle'); setF({ ...f, message: '' }) }}>Send another message</Button>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="mt-10 grid gap-5 sm:grid-cols-2">
              {field('name', 'Full name', 'text', 'name')}
              {field('email', 'Work email', 'email', 'email')}
              {field('phone', 'Phone', 'tel', 'tel', true)}
              {field('company', 'Company', 'text', 'organization')}
              <div className="sm:col-span-2">
                <label className="label" htmlFor="ct-topic">What can we help with?</label>
                <select id="ct-topic" className="field" value={f.topic} onChange={set('topic')}>
                  {(Object.keys(TOPICS) as Topic[]).map((t) => <option key={t} value={t}>{TOPICS[t]}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor="ct-message">Message</label>
                <textarea id="ct-message" rows={5} className={cx('field min-h-32')} value={f.message} onChange={set('message')} aria-invalid={!!errors.message} aria-describedby={errors.message ? 'ct-message-err' : undefined} placeholder="For example: we get around 300 enquiries a week and miss most after-hours calls." />
                {errors.message && <p id="ct-message-err" className="mt-1.5 text-[13.5px] text-bad">{errors.message}</p>}
              </div>
              <div className="sm:col-span-2 flex flex-wrap items-center gap-4">
                <Button type="submit" size="lg" disabled={status === 'sending'}>{status === 'sending' ? 'Sending' : 'Send message'}</Button>
                {IS_MOCK && <p className="text-[13px] text-mut">Preview mode: this form isn't sent anywhere yet.</p>}
                {status === 'error' && <p className="text-[13.5px] text-bad" role="alert">Something went wrong. Please try again or email us.</p>}
              </div>
            </form>
          )}
        </div>

        <aside className="space-y-8 lg:pt-4">
          <div className="rounded-2xl bg-mist p-6">
            <Mail className="size-5 text-ink" aria-hidden />
            <p className="mt-3 font-semibold">Prefer email?</p>
            <a href={`mailto:${BRAND.email}`} className="mt-1 block text-ink-2 underline underline-offset-4">{BRAND.email}</a>
          </div>
          <div>
            <h2 className="text-xl font-bold">What happens next</h2>
            <ol className="mt-5 space-y-5">
              {['We read your message and reply within one business day.', 'A short call to understand your call volume, languages and tools.', 'We set up a sample agent on your script so you can hear it on your own phone.'].map((t, i) => (
                <li key={i} className="flex gap-4"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink font-mono text-[12px] font-bold text-white">{i + 1}</span><span className="pt-0.5 text-[15px] text-ink-2">{t}</span></li>
              ))}
            </ol>
          </div>
        </aside>
      </div>
    </section>
  )
}
