import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, Menu, X } from 'lucide-react'
import { NAV, type NavGroup } from '../../config/site'
import { Button, Logo, cx } from '../ui'
import { auth } from '../../services/api'

function Dropdown({ group }: { group: NavGroup }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [])
  return (
    <div
      ref={ref}
      className="relative"
      onMouseEnter={() => { clearTimeout(timer.current); setOpen(true) }}
      onMouseLeave={() => { timer.current = window.setTimeout(() => setOpen(false), 120) }}
    >
      <button className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-[14.5px] font-medium text-ink/80 hover:text-ink" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}>
        {group.label}<ChevronDown className={cx('size-3.5 transition-transform', open && 'rotate-180')} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.15 }}
            className="absolute left-1/2 top-full z-50 w-[340px] -translate-x-1/2 pt-2"
          >
            <div className="rounded-2xl border border-line bg-white p-2 shadow-[0_24px_60px_-20px_rgb(14_16_48/0.28)]">
              {group.items!.map((it) => (
                <Link key={it.label} to={it.to} onClick={() => setOpen(false)} className="block rounded-xl px-3.5 py-3 hover:bg-mist">
                  <span className="block text-[14.5px] font-semibold">{it.label}</span>
                  {it.desc && <span className="mt-0.5 block text-[13px] text-mut">{it.desc}</span>}
                </Link>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

const MOBILE_LINKS = [['Product', '/product'], ['Voice agents', '/voice-agents'], ['Campaigns', '/campaigns'], ['Industries', '/industries'], ['Pricing', '/pricing'], ['Contact', '/contact']] as const

export function Navbar() {
  const [scrolled, setScrolled] = useState(false)
  const [mobile, setMobile] = useState(false)
  const loc = useLocation()
  const signedIn = Boolean(auth.current() && localStorage.getItem('pulse.token'))
  useEffect(() => { setMobile(false) }, [loc.pathname, loc.hash])
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on(); window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  return (
    <header className={cx('sticky top-0 z-40 transition-[background,box-shadow] duration-200', scrolled || mobile ? 'bg-white/90 shadow-[0_1px_0_var(--color-line)] backdrop-blur-xl' : 'bg-white/70 backdrop-blur')}>
      <nav className="container-x flex h-[68px] items-center gap-6" aria-label="Main">
        <Link to="/" aria-label="Pulse home"><Logo /></Link>
        <div className="hidden flex-1 items-center justify-center gap-0.5 lg:flex">
          {NAV.map((g) =>
            g.items ? <Dropdown key={g.label} group={g} /> : (
              <NavLink key={g.label} to={g.to!} className={({ isActive }) => cx('rounded-lg px-3 py-2 text-[14.5px] font-medium hover:text-ink', isActive ? 'text-ink' : 'text-ink/80')}>{g.label}</NavLink>
            ),
          )}
        </div>
        <div className="ml-auto hidden items-center gap-2 lg:flex">
          {signedIn ? <Button to="/app" variant="primary" size="sm">Open dashboard</Button> : <>
            <Link to="/login" className="px-3 py-2 text-[14.5px] font-medium text-ink/80 hover:text-ink">Log in</Link>
            <Button to="/contact?topic=demo" variant="ghost" size="sm">Book a demo</Button>
            <Button to="/signup" variant="primary" size="sm">Start free</Button>
          </>}
        </div>
        <button className="ml-auto grid size-10 place-items-center rounded-lg lg:hidden" onClick={() => setMobile((m) => !m)} aria-label={mobile ? 'Close menu' : 'Open menu'} aria-expanded={mobile}>
          {mobile ? <X /> : <Menu />}
        </button>
      </nav>

      <AnimatePresence>
        {mobile && (
          <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.15 }} className="border-t border-line bg-white shadow-[0_20px_40px_-24px_rgb(16_25_53/0.35)] lg:hidden">
            <div className="container-x py-4">
              <div className="grid grid-cols-2 gap-1">
                {MOBILE_LINKS.map(([label, to]) => (
                  <Link key={to} to={to} className="rounded-xl px-3 py-2.5 text-[15px] font-medium text-ink/85 hover:bg-mist">{label}</Link>
                ))}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 border-t border-hair pt-4">
                {signedIn ? <Button to="/app" className="col-span-2">Open dashboard</Button> : <>
                  <Button to="/login" variant="ghost">Log in</Button>
                  <Button to="/signup">Start free</Button>
                </>}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  )
}
