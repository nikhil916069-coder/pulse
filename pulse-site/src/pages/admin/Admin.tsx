import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, Outlet, useParams } from 'react-router-dom'
import { ArrowLeft, Bot, Download, Lock, PhoneCall, PhoneOff, Search, User, Users } from 'lucide-react'
import { auth } from '../../services/api'
import {
  ADMIN_LOCK_EVENT, adminApi, adminLock, enginesText, inr, inrAuto, KIND_LABEL, mins, num, PLAN_PRICE, PROVIDER_LABEL, unitsText,
  type AdminAgent, type AdminCallDetail, type DialCall, type DialInfo, type AdminCalls, type AdminNumbers, type AdminOverview, type AdminUser, type CallFilter, type Payment, type UpgradeRequest, type UsageRow,
} from '../../services/admin'
import { fmtDur, fmtWhen } from '../../services/app'
import { Card, Empty, ErrorNote, Modal, Page } from '../../components/app/AppLayout'
import { Button, Pill, cx, outcomeTone } from '../../components/ui'
import { useSeo } from '../../hooks/useSeo'

/* ---------- the two locks: admin account + admin password ---------- */
export function RequireAdmin() {
  const [locked, setLocked] = useState(() => !adminLock.token())
  const [why, setWhy] = useState('')
  useEffect(() => {
    const on = (e: Event) => { setWhy(String((e as CustomEvent).detail ?? '')); setLocked(true) }
    window.addEventListener(ADMIN_LOCK_EVENT, on)
    return () => window.removeEventListener(ADMIN_LOCK_EVENT, on)
  }, [])
  if (auth.current()?.role !== 'admin') return <Navigate to="/admin/login" replace />
  return locked ? <AdminUnlock note={why} onOpen={() => { setWhy(''); setLocked(false) }} /> : <Outlet />
}

function AdminUnlock({ note, onOpen }: { note: string; onOpen: () => void }) {
  useSeo('Admin password', 'Enter the admin password.')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true)
    try { await adminLock.unlock(pw); setPw(''); onOpen() } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="mx-auto flex min-h-[70dvh] w-full max-w-md flex-col justify-center px-5 py-10">
      <span className="grid size-12 place-items-center rounded-2xl bg-ink text-white"><Lock className="size-5" /></span>
      <h1 className="mt-5 text-[28px]">Admin password</h1>
      <p className="mt-2 text-[15px] text-mut">Enter the admin password to open the admin panel. It stays open in this tab for 8 hours.</p>
      {note && !err && <p className="mt-4 rounded-xl bg-mist px-4 py-3 text-[14px] text-ink-2">{note}</p>}
      <form onSubmit={submit} className="mt-6 space-y-4">
        <div><label className="label" htmlFor="adm-pw">Admin password</label><input id="adm-pw" type="password" autoComplete="off" className="field" required value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></div>
        <ErrorNote msg={err} />
        <Button type="submit" size="lg" className="w-full" disabled={busy || !pw}>{busy ? 'Checking' : 'Open admin panel'}</Button>
      </form>
    </div>
  )
}

/* ---------- shared bits ---------- */
const RANGES = [['7d', '7 days'], ['30d', '30 days'], ['90d', '90 days'], ['all', 'All time']]
function RangeTabs({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex w-full gap-1 rounded-xl bg-mist p-1 text-[13.5px] sm:w-fit" role="tablist" aria-label="Date range">
      {RANGES.map(([v, l]) => (
        <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)} className={cx('flex-1 whitespace-nowrap rounded-lg px-3 py-1.5 sm:flex-none', value === v ? 'bg-white font-semibold shadow-sm' : 'text-mut')}>{l}</button>
      ))}
    </div>
  )
}
function Stat({ label, value, sub, tone, onClick, active }: { label: string; value: ReactNode; sub?: string; tone?: 'good' | 'bad'; onClick?: () => void; active?: boolean }) {
  const body = (
    <>
      <p className="text-[12.5px] text-mut sm:text-[13px]">{label}</p>
      <p className={cx('mt-1 font-head text-[20px] font-semibold tabular-nums sm:text-[24px]', tone === 'good' && 'text-ok', tone === 'bad' && 'text-bad')}>{value}</p>
      {sub && <p className="mt-0.5 text-[12px] text-mut sm:text-[12.5px]">{sub}</p>}
    </>
  )
  return onClick
    ? <button onClick={onClick} className={cx('rounded-2xl border bg-white p-3.5 text-left transition sm:p-4', active ? 'border-ink ring-1 ring-ink' : 'border-line hover:border-ink/30')}>{body}</button>
    : <Card className="p-3.5 sm:p-4">{body}</Card>
}
const Section = ({ children }: { children: ReactNode }) => <p className="mb-3 mt-8 text-[13px] font-medium text-mut first:mt-0">{children}</p>
const planTone = (p: string) => (p === 'free' ? 'mute' : 'ok') as 'mute' | 'ok'
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '0%')
const rateText = (key: string, v: number) => (key.startsWith('gemini') || key.startsWith('cartesia') || key.startsWith('deepgram') ? `$${v}` : inr(v, 2))

