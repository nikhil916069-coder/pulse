import { useEffect, useState } from 'react'
import { Check, Lock } from 'lucide-react'
import { PRICING as PLANS } from '../../config/site'
import { app, fmtWhen, type Billing as BillingData } from '../../services/app'
import { Card, ErrorNote, Page } from '../../components/app/AppLayout'
import { Button, Pill, cx } from '../../components/ui'
import { useSeo } from '../../hooks/useSeo'

export default function Billing() {
  useSeo('Billing', 'Your plan and usage.')
  const [b, setB] = useState<BillingData | null>(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const load = () => app.billing().then(setB).catch((e) => setErr(e.message))
  useEffect(() => { void load(); void app.me().catch(() => {}) }, [])
  const open = b?.requests.find((r) => r.status === 'open')

  async function request(plan: string) {
    setErr(''); setNote('')
    try { await app.requestUpgrade(plan, ''); setNote('Request sent. Our team will contact you to complete the payment and switch on your plan.'); void load() } catch (e) { setErr((e as Error).message) }
  }

  return (
    <Page title="Billing" lead="Your plan, what it includes and how much you have used this month.">
      <ErrorNote msg={err} />
      {note && <p role="status" className="mb-4 rounded-xl bg-ok-soft px-4 py-3 text-[14px] text-ok">{note}</p>}
      {b && (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <Card className="p-5 md:col-span-2">
              <div className="flex items-center gap-2"><p className="font-semibold">Current plan</p><Pill tone={b.paid ? 'ok' : 'mute'} dot={false}>{b.paid ? (b.user.subscription ?? 'paid') : 'Free'}</Pill></div>
              {b.paid ? (
                <p className="mt-2 text-[14.5px] text-mut">{b.user.paidUntil ? `Active until ${b.user.paidUntil.slice(0, 10)}.` : 'Active.'} Bulk calling, Excel uploads and longer test calls are switched on.</p>
              ) : (
                <ul className="mt-3 space-y-2 text-[14.5px]">
                  <li className="flex gap-2"><Check className="mt-0.5 size-4 text-ok" />Create agents and talk to them in your browser</li>
                  <li className="flex gap-2"><Lock className="mt-0.5 size-4 text-mut" />Test calls end after {b.freeCallSeconds} seconds</li>
                  <li className="flex gap-2"><Lock className="mt-0.5 size-4 text-mut" />Uploading an Excel or CSV list to call needs a paid plan</li>
                  <li className="flex gap-2"><Lock className="mt-0.5 size-4 text-mut" />Calling real phone numbers needs a paid plan</li>
                </ul>
              )}
            </Card>
            <Card className="p-5">
              <p className="font-semibold">This month</p>
              <p className="mt-3 font-head text-[28px] font-semibold">{b.month.minutes} min</p>
              <p className="text-[13.5px] text-mut">talk time over {b.month.calls} call{b.month.calls === 1 ? '' : 's'}</p>
            </Card>
          </div>

          <h2 className="mt-10 text-[20px]">Plans</h2>
          {open && <p className="mt-2 text-[14px] text-warn">You asked to move to {open.plan} on {fmtWhen(open.created_at)}. Our team will be in touch.</p>}
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {PLANS.map((p) => {
              const current = b.paid && b.user.subscription === p.id
              return (
                <Card key={p.id} className={cx('flex flex-col p-5', p.highlighted && 'ring-2 ring-ink')}>
                  <p className="font-semibold">{p.name}</p>
                  {p.from && <p className="mt-2 text-[13px] text-mut">as low as</p>}
                  <p className={cx('font-head text-[26px] font-semibold', !p.from && 'mt-2')}>₹{p.perMinute}<span className="text-[13px] font-normal text-mut"> / min</span></p>
                  <p className="text-[13px] text-mut">{p.blurb}</p>
                  <ul className="mt-4 flex-1 space-y-1.5 text-[13.5px]">{p.features.slice(0, 5).map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 size-3.5 shrink-0 text-ok" />{f}</li>)}</ul>
                  <Button className="mt-5 w-full" variant={p.highlighted ? 'primary' : 'ghost'} disabled={current || Boolean(open)} onClick={() => request(p.id)}>{current ? 'Current plan' : p.from ? 'Talk to sales' : 'Request this plan'}</Button>
                </Card>
              )
            })}
          </div>
          <p className="mt-3 text-[13px] text-mut">After you request a plan, our team confirms payment and switches it on.</p>

          {b.payments.length > 0 && (
            <Card className="mt-8">
              <p className="border-b border-hair px-5 py-4 font-semibold">Payment history</p>
              {b.payments.map((p) => <div key={p.id} className="flex justify-between border-b border-hair px-5 py-3 text-[14px] last:border-0"><span>{p.plan} · {p.months} month{p.months > 1 ? 's' : ''} · {fmtWhen(p.created_at)}</span><span className="font-semibold">₹{p.amount_inr.toLocaleString('en-IN')}</span></div>)}
            </Card>
          )}
        </>
      )}
    </Page>
  )
}

/** Shown in place of a paid feature on the free plan. */
export function UpgradeCard({ title, text }: { title: string; text: string }) {
  return (
    <Card className="flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center">
      <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gold-soft"><Lock className="size-5 text-gold-2" /></span>
      <div className="flex-1"><p className="font-semibold">{title}</p><p className="mt-0.5 text-[14px] text-mut">{text}</p></div>
      <Button to="/app/billing">See plans</Button>
    </Card>
  )
}
