import React from 'react';
import Link from 'next/link';
import { MockupCard } from '@/components/docs/MockupCard';
import { DocsPagination } from '@/components/docs/DocsPagination';

export const metadata = {
  title: 'Broadcast, Conversational & WhatsApp Flow Campaigns | NotifyIQ Documentation',
  description:
    'Launch high-throughput WhatsApp broadcasts, multi-step conversational flows, or interactive WhatsApp Flow Form campaigns (campaignMode: whatsapp_flow) with API Key triggers and multi-app webhook fan-out.',
};

export default function CampaignsDocPage() {
  return (
    <article className="space-y-10">
      {/* Header & Breadcrumb */}
      <div className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-6">
        <nav className="flex items-center gap-2 text-xs text-slate-500 font-mono">
          <Link href="/docs" className="hover:text-emerald-600 dark:hover:text-emerald-400">Docs</Link>
          <span>/</span>
          <span className="text-slate-500 dark:text-slate-400">Campaigns &amp; Templates</span>
          <span>/</span>
          <span className="text-emerald-400 font-medium">Broadcast &amp; Flow Campaigns</span>
        </nav>
        <h1 className="text-3xl font-extrabold text-slate-950 dark:text-white tracking-tight">
          Broadcast, Conversational &amp; WhatsApp Flow Campaigns
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          The high-volume outbound and interactive campaign engine. Run template broadcasts (<code className="text-emerald-400 font-mono text-xs">{'{{1}}'}</code>), attach saved Visual Flows via <code className="text-emerald-400 font-mono text-xs">flowId</code> or inline <code className="text-emerald-400 font-mono text-xs">conversational_flow</code> steps, or launch interactive/template <code className="text-emerald-400 font-mono text-xs">whatsapp_flow</code> forms (<code className="text-emerald-400 font-mono text-xs">whatsappFlowId</code>) to multiple recipients via API Key and stream submissions across subscribed webhook applications.
        </p>
      </div>

      {/* 1. Purpose */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          1. Purpose of the Page
        </h2>
        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          Campaigns combine Meta-compliant 80 msgs/sec BullMQ delivery with both stateful conversational flows and native Meta WhatsApp Flow Forms. Teams can import any Visual Flow (<code className="text-emerald-400 font-mono text-xs">flowId</code>), define inline interactive steps, or attach a published/draft WhatsApp Flow Form (<code className="text-emerald-400 font-mono text-xs">campaignMode: &apos;whatsapp_flow&apos;</code>), pass per-recipient variables and <code className="text-emerald-400 font-mono text-xs">externalContext</code> via API, and transmit <code className="text-emerald-400 font-mono text-xs">whatsapp_flow.dispatched</code>, <code className="text-emerald-400 font-mono text-xs">whatsapp_flow.submitted</code>, <code className="text-emerald-400 font-mono text-xs">campaign.flow_started</code>, <code className="text-emerald-400 font-mono text-xs">campaign.flow_step</code>, <code className="text-emerald-400 font-mono text-xs">campaign.flow_completed</code>, and <code className="text-emerald-400 font-mono text-xs">flow.api_completed</code> events to multiple target applications.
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
            <span className="font-bold text-slate-900 dark:text-slate-100">Marketing &amp; Growth Teams</span>
            <p className="text-slate-600 dark:text-slate-400">Launches personalized template blasts and interactive lead-qualification surveys with live delivery telemetry.</p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1.5">
            <span className="font-bold text-slate-900 dark:text-slate-100">Product &amp; Backend Engineers</span>
            <p className="text-slate-600 dark:text-slate-400">Triggers conversational flow campaigns externally via <code className="font-mono">POST /api/messages/campaigns/launch</code> using API Keys.</p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1.5">
            <span className="font-bold text-slate-900 dark:text-slate-100">Operations &amp; CRM Leads</span>
            <p className="text-slate-600 dark:text-slate-400">Attaches multiple target webhook applications so ERP, CRM, and analytics platforms stay synchronized on every step.</p>
          </div>
        </div>
      </section>

      {/* Interactive Visual Preview */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          Interactive Visual Preview
        </h2>
        <MockupCard title="CreateCampaignPage.tsx & CampaignsPage.tsx • /campaigns" badge="Flow + Multi-App Webhooks" subtitle="80 msgs/sec BullMQ + Session Telemetry">
          <div className="space-y-6">
            {/* 4 Telemetry Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-blue-500/30 space-y-1">
                <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-mono">Total Transmitted</span>
                <div className="text-lg font-bold text-slate-900 dark:text-white">48,200</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-emerald-500/30 space-y-1">
                <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-mono">Active / Completed Flows</span>
                <div className="text-lg font-bold text-emerald-400">12,480</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-cyan-500/30 space-y-1">
                <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-mono">Webhook Fan-Out Success</span>
                <div className="text-lg font-bold text-cyan-400">99.6%</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-amber-500/30 space-y-1">
                <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-mono">Triggered Via</span>
                <div className="text-lg font-bold text-amber-400 font-mono">api_key</div>
              </div>
            </div>

            {/* Config + Webhook Target Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-4 text-xs">
                <div className="font-bold text-slate-900 dark:text-white text-sm">Launch Conversational Flow Campaign</div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1">Campaign Mode</label>
                    <input
                      type="text"
                      disabled
                      value="conversational_flow"
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-2 font-mono text-emerald-400"
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1">Linked Visual Flow (flowId)</label>
                    <input
                      type="text"
                      disabled
                      value="Order Feedback & Upsell Flow"
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-2 text-slate-300"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1">Multi-App Target Webhooks (targetWebhookIds &amp; externalWebhookUrls)</label>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 font-mono text-[11px]">
                    <div className="flex items-center justify-between text-emerald-400">
                      <span>✓ Order ERP Pipeline (wh_675a10...01)</span>
                      <span className="text-[10px] text-slate-400">HMAC Signed</span>
                    </div>
                    <div className="flex items-center justify-between text-cyan-400">
                      <span>✓ Zoho CRM Sync (wh_675a10...02)</span>
                      <span className="text-[10px] text-slate-400">HMAC Signed</span>
                    </div>
                    <div className="flex items-center justify-between text-indigo-300">
                      <span>✓ https://bi.acmeretail.com/hooks/campaigns</span>
                      <span className="text-[10px] text-slate-400">External URL</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Phone Bubble Preview */}
              <div className="lg:col-span-5 p-4 rounded-xl bg-white dark:bg-slate-900/40 shadow-xs border border-slate-200 dark:border-slate-800 flex flex-col items-center">
                <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider mb-2">Interactive Step Preview</span>
                <div className="w-full max-w-[260px] rounded-2xl bg-emerald-950/80 border border-emerald-800/60 p-3 text-xs space-y-2 shadow-xl text-slate-200">
                  <p className="leading-relaxed">
                    Hi <strong className="text-emerald-300">Aarav Mehta</strong>, your order <strong className="text-emerald-300">ORD-88412</strong> was delivered! How would you rate your experience?
                  </p>
                  <div className="pt-1 flex flex-col gap-1 text-center font-semibold text-emerald-300 text-[11px]">
                    <div className="p-1.5 rounded-lg bg-emerald-900/60 border border-emerald-700/60">⭐ 5 - Loved it</div>
                    <div className="p-1.5 rounded-lg bg-emerald-900/60 border border-emerald-700/60">📦 View Product Catalog</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </MockupCard>
      </section>

      {/* 3. Campaign Endpoints & API Key Scopes */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          3. Campaign API Endpoints &amp; Scope Requirements
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse border border-slate-200 dark:border-slate-800 rounded-xl">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-800">
                <th className="p-3">Method &amp; Route</th>
                <th className="p-3">API Key Scope</th>
                <th className="p-3">Description &amp; Response Shape</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-slate-600 dark:text-slate-400">
              <tr>
                <td className="p-3 font-mono text-emerald-400">POST /api/messages/campaigns/launch<br /><span className="text-[10px] text-slate-500">(aliases: /campaign, /campaigns)</span></td>
                <td className="p-3 font-mono">send | all</td>
                <td className="p-3">Queues a broadcast or conversational flow campaign. Resolves <code className="font-mono">contactIds</code>, <code className="font-mono">recipientPhones</code>, or <code className="font-mono">recipients</code> and attaches <code className="font-mono">flowId</code> / <code className="font-mono">flow</code> + webhook targets.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-emerald-400">GET /api/messages/campaigns</td>
                <td className="p-3 font-mono">read | all</td>
                <td className="p-3">Supports <code className="font-mono">?whatsappFlowId=</code> filter. Returns <code className="font-mono">{`{ data: Campaign[], meta: { total, page, limit } }`}</code> with <code className="font-mono">flowId</code>, <code className="font-mono">whatsappFlowId</code>, <code className="font-mono">flowSubmissionCount</code>, <code className="font-mono">flowSubmissionSummary</code>, <code className="font-mono">triggeredBy</code>, and <code className="font-mono">webhookDeliverySummary</code>.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-emerald-400">GET /api/messages/campaigns/:campaignId</td>
                <td className="p-3 font-mono">read | all</td>
                <td className="p-3">Returns full campaign metadata plus <code className="font-mono">sessionSummary: {`{ total, active, completed, timed_out, cancelled }`}</code> and <code className="font-mono">flowSubmissionSummary: {`{ dispatched, sent, submitted, expired, submissionsCount }`}</code>.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-emerald-400">GET /api/messages/campaigns/:campaignId/flow-submissions</td>
                <td className="p-3 font-mono">read | all</td>
                <td className="p-3">Supports <code className="font-mono">?status=&amp;limit=</code>. Returns <code className="font-mono">{`{ campaignId, campaignName, campaignMode, whatsappFlowId, summary: { dispatched, sent, submitted, expired, submissionsCount, responseRate }, dispatches, submissions }`}</code> with per-submission <code className="font-mono">webhookDeliveries</code>.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-emerald-400">GET /api/messages/campaigns/sessions<br /><span className="text-[10px] text-slate-500">GET /api/messages/campaigns/:campaignId/sessions</span></td>
                <td className="p-3 font-mono">read | all</td>
                <td className="p-3">Returns <code className="font-mono">{`{ data: CampaignFlowSession[] }`}</code> including <code className="font-mono">collectedAnswers</code>, <code className="font-mono">stepHistory</code>, <code className="font-mono">externalContext</code>, <code className="font-mono">apiContext</code>, and <code className="font-mono">webhookDeliveries</code>.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-emerald-400">GET /api/messages/campaigns/stats</td>
                <td className="p-3 font-mono">read | all</td>
                <td className="p-3">Returns aggregated workspace campaign delivery &amp; read telemetry.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. LaunchCampaignDto Fields Reference */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          4. <code className="font-mono text-sm text-emerald-400">LaunchCampaignDto</code> Payload Reference
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse border border-slate-200 dark:border-slate-800 rounded-xl">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-800">
                <th className="p-3">Field</th>
                <th className="p-3">Type</th>
                <th className="p-3">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-slate-600 dark:text-slate-400">
              <tr>
                <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 font-mono">campaignMode</td>
                <td className="p-3 font-mono">&apos;broadcast&apos; | &apos;blast&apos; | &apos;template&apos; | &apos;conversational_flow&apos; | &apos;whatsapp_flow&apos;</td>
                <td className="p-3">Auto-resolves to <code className="font-mono">whatsapp_flow</code> when <code className="font-mono">whatsappFlowId</code> is provided, or <code className="font-mono">conversational_flow</code> when <code className="font-mono">flowId</code> / <code className="font-mono">flow</code> is provided.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 font-mono">whatsappFlowId / whatsappFlowDispatchType / whatsappFlowConfig</td>
                <td className="p-3 font-mono">string | &apos;interactive&apos; | &apos;template&apos; | object</td>
                <td className="p-3">For <code className="font-mono">whatsapp_flow</code> campaigns. <code className="font-mono">whatsappFlowDispatchType</code> defaults to <code className="font-mono">&apos;template&apos;</code> when <code className="font-mono">templateName</code> is provided, else <code className="font-mono">&apos;interactive&apos;</code>. <code className="font-mono">whatsappFlowConfig</code> supports <code className="font-mono">ctaText</code>, <code className="font-mono">headerText</code>, <code className="font-mono">bodyText</code>, <code className="font-mono">footerText</code>, <code className="font-mono">templateName</code>, <code className="font-mono">languageCode</code>, <code className="font-mono">initialScreen</code>, <code className="font-mono">initialData</code>, and <code className="font-mono">draftMode</code>.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 font-mono">recipients / recipientPhones / contactIds</td>
                <td className="p-3 font-mono">Array&lt;{`{ phone, name?, variables? }`}&gt; | string[]</td>
                <td className="p-3">Target audience. Passing <code className="font-mono">recipients</code> or <code className="font-mono">recipientPhones</code> auto-resolves or creates workspace contacts.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 font-mono">flowId / flow</td>
                <td className="p-3 font-mono">string | CampaignFlow</td>
                <td className="p-3">Attach a saved Visual Flow (<code className="font-mono">flowId</code>, converting <code className="font-mono">api_call</code> &amp; message nodes into steps) or supply an inline multi-step <code className="font-mono">flow</code>.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 font-mono">externalContext</td>
                <td className="p-3 font-mono">Record&lt;string, any&gt;</td>
                <td className="p-3">Arbitrary metadata (e.g. <code className="font-mono">orderId</code>, <code className="font-mono">storeId</code>) interpolated as <code className="font-mono">{'{{vars.*}}'}</code> / <code className="font-mono">{'{{trigger.*}}'}</code> and included in webhooks.</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 font-mono">targetWebhookIds / externalWebhookUrls / webhookTargets</td>
                <td className="p-3 font-mono">string[] | CampaignWebhookTargetInput[]</td>
                <td className="p-3">Route <code className="font-mono">campaign.flow_started</code>, <code className="font-mono">campaign.flow_step</code>, <code className="font-mono">campaign.flow_completed</code>, and <code className="font-mono">flow.api_completed</code> across multiple apps.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. Real-World Production Example */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          5. Production Example: Launching a Campaign Flow via API Key &amp; Multi-App Webhook Streaming
        </h2>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-4 text-xs leading-relaxed">
          <p className="text-slate-700 dark:text-slate-300">
            Below is an end-to-end API call launching a <code className="text-emerald-400 font-mono">conversational_flow</code> campaign with an inline <code className="font-mono">apiCall</code> enrichment step (fetching live product listings), per-recipient variables, and multi-application webhook delivery:
          </p>
          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-emerald-300 overflow-x-auto leading-normal">
{`curl -X POST "https://api.notifyiq.app/api/messages/campaigns/launch" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer nq_live_7b31c90a48d2f0e91a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d" \\
  -d '{
    "name": "VIP Reorder & Product Concierge",
    "campaignMode": "conversational_flow",
    "recipients": [
      {
        "phone": "+919876543210",
        "name": "Aarav Mehta",
        "variables": { "orderId": "ORD-88412", "category": "audio" }
      }
    ],
    "externalContext": { "sourceSystem": "shopify-erp", "batchId": "BATCH-2026-12" },
    "targetWebhookIds": ["675a1000aa11223344556601", "675a1000aa11223344556602"],
    "externalWebhookUrls": ["https://analytics.acmeretail.com/hooks/campaigns"],
    "flow": {
      "startStepId": "step_1_catalog",
      "timeoutHours": 24,
      "steps": [
        {
          "id": "step_1_catalog",
          "title": "Recommended Products",
          "apiCall": {
            "enabled": true,
            "method": "GET",
            "url": "https://api.acmeretail.com/v1/products?category={{vars.category}}",
            "authType": "api_key",
            "apiKeyHeader": "x-store-key",
            "apiKeyValue": "store_secret_123",
            "responseMappings": { "featuredSku": "items.0.sku", "featuredPrice": "items.0.price" }
          },
          "messageType": "text",
          "messageText": "Hi {{contact.name}}, based on order {{vars.orderId}}, check out {{api.featuredSku}} at {{api.featuredPrice}}. Reply YES to reserve or STOP to opt out.",
          "transitions": [
            { "conditionType": "keyword_contains", "matchValue": "YES", "nextStepId": "step_2_confirmed" }
          ]
        },
        {
          "id": "step_2_confirmed",
          "title": "Reservation Confirmed",
          "messageType": "text",
          "messageText": "Reserved {{vars.featuredSku}}! Our team is syncing your reservation now.",
          "transitions": []
        }
      ]
    }
  }'`}
          </pre>

          <div className="font-semibold text-slate-900 dark:text-white">Inspecting Session Progress &amp; Multi-App Webhook Deliveries</div>
          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-cyan-300 overflow-x-auto leading-normal">
{`curl -X GET "https://api.notifyiq.app/api/messages/campaigns/675a9f990011223344556677/sessions" \\
  -H "x-api-key: nq_live_7b31c90a48d2f0e91a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d"`}
          </pre>

          <div className="font-semibold text-slate-900 dark:text-white pt-2">Launching a WhatsApp Flow Form Campaign (<code className="font-mono text-emerald-400">campaignMode: &apos;whatsapp_flow&apos;</code>) &amp; Reading Submissions</div>
          <p className="text-slate-700 dark:text-slate-300">
            Transmit an interactive (24h) or approved <code className="font-mono">FLOW</code> template (outside 24h) WhatsApp Flow Form to multiple recipients. <code className="font-mono">CampaignWorker</code> merges <code className="font-mono">{'{ ...whatsappFlowConfig.initialData, ...externalContext, ...recipient.variables }'}</code> into each recipient&apos;s <code className="font-mono">initialData</code> and streams <code className="font-mono">whatsapp_flow.dispatched</code> &amp; <code className="font-mono">whatsapp_flow.submitted</code> to all attached target apps:
          </p>
          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-emerald-300 overflow-x-auto leading-normal">
{`# 1. Launch WhatsApp Flow Form campaign across multiple webhook target apps
curl -X POST "https://api.notifyiq.app/api/messages/campaigns/launch" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: nq_live_7b31c90a48d2f0e91a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d" \\
  -d '{
    "name": "Q4 Order & Catalog Reorder Form Campaign",
    "campaignMode": "whatsapp_flow",
    "whatsappFlowId": "675b2c10a8e1d20012345679",
    "whatsappFlowDispatchType": "template",
    "whatsappFlowConfig": {
      "templateName": "vip_order_catalog_flow_v1",
      "languageCode": "en_US",
      "ctaText": "Open Order Form",
      "initialScreen": "ORDER_LOOKUP",
      "initialData": { "store_region": "IN-WEST" }
    },
    "recipients": [
      { "phone": "+919876543210", "name": "Aarav Mehta", "variables": { "order_id": "ORD-88412" } },
      { "phone": "+919811223344", "name": "Priya Nair", "variables": { "order_id": "ORD-88499" } }
    ],
    "externalContext": { "sourceSystem": "shopify-erp", "batchId": "BATCH-WA-09" },
    "targetWebhookIds": ["675a1000aa11223344556601"],
    "webhookTargets": [
      { "name": "ERP Fulfillment", "url": "https://erp.acmeretail.com/hooks/flow-submit" }
    ]
  }'

# 2. Fetch WhatsApp Flow Form dispatches, nfm_reply submissions, responseRate & webhookDeliveries
curl -X GET "https://api.notifyiq.app/api/messages/campaigns/675a9f990011223344556677/flow-submissions" \\
  -H "x-api-key: nq_live_7b31c90a48d2f0e91a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d"`}
          </pre>
        </div>
      </section>

      {/* 6. Behind the Scenes */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          6. Behind the Scenes: Queue Rate Limits &amp; Step Webhook Fan-Out
        </h2>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-4 text-xs leading-relaxed">
          <ul className="space-y-2 list-disc list-inside text-slate-600 dark:text-slate-400">
            <li>
              <strong className="text-slate-900 dark:text-slate-200">BullMQ &amp; 80 msgs/sec Token Bucket:</strong> Campaign jobs fan out through Redis queues using a Lua token bucket enforcing Meta Cloud API&apos;s 80 requests/sec limit.
            </li>
            <li>
              <strong className="text-slate-900 dark:text-slate-200">Inbound Button, Text &amp; <code className="font-mono">nfm_reply</code> Progression:</strong> <code className="font-mono">InboundMessageListener</code> routes text/button replies into active <code className="font-mono">CampaignFlowSession</code> records and routes WhatsApp Flow Form <code className="font-mono">nfm_reply</code> submissions through <code className="font-mono">WhatsappFlowsService</code>—automatically updating <code className="font-mono">Campaign.repliedCount</code>, <code className="font-mono">flowCompletedCount</code>, and <code className="font-mono">webhookDeliverySummary</code>, emitting <code className="font-mono">campaign:progress</code>, and optionally invoking <code className="font-mono">FlowExecutionEngine</code> when <code className="font-mono">triggerAutomationFlowId</code> is set.
            </li>
            <li>
              <strong className="text-slate-900 dark:text-slate-200">Multi-App Webhook Fan-Out:</strong> At session start, step replies, API lookups, and WhatsApp Flow dispatch/submission, <code className="font-mono">OutboundWebhookDispatcher</code> transmits HMAC-SHA256 signed events (<code className="font-mono">whatsapp_flow.dispatched</code>, <code className="font-mono">whatsapp_flow.submitted</code>, <code className="font-mono">campaign.flow_started</code>, <code className="font-mono">campaign.flow_step</code>, <code className="font-mono">campaign.flow_completed</code>, <code className="font-mono">flow.api_completed</code>) and persists delivery statuses onto both session/submission records and campaign <code className="font-mono">webhookDeliverySummary</code>.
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
            <div className="font-semibold text-slate-900 dark:text-slate-200">Should I query <code className="font-mono">/api/campaign-flows/sessions</code> or <code className="font-mono">/api/messages/campaigns/sessions</code>?</div>
            <p className="text-slate-600 dark:text-slate-400">
              Always use <code className="font-mono text-emerald-400">GET /api/messages/campaigns/sessions</code> (or <code className="font-mono text-emerald-400">GET /api/messages/campaigns/:campaignId/sessions</code>) with an authenticated JWT or API Key possessing the <code className="font-mono">read</code> (or <code className="font-mono">all</code>) scope.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/40 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-200">Can I send broadcasts to customers who have not opted in?</div>
            <p className="text-slate-600 dark:text-slate-400">
              No. NotifyIQ requires DPDP-compliant opt-in consent (<code className="font-mono">consentGiven === true</code> and <code className="font-mono">optedOut !== true</code>). Contacts who reply STOP are automatically excluded.
            </p>
          </div>
        </div>
      </section>

      {/* Pagination Footer */}
      <DocsPagination currentHref="/docs/campaigns" />
    </article>
  );
}
