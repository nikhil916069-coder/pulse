import type { ReactNode } from 'react'
import { CodeBlock } from '../components/ui'
import { useSeo } from '../hooks/useSeo'

const BASE = 'https://api.getprospulse.example/v1'

const SECTIONS: { id: string; title: string; body: ReactNode; code?: { label: string; code: string }[] }[] = [
  {
    id: 'getting-started', title: 'Getting started',
    body: <p>The Pulse API is a JSON-over-HTTPS interface for creating agents, placing calls and reading results. All requests go to <code className="font-mono text-[14px]">{BASE}</code>. Responses use standard HTTP status codes and ISO 8601 timestamps in UTC.</p>,
    code: [{ label: 'curl', code: `curl ${BASE}/agents \\\n  -H "Authorization: Bearer $PULSE_API_KEY"` }],
  },
  {
    id: 'authentication', title: 'Authentication',
    body: <p>Authenticate with a secret key sent as a bearer token. Keys are scoped to a workspace and can be rotated from settings. Keep keys on your server; never ship them in browser or mobile code.</p>,
    code: [{ label: 'Header', code: `Authorization: Bearer pk_test_xxxxxxxxxxxxxxxx` }],
  },
  {
    id: 'agents', title: 'Agents',
    body: <p>An agent bundles a voice, a language, an instruction brief and optional tools such as calendar booking. Create one per role, then reuse it across calls and campaigns.</p>,
    code: [{ label: 'POST /agents', code: `const res = await fetch("${BASE}/agents", {\n  method: "POST",\n  headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },\n  body: JSON.stringify({\n    name: "Clinic receptionist",\n    voice: "v-arjun",\n    language: "te-IN",\n    instructions: "Book consultations and share clinic timings.",\n    tools: ["calendar.book"]\n  })\n})` }],
  },
  {
    id: 'calls', title: 'Calls',
    body: <p>Start a single outbound call by passing an agent and a phone number in E.164 format. The call runs asynchronously; poll the call or listen for webhooks to get the transcript, summary and outcome.</p>,
    code: [
      { label: 'POST /calls', code: `curl -X POST ${BASE}/calls \\\n  -H "Authorization: Bearer $PULSE_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"agent_id":"agt_123","to":"+919800000000","metadata":{"lead_id":"L-88"}}'` },
      { label: 'Response', code: `{\n  "id": "call_9f2c",\n  "status": "queued",\n  "agent_id": "agt_123",\n  "to": "+919800000000",\n  "created_at": "2026-12-04T09:30:00Z"\n}` },
    ],
  },
  {
    id: 'campaigns', title: 'Campaigns',
    body: <p>Campaigns call a list of contacts within a calling window, with retry rules for unanswered numbers. Contacts on your do-not-call list are skipped automatically.</p>,
    code: [{ label: 'Python', code: `import requests\n\nrequests.post("${BASE}/campaigns", headers=auth, json={\n    "agent_id": "agt_123",\n    "contacts_csv_url": "https://example.com/leads.csv",\n    "window": {"start": "10:00", "end": "19:00", "tz": "Asia/Kolkata"},\n    "retries": 2\n})` }],
  },
  {
    id: 'webhooks', title: 'Webhooks',
    body: <p>Register an HTTPS endpoint to receive events such as <code className="font-mono text-[14px]">call.completed</code> and <code className="font-mono text-[14px]">appointment.booked</code>. Each request carries a signature header; verify it with your signing secret before trusting the payload.</p>,
    code: [{ label: 'call.completed', code: `{\n  "type": "call.completed",\n  "data": {\n    "id": "call_9f2c",\n    "outcome": "booked",\n    "duration_seconds": 142,\n    "summary": "Booked site visit for Saturday 11am."\n  }\n}` }],
  },
  {
    id: 'errors', title: 'Errors',
    body: (
      <>
        <p>Errors return a JSON body with a machine-readable code and a human-readable message.</p>
        <ul className="mt-4 space-y-1.5 text-[15px]">
          <li><code className="font-mono">400</code> invalid request, check the message for the field</li>
          <li><code className="font-mono">401</code> missing or invalid API key</li>
          <li><code className="font-mono">404</code> resource not found</li>
          <li><code className="font-mono">429</code> rate limited, retry after the indicated delay</li>
          <li><code className="font-mono">5xx</code> something went wrong on our side</li>
        </ul>
      </>
    ),
    code: [{ label: 'Error body', code: `{\n  "error": { "code": "invalid_phone", "message": "'to' must be in E.164 format" }\n}` }],
  },
]

export default function Docs() {
  useSeo('Documentation', 'Guides and reference for the planned Pulse REST API.')
  return (
    <div className="container-x py-14 lg:py-20">
      <div className="grid gap-10 lg:grid-cols-[220px_1fr] lg:gap-16">
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <nav aria-label="Documentation">
            <p className="mb-3 text-[13px] font-semibold text-mut">On this page</p>
            <ul className="flex flex-wrap gap-2 lg:flex-col lg:gap-0.5">
              {SECTIONS.map((s) => (
                <li key={s.id}><a href={`#${s.id}`} className="block rounded-lg px-3 py-1.5 text-[14.5px] font-medium text-ink-2 ring-1 ring-line hover:bg-mist lg:ring-0">{s.title}</a></li>
              ))}
            </ul>
          </nav>
        </aside>
        <div className="min-w-0 max-w-3xl">
          <h1 className="text-[clamp(34px,4.6vw,52px)] font-extrabold leading-[1.05]">API documentation</h1>
          <div className="mt-6 rounded-xl bg-gold-soft px-5 py-4 text-[15px] text-[#5C4100]">
            This is a preview of the planned interface. Endpoints, fields and the host <code className="font-mono">api.getprospulse.example</code> are illustrative and may change before release.
          </div>
          {SECTIONS.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-28 border-t border-line pt-10 mt-12">
              <h2 className="text-[28px] font-bold">{s.title}</h2>
              <div className="mt-4 text-[16px] leading-relaxed text-mut">{s.body}</div>
              {s.code?.map((c) => <CodeBlock key={c.label} label={c.label} code={c.code} className="mt-5" />)}
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
