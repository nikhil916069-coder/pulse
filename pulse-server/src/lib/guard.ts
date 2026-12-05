// Who is calling, and brute-force protection for the admin password.
import { isIP } from 'node:net'
import { timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Request } from 'express'
import { HttpError } from './http.ts'
import { adminPasswordMatches } from './auth.ts'

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
/**
 * The visitor's real address. X-Forwarded-For is never trusted (anyone can send it). Through our Cloudflare Pages
 * forwarder (with the shared EDGE_SECRET) its X-Pulse-Client-IP is used. Otherwise, only when the request
 * arrives from this machine, i.e. through the Cloudflare tunnel, do we use Cloudflare's CF-Connecting-IP,
 * which Cloudflare sets itself and visitors cannot forge through the tunnel.
 */
export function clientIp(req: Request) {
  const sock = req.socket.remoteAddress ?? ''
  const edgeIp = String(req.headers['x-pulse-client-ip'] ?? '').trim()
  if (fromEdge(req) && isIP(edgeIp)) return edgeIp
  const cf = String(req.headers['cf-connecting-ip'] ?? '').trim()
  return LOOPBACK.has(sock) && isIP(cf) ? cf : sock
}

/**
 * True when the request came through our own Cloudflare Pages forwarder (pulse-site/functions): it carries
 * EDGE_SECRET, which only the forwarder and this server know. Without EDGE_SECRET set, nothing is trusted.
 */
export function fromEdge(req: Request | IncomingMessage) {
  const secret = (process.env.EDGE_SECRET ?? '').trim()
  const given = String(req.headers['x-pulse-edge'] ?? '')
  if (secret.length < 32 || given.length !== secret.length) return false
  return timingSafeEqual(Buffer.from(given), Buffer.from(secret))
}

const perKey = new Map<string, { n: number; t: number }>()
let global = { n: 0, t: Date.now() }
const WINDOW = 15 * 60_000, PER_KEY = 5, GLOBAL_PER_HOUR = 25
/**
 * Checks the admin password. Five wrong tries per address per 15 minutes, and at most 25 wrong tries per hour
 * from everyone together, so rotating addresses cannot be used to guess it. The unlock inside the admin panel
 * (already signed in as an admin) skips the shared counter, so outsiders cannot lock the owner out of it.
 */
export function checkAdminPassword(key: string, given: unknown, opts: { global?: boolean } = { global: true }) {
  const useGlobal = opts.global !== false
  const now = Date.now()
  if (now - global.t > 3600_000) global = { n: 0, t: now }
  const a = perKey.get(key)
  if (useGlobal && global.n >= GLOBAL_PER_HOUR) throw new HttpError(429, 'Admin login is paused for a while after too many wrong passwords. Try again later.')
  if (a && now - a.t < WINDOW && a.n >= PER_KEY) throw new HttpError(429, 'Too many wrong admin passwords. Try again in 15 minutes.')
  if (!adminPasswordMatches(String(given ?? ''))) {
    perKey.set(key, a && now - a.t < WINDOW ? { n: a.n + 1, t: a.t } : { n: 1, t: now })
    if (useGlobal) global.n++
    if (global.n === GLOBAL_PER_HOUR) console.warn('[admin] admin login paused: too many wrong passwords in the last hour')
    throw new HttpError(403, 'Admin password is incorrect.')
  }
  perKey.delete(key)
  if (perKey.size > 5000) perKey.clear()
}
