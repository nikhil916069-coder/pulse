// Webhooks, API keys and the API reference. Only for the signed-in user; nothing here is on the public site.
import { useEffect, useState, type FormEvent } from 'react'
import { hub, type ApiKey, type Delivery, type Usage, type Webhook } from '../../../services/integrations'
import { fmtWhen } from '../../../services/app'
import { Button, Pill, cx } from '../../../components/ui'
import { Note, SecretOnce, Section, Skeleton, Toggle } from './shared'

const err = (e: unknown) => (e as Error).message
const PERM_LABEL: Record<string, string> = { 'calls:read': 'Read calls', 'calls:write': 'Start calls', 'leads:read': 'Read leads', 'leads:write': 'Add and edit leads', 'appointments:read': 'Read appointments' }
const DELIVERY_TONE = { delivered: 'ok', failed: 'bad', retrying: 'warn', pending: 'info' } as const

export function DeveloperPanel() {
  const [tab, setTab] = useState<'webhooks' | 'keys' | 'docs'>('webhooks')
  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto" role="tablist" aria-label="Developer tools">
        {([['webhooks', 'Webhooks'], ['keys', 'API keys'], ['docs', 'API reference']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cx('shrink-0 rounded-full border px-4 py-1.5 text-[14px] font-medium', tab === k ? 'border-ink bg-ink text-white' : 'border-line bg-white hover:border-ink/30')}>{l}</button>
        ))}
      </div>
      {tab === 'webhooks' ? <Webhooks /> : tab === 'keys' ? <Keys /> : <Reference />}
    </div>
  )
}

/* ================= Webhooks ================= */
function Webhooks() {
  const [data, setData] = useState<{ webhooks: Webhook[]; events: string[] } | null>(null)
  const [e, setE] = useState('')
  const [adding, setAdding] = useState(false)
  const [secret, setSecret] = useState<{ title: string; value: string } | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const load = () => void hub.webhooks().then(setData).catch((x) => setE(err(x)))
  useEffect(load, [])
  if (e) return <Note tone="bad">{e}</Note>
  if (!data) return <Skeleton className="h-48" />
  return (
    <div className="space-y-4">
      {secret && <SecretOnce title={secret.title} value={secret.value} onDone={() => setSecret(null)} />}
      <Section title="Webhooks" lead="Pulse sends a signed POST to your address when something happens. Failed deliveries are retried after 1, 5, 30, 120 and 360 minutes."
        actions={!adding && data.webhooks.length < 10 ? <Button size="sm" onClick={() => setAdding(true)}>Add webhook</Button> : undefined}>
        {adding && <WebhookForm events={data.events} onCancel={() => setAdding(false)} onSaved={(w) => { setAdding(false); if (w.secret) setSecret({ title: 'Webhook created. This is its signing secret.', value: w.secret }); load() }} />}
        {!data.webhooks.length && !adding ? <p className="text-[14px] text-mut">No webhooks yet. Add one to send call, lead and appointment events to your own system.</p> : (
          <ul className="divide-y divide-hair">
            {data.webhooks.map((w) => <WebhookRow key={w.id} w={w} events={data.events} open={open === w.id} onToggle={() => setOpen(open === w.id ? null : w.id)} onChanged={load} onSecret={(v) => setSecret({ title: 'New signing secret. The old one stopped working.', value: v })} />)}
          </ul>
        )}
      </Section>
      <Deliveries />
    </div>
  )
}

function EventPicker({ events, value, onChange }: { events: string[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Events">
      {events.filter((x) => x !== 'webhook.test').map((ev) => { const on = value.includes(ev); return <button key={ev} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== ev) : [...value, ev])} className={cx('rounded-full border px-3 py-1 font-mono text-[12.5px]', on ? 'border-ink bg-ink text-white' : 'border-line hover:border-ink/30')}>{ev}</button> })}
    </div>
  )
}

