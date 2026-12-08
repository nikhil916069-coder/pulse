// Settings panels for Google Sheets, Google Calendar, WhatsApp Business and CRM connectors.
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { hub, type ImportResult, type Integration, type IntegrationDetail, type Preview, type Provider, type Template, type WaMessage } from '../../../services/integrations'
import { fmtWhen } from '../../../services/app'

import { Button, Pill, cx } from '../../../components/ui'
import { ActivityLog, ConnectionBar, CopyField, isLive, NAMES, Note, Section, Skeleton, Toggle } from './shared'

type PanelProps = { list: Map<Provider, Integration>; onChanged: () => void; tick: number }
const FIELD_LABEL: Record<string, string> = { name: 'Name', phone: 'Phone', email: 'Email', company: 'Company', notes: 'Notes', value: 'Deal value' }
const OUTCOMES = ['Booked', 'Qualified', 'Interested', 'Callback', 'Not interested', 'No answer', 'Resolved', 'Complaint', 'Transferred', 'Unresolved', 'Missed']
const err = (e: unknown) => (e as Error).message

/** Big button that starts an OAuth sign-in (the server returns the provider's consent page address). */
function OAuthConnect({ provider, i, label, what }: { provider: Provider; i: Integration | undefined; label: string; what: string }) {
  const [busy, setBusy] = useState(false)
  const [e, setE] = useState('')
  if (i && !i.available) return <Note>{NAMES[provider]} sign-in is not switched on for this server yet. Ask the platform admin to add the {provider === 'salesforce' ? 'Salesforce connected app' : 'Google OAuth client'} (see the setup guide). Nothing is connected until then.</Note>
  const go = async () => {
    setBusy(true); setE('')
    try { const r = await hub.connect(provider); if (r.redirect) window.location.assign(r.redirect) } catch (x) { setE(err(x)); setBusy(false) }
  }
  return (
    <div>
      <p className="text-[14px] text-mut">{what}</p>
      <Button className="mt-3" onClick={() => void go()} disabled={busy}>{busy ? 'Opening sign-in…' : label}</Button>
      {e && <div className="mt-3"><Note tone="bad">{e}</Note></div>}
    </div>
  )
}
const SaveRow = ({ busy, msg, onSave, label = 'Save settings' }: { busy: boolean; msg: string; onSave: () => void; label?: string }) => (
  <div className="mt-4 flex flex-wrap items-center gap-3"><Button size="sm" onClick={onSave} disabled={busy}>{busy ? 'Saving…' : label}</Button>{msg && <span className="text-[13px] text-mut" role="status">{msg}</span>}</div>
)
const ResultNote = ({ r }: { r: ImportResult }) => (
  <Note tone={r.added || r.updated ? 'ok' : 'warn'}>
    {r.added} added{r.updated ? `, ${r.updated} updated` : ''}, {r.duplicates} duplicates skipped{r.invalid ? `, ${r.invalid} without a valid phone number` : ''}.{r.errors[0] ? ` ${r.errors[0]}` : ''}
    {r.added > 0 && <> <Link to="/app/leads" className="underline">Open leads</Link></>}
  </Note>
)

