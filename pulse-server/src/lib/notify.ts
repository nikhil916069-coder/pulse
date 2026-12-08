// Outbound notifications after a call: signed webhook + optional WhatsApp message.
import { createHmac } from 'node:crypto'
import { config, features } from '../config.ts'
import { q, uid } from '../db.ts'

export async function sendWebhook(event: string, data: unknown) {
  if (!features.webhook()) return
  const body = JSON.stringify({ event, created_at: new Date().toISOString(), data })
  const sig = createHmac('sha256', config.webhook.secret || 'unsigned').update(body).digest('hex')
  try {
    await fetch(config.webhook.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pulse-Signature': `sha256=${sig}` }, body })
  } catch (err) { console.error('[webhook] delivery failed:', err) }
}

/** Sends a WhatsApp text through the Meta WhatsApp Cloud API. `to` in international format without '+'. */
export async function sendWhatsApp(to: string, text: string) {
  if (!features.whatsapp()) return false
  const res = await fetch(`https://graph.facebook.com/v21.0/${config.whatsapp.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.whatsapp.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: to.replace(/\D/g, ''), type: 'text', text: { body: text } }),
  })
  if (!res.ok) console.error('[whatsapp] send failed:', res.status, await res.text())
  return res.ok
}

/** Sends an SMS from the Twilio number (only when TWILIO_SMS=true; trial accounts can text verified numbers only). */
async function sendSms(to: string, text: string) {
  if (process.env.TWILIO_SMS !== 'true' || !features.twilio()) return false
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.twilio.accountSid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${config.twilio.accountSid}:${config.twilio.authToken}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: to, From: config.twilio.fromNumber, Body: text.slice(0, 600) }),
  })
  if (!res.ok) console.error('[sms] send failed:', res.status)
  return res.ok
}

/** A plain message to a customer (booking confirmed, moved or cancelled) by SMS from the calling number, when enabled.
 *  WhatsApp confirmations go only through the business's own WhatsApp integration (approved templates), never a shared number. */
export async function sendConfirmation(to: string, text: string) {
  if (!/^\+[1-9]\d{7,14}$/.test(to)) return false
  try { return await sendSms(to, text) } catch (e) { console.error('[confirm] failed:', (e as Error).message); return false }
}

/** Tells the business owner about something that needs them: in-app notification, their WhatsApp (if set up) and the webhook. */
export function notifyOwner(userId: string, kind: string, title: string, body: string, link?: string) {
  q.run('INSERT INTO notifications (id, user_id, kind, title, body, link) VALUES (?,?,?,?,?,?)', uid('ntf'), userId, kind, title.slice(0, 160), body.slice(0, 1000), link ?? null)
  const owner = q.get<{ phone: string | null }>('SELECT phone FROM users WHERE id = ?', userId)
  void (async () => {
    if (owner?.phone) await sendWhatsApp(owner.phone, `${title}\n${body}`).catch(() => false)
    await sendWebhook(`owner.${kind}`, { user_id: userId, title, body, link })
  })()
}