function WebhookForm({ events, initial, onCancel, onSaved }: { events: string[]; initial?: Webhook; onCancel: () => void; onSaved: (w: Webhook) => void }) {
  const [f, setF] = useState({ url: initial?.url ?? '', description: initial?.description ?? '', events: initial?.events ?? ['call.completed'] })
  const [busy, setBusy] = useState(false)
  const [e, setE] = useState('')
  const submit = async (ev: FormEvent) => {
    ev.preventDefault(); setBusy(true); setE('')
    try { onSaved(initial ? await hub.updateWebhook(initial.id, f) : await hub.createWebhook(f)) } catch (x) { setE(err(x)) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="mb-4 space-y-3 rounded-xl border border-line p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-[13px] font-medium">Address (https)<input className="field mt-1 font-mono text-[13.5px]" type="url" required placeholder="https://example.com/pulse-events" value={f.url} onChange={(x) => setF({ ...f, url: x.target.value.trim() })} /></label>
        <label className="text-[13px] font-medium">Description<input className="field mt-1" maxLength={120} placeholder="What this is for" value={f.description} onChange={(x) => setF({ ...f, description: x.target.value })} /></label>
      </div>
      <div><p className="mb-1.5 text-[13px] font-medium">Events to send</p><EventPicker events={events} value={f.events} onChange={(v) => setF({ ...f, events: v })} /></div>
      <div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy || !f.events.length}>{busy ? 'Saving…' : initial ? 'Save webhook' : 'Create webhook'}</Button><Button size="sm" variant="ghost" type="button" onClick={onCancel}>Cancel</Button></div>
      <p className="text-[13px] text-mut">Addresses on private networks (localhost, 10.x, 192.168.x and similar) are refused.</p>
      {e && <Note tone="bad">{e}</Note>}
    </form>
  )
}

function WebhookRow({ w, events, open, onToggle, onChanged, onSecret }: { w: Webhook; events: string[]; open: boolean; onToggle: () => void; onChanged: () => void; onSecret: (v: string) => void }) {
  const [edit, setEdit] = useState(false)
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null)
  const run = async (what: string, fn: () => Promise<void>) => { setBusy(what); setNote(null); try { await fn() } catch (x) { setNote({ tone: 'bad', text: err(x) }) } finally { setBusy('') } }
  const test = () => run('test', async () => { const r = await hub.testWebhook(w.id); setNote(r.delivery_status === 'delivered' ? { tone: 'ok', text: `Delivered: your server answered ${r.response_status} in ${r.duration_ms} ms.` } : { tone: 'bad', text: r.error ?? `Your server answered ${r.response_status}.` }) })
  const rotate = () => { if (confirm('Make a new signing secret? The current one stops working immediately.')) void run('rotate', async () => { const r = await hub.rotateWebhook(w.id); onSecret(r.secret); onChanged() }) }
  const remove = () => { if (confirm(`Delete the webhook to ${w.url}? Its delivery history is deleted too.`)) void run('delete', async () => { await hub.deleteWebhook(w.id); onChanged() }) }
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={onToggle} className="min-w-0 flex-1 text-left" aria-expanded={open}>
          <span className="block truncate font-mono text-[13.5px] font-medium">{w.url}</span>
          <span className="block text-[13px] text-mut">{w.description || 'No description'} · {w.events.length} events · secret ends in {w.secret_hint}</span>
        </button>
        <Toggle label={w.active ? 'On' : 'Off'} checked={w.active} disabled={!!busy} onChange={(v) => void run('active', async () => { await hub.updateWebhook(w.id, { active: v }); onChanged() })} />
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={() => void test()} disabled={!!busy}>{busy === 'test' ? 'Sending…' : 'Send test event'}</Button>
            <Button size="sm" variant="ghost" onClick={() => setEdit((v) => !v)}>Edit</Button>
            <Button size="sm" variant="ghost" onClick={rotate} disabled={!!busy}>New secret</Button>
            <Button size="sm" variant="ghost" className="text-bad" onClick={remove} disabled={!!busy}>Delete</Button>
          </div>
          {note && <Note tone={note.tone}>{note.text}</Note>}
          {edit && <WebhookForm events={events} initial={w} onCancel={() => setEdit(false)} onSaved={() => { setEdit(false); onChanged() }} />}
          <Deliveries webhookId={w.id} compact />
        </div>
      )}
    </li>
  )
}