/* ---------- overview ---------- */
export function AdminOverviewPage() {
  useSeo('Admin', 'Platform overview.')
  const [range, setRange] = useState('30d')
  const [d, setD] = useState<AdminOverview | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { setErr(''); void adminApi.overview(range).then(setD).catch((e) => setErr(e.message)) }, [range])
  const maxMoney = Math.max(1, ...(d?.daily.map((x) => Math.max(x.spend, x.revenue)) ?? [1]))
  const totalCost = d?.byProvider.reduce((s, r) => s + r.cost, 0) ?? 0
  const label = RANGES.find(([v]) => v === range)?.[1].toLowerCase()

  return (
    <Page title="Admin overview" lead="What the AI costs you, what customers pay you, and who is using it." actions={<RangeTabs value={range} onChange={setRange} />}>
      <ErrorNote msg={err} />
      {d && (
        <>
          <Section>Money, {label}</Section>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label="Spent on APIs" value={inrAuto(d.money.spend)} sub="Sarvam, Gemini and phone lines" />
            <Stat label="Received from customers" value={inr(d.money.revenue)} sub="Payments recorded" />
            <Stat label="Profit" value={inrAuto(d.money.profit)} tone={d.money.profit >= 0 ? 'good' : 'bad'} sub={d.money.revenue ? `${pct(d.money.profit, d.money.revenue)} margin` : 'No revenue yet'} />
            <Stat label="Cost per talk minute" value={inrAuto(d.money.costPerMinute)} sub={`${d.calls.minutes} min talked`} />
            <Stat label="Monthly recurring" value={inr(d.mrr)} sub={`${d.users.paying} paying accounts`} />
          </div>

          <Section>API credits, {label}</Section>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Sarvam credits used" value={num(+d.credits.sarvamUsed.toFixed(2))} sub={`1 credit = ₹1 · ${num(+d.credits.sarvamUsedAll.toFixed(2))} all time`} />
            <Stat label="Sarvam credits left" value={d.credits.left === null ? '–' : num(d.credits.left)} tone={d.credits.left !== null && d.credits.left < 200 ? 'bad' : undefined}
              sub={d.credits.bought ? `of ${num(d.credits.bought)} bought` : 'Set SARVAM_CREDITS_BOUGHT in .env'} />
            <Stat label="Gemini spend" value={inrAuto(d.credits.geminiInr)} sub={`$${d.credits.geminiUsd} · ${num(d.credits.geminiTokensIn + d.credits.geminiTokensOut)} tokens`} />
            <Stat label="Free trials cost you" value={inrAuto(d.free.cost)} sub={`${d.free.calls} free test calls`} />
          </div>

          <Section>Users and calls, {label}</Section>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Users" value={d.users.total} sub={`${d.users.new30} new in 30 days`} />
            <Stat label="Paying" value={d.users.paying} sub={`${pct(d.users.paying, d.users.total)} of users`} />
            <Stat label="Active this week" value={d.users.active7} />
            <Stat label="Calls" value={d.calls.total} sub={`${d.calls.booked} booked`} />
            <Stat label="Talk time" value={`${d.calls.minutes} min`} sub={`${d.calls.live} live now`} />
            <Stat label="Agents" value={d.agents.total} sub={`${d.agents.working} worked this week`} />
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <Card className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">Spend and revenue, last 30 days</p>
                <div className="flex gap-3 text-[12.5px] text-mut"><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-bad/70" />Spend</span><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-ok" />Revenue</span></div>
              </div>
              <div className="mt-6 flex h-40 items-end gap-[2px] sm:h-44 sm:gap-[3px]">
                {d.daily.map((x) => (
                  <div key={x.day} className="flex h-full flex-1 items-end gap-px" title={`${x.day}: spend ${inr(x.spend, 2)}, revenue ${inr(x.revenue)}, ${x.calls} calls`}>
                    <div className="flex-1 rounded-t-sm bg-bad/70" style={{ height: `${(x.spend / maxMoney) * 100}%`, minHeight: x.spend ? 2 : 0 }} />
                    <div className="flex-1 rounded-t-sm bg-ok" style={{ height: `${(x.revenue / maxMoney) * 100}%`, minHeight: x.revenue ? 2 : 0 }} />
                  </div>
                ))}
              </div>
              <div className="mt-2 flex justify-between text-[11px] text-mut"><span>{d.daily[0]?.day.slice(5)}</span><span>Today</span></div>
            </Card>
            <Card className="p-4 sm:p-5">
              <p className="font-semibold">Where the money goes</p>
              <p className="mt-1 text-[13px] text-mut">Spend by service, {label}</p>
              {d.byProvider.length ? (
                <div className="mt-4 space-y-3.5">
                  {d.byProvider.map((r) => (
                    <div key={r.kind + r.provider}>
                      <div className="flex justify-between gap-3 text-[14px]"><span className="min-w-0">{KIND_LABEL[r.kind] ?? r.kind} <span className="text-mut">· {PROVIDER_LABEL[r.provider] ?? r.provider}</span></span><span className="shrink-0 font-semibold tabular-nums">{inrAuto(r.cost)}</span></div>
                      <div className="mt-1 h-1.5 rounded-full bg-mist"><div className="h-1.5 rounded-full bg-ink-2" style={{ width: `${totalCost ? (r.cost / totalCost) * 100 : 0}%` }} /></div>
                      <p className="mt-0.5 text-[12px] text-mut">{unitsText(r)}</p>
                    </div>
                  ))}
                </div>
              ) : <p className="mt-6 text-[14px] text-mut">No usage recorded yet. Costs appear after the first call.</p>}
            </Card>
          </div>

          <UnitEconomics d={d} />

          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <Card>
              <div className="flex items-center justify-between border-b border-hair px-4 py-4 sm:px-5"><p className="font-semibold">Accounts: cost against payments</p><Link to="/admin/users" className="text-[13.5px] font-medium text-ink-2">All users</Link></div>
              {d.topUsers.map((u) => (
                <div key={u.id} className="flex items-center gap-3 border-b border-hair px-4 py-3 last:border-0 sm:px-5">
                  <div className="min-w-0 flex-1"><p className="truncate text-[14px] font-medium">{u.business}</p><p className="text-[12.5px] text-mut"><span className="capitalize">{u.subscription}</span> · {mins(u.secs)}</p></div>
                  <div className="text-right text-[13px] tabular-nums"><p className="text-bad">−{inrAuto(u.cost)}</p><p className="text-ok">+{inr(u.revenue)}</p></div>
                </div>
              ))}
            </Card>
            <Card className="p-4 sm:p-5">
              <p className="font-semibold">Call results, {label}</p>
              <div className="mt-4 space-y-2.5">
                {d.outcomes.map((o) => (
                  <Link key={o.outcome} to={`/admin/calls?outcome=${encodeURIComponent(o.outcome === 'In progress' ? 'none' : o.outcome)}&range=${range}`} className="flex items-center gap-3 text-[14px]">
                    <span className="w-32 shrink-0"><Pill tone={outcomeTone(o.outcome)}>{o.outcome}</Pill></span>
                    <span className="h-2 flex-1 rounded-full bg-mist"><span className="block h-2 rounded-full bg-ink-2" style={{ width: pct(o.n, d.calls.total) }} /></span>
                    <span className="w-10 text-right tabular-nums">{o.n}</span>
                  </Link>
                ))}
                {!d.outcomes.length && <p className="text-[14px] text-mut">No calls in this period.</p>}
              </div>
              {d.openRequests > 0 && <Link to="/admin/users?filter=requested" className="mt-5 flex items-center justify-between rounded-xl bg-warn-soft px-4 py-3 text-[14px] font-medium text-warn">{d.openRequests} upgrade request{d.openRequests > 1 ? 's' : ''} waiting<span>Review</span></Link>}
            </Card>
          </div>
        </>
      )}
    </Page>
  )
}

