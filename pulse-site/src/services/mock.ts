// Mock data for frontend previews only. Not real customer data.
import type { CallOutcome, Campaign, Contact, DashboardMetrics } from '../types'

let seed = 7
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)]

const NAMES = ['Aarav Mehta', 'Priya Nair', 'Rohan Gupta', 'Sneha Iyer', 'Vikram Singh', 'Ananya Rao', 'Karan Patel', 'Divya Menon', 'Arjun Reddy', 'Meera Joshi', 'Rahul Verma', 'Pooja Shah', 'Isha Kapoor', 'Siddharth Das', 'Neha Kulkarni', 'Farhan Ali']
const CITIES = ['Bengaluru', 'Pune', 'Hyderabad', 'Chennai', 'Mumbai', 'Delhi', 'Kochi', 'Jaipur']
const OUTCOMES: CallOutcome[] = ['Booked', 'Qualified', 'Qualified', 'Callback', 'Not interested', 'No answer', 'Booked']

export const mockCampaigns: Campaign[] = [
  { id: 'c1', name: 'Whitefield launch — site visits', agent: 'Meera', status: 'Running', total: 1200, done: 742, booked: 96, createdAt: '2 days ago' },
  { id: 'c2', name: 'Clinic reminders — December', agent: 'Arjun', status: 'Running', total: 480, done: 401, booked: 212, createdAt: '5 days ago' },
  { id: 'c3', name: 'Admissions follow-up', agent: 'Kabir', status: 'Paused', total: 900, done: 318, booked: 41, createdAt: '1 week ago' },
  { id: 'c4', name: 'Cart recovery — weekend', agent: 'Dev', status: 'Completed', total: 650, done: 650, booked: 118, createdAt: '2 weeks ago' },
  { id: 'c5', name: 'Service due — Q4', agent: 'Ananya', status: 'Scheduled', total: 1500, done: 0, booked: 0, createdAt: 'Starts Monday' },
]

export function mockContacts(campaignId?: string): Contact[] {
  seed = campaignId ? campaignId.charCodeAt(1) * 31 : 7
  return Array.from({ length: 14 }, (_, i) => {
    const outcome = pick(OUTCOMES)
    return {
      id: `ct${i}`,
      name: pick(NAMES),
      phone: `+91 9${Math.floor(rand() * 9)}${Math.floor(rand() * 900 + 100)} ${Math.floor(rand() * 90000 + 10000)}`,
      city: pick(CITIES),
      outcome,
      durationSec: outcome === 'No answer' ? 0 : Math.floor(rand() * 260 + 40),
      at: `${Math.floor(rand() * 11) + 1}h ago`,
    }
  })
}

export function mockMetrics(range: '7d' | '30d' | '90d'): DashboardMetrics {
  const mult = range === '7d' ? 1 : range === '30d' ? 4.1 : 11.8
  seed = range.length * 97 + mult * 10
  const days = range === '7d' ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : range === '30d' ? ['W1', 'W2', 'W3', 'W4'] : ['Sep', 'Oct', 'Nov']
  const daily = days.map((day) => {
    const calls = Math.floor((rand() * 500 + 600) * (mult / days.length) * (range === '7d' ? 1 : 1.7))
    return { day, calls, connected: Math.floor(calls * (0.62 + rand() * 0.15)) }
  })
  const totalCalls = daily.reduce((a, d) => a + d.calls, 0)
  const connected = daily.reduce((a, d) => a + d.connected, 0)
  const qualified = Math.floor(connected * 0.34)
  const booked = Math.floor(qualified * 0.48)
  return { totalCalls, connected, qualified, booked, conversionRate: +(booked / connected * 100).toFixed(1), avgDurationSec: 142, daily }
}
