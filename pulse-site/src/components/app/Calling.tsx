// Phone calling pieces shared by Agents, Leads and Campaigns: the phone line picker (Twilio / Exotel)
// and a live status card that follows a call from ringing to its result.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PhoneCall, PhoneOff } from 'lucide-react'
import { app, type CallDetail, type CallingProviders } from '../../services/app'
import { Pill, cx, outcomeTone } from '../ui'

let cache: Promise<CallingProviders> | null = null
const loadProviders = () => (cache ??= app.callingProviders().catch((e) => { cache = null; throw e }))

/** Which phone line places the call. Shows only lines that are set up; hidden when there is one or none. */
export function useProviders() {
  const [data, setData] = useState<CallingProviders | null>(null)
  const [pick, setPick] = useState('')
  useEffect(() => { void loadProviders().then((d) => { setData(d); setPick(d.default ?? '') }).catch(() => {}) }, [])
  const ready = data?.providers.filter((p) => p.ready) ?? []
  return { ready, pick, setPick, none: data !== null && ready.length === 0 }
}

export function ProviderPicker({ p }: { p: ReturnType<typeof useProviders> }) {
  if (p.none) return <p className="text-[13px] text-mut">No phone line is connected yet, so calls run as a simulation.</p>
  if (p.ready.length < 2) return p.ready[0] ? <p className="text-[13px] text-mut">Calls go out through {p.ready[0].label}.</p> : null
  return (
    <div role="radiogroup" aria-label="Phone line" className="flex flex-wrap gap-2">
      {p.ready.map((x) => (
        <button key={x.id} type="button" role="radio" aria-checked={p.pick === x.id} onClick={() => p.setPick(x.id)} title={x.about}
          className={cx('rounded-xl border px-3 py-2 text-left text-[13.5px] transition-colors', p.pick === x.id ? 'border-ink bg-ink text-white' : 'border-line bg-white hover:border-ink/30')}>
          <span className="block font-semibold">{x.label}</span>
          <span className={cx('block text-[12px]', p.pick === x.id ? 'text-white/70' : 'text-mut')}>{x.about}</span>
        </button>
      ))}
    </div>
  )
}

const STEP: Record<string, string> = { dialing: 'Ringing', 'in-progress': 'Talking now', completed: 'Call ended', busy: 'Line busy', 'no-answer': 'No answer', failed: 'Could not connect', canceled: 'Cancelled' }

/** Follows one call: ringing → talking (live transcript) → result. Polls every 2 seconds until the result is in (15 minutes at most). */
export function LiveCall({ id, onClose }: { id: string; onClose?: () => void }) {
  const [c, setC] = useState<CallDetail | null>(null)
  useEffect(() => {
    let stop = false, timer = 0
    const until = Date.now() + 15 * 60_000 // stop following after 15 minutes; the Calls page has the result
    const tick = async () => {
      try { const d = await app.call(id); if (stop) return; setC(d); if (d.outcome) return } catch { /* try again */ }
      if (!stop && Date.now() < until) timer = window.setTimeout(tick, 2000)
    }
    void tick()
    return () => { stop = true; clearTimeout(timer) }
  }, [id])
  const live = c && !c.outcome
  const last = c?.transcript.slice(-3) ?? []
  return (
    <div className="rounded-2xl border border-line bg-white p-4" aria-live="polite">
      <div className="flex items-center gap-3">
        <span className={cx('grid size-9 shrink-0 place-items-center rounded-full', live ? 'bg-ok-soft text-ok' : 'bg-mist text-mut')}>
          {live ? <PhoneCall className="size-4 animate-pulse" /> : <PhoneOff className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{c ? STEP[c.status] ?? c.status : 'Placing the call'}{c ? ` · ${c.to_number}` : ''}</p>
          <p className="text-[12.5px] text-mut">{c ? `${c.provider === 'simulation' ? 'Simulation' : c.provider[0].toUpperCase() + c.provider.slice(1)}${c.duration_sec ? ` · ${c.duration_sec}s` : ''}` : 'One moment'}</p>
        </div>
        {c?.outcome && <Pill tone={outcomeTone(c.outcome)}>{c.outcome}</Pill>}
      </div>
      {last.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-[13.5px]">
          {last.map((t, i) => <li key={i}><span className="font-semibold">{t.role === 'agent' ? 'Agent' : 'Caller'}:</span> {t.text}</li>)}
        </ul>
      )}
      {c?.outcome && c.summary && <p className="mt-3 text-[13.5px] text-mut">{c.summary}</p>}
      <div className="mt-3 flex gap-4 text-[13.5px]">
        <Link to={`/app/calls/${id}`} className="font-semibold underline underline-offset-4">Open call</Link>
        {onClose && c?.outcome && <button type="button" onClick={onClose} className="text-mut hover:text-ink">Close</button>}
      </div>
    </div>
  )
}
