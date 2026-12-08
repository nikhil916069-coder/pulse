import express, { type NextFunction, type Request, type Response } from 'express'
import cors from 'cors'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { aiProvider, assertConfig, config, features, voiceProvider } from './config.ts'
import './db.ts'
import { api } from './routes/api.ts'
import { admin } from './routes/admin.ts'
import { twilio } from './routes/twilio.ts'
import { exotel } from './routes/exotel.ts'
import { plivo } from './routes/plivo.ts'
import { attachVoiceBridge } from './lib/voicebridge.ts'
import { getClip } from './lib/sarvam.ts'
import { HttpError } from './lib/http.ts'
import { startDialler } from './lib/calls.ts'
// Integration Hub: each module registers its automations on the event bus when imported.
import './integrations/google.ts'
import './integrations/whatsapp.ts'
import './integrations/crm.ts'
import { startIntegrationJobs } from './integrations/events.ts'
import { v1 } from './integrations/restapi.ts'
import { hooks } from './routes/hooks.ts'

assertConfig()
// Log and keep serving instead of exiting on one bad request (calls in progress stay up).
process.on('uncaughtException', (e) => console.error('[fatal] uncaught', e))
process.on('unhandledRejection', (e) => console.error('[fatal] unhandled rejection', e))
const app = express()
app.disable('x-powered-by')
// Proxy headers are not trusted: the real visitor address comes from lib/guard.ts clientIp().
app.set('trust proxy', false)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()')
  // Only our own code runs; Google sign-in and Google Fonts are the only outside sources. The mic worklet loads from blob:.
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self' blob: https://accounts.google.com", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com",
    "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data: blob: https:", "media-src 'self' blob:", "connect-src 'self' https://accounts.google.com",
    "frame-src https://accounts.google.com", "worker-src 'self' blob:", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '))
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000')
  next()
})
app.use('/twilio', (req, res, next) => { res.on('finish', () => console.log('[twilio]', req.method, req.originalUrl.split('?')[0], '->', res.statusCode)); next() })
// Sarvam voice clips played by Twilio (<Play>): short-lived, unguessable ids.
app.get('/audio/:file', (req, res) => {
  const wav = getClip(String(req.params.file).replace(/\.wav$/, ''))
  if (!wav) return res.status(404).end()
  res.type('audio/wav').send(wav)
})
app.use('/twilio', express.urlencoded({ extended: false }), twilio)
app.use('/exotel', express.json(), express.urlencoded({ extended: false }), exotel)
app.use('/plivo', (req, res, next) => { res.on('finish', () => console.log('[plivo]', req.method, req.originalUrl.split('?')[0], '->', res.statusCode)); next() })
app.use('/plivo', express.json(), express.urlencoded({ extended: false }), plivo)
// OAuth callbacks and provider webhooks (verified by state / signature, not by a Pulse sign-in).
app.use(hooks)
// Public REST API for the user's own systems: API-key auth, no browser CORS (server-to-server).
app.use('/v1', express.json({ limit: '100kb' }), v1)
app.use('/api/admin', cors({ origin: config.corsOrigins }), express.json({ limit: '1mb' }), admin)
app.use('/api', cors({ origin: config.corsOrigins }), express.json({ limit: '2mb' }), api)
// The built website (pulse-site/dist), so one public URL serves the site, the API and the voice socket.
const SITE_DIR = resolve(process.env.SITE_DIR || '../pulse-site/dist')
if (existsSync(resolve(SITE_DIR, 'index.html'))) {
  app.use(express.static(SITE_DIR, { index: false, maxAge: '1h', setHeaders: (res, file) => { if (file.includes(`${'assets'}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable') } }))
  // Single-page app: any other GET that is not an API or webhook path gets index.html.
  app.get(/^\/(?!api\/|twilio\/|exotel\/|plivo\/|audio\/|agent\/|v1\/|hooks\/|oauth\/).*/, (_req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(resolve(SITE_DIR, 'index.html')) })
  console.log('Serving website from', SITE_DIR)
}
app.use((_req, res) => res.status(404).json({ error: 'Not found.' }))
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
  if (err instanceof SyntaxError) return res.status(400).json({ error: 'Invalid JSON body.' })
  console.error(err)
  res.status(500).json({ error: 'Something went wrong on our side.' })
})

const server = app.listen(config.port, () => {
  console.log(`Pulse API on http://localhost:${config.port}`)
  console.log(`  AI: ${aiProvider() === 'none' ? 'off (set GEMINI_API_KEY or ANTHROPIC_API_KEY)' : aiProvider()} · Calls: ${voiceProvider() === 'simulation' ? 'simulation (add Exotel or Twilio keys)' : voiceProvider()} · WhatsApp: ${features.whatsapp() ? 'on' : 'off'}`)
  startDialler()
  startIntegrationJobs()
})
attachVoiceBridge(server)
