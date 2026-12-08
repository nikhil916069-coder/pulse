// SQLite storage via Node's built-in node:sqlite (no native dependency).
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { config } from './config.ts'

mkdirSync(dirname(config.dbPath), { recursive: true })
export const db = new DatabaseSync(config.dbPath)
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, business TEXT NOT NULL,
  password_hash TEXT NOT NULL, plan TEXT NOT NULL DEFAULT 'starter', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, voice TEXT NOT NULL DEFAULT 'Polly.Kajal-Neural', language TEXT NOT NULL DEFAULT 'en-IN',
  objective TEXT NOT NULL, instructions TEXT NOT NULL DEFAULT '', greeting TEXT NOT NULL DEFAULT '',
  transfer_number TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL REFERENCES agents(id), name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Scheduled', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
  name TEXT NOT NULL, phone TEXT NOT NULL, city TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL REFERENCES agents(id), contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
  campaign_id TEXT, direction TEXT NOT NULL DEFAULT 'outbound', to_number TEXT NOT NULL,
  provider TEXT NOT NULL, provider_sid TEXT, status TEXT NOT NULL DEFAULT 'queued',
  outcome TEXT, summary TEXT, lead_score INTEGER, duration_sec INTEGER NOT NULL DEFAULT 0,
  transcript TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL DEFAULT (datetime('now')), ended_at TEXT
);
CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT, company TEXT,
  topic TEXT, message TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  call_id TEXT REFERENCES calls(id) ON DELETE SET NULL, agent_id TEXT,
  name TEXT NOT NULL, phone TEXT NOT NULL, programme TEXT, date TEXT NOT NULL, time TEXT NOT NULL,
  notes TEXT, status TEXT NOT NULL DEFAULT 'confirmed', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id, date, time);
