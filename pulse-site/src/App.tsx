import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { BareLayout, Layout } from './components/layout/Layout'
import Home from './pages/Home'
import { AppLayout } from './components/app/AppLayout'

const Product = lazy(() => import('./pages/Product'))
const VoiceAgents = lazy(() => import('./pages/VoiceAgents'))
const Campaigns = lazy(() => import('./pages/Campaigns'))
const Integrations = lazy(() => import('./pages/Integrations'))
const Industries = lazy(() => import('./pages/Industries'))
const IndustryDetail = lazy(() => import('./pages/IndustryDetail'))
const Pricing = lazy(() => import('./pages/Pricing'))
const Docs = lazy(() => import('./pages/Docs'))
const Contact = lazy(() => import('./pages/Contact'))
const Legal = lazy(() => import('./pages/Legal'))
const Login = lazy(() => import('./pages/Login'))
const Signup = lazy(() => import('./pages/Signup'))
const NotFound = lazy(() => import('./pages/NotFound'))
const Overview = lazy(() => import('./pages/app/Overview'))
const Leads = lazy(() => import('./pages/app/Leads'))
const CallsList = lazy(() => import('./pages/app/Calls').then((m) => ({ default: m.CallsList })))
const CallDetailPage = lazy(() => import('./pages/app/Calls').then((m) => ({ default: m.CallDetailPage })))
const AgentsList = lazy(() => import('./pages/app/Agents').then((m) => ({ default: m.AgentsList })))
const AgentEditor = lazy(() => import('./pages/app/Agents').then((m) => ({ default: m.AgentEditor })))
const Campaigns2 = lazy(() => import('./pages/app/Workspace').then((m) => ({ default: m.Campaigns })))
const Billing = lazy(() => import('./pages/app/Billing'))
const AdminOverviewPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminOverviewPage })))
const AdminUsersPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminUsersPage })))
const AdminCallsPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminCallsPage })))
const AdminCallPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminCallPage })))
const AdminAgentsPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminAgentsPage })))
const AdminCostsPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminCostsPage })))
const RequireAdmin = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.RequireAdmin })))
const Settings = lazy(() => import('./pages/app/Workspace').then((m) => ({ default: m.Settings })))

export default function App() {
  return (
    <Suspense fallback={<div className="min-h-[60vh]" />}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="product" element={<Product />} />
          <Route path="voice-agents" element={<VoiceAgents />} />
          <Route path="campaigns" element={<Campaigns />} />
          <Route path="integrations" element={<Integrations />} />
          <Route path="industries" element={<Industries />} />
          <Route path="industries/:slug" element={<IndustryDetail />} />
          <Route path="pricing" element={<Pricing />} />
          <Route path="docs" element={<Docs />} />
          <Route path="contact" element={<Contact />} />
          <Route path="privacy" element={<Legal kind="privacy" />} />
          <Route path="terms" element={<Legal kind="terms" />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="app" element={<AppLayout />}>
          <Route index element={<Overview />} />
          <Route path="agents" element={<AgentsList />} />
          <Route path="agents/:id" element={<AgentEditor />} />
          <Route path="calls" element={<CallsList />} />
          <Route path="calls/:id" element={<CallDetailPage />} />
          <Route path="leads" element={<Leads />} />
          <Route path="campaigns" element={<Campaigns2 />} />
          <Route path="settings" element={<Settings />} />
          <Route path="billing" element={<Billing />} />
        </Route>
        <Route path="admin" element={<AppLayout />}>
          <Route element={<RequireAdmin />}>
            <Route index element={<AdminOverviewPage />} />
            <Route path="users" element={<AdminUsersPage />} />
            <Route path="calls" element={<AdminCallsPage />} />
            <Route path="calls/:id" element={<AdminCallPage />} />
            <Route path="agents" element={<AdminAgentsPage />} />
            <Route path="costs" element={<AdminCostsPage />} />
          </Route>
        </Route>
        <Route element={<BareLayout />}>
          <Route path="login" element={<Login />} />
          <Route path="admin/login" element={<Login admin />} />
          <Route path="signup" element={<Signup />} />
        </Route>
      </Routes>
    </Suspense>
  )
}