/** What a minute of talk costs at list prices, and how many minutes each plan pays for. */
function UnitEconomics({ d }: { d: AdminOverview }) {
  const r = Object.fromEntries(d.rates.map((x) => [x.key, x.value]))
  // A minute of conversation: the caller's audio goes to speech-to-text; the agent speaks about 450 characters;
  // the model reads about 3,000 tokens of prompt and history and writes about 120 per minute.
  const parts = [
    ['Speech-to-text (Sarvam)', r.sarvam_stt_per_min],
    ['Agent voice, ~450 characters (Sarvam Bulbul)', (450 / 1000) * r.sarvam_tts_per_1k_chars],
    ['AI replies, ~3,000 in / 120 out tokens (Sarvam 105B)', (3000 * r.sarvam_llm_in_per_1m + 120 * r.sarvam_llm_out_per_1m) / 1e6],
  ] as [string, number][]
  const summary = ((1500 * r.gemini_in_usd_per_1m + 400 * r.gemini_out_usd_per_1m) / 1e6) * d.credits.usdInr
  const perMin = parts.reduce((s, [, v]) => s + v, 0)
  const actual = d.money.costPerMinute
  const used = actual || perMin
  return (
    <Card className="mt-6 p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="font-semibold">What one minute of talk costs</p><Link to="/admin/costs" className="text-[13.5px] font-medium text-ink-2">Prices and usage log</Link></div>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <dl className="space-y-2 text-[14px]">
          {parts.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-mut">{k}</dt><dd className="shrink-0 font-medium tabular-nums">{inr(v, 2)}</dd></div>)}
          <div className="flex justify-between gap-4 border-t border-hair pt-2"><dt className="font-medium">Sarvam call, per minute (list price)</dt><dd className="font-semibold tabular-nums">{inr(perMin, 2)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-mut">Gemini Live call, per minute (~3,000 in / 750 out audio tokens)</dt><dd className="font-medium tabular-nums">{inr(((3000 * r.gemini_live_in_usd_per_1m + 750 * r.gemini_live_out_usd_per_1m) / 1e6) * d.credits.usdInr, 2)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-mut">Summary after each call (Gemini)</dt><dd className="font-medium tabular-nums">{inr(summary, 2)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-mut">Phone line on top (Twilio / Exotel)</dt><dd className="font-medium tabular-nums">{inr(r.twilio_per_min, 2)} / {inr(r.exotel_per_min, 2)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-mut">One free 30-second test call</dt><dd className="font-medium tabular-nums">{inr(perMin / 2 + summary, 2)}</dd></div>
          {actual > 0 && <div className="flex justify-between gap-4"><dt className="text-mut">Your real average from calls so far</dt><dd className="font-medium tabular-nums">{inr(actual, 2)}</dd></div>}
        </dl>
        <div>
          <p className="text-[13px] text-mut">Talk minutes each plan pays for before it stops making money, at {inr(used, 2)} a minute{actual ? ' (your real average)' : ''}</p>
          <div className="mt-3 space-y-2">
            {Object.entries(PLAN_PRICE).filter(([, p]) => p).map(([plan, price]) => (
              <div key={plan} className="flex items-center justify-between rounded-xl bg-mist px-4 py-2.5 text-[14px]">
                <span className="capitalize">{plan} <span className="text-mut">· {inr(price)}/month</span></span>
                <span className="font-semibold tabular-nums">{num(Math.floor(price / used))} min</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Card>
  )
}

/* ---------- users ---------- */
function PlanForm({ user, onDone }: { user: AdminUser; onDone: () => void }) {
  const [plan, setPlan] = useState(user.requested ?? (user.subscription === 'free' ? 'standard' : user.subscription))
  const [months, setMonths] = useState('1')
  const [amount, setAmount] = useState(String(PLAN_PRICE[plan] ?? 0))
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => { setAmount(String((PLAN_PRICE[plan] ?? 0) * Number(months || 1))) }, [plan, months])
  async function save(e: FormEvent) {
    e.preventDefault(); setErr('')
    try { await adminApi.setPlan(user.id, { plan, months, amount: plan === 'free' ? '0' : amount, note }); onDone() } catch (x) { setErr((x as Error).message) }
  }
  async function role() {
    try { await adminApi.setRole(user.id, user.role === 'admin' ? 'user' : 'admin'); onDone() } catch (x) { setErr((x as Error).message) }
  }
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-mist p-4 text-[13.5px]">
        {[['Email', user.email], ['Joined', fmtWhen(user.created_at)], ['Plan', user.subscription + (user.paid_until ? ` until ${user.paid_until.slice(0, 10)}` : '')], ['Last active', user.last_seen ? fmtWhen(user.last_seen) : '–'],
          ['Calls', `${user.calls} · ${mins(user.secs)}`], ['Agents / leads', `${user.agents} / ${user.leads}`], ['API cost', inrAuto(user.cost)], ['Paid us', inr(user.paid)]].map(([k, v]) => (
          <div key={k} className="min-w-0"><dt className="text-mut">{k}</dt><dd className="truncate font-medium">{v}</dd></div>
        ))}
      </dl>
      <Link to={`/admin/calls?user=${user.id}&range=all`} className="flex items-center justify-between rounded-xl border border-line px-4 py-3 text-[14px] font-medium hover:bg-mist">Listen to this account's calls<span className="text-mut">{user.calls}</span></Link>
      <form onSubmit={save} className="space-y-4">
        <p className="font-semibold">Subscription</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><label className="label" htmlFor="ap-plan">Plan</label><select id="ap-plan" className="field" value={plan} onChange={(e) => setPlan(e.target.value)}>{['free', 'standard', 'premium', 'custom', ...(['starter', 'pro', 'business', 'enterprise'].includes(plan) ? [plan] : [])].map((p) => <option key={p}>{p}</option>)}</select></div>
          {plan !== 'free' && <>
            <div><label className="label" htmlFor="ap-months">Months</label><input id="ap-months" inputMode="numeric" className="field" value={months} onChange={(e) => setMonths(e.target.value)} /></div>
            <div><label className="label" htmlFor="ap-amt">Amount received (₹)</label><input id="ap-amt" inputMode="numeric" className="field" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div className="col-span-2"><label className="label" htmlFor="ap-note">Note</label><input id="ap-note" className="field" placeholder="UPI ref, invoice number…" value={note} onChange={(e) => setNote(e.target.value)} /></div>
          </>}
        </div>
        <ErrorNote msg={err} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit">{plan === 'free' ? 'Move to free' : 'Activate plan'}</Button>
          <button type="button" onClick={role} className="ml-auto h-11 rounded-xl px-3 text-[14px] text-mut hover:bg-mist">{user.role === 'admin' ? 'Remove admin' : 'Make admin'}</button>
        </div>
      </form>
    </div>
  )
}

export function AdminUsersPage() {
  useSeo('Users', 'All accounts.')
  const [rows, setRows] = useState<AdminUser[] | null>(null)
  const [requests, setRequests] = useState<UpgradeRequest[]>([])
  const [qText, setQ] = useState('')
  const [filter, setFilter] = useState(() => new URLSearchParams(location.search).get('filter') ?? 'all')
  const [open, setOpen] = useState<AdminUser | null>(null)
  const [err, setErr] = useState('')
  const load = () => { void adminApi.users().then(setRows).catch((e) => setErr(e.message)); void adminApi.requests().then(setRequests).catch(() => {}) }
  useEffect(load, [])
  const list = useMemo(() => (rows ?? []).filter((u) =>
    (filter === 'all' || (filter === 'paying' && u.subscription !== 'free') || (filter === 'free' && u.subscription === 'free') || (filter === 'requested' && u.requested) || (filter === 'active' && u.last_seen && Date.now() - new Date(u.last_seen.replace(' ', 'T') + 'Z').getTime() < 7 * 864e5)) &&
    `${u.name} ${u.email} ${u.business}`.toLowerCase().includes(qText.toLowerCase())), [rows, qText, filter])
  const openReq = requests.filter((r) => r.status === 'open')
  const all = rows ?? []

  return (
    <Page title="Users" lead="Every account, its plan, usage and what it costs you.">
      <ErrorNote msg={err} />
      {rows && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="All users" value={all.length} active={filter === 'all'} onClick={() => setFilter('all')} />
          <Stat label="Paying" value={all.filter((u) => u.subscription !== 'free').length} active={filter === 'paying'} onClick={() => setFilter('paying')} />
          <Stat label="Free" value={all.filter((u) => u.subscription === 'free').length} active={filter === 'free'} onClick={() => setFilter('free')} />
          <Stat label="Asked to upgrade" value={all.filter((u) => u.requested).length} active={filter === 'requested'} onClick={() => setFilter('requested')} />
        </div>
      )}
      {openReq.length > 0 && (
        <Card className="mb-5 p-4">
          <p className="font-semibold">Upgrade requests</p>
          {openReq.map((r) => (
            <div key={r.id} className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-hair pt-3 text-[14px]">
              <span className="font-medium">{r.business}</span><span className="min-w-0 truncate text-mut">{r.email}</span><Pill tone="warn" dot={false}>{r.plan}</Pill>
              {r.message && <span className="w-full text-mut">“{r.message}”</span>}
              <span className="flex gap-2 sm:ml-auto">
                <Button size="sm" onClick={() => setOpen(rows?.find((u) => u.id === r.user_id) ?? null)}>Activate</Button>
                <Button size="sm" variant="ghost" onClick={() => void adminApi.closeRequest(r.id).then(load)}>Dismiss</Button>
              </span>
            </div>
          ))}
        </Card>
      )}
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1"><span className="sr-only">Search users</span><Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-mut" /><input className="field pl-10" placeholder="Search by name, email or business" value={qText} onChange={(e) => setQ(e.target.value)} /></label>
        <select className="field sm:w-48" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter"><option value="all">All users</option><option value="paying">Paying</option><option value="free">Free</option><option value="active">Active this week</option><option value="requested">Asked to upgrade</option></select>
      </div>
      <div className="mt-5">
        {rows === null ? <p className="py-10 text-center text-mut">Loading…</p> : !list.length ? <Empty icon={Users} title="No users match" text="Try another search or filter." /> : (
          <>
            <div className="space-y-2 md:hidden">
              {list.map((u) => (
                <button key={u.id} onClick={() => setOpen(u)} className="w-full rounded-2xl border border-line bg-white p-4 text-left">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0"><p className="truncate font-medium">{u.business}{u.role === 'admin' && <span className="ml-1.5 rounded bg-ink px-1.5 py-0.5 text-[11px] text-white">admin</span>}</p><p className="truncate text-[12.5px] text-mut">{u.email}</p></div>
                    <Pill tone={planTone(u.subscription)} dot={false}>{u.subscription}</Pill>
                  </div>
                  <div className="mt-3 grid grid-cols-4 gap-2 text-[12.5px]">
                    {[['Calls', u.calls], ['Talk', mins(u.secs)], ['Cost', inrAuto(u.cost)], ['Paid', inr(u.paid)]].map(([k, v]) => <div key={k}><p className="text-mut">{k}</p><p className="font-medium tabular-nums">{v}</p></div>)}
                  </div>
                  {u.requested && <p className="mt-2 text-[12px] text-warn">Wants {u.requested}</p>}
                </button>
              ))}
            </div>
            <Card className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[820px] text-left text-[14px]">
                <thead className="border-b border-hair bg-mist/60 text-[12.5px] text-mut"><tr>{['Account', 'Plan', 'Calls', 'Talk time', 'Agents', 'API cost', 'Paid', 'Last active'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
                <tbody>
                  {list.map((u) => (
                    <tr key={u.id} onClick={() => setOpen(u)} className="cursor-pointer border-b border-hair last:border-0 hover:bg-mist/50">
                      <td className="px-4 py-3"><p className="font-medium">{u.business} {u.role === 'admin' && <span className="ml-1 rounded bg-ink px-1.5 py-0.5 text-[11px] text-white">admin</span>}</p><p className="text-[12.5px] text-mut">{u.name} · {u.email}</p></td>
                      <td className="px-4 py-3"><Pill tone={planTone(u.subscription)} dot={false}>{u.subscription}</Pill>{u.requested && <p className="mt-1 text-[11.5px] text-warn">wants {u.requested}</p>}</td>
                      <td className="px-4 py-3 tabular-nums">{u.calls}</td>
                      <td className="px-4 py-3 tabular-nums">{mins(u.secs)}</td>
                      <td className="px-4 py-3 tabular-nums">{u.agents}</td>
                      <td className="px-4 py-3 tabular-nums">{inrAuto(u.cost)}</td>
                      <td className="px-4 py-3 tabular-nums">{inr(u.paid)}</td>
                      <td className="px-4 py-3 text-[13px] text-mut">{u.last_seen ? fmtWhen(u.last_seen) : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>
        )}
      </div>
      {open && <Modal title={open.business} onClose={() => setOpen(null)}><PlanForm user={open} onDone={() => { setOpen(null); load() }} /></Modal>}
    </Page>
  )
}

/* ---------- calls, with filters ---------- */
const OUTCOMES = [['', 'All results'], ['interested', 'Interested (booked or qualified)'], ['Booked', 'Booked'], ['Qualified', 'Qualified'], ['Callback', 'Call back'], ['Not interested', 'Not interested'], ['No answer', 'No answer'], ['none', 'In progress']]

export function AdminCallsPage() {
  useSeo('All calls', 'Every call on the platform.')
  const init = new URLSearchParams(location.search)
  const [f, setF] = useState<CallFilter>({ range: init.get('range') ?? '30d', outcome: init.get('outcome') ?? '', user: init.get('user') ?? '', agent: '', kind: '', q: '' })
  const [typed, setTyped] = useState('')
  const [d, setD] = useState<AdminCalls | null>(null)
  const [err, setErr] = useState('')
  const [showFilters, setShowFilters] = useState(false)
  useEffect(() => { const t = setTimeout(() => setF((x) => ({ ...x, q: typed })), 300); return () => clearTimeout(t) }, [typed])
  useEffect(() => { setErr(''); void adminApi.calls(f).then(setD).catch((e) => setErr(e.message)) }, [f])
  const set = (k: keyof CallFilter, v: string) => setF((x) => ({ ...x, [k]: v }))
  const s = d?.stats
  const active = [f.outcome, f.user, f.agent, f.kind, f.q].filter(Boolean).length

  return (
    <Page title="All calls" lead="Listen to any agent on the platform, read the transcript, and see what each call cost." actions={<RangeTabs value={f.range} onChange={(v) => set('range', v)} />}>
      <ErrorNote msg={err} />
      {s && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          <Stat label="Calls" value={s.total} active={!f.outcome} onClick={() => set('outcome', '')} />
          <Stat label="Interested" value={s.interested ?? 0} sub={pct(s.interested ?? 0, s.total)} tone="good" active={f.outcome === 'interested'} onClick={() => set('outcome', 'interested')} />
          <Stat label="Booked" value={s.booked ?? 0} active={f.outcome === 'Booked'} onClick={() => set('outcome', 'Booked')} />
          <Stat label="Call back" value={s.callback ?? 0} active={f.outcome === 'Callback'} onClick={() => set('outcome', 'Callback')} />
          <Stat label="Not interested" value={s.not_interested ?? 0} active={f.outcome === 'Not interested'} onClick={() => set('outcome', 'Not interested')} />
          <Stat label="Accounts calling" value={s.accounts} sub={mins(s.secs ?? 0)} />
          <Stat label="API cost" value={inrAuto(s.cost ?? 0)} sub={s.total ? `${inrAuto((s.cost ?? 0) / s.total)} a call` : undefined} />
        </div>
      )}
      <div className="flex gap-2">
        <label className="relative flex-1"><span className="sr-only">Search calls</span><Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-mut" /><input className="field pl-10" placeholder="Search number, summary or account" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
        <button onClick={() => setShowFilters((v) => !v)} className="h-11 shrink-0 rounded-xl border border-line px-4 text-[14px] font-medium md:hidden" aria-expanded={showFilters}>Filters{active ? ` (${active})` : ''}</button>
      </div>
      <div className={cx('mt-3 grid gap-3 sm:grid-cols-2 md:grid md:grid-cols-4', !showFilters && 'hidden')}>
        <select className="field" value={f.outcome} onChange={(e) => set('outcome', e.target.value)} aria-label="Result">{OUTCOMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select className="field" value={f.user} onChange={(e) => set('user', e.target.value)} aria-label="Account"><option value="">All accounts</option>{d?.users.map((u) => <option key={u.id} value={u.id}>{u.business || u.name}</option>)}</select>
        <select className="field" value={f.agent} onChange={(e) => set('agent', e.target.value)} aria-label="Agent"><option value="">All agents</option>{d?.agents.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.business}</option>)}</select>
        <select className="field" value={f.kind} onChange={(e) => set('kind', e.target.value)} aria-label="Call type"><option value="">Browser and phone</option><option value="web">Browser test calls</option><option value="phone">Phone calls</option></select>
      </div>
      {active > 0 && <button onClick={() => { setTyped(''); setF({ range: f.range, outcome: '', user: '', agent: '', kind: '', q: '' }) }} className="mt-3 text-[13.5px] font-medium text-ink-2">Clear filters</button>}
      <div className="mt-5">
        {d === null ? <p className="py-10 text-center text-mut">Loading…</p> : !d.rows.length ? <Empty icon={PhoneCall} title="No calls match" text="Change the filters or the date range." /> : (
          <>
            <div className="space-y-2 md:hidden">
              {d.rows.map((c) => (
                <Link key={c.id} to={`/admin/calls/${c.id}`} className="block rounded-2xl border border-line bg-white p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0"><p className="truncate font-medium">{c.business}</p><p className="truncate text-[12.5px] text-mut">{c.agent_name} · {c.direction === 'web' ? 'Browser test' : c.to_number}</p></div>
                    {c.outcome ? <Pill tone={outcomeTone(c.outcome)}>{c.outcome}</Pill> : <span className="text-[12.5px] text-mut">{c.status}</span>}
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-[12.5px] text-mut"><span>{fmtWhen(c.created_at)} · {fmtDur(c.duration_sec)}</span><span className="tabular-nums text-ink">{inrAuto(c.cost)}{c.recording ? ' · Listen' : ''}</span></div>
                </Link>
              ))}
            </div>
            <Card className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[860px] text-left text-[14px]">
                <thead className="border-b border-hair bg-mist/60 text-[12.5px] text-mut"><tr>{['When', 'Account', 'Agent', 'Number', 'Length', 'Result', 'AI', 'Cost', ''].map((h, i) => <th key={i} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
                <tbody>
                  {d.rows.map((c) => (
                    <tr key={c.id} className="border-b border-hair last:border-0 hover:bg-mist/50">
                      <td className="px-4 py-3 text-[13px] text-mut"><Link to={`/admin/calls/${c.id}`} className="hover:text-ink">{fmtWhen(c.created_at)}</Link></td>
                      <td className="px-4 py-3"><Link to={`/admin/calls/${c.id}`} className="font-medium">{c.business}</Link>{c.subscription === 'free' && <span className="ml-1.5 text-[11.5px] text-mut">free</span>}</td>
                      <td className="px-4 py-3">{c.agent_name}</td>
                      <td className="px-4 py-3 text-[13px]">{c.direction === 'web' ? 'Browser test' : c.to_number}</td>
                      <td className="px-4 py-3 tabular-nums">{fmtDur(c.duration_sec)}</td>
                      <td className="px-4 py-3">{c.outcome ? <Pill tone={outcomeTone(c.outcome)}>{c.outcome}</Pill> : <span className="text-[13px] text-mut">{c.status}</span>}</td>
                      <td className="px-4 py-3 text-[12.5px] text-mut">{enginesText(c.engines)}</td>
                      <td className="px-4 py-3 tabular-nums">{inrAuto(c.cost)}</td>
                      <td className="px-4 py-3 text-right"><Link to={`/admin/calls/${c.id}`} className="text-[13px] font-medium text-ink-2">{c.recording ? 'Listen' : 'Open'}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            {d.rows.length === 500 && <p className="mt-3 text-center text-[13px] text-mut">Showing the latest 500. Narrow the filters to see older calls.</p>}
          </>
        )}
      </div>
    </Page>
  )
}

export function AdminCallPage() {
  const { id = '' } = useParams()
  useSeo('Call', 'Call detail.')
  const [c, setC] = useState<AdminCallDetail | null>(null)
  const [audio, setAudio] = useState<string | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let url: string | null = null
    void adminApi.call(id).then(async (d) => { setC(d); if (d.recording) { url = await adminApi.recordingUrl(id); setAudio(url) } }).catch((e) => setErr(e.message))
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [id])
  const total = c?.usage.reduce((s, u) => s + u.cost_inr, 0) ?? 0
  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-8 sm:py-10">
      <Link to="/admin/calls" className="inline-flex items-center gap-1.5 text-[14px] font-medium text-mut hover:text-ink"><ArrowLeft className="size-4" />All calls</Link>
      <ErrorNote msg={err} />
      {c && (
        <>
          <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0"><h1 className="text-[24px] sm:text-[30px]">{c.business}</h1><p className="mt-1 text-[14px] text-mut">{c.agent_name} · {c.direction === 'web' ? 'Browser test' : c.to_number} · {fmtWhen(c.created_at)} · {fmtDur(c.duration_sec)}</p></div>
            {c.outcome && <Pill tone={outcomeTone(c.outcome)}>{c.outcome}</Pill>}
          </div>
          <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_360px]">
            <div className="space-y-4">
              <Card className="p-4 sm:p-5">
                <div className="flex items-center justify-between"><p className="font-semibold">Recording</p>{audio && <a href={audio} download={`call-${c.id}.wav`} className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-2"><Download className="size-4" />Download</a>}</div>
                {audio ? <audio controls src={audio} className="mt-4 w-full" /> : <p className="mt-3 text-[14px] text-mut">{c.recording ? 'Loading…' : 'No recording for this call.'}</p>}
              </Card>
              <Card className="p-4 sm:p-5">
                <p className="font-semibold">Transcript</p>
                <ol className="mt-4 space-y-3">
                  {c.transcript.map((t, i) => (
                    <li key={i} className={cx('flex gap-2.5 sm:gap-3', t.role === 'caller' && 'flex-row-reverse')}>
                      <span className={cx('grid size-8 shrink-0 place-items-center rounded-full', t.role === 'agent' ? 'bg-ink text-white' : 'bg-mist')}>{t.role === 'agent' ? <Bot className="size-4" /> : <User className="size-4" />}</span>
                      <p className={cx('max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[14.5px] leading-relaxed', t.role === 'agent' ? 'rounded-tl-md bg-mist' : 'rounded-tr-md bg-ink text-white')}>{t.text}</p>
                    </li>
                  ))}
                  {!c.transcript.length && <p className="text-[14px] text-mut">Nothing was said.</p>}
                </ol>
              </Card>
            </div>
            <div className="space-y-4">
              <Card className="p-4 sm:p-5">
                <div className="flex items-center justify-between"><p className="font-semibold">What this call cost</p><span className="font-head text-[20px] font-semibold tabular-nums">{inr(total, 2)}</span></div>
                {c.engines && <p className="mt-1 text-[13px] text-mut">AI used: {enginesText(c.engines)}</p>}
                <dl className="mt-4 space-y-3 text-[14px]">
                  {c.usage.map((u, i) => (
                    <div key={i} className="flex justify-between gap-3">
                      <dt className="min-w-0"><p>{KIND_LABEL[u.kind] ?? u.kind} <span className="text-mut">· {PROVIDER_LABEL[u.provider] ?? u.provider}</span></p><p className="text-[12.5px] text-mut">{unitsText(u)}{u.unit === 'tokens' ? (u.exact ? ' · exact' : ' · estimated') : ''}</p></dt>
                      <dd className="shrink-0 font-medium tabular-nums">{inr(u.cost_inr, 3)}</dd>
                    </div>
                  ))}
                  {!c.usage.length && <p className="text-mut">No usage recorded for this call.</p>}
                </dl>
              </Card>
              <Card className="p-4 sm:p-5"><p className="font-semibold">AI summary</p><p className="mt-2 text-[14.5px] leading-relaxed text-ink/85">{c.summary ?? '–'}</p><p className="mt-3 text-[13px] text-mut">Lead score: {c.lead_score ?? '–'} · Account owner: {c.user_name}</p>{c.error && <p className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">Phone line said: {c.error}</p>}</Card>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

/* ---------- agents ---------- */
export function AdminAgentsPage() {
  useSeo('All agents', 'Every agent on the platform.')
  const [rows, setRows] = useState<AdminAgent[] | null>(null)
  const [err, setErr] = useState('')
  const [filter, setFilter] = useState('all')
  useEffect(() => { void adminApi.agents().then(setRows).catch((e) => setErr(e.message)) }, [])
  const week = Date.now() - 7 * 864e5
  const status = (a: AdminAgent) => (!a.active ? 'off' : a.last_call && new Date(a.last_call.replace(' ', 'T') + 'Z').getTime() > week ? 'working' : 'idle')
  const list = (rows ?? []).filter((a) => filter === 'all' || status(a) === filter)
  const badge = (a: AdminAgent) => ({ off: <Pill tone="mute">Off</Pill>, working: <Pill tone="ok">Working</Pill>, idle: <Pill tone="info">Idle</Pill> })[status(a)]
  return (
    <Page title="All agents" lead="Which agents are working, how much they talk and what they cost.">
      <ErrorNote msg={err} />
      {rows && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="All agents" value={rows.length} active={filter === 'all'} onClick={() => setFilter('all')} />
          <Stat label="Working this week" value={rows.filter((a) => status(a) === 'working').length} active={filter === 'working'} onClick={() => setFilter('working')} />
          <Stat label="Idle" value={rows.filter((a) => status(a) === 'idle').length} active={filter === 'idle'} onClick={() => setFilter('idle')} />
          <Stat label="Switched off" value={rows.filter((a) => status(a) === 'off').length} active={filter === 'off'} onClick={() => setFilter('off')} />
        </div>
      )}
      {rows === null ? <p className="py-10 text-center text-mut">Loading…</p> : !list.length ? <Empty icon={Bot} title="No agents here" text="Try another filter." /> : (
        <>
          <div className="space-y-2 md:hidden">
            {list.map((a) => (
              <div key={a.id} className="rounded-2xl border border-line bg-white p-4">
                <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-medium">{a.name}</p><p className="truncate text-[12.5px] text-mut">{a.business} · {a.engine === 'gemini' ? 'Gemini Live' : a.engine === 'cartesia' ? 'Cartesia' : a.engine === 'deepgram' ? 'Deepgram' : a.engine === 'gemini-sarvam' ? 'Gemini + Sarvam' : 'Sarvam AI'}</p></div>{badge(a)}</div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-[12.5px]">{[['Calls', a.calls], ['Talk', mins(a.secs)], ['Cost', inrAuto(a.cost)]].map(([k, v]) => <div key={k}><p className="text-mut">{k}</p><p className="font-medium tabular-nums">{v}</p></div>)}</div>
              </div>
            ))}
          </div>
          <Card className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px] text-left text-[14px]">
              <thead className="border-b border-hair bg-mist/60 text-[12.5px] text-mut"><tr>{['Agent', 'Account', 'Status', 'Calls', 'Talk time', 'Cost', 'Last call'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {list.map((a) => (
                  <tr key={a.id} className="border-b border-hair last:border-0">
                    <td className="px-4 py-3"><p className="font-medium">{a.name}</p><p className="max-w-xs truncate text-[12.5px] text-mut">{a.engine === 'gemini' ? 'Gemini Live' : a.engine === 'cartesia' ? 'Cartesia' : a.engine === 'deepgram' ? 'Deepgram' : a.engine === 'gemini-sarvam' ? 'Gemini + Sarvam' : 'Sarvam AI'} · {a.voice}</p></td>
                    <td className="px-4 py-3">{a.business}</td>
                    <td className="px-4 py-3">{badge(a)}</td>
                    <td className="px-4 py-3 tabular-nums">{a.calls}</td>
                    <td className="px-4 py-3 tabular-nums">{mins(a.secs)}</td>
                    <td className="px-4 py-3 tabular-nums">{inrAuto(a.cost)}</td>
                    <td className="px-4 py-3 text-[13px] text-mut">{a.last_call ? fmtWhen(a.last_call) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </Page>
  )
}

/* ---------- costs, prices and payments ---------- */
export function AdminCostsPage() {
  useSeo('Costs', 'Usage log and payments.')
  const [range, setRange] = useState('30d')
  const [usage, setUsage] = useState<UsageRow[]>([])
  const [payments, setPayments] = useState<Payment[]>([])
  const [rates, setRates] = useState<AdminOverview['rates']>([])
  const [err, setErr] = useState('')
  useEffect(() => { void adminApi.usage(range).then(setUsage).catch((e) => setErr(e.message)) }, [range])
  useEffect(() => { void adminApi.payments().then(setPayments).catch(() => {}); void adminApi.overview('30d').then((o) => setRates(o.rates)).catch(() => {}) }, [])
  const total = usage.reduce((s, u) => s + u.cost_inr, 0)
  return (
    <Page title="Costs and payments" lead="Every charge from the AI and phone services, the prices used, and every payment received." actions={<RangeTabs value={range} onChange={setRange} />}>
      <ErrorNote msg={err} />
      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <Card className="min-w-0">
          <div className="flex items-baseline justify-between border-b border-hair px-4 py-4 sm:px-5"><p className="font-semibold">Usage log <span className="font-normal text-mut">· latest 500</span></p><span className="text-[13.5px] font-semibold tabular-nums">{inr(total, 2)}</span></div>
          <ul className="divide-y divide-hair">
            {usage.map((u, i) => (
              <li key={i} className="flex items-start justify-between gap-3 px-4 py-3 text-[13.5px] sm:px-5">
                <div className="min-w-0">
                  <p>{KIND_LABEL[u.kind] ?? u.kind} <span className="text-mut">· {PROVIDER_LABEL[u.provider] ?? u.provider}</span></p>
                  <p className="text-[12.5px] text-mut">{unitsText(u)} · {u.call_id ? <Link to={`/admin/calls/${u.call_id}`} className="hover:underline">{u.user_name ?? 'call'}</Link> : u.user_name ?? '–'} · {fmtWhen(u.created_at)}</p>
                </div>
                <span className="shrink-0 tabular-nums">{inr(u.cost_inr, 3)}</span>
              </li>
            ))}
            {!usage.length && <li className="px-4 py-8 text-center text-mut">No usage in this period.</li>}
          </ul>
        </Card>
        <div className="space-y-4">
          <Card className="p-4 sm:p-5">
            <p className="font-semibold">Prices used for the costs</p>
            <p className="mt-1 text-[13px] text-mut">Sarvam Pay-as-you-go list prices (1 credit = ₹1) and Gemini paid-tier prices. Change them in pulse-server/.env if your plan is cheaper.</p>
            <dl className="mt-4 space-y-2 text-[14px]">
              {rates.map((r) => <div key={r.key} className="flex justify-between gap-4"><dt className="text-mut">{r.label}</dt><dd className="shrink-0 font-medium tabular-nums">{rateText(r.key, r.value)}</dd></div>)}
            </dl>
          </Card>
          <Card>
            <p className="border-b border-hair px-4 py-4 font-semibold sm:px-5">Payments received</p>
            {payments.map((p) => (
              <div key={p.id} className="flex items-center gap-3 border-b border-hair px-4 py-3 text-[14px] last:border-0 sm:px-5">
                <div className="min-w-0 flex-1"><p className="truncate font-medium">{p.business}</p><p className="text-[12.5px] text-mut">{p.plan} · {p.months} month{p.months > 1 ? 's' : ''} · {fmtWhen(p.created_at)}{p.note ? ` · ${p.note}` : ''}</p></div>
                <span className="font-semibold tabular-nums text-ok">{inr(p.amount_inr)}</span>
              </div>
            ))}
            {!payments.length && <p className="px-5 py-8 text-center text-[14px] text-mut">No payments yet. Activate a plan from Users to record one.</p>}
          </Card>
        </div>
      </div>
    </Page>
  )
}

/* ---------- business phone numbers ---------- */
export function AdminNumbersPage() {
  useSeo('Phone numbers', 'Which business answers each phone number.')
  const [data, setData] = useState<AdminNumbers | null>(null)
  const [form, setForm] = useState({ number: '', email: '', provider: 'twilio', label: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => void adminApi.numbers().then(setData).catch((e) => setErr(e.message))
  useEffect(load, [])
  const add = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { await adminApi.addNumber({ ...form, number: form.number.replace(/[\s-]/g, '') }); setForm({ number: '', email: '', provider: form.provider, label: '' }); load() } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  const act = async (fn: () => Promise<unknown>) => { setErr(''); try { await fn(); load() } catch (x) { setErr((x as Error).message) } }
  return (
    <Page title="Phone numbers" lead="Each number belongs to one business. Calls to it are answered by the agent that business picks.">
      <ErrorNote msg={err} />
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Card className="overflow-x-auto">
          {data === null ? <p className="p-8 text-center text-mut">Loading…</p> : !data.numbers.length ? <p className="p-8 text-center text-[14px] text-mut">No numbers assigned yet.</p> : (
            <table className="w-full min-w-[640px] text-left text-[14px]">
              <thead className="border-b border-hair bg-mist/60 text-[12.5px] text-mut"><tr>{['Number', 'Business', 'Answered by', 'Line', 'Status', ''].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {data.numbers.map((n) => (
                  <tr key={n.id} className="border-b border-hair last:border-0">
                    <td className="px-4 py-3"><p className="font-medium tabular-nums">{n.number}</p>{n.label && <p className="text-[12.5px] text-mut">{n.label}</p>}</td>
                    <td className="px-4 py-3"><p>{n.business}</p><p className="text-[12.5px] text-mut">{n.email}</p></td>
                    <td className="px-4 py-3">{n.agent_name ?? <span className="text-mut">No agent</span>}</td>
                    <td className="px-4 py-3 capitalize">{n.provider}</td>
                    <td className="px-4 py-3"><button onClick={() => void act(() => adminApi.setNumberActive(n.id, !n.active))} aria-label={n.active ? 'Pause this number' : 'Turn this number on'}><Pill tone={n.active ? 'ok' : 'mute'}>{n.active ? 'On' : 'Paused'}</Pill></button></td>
                    <td className="px-4 py-3 text-right"><button className="text-[13px] font-medium text-bad" onClick={() => { if (confirm(`Remove ${n.number} from ${n.business}? Calls to it will get a busy tone.`)) void act(() => adminApi.removeNumber(n.id)) }}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <div className="space-y-4">
          <Card className="p-5">
            <p className="font-semibold">Assign a number</p>
            <form className="mt-3 space-y-3" onSubmit={(e) => void add(e)}>
              <label className="block text-[13px] font-medium">Phone number<input className="field mt-1" type="tel" required placeholder="+14155550100" value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} /></label>
              <label className="block text-[13px] font-medium">Business account email<input className="field mt-1" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-[13px] font-medium">Line<select className="field mt-1" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })}><option value="twilio">Twilio</option><option value="plivo">Plivo</option><option value="exotel">Exotel</option></select></label>
                <label className="block text-[13px] font-medium">Label<input className="field mt-1" maxLength={60} placeholder="Main line" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></label>
              </div>
              <Button className="w-full" disabled={busy}>{busy ? 'Assigning…' : 'Assign number'}</Button>
            </form>
          </Card>
          {data && (
            <Card className="p-5 text-[13.5px]">
              <p className="font-semibold">Connect the number at the phone provider</p>
              <p className="mt-1 text-mut">Twilio, phone number settings, “A call comes in”: Webhook, HTTP POST.</p>
              <code className="mt-2 block break-all rounded-lg bg-mist px-3 py-2 text-[12.5px]">{data.webhooks.twilioIncoming}</code>
              <p className="mt-3 text-mut">Optional, “Call status changes”:</p>
              <code className="mt-2 block break-all rounded-lg bg-mist px-3 py-2 text-[12.5px]">{data.webhooks.twilioStatus}</code>
              <p className="mt-3 text-mut">Exotel: in the number’s flow, set the Voicebot applet’s dynamic URL to:</p>
              <code className="mt-2 block break-all rounded-lg bg-mist px-3 py-2 text-[12.5px]">{data.webhooks.exotelStreamUrl}</code>
              <p className="mt-3 text-mut">The free tunnel address changes when the server restarts. Update these at the provider when it does.</p>
            </Card>
          )}
        </div>
      </div>
    </Page>
  )
}

/* ---------- call one person personally: one call at a time ---------- */
const LIVE = (c: DialCall | null) => Boolean(c && !c.outcome && (c.status === 'dialing' || c.status === 'in-progress'))
const turnsOf = (c: DialCall | null): { role: string; text: string }[] => { try { return c?.transcript ? JSON.parse(c.transcript) : [] } catch { return [] } }
export function AdminDialPage() {
  useSeo('Call a number', 'Call one person with your agent.')
  const [info, setInfo] = useState<DialInfo | null>(null)
  const [form, setForm] = useState({ phone: '', agent_id: '', provider: '' })
  const [call, setCall] = useState<DialCall | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [ending, setEnding] = useState(false)
  const load = () => adminApi.dialInfo().then((d) => {
    setInfo(d)
    setForm((f) => ({ ...f, agent_id: f.agent_id || d.agents[0]?.id || '', provider: f.provider || d.default || d.providers[0]?.id || '' }))
    if (d.active) setCall(d.active)
  }).catch((e) => setErr(e.message))
  useEffect(() => { void load() }, [])
  // While a call is ringing or talking, refresh its status and transcript every 2 seconds.
  useEffect(() => {
    if (!call || !LIVE(call)) return
    const t = setInterval(() => { void adminApi.dialStatus(call.id).then((c) => { setCall(c); if (!LIVE(c)) void load() }).catch(() => {}) }, 2000)
    return () => clearInterval(t)
  }, [call?.id, call?.status, call?.outcome])
  const live = LIVE(call)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const agent = info?.agents.find((a) => a.id === form.agent_id)
    if (!confirm(`Call ${form.phone} now with ${agent?.name ?? 'your agent'}? This is a real, paid phone call.`)) return
    setBusy(true); setErr('')
    try { setCall(await adminApi.dial({ agent_id: form.agent_id, phone: form.phone.replace(/[\s-]/g, ''), provider: form.provider || undefined })) } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  const endCall = async () => {
    if (!call) return
    setEnding(true); setErr('')
    try { await adminApi.endDial(call.id); setCall(await adminApi.dialStatus(call.id)) } catch (x) { setErr((x as Error).message) } finally { setEnding(false) }
  }
  const turns = turnsOf(call)
  return (
    <Page title="Call a number" lead="Call one person with one of your agents. Only one call runs at a time: the next one can start when this one ends.">
      <ErrorNote msg={err} />
      <div className="grid gap-4 lg:grid-cols-[380px_1fr]">
        <Card className="p-5">
          {info === null ? <p className="text-mut">Loading…</p> : !info.agents.length ? (
            <p className="text-[14px] text-mut">Create an agent in your own account first. <Link to="/app/agents/new" className="font-medium text-ink underline">Create an agent</Link></p>
          ) : !info.providers.length ? (
            <p className="text-[14px] text-mut">No phone provider is set up on the server.</p>
          ) : (
            <form onSubmit={(e) => void submit(e)} className="space-y-4">
              <label className="block text-[13px] font-medium">Phone number
                <input className="field mt-1 text-[16px] tabular-nums" type="tel" required autoComplete="off" placeholder="9876543210 or +919876543210" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} disabled={live} />
                <span className="mt-1 block font-normal text-mut">Numbers without a country code are treated as Indian (+91).</span>
              </label>
              <label className="block text-[13px] font-medium">Agent
                <select className="field mt-1" value={form.agent_id} onChange={(e) => setForm({ ...form, agent_id: e.target.value })} disabled={live}>
                  {info.agents.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.engine === 'gemini' ? 'Gemini' : a.engine === 'cartesia' ? 'Cartesia' : a.engine === 'deepgram' ? 'Deepgram' : 'Sarvam'})</option>)}
                </select>
              </label>
              <label className="block text-[13px] font-medium">Phone line
                <select className="field mt-1" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} disabled={live}>
                  {info.providers.map((p) => <option key={p.id} value={p.id}>{p.label}{p.id === info.default ? ' (default)' : ''}</option>)}
                </select>
              </label>
              <Button className="w-full" disabled={busy || live}><PhoneCall className="size-4" />{live ? 'Call in progress…' : busy ? 'Calling…' : 'Call now'}</Button>
            </form>
          )}
        </Card>

        <Card className="p-5">
          {!call ? <p className="py-10 text-center text-[14px] text-mut">The call you place shows here, with its live transcript.</p> : (
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-[18px] font-semibold tabular-nums">{call.to_number}</p>
                <Pill tone={live ? 'info' : call.status === 'completed' && call.outcome ? outcomeTone(call.outcome) : 'bad'}>{live ? (call.status === 'dialing' ? 'Ringing' : 'Talking') : call.outcome ?? call.status}</Pill>
                <span className="text-[13px] text-mut">{call.agent_name} · {PROVIDER_LABEL[call.provider] ?? call.provider}{call.duration_sec ? ` · ${fmtDur(call.duration_sec)}` : ''}</span>
                {live && <button type="button" onClick={() => void endCall()} disabled={ending}
                  className="ml-auto inline-flex items-center gap-2 rounded-full bg-red-600 px-4 py-2 text-[14px] font-semibold text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:opacity-60">
                  <PhoneOff className="size-4" />{ending ? 'Ending…' : 'End call'}</button>}
                {!live && <Link to={`/admin/calls/${call.id}`} className="ml-auto text-[13.5px] font-medium underline">Open call</Link>}
              </div>
              {call.summary && !live && <p className="mt-3 rounded-xl bg-mist px-4 py-3 text-[14px]">{call.summary}</p>}
              <div className="mt-4 max-h-[420px] space-y-2 overflow-y-auto" aria-live="polite">
                {!turns.length ? <p className="text-[14px] text-mut">{live ? 'Waiting for the person to answer…' : 'No conversation was recorded.'}</p> : turns.map((t, i) => (
                  <p key={i} className={cx('max-w-[85%] rounded-2xl px-3.5 py-2 text-[14px]', t.role === 'agent' ? 'bg-mist' : 'ml-auto bg-ink text-white')}>{t.text}</p>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      {info && info.recent.length > 0 && (
        <Card className="mt-6 overflow-x-auto">
          <p className="border-b border-hair px-5 py-4 font-semibold">Your recent calls</p>
          <table className="w-full min-w-[560px] text-left text-[14px]">
            <tbody>{info.recent.map((c) => (
              <tr key={c.id} className="border-b border-hair last:border-0">
                <td className="px-5 py-3 text-mut">{fmtWhen(c.created_at)}</td>
                <td className="px-5 py-3 font-medium tabular-nums">{c.to_number}</td>
                <td className="px-5 py-3">{c.agent_name}</td>
                <td className="px-5 py-3">{c.outcome ? <Pill tone={outcomeTone(c.outcome)}>{c.outcome}</Pill> : <span className="text-mut">{c.status}</span>}</td>
                <td className="px-5 py-3 text-right"><Link to={`/admin/calls/${c.id}`} className="text-[13px] font-medium underline">Open</Link></td>
              </tr>
            ))}</tbody>
          </table>
        </Card>
      )}
    </Page>
  )
}
