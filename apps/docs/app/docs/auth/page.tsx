import React from 'react';
import Link from 'next/link';
import { MockupCard } from '@/components/docs/MockupCard';
import { DocsPagination } from '@/components/docs/DocsPagination';

export const metadata = {
  title: 'Authentication, API Keys & Workspace Access | NotifyIQ Documentation',
  description:
    'Understand NotifyIQ multi-tenant authentication: Workspace JWT login, Scoped Developer API Keys (x-api-key and Bearer nq_live_...), RBAC, and Admin Support Impersonation.',
};

export default function AuthDocPage() {
  return (
    <article className="space-y-10">
      {/* Header & Breadcrumb */}
      <div className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-6">
        <nav className="flex items-center gap-2 text-xs text-slate-500 font-mono">
          <Link href="/docs" className="hover:text-emerald-600 dark:hover:text-emerald-400">Docs</Link>
          <span>/</span>
          <span className="text-slate-500 dark:text-slate-400">Platform Administration</span>
          <span>/</span>
          <span className="text-emerald-400 font-medium">Authentication &amp; Access</span>
        </nav>
        <h1 className="text-3xl font-extrabold text-slate-950 dark:text-white tracking-tight">
          Authentication, API Keys &amp; Workspace Access
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          The security perimeter. Learn how NotifyIQ provisions isolated multi-tenant workspaces, authenticates external systems with scoped API Keys (<code className="text-emerald-400 font-mono text-xs">x-api-key</code> and <code className="text-emerald-400 font-mono text-xs">Authorization: Bearer nq_live_...</code>), enforces RBAC, and provides audited Admin Support Impersonation.
        </p>
      </div>

      {/* 1. Purpose */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          1. Purpose of the Page
        </h2>
        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          NotifyIQ is an enterprise multi-tenant software platform. Every customer operates inside an isolated workspace bounded by their unique <code className="text-emerald-400 font-mono text-xs">workspaceId</code>. Dashboard users authenticate with JWT sessions, while external backends, ERPs, and e-commerce stores authenticate programmatically using workspace-scoped API keys (<code className="text-emerald-400 font-mono text-xs">nq_live_...</code>) guarded by <code className="text-slate-300 font-mono text-xs">AuthGuard</code>, <code className="text-slate-300 font-mono text-xs">ApiKeyGuard</code>, <code className="text-slate-300 font-mono text-xs">WorkspaceGuard</code>, and plan-level <code className="text-slate-300 font-mono text-xs">SubscriptionLockService</code> checks.
        </p>
      </section>

      {/* 2. Who Uses It */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          2. Who Uses It (Target Roles)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1.5">
            <span className="font-bold text-slate-900 dark:text-slate-100">Backend &amp; Integration Engineers</span>
            <p className="text-slate-600 dark:text-slate-400">Authenticates external order systems, CRMs, and checkout pipelines using scoped API Keys to trigger Flows and Campaigns.</p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1.5">
            <span className="font-bold text-slate-900 dark:text-slate-100">Workspace Owners &amp; Operators</span>
            <p className="text-slate-600 dark:text-slate-400">Provisions tenant workspaces, manages staff RBAC roles, and rotates or revokes API keys per environment.</p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1.5">
            <span className="font-bold text-slate-900 dark:text-slate-100">Super-Admin Support Staff</span>
            <p className="text-slate-600 dark:text-slate-400">Uses signed one-time impersonation links from the central admin console to assist clients in real time.</p>
          </div>
        </div>
      </section>

      {/* Interactive Visual Preview */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          Interactive Visual Preview
        </h2>
        <MockupCard title="RegisterPage.tsx & SettingsPage.tsx • API Keys & Tenant Isolation" badge="JWT + Scoped API Keys" subtitle="AuthGuard & WorkspaceGuard">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            {/* Left: Tenant Sign In / Registration Mockup */}
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                <span className="font-bold text-slate-900 dark:text-white text-xs">Workspace Onboarding Portal</span>
                <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                  POST /api/auth/register
                </span>
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1">Company / Workspace Name</label>
                <input
                  type="text"
                  disabled
                  value="Apex Retailers India"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-2 text-slate-700 dark:text-slate-200 text-xs"
                />
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1">Workspace Admin Email</label>
                <input
                  type="email"
                  disabled
                  value="admin@apexretail.in"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-2 text-slate-700 dark:text-slate-200 text-xs"
                />
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1">Referral Attribution</label>
                <input
                  type="text"
                  disabled
                  value="ref=partner_bizeazer_gujarat"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-2 text-slate-500 dark:text-slate-400 font-mono text-[11px]"
                />
              </div>

              <div className="pt-2">
                <span className="w-full block text-center py-2 rounded-lg bg-emerald-500 text-slate-950 font-bold text-xs">
                  Create Tenant Workspace
                </span>
              </div>
            </div>

            {/* Right: Developer API Key + Admin Support Impersonation */}
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-blue-500/30 space-y-2.5 text-xs">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                  <span className="font-bold text-slate-900 dark:text-white">External API Key Credentials</span>
                  <span className="text-[10px] font-mono text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20">
                    POST /api/api-keys
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] space-y-1">
                  <div className="text-slate-500">Prefix: <span className="text-slate-200">nq_live_7b31c90a</span></div>
                  <div className="text-emerald-400 truncate">x-api-key: nq_live_7b31c90a48d2f...</div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {['send', 'read', 'webhook', 'flows'].map((scope) => (
                    <span
                      key={scope}
                      className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-300 border border-blue-500/20 text-[10px] font-mono"
                    >
                      {scope}
                    </span>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-amber-500/30 space-y-2.5 text-xs">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                  <span className="font-bold text-slate-900 dark:text-white text-xs flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
                    Super-Admin Support Impersonation
                  </span>
                  <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                    Audit Logged
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1 font-mono text-[10px]">
                  <div className="text-slate-500">Target Workspace: <span className="text-slate-200 font-bold">ws_66f1082a912e</span></div>
                  <div className="text-amber-400 truncate">imp_eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...</div>
                </div>
              </div>
            </div>
          </div>
        </MockupCard>
      </section>

      {/* 3. External Authentication with NotifyIQ API Keys */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          3. External Authentication with NotifyIQ API Keys
        </h2>
        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          External applications (e-commerce backends, CRMs, ERP pipelines) can authenticate to NotifyIQ endpoints without a user login session using a workspace API key generated via <code className="text-emerald-400 font-mono text-xs">POST /api/api-keys</code> or in <strong className="text-slate-900 dark:text-white">Settings → API Keys</strong>. Keys use the format <code className="text-emerald-400 font-mono text-xs">nq_live_&lt;48_hex_chars&gt;</code>, are indexed by their 16-character prefix (<code className="text-slate-300 font-mono text-xs">nq_live_&lt;8_hex&gt;</code>), and are stored exclusively as bcrypt hashes.
        </p>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-4 text-xs">
          <div className="font-semibold text-slate-900 dark:text-white">Supported API Key Header Formats</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-[11px]">
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
              <div className="text-slate-400 font-sans text-[11px] font-semibold">Option A: Dedicated Header (Recommended)</div>
              <div className="text-emerald-300">x-api-key: nq_live_7b31c90a48d2f...</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
              <div className="text-slate-400 font-sans text-[11px] font-semibold">Option B: Authorization Bearer / ApiKey</div>
              <div className="text-emerald-300">Authorization: Bearer nq_live_7b31c90a48d2f...</div>
              <div className="text-cyan-300">Authorization: ApiKey nq_live_7b31c90a48d2f...</div>
            </div>
          </div>

          <div className="font-semibold text-slate-900 dark:text-white pt-1">API Key Example Requests (Visual Flows &amp; WhatsApp Flow Forms)</div>
          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-emerald-300 overflow-x-auto leading-normal">
{`# 1. Trigger a Visual Flow
curl -X POST "https://api.notifyiq.app/api/flows/675a9f21c8e1d20012345678/trigger" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer nq_live_7b31c90a48d2f0e91a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d" \\
  -d '{
    "recipientPhone": "+919876543210",
    "orderId": "ORD-88412",
    "variables": { "customerTier": "vip" }
  }'

# 2. Dispatch a WhatsApp Flow Form (requires 'flows' or 'send' scope)
curl -X POST "https://api.notifyiq.app/api/whatsapp-flows/675b2c10a8e1d20012345679/send" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: nq_live_7b31c90a48d2f0e91a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d" \\
  -d '{
    "to": "+919876543210",
    "dispatchType": "interactive",
    "ctaText": "Track Order",
    "initialData": { "order_id": "ORD-88412" },
    "externalContext": { "source": "erp_checkout" }
  }'`}
          </pre>
        </div>
      </section>

      {/* 4. Scopes & Endpoint Access Matrix */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          4. API Key Scopes &amp; Token Headers Reference
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse border border-slate-200 dark:border-slate-800 rounded-xl">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-800">
                <th className="p-3">Scope</th>
                <th className="p-3">Allowed Endpoints</th>
                <th className="p-3">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-slate-600 dark:text-slate-400">
              <tr>
                <td className="p-3 font-semibold text-emerald-400 font-mono">send</td>
                <td className="p-3 font-mono">POST /api/messages/send*, POST /api/messages/campaigns/launch (/campaign, /campaigns), POST /api/flows/:flowId/trigger, POST /api/whatsapp-flows/:id/send (/send-batch, /trigger), POST /api/whatsapp-flows/test-operation</td>
                <td className="p-3">Dispatches WhatsApp messages and interactive Flow Forms, launches broadcast/flow campaigns, tests external Flow operations, and triggers Visual Flows externally.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-cyan-400 font-mono">read</td>
                <td className="p-3 font-mono">GET /api/messages/campaigns*, GET /api/flows*, GET /api/whatsapp-flows* (/submissions/all, /dispatches, /:id/submissions, /:id/dispatches, /encryption/status), GET /api/webhooks*</td>
                <td className="p-3">Reads campaigns, Visual Flows, WhatsApp Flow Forms, form submissions &amp; dispatch logs, execution logs, session transcripts, and registered webhooks.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-purple-400 font-mono">flows</td>
                <td className="p-3 font-mono">GET/POST/PUT/PATCH/DELETE /api/flows*, GET/POST/PUT/DELETE /api/whatsapp-flows* (/:id/config, /:id/assets, /:id/publish, /:id/clone, /:id/send, /:id/send-batch, /:id/trigger, /test-operation, /sync, /encryption/setup)</td>
                <td className="p-3">Full read, create, config, asset upload, publish, clone, simulation/operation testing, and dispatch permissions for both Visual Flows and WhatsApp Flow Forms.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-amber-400 font-mono">webhook</td>
                <td className="p-3 font-mono">GET/POST/PATCH/DELETE /api/webhooks*, POST /api/webhooks/:id/test</td>
                <td className="p-3">Manages outbound webhook subscriptions, test pings, and event filters.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-rose-400 font-mono">all</td>
                <td className="p-3 font-mono">All workspace-scoped API routes</td>
                <td className="p-3">Wildcard administrative API scope bypassing individual route scope restrictions.</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse border border-slate-200 dark:border-slate-800 rounded-xl">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-800">
                <th className="p-3">Header / Property</th>
                <th className="p-3">Storage / Source</th>
                <th className="p-3">Payload Format</th>
                <th className="p-3">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-slate-600 dark:text-slate-400">
              <tr>
                <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 font-mono">x-api-key</td>
                <td className="p-3 font-mono">Server env secret</td>
                <td className="p-3 font-mono text-emerald-400">nq_live_&lt;48_hex&gt;</td>
                <td className="p-3">Authenticates external server-to-server API requests and resolves bound <code className="font-mono">workspaceId</code>.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 font-mono">Authorization</td>
                <td className="p-3 font-mono">notifyiq_token / API key</td>
                <td className="p-3 font-mono text-emerald-400">Bearer &lt;JWT | nq_live_...&gt;</td>
                <td className="p-3">Supports dashboard JWT sessions as well as <code className="font-mono">Bearer nq_...</code> or <code className="font-mono">ApiKey nq_...</code> tokens.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 font-mono">x-workspace-id</td>
                <td className="p-3 font-mono">notifyiq_workspace</td>
                <td className="p-3 font-mono">MongoDB ObjectId string</td>
                <td className="p-3">Enforces strict database tenancy; <code className="font-mono">WorkspaceGuard</code> rejects requests if header mismatches token workspace.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 font-mono">Impersonation Token</td>
                <td className="p-3 font-mono">URL param &apos;token&apos;</td>
                <td className="p-3 font-mono text-amber-400">Signed 15-min JWT</td>
                <td className="p-3">Single-use token issued exclusively to super-admins with audit logging.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. Step-by-Step Guide */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          5. Step-by-Step: Onboarding, API Keys &amp; Role Management
        </h2>
        <ol className="space-y-3 list-decimal list-inside text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          <li className="pl-2">
            <strong className="text-slate-900 dark:text-white">Workspace Registration:</strong> Navigate to <code className="text-slate-300 font-mono text-xs">/register</code>. Enter your company name, admin email, and secure password (minimum 6 characters). If arriving through an affiliate partner link (<code className="text-slate-300 font-mono text-xs">?ref=...</code>), partner attribution is automatically preserved.
          </li>
          <li className="pl-2">
            <strong className="text-slate-900 dark:text-white">Provision Scoped API Keys:</strong> Call <code className="text-emerald-400 font-mono text-xs">POST /api/api-keys</code> (default scopes: <code className="text-slate-300 font-mono text-xs">[&apos;send&apos;, &apos;read&apos;, &apos;webhook&apos;, &apos;flows&apos;]</code>) and store the returned <code className="text-emerald-400 font-mono text-xs">nq_live_...</code> key in your backend secrets manager. Rotate compromised keys via <code className="text-slate-300 font-mono text-xs">POST /api/api-keys/:id/rotate</code>.
          </li>
          <li className="pl-2">
            <strong className="text-slate-900 dark:text-white">Role-Based Access Enforcement:</strong> Dashboard users operate under <strong className="text-slate-900 dark:text-slate-200">OWNER / ADMIN</strong> (Billing, API Keys, WABA Credentials, Webhooks) or <strong className="text-slate-900 dark:text-slate-200">AGENT / VIEWER</strong> roles.
          </li>
          <li className="pl-2">
            <strong className="text-slate-900 dark:text-white">Admin Support Impersonation:</strong> Certified super-admins open <code className="text-slate-300 font-mono text-xs">/auth/admin-impersonation?token=...&amp;workspace=...</code> to debug tenant configurations with full audit logging.
          </li>
        </ol>
      </section>

      {/* 6. Behind the Scenes */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          6. Behind the Scenes: Multi-Tenant Guard Pipeline
        </h2>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-4 text-xs text-slate-300 leading-relaxed">
          <p className="text-slate-700 dark:text-slate-300">
            Every protected API call passes through three layers before reaching business logic:
          </p>
          <ul className="space-y-2 list-disc list-inside text-slate-600 dark:text-slate-400">
            <li>
              <strong className="text-slate-900 dark:text-slate-200">Credential &amp; Feature Validation (AuthGuard):</strong> Extracts <code className="text-emerald-400 font-mono">x-api-key</code> or <code className="text-emerald-400 font-mono">Bearer nq_...</code>, matches the indexed prefix, verifies the bcrypt hash and expiration, asserts <code className="font-mono">PlatformFeature.API_KEYS</code> access via <code className="font-mono">SubscriptionLockService</code>, and enforces route <code className="text-emerald-400 font-mono">@RequireScopes(...)</code>.
            </li>
            <li>
              <strong className="text-slate-900 dark:text-slate-200">Tenant Isolation (WorkspaceGuard):</strong> Binds <code className="text-emerald-400 font-mono">req.workspaceId</code> from the verified JWT or API key record and throws HTTP <code className="font-mono">403 Forbidden</code> if an incoming <code className="font-mono">x-workspace-id</code> header attempts cross-tenant spoofing.
            </li>
            <li>
              <strong className="text-slate-900 dark:text-slate-200">Automatic Query Scoping:</strong> Every MongoDB query for contacts, messages, flows, campaigns, and webhooks filters strictly by <code className="text-emerald-400 font-mono">{'{ workspaceId: req.workspaceId }'}</code>.
            </li>
          </ul>
        </div>
      </section>

      {/* 7. Common Errors & FAQs */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          7. Common Errors &amp; FAQs
        </h2>
        <div className="space-y-3 text-xs">
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/40 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-200">Why am I getting HTTP 403 &ldquo;API Key lacks required scope&rdquo;?</div>
            <p className="text-slate-600 dark:text-slate-400">
              Your key was created with restricted scopes (e.g., <code className="font-mono">read</code> only). Triggering a flow requires <code className="font-mono">flows</code> or <code className="font-mono">send</code>, launching a campaign requires <code className="font-mono">send</code>, and registering webhooks requires <code className="font-mono">webhook</code> (or <code className="font-mono">all</code>).
            </p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/40 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-200">Do I need to pass x-workspace-id when authenticating with an API key?</div>
            <p className="text-slate-600 dark:text-slate-400">
              No. Each API key is permanently bound to its workspace. If you optionally include <code className="font-mono">x-workspace-id</code>, it must match the key&apos;s workspace or <code className="font-mono">WorkspaceGuard</code> will reject the request.
            </p>
          </div>
        </div>
      </section>

      {/* Pagination Footer */}
      <DocsPagination currentHref="/docs/auth" />
    </article>
  );
}
