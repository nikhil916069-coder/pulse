import { Link } from 'react-router-dom'
import { useSeo } from '../hooks/useSeo'
import { BRAND } from '../config/site'

type Section = { id: string; title: string; paras: string[] }

const PRIVACY: Section[] = [
  { id: 'scope', title: 'Who this policy covers', paras: [`This policy explains how ${BRAND.name} ("we") handles personal data when you visit our website, use our platform, or when our AI agents place or receive calls on behalf of our customers.`, 'When we process call data for a customer, that customer is the data fiduciary and we act as their processor. Questions about a specific call should first go to the business that called you.'] },
  { id: 'data', title: 'Data we collect', paras: ['Account data such as name, work email, phone number and business name.', 'Call data such as phone numbers, call recordings, transcripts, summaries, outcomes and metadata like duration and time.', 'Usage data such as pages visited, device and browser information, collected through essential cookies and, with consent, analytics cookies.'] },
  { id: 'recording', title: 'Call recording and consent', paras: ['Calls may be recorded and transcribed to deliver the service. Agents are configured to disclose at the start of a call that it is handled by an AI assistant and may be recorded.', 'Customers are responsible for obtaining any consent required by law from the people they call. Callers can ask the agent to stop recording or end the call at any time.'] },
  { id: 'use', title: 'How we use data', paras: ['To operate, secure and improve the platform; to provide support; to bill for usage; and to comply with legal obligations.', 'We do not sell personal data. We do not use customer call content to train models shared with other customers unless the customer opts in.'] },
  { id: 'retention', title: 'Data retention', paras: ['Recordings and transcripts are kept for the period set by the customer, with a default of 90 days, after which they are deleted.', 'Account and billing records are kept for as long as the account is active and afterwards as required by tax and accounting laws.'] },
  { id: 'sharing', title: 'Sharing and sub-processors', paras: ['We share data with infrastructure, telephony, speech and payment providers that help us run the service, under contracts that require them to protect it.', 'A current list of sub-processors is available on request.'] },
  { id: 'security', title: 'Security', paras: ['Data is encrypted in transit and at rest. Access is limited by role and logged. No system is perfectly secure, and we will notify affected customers of a breach as required by law.'] },
  { id: 'rights', title: 'Your rights', paras: ['Depending on applicable law, including the Digital Personal Data Protection Act, 2023, you may request access to, correction of, or deletion of your personal data, and withdraw consent.', `Write to ${BRAND.email} and we will respond within the period the law requires.`] },
  { id: 'changes', title: 'Changes to this policy', paras: ['We will post updates here and, for material changes, notify account holders by email before they take effect.'] },
]

const TERMS: Section[] = [
  { id: 'agreement', title: 'Agreement', paras: [`These terms govern your use of ${BRAND.name}. By creating an account you agree to them on behalf of yourself and the business you represent.`] },
  { id: 'service', title: 'The service', paras: ['The platform lets you configure AI voice agents that place and receive phone calls, run campaigns and connect to other tools. Features vary by plan.', 'AI agents can make mistakes. You are responsible for reviewing agent instructions and outcomes before relying on them for important decisions.'] },
  { id: 'acceptable-use', title: 'Acceptable use', paras: ['You must not use the service for unlawful, deceptive, harassing or abusive calls, to impersonate a real person without permission, or to collect sensitive data without a lawful basis.', 'You must not attempt to disrupt, reverse engineer or overload the service.'] },
  { id: 'compliance', title: 'Telemarketing and DND compliance', paras: ['You are responsible for complying with telecom and consumer protection rules that apply to your calls, including TRAI regulations on unsolicited commercial communication and the National Customer Preference Register (DND).', 'You must call only contacts you have a lawful basis to contact, honour opt-out requests promptly and respect permitted calling hours.'] },
  { id: 'recording', title: 'Call recording', paras: ['You are responsible for providing any notice and obtaining any consent required for recording calls in the places you call.'] },
  { id: 'billing', title: 'Fees and billing', paras: ['Subscription fees are billed in advance; usage above included minutes is billed in arrears. Fees exclude taxes such as GST.', 'Unpaid invoices may lead to suspension after notice.'] },
  { id: 'data', title: 'Your data', paras: ['You own the data you upload and the call content generated for you. You grant us a licence to process it only to provide and improve the service as described in our privacy policy.'] },
  { id: 'liability', title: 'Warranties and liability', paras: ['The service is provided as is, to the extent permitted by law. Our total liability is limited to the fees you paid in the twelve months before the claim.'] },
  { id: 'termination', title: 'Termination', paras: ['You may cancel at any time from settings. We may suspend or end accounts that breach these terms. On termination you can export your data for 30 days.'] },
  { id: 'law', title: 'Governing law', paras: ['These terms are governed by the laws of India, and courts at [city] have exclusive jurisdiction.'] },
]

export default function Legal({ kind }: { kind: 'privacy' | 'terms' }) {
  const isPrivacy = kind === 'privacy'
  const title = isPrivacy ? 'Privacy policy' : 'Terms of service'
  const sections = isPrivacy ? PRIVACY : TERMS
  useSeo(title, `${title} for ${BRAND.name}.`)
  return (
    <div className="container-x py-14 lg:py-20">
      <div className="max-w-3xl">
        <h1 className="text-[clamp(34px,4.6vw,52px)] font-extrabold">{title}</h1>
        <p className="mt-3 text-mut">Last updated: [date]</p>
        <p className="mt-6 rounded-xl bg-gold-soft px-5 py-4 text-[15px] text-[#5C4100]"><strong>Template — review with your legal counsel before publishing.</strong> This text is a generic starting point and is not legal advice.</p>
      </div>
      <div className="mt-12 grid gap-10 lg:grid-cols-[220px_1fr] lg:gap-16">
        <nav aria-label="Contents" className="lg:sticky lg:top-24 lg:self-start">
          <p className="mb-3 text-[13px] font-semibold text-mut">Contents</p>
          <ol className="space-y-1.5 text-[14.5px]">
            {sections.map((s, i) => <li key={s.id}><a href={`#${s.id}`} className="text-ink-2 hover:underline">{i + 1}. {s.title}</a></li>)}
          </ol>
        </nav>
        <article className="max-w-[68ch]">
          {sections.map((s, i) => (
            <section key={s.id} id={s.id} className="scroll-mt-28 pb-10">
              <h2 className="text-[22px] font-bold">{i + 1}. {s.title}</h2>
              {s.paras.map((p) => <p key={p} className="mt-3 text-[16px] leading-[1.75] text-ink-2">{p}</p>)}
            </section>
          ))}
          <p className="border-t border-line pt-6 text-[15px] text-mut">Questions? <Link to="/contact" className="underline">Contact us</Link> or email {BRAND.email}. See also our <Link to={isPrivacy ? '/terms' : '/privacy'} className="underline">{isPrivacy ? 'terms of service' : 'privacy policy'}</Link>.</p>
        </article>
      </div>
    </div>
  )
}
