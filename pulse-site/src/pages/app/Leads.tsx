import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Columns3, List, Phone, Plus, Search, Trash2, Upload, Users } from 'lucide-react'
import { STAGES, app, fmtMoney, fmtWhen, isPaidUser, readContactsFile, validPhone, type AgentRec, type Lead, type Stage } from '../../services/app'
import { Card, Empty, ErrorNote, Modal, Page } from '../../components/app/AppLayout'
import { Button, Pill, cx, outcomeTone } from '../../components/ui'
import { LiveCall, ProviderPicker, useProviders } from '../../components/app/Calling'
import { useSeo } from '../../hooks/useSeo'
import { auth } from '../../services/api'
import { UpgradeCard } from './Billing'

const STAGE_TONE: Record<Stage, string> = { New: 'bg-mist text-ink', Contacted: 'bg-[#EEEDFD] text-ink-2', Qualified: 'bg-gold-soft text-gold-2', 'Meeting booked': 'bg-ok-soft text-ok', Won: 'bg-ok text-white', Lost: 'bg-bad-soft text-bad' }
const StageTag = ({ s }: { s: Stage }) => <span className={cx('inline-block rounded-full px-2.5 py-0.5 text-[12.5px] font-medium', STAGE_TONE[s])}>{s}</span>

function LeadForm({ lead, agents, onDone }: { lead: Partial<Lead> | null; agents: AgentRec[]; onDone: (msg?: string) => void }) {
  const [f, setF] = useState<Partial<Lead>>(lead ?? { stage: 'New', value: 0 })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [agentId, setAgentId] = useState(agents[0]?.id ?? '')
  const lines = useProviders()
  const [liveId, setLiveId] = useState('')
  const set = (k: keyof Lead) => (e: { target: { value: string } }) => setF((o) => ({ ...o, [k]: e.target.value }))

  async function save(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true)
    try { if (f.id) await app.updateLead(f.id, f); else await app.addLead(f); onDone(f.id ? 'Lead saved.' : 'Lead added.') }
    catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  async function call() {
    if (!f.id) return
    setErr(''); setBusy(true)
    try { const r = await app.callLead(f.id, agentId, lines.pick || undefined); setLiveId(r.id) }
    catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  async function remove() {
    if (!f.id || !confirm(`Delete ${f.name}? This cannot be undone.`)) return
    try { await app.deleteLead(f.id); onDone('Lead deleted.') } catch (x) { setErr((x as Error).message) }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><label className="label" htmlFor="l-name">Name</label><input id="l-name" className="field" required value={f.name ?? ''} onChange={set('name')} /></div>
        <div><label className="label" htmlFor="l-phone">Phone</label><input id="l-phone" className="field" required placeholder="+919876543210" value={f.phone ?? ''} onChange={set('phone')} /></div>
        <div><label className="label" htmlFor="l-email">Email</label><input id="l-email" type="email" className="field" value={f.email ?? ''} onChange={set('email')} /></div>
        <div><label className="label" htmlFor="l-company">Company</label><input id="l-company" className="field" value={f.company ?? ''} onChange={set('company')} /></div>
        <div><label className="label" htmlFor="l-value">Deal value (₹)</label><input id="l-value" inputMode="numeric" className="field" value={String(f.value ?? 0)} onChange={set('value')} /></div>
        <div><label className="label" htmlFor="l-stage">Stage</label><select id="l-stage" className="field" value={f.stage} onChange={set('stage')}>{STAGES.map((s) => <option key={s}>{s}</option>)}</select></div>
        <div><label className="label" htmlFor="l-source">Source</label><input id="l-source" className="field" placeholder="Website, Facebook ad…" value={f.source ?? ''} onChange={set('source')} /></div>
        <div className="sm:col-span-2"><label className="label" htmlFor="l-notes">Notes</label><textarea id="l-notes" rows={3} className="field" value={f.notes ?? ''} onChange={set('notes')} /></div>
      </div>
      <ErrorNote msg={err} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>{f.id ? 'Save lead' : 'Add lead'}</Button>
        {f.id && <button type="button" onClick={remove} className="ml-auto inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-[14px] text-bad hover:bg-bad-soft"><Trash2 className="size-4" />Delete</button>}
      </div>
      {f.id && (
        <div className="rounded-2xl bg-mist p-4">
          <p className="text-[14px] font-semibold">Have an agent call this lead</p>
          {agents.length ? (
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <select className="field" value={agentId} onChange={(e) => setAgentId(e.target.value)} aria-label="Agent">{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
              <Button type="button" variant="primary" onClick={call} disabled={busy || !!liveId}><Phone className="size-4" />Call now</Button>
            </div>
          ) : <p className="mt-1 text-[13.5px] text-mut"><Link to="/app/agents/new" className="underline">Create an agent</Link> first.</p>}
          {agents.length > 0 && <div className="mt-3"><ProviderPicker p={lines} /></div>}
          {liveId && <div className="mt-3"><LiveCall key={liveId} id={liveId} onClose={() => setLiveId('')} /></div>}
          {f.last_outcome && <p className="mt-3 text-[13px] text-mut">Last call: <Pill tone={outcomeTone(f.last_outcome)}>{f.last_outcome}</Pill> {f.last_call_id && <Link to={`/app/calls/${f.last_call_id}`} className="ml-1 underline">Open call</Link>}</p>}
        </div>
      )}
    </form>
  )
}

function ImportForm({ onDone }: { onDone: (msg?: string) => void }) {
  const [rows, setRows] = useState<Record<string, string>[] | null>(null)
  const [err, setErr] = useState('')
  if (!isPaidUser(auth.current())) return <UpgradeCard title="Uploading a lead file is a paid feature" text="Add leads one by one on the free plan, or upgrade to import an Excel or CSV file." />
  const valid = rows?.filter((r) => validPhone(r.phone)) ?? []
  async function pick(f?: File) {
    if (!f) return
    setErr('')
    try { setRows((await readContactsFile(f)).rows) } catch (x) { setErr((x as Error).message); setRows(null) }
  }
  async function go() {
    setErr('')
    try { const r = await app.importLeads(valid.map((x) => ({ name: x.name, phone: x.phone, email: x.email || undefined, company: x.company || x.business || undefined }))); onDone(`Imported ${r.added} lead${r.added === 1 ? '' : 's'}${r.skipped ? `, skipped ${r.skipped}` : ''}.`) }
    catch (x) { setErr((x as Error).message) }
  }
  return (
    <div className="space-y-4">
      <label className="flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed border-line px-4 py-7 text-center hover:border-ink/30">
        <Upload className="size-6 text-ink-2" />
        <span className="mt-2 font-semibold">Choose an Excel or CSV file</span>
        <span className="mt-1 text-[13px] text-mut">{rows ? `${valid.length} valid of ${rows.length} rows` : 'Columns: name, phone, email, company'}</span>
        <input type="file" accept=".xlsx,.csv,text/csv" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
      </label>
      <ErrorNote msg={err} />
      <Button onClick={go} disabled={!valid.length}><Upload className="size-4" />Import {valid.length || ''} leads</Button>
    </div>
  )
}

export default function Leads() {
  useSeo('Leads', 'Your leads and pipeline.')
  const [leads, setLeads] = useState<Lead[] | null>(null)
  const [agents, setAgents] = useState<AgentRec[]>([])
  const [view, setView] = useState<'list' | 'board'>(() => (window.innerWidth < 768 ? 'list' : 'board'))
  const [edit, setEdit] = useState<Partial<Lead> | null | undefined>(undefined)
  const [importing, setImporting] = useState(false)
  const [qText, setQ] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const load = () => app.leads().then(setLeads).catch((e) => setErr(e.message))
  useEffect(() => { void load(); void app.agents().then(setAgents).catch(() => {}) }, [])
  const done = (msg?: string) => { setEdit(undefined); setImporting(false); if (msg) setNote(msg); void load() }
  const rows = useMemo(() => (leads ?? []).filter((l) => `${l.name} ${l.phone} ${l.company ?? ''} ${l.email ?? ''}`.toLowerCase().includes(qText.toLowerCase())), [leads, qText])

  async function move(l: Lead, stage: Stage) {
    setLeads((all) => all?.map((x) => (x.id === l.id ? { ...x, stage } : x)) ?? null)
    try { await app.updateLead(l.id, { stage }) } catch (e) { setErr((e as Error).message); void load() }
  }

  return (
    <Page title="Leads" lead="Every lead in one place. Your agents update the stage after each call."
      actions={<><Button variant="ghost" size="sm" onClick={() => setImporting(true)}><Upload className="size-4" />Import Excel or CSV</Button><Button size="sm" onClick={() => setEdit(null)}><Plus className="size-4" />Add lead</Button></>}>
      {note && <p role="status" className="mb-4 rounded-xl bg-ok-soft px-4 py-3 text-[14px] text-ok">{note}</p>}
      <ErrorNote msg={err} />
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1">
          <span className="sr-only">Search leads</span>
          <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-mut" />
          <input className="field pl-10" placeholder="Search leads" value={qText} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="flex w-fit gap-1 rounded-xl bg-mist p-1" role="tablist" aria-label="View">
          {([['board', Columns3, 'Board'], ['list', List, 'List']] as const).map(([v, I, l]) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={cx('inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13.5px]', view === v ? 'bg-white font-semibold shadow-sm' : 'text-mut')}><I className="size-4" />{l}</button>
          ))}
        </div>
      </div>

      <div className="mt-5">
        {leads === null ? <p className="py-10 text-center text-mut">Loading leads…</p> : !leads.length ? (
          <Empty icon={Users} title="No leads yet" text="Add a lead or import a CSV. Then let an agent call them and qualify them for you." action={<Button onClick={() => setEdit(null)}><Plus className="size-4" />Add your first lead</Button>} />
        ) : view === 'board' ? (
          <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-3 sm:-mx-8 sm:px-8">
            {STAGES.map((s) => {
              const col = rows.filter((l) => l.stage === s)
              return (
                <div key={s} className="w-[272px] shrink-0 snap-start rounded-2xl bg-mist p-2"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { const l = leads.find((x) => x.id === e.dataTransfer.getData('text/plain')); if (l && l.stage !== s) void move(l, s) }}>
                  <div className="flex items-center justify-between px-2 py-2"><StageTag s={s} /><span className="text-[13px] text-mut">{col.length} · {fmtMoney(col.reduce((n, l) => n + l.value, 0))}</span></div>
                  <div className="space-y-2">
                    {col.map((l) => (
                      <button key={l.id} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', l.id)} onClick={() => setEdit(l)}
                        className="block w-full rounded-xl border border-line bg-white p-3 text-left hover:border-ink/30">
                        <p className="truncate text-[14px] font-semibold">{l.name}</p>
                        <p className="truncate text-[12.5px] text-mut">{l.company || l.phone}</p>
                        <div className="mt-2 flex items-center justify-between text-[12.5px]">
                          <span className="font-medium">{l.value ? fmtMoney(l.value) : ''}</span>
                          {l.last_outcome && <Pill tone={outcomeTone(l.last_outcome)} className="!text-[11.5px]">{l.last_outcome}</Pill>}
                        </div>
                      </button>
                    ))}
                    {!col.length && <p className="px-2 py-4 text-center text-[12.5px] text-mut">Drop leads here</p>}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <Card className="overflow-hidden">
            {rows.map((l) => (
              <button key={l.id} onClick={() => setEdit(l)} className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 border-b border-hair px-5 py-3.5 text-left last:border-0 hover:bg-mist/50 md:grid-cols-[1.3fr_1fr_0.8fr_0.8fr_0.9fr]">
                <div className="min-w-0"><p className="truncate text-[14.5px] font-medium">{l.name}</p><p className="truncate text-[12.5px] text-mut">{l.phone}</p></div>
                <span className="hidden truncate text-[14px] md:block">{l.company ?? '–'}</span>
                <span className="hidden text-[14px] md:block">{l.value ? fmtMoney(l.value) : '–'}</span>
                <span className="hidden text-[13px] text-mut md:block">{fmtWhen(l.updated_at)}</span>
                <span className="justify-self-end md:justify-self-start"><StageTag s={l.stage} /></span>
              </button>
            ))}
          </Card>
        )}
      </div>

      {edit !== undefined && <Modal title={edit?.id ? edit.name ?? 'Lead' : 'Add a lead'} onClose={() => setEdit(undefined)}><LeadForm lead={edit} agents={agents} onDone={done} /></Modal>}
      {importing && <Modal title="Import leads" onClose={() => setImporting(false)}><ImportForm onDone={done} /></Modal>}
    </Page>
  )
}
