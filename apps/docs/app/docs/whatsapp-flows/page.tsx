import React from 'react';
import Link from 'next/link';
import { MockupCard } from '@/components/docs/MockupCard';
import { DocsPagination } from '@/components/docs/DocsPagination';

export const metadata = {
  title: 'WhatsApp Flow Forms, Dynamic Auth & Webhook Fan-Out | NotifyIQ Documentation',
  description:
    'Build interactive Meta WhatsApp Flow Forms with API Key auth, 2-step external system authentication for live order/product lookups during data_exchange, campaign dispatch, and multi-app HMAC-SHA256 webhooks.',
};

export default function WhatsappFlowsDocPage() {
  return (
    <article className="space-y-10">
      {/* Header & Breadcrumb */}
      <div className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-6">
        <nav className="flex items-center gap-2 text-xs text-slate-500 font-mono">
          <Link href="/docs" className="hover:text-emerald-600 dark:hover:text-emerald-400">Docs</Link>
          <span>/</span>
          <span className="text-slate-500 dark:text-slate-400">Automation &amp; Intelligence</span>
          <span>/</span>
          <span className="text-emerald-400 font-medium">WhatsApp Flow Forms</span>
        </nav>
        <h1 className="text-3xl font-extrabold text-slate-950 dark:text-white tracking-tight">
          WhatsApp Flow Forms, Dynamic Data Exchange &amp; Multi-App Webhooks
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          Native in-chat forms powered by Meta WhatsApp Flows. Authenticate external backends with Bearer, API Key, Basic, or 2-step Login Token Auth to populate live order details, product catalogs, and inventory inside <code className="text-emerald-400 font-mono text-xs">data_exchange</code> screens, dispatch single or batch forms via scoped API Keys or Campaigns, and fan out <code className="text-emerald-400 font-mono text-xs">whatsapp_flow.dispatched</code> &amp; <code className="text-emerald-400 font-mono text-xs">whatsapp_flow.submitted</code> events to multiple applications.
        </p>
      </div>

      {/* 1. Purpose */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          1. Purpose of the Page
        </h2>
        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          WhatsApp Flow Forms replace multi-turn text back-and-forth with native multi-screen forms (dropdowns, radio groups, date pickers, and text inputs) rendered directly inside WhatsApp. With NotifyIQ, Dynamic Flows encrypt and decrypt Meta <code className="text-emerald-400 font-mono text-xs">data_exchange</code> payloads via workspace RSA-2048 keys, execute SSRF-protected external API operations to fetch order details or product listings in real time, and route completed <code className="text-emerald-400 font-mono text-xs">nfm_reply</code> submissions to your CRM, ERP, and external webhook apps.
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
            <span className="font-bold text-slate-900 dark:text-slate-100">Backend &amp; API Engineers</span>
            <p className="text-slate-600 dark:text-slate-400">Configures 2-step external API authentication, tests <code className="font-mono">data_exchange</code> mappings, and dispatches forms via <code className="font-mono">nq_live_...</code> API Keys.</p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1.5">
            <span className="font-bold text-slate-900 dark:text-slate-100">E-Commerce &amp; Product Teams</span>
            <p className="text-slate-600 dark:text-slate-400">Publishes live Order Tracking and Product Catalog forms backed by real-time inventory and SKU data sources.</p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1.5">
            <span className="font-bold text-slate-900 dark:text-slate-100">CRM &amp; Growth Operators</span>
            <p className="text-slate-600 dark:text-slate-400">Launches <code className="font-mono">whatsapp_flow</code> campaigns to thousands of recipients and streams submissions to multiple webhook apps.</p>
          </div>
        </div>
      </section>

      {/* Interactive Visual Preview */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          Interactive Visual Preview
        </h2>
        <MockupCard title="WhatsappFlowsPage.tsx • /flows/whatsapp" badge="Dynamic Data Exchange + RSA-2048" subtitle="2-Step External Auth, Live Test & Multi-App Webhooks">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Dynamic Operation & Multi-App Routing Config (7 cols) */}
            <div className="lg:col-span-7 space-y-4 text-xs">
              <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white text-sm">Dynamic Operation: ORDER_LOOKUP</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">PUT /api/whatsapp-flows/:id/config (Editable even when PUBLISHED)</div>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-semibold text-[10px]">
                    ▶ Test Auth &amp; Operation Live
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-slate-500 dark:text-slate-400 block mb-1">Authentication Mode</label>
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-amber-400">
                      login_token (2-Step Auth)
                    </div>
                  </div>
                  <div>
                    <label className="text-slate-500 dark:text-slate-400 block mb-1">External Endpoint URL</label>
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-sky-400 truncate">
                      https://api.store.com/orders/{'{{data.order_id}}'}
                    </div>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] space-y-1">
                  <div className="text-slate-400">Response Mapping → Screen Data &amp; Dropdown Data-Source:</div>
                  <div className="text-emerald-400">order_status: &quot;order.fulfillment.status&quot;</div>
                  <div className="text-cyan-400">product_options: &quot;order.items[].&#123;id:sku,title:name,description:price_label&#125;&quot;</div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">Multi-App Post-Submission Webhook Fan-Out</div>
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] space-y-1">
                  <div className="flex justify-between text-emerald-400">
                    <span>✓ Order ERP (wh_675a10...01)</span>
                    <span className="text-[10px] text-slate-400">200 OK • 92ms</span>
                  </div>
                  <div className="flex justify-between text-cyan-400">
                    <span>✓ CRM &amp; BI Pipeline (https://crm.store.com/hooks)</span>
                    <span className="text-[10px] text-slate-400">200 OK • 114ms</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Right: Mobile Flow Screen Preview (5 cols) */}
            <div className="lg:col-span-5 p-4 rounded-xl bg-white dark:bg-slate-900/40 shadow-xs border border-slate-200 dark:border-slate-800 flex flex-col items-center">
              <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider mb-2">WhatsApp Native Form Screen</span>
              <div className="w-full max-w-[270px] rounded-2xl bg-slate-900 border border-slate-700 p-3.5 text-xs space-y-3 shadow-xl text-slate-200">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="font-bold text-white">Order Details &amp; Reorder</span>
                  <span className="text-[10px] font-mono text-emerald-400">ORDER_SUMMARY</span>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1 text-[11px]">
                  <div className="text-slate-400">Order <strong className="text-white">ORD-88412</strong></div>
                  <div className="text-emerald-400 font-semibold">Status: Out for Delivery</div>
                </div>
                <div className="space-y-1.5">
                  <div className="text-[10px] text-slate-400 uppercase font-mono">Select Item to Reorder</div>
                  <div className="p-2 rounded-lg bg-slate-950 border border-emerald-500/40 text-[11px] flex justify-between">
                    <span>Pro Wireless Earbuds</span>
                    <span className="text-emerald-400 font-mono">INR 2,499</span>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-[11px] flex justify-between">
                    <span>USB-C Braided Cable</span>
                    <span className="text-slate-400 font-mono">INR 499</span>
                  </div>
                </div>
                <div className="w-full py-2 rounded-lg bg-emerald-500 text-slate-950 font-bold text-center text-xs">
                  Confirm &amp; Submit Form
                </div>
              </div>
            </div>
          </div>
        </MockupCard>
      </section>

      {/* 3. API Key Authentication, Scopes & Endpoints */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          3. API Key Authentication &amp; <code className="font-mono text-sm text-emerald-400">/api/whatsapp-flows/*</code> Endpoints
        </h2>
        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          All authenticated <code className="text-emerald-400 font-mono text-xs">/api/whatsapp-flows/*</code> endpoints accept dashboard JWTs or scoped workspace API Keys via <code className="text-emerald-400 font-mono text-xs">x-api-key: nq_live_...</code> or <code className="text-emerald-400 font-mono text-xs">Authorization: Bearer nq_live_...</code>. Every route enforces <code className="font-mono text-xs">@RequireScopes(...)</code> alongside <code className="font-mono text-xs">AuthGuard</code> and <code className="font-mono text-xs">WorkspaceGuard</code>.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse border border-slate-200 dark:border-slate-800 rounded-xl">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-800">
                <th className="p-3">Method &amp; Route</th>
                <th className="p-3">Required Scope</th>
                <th className="p-3">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-slate-600 dark:text-slate-400">
              <tr>
                <td className="p-3 font-mono text-emerald-400">GET /api/whatsapp-flows<br />GET /api/whatsapp-flows/:id<br />GET /api/whatsapp-flows/encryption/status</td>
                <td className="p-3 font-mono">flows | read | all</td>
                <td className="p-3">Lists workspace WhatsApp Flow Forms, inspects Flow JSON &amp; <code className="font-mono">dynamicConfig</code>, or checks RSA-2048 key status.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-emerald-400">GET /api/whatsapp-flows/submissions/all<br />GET /api/whatsapp-flows/:id/submissions<br />GET /api/whatsapp-flows/dispatches<br />GET /api/whatsapp-flows/:id/dispatches</td>
                <td className="p-3 font-mono">flows | read | all</td>
                <td className="p-3">Reads <code className="font-mono">nfm_reply</code> form submissions and outbound dispatches (supports <code className="font-mono">?flowId=</code> &amp; <code className="font-mono">?campaignId=</code>), including <code className="font-mono">initialData</code>, <code className="font-mono">externalContext</code>, and <code className="font-mono">webhookDeliveries</code>.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-cyan-400">POST /api/whatsapp-flows/:id/send<br />POST /api/whatsapp-flows/:id/trigger</td>
                <td className="p-3 font-mono">flows | send | all</td>
                <td className="p-3">Dispatches a single interactive (24h) or template (outside 24h) WhatsApp Flow Form with <code className="font-mono">initialData</code>, <code className="font-mono">externalContext</code>, and multi-app webhook targets. Emits <code className="font-mono">whatsapp_flow.dispatched</code>.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-cyan-400">POST /api/whatsapp-flows/:id/send-batch</td>
                <td className="p-3 font-mono">flows | send | all</td>
                <td className="p-3">Dispatches a Flow Form to multiple recipients (<code className="font-mono">{`{ phone, name?, initialData?, externalContext? }[]`}</code>) with per-recipient prefill data and returns <code className="font-mono">batchId</code>, <code className="font-mono">sentCount</code>, <code className="font-mono">failedCount</code>, and <code className="font-mono">results</code>.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-cyan-400">POST /api/whatsapp-flows/test-operation<br />POST /api/whatsapp-flows/:id/test-operation</td>
                <td className="p-3 font-mono">flows | send | all</td>
                <td className="p-3">Live-tests an external operation (including 2-step <code className="font-mono">login_token</code> auth) before publishing. Returns <code className="font-mono">mappedScreenData</code>, <code className="font-mono">extractedPaths</code>, and <code className="font-mono">authStep</code> telemetry without throwing 500 on 4xx/SSRF errors.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-purple-400">POST /api/whatsapp-flows<br />PUT /api/whatsapp-flows/:id/config<br />PUT /api/whatsapp-flows/:id/assets<br />POST /api/whatsapp-flows/:id/publish</td>
                <td className="p-3 font-mono">flows | all</td>
                <td className="p-3">Creates Meta Flows, uploads Flow JSON, publishes/clones/syncs/deletes, and updates <code className="font-mono">dynamicConfig</code> &amp; <code className="font-mono">followUpConfig</code> via <code className="font-mono">/:id/config</code> (editable even after <code className="font-mono">PUBLISHED</code>).</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-amber-400">POST /api/whatsapp-flows/data-exchange/:workspaceId</td>
                <td className="p-3 font-mono">Public Meta Callback</td>
                <td className="p-3">Encrypted Meta endpoint verified via <code className="font-mono">X-Hub-Signature-256</code>. Decrypts AES-GCM payloads with the workspace RSA private key and runs configured screen operations.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. Dynamic Flows: External Auth, Operations & Array Mapping */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          4. Dynamic Flow Authentication, Operations &amp; <code className="font-mono text-sm text-emerald-400">data_exchange</code>
        </h2>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-4 text-xs leading-relaxed">
          <p className="text-slate-700 dark:text-slate-300">
            Configure <code className="text-emerald-400 font-mono">dynamicConfig.authConfig</code> (shared flow-level authentication) and <code className="text-emerald-400 font-mono">dynamicConfig.operations</code> (keyed by <code className="font-mono">&quot;INIT&quot;</code> or any screen ID such as <code className="font-mono">&quot;ORDER_LOOKUP&quot;</code> or <code className="font-mono">&quot;PRODUCT_FILTER&quot;</code>). When Meta sends an encrypted <code className="font-mono">INIT</code> or <code className="font-mono">data_exchange</code> callback, NotifyIQ resolves the matching operation, authenticates, interpolates variables, executes the SSRF-checked request (<code className="font-mono">redirect: &apos;manual&apos;</code>), maps fields into the target screen&apos;s <code className="font-mono">data</code>, and returns the encrypted response.
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse border border-slate-200 dark:border-slate-800 rounded-xl">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-800">
                  <th className="p-3">Auth Type</th>
                  <th className="p-3">Required Fields</th>
                  <th className="p-3">Behavior</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-slate-600 dark:text-slate-400">
                <tr>
                  <td className="p-3 font-mono text-emerald-400">bearer</td>
                  <td className="p-3 font-mono">authToken</td>
                  <td className="p-3">Injects <code className="font-mono">Authorization: Bearer &lt;authToken&gt;</code> header (supports variable interpolation).</td>
                </tr>
                <tr>
                  <td className="p-3 font-mono text-cyan-400">api_key</td>
                  <td className="p-3 font-mono">apiKeyHeader, apiKeyValue</td>
                  <td className="p-3">Injects custom header (default <code className="font-mono">x-api-key</code>) with your service key.</td>
                </tr>
                <tr>
                  <td className="p-3 font-mono text-purple-400">basic</td>
                  <td className="p-3 font-mono">basicUsername, basicPassword</td>
                  <td className="p-3">Encodes <code className="font-mono">Basic base64(username:password)</code> in <code className="font-mono">Authorization</code>.</td>
                </tr>
                <tr>
                  <td className="p-3 font-mono text-amber-400">login_token</td>
                  <td className="p-3 font-mono">loginUrl, loginMethod, loginBody, loginTokenPath, loginHeaderName, loginTokenPrefix</td>
                  <td className="p-3"><strong>2-Step Auth:</strong> Calls <code className="font-mono">loginUrl</code> first (SSRF-checked), extracts token at <code className="font-mono">loginTokenPath</code> (auto-falls back to <code className="font-mono">access_token</code>, <code className="font-mono">token</code>, <code className="font-mono">data.access_token</code>, <code className="font-mono">data.token</code>, <code className="font-mono">jwt</code>), and injects <code className="font-mono">{'{loginTokenPrefix} {token}'}</code> into the operation call.</td>
                </tr>
                <tr>
                  <td className="p-3 font-mono text-slate-300">custom / none</td>
                  <td className="p-3 font-mono">headers</td>
                  <td className="p-3">Sends arbitrary custom headers or unauthenticated public API requests.</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="space-y-1.5 text-slate-600 dark:text-slate-400 font-mono text-[11px]">
            <div className="font-sans font-semibold text-slate-900 dark:text-white text-xs">Interpolation &amp; Array Data-Source Mapping</div>
            <div>• <span className="text-emerald-400">{'{{data.*}}'}</span> — Form field values submitted on the current screen (merged with <code className="font-sans">initialData</code>)</div>
            <div>• <span className="text-emerald-400">{'{{context.*}}'}</span> — <code className="font-sans">externalContext</code> metadata attached at dispatch or campaign launch</div>
            <div>• <span className="text-emerald-400">{'{{contact.phone}}'}</span>, <span className="text-emerald-400">{'{{contact.name}}'}</span>, <span className="text-emerald-400">{'{{contact.email}}'}</span> — Resolved WhatsApp contact details</div>
            <div>• <span className="text-sky-400">Dropdown / Radio Data-Source Array Projection</span> — Map any external array into Meta&apos;s <code className="text-slate-300">{'[{ id, title, description? }]'}</code> format using <code className="text-slate-300">{`"product_options": "catalog.items[].{id:sku,title:name,description:price_label}"`}</code> or <code className="text-slate-300">{`{ "path": "catalog.items", "map": { "id": "sku", "title": "name" } }`}</code></div>
          </div>
        </div>
      </section>

      {/* 5. Production Examples */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          5. Production Examples: 2-Step Auth, Batch Dispatch &amp; Campaigns
        </h2>

        {/* Example A: Live Test & Config */}
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-4 text-xs leading-relaxed">
          <div className="font-semibold text-slate-900 dark:text-white">
            A. Live-Test 2-Step Login Auth &amp; Save Order/Product Operations (<code className="font-mono text-emerald-400">POST /api/whatsapp-flows/test-operation</code> &amp; <code className="font-mono text-emerald-400">PUT /:id/config</code>)
          </div>
          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-sky-300 overflow-x-auto leading-normal">
{`# 1. Test 2-step login_token auth + Order & Product listing response mapping BEFORE saving
curl -X POST "https://api.notifyiq.app/api/whatsapp-flows/test-operation" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: nq_live_7b31c90a48d2f0e91a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d" \\
  -d '{
    "authConfig": {
      "authType": "login_token",
      "loginUrl": "https://api.acmeretail.com/v1/auth/login",
      "loginMethod": "POST",
      "loginBody": { "clientId": "notifyiq_bot", "clientSecret": "sec_live_9912" },
      "loginTokenPath": "data.accessToken",
      "loginHeaderName": "Authorization",
      "loginTokenPrefix": "Bearer"
    },
    "method": "GET",
    "url": "https://api.acmeretail.com/v1/orders/{{data.order_id}}",
    "queryParams": { "include": "items,inventory" },
    "responseMapping": {
      "order_status": "order.status",
      "eta_date": "order.estimatedDelivery",
      "product_options": "order.items[].{id:sku,title:productName,description:stockLabel}"
    },
    "nextScreen": "ORDER_SUMMARY",
    "sampleData": { "order_id": "ORD-88412" }
  }'`}
          </pre>
          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-emerald-300 overflow-x-auto leading-normal">
{`# 2. Persist dynamic operations & multi-app webhook routing (works even if Flow is PUBLISHED)
curl -X PUT "https://api.notifyiq.app/api/whatsapp-flows/675b2c10a8e1d20012345679/config" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer nq_live_7b31c90a48d2f0e91a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d" \\
  -d '{
    "isDynamic": true,
    "dynamicConfig": {
      "authConfig": {
        "authType": "login_token",
        "loginUrl": "https://api.acmeretail.com/v1/auth/login",
        "loginMethod": "POST",
        "loginBody": { "clientId": "notifyiq_bot", "clientSecret": "sec_live_9912" },
        "loginTokenPath": "data.accessToken"
      },
      "operations": {
        "ORDER_LOOKUP": {
          "method": "GET",
          "url": "https://api.acmeretail.com/v1/orders/{{data.order_id}}",
          "responseMapping": {
            "order_status": "order.status",
            "product_options": "order.items[].{id:sku,title:productName,description:stockLabel}"
          },
          "nextScreen": "ORDER_SUMMARY",
          "errorScreen": "ORDER_NOT_FOUND"
        },
        "ORDER_SUMMARY": {
          "method": "POST",
          "url": "https://api.acmeretail.com/v1/orders/{{data.order_id}}/reorder",
          "body": { "sku": "{{data.selected_sku}}", "phone": "{{contact.phone}}" },
          "nextScreen": "COMPLETE"
        }
      }
    },
    "followUpConfig": {
      "confirmationMessage": "Thanks! Your order request for {{selected_sku}} has been synced.",
      "leadStatusOnSubmit": "qualified",
      "tagsToAdd": ["flow_reordered"],
      "targetWebhookIds": ["675a1000aa11223344556601"],
      "webhookTargets": [
        { "name": "WMS Fulfillment", "url": "https://wms.acmeretail.com/hooks/flow-submit" }
      ]
    }
  }'`}
          </pre>
        </div>

        {/* Example B: Batch Send */}
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-4 text-xs leading-relaxed">
          <div className="font-semibold text-slate-900 dark:text-white">
            B. Batch Dispatch WhatsApp Flow Forms to Multiple Recipients (<code className="font-mono text-emerald-400">POST /api/whatsapp-flows/:id/send-batch</code>)
          </div>
          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-cyan-300 overflow-x-auto leading-normal">
{`curl -X POST "https://api.notifyiq.app/api/whatsapp-flows/675b2c10a8e1d20012345679/send-batch" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: nq_live_7b31c90a48d2f0e91a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d" \\
  -d '{
    "dispatchType": "interactive",
    "ctaText": "Check Order & Reorder",
    "bodyText": "Tap below to view live item availability and confirm your reorder.",
    "initialScreen": "ORDER_LOOKUP",
    "externalContext": { "source": "post_delivery_erp", "batchTag": "DEC-VIP" },
    "targetWebhookIds": ["675a1000aa11223344556601", "675a1000aa11223344556602"],
    "externalWebhookUrls": ["https://bi.acmeretail.com/hooks/whatsapp-flows"],
    "recipients": [
      {
        "phone": "+919876543210",
        "name": "Aarav Mehta",
        "initialData": { "order_id": "ORD-88412" }
      },
      {
        "phone": "+919811223344",
        "name": "Priya Nair",
        "initialData": { "order_id": "ORD-88499" }
      }
    ]
  }'`}
          </pre>
        </div>

        {/* Example C: Campaign Launch */}
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-4 text-xs leading-relaxed">
          <div className="font-semibold text-slate-900 dark:text-white">
            C. Launching a WhatsApp Flow Campaign (<code className="font-mono text-emerald-400">campaignMode: &apos;whatsapp_flow&apos;</code>)
          </div>
          <p className="text-slate-700 dark:text-slate-300">
            For large-scale broadcasts queued through BullMQ at 80 msgs/sec (supporting both 24h interactive Forms and outside-24h approved <code className="font-mono">FLOW</code> templates), launch a campaign with <code className="text-emerald-400 font-mono">campaignMode: &apos;whatsapp_flow&apos;</code> via <code className="font-mono">POST /api/messages/campaigns/launch</code> and inspect responses via <code className="font-mono">GET /api/messages/campaigns/:campaignId/flow-submissions</code>.
          </p>
          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-emerald-300 overflow-x-auto leading-normal">
{`curl -X POST "https://api.notifyiq.app/api/messages/campaigns/launch" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer nq_live_7b31c90a48d2f0e91a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d" \\
  -d '{
    "name": "December VIP Order & Catalog Form Blast",
    "campaignMode": "whatsapp_flow",
    "whatsappFlowId": "675b2c10a8e1d20012345679",
    "whatsappFlowDispatchType": "template",
    "whatsappFlowConfig": {
      "templateName": "vip_order_catalog_flow_v1",
      "languageCode": "en_US",
      "initialScreen": "ORDER_LOOKUP",
      "initialData": { "store_region": "IN-WEST" }
    },
    "recipients": [
      { "phone": "+919876543210", "name": "Aarav Mehta", "variables": { "order_id": "ORD-88412" } },
      { "phone": "+919811223344", "name": "Priya Nair", "variables": { "order_id": "ORD-88499" } }
    ],
    "externalContext": { "sourceSystem": "erp", "campaignBatch": "DEC-VIP" },
    "targetWebhookIds": ["675a1000aa11223344556601"],
    "externalWebhookUrls": ["https://analytics.acmeretail.com/hooks/whatsapp-flows"]
  }'`}
          </pre>
          <p className="text-slate-600 dark:text-slate-400">
            See the{' '}
            <Link href="/docs/campaigns" className="text-emerald-400 hover:underline font-semibold">Broadcast &amp; Flow Campaigns Guide</Link> and{' '}
            <Link href="/docs/webhooks" className="text-emerald-400 hover:underline font-semibold">Outbound Webhooks Guide</Link> for full campaign payload, <code className="font-mono">flow-submissions</code> telemetry, and HMAC-SHA256 verification details.
          </p>
        </div>
      </section>

      {/* 6. Behind the Scenes */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          6. Behind the Scenes: Encryption, <code className="font-mono text-sm text-emerald-400">flowToken</code> &amp; Multi-App Fan-Out
        </h2>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-4 text-xs leading-relaxed">
          <ul className="space-y-2 list-disc list-inside text-slate-600 dark:text-slate-400">
            <li>
              <strong className="text-slate-900 dark:text-slate-200">RSA-2048 &amp; AES-128-GCM Data Exchange:</strong> <code className="font-mono">POST /api/whatsapp-flows/encryption/setup</code> generates a workspace RSA-2048 key pair, encrypts the private key at rest, and uploads the public key to Meta Graph API. Every <code className="font-mono">data_exchange</code> payload is decrypted with the workspace private key and re-encrypted with flipped IV bits.
            </li>
            <li>
              <strong className="text-slate-900 dark:text-slate-200">Opaque <code className="font-mono">flowToken</code> Correlation:</strong> Because Meta&apos;s inbound <code className="font-mono">nfm_reply</code> webhook omits <code className="font-mono">flow_id</code>, NotifyIQ generates a unique <code className="font-mono">niq_&lt;hex&gt;</code> token per recipient dispatch storing <code className="font-mono">whatsappFlowId</code>, <code className="font-mono">campaignId</code>, <code className="font-mono">initialData</code>, <code className="font-mono">externalContext</code>, and webhook targets.
            </li>
            <li>
              <strong className="text-slate-900 dark:text-slate-200">SSRF Protection &amp; Redirect Blocking:</strong> All <code className="font-mono">loginUrl</code>, operation <code className="font-mono">url</code>, and <code className="font-mono">externalDataUrl</code> calls run <code className="font-mono">assertSafeExternalUrl</code> and enforce <code className="font-mono">redirect: &apos;manual&apos;</code> with strict timeouts, preventing internal network probing or open-redirect leaks.
            </li>
            <li>
              <strong className="text-slate-900 dark:text-slate-200">Multi-App Webhook Persistence:</strong> On submission, NotifyIQ merges targets from both <code className="font-mono">flowDoc.followUpConfig</code> and the <code className="font-mono">WhatsappFlowDispatch</code> record, transmits signed <code className="font-mono">whatsapp_flow.submitted</code> payloads in parallel, and stores per-endpoint <code className="font-mono">webhookDeliveries</code> directly on the <code className="font-mono">WhatsappFlowSubmission</code> document.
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
            <div className="font-semibold text-slate-900 dark:text-slate-200">Can I update external API operations or webhook targets after publishing a Flow?</div>
            <p className="text-slate-600 dark:text-slate-400">
              Yes. Meta locks the Flow JSON layout after publishing, but <code className="font-mono text-emerald-400">PUT /api/whatsapp-flows/:id/config</code> remains editable even when <code className="font-mono">status === &apos;PUBLISHED&apos;</code>, allowing you to rotate auth credentials, adjust <code className="font-mono">operations</code>, or add/remove webhook targets without cloning.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/40 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-200">When should I use <code className="font-mono">dispatchType: &apos;template&apos;</code> vs <code className="font-mono">&apos;interactive&apos;</code>?</div>
            <p className="text-slate-600 dark:text-slate-400">
              Use <code className="font-mono">interactive</code> for users within the 24-hour customer service window (supports <code className="font-mono">draftMode: true</code> testing). Use <code className="font-mono">template</code> with an approved Meta <code className="font-mono">FLOW</code>-button <code className="font-mono">templateName</code> when initiating conversations outside 24 hours.
            </p>
          </div>
        </div>
      </section>

      {/* Pagination Footer */}
      <DocsPagination currentHref="/docs/whatsapp-flows" />
    </article>
  );
}
