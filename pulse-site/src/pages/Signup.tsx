import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Button, Logo, Pill, Waveform } from '../components/ui'
import { useSeo } from '../hooks/useSeo'
import { PRICING } from '../config/site'
import { IS_MOCK, auth } from '../services/api'
import { GoogleButton } from '../components/GoogleButton'

type F = { name: string; email: string; business: string; password: string }

export default function Signup() {
  useSeo('Create your account', 'Start a free Pulse trial and build your first AI voice agent.')
  const nav = useNavigate()
  const [params] = useSearchParams()
  const plan = PRICING.find((p) => p.id === params.get('plan'))
  const [f, setF] = useState<F>({ name: '', email: '', business: '', password: '' })
  const [errors, setErrors] = useState<Partial<Record<keyof F | 'form', string>>>({})
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const errs: typeof errors = {}
    if (!f.name.trim()) errs.name = 'Please enter your name.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) errs.email = 'Enter a valid work email.'
    if (!f.business.trim()) errs.business = 'Please enter your business name.'
    if (f.password.length < 8 || !/[A-Za-z]/.test(f.password) || !/\d/.test(f.password)) errs.password = 'Use at least 8 characters with a letter and a number.'
    setErrors(errs)
    if (Object.keys(errs).length) { document.getElementById(`su-${Object.keys(errs)[0]}`)?.focus(); return }
    setBusy(true)
    try { await auth.signup({ ...f, plan: plan?.id }); nav('/app') } catch (err) { setErrors({ form: err instanceof Error && err.message ? err.message : 'We could not create your account. Please try again.' }) } finally { setBusy(false) }
  }

  const input = (k: keyof F, label: string, type: string, auto: string, hint?: string) => (
    <div>
      <label className="label" htmlFor={`su-${k}`}>{label}</label>
      <input id={`su-${k}`} type={type} autoComplete={auto} className="field" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} aria-invalid={!!errors[k]} aria-describedby={errors[k] ? `su-${k}-err` : hint ? `su-${k}-hint` : undefined} />
      {errors[k] ? <p id={`su-${k}-err`} className="mt-1.5 text-[13.5px] text-bad">{errors[k]}</p> : hint && <p id={`su-${k}-hint`} className="mt-1.5 text-[13px] text-mut">{hint}</p>}
    </div>
  )

  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <div className="relative hidden overflow-hidden bg-ink p-12 lg:flex lg:flex-col lg:justify-between">
        <Link to="/" aria-label="Pulse home"><Logo light /></Link>
        <div>
          <Waveform bars={44} className="h-16 opacity-80" />
          <p className="mt-8 max-w-sm font-head text-3xl font-bold leading-tight text-white">Your first agent can be taking calls today.</p>
        </div>
        <p className="text-[13px] text-white/45">AI voice agents for Indian businesses</p>
      </div>
      <div className="flex flex-col px-5 py-8 sm:px-10">
        <div className="flex items-center justify-between">
          <Link to="/" className="lg:hidden" aria-label="Pulse home"><Logo /></Link>
          <Link to="/" className="ml-auto text-[14px] font-semibold text-mut hover:text-ink">Back to home</Link>
        </div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
          <h1 className="text-[34px] font-extrabold">Create your account</h1>
          <p className="mt-2 text-mut">Already have one? <Link to="/login" className="font-semibold text-ink underline underline-offset-4">Log in</Link></p>
          {plan && (
            <div className="mt-6 flex items-center justify-between rounded-xl bg-mist px-4 py-3">
              <span className="text-[14.5px]">Selected plan: <strong>{plan.name}</strong></span>
              <Link to="/pricing" className="text-[13.5px] font-semibold text-mut hover:text-ink">Change</Link>
            </div>
          )}
          <form onSubmit={submit} noValidate className="mt-8 space-y-5">
            {input('name', 'Full name', 'text', 'name')}
            {input('email', 'Work email', 'email', 'email')}
            {input('business', 'Business name', 'text', 'organization')}
            {input('password', 'Password', 'password', 'new-password', 'At least 8 characters, with a letter and a number.')}
            {errors.form && <p className="text-[13.5px] text-bad" role="alert">{errors.form}</p>}
            <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? 'Creating account' : 'Create account'}</Button>
            <p className="text-[13px] text-mut">By creating an account you agree to our <Link to="/terms" className="underline">terms</Link> and <Link to="/privacy" className="underline">privacy policy</Link>.</p>
          </form>
          <GoogleButton text="signup_with" />
          {IS_MOCK && <div className="mt-6 flex items-start gap-3 rounded-lg bg-mist px-4 py-3 text-[13px] text-mut"><Pill tone="gold" dot={false}>Preview</Pill><span>Preview mode: no account is created on a server. Details stay in this browser session only.</span></div>}
        </div>
      </div>
    </div>
  )
}
