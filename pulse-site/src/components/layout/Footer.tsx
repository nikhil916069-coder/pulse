import { Link } from 'react-router-dom'
import { BRAND, INDUSTRIES } from '../../config/site'
import { Logo } from '../ui'

const COLS: { title: string; links: [string, string][] }[] = [
  { title: 'Product', links: [['Platform overview', '/product'], ['AI voice agents', '/voice-agents'], ['Campaigns', '/campaigns'], ['Pricing', '/pricing']] },
  { title: 'Solutions', links: [['Lead qualification', '/product#automations'], ['Appointment booking', '/product#automations'], ['Inbound reception', '/voice-agents'], ['Integrations', '/integrations']] },
  { title: 'Industries', links: INDUSTRIES.slice(0, 3).map((i) => [i.name, `/industries/${i.slug}`] as [string, string]).concat([['All industries', '/industries']]) },
  { title: 'Resources', links: [['Documentation', '/docs'], ['Contact', '/contact'], ['Privacy policy', '/privacy'], ['Terms of service', '/terms']] },
]

const SOCIAL = [
  { label: 'LinkedIn', href: 'https://www.linkedin.com', path: 'M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9.75h4v11H3zm7 0h3.8v1.6h.05c.53-1 1.83-2.05 3.77-2.05 4.03 0 4.78 2.65 4.78 6.1v5.35h-4v-4.75c0-1.13-.02-2.6-1.58-2.6-1.6 0-1.82 1.23-1.82 2.5v4.85h-4z' },
  { label: 'X', href: 'https://x.com', path: 'M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.78zm-1.08 16.2h1.7L7.4 4.73H5.58z' },
  { label: 'YouTube', href: 'https://www.youtube.com', path: 'M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12 31 31 0 0 0 1 16.8a3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8zM9.75 15.02V8.98L15.5 12z' },
]

export function Footer() {
  return (
    <footer className="bg-ink text-white">
      <div className="container-x">
        <div className="grid grid-cols-2 gap-x-6 gap-y-8 py-10 sm:grid-cols-4 sm:py-14 lg:grid-cols-[1.4fr_repeat(4,1fr)]">
          <div className="col-span-2 sm:col-span-4 lg:col-span-1">
            <Logo light />
            <p className="mt-3 max-w-xs text-[14px] text-white/55">AI voice agents that call, answer, qualify and book for growing businesses.</p>
            <a href={`mailto:${BRAND.email}`} className="mt-3 inline-block text-[14px] text-white/80 hover:text-white">{BRAND.email}</a>
            <div className="mt-3 flex gap-2">
              {SOCIAL.map((s) => (
                <a key={s.label} href={s.href} target="_blank" rel="noreferrer" aria-label={s.label} className="grid size-9 place-items-center rounded-lg bg-white/5 text-white/70 hover:bg-white/10 hover:text-white">
                  <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden><path d={s.path} /></svg>
                </a>
              ))}
            </div>
          </div>
          {COLS.map((c) => (
            <div key={c.title}>
              <h3 className="font-sans text-[13px] font-semibold tracking-normal text-white/45">{c.title}</h3>
              <ul className="mt-3 space-y-2">
                {c.links.map(([l, to]) => <li key={l}><Link to={to} className="text-[14px] text-white/80 hover:text-white">{l}</Link></li>)}
              </ul>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 py-5 text-[13px] text-white/45">
          <p>© {new Date().getFullYear()} {BRAND.name}</p>
          <p className="flex gap-5"><Link to="/privacy" className="hover:text-white">Privacy</Link><Link to="/terms" className="hover:text-white">Terms</Link><Link to="/contact" className="hover:text-white">Contact</Link></p>
        </div>
      </div>
    </footer>
  )
}
