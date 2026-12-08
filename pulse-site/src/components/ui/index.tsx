import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, Check, Copy } from 'lucide-react'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/* ---------- Logo ---------- */
export function LogoMark({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="9" fill="#101935" />
      <path d="M9 9.5h14a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-7l-4.5 3.5V21.5H9a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3z" fill="none" stroke="#fff" strokeWidth="2" />
      <path d="M12 14v3M16 12.5v6M20 14v3" stroke="#3FD0C2" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}
export function Logo({ light = false, className = '' }: { light?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2.5 font-head text-[21px] font-semibold tracking-[-0.04em]', light ? 'text-white' : 'text-ink', className)}>
      <LogoMark className={cx('size-8', light && 'rounded-[9px] ring-1 ring-white/25')} />
      <span>pulse<span className="text-gold">.</span></span>
    </span>
  )
}

/* ---------- Button ---------- */
type Variant = 'primary' | 'gold' | 'ghost' | 'light' | 'link'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-ink text-white hover:bg-ink-2',
  gold: 'bg-[image:var(--gradient-cta)] text-white shadow-[0_8px_20px_-10px_rgb(75_68_214/0.7)] hover:brightness-110',
  ghost: 'bg-white text-ink ring-1 ring-inset ring-line hover:bg-mist',
  light: 'bg-white/10 text-white ring-1 ring-inset ring-white/20 hover:bg-white/15',
  link: 'text-ink underline-offset-4 hover:underline px-0',
}
const SIZES = { sm: 'h-9 px-3.5 text-[13.5px] rounded-lg', md: 'h-11 px-5 text-[15px] rounded-xl', lg: 'h-12 px-6 text-[15.5px] rounded-xl' }

type BtnBase = { variant?: Variant; size?: keyof typeof SIZES; className?: string; children: ReactNode }
export function Button({ variant = 'primary', size = 'md', className, to, ...rest }: BtnBase & { to?: string } & Omit<ComponentProps<'button'>, 'className' | 'children'>) {
  const cls = cx('inline-flex items-center justify-center gap-2 font-semibold transition-colors disabled:opacity-60 disabled:pointer-events-none whitespace-nowrap', VARIANTS[variant], variant !== 'link' && SIZES[size], className)
  if (to) {
    if (to.startsWith('http') || to.startsWith('mailto:')) return <a href={to} className={cls}>{rest.children}</a>
    return <Link to={to} className={cls}>{rest.children}</Link>
  }
  return <button className={cls} {...rest} />
}

/* ---------- Section heading ---------- */
export function SectionHead({ title, lead, align = 'left', light = false, className = '', id }: { title: ReactNode; lead?: ReactNode; align?: 'left' | 'center'; light?: boolean; className?: string; id?: string }) {
  return (
    <div className={cx('max-w-2xl', align === 'center' && 'mx-auto text-center', className)}>
      <h2 id={id} className={cx('text-[clamp(30px,4vw,46px)] font-bold leading-[1.05]', light ? 'text-white' : 'text-ink')}>{title}</h2>
      {lead && <p className={cx('mt-4 text-[17px] leading-relaxed', light ? 'text-white/65' : 'text-mut')}>{lead}</p>}
    </div>
  )
}

