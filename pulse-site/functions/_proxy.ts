// Cloudflare Pages Functions: the browser only ever talks to the Pages address. These functions forward
// /api/* and the live-voice socket /agent/* to pulse-server through its Cloudflare tunnel.
// Set in Cloudflare Pages → Settings → Variables and secrets (encrypted):
//   BACKEND_URL  the tunnel address, e.g. https://xxxx.trycloudflare.com (update it when the tunnel changes)
//   EDGE_SECRET  a long random string, the same value as EDGE_SECRET in pulse-server/.env
// The backend address and the secret never reach the browser.
export interface Env { BACKEND_URL?: string; EDGE_SECRET?: string }
type Ctx = { request: Request; env: Env }

export async function forward({ request, env }: Ctx): Promise<Response> {
  const base = (env.BACKEND_URL ?? '').trim().replace(/\/$/, '')
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(base)) return json(503, 'Pulse is starting up. Try again in a minute.')
  const url = new URL(request.url)
  const headers = new Headers(request.headers)
  headers.delete('host')
  // The visitor's real address, vouched for by the shared secret (the server ignores it without the secret).
  headers.set('X-Pulse-Client-IP', request.headers.get('CF-Connecting-IP') ?? '')
  if (env.EDGE_SECRET) headers.set('X-Pulse-Edge', env.EDGE_SECRET)
  else headers.delete('X-Pulse-Edge')
  try {
    // WebSocket upgrades pass straight through: Cloudflare returns the 101 response with the socket attached.
    return await fetch(base + url.pathname + url.search, {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      redirect: 'manual',
    })
  } catch {
    return json(502, 'Pulse is offline right now. Try again in a minute.')
  }
}

const json = (status: number, error: string) => new Response(JSON.stringify({ error }), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
