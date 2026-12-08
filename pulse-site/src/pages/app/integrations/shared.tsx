// Shared pieces of the Integration Hub: status labels, the connection bar (test, reconnect, disconnect) and activity history.
import { useEffect, useState, type ReactNode } from 'react'
import { CheckCircle2, RefreshCw } from 'lucide-react'
import { hub, type Integration, type Provider, type Status, type SyncLog } from '../../../services/integrations'
import { fmtWhen } from '../../../services/app'
import { Card } from '../../../components/app/AppLayout'
import { Button, Pill, cx, type Tone } from '../../../components/ui'

export const STATUS: Record<Status | 'unavailable', [string, Tone]> = {
  connected: ['Connected', 'ok'], disconnected: ['Not connected', 'mute'], expired: ['Connection expired', 'warn'], error: ['Error', 'bad'], syncing: ['Syncing', 'info'], unavailable: ['Needs setup', 'mute'],
}
export const NAMES: Record<Provider, string> = { google_sheets: 'Google Sheets', google_calendar: 'Google Calendar', whatsapp: 'WhatsApp Business', hubspot: 'HubSpot', salesforce: 'Salesforce', crm_rest: 'Custom CRM' }
export const statusOf = (i: Integration | undefined) => (!i ? 'disconnected' : !i.available && i.status === 'disconnected' ? 'unavailable' : i.status)
export const isLive = (i: Integration | undefined) => i?.status === 'connected' || i?.status === 'syncing'
export const StatusPill = ({ i }: { i: Integration | undefined }) => { const [l, t] = STATUS[statusOf(i)]; return <Pill tone={t}>{l}</Pill> }
export const when = (s: string | null) => (s ? fmtWhen(s) : 'Never')

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-xl bg-mist motion-reduce:animate-none', className)} aria-hidden />
}
export function Section({ title, lead, children, actions }: { title: string; lead?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="font-semibold">{title}</h2>{lead && <p className="mt-0.5 text-[13.5px] text-mut">{lead}</p>}</div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <div className="mt-4">{children}</div>
    </Card>
  )
}
export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cx('flex items-start gap-3', disabled ? 'opacity-60' : 'cursor-pointer')}>
      <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cx('relative mt-0.5 h-6 w-10 shrink-0 rounded-full transition-colors', checked ? 'bg-ink' : 'bg-line')}>
        <span className={cx('absolute top-0.5 size-5 rounded-full bg-white shadow transition-[left]', checked ? 'left-[18px]' : 'left-0.5')} />
      </button>
      <span className="min-w-0"><span className="block text-[14px] font-medium">{label}</span>{hint && <span className="block text-[13px] text-mut">{hint}</span>}</span>
    </label>
  )
}
export function Note({ tone = 'mute', children }: { tone?: 'mute' | 'ok' | 'bad' | 'warn'; children: ReactNode }) {
  const c = { mute: 'bg-mist text-ink/80', ok: 'bg-ok-soft text-ok', bad: 'bg-bad-soft text-bad', warn: 'bg-warn-soft text-warn' }[tone]
  return <p role={tone === 'bad' ? 'alert' : 'status'} className={cx('rounded-xl px-4 py-3 text-[14px]', c)}>{children}</p>
}
/** A value the user copies into another service (callback URL, verify token). */
export function CopyField({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false)
  return (
    <div>
      <p className="text-[13px] font-medium">{label}</p>
      <div className="mt-1 flex gap-2">
        <input readOnly className="field font-mono text-[13px]" value={value} onFocus={(e) => e.currentTarget.select()} aria-label={label} />
        <Button size="sm" variant="ghost" className="h-11 shrink-0" onClick={() => { void navigator.clipboard?.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500) }}>{done ? 'Copied' : 'Copy'}</Button>
      </div>
    </div>
  )
}
/** Shown once after creating an API key or webhook secret. */
export function SecretOnce({ title, value, onDone }: { title: string; value: string; onDone: () => void }) {
  return (
    <div className="rounded-xl border border-ok/40 bg-ok-soft p-4">
      <p className="font-semibold text-ok">{title}</p>
      <p className="mt-1 text-[13.5px] text-ink/80">Copy it now and store it somewhere safe. For your security it will not be shown again.</p>
      <div className="mt-3"><CopyField label="Secret" value={value} /></div>
      <Button size="sm" className="mt-3" onClick={onDone}>I have saved it</Button>
    </div>
  )
}

