// Admin work pages: bulk calls from a list, the leads they produce, and incoming calls on the server's own lines.
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { FileUp, Pause, Play, Search, Users } from 'lucide-react'
import { adminApi, PROVIDER_LABEL, type AdminIncoming, type AdminLeads, type AdminList, type AdminListContact, type DialInfo } from '../../services/admin'
import { fmtDur, fmtWhen, readContactsFile, validPhone } from '../../services/app'
import { Card, Empty, ErrorNote, Page } from '../../components/app/AppLayout'
import { Button, Pill, cx, outcomeTone } from '../../components/ui'
import { useSeo } from '../../hooks/useSeo'

const engineLabel = (e?: string | null) => (e === 'gemini' ? 'Gemini' : e === 'cartesia' ? 'Cartesia' : e === 'deepgram' ? 'Deepgram' : 'Sarvam')
const INTEREST_TONE: Record<string, 'ok' | 'warn' | 'bad' | 'mute' | 'info'> = { Hot: 'ok', Warm: 'warn', Cold: 'bad', 'Not reached': 'mute', 'Not called': 'mute' }
const toE164 = (raw: string) => {
  const p = raw.replace(/[\s()-]/g, '')
  if (/^\d{10}$/.test(p)) return '+91' + p
  if (/^91\d{10}$/.test(p)) return '+' + p
  if (/^0\d{10}$/.test(p)) return '+91' + p.slice(1)
  return p
}
/** Typed numbers: one per line, as "9876543210" or "Name, 9876543210" (a city may follow). */
function parseTyped(text: string) {
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const parts = l.split(/[,\t;]/).map((x) => x.trim())
    const i = parts.findIndex((x) => /\d{7,}/.test(x.replace(/[\s()+-]/g, '')))
    if (i < 0) return { name: '', phone: '', city: '' }
    const rest = parts.filter((_, j) => j !== i)
    return { name: rest[0] ?? '', phone: toE164(parts[i]), city: rest[1] ?? '' }
  })
}

