import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Lock } from 'lucide-react'
import { Button, Logo, Waveform } from '../components/ui'
import { GoogleButton } from '../components/GoogleButton'
import { useSeo } from '../hooks/useSeo'
import { IS_MOCK, auth } from '../services/api'
import { adminLock } from '../services/admin'

function Shell({ line, children }: { line: string; children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <div className="relative hidden overflow-hidden bg-ink p-12 lg:flex lg:flex-col lg:justify-between">
        <Link to="/" aria-label="Pulse home"><Logo light /></Link>
        <div>
          <Waveform bars={44} className="h-16 opacity-80" />
          <p className="mt-8 max-w-sm font-head text-3xl font-semibold leading-tight text-white">{line}</p>
        </div>
        <p className="text-[13px] text-white/45">AI voice agents for Indian businesses</p>
      </div>
      <div className="flex flex-col px-5 py-8 sm:px-10">
        <div className="flex items-center justify-between">
          <Link to="/" className="lg:hidden" aria-label="Pulse home"><Logo /></Link>
          <Link to="/" className="ml-auto text-[14px] font-semibold text-mut hover:text-ink">Back to home</Link>
        </div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">{children}</div>
      </div>
    </div>
  )
}

/** Admin panel: one field, the admin password (ADMIN_PASSWORD on the server). */
function AdminLogin() {
  useSeo('Admin login', 'Open the Pulse admin panel.')
  const nav = useNavigate()
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!pw) return setErr('Enter the admin password.')
    setErr(''); setBusy(true)
    try { await auth.adminLogin(pw); nav('/admin') } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  if (auth.current()?.role === 'admin' && localStorage.getItem('pulse.token') && adminLock.token()) return <Navigate to="/admin" replace />
  return (
    <Shell line="Spend, revenue, calls and recordings across every account.">
      <span className="grid size-12 place-items-center rounded-2xl bg-ink text-white"><Lock className="size-5" /></span>
      <h1 className="mt-5 text-[32px]">Admin login</h1>
      <p className="mt-2 text-mut">For Pulse administrators only. Customers <Link to="/login" className="font-semibold text-ink underline underline-offset-4">log in here</Link>.</p>
      <form onSubmit={submit} noValidate className="mt-8 space-y-5">
        <div>
          <label className="label" htmlFor="adm-pw">Admin password</label>
          <input id="adm-pw" type="password" autoComplete="current-password" className="field" value={pw} onChange={(e) => setPw(e.target.value)} aria-invalid={!!err} aria-describedby={err ? 'adm-err' : undefined} autoFocus />
        </div>
        {err && <p id="adm-err" className="text-[13.5px] text-bad" role="alert">{err}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? 'Checking' : 'Open admin panel'}</Button>
      </form>
    </Shell>
  )
}

export default function Login({ admin = false }: { admin?: boolean }) {
  return admin ? <AdminLogin /> : <UserLogin />
}

function UserLogin() {
  useSeo('Log in', 'Log in to your Pulse workspace.')
  const nav = useNavigate()
  const [params] = useSearchParams()
  const next = /^\/app(\/|$)/.test(params.get('next') ?? '') ? params.get('next')! : '/app'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({})
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const errs: typeof errors = {}
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.email = 'Enter a valid email address.'
    if (!password) errs.password = 'Enter your password.'
    setErrors(errs)
    if (Object.keys(errs).length) return
    setBusy(true)
    try { await auth.login(email, password); nav(next) } catch (err) { setErrors({ form: err instanceof Error && err.message ? err.message : 'We could not log you in. Check your details and try again.' }) } finally { setBusy(false) }
  }

  if (auth.current() && localStorage.getItem('pulse.token')) return <Navigate to={next} replace />
  return (
    <Shell line="Every call answered. Every lead followed up.">
      <h1 className="text-[32px]">Welcome back</h1>
      <p className="mt-2 text-mut">New to Pulse? <Link to="/signup" className="font-semibold text-ink underline underline-offset-4">Create an account</Link></p>
      <form onSubmit={submit} noValidate className="mt-8 space-y-5">
        <div>
          <label className="label" htmlFor="li-email">Work email</label>
          <input id="li-email" type="email" autoComplete="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!errors.email} aria-describedby={errors.email ? 'li-email-err' : undefined} />
          {errors.email && <p id="li-email-err" className="mt-1.5 text-[13.5px] text-bad">{errors.email}</p>}
        </div>
        <div>
          <label className="label" htmlFor="li-pass">Password</label>
          <input id="li-pass" type="password" autoComplete="current-password" className="field" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!errors.password} aria-describedby={errors.password ? 'li-pass-err' : undefined} />
          {errors.password && <p id="li-pass-err" className="mt-1.5 text-[13.5px] text-bad">{errors.password}</p>}
        </div>
        {errors.form && <p className="text-[13.5px] text-bad" role="alert">{errors.form}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? 'Logging in' : 'Log in'}</Button>
      </form>
      <GoogleButton next={next} text="signin_with" />
      {IS_MOCK && <p className="mt-6 rounded-lg bg-mist px-4 py-3 text-[13px] text-mut">Preview mode: no account is checked on a server. Any email and password will sign you in locally for this browser session.</p>}
    </Shell>
  )
}
