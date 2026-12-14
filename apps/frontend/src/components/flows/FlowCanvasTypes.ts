import type { FlowNodeContract as FlowNode } from '@notifyiq/schemas';

export interface InteractiveButtonItem {
  id: string;
  title: string;
}

export interface InteractiveListRow {
  id: string;
  title: string;
  description?: string;
}

export interface InteractiveListSection {
  id: string;
  title: string;
  rows: InteractiveListRow[];
}

export interface FlowBlueprint {
  id: string;
  title: string;
  category: string;
  accentColor: string;
  description: string;
  steps: string[];
  flowName: string;
  flowDescription: string;
  nodes: FlowNode[];
  edges: Array<{
    id: string;
    source: string;
    sourceHandle?: string;
    target: string;
    targetHandle?: string;
    label?: string;
  }>;
}

export const NODE_TYPES = [
  { type: 'trigger', label: 'Flow Start', color: '#0f766e', description: 'Keyword, Regex, Template or API Trigger' },
  { type: 'send_message', label: 'Message', color: '#0d9488', description: 'Text, Interactive Buttons or List Menu' },
  { type: 'condition', label: 'Condition', color: '#6366f1', description: 'True / False Router & Variable Check' },
  { type: 'api_call', label: 'API Call', color: '#0ea5e9', description: 'Fetch Order / Product Data via HTTP' },
  { type: 'http_request', label: 'HTTP Request', color: '#0284c7', description: 'External REST Call with Auth & Mapping' },
  { type: 'send_whatsapp_flow', label: 'Send WA Flow', color: '#10b981', description: 'Native Interactive WhatsApp Form' },
  { type: 'ai_respond', label: 'AI Respond', color: '#8b5cf6', description: 'Google Gemini Auto-Reply & RAG' },
  { type: 'webhook_dispatch', label: 'Webhook Dispatch', color: '#ec4899', description: 'Transmit Data to Subscribed Apps' },
  { type: 'action', label: 'Action', color: '#f59e0b', description: 'Tag Contact / Set Variable / CRM' },
  { type: 'human_handoff', label: 'Human Handoff', color: '#ef4444', description: 'Escalate to Live Inbox Agent' },
] as const;

export function getNodeColor(type: string): string {
  const found = NODE_TYPES.find((n) => n.type === type);
  return found ? found.color : '#64748b';
}

