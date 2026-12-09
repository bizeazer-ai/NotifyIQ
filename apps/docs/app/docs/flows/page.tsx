import React from 'react';
import Link from 'next/link';
import { MockupCard } from '@/components/docs/MockupCard';
import { DocsPagination } from '@/components/docs/DocsPagination';

export const metadata = {
  title: 'Visual Flow Builder, API Calls & External Triggers | NotifyIQ Documentation',
  description:
    'Design conversational workflows with external api_call / http_request nodes, {{api.*}} variable mapping, webhook_dispatch fan-out, and API Key programmatic execution.',
};

export default function FlowsDocPage() {
  return (
    <article className="space-y-10">
      {/* Header & Breadcrumb */}
      <div className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-6">
        <nav className="flex items-center gap-2 text-xs text-slate-500 font-mono">
          <Link href="/docs" className="hover:text-emerald-600 dark:hover:text-emerald-400">Docs</Link>
          <span>/</span>
          <span className="text-slate-500 dark:text-slate-400">Automation &amp; Intelligence</span>
          <span>/</span>
          <span className="text-emerald-400 font-medium">Visual Flow Builder</span>
        </nav>
        <h1 className="text-3xl font-extrabold text-slate-950 dark:text-white tracking-tight">
          Visual Flow Builder, API Integration &amp; Execution Engine
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          The programmable conversational automation engine. Chain triggers, authenticated external HTTP lookups (<code className="text-emerald-400 font-mono text-xs">api_call</code> / <code className="text-emerald-400 font-mono text-xs">http_request</code>), <code className="text-emerald-400 font-mono text-xs">{'{{api.*}}'}</code> response mapping, variable/status branching, Gemini RAG replies, and multi-app <code className="text-emerald-400 font-mono text-xs">webhook_dispatch</code> steps—triggered by WhatsApp messages or externally via API Key.
        </p>
      </div>

      {/* 1. Purpose */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          1. Purpose of the Page
        </h2>
        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          The Visual Flow Builder connects WhatsApp customer journeys directly to your live backend systems. Flows can fetch real-time order statuses or product catalogs from your REST APIs using Bearer, API Key, or Basic authentication, branch on HTTP status codes or extracted JSON fields, dispatch dynamic WhatsApp replies, transmit events to multiple subscribed webhook applications, and be invoked programmatically from external backends via <code className="text-emerald-400 font-mono text-xs">POST /api/flows/:flowId/trigger</code>.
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
            <p className="text-slate-600 dark:text-slate-400">Configures <code className="font-mono">api_call</code> auth headers, maps response JSON paths, and triggers flows via <code className="font-mono">nq_live_...</code> API Keys.</p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1.5">
            <span className="font-bold text-slate-900 dark:text-slate-100">Conversation Designers</span>
            <p className="text-slate-600 dark:text-slate-400">Architects live order-tracking, product-lookup, and Gemini RAG support trees with conditional fallbacks.</p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1.5">
            <span className="font-bold text-slate-900 dark:text-slate-100">Technical Product Leads</span>
            <p className="text-slate-600 dark:text-slate-400">Validates API mappings in the dry-run simulator and audits execution logs and webhook deliveries.</p>
          </div>
        </div>
      </section>

      {/* Interactive Visual Preview */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          Interactive Visual Preview
        </h2>
        <MockupCard title="FlowBuilderPage.tsx • /flows" badge="9 Node Types" subtitle="API Lookup, Branching & Multi-App Webhooks">
          <div className="space-y-4">
            {/* Canvas Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800/80 pb-3 text-xs">
              <div>
                <div className="font-bold text-slate-900 dark:text-white text-sm">Live Order Lookup &amp; ERP Sync Flow</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Status: <span className="text-emerald-400 font-semibold">Active Engine</span> • Trigger: <code className="font-mono">api_trigger</code> / WhatsApp</div>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-3 py-1.5 rounded-lg bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 font-semibold text-xs">
                  Integrate via API
                </span>
                <span className="px-3 py-1.5 rounded-lg bg-purple-500/20 text-purple-300 border border-purple-500/30 font-semibold text-xs">
                  ▶ Open Simulator
                </span>
                <span className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-bold text-xs shadow-lg shadow-emerald-500/20">
                  Save Flow Layout
                </span>
              </div>
            </div>

            {/* Simulated Node Canvas */}
            <div className="relative min-h-[280px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950/80 p-6 overflow-hidden bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:16px_16px]">
              <div className="flex flex-wrap items-center justify-center gap-4">
                {/* Node 1: Trigger */}
                <div className="w-44 p-3 rounded-xl bg-slate-900 border-2 border-emerald-500 shadow-lg text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-mono font-bold text-emerald-400">Trigger</span>
                    <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                  </div>
                  <div className="font-bold text-white">API / Inbound</div>
                  <div className="text-[10px] text-slate-400 font-mono">{'{{trigger.orderId}}'}</div>
                </div>

                <div className="text-slate-500 font-mono text-sm">➔</div>

                {/* Node 2: API Call */}
                <div className="w-48 p-3 rounded-xl bg-slate-900 border-2 border-sky-500 shadow-lg text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-mono font-bold text-sky-400">api_call</span>
                    <span className="text-[9px] font-mono text-sky-300">Bearer Auth</span>
                  </div>
                  <div className="font-bold text-white">GET Order Details</div>
                  <div className="text-[10px] text-slate-400 font-mono truncate">Map {'{{api.body.status}}'}</div>
                </div>

                <div className="text-slate-500 font-mono text-sm">➔</div>

                {/* Node 3: Condition */}
                <div className="w-44 p-3 rounded-xl bg-slate-900 border-2 border-amber-500 shadow-lg text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-mono font-bold text-amber-400">Condition</span>
                    <span className="text-[9px] font-mono text-amber-300">api_status</span>
                  </div>
                  <div className="font-bold text-white">HTTP 200 OK?</div>
                  <div className="text-[10px] text-slate-400">Routes true / 404 / error</div>
                </div>

                <div className="text-slate-500 font-mono text-sm">➔</div>

                {/* Node 4 & 5: Send Message + Webhook Dispatch */}
                <div className="flex flex-col gap-3">
                  <div className="w-52 p-3 rounded-xl bg-slate-900 border border-cyan-500 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase font-mono font-bold text-cyan-400">send_message</span>
                      <span className="text-[9px] text-slate-400 font-mono">WhatsApp</span>
                    </div>
                    <div className="font-bold text-white">Reply Live Order Info</div>
                    <div className="text-[10px] text-slate-400 font-mono truncate">Status: {'{{vars.orderStatus}}'}</div>
                  </div>
                  <div className="w-52 p-3 rounded-xl bg-slate-900 border border-indigo-500 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase font-mono font-bold text-indigo-400">webhook_dispatch</span>
                      <span className="text-[9px] text-slate-400 font-mono">Multi-App</span>
                    </div>
                    <div className="font-bold text-white">Sync CRM &amp; Analytics</div>
                    <div className="text-[10px] text-slate-400">Fans out HMAC-signed JSON</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </MockupCard>
      </section>

      {/* 3. Flow Node Types & Configuration Schema */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          3. Flow Node Types &amp; Configuration Schema (<code className="font-mono text-sm text-emerald-400">@notifyiq/schemas</code>)
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse border border-slate-200 dark:border-slate-800 rounded-xl">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-800">
                <th className="p-3">Node Type</th>
                <th className="p-3">Identifier</th>
                <th className="p-3">Key Parameters</th>
                <th className="p-3">Operational Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-slate-600 dark:text-slate-400">
              <tr>
                <td className="p-3 font-semibold text-emerald-400 font-mono">Trigger</td>
                <td className="p-3 font-mono">trigger</td>
                <td className="p-3 font-mono">triggerType: &apos;any_message&apos; | &apos;keyword&apos; | &apos;api_trigger&apos; | &apos;webhook&apos;, keywords</td>
                <td className="p-3">Entry point activated by WhatsApp inbound messages or external API calls.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-sky-400 font-mono">API Call / HTTP</td>
                <td className="p-3 font-mono">api_call | http_request</td>
                <td className="p-3 font-mono">method, url, authType (&apos;none&apos;|&apos;bearer&apos;|&apos;api_key&apos;|&apos;basic&apos;|&apos;custom&apos;), headers, queryParams, body, timeoutMs (500-30000), responseMapping, saveResponseAs, continueOnError</td>
                <td className="p-3">Executes SSRF-checked external HTTP requests, maps JSON paths into <code className="font-mono">{'{{api.*}}'}</code> &amp; <code className="font-mono">{'{{vars.*}}'}</code>, and emits <code className="font-mono">flow.api_completed</code>.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-amber-400 font-mono">Condition</td>
                <td className="p-3 font-mono">condition</td>
                <td className="p-3 font-mono">conditionType (&apos;sentiment&apos;|&apos;keyword_match&apos;|&apos;variable&apos;|&apos;api_status&apos;), variablePath, operator, value</td>
                <td className="p-3">Evaluates sentiment, keywords, <code className="font-mono">{'{{vars.*}}'}</code>, or HTTP status codes along <code className="font-mono">true</code>/<code className="font-mono">false</code> or status edges.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-cyan-400 font-mono">Send Message</td>
                <td className="p-3 font-mono">send_message</td>
                <td className="p-3 font-mono">messageText, templateId</td>
                <td className="p-3">Interpolates variables and dispatches a live WhatsApp reply to <code className="font-mono">{'{{contact.phone}}'}</code>.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-purple-400 font-mono">AI Respond</td>
                <td className="p-3 font-mono">ai_respond</td>
                <td className="p-3 font-mono">useKnowledgeBase, systemPrompt</td>
                <td className="p-3">Queries MongoDB Vector Search + Gemini RAG with interpolated context.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-indigo-400 font-mono">Webhook Dispatch</td>
                <td className="p-3 font-mono">webhook_dispatch</td>
                <td className="p-3 font-mono">webhookEvent, targetWebhookIds, externalWebhookUrls, webhookPayload</td>
                <td className="p-3">Sends HMAC-SHA256 signed event payloads to multiple target webhooks or external URLs.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-amber-300 font-mono">Action</td>
                <td className="p-3 font-mono">action</td>
                <td className="p-3 font-mono">actionType: &apos;add_tag&apos; | &apos;remove_tag&apos; | &apos;update_lead_status&apos; | &apos;set_variable&apos; | &apos;dispatch_webhook&apos;</td>
                <td className="p-3">Mutates contact tags/lead status, sets variables, or dispatches outbound webhooks.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-rose-400 font-mono">Human Handoff</td>
                <td className="p-3 font-mono">human_handoff</td>
                <td className="p-3 font-mono">reason: string</td>
                <td className="p-3">Emits <code className="font-mono">escalation.alert</code> and flags conversation for priority live agent care.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. Variable Interpolation & Response Mapping */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          4. Variable Interpolation &amp; <code className="font-mono text-sm text-emerald-400">{'{{api.*}}'}</code> Mapping
        </h2>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-3 text-xs leading-relaxed">
          <p className="text-slate-700 dark:text-slate-300">
            Interpolate variables inside <code className="font-mono text-emerald-400">url</code>, <code className="font-mono text-emerald-400">headers</code>, <code className="font-mono text-emerald-400">queryParams</code>, <code className="font-mono text-emerald-400">body</code>, <code className="font-mono text-emerald-400">messageText</code>, and <code className="font-mono text-emerald-400">webhookPayload</code>:
          </p>
          <ul className="space-y-1.5 list-disc list-inside text-slate-600 dark:text-slate-400 font-mono text-[11px]">
            <li><span className="text-emerald-400">{'{{contact.phone}}'}</span>, <span className="text-emerald-400">{'{{contact.name}}'}</span> — Recipient phone number and profile name</li>
            <li><span className="text-emerald-400">{'{{message.body}}'}</span> — Inbound WhatsApp text or trigger <code className="font-sans">inputMessage</code></li>
            <li><span className="text-emerald-400">{'{{trigger.orderId}}'}</span>, <span className="text-emerald-400">{'{{vars.customerId}}'}</span> — Context fields passed in <code className="font-sans">POST /api/flows/:flowId/trigger</code></li>
            <li><span className="text-sky-400">{'{{api.status}}'}</span>, <span className="text-sky-400">{'{{api.ok}}'}</span>, <span className="text-sky-400">{'{{api.body.*}}'}</span>, <span className="text-sky-400">{'{{api.data.*}}'}</span> — Last <code className="font-sans">api_call</code> response snapshot</li>
            <li><span className="text-purple-400">responseMapping</span> — Maps JSON paths (e.g. <code className="text-slate-300">{`{ "orderStatus": "order.shipping.status", "eta": "order.eta" }`}</code>) into both <code className="text-slate-300">{'{{vars.*}}'}</code> and <code className="text-slate-300">{'{{api.*}}'}</code></li>
          </ul>
        </div>
      </section>

      {/* 5. Real-World Production Example 1: External Order / Product Lookup */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          5. Production Example: Authenticating &amp; Fetching Order Details Inside a Flow
        </h2>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-4 text-xs leading-relaxed">
          <p className="text-slate-700 dark:text-slate-300">
            Configure an <code className="text-sky-400 font-mono">api_call</code> node to authenticate to your store API with a Bearer token or <code className="font-mono">x-api-key</code>, fetch live order details or product listings using <code className="text-emerald-400 font-mono">{'{{trigger.orderId}}'}</code>, branch on <code className="font-mono">api_status == 200</code>, and reply to the customer on WhatsApp with the live details:
          </p>
          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-sky-300 overflow-x-auto leading-normal">
{`// 1. api_call node configuration inside FlowLayout.nodes
{
  "id": "node_fetch_order",
  "type": "api_call",
  "data": {
    "label": "Fetch Order & Items",
    "method": "GET",
    "url": "https://api.acmeretail.com/v1/orders/{{trigger.orderId}}",
    "authType": "bearer",
    "authToken": "sk_live_store_9f8a7b6c5d",
    "queryParams": { "include": "products,tracking" },
    "timeoutMs": 8000,
    "saveResponseAs": "orderPayload",
    "responseMapping": {
      "orderStatus": "data.status",
      "carrierName": "data.shipment.carrier",
      "trackingUrl": "data.shipment.trackingUrl",
      "topProduct": "data.items.0.title"
    },
    "continueOnError": true
  }
}

// 2. Downstream send_message node returning live details to WhatsApp user
{
  "id": "node_reply_order",
  "type": "send_message",
  "data": {
    "label": "Send Live Order Update",
    "messageText": "Hi {{contact.name}}, your order {{trigger.orderId}} ({{vars.topProduct}}) is currently *{{api.orderStatus}}* via {{vars.carrierName}}. Track here: {{vars.trackingUrl}}"
  }
}`}
          </pre>
        </div>
      </section>

      {/* 6. Real-World Production Example 2: External Trigger & Inspection API */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          6. Triggering &amp; Inspecting Flows Programmatically via API Key
        </h2>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-4 text-xs leading-relaxed">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse border border-slate-200 dark:border-slate-800 rounded-xl">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-800">
                  <th className="p-3">Endpoint</th>
                  <th className="p-3">Required Scope</th>
                  <th className="p-3">Purpose</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-slate-600 dark:text-slate-400">
                <tr>
                  <td className="p-3 font-mono text-emerald-400">GET /api/flows &amp; GET /api/flows/:flowId</td>
                  <td className="p-3 font-mono">flows | read | all</td>
                  <td className="p-3">List flows or inspect graph nodes, edges, and attached webhook targets.</td>
                </tr>
                <tr>
                  <td className="p-3 font-mono text-emerald-400">POST /api/flows/:flowId/trigger (or /execute)</td>
                  <td className="p-3 font-mono">flows | send | all</td>
                  <td className="p-3">Execute a flow externally with recipient phone, trigger variables, and target webhooks.</td>
                </tr>
                <tr>
                  <td className="p-3 font-mono text-emerald-400">GET /api/flows/:flowId/executions &amp; /executions/:executionId</td>
                  <td className="p-3 font-mono">flows | read | all</td>
                  <td className="p-3">Inspect step-by-step logs, extracted <code className="font-mono">apiResponses</code>, and <code className="font-mono">webhookDeliveries</code>.</td>
                </tr>
              </tbody>
            </table>
          </div>

          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-emerald-300 overflow-x-auto leading-normal">
{`curl -X POST "https://api.notifyiq.app/api/flows/675a9f21c8e1d20012345678/trigger" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: nq_live_7b31c90a48d2f0e91a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d" \\
  -d '{
    "recipientPhone": "+919876543210",
    "recipientName": "Aarav Mehta",
    "orderId": "ORD-88412",
    "customerId": "CUST-401",
    "variables": { "productCategory": "electronics" },
    "targetWebhookIds": ["675a1000aa11223344556601", "675a1000aa11223344556602"],
    "externalWebhookUrls": ["https://analytics.acmeretail.com/hooks/flow-events"]
  }'`}
          </pre>

          <div className="font-semibold text-slate-900 dark:text-white">Response Payload (<code className="font-mono text-emerald-400">201 Created</code>)</div>
          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-cyan-300 overflow-x-auto leading-normal">
{`{
  "message": "Automation workflow triggered successfully",
  "data": {
    "executionId": "exec_675aa310c8e1d20012349999",
    "executed": true,
    "flowId": "675a9f21c8e1d20012345678",
    "flowName": "Live Order Lookup & ERP Sync Flow",
    "nodesExecuted": ["trigger_1", "node_fetch_order", "cond_200", "node_reply_order"],
    "actionsTaken": ["api_call GET https://api.acmeretail.com/v1/orders/ORD-88412: 200", "sent_message: ..."],
    "variables": { "orderId": "ORD-88412", "orderStatus": "Out for Delivery", "carrierName": "BlueDart" },
    "apiResponses": [{ "nodeId": "node_fetch_order", "statusCode": 200, "ok": true, "durationMs": 148 }],
    "webhookDeliveries": [
      { "webhookId": "675a1000aa11223344556601", "url": "https://erp.acmeretail.com/hooks", "status": "success", "statusCode": 200 },
      { "url": "https://analytics.acmeretail.com/hooks/flow-events", "status": "success", "statusCode": 202 }
    ]
  }
}`}
          </pre>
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
            <div className="font-semibold text-slate-900 dark:text-slate-200">What security guardrails protect outbound <code className="font-mono">api_call</code> requests?</div>
            <p className="text-slate-600 dark:text-slate-400">
              All outbound HTTP URLs pass through SSRF validation (<code className="font-mono">assertSafeExternalUrl</code>) blocking localhost, loopback, link-local metadata (<code className="font-mono">169.254.169.254</code>), and private RFC1918 IP ranges. Redirects are disabled (<code className="font-mono">redirect: &apos;manual&apos;</code>) and requests enforce a configurable timeout between 500ms and 30,000ms.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/40 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-200">How do I branch if an external order lookup returns HTTP 404?</div>
            <p className="text-slate-600 dark:text-slate-400">
              Set <code className="font-mono">continueOnError: true</code> on the <code className="font-mono">api_call</code> node (or attach an explicit <code className="font-mono">404</code> / <code className="font-mono">error</code> edge), then connect a <code className="font-mono">condition</code> node with <code className="font-mono">conditionType: &apos;api_status&apos;</code>, <code className="font-mono">operator: &apos;equals&apos;</code>, <code className="font-mono">value: &apos;200&apos;</code>.
            </p>
          </div>
        </div>
      </section>

      {/* Pagination Footer */}
      <DocsPagination currentHref="/docs/flows" />
    </article>
  );
}