function Deliveries({ webhookId, compact }: { webhookId?: string; compact?: boolean }) {
  const [rows, setRows] = useState<Delivery[] | null>(null)
  const [e, setE] = useState('')
  const load = () => void hub.deliveries(webhookId).then(setRows).catch((x) => setE(err(x)))
  useEffect(load, [webhookId])
  const body = e ? <Note tone="bad">{e}</Note> : rows === null ? <Skeleton className="h-20" /> : !rows.length ? <p className="text-[14px] text-mut">No deliveries yet.</p> : (
    <ul className="divide-y divide-hair">
      {rows.slice(0, compact ? 8 : 50).map((d) => (
        <li key={d.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-2 text-[14px]">
          <span className="w-28 shrink-0 text-[13px] text-mut">{fmtWhen(d.created_at)}</span>
          <span className="min-w-0 flex-1"><span className="font-mono text-[13px]">{d.event_name}</span>{!compact && <span className="block truncate text-[13px] text-mut">{d.url}</span>}
            <span className="block text-[13px] text-mut">{d.response_status ? `HTTP ${d.response_status}` : 'No answer'}{d.duration_ms != null ? ` · ${d.duration_ms} ms` : ''} · attempt {d.attempt_count}{d.delivery_status === 'retrying' && d.next_attempt_at ? ` · next try ${fmtWhen(new Date(d.next_attempt_at).toISOString())}` : ''}</span>
            {d.error && <span className="block text-[13px] text-bad">{d.error}</span>}</span>
          <Pill tone={DELIVERY_TONE[d.delivery_status]}>{d.delivery_status[0].toUpperCase() + d.delivery_status.slice(1)}</Pill>
          {(d.delivery_status === 'failed' || d.delivery_status === 'retrying') && <Button size="sm" variant="ghost" onClick={() => void hub.retryDelivery(d.id).then(load).catch((x) => setE(err(x)))}>Retry now</Button>}
        </li>
      ))}
    </ul>
  )
  if (compact) return <div className="rounded-xl border border-line p-3"><div className="mb-1 flex items-center justify-between"><p className="text-[13px] font-medium">Recent deliveries</p><Button size="sm" variant="link" onClick={load}>Refresh</Button></div>{body}</div>
  return <Section title="Delivery log" lead="Every attempt for the last 30 days. Payloads are kept so you can resend them." actions={<Button size="sm" variant="ghost" onClick={load}>Refresh</Button>}>{body}</Section>
}

/* ================= API keys ================= */
function Keys() {
  const [data, setData] = useState<{ keys: ApiKey[]; permissions: string[]; rate_limit_per_minute: number; base_url: string } | null>(null)
  const [usage, setUsage] = useState<Usage | null>(null)
  const [e, setE] = useState('')
  const [form, setForm] = useState<{ name: string; permissions: string[]; expires_days: number | null } | null>(null)
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => { void hub.keys().then(setData).catch((x) => setE(err(x))); void hub.usage().then(setUsage).catch(() => {}) }
  useEffect(load, [])
  if (e && !data) return <Note tone="bad">{e}</Note>
  if (!data) return <Skeleton className="h-48" />
  const create = async (ev: FormEvent) => {
    ev.preventDefault(); if (!form) return
    setBusy(true); setE('')
    try { const r = await hub.createKey(form); setSecret(r.key); setForm(null); load() } catch (x) { setE(err(x)) } finally { setBusy(false) }
  }
  const revoke = (k: ApiKey) => { if (confirm(`Revoke "${k.key_name}"? Anything using it stops working immediately. This cannot be undone.`)) void hub.revokeKey(k.id).then(load).catch((x) => setE(err(x))) }
  const active = data.keys.filter((k) => !k.revoked_at)
  return (
    <div className="space-y-4">
      {secret && <SecretOnce title="API key created" value={secret} onDone={() => setSecret('')} />}
      <Section title="API keys" lead={`Each key can only do what you allow. Pulse stores a fingerprint of the key, not the key itself. Limit: ${data.rate_limit_per_minute} requests a minute per key.`}
        actions={!form && active.length < 10 ? <Button size="sm" onClick={() => setForm({ name: '', permissions: ['calls:read'], expires_days: 90 })}>Create key</Button> : undefined}>
        {form && (
          <form onSubmit={create} className="mb-4 space-y-3 rounded-xl border border-line p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-[13px] font-medium">Name<input className="field mt-1" required maxLength={60} placeholder="For example: Website form" value={form.name} onChange={(x) => setForm({ ...form, name: x.target.value })} /></label>
              <label className="text-[13px] font-medium">Expires
                <select className="field mt-1" value={form.expires_days ?? ''} onChange={(x) => setForm({ ...form, expires_days: x.target.value ? Number(x.target.value) : null })}>{[30, 90, 180, 365].map((d) => <option key={d} value={d}>In {d} days</option>)}<option value="">Never</option></select>
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {data.permissions.map((p) => <Toggle key={p} label={PERM_LABEL[p] ?? p} hint={p} checked={form.permissions.includes(p)} onChange={(v) => setForm({ ...form, permissions: v ? [...form.permissions, p] : form.permissions.filter((x) => x !== p) })} />)}
            </div>
            {form.permissions.includes('calls:write') && <Note tone="warn">Start calls lets this key place real, paid phone calls from your account.</Note>}
            <div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy || !form.permissions.length}>{busy ? 'Creating…' : 'Create key'}</Button><Button size="sm" variant="ghost" type="button" onClick={() => setForm(null)}>Cancel</Button></div>
          </form>
        )}
        {e && <div className="mb-3"><Note tone="bad">{e}</Note></div>}
        {!data.keys.length ? <p className="text-[14px] text-mut">No API keys yet.</p> : (
          <ul className="divide-y divide-hair">
            {data.keys.map((k) => {
              const expired = k.expires_at && new Date(k.expires_at) < new Date()
              return (
                <li key={k.id} className={cx('flex flex-wrap items-center gap-x-4 gap-y-1 py-3', k.revoked_at && 'opacity-60')}>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{k.key_name} <span className="font-mono text-[13px] text-mut">{k.key_prefix}…</span></span>
                    <span className="block text-[13px] text-mut">{k.permissions.map((p) => PERM_LABEL[p] ?? p).join(', ')}</span>
                    <span className="block text-[13px] text-mut">Created {fmtWhen(k.created_at)} · Last used {k.last_used_at ? fmtWhen(k.last_used_at) : 'never'}{k.expires_at ? ` · ${expired ? 'Expired' : 'Expires'} ${fmtWhen(k.expires_at)}` : ''}</span>
                  </span>
                  {k.revoked_at ? <Pill tone="mute">Revoked</Pill> : expired ? <Pill tone="warn">Expired</Pill> : <><Pill tone="ok">Active</Pill><Button size="sm" variant="ghost" className="text-bad" onClick={() => revoke(k)}>Revoke</Button></>}
                </li>
              )
            })}
          </ul>
        )}
      </Section>
      <Section title="Usage" lead={usage ? `${usage.today} requests today · ${usage.month} in the last 30 days` : undefined}>
        {!usage ? <Skeleton className="h-20" /> : !usage.recent.length ? <p className="text-[14px] text-mut">No requests yet.</p> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left text-[13.5px]">
            <thead className="text-mut"><tr><th className="py-1.5 font-medium">When</th><th className="font-medium">Key</th><th className="font-medium">Request</th><th className="font-medium">Result</th><th className="font-medium">Time</th></tr></thead>
            <tbody>{usage.recent.map((r, n) => <tr key={n} className="border-t border-hair"><td className="py-1.5 text-mut">{fmtWhen(r.created_at)}</td><td>{r.key_name ?? '—'}</td><td className="font-mono text-[12.5px]">{r.method} {r.path}</td><td><Pill tone={r.status < 300 ? 'ok' : r.status === 429 ? 'warn' : 'bad'}>{r.status}</Pill></td><td className="text-mut">{r.duration_ms} ms</td></tr>)}</tbody>
          </table></div>
        )}
      </Section>
    </div>
  )
}

