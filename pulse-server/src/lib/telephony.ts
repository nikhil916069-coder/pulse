// Phone providers in one place. Each provider only rings the number and streams the call audio to our
// bridge (lib/voicebridge.ts); the agent's own engine (Sarvam or Gemini Live) does all the talking.
// To add a new calling platform later (Plivo, Vonage, Knowlarity...), add one entry to PROVIDERS.
import { config, features } from '../config.ts'
import { startOutboundCall } from './twilio.ts'
import { startExotelCall } from './exotel.ts'
import { startPlivoCall } from './plivo.ts'

export type PhoneProviderId = 'twilio' | 'exotel' | 'plivo'
type PhoneProvider = {
  id: PhoneProviderId
  label: string
  /** Shown to customers: what this provider is good for. Never contains keys or numbers. */
  about: string
  ready: () => boolean
  dial: (to: string, callId: string) => Promise<string>
}

export const PROVIDERS: PhoneProvider[] = [
  { id: 'twilio', label: 'Twilio', about: 'Live calls worldwide, including India', ready: features.twilio, dial: (to, id) => startOutboundCall(to, id) },
  { id: 'plivo', label: 'Plivo', about: 'Live calls in India and worldwide', ready: features.plivo, dial: (to, id) => startPlivoCall(to, id) },
  { id: 'exotel', label: 'Exotel', about: 'Indian numbers (ExoPhone caller ID)', ready: features.exotel, dial: (to, id) => startExotelCall(to, id) },
]

/** The default provider: VOICE_PROVIDER when it is set up, else the first one that is ready. */
export function defaultProvider(): PhoneProviderId | null {
  const want = PROVIDERS.find((p) => p.id === config.voiceProvider && p.ready())
  return (want ?? PROVIDERS.find((p) => p.ready()))?.id ?? null
}

/** Picks the provider for one call. An unknown or not-set-up choice is refused rather than silently swapped. */
export function pickProvider(choice?: string | null): PhoneProviderId | 'simulation' {
  if (choice) {
    const p = PROVIDERS.find((x) => x.id === choice)
    if (!p) throw new Error(`Unknown calling provider "${choice}".`)
    if (!p.ready()) throw new Error(`${p.label} is not set up on this server yet.`)
    return p.id
  }
  return defaultProvider() ?? 'simulation'
}

export const dialWith = (id: PhoneProviderId, to: string, callId: string) => PROVIDERS.find((p) => p.id === id)!.dial(to, callId)

/** Safe list for the app: names and status only. */
export const providerList = () => ({
  default: defaultProvider(),
  providers: PROVIDERS.map((p) => ({ id: p.id, label: p.label, about: p.about, ready: p.ready() })),
})
