// Small request helpers: input validation and async error forwarding.
import type { NextFunction, Request, Response } from 'express'

export class HttpError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status } }

export const wrap = (fn: (req: Request, res: Response) => Promise<unknown> | unknown) =>
  (req: Request, res: Response, next: NextFunction) => { Promise.resolve(fn(req, res)).catch(next) }

type Rule = { required?: boolean; max?: number; min?: number; email?: boolean; phone?: boolean; oneOf?: string[] }
/** Validates and trims string fields from req.body. Throws 400 with the first problem. */
export function fields<K extends string>(body: unknown, rules: Record<K, Rule>): Record<K, string> {
  const src = (body ?? {}) as Record<string, unknown>
  const out = {} as Record<K, string>
  for (const k of Object.keys(rules) as K[]) {
    const r = rules[k]
    const v = typeof src[k] === 'string' ? (src[k] as string).trim() : src[k] == null ? '' : String(src[k])
    if (r.required && !v) throw new HttpError(400, `${k} is required.`)
    if (v) {
      if (r.max && v.length > r.max) throw new HttpError(400, `${k} must be at most ${r.max} characters.`)
      if (r.min && v.length < r.min) throw new HttpError(400, `${k} must be at least ${r.min} characters.`)
      if (r.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new HttpError(400, `${k} must be a valid email.`)
      if (r.phone && !/^\+[1-9]\d{7,14}$/.test(v.replace(/[\s-]/g, ''))) throw new HttpError(400, `${k} must be in international format, e.g. +919876543210.`)
      if (r.oneOf && !r.oneOf.includes(v)) throw new HttpError(400, `${k} must be one of: ${r.oneOf.join(', ')}.`)
    }
    out[k] = r.phone ? v.replace(/[\s-]/g, '') : v
  }
  return out
}
