import React from 'react';
import Link from 'next/link';
import { MockupCard } from '@/components/docs/MockupCard';
import { DocsPagination } from '@/components/docs/DocsPagination';

export const metadata = {
  title: 'Outbound Webhooks, Multi-App Fan-Out & Security | NotifyIQ Documentation',
  description:
    'Stream real-time WhatsApp, WhatsApp Flow Forms, Visual Flow, and Campaign Flow events across multiple subscribed applications with HMAC-SHA256 signature verification and SSRF protection.',
};

export default function WebhooksDocPage() {
  return (
    <article className="space-y-10">
      {/* Header & Breadcrumb */}
      <div className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-6">
        <nav className="flex items-center gap-2 text-xs text-slate-500 font-mono">
          <Link href="/docs" className="hover:text-emerald-600 dark:hover:text-emerald-400">Docs</Link>
          <span>/</span>
          <span className="text-slate-500 dark:text-slate-400">Platform Administration</span>
          <span>/</span>
          <span className="text-emerald-400 font-medium">Outbound Webhooks</span>
        </nav>
        <h1 className="text-3xl font-extrabold text-slate-950 dark:text-white tracking-tight">
          Outbound Webhooks, Multi-App Fan-Out &amp; Security
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          The event streaming pipeline. Bridge NotifyIQ with multiple external backends, CRMs, ERPs, and analytics services simultaneously. Subscribe to 18 granular WhatsApp, AI, Visual Flow, WhatsApp Flow Form, and Campaign Flow events with cryptographically verifiable HMAC-SHA256 signatures.
        </p>
      </div>

      {/* 1. Purpose */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          1. Purpose of the Page
        </h2>
        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          Outbound Webhooks enable real-time synchronization between NotifyIQ and any number of downstream applications. Whenever an inbound message arrives, a Flow executes an external <code className="text-emerald-400 font-mono text-xs">api_call</code> lookup, or a Campaign Flow advances through steps, <code className="text-slate-300 font-mono text-xs">OutboundWebhookDispatcher</code> signs and fans out HTTP <code className="font-mono text-xs">POST</code> payloads in parallel across all subscribed endpoints, explicit <code className="text-emerald-400 font-mono text-xs">targetWebhookIds</code>, and ad-hoc <code className="text-emerald-400 font-mono text-xs">externalWebhookUrls</code>.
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
            <p className="text-slate-600 dark:text-slate-400">Verifies <code className="font-mono">X-NotifyIQ-Signature-256</code> headers and consumes step/completion payloads in downstream services.</p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1.5">
            <span className="font-bold text-slate-900 dark:text-slate-100">CRM &amp; ERP Architects</span>
            <p className="text-slate-600 dark:text-slate-400">Routes Flow API results and Campaign responses simultaneously to Zoho CRM, order management systems, and BI tools.</p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1.5">
            <span className="font-bold text-slate-900 dark:text-slate-100">Operations &amp; Security Leads</span>
            <p className="text-slate-600 dark:text-slate-400">Audits per-endpoint delivery status codes, round-trip latency, failure counters, and rotates HMAC signing secrets.</p>
          </div>
        </div>
      </section>

      {/* Interactive Visual Preview */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          Interactive Visual Preview
        </h2>
        <MockupCard title="WebhooksPage.tsx • /settings/webhooks" badge="HMAC-SHA256 Signed" subtitle="18 Event Types & Multi-App Fan-Out">
          <div className="space-y-4">
            {/* Header Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800/80 pb-3 text-xs">
              <div>
                <div className="font-bold text-slate-900 dark:text-white text-sm">Configured Webhook Subscriptions</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">SSRF-validated HTTPS endpoints • 10s delivery timeout • Auto-disable at 50 failures</div>
              </div>
              <span className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-bold text-xs cursor-pointer shadow-lg shadow-emerald-500/20">
                + Register New Webhook
              </span>
            </div>

            {/* Configured Webhook Cards (Multi-App) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <span>App 1: Order ERP Pipeline</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[10px] font-mono border border-emerald-500/20">
                        Active
                      </span>
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 font-mono text-[11px] truncate">
                      https://erp.acme-retail.com/hooks/notifyiq
                    </div>
                  </div>
                  <span className="px-2 py-1 rounded bg-slate-800 text-slate-300 font-mono text-[10px]">Test Ping</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 text-[10px] font-mono border border-indigo-500/30">whatsapp_flow.submitted</span>
                  <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-mono border border-sky-500/30">flow.api_completed</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-mono border border-emerald-500/30">campaign.flow_completed</span>
                </div>
                <div className="pt-1 text-[11px] text-slate-400 flex items-center justify-between">
                  <span>Last Delivery: <strong className="text-emerald-400">200 OK</strong> (118ms)</span>
                  <span className="font-mono text-[10px]">Failures: 0</span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <span>App 2: CRM &amp; BI Warehouse</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[10px] font-mono border border-emerald-500/20">
                        Active
                      </span>
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 font-mono text-[11px] truncate">
                      https://crm.acme-retail.com/api/whatsapp-events
                    </div>
                  </div>
                  <span className="px-2 py-1 rounded bg-slate-800 text-slate-300 font-mono text-[10px]">Test Ping</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-mono border border-emerald-500/30">campaign.flow_started</span>
                  <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 text-[10px] font-mono border border-cyan-500/30">campaign.flow_step</span>
                  <span className="px-2 py-0.5 rounded bg-orange-500/15 text-orange-300 text-[10px] font-mono border border-orange-500/30">lead.status_changed</span>
                </div>
                <div className="pt-1 text-[11px] text-slate-400 flex items-center justify-between">
                  <span>Last Delivery: <strong className="text-emerald-400">200 OK</strong> (94ms)</span>
                  <span className="font-mono text-[10px]">Failures: 0</span>
                </div>
              </div>
            </div>
          </div>
        </MockupCard>
      </section>

      {/* 3. Step-by-Step Guide & API Management */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          3. Registering &amp; Managing Outbound Webhooks
        </h2>
        <ol className="space-y-3 list-decimal list-inside text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          <li className="pl-2">
            <strong className="text-slate-900 dark:text-white">Prepare a Public HTTPS Endpoint:</strong> Ensure your receiving URL is publicly routable. NotifyIQ&apos;s SSRF validator blocks loopback (<code className="font-mono text-xs">localhost</code>, <code className="font-mono text-xs">127.0.0.1</code>), link-local/cloud metadata (<code className="font-mono text-xs">169.254.169.254</code>), and private RFC1918 networks.
          </li>
          <li className="pl-2">
            <strong className="text-slate-900 dark:text-white">Register via UI or API:</strong> Register in <strong className="text-slate-900 dark:text-white">Settings → Webhooks</strong> or call <code className="text-emerald-400 font-mono text-xs">POST /api/webhooks</code> (requires <code className="font-mono text-xs">webhook</code> or <code className="font-mono text-xs">all</code> API key scope; <code className="font-mono text-xs">GET /api/webhooks*</code> accepts <code className="font-mono text-xs">webhook</code> or <code className="font-mono text-xs">read</code>).
          </li>
          <li className="pl-2">
            <strong className="text-slate-900 dark:text-white">Store the Signing Secret Once:</strong> NotifyIQ returns the plaintext signing secret once upon creation and stores it encrypted at rest with AES-256-GCM.
          </li>
          <li className="pl-2">
            <strong className="text-slate-900 dark:text-white">Subscribe or Target Multiple Apps:</strong> Subscribe endpoints globally to specific events (or <code className="font-mono text-xs">[&apos;*&apos;]</code>), and optionally override/fan out per Flow or Campaign using <code className="text-emerald-400 font-mono text-xs">targetWebhookIds</code> and <code className="text-emerald-400 font-mono text-xs">externalWebhookUrls</code>.
          </li>
        </ol>
      </section>

      {/* 4. Complete Event Types Table */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          4. Supported Platform Event Types (<code className="font-mono text-sm text-emerald-400">VALID_EVENT_TYPES</code>)
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse border border-slate-200 dark:border-slate-800 rounded-xl">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-800">
                <th className="p-3">Event Key</th>
                <th className="p-3">Category</th>
                <th className="p-3">Trigger Condition</th>
                <th className="p-3">Key Payload Fields (<code className="font-mono">data</code>)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-slate-600 dark:text-slate-400">
              <tr>
                <td className="p-3 font-semibold text-emerald-400 font-mono">message.inbound</td>
                <td className="p-3">Messaging</td>
                <td className="p-3">Customer sends text or media to your WhatsApp number.</td>
                <td className="p-3 font-mono">messageId, from, body, type</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-cyan-400 font-mono">message.status</td>
                <td className="p-3">Messaging</td>
                <td className="p-3">Meta reports sent, delivered, read, or failed status.</td>
                <td className="p-3 font-mono">wamid, status, recipient</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-purple-400 font-mono">ai.replied</td>
                <td className="p-3">AI &amp; Automation</td>
                <td className="p-3">Gemini RAG bot sends an automated reply.</td>
                <td className="p-3 font-mono">conversationId, answer, confidenceScore</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-pink-400 font-mono">sentiment.analyzed</td>
                <td className="p-3">AI &amp; Automation</td>
                <td className="p-3">Message sentiment classified (positive/neutral/negative/urgent).</td>
                <td className="p-3 font-mono">conversationId, sentiment</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-amber-400 font-mono">human.handover</td>
                <td className="p-3">AI &amp; Automation</td>
                <td className="p-3">Conversation escalated from bot to live agent.</td>
                <td className="p-3 font-mono">conversationId, reason</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-indigo-400 font-mono">flow.executed</td>
                <td className="p-3">Visual Flows</td>
                <td className="p-3">Visual Flow completes execution (or hits <code className="font-mono">webhook_dispatch</code>).</td>
                <td className="p-3 font-mono">executionId, flowId, flowName, triggeredBy, nodesExecuted, variables, apiResponses</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-sky-400 font-mono">flow.api_completed</td>
                <td className="p-3">Visual Flows</td>
                <td className="p-3">An <code className="font-mono">api_call</code> / <code className="font-mono">http_request</code> node or campaign API step finishes.</td>
                <td className="p-3 font-mono">executionId, flowId, nodeId, method, url, statusCode, ok, mappedVariables</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-emerald-400 font-mono">whatsapp_flow.dispatched</td>
                <td className="p-3">WhatsApp Flow Forms</td>
                <td className="p-3">An interactive or template WhatsApp Flow Form is sent to a recipient.</td>
                <td className="p-3 font-mono">dispatchId, whatsappFlowId, flowName, metaFlowId, flowToken, dispatchType, campaignId, initialData, externalContext</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-indigo-300 font-mono">whatsapp_flow.submitted</td>
                <td className="p-3">WhatsApp Flow Forms</td>
                <td className="p-3">Recipient submits a WhatsApp Flow Form (<code className="font-mono">nfm_reply</code>).</td>
                <td className="p-3 font-mono">submissionId, whatsappFlowId, flowName, metaFlowId, flowToken, campaignId, contact, initialData, externalContext, responses, submittedAt</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-violet-300 font-mono">whatsapp_flow.status_changed</td>
                <td className="p-3">WhatsApp Flow Forms</td>
                <td className="p-3">Meta updates Flow lifecycle status (DRAFT, PUBLISHED, THROTTLED, BLOCKED).</td>
                <td className="p-3 font-mono">whatsappFlowId, metaFlowId, status</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-emerald-300 font-mono">campaign.flow_started</td>
                <td className="p-3">Campaign Flows</td>
                <td className="p-3">Conversational campaign session starts for a recipient.</td>
                <td className="p-3 font-mono">campaignId, campaignName, flowId, sessionId, contactPhone, stepId, externalContext</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-cyan-300 font-mono">campaign.flow_step</td>
                <td className="p-3">Campaign Flows</td>
                <td className="p-3">Recipient answers a step and campaign transitions / enriches via API.</td>
                <td className="p-3 font-mono">campaignId, sessionId, stepId, stepTitle, answer, answers, apiContext</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-teal-300 font-mono">campaign.flow_completed</td>
                <td className="p-3">Campaign Flows</td>
                <td className="p-3">Recipient completes final step of a campaign flow.</td>
                <td className="p-3 font-mono">campaignId, campaignName, flowId, sessionId, contactPhone, answers, externalContext, apiContext</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-orange-400 font-mono">lead.status_changed</td>
                <td className="p-3">CRM &amp; Contacts</td>
                <td className="p-3">Contact lead stage updated in Inbox or Flow <code className="font-mono">action</code> node.</td>
                <td className="p-3 font-mono">contactId, phone, fromStatus, toStatus</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-blue-400 font-mono">template.status_changed</td>
                <td className="p-3">Meta WABA</td>
                <td className="p-3">Meta approves, rejects, or pauses a template.</td>
                <td className="p-3 font-mono">templateName, status, reason</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-teal-400 font-mono">account.quality_changed</td>
                <td className="p-3">Meta WABA</td>
                <td className="p-3">Phone quality rating changes (Green / Yellow / Red).</td>
                <td className="p-3 font-mono">phoneNumberId, qualityRating</td>
              </tr>
              <tr>
                <td className="p-3 font-semibold text-lime-400 font-mono">compliance.opt_in / opt_out</td>
                <td className="p-3">DPDP Compliance</td>
                <td className="p-3">Customer grants consent or replies STOP to opt out.</td>
                <td className="p-3 font-mono">contactId, phone, optedOut</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. Payload Envelope & HMAC-SHA256 Verification */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          5. Payload Envelope &amp; HMAC-SHA256 Signature Verification
        </h2>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 shadow-xs border border-slate-200 dark:border-slate-800 space-y-4 text-xs leading-relaxed">
          <p className="text-slate-700 dark:text-slate-300">
            Every outbound webhook delivery includes the headers <code className="text-emerald-400 font-mono">X-NotifyIQ-Event</code>, <code className="text-emerald-400 font-mono">X-NotifyIQ-Signature-256</code> (formatted as <code className="font-mono text-slate-300">sha256=&lt;hex&gt;</code>), and <code className="font-mono text-slate-300">User-Agent: NotifyIQ-Webhooks/1.0</code>. Always compute the HMAC-SHA256 digest against the <strong>raw unparsed UTF-8 JSON body</strong> using <code className="font-mono text-slate-300">crypto.timingSafeEqual</code>.
          </p>

          <div className="font-semibold text-slate-900 dark:text-white">Example Multi-App <code className="font-mono text-emerald-400">whatsapp_flow.submitted</code> &amp; <code className="font-mono text-cyan-400">campaign.flow_completed</code> Envelopes</div>
          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-emerald-300 overflow-x-auto leading-normal">
{`{
  "event": "whatsapp_flow.submitted",
  "workspaceId": "675001aa9c2e4b0012ab34cd",
  "timestamp": "2026-12-09T09:42:18.120Z",
  "version": "1",
  "data": {
    "submissionId": "675c1100aa11223344559901",
    "whatsappFlowId": "675b2c10a8e1d20012345679",
    "flowName": "Product Catalog & Instant Order Form",
    "metaFlowId": "981234567890123",
    "flowToken": "niq_a1b2c3d4e5f60718293a4b5c",
    "campaignId": "675c9f990011223344556677",
    "contact": { "id": "675011...", "phone": "+919876543210", "name": "Aarav Mehta" },
    "initialData": { "customer_tier": "vip", "default_category": "audio" },
    "externalContext": { "source": "erp_campaign", "warehouse": "BLR-1" },
    "responses": { "selected_sku": "SKU-EARBUDS-PRO", "quantity": "2", "delivery_slot": "evening" },
    "submittedAt": "2026-12-09T09:42:17.980Z"
  }
}`}
          </pre>
          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-cyan-300 overflow-x-auto leading-normal">
{`{
  "event": "campaign.flow_completed",
  "workspaceId": "675001aa9c2e4b0012ab34cd",
  "timestamp": "2026-12-07T11:15:42.310Z",
  "version": "1",
  "data": {
    "campaignId": "675a9f990011223344556677",
    "campaignName": "Post-Delivery Feedback & Upsell",
    "flowId": "675a9f21c8e1d20012345678",
    "sessionId": "675aa1020011223344556688",
    "contactPhone": "+919876543210",
    "contactName": "Aarav Mehta",
    "stepId": "step_confirm",
    "stepTitle": "Confirm Satisfaction",
    "answer": "5 - Loved it",
    "answers": {
      "step_rating": "5 - Loved it",
      "step_reorder": "Yes, send catalog"
    },
    "externalContext": { "orderId": "ORD-88412", "tier": "vip" },
    "apiContext": {
      "orderTotal": "INR 4,499",
      "loyaltyPoints": 320
    }
  }
}`}
          </pre>

          <div className="font-semibold text-slate-900 dark:text-white">Node.js / Express Receiver with Raw-Body HMAC Verification</div>
          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-emerald-300 overflow-x-auto leading-normal">
{`import crypto from 'crypto';
import express from 'express';

const app = express();

function verifyNotifyIQSignature(rawBodyBuffer, signatureHeader, secret) {
  if (!signatureHeader || !rawBodyBuffer) return false;

  const expected =
    'sha256=' +
    crypto.createHmac('sha256', secret).update(rawBodyBuffer).digest('hex');

  const sigBuf = Buffer.from(String(signatureHeader));
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;

  return crypto.timingSafeEqual(sigBuf, expBuf);
}

app.post(
  '/hooks/notifyiq',
  express.raw({ type: 'application/json' }),
  (req, res) => {
    const signature = req.headers['x-notifyiq-signature-256'];
    const event = req.headers['x-notifyiq-event'];

    if (!verifyNotifyIQSignature(req.body, signature, process.env.NOTIFYIQ_WEBHOOK_SECRET)) {
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }

    const payload = JSON.parse(req.body.toString('utf8'));
    if (event === 'whatsapp_flow.submitted') {
      // Create order / reserve inventory from payload.data.responses & externalContext
    } else if (event === 'whatsapp_flow.dispatched') {
      // Log outbound form dispatch telemetry in analytics
    } else if (event === 'flow.api_completed') {
      // Sync order lookup telemetry to ERP
    } else if (event === 'campaign.flow_step' || event === 'campaign.flow_completed') {
      // Update CRM deal stage & BI analytics
    }

    return res.status(200).json({ received: true });
  },
);`}
          </pre>
        </div>
      </section>

      {/* 6. Common Errors & FAQs */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          6. Common Errors &amp; FAQs
        </h2>
        <div className="space-y-3 text-xs">
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/40 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-200">How does NotifyIQ deliver events to multiple applications at once?</div>
            <p className="text-slate-600 dark:text-slate-400">
              Register one webhook per external application (e.g., Order ERP, Zoho/HubSpot CRM, Analytics Warehouse) via <code className="font-mono">POST /api/webhooks</code>. Each endpoint receives parallel signed deliveries with its own independent secret, delivery metrics, and failure counter. Visual Flows, WhatsApp Flow Forms (<code className="font-mono">followUpConfig</code> + dispatch targets), and Campaigns can also attach explicit <code className="font-mono">targetWebhookIds</code>, <code className="font-mono">externalWebhookUrls</code>, and named <code className="font-mono">webhookTargets</code>.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900/40 shadow-xs border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-200">Why was my webhook rejected or auto-disabled?</div>
            <p className="text-slate-600 dark:text-slate-400">
              URLs targeting localhost, private IP ranges, or cloud metadata IPs are blocked by SSRF validation. Active endpoints that fail 50 consecutive deliveries (timeouts over 10s or non-2xx responses) are automatically marked <code className="font-mono">isActive: false</code>.
            </p>
          </div>
        </div>
      </section>

      {/* Pagination Footer */}
      <DocsPagination currentHref="/docs/webhooks" />
    </article>
  );
}
