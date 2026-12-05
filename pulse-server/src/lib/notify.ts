// Outbound notifications after a call: signed webhook + optional WhatsApp message.
import { createHmac } from 'node:crypto'
import { config, features } from '../config.ts'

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
