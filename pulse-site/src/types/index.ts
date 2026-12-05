// Domain types shared by the UI and the API service layer.
// These mirror what a future backend will return; today they are filled by mock data.

export type CallOutcome = 'Booked' | 'Qualified' | 'Callback' | 'Not interested' | 'No answer'
export type CampaignStatus = 'Running' | 'Paused' | 'Scheduled' | 'Completed'

export interface User { id: string; name: string; email: string; business: string; plan?: string; role?: 'user' | 'admin'; subscription?: string; paidUntil?: string | null }

export interface VoiceProfile {
  id: string
  agentName: string
  role: string
  language: string
  style: string
  useCase: string
  color: string
  /** URL of a real audio sample. Leave undefined until an actual recording exists. */
  sampleUrl?: string
}

export interface Agent {
  id: string
  name: string
  voiceId: string
  language: string
  objective: string
  instructions: string
}

export interface Contact { id: string; name: string; phone: string; city: string; outcome: CallOutcome; durationSec: number; at: string }

export interface Campaign {
  id: string
  name: string
  agent: string
  status: CampaignStatus
  total: number
  done: number
  booked: number
  createdAt: string
}

export interface DashboardMetrics {
  totalCalls: number
  connected: number
  qualified: number
  booked: number
  conversionRate: number
  avgDurationSec: number
  daily: { day: string; calls: number; connected: number }[]
}

export interface PricingPlan {
  id: string
  name: string
  blurb: string
  /** Monthly price in INR. null = "Talk to sales". Editable placeholder values, not verified rates. */
  monthly: number | null
  includedMinutes: string
  perMinute: string
  features: string[]
  highlighted?: boolean
  cta: string
}

export interface Industry {
  slug: string
  name: string
  tagline: string
  useCase: string
  workflow: string[]
  outcomes: string[]
  sampleScript: { who: 'agent' | 'caller'; text: string }[]
}