/* ================= Reference ================= */
const Code = ({ children }: { children: string }) => <pre className="overflow-x-auto rounded-xl bg-ink p-4 font-mono text-[12.5px] leading-relaxed text-white/90"><code>{children}</code></pre>
function Reference() {
  const [base, setBase] = useState('')
  useEffect(() => { void hub.keys().then((d) => setBase(d.base_url)).catch(() => setBase(`${location.origin}/v1`)) }, [])
  const b = base || '…/v1'
  const routes: [string, string, string][] = [
    ['GET', '/me', 'Your account and the key\'s permissions'],
    ['GET', '/calls?limit=&since=&direction=', 'Recent calls (calls:read)'],
    ['GET', '/calls/:id', 'One call with transcript and summary (calls:read)'],
    ['GET', '/calls/:id/recording', 'Recording audio, if saved (calls:read)'],
    ['POST', '/calls', 'Start an outbound call: { agent_id, phone } or { agent_id, lead_id }. Paid plans only (calls:write)'],
    ['GET', '/leads?limit=&stage=', 'Your leads (leads:read)'],
    ['POST', '/leads', 'Add a lead: { name, phone, email?, company?, notes?, value? }. 409 if the phone exists (leads:write)'],
    ['GET', '/leads/:id', 'One lead (leads:read)'],
    ['PATCH', '/leads/:id', 'Update name, email, company, stage, notes or value (leads:write)'],
    ['GET', '/appointments?from=YYYY-MM-DD&limit=', 'Booked appointments (appointments:read)'],
  ]
  return (
    <div className="space-y-4">
      <Section title="Getting started" lead="Send your key as a Bearer token. Requests over the limit get HTTP 429 with a Retry-After header.">
        <p className="mb-2 text-[14px]">Base address: <span className="font-mono text-[13.5px]">{b}</span></p>
        <Code>{`curl ${b}/calls?limit=10 \\\n  -H "Authorization: Bearer YOUR_API_KEY"`}</Code>
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[520px] text-left text-[13.5px]">
          <tbody>{routes.map(([m, p, d]) => <tr key={m + p} className="border-t border-hair first:border-0"><td className="w-16 py-2 font-mono text-[12.5px] font-semibold">{m}</td><td className="py-2 font-mono text-[12.5px]">{p}</td><td className="py-2 text-mut">{d}</td></tr>)}</tbody>
        </table></div>
      </Section>
      <Section title="Verifying webhooks" lead="Every delivery carries a Pulse-Signature header: t=timestamp,v1=HMAC-SHA256 of &quot;timestamp.body&quot; with your signing secret. Reject old timestamps to stop replays.">
        <Code>{`// Node.js (Express): use the raw body, not parsed JSON
const crypto = require('crypto')
app.post('/pulse-events', express.raw({ type: 'application/json' }), (req, res) => {
  const sig = req.get('Pulse-Signature') || ''
  const t = (sig.match(/t=(\\d+)/) || [])[1]
  const v1 = (sig.match(/v1=([a-f0-9]+)/) || [])[1]
  if (!t || !v1 || Math.abs(Date.now() / 1000 - Number(t)) > 300) return res.sendStatus(400)
  const expected = crypto.createHmac('sha256', process.env.PULSE_WEBHOOK_SECRET)
    .update(t + '.' + req.body).digest('hex')
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v1))) return res.sendStatus(401)
  const event = JSON.parse(req.body)        // { id, event, created_at, data }
  // Use the Pulse-Event-Id header to ignore events you already handled.
  res.sendStatus(200)
})`}</Code>
        <p className="mt-3 text-[13.5px] text-mut">Answer with any 2xx status within 10 seconds. Anything else, or no answer, counts as a failure and is retried.</p>
      </Section>
    </div>
  )
}