/* ---------- Status pill ---------- */
const TONE = { ok: 'bg-ok-soft text-ok', warn: 'bg-warn-soft text-warn', bad: 'bg-bad-soft text-bad', info: 'bg-ink/5 text-ink-2', mute: 'bg-hair text-mut', gold: 'bg-gold-soft text-[#3A33B8]' }
export type Tone = keyof typeof TONE
export function Pill({ tone = 'mute', children, dot = true, className = '' }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold', TONE[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}
export const outcomeTone = (o: string): Tone => (/Booked|Resolved/.test(o) ? 'ok' : /Qualified|Running|Transferred/.test(o) ? 'info' : /Callback|Paused|Scheduled|Unresolved/.test(o) ? 'warn' : /Not|Complaint/.test(o) ? 'bad' : 'mute')

/* ---------- Waveform ---------- */
export function Waveform({ active = true, bars = 28, className = '', color = 'bg-gold' }: { active?: boolean; bars?: number; className?: string; color?: string }) {
  return (
    <div className={cx('flex h-10 items-center gap-[3px]', className)} aria-hidden>
      {Array.from({ length: bars }, (_, i) => (
        <span
          key={i}
          className={cx('w-[3px] origin-center rounded-full transition-all', color, active ? 'animate-wave' : 'opacity-30')}
          style={{ height: `${30 + ((i * 37) % 70)}%`, animationDelay: `${(i % 7) * 0.09}s`, transform: active ? undefined : 'scaleY(.25)' }}
        />
      ))}
    </div>
  )
}

/* ---------- Live dot ---------- */
export function LiveDot({ className = '' }: { className?: string }) {
  return <span className={cx('inline-block size-2 rounded-full bg-ok animate-ping-soft', className)} aria-hidden />
}

/* ---------- Accordion ---------- */
export function Accordion({ items }: { items: { q: string; a: ReactNode }[] }) {
  const [open, setOpen] = useState<number | null>(0)
  return (
    <div className="divide-y divide-line border-y border-line">
      {items.map((it, i) => {
        const isOpen = open === i
        return (
          <div key={it.q}>
            <h3 className="font-sans text-base tracking-normal">
              <button
                className="flex w-full items-center justify-between gap-6 py-5 text-left text-[16.5px] font-semibold"
                aria-expanded={isOpen}
                aria-controls={`faq-${i}`}
                onClick={() => setOpen(isOpen ? null : i)}
              >
                {it.q}
                <ChevronDown className={cx('size-5 shrink-0 text-mut transition-transform', isOpen && 'rotate-180')} />
              </button>
            </h3>
            <div id={`faq-${i}`} role="region" hidden={!isOpen} className="max-w-3xl pb-5 text-mut leading-relaxed">{it.a}</div>
          </div>
        )
      })}
    </div>
  )
}

/* ---------- Code block with tiny highlighter ---------- */
const KW = /\b(const|let|await|async|import|from|return|def|if|else|for|in|print|True|False|None|new|function)\b/g
function highlight(src: string) {
  const esc = src.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return esc
    .split('\n')
    .map((line) => {
      const ci = line.search(/(\/\/|#)(?=[^"']*$)/)
      const code = ci >= 0 ? line.slice(0, ci) : line
      const comment = ci >= 0 ? `<span class="text-white/35">${line.slice(ci)}</span>` : ''
      const out = code
        .replace(/("[^"]*"|'[^']*'|`[^`]*`)/g, '<span class="text-[#9FE0B4]">$1</span>')
        .replace(KW, '<span class="text-[#B9B5FF]">$1</span>')
        .replace(/\b(\d+)\b/g, '<span class="text-[#9DB4FF]">$1</span>')
      return out + comment
    })
    .join('\n')
}
export function CodeBlock({ code, label, className = '' }: { code: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => { if (copied) { const t = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(t) } }, [copied])
  return (
    <div className={cx('overflow-hidden rounded-2xl bg-ink-3 text-white ring-1 ring-white/10', className)}>
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5 text-[12.5px] text-white/55">
        <span>{label}</span>
        <button onClick={() => { navigator.clipboard?.writeText(code); setCopied(true) }} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 hover:bg-white/10 hover:text-white" aria-label="Copy code">
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}{copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-[1.7]"><code dangerouslySetInnerHTML={{ __html: highlight(code) }} /></pre>
    </div>
  )
}

/* ---------- Simulation badge ---------- */
export function SimBadge({ className = '', light = false }: { className?: string; light?: boolean }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11.5px] font-semibold', light ? 'bg-white/10 text-white/70' : 'bg-hair text-mut', className)}>
      Simulated preview
    </span>
  )
}

/* ---------- Page hero for inner pages ---------- */
export function PageHero({ title, lead, children }: { title: ReactNode; lead?: ReactNode; children?: ReactNode }) {
  return (
    <section className="border-b border-line bg-mist">
      <div className="container-x py-16 sm:py-20">
        <h1 className="max-w-3xl text-[clamp(36px,5.2vw,60px)] font-extrabold leading-[1.02]">{title}</h1>
        {lead && <p className="mt-5 max-w-2xl text-lg leading-relaxed text-mut">{lead}</p>}
        {children && <div className="mt-8">{children}</div>}
      </div>
    </section>
  )
}