CREATE INDEX IF NOT EXISTS idx_calls_user ON calls(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_contacts_campaign ON contacts(campaign_id, status);
`)

// Per-client agents: 'knowledge' names a knowledge pack (e.g. getpros = knowledge/getpros); 'demo' lists it on the website.
for (const col of ["knowledge TEXT", "demo INTEGER NOT NULL DEFAULT 0", "client TEXT"]) {
  try { db.exec(`ALTER TABLE agents ADD COLUMN ${col}`) } catch { /* already there */ }
}

try { db.exec('ALTER TABLE calls ADD COLUMN recording INTEGER NOT NULL DEFAULT 0') } catch { /* already there */ }

// CRM: the account's own leads, moved through stages and called by an agent.
db.exec(`
CREATE TABLE IF NOT EXISTS crm_leads (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT, company TEXT, source TEXT NOT NULL DEFAULT 'Manual',
  stage TEXT NOT NULL DEFAULT 'New', value INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '',
  last_call_id TEXT, last_outcome TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_crm_user ON crm_leads(user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_crm_phone ON crm_leads(user_id, phone);
`)

// Accounts: role (user/admin) and subscription. 'free' accounts get 30-second test calls and no bulk calling.
for (const col of ["role TEXT NOT NULL DEFAULT 'user'", "subscription TEXT NOT NULL DEFAULT 'free'", 'paid_until TEXT', 'last_seen TEXT', 'phone TEXT']) {
  try { db.exec(`ALTER TABLE users ADD COLUMN ${col}`) } catch { /* already there */ }
}
db.exec(`
CREATE TABLE IF NOT EXISTS usage_events (
  id TEXT PRIMARY KEY, user_id TEXT, call_id TEXT, kind TEXT NOT NULL, provider TEXT NOT NULL,
  units INTEGER NOT NULL, unit TEXT NOT NULL, cost_inr REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_usage_time ON usage_events(created_at);
CREATE INDEX IF NOT EXISTS idx_usage_user ON usage_events(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_usage_call ON usage_events(call_id);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, amount_inr INTEGER NOT NULL,
  plan TEXT NOT NULL, months INTEGER NOT NULL DEFAULT 1, method TEXT NOT NULL DEFAULT 'manual', note TEXT,
  created_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_payments_time ON payments(created_at);
CREATE TABLE IF NOT EXISTS upgrade_requests (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, plan TEXT NOT NULL,
  message TEXT, status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`)
// Admins named in ADMIN_EMAILS (comma separated) get the admin role at start-up.
for (const e of (process.env.ADMIN_EMAILS ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)) db.prepare("UPDATE users SET role = 'admin' WHERE email = ?").run(e)
// A subscription past its paid-until date falls back to free.
db.exec("UPDATE users SET subscription = 'free' WHERE subscription != 'free' AND paid_until IS NOT NULL AND paid_until < datetime('now')")

export const uid = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 16)}`

type Row = Record<string, unknown>
export const q = {
  get: <T = Row>(sql: string, ...p: (string | number | null)[]) => db.prepare(sql).get(...p) as T | undefined,
  all: <T = Row>(sql: string, ...p: (string | number | null)[]) => db.prepare(sql).all(...p) as T[],
  run: (sql: string, ...p: (string | number | null)[]) => db.prepare(sql).run(...p),
}

// Model lines keep input and output tokens apart (they are priced differently); exact = counts came from the provider.
for (const col of ['units_out INTEGER NOT NULL DEFAULT 0', 'exact INTEGER NOT NULL DEFAULT 0']) {
  try { db.exec(`ALTER TABLE usage_events ADD COLUMN ${col}`) } catch { /* already there */ }
}
// Which AI engines handled a call, for the admin panel (for example "sarvam" or "sarvam+gemini").
try { db.exec('ALTER TABLE calls ADD COLUMN engines TEXT') } catch { /* already there */ }

// Voice engine per agent: 'sarvam' (Sarvam speech + voice, Sarvam 105B model), 'gemini' (Gemini Live native audio) or 'cartesia' (Cartesia agent).
try { db.exec("ALTER TABLE agents ADD COLUMN engine TEXT NOT NULL DEFAULT 'sarvam'") } catch { /* already there */ }
/** The starter agents every account gets: Meera on Sarvam, Gunnybhai on Gemini and Siya on Cartesia. */
export function addStarterAgents(userId: string, which: ('sarvam' | 'gemini' | 'cartesia')[] = ['sarvam', 'gemini', 'cartesia']) {
  const add = db.prepare('INSERT INTO agents (id, user_id, name, objective, instructions, voice, engine) VALUES (?,?,?,?,?,?,?)')
  if (which.includes('sarvam')) add.run(uid('agt'), userId, 'Meera', 'Qualify new enquiries and book a call with our team', 'Be warm and brief. Ask about their need, budget and timeline.', 'priya', 'sarvam')
  if (which.includes('gemini')) add.run(uid('agt'), userId, 'Gunnybhai', 'Qualify new enquiries and book a call with our team', 'Friendly and confident, like a helpful elder brother. Ask about their need, budget and timeline, then book a call.', 'Puck', 'gemini')
  if (which.includes('cartesia')) add.run(uid('agt'), userId, 'Siya', 'Qualify new enquiries and book a call with our team', 'Warm, polite and quick. Ask about their need, budget and timeline, then book a call.', '4459a9a5-69d6-4680-b970-e13dc51845b6', 'cartesia')
}
// Existing accounts get Gunnybhai once, so every account can compare the two engines.
for (const u of db.prepare("SELECT id FROM users WHERE id NOT IN (SELECT user_id FROM agents WHERE engine = 'gemini')").all() as { id: string }[]) addStarterAgents(u.id, ['gemini'])
// Existing accounts get Siya (Cartesia) once. The earlier "Cartesia Test" agent becomes that account's Siya.
db.exec("UPDATE agents SET name = 'Siya' WHERE name = 'Cartesia Test' AND engine = 'cartesia'")
for (const u of db.prepare("SELECT id FROM users WHERE id NOT IN (SELECT user_id FROM agents WHERE engine = 'cartesia')").all() as { id: string }[]) addStarterAgents(u.id, ['cartesia'])
// Engines are never mixed: any agent left on the old mixed engine moves to Gemini Live with a Gemini voice.
db.exec("UPDATE agents SET engine = 'gemini', voice = 'Puck' WHERE engine NOT IN ('sarvam', 'gemini', 'cartesia', 'deepgram')")
try { db.exec('ALTER TABLE agents ADD COLUMN cartesia_agent_id TEXT') } catch { /* already there */ }
// Leads: interest after each call (Hot / Warm / Cold / Not reached), the last call's summary and score, and the list it came from.
for (const col of ['interest TEXT', 'last_summary TEXT', 'lead_score INTEGER', 'city TEXT', 'campaign_id TEXT']) {
  try { db.exec(`ALTER TABLE crm_leads ADD COLUMN ${col}`) } catch { /* already there */ }
}
db.exec('CREATE TABLE IF NOT EXISTS cartesia_tools (name TEXT PRIMARY KEY, tool_id TEXT NOT NULL, spec TEXT NOT NULL)')
// Calling provider per campaign (twilio / exotel); empty = the server default.
try { db.exec('ALTER TABLE campaigns ADD COLUMN provider TEXT') } catch { /* already there */ }
// Provider error text for a call that could not be placed (admin panel only; customers see a plain message).
try { db.exec('ALTER TABLE calls ADD COLUMN error TEXT') } catch { /* already there */ }
db.exec(`UPDATE calls SET error = summary, summary = 'The call could not be placed. Check the number and try again; if it keeps failing, contact support.'
  WHERE status = 'failed' AND error IS NULL AND (summary LIKE 'Error:%' OR summary LIKE 'Twilio:%' OR summary LIKE 'Exotel:%')`)
// Session version per account: bumped on password change so old tokens stop working.
try { db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0') } catch { /* already there */ }

/* ---------- Inbound calling ---------- */
// Each business phone number belongs to one account and is answered by one of that account's agents.
// Numbers are assigned by an admin only, so no account can claim another business's calls.
db.exec(`
CREATE TABLE IF NOT EXISTS phone_numbers (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL, provider TEXT NOT NULL DEFAULT 'twilio',
  number TEXT NOT NULL UNIQUE, label TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_numbers_user ON phone_numbers(user_id);
CREATE TABLE IF NOT EXISTS business_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  about TEXT NOT NULL DEFAULT '', greeting TEXT NOT NULL DEFAULT '', hours TEXT NOT NULL DEFAULT '',
  locations TEXT NOT NULL DEFAULT '', contact TEXT NOT NULL DEFAULT '', policies TEXT NOT NULL DEFAULT '',
  faq TEXT NOT NULL DEFAULT '', booking_info TEXT NOT NULL DEFAULT '',
  open_days TEXT NOT NULL DEFAULT '1,2,3,4,5,6', open_hour INTEGER NOT NULL DEFAULT 10, close_hour INTEGER NOT NULL DEFAULT 19,
  slot_minutes INTEGER NOT NULL DEFAULT 30, slot_capacity INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', price TEXT NOT NULL DEFAULT '', duration_min INTEGER,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_services_user ON services(user_id);
CREATE TABLE IF NOT EXISTS support_requests (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  call_id TEXT REFERENCES calls(id) ON DELETE SET NULL, kind TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_requests_user ON support_requests(user_id, status, created_at);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', link TEXT,
  read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read, created_at);
`)
// Inbound call details: which business number was called, what the caller wanted, and whether a person was needed.
// transferred: 0 none, 1 transfer started, 2 a person answered, 3 nobody answered.
for (const col of ['business_number TEXT', 'intent TEXT', 'requirement TEXT', 'human_needed INTEGER NOT NULL DEFAULT 0', 'transferred INTEGER NOT NULL DEFAULT 0']) {
  try { db.exec(`ALTER TABLE calls ADD COLUMN ${col}`) } catch { /* already there */ }
}
try { db.exec('CREATE INDEX IF NOT EXISTS idx_calls_sid ON calls(provider_sid)') } catch { /* ignore */ }
for (const col of ['address TEXT', 'updated_at TEXT']) {
  try { db.exec(`ALTER TABLE bookings ADD COLUMN ${col}`) } catch { /* already there */ }
}
