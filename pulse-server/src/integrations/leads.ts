// Shared import logic: rows from Sheets or a CRM become the user's leads, without duplicates.
import { q, uid } from '../db.ts'
import { emit } from './events.ts'
import { toE164 } from './core.ts'

export const LEAD_FIELDS = ['name', 'phone', 'email', 'company', 'notes', 'value'] as const
export type LeadField = (typeof LEAD_FIELDS)[number]
export type LeadInput = Partial<Record<LeadField, unknown>> & { external_id?: string | null }
export type ImportResult = { added: number; updated: number; duplicates: number; invalid: number; errors: string[] }
export const emptyResult = (): ImportResult => ({ added: 0, updated: 0, duplicates: 0, invalid: 0, errors: [] })

const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)

/** Adds one lead for this user. Duplicates are matched by phone number (and by the outside record id when there is one). */
export function importLead(userId: string, row: LeadInput, source: string, country: string, seen: Set<string>, result: ImportResult, updateExisting = false) {
  const phone = toE164(row.phone, country)
  if (!phone) { result.invalid++; if (result.errors.length < 20) result.errors.push(`No valid phone number for "${str(row.name, 40) || 'a row'}".`); return }
  if (seen.has(phone)) { result.duplicates++; return }
  seen.add(phone)
  const name = str(row.name, 100) || 'Unknown'
  const email = str(row.email, 160)
  const valid = email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
  const ext = row.external_id ? str(row.external_id, 120) : null
  const existing = q.get<{ id: string }>(ext
    ? 'SELECT id FROM crm_leads WHERE user_id = ? AND ((external_source = ? AND external_id = ?) OR phone = ?) LIMIT 1'
    : 'SELECT id FROM crm_leads WHERE user_id = ? AND phone = ? LIMIT 1', ...(ext ? [userId, source, ext, phone] : [userId, phone]))
  if (existing) {
    if (!updateExisting) { result.duplicates++; return }
    q.run("UPDATE crm_leads SET name = CASE WHEN ? != 'Unknown' THEN ? ELSE name END, email = COALESCE(?, email), company = COALESCE(NULLIF(?, ''), company), external_source = COALESCE(external_source, ?), external_id = COALESCE(external_id, ?), updated_at = datetime('now') WHERE id = ? AND user_id = ?",
      name, name, valid, str(row.company, 120), ext ? source : null, ext, existing.id, userId)
    result.updated++
    return
  }
  const value = Math.max(0, Math.round(Number(String(row.value ?? '0').replace(/[^\d.]/g, '')) || 0))
  const id = uid('ld')
  q.run('INSERT INTO crm_leads (id, user_id, name, phone, email, company, source, value, notes, external_source, external_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    id, userId, name, phone, valid, str(row.company, 120) || null, source, value, str(row.notes, 2000), ext ? source : null, ext)
  result.added++
  emit(userId, 'lead.created', { lead_id: id, name, phone, email: valid, company: str(row.company, 120) || null, source })
}

/** Applies a column mapping (outside column → lead field) to one row object. */
export function mapRow(row: Record<string, unknown>, mapping: Record<string, string>): LeadInput {
  const out: LeadInput = {}
  for (const [src, dest] of Object.entries(mapping)) {
    if (!(LEAD_FIELDS as readonly string[]).includes(dest)) continue
    const v = row[src]
    if (v == null || v === '') continue
    const k = dest as LeadField
    out[k] = k === 'notes' && out.notes ? `${out.notes}\n${v}` : k === 'name' && out.name ? `${out.name} ${v}` : v
  }
  return out
}

/** Saved column mapping for an integration (outside field → lead field), kept in integration_field_mappings. */
export function getMapping(integrationId: string, userId: string): Record<string, string> {
  const rows = q.all<{ source_field: string; destination_field: string }>('SELECT source_field, destination_field FROM integration_field_mappings WHERE integration_id = ? AND user_id = ?', integrationId, userId)
  return Object.fromEntries(rows.map((r) => [r.source_field, r.destination_field]))
}
export function saveMapping(integrationId: string, userId: string, mapping: Record<string, string>) {
  q.run('DELETE FROM integration_field_mappings WHERE integration_id = ? AND user_id = ?', integrationId, userId)
  for (const [src, dest] of Object.entries(mapping).slice(0, 60)) {
    if (!src || !(LEAD_FIELDS as readonly string[]).includes(dest)) continue
    q.run('INSERT INTO integration_field_mappings (id, user_id, integration_id, source_field, destination_field) VALUES (?,?,?,?,?)', uid('ifm'), userId, integrationId, src.slice(0, 120), dest)
  }
}
/** Checks a mapping sent by the browser: plain strings, known lead fields, phone mapped. */
export function cleanMapping(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (raw && typeof raw === 'object') for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && (LEAD_FIELDS as readonly string[]).includes(v) && k.length <= 120) out[k] = v
  }
  return out
}