/* ---------- Bulk calls ---------- */
export function AdminBulkPage() {
  useSeo('Bulk calls', 'Call a list of numbers with your agent.')
  const [info, setInfo] = useState<DialInfo | null>(null)
  const [lists, setLists] = useState<AdminList[] | null>(null)
  const [mode, setMode] = useState<'file' | 'type'>('file')
  const [file, setFile] = useState<{ name: string; rows: { name: string; phone: string; city?: string }[] } | null>(null)
  const [typed, setTyped] = useState('')
  const [form, setForm] = useState({ name: '', agent_id: '', provider: '' })
  const [err, setErr] = useState(''), [ok, setOk] = useState(''), [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [contacts, setContacts] = useState<AdminListContact[] | null>(null)

  const loadLists = () => adminApi.lists().then(setLists).catch((e) => setErr(e.message))
  useEffect(() => {
    void adminApi.dialInfo().then((d) => { setInfo(d); setForm((f) => ({ ...f, agent_id: d.agents[0]?.id ?? '', provider: d.default ?? d.providers[0]?.id ?? '' })) }).catch((e) => setErr(e.message))
    void loadLists()
  }, [])
  // Running lists refresh every 5 seconds, so results show as calls finish.
  const running = lists?.some((l) => l.status === 'Running')
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => { void loadLists(); if (open) void adminApi.listContacts(open).then(setContacts).catch(() => {}) }, 5000)
    return () => clearInterval(t)
  }, [running, open])

  const rows = mode === 'file' ? file?.rows ?? [] : parseTyped(typed)
  const valid = rows.filter((r) => validPhone(r.phone))
  const pick = async (f?: File) => {
    if (!f) return
    setErr('')
    try { const r = await readContactsFile(f); setFile({ name: f.name, rows: r.rows.map((x) => ({ name: x.name, phone: x.phone, city: x.city ?? x.location ?? '' })) }); if (!form.name) setForm((o) => ({ ...o, name: f.name.replace(/\.(xlsx|csv|txt)$/i, '') })) }
    catch (x) { setErr((x as Error).message); setFile(null) }
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!valid.length) return setErr('Add at least one valid phone number.')
    const agent = info?.agents.find((a) => a.id === form.agent_id)
    if (!confirm(`Start calling ${valid.length} number${valid.length === 1 ? '' : 's'} with ${agent?.name ?? 'your agent'}? These are real, paid phone calls.`)) return
    setBusy(true); setErr(''); setOk('')
    try {
      const r = await adminApi.createList({ name: form.name || 'Call list', agent_id: form.agent_id, provider: form.provider || undefined, contacts: valid })
      setOk(`Calling started: ${r.added} numbers${r.skipped ? `, ${r.skipped} skipped (invalid or repeated)` : ''}. Every number is now in Leads.`)
      setFile(null); setTyped(''); setForm((o) => ({ ...o, name: '' }))
      void loadLists()
    } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  const toggle = async (l: AdminList) => {
    try { await adminApi.setList(l.id, l.status === 'Running' ? 'pause' : 'start'); void loadLists() } catch (x) { setErr((x as Error).message) }
  }
  const show = (id: string) => { if (open === id) { setOpen(null); return } setOpen(id); setContacts(null); void adminApi.listContacts(id).then(setContacts).catch((e) => setErr(e.message)) }

  return (
    <Page title="Bulk calls" lead="Upload a CSV or Excel file, or type numbers, and your agent calls them one by one. Every number goes into Leads, and its interest updates after each call.">
      <ErrorNote msg={err} />
      {ok && <p className="mb-4 rounded-xl bg-ok-soft px-4 py-3 text-[14px] text-ok">{ok}</p>}
      <Card className="p-5">
        {info === null ? <p className="text-mut">Loading…</p> : !info.agents.length ? (
          <p className="text-[14px] text-mut">Create an agent in your own account first. <Link to="/app/agents/new" className="font-medium text-ink underline">Create an agent</Link></p>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="grid gap-5 lg:grid-cols-[1fr_320px]">
            <div>
              <div className="mb-3 inline-flex rounded-full border border-line p-1" role="tablist" aria-label="How to add numbers">
                {([['file', 'Upload a file'], ['type', 'Type numbers']] as const).map(([k, label]) => (
                  <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => setMode(k)}
                    className={cx('rounded-full px-4 py-1.5 text-[13.5px] font-semibold', mode === k ? 'bg-ink text-white' : 'text-mut hover:text-ink')}>{label}</button>
                ))}
              </div>
              {mode === 'file' ? (
                <label className="flex cursor-pointer flex-col items-center rounded-2xl border border-dashed border-line px-6 py-10 text-center hover:border-ink/40">
                  <FileUp className="size-6 text-mut" />
                  <span className="mt-2 font-semibold">{file ? file.name : 'Choose a CSV or Excel (.xlsx) file'}</span>
                  <span className="mt-1 text-[13px] text-mut">{file ? `${valid.length} valid of ${file.rows.length} rows` : 'Needs a "phone" or "mobile" column. A "name" and "city" column are used if present.'}</span>
                  <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
                </label>
              ) : (
                <label className="block text-[13px] font-medium">One number per line
                  <textarea className="field mt-1 min-h-40 font-mono text-[14px]" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={'9876543210\nRavi Kumar, 9123456780, Hyderabad'} />
                  <span className="mt-1 block font-normal text-mut">{typed.trim() ? `${valid.length} valid of ${rows.length} lines.` : 'Optionally put a name before the number and a city after it.'} Numbers without a country code are treated as Indian (+91).</span>
                </label>
              )}
            </div>
            <div className="space-y-4">
              <label className="block text-[13px] font-medium">List name
                <input className="field mt-1" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Hyderabad enquiries, June" maxLength={120} />
              </label>
              <label className="block text-[13px] font-medium">Agent
                <select className="field mt-1" value={form.agent_id} onChange={(e) => setForm({ ...form, agent_id: e.target.value })}>
                  {info.agents.map((a) => <option key={a.id} value={a.id}>{a.name} ({engineLabel(a.engine)})</option>)}
                </select>
              </label>
              <label className="block text-[13px] font-medium">Phone line
                <select className="field mt-1" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })}>
                  {info.providers.map((p) => <option key={p.id} value={p.id}>{p.label}{p.id === info.default ? ' (default)' : ''}</option>)}
                </select>
              </label>
              <Button className="w-full" disabled={busy || !valid.length}><Play className="size-4" />{busy ? 'Starting…' : valid.length ? `Start calling ${valid.length}` : 'Start calling'}</Button>
              <p className="text-[12.5px] text-mut">Calls run during calling hours only, two at a time. Unanswered numbers are tried again, up to 3 times.</p>
            </div>
          </form>
        )}
      </Card>

      <h2 className="mb-3 mt-8 text-[17px] font-semibold">Your lists</h2>
      {lists === null ? <p className="text-mut">Loading…</p> : !lists.length ? (
        <Empty icon={Users} title="No lists yet" text="Upload a file or type numbers above to start your first list." />
      ) : (
        <div className="space-y-3">
          {lists.map((l) => (
            <Card key={l.id} className="p-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{l.name}</p>
                  <p className="text-[13px] text-mut">{l.agent_name} ({engineLabel(l.agent_engine)}) · {PROVIDER_LABEL[l.provider ?? ''] ?? 'Default line'} · {fmtWhen(l.created_at)}</p>
                </div>
                <Pill tone={outcomeTone(l.status)}>{l.status}</Pill>
                {l.status !== 'Completed' && <Button variant="ghost" size="sm" onClick={() => void toggle(l)}>{l.status === 'Running' ? <><Pause className="size-4" />Pause</> : <><Play className="size-4" />Resume</>}</Button>}
                <Button variant="ghost" size="sm" onClick={() => show(l.id)} aria-expanded={open === l.id}>{open === l.id ? 'Hide numbers' : 'Numbers'}</Button>
              </div>
              <div className="mt-3">
                <div className="h-1.5 overflow-hidden rounded-full bg-mist" aria-hidden><div className="h-full bg-ink" style={{ width: `${l.total ? Math.round((l.done / l.total) * 100) : 0}%` }} /></div>
                <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
                  <span>{l.done} of {l.total} called</span>
                  <span className="text-ok">{l.interested} interested</span>
                  <span className="text-warn">{l.callback} call back</span>
                  <span className="text-bad">{l.not_interested} not interested</span>
                  <span className="text-mut">{l.no_answer} no answer</span>
                  <Link to={`/admin/leads?list=${l.id}`} className="font-medium underline">See leads</Link>
                </p>
              </div>
              {open === l.id && (
                <div className="mt-4 max-h-80 overflow-auto border-t border-hair pt-3">
                  {contacts === null ? <p className="text-mut">Loading…</p> : (
                    <table className="w-full min-w-[480px] text-left text-[13.5px]">
                      <thead className="text-mut"><tr><th className="py-1.5 font-medium">Name</th><th className="font-medium">Phone</th><th className="font-medium">City</th><th className="font-medium">Result</th></tr></thead>
                      <tbody>{contacts.map((c) => (
                        <tr key={c.id} className="border-t border-hair">
                          <td className="py-2">{c.name === 'Unknown' ? '–' : c.name}</td>
                          <td className="tabular-nums">{c.phone}</td>
                          <td>{c.city || '–'}</td>
                          <td>{c.outcome ? (c.call_id ? <Link to={`/admin/calls/${c.call_id}`}><Pill tone={outcomeTone(c.outcome)}>{c.outcome}</Pill></Link> : <Pill tone={outcomeTone(c.outcome)}>{c.outcome}</Pill>) : <span className="text-mut">{c.status === 'pending' ? 'Waiting' : c.status}</span>}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  )}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </Page>
  )
}

/* ---------- Leads ---------- */
const INTERESTS = ['Hot', 'Warm', 'Cold', 'Not reached', 'Not called'] as const
export function AdminLeadsPage() {
  useSeo('Leads', 'Everyone your agents called, and how interested they were.')
  const listParam = new URLSearchParams(window.location.search).get('list') ?? ''
  const [d, setD] = useState<AdminLeads | null>(null)
  const [interest, setInterest] = useState(''), [term, setTerm] = useState(''), [list, setList] = useState(listParam)
  const [lists, setLists] = useState<AdminList[]>([])
  const [err, setErr] = useState('')
  useEffect(() => { void adminApi.lists().then(setLists).catch(() => {}) }, [])
  useEffect(() => {
    const t = setTimeout(() => { void adminApi.leads({ interest, q: term, list }).then(setD).catch((e) => setErr(e.message)) }, term ? 250 : 0)
    return () => clearTimeout(t)
  }, [interest, term, list])
  const count = useMemo(() => Object.fromEntries((d?.counts ?? []).map((c) => [c.interest, c.n])), [d])
  const total = (d?.counts ?? []).reduce((a, c) => a + c.n, 0)
  return (
    <Page title="Leads" lead="Every number you call, from a list or one by one, and everyone who calls in. Interest updates after each call: Hot means booked or very keen, Warm wants more or a call back, Cold said no.">
      <ErrorNote msg={err} />
      <div className="mb-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Filter by interest">
        {[['', `All (${total})`], ...INTERESTS.map((i) => [i, `${i} (${count[i] ?? 0})`])].map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={interest === k} onClick={() => setInterest(k)}
            className={cx('rounded-full border px-3.5 py-1.5 text-[13.5px] font-semibold', interest === k ? 'border-ink bg-ink text-white' : 'border-line hover:border-ink/30')}>{label}</button>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">Search leads</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-mut" />
          <input className="field pl-9" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search by name or number" />
        </label>
        <label className="w-64"><span className="sr-only">List</span>
          <select className="field" value={list} onChange={(e) => setList(e.target.value)}>
            <option value="">All lists and calls</option>
            {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
      </div>
      {d === null ? <p className="text-mut">Loading…</p> : !d.rows.length ? (
        <Empty icon={Users} title="No leads here" text={total ? 'Change the filter or search.' : 'Start a list under Bulk calls, or call a number, and the people you call show here.'} />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-[14px]">
            <thead className="border-b border-hair text-[12.5px] text-mut"><tr>
              <th className="px-4 py-3 font-medium">Name</th><th className="px-4 py-3 font-medium">Interest</th><th className="px-4 py-3 font-medium">Last call</th>
              <th className="px-4 py-3 font-medium">What they said</th><th className="px-4 py-3 font-medium">From</th><th className="px-4 py-3 font-medium">Updated</th>
            </tr></thead>
            <tbody>{d.rows.map((l) => (
              <tr key={l.id} className="border-b border-hair align-top last:border-0">
                <td className="px-4 py-3"><p className="font-medium">{l.name.startsWith('Caller ') ? 'Unknown' : l.name}</p><p className="tabular-nums text-[13px] text-mut">{l.phone}{l.city ? ` · ${l.city}` : ''}</p></td>
                <td className="px-4 py-3"><Pill tone={INTEREST_TONE[l.interest ?? 'Not called'] ?? 'mute'}>{l.interest ?? 'Not called'}</Pill>{l.lead_score != null && <p className="mt-1 text-[12px] text-mut">Score {l.lead_score}</p>}</td>
                <td className="px-4 py-3">{l.last_outcome ? (l.last_call_id ? <Link to={`/admin/calls/${l.last_call_id}`} className="underline">{l.last_outcome}</Link> : l.last_outcome) : <span className="text-mut">–</span>}<p className="text-[12px] text-mut">{l.calls} call{l.calls === 1 ? '' : 's'}</p></td>
                <td className="max-w-sm px-4 py-3 text-[13.5px]">{l.last_summary ? <span className="line-clamp-3">{l.last_summary}</span> : <span className="text-mut">–</span>}</td>
                <td className="px-4 py-3 text-[13px]">{l.source}</td>
                <td className="whitespace-nowrap px-4 py-3 text-[13px] text-mut">{fmtWhen(l.updated_at)}</td>
              </tr>
            ))}</tbody>
          </table>
        </Card>
      )}
    </Page>
  )
}

/* ---------- Incoming calls ---------- */
export function AdminIncomingPage() {
  useSeo('Incoming calls', 'Calls to your phone lines, answered by your agent.')
  const [d, setD] = useState<AdminIncoming | null>(null)
  const [err, setErr] = useState(''), [saved, setSaved] = useState('')
  const load = () => adminApi.incoming().then(setD).catch((e) => setErr(e.message))
  useEffect(() => { void load(); const t = setInterval(() => void load(), 10000); return () => clearInterval(t) }, [])
  const choose = async (number: string, agentId: string) => {
    setErr(''); setSaved('')
    try { await adminApi.setIncoming(number, agentId); setSaved(agentId ? `Incoming calls to ${number} are now answered by your agent.` : `Incoming calls to ${number} are turned off.`); void load() }
    catch (x) { setErr((x as Error).message) }
  }
  return (
    <Page title="Incoming calls" lead="Choose the agent that answers every call to your phone line, 24 hours a day. Each call is saved with its summary and recording, and the caller is added to Leads.">
      <ErrorNote msg={err} />
      {saved && <p className="mb-4 rounded-xl bg-ok-soft px-4 py-3 text-[14px] text-ok">{saved}</p>}
      {d === null ? <p className="text-mut">Loading…</p> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {!d.lines.length && <Card className="p-5 text-[14px] text-mut">No phone line is set up on the server.</Card>}
            {d.lines.map((l) => (
              <Card key={l.number} className="p-5">
                <div className="flex items-center justify-between gap-3">
                  <div><p className="text-[18px] font-semibold tabular-nums">{l.number}</p><p className="text-[13px] text-mut">{PROVIDER_LABEL[l.provider] ?? l.provider}</p></div>
                  <Pill tone={l.mine && l.active && l.agent_id ? 'ok' : l.assigned && !l.mine ? 'warn' : 'mute'}>{l.mine && l.active && l.agent_id ? 'Answering' : l.assigned && !l.mine ? 'Given to a customer' : 'Off'}</Pill>
                </div>
                {l.assigned && !l.mine ? (
                  <p className="mt-3 text-[13.5px] text-mut">This number belongs to a customer account. Remove it under <Link to="/admin/numbers" className="underline">Phone numbers</Link> to use it here.</p>
                ) : (
                  <label className="mt-4 block text-[13px] font-medium">Agent that answers
                    <select className="field mt-1" value={l.agent_id ?? ''} onChange={(e) => void choose(l.number, e.target.value)}>
                      <option value="">Off: don't answer calls</option>
                      {d.agents.map((a) => <option key={a.id} value={a.id}>{a.name} ({engineLabel(a.engine)})</option>)}
                    </select>
                  </label>
                )}
              </Card>
            ))}
          </div>

          <h2 className="mb-3 mt-8 text-[17px] font-semibold">Recent incoming calls</h2>
          {!d.calls.length ? <Empty icon={Users} title="No incoming calls yet" text="Turn on an agent above, then call the number to try it." /> : (
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-[14px]">
                <thead className="border-b border-hair text-[12.5px] text-mut"><tr>
                  <th className="px-4 py-3 font-medium">Caller</th><th className="px-4 py-3 font-medium">Result</th><th className="px-4 py-3 font-medium">Summary</th><th className="px-4 py-3 font-medium">Length</th><th className="px-4 py-3 font-medium">When</th>
                </tr></thead>
                <tbody>{d.calls.map((c) => (
                  <tr key={c.id} className="border-b border-hair align-top last:border-0">
                    <td className="px-4 py-3"><p className="font-medium">{c.lead_name && !c.lead_name.startsWith('Caller ') ? c.lead_name : c.to_number}</p><p className="text-[12.5px] text-mut">{c.agent_name}{c.human_needed ? ' · needs follow-up' : ''}</p></td>
                    <td className="px-4 py-3">{c.outcome ? <Pill tone={outcomeTone(c.outcome)}>{c.outcome}</Pill> : <span className="text-mut">{c.status === 'in-progress' ? 'Talking now' : c.status}</span>}{c.intent && <p className="mt-1 text-[12px] text-mut">{c.intent}</p>}</td>
                    <td className="max-w-md px-4 py-3 text-[13.5px]"><span className="line-clamp-3">{c.summary ?? '–'}</span></td>
                    <td className="px-4 py-3 tabular-nums">{fmtDur(c.duration_sec)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-[13px]"><Link to={`/admin/calls/${c.id}`} className="underline">{fmtWhen(c.created_at)}</Link></td>
                  </tr>
                ))}</tbody>
              </table>
            </Card>
          )}
        </>
      )}
    </Page>
  )
}
