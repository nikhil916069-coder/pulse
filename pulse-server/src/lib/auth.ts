// Password hashing (scrypt) and HS256 JWTs using node:crypto only.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { config } from '../config.ts'
import { q } from '../db.ts'

/** Each account's session version: raising it signs out every device that holds an older token. */
const versionOf = (sub: string) => q.get<{ v: number }>('SELECT token_version v FROM users WHERE id = ?', sub)?.v

export function hashPassword(pw: string) {
  const salt = randomBytes(16).toString('hex')
  return `scrypt$${salt}$${scryptSync(pw, salt, 64).toString('hex')}`
}
export function verifyPassword(pw: string, stored: string) {
  const [, salt, hash] = stored.split('$')
  if (!salt || !hash) return false
  const a = Buffer.from(hash, 'hex'), b = scryptSync(pw, salt, 64)
  return a.length === b.length && timingSafeEqual(a, b)
}

const b64 = (s: Buffer | string) => Buffer.from(s).toString('base64url')
export function signToken(sub: string) {
  const header = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const now = Math.floor(Date.now() / 1000)
  const body = b64(JSON.stringify({ sub, v: versionOf(sub) ?? 0, iat: now, exp: now + config.jwtTtlHours * 3600 }))
  const sig = createHmac('sha256', config.jwtSecret).update(`${header}.${body}`).digest('base64url')
  return `${header}.${body}.${sig}`
}
export function verifyToken(token: string): string | null {
  const [h, b, s] = token.split('.')
  if (!h || !b || !s) return null
  const expected = createHmac('sha256', config.jwtSecret).update(`${h}.${b}`).digest()
  const given = Buffer.from(s, 'base64url')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const p = JSON.parse(Buffer.from(b, 'base64url').toString()) as { sub: string; exp: number; v?: number }
    if (!(p.exp > Date.now() / 1000)) return null
    const v = versionOf(p.sub)
    return v !== undefined && (p.v ?? 0) === v ? p.sub : null // deleted account or signed out everywhere
  } catch { return null }
}

export interface AuthedRequest extends Request { userId?: string }
export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '')
  const sub = token ? verifyToken(token) : null
  if (!sub) return res.status(401).json({ error: 'Sign in required.' })
  req.userId = sub
  next()
}

/* ---------- admin panel unlock: a second password (ADMIN_PASSWORD in .env) on top of the admin's own login ---------- */
const ADMIN_TTL_HOURS = 8
export function signAdminToken(sub: string) {
  const header = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const now = Math.floor(Date.now() / 1000)
  const body = b64(JSON.stringify({ sub, scope: 'admin', iat: now, exp: now + ADMIN_TTL_HOURS * 3600 }))
  const sig = createHmac('sha256', config.jwtSecret).update(`admin.${header}.${body}`).digest('base64url')
  return `${header}.${body}.${sig}`
}
/** True when the token was issued by /api/admin/unlock to this same account and has not expired. */
export function verifyAdminToken(token: string, sub: string) {
  const [h, b, s] = token.split('.')
  if (!h || !b || !s) return false
  const expected = createHmac('sha256', config.jwtSecret).update(`admin.${h}.${b}`).digest()
  const given = Buffer.from(s, 'base64url')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false
  try {
    const p = JSON.parse(Buffer.from(b, 'base64url').toString()) as { sub: string; scope: string; exp: number }
    return p.scope === 'admin' && p.sub === sub && p.exp > Date.now() / 1000
  } catch { return false }
}
/** Constant-time comparison of the typed admin password with ADMIN_PASSWORD. */
export function adminPasswordMatches(given: string) {
  const want = process.env.ADMIN_PASSWORD ?? ''
  if (!want) return false
  const a = createHmac('sha256', config.jwtSecret).update(given).digest(), b = createHmac('sha256', config.jwtSecret).update(want).digest()
  return timingSafeEqual(a, b)
}
