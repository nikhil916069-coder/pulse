import { useEffect, useState, type FormEvent } from 'react'
import { FileSpreadsheet, Megaphone, Pause, Phone, Play, Upload } from 'lucide-react'
import { auth } from '../../services/api'
import { app, fmtWhen, isPaidUser, readContactsFile, validPhone, type AgentRec, type CampaignRec } from '../../services/app'
import { UpgradeCard } from './Billing'
import { Card, Empty, ErrorNote, Modal, Page } from '../../components/app/AppLayout'
import { Button, Pill, outcomeTone } from '../../components/ui'
import { ProviderPicker, useProviders } from '../../components/app/Calling'
import { useSeo } from '../../hooks/useSeo'

export function Campaigns() {
  useSeo('Campaigns', 'Call a list of numbers from an Excel or CSV file.')
  const paid = isPaidUser(auth.current())
  const [rows, setRows] = useState<CampaignRec[] | null>(null)
  const [agents, setAgents] = useState<AgentRec[]>([])
  const [creating, setCreating] = useState(false)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [name, setName] = useState('')
  const [agentId, setAgentId] = useState('')
  const lines = useProviders()
  const [file, setFile] = useState<{ name: string; rows: Record<string, string>[] } | null>(null)
  const [reading, setReading] = useState(false)
  const load = () => app.campaigns().then(setRows).catch((e) => setErr(e.message))
  useEffect(() => { void load(); void app.agents().then((a) => { setAgents(a); setAgentId(a[0]?.id ?? '') }).catch(() => {}) }, [])
  const valid = file?.rows.filter((r) => validPhone(r.phone)) ?? []

  async function pick(f: File | undefined) {
    if (!f) return
    setErr(''); setReading(true)
    try { const r = await readContactsFile(f); setFile({ name: f.name, rows: r.rows }); if (!name) setName(f.name.replace(/\.(xlsx|csv|txt)$/i, '')) }
    catch (x) { setErr((x as Error).message); setFile(null) } finally { setReading(false) }
  }
  async function create(e: FormEvent, start: boolean) {
    e.preventDefault(); setErr('')
    if (!valid.length) return setErr('The file has no valid phone numbers.')
    try {
      const r = await app.createCampaign({ name, agentId, provider: lines.pick || undefined, contacts: valid.map((c) => ({ name: c.name, phone: c.phone, city: c.city ?? c.location ?? '' })) })
      if (start) await app.campaignAction(r.id, 'start')
      setCreating(false); setFile(null); setName('')
      setNote(`${r.added} number${r.added === 1 ? '' : 's'} added${r.skipped ? `, ${r.skipped} skipped` : ''}.${start ? ' Calling starts now, within your calling hours.' : ' Press Start when you are ready.'}`)
      void load()
    } catch (x) { setErr((x as Error).message) }
  }
  async function act(c: CampaignRec) {
    try { await app.campaignAction(c.id, c.status === 'Running' ? 'pause' : 'start'); void load() } catch (x) { setErr((x as Error).message) }
  }

  return (
    <Page title="Campaigns" lead="Upload an Excel or CSV list and your agent calls every number, one by one, with every call recorded."
      actions={paid ? <Button size="sm" onClick={() => setCreating(true)}><Upload className="size-4" />Upload numbers</Button> : undefined}>
      <ErrorNote msg={creating ? '' : err} />
      {note && <p role="status" className="mb-4 rounded-xl bg-ok-soft px-4 py-3 text-[14px] text-ok">{note}</p>}
      {!paid && <div className="mb-6"><UpgradeCard title="Uploading numbers is a paid feature" text="On the free plan you can build agents and talk to them for 30 seconds. Upgrade to upload an Excel or CSV list and call every number." /></div>}
      {rows === null ? <p className="py-10 text-center text-mut">Loading…</p> : !rows.length ? (
        <Empty icon={Megaphone} title="No campaigns yet" text="Upload a sheet with a name and phone column. Pulse calls each number during your calling hours and records every result." action={paid ? <Button onClick={() => setCreating(true)}><Upload className="size-4" />Upload numbers</Button> : undefined} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {rows.map((c) => (
            <Card key={c.id} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><p className="truncate font-semibold">{c.name}</p><p className="text-[13px] text-mut">{c.agent} · {c.provider ? c.provider[0].toUpperCase() + c.provider.slice(1) + ' · ' : ''}{fmtWhen(c.createdAt)}</p></div>
                <Pill tone={outcomeTone(c.status)}>{c.status}</Pill>
              </div>
              <div className="mt-4 h-2 rounded-full bg-mist"><div className="h-2 rounded-full bg-ink" style={{ width: `${c.total ? (c.done / c.total) * 100 : 0}%` }} /></div>
              <div className="mt-3 flex items-center justify-between text-[13.5px]">
                <span className="text-mut">{c.done} of {c.total} called · {c.booked} booked</span>
                {c.status !== 'Completed' && paid && <Button size="sm" variant="ghost" onClick={() => act(c)}>{c.status === 'Running' ? <><Pause className="size-4" />Pause</> : <><Play className="size-4" />Start</>}</Button>}
              </div>
            </Card>
          ))}
        </div>
      )}
      {creating && (
        <Modal title="Upload numbers to call" onClose={() => setCreating(false)}>
          <form onSubmit={(e) => create(e, true)} className="space-y-4">
            <label className="flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed border-line px-4 py-7 text-center hover:border-ink/30">
              <FileSpreadsheet className="size-7 text-ink-2" />
              <span className="mt-2 font-semibold">{file ? file.name : 'Choose an Excel or CSV file'}</span>
              <span className="mt-1 text-[13px] text-mut">{reading ? 'Reading…' : file ? `${valid.length} valid number${valid.length === 1 ? '' : 's'} of ${file.rows.length} rows` : 'Columns: name, phone (10-digit numbers get +91 added)'}</span>
              <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
            </label>
            {file && (
              <div className="max-h-48 overflow-auto rounded-xl border border-line">
                <table className="w-full text-[13px]">
                  <thead className="sticky top-0 bg-mist text-mut"><tr><th className="px-3 py-2 text-left font-medium">Name</th><th className="px-3 py-2 text-left font-medium">Phone</th><th /></tr></thead>
                  <tbody>{file.rows.slice(0, 50).map((r, i) => (
                    <tr key={i} className="border-t border-hair"><td className="px-3 py-1.5">{r.name || '–'}</td><td className="px-3 py-1.5 tabular-nums">{r.phone || '–'}</td><td className="px-3 py-1.5 text-right">{validPhone(r.phone) ? <span className="text-ok">✓</span> : <span className="text-bad">skip</span>}</td></tr>
                  ))}</tbody>
                </table>
                {file.rows.length > 50 && <p className="border-t border-hair px-3 py-2 text-[12.5px] text-mut">and {file.rows.length - 50} more rows</p>}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="label" htmlFor="c-name">Campaign name</label><input id="c-name" className="field" required value={name} onChange={(e) => setName(e.target.value)} /></div>
              <div><label className="label" htmlFor="c-agent">Agent</label><select id="c-agent" className="field" required value={agentId} onChange={(e) => setAgentId(e.target.value)}>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
              <div><p className="label">Phone line</p><ProviderPicker p={lines} /></div>
            </div>
            <ErrorNote msg={err} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={!valid.length}><Phone className="size-4" />Start calling {valid.length || ''}</Button>
              <Button type="button" variant="ghost" disabled={!valid.length} onClick={(e) => void create(e as unknown as FormEvent, false)}>Save for later</Button>
            </div>
          </form>
        </Modal>
      )}
    </Page>
  )
}

export function Settings() {
  useSeo('Settings', 'Account settings.')
  const user = auth.current()
  const [p, setP] = useState({ name: user?.name ?? '', business: user?.business ?? '' })
  const [pw, setPw] = useState({ current: '', next: '' })
  const [msg, setMsg] = useState({ profile: '', pw: '', err: '' })

  async function saveProfile(e: FormEvent) {
    e.preventDefault()
    try { await app.updateMe(p); setMsg({ profile: 'Profile saved.', pw: '', err: '' }) } catch (x) { setMsg({ profile: '', pw: '', err: (x as Error).message }) }
  }
  async function savePw(e: FormEvent) {
    e.preventDefault()
    try { await app.changePassword(pw.current, pw.next); setPw({ current: '', next: '' }); setMsg({ profile: '', pw: 'Password changed.', err: '' }) } catch (x) { setMsg({ profile: '', pw: '', err: (x as Error).message }) }
  }

  return (
    <Page title="Settings" lead="Your profile, business and security.">
      <div className="grid max-w-2xl gap-5">
        <ErrorNote msg={msg.err} />
        <Card className="p-5">
          <form onSubmit={saveProfile} className="space-y-4">
            <p className="font-semibold">Profile</p>
            <div><label className="label" htmlFor="s-name">Your name</label><input id="s-name" className="field" required value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></div>
            <div><label className="label" htmlFor="s-biz">Business name</label><input id="s-biz" className="field" required value={p.business} onChange={(e) => setP({ ...p, business: e.target.value })} /><p className="mt-1 text-[12.5px] text-mut">Your agents introduce themselves as calling from this business.</p></div>
            <div><label className="label" htmlFor="s-email">Email</label><input id="s-email" className="field bg-mist" value={user?.email ?? ''} disabled /></div>
            {msg.profile && <p role="status" className="text-[14px] text-ok">{msg.profile}</p>}
            <Button type="submit">Save profile</Button>
          </form>
        </Card>
        <Card className="p-5">
          <form onSubmit={savePw} className="space-y-4">
            <p className="font-semibold">Password</p>
            <div><label className="label" htmlFor="s-cur">Current password</label><input id="s-cur" type="password" autoComplete="current-password" className="field" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></div>
            <div><label className="label" htmlFor="s-new">New password</label><input id="s-new" type="password" autoComplete="new-password" className="field" required minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /><p className="mt-1 text-[12.5px] text-mut">At least 8 characters, with a letter and a number.</p></div>
            {msg.pw && <p role="status" className="text-[14px] text-ok">{msg.pw}</p>}
            <Button type="submit">Change password</Button>
          </form>
        </Card>
      </div>
    </Page>
  )
}