export function makeHandleId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const FLOW_BLUEPRINTS: FlowBlueprint[] = [
  {
    id: 'it-services-interactive-chatbot',
    title: 'IT Services Interactive Chatbot (Buttons + List)',
    category: 'Chatbot · Buttons & List Menu',
    accentColor: '#0f766e',
    description:
      'Visual multi-branch WhatsApp chatbot with keyword/regex Flow Start, Welcome quick-reply buttons, interactive Service Menu list, service detail branch, and team handoff.',
    steps: ['Flow Start', 'Welcome Buttons', 'IT Services List', 'Service Details & Delay'],
    flowName: 'IT Services Interactive Chatbot',
    flowDescription:
      'Interactive WhatsApp Flow Start -> Quick Reply Buttons -> Service Options List -> Detailed Branch & Team Handoff.',
    nodes: [
      {
        id: '100',
        type: 'trigger',
        position: { x: 40, y: 80 },
        data: {
          label: 'Flow Start',
          triggerType: 'keyword',
          keywords: ['hi', 'hello', 'services', 'it'],
          regex: '^(hi|hello|services|help)',
          caseSensitiveRegex: false,
          triggerTemplateName: '',
        },
      },
      {
        id: '101',
        type: 'send_message',
        position: { x: 420, y: 60 },
        data: {
          label: 'Welcome Message',
          aiKeywords: ['greeting', 'assist'],
          messageText:
            '👋 Welcome to [Your Brand Name] IT Services! How can we assist you today?',
          buttons: [
            { id: 'btn_choose_service', title: 'Choose Service' },
            { id: 'btn_talk_team', title: 'Talk to Team' },
          ],
          delaySeconds: 0,
          timeoutEnabled: false,
        },
      },
      {
        id: '102',
        type: 'send_message',
        position: { x: 820, y: 20 },
        data: {
          label: 'Our IT Services Menu',
          aiKeywords: ['catalog', 'options'],
          headerText: 'Our IT Services',
          messageText:
            'Select a service to view more details or book a call with our IT team.',
          footerText: 'Powered by [Your Brand Name]',
          listButtonText: 'View Services',
          listSections: [
            {
              id: 'sec_it_options',
              title: 'IT Service Options',
              rows: [
                {
                  id: 'list_it_support',
                  title: 'IT Support',
                  description: 'Technical help & troubleshooting',
                },
                {
                  id: 'list_web_app',
                  title: 'Website/App Dev',
                  description: 'Custom web & mobile apps',
                },
              ],
            },
          ],
          delaySeconds: 0,
          timeoutEnabled: false,
        },
      },
      {
        id: '103',
        type: 'send_message',
        position: { x: 1220, y: 10 },
        data: {
          label: 'Website & App Details',
          aiKeywords: [],
          messageText:
            '🌐 Website & App Development\n\nBuild modern, responsive websites and mobile apps tailored to your business growth.',
          buttons: [
            { id: 'btn_continue', title: 'Continue' },
            { id: 'btn_back', title: 'Back to services' },
          ],
          delaySeconds: 2,
          timeoutEnabled: false,
          timeoutSeconds: 300,
        },
      },
      {
        id: '104',
        type: 'human_handoff',
        position: { x: 1220, y: 610 },
        data: {
          label: 'Talk to Team',
          reason: 'Customer requested live IT team consultation',
        },
      },
    ],
    edges: [
      { id: 'e100-101', source: '100', sourceHandle: 'start', target: '101' },
      {
        id: 'e101-102',
        source: '101',
        sourceHandle: 'btn_choose_service',
        target: '102',
        label: 'Choose Service',
      },
      {
        id: 'e101-104',
        source: '101',
        sourceHandle: 'btn_talk_team',
        target: '104',
        label: 'Talk to Team',
      },
      {
        id: 'e102-103',
        source: '102',
        sourceHandle: 'list_web_app',
        target: '103',
        label: 'Website/App Dev',
      },
      {
        id: 'e102-104',
        source: '102',
        sourceHandle: 'list_it_support',
        target: '104',
        label: 'IT Support',
      },
    ],
  },
  {
    id: 'order-lookup-tracking',
    title: 'Order Lookup & Live Tracking Reply',
    category: 'E-Commerce · API + Routing',
    accentColor: '#0ea5e9',
    description:
      'Accepts an orderId via external API trigger, fetches live order status from your store API, routes by HTTP 200 status, replies on WhatsApp with {{api.order_status}}, and syncs to your CRM webhook.',
    steps: ['API Trigger', 'GET Order Details', 'HTTP 200 Check', 'WhatsApp Reply', 'CRM Webhook'],
    flowName: 'Order Lookup & Live Tracking Reply',
    flowDescription:
      'API-triggered order status lookup, conditional routing, WhatsApp tracking reply, and CRM webhook sync.',
    nodes: [
      {
        id: '101',
        type: 'trigger',
        data: { label: 'External Order API Trigger', triggerType: 'api_trigger' },
        position: { x: 40, y: 120 },
      },
      {
        id: '102',
        type: 'api_call',
        data: {
          label: 'GET Order Details',
          method: 'GET',
          url: 'https://api.example.com/v1/orders/{{trigger.orderId}}',
          authType: 'bearer',
          authToken: '',
          headers: { Accept: 'application/json' },
          queryParams: { include: 'tracking' },
          body: '',
          timeoutMs: 6000,
          responseMapping: {
            order_id: 'data.id',
            order_status: 'data.status',
            tracking_url: 'data.trackingUrl',
            eta: 'data.eta',
          },
          saveResponseAs: 'api',
          continueOnError: true,
        },
        position: { x: 370, y: 120 },
      },
      {
        id: '103',
        type: 'condition',
        data: {
          label: 'Order Found (HTTP 200)?',
          conditionType: 'api_status',
          operator: 'equals',
          value: '200',
        },
        position: { x: 700, y: 120 },
      },
      {
        id: '104',
        type: 'send_message',
        data: {
          label: 'Send Live Tracking Reply',
          messageText:
            'Hi {{contact.name}}, your order *{{api.order_id}}* is currently *{{api.order_status}}*.\nTrack live: {{api.tracking_url}}\nEstimated delivery: {{api.eta}}',
        },
        position: { x: 1050, y: 20 },
      },
      {
        id: '105',
        type: 'webhook_dispatch',
        data: {
          label: 'CRM Order Sync',
          webhookEvent: 'flow.api_completed',
          targetWebhookIds: [],
          externalWebhookUrls: [],
          webhookPayload: JSON.stringify(
            {
              phone: '{{contact.phone}}',
              orderId: '{{api.order_id}}',
              orderStatus: '{{api.order_status}}',
              trackingUrl: '{{api.tracking_url}}',
            },
            null,
            2,
          ),
        },
        position: { x: 1430, y: 20 },
      },
      {
        id: '106',
        type: 'send_message',
        data: {
          label: 'Order Not Found Reply',
          messageText:
            'Hi {{contact.name}}, we could not locate order {{trigger.orderId}} automatically. Connecting you to support now.',
        },
        position: { x: 1050, y: 310 },
      },
      {
        id: '107',
        type: 'human_handoff',
        data: {
          label: 'Escalate Missing Order',
          reason: 'Order lookup returned non-200 status',
        },
        position: { x: 1430, y: 310 },
      },
    ],
    edges: [
      { id: 'e101-102', source: '101', sourceHandle: 'start', target: '102' },
      { id: 'e102-103', source: '102', sourceHandle: 'success', target: '103' },
      { id: 'e103-104', source: '103', sourceHandle: 'true', target: '104', label: 'true' },
      { id: 'e104-105', source: '104', sourceHandle: 'default', target: '105' },
      { id: 'e103-106', source: '103', sourceHandle: 'false', target: '106', label: 'false' },
      { id: 'e106-107', source: '106', sourceHandle: 'default', target: '107' },
    ],
  },
  {
    id: 'product-catalog-availability',
    title: 'Product Catalog & Availability Flow',
    category: 'Retail · Keyword + Catalog API',
    accentColor: '#10b981',
    description:
      'Triggers when a customer asks about price or stock, queries your product catalog API, formats price & inventory into a WhatsApp reply, and notifies your analytics/CRM app.',
    steps: ['Keyword Trigger', 'GET Product Listings', 'Send Price & Stock', 'Webhook Sync'],
    flowName: 'Product Catalog & Availability Flow',
    flowDescription:
      'Keyword-triggered live catalog query with automated WhatsApp availability reply and webhook logging.',
    nodes: [
      {
        id: '201',
        type: 'trigger',
        data: {
          label: 'Catalog / Price Keyword',
          triggerType: 'keyword',
          keywords: ['catalog', 'product', 'price', 'stock', 'availability'],
        },
        position: { x: 40, y: 120 },
      },
      {
        id: '202',
        type: 'api_call',
        data: {
          label: 'GET Product Listings',
          method: 'GET',
          url: 'https://api.example.com/v1/products',
          authType: 'api_key',
          apiKeyHeader: 'x-api-key',
          apiKeyValue: '',
          headers: { Accept: 'application/json' },
          queryParams: { query: '{{message.body}}', in_stock: 'true' },
          body: '',
          timeoutMs: 6000,
          responseMapping: {
            product_name: 'data.items[0].name',
            product_price: 'data.items[0].price',
            stock_count: 'data.items[0].stock',
            product_url: 'data.items[0].url',
          },
          saveResponseAs: 'api',
          continueOnError: true,
        },
        position: { x: 420, y: 120 },
      },
      {
        id: '203',
        type: 'send_message',
        data: {
          label: 'Send Product & Stock Details',
          messageText:
            'Hi {{contact.name}}! Here is our top match:\n*{{api.product_name}}*\nPrice: ${{api.product_price}} ({{api.stock_count}} in stock)\nView item: {{api.product_url}}',
        },
        position: { x: 780, y: 120 },
      },
      {
        id: '204',
        type: 'webhook_dispatch',
        data: {
          label: 'Log Product Inquiry',
          webhookEvent: 'flow.executed',
          targetWebhookIds: [],
          externalWebhookUrls: [],
          webhookPayload: JSON.stringify(
            {
              phone: '{{contact.phone}}',
              customerName: '{{contact.name}}',
              query: '{{message.body}}',
              matchedProduct: '{{api.product_name}}',
              price: '{{api.product_price}}',
            },
            null,
            2,
          ),
        },
        position: { x: 1160, y: 120 },
      },
    ],
    edges: [
      { id: 'e201-202', source: '201', sourceHandle: 'start', target: '202' },
      { id: 'e202-203', source: '202', sourceHandle: 'success', target: '203' },
      { id: 'e203-204', source: '203', sourceHandle: 'default', target: '204' },
    ],
  },
  {
    id: 'authenticated-webhook-fanout',
    title: 'Authenticated Webhook -> Multi-App Fan-Out',
    category: 'CRM / ERP · POST + Multi-App',
    accentColor: '#ec4899',
    description:
      'Receives an API trigger, calls an authenticated POST enrichment endpoint, maps customer tier & record ID, and fans out signed HMAC payloads to multiple subscribed applications.',
    steps: ['API Trigger', 'POST Enrichment API', 'Multi-App Webhook Dispatch'],
    flowName: 'Authenticated Webhook -> Multi-App Fan-Out',
    flowDescription:
      'Authenticated REST enrichment followed by multi-application signed outbound webhook fan-out.',
    nodes: [
      {
        id: '301',
        type: 'trigger',
        data: { label: 'Authenticated API Trigger', triggerType: 'api_trigger' },
        position: { x: 40, y: 120 },
      },
      {
        id: '302',
        type: 'api_call',
        data: {
          label: 'POST Customer Enrichment',
          method: 'POST',
          url: 'https://api.example.com/v1/customers/enrich',
          authType: 'bearer',
          authToken: '',
          headers: { 'Content-Type': 'application/json' },
          queryParams: {},
          body: JSON.stringify(
            {
              phone: '{{contact.phone}}',
              customerId: '{{vars.customerId}}',
              orderId: '{{vars.orderId}}',
            },
            null,
            2,
          ),
          timeoutMs: 7000,
          responseMapping: {
            crm_record_id: 'data.recordId',
            customer_tier: 'data.tier',
            lifetime_value: 'data.ltv',
          },
          saveResponseAs: 'api',
          continueOnError: true,
        },
        position: { x: 420, y: 120 },
      },
      {
        id: '303',
        type: 'webhook_dispatch',
        data: {
          label: 'Multi-App Signed Fan-Out',
          webhookEvent: 'flow.executed',
          targetWebhookIds: [],
          externalWebhookUrls: [],
          webhookPayload: JSON.stringify(
            {
              crmRecordId: '{{api.crm_record_id}}',
              tier: '{{api.customer_tier}}',
              ltv: '{{api.lifetime_value}}',
              phone: '{{contact.phone}}',
            },
            null,
            2,
          ),
        },
        position: { x: 780, y: 120 },
      },
    ],
    edges: [
      { id: 'e301-302', source: '301', sourceHandle: 'start', target: '302' },
      { id: 'e302-303', source: '302', sourceHandle: 'success', target: '303' },
    ],
  },
];
