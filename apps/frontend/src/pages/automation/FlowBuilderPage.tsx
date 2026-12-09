import { useEffect, useState, useRef, useMemo, type MouseEvent } from 'react';
import type { FlowNodeContract as FlowNode, FlowLayoutPayload as Flow } from '@notifyiq/schemas';
import { apiClient } from '../../lib/api/apiClient';
import { Icon } from '../../components/ui/Icon';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { EmptyState } from '../../components/ui/EmptyState';
import { toast, swal } from '../../lib/alerts';

const NODE_TYPES = [
  { type: 'trigger', label: 'Trigger', color: 'var(--sentiment-positive)', description: 'Inbound Webhook / Keyword / API Event' },
  { type: 'condition', label: 'Condition', color: 'var(--accent-light)', description: 'Router & Variable / Status / Sentiment' },
  { type: 'api_call', label: 'API Call', color: '#0ea5e9', description: 'Fetch Order / Product Data via HTTP' },
  { type: 'http_request', label: 'HTTP Request', color: '#0284c7', description: 'External REST Call with Auth & Mapping' },
  { type: 'send_message', label: 'Send Message', color: '#00a4bd', description: 'WhatsApp Outbound Message' },
  { type: 'send_whatsapp_flow', label: 'Send WA Flow', color: '#10b981', description: 'Interactive WhatsApp Form' },
  { type: 'ai_respond', label: 'AI Respond', color: '#8b5cf6', description: 'Google Gemini Auto-Reply & RAG' },
  { type: 'webhook_dispatch', label: 'Webhook Dispatch', color: '#ec4899', description: 'Transmit Data to Subscribed Apps' },
  { type: 'action', label: 'Action', color: '#f59e0b', description: 'Tag Contact / Set Variable / CRM' },
  { type: 'human_handoff', label: 'Human Handoff', color: 'var(--sentiment-urgent)', description: 'Escalate to Live Inbox Agent' },
];

interface WebhookOption {
  _id?: string;
  id?: string;
  description: string;
  url: string;
  isActive: boolean;
  events: string[];
}

interface ExtractedPathItem {
  path: string;
  suggestedKey: string;
  preview: string;
  type?: string;
}

interface TestApiCallResponse {
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  method?: string;
  url?: string;
  rawResponse: any;
  rawBody?: string;
  mappedVariables?: Record<string, any>;
  extractedPaths?: ExtractedPathItem[];
  error?: string;
}

interface FlowExecutionRecord {
  executionId?: string;
  status?: 'completed' | 'partial' | 'failed' | 'skipped';
  executed: boolean;
  reason?: string;
  flowId?: string;
  flowName?: string;
  triggeredBy?: 'inbound' | 'api' | 'simulation' | 'campaign';
  recipientPhone?: string;
  nodesExecuted?: string[];
  actionsTaken?: string[];
  variables?: Record<string, any>;
  apiResponses?: Array<{
    nodeId?: string;
    method: string;
    url: string;
    statusCode: number | null;
    ok: boolean;
    durationMs: number;
    latencyMs?: number;
    mappedVariables?: Record<string, any>;
    error?: string;
  }>;
  webhookDeliveries?: Array<{
    webhookId?: string;
    description?: string;
    url: string;
    event?: string;
    status: 'success' | 'failed';
    statusCode?: number | null;
    durationMs?: number;
    error?: string;
  }>;
  executionLog?: Array<{
    nodeId: string;
    type: string;
    label: string;
    status?: 'success' | 'failed' | 'timeout';
    durationMs?: number;
    detail?: string;
    output?: Record<string, any>;
  }>;
  startedAt?: string;
  completedAt?: string;
}

interface FlowBlueprint {
  id: string;
  title: string;
  category: string;
  accentColor: string;
  description: string;
  steps: string[];
  flowName: string;
  flowDescription: string;
  nodes: FlowNode[];
  edges: Array<{ id: string; source: string; target: string; label?: string }>;
}

const FLOW_BLUEPRINTS: FlowBlueprint[] = [
  {
    id: 'order-lookup-tracking',
    title: 'Order Lookup & Live Tracking Reply',
    category: 'E-Commerce · API + Routing',
    accentColor: '#0ea5e9',
    description:
      'Accepts an orderId via external API trigger, fetches live order status from your store API, routes by HTTP 200 status, replies on WhatsApp with {{api.order_status}}, and syncs to your CRM webhook.',
    steps: ['API Trigger', 'GET Order Details', 'HTTP 200 Check', 'WhatsApp Reply', 'CRM Webhook'],
    flowName: 'Order Lookup & Live Tracking Reply',
    flowDescription: 'API-triggered order status lookup, conditional routing, WhatsApp tracking reply, and CRM webhook sync.',
    nodes: [
      {
        id: '101',
        type: 'trigger',
        data: { label: 'External Order API Trigger', triggerType: 'api_trigger' },
        position: { x: 280, y: 30 },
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
        position: { x: 280, y: 155 },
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
        position: { x: 280, y: 285 },
      },
      {
        id: '104',
        type: 'send_message',
        data: {
          label: 'Send Live Tracking Reply',
          messageText:
            'Hi {{contact.name}}, your order *{{api.order_id}}* is currently *{{api.order_status}}*.\nTrack live: {{api.tracking_url}}\nEstimated delivery: {{api.eta}}',
        },
        position: { x: 90, y: 430 },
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
        position: { x: 90, y: 575 },
      },
      {
        id: '106',
        type: 'send_message',
        data: {
          label: 'Order Not Found Reply',
          messageText:
            'Hi {{contact.name}}, we could not locate order {{trigger.orderId}} automatically. Connecting you to support now.',
        },
        position: { x: 470, y: 430 },
      },
      {
        id: '107',
        type: 'human_handoff',
        data: {
          label: 'Escalate Missing Order',
          reason: 'Order lookup returned non-200 status',
        },
        position: { x: 470, y: 575 },
      },
    ],
    edges: [
      { id: 'e101-102', source: '101', target: '102' },
      { id: 'e102-103', source: '102', target: '103' },
      { id: 'e103-104', source: '103', target: '104', label: 'true' },
      { id: 'e104-105', source: '104', target: '105' },
      { id: 'e103-106', source: '103', target: '106', label: 'false' },
      { id: 'e106-107', source: '106', target: '107' },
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
    flowDescription: 'Keyword-triggered live catalog query with automated WhatsApp availability reply and webhook logging.',
    nodes: [
      {
        id: '201',
        type: 'trigger',
        data: {
          label: 'Catalog / Price Keyword',
          triggerType: 'keyword',
          keywords: ['catalog', 'product', 'price', 'stock', 'availability'],
        },
        position: { x: 280, y: 35 },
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
        position: { x: 280, y: 175 },
      },
      {
        id: '203',
        type: 'send_message',
        data: {
          label: 'Send Product & Stock Details',
          messageText:
            'Hi {{contact.name}}! Here is our top match:\n*{{api.product_name}}*\nPrice: ${{api.product_price}} ({{api.stock_count}} in stock)\nView item: {{api.product_url}}',
        },
        position: { x: 280, y: 325 },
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
        position: { x: 280, y: 475 },
      },
    ],
    edges: [
      { id: 'e201-202', source: '201', target: '202' },
      { id: 'e202-203', source: '202', target: '203' },
      { id: 'e203-204', source: '203', target: '204' },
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
    flowDescription: 'Authenticated REST enrichment followed by multi-application signed outbound webhook fan-out.',
    nodes: [
      {
        id: '301',
        type: 'trigger',
        data: { label: 'Authenticated API Trigger', triggerType: 'api_trigger' },
        position: { x: 280, y: 40 },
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
        position: { x: 280, y: 190 },
      },
      {
        id: '303',
        type: 'webhook_dispatch',
        data: {
          label: 'Multi-App Fan-Out Dispatch',
          webhookEvent: 'flow.api_completed',
          targetWebhookIds: [],
          externalWebhookUrls: ['https://crm.example.com/webhooks/notifyiq', 'https://analytics.example.com/events'],
          webhookPayload: JSON.stringify(
            {
              phone: '{{contact.phone}}',
              orderId: '{{vars.orderId}}',
              crmRecordId: '{{api.crm_record_id}}',
              tier: '{{api.customer_tier}}',
              ltv: '{{api.lifetime_value}}',
            },
            null,
            2,
          ),
        },
        position: { x: 280, y: 345 },
      },
    ],
    edges: [
      { id: 'e301-302', source: '301', target: '302' },
      { id: 'e302-303', source: '302', target: '303' },
    ],
  },
];

function extractJsonPathsClient(data: any, maxItems = 40): ExtractedPathItem[] {
  const results: ExtractedPathItem[] = [];
  if (data === null || data === undefined || typeof data !== 'object') return results;

  const visit = (val: any, path: string) => {
    if (results.length >= maxItems) return;
    if (val === null || val === undefined || typeof val !== 'object') {
      if (path) {
        const cleanKey = path
          .replace(/\[(\d+)\]/g, '_$1')
          .replace(/[^a-zA-Z0-9_]/g, '_')
          .replace(/^_+|_+$/g, '')
          .toLowerCase();
        const previewStr = typeof val === 'string' ? `"${val.slice(0, 42)}"` : String(val);
        results.push({
          path,
          suggestedKey: cleanKey || 'field',
          preview: previewStr,
        });
      }
      return;
    }

    if (Array.isArray(val)) {
      if (val.length === 0) {
        if (path) {
          results.push({
            path,
            suggestedKey: path.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase(),
            preview: '[]',
          });
        }
        return;
      }
      val.slice(0, 3).forEach((item, idx) => {
        visit(item, `${path}[${idx}]`);
      });
      return;
    }

    for (const [k, v] of Object.entries(val)) {
      if (results.length >= maxItems) break;
      const nextPath = path ? `${path}.${k}` : k;
      visit(v, nextPath);
    }
  };

  visit(data, '');
  return results;
}

function formatJsonValidity(raw: string): { valid: boolean; error?: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { valid: true };
  try {
    JSON.parse(trimmed);
    return { valid: true };
  } catch (err: any) {
    return { valid: false, error: err?.message || 'Invalid JSON' };
  }
}

interface KeyValueRow {
  id: string;
  key: string;
  value: string;
}

function KeyValueRowEditor({
  label,
  value,
  onChange,
  keyPlaceholder,
  valuePlaceholder,
  addButtonLabel = '+ Add Row',
  hint,
  resetKey,
  allowRawJson = true,
}: {
  label: string;
  value?: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  keyPlaceholder: string;
  valuePlaceholder: string;
  addButtonLabel?: string;
  hint?: string;
  resetKey?: string;
  allowRawJson?: boolean;
}) {
  const buildRowsFromRecord = (rec?: Record<string, string>): KeyValueRow[] =>
    Object.entries(rec || {}).map(([k, v], idx) => ({
      id: `kv-${idx}-${k}`,
      key: k,
      value: v ?? '',
    }));

  const [rows, setRows] = useState<KeyValueRow[]>(() => buildRowsFromRecord(value));
  const [rawMode, setRawMode] = useState(false);
  const [rawText, setRawText] = useState(() => JSON.stringify(value || {}, null, 2));
  const [rawError, setRawError] = useState<string | null>(null);
  const lastEmittedJsonRef = useRef<string>(JSON.stringify(value || {}));
  const lastResetKeyRef = useRef<string | undefined>(resetKey);

  useEffect(() => {
    const incomingJson = JSON.stringify(value || {});
    if (resetKey !== lastResetKeyRef.current || incomingJson !== lastEmittedJsonRef.current) {
      lastResetKeyRef.current = resetKey;
      lastEmittedJsonRef.current = incomingJson;
      setRows(buildRowsFromRecord(value));
      setRawText(JSON.stringify(value || {}, null, 2));
      setRawError(null);
    }
  }, [value, resetKey]);

  const emitRecord = (nextRows: KeyValueRow[]) => {
    const record: Record<string, string> = {};
    nextRows.forEach((r) => {
      const k = r.key.trim();
      if (k) {
        record[k] = r.value;
      }
    });
    lastEmittedJsonRef.current = JSON.stringify(record);
    setRawText(JSON.stringify(record, null, 2));
    onChange(record);
  };

  const handleRowChange = (id: string, field: 'key' | 'value', nextVal: string) => {
    const nextRows = rows.map((r) => (r.id === id ? { ...r, [field]: nextVal } : r));
    setRows(nextRows);
    emitRecord(nextRows);
  };

  const handleAddRow = () => {
    const nextRows = [
      ...rows,
      { id: `kv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, key: '', value: '' },
    ];
    setRows(nextRows);
  };

  const handleRemoveRow = (id: string) => {
    const nextRows = rows.filter((r) => r.id !== id);
    setRows(nextRows);
    emitRecord(nextRows);
  };

  const handleRawChange = (text: string) => {
    setRawText(text);
    const trimmed = text.trim();
    if (!trimmed) {
      setRawError(null);
      lastEmittedJsonRef.current = '{}';
      setRows([]);
      onChange({});
      return;
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setRawError('Must be a JSON object, e.g. {"key": "value"}');
        return;
      }
      const normalized: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        normalized[k] = v === undefined || v === null ? '' : String(v);
      }
      setRawError(null);
      lastEmittedJsonRef.current = JSON.stringify(normalized);
      setRows(buildRowsFromRecord(normalized));
      onChange(normalized);
    } catch (err: any) {
      setRawError(err?.message || 'Invalid JSON syntax');
    }
  };

  return (
    <div style={{ marginTop: '6px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
        <label style={{ fontSize: '10.5px', color: 'var(--color-foreground-secondary)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.4px' }}>
          {label}
        </label>
        {allowRawJson && (
          <button
            type="button"
            onClick={() => {
              if (!rawMode) {
                setRawText(JSON.stringify(value || {}, null, 2));
                setRawError(null);
              }
              setRawMode(!rawMode);
            }}
            style={{
              border: '1px solid var(--color-border)',
              background: rawMode ? 'var(--color-primary-muted)' : 'var(--color-surface)',
              color: rawMode ? 'var(--color-primary)' : 'var(--color-foreground-secondary)',
              borderRadius: '4px',
              padding: '2px 7px',
              fontSize: '10px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {rawMode ? 'Key-Value Rows' : 'Raw JSON'}
          </button>
        )}
      </div>

      {rawMode ? (
        <div>
          <textarea
            rows={4}
            value={rawText}
            onChange={(e) => handleRawChange(e.target.value)}
            placeholder={'{\n  "key": "value"\n}'}
            style={{
              width: '100%',
              padding: '7px 9px',
              background: 'var(--color-background)',
              border: `1px solid ${rawError ? 'var(--color-error)' : 'var(--color-border)'}`,
              color: 'var(--color-foreground)',
              borderRadius: '6px',
              fontSize: '11.5px',
              fontFamily: 'var(--font-mono)',
              outline: 'none',
            }}
          />
          {rawError && (
            <div style={{ fontSize: '10.5px', color: 'var(--color-error)', marginTop: '3px' }}>{rawError}</div>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {rows.map((row) => (
            <div key={row.id} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="text"
                value={row.key}
                onChange={(e) => handleRowChange(row.id, 'key', e.target.value)}
                placeholder={keyPlaceholder}
                style={{
                  flex: '0 0 42%',
                  minWidth: 0,
                  padding: '6px 8px',
                  background: 'var(--color-background)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-foreground)',
                  borderRadius: '6px',
                  fontSize: '11.5px',
                  fontFamily: 'var(--font-mono)',
                  outline: 'none',
                }}
              />
              <input
                type="text"
                value={row.value}
                onChange={(e) => handleRowChange(row.id, 'value', e.target.value)}
                placeholder={valuePlaceholder}
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: '6px 8px',
                  background: 'var(--color-background)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-foreground)',
                  borderRadius: '6px',
                  fontSize: '11.5px',
                  fontFamily: 'var(--font-mono)',
                  outline: 'none',
                }}
              />
              <button
                type="button"
                onClick={() => handleRemoveRow(row.id)}
                title="Delete row"
                style={{
                  border: '1px solid var(--color-border)',
                  background: 'var(--color-surface)',
                  color: 'var(--color-error)',
                  borderRadius: '6px',
                  width: '28px',
                  height: '28px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <Icon name="trash" size={12} />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={handleAddRow}
            style={{
              alignSelf: 'flex-start',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 10px',
              borderRadius: '6px',
              border: '1px dashed var(--color-border-strong)',
              background: 'var(--color-surface)',
              color: 'var(--color-primary)',
              fontSize: '11px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <span>{addButtonLabel}</span>
          </button>
        </div>
      )}

      {hint && <div style={{ fontSize: '10.5px', color: 'var(--color-foreground-muted)', marginTop: '4px', lineHeight: 1.4 }}>{hint}</div>}
    </div>
  );
}

function StringListRowEditor({
  label,
  values,
  onChange,
  placeholder,
  addButtonLabel = '+ Add URL',
}: {
  label: string;
  values?: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  addButtonLabel?: string;
}) {
  const [rows, setRows] = useState<Array<{ id: string; val: string }>>(() =>
    (values || []).map((v, i) => ({ id: `url-${i}-${v}`, val: v })),
  );
  const lastEmittedRef = useRef(JSON.stringify(values || []));

  useEffect(() => {
    const incoming = JSON.stringify(values || []);
    if (incoming !== lastEmittedRef.current) {
      lastEmittedRef.current = incoming;
      setRows((values || []).map((v, i) => ({ id: `url-${i}-${v}`, val: v })));
    }
  }, [values]);

  const emit = (nextRows: Array<{ id: string; val: string }>) => {
    const clean = nextRows.map((r) => r.val.trim()).filter(Boolean);
    lastEmittedRef.current = JSON.stringify(clean);
    onChange(clean);
  };

  return (
    <div style={{ marginTop: '4px' }}>
      <label style={{ fontSize: '10.5px', color: 'var(--color-foreground-secondary)', fontWeight: 700, textTransform: 'uppercase', display: 'block', marginBottom: '6px' }}>
        {label}
      </label>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {rows.map((r) => (
          <div key={r.id} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <input
              type="url"
              value={r.val}
              onChange={(e) => {
                const next = rows.map((item) => (item.id === r.id ? { ...item, val: e.target.value } : item));
                setRows(next);
                emit(next);
              }}
              placeholder={placeholder}
              style={{
                flex: 1,
                minWidth: 0,
                padding: '6px 8px',
                background: 'var(--color-background)',
                border: '1px solid var(--color-border)',
                color: 'var(--color-foreground)',
                borderRadius: '6px',
                fontSize: '11.5px',
                fontFamily: 'var(--font-mono)',
                outline: 'none',
              }}
            />
            <button
              type="button"
              onClick={() => {
                const next = rows.filter((item) => item.id !== r.id);
                setRows(next);
                emit(next);
              }}
              style={{
                border: '1px solid var(--color-border)',
                background: 'var(--color-surface)',
                color: 'var(--color-error)',
                borderRadius: '6px',
                width: '28px',
                height: '28px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
              title="Remove URL"
            >
              <Icon name="trash" size={12} />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            setRows([...rows, { id: `url-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, val: '' }])
          }
          style={{
            alignSelf: 'flex-start',
            padding: '4px 10px',
            borderRadius: '6px',
            border: '1px dashed var(--color-border-strong)',
            background: 'var(--color-surface)',
            color: 'var(--color-primary)',
            fontSize: '11px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {addButtonLabel}
        </button>
      </div>
    </div>
  );
}

interface VariableChipItem {
  token: string;
  label: string;
  group: 'contact' | 'trigger' | 'api';
}

function VariableChipsBar({
  chips,
  onInsert,
  stripBraces = false,
}: {
  chips: VariableChipItem[];
  onInsert: (insertedText: string) => void;
  stripBraces?: boolean;
}) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px', marginBottom: '5px' }}>
      {chips.map((chip) => {
        const isApi = chip.group === 'api';
        const isTrigger = chip.group === 'trigger';
        const insertVal = stripBraces ? chip.token.replace(/^\{\{|\}\}$/g, '') : chip.token;
        return (
          <button
            key={chip.token}
            type="button"
            onClick={() => onInsert(insertVal)}
            title={`Click to insert ${insertVal}`}
            style={{
              border: `1px solid ${isApi ? 'rgba(14, 165, 233, 0.35)' : isTrigger ? 'rgba(139, 92, 246, 0.3)' : 'var(--color-border)'}`,
              background: isApi
                ? 'rgba(14, 165, 233, 0.10)'
                : isTrigger
                ? 'rgba(139, 92, 246, 0.08)'
                : 'var(--color-surface)',
              color: isApi ? '#0284c7' : isTrigger ? '#7c3aed' : 'var(--color-foreground-secondary)',
              borderRadius: '999px',
              padding: '2px 7px',
              fontSize: '10px',
              fontWeight: 700,
              fontFamily: 'var(--font-mono)',
              cursor: 'pointer',
              lineHeight: 1.4,
            }}
          >
            {stripBraces ? insertVal : chip.token}
          </button>
        );
      })}
    </div>
  );
}

