// Editable site content. Change copy, plans, voices and industries here — components read from this file.
import type { Industry, PricingPlan, VoiceProfile } from '../types'

export const BRAND = {
  name: 'Pulse',
  short: 'Pulse',
  email: 'hello@pulsevoice.ai',
  appUrl: '/login',
}

export type NavItem = { label: string; to: string; desc?: string }
export type NavGroup = { label: string; to?: string; items?: NavItem[] }

export const NAV: NavGroup[] = [
  {
    label: 'Product',
    items: [
      { label: 'Platform overview', to: '/product', desc: 'How agents, campaigns and analytics fit together' },
      { label: 'AI voice agents', to: '/voice-agents', desc: 'Voices, languages and agent behaviour' },
      { label: 'Campaigns', to: '/campaigns', desc: 'Call thousands of contacts on a schedule' },
      { label: 'Live demo', to: '/#demo', desc: 'Listen in on a simulated call' },
    ],
  },
  {
    label: 'Solutions',
    items: [
      { label: 'Lead qualification', to: '/product#automations', desc: 'Call every new lead in under a minute' },
      { label: 'Appointment booking', to: '/product#automations', desc: 'Fill calendars without phone tag' },
      { label: 'Inbound reception', to: '/voice-agents', desc: 'Answer every call, day or night' },
      { label: 'Payment reminders', to: '/campaigns', desc: 'Polite, persistent, on schedule' },
    ],
  },
  { label: 'Industries', to: '/industries' },
  { label: 'Integrations', to: '/integrations' },
  { label: 'Pricing', to: '/pricing' },
  {
    label: 'Resources',
    items: [
      { label: 'Documentation', to: '/docs', desc: 'API reference and guides' },
      { label: 'Contact', to: '/contact', desc: 'Talk to our team' },
      { label: 'Privacy policy', to: '/privacy' },
      { label: 'Terms of service', to: '/terms' },
    ],
  },
]

