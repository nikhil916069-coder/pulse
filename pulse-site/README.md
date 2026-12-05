# GetPros Pulse — marketing site

React + TypeScript + Vite + Tailwind CSS v4, with lucide-react icons and framer-motion.

```
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production build into dist/
```

## Folder map

```
src/
  config/site.ts        All editable content: nav, voices, languages, pricing (placeholder), comparison, FAQ, industries, integrations
  types/                Domain types shared by UI and API layer
  services/api.ts       API service layer — the only place that talks to a backend
  services/mock.ts      Mock data used while no backend is connected
  hooks/useSeo.ts       Per-page title + meta description
  components/ui/        Logo, Button, SectionHead, Pill, Waveform, Accordion, CodeBlock, SimBadge, PageHero
  components/layout/    Navbar (dropdowns + mobile menu), Footer, Layout / BareLayout
  components/sections/  Home sections (Hero + agent builder, CallSimulator, HowItWorks, VoiceLibrary,
                        DashboardPreview, Automations, IntegrationsMap, IndustriesGrid, DeveloperApi,
                        PricingTable, Proof, FaqSection)
  pages/                Route pages (Home, Product, VoiceAgents, Campaigns, Integrations, Industries,
                        IndustryDetail, Pricing, Docs, Contact, Login, Signup, Legal, NotFound)
```

## What is real and what is not

- Everything runs in the browser. The agent builder, call simulator and dashboard use scripted/mock data and are labelled "Simulated preview".
- Login/signup store a session in `sessionStorage` only. Contact forms validate but are not sent anywhere.
- Voice "previews" use the browser's built-in text-to-speech until real recordings are added (`sampleUrl` in `config/site.ts`).
- Prices in `config/site.ts` are placeholders. Legal pages are templates — have them reviewed.
- `Proof.tsx` exports an empty `TESTIMONIALS` array; add only verified customer quotes.

## Connecting a backend

Set `VITE_API_URL` in `.env`. Then replace the mock branch in each function of `src/services/api.ts`
(auth, dashboard, leads) with a call through `http()`. UI components never call `fetch` directly.
