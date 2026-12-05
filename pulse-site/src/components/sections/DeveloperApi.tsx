import { useState } from 'react'
import { motion } from 'framer-motion'
import { KeyRound, Webhook, ShieldCheck } from 'lucide-react'
import { Button, CodeBlock, SectionHead, cx } from '../ui'

const SNIPPETS = {
  JavaScript: `// Start an outbound call
const res = await fetch("https://api.getprospulse.example/v1/calls", {
  method: "POST",
  headers: {
    "Authorization": "Bearer " + process.env.PULSE_API_KEY,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    agent_id: "agt_meera",
    to: "+919800000000",
    language: "hinglish",
    metadata: { lead_id: "L-4821" },
  }),
})
const call = await res.json() // { id: "call_9f2", status: "queued" }`,
  Python: `# Start an outbound call
import os, requests

res = requests.post(
    "https://api.getprospulse.example/v1/calls",
    headers={"Authorization": f"Bearer {os.environ['PULSE_API_KEY']}"},
    json={
        "agent_id": "agt_meera",
        "to": "+919800000000",
        "language": "hinglish",
        "metadata": {"lead_id": "L-4821"},
    },
)
call = res.json()  # {"id": "call_9f2", "status": "queued"}`,
}

const WEBHOOK = `{
  "event": "call.completed",
  "call_id": "call_9f2",
  "outcome": "Booked",
  "duration_sec": 192,
  "summary": "Wants a 2BHK in Whitefield. Site visit booked for Sat 11:00.",
  "metadata": { "lead_id": "L-4821" }
}`

type Lang = keyof typeof SNIPPETS

export function DeveloperApi() {
  const [lang, setLang] = useState<Lang>('JavaScript')
  const points = [
    { icon: KeyRound, t: 'Bearer API keys', d: 'Create keys in the dashboard, scope them to the resources they need, and rotate them without downtime.' },
    { icon: Webhook, t: 'Webhooks for every event', d: 'Get call.started, call.completed and transcript.ready pushed to your endpoint as they happen.' },
    { icon: ShieldCheck, t: 'Signed payloads', d: 'Each webhook carries an HMAC signature header so you can verify it came from Pulse.' },
  ]
  return (
    <section id="developers" className="bg-ink py-24 text-white sm:py-28">
      <div className="container-x grid gap-12 lg:grid-cols-[1fr_1.15fr] lg:gap-16">
        <div>
          <SectionHead light title="An API for teams who build" lead="Start calls from your own product, sync results anywhere, and keep your system as the source of truth." />
          <ul className="mt-10 space-y-6">
            {points.map((p) => (
              <li key={p.t} className="flex gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/[.06] ring-1 ring-white/10"><p.icon className="size-5 text-gold" /></span>
                <div><p className="font-semibold">{p.t}</p><p className="mt-1 text-[15px] leading-relaxed text-white/60">{p.d}</p></div>
              </li>
            ))}
          </ul>
          <Button to="/docs" variant="gold" className="mt-10">Read the API docs</Button>
        </div>
        <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.5 }} className="min-w-0 space-y-4">
          <div role="tablist" aria-label="Language" className="inline-flex rounded-xl bg-white/[.06] p-1 ring-1 ring-white/10">
            {(Object.keys(SNIPPETS) as Lang[]).map((l) => (
              <button key={l} role="tab" aria-selected={lang === l} onClick={() => setLang(l)}
                className={cx('rounded-lg px-4 py-1.5 text-[13.5px] font-semibold transition-colors', lang === l ? 'bg-white text-ink' : 'text-white/65 hover:text-white')}>{l}</button>
            ))}
          </div>
          <CodeBlock code={SNIPPETS[lang]} label={`POST /v1/calls · ${lang}`} className="bg-ink-3" />
          <CodeBlock code={WEBHOOK} label="Webhook payload · call.completed" />
        </motion.div>
      </div>
    </section>
  )
}