/* ================= Google Sheets ================= */
type Sheet = { id: string; name: string }
function SheetPicker({ value, onChange }: { value: { id: string; name: string; sheet: string }; onChange: (v: { id: string; name: string; sheet: string }) => void }) {
  const [files, setFiles] = useState<Sheet[] | null>(null)
  const [tabs, setTabs] = useState<string[]>([])
  const [e, setE] = useState('')
  useEffect(() => { void hub.spreadsheets().then(setFiles).catch((x) => setE(err(x))) }, [])
  useEffect(() => { setTabs([]); if (value.id) void hub.worksheets(value.id).then((w) => setTabs(w.sheets.map((s) => s.title))).catch((x) => setE(err(x))) }, [value.id])
  if (e) return <Note tone="bad">{e}</Note>
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-[13px] font-medium">Spreadsheet
        <select className="field mt-1" value={value.id} onChange={(x) => { const f = files?.find((s) => s.id === x.target.value); onChange({ id: x.target.value, name: f?.name ?? '', sheet: '' }) }}>
          <option value="">{files === null ? 'Loading your spreadsheets…' : files.length ? 'Choose a spreadsheet' : 'No spreadsheets found in this Google account'}</option>
          {files?.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>
      <label className="text-[13px] font-medium">Worksheet
        <select className="field mt-1" value={value.sheet} disabled={!value.id} onChange={(x) => onChange({ ...value, sheet: x.target.value })}>
          <option value="">{value.id && !tabs.length ? 'Loading…' : 'Choose a worksheet'}</option>
          {tabs.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
    </div>
  )
}

export function SheetsPanel({ list, onChanged, tick }: PanelProps) {
  const i = list.get('google_sheets')
  const s = (i?.settings ?? {}) as Record<string, string | number | boolean | undefined>
  const [src, setSrc] = useState({ id: String(s.import_spreadsheet_id ?? ''), name: String(s.import_spreadsheet_name ?? ''), sheet: String(s.import_sheet ?? '') })
  const [preview, setPreview] = useState<Preview | null>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [country, setCountry] = useState(String(s.country ?? '91'))
  const [result, setResult] = useState<ImportResult | null>(null)
  const [dest, setDest] = useState({ id: String(s.export_spreadsheet_id ?? ''), name: String(s.export_spreadsheet_name ?? ''), sheet: String(s.export_sheet ?? '') })
  const [days, setDays] = useState(30)
  const [auto, setAuto] = useState({ export: s.auto_export === true, import: s.auto_import === true, hours: Number(s.import_every_hours ?? 6) })
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState<{ where: string; tone: 'ok' | 'bad'; text: string } | null>(null)
  if (!i) return null
  const live = isLive(i)
  const doPreview = async () => {
    setBusy('preview'); setMsg(null); setResult(null)
    try { const p = await hub.preview(src.id, src.sheet); setPreview(p); setMapping(p.suggested) } catch (x) { setMsg({ where: 'import', tone: 'bad', text: err(x) }) } finally { setBusy('') }
  }
  const doImport = async () => {
    setBusy('import'); setMsg(null)
    try { setResult(await hub.importSheet({ spreadsheet_id: src.id, spreadsheet_name: src.name, sheet: src.sheet, mapping, country })); onChanged() } catch (x) { setMsg({ where: 'import', tone: 'bad', text: err(x) }) } finally { setBusy('') }
  }
  const doExport = async () => {
    setBusy('export'); setMsg(null)
    try { const r = await hub.exportSheet({ spreadsheet_id: dest.id, sheet: dest.sheet, days }); setMsg({ where: 'export', tone: 'ok', text: r.exported ? `${r.exported} calls added to ${dest.name} → ${dest.sheet}.` : 'No finished calls in that period.' }); onChanged() } catch (x) { setMsg({ where: 'export', tone: 'bad', text: err(x) }) } finally { setBusy('') }
  }
  const saveAuto = async () => {
    setBusy('auto'); setMsg(null)
    try {
      await hub.saveSettings('google_sheets', { auto_export: auto.export, export_spreadsheet_id: dest.id, export_sheet: dest.sheet, export_spreadsheet_name: dest.name, auto_import: auto.import, import_every_hours: auto.hours, ...(Object.keys(mapping).length ? { mapping } : {}) })
      setMsg({ where: 'auto', tone: 'ok', text: 'Saved.' }); onChanged()
    } catch (x) { setMsg({ where: 'auto', tone: 'bad', text: err(x) }) } finally { setBusy('') }
  }
  const phoneMapped = Object.values(mapping).includes('phone')

  return (
    <div className="space-y-4">
      {i.status === 'disconnected' ? (
        <Section title="Connect Google Sheets" lead="Sign in with the Google account that owns your spreadsheets.">
          <OAuthConnect provider="google_sheets" i={i} label="Connect with Google" what="Pulse asks to see and edit your spreadsheets and to list your Drive files by name. It never reads other files, and you can disconnect at any time." />
        </Section>
      ) : <ConnectionBar i={i} onChanged={onChanged} onReconnect={() => void hub.connect('google_sheets').then((r) => r.redirect && window.location.assign(r.redirect))} />}

      {live && (
        <>
          <Section title="Import contacts" lead="Pick a worksheet, check the columns, then import. Rows whose phone number is already in your leads are skipped.">
            <SheetPicker value={src} onChange={(v) => { setSrc(v); setPreview(null); setResult(null) }} />
            <Button size="sm" variant="ghost" className="mt-3" onClick={() => void doPreview()} disabled={!src.sheet || !!busy}>{busy === 'preview' ? 'Reading the sheet…' : 'Preview'}</Button>
            {preview && (
              <div className="mt-4 space-y-4">
                <p className="text-[14px]"><span className="font-semibold">{preview.total}</span> rows found. Match each column to a lead field:</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {preview.headers.map((h) => (
                    <label key={h} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2 text-[14px]">
                      <span className="min-w-0 flex-1 truncate font-medium" title={h}>{h}</span>
                      <select className="field w-40 py-1.5 text-[14px]" value={mapping[h] ?? ''} onChange={(e) => setMapping((m) => { const n = { ...m }; if (e.target.value) n[h] = e.target.value; else delete n[h]; return n })} aria-label={`Field for ${h}`}>
                        <option value="">Skip</option>
                        {Object.entries(FIELD_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                <div className="overflow-x-auto rounded-xl border border-line">
                  <table className="w-full min-w-[480px] text-left text-[13px]">
                    <thead className="bg-mist text-mut"><tr>{preview.headers.map((h) => <th key={h} className="px-3 py-2 font-medium">{h}{mapping[h] && <span className="ml-1 text-ink">→ {FIELD_LABEL[mapping[h]]}</span>}</th>)}</tr></thead>
                    <tbody>{preview.sample.map((r, n) => <tr key={n} className="border-t border-hair">{preview.headers.map((h) => <td key={h} className="max-w-48 truncate px-3 py-2">{r[h]}</td>)}</tr>)}</tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="text-[13px] font-medium">Country code for numbers without one
                    <div className="relative mt-1 w-28"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mut">+</span><input className="field pl-7" inputMode="numeric" maxLength={3} value={country} onChange={(e) => setCountry(e.target.value.replace(/\D/g, ''))} /></div>
                  </label>
                  <Button onClick={() => void doImport()} disabled={!phoneMapped || !!busy}>{busy === 'import' ? 'Importing…' : `Import ${preview.total} rows`}</Button>
                  {!phoneMapped && <span className="pb-3 text-[13px] text-warn">Match one column to Phone first.</span>}
                </div>
              </div>
            )}
            {result && <div className="mt-4"><ResultNote r={result} /></div>}
            {msg?.where === 'import' && <div className="mt-4"><Note tone={msg.tone}>{msg.text}</Note></div>}
          </Section>

          <Section title="Export call results" lead="Adds one row per finished call: date, phone, name, agent, outcome, what they wanted and the summary.">
            <SheetPicker value={dest} onChange={setDest} />
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <label className="text-[13px] font-medium">Calls from the last
                <select className="field mt-1 w-36" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[1, 7, 30, 90].map((d) => <option key={d} value={d}>{d === 1 ? '24 hours' : `${d} days`}</option>)}</select>
              </label>
              <Button variant="ghost" onClick={() => void doExport()} disabled={!dest.sheet || !!busy}>{busy === 'export' ? 'Exporting…' : 'Export now'}</Button>
            </div>
            {msg?.where === 'export' && <div className="mt-3"><Note tone={msg.tone}>{msg.text}</Note></div>}
          </Section>

          <Section title="Automatic sync" lead="Runs in the background for your account. Turn each one on or off.">
            <div className="space-y-4">
              <Toggle label="Add each finished call to the export worksheet" hint={dest.sheet ? `${dest.name} → ${dest.sheet}` : 'Choose a spreadsheet and worksheet under Export first.'} checked={auto.export} disabled={!dest.sheet} onChange={(v) => setAuto({ ...auto, export: v })} />
              <Toggle label="Import new contacts from the import worksheet" hint={src.sheet ? `${src.name} → ${src.sheet}, using the columns you matched. Only new phone numbers are added.` : 'Import once by hand first, so Pulse knows the sheet and columns.'} checked={auto.import} disabled={!src.sheet} onChange={(v) => setAuto({ ...auto, import: v })} />
              {auto.import && (
                <label className="block text-[13px] font-medium sm:pl-[52px]">Check every
                  <select className="field mt-1 w-40" value={auto.hours} onChange={(e) => setAuto({ ...auto, hours: Number(e.target.value) })}>{[1, 3, 6, 12, 24].map((h) => <option key={h} value={h}>{h === 1 ? 'hour' : `${h} hours`}</option>)}</select>
                </label>
              )}
            </div>
            <SaveRow busy={busy === 'auto'} msg={msg?.where === 'auto' ? msg.text : ''} onSave={() => void saveAuto()} />
          </Section>
        </>
      )}
      {i.status !== 'disconnected' && <ActivityLog provider="google_sheets" refresh={tick} />}
    </div>
  )
}

/* ================= Google Calendar ================= */
export function CalendarPanel({ list, onChanged, tick }: PanelProps) {
  const i = list.get('google_calendar')
  const s = (i?.settings ?? {}) as Record<string, string | number | boolean | undefined>
  const [cals, setCals] = useState<{ id: string; name: string; primary: boolean }[] | null>(null)
  const [form, setForm] = useState({ calendar_id: String(s.calendar_id ?? ''), check_conflicts: s.check_conflicts !== false, sync_bookings: s.sync_bookings !== false, duration_min: Number(s.duration_min ?? 0) })
  const [events, setEvents] = useState<{ id: string; title: string; start: string }[] | null>(null)
  const [slot, setSlot] = useState({ date: '', time: '' })
  const [slotMsg, setSlotMsg] = useState<{ tone: 'ok' | 'bad' | 'warn'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const live = isLive(i)
  useEffect(() => {
    if (!live) return
    void hub.calendars().then((c) => { setCals(c); setForm((f) => (f.calendar_id ? f : { ...f, calendar_id: c.find((x) => x.primary)?.id ?? c[0]?.id ?? '' })) }).catch((x) => setMsg(err(x)))
    void hub.upcoming().then(setEvents).catch(() => setEvents([]))
  }, [live, tick])
  if (!i) return null
  const save = async () => {
    setBusy(true); setMsg('')
    try { await hub.saveSettings('google_calendar', { ...form, calendar_name: cals?.find((c) => c.id === form.calendar_id)?.name ?? '' }); setMsg('Saved. Your agents use this from the next call.'); onChanged() } catch (x) { setMsg(err(x)) } finally { setBusy(false) }
  }
  const check = async (e: FormEvent) => {
    e.preventDefault(); setSlotMsg(null)
    try { const r = await hub.checkSlot(slot.date, slot.time); setSlotMsg(r.free ? { tone: 'ok', text: 'That time is free in your calendar.' } : { tone: 'warn', text: r.reason ?? 'That time is busy.' }) } catch (x) { setSlotMsg({ tone: 'bad', text: err(x) }) }
  }
  return (
    <div className="space-y-4">
      {i.status === 'disconnected' ? (
        <Section title="Connect Google Calendar" lead="Sign in with the Google account whose calendar holds your appointments.">
          <OAuthConnect provider="google_calendar" i={i} label="Connect with Google" what="Pulse asks to read and edit your calendars, so agents can see when you are busy and add the appointments they book." />
        </Section>
      ) : <ConnectionBar i={i} onChanged={onChanged} onReconnect={() => void hub.connect('google_calendar').then((r) => r.redirect && window.location.assign(r.redirect))} />}
      {live && (
        <>
          <Section title="How agents use your calendar" lead={undefined}>
            <div className="space-y-4">
              <label className="block text-[13px] font-medium">Calendar
                <select className="field mt-1 sm:w-96" value={form.calendar_id} onChange={(e) => setForm({ ...form, calendar_id: e.target.value })}>
                  {cals === null ? <option>Loading…</option> : cals.map((c) => <option key={c.id} value={c.id}>{c.name}{c.primary ? ' (main)' : ''}</option>)}
                </select>
              </label>
              <Toggle label="Check this calendar before booking" hint="Agents will not offer a time that already has an event. Free-time events and cancelled ones do not count." checked={form.check_conflicts} onChange={(v) => setForm({ ...form, check_conflicts: v })} />
              <Toggle label="Add appointments to this calendar" hint="Bookings, moves and cancellations from calls and from your Appointments page update the calendar." checked={form.sync_bookings} onChange={(v) => setForm({ ...form, sync_bookings: v })} />
              <label className="block text-[13px] font-medium">Appointment length
                <select className="field mt-1 w-56" value={form.duration_min} onChange={(e) => setForm({ ...form, duration_min: Number(e.target.value) })}>
                  <option value={0}>Same as the slot length</option>{[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}
                </select>
              </label>
              <p className="text-[13px] text-mut">Opening days, hours and slot length come from <Link to="/app/inbound/setup#hours" className="underline">Appointment hours</Link>.</p>
            </div>
            <SaveRow busy={busy} msg={msg} onSave={() => void save()} />
          </Section>
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Check a time" lead="The same check your agents run during a call.">
              <form onSubmit={check} className="flex flex-wrap items-end gap-3">
                <label className="text-[13px] font-medium">Date<input type="date" required className="field mt-1" value={slot.date} onChange={(e) => setSlot({ ...slot, date: e.target.value })} /></label>
                <label className="text-[13px] font-medium">Time<input type="time" required className="field mt-1" value={slot.time} onChange={(e) => setSlot({ ...slot, time: e.target.value })} /></label>
                <Button size="sm" variant="ghost" className="h-11">Check</Button>
              </form>
              {slotMsg && <div className="mt-3"><Note tone={slotMsg.tone}>{slotMsg.text}</Note></div>}
            </Section>
            <Section title="Coming up in your calendar">
              {events === null ? <Skeleton className="h-24" /> : !events.length ? <p className="text-[14px] text-mut">No upcoming events.</p> : (
                <ul className="divide-y divide-hair">{events.slice(0, 8).map((e) => <li key={e.id} className="flex gap-3 py-2 text-[14px]"><span className="w-32 shrink-0 text-mut">{e.start.length > 10 ? fmtWhen(e.start) : e.start}</span><span className="min-w-0 truncate">{e.title}</span></li>)}</ul>
              )}
            </Section>
          </div>
        </>
      )}
      {i.status !== 'disconnected' && <ActivityLog provider="google_calendar" refresh={tick} />}
    </div>
  )
}

/* ================= WhatsApp Business ================= */
const PURPOSE: Record<string, [string, string]> = {
  call_summary: ['Call summary', 'After a finished call (not missed or unanswered), to the number that was called.'],
  appointment_confirmation: ['Appointment confirmation', 'When an agent books or moves an appointment. Replaces the plain SMS confirmation.'],
  follow_up: ['Follow-up', 'After calls with the outcomes you choose below.'],
  payment_reminder: ['Payment reminder', 'Sent by you, from "Send a message" below. Never automatic.'],
}
const VAR_LABEL: Record<string, string> = { customer_name: 'Customer name', business_name: 'Business name', agent_name: 'Agent name', summary: 'Call summary', outcome: 'Call outcome', appointment_date: 'Appointment date', appointment_time: 'Appointment time', service: 'Service', reference: 'Booking reference', amount: 'Amount', due_date: 'Due date', custom: 'Fixed text' }
type Auto = { enabled?: boolean; template?: string; language?: string; variables?: string[]; custom?: string; outcomes?: string[] }

function WhatsAppConnect({ connected, onDone }: { connected: boolean; onDone: () => void }) {
  const [f, setF] = useState({ access_token: '', phone_number_id: '', waba_id: '', app_secret: '' })
  const [busy, setBusy] = useState(false)
  const [e, setE] = useState('')
  const submit = async (ev: FormEvent) => {
    ev.preventDefault(); setBusy(true); setE('')
    try { await hub.connect('whatsapp', f); setF({ access_token: '', phone_number_id: '', waba_id: '', app_secret: '' }); onDone() } catch (x) { setE(err(x)) } finally { setBusy(false) }
  }
  const input = (k: keyof typeof f, label: string, hint: string, secret = false) => (
    <label className="block text-[13px] font-medium">{label}
      <input className="field mt-1 font-mono text-[13.5px]" type={secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} value={f[k]} onChange={(x) => setF({ ...f, [k]: x.target.value.trim() })}
        placeholder={secret && connected ? 'Saved. Leave empty to keep it.' : ''} required={!secret || (!connected && k === 'access_token')} />
      <span className="mt-1 block font-normal text-mut">{hint}</span>
    </label>
  )
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      {input('phone_number_id', 'Phone Number ID', 'WhatsApp Manager → API setup.')}
      {input('waba_id', 'WhatsApp Business Account ID', 'Shown next to the Phone Number ID.')}
      {input('access_token', 'Permanent access token', 'From a System user in Meta Business settings, with whatsapp_business_messaging and management permissions.', true)}
      {input('app_secret', 'App secret (for delivery receipts)', 'Meta app → Settings → Basic. Used only to verify that receipts really come from Meta.', true)}
      <div className="sm:col-span-2 flex flex-wrap items-center gap-3"><Button disabled={busy}>{busy ? 'Checking with Meta…' : connected ? 'Update and reconnect' : 'Connect WhatsApp'}</Button><span className="text-[13px] text-mut">Pulse checks the details with Meta before saving. They are stored encrypted and never shown again.</span></div>
      {e && <div className="sm:col-span-2"><Note tone="bad">{e}</Note></div>}
    </form>
  )
}

export function WhatsAppPanel({ list, onChanged, tick }: PanelProps) {
  const i = list.get('whatsapp')
  const [detail, setDetail] = useState<IntegrationDetail | null>(null)
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [autos, setAutos] = useState<Record<string, Auto>>({})
  const [messages, setMessages] = useState<WaMessage[] | null>(null)
  const [edit, setEdit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [tErr, setTErr] = useState('')
  const live = isLive(i)
  const loadMessages = () => void hub.messages().then(setMessages).catch(() => setMessages([]))
  useEffect(() => {
    void hub.get('whatsapp').then((d) => { setDetail(d); setAutos(Object.fromEntries(Object.keys(PURPOSE).map((p) => [p, (d.settings[p] as Auto) ?? {}]))) }).catch(() => {})
    if (live) { void hub.templates().then(setTemplates).catch((x) => { setTErr(err(x)); setTemplates([]) }); loadMessages() }
  }, [live, tick])
  if (!i) return null
  const tplOf = (a: Auto) => templates?.find((t) => t.name === a.template && t.language === a.language)
  const setA = (p: string, patch: Auto) => setAutos((x) => ({ ...x, [p]: { ...x[p], ...patch } }))
  const save = async () => {
    setBusy(true); setMsg('')
    try { await hub.saveSettings('whatsapp', autos); setMsg('Saved.'); onChanged() } catch (x) { setMsg(err(x)) } finally { setBusy(false) }
  }
  return (
    <div className="space-y-4">
      {i.status === 'disconnected' ? (
        <Section title="Connect your WhatsApp Business number" lead="Uses Meta's official WhatsApp Business Cloud API with your own Meta app. Messages are paid by your Meta account.">
          <WhatsAppConnect connected={false} onDone={onChanged} />
        </Section>
      ) : (
        <ConnectionBar i={i} onChanged={onChanged} onReconnect={() => setEdit((v) => !v)}>
          {edit && <div className="mt-4 border-t border-hair pt-4"><WhatsAppConnect connected onDone={() => { setEdit(false); onChanged() }} /></div>}
        </ConnectionBar>
      )}
      {i.status !== 'disconnected' && detail?.webhook && (
        <Section title="Delivery receipts" lead="In your Meta app, open WhatsApp → Configuration → Webhook, paste these two values, then subscribe to the messages field.">
          <div className="grid gap-3 lg:grid-cols-2">
            <CopyField label="Callback URL" value={detail.webhook.callback_url} />
            {detail.webhook.verify_token && <CopyField label="Verify token" value={detail.webhook.verify_token} />}
          </div>
          {!detail.webhook.receipts && <div className="mt-3"><Note tone="warn">Add your app secret (Reconnect) to receive receipts. Without it Pulse refuses them, because it cannot prove they come from Meta.</Note></div>}
        </Section>
      )}
      {live && (
        <>
          <Section title="Automatic messages" lead="WhatsApp only allows approved templates for messages you start. Pick one for each automation and fill its {{1}}, {{2}} … placeholders.">
            {tErr && <div className="mb-3"><Note tone="bad">{tErr}</Note></div>}
            {templates === null ? <Skeleton className="h-40" /> : !templates.length && !tErr ? <Note>No approved templates yet. Create and submit templates in WhatsApp Manager → Message templates; approved ones show up here.</Note> : (
              <div className="divide-y divide-hair">
                {Object.entries(PURPOSE).map(([p, [title, hint]]) => {
                  const a = autos[p] ?? {}, t = tplOf(a)
                  return (
                    <div key={p} className="py-4 first:pt-0">
                      {p === 'payment_reminder' ? <div><p className="text-[14px] font-medium">{title}</p><p className="text-[13px] text-mut">{hint}</p></div>
                        : <Toggle label={title} hint={hint} checked={!!a.enabled} onChange={(v) => setA(p, { enabled: v })} />}
                      {(a.enabled || p === 'payment_reminder') && (
                        <div className="mt-3 space-y-3 sm:pl-[52px]">
                          <select className="field sm:w-96" value={a.template ? `${a.template}|${a.language}` : ''} aria-label={`${title} template`}
                            onChange={(e) => { const [template, language] = e.target.value.split('|'); const n = templates.find((x) => x.name === template && x.language === language)?.variables ?? 0; setA(p, { template, language, variables: Array.from({ length: n }, (_, k) => a.variables?.[k] ?? '') }) }}>
                            <option value="">Choose a template</option>
                            {templates.map((x) => <option key={`${x.name}|${x.language}`} value={`${x.name}|${x.language}`}>{x.name} ({x.language})</option>)}
                          </select>
                          {t && <p className="rounded-xl bg-mist px-3 py-2 text-[13.5px] text-ink/80">{t.body || 'This template has no body text.'}</p>}
                          {t && t.variables > 0 && (
                            <div className="grid gap-2 sm:grid-cols-2">
                              {Array.from({ length: t.variables }, (_, k) => (
                                <label key={k} className="flex items-center gap-2 text-[13px] font-medium"><span className="w-12 shrink-0 text-mut">{`{{${k + 1}}}`}</span>
                                  <select className="field py-1.5 text-[14px]" value={a.variables?.[k] ?? ''} onChange={(e) => { const v = [...(a.variables ?? [])]; v[k] = e.target.value; setA(p, { variables: v }) }}>
                                    <option value="">Choose a value</option>{Object.entries(VAR_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                                  </select>
                                </label>
                              ))}
                            </div>
                          )}
                          {a.variables?.includes('custom') && <input className="field" maxLength={500} placeholder="Fixed text for the placeholder set to Fixed text" value={a.custom ?? ''} onChange={(e) => setA(p, { custom: e.target.value })} />}
                          {p === 'follow_up' && (
                            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Outcomes that send a follow-up">
                              {OUTCOMES.map((o) => { const on = a.outcomes?.includes(o); return <button key={o} type="button" aria-pressed={on} onClick={() => setA(p, { outcomes: on ? a.outcomes?.filter((x) => x !== o) : [...(a.outcomes ?? []), o] })} className={cx('rounded-full border px-3 py-1 text-[13px]', on ? 'border-ink bg-ink text-white' : 'border-line hover:border-ink/30')}>{o}</button> })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
            <SaveRow busy={busy} msg={msg} onSave={() => void save()} />
          </Section>
          <SendMessage templates={templates ?? []} preset={autos.payment_reminder} onSent={loadMessages} />
          <Section title="Message history" lead="Delivery status updates arrive through the receipts webhook. Failed messages caused by a temporary problem are retried automatically up to three times." actions={<Button size="sm" variant="ghost" onClick={loadMessages}>Refresh</Button>}>
            {messages === null ? <Skeleton className="h-24" /> : !messages.length ? <p className="text-[14px] text-mut">No messages sent yet.</p> : (
              <ul className="divide-y divide-hair">
                {messages.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-2.5 text-[14px]">
                    <span className="w-28 shrink-0 text-[13px] text-mut">{fmtWhen(m.created_at)}</span>
                    <span className="min-w-0 flex-1"><span className="font-medium">{m.to_number}</span> <span className="text-mut">· {m.template} · {PURPOSE[m.purpose]?.[0] ?? 'Manual'}</span>{m.error && <span className="block text-[13px] text-bad">{m.error}</span>}</span>
                    <Pill tone={m.status === 'failed' ? 'bad' : m.status === 'read' || m.status === 'delivered' ? 'ok' : m.status === 'retrying' ? 'warn' : 'info'}>{m.status === 'retrying' ? 'Retrying' : m.status[0].toUpperCase() + m.status.slice(1)}</Pill>
                    {m.status === 'failed' && <Button size="sm" variant="ghost" onClick={() => void hub.retryMessage(m.id).then(loadMessages).catch(loadMessages)}>Retry</Button>}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}
      {i.status !== 'disconnected' && <ActivityLog provider="whatsapp" refresh={tick} />}
    </div>
  )
}

function SendMessage({ templates, preset, onSent }: { templates: Template[]; preset?: Auto; onSent: () => void }) {
  const [f, setF] = useState({ phone: '', key: preset?.template ? `${preset.template}|${preset.language}` : '', vars: [] as string[], purpose: 'payment_reminder' })
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null)
  const t = templates.find((x) => `${x.name}|${x.language}` === f.key)
  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (!t) return
    if (!confirm(`Send "${t.name}" to ${f.phone}? Meta charges your account for this message.`)) return
    setBusy(true); setNote(null)
    try {
      const r = await hub.send({ phone: f.phone, template: t.name, language: t.language, variables: f.vars.slice(0, t.variables), purpose: f.purpose })
      setNote(r.status === 'failed' ? { tone: 'bad', text: r.error ?? 'WhatsApp refused the message.' } : { tone: 'ok', text: 'Sent. Delivery status appears in the history below.' }); onSent()
    } catch (x) { setNote({ tone: 'bad', text: err(x) }) } finally { setBusy(false) }
  }
  return (
    <Section title="Send a message" lead="For payment reminders and one-off follow-ups to a customer.">
      <form onSubmit={send} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-[13px] font-medium">Customer phone<input className="field mt-1" required type="tel" placeholder="+919876543210" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
          <label className="text-[13px] font-medium">Template
            <select className="field mt-1" required value={f.key} onChange={(e) => setF({ ...f, key: e.target.value, vars: [] })}><option value="">Choose a template</option>{templates.map((x) => <option key={`${x.name}|${x.language}`} value={`${x.name}|${x.language}`}>{x.name} ({x.language})</option>)}</select>
          </label>
          <label className="text-[13px] font-medium">Type
            <select className="field mt-1" value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}><option value="payment_reminder">Payment reminder</option><option value="follow_up">Follow-up</option></select>
          </label>
        </div>
        {t?.body && <p className="rounded-xl bg-mist px-3 py-2 text-[13.5px] text-ink/80">{t.body}</p>}
        {t && t.variables > 0 && (
          <div className="grid gap-2 sm:grid-cols-2">{Array.from({ length: t.variables }, (_, k) => (
            <label key={k} className="flex items-center gap-2 text-[13px]"><span className="w-12 shrink-0 text-mut">{`{{${k + 1}}}`}</span><input className="field" required maxLength={900} value={f.vars[k] ?? ''} onChange={(e) => { const v = [...f.vars]; v[k] = e.target.value; setF({ ...f, vars: v }) }} /></label>
          ))}</div>
        )}
        <Button size="sm" disabled={busy || !t}>{busy ? 'Sending…' : 'Send message'}</Button>
        {note && <Note tone={note.tone}>{note.text}</Note>}
      </form>
    </Section>
  )
}

/* ================= CRM ================= */
const CRM: { p: Provider; blurb: string }[] = [
  { p: 'hubspot', blurb: 'Contacts, notes and lead status, with your own private app token.' },
  { p: 'salesforce', blurb: 'Leads, call tasks and lead status, signing in with Salesforce.' },
  { p: 'crm_rest', blurb: 'Any CRM with a REST API: your address, your key, your endpoints.' },
]
export function CrmPanel({ list, onChanged, tick, initial }: PanelProps & { initial?: Provider }) {
  const [p, setP] = useState<Provider>(initial ?? CRM.find((c) => isLive(list.get(c.p)))?.p ?? 'hubspot')
  const i = list.get(p)
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3" role="tablist" aria-label="CRM">
        {CRM.map((c) => (
          <button key={c.p} role="tab" aria-selected={p === c.p} onClick={() => setP(c.p)} className={cx('rounded-2xl border bg-white p-4 text-left transition', p === c.p ? 'border-ink ring-1 ring-ink' : 'border-line hover:border-ink/30')}>
            <span className="flex items-center justify-between gap-2"><span className="font-semibold">{NAMES[c.p]}</span>{isLive(list.get(c.p)) && <Pill tone="ok">Connected</Pill>}{list.get(c.p)?.status === 'expired' && <Pill tone="warn">Expired</Pill>}</span>
            <span className="mt-1 block text-[13px] text-mut">{c.blurb}</span>
          </button>
        ))}
      </div>
      {i && <CrmConnector key={p} i={i} onChanged={onChanged} tick={tick} />}
    </div>
  )
}

function CrmConnector({ i, onChanged, tick }: { i: Integration; onChanged: () => void; tick: number }) {
  const p = i.provider
  const [detail, setDetail] = useState<IntegrationDetail | null>(null)
  const [s, setS] = useState<Record<string, unknown>>(i.settings)
  const [mapRows, setMapRows] = useState<[string, string][]>([])
  const [days, setDays] = useState(7)
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState<{ where: string; tone: 'ok' | 'bad' | 'warn'; text: string } | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [reconnect, setReconnect] = useState(false)
  const live = isLive(i)
  useEffect(() => { void hub.get(p).then((d) => { setDetail(d); setS(d.settings); setMapRows(Object.entries(d.mapping ?? {})) }).catch(() => {}) }, [p, tick])
  const statusMap = (s.status_map ?? {}) as Record<string, string>
  const save = async () => {
    setBusy('save'); setNote(null)
    try { await hub.saveSettings(p, { ...s, mapping: Object.fromEntries(mapRows.filter(([a, b]) => a.trim() && b)) }); setNote({ where: 'save', tone: 'ok', text: 'Saved.' }); onChanged() } catch (x) { setNote({ where: 'save', tone: 'bad', text: err(x) }) } finally { setBusy('') }
  }
  const doImport = async () => {
    setBusy('import'); setNote(null); setResult(null)
    try { setResult(await hub.importCrm(p)); onChanged() } catch (x) { setNote({ where: 'sync', tone: 'bad', text: err(x) }); onChanged() } finally { setBusy('') }
  }
  const doExport = async () => {
    setBusy('export'); setNote(null)
    try { const r = await hub.exportCrm(p, days); setNote({ where: 'sync', tone: r.failed ? 'warn' : 'ok', text: `${r.exported} calls written to ${NAMES[p]}${r.failed ? `, ${r.failed} failed (see Activity)` : ''}${r.skipped ? `, ${r.skipped} skipped (no matching record)` : ''}.` }); onChanged() } catch (x) { setNote({ where: 'sync', tone: 'bad', text: err(x) }) } finally { setBusy('') }
  }
  const connectForm = p === 'salesforce'
    ? <OAuthConnect provider="salesforce" i={i} label="Connect with Salesforce" what="You sign in on Salesforce's own page. Pulse gets access to leads, contacts and tasks through the API, and can be removed in Salesforce at any time." />
    : p === 'hubspot' ? <HubSpotForm connected={i.status !== 'disconnected'} onDone={() => { setReconnect(false); onChanged() }} /> : <RestForm rest={detail?.rest ?? i.rest ?? null} onDone={() => { setReconnect(false); onChanged() }} />
  return (
    <>
      {i.status === 'disconnected' ? <Section title={`Connect ${NAMES[p]}`}>{connectForm}</Section> : (
        <ConnectionBar i={i} onChanged={onChanged} onReconnect={() => (p === 'salesforce' ? void hub.connect('salesforce').then((r) => r.redirect && window.location.assign(r.redirect)).catch((x) => setNote({ where: 'sync', tone: 'bad', text: err(x) })) : setReconnect((v) => !v))}>
          {reconnect && <div className="mt-4 border-t border-hair pt-4">{connectForm}</div>}
        </ConnectionBar>
      )}
      {live && (
        <>
          <Section title="Sync now" lead="Import brings records into your leads (matched by phone, so nothing is duplicated). Export writes recent call results back.">
            <div className="flex flex-wrap items-end gap-3">
              <Button onClick={() => void doImport()} disabled={!!busy}>{busy === 'import' ? 'Importing…' : `Import from ${NAMES[p]}`}</Button>
              <label className="text-[13px] font-medium">Export calls from the last
                <select className="field mt-1 w-32" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[1, 7, 30].map((d) => <option key={d} value={d}>{d === 1 ? '24 hours' : `${d} days`}</option>)}</select>
              </label>
              <Button variant="ghost" onClick={() => void doExport()} disabled={!!busy}>{busy === 'export' ? 'Exporting…' : 'Export call results'}</Button>
            </div>
            {result && <div className="mt-3"><ResultNote r={result} /></div>}
            {note?.where === 'sync' && <div className="mt-3"><Note tone={note.tone}>{note.text}</Note></div>}
          </Section>
          <Section title="Automations">
            <div className="space-y-4">
              <Toggle label="Write every finished call to the CRM" hint={p === 'crm_rest' ? 'POSTs the call result to your export path.' : `Adds a ${p === 'hubspot' ? 'note' : 'completed task'} with the outcome and summary to the matching ${p === 'hubspot' ? 'contact' : 'lead or contact'}.`} checked={s.export_calls !== false} onChange={(v) => setS({ ...s, export_calls: v })} />
              {p !== 'crm_rest' && <Toggle label="Create a record when none matches" hint="Otherwise calls to numbers that are not in the CRM are skipped." checked={!!s.create_missing} onChange={(v) => setS({ ...s, create_missing: v })} />}
              <Toggle label="Send new Pulse leads to the CRM" hint={p === 'crm_rest' ? 'POSTs each new lead to your lead path.' : 'Leads you add or import in Pulse (not those that came from this CRM).'} checked={!!s.push_new_leads} onChange={(v) => setS({ ...s, push_new_leads: v })} />
              {p !== 'crm_rest' && <Toggle label="Update lead status from the call outcome" checked={!!s.update_status} onChange={(v) => setS({ ...s, update_status: v })} />}
              {p !== 'crm_rest' && !!s.update_status && (
                <div className="space-y-2 sm:pl-[52px]">
                  {p === 'hubspot' && <label className="block text-[13px] font-medium">Status property<input className="field mt-1 sm:w-72" value={String(s.status_property ?? '')} onChange={(e) => setS({ ...s, status_property: e.target.value })} /></label>}
                  <p className="text-[13px] text-mut">{p === 'hubspot' ? 'Internal values of that property, for example CONNECTED or OPEN_DEAL.' : 'Exact Lead Status values from your Salesforce picklist.'} Leave a row empty to keep the status.</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {OUTCOMES.map((o) => (
                      <label key={o} className="flex items-center gap-2 text-[13px]"><span className="w-28 shrink-0">{o}</span><input className="field py-1.5 text-[14px]" maxLength={80} value={statusMap[o] ?? ''} onChange={(e) => setS({ ...s, status_map: { ...statusMap, [o]: e.target.value } })} aria-label={`Status for ${o}`} /></label>
                    ))}
                  </div>
                </div>
              )}
              <label className="block text-[13px] font-medium">Country code for numbers without one
                <div className="relative mt-1 w-28"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mut">+</span><input className="field pl-7" inputMode="numeric" maxLength={3} value={String(s.country ?? '91')} onChange={(e) => setS({ ...s, country: e.target.value.replace(/\D/g, '') })} /></div>
              </label>
            </div>
          </Section>
          <Section title="Field mapping" lead={`Which ${NAMES[p]} field fills which lead field when importing. Two fields mapped to Name are joined (first and last name); for Phone the first one with a value is used.`}>
            <div className="space-y-2">
              {mapRows.map(([src, dest], n) => (
                <div key={n} className="flex items-center gap-2">
                  <input className="field py-1.5 font-mono text-[13.5px]" placeholder={p === 'salesforce' ? 'Salesforce field, e.g. MobilePhone' : 'CRM field'} value={src} maxLength={120} onChange={(e) => setMapRows((r) => r.map((x, k) => (k === n ? [e.target.value, x[1]] : x)))} aria-label="CRM field" />
                  <span className="text-mut">→</span>
                  <select className="field w-40 py-1.5" value={dest} onChange={(e) => setMapRows((r) => r.map((x, k) => (k === n ? [x[0], e.target.value] : x)))} aria-label="Lead field">{Object.entries(FIELD_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  <Button size="sm" variant="ghost" onClick={() => setMapRows((r) => r.filter((_, k) => k !== n))} aria-label="Remove row">Remove</Button>
                </div>
              ))}
              <Button size="sm" variant="ghost" onClick={() => setMapRows((r) => [...r, ['', 'name']])}>Add a field</Button>
            </div>
            <SaveRow busy={busy === 'save'} msg={note?.where === 'save' ? note.text : ''} onSave={() => void save()} label="Save automations and mapping" />
          </Section>
        </>
      )}
      {i.status !== 'disconnected' && <ActivityLog provider={p} refresh={tick} />}
    </>
  )
}

function HubSpotForm({ connected, onDone }: { connected: boolean; onDone: () => void }) {
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [e, setE] = useState('')
  const submit = async (ev: FormEvent) => {
    ev.preventDefault(); setBusy(true); setE('')
    try { await hub.connect('hubspot', { token }); setToken(''); onDone() } catch (x) { setE(err(x)) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-[14px] text-mut">In HubSpot: Settings → Integrations → Private apps → Create a private app. Give it the scopes <span className="font-mono text-[13px]">crm.objects.contacts.read</span> and <span className="font-mono text-[13px]">crm.objects.contacts.write</span>, then copy its access token.</p>
      <label className="block text-[13px] font-medium">Private app access token
        <input className="field mt-1 font-mono text-[13.5px]" type="password" autoComplete="off" required={!connected} placeholder={connected ? 'Saved. Paste a new token to replace it.' : 'pat-…'} value={token} onChange={(x) => setToken(x.target.value.trim())} />
      </label>
      <Button disabled={busy || !token}>{busy ? 'Checking with HubSpot…' : 'Connect HubSpot'}</Button>
      {e && <Note tone="bad">{e}</Note>}
    </form>
  )
}

function RestForm({ rest, onDone }: { rest: Record<string, string> | null; onDone: () => void }) {
  const [f, setF] = useState({ base_url: rest?.base_url ?? '', auth_header: rest?.auth_header ?? 'Authorization', auth_value: '', test_path: rest?.test_path ?? '/', import_path: rest?.import_path ?? '', export_path: rest?.export_path ?? '', lead_path: rest?.lead_path ?? '' })
  const [busy, setBusy] = useState(false)
  const [e, setE] = useState('')
  const submit = async (ev: FormEvent) => {
    ev.preventDefault(); setBusy(true); setE('')
    try { await hub.connect('crm_rest', f); onDone() } catch (x) { setE(err(x)) } finally { setBusy(false) }
  }
  const field = (k: keyof typeof f, label: string, hint: string, ph = '', type = 'text') => (
    <label className="block text-[13px] font-medium">{label}
      <input className="field mt-1 font-mono text-[13.5px]" type={type} autoComplete="off" spellCheck={false} placeholder={ph} value={f[k]} onChange={(x) => setF({ ...f, [k]: x.target.value })} />
      <span className="mt-1 block font-normal text-mut">{hint}</span>
    </label>
  )
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      {field('base_url', 'API address', 'Must start with https:// and be reachable on the internet.', 'https://crm.example.com/api')}
      {field('auth_header', 'Auth header name', 'Usually Authorization or X-API-Key.')}
      {field('auth_value', 'Auth header value', rest ? 'Saved. Leave empty to keep it.' : 'For example: Bearer abc123. Stored encrypted.', rest ? '••••••••' : 'Bearer …', 'password')}
      {field('test_path', 'Test path (GET)', 'Pulse calls this to check the connection.', '/me')}
      {field('import_path', 'Contacts path (GET)', 'Returns a JSON list of contacts, or { data: [...] }.', '/contacts')}
      {field('export_path', 'Call results path (POST)', 'Receives each finished call as JSON.', '/activities')}
      {field('lead_path', 'New lead path (POST, optional)', 'Receives new Pulse leads when that automation is on.', '/contacts')}
      <div className="sm:col-span-2 flex flex-wrap items-center gap-3"><Button disabled={busy}>{busy ? 'Testing the connection…' : rest ? 'Save and reconnect' : 'Connect'}</Button></div>
      {e && <div className="sm:col-span-2"><Note tone="bad">{e}</Note></div>}
    </form>
  )
}


