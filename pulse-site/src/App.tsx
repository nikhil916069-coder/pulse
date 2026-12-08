import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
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
const Inbound = lazy(() => import('./pages/app/Inbound'))
const Setup = lazy(() => import('./pages/app/Setup'))
const Outbound = lazy(() => import('./pages/app/Outbound'))
const Appointments = lazy(() => import('./pages/app/InboundLists').then((m) => ({ default: m.Appointments })))
const FollowUps = lazy(() => import('./pages/app/InboundLists').then((m) => ({ default: m.FollowUps })))
const AdminNumbersPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminNumbersPage })))
const AdminDialPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminDialPage })))
const AdminBulkPage = lazy(() => import('./pages/admin/AdminWork').then((m) => ({ default: m.AdminBulkPage })))
const AdminLeadsPage = lazy(() => import('./pages/admin/AdminWork').then((m) => ({ default: m.AdminLeadsPage })))
const AdminIncomingPage = lazy(() => import('./pages/admin/AdminWork').then((m) => ({ default: m.AdminIncomingPage })))
const AdminOverviewPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminOverviewPage })))
const AdminUsersPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminUsersPage })))
const AdminCallsPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminCallsPage })))
const AdminCallPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminCallPage })))
const AdminAgentsPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminAgentsPage })))
const AdminCostsPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminCostsPage })))
const RequireAdmin = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.RequireAdmin })))
const IntegrationsHub = lazy(() => import('./pages/app/integrations/Hub'))
const IntegrationDetail = lazy(() => import('./pages/app/integrations/Hub').then((m) => ({ default: m.IntegrationDetail })))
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
          <Route path="inbound/calls" element={<CallsList key="in" service="inbound" />} />
          <Route path="outbound/calls" element={<CallsList key="out" service="outbound" />} />
          <Route path="outbound" element={<Outbound />} />
          <Route path="inbound/setup" element={<Setup />} />
          <Route path="inbound/appointments" element={<Appointments />} />
          <Route path="inbound/requests" element={<FollowUps />} />
          <Route path="calls/:id" element={<CallDetailPage />} />
          <Route path="leads" element={<Leads />} />
          <Route path="inbound" element={<Inbound />} />
          <Route path="business" element={<Navigate to="/app/inbound/setup" replace />} />
          <Route path="campaigns" element={<Campaigns2 />} />
          <Route path="integrations" element={<IntegrationsHub />} />
          <Route path="integrations/:key" element={<IntegrationDetail />} />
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
            <Route path="numbers" element={<AdminNumbersPage />} />
            <Route path="dial" element={<AdminDialPage />} />
            <Route path="bulk" element={<AdminBulkPage />} />
            <Route path="leads" element={<AdminLeadsPage />} />
            <Route path="incoming" element={<AdminIncomingPage />} />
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