// Languages supported by Sarvam AI speech models.
export const LANGUAGES = ['English', 'Hindi', 'Bengali', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Marathi', 'Gujarati', 'Punjabi', 'Odia']

// Sarvam AI (Bulbul) stock voices offered in the voice library.
export const SARVAM_VOICES = [
  { name: 'Anushka', gender: 'Female', tone: 'Clear, professional' },
  { name: 'Manisha', gender: 'Female', tone: 'Warm, friendly' },
  { name: 'Vidya', gender: 'Female', tone: 'Calm, reassuring' },
  { name: 'Arya', gender: 'Female', tone: 'Bright, upbeat' },
  { name: 'Abhilash', gender: 'Male', tone: 'Confident, direct' },
  { name: 'Karun', gender: 'Male', tone: 'Deep, steady' },
  { name: 'Hitesh', gender: 'Male', tone: 'Energetic, warm' },
]

export const VOICES: VoiceProfile[] = [
  { id: 'v-meera', agentName: 'Meera', role: 'Sales assistant', language: 'Hinglish', style: 'Warm, upbeat', useCase: 'Follows up on enquiries and pitches offers without sounding scripted.', color: '#224188' },
  { id: 'v-dev', agentName: 'Dev', role: 'Customer support agent', language: 'English', style: 'Calm, patient', useCase: 'Resolves order, delivery and account questions from your knowledge base.', color: '#1E9E6A' },
  { id: 'v-ananya', agentName: 'Ananya', role: 'Appointment booking agent', language: 'Hindi', style: 'Friendly, precise', useCase: 'Checks your calendar live and confirms slots with SMS reminders.', color: '#C27A00' },
  { id: 'v-kabir', agentName: 'Kabir', role: 'Lead qualification agent', language: 'English', style: 'Direct, confident', useCase: 'Asks budget, timeline and intent questions, then scores the lead.', color: '#6E5BD8' },
  { id: 'v-lakshmi', agentName: 'Lakshmi', role: 'Recruitment assistant', language: 'Tamil', style: 'Clear, encouraging', useCase: 'Screens applicants, confirms availability and schedules interviews.', color: '#0E7C8C' },
  { id: 'v-arjun', agentName: 'Arjun', role: 'Healthcare receptionist', language: 'Telugu', style: 'Gentle, reassuring', useCase: 'Books consultations, shares clinic timings and routes urgent calls.', color: '#D14343' },
]

// Placeholder prices for layout only. Replace with your real pricing before launch.
export const PRICING: PricingPlan[] = [
  { id: 'starter', name: 'Starter', blurb: 'For a single team trying AI calling.', monthly: 2999, includedMinutes: '500 minutes', perMinute: '₹6 / extra min', cta: 'Start free', features: ['1 AI agent', '2 languages', 'Instant lead calling', 'Call transcripts & summaries', 'Email support'] },
  { id: 'pro', name: 'Professional', blurb: 'For growing teams running daily campaigns.', monthly: 9999, includedMinutes: '2,000 minutes', perMinute: '₹5 / extra min', highlighted: true, cta: 'Start free', features: ['5 AI agents', 'All languages', 'Bulk campaigns', 'Inbound number', 'CRM & calendar sync', 'WhatsApp follow-ups'] },
  { id: 'business', name: 'Business', blurb: 'For multi-location operations.', monthly: 24999, includedMinutes: '6,000 minutes', perMinute: '₹4 / extra min', cta: 'Start free', features: ['20 AI agents', 'Human call transfer', 'Custom API actions', 'Role-based access', 'Priority support'] },
  { id: 'enterprise', name: 'Enterprise', blurb: 'For high volume and custom compliance needs.', monthly: null, includedMinutes: 'Custom volume', perMinute: 'Volume pricing', cta: 'Talk to sales', features: ['Unlimited agents', 'Dedicated numbers', 'SSO & audit logs', 'Custom voice cloning', 'Dedicated success manager', 'SLA'] },
]
export const YEARLY_DISCOUNT = 0.2

export const COMPARISON: { feature: string; values: (string | boolean)[] }[] = [
  { feature: 'AI agents', values: ['1', '5', '20', 'Unlimited'] },
  { feature: 'Included minutes / month', values: ['500', '2,000', '6,000', 'Custom'] },
  { feature: 'Languages', values: ['2', 'All', 'All', 'All + custom'] },
  { feature: 'Bulk campaigns', values: [false, true, true, true] },
  { feature: 'Inbound phone number', values: [false, true, true, true] },
  { feature: 'CRM & calendar integrations', values: [false, true, true, true] },
  { feature: 'Human call transfer', values: [false, false, true, true] },
  { feature: 'Custom API actions', values: [false, false, true, true] },
  { feature: 'SSO & audit logs', values: [false, false, false, true] },
]

export const FAQ: { q: string; a: string }[] = [
  { q: 'What is an AI voice agent?', a: 'Software that holds a natural phone conversation for your business. It listens, understands what the caller means, answers from the information you give it and takes actions such as booking a slot or updating your CRM.' },
  { q: 'How does automated calling work?', a: 'You add contacts from a CSV, your CRM or a website form, choose an agent and set calling hours. The agent dials, talks, logs the outcome and retries unanswered numbers according to your rules.' },
  { q: 'Can I customise the AI voice?', a: 'Yes. Pick a Sarvam AI voice from the library, adjust speaking pace, and write the agent’s instructions in plain language. Custom brand voices are available on Enterprise.' },
  { q: 'Which languages are supported?', a: 'English, Hindi, Bengali, Tamil, Telugu, Kannada, Malayalam, Marathi, Gujarati, Punjabi and Odia, through Sarvam AI. Agents can switch language mid-call when the caller does.' },
  { q: 'Can AI book appointments?', a: 'Yes. Connect Google Calendar or your booking tool and the agent checks availability during the call, confirms a slot and sends a reminder.' },
  { q: 'Can AI integrate with my CRM?', a: 'HubSpot, Salesforce, Zoho CRM and Google Sheets are supported, and anything else can connect through webhooks or the REST API.' },
  { q: 'How is usage billed?', a: 'Each plan includes a monthly bundle of call minutes. Extra minutes are billed per minute at your plan’s rate, and unused minutes do not roll over.' },
  { q: 'Is customer data secure?', a: 'Data is encrypted in transit and at rest, access is role-based, and recordings can be set to auto-delete. Enterprise adds SSO and audit logs.' },
  { q: 'Can I transfer calls to human employees?', a: 'Yes. Set rules like “caller asks for a manager” or “deal above ₹5 lakh” and the agent warm-transfers with a short summary for your team.' },
]

export const INDUSTRIES: Industry[] = [
  { slug: 'real-estate', name: 'Real estate', tagline: 'Turn portal enquiries into site visits.', useCase: 'Call every 99acres, MagicBricks and website lead within a minute, qualify budget and location, and book a site visit.', workflow: ['New enquiry arrives', 'Agent calls in < 60s', 'Qualifies budget, BHK, locality', 'Books site visit', 'Sends brochure on WhatsApp'], outcomes: ['Faster first response', 'Fewer missed leads', 'Visits booked after hours'], sampleScript: [{ who: 'agent', text: 'Hi Rohit, you enquired about a 2BHK in Whitefield. Is now a good time?' }, { who: 'caller', text: 'Yes, what is the price range?' }, { who: 'agent', text: 'Units start around ₹82 lakh. Would Saturday morning work for a visit?' }] },
  { slug: 'healthcare', name: 'Healthcare', tagline: 'A receptionist that never puts patients on hold.', useCase: 'Answer clinic calls, book consultations, share timings and send reminders to cut no-shows.', workflow: ['Patient calls clinic', 'Agent identifies need', 'Checks doctor availability', 'Books and confirms', 'Sends reminder a day before'], outcomes: ['No missed calls', 'Fewer no-shows', 'Front desk freed up'], sampleScript: [{ who: 'caller', text: 'I need to see Dr. Rao this week.' }, { who: 'agent', text: 'Dr. Rao has Thursday at 4:30 or Friday at 11. Which suits you?' }, { who: 'caller', text: 'Thursday, please.' }] },
  { slug: 'education', name: 'Education', tagline: 'Counsel every applicant, not just the first fifty.', useCase: 'Follow up on admission enquiries, answer fee and course questions, and book counselling sessions.', workflow: ['Form submitted', 'Agent calls applicant', 'Answers course & fee questions', 'Books counselling call', 'Updates CRM stage'], outcomes: ['Higher enquiry-to-visit rate', 'Consistent answers', 'Counsellors focus on hot leads'], sampleScript: [{ who: 'agent', text: 'Hello Sneha, thanks for your interest in the BBA programme.' }, { who: 'caller', text: 'Is there a scholarship?' }, { who: 'agent', text: 'Yes, merit scholarships cover up to 40%. Shall I book a counsellor call?' }] },
  { slug: 'ecommerce', name: 'E-commerce', tagline: 'Confirm orders and rescue carts by phone.', useCase: 'Verify COD orders, follow up on abandoned carts and handle delivery questions.', workflow: ['Order placed / cart abandoned', 'Agent calls customer', 'Confirms address & intent', 'Updates order status', 'Triggers WhatsApp receipt'], outcomes: ['Fewer RTO returns', 'Recovered carts', 'Lower support load'], sampleScript: [{ who: 'agent', text: 'Hi, calling to confirm your cash-on-delivery order of two kurtas.' }, { who: 'caller', text: 'Yes, please deliver after 6pm.' }, { who: 'agent', text: 'Noted. Your order is confirmed for evening delivery.' }] },
  { slug: 'financial-services', name: 'Financial services', tagline: 'Reminders and renewals, handled politely.', useCase: 'Run EMI reminders, policy renewals and KYC follow-ups with compliant, consistent scripts.', workflow: ['Due date approaching', 'Agent places reminder call', 'Shares payment link', 'Logs promise-to-pay', 'Escalates disputes to staff'], outcomes: ['Better on-time payments', 'Compliant scripts', 'Clear audit trail'], sampleScript: [{ who: 'agent', text: 'Hello Mr. Verma, a reminder that your EMI of ₹12,400 is due on the 5th.' }, { who: 'caller', text: 'I will pay on the 4th.' }, { who: 'agent', text: 'Thank you, I have noted that and sent the payment link by SMS.' }] },
  { slug: 'automotive', name: 'Automotive', tagline: 'Test drives and service bookings on autopilot.', useCase: 'Follow up on test-drive enquiries and remind owners about service due dates.', workflow: ['Enquiry or service due', 'Agent calls owner', 'Offers available slots', 'Books test drive / service', 'Notifies showroom'], outcomes: ['More test drives', 'Higher service retention', 'Less manual dialling'], sampleScript: [{ who: 'agent', text: 'Hi Karan, your car is due for its 10,000 km service.' }, { who: 'caller', text: 'Can I bring it Sunday?' }, { who: 'agent', text: 'Sunday 10am is open. I have booked it for you.' }] },
  { slug: 'recruitment', name: 'Recruitment', tagline: 'Screen hundreds of applicants in an afternoon.', useCase: 'Call applicants, ask screening questions, check notice period and schedule interviews.', workflow: ['Application received', 'Agent calls candidate', 'Asks screening questions', 'Scores fit', 'Schedules interview'], outcomes: ['Faster time-to-screen', 'Consistent evaluation', 'Recruiters talk to shortlists only'], sampleScript: [{ who: 'agent', text: 'Hi Divya, thanks for applying for the sales executive role. What is your notice period?' }, { who: 'caller', text: 'Thirty days.' }, { who: 'agent', text: 'Great. Can you interview on Tuesday at 3pm?' }] },
  { slug: 'hospitality', name: 'Hospitality', tagline: 'Reservations answered on the first ring.', useCase: 'Take table and room reservations, answer amenity questions and confirm bookings.', workflow: ['Guest calls', 'Agent checks availability', 'Takes reservation details', 'Confirms by SMS', 'Updates booking system'], outcomes: ['No lost bookings', 'Staff focus on guests', 'Upsell add-ons'], sampleScript: [{ who: 'caller', text: 'Do you have a table for four tonight?' }, { who: 'agent', text: 'We have 8:15 by the window. Shall I reserve it?' }, { who: 'caller', text: 'Perfect.' }] },
]

export const INTEGRATIONS = [
  { name: 'Google Calendar', kind: 'Scheduling', desc: 'Check availability and book slots during the call.' },
  { name: 'Google Sheets', kind: 'Data', desc: 'Pull contacts from a sheet and write outcomes back.' },
  { name: 'WhatsApp', kind: 'Messaging', desc: 'Send brochures, confirmations and reminders after calls.' },
  { name: 'HubSpot', kind: 'CRM', desc: 'Create contacts, log calls and move deal stages.' },
  { name: 'Salesforce', kind: 'CRM', desc: 'Sync leads, activities and call outcomes.' },
  { name: 'Zoho CRM', kind: 'CRM', desc: 'Two-way sync of leads and call notes.' },
  { name: 'Webhooks', kind: 'Developer', desc: 'Receive a signed event for every call and outcome.' },
  { name: 'REST API', kind: 'Developer', desc: 'Create agents, start calls and fetch transcripts.' },
]
