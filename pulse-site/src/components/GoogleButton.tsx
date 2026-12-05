import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { auth } from '../services/api'

const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''
type Gsi = { accounts: { id: { initialize: (o: object) => void; renderButton: (el: HTMLElement, o: object) => void } } }
declare global { interface Window { google?: Gsi } }

let script: Promise<void> | null = null
const loadGsi = () => (script ??= new Promise<void>((ok, fail) => {
  const s = document.createElement('script')
  s.src = 'https://accounts.google.com/gsi/client'
  s.async = true
  s.onload = () => ok()
  s.onerror = () => { script = null; fail(new Error('Google sign-in could not load.')) }
  document.head.appendChild(s)
}))

/** "Continue with Google". Renders nothing until the server has a GOOGLE_CLIENT_ID. */
export function GoogleButton({ next = '/app', text = 'continue_with' }: { next?: string; text?: 'continue_with' | 'signin_with' | 'signup_with' }) {
  const box = useRef<HTMLDivElement>(null)
  const nav = useNavigate()
  const [clientId, setClientId] = useState<string | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { void fetch(`${API_URL}/public-config`).then((r) => r.json()).then((c) => setClientId(c.googleClientId || null)).catch(() => {}) }, [])
  useEffect(() => {
    if (!clientId || !box.current) return
    let gone = false
    loadGsi().then(() => {
      if (gone || !box.current || !window.google) return
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async (r: { credential: string }) => {
          setErr('')
          try { await auth.google(r.credential); nav(next) } catch (x) { setErr((x as Error).message) }
        },
      })
      window.google.accounts.id.renderButton(box.current, { theme: 'outline', size: 'large', shape: 'pill', text, width: Math.min(400, box.current.clientWidth || 360) })
    }).catch((x) => setErr((x as Error).message))
    return () => { gone = true }
  }, [clientId, next, nav, text])
  if (!clientId) return null
  return (
    <div>
      <div className="my-6 flex items-center gap-3 text-[13px] text-mut"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
      <div ref={box} className="flex min-h-[44px] justify-center" />
      {err && <p role="alert" className="mt-2 text-center text-[13.5px] text-bad">{err}</p>}
    </div>
  )
}
