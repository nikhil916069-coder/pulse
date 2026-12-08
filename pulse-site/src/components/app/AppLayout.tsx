import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Bot, CalendarCheck, ChevronsUpDown, ClipboardList, CreditCard, Gauge, Hash, History, Home, IndianRupee, LayoutDashboard, ListChecks, LogOut, Megaphone, Menu, PhoneCall, PhoneIncoming, PhoneOutgoing, Plug, Plus, Settings, ShieldCheck, Users, X } from 'lucide-react'
import { auth } from '../../services/api'
import { app, isPaidUser } from '../../services/app'
import { Logo, cx } from '../ui'

const GROUPS: { title?: string; items: { to: string; label: string; icon: typeof Home; end?: boolean }[] }[] = [
  { items: [{ to: '/app', label: 'Home', icon: Home, end: true }] },
  // Service 1: customers call the business and the AI answers.
  { title: 'Incoming calls', items: [
    { to: '/app/inbound', label: 'Overview', icon: LayoutDashboard, end: true }, { to: '/app/inbound/setup', label: 'Setup', icon: ListChecks },
    { to: '/app/inbound/appointments', label: 'Appointments', icon: CalendarCheck }, { to: '/app/inbound/requests', label: 'Follow-ups', icon: ClipboardList },
    { to: '/app/inbound/calls', label: 'Call history', icon: History },
  ] },
  // Service 2: the AI calls leads and contact lists.
  { title: 'Outgoing calls', items: [
    { to: '/app/outbound', label: 'Overview', icon: LayoutDashboard, end: true }, { to: '/app/leads', label: 'Leads', icon: Users },
    { to: '/app/campaigns', label: 'Campaigns', icon: Megaphone }, { to: '/app/outbound/calls', label: 'Call history', icon: History },
  ] },
  { title: 'AI agents', items: [{ to: '/app/agents', label: 'Your agents', icon: Bot, end: true }, { to: '/app/agents/new', label: 'Create an agent', icon: Plus }] },
  { title: 'Workspace', items: [{ to: '/app/integrations', label: 'Integrations', icon: Plug }, { to: '/app/billing', label: 'Billing', icon: CreditCard }, { to: '/app/settings', label: 'Settings', icon: Settings }] },
]
const ADMIN_GROUP = { title: 'Admin', items: [
  { to: '/admin', label: 'Overview', icon: Gauge, end: true }, { to: '/admin/users', label: 'Users', icon: ShieldCheck },
  { to: '/admin/dial', label: 'Call a number', icon: PhoneOutgoing }, { to: '/admin/bulk', label: 'Bulk calls', icon: Megaphone }, { to: '/admin/leads', label: 'Leads', icon: ListChecks }, { to: '/admin/incoming', label: 'Incoming calls', icon: PhoneIncoming }, { to: '/admin/calls', label: 'All calls', icon: PhoneCall }, { to: '/admin/agents', label: 'All agents', icon: Bot }, { to: '/admin/numbers', label: 'Phone numbers', icon: Hash }, { to: '/admin/costs', label: 'Costs', icon: IndianRupee },
] }