export default function FlowBuilderPage() {
  const [flows, setFlows] = useState<Flow[]>([]);
  const [activeFlow, setActiveFlow] = useState<Flow | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Drag & Canvas states
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const canvasRef = useRef<HTMLDivElement | null>(null);

  // Selected node & edge states
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [targetNodeId, setTargetNodeId] = useState<string>('');
  const [edgeLabelInput, setEdgeLabelInput] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState('');
  const [connectingSourceId, setConnectingSourceId] = useState<string | null>(null);

  // Input refs for cursor-aware {{variable}} chip insertion
  const inputRefs = useRef<Record<string, HTMLInputElement | HTMLTextAreaElement | null>>({});

  // Blueprints modal
  const [showBlueprintsModal, setShowBlueprintsModal] = useState(false);
  const [applyingBlueprintId, setApplyingBlueprintId] = useState<string | null>(null);

  // Live API Call Tester states (per api_call / http_request node)
  const [showSampleVars, setShowSampleVars] = useState(false);
  const [sampleVariables, setSampleVariables] = useState<Record<string, string>>({
    orderId: 'ORD-1024',
    customerId: 'CUST-88',
    phone: '+15551234567',
  });
  const [testingApiCall, setTestingApiCall] = useState(false);
  const [apiTestResult, setApiTestResult] = useState<TestApiCallResponse | null>(null);
  const [showRawApiJson, setShowRawApiJson] = useState(true);

  // Simulator states
  const [showSimulator, setShowSimulator] = useState(false);
  const [simInputMessage, setSimInputMessage] = useState('Hello, check order ORD-1024');
  const [simSentiment, setSimSentiment] = useState('neutral');
  const [simRecipientPhone, setSimRecipientPhone] = useState('+15551234567');
  const [simRecipientName, setSimRecipientName] = useState('Priya Sharma');
  const [simVariablesRecord, setSimVariablesRecord] = useState<Record<string, string>>({
    orderId: 'ORD-1024',
    customerId: 'CUST-88',
  });
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState<any | null>(null);
  const [highlightedNodeIds, setHighlightedNodeIds] = useState<string[]>([]);
  const [whatsappFlows, setWhatsappFlows] = useState<Array<{ _id: string; name: string; status: string }>>([]);

  // Executions & Webhook Delivery Modal states
  const [showExecutionsModal, setShowExecutionsModal] = useState(false);
  const [executionsLoading, setExecutionsLoading] = useState(false);
  const [executionsError, setExecutionsError] = useState<string | null>(null);
  const [executionsList, setExecutionsList] = useState<FlowExecutionRecord[]>([]);
  const [selectedExecutionId, setSelectedExecutionId] = useState<string | null>(null);

  // Outbound Webhooks & Integrate via API Modal states
  const [webhooks, setWebhooks] = useState<WebhookOption[]>([]);
  const [showApiPanel, setShowApiPanel] = useState(false);
  const [apiCodeTab, setApiCodeTab] = useState<'curl' | 'node' | 'python'>('curl');
  const [apiAuthMode, setApiAuthMode] = useState<'x-api-key' | 'bearer'>('x-api-key');
  const [copiedCode, setCopiedCode] = useState(false);
  const [externalWebhookInput, setExternalWebhookInput] = useState('');

  // Dynamic {{variable}} chips computed from activeFlow
  const flowVariableChips = useMemo<VariableChipItem[]>(() => {
    const base: VariableChipItem[] = [
      { token: '{{contact.name}}', label: 'contact.name', group: 'contact' },
      { token: '{{contact.phone}}', label: 'contact.phone', group: 'contact' },
      { token: '{{message.body}}', label: 'message.body', group: 'contact' },
      { token: '{{trigger.orderId}}', label: 'trigger.orderId', group: 'trigger' },
      { token: '{{vars.orderId}}', label: 'vars.orderId', group: 'trigger' },
      { token: '{{vars.customerId}}', label: 'vars.customerId', group: 'trigger' },
    ];
    const seen = new Set(base.map((c) => c.token));
    if (activeFlow?.nodes) {
      for (const node of activeFlow.nodes) {
        if ((node.type === 'api_call' || node.type === 'http_request') && node.data?.responseMapping) {
          for (const mappedKey of Object.keys(node.data.responseMapping)) {
            const clean = mappedKey.trim();
            if (!clean) continue;
            const apiToken = `{{api.${clean}}}`;
            if (!seen.has(apiToken)) {
              seen.add(apiToken);
              base.push({ token: apiToken, label: `api.${clean}`, group: 'api' });
            }
          }
        }
        if (node.type === 'action' && node.data?.actionType === 'set_variable' && node.data?.variableName) {
          const clean = String(node.data.variableName).trim();
          if (clean) {
            const varToken = `{{vars.${clean}}}`;
            if (!seen.has(varToken)) {
              seen.add(varToken);
              base.push({ token: varToken, label: `vars.${clean}`, group: 'trigger' });
            }
          }
        }
      }
    }
    return base;
  }, [activeFlow]);

  const loadFlows = async () => {
    setLoading(true);
    setError(null);
    try {
      const [response, whRes] = await Promise.all([
        apiClient.get<{ data: Flow[] }>('/api/flows'),
        apiClient.get<{ data: WebhookOption[] }>('/api/webhooks').catch(() => ({ data: [] })),
      ]);
      if (whRes.data) setWebhooks(whRes.data);
      if (response.data && response.data.length > 0) {
        setFlows(response.data);
        const currentActive = response.data.find((f) => f.active) || response.data[0];
        setActiveFlow(currentActive);
        if (currentActive.nodes.length > 0) {
          setSelectedNodeId(currentActive.nodes[0].id);
        }
      } else {
        await handleCreateNewFlow();
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch automation flow layouts from backend.');
      setActiveFlow(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFlows();
    apiClient
      .get<{ data: Array<{ _id: string; name: string; status: string }> }>('/api/whatsapp-flows')
      .then((res) => {
        if (res.data) setWhatsappFlows(res.data);
      })
      .catch(() => setWhatsappFlows([]));
  }, []);

  // Reset API test result when switching selected node
  useEffect(() => {
    setApiTestResult(null);
  }, [selectedNodeId]);

  const handleCreateNewFlow = async () => {
    try {
      setStatusMessage('Creating new automation flow...');
      const createRes = await apiClient.post<{ data: Flow }>('/api/flows', {
        name: `Customer Support Flow ${flows.length + 1}`,
        description: 'Automated intent routing, instant messaging, and escalation flow.',
      });
      if (createRes.data) {
        const newFlow = createRes.data;
        setFlows((prev) => [newFlow, ...prev]);
        setActiveFlow(newFlow);
        if (newFlow.nodes.length > 0) setSelectedNodeId(newFlow.nodes[0].id);
        setStatusMessage('New flow created!');
        setTimeout(() => setStatusMessage(''), 2500);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to create new flow');
    }
  };

  const handleApplyBlueprint = async (bp: FlowBlueprint, mode: 'create' | 'replace' = 'create') => {
    setApplyingBlueprintId(bp.id);
    try {
      if (mode === 'replace' && activeFlow) {
        const updatedFlow: Flow = {
          ...activeFlow,
          name: bp.flowName,
          description: bp.flowDescription,
          nodes: JSON.parse(JSON.stringify(bp.nodes)),
          edges: JSON.parse(JSON.stringify(bp.edges)),
        };
        setActiveFlow(updatedFlow);
        const apiNode = updatedFlow.nodes.find((n) => n.type === 'api_call' || n.type === 'http_request') || updatedFlow.nodes[0];
        setSelectedNodeId(apiNode?.id || null);
        setSelectedEdgeId(null);
        setHighlightedNodeIds([]);
        setSimResult(null);
        setShowBlueprintsModal(false);
        toast.success(`Loaded "${bp.title}" onto canvas. Click Save Flow to deploy.`);
      } else {
        const createRes = await apiClient.post<{ data: Flow }>('/api/flows', {
          name: bp.flowName,
          description: bp.flowDescription,
          nodes: bp.nodes,
          edges: bp.edges,
        });
        if (createRes.data) {
          const created = createRes.data;
          setFlows((prev) => [created, ...prev]);
          setActiveFlow(created);
          const apiNode = created.nodes.find((n) => n.type === 'api_call' || n.type === 'http_request') || created.nodes[0];
          setSelectedNodeId(apiNode?.id || null);
          setSelectedEdgeId(null);
          setHighlightedNodeIds([]);
          setSimResult(null);
          setShowBlueprintsModal(false);
          toast.success(`Created flow "${bp.title}" from blueprint!`);
        }
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to apply blueprint');
    } finally {
      setApplyingBlueprintId(null);
    }
  };

  const handleSelectFlow = (flowId: string) => {
    const selected = flows.find((f) => f._id === flowId);
    if (selected) {
      setActiveFlow(selected);
      setSelectedNodeId(selected.nodes.length > 0 ? selected.nodes[0].id : null);
      setSelectedEdgeId(null);
      setHighlightedNodeIds([]);
      setSimResult(null);
    }
  };

  const handleToggleActive = async () => {
    if (!activeFlow || !activeFlow._id) return;
    const newActiveState = !activeFlow.active;
    try {
      setStatusMessage(newActiveState ? 'Activating flow...' : 'Deactivating flow...');
      const res = await apiClient.patch<{ data: Flow }>(`/api/flows/${activeFlow._id}/toggle`, {
        active: newActiveState,
      });
      if (res.data) {
        const updatedFlow = res.data;
        setActiveFlow(updatedFlow);
        setFlows((prev) => prev.map((f) => (f._id === updatedFlow._id ? updatedFlow : f)));
        setStatusMessage(`Flow ${newActiveState ? 'activated' : 'paused'}!`);
        setTimeout(() => setStatusMessage(''), 2500);
      }
    } catch (err: any) {
      setStatusMessage(`Toggle failed: ${err?.message || 'Error updating flow status'}`);
      setTimeout(() => setStatusMessage(''), 3000);
    }
  };

  const handleDuplicateFlow = async () => {
    if (!activeFlow || !activeFlow._id) return;
    try {
      setStatusMessage('Duplicating workflow layout...');
      const res = await apiClient.post<{ data: Flow }>(`/api/flows/${activeFlow._id}/duplicate`, {});
      if (res.data) {
        const duplicated = res.data;
        setFlows((prev) => [duplicated, ...prev]);
        setActiveFlow(duplicated);
        setSelectedNodeId(duplicated.nodes.length > 0 ? duplicated.nodes[0].id : null);
        setStatusMessage('Flow duplicated!');
        setTimeout(() => setStatusMessage(''), 2500);
      }
    } catch (err: any) {
      setStatusMessage(`Duplicate failed: ${err?.message || 'Error'}`);
      setTimeout(() => setStatusMessage(''), 3000);
    }
  };

  const handleDeleteActiveFlow = async () => {
    if (!activeFlow || !activeFlow._id) return;
    const confirmed = await swal.confirm(
      'Delete Flow',
      `Are you sure you want to delete automation flow "${activeFlow.name}"?`,
      'Yes, Delete Flow',
    );
    if (!confirmed) return;

    try {
      setStatusMessage('Deleting flow...');
      await apiClient.delete(`/api/flows/${activeFlow._id}`);
      const remaining = flows.filter((f) => f._id !== activeFlow._id);
      setFlows(remaining);
      if (remaining.length > 0) {
        setActiveFlow(remaining[0]);
        setSelectedNodeId(remaining[0].nodes.length > 0 ? remaining[0].nodes[0].id : null);
      } else {
        await handleCreateNewFlow();
      }
      setStatusMessage('Flow deleted!');
      setTimeout(() => setStatusMessage(''), 2500);
    } catch (err: any) {
      setStatusMessage(`Delete failed: ${err?.message || 'Error'}`);
      setTimeout(() => setStatusMessage(''), 3000);
    }
  };

  const handleMouseDown = (e: MouseEvent<HTMLDivElement>, nodeId: string) => {
    e.stopPropagation();
    setSelectedNodeId(nodeId);
    setSelectedEdgeId(null);
    setDraggingNodeId(nodeId);

    const node = activeFlow?.nodes.find((n) => n.id === nodeId);
    if (!node) return;

    dragOffsetRef.current = {
      x: e.clientX - node.position.x,
      y: e.clientY - node.position.y,
    };
  };

  useEffect(() => {
    if (!draggingNodeId) return;

    const onMouseMove = (e: globalThis.MouseEvent) => {
      const newX = e.clientX - dragOffsetRef.current.x;
      const newY = e.clientY - dragOffsetRef.current.y;

      setActiveFlow((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          nodes: prev.nodes.map((n) =>
            n.id === draggingNodeId
              ? {
                  ...n,
                  position: {
                    x: Math.max(10, Math.min(1800, newX)),
                    y: Math.max(10, Math.min(1200, newY)),
                  },
                }
              : n,
          ),
        };
      });
    };

    const onMouseUp = () => {
      setDraggingNodeId(null);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [draggingNodeId]);

  const connectNodes = (sourceId: string, targetId: string, label?: string) => {
    if (!activeFlow || sourceId === targetId) return;
    const edgeExists = activeFlow.edges.some((e) => e.source === sourceId && e.target === targetId);
    if (edgeExists) {
      setStatusMessage('Connection already exists!');
      setTimeout(() => setStatusMessage(''), 2500);
      return;
    }
    const newEdge = {
      id: `e${sourceId}-${targetId}`,
      source: sourceId,
      target: targetId,
      label: label || undefined,
    };
    setActiveFlow({
      ...activeFlow,
      edges: [...activeFlow.edges, newEdge],
    });
    setConnectingSourceId(null);
    setStatusMessage('Connected successfully!');
    setTimeout(() => setStatusMessage(''), 2500);
  };

  const buildDefaultNode = (type: string, position: { x: number; y: number }): FlowNode => {
    const newId = String(Date.now()).slice(-4);
    const typeObj = NODE_TYPES.find((t) => t.type === type);
    return {
      id: newId,
      type: type as any,
      data: {
        label: `${typeObj?.label || 'Node'} ${newId}`,
        ...(type === 'trigger' ? { triggerType: 'keyword', keywords: ['hello', 'help'] } : {}),
        ...(type === 'condition' ? { conditionType: 'variable', variablePath: 'api.order_status', operator: 'equals', value: 'shipped' } : {}),
        ...(type === 'send_message' ? { messageText: 'Hello {{contact.name}}, your order {{api.order_id}} is {{api.order_status}}!' } : {}),
        ...(type === 'ai_respond' ? { useKnowledgeBase: true, systemPrompt: 'Be a polite support agent.' } : {}),
        ...(type === 'action' ? { actionType: 'add_tag', tagName: 'lead' } : {}),
        ...(type === 'human_handoff' ? { reason: 'Requires manual assistance' } : {}),
        ...(type === 'api_call' || type === 'http_request'
          ? {
              method: 'GET',
              url: 'https://api.example.com/v1/orders/{{trigger.orderId}}',
              authType: 'bearer',
              authToken: '',
              headers: {},
              queryParams: {},
              body: '',
              timeoutMs: 5000,
              responseMapping: { order_id: 'data.id', order_status: 'data.status' },
              saveResponseAs: 'api',
              continueOnError: true,
            }
          : {}),
        ...(type === 'webhook_dispatch'
          ? {
              webhookEvent: 'flow.executed',
              targetWebhookIds: [],
              externalWebhookUrls: [],
              webhookPayload: '{\n  "phone": "{{contact.phone}}",\n  "orderId": "{{vars.order_id}}"\n}',
            }
          : {}),
      },
      position,
    };
  };

  const handlePaletteDragStart = (e: React.DragEvent<HTMLDivElement>, type: string) => {
    e.dataTransfer.setData('text/plain', type);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handleCanvasDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleCanvasDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!activeFlow || !canvasRef.current) return;
    const type = e.dataTransfer.getData('text/plain');
    if (!type) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const dropX = Math.max(10, Math.min(1400, e.clientX - rect.left - 80));
    const dropY = Math.max(10, Math.min(900, e.clientY - rect.top - 30));
    const newNode = buildDefaultNode(type, { x: dropX, y: dropY });

    setActiveFlow({
      ...activeFlow,
      nodes: [...activeFlow.nodes, newNode],
    });
    setSelectedNodeId(newNode.id);
  };

  const handleAddNode = (type: string) => {
    if (!activeFlow) return;
    const newNode = buildDefaultNode(type, {
      x: 200 + Math.floor(Math.random() * 120),
      y: 120 + Math.floor(Math.random() * 120),
    });

    setActiveFlow({
      ...activeFlow,
      nodes: [...activeFlow.nodes, newNode],
    });
    setSelectedNodeId(newNode.id);
  };

  const handleDeleteNode = (nodeId: string) => {
    if (!activeFlow) return;
    const updatedNodes = activeFlow.nodes.filter((n) => n.id !== nodeId);
    const updatedEdges = activeFlow.edges.filter((e) => e.source !== nodeId && e.target !== nodeId);
    setActiveFlow({
      ...activeFlow,
      nodes: updatedNodes,
      edges: updatedEdges,
    });
    if (selectedNodeId === nodeId) {
      setSelectedNodeId(updatedNodes.length > 0 ? updatedNodes[0].id : null);
    }
  };

  const handleAddEdge = () => {
    if (!activeFlow || !selectedNodeId || !targetNodeId || selectedNodeId === targetNodeId) return;

    const newEdgeId = `e${selectedNodeId}-${targetNodeId}`;
    const edgeExists = activeFlow.edges.some((e) => e.source === selectedNodeId && e.target === targetNodeId);
    if (edgeExists) {
      setStatusMessage('Connection line already exists!');
      setTimeout(() => setStatusMessage(''), 2500);
      return;
    }

    const newEdge = {
      id: newEdgeId,
      source: selectedNodeId,
      target: targetNodeId,
      label: edgeLabelInput.trim() || undefined,
    };

    setActiveFlow({
      ...activeFlow,
      edges: [...activeFlow.edges, newEdge],
    });
    setTargetNodeId('');
    setEdgeLabelInput('');
    setStatusMessage('Connector path created!');
    setTimeout(() => setStatusMessage(''), 2500);
  };

  const handleDeleteEdge = (edgeId: string) => {
    if (!activeFlow) return;
    setActiveFlow({
      ...activeFlow,
      edges: activeFlow.edges.filter((e) => e.id !== edgeId),
    });
    if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
  };

  const handleUpdateNodeConfig = (key: string, value: any) => {
    if (!activeFlow || !selectedNodeId) return;
    const updatedNodes = activeFlow.nodes.map((n) => {
      if (n.id === selectedNodeId) {
        return {
          ...n,
          data: {
            ...n.data,
            [key]: value,
          },
        };
      }
      return n;
    });

    setActiveFlow({
      ...activeFlow,
      nodes: updatedNodes,
    });
  };

  const handleInsertVariable = (fieldKey: string, currentValue: string, token: string, refKey: string) => {
    const el = inputRefs.current[refKey];
    if (el && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const nextVal = currentValue.slice(0, start) + token + currentValue.slice(end);
      handleUpdateNodeConfig(fieldKey, nextVal);
      requestAnimationFrame(() => {
        el.focus();
        const cursor = start + token.length;
        el.setSelectionRange(cursor, cursor);
      });
      return;
    }
    const separator = currentValue && !currentValue.endsWith(' ') && !currentValue.endsWith('\n') && !currentValue.endsWith('/') && !currentValue.endsWith('"') ? ' ' : '';
    handleUpdateNodeConfig(fieldKey, `${currentValue}${separator}${token}`);
  };

  const handleUpdateNodeType = (type: string) => {
    if (!activeFlow || !selectedNodeId) return;
    const updatedNodes = activeFlow.nodes.map((n) => {
      if (n.id === selectedNodeId) {
        return {
          ...n,
          type: type as any,
        };
      }
      return n;
    });

    setActiveFlow({
      ...activeFlow,
      nodes: updatedNodes,
    });
  };

  const handleSaveFlow = async () => {
    if (!activeFlow) return;

    setStatusMessage('Saving & deploying workflow...');
    try {
      const payload = {
        name: activeFlow.name,
        description: activeFlow.description,
        nodes: activeFlow.nodes,
        edges: activeFlow.edges,
        active: activeFlow.active,
        priority: activeFlow.priority,
        targetWebhookIds: activeFlow.targetWebhookIds || [],
        externalWebhookUrls: activeFlow.externalWebhookUrls || [],
      };
      if (activeFlow._id) {
        const res = await apiClient.put<{ data: Flow }>(`/api/flows/${activeFlow._id}`, payload);
        if (res.data) {
          const updated = res.data;
          setActiveFlow(updated);
          setFlows((prev) => prev.map((f) => (f._id === updated._id ? updated : f)));
        }
      } else {
        const res = await apiClient.post<{ data: Flow }>('/api/flows', payload);
        if (res.data) {
          const created = res.data;
          setActiveFlow(created);
          setFlows((prev) => [created, ...prev]);
        }
      }
      setStatusMessage('Workflow saved & deployed!');
      toast.success('Workflow saved & deployed');
      setTimeout(() => setStatusMessage(''), 3000);
    } catch (err: any) {
      setStatusMessage(`Save error: ${err.message || 'Failed to save flow'}`);
      toast.error(err?.message || 'Failed to save workflow');
      setTimeout(() => setStatusMessage(''), 3000);
    }
  };

  const handleTestApiCallLive = async () => {
    if (!selectedNode || (selectedNode.type !== 'api_call' && selectedNode.type !== 'http_request')) return;
    const d = selectedNode.data;
    if (!d.url || !d.url.trim()) {
      toast.warning('Enter an endpoint URL before testing.');
      return;
    }

    setTestingApiCall(true);
    setApiTestResult(null);
    try {
      const payload: Record<string, any> = {
        method: d.method || 'GET',
        url: d.url,
        authType: d.authType || 'none',
        authToken: d.authToken || undefined,
        apiKeyHeader: d.apiKeyHeader || undefined,
        apiKeyValue: d.apiKeyValue || undefined,
        basicUsername: d.basicUsername || undefined,
        basicPassword: d.basicPassword || undefined,
        headers: d.headers || {},
        queryParams: d.queryParams || {},
        body: d.body !== undefined && d.body !== '' ? d.body : undefined,
        timeoutMs: d.timeoutMs || 6000,
        responseMapping: d.responseMapping || {},
        sampleVariables,
      };
      const res = await apiClient.post<{ data?: TestApiCallResponse } & Partial<TestApiCallResponse>>(
        '/api/flows/test-api-call',
        payload,
      );
      const result: TestApiCallResponse = (res?.data && typeof res.data === 'object' && 'ok' in res.data)
        ? res.data
        : (res as TestApiCallResponse);

      const fallbackPaths =
        Array.isArray(result.extractedPaths) && result.extractedPaths.length > 0
          ? result.extractedPaths
          : extractJsonPathsClient(result.rawResponse);

      setApiTestResult({
        ...result,
        extractedPaths: fallbackPaths,
      });
    } catch (err: any) {
      setApiTestResult({
        ok: false,
        statusCode: err?.status || null,
        latencyMs: 0,
        rawResponse: err?.data || null,
        error: err?.message || 'Failed to run live API call test',
      });
    } finally {
      setTestingApiCall(false);
    }
  };

  const handleMapExtractedField = (suggestedKey: string, jsonPath: string) => {
    if (!selectedNode) return;
    const currentMapping = selectedNode.data.responseMapping || {};
    let keyToUse = suggestedKey || 'field';
    if (currentMapping[keyToUse] && currentMapping[keyToUse] !== jsonPath) {
      keyToUse = `${keyToUse}_${Object.keys(currentMapping).length + 1}`;
    }
    handleUpdateNodeConfig('responseMapping', {
      ...currentMapping,
      [keyToUse]: jsonPath,
    });
    toast.success(`Mapped {{api.${keyToUse}}} ← ${jsonPath}`);
  };

  const handleRunSimulation = async () => {
    setSimRunning(true);
    setSimResult(null);
    setHighlightedNodeIds([]);
    try {
      const res = await apiClient.post<{ data: any }>('/api/flows/test-simulation', {
        flowId: activeFlow?._id,
        inputMessage: simInputMessage.trim() || undefined,
        sentiment: simSentiment,
        recipientPhone: simRecipientPhone.trim() || undefined,
        recipientName: simRecipientName.trim() || undefined,
        variables: simVariablesRecord,
      });
      if (res.data) {
        setSimResult(res.data);
        if (res.data.nodesExecuted) {
          setHighlightedNodeIds(res.data.nodesExecuted);
        }
      }
    } catch (err: any) {
      setSimResult({ executed: false, reason: err?.message || 'Simulation error' });
    } finally {
      setSimRunning(false);
    }
  };

  const loadExecutions = async (flowIdOverride?: string) => {
    const targetId = flowIdOverride || activeFlow?._id;
    if (!targetId) return;
    setExecutionsLoading(true);
    setExecutionsError(null);
    try {
      const res = await apiClient.get<{ data: FlowExecutionRecord[] }>(`/api/flows/${targetId}/executions`);
      const list = Array.isArray(res.data) ? res.data : [];
      setExecutionsList(list);
      if (list.length > 0) {
        setSelectedExecutionId(list[0].executionId || '0');
      } else {
        setSelectedExecutionId(null);
      }
    } catch (err: any) {
      setExecutionsError(err?.message || 'Failed to load flow executions');
      setExecutionsList([]);
    } finally {
      setExecutionsLoading(false);
    }
  };

  const openExecutionsModal = () => {
    setShowExecutionsModal(true);
    loadExecutions();
  };

  const toggleFlowWebhookId = (whId: string) => {
    if (!activeFlow) return;
    const current = activeFlow.targetWebhookIds || [];
    const next = current.includes(whId) ? current.filter((id) => id !== whId) : [...current, whId];
    setActiveFlow({ ...activeFlow, targetWebhookIds: next });
  };

  const addFlowExternalWebhookUrl = () => {
    if (!activeFlow) return;
    const url = externalWebhookInput.trim();
    if (!url || !url.startsWith('http')) {
      toast.warning('Enter a valid HTTP or HTTPS webhook URL.');
      return;
    }
    const current = activeFlow.externalWebhookUrls || [];
    if (!current.includes(url)) {
      setActiveFlow({ ...activeFlow, externalWebhookUrls: [...current, url] });
    }
    setExternalWebhookInput('');
  };

  const removeFlowExternalWebhookUrl = (url: string) => {
    if (!activeFlow) return;
    setActiveFlow({
      ...activeFlow,
      externalWebhookUrls: (activeFlow.externalWebhookUrls || []).filter((u) => u !== url),
    });
  };

  const getBezierPath = (sourceNode: FlowNode, targetNode: FlowNode) => {
    const startX = sourceNode.position.x + 100;
    const startY = sourceNode.position.y + 72;
    const endX = targetNode.position.x + 100;
    const endY = targetNode.position.y;

    const controlPointY = startY + (endY - startY) / 2;
    return `M ${startX} ${startY} C ${startX} ${controlPointY}, ${endX} ${controlPointY}, ${endX} ${endY}`;
  };

  const selectedNode = activeFlow?.nodes.find((n) => n.id === selectedNodeId);
  const outgoingEdges = activeFlow?.edges.filter((e) => e.source === selectedNodeId) || [];

  const getNodeColor = (type: string) => {
    const found = NODE_TYPES.find((t) => t.type === type);
    return found ? found.color : 'var(--accent-light)';
  };

  const selectedExecution =
    executionsList.find((ex, idx) => (ex.executionId || String(idx)) === selectedExecutionId) || executionsList[0] || null;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100%', backgroundColor: 'var(--bg-primary)' }}>
      {/* Executive Studio Header & Flow Orchestration Toolbar */}
      <header
        className="flow-studio-header"
        style={{
          padding: '10px 18px',
          flexShrink: 0,
          borderBottom: '1px solid var(--color-border)',
          backgroundColor: 'var(--color-surface)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap',
          boxShadow: 'var(--shadow-xs)',
          minHeight: '62px',
        }}
      >
        {/* Left Side: Brand Icon, Flow Switcher, Editable Name & Meta Badges */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: '1 1 auto', minWidth: 0 }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-primary-muted)',
              color: 'var(--color-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              border: '1px solid var(--color-border)',
            }}
          >
            <Icon name="fork" size={18} />
          </div>

          <select
            value={activeFlow?._id || ''}
            onChange={(e) => handleSelectFlow(e.target.value)}
            className="form-input-styled"
            style={{
              height: '34px',
              padding: '4px 10px',
              fontSize: '12.5px',
              fontWeight: 600,
              maxWidth: '210px',
              cursor: 'pointer',
            }}
            title="Select workflow scenario"
          >
            {flows.map((f) => (
              <option key={f._id} value={f._id}>
                {f.name} ({f.active ? 'ACTIVE' : 'DRAFT'})
              </option>
            ))}
          </select>

          <div style={{ height: '22px', width: '1px', backgroundColor: 'var(--color-border)', flexShrink: 0 }} />

          <input
            type="text"
            value={activeFlow?.name || ''}
            onChange={(e) => activeFlow && setActiveFlow({ ...activeFlow, name: e.target.value })}
            className="form-input-styled"
            style={{
              fontSize: '13px',
              fontWeight: 700,
              height: '34px',
              padding: '4px 10px',
              width: '195px',
            }}
            placeholder="Workflow name..."
            title="Edit workflow name"
          />

          <span className={`badge ${activeFlow?.active ? 'badge-success' : 'badge-neutral'}`} style={{ fontSize: '10px', padding: '4px 8px' }}>
            <Icon name={activeFlow?.active ? 'check' : 'alert'} size={10} />
            <span>{activeFlow?.active ? 'ACTIVE' : 'DRAFT'}</span>
          </span>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '3px 8px',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--color-surface-secondary)',
              border: '1px solid var(--color-border)',
              fontSize: '11px',
              fontWeight: 600,
              color: 'var(--color-foreground-secondary)',
            }}
            title="Execution priority (1 to 100). Higher priority flows trigger first."
          >
            <span>Priority:</span>
            <input
              type="number"
              min="1"
              max="100"
              value={(activeFlow as any)?.priority ?? 10}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10) || 1;
                if (activeFlow) {
                  setActiveFlow({ ...activeFlow, priority: val } as any);
                }
              }}
              style={{
                width: '32px',
                padding: '0 2px',
                fontSize: '11.5px',
                fontWeight: 700,
                background: 'transparent',
                border: 'none',
                color: 'var(--color-primary)',
                textAlign: 'center',
                outline: 'none',
              }}
            />
          </div>
        </div>

        {/* Right Side: Studio Action Toolbar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', flexShrink: 0 }}>
          {statusMessage && (
            <span className="badge badge-primary" style={{ fontSize: '11px', padding: '4px 10px' }}>
              {statusMessage}
            </span>
          )}

          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => setShowBlueprintsModal(true)}
            title="1-click real-world integration blueprints"
            style={{ borderColor: 'var(--color-primary)', color: 'var(--color-primary)' }}
          >
            <Icon name="sparkles" size={13} />
            <span>Blueprints</span>
          </button>

          <button
            type="button"
            className={`btn btn-sm ${showExecutionsModal ? 'btn-primary' : 'btn-secondary'}`}
            onClick={openExecutionsModal}
            disabled={!activeFlow?._id}
            title="Inspect live executions, extracted {{api.*}} variables, and webhook delivery statuses"
          >
            <Icon name="clock" size={13} />
            <span>Executions</span>
          </button>

          <button
            type="button"
            className={`btn btn-sm ${showApiPanel ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setShowApiPanel(true)}
            title="Show REST API trigger endpoint, cURL / Node.js / Python snippets"
          >
            <Icon name="code" size={13} />
            <span>Integrate via API</span>
          </button>

          <button
            type="button"
            className={`btn btn-sm ${showSimulator ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setShowSimulator(!showSimulator)}
            title="Toggle Interactive Simulation Sandbox"
          >
            <Icon name="play" size={12} />
            <span>{showSimulator ? 'Close Test' : 'Test Flow'}</span>
          </button>

          <button
            type="button"
            className={`btn btn-sm ${activeFlow?.active ? 'btn-secondary' : 'btn-primary'}`}
            onClick={handleToggleActive}
            title={activeFlow?.active ? 'Pause this workflow' : 'Activate this workflow for live messages'}
          >
            <Icon name={activeFlow?.active ? 'pause' : 'play'} size={12} />
            <span>{activeFlow?.active ? 'Pause' : 'Activate'}</span>
          </button>

          <button type="button" className="btn btn-secondary btn-sm" onClick={handleCreateNewFlow} title="Create new workflow">
            <Icon name="plus" size={12} />
            <span>New</span>
          </button>

          <button type="button" className="btn btn-secondary btn-sm" onClick={handleDuplicateFlow} title="Duplicate workflow">
            <Icon name="copy" size={12} />
          </button>

          <button type="button" className="btn btn-danger btn-sm btn-icon" onClick={handleDeleteActiveFlow} title="Delete workflow">
            <Icon name="trash" size={13} />
          </button>

          <div style={{ height: '22px', width: '1px', backgroundColor: 'var(--color-border)', margin: '0 2px' }} />

          <button type="button" className="btn btn-primary btn-sm" onClick={handleSaveFlow} title="Save workflow and commit graph changes">
            <Icon name="check" size={14} />
            <span>Save Flow</span>
          </button>
        </div>
      </header>

      {/* Main Canvas Workspace */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden', position: 'relative' }}>
        {/* Left Side Component Palette */}
        <aside
          style={{
            width: '214px',
            backgroundColor: 'var(--bg-secondary)',
            borderRight: '1px solid var(--border-color)',
            padding: '14px',
            boxSizing: 'border-box',
            overflowY: 'auto',
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <button
            type="button"
            onClick={() => setShowBlueprintsModal(true)}
            style={{
              width: '100%',
              padding: '10px 12px',
              borderRadius: '8px',
              background: 'var(--color-primary-muted)',
              border: '1px solid var(--color-primary)',
              color: 'var(--color-primary)',
              textAlign: 'left',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <Icon name="sparkles" size={15} />
            <div>
              <div style={{ fontSize: '12px', fontWeight: 700 }}>Start from Blueprint</div>
              <div style={{ fontSize: '10px', opacity: 0.85 }}>Order, Catalog, Fan-Out</div>
            </div>
          </button>

          <h3
            style={{
              margin: '4px 0 0',
              fontSize: '11px',
              fontWeight: 700,
              textTransform: 'uppercase',
              color: 'var(--text-secondary)',
              letterSpacing: '0.5px',
            }}
          >
            Add Flow Components
          </h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {NODE_TYPES.map((nt) => (
              <div
                key={nt.type}
                draggable
                onDragStart={(e) => handlePaletteDragStart(e, nt.type)}
                onClick={() => handleAddNode(nt.type)}
                style={{
                  padding: '9px 11px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--bg-tertiary)',
                  border: '1px solid var(--border-color)',
                  cursor: 'grab',
                  transition: 'all 0.15s ease',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: nt.color }}></span>
                  <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--text-primary)' }}>{nt.label}</span>
                </div>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)', lineHeight: 1.3 }}>{nt.description}</span>
              </div>
            ))}
          </div>
        </aside>

        {/* Central Scrollable Canvas Editor */}
        <div
          style={{
            flex: 1,
            position: 'relative',
            background: 'var(--bg-primary)',
            backgroundImage: 'radial-gradient(var(--border-color) 1px, transparent 1px)',
            backgroundSize: '24px 24px',
            overflow: 'auto',
            userSelect: 'none',
          }}
        >
          {loading ? (
            <LoadingState message="Loading automation workflow canvas..." />
          ) : error ? (
            <ErrorAlert message={error} onRetry={loadFlows} title="Automation Flow Error" />
          ) : activeFlow ? (
            <div
              ref={canvasRef}
              onDragOver={handleCanvasDragOver}
              onDrop={handleCanvasDrop}
              onClick={() => {
                setSelectedNodeId(null);
                setSelectedEdgeId(null);
                setConnectingSourceId(null);
              }}
              style={{
                position: 'relative',
                minWidth: '100%',
                minHeight: '100%',
                width: '1200px',
                height: '860px',
              }}
            >
              {/* Empty-canvas Blueprint Quick Start */}
              {activeFlow.nodes.length === 0 && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: 'absolute',
                    top: '48px',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    width: 'min(760px, 92%)',
                    background: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    borderRadius: '16px',
                    padding: '24px',
                    boxShadow: 'var(--shadow-lg)',
                    zIndex: 30,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
                    <Icon name="sparkles" size={20} style={{ color: 'var(--color-primary)' }} />
                    <div>
                      <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: 'var(--color-foreground)' }}>
                        Quick-Start Integration Blueprints
                      </h3>
                      <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--color-foreground-secondary)' }}>
                        Deploy a real-world API &amp; webhook flow in 1 click, or drag nodes from the left palette.
                      </p>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px', marginTop: '14px' }}>
                    {FLOW_BLUEPRINTS.map((bp) => (
                      <div
                        key={bp.id}
                        style={{
                          padding: '14px',
                          borderRadius: '10px',
                          border: '1px solid var(--color-border)',
                          background: 'var(--color-surface-secondary)',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          gap: '10px',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '10px', fontWeight: 700, color: bp.accentColor, textTransform: 'uppercase' }}>
                            {bp.category}
                          </div>
                          <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-foreground)', marginTop: '4px' }}>
                            {bp.title}
                          </div>
                          <div style={{ fontSize: '11.5px', color: 'var(--color-foreground-secondary)', marginTop: '4px', lineHeight: 1.4 }}>
                            {bp.steps.join(' → ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={applyingBlueprintId === bp.id}
                          onClick={() => handleApplyBlueprint(bp, 'replace')}
                        >
                          {applyingBlueprintId === bp.id ? 'Loading...' : 'Use Blueprint'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Connector SVG Overlay */}
              <svg style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
                <defs>
                  <marker id="arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--text-secondary)" />
                  </marker>
                </defs>

                {activeFlow.edges.map((edge) => {
                  const srcNode = activeFlow.nodes.find((n) => n.id === edge.source);
                  const tgtNode = activeFlow.nodes.find((n) => n.id === edge.target);
                  if (!srcNode || !tgtNode) return null;
                  const isSelected = edge.id === selectedEdgeId;

                  return (
                    <g
                      key={edge.id}
                      style={{ pointerEvents: 'all', cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEdgeId(edge.id);
                        setSelectedNodeId(null);
                      }}
                    >
                      <path
                        d={getBezierPath(srcNode, tgtNode)}
                        stroke={isSelected ? 'var(--accent)' : 'var(--text-secondary)'}
                        strokeWidth={isSelected ? '3' : '2'}
                        fill="none"
                        markerEnd="url(#arrow)"
                      />
                      {edge.label && (
                        <text
                          x={(srcNode.position.x + tgtNode.position.x) / 2 + 105}
                          y={(srcNode.position.y + tgtNode.position.y) / 2 + 32}
                          fill={
                            edge.label.includes('negative') || edge.label.includes('urgent') || edge.label === 'false' || edge.label === 'error'
                              ? 'var(--sentiment-urgent)'
                              : 'var(--sentiment-positive)'
                          }
                          fontSize="11"
                          fontWeight="bold"
                        >
                          {edge.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>

              {/* Positioned Node Cards */}
              {activeFlow.nodes.map((node) => {
                const isSelected = node.id === selectedNodeId;
                const isHighlighted = highlightedNodeIds.includes(node.id);
                const typeColor = getNodeColor(node.type);

                return (
                  <div
                    key={node.id}
                    onMouseDown={(e) => handleMouseDown(e, node.id)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedNodeId(node.id);
                      setSelectedEdgeId(null);
                    }}
                    style={{
                      position: 'absolute',
                      left: `${node.position.x}px`,
                      top: `${node.position.y}px`,
                      width: '200px',
                      padding: '12px 14px',
                      borderRadius: '10px',
                      backgroundColor: 'var(--bg-secondary)',
                      border: isHighlighted
                        ? '2px solid var(--color-success)'
                        : isSelected
                        ? '2px solid var(--accent)'
                        : '1px solid var(--border-color)',
                      boxShadow: isHighlighted
                        ? '0 0 15px rgba(16, 185, 129, 0.35)'
                        : isSelected
                        ? '0 4px 20px rgba(37, 99, 235, 0.22)'
                        : 'var(--shadow-sm)',
                      cursor: 'grab',
                      zIndex: isSelected || isHighlighted ? 20 : 10,
                      transition: draggingNodeId === node.id ? 'none' : 'all 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span
                        style={{
                          fontSize: '9px',
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          color: typeColor,
                          letterSpacing: '0.5px',
                        }}
                      >
                        {node.type.replace('_', ' ')}
                      </span>
                      <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>ID: {node.id}</span>
                    </div>

                    <div
                      style={{
                        fontSize: '13px',
                        fontWeight: 700,
                        color: 'var(--text-primary)',
                        marginTop: '6px',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {node.data.label}
                    </div>

                    {/* Preview Subtitle */}
                    <div
                      style={{
                        fontSize: '11px',
                        color: 'var(--text-muted)',
                        marginTop: '4px',
                        fontStyle: 'italic',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {node.type === 'send_message' && (node.data.messageText || 'Outbound text')}
                      {node.type === 'trigger' &&
                        (node.data.triggerType === 'keyword'
                          ? `Keywords: ${node.data.keywords?.join(', ') || 'None'}`
                          : node.data.triggerType === 'api_trigger'
                          ? 'External API Trigger'
                          : node.data.triggerType === 'webhook'
                          ? 'Webhook Trigger'
                          : 'Any Inbound Message')}
                      {node.type === 'condition' && `Route: ${node.data.conditionType || 'sentiment'}`}
                      {node.type === 'action' &&
                        (node.data.actionType === 'dispatch_webhook'
                          ? `Webhook: ${node.data.webhookEvent || 'flow.executed'}`
                          : node.data.actionType === 'set_variable'
                          ? `Set ${node.data.variableName || 'var'}`
                          : `Tag: ${node.data.tagName || 'lead'}`)}
                      {node.type === 'ai_respond' && (node.data.useKnowledgeBase ? 'RAG Search' : 'AI Prompt')}
                      {node.type === 'human_handoff' && (node.data.reason || 'Escalate')}
                      {(node.type === 'api_call' || node.type === 'http_request') &&
                        `${node.data.method || 'GET'} ${node.data.url || 'Configure URL'}`}
                      {node.type === 'webhook_dispatch' &&
                        `Emit ${node.data.webhookEvent || 'flow.executed'} (${
                          (node.data.targetWebhookIds?.length || 0) + (node.data.externalWebhookUrls?.length || 0)
                        } apps)`}
                    </div>

                    {/* Quick Connect Action Button */}
                    <div
                      style={{
                        marginTop: '8px',
                        borderTop: '1px solid var(--border-color)',
                        paddingTop: '6px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      {connectingSourceId === node.id ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConnectingSourceId(null);
                            setStatusMessage('');
                          }}
                          style={{
                            width: '100%',
                            padding: '3px 8px',
                            borderRadius: '4px',
                            background: 'var(--color-error-muted)',
                            color: 'var(--sentiment-urgent)',
                            border: '1px dashed var(--sentiment-urgent)',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          Cancel Connection
                        </button>
                      ) : connectingSourceId ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            connectNodes(connectingSourceId, node.id);
                          }}
                          style={{
                            width: '100%',
                            padding: '3px 8px',
                            borderRadius: '4px',
                            background: 'var(--color-success-muted)',
                            color: 'var(--sentiment-positive)',
                            border: '1px solid var(--sentiment-positive)',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          Connect Target
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConnectingSourceId(node.id);
                            setStatusMessage(`Click target node to connect from "${node.data.label}"`);
                          }}
                          style={{
                            padding: '2px 8px',
                            borderRadius: '4px',
                            background: 'var(--bg-tertiary)',
                            color: 'var(--color-primary)',
                            border: '1px solid var(--border-color)',
                            fontSize: '10px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                          title="Click to connect this node to another component"
                        >
                          + Connect Node
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState
              title="No Active Automation Flow"
              description="Create a new flow or pick one of our 1-click Integration Blueprints."
              icon="fork"
              actionLabel="Browse Blueprints"
              onAction={() => setShowBlueprintsModal(true)}
            />
          )}
        </div>

        {/* Right Side Spacious Properties Panel (380px) */}
        <aside
          style={{
            width: '380px',
            minWidth: '360px',
            backgroundColor: 'var(--bg-secondary)',
            borderLeft: '1px solid var(--border-color)',
            padding: '18px 20px',
            boxSizing: 'border-box',
            overflowY: 'auto',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
            <h3
              style={{
                margin: 0,
                fontSize: '14px',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                color: 'var(--text-primary)',
              }}
            >
              <Icon name="gear" size={16} style={{ color: 'var(--color-primary)' }} />
              <span>{selectedNode ? 'Configure Component' : selectedEdgeId ? 'Connector Edge' : 'Flow Settings'}</span>
            </h3>
            {selectedNode && (
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 700,
                  padding: '3px 8px',
                  borderRadius: '999px',
                  background: 'var(--color-surface-secondary)',
                  border: '1px solid var(--color-border)',
                  color: getNodeColor(selectedNode.type),
                  textTransform: 'uppercase',
                }}
              >
                #{selectedNode.id}
              </span>
            )}
          </div>

          {selectedNode ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', gap: '8px' }}>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                    Node Label
                  </label>
                  <input
                    type="text"
                    value={selectedNode.data.label}
                    onChange={(e) => handleUpdateNodeConfig('label', e.target.value)}
                    style={{
                      width: '100%',
                      padding: '7px 10px',
                      marginTop: '4px',
                      background: 'var(--bg-tertiary)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      borderRadius: '6px',
                      fontSize: '12.5px',
                      outline: 'none',
                    }}
                  />
                </div>
                <div style={{ width: '135px' }}>
                  <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                    Type
                  </label>
                  <select
                    value={selectedNode.type}
                    onChange={(e) => handleUpdateNodeType(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '7px 8px',
                      marginTop: '4px',
                      background: 'var(--bg-tertiary)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      borderRadius: '6px',
                      fontSize: '12px',
                      cursor: 'pointer',
                      outline: 'none',
                    }}
                  >
                    {NODE_TYPES.map((nt) => (
                      <option key={nt.type} value={nt.type}>
                        {nt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* TRIGGER CONFIG */}
              {selectedNode.type === 'trigger' && (
                <div style={{ background: 'var(--bg-tertiary)', padding: '12px', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
                  <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                    Trigger Event
                  </label>
                  <select
                    value={selectedNode.data.triggerType || 'any_message'}
                    onChange={(e) => handleUpdateNodeConfig('triggerType', e.target.value)}
                    style={{
                      width: '100%',
                      padding: '7px 10px',
                      marginTop: '4px',
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                  >
                    <option value="any_message">Any Inbound Message</option>
                    <option value="keyword">Keyword Match</option>
                    <option value="api_trigger">External API Trigger (/trigger)</option>
                    <option value="webhook">Inbound Webhook Event</option>
                  </select>

                  {selectedNode.data.triggerType === 'keyword' && (
                    <div style={{ marginTop: '10px' }}>
                      <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', fontWeight: 700 }}>
                        Keywords (comma separated)
                      </label>
                      <input
                        type="text"
                        placeholder="help, price, order"
                        value={Array.isArray(selectedNode.data.keywords) ? selectedNode.data.keywords.join(', ') : ''}
                        onChange={(e) =>
                          handleUpdateNodeConfig(
                            'keywords',
                            e.target.value.split(',').map((s) => s.trim()),
                          )
                        }
                        style={{
                          width: '100%',
                          padding: '7px 10px',
                          marginTop: '4px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '12px',
                        }}
                      />
                    </div>
                  )}
                  {(selectedNode.data.triggerType === 'api_trigger' || selectedNode.data.triggerType === 'webhook') && (
                    <div style={{ marginTop: '10px', fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                      Invoke via <code>POST /api/flows/{activeFlow?._id || ':flowId'}/trigger</code> passing{' '}
                      <code>{'{{trigger.orderId}}'}</code> &amp; <code>{'{{vars.*}}'}</code>.
                    </div>
                  )}
                </div>
              )}

              {/* CONDITION CONFIG */}
              {selectedNode.type === 'condition' && (
                <div style={{ background: 'var(--bg-tertiary)', padding: '12px', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
                  <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                    Condition Type
                  </label>
                  <select
                    value={selectedNode.data.conditionType || 'sentiment'}
                    onChange={(e) => handleUpdateNodeConfig('conditionType', e.target.value)}
                    style={{
                      width: '100%',
                      padding: '7px 10px',
                      marginTop: '4px',
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                  >
                    <option value="sentiment">Sentiment Classification</option>
                    <option value="keyword_match">Keyword Rule Match</option>
                    <option value="variable">Variable / API Response Check</option>
                    <option value="api_status">HTTP API Status Code</option>
                  </select>

                  {selectedNode.data.conditionType === 'variable' && (
                    <div style={{ marginTop: '10px' }}>
                      <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', fontWeight: 700 }}>
                        Variable Path (click chip to insert)
                      </label>
                      <VariableChipsBar
                        chips={flowVariableChips}
                        stripBraces
                        onInsert={(val) =>
                          handleInsertVariable(
                            'variablePath',
                            selectedNode.data.variablePath || '',
                            val,
                            `cond-path-${selectedNode.id}`,
                          )
                        }
                      />
                      <input
                        ref={(el) => {
                          inputRefs.current[`cond-path-${selectedNode.id}`] = el;
                        }}
                        type="text"
                        placeholder="e.g. api.order_status or vars.tier"
                        value={selectedNode.data.variablePath || ''}
                        onChange={(e) => handleUpdateNodeConfig('variablePath', e.target.value)}
                        style={{
                          width: '100%',
                          padding: '7px 10px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '12px',
                          fontFamily: 'var(--font-mono)',
                        }}
                      />
                    </div>
                  )}

                  {(selectedNode.data.conditionType === 'variable' || selectedNode.data.conditionType === 'api_status') && (
                    <div style={{ marginTop: '10px' }}>
                      <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', fontWeight: 700 }}>Operator</label>
                      <select
                        value={selectedNode.data.operator || 'equals'}
                        onChange={(e) => handleUpdateNodeConfig('operator', e.target.value)}
                        style={{
                          width: '100%',
                          padding: '7px 10px',
                          marginTop: '4px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '12px',
                        }}
                      >
                        <option value="equals">equals</option>
                        <option value="not_equals">not_equals</option>
                        <option value="contains">contains</option>
                        <option value="in">in (comma list)</option>
                        <option value="gt">greater than (&gt;)</option>
                        <option value="lt">less than (&lt;)</option>
                        <option value="exists">exists</option>
                      </select>
                    </div>
                  )}

                  {selectedNode.data.conditionType !== 'sentiment' && (
                    <div style={{ marginTop: '10px' }}>
                      <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', fontWeight: 700 }}>
                        {selectedNode.data.conditionType === 'api_status' ? 'Expected Status (e.g. 200)' : 'Match Value'}
                      </label>
                      <input
                        type="text"
                        placeholder={selectedNode.data.conditionType === 'api_status' ? '200' : 'e.g. shipped, refund'}
                        value={selectedNode.data.value || ''}
                        onChange={(e) => handleUpdateNodeConfig('value', e.target.value)}
                        style={{
                          width: '100%',
                          padding: '7px 10px',
                          marginTop: '4px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '12px',
                        }}
                      />
                      <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', marginTop: '5px' }}>
                        Tip: Label outgoing edges <code>true</code> / <code>false</code>, <code>success</code> / <code>error</code>, or{' '}
                        <code>200</code>.
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* API CALL / HTTP REQUEST CONFIG */}
              {(selectedNode.type === 'api_call' || selectedNode.type === 'http_request') && (
                <div
                  style={{
                    background: 'var(--bg-tertiary)',
                    padding: '12px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <div style={{ width: '92px' }}>
                        <label style={{ fontSize: '10px', color: 'var(--text-secondary)', fontWeight: 700 }}>METHOD</label>
                        <select
                          value={selectedNode.data.method || 'GET'}
                          onChange={(e) => handleUpdateNodeConfig('method', e.target.value)}
                          style={{
                            width: '100%',
                            padding: '7px 6px',
                            marginTop: '4px',
                            background: 'var(--bg-primary)',
                            border: '1px solid var(--border-color)',
                            color: 'var(--color-primary)',
                            borderRadius: '6px',
                            fontSize: '12px',
                            fontWeight: 800,
                          }}
                        >
                          <option value="GET">GET</option>
                          <option value="POST">POST</option>
                          <option value="PUT">PUT</option>
                          <option value="PATCH">PATCH</option>
                          <option value="DELETE">DELETE</option>
                        </select>
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <label style={{ fontSize: '10px', color: 'var(--text-secondary)', fontWeight: 700 }}>ENDPOINT URL</label>
                        <input
                          ref={(el) => {
                            inputRefs.current[`api-url-${selectedNode.id}`] = el;
                          }}
                          type="text"
                          value={selectedNode.data.url || ''}
                          onChange={(e) => handleUpdateNodeConfig('url', e.target.value)}
                          placeholder="https://api.store.com/orders/{{trigger.orderId}}"
                          style={{
                            width: '100%',
                            padding: '7px 9px',
                            marginTop: '4px',
                            background: 'var(--bg-primary)',
                            border: '1px solid var(--border-color)',
                            color: 'var(--text-primary)',
                            borderRadius: '6px',
                            fontSize: '11.5px',
                            fontFamily: 'var(--font-mono)',
                          }}
                        />
                      </div>
                    </div>
                    <VariableChipsBar
                      chips={flowVariableChips.filter((c) => c.group !== 'api')}
                      onInsert={(val) =>
                        handleInsertVariable('url', selectedNode.data.url || '', val, `api-url-${selectedNode.id}`)
                      }
                    />
                  </div>

                  <div>
                    <label style={{ fontSize: '10px', color: 'var(--text-secondary)', fontWeight: 700 }}>AUTHENTICATION</label>
                    <select
                      value={selectedNode.data.authType || 'none'}
                      onChange={(e) => handleUpdateNodeConfig('authType', e.target.value)}
                      style={{
                        width: '100%',
                        padding: '7px 10px',
                        marginTop: '4px',
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                        borderRadius: '6px',
                        fontSize: '12px',
                      }}
                    >
                      <option value="none">None (Public Endpoint)</option>
                      <option value="bearer">Bearer Token</option>
                      <option value="api_key">API Key Header</option>
                      <option value="basic">Basic Auth (Username / Password)</option>
                      <option value="custom">Custom Headers Only</option>
                    </select>
                  </div>

                  {selectedNode.data.authType === 'bearer' && (
                    <div>
                      <label style={{ fontSize: '10px', color: 'var(--text-secondary)', fontWeight: 700 }}>BEARER TOKEN</label>
                      <input
                        type="password"
                        value={selectedNode.data.authToken || ''}
                        onChange={(e) => handleUpdateNodeConfig('authToken', e.target.value)}
                        placeholder="sk_live_... or {{vars.api_token}}"
                        style={{
                          width: '100%',
                          padding: '7px 9px',
                          marginTop: '4px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '12px',
                        }}
                      />
                    </div>
                  )}

                  {selectedNode.data.authType === 'api_key' && (
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        type="text"
                        value={selectedNode.data.apiKeyHeader || 'x-api-key'}
                        onChange={(e) => handleUpdateNodeConfig('apiKeyHeader', e.target.value)}
                        placeholder="Header (x-api-key)"
                        style={{
                          flex: 1,
                          minWidth: 0,
                          padding: '7px 9px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '11.5px',
                          fontFamily: 'var(--font-mono)',
                        }}
                      />
                      <input
                        type="password"
                        value={selectedNode.data.apiKeyValue || ''}
                        onChange={(e) => handleUpdateNodeConfig('apiKeyValue', e.target.value)}
                        placeholder="API Key Value"
                        style={{
                          flex: 1,
                          minWidth: 0,
                          padding: '7px 9px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '11.5px',
                        }}
                      />
                    </div>
                  )}

                  {selectedNode.data.authType === 'basic' && (
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        type="text"
                        value={selectedNode.data.basicUsername || ''}
                        onChange={(e) => handleUpdateNodeConfig('basicUsername', e.target.value)}
                        placeholder="Username"
                        style={{
                          flex: 1,
                          minWidth: 0,
                          padding: '7px 9px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '11.5px',
                        }}
                      />
                      <input
                        type="password"
                        value={selectedNode.data.basicPassword || ''}
                        onChange={(e) => handleUpdateNodeConfig('basicPassword', e.target.value)}
                        placeholder="Password"
                        style={{
                          flex: 1,
                          minWidth: 0,
                          padding: '7px 9px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '11.5px',
                        }}
                      />
                    </div>
                  )}

                  <KeyValueRowEditor
                    label="Headers"
                    resetKey={`${selectedNode.id}-headers`}
                    value={selectedNode.data.headers}
                    onChange={(next) => handleUpdateNodeConfig('headers', next)}
                    keyPlaceholder="X-Store-Id"
                    valuePlaceholder="{{vars.storeId}}"
                    addButtonLabel="+ Add Header"
                  />

                  <KeyValueRowEditor
                    label="Query Parameters"
                    resetKey={`${selectedNode.id}-query`}
                    value={selectedNode.data.queryParams}
                    onChange={(next) => handleUpdateNodeConfig('queryParams', next)}
                    keyPlaceholder="orderId"
                    valuePlaceholder="{{trigger.orderId}}"
                    addButtonLabel="+ Add Query Param"
                  />

                  {['POST', 'PUT', 'PATCH'].includes((selectedNode.data.method || 'GET').toUpperCase()) && (() => {
                    const bodyStr =
                      typeof selectedNode.data.body === 'string'
                        ? selectedNode.data.body
                        : selectedNode.data.body
                        ? JSON.stringify(selectedNode.data.body, null, 2)
                        : '';
                    const bodyCheck = formatJsonValidity(bodyStr);
                    return (
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', fontWeight: 700 }}>
                            JSON BODY
                          </label>
                          {bodyStr.trim() && (
                            <span style={{ fontSize: '10px', fontWeight: 700, color: bodyCheck.valid ? 'var(--color-success)' : 'var(--color-error)' }}>
                              {bodyCheck.valid ? 'Valid JSON' : 'Invalid JSON'}
                            </span>
                          )}
                        </div>
                        <VariableChipsBar
                          chips={flowVariableChips}
                          onInsert={(val) => handleInsertVariable('body', bodyStr, val, `api-body-${selectedNode.id}`)}
                        />
                        <textarea
                          ref={(el) => {
                            inputRefs.current[`api-body-${selectedNode.id}`] = el;
                          }}
                          rows={4}
                          value={bodyStr}
                          onChange={(e) => handleUpdateNodeConfig('body', e.target.value)}
                          placeholder={'{\n  "phone": "{{contact.phone}}",\n  "orderId": "{{trigger.orderId}}"\n}'}
                          style={{
                            width: '100%',
                            padding: '7px 9px',
                            background: 'var(--bg-primary)',
                            border: `1px solid ${bodyCheck.valid ? 'var(--border-color)' : 'var(--color-error)'}`,
                            color: 'var(--text-primary)',
                            borderRadius: '6px',
                            fontSize: '11.5px',
                            fontFamily: 'var(--font-mono)',
                          }}
                        />
                      </div>
                    );
                  })()}

                  <KeyValueRowEditor
                    label="Response Field Mapping ({{api.*}})"
                    resetKey={`${selectedNode.id}-mapping`}
                    value={selectedNode.data.responseMapping}
                    onChange={(next) => handleUpdateNodeConfig('responseMapping', next)}
                    keyPlaceholder="order_status"
                    valuePlaceholder="data.status"
                    addButtonLabel="+ Add Field Mapping"
                    hint="Mapped keys become {{api.<key>}} chips in Send Message, Condition & Webhook nodes."
                  />

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <div style={{ flex: 1 }}>
                      <label style={{ fontSize: '10px', color: 'var(--text-secondary)', fontWeight: 700 }}>TIMEOUT (MS)</label>
                      <input
                        type="number"
                        min={500}
                        max={30000}
                        value={selectedNode.data.timeoutMs ?? 5000}
                        onChange={(e) => handleUpdateNodeConfig('timeoutMs', Number(e.target.value) || 5000)}
                        style={{
                          width: '100%',
                          padding: '6px 8px',
                          marginTop: '3px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '11.5px',
                        }}
                      />
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', marginTop: '14px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={selectedNode.data.continueOnError !== false}
                        onChange={(e) => handleUpdateNodeConfig('continueOnError', e.target.checked)}
                      />
                      <span>Continue on error</span>
                    </label>
                  </div>

                  {/* LIVE TEST API CALL PANEL */}
                  <div
                    style={{
                      marginTop: '4px',
                      padding: '10px',
                      borderRadius: '8px',
                      background: 'var(--color-surface)',
                      border: '1px solid var(--color-border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--color-foreground)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <Icon name="zap" size={13} style={{ color: 'var(--color-primary)' }} />
                        <span>Live API Tester</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowSampleVars(!showSampleVars)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--color-primary)',
                          fontSize: '10.5px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {showSampleVars ? 'Hide Sample Vars' : 'Sample Variables'}
                      </button>
                    </div>

                    {showSampleVars && (
                      <div style={{ padding: '8px', borderRadius: '6px', background: 'var(--color-surface-secondary)' }}>
                        <KeyValueRowEditor
                          label="Sample Variables for Test"
                          resetKey="live-test-sample-vars"
                          value={sampleVariables}
                          onChange={setSampleVariables}
                          keyPlaceholder="orderId"
                          valuePlaceholder="ORD-1024"
                          addButtonLabel="+ Add Sample Var"
                          allowRawJson={false}
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleTestApiCallLive}
                      disabled={testingApiCall}
                      style={{ width: '100%', justifyContent: 'center' }}
                    >
                      <Icon name={testingApiCall ? 'spinner' : 'play'} size={12} className={testingApiCall ? 'spin' : undefined} />
                      <span>{testingApiCall ? 'Testing Live Request...' : 'Test Request Live'}</span>
                    </button>

                    {apiTestResult && (
                      <div
                        style={{
                          padding: '9px',
                          borderRadius: '7px',
                          background: 'var(--color-surface-secondary)',
                          border: `1px solid ${apiTestResult.ok ? 'var(--color-success)' : 'var(--color-error)'}`,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                          <span
                            className={`badge ${apiTestResult.ok ? 'badge-success' : 'badge-error'}`}
                            style={{ fontSize: '10.5px', padding: '3px 8px' }}
                          >
                            {apiTestResult.statusCode ? `HTTP ${apiTestResult.statusCode}` : 'ERR'}{' '}
                            {apiTestResult.ok ? 'OK' : 'FAILED'}
                          </span>
                          <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-secondary)' }}>
                            {apiTestResult.latencyMs} ms
                          </span>
                        </div>

                        {apiTestResult.url && (
                          <div style={{ fontSize: '10px', fontFamily: 'var(--font-mono)', color: 'var(--color-foreground-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {apiTestResult.method || 'GET'} {apiTestResult.url}
                          </div>
                        )}

                        {apiTestResult.error && (
                          <div style={{ fontSize: '11px', color: 'var(--color-error)', wordBreak: 'break-word' }}>
                            {apiTestResult.error}
                          </div>
                        )}

                        {apiTestResult.extractedPaths && apiTestResult.extractedPaths.length > 0 && (
                          <div>
                            <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--color-foreground-secondary)', textTransform: 'uppercase', marginBottom: '4px' }}>
                              Click JSON Field to Map → {'{{api.*}}'}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '145px', overflowY: 'auto' }}>
                              {apiTestResult.extractedPaths.map((item) => {
                                const alreadyMapped = Object.values(selectedNode.data.responseMapping || {}).includes(item.path);
                                return (
                                  <button
                                    key={item.path}
                                    type="button"
                                    onClick={() => handleMapExtractedField(item.suggestedKey, item.path)}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      gap: '6px',
                                      padding: '5px 7px',
                                      borderRadius: '5px',
                                      border: `1px solid ${alreadyMapped ? 'var(--color-success)' : 'var(--color-border)'}`,
                                      background: alreadyMapped ? 'var(--color-success-muted)' : 'var(--color-surface)',
                                      color: 'var(--color-foreground)',
                                      fontSize: '10.5px',
                                      cursor: 'pointer',
                                      textAlign: 'left',
                                    }}
                                    title={`Map ${item.path} to {{api.${item.suggestedKey}}}`}
                                  >
                                    <div style={{ minWidth: 0, flex: 1 }}>
                                      <div style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        {item.path}
                                        {item.type && (
                                          <span style={{ marginLeft: '5px', fontSize: '9px', fontWeight: 600, color: 'var(--color-foreground-muted)' }}>
                                            ({item.type})
                                          </span>
                                        )}
                                      </div>
                                      <div style={{ fontSize: '10px', color: 'var(--color-foreground-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        {item.preview}
                                      </div>
                                    </div>
                                    <span
                                      style={{
                                        fontSize: '10px',
                                        fontWeight: 700,
                                        color: alreadyMapped ? 'var(--color-success)' : 'var(--color-primary)',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      {alreadyMapped ? 'Mapped ✓' : `+ {{api.${item.suggestedKey}}}`}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {apiTestResult.rawResponse !== undefined && apiTestResult.rawResponse !== null && (
                          <div>
                            <button
                              type="button"
                              onClick={() => setShowRawApiJson(!showRawApiJson)}
                              style={{
                                border: 'none',
                                background: 'transparent',
                                padding: 0,
                                fontSize: '10px',
                                fontWeight: 700,
                                color: 'var(--color-foreground-secondary)',
                                cursor: 'pointer',
                              }}
                            >
                              {showRawApiJson ? '▾ Hide JSON Preview' : '▸ Show JSON Preview'}
                            </button>
                            {showRawApiJson && (
                              <pre
                                style={{
                                  margin: '4px 0 0',
                                  padding: '8px',
                                  borderRadius: '6px',
                                  background: '#0F172A',
                                  color: '#F8FAFC',
                                  fontSize: '10.5px',
                                  maxHeight: '140px',
                                  overflow: 'auto',
                                  whiteSpace: 'pre-wrap',
                                  wordBreak: 'break-word',
                                }}
                              >
                                {typeof apiTestResult.rawResponse === 'string'
                                  ? apiTestResult.rawResponse
                                  : JSON.stringify(apiTestResult.rawResponse, null, 2)}
                              </pre>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* WEBHOOK DISPATCH CONFIG */}
              {selectedNode.type === 'webhook_dispatch' && (
                <div
                  style={{
                    background: 'var(--bg-tertiary)',
                    padding: '12px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div>
                    <label style={{ fontSize: '10px', color: 'var(--text-secondary)', fontWeight: 700 }}>WEBHOOK EVENT NAME</label>
                    <input
                      type="text"
                      value={selectedNode.data.webhookEvent || 'flow.executed'}
                      onChange={(e) => handleUpdateNodeConfig('webhookEvent', e.target.value)}
                      placeholder="flow.executed or flow.api_completed"
                      style={{
                        width: '100%',
                        padding: '7px 9px',
                        marginTop: '4px',
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                        borderRadius: '6px',
                        fontSize: '12px',
                        fontFamily: 'var(--font-mono)',
                      }}
                    />
                  </div>

                  {webhooks.length > 0 && (
                    <div>
                      <label style={{ fontSize: '10px', color: 'var(--text-secondary)', fontWeight: 700 }}>
                        TARGET WORKSPACE APPLICATIONS
                      </label>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', marginTop: '5px', maxHeight: '135px', overflowY: 'auto' }}>
                        {webhooks.map((wh) => {
                          const id = wh._id || wh.id || '';
                          const checked = (selectedNode.data.targetWebhookIds || []).includes(id);
                          return (
                            <label
                              key={id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                padding: '6px 8px',
                                borderRadius: '6px',
                                background: checked ? 'var(--color-primary-muted)' : 'var(--bg-primary)',
                                border: `1px solid ${checked ? 'var(--color-primary)' : 'var(--border-color)'}`,
                                fontSize: '11.5px',
                                cursor: 'pointer',
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const curr = selectedNode.data.targetWebhookIds || [];
                                  handleUpdateNodeConfig(
                                    'targetWebhookIds',
                                    e.target.checked ? [...curr, id] : curr.filter((x: string) => x !== id),
                                  );
                                }}
                              />
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {wh.description}
                                </div>
                                <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {wh.url}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <StringListRowEditor
                    label="External Webhook URLs"
                    values={selectedNode.data.externalWebhookUrls || []}
                    onChange={(next) => handleUpdateNodeConfig('externalWebhookUrls', next)}
                    placeholder="https://crm.example.com/hooks/flow"
                    addButtonLabel="+ Add Target URL"
                  />

                  {(() => {
                    const payloadStr =
                      typeof selectedNode.data.webhookPayload === 'string'
                        ? selectedNode.data.webhookPayload
                        : selectedNode.data.webhookPayload
                        ? JSON.stringify(selectedNode.data.webhookPayload, null, 2)
                        : '';
                    const payloadCheck = formatJsonValidity(payloadStr);
                    return (
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <label style={{ fontSize: '10px', color: 'var(--text-secondary)', fontWeight: 700 }}>JSON PAYLOAD</label>
                          {payloadStr.trim() && (
                            <span style={{ fontSize: '10px', fontWeight: 700, color: payloadCheck.valid ? 'var(--color-success)' : 'var(--color-error)' }}>
                              {payloadCheck.valid ? 'Valid JSON' : 'Invalid JSON'}
                            </span>
                          )}
                        </div>
                        <VariableChipsBar
                          chips={flowVariableChips}
                          onInsert={(val) =>
                            handleInsertVariable('webhookPayload', payloadStr, val, `wh-payload-${selectedNode.id}`)
                          }
                        />
                        <textarea
                          ref={(el) => {
                            inputRefs.current[`wh-payload-${selectedNode.id}`] = el;
                          }}
                          rows={4}
                          value={payloadStr}
                          onChange={(e) => handleUpdateNodeConfig('webhookPayload', e.target.value)}
                          placeholder={'{\n  "orderId": "{{api.order_id}}",\n  "phone": "{{contact.phone}}"\n}'}
                          style={{
                            width: '100%',
                            padding: '7px 9px',
                            background: 'var(--bg-primary)',
                            border: `1px solid ${payloadCheck.valid ? 'var(--border-color)' : 'var(--color-error)'}`,
                            color: 'var(--text-primary)',
                            borderRadius: '6px',
                            fontSize: '11.5px',
                            fontFamily: 'var(--font-mono)',
                          }}
                        />
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* SEND MESSAGE CONFIG */}
              {selectedNode.type === 'send_message' && (
                <div style={{ background: 'var(--bg-tertiary)', padding: '12px', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
                  <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                    Outbound Message Text (click chip to insert)
                  </label>
                  <VariableChipsBar
                    chips={flowVariableChips}
                    onInsert={(val) =>
                      handleInsertVariable(
                        'messageText',
                        selectedNode.data.messageText || '',
                        val,
                        `msg-text-${selectedNode.id}`,
                      )
                    }
                  />
                  <textarea
                    ref={(el) => {
                      inputRefs.current[`msg-text-${selectedNode.id}`] = el;
                    }}
                    rows={5}
                    value={selectedNode.data.messageText || ''}
                    onChange={(e) => handleUpdateNodeConfig('messageText', e.target.value)}
                    placeholder="Hi {{contact.name}}, order {{api.order_id}} status: {{api.order_status}}"
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      borderRadius: '6px',
                      fontSize: '12.5px',
                      lineHeight: 1.45,
                      outline: 'none',
                    }}
                  />
                </div>
              )}

              {/* AI RESPOND CONFIG */}
              {selectedNode.type === 'ai_respond' && (
                <div style={{ background: 'var(--bg-tertiary)', padding: '12px', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
                  <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                    AI Gemini System Prompt
                  </label>
                  <textarea
                    rows={4}
                    value={selectedNode.data.systemPrompt || ''}
                    onChange={(e) => handleUpdateNodeConfig('systemPrompt', e.target.value)}
                    placeholder="e.g. Respond as a friendly customer service AI assistant..."
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      marginTop: '4px',
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      borderRadius: '6px',
                      fontSize: '12px',
                      outline: 'none',
                    }}
                  />
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px' }}>
                    <input
                      type="checkbox"
                      id="useKb"
                      checked={selectedNode.data.useKnowledgeBase !== false}
                      onChange={(e) => handleUpdateNodeConfig('useKnowledgeBase', e.target.checked)}
                    />
                    <label htmlFor="useKb" style={{ fontSize: '12px', color: 'var(--text-primary)', cursor: 'pointer' }}>
                      Use Knowledge Base RAG Search
                    </label>
                  </div>
                </div>
              )}

              {/* ACTION CONFIG */}
              {selectedNode.type === 'action' && (
                <div style={{ background: 'var(--bg-tertiary)', padding: '12px', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
                  <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                    Action Type
                  </label>
                  <select
                    value={selectedNode.data.actionType || 'add_tag'}
                    onChange={(e) => handleUpdateNodeConfig('actionType', e.target.value)}
                    style={{
                      width: '100%',
                      padding: '7px 10px',
                      marginTop: '4px',
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                  >
                    <option value="add_tag">Add Contact Tag</option>
                    <option value="remove_tag">Remove Contact Tag</option>
                    <option value="update_lead_status">Update Lead Status</option>
                    <option value="set_variable">Set Flow Variable</option>
                    <option value="dispatch_webhook">Dispatch Webhook</option>
                  </select>

                  {(selectedNode.data.actionType === 'add_tag' ||
                    selectedNode.data.actionType === 'remove_tag' ||
                    !selectedNode.data.actionType) && (
                    <div style={{ marginTop: '10px' }}>
                      <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', fontWeight: 700 }}>Tag Name</label>
                      <input
                        type="text"
                        placeholder="e.g. lead, vip, interested"
                        value={selectedNode.data.tagName || ''}
                        onChange={(e) => handleUpdateNodeConfig('tagName', e.target.value)}
                        style={{
                          width: '100%',
                          padding: '7px 10px',
                          marginTop: '4px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '12px',
                        }}
                      />
                    </div>
                  )}

                  {selectedNode.data.actionType === 'update_lead_status' && (
                    <div style={{ marginTop: '10px' }}>
                      <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', fontWeight: 700 }}>Lead Status</label>
                      <input
                        type="text"
                        placeholder="e.g. qualified, converted"
                        value={selectedNode.data.leadStatus || ''}
                        onChange={(e) => handleUpdateNodeConfig('leadStatus', e.target.value)}
                        style={{
                          width: '100%',
                          padding: '7px 10px',
                          marginTop: '4px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '12px',
                        }}
                      />
                    </div>
                  )}

                  {selectedNode.data.actionType === 'set_variable' && (
                    <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <input
                        type="text"
                        placeholder="Variable Name"
                        value={selectedNode.data.variableName || ''}
                        onChange={(e) => handleUpdateNodeConfig('variableName', e.target.value)}
                        style={{
                          width: '100%',
                          padding: '7px 10px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '12px',
                        }}
                      />
                      <VariableChipsBar
                        chips={flowVariableChips}
                        onInsert={(val) =>
                          handleInsertVariable(
                            'variableValue',
                            selectedNode.data.variableValue || '',
                            val,
                            `action-var-${selectedNode.id}`,
                          )
                        }
                      />
                      <input
                        ref={(el) => {
                          inputRefs.current[`action-var-${selectedNode.id}`] = el;
                        }}
                        type="text"
                        placeholder="Variable Value ({{api.order_status}})"
                        value={selectedNode.data.variableValue || ''}
                        onChange={(e) => handleUpdateNodeConfig('variableValue', e.target.value)}
                        style={{
                          width: '100%',
                          padding: '7px 10px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '12px',
                        }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* HUMAN HANDOFF CONFIG */}
              {selectedNode.type === 'human_handoff' && (
                <div style={{ background: 'var(--bg-tertiary)', padding: '12px', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
                  <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                    Escalation Reason
                  </label>
                  <input
                    type="text"
                    value={selectedNode.data.reason || ''}
                    onChange={(e) => handleUpdateNodeConfig('reason', e.target.value)}
                    placeholder="e.g. Negative sentiment escalation"
                    style={{
                      width: '100%',
                      padding: '7px 10px',
                      marginTop: '4px',
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                  />
                </div>
              )}

              {/* Edge Connection Section */}
              <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '12px' }}>
                <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
                  Connect to Target Node
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <select
                    value={targetNodeId}
                    onChange={(e) => setTargetNodeId(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '7px 10px',
                      background: 'var(--bg-tertiary)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      borderRadius: '6px',
                      fontSize: '12px',
                      outline: 'none',
                    }}
                  >
                    <option value="">Select Target Node...</option>
                    {activeFlow?.nodes
                      .filter((n) => n.id !== selectedNode.id)
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.data.label} (ID: {n.id})
                        </option>
                      ))}
                  </select>

                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      type="text"
                      placeholder="Route Label (true, false, default)"
                      value={edgeLabelInput}
                      onChange={(e) => setEdgeLabelInput(e.target.value)}
                      style={{
                        flex: 1,
                        padding: '7px 10px',
                        background: 'var(--bg-tertiary)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                        borderRadius: '6px',
                        fontSize: '12px',
                        outline: 'none',
                      }}
                    />
                    <button
                      type="button"
                      onClick={handleAddEdge}
                      disabled={!targetNodeId}
                      className="btn btn-primary btn-sm"
                    >
                      Connect
                    </button>
                  </div>
                </div>
              </div>

              {/* Outgoing connectors list */}
              {outgoingEdges.length > 0 && (
                <div>
                  <label style={{ fontSize: '10.5px', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
                    Outgoing Connections
                  </label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    {outgoingEdges.map((ed) => (
                      <div
                        key={ed.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '6px 10px',
                          background: 'var(--bg-tertiary)',
                          borderRadius: '6px',
                          fontSize: '12px',
                          border: '1px solid var(--border-color)',
                        }}
                      >
                        <span style={{ color: 'var(--text-primary)' }}>
                          To Node {ed.target} {ed.label ? `(${ed.label})` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteEdge(ed.id)}
                          style={{ border: 'none', background: 'transparent', color: 'var(--sentiment-urgent)', cursor: 'pointer' }}
                        >
                          <Icon name="close" size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => handleDeleteNode(selectedNode.id)}
                style={{
                  marginTop: '8px',
                  padding: '8px',
                  borderRadius: '6px',
                  border: '1px solid rgba(220, 38, 38, 0.3)',
                  background: 'var(--color-error-muted)',
                  color: 'var(--sentiment-urgent)',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Delete Component Node
              </button>
            </div>
          ) : selectedEdgeId ? (
            <div>
              <div style={{ fontSize: '13px', color: 'var(--text-primary)', fontWeight: 700, marginBottom: '10px' }}>
                Connector Selected: {selectedEdgeId}
              </div>
              <button
                type="button"
                onClick={() => handleDeleteEdge(selectedEdgeId)}
                style={{
                  width: '100%',
                  padding: '8px',
                  borderRadius: '6px',
                  border: '1px solid rgba(220, 38, 38, 0.3)',
                  background: 'var(--color-error-muted)',
                  color: 'var(--sentiment-urgent)',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Delete Connector Line
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                Select a node on the canvas to configure its properties, or configure flow-level outbound webhook targets below.
              </div>

              {activeFlow && (
                <div
                  style={{
                    background: 'var(--bg-tertiary)',
                    padding: '12px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Icon name="webhook" size={13} style={{ color: 'var(--color-primary)' }} />
                    <span>Flow Outbound Webhooks</span>
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                    Transmit <code>flow.executed</code> and <code>flow.api_completed</code> events to multiple applications:
                  </div>

                  {webhooks.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '150px', overflowY: 'auto' }}>
                      {webhooks.map((wh) => {
                        const whId = wh._id || wh.id || '';
                        const isChecked = (activeFlow.targetWebhookIds || []).includes(whId);
                        return (
                          <label
                            key={whId}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              padding: '6px 8px',
                              borderRadius: '6px',
                              background: isChecked ? 'var(--color-primary-muted)' : 'var(--bg-primary)',
                              border: `1px solid ${isChecked ? 'var(--color-primary)' : 'var(--border-color)'}`,
                              fontSize: '12px',
                              cursor: 'pointer',
                            }}
                          >
                            <input type="checkbox" checked={isChecked} onChange={() => toggleFlowWebhookId(whId)} />
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {wh.description}
                              </div>
                              <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {wh.url}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      No workspace webhooks registered yet.
                    </div>
                  )}

                  <div>
                    <label style={{ fontSize: '10px', color: 'var(--text-secondary)', fontWeight: 700 }}>ADD EXTERNAL WEBHOOK URL</label>
                    <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                      <input
                        type="url"
                        value={externalWebhookInput}
                        onChange={(e) => setExternalWebhookInput(e.target.value)}
                        placeholder="https://crm.example.com/hook"
                        style={{
                          flex: 1,
                          minWidth: 0,
                          padding: '6px 8px',
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: '6px',
                          fontSize: '11.5px',
                        }}
                      />
                      <button type="button" onClick={addFlowExternalWebhookUrl} className="btn btn-primary btn-sm">
                        Add
                      </button>
                    </div>
                    {(activeFlow.externalWebhookUrls || []).length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px' }}>
                        {(activeFlow.externalWebhookUrls || []).map((url) => (
                          <div
                            key={url}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '5px 8px',
                              background: 'var(--bg-primary)',
                              border: '1px solid var(--border-color)',
                              borderRadius: '5px',
                              fontSize: '10.5px',
                              fontFamily: 'var(--font-mono)',
                            }}
                          >
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{url}</span>
                            <button
                              type="button"
                              onClick={() => removeFlowExternalWebhookUrl(url)}
                              style={{ border: 'none', background: 'transparent', color: 'var(--sentiment-urgent)', cursor: 'pointer' }}
                            >
                              <Icon name="close" size={11} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Simulator Modal Drawer */}
      {showSimulator && (
        <div
          style={{
            position: 'absolute',
            bottom: '20px',
            right: '400px',
            width: '460px',
            maxWidth: 'calc(100vw - 440px)',
            backgroundColor: 'var(--bg-secondary)',
            border: '1px solid var(--color-primary)',
            borderRadius: '14px',
            padding: '16px',
            boxShadow: 'var(--shadow-xl)',
            zIndex: 100,
            maxHeight: '80vh',
            overflowY: 'auto',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Icon name="play" size={14} style={{ color: 'var(--color-primary)' }} />
              <span>Interactive Flow Execution Simulator</span>
            </h4>
            <button type="button" onClick={() => setShowSimulator(false)} className="btn-close" title="Close">
              <Icon name="close" size={14} />
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div>
              <label style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 700 }}>
                Test Inbound Message <span style={{ fontWeight: 500, color: 'var(--text-muted)' }}>(optional for API Trigger)</span>
              </label>
              <input
                type="text"
                value={simInputMessage}
                onChange={(e) => setSimInputMessage(e.target.value)}
                placeholder="e.g. Hello, check order ORD-1024"
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  marginTop: '4px',
                  background: 'var(--bg-tertiary)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                  borderRadius: '6px',
                  fontSize: '12px',
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 700 }}>Recipient Phone</label>
                <input
                  type="text"
                  value={simRecipientPhone}
                  onChange={(e) => setSimRecipientPhone(e.target.value)}
                  placeholder="+15551234567"
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    marginTop: '4px',
                    background: 'var(--bg-tertiary)',
                    border: '1px solid var(--border-color)',
                    color: 'var(--text-primary)',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 700 }}>Recipient Name</label>
                <input
                  type="text"
                  value={simRecipientName}
                  onChange={(e) => setSimRecipientName(e.target.value)}
                  placeholder="Priya Sharma"
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    marginTop: '4px',
                    background: 'var(--bg-tertiary)',
                    border: '1px solid var(--border-color)',
                    color: 'var(--text-primary)',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                />
              </div>
              <div style={{ width: '110px' }}>
                <label style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 700 }}>Sentiment</label>
                <select
                  value={simSentiment}
                  onChange={(e) => setSimSentiment(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '7px 8px',
                    marginTop: '4px',
                    background: 'var(--bg-tertiary)',
                    border: '1px solid var(--border-color)',
                    color: 'var(--text-primary)',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                >
                  <option value="positive">positive</option>
                  <option value="neutral">neutral</option>
                  <option value="negative">negative</option>
                  <option value="urgent">urgent</option>
                </select>
              </div>
            </div>

            <div style={{ padding: '10px', borderRadius: '8px', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)' }}>
              <KeyValueRowEditor
                label="Trigger & Flow Variables"
                resetKey="sim-variables"
                value={simVariablesRecord}
                onChange={setSimVariablesRecord}
                keyPlaceholder="orderId"
                valuePlaceholder="ORD-1024"
                addButtonLabel="+ Add Variable"
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" onClick={handleRunSimulation} disabled={simRunning} className="btn btn-primary btn-sm">
                <Icon name={simRunning ? 'spinner' : 'play'} size={12} className={simRunning ? 'spin' : undefined} />
                <span>{simRunning ? 'Executing...' : 'Run Simulation'}</span>
              </button>
            </div>

            {simResult && (
              <div
                style={{
                  marginTop: '4px',
                  padding: '10px',
                  background: 'var(--bg-tertiary)',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  maxHeight: '220px',
                  overflowY: 'auto',
                }}
              >
                <div
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 700,
                    color: simResult.executed ? 'var(--sentiment-positive)' : 'var(--sentiment-urgent)',
                    marginBottom: '6px',
                  }}
                >
                  {simResult.executed ? `Flow Executed: ${simResult.flowName}` : `Execution Skipped: ${simResult.reason}`}
                </div>

                {simResult.actionsTaken && simResult.actionsTaken.length > 0 && (
                  <div style={{ marginBottom: '6px' }}>
                    <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-secondary)' }}>ACTIONS TAKEN:</div>
                    {simResult.actionsTaken.map((act: string, idx: number) => (
                      <div key={idx} style={{ fontSize: '11px', color: 'var(--color-primary)', fontFamily: 'var(--font-mono)' }}>
                        • {act}
                      </div>
                    ))}
                  </div>
                )}

                {simResult.variables && Object.keys(simResult.variables).length > 0 && (
                  <div style={{ marginBottom: '6px' }}>
                    <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-secondary)' }}>EXTRACTED VARIABLES:</div>
                    <pre style={{ margin: '2px 0 0', fontSize: '10.5px', color: 'var(--text-primary)', whiteSpace: 'pre-wrap' }}>
                      {JSON.stringify(simResult.variables, null, 2)}
                    </pre>
                  </div>
                )}

                {simResult.executionLog && (
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-secondary)' }}>EXECUTION LOG:</div>
                    {simResult.executionLog.map((log: any, idx: number) => (
                      <div key={idx} style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                        [{log.type}] Node {log.nodeId}: {log.detail}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Blueprints Picker Modal */}
      {showBlueprintsModal && (
        <div
          className="modal-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: '20px',
          }}
          onClick={() => setShowBlueprintsModal(false)}
        >
          <div
            className="modal-container card"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '880px',
              maxHeight: '90vh',
              overflowY: 'auto',
              borderRadius: '16px',
              padding: '24px',
              backgroundColor: 'var(--color-surface)',
              boxShadow: 'var(--shadow-xl)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    background: 'var(--color-primary-muted)',
                    color: 'var(--color-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name="sparkles" size={20} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: 'var(--color-foreground)' }}>
                    Real-World Integration Blueprints
                  </h3>
                  <div style={{ fontSize: '12.5px', color: 'var(--color-foreground-secondary)' }}>
                    Production-ready API, WhatsApp reply, and multi-app webhook workflows ready in 1 click.
                  </div>
                </div>
              </div>
              <button type="button" className="btn-close" onClick={() => setShowBlueprintsModal(false)}>
                <Icon name="close" size={14} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '14px' }}>
              {FLOW_BLUEPRINTS.map((bp) => (
                <div
                  key={bp.id}
                  style={{
                    padding: '16px',
                    borderRadius: '12px',
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-surface-secondary)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '14px',
                  }}
                >
                  <div>
                    <span
                      style={{
                        display: 'inline-block',
                        fontSize: '10px',
                        fontWeight: 800,
                        textTransform: 'uppercase',
                        letterSpacing: '0.4px',
                        color: bp.accentColor,
                        marginBottom: '6px',
                      }}
                    >
                      {bp.category}
                    </span>
                    <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 800, color: 'var(--color-foreground)' }}>
                      {bp.title}
                    </h4>
                    <p style={{ margin: '0 0 12px', fontSize: '12px', color: 'var(--color-foreground-secondary)', lineHeight: 1.5 }}>
                      {bp.description}
                    </p>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', alignItems: 'center' }}>
                      {bp.steps.map((step, i) => (
                        <span
                          key={step}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '10.5px',
                            fontWeight: 700,
                            padding: '3px 7px',
                            borderRadius: '6px',
                            background: 'var(--color-surface)',
                            border: '1px solid var(--color-border)',
                            color: 'var(--color-foreground)',
                          }}
                        >
                          {step}
                          {i < bp.steps.length - 1 && <span style={{ color: 'var(--color-foreground-muted)' }}>→</span>}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ flex: 1, justifyContent: 'center' }}
                      disabled={applyingBlueprintId === bp.id}
                      onClick={() => handleApplyBlueprint(bp, 'create')}
                    >
                      {applyingBlueprintId === bp.id ? 'Creating...' : 'Use Blueprint'}
                    </button>
                    {activeFlow && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={applyingBlueprintId === bp.id}
                        onClick={() => handleApplyBlueprint(bp, 'replace')}
                        title="Load nodes into the currently open flow canvas"
                      >
                        Load Here
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Executions & Webhook Delivery Modal */}
      {showExecutionsModal && activeFlow && (
        <div
          className="modal-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: '20px',
          }}
          onClick={() => setShowExecutionsModal(false)}
        >
          <div
            className="modal-container card"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '940px',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              borderRadius: '16px',
              padding: '22px',
              backgroundColor: 'var(--color-surface)',
              boxShadow: 'var(--shadow-xl)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Icon name="clock" size={20} style={{ color: 'var(--color-primary)' }} />
                <div>
                  <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>
                    Executions &amp; Webhook Deliveries — {activeFlow.name}
                  </h3>
                  <div style={{ fontSize: '12px', color: 'var(--color-foreground-secondary)' }}>
                    Live trace of API triggers, extracted <code>{'{{api.*}}'}</code> variables, step logs, and multi-app webhook fan-out.
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadExecutions()} disabled={executionsLoading}>
                  <Icon name="refresh" size={13} className={executionsLoading ? 'spin' : undefined} />
                  <span>Refresh</span>
                </button>
                <button type="button" className="btn-close" onClick={() => setShowExecutionsModal(false)}>
                  <Icon name="close" size={14} />
                </button>
              </div>
            </div>

            {executionsLoading ? (
              <LoadingState message="Fetching recent flow executions..." />
            ) : executionsError ? (
              <ErrorAlert message={executionsError} onRetry={() => loadExecutions()} title="Failed to Load Executions" />
            ) : executionsList.length === 0 ? (
              <EmptyState
                title="No Executions Recorded Yet"
                description="Trigger this flow via API, inbound WhatsApp message, or the Test Flow simulator to inspect live traces here."
                icon="clock"
              />
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: '14px', minHeight: '380px', overflow: 'hidden' }}>
                {/* Left: Execution List */}
                <div style={{ borderRight: '1px solid var(--color-border)', paddingRight: '12px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {executionsList.map((ex, idx) => {
                    const key = ex.executionId || String(idx);
                    const isActive = (selectedExecution?.executionId || String(idx)) === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSelectedExecutionId(key)}
                        style={{
                          textAlign: 'left',
                          padding: '10px',
                          borderRadius: '8px',
                          border: `1px solid ${isActive ? 'var(--color-primary)' : 'var(--color-border)'}`,
                          background: isActive ? 'var(--color-primary-muted)' : 'var(--color-surface-secondary)',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                          <span
                            className={`badge ${
                              ex.status === 'failed' || !ex.executed
                                ? 'badge-error'
                                : ex.status === 'partial'
                                ? 'badge-warning'
                                : 'badge-success'
                            }`}
                            style={{ fontSize: '9.5px', padding: '2px 6px' }}
                          >
                            {ex.status ? ex.status.toUpperCase() : ex.executed ? 'COMPLETED' : ex.reason || 'SKIPPED'}
                          </span>
                          <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--color-foreground-secondary)', textTransform: 'uppercase' }}>
                            {ex.triggeredBy || 'api'}
                          </span>
                        </div>
                        <div style={{ fontSize: '11.5px', fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--color-foreground)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {ex.executionId || `Run #${idx + 1}`}
                        </div>
                        <div style={{ fontSize: '10.5px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>
                          {ex.startedAt ? new Date(ex.startedAt).toLocaleString() : 'Recent'}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Right: Selected Execution Inspector */}
                {selectedExecution && (
                  <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px', paddingRight: '4px' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '12px' }}>
                      <span className="badge badge-neutral">ID: {selectedExecution.executionId || 'N/A'}</span>
                      <span className="badge badge-info">Source: {selectedExecution.triggeredBy || 'api'}</span>
                      {selectedExecution.recipientPhone && (
                        <span className="badge badge-neutral">Phone: {selectedExecution.recipientPhone}</span>
                      )}
                      <span className="badge badge-primary">{selectedExecution.nodesExecuted?.length || 0} nodes</span>
                    </div>

                    {/* Multi-App Webhook Deliveries */}
                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: 'var(--color-foreground-secondary)', marginBottom: '6px' }}>
                        Multi-App Webhook Deliveries ({selectedExecution.webhookDeliveries?.length || 0})
                      </div>
                      {selectedExecution.webhookDeliveries && selectedExecution.webhookDeliveries.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {selectedExecution.webhookDeliveries.map((del, i) => (
                            <div
                              key={i}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                                padding: '8px 10px',
                                borderRadius: '8px',
                                background: 'var(--color-surface-secondary)',
                                border: '1px solid var(--color-border)',
                                fontSize: '12px',
                              }}
                            >
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontWeight: 700, color: 'var(--color-foreground)' }}>
                                  {del.description || del.event || 'Webhook Target'}
                                </div>
                                <div style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--color-foreground-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {del.url}
                                </div>
                                {del.error && <div style={{ fontSize: '11px', color: 'var(--color-error)', marginTop: '2px' }}>{del.error}</div>}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                {del.durationMs !== undefined && (
                                  <span style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>{del.durationMs}ms</span>
                                )}
                                <span className={`badge ${del.status === 'success' ? 'badge-success' : 'badge-error'}`} style={{ fontSize: '10px' }}>
                                  {del.status.toUpperCase()} {del.statusCode ? `(${del.statusCode})` : ''}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', fontStyle: 'italic' }}>
                          No outbound webhook deliveries recorded for this execution.
                        </div>
                      )}
                    </div>

                    {/* API Call Responses */}
                    {selectedExecution.apiResponses && selectedExecution.apiResponses.length > 0 && (
                      <div>
                        <div style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: 'var(--color-foreground-secondary)', marginBottom: '6px' }}>
                          External API Calls ({selectedExecution.apiResponses.length})
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {selectedExecution.apiResponses.map((apiRes, idx) => (
                            <div
                              key={idx}
                              style={{
                                padding: '9px 10px',
                                borderRadius: '8px',
                                background: 'var(--color-surface-secondary)',
                                border: '1px solid var(--color-border)',
                                fontSize: '12px',
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                                <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {apiRes.method} {apiRes.url}
                                </span>
                                <span className={`badge ${apiRes.ok ? 'badge-success' : 'badge-error'}`} style={{ fontSize: '10px' }}>
                                  {apiRes.statusCode ?? 'ERR'} · {apiRes.latencyMs ?? apiRes.durationMs}ms
                                </span>
                              </div>
                              {apiRes.mappedVariables && Object.keys(apiRes.mappedVariables).length > 0 && (
                                <pre style={{ margin: '6px 0 0', padding: '7px', borderRadius: '6px', background: '#0F172A', color: '#F8FAFC', fontSize: '10.5px', overflowX: 'auto' }}>
                                  {JSON.stringify(apiRes.mappedVariables, null, 2)}
                                </pre>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Extracted Variables */}
                    {selectedExecution.variables && Object.keys(selectedExecution.variables).length > 0 && (
                      <div>
                        <div style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: 'var(--color-foreground-secondary)', marginBottom: '6px' }}>
                          Extracted Variables
                        </div>
                        <pre style={{ margin: 0, padding: '10px', borderRadius: '8px', background: '#0F172A', color: '#F8FAFC', fontSize: '11px', overflowX: 'auto' }}>
                          {JSON.stringify(selectedExecution.variables, null, 2)}
                        </pre>
                      </div>
                    )}

                    {/* Step-by-Step Execution Log */}
                    {selectedExecution.executionLog && selectedExecution.executionLog.length > 0 && (
                      <div>
                        <div style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: 'var(--color-foreground-secondary)', marginBottom: '6px' }}>
                          Step Execution Trace
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                          {selectedExecution.executionLog.map((step, i) => (
                            <div
                              key={i}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                                padding: '7px 10px',
                                borderRadius: '7px',
                                background: 'var(--color-surface-secondary)',
                                border: '1px solid var(--color-border)',
                                fontSize: '12px',
                              }}
                            >
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontWeight: 700, color: 'var(--color-foreground)' }}>
                                  {step.label} <span style={{ fontSize: '10.5px', color: 'var(--color-foreground-muted)' }}>({step.type} · #{step.nodeId})</span>
                                </div>
                                {step.detail && (
                                  <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)', marginTop: '2px' }}>
                                    {step.detail}
                                  </div>
                                )}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                {step.durationMs !== undefined && (
                                  <span style={{ fontSize: '10.5px', color: 'var(--color-foreground-muted)' }}>{step.durationMs}ms</span>
                                )}
                                <span
                                  className={`badge ${
                                    step.status === 'failed' || step.status === 'timeout' ? 'badge-error' : 'badge-success'
                                  }`}
                                  style={{ fontSize: '9.5px' }}
                                >
                                  {(step.status || 'success').toUpperCase()}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Integrate via API Helper Modal */}
      {showApiPanel && activeFlow && (
        <div
          className="modal-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: '20px',
          }}
          onClick={() => setShowApiPanel(false)}
        >
          <div
            className="modal-container card"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '720px',
              maxHeight: '90vh',
              overflowY: 'auto',
              borderRadius: '16px',
              padding: '24px',
              backgroundColor: 'var(--color-surface)',
              boxShadow: 'var(--shadow-xl)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Icon name="code" size={20} style={{ color: 'var(--color-primary)' }} />
                <div>
                  <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>Integrate Flow via External API</h3>
                  <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)' }}>
                    Trigger &ldquo;{activeFlow.name}&rdquo; from your backend, ERP, or order service with a NotifyIQ API Key.
                  </div>
                </div>
              </div>
              <button type="button" className="btn-close" onClick={() => setShowApiPanel(false)}>
                <Icon name="close" size={14} />
              </button>
            </div>

            {!activeFlow._id && (
              <div
                style={{
                  marginBottom: '12px',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  background: 'var(--color-warning-muted)',
                  border: '1px solid var(--color-warning)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  fontSize: '12px',
                }}
              >
                <span>Save this flow first to generate a permanent Flow ID for your API calls.</span>
                <button type="button" className="btn btn-primary btn-sm" onClick={handleSaveFlow}>
                  Save Flow Now
                </button>
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '14px', fontSize: '12px' }}>
              <span style={{ padding: '4px 8px', borderRadius: '6px', background: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)', fontFamily: 'var(--font-mono)' }}>
                Flow ID: <strong>{activeFlow._id || 'save-flow-first'}</strong>
              </span>
              <span className="badge badge-primary">Scope: flows or send</span>
              <span className="badge badge-success">
                Header: {apiAuthMode === 'x-api-key' ? 'x-api-key: nq_live_...' : 'Authorization: Bearer nq_live_...'}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ display: 'flex', gap: '6px' }}>
                {(['curl', 'node', 'python'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    className={`btn btn-sm ${apiCodeTab === tab ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setApiCodeTab(tab)}
                  >
                    {tab === 'curl' ? 'cURL' : tab === 'node' ? 'Node.js (fetch)' : 'Python (requests)'}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: '4px', alignItems: 'center', fontSize: '11.5px' }}>
                <span style={{ color: 'var(--color-foreground-muted)' }}>Auth Header:</span>
                <select
                  value={apiAuthMode}
                  onChange={(e) => setApiAuthMode(e.target.value as 'x-api-key' | 'bearer')}
                  style={{
                    padding: '4px 8px',
                    borderRadius: '6px',
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-surface-secondary)',
                    color: 'var(--color-foreground)',
                    fontSize: '11.5px',
                  }}
                >
                  <option value="x-api-key">x-api-key</option>
                  <option value="bearer">Authorization: Bearer</option>
                </select>
              </div>
            </div>

            {(() => {
              const flowId = activeFlow._id || 'YOUR_FLOW_ID';
              const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://api.notifyiq.app';
              const endpoint = `${baseUrl}/api/flows/${flowId}/trigger`;
              const authHeaderKey = apiAuthMode === 'x-api-key' ? 'x-api-key' : 'Authorization';
              const authHeaderVal = apiAuthMode === 'x-api-key' ? 'nq_live_YOUR_API_KEY' : 'Bearer nq_live_YOUR_API_KEY';
              const bodyObj: Record<string, any> = {
                recipientPhone: '+15551622494',
                recipientName: 'Priya Sharma',
                orderId: 'ORD-1024',
                customerId: 'CUST-88',
                inputMessage: 'Check my order status',
                variables: {
                  orderId: 'ORD-1024',
                  customerId: 'CUST-88',
                },
                ...((activeFlow.targetWebhookIds || []).length > 0 ? { targetWebhookIds: activeFlow.targetWebhookIds } : {}),
                ...((activeFlow.externalWebhookUrls || []).length > 0 ? { externalWebhookUrls: activeFlow.externalWebhookUrls } : {}),
              };
              const bodyJson = JSON.stringify(bodyObj, null, 2);

              const snippet =
                apiCodeTab === 'curl'
                  ? `curl -X POST "${endpoint}" \\\n  -H "Content-Type: application/json" \\\n  -H "${authHeaderKey}: ${authHeaderVal}" \\\n  -d '${bodyJson}'`
                  : apiCodeTab === 'node'
                  ? `const response = await fetch("${endpoint}", {\n  method: "POST",\n  headers: {\n    "Content-Type": "application/json",\n    "${authHeaderKey}": "${authHeaderVal}"\n  },\n  body: JSON.stringify(${bodyJson})\n});\n\nconst result = await response.json();\nconsole.log("Execution ID:", result.data?.executionId, result.data?.variables);`
                  : `import requests\n\nresponse = requests.post(\n    "${endpoint}",\n    headers={\n        "Content-Type": "application/json",\n        "${authHeaderKey}": "${authHeaderVal}",\n    },\n    json=${bodyJson.replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None')}\n)\nprint(response.json())`;

              return (
                <div>
                  <div style={{ position: 'relative' }}>
                    <pre
                      style={{
                        background: '#0F172A',
                        color: '#F8FAFC',
                        padding: '16px',
                        borderRadius: '10px',
                        fontSize: '12px',
                        lineHeight: 1.55,
                        overflowX: 'auto',
                        margin: 0,
                      }}
                    >
                      {snippet}
                    </pre>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        navigator.clipboard.writeText(snippet);
                        setCopiedCode(true);
                        setTimeout(() => setCopiedCode(false), 2000);
                      }}
                      style={{ position: 'absolute', top: '10px', right: '10px' }}
                    >
                      <Icon name={copiedCode ? 'check' : 'copy'} size={12} />
                      <span>{copiedCode ? 'Copied' : 'Copy Snippet'}</span>
                    </button>
                  </div>

                  <div
                    style={{
                      marginTop: '14px',
                      padding: '12px',
                      borderRadius: '8px',
                      background: 'var(--color-surface-secondary)',
                      border: '1px solid var(--color-border)',
                      fontSize: '12px',
                      color: 'var(--color-foreground-secondary)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <strong>Inspect Execution Logs:</strong> Poll <code>GET /api/flows/{flowId}/executions</code> to view mapped{' '}
                      <code>{'{{api.*}}'}</code> values and webhook statuses.
                    </div>
                    {activeFlow._id && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setShowApiPanel(false);
                          openExecutionsModal();
                        }}
                      >
                        <Icon name="clock" size={12} />
                        <span>View Executions</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