/** Status, account and the actions every integration has: test, reconnect, disconnect. */
export function ConnectionBar({ i, onChanged, onReconnect, children }: { i: Integration; onChanged: () => void; onReconnect?: () => void; children?: ReactNode }) {
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null)
  const live = isLive(i)
  const test = async () => {
    setBusy('test'); setMsg(null)
    try { const r = await hub.test(i.provider); setMsg({ tone: 'ok', text: r.message }) } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }) } finally { setBusy(''); onChanged() }
  }
  const disconnect = async () => {
    if (!confirm(`Disconnect ${NAMES[i.provider]}? Automations using it stop until you connect again. Your settings are kept.`)) return
    setBusy('off'); setMsg(null)
    try { await hub.disconnect(i.provider); onChanged() } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }) } finally { setBusy('') }
  }
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><StatusPill i={i} />{i.account && <span className="truncate text-[14px] font-medium">{i.account}</span>}</div>
          <p className="mt-1 text-[13px] text-mut">Last successful sync: {when(i.last_sync_at)}{i.connected_at && live ? ` · Connected since ${when(i.connected_at)}` : ''}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {i.status !== 'disconnected' && <Button size="sm" variant="ghost" onClick={() => void test()} disabled={!!busy}>{busy === 'test' ? <RefreshCw className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}Test connection</Button>}
          {i.status !== 'disconnected' && onReconnect && <Button size="sm" variant="ghost" onClick={onReconnect} disabled={!!busy}>Reconnect</Button>}
          {i.status !== 'disconnected' && <Button size="sm" variant="ghost" className="text-bad" onClick={() => void disconnect()} disabled={!!busy}>Disconnect</Button>}
        </div>
      </div>
      {i.last_error && i.status !== 'connected' && <div className="mt-3"><Note tone={i.status === 'expired' ? 'warn' : 'bad'}>{i.last_error}{i.status === 'expired' ? ' Reconnect to continue.' : ''}</Note></div>}
      {msg && <div className="mt-3"><Note tone={msg.tone}>{msg.text}</Note></div>}
      {children}
    </Card>
  )
}

const TYPE_LABEL: Record<string, string> = {
  connect: 'Connected', disconnect: 'Disconnected', test: 'Connection test', import: 'Import', 'auto-import': 'Automatic import', export: 'Export', 'auto-export': 'Automatic export',
  availability: 'Availability check', 'event-created': 'Calendar event created', 'event-rescheduled': 'Calendar event moved', 'event-cancelled': 'Calendar event removed', message: 'Message', 'push-lead': 'Lead sent to CRM',
}
export function ActivityLog({ provider, refresh }: { provider: Provider; refresh?: number }) {
  const [rows, setRows] = useState<SyncLog[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { setErr(''); void hub.logs(provider).then(setRows).catch((e) => setErr(e.message)) }, [provider, refresh])
  return (
    <Section title="Activity" lead="Connections, imports, exports and automations for this integration, newest first.">
      {err ? <Note tone="bad">{err}</Note> : rows === null ? <div className="space-y-2"><Skeleton className="h-10" /><Skeleton className="h-10" /></div> : !rows.length ? (
        <p className="text-[14px] text-mut">Nothing yet. Activity shows here once you connect and sync.</p>
      ) : (
        <ul className="divide-y divide-hair">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-2.5 text-[14px]">
              <span className="w-28 shrink-0 text-[13px] text-mut">{fmtWhen(r.created_at)}</span>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{TYPE_LABEL[r.sync_type] ?? r.sync_type}</span>
                {(r.records_processed > 0 || r.records_failed > 0) && <span className="text-mut"> · {r.records_processed} done{r.records_failed ? `, ${r.records_failed} failed` : ''}</span>}
                {r.error_message && <span className="block text-[13px] text-bad">{r.error_message}</span>}
              </span>
              <Pill tone={r.status === 'success' ? 'ok' : r.status === 'partial' ? 'warn' : 'bad'}>{r.status === 'success' ? 'Done' : r.status === 'partial' ? 'Partly done' : 'Failed'}</Pill>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