function Sidebar({ onNav }: { onNav?: () => void }) {
  const user = auth.current()
  const nav = useNavigate()
  const [calls, setCalls] = useState<number | null>(null)
  useEffect(() => { void app.metrics('30d').then((m) => setCalls(m.totalCalls)).catch(() => {}) }, [])
  const initials = (user?.business || user?.name || 'P').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
  return (
    <div className="flex h-full flex-col gap-4 px-4 py-5">
      <Link to="/app" onClick={onNav} className="px-1"><Logo /></Link>
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-ink text-[13px] font-semibold text-white">{initials}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold">{user?.business}</p>
          <p className="truncate text-[12.5px] text-mut">{user?.email}</p>
        </div>
        <ChevronsUpDown className="size-4 text-mut" aria-hidden />
      </div>
      <nav className="-mx-1 flex-1 space-y-3 overflow-y-auto px-1 lg:space-y-4" aria-label="App">
        {(user?.role === 'admin' ? [...GROUPS, ADMIN_GROUP] : GROUPS).map((g, i) => (
          <div key={i}>
            {g.title && <p className="mb-1 px-3 text-[12px] font-medium text-mut">{g.title}</p>}
            {g.items.map(({ to, label, icon: I, end }) => (
              <NavLink key={to} to={to} end={end} onClick={onNav}
                className={({ isActive }) => cx('flex items-center gap-3 rounded-xl px-3 py-2 text-[14.5px] transition', isActive ? 'bg-white font-semibold text-ink shadow-[0_1px_2px_rgb(16_25_53/0.08)] ring-1 ring-line' : 'text-ink/75 hover:bg-white/60 hover:text-ink')}>
                <I className="size-[18px]" />{label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="hidden rounded-2xl border border-line bg-white p-4 lg:block">
        <div className="flex items-center justify-between"><p className="text-[12.5px] text-mut">Plan</p><span className="rounded-full bg-mist px-2 py-0.5 text-[12px] font-semibold capitalize">{user?.role === 'admin' ? 'Admin' : user?.subscription ?? 'free'}</span></div>
        <p className="mt-2 font-head text-[26px] font-semibold">{calls ?? '–'}</p>
        <p className="text-[12.5px] text-mut">calls in the last 30 days</p>
        {!isPaidUser(user) && <Link to="/app/billing" className="mt-3 flex h-9 items-center justify-center rounded-lg bg-ink text-[13.5px] font-medium text-white hover:bg-ink-2">Upgrade</Link>}
      </div>
      <button onClick={() => { auth.logout(); nav('/login') }} className="flex items-center gap-3 rounded-xl px-3 py-2 text-[14px] text-mut hover:text-ink"><LogOut className="size-4" />Log out</button>
    </div>
  )
}

const TABS = [['/app', 'Home', Home, true], ['/app/agents', 'Agents', Bot, false], ['/app/inbound', 'Incoming', PhoneIncoming, false], ['/app/outbound', 'Outgoing', PhoneOutgoing, false]] as const
const ADMIN_TABS = [['/admin', 'Overview', Gauge, true], ['/admin/users', 'Users', ShieldCheck, false], ['/admin/calls', 'Calls', PhoneCall, false], ['/admin/costs', 'Costs', IndianRupee, false]] as const

export function AppLayout() {
  const loc = useLocation()
  const [open, setOpen] = useState(false)
  const [, setTick] = useState(0)
  useEffect(() => setOpen(false), [loc.pathname])
  // Plan and role can change on the server (an admin activates a plan): refresh the stored user.
  useEffect(() => { if (app.token()) void app.me().then(() => setTick((n) => n + 1)).catch(() => {}) }, [])
  if (!auth.current() || !app.token()) return <Navigate to={`${loc.pathname.startsWith('/admin') ? '/admin/login' : '/login'}?next=${encodeURIComponent(loc.pathname)}`} replace />
  return (
    <div className="min-h-dvh bg-mist lg:grid lg:grid-cols-[264px_1fr]">
      <aside className="sticky top-0 hidden h-dvh lg:block"><Sidebar /></aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-ink/30" aria-label="Close menu" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[280px] bg-mist shadow-xl">
            <button onClick={() => setOpen(false)} className="absolute right-3 top-5 grid size-9 place-items-center rounded-lg" aria-label="Close menu"><X className="size-5" /></button>
            <Sidebar onNav={() => setOpen(false)} />
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-col lg:py-3 lg:pr-3">
        <header className="flex h-14 items-center gap-3 border-b border-line bg-white px-4 lg:hidden">
          <button onClick={() => setOpen(true)} className="grid size-9 place-items-center rounded-lg" aria-label="Open menu"><Menu className="size-5" /></button>
          <Link to="/app"><Logo /></Link>
          {loc.pathname.startsWith('/admin') && <span className="ml-auto rounded-full bg-ink px-2.5 py-1 text-[11.5px] font-semibold text-white">Admin</span>}
        </header>
        <main id="main" className="min-w-0 flex-1 bg-white pb-20 lg:rounded-[24px] lg:border lg:border-line lg:pb-0">
          <Outlet />
        </main>
        <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" aria-label="Quick">
          {(loc.pathname.startsWith('/admin') ? ADMIN_TABS : TABS).map(([to, label, I, end]) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cx('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', isActive ? 'text-ink' : 'text-mut')}>
              <I className="size-5" />{label}
            </NavLink>
          ))}
          <button onClick={() => setOpen(true)} className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-mut"><Menu className="size-5" />More</button>
        </nav>
      </div>
    </div>
  )
}

/* ---------- shared app building blocks ---------- */
export function Page({ title, lead, actions, children }: { title: string; lead?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-8 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] leading-tight sm:text-[30px]">{title}</h1>
          {lead && <p className="mt-1.5 text-[15px] text-mut">{lead}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <div className="mt-8">{children}</div>
    </div>
  )
}
export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={cx('rounded-2xl border border-line bg-white', className)}>{children}</div>
}
export function Empty({ icon: I, title, text, action }: { icon: typeof Home; title: string; text: string; action?: ReactNode }) {
  return (
    <Card className="flex flex-col items-center px-6 py-14 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-mist"><I className="size-5 text-ink-2" /></span>
      <p className="mt-4 font-semibold">{title}</p>
      <p className="mt-1 max-w-sm text-[14.5px] text-mut">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </Card>
  )
}
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <button className="absolute inset-0 bg-ink/30" aria-label="Close" onClick={onClose} />
      <div className="relative max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:max-w-lg sm:rounded-3xl">
        <div className="mb-5 flex items-center justify-between"><h2 className="text-[20px]">{title}</h2><button onClick={onClose} className="grid size-9 place-items-center rounded-lg hover:bg-mist" aria-label="Close"><X className="size-5" /></button></div>
        {children}
      </div>
    </div>
  )
}
export const ErrorNote = ({ msg }: { msg: string }) => (msg ? <p role="alert" className="rounded-xl bg-bad-soft px-4 py-3 text-[14px] text-bad">{msg}</p> : null)
