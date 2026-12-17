import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../../lib/api/apiClient';
import { Icon } from '../../components/ui/Icon';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { EmptyState } from '../../components/ui/EmptyState';
import { toast, swal } from '../../lib/alerts';

type ExternalFlowAuthType = 'none' | 'bearer' | 'api_key' | 'basic' | 'login_token' | 'custom';

interface KeyValueRow {
  key: string;
  value: string;
}

interface NamedWebhookTarget {
  id?: string;
  name: string;
  url: string;
  secret?: string;
}

interface RegisteredWebhookOption {
  _id?: string;
  id?: string;
  description: string;
  url: string;
  events: string[];
  isActive: boolean;
}

interface ExternalFlowAuthConfig {
  authType?: ExternalFlowAuthType;
  authToken?: string;
  apiKeyHeader?: string;
  apiKeyValue?: string;
  basicUsername?: string;
  basicPassword?: string;
  loginUrl?: string;
  loginMethod?: 'GET' | 'POST' | 'PUT' | 'PATCH';
  loginHeaders?: Record<string, string>;
  loginBody?: any;
  loginTokenPath?: string;
  loginHeaderName?: string;
  loginTokenPrefix?: string;
  headers?: Record<string, string>;
}

interface ExternalFlowOperationConfig extends ExternalFlowAuthConfig {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH';
  url: string;
  queryParams?: Record<string, string>;
  body?: any;
  timeoutMs?: number;
  responseMapping?: Record<string, any>;
  nextScreen?: string;
  errorScreen?: string;
}

interface OperationDraft {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH';
  url: string;
  authOverride: 'inherit' | ExternalFlowAuthType;
  authToken: string;
  apiKeyHeader: string;
  apiKeyValue: string;
  basicUsername: string;
  basicPassword: string;
  loginUrl: string;
  loginMethod: 'GET' | 'POST' | 'PUT' | 'PATCH';
  loginHeaderRows: KeyValueRow[];
  loginBodyText: string;
  loginTokenPath: string;
  loginHeaderName: string;
  loginTokenPrefix: string;
  headerRows: KeyValueRow[];
  queryParamRows: KeyValueRow[];
  bodyText: string;
  timeoutMs: number;
  nextScreen: string;
  errorScreen: string;
  responseMappingRows: KeyValueRow[];
}

interface ExtractedOperationPath {
  path: string;
  suggestedKey: string;
  preview: string;
  type: 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object';
}

interface TestOperationResult {
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  method: string;
  url: string;
  rawResponse: any;
  rawBody?: string;
  mappedScreenData: Record<string, any>;
  extractedPaths: ExtractedOperationPath[];
  nextScreen?: string;
  authStep?: {
    ok: boolean;
    statusCode: number | null;
    url: string;
    tokenExtracted: boolean;
    error?: string;
  };
  error?: string;
}

interface WhatsappFlowWebhookDelivery {
  event?: string;
  webhookId?: string;
  name?: string;
  url: string;
  status: 'success' | 'failed';
  statusCode?: number | null;
  error?: string | null;
  durationMs?: number;
  at?: string;
}

interface WhatsappFlowItem {
  _id: string;
  metaFlowId: string;
  name: string;
  categories: string[];
  status: 'DRAFT' | 'PUBLISHED' | 'DEPRECATED' | 'BLOCKED' | 'THROTTLED';
  flowJson: Record<string, any>;
  jsonVersion?: string;
  validationErrors?: any[];
  previewUrl?: string | null;
  isDynamic: boolean;
  endpointUri?: string | null;
  dynamicConfig?: {
    externalDataUrl?: string | null;
    screenData?: Record<string, any>;
    nextScreenMap?: Record<string, string>;
    authConfig?: ExternalFlowAuthConfig;
    operations?: Record<string, ExternalFlowOperationConfig>;
  };
  followUpConfig?: {
    confirmationMessage?: string | null;
    leadStatusOnSubmit?: string;
    leadCategory?: string | null;
    tagsToAdd?: string[];
    triggerAutomationFlowId?: string | null;
    targetWebhookIds?: string[];
    externalWebhookUrls?: string[];
    webhookTargets?: NamedWebhookTarget[];
  };
  submissionCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

interface FlowSubmissionItem {
  _id: string;
  whatsappFlowId?: string | null;
  metaFlowId?: string | null;
  flowToken: string;
  contactPhone: string;
  campaignId?: string | null;
  responses: Record<string, any>;
  initialData?: Record<string, any>;
  externalContext?: Record<string, any>;
  webhookDeliveries?: WhatsappFlowWebhookDelivery[];
  submittedAt: string;
}

interface EncryptionStatus {
  configured: boolean;
  publicKey: string | null;
  uploadedAt: string | null;
  endpointUrl: string;
}

function rowsToRecord(rows?: KeyValueRow[]): Record<string, string> | undefined {
  if (!rows || rows.length === 0) return undefined;
  const out: Record<string, string> = {};
  for (const row of rows) {
    const k = row.key.trim();
    const v = row.value.trim();
    if (k && v) out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function recordToRows(obj?: Record<string, any>): KeyValueRow[] {
  if (!obj || typeof obj !== 'object') return [];
  return Object.entries(obj).map(([key, val]) => {
    if (val && typeof val === 'object' && !Array.isArray(val) && val.path) {
      const mapEntries = val.map && typeof val.map === 'object'
        ? Object.entries(val.map).map(([mk, mv]) => `${mk}:${mv}`).join(',')
        : '';
      return {
        key,
        value: mapEntries ? `${val.path}[].{${mapEntries}}` : String(val.path),
      };
    }
    return {
      key,
      value: typeof val === 'string' ? val : JSON.stringify(val),
    };
  });
}

function createEmptyOperationDraft(nextScreen = ''): OperationDraft {
  return {
    method: 'GET',
    url: '',
    authOverride: 'inherit',
    authToken: '',
    apiKeyHeader: 'x-api-key',
    apiKeyValue: '',
    basicUsername: '',
    basicPassword: '',
    loginUrl: '',
    loginMethod: 'POST',
    loginHeaderRows: [{ key: 'Content-Type', value: 'application/json' }],
    loginBodyText: '{\n  "clientId": "",\n  "clientSecret": ""\n}',
    loginTokenPath: 'access_token',
    loginHeaderName: 'Authorization',
    loginTokenPrefix: 'Bearer',
    headerRows: [{ key: 'Accept', value: 'application/json' }],
    queryParamRows: [],
    bodyText: '',
    timeoutMs: 10000,
    nextScreen,
    errorScreen: '',
    responseMappingRows: [],
  };
}

function operationToDraft(op?: ExternalFlowOperationConfig): OperationDraft {
  if (!op) return createEmptyOperationDraft();
  return {
    method: (String(op.method || 'GET').toUpperCase() as any) || 'GET',
    url: op.url || '',
    authOverride: op.authType ? op.authType : 'inherit',
    authToken: op.authToken || '',
    apiKeyHeader: op.apiKeyHeader || 'x-api-key',
    apiKeyValue: op.apiKeyValue || '',
    basicUsername: op.basicUsername || '',
    basicPassword: op.basicPassword || '',
    loginUrl: op.loginUrl || '',
    loginMethod: (String(op.loginMethod || 'POST').toUpperCase() as any) || 'POST',
    loginHeaderRows: recordToRows(op.loginHeaders),
    loginBodyText:
      op.loginBody !== undefined && op.loginBody !== null
        ? typeof op.loginBody === 'string'
          ? op.loginBody
          : JSON.stringify(op.loginBody, null, 2)
        : '',
    loginTokenPath: op.loginTokenPath || 'access_token',
    loginHeaderName: op.loginHeaderName || 'Authorization',
    loginTokenPrefix: op.loginTokenPrefix !== undefined ? op.loginTokenPrefix : 'Bearer',
    headerRows: recordToRows(op.headers),
    queryParamRows: recordToRows(op.queryParams),
    bodyText:
      op.body !== undefined && op.body !== null
        ? typeof op.body === 'string'
          ? op.body
          : JSON.stringify(op.body, null, 2)
        : '',
    timeoutMs: op.timeoutMs || 10000,
    nextScreen: op.nextScreen || '',
    errorScreen: op.errorScreen || '',
    responseMappingRows: recordToRows(op.responseMapping),
  };
}

function parseJsonOrString(raw?: string): any {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

const FLOW_CATEGORIES = [
  'LEAD_GENERATION',
  'APPOINTMENT_BOOKING',
  'CUSTOMER_SUPPORT',
  'CONTACT_US',
  'SURVEY',
  'SIGN_UP',
  'SIGN_IN',
  'OTHER',
] as const;

const PRESET_FLOW_TEMPLATES: Record<
  string,
  {
    label: string;
    category: string;
    isDynamic: boolean;
    flowJson: Record<string, any>;
    dynamicConfig?: Record<string, any>;
  }
> = {
  lead_generation: {
    label: 'Lead Generation Form (Static)',
    category: 'LEAD_GENERATION',
    isDynamic: false,
    flowJson: {
      version: '6.0',
      screens: [
        {
          id: 'LEAD_CAPTURE_SCREEN',
          title: 'Get Started',
          terminal: true,
          layout: {
            type: 'SingleColumnLayout',
            children: [
              {
                type: 'TextHeading',
                text: 'Tell us about your requirements',
              },
              {
                type: 'TextInput',
                name: 'full_name',
                label: 'Full Name',
                'input-type': 'text',
                required: true,
              },
              {
                type: 'TextInput',
                name: 'email',
                label: 'Work Email',
                'input-type': 'email',
                required: true,
              },
              {
                type: 'Dropdown',
                name: 'budget',
                label: 'Estimated Monthly Budget',
                required: true,
                'data-source': [
                  { id: 'under_500', title: 'Under $500' },
                  { id: '500_2000', title: '$500 - $2,000' },
                  { id: 'above_2000', title: '$2,000+' },
                ],
              },
              {
                type: 'TextArea',
                name: 'notes',
                label: 'Project Notes (Optional)',
                required: false,
              },
              {
                type: 'Footer',
                label: 'Submit Inquiry',
                'on-click-action': {
                  name: 'complete',
                  payload: {
                    full_name: '${form.full_name}',
                    email: '${form.email}',
                    budget: '${form.budget}',
                    notes: '${form.notes}',
                  },
                },
              },
            ],
          },
        },
      ],
    },
  },
  appointment_static: {
    label: 'Appointment Request (Static)',
    category: 'APPOINTMENT_BOOKING',
    isDynamic: false,
    flowJson: {
      version: '6.0',
      screens: [
        {
          id: 'APPOINTMENT_SCREEN',
          title: 'Book Consultation',
          terminal: true,
          layout: {
            type: 'SingleColumnLayout',
            children: [
              {
                type: 'TextHeading',
                text: 'Schedule a 1-on-1 Session',
              },
              {
                type: 'TextInput',
                name: 'full_name',
                label: 'Your Name',
                'input-type': 'text',
                required: true,
              },
              {
                type: 'DatePicker',
                name: 'preferred_date',
                label: 'Preferred Date',
                required: true,
              },
              {
                type: 'RadioButtonsGroup',
                name: 'time_slot',
                label: 'Preferred Slot',
                required: true,
                'data-source': [
                  { id: 'morning', title: 'Morning (10:00 AM - 12:00 PM)' },
                  { id: 'afternoon', title: 'Afternoon (2:00 PM - 5:00 PM)' },
                  { id: 'evening', title: 'Evening (6:00 PM - 8:00 PM)' },
                ],
              },
              {
                type: 'Footer',
                label: 'Confirm Booking',
                'on-click-action': {
                  name: 'complete',
                  payload: {
                    full_name: '${form.full_name}',
                    preferred_date: '${form.preferred_date}',
                    time_slot: '${form.time_slot}',
                  },
                },
              },
            ],
          },
        },
      ],
    },
  },
  dynamic_booking: {
    label: 'Dynamic Slot Booking (Encrypted Endpoint)',
    category: 'APPOINTMENT_BOOKING',
    isDynamic: true,
    flowJson: {
      version: '6.0',
      data_api_version: '3.0',
      routing_model: {
        BOOKING_DATE_SCREEN: ['AVAILABLE_SLOTS_SCREEN'],
        AVAILABLE_SLOTS_SCREEN: [],
      },
      screens: [
        {
          id: 'BOOKING_DATE_SCREEN',
          title: 'Select Date',
          data: {},
          layout: {
            type: 'SingleColumnLayout',
            children: [
              {
                type: 'TextHeading',
                text: 'Check Live Availability',
              },
              {
                type: 'DatePicker',
                name: 'date',
                label: 'Choose Appointment Date',
                required: true,
              },
              {
                type: 'Footer',
                label: 'Check Slots',
                'on-click-action': {
                  name: 'data_exchange',
                  payload: {
                    date: '${form.date}',
                  },
                },
              },
            ],
          },
        },
        {
          id: 'AVAILABLE_SLOTS_SCREEN',
          title: 'Select Live Slot',
          terminal: true,
          data: {
            available_slots: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  title: { type: 'string' },
                },
              },
              __example__: [
                { id: '10_00', title: '10:00 AM IST' },
                { id: '14_30', title: '02:30 PM IST' },
              ],
            },
          },
          layout: {
            type: 'SingleColumnLayout',
            children: [
              {
                type: 'Dropdown',
                name: 'selected_slot',
                label: 'Available Slots',
                required: true,
                'data-source': '${data.available_slots}',
              },
              {
                type: 'TextInput',
                name: 'full_name',
                label: 'Your Name',
                required: true,
              },
              {
                type: 'Footer',
                label: 'Book Selected Slot',
                'on-click-action': {
                  name: 'complete',
                  payload: {
                    selected_slot: '${form.selected_slot}',
                    full_name: '${form.full_name}',
                  },
                },
              },
            ],
          },
        },
      ],
    },
    dynamicConfig: {
      externalDataUrl: '',
      nextScreenMap: {
        BOOKING_DATE_SCREEN: 'AVAILABLE_SLOTS_SCREEN',
        AVAILABLE_SLOTS_SCREEN: 'COMPLETE',
      },
      screenData: {
        AVAILABLE_SLOTS_SCREEN: {
          available_slots: [
            { id: '10_00', title: '10:00 AM IST' },
            { id: '12_00', title: '12:00 PM IST' },
            { id: '15_00', title: '03:00 PM IST' },
          ],
        },
      },
    },
  },
  feedback_survey: {
    label: 'Customer Feedback Survey (Static)',
    category: 'SURVEY',
    isDynamic: false,
    flowJson: {
      version: '6.0',
      screens: [
        {
          id: 'SURVEY_SCREEN',
          title: 'Quick Feedback',
          terminal: true,
          layout: {
            type: 'SingleColumnLayout',
            children: [
              {
                type: 'TextHeading',
                text: 'How was your experience with us?',
              },
              {
                type: 'RadioButtonsGroup',
                name: 'rating',
                label: 'Overall Rating',
                required: true,
                'data-source': [
                  { id: '5', title: '⭐⭐⭐⭐⭐ Excellent' },
                  { id: '4', title: '⭐⭐⭐⭐ Good' },
                  { id: '3', title: '⭐⭐⭐ Average' },
                  { id: '2', title: '⭐⭐ Needs Improvement' },
                ],
              },
              {
                type: 'TextArea',
                name: 'feedback',
                label: 'What could we improve?',
                required: false,
              },
              {
                type: 'Footer',
                label: 'Send Feedback',
                'on-click-action': {
                  name: 'complete',
                  payload: {
                    rating: '${form.rating}',
                    feedback: '${form.feedback}',
                  },
                },
              },
            ],
          },
        },
      ],
    },
  },
  order_status_live: {
    label: 'Order Status & Live Tracking Form (Dynamic 2-Step Auth)',
    category: 'CUSTOMER_SUPPORT',
    isDynamic: true,
    flowJson: {
      version: '6.0',
      data_api_version: '3.0',
      routing_model: {
        ORDER_LOOKUP_SCREEN: ['ORDER_DETAILS_SCREEN'],
        ORDER_DETAILS_SCREEN: [],
      },
      screens: [
        {
          id: 'ORDER_LOOKUP_SCREEN',
          title: 'Track Your Order',
          data: {},
          layout: {
            type: 'SingleColumnLayout',
            children: [
              {
                type: 'TextHeading',
                text: 'Check Live Order & Delivery Status',
              },
              {
                type: 'TextInput',
                name: 'order_id',
                label: 'Order ID',
                'input-type': 'text',
                required: true,
              },
              {
                type: 'TextInput',
                name: 'email_or_phone',
                label: 'Registered Email or Phone (Optional)',
                'input-type': 'text',
                required: false,
              },
              {
                type: 'Footer',
                label: 'Fetch Order Status',
                'on-click-action': {
                  name: 'data_exchange',
                  payload: {
                    order_id: '${form.order_id}',
                    email_or_phone: '${form.email_or_phone}',
                  },
                },
              },
            ],
          },
        },
        {
          id: 'ORDER_DETAILS_SCREEN',
          title: 'Order Tracking Details',
          terminal: true,
          data: {
            order_number: { type: 'string', __example__: 'ORD-9042' },
            order_status: { type: 'string', __example__: 'Out for Delivery' },
            items_summary: { type: 'string', __example__: '2x Wireless Earbuds Pro' },
            estimated_delivery: { type: 'string', __example__: 'Today by 6:00 PM' },
          },
          layout: {
            type: 'SingleColumnLayout',
            children: [
              {
                type: 'TextHeading',
                text: 'Order #${data.order_number}',
              },
              {
                type: 'TextBody',
                text: 'Status: ${data.order_status}\nItems: ${data.items_summary}\nEstimated Delivery: ${data.estimated_delivery}',
              },
              {
                type: 'RadioButtonsGroup',
                name: 'customer_action',
                label: 'Next Action',
                required: true,
                'data-source': [
                  { id: 'confirm_received', title: 'Looks good — Keep me updated' },
                  { id: 'request_support', title: 'Need support with this order' },
                ],
              },
              {
                type: 'Footer',
                label: 'Confirm & Complete',
                'on-click-action': {
                  name: 'complete',
                  payload: {
                    order_id: '${data.order_number}',
                    order_status: '${data.order_status}',
                    customer_action: '${form.customer_action}',
                  },
                },
              },
            ],
          },
        },
      ],
    },
    dynamicConfig: {
      externalDataUrl: '',
      authConfig: {
        authType: 'login_token',
        loginUrl: 'https://api.yourstore.com/auth/login',
        loginMethod: 'POST',
        loginHeaders: { 'Content-Type': 'application/json' },
        loginBody: { clientId: 'your_client_id', clientSecret: 'your_client_secret' },
        loginTokenPath: 'access_token',
        loginHeaderName: 'Authorization',
        loginTokenPrefix: 'Bearer',
      },
      operations: {
        ORDER_LOOKUP_SCREEN: {
          method: 'GET',
          url: 'https://api.yourstore.com/orders/{{data.order_id}}',
          nextScreen: 'ORDER_DETAILS_SCREEN',
          timeoutMs: 10000,
          responseMapping: {
            order_number: 'order.id',
            order_status: 'order.status',
            items_summary: 'order.items_summary',
            estimated_delivery: 'order.eta',
          },
        },
      },
      nextScreenMap: {
        ORDER_LOOKUP_SCREEN: 'ORDER_DETAILS_SCREEN',
        ORDER_DETAILS_SCREEN: 'COMPLETE',
      },
      screenData: {
        ORDER_DETAILS_SCREEN: {
          order_number: 'ORD-9042',
          order_status: 'Out for Delivery',
          items_summary: '2x Wireless Earbuds Pro',
          estimated_delivery: 'Today by 6:00 PM',
        },
      },
    },
  },
  product_catalog_order: {
    label: 'Product Catalog & Instant Order Form (Dynamic)',
    category: 'OTHER',
    isDynamic: true,
    flowJson: {
      version: '6.0',
      data_api_version: '3.0',
      routing_model: {
        CATEGORY_SCREEN: ['PRODUCT_PICKER_SCREEN'],
        PRODUCT_PICKER_SCREEN: [],
      },
      screens: [
        {
          id: 'CATEGORY_SCREEN',
          title: 'Browse Products',
          data: {},
          layout: {
            type: 'SingleColumnLayout',
            children: [
              {
                type: 'TextHeading',
                text: 'Explore Our Live Catalog',
              },
              {
                type: 'RadioButtonsGroup',
                name: 'category',
                label: 'Select Category',
                required: true,
                'data-source': [
                  { id: 'electronics', title: 'Electronics & Audio' },
                  { id: 'accessories', title: 'Smart Accessories' },
                  { id: 'bundles', title: 'Enterprise Bundles' },
                ],
              },
              {
                type: 'Footer',
                label: 'Browse Live Inventory',
                'on-click-action': {
                  name: 'data_exchange',
                  payload: {
                    category: '${form.category}',
                  },
                },
              },
            ],
          },
        },
        {
          id: 'PRODUCT_PICKER_SCREEN',
          title: 'Select Item & Order',
          terminal: true,
          data: {
            category_label: { type: 'string', __example__: 'Electronics & Audio' },
            product_options: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  title: { type: 'string' },
                  description: { type: 'string' },
                },
              },
              __example__: [
                { id: 'SKU-101', title: 'Smart Watch Pro — $199', description: 'In stock (14 left)' },
                { id: 'SKU-204', title: 'Wireless Earbuds — $129', description: 'Ships today' },
              ],
            },
          },
          layout: {
            type: 'SingleColumnLayout',
            children: [
              {
                type: 'TextHeading',
                text: 'Category: ${data.category_label}',
              },
              {
                type: 'Dropdown',
                name: 'selected_product',
                label: 'Available Products',
                required: true,
                'data-source': '${data.product_options}',
              },
              {
                type: 'TextInput',
                name: 'quantity',
                label: 'Quantity',
                'input-type': 'number',
                required: true,
              },
              {
                type: 'TextArea',
                name: 'shipping_address',
                label: 'Delivery Address',
                required: true,
              },
              {
                type: 'Footer',
                label: 'Place Instant Order',
                'on-click-action': {
                  name: 'complete',
                  payload: {
                    category: '${data.category_label}',
                    selected_product: '${form.selected_product}',
                    quantity: '${form.quantity}',
                    shipping_address: '${form.shipping_address}',
                  },
                },
              },
            ],
          },
        },
      ],
    },
    dynamicConfig: {
      externalDataUrl: '',
      authConfig: {
        authType: 'bearer',
        authToken: 'sk_live_your_store_api_token',
      },
      operations: {
        CATEGORY_SCREEN: {
          method: 'GET',
          url: 'https://api.yourstore.com/catalog/products?category={{data.category}}',
          nextScreen: 'PRODUCT_PICKER_SCREEN',
          timeoutMs: 10000,
          responseMapping: {
            category_label: 'category',
            product_options: 'items[].{id:sku,title:name,description:price_label}',
          },
        },
      },
      nextScreenMap: {
        CATEGORY_SCREEN: 'PRODUCT_PICKER_SCREEN',
        PRODUCT_PICKER_SCREEN: 'COMPLETE',
      },
      screenData: {
        PRODUCT_PICKER_SCREEN: {
          category_label: 'Featured Products',
          product_options: [
            { id: 'SKU-101', title: 'Smart Watch Pro — $199', description: 'In stock (14 left)' },
            { id: 'SKU-204', title: 'Wireless Earbuds — $129', description: 'Ships today' },
          ],
        },
      },
    },
  },
};

export default function WhatsappFlowsPage() {
  const [flows, setFlows] = useState<WhatsappFlowItem[]>([]);
  const [selectedFlow, setSelectedFlow] = useState<WhatsappFlowItem | null>(null);
  const [submissions, setSubmissions] = useState<FlowSubmissionItem[]>([]);
  const [submissionsScope, setSubmissionsScope] = useState<'selected' | 'all'>('selected');
  const [submissionsSearch, setSubmissionsSearch] = useState('');
  const [encryptionStatus, setEncryptionStatus] = useState<EncryptionStatus | null>(null);
  const [contacts, setContacts] = useState<Array<{ _id: string; name: string; phone: string }>>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [automationFlows, setAutomationFlows] = useState<Array<{ _id: string; name: string }>>([]);
  const [registeredWebhooks, setRegisteredWebhooks] = useState<RegisteredWebhookOption[]>([]);
  const [apiKeys, setApiKeys] = useState<Array<{ id: string; keyPrefix: string; name: string }>>([]);

  const [activeSubTab, setActiveSubTab] = useState<'designer' | 'submissions' | 'encryption'>('designer');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [settingUpEncryption, setSettingUpEncryption] = useState(false);

  // Create Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createCategory, setCreateCategory] = useState<string>('LEAD_GENERATION');
  const [createPresetKey, setCreatePresetKey] = useState<string>('lead_generation');
  const [createEndpointUri, setCreateEndpointUri] = useState<string>('');
  const [createIsDynamic, setCreateIsDynamic] = useState(false);
  const [creating, setCreating] = useState(false);

  // Active Flow Editor States
  const [flowJsonText, setFlowJsonText] = useState('');
  const [jsonSyntaxError, setJsonSyntaxError] = useState<string | null>(null);
  const [editIsDynamic, setEditIsDynamic] = useState(false);
  const [editEndpointUri, setEditEndpointUri] = useState('');
  const [editExternalDataUrl, setEditExternalDataUrl] = useState('');
  const [editDynamicConfigText, setEditDynamicConfigText] = useState('{}');

  // External API Auth & Operations Builder (Dynamic Flows)
  const [flowAuthType, setFlowAuthType] = useState<ExternalFlowAuthType>('none');
  const [flowAuthToken, setFlowAuthToken] = useState('');
  const [flowApiKeyHeader, setFlowApiKeyHeader] = useState('x-api-key');
  const [flowApiKeyValue, setFlowApiKeyValue] = useState('');
  const [flowBasicUsername, setFlowBasicUsername] = useState('');
  const [flowBasicPassword, setFlowBasicPassword] = useState('');
  const [flowLoginUrl, setFlowLoginUrl] = useState('');
  const [flowLoginMethod, setFlowLoginMethod] = useState<'GET' | 'POST' | 'PUT' | 'PATCH'>('POST');
  const [flowLoginHeaderRows, setFlowLoginHeaderRows] = useState<KeyValueRow[]>([
    { key: 'Content-Type', value: 'application/json' },
  ]);
  const [flowLoginBodyText, setFlowLoginBodyText] = useState('{\n  "clientId": "",\n  "clientSecret": ""\n}');
  const [flowLoginTokenPath, setFlowLoginTokenPath] = useState('access_token');
  const [flowLoginHeaderName, setFlowLoginHeaderName] = useState('Authorization');
  const [flowLoginTokenPrefix, setFlowLoginTokenPrefix] = useState('Bearer');
  const [flowAuthHeaderRows, setFlowAuthHeaderRows] = useState<KeyValueRow[]>([]);

  const [operationsMap, setOperationsMap] = useState<Record<string, OperationDraft>>({});
  const [activeOperationKey, setActiveOperationKey] = useState<string>('INIT');
  const [newOperationKeyInput, setNewOperationKeyInput] = useState('');
  const [sampleDataJson, setSampleDataJson] = useState('{\n  "order_id": "ORD-9042",\n  "category": "electronics"\n}');
  const [sampleContextJson, setSampleContextJson] = useState('{\n  "source": "whatsapp_flow",\n  "storeId": "store_01"\n}');
  const [testingOperation, setTestingOperation] = useState(false);
  const [testOperationResult, setTestOperationResult] = useState<TestOperationResult | null>(null);
  const [showRawOperationJson, setShowRawOperationJson] = useState(false);

  // Post-Submission CRM, Automation & Multi-App Webhook Routing Settings
  const [confirmationMessage, setConfirmationMessage] = useState('');
  const [leadStatusOnSubmit, setLeadStatusOnSubmit] = useState('qualified');
  const [leadCategory, setLeadCategory] = useState('');
  const [tagsToAddText, setTagsToAddText] = useState('');
  const [triggerAutomationFlowId, setTriggerAutomationFlowId] = useState('');
  const [targetWebhookIds, setTargetWebhookIds] = useState<string[]>([]);
  const [namedWebhookTargets, setNamedWebhookTargets] = useState<NamedWebhookTarget[]>([]);
  const [externalWebhookUrlsText, setExternalWebhookUrlsText] = useState('');
  const [showAddWebhookTarget, setShowAddWebhookTarget] = useState(false);
  const [newTargetAppName, setNewTargetAppName] = useState('');
  const [newTargetAppUrl, setNewTargetAppUrl] = useState('');
  const [newTargetAppSecret, setNewTargetAppSecret] = useState('');

  // Quick Field Builder Form State (adds field to Screen[0] without touching raw JSON)
  const [newFieldType, setNewFieldType] = useState<'TextInput' | 'TextArea' | 'Dropdown' | 'RadioButtonsGroup' | 'DatePicker' | 'OptIn'>('TextInput');
  const [newFieldName, setNewFieldName] = useState('');
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldOptions, setNewFieldOptions] = useState('Option 1, Option 2');

  // Test / Send Flow Modal State
  const [showSendModal, setShowSendModal] = useState(false);
  const [sendToPhone, setSendToPhone] = useState('');
  const [sendDispatchType, setSendDispatchType] = useState<'interactive' | 'template'>('interactive');
  const [sendHeaderText, setSendHeaderText] = useState('');
  const [sendBodyText, setSendBodyText] = useState('Tap below to complete this form inside WhatsApp:');
  const [sendFooterText, setSendFooterText] = useState('');
  const [sendCtaText, setSendCtaText] = useState('Open Form');
  const [sendTemplateName, setSendTemplateName] = useState('');
  const [sendLanguageCode, setSendLanguageCode] = useState('en_US');
  const [sendInitialDataRows, setSendInitialDataRows] = useState<KeyValueRow[]>([]);
  const [sendingFlow, setSendingFlow] = useState(false);

  // Integrate & Batch Send via API Modal State
  const [showApiModal, setShowApiModal] = useState(false);
  const [apiSnippetTab, setApiSnippetTab] = useState<'curl' | 'node' | 'python'>('curl');
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const hydrateEditorFromFlow = (flow: WhatsappFlowItem | null) => {
    if (!flow) return;
    setFlowJsonText(JSON.stringify(flow.flowJson || {}, null, 2));
    setJsonSyntaxError(null);
    setEditIsDynamic(Boolean(flow.isDynamic));
    setEditEndpointUri(flow.endpointUri || encryptionStatus?.endpointUrl || '');
    setEditExternalDataUrl(flow.dynamicConfig?.externalDataUrl || '');
    setEditDynamicConfigText(
      JSON.stringify(
        {
          screenData: flow.dynamicConfig?.screenData || {},
          nextScreenMap: flow.dynamicConfig?.nextScreenMap || {},
        },
        null,
        2,
      ),
    );

    const auth = flow.dynamicConfig?.authConfig || {};
    setFlowAuthType(auth.authType || 'none');
    setFlowAuthToken(auth.authToken || '');
    setFlowApiKeyHeader(auth.apiKeyHeader || 'x-api-key');
    setFlowApiKeyValue(auth.apiKeyValue || '');
    setFlowBasicUsername(auth.basicUsername || '');
    setFlowBasicPassword(auth.basicPassword || '');
    setFlowLoginUrl(auth.loginUrl || '');
    setFlowLoginMethod((String(auth.loginMethod || 'POST').toUpperCase() as any) || 'POST');
    setFlowLoginHeaderRows(
      auth.loginHeaders ? recordToRows(auth.loginHeaders) : [{ key: 'Content-Type', value: 'application/json' }],
    );
    setFlowLoginBodyText(
      auth.loginBody !== undefined && auth.loginBody !== null
        ? typeof auth.loginBody === 'string'
          ? auth.loginBody
          : JSON.stringify(auth.loginBody, null, 2)
        : '{\n  "clientId": "",\n  "clientSecret": ""\n}',
    );
    setFlowLoginTokenPath(auth.loginTokenPath || 'access_token');
    setFlowLoginHeaderName(auth.loginHeaderName || 'Authorization');
    setFlowLoginTokenPrefix(auth.loginTokenPrefix !== undefined ? auth.loginTokenPrefix : 'Bearer');
    setFlowAuthHeaderRows(recordToRows(auth.headers));

    const ops = flow.dynamicConfig?.operations || {};
    const nextOpsMap: Record<string, OperationDraft> = {};
    for (const [k, op] of Object.entries(ops)) {
      nextOpsMap[k] = operationToDraft(op);
    }
    const opKeys = Object.keys(nextOpsMap);
    const defaultKey = opKeys[0] || flow.flowJson?.screens?.[0]?.id || 'INIT';
    if (opKeys.length === 0) {
      nextOpsMap[defaultKey] = createEmptyOperationDraft(flow.flowJson?.screens?.[1]?.id || 'COMPLETE');
    }
    setOperationsMap(nextOpsMap);
    setActiveOperationKey(defaultKey);
    setTestOperationResult(null);

    setConfirmationMessage(flow.followUpConfig?.confirmationMessage || '');
    setLeadStatusOnSubmit(flow.followUpConfig?.leadStatusOnSubmit || 'qualified');
    setLeadCategory(flow.followUpConfig?.leadCategory || '');
    setTagsToAddText((flow.followUpConfig?.tagsToAdd || []).join(', '));
    setTriggerAutomationFlowId(flow.followUpConfig?.triggerAutomationFlowId || '');
    setTargetWebhookIds(flow.followUpConfig?.targetWebhookIds || []);
    setNamedWebhookTargets(
      (flow.followUpConfig?.webhookTargets || []).map((wt) => ({
        ...(wt.id ? { id: wt.id } : {}),
        name: wt.name || 'Target App',
        url: wt.url || '',
        ...(wt.secret ? { secret: wt.secret } : {}),
      })),
    );
    setExternalWebhookUrlsText((flow.followUpConfig?.externalWebhookUrls || []).join('\n'));
  };

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [flowsRes, encRes, contactsRes, tplRes, autoRes, webhooksRes, keysRes] = await Promise.all([
        apiClient.get<{ data: WhatsappFlowItem[] }>('/api/whatsapp-flows'),
        apiClient.get<{ data: EncryptionStatus }>('/api/whatsapp-flows/encryption/status').catch(() => ({ data: null })),
        apiClient.get<{ data: any[] }>('/api/contacts').catch(() => ({ data: [] })),
        apiClient.get<{ data: any[] }>('/api/waba/templates').catch(() => ({ data: [] })),
        apiClient.get<{ data: any[] }>('/api/flows').catch(() => ({ data: [] })),
        apiClient.get<{ data: RegisteredWebhookOption[] }>('/api/webhooks').catch(() => ({ data: [] })),
        apiClient.get<{ data: Array<{ id: string; keyPrefix: string; name: string }> }>('/api/api-keys').catch(() => ({ data: [] })),
      ]);

      const flowList = flowsRes?.data || [];
      setFlows(flowList);
      if (encRes?.data) setEncryptionStatus(encRes.data);
      setContacts(contactsRes?.data || []);
      setTemplates(tplRes?.data || []);
      setAutomationFlows(autoRes?.data || []);
      setRegisteredWebhooks(webhooksRes?.data || []);
      setApiKeys(keysRes?.data || []);

      if (flowList.length > 0) {
        const nextSel = selectedFlow
          ? flowList.find((f) => f._id === selectedFlow._id) || flowList[0]
          : flowList[0];
        setSelectedFlow(nextSel);
        hydrateEditorFromFlow(nextSel);
      } else {
        setSelectedFlow(null);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed loading WhatsApp Flows.');
    } finally {
      setLoading(false);
    }
  };

  const loadSubmissions = async (flowId?: string) => {
    try {
      const endpoint =
        submissionsScope === 'selected' && flowId
          ? `/api/whatsapp-flows/${flowId}/submissions`
          : '/api/whatsapp-flows/submissions/all';
      const res = await apiClient.get<{ data: FlowSubmissionItem[] }>(endpoint);
      setSubmissions(res?.data || []);
    } catch {
      setSubmissions([]);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  useEffect(() => {
    if (activeSubTab === 'submissions') {
      void loadSubmissions(selectedFlow?._id);
    }
  }, [activeSubTab, selectedFlow?._id, submissionsScope]);

  const handleSelectFlow = (flow: WhatsappFlowItem) => {
    setSelectedFlow(flow);
    hydrateEditorFromFlow(flow);
  };

  const openBlueprintCreator = (presetKey: string, defaultName: string) => {
    const preset = PRESET_FLOW_TEMPLATES[presetKey];
    setCreatePresetKey(presetKey);
    setCreateName(defaultName);
    if (preset) {
      setCreateCategory(preset.category);
      setCreateIsDynamic(preset.isDynamic);
    }
    setShowCreateModal(true);
  };

  const buildDynamicConfigPayload = (parsedDyn: Record<string, any>) => {
    const authConfig: ExternalFlowAuthConfig = {
      authType: flowAuthType,
      ...(flowAuthType === 'bearer' && flowAuthToken.trim() ? { authToken: flowAuthToken.trim() } : {}),
      ...(flowAuthType === 'api_key' || flowAuthType === 'custom'
        ? {
            apiKeyHeader: flowApiKeyHeader.trim() || 'x-api-key',
            apiKeyValue: flowApiKeyValue.trim(),
          }
        : {}),
      ...(flowAuthType === 'basic'
        ? {
            basicUsername: flowBasicUsername.trim(),
            basicPassword: flowBasicPassword,
          }
        : {}),
      ...(flowAuthType === 'login_token'
        ? {
            loginUrl: flowLoginUrl.trim(),
            loginMethod: flowLoginMethod,
            loginHeaders: rowsToRecord(flowLoginHeaderRows),
            loginBody: parseJsonOrString(flowLoginBodyText),
            loginTokenPath: flowLoginTokenPath.trim() || 'access_token',
            loginHeaderName: flowLoginHeaderName.trim() || 'Authorization',
            loginTokenPrefix: flowLoginTokenPrefix,
          }
        : {}),
      ...(rowsToRecord(flowAuthHeaderRows) ? { headers: rowsToRecord(flowAuthHeaderRows) } : {}),
    };

    const operations: Record<string, ExternalFlowOperationConfig> = {};
    for (const [opKey, draft] of Object.entries(operationsMap)) {
      if (!draft.url.trim()) continue;
      const opObj: ExternalFlowOperationConfig = {
        method: draft.method,
        url: draft.url.trim(),
        ...(draft.authOverride !== 'inherit' ? { authType: draft.authOverride } : {}),
        ...(draft.authOverride === 'bearer' && draft.authToken ? { authToken: draft.authToken } : {}),
        ...(draft.authOverride === 'api_key' || draft.authOverride === 'custom'
          ? { apiKeyHeader: draft.apiKeyHeader || 'x-api-key', apiKeyValue: draft.apiKeyValue }
          : {}),
        ...(draft.authOverride === 'basic'
          ? { basicUsername: draft.basicUsername, basicPassword: draft.basicPassword }
          : {}),
        ...(draft.authOverride === 'login_token'
          ? {
              loginUrl: draft.loginUrl,
              loginMethod: draft.loginMethod,
              loginHeaders: rowsToRecord(draft.loginHeaderRows),
              loginBody: parseJsonOrString(draft.loginBodyText),
              loginTokenPath: draft.loginTokenPath || 'access_token',
              loginHeaderName: draft.loginHeaderName || 'Authorization',
              loginTokenPrefix: draft.loginTokenPrefix,
            }
          : {}),
        ...(rowsToRecord(draft.headerRows) ? { headers: rowsToRecord(draft.headerRows) } : {}),
        ...(rowsToRecord(draft.queryParamRows) ? { queryParams: rowsToRecord(draft.queryParamRows) } : {}),
        ...(parseJsonOrString(draft.bodyText) !== undefined ? { body: parseJsonOrString(draft.bodyText) } : {}),
        timeoutMs: Number(draft.timeoutMs) || 10000,
        ...(rowsToRecord(draft.responseMappingRows)
          ? { responseMapping: rowsToRecord(draft.responseMappingRows) }
          : {}),
        ...(draft.nextScreen.trim() ? { nextScreen: draft.nextScreen.trim() } : {}),
        ...(draft.errorScreen.trim() ? { errorScreen: draft.errorScreen.trim() } : {}),
      };
      operations[opKey] = opObj;
    }

    return {
      externalDataUrl: editExternalDataUrl.trim() || null,
      screenData: parsedDyn.screenData || {},
      nextScreenMap: parsedDyn.nextScreenMap || {},
      authConfig,
      operations,
    };
  };

  const buildFollowUpConfigPayload = () => {
    const manualUrls = externalWebhookUrlsText
      .split(/[\n,]/)
      .map((u) => u.trim())
      .filter((u) => u.startsWith('http://') || u.startsWith('https://'));
    return {
      confirmationMessage: confirmationMessage.trim() || null,
      leadStatusOnSubmit,
      leadCategory: leadCategory.trim() || null,
      tagsToAdd: tagsToAddText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      triggerAutomationFlowId: triggerAutomationFlowId || null,
      targetWebhookIds,
      externalWebhookUrls: manualUrls,
      webhookTargets: namedWebhookTargets.filter((t) => t.url.trim()),
    };
  };

  const handleCreateFlow = async (e: FormEvent) => {
    e.preventDefault();
    if (!createName.trim()) {
      toast.warning('Please enter a Flow name.');
      return;
    }

    setCreating(true);
    try {
      const preset = PRESET_FLOW_TEMPLATES[createPresetKey];
      const isDyn = createIsDynamic || Boolean(preset?.isDynamic);
      const resolvedEndpoint =
        createEndpointUri.trim() ||
        (encryptionStatus?.endpointUrl?.startsWith('https://') ? encryptionStatus.endpointUrl : '');
      const payload = {
        name: createName.trim(),
        categories: [createCategory],
        isDynamic: isDyn,
        ...(isDyn && resolvedEndpoint ? { endpointUri: resolvedEndpoint } : {}),
        flowJson: preset?.flowJson || PRESET_FLOW_TEMPLATES.lead_generation.flowJson,
        ...(preset?.dynamicConfig ? { dynamicConfig: preset.dynamicConfig } : {}),
      };

      const res = await apiClient.post<{ data: WhatsappFlowItem }>('/api/whatsapp-flows', payload);
      if (res?.data?.validationErrors?.length) {
        toast.warning(`"${createName}" saved as Draft with Meta validation notes (see banner).`);
      } else {
        toast.success(`WhatsApp Flow "${createName}" created on Meta Cloud API!`);
      }
      setShowCreateModal(false);
      setCreateName('');
      setCreateEndpointUri('');
      await loadAll();
      if (res?.data) {
        setSelectedFlow(res.data);
        hydrateEditorFromFlow(res.data);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create WhatsApp Flow');
    } finally {
      setCreating(false);
    }
  };

  const handleSaveAndUploadAssets = async () => {
    if (!selectedFlow) return;
    let parsedJson: Record<string, any>;
    try {
      parsedJson = JSON.parse(flowJsonText);
      setJsonSyntaxError(null);
    } catch (err: any) {
      setJsonSyntaxError(err.message);
      toast.error('Invalid Flow JSON syntax. Fix errors before uploading.');
      return;
    }

    let parsedDyn: Record<string, any> = {};
    try {
      parsedDyn = editDynamicConfigText.trim() ? JSON.parse(editDynamicConfigText) : {};
    } catch {
      toast.error('Invalid JSON in Dynamic Screen Config.');
      return;
    }

    setSaving(true);
    try {
      const res = await apiClient.put<{ data: WhatsappFlowItem }>(
        `/api/whatsapp-flows/${selectedFlow._id}/assets`,
        {
          flowJson: parsedJson,
          isDynamic: editIsDynamic,
          endpointUri: editIsDynamic ? editEndpointUri.trim() || undefined : undefined,
          dynamicConfig: buildDynamicConfigPayload(parsedDyn),
          followUpConfig: buildFollowUpConfigPayload(),
        },
      );

      if (res?.data) {
        setSelectedFlow(res.data);
        setFlows((prev) => prev.map((f) => (f._id === res.data._id ? res.data : f)));
        hydrateEditorFromFlow(res.data);
        if (res.data.validationErrors && res.data.validationErrors.length > 0) {
          toast.warning(`Flow JSON uploaded with ${res.data.validationErrors.length} Meta validation warning(s).`);
        } else {
          toast.success('Flow JSON, Operations & Routing uploaded to Meta (/assets)!');
        }
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed uploading Flow JSON to Meta');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveFlowConfig = async () => {
    if (!selectedFlow) return;
    let parsedDyn: Record<string, any> = {};
    try {
      parsedDyn = editDynamicConfigText.trim() ? JSON.parse(editDynamicConfigText) : {};
    } catch {
      toast.error('Invalid JSON in Dynamic Screen Config.');
      return;
    }

    setSavingConfig(true);
    try {
      const res = await apiClient.put<{ data: WhatsappFlowItem }>(
        `/api/whatsapp-flows/${selectedFlow._id}/config`,
        {
          isDynamic: editIsDynamic,
          endpointUri: editIsDynamic ? editEndpointUri.trim() || undefined : undefined,
          dynamicConfig: buildDynamicConfigPayload(parsedDyn),
          followUpConfig: buildFollowUpConfigPayload(),
        },
      );
      if (res?.data) {
        setSelectedFlow(res.data);
        setFlows((prev) => prev.map((f) => (f._id === res.data._id ? res.data : f)));
        hydrateEditorFromFlow(res.data);
        toast.success('Saved External API Operations, Auth & Multi-App Webhook Config!');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed saving Flow integration config');
    } finally {
      setSavingConfig(false);
    }
  };

  const updateActiveOperation = (patch: Partial<OperationDraft>) => {
    setOperationsMap((prev) => {
      const current = prev[activeOperationKey] || createEmptyOperationDraft();
      return {
        ...prev,
        [activeOperationKey]: { ...current, ...patch },
      };
    });
  };

  const handleTestOperationLive = async () => {
    const activeOp = operationsMap[activeOperationKey];
    if (!activeOp || !activeOp.url.trim()) {
      toast.warning('Enter an Operation API URL before testing.');
      return;
    }

    let sampleData: Record<string, any> = {};
    let sampleContext: Record<string, any> = {};
    try {
      sampleData = sampleDataJson.trim() ? JSON.parse(sampleDataJson) : {};
      sampleContext = sampleContextJson.trim() ? JSON.parse(sampleContextJson) : {};
    } catch {
      toast.warning('Sample Data and Sample Context must be valid JSON objects.');
      return;
    }

    const dynCfg = buildDynamicConfigPayload({});
    const opPayload = dynCfg.operations[activeOperationKey] || {
      method: activeOp.method,
      url: activeOp.url.trim(),
    };

    setTestingOperation(true);
    setTestOperationResult(null);
    try {
      const endpoint = selectedFlow
        ? `/api/whatsapp-flows/${selectedFlow._id}/test-operation`
        : '/api/whatsapp-flows/test-operation';
      const res = await apiClient.post<{ data: TestOperationResult }>(endpoint, {
        screen: activeOperationKey,
        action: activeOperationKey === 'INIT' ? 'INIT' : 'data_exchange',
        operation: opPayload,
        authConfig: dynCfg.authConfig,
        sampleData,
        sampleContext,
        sampleContact: { phone: contacts[0]?.phone || '+15551622494', name: contacts[0]?.name || 'Alex Morgan' },
      });

      if (res?.data) {
        setTestOperationResult(res.data);
        if (res.data.ok) {
          toast.success(`Live test succeeded (HTTP ${res.data.statusCode || 200} in ${res.data.latencyMs}ms)`);
        } else {
          toast.warning(res.data.error || `Test returned HTTP ${res.data.statusCode || 'Error'}`);
        }
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed executing live operation test');
    } finally {
      setTestingOperation(false);
    }
  };

  const handleMapOperationField = (extracted: ExtractedOperationPath) => {
    const activeOp = operationsMap[activeOperationKey] || createEmptyOperationDraft();
    const rows = activeOp.responseMappingRows || [];
    if (rows.some((r) => r.value === extracted.path)) {
      toast.info(`Path "${extracted.path}" is already mapped.`);
      return;
    }
    let keyName = extracted.suggestedKey || 'field';
    if (rows.some((r) => r.key === keyName)) {
      keyName = `${keyName}_${rows.length + 1}`;
    }
    updateActiveOperation({
      responseMappingRows: [...rows, { key: keyName, value: extracted.path }],
    });
    toast.success(`Mapped ${keyName} <- ${extracted.path}`);
  };

  const handleAddNamedWebhookTarget = () => {
    const url = newTargetAppUrl.trim();
    const name = newTargetAppName.trim() || 'External App';
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
      toast.warning('Enter a valid http:// or https:// webhook URL.');
      return;
    }
    if (namedWebhookTargets.some((t) => t.url === url)) {
      toast.warning('This target webhook URL is already added.');
      return;
    }
    setNamedWebhookTargets((prev) => [
      ...prev,
      { name, url, ...(newTargetAppSecret.trim() ? { secret: newTargetAppSecret.trim() } : {}) },
    ]);
    setNewTargetAppName('');
    setNewTargetAppUrl('');
    setNewTargetAppSecret('');
    setShowAddWebhookTarget(false);
  };

  const handlePublishFlow = async () => {
    if (!selectedFlow) return;
    const confirmed = await swal.confirm(
      'Publish WhatsApp Flow?',
      `Publishing "${selectedFlow.name}" makes the Flow JSON immutable on Meta Cloud API. To make future edits, you will clone it into a new Draft version.`,
      'Publish Flow',
    );
    if (!confirmed) return;

    setSaving(true);
    try {
      const res = await apiClient.post<{ data: WhatsappFlowItem }>(
        `/api/whatsapp-flows/${selectedFlow._id}/publish`,
      );
      if (res?.data) {
        setSelectedFlow(res.data);
        setFlows((prev) => prev.map((f) => (f._id === res.data._id ? res.data : f)));
        toast.success(`"${res.data.name}" is now PUBLISHED and ready to dispatch!`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to publish WhatsApp Flow');
    } finally {
      setSaving(false);
    }
  };

  const handleCloneFlow = async () => {
    if (!selectedFlow) return;
    setSaving(true);
    try {
      const res = await apiClient.post<{ data: WhatsappFlowItem }>(
        `/api/whatsapp-flows/${selectedFlow._id}/clone`,
        { name: `${selectedFlow.name} (Draft)` },
      );
      toast.success('Flow cloned into a new editable DRAFT!');
      await loadAll();
      if (res?.data) {
        setSelectedFlow(res.data);
        hydrateEditorFromFlow(res.data);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed cloning Flow');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncFromMeta = async () => {
    setSyncing(true);
    try {
      const res = await apiClient.post<{ data: WhatsappFlowItem[] }>('/api/whatsapp-flows/sync');
      if (res?.data) {
        setFlows(res.data);
        toast.success(`Synced ${res.data.length} Flow(s) from Meta WABA.`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed syncing Flows from Meta');
    } finally {
      setSyncing(false);
    }
  };

  const handleSetupEncryption = async () => {
    setSettingUpEncryption(true);
    try {
      const res = await apiClient.post<{ data: EncryptionStatus }>(
        '/api/whatsapp-flows/encryption/setup',
      );
      if (res?.data) {
        setEncryptionStatus({
          configured: true,
          publicKey: res.data.publicKey,
          uploadedAt: res.data.uploadedAt,
          endpointUrl: res.data.endpointUrl,
        });
        toast.success('RSA-2048 key pair generated & uploaded to Meta (/whatsapp_business_encryption)!');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed setting up Dynamic Flow encryption');
    } finally {
      setSettingUpEncryption(false);
    }
  };

  const handleAddVisualField = () => {
    if (!newFieldName.trim() || !newFieldLabel.trim()) {
      toast.warning('Enter both field variable name (e.g. company_name) and display label.');
      return;
    }

    try {
      const parsed = JSON.parse(flowJsonText || '{}');
      const screens = Array.isArray(parsed.screens) ? [...parsed.screens] : [];
      if (screens.length === 0) {
        toast.warning('Flow JSON needs at least one screen before adding a field.');
        return;
      }

      const firstScreen = { ...screens[0] };
      const children = Array.isArray(firstScreen.layout?.children)
        ? [...firstScreen.layout.children]
        : [];

      const safeVarName = newFieldName.trim().replace(/[^a-zA-Z0-9_]/g, '_');
      const fieldObj: Record<string, any> = {
        type: newFieldType,
        name: safeVarName,
        label: newFieldLabel.trim(),
        required: true,
      };

      if (newFieldType === 'TextInput') {
        fieldObj['input-type'] = 'text';
      } else if (newFieldType === 'Dropdown' || newFieldType === 'RadioButtonsGroup') {
        fieldObj['data-source'] = newFieldOptions
          .split(',')
          .map((opt) => opt.trim())
          .filter(Boolean)
          .map((opt, idx) => ({
            id: `opt_${idx + 1}`,
            title: opt,
          }));
      }

      const footerIdx = children.findIndex((c: any) => c.type === 'Footer');
      if (footerIdx >= 0) {
        const footer = { ...children[footerIdx] };
        if (footer['on-click-action']?.payload) {
          footer['on-click-action'] = {
            ...footer['on-click-action'],
            payload: {
              ...footer['on-click-action'].payload,
              [safeVarName]: `\${form.${safeVarName}}`,
            },
          };
        }
        children.splice(footerIdx, 0, fieldObj);
        children[footerIdx + 1] = footer;
      } else {
        children.push(fieldObj);
      }

      firstScreen.layout = {
        ...(firstScreen.layout || { type: 'SingleColumnLayout' }),
        children,
      };
      screens[0] = firstScreen;
      const updated = { ...parsed, screens };
      setFlowJsonText(JSON.stringify(updated, null, 2));
      setJsonSyntaxError(null);
      setNewFieldName('');
      setNewFieldLabel('');
      toast.success(`Added "${safeVarName}" to screen "${firstScreen.id}"`);
    } catch {
      toast.error('Unable to modify Flow JSON: fix JSON syntax first.');
    }
  };

  const handleDispatchTestFlow = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFlow || !sendToPhone.trim()) {
      toast.warning('Enter a recipient WhatsApp phone number.');
      return;
    }

    setSendingFlow(true);
    try {
      const initialData = rowsToRecord(sendInitialDataRows);
      await apiClient.post(`/api/whatsapp-flows/${selectedFlow._id}/send`, {
        to: sendToPhone.trim(),
        dispatchType: sendDispatchType,
        headerText: sendHeaderText.trim() || undefined,
        bodyText: sendBodyText.trim(),
        footerText: sendFooterText.trim() || undefined,
        ctaText: sendCtaText.trim() || 'Open Form',
        templateName: sendDispatchType === 'template' ? sendTemplateName.trim() : undefined,
        languageCode: sendDispatchType === 'template' ? sendLanguageCode : undefined,
        ...(initialData ? { initialData } : {}),
        draftMode: selectedFlow.status === 'DRAFT',
      });
      toast.success('WhatsApp Flow dispatched with unique flow_token tracking!');
      setShowSendModal(false);
    } catch (err: any) {
      toast.error(err?.message || 'Failed dispatching WhatsApp Flow');
    } finally {
      setSendingFlow(false);
    }
  };

  const handleExportSubmissionsCsv = () => {
    if (submissions.length === 0) return;
    const rows = [
      ['Submitted At', 'Phone', 'Flow Token', 'Campaign ID', 'Responses JSON', 'Initial Data JSON', 'Webhook Deliveries JSON'],
      ...submissions.map((s) => [
        new Date(s.submittedAt).toISOString(),
        s.contactPhone,
        s.flowToken,
        s.campaignId || '',
        JSON.stringify(s.responses || {}).replace(/"/g, '""'),
        JSON.stringify(s.initialData || {}).replace(/"/g, '""'),
        JSON.stringify(s.webhookDeliveries || []).replace(/"/g, '""'),
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `whatsapp-flow-submissions-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const parsedFlowScreens: Array<{ id: string; title?: string }> = (() => {
    try {
      const parsed = JSON.parse(flowJsonText || '{}');
      return Array.isArray(parsed.screens) ? parsed.screens : [];
    } catch {
      return Array.isArray(selectedFlow?.flowJson?.screens) ? selectedFlow!.flowJson.screens : [];
    }
  })();

  const availableOperationKeys = Array.from(
    new Set([
      'INIT',
      ...parsedFlowScreens.map((s) => s.id).filter(Boolean),
      ...Object.keys(operationsMap),
    ]),
  );

  const activeOp = operationsMap[activeOperationKey] || createEmptyOperationDraft();

  const filteredSubmissions = submissions.filter((s) => {
    const q = submissionsSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      s.contactPhone.toLowerCase().includes(q) ||
      s.flowToken.toLowerCase().includes(q) ||
      (s.campaignId && s.campaignId.toLowerCase().includes(q)) ||
      JSON.stringify(s.responses || {}).toLowerCase().includes(q)
    );
  });

  const insertOpToken = (target: 'url' | 'body', token: string) => {
    if (target === 'url') {
      updateActiveOperation({ url: `${activeOp.url || ''}${token}` });
    } else {
      updateActiveOperation({ bodyText: `${activeOp.bodyText || ''}${token}` });
    }
  };

  return (
    <div className="page-container">
      <header className="page-header">
        <div className="page-header-left">
          <h1 className="page-title">Meta WhatsApp Flows Studio</h1>
          <p className="page-subtitle">
            Build, publish, encrypt, and dispatch native Meta WhatsApp Forms (Static &amp; Dynamic Flows) with automated <code>flow_token</code> CRM capture.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          {selectedFlow && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowApiModal(true)}
            >
              <Icon name="code" size={14} />
              <span>Integrate &amp; Batch Send API</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleSyncFromMeta}
            disabled={syncing}
          >
            <Icon name="refresh" size={14} />
            <span>{syncing ? 'Syncing...' : 'Sync from Meta'}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setShowCreateModal(true)}
          >
            <Icon name="plus" size={14} />
            <span>Create WhatsApp Flow</span>
          </button>
        </div>
      </header>

      {/* Sub-Tabs */}
      <div className="tab-nav" style={{ marginBottom: '20px' }}>
        <button
          type="button"
          className={`tab-item ${activeSubTab === 'designer' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('designer')}
        >
          Flow Designer &amp; Publisher ({flows.length})
        </button>
        <button
          type="button"
          className={`tab-item ${activeSubTab === 'submissions' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('submissions')}
        >
          Form Submissions (<code>nfm_reply</code>)
        </button>
        <button
          type="button"
          className={`tab-item ${activeSubTab === 'encryption' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('encryption')}
        >
          Dynamic Flow Encryption {encryptionStatus?.configured ? '✓' : '⚠'}
        </button>
      </div>

      {loading ? (
        <LoadingState message="Loading Meta WhatsApp Flows..." />
      ) : error ? (
        <ErrorAlert message={error} onRetry={loadAll} title="WhatsApp Flows Error" />
      ) : activeSubTab === 'encryption' ? (
        /* Dynamic Flow RSA-2048 Encryption Setup */
        <div className="section-card" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 className="section-title" style={{ margin: 0 }}>
                <Icon name="lock" className="section-title-icon" style={{ color: 'var(--color-primary)' }} />
                <span>Dynamic Flows RSA-2048 Encryption &amp; Data Endpoint</span>
              </h3>
              <p className="text-secondary" style={{ fontSize: '13px', margin: '4px 0 0' }}>
                Required when using Dynamic Flows (<code>data_api_version: &quot;3.0&quot;</code>) to fetch live appointment slots, inventory, or multi-screen server data.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSetupEncryption}
              disabled={settingUpEncryption}
            >
              <Icon name="key" size={14} />
              <span>
                {settingUpEncryption
                  ? 'Uploading Key to Meta...'
                  : encryptionStatus?.configured
                  ? 'Rotate RSA-2048 Key Pair'
                  : 'Generate & Upload RSA-2048 Key'}
              </span>
            </button>
          </div>

          <div
            style={{
              padding: '16px',
              borderRadius: '10px',
              backgroundColor: 'var(--color-surface-secondary)',
              border: '1px solid var(--color-border)',
              display: 'grid',
              gap: '12px',
            }}
          >
            <div>
              <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-foreground-muted)' }}>
                Encryption Status
              </div>
              <div style={{ marginTop: '4px', fontWeight: 700, color: encryptionStatus?.configured ? 'var(--color-success)' : 'var(--color-warning)' }}>
                {encryptionStatus?.configured
                  ? `Active & Uploaded to Meta (${encryptionStatus.uploadedAt ? new Date(encryptionStatus.uploadedAt).toLocaleString() : 'Verified'})`
                  : 'Not Configured (Required for Dynamic Flows only — Static Flows work without keys)'}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-foreground-muted)' }}>
                Data Exchange Endpoint URL ({encryptionStatus?.endpointUrl?.startsWith('https://') ? 'HTTPS' : 'Local Dev — Set API_PUBLIC_URL (HTTPS) for Production'})
              </div>
              <code style={{ display: 'block', marginTop: '4px', fontSize: '12px', color: 'var(--color-primary)', wordBreak: 'break-all' }}>
                {encryptionStatus?.endpointUrl || 'Configure API_PUBLIC_URL or CLIENT_URL'}
              </code>
            </div>

            {encryptionStatus?.publicKey && (
              <div>
                <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-foreground-muted)' }}>
                  Uploaded RSA-2048 Public Key (SPKI PEM)
                </div>
                <pre
                  style={{
                    marginTop: '6px',
                    padding: '10px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    fontSize: '11px',
                    overflowX: 'auto',
                  }}
                >
                  {encryptionStatus.publicKey}
                </pre>
              </div>
            )}
          </div>
        </div>
      ) : activeSubTab === 'submissions' ? (
        /* Parsed nfm_reply Submissions Inspector */
        <div className="section-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <h3 className="section-title" style={{ margin: 0 }}>
                <Icon name="document" className="section-title-icon" style={{ color: 'var(--color-primary)' }} />
                <span>WhatsApp Flow Submissions ({filteredSubmissions.length})</span>
              </h3>
              <p className="text-secondary" style={{ fontSize: '12px', margin: '4px 0 0' }}>
                Parsed inbound <code>nfm_reply</code> payloads correlated to tenant, campaign, initialData, and multi-app <code>webhookDeliveries</code>.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                className="form-select"
                value={submissionsScope}
                onChange={(e) => setSubmissionsScope(e.target.value as 'selected' | 'all')}
                style={{ height: '34px', minHeight: '34px', padding: '4px 10px', fontSize: '12px', width: 'auto' }}
              >
                <option value="selected">Selected Flow ({selectedFlow?.name || 'None'})</option>
                <option value="all">All Workspace Flows</option>
              </select>
              <input
                type="text"
                className="form-input-styled"
                placeholder="Search phone, token, campaignId..."
                value={submissionsSearch}
                onChange={(e) => setSubmissionsSearch(e.target.value)}
                style={{ height: '34px', fontSize: '12px', width: '210px' }}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void loadSubmissions(selectedFlow?._id)}
              >
                <Icon name="refresh" size={14} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleExportSubmissionsCsv}
                disabled={submissions.length === 0}
              >
                <Icon name="download" size={14} />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          {filteredSubmissions.length === 0 ? (
            <EmptyState
              title="No Flow Submissions Recorded Yet"
              description="Dispatch a WhatsApp Flow via API, batch send, or Campaign. Completed forms automatically populate here with initialData, externalContext, and per-app webhookDeliveries."
            />
          ) : (
            <div className="table-container">
              <table className="table-styled">
                <thead>
                  <tr>
                    <th>Submitted &amp; Source</th>
                    <th>Contact &amp; Token</th>
                    <th>Initial Data &amp; Context</th>
                    <th>Parsed Form Answers</th>
                    <th>Multi-App Webhook Deliveries</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSubmissions.map((sub) => {
                    const deliveries = sub.webhookDeliveries || [];
                    const initEntries = Object.entries(sub.initialData || {});
                    const ctxEntries = Object.entries(sub.externalContext || {});
                    return (
                      <tr key={sub._id}>
                        <td style={{ whiteSpace: 'nowrap', fontSize: '12px', verticalAlign: 'top' }}>
                          <div>{new Date(sub.submittedAt).toLocaleString()}</div>
                          <div style={{ marginTop: '6px' }}>
                            {sub.campaignId ? (
                              <span
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 700,
                                  padding: '2px 7px',
                                  borderRadius: '999px',
                                  backgroundColor: 'var(--color-primary-muted)',
                                  color: 'var(--color-primary)',
                                  fontFamily: 'monospace',
                                }}
                              >
                                Campaign: {String(sub.campaignId).slice(0, 10)}...
                              </span>
                            ) : (
                              <span
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 700,
                                  padding: '2px 7px',
                                  borderRadius: '999px',
                                  backgroundColor: 'var(--color-surface-secondary)',
                                  color: 'var(--color-foreground-secondary)',
                                  border: '1px solid var(--color-border)',
                                }}
                              >
                                Direct / API Dispatch
                              </span>
                            )}
                          </div>
                        </td>
                        <td style={{ verticalAlign: 'top' }}>
                          <div style={{ fontFamily: 'monospace', fontWeight: 700 }}>{sub.contactPhone}</div>
                          <div style={{ fontFamily: 'monospace', fontSize: '11px', color: 'var(--color-primary)', marginTop: '3px', wordBreak: 'break-all' }}>
                            {sub.flowToken}
                          </div>
                        </td>
                        <td style={{ verticalAlign: 'top', maxWidth: '220px' }}>
                          {initEntries.length === 0 && ctxEntries.length === 0 ? (
                            <span style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>—</span>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              {initEntries.map(([k, v]) => (
                                <span
                                  key={`init-${k}`}
                                  style={{
                                    fontSize: '10.5px',
                                    fontFamily: 'monospace',
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    backgroundColor: 'var(--color-info-muted)',
                                    color: 'var(--color-info)',
                                    wordBreak: 'break-all',
                                  }}
                                >
                                  init.{k}={typeof v === 'string' ? v : JSON.stringify(v)}
                                </span>
                              ))}
                              {ctxEntries.map(([k, v]) => (
                                <span
                                  key={`ctx-${k}`}
                                  style={{
                                    fontSize: '10.5px',
                                    fontFamily: 'monospace',
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    backgroundColor: 'var(--color-surface-secondary)',
                                    color: 'var(--color-foreground-secondary)',
                                    border: '1px solid var(--color-border)',
                                    wordBreak: 'break-all',
                                  }}
                                >
                                  ctx.{k}={typeof v === 'string' ? v : JSON.stringify(v)}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td style={{ verticalAlign: 'top', maxWidth: '340px' }}>
                          <pre
                            style={{
                              margin: 0,
                              padding: '8px',
                              borderRadius: '6px',
                              backgroundColor: 'var(--color-surface-secondary)',
                              fontSize: '11px',
                              maxWidth: '340px',
                              whiteSpace: 'pre-wrap',
                              wordBreak: 'normal',
                              overflowWrap: 'anywhere',
                              overflowX: 'auto',
                            }}
                          >
                            {JSON.stringify(sub.responses, null, 2)}
                          </pre>
                        </td>
                        <td style={{ verticalAlign: 'top', minWidth: '220px' }}>
                          {deliveries.length === 0 ? (
                            <span style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>No webhook targets</span>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              {deliveries.map((del, dIdx) => (
                                <div
                                  key={`${del.url}-${dIdx}`}
                                  style={{
                                    padding: '6px 8px',
                                    borderRadius: '6px',
                                    backgroundColor: 'var(--color-surface-secondary)',
                                    border: '1px solid var(--color-border)',
                                    fontSize: '11px',
                                  }}
                                >
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                    <span style={{ fontWeight: 700, color: 'var(--color-foreground)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {del.name || 'Webhook Target'}
                                    </span>
                                    <span
                                      style={{
                                        fontSize: '10px',
                                        fontWeight: 800,
                                        padding: '1px 6px',
                                        borderRadius: '999px',
                                        backgroundColor: del.status === 'success' ? 'var(--color-success-muted)' : 'var(--color-error-muted)',
                                        color: del.status === 'success' ? 'var(--color-success)' : 'var(--color-error)',
                                        flexShrink: 0,
                                      }}
                                    >
                                      {del.status === 'success'
                                        ? `${del.statusCode || 200} OK`
                                        : `FAILED${del.statusCode ? ` (${del.statusCode})` : ''}`}
                                      {del.durationMs !== undefined ? ` • ${del.durationMs}ms` : ''}
                                    </span>
                                  </div>
                                  <div style={{ fontFamily: 'monospace', fontSize: '10px', color: 'var(--color-foreground-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: '2px' }}>
                                    {del.url}
                                  </div>
                                  {del.error && (
                                    <div style={{ fontSize: '10px', color: 'var(--color-error)', marginTop: '2px' }}>
                                      {del.error}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* 1-Click Production Form Blueprints Bar */}
          <div
            className="section-card"
            style={{
              padding: '14px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--color-primary-muted)',
                  color: 'var(--color-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon name="sparkles" size={18} />
              </div>
              <div>
                <div style={{ fontSize: '13.5px', fontWeight: 800, color: 'var(--color-foreground)' }}>
                  1-Click Production Form Blueprints
                </div>
                <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)' }}>
                  Launch dynamic Meta Forms pre-wired with <code>data_exchange</code>, 2-step external API auth, and Dropdown <code>data-source</code> mapping.
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => openBlueprintCreator('order_status_live', 'Order Status & Live Tracking')}
              >
                <Icon name="zap" size={13} />
                <span>Order Status &amp; Live Tracking Form</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => openBlueprintCreator('product_catalog_order', 'Product Catalog & Instant Order')}
              >
                <Icon name="fork" size={13} />
                <span>Product Catalog &amp; Instant Order Form</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => openBlueprintCreator('lead_generation', 'Lead Qualification Form')}
              >
                <Icon name="plus" size={13} />
                <span>Lead Gen (Static)</span>
              </button>
            </div>
          </div>

          {/* Main Designer & Publisher Split Layout */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(230px, 260px) minmax(0, 1fr)', gap: '16px', alignItems: 'start', maxWidth: '100%' }}>
            {/* Left Sidebar: Workspace Flows List */}
            <div className="section-card" style={{ padding: '14px', minWidth: 0, overflow: 'hidden' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-foreground-muted)', marginBottom: '10px' }}>
                Your WABA Flows ({flows.length})
              </div>
              {flows.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--color-foreground-secondary)', padding: '16px 4px', textAlign: 'center' }}>
                  No Flows yet. Click a Blueprint above or &quot;Create WhatsApp Flow&quot;.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {flows.map((f) => {
                    const isActive = selectedFlow?._id === f._id;
                    return (
                      <button
                        key={f._id}
                        type="button"
                        onClick={() => handleSelectFlow(f)}
                        style={{
                          width: '100%',
                          minWidth: 0,
                          overflow: 'hidden',
                          textAlign: 'left',
                          padding: '12px',
                          borderRadius: '8px',
                          border: isActive ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                          backgroundColor: isActive ? 'var(--color-primary-muted)' : 'var(--color-surface)',
                          cursor: 'pointer',
                          boxSizing: 'border-box',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                          <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--color-foreground)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                            {f.name}
                          </span>
                          <span
                            className={`badge ${
                              f.status === 'PUBLISHED'
                                ? 'badge-success'
                                : f.status === 'BLOCKED' || f.status === 'THROTTLED'
                                ? 'badge-error'
                                : 'badge-warning'
                            }`}
                            style={{ fontSize: '9px', flexShrink: 0 }}
                          >
                            {f.status}
                          </span>
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '4px', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          Meta: {f.metaFlowId}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', fontSize: '10px', color: 'var(--color-foreground-secondary)' }}>
                          <span>{f.isDynamic ? '⚡ Dynamic Flow' : '📄 Static Flow'}</span>
                          <span>{f.submissionCount || 0} submissions</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Workspace: Editor, Dynamic Auth/Ops, Multi-App Webhooks & Publish */}
            {!selectedFlow ? (
              <div className="section-card">
                <EmptyState
                  title="Create or Select a WhatsApp Flow"
                  description="Create a Static form or Encrypted Dynamic Flow directly against Meta Graph API without opening Meta Business Manager."
                  actionLabel="Create WhatsApp Flow"
                  onAction={() => setShowCreateModal(true)}
                />
              </div>
            ) : (
              <div className="section-card" style={{ display: 'flex', flexDirection: 'column', gap: '18px', minWidth: 0, overflow: 'hidden' }}>
                {/* Header Bar */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', paddingBottom: '12px', borderBottom: '1px solid var(--color-border)' }}>
                  <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, overflowWrap: 'anywhere' }}>{selectedFlow.name}</h3>
                      <span className={`badge ${selectedFlow.status === 'PUBLISHED' ? 'badge-success' : 'badge-warning'}`}>
                        {selectedFlow.status}
                      </span>
                      <span className="badge badge-neutral">
                        {selectedFlow.isDynamic ? 'Dynamic (Endpoint)' : 'Static Form'}
                      </span>
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', marginTop: '4px', fontFamily: 'monospace', overflowWrap: 'anywhere' }}>
                      Flow ID: {selectedFlow._id} • Meta ID: {selectedFlow.metaFlowId} • {(selectedFlow.categories || []).join(', ')}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {selectedFlow.previewUrl && (
                      <a
                        href={selectedFlow.previewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-secondary btn-sm btn-icon"
                        title="Open Meta Preview"
                        aria-label="Open Meta Preview"
                      >
                        <Icon name="external-link" size={14} />
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm btn-icon"
                      onClick={() => setShowApiModal(true)}
                      title="Integrate via API & Batch Send"
                      aria-label="Integrate via API & Batch Send"
                    >
                      <Icon name="code" size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm btn-icon"
                      onClick={() => {
                        setSendToPhone(contacts[0]?.phone || '');
                        setShowSendModal(true);
                      }}
                      title="Send Flow to Recipient"
                      aria-label="Send Flow to Recipient"
                    >
                      <Icon name="send" size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm btn-icon"
                      onClick={handleSaveFlowConfig}
                      disabled={savingConfig}
                      title={savingConfig ? 'Saving Config...' : 'Save External API Operations, Auth & Multi-App Webhooks (works even when PUBLISHED)'}
                      aria-label="Save Operations & Webhooks"
                    >
                      <Icon name={savingConfig ? 'spinner' : 'sliders'} size={14} className={savingConfig ? 'spin' : undefined} />
                    </button>
                    {selectedFlow.status === 'DRAFT' ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm btn-icon"
                          onClick={handleSaveAndUploadAssets}
                          disabled={saving}
                          title={saving ? 'Uploading flow.json...' : 'Save & Upload flow.json'}
                          aria-label="Save & Upload flow.json"
                        >
                          <Icon name={saving ? 'spinner' : 'check'} size={14} className={saving ? 'spin' : undefined} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={handlePublishFlow}
                          disabled={saving}
                          title="Publish Flow to Meta Cloud"
                        >
                          <Icon name="plane" size={13} />
                          <span>Publish</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm btn-icon"
                        onClick={handleCloneFlow}
                        disabled={saving}
                        title="Clone Published Flow to Draft"
                        aria-label="Clone Published Flow to Draft"
                      >
                        <Icon name="copy" size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {selectedFlow.status === 'PUBLISHED' && (
                  <div style={{ padding: '10px 14px', borderRadius: '8px', backgroundColor: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.3)', fontSize: '12px' }}>
                    <strong>Published Flow:</strong> Flow JSON is immutable on Meta, but you can live-update <strong>External API Auth, Per-Screen Operations, and Multi-App Webhook Targets</strong> below using <strong>Save Ops &amp; Webhooks</strong> (<code>PUT /api/whatsapp-flows/:id/config</code>).
                  </div>
                )}

                {selectedFlow.validationErrors && selectedFlow.validationErrors.length > 0 && (
                  <div style={{ padding: '12px 14px', borderRadius: '8px', backgroundColor: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.3)', fontSize: '12px', color: 'var(--color-error)' }}>
                    <strong>Meta Flow JSON Validation Diagnostics:</strong>
                    <pre style={{ margin: '6px 0 0', fontSize: '11px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                      {JSON.stringify(selectedFlow.validationErrors, null, 2)}
                    </pre>
                  </div>
                )}

                {selectedFlow.status === 'DRAFT' && (!selectedFlow.flowJson?.screens || selectedFlow.flowJson.screens.length === 0) && (
                  <div style={{ padding: '12px 14px', borderRadius: '8px', backgroundColor: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.35)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', fontSize: '12px' }}>
                    <div>
                      <strong>Empty Draft Flow:</strong> Load a starter schema so Visual Field Builder and Per-Screen Operations work right away.
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {Object.entries(PRESET_FLOW_TEMPLATES).map(([k, p]) => (
                        <button
                          key={k}
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setFlowJsonText(JSON.stringify(p.flowJson, null, 2));
                            setJsonSyntaxError(null);
                            if (p.isDynamic) {
                              setEditIsDynamic(true);
                            }
                            const ops = p.dynamicConfig?.operations as Record<string, any> | undefined;
                            if (ops) {
                              setOperationsMap((prev) => {
                                const merged = { ...prev };
                                Object.entries(ops).forEach(([opKey, opCfg]) => {
                                  merged[opKey] = operationToDraft(opCfg);
                                });
                                return merged;
                              });
                            }
                            toast.info(`Loaded "${p.label}" into Draft editor. Click "Save & Upload flow.json" to persist.`);
                          }}
                          style={{ fontSize: '11px' }}
                        >
                          Load {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Field Builder (only for DRAFT flows) */}
                {selectedFlow.status === 'DRAFT' && (
                  <div style={{ padding: '14px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '10px' }}>
                      Quick Add Form Field to First Screen
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(130px, 150px) minmax(0, 1fr) minmax(0, 1fr) auto', gap: '8px', alignItems: 'center' }}>
                      <select
                        className="form-select"
                        value={newFieldType}
                        onChange={(e) => setNewFieldType(e.target.value as any)}
                        style={{ height: '36px', minHeight: '36px', padding: '4px 10px', fontSize: '12px' }}
                      >
                        <option value="TextInput">Text Input</option>
                        <option value="TextArea">Multi-line Text</option>
                        <option value="Dropdown">Dropdown</option>
                        <option value="RadioButtonsGroup">Radio Buttons</option>
                        <option value="DatePicker">Date Picker</option>
                        <option value="OptIn">Consent Opt-In</option>
                      </select>
                      <input
                        type="text"
                        className="form-input-styled"
                        placeholder="Field key (e.g. company_name)"
                        value={newFieldName}
                        onChange={(e) => setNewFieldName(e.target.value)}
                        style={{ height: '36px', fontSize: '12px' }}
                      />
                      <input
                        type="text"
                        className="form-input-styled"
                        placeholder="Label (e.g. Company Name)"
                        value={newFieldLabel}
                        onChange={(e) => setNewFieldLabel(e.target.value)}
                        style={{ height: '36px', fontSize: '12px' }}
                      />
                      <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddVisualField}>
                        + Add Field
                      </button>
                    </div>
                    {(newFieldType === 'Dropdown' || newFieldType === 'RadioButtonsGroup') && (
                      <input
                        type="text"
                        className="form-input-styled"
                        placeholder="Comma-separated options (e.g. Basic, Pro, Enterprise)"
                        value={newFieldOptions}
                        onChange={(e) => setNewFieldOptions(e.target.value)}
                        style={{ marginTop: '8px', height: '34px', fontSize: '12px', width: '100%' }}
                      />
                    )}
                  </div>
                )}

                {/* Raw Flow JSON Editor */}
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label className="form-label-styled" style={{ margin: 0 }}>
                      Meta Flow JSON (<code>flow.json</code> • <code>asset_type: FLOW_JSON</code>)
                    </label>
                    {jsonSyntaxError && (
                      <span style={{ fontSize: '11px', color: 'var(--color-error)' }}>
                        Syntax Error: {jsonSyntaxError}
                      </span>
                    )}
                  </div>
                  <textarea
                    rows={12}
                    className="form-textarea"
                    readOnly={selectedFlow.status !== 'DRAFT'}
                    value={flowJsonText}
                    onChange={(e) => {
                      setFlowJsonText(e.target.value);
                      try {
                        JSON.parse(e.target.value);
                        setJsonSyntaxError(null);
                      } catch (err: any) {
                        setJsonSyntaxError(err.message);
                      }
                    }}
                    style={{ fontFamily: 'monospace', fontSize: '12px', lineHeight: 1.45 }}
                  />
                </div>

                {/* External API Operations & Auth Builder (Dynamic Flows) */}
                <div style={{ padding: '16px', borderRadius: '10px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: 800, color: 'var(--color-foreground)' }}>
                        ⚡ Dynamic Flow External API Operations &amp; Auth Builder
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--color-foreground-muted)' }}>
                        Authenticate with external stores/ERPs (Bearer, API Key, Basic, or 2-Step Login Token Auth) to load live order details &amp; product catalogs during <code>INIT</code> / <code>data_exchange</code>.
                      </div>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={editIsDynamic}
                        onChange={(e) => setEditIsDynamic(e.target.checked)}
                      />
                      Enable Dynamic Endpoint
                    </label>
                  </div>

                  {editIsDynamic && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '10px' }}>
                        <div>
                          <label style={{ fontSize: '11px', fontWeight: 700 }}>Meta <code>endpoint_uri</code></label>
                          <input
                            type="text"
                            className="form-input-styled"
                            value={editEndpointUri}
                            onChange={(e) => setEditEndpointUri(e.target.value)}
                            placeholder="https://your-api.com/api/whatsapp-flows/data-exchange/..."
                            style={{ fontSize: '11px', fontFamily: 'monospace' }}
                          />
                        </div>
                        <div>
                          <label style={{ fontSize: '11px', fontWeight: 700 }}>Optional Fallback Bridge URL</label>
                          <input
                            type="url"
                            className="form-input-styled"
                            value={editExternalDataUrl}
                            onChange={(e) => setEditExternalDataUrl(e.target.value)}
                            placeholder="https://api.yourcrm.com/flow-bridge (Optional)"
                            style={{ fontSize: '11px' }}
                          />
                        </div>
                      </div>

                      {/* Flow-Level External Auth Config */}
                      <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                          <span style={{ fontSize: '12.5px', fontWeight: 700 }}>🔐 External System Authentication (<code>dynamicConfig.authConfig</code>)</span>
                          <select
                            className="form-select"
                            value={flowAuthType}
                            onChange={(e) => setFlowAuthType(e.target.value as ExternalFlowAuthType)}
                            style={{ height: '34px', minHeight: '34px', padding: '4px 10px', fontSize: '12px', minWidth: '210px', width: 'auto' }}
                          >
                            <option value="none">None (Public Endpoint)</option>
                            <option value="bearer">Bearer Token</option>
                            <option value="api_key">API Key Header</option>
                            <option value="basic">Basic Auth (Username / Password)</option>
                            <option value="login_token">2-Step Login Token Auth (Login → Token → Data API)</option>
                            <option value="custom">Custom Auth Header</option>
                          </select>
                        </div>

                        {flowAuthType === 'bearer' && (
                          <input
                            type="password"
                            className="form-input-styled"
                            placeholder="Bearer Token (e.g. sk_live_...)"
                            value={flowAuthToken}
                            onChange={(e) => setFlowAuthToken(e.target.value)}
                            style={{ fontSize: '12px' }}
                          />
                        )}

                        {(flowAuthType === 'api_key' || flowAuthType === 'custom') && (
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: '8px' }}>
                            <input
                              type="text"
                              className="form-input-styled"
                              placeholder="Header Name (e.g. x-api-key)"
                              value={flowApiKeyHeader}
                              onChange={(e) => setFlowApiKeyHeader(e.target.value)}
                              style={{ fontSize: '12px', fontFamily: 'monospace' }}
                            />
                            <input
                              type="password"
                              className="form-input-styled"
                              placeholder="Header / API Key Value"
                              value={flowApiKeyValue}
                              onChange={(e) => setFlowApiKeyValue(e.target.value)}
                              style={{ fontSize: '12px' }}
                            />
                          </div>
                        )}

                        {flowAuthType === 'basic' && (
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                            <input
                              type="text"
                              className="form-input-styled"
                              placeholder="Basic Auth Username"
                              value={flowBasicUsername}
                              onChange={(e) => setFlowBasicUsername(e.target.value)}
                              style={{ fontSize: '12px' }}
                            />
                            <input
                              type="password"
                              className="form-input-styled"
                              placeholder="Basic Auth Password"
                              value={flowBasicPassword}
                              onChange={(e) => setFlowBasicPassword(e.target.value)}
                              style={{ fontSize: '12px' }}
                            />
                          </div>
                        )}

                        {flowAuthType === 'login_token' && (
                          <div style={{ padding: '10px', borderRadius: '6px', backgroundColor: 'var(--color-surface-secondary)', border: '1px dashed var(--color-border)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--color-primary)' }}>
                              Step 1: Login Request → Step 2: Extract Token &amp; Inject Into Operation Header
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: '100px minmax(0, 1fr)', gap: '8px' }}>
                              <select
                                className="form-select"
                                value={flowLoginMethod}
                                onChange={(e) => setFlowLoginMethod(e.target.value as any)}
                                style={{ height: '34px', minHeight: '34px', padding: '4px 8px', fontSize: '12px' }}
                              >
                                <option value="POST">POST</option>
                                <option value="GET">GET</option>
                                <option value="PUT">PUT</option>
                                <option value="PATCH">PATCH</option>
                              </select>
                              <input
                                type="text"
                                className="form-input-styled"
                                placeholder="Login Endpoint URL (https://api.yourstore.com/auth/login)"
                                value={flowLoginUrl}
                                onChange={(e) => setFlowLoginUrl(e.target.value)}
                                style={{ fontSize: '12px', fontFamily: 'monospace' }}
                              />
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 120px', gap: '8px' }}>
                              <div>
                                <label style={{ fontSize: '10.5px', fontWeight: 600 }}>Token JSON Path</label>
                                <input
                                  type="text"
                                  className="form-input-styled"
                                  placeholder="access_token or data.token"
                                  value={flowLoginTokenPath}
                                  onChange={(e) => setFlowLoginTokenPath(e.target.value)}
                                  style={{ fontSize: '11.5px', fontFamily: 'monospace' }}
                                />
                              </div>
                              <div>
                                <label style={{ fontSize: '10.5px', fontWeight: 600 }}>Inject Header Name</label>
                                <input
                                  type="text"
                                  className="form-input-styled"
                                  placeholder="Authorization"
                                  value={flowLoginHeaderName}
                                  onChange={(e) => setFlowLoginHeaderName(e.target.value)}
                                  style={{ fontSize: '11.5px', fontFamily: 'monospace' }}
                                />
                              </div>
                              <div>
                                <label style={{ fontSize: '10.5px', fontWeight: 600 }}>Prefix</label>
                                <input
                                  type="text"
                                  className="form-input-styled"
                                  placeholder="Bearer"
                                  value={flowLoginTokenPrefix}
                                  onChange={(e) => setFlowLoginTokenPrefix(e.target.value)}
                                  style={{ fontSize: '11.5px', fontFamily: 'monospace' }}
                                />
                              </div>
                            </div>
                            <div>
                              <label style={{ fontSize: '10.5px', fontWeight: 600 }}>Login Request Body (JSON)</label>
                              <textarea
                                rows={2}
                                className="form-textarea"
                                value={flowLoginBodyText}
                                onChange={(e) => setFlowLoginBodyText(e.target.value)}
                                placeholder='{"clientId": "...", "clientSecret": "..."}'
                                style={{ fontSize: '11px', fontFamily: 'monospace' }}
                              />
                            </div>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                                <label style={{ fontSize: '10.5px', fontWeight: 600 }}>Login Headers ({flowLoginHeaderRows.length})</label>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => setFlowLoginHeaderRows((prev) => [...prev, { key: '', value: '' }])}
                                  style={{ fontSize: '10.5px', padding: '2px 6px' }}
                                >
                                  + Header
                                </button>
                              </div>
                              {flowLoginHeaderRows.map((row, idx) => (
                                <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr auto', gap: '6px', marginBottom: '4px' }}>
                                  <input
                                    type="text"
                                    className="form-input-styled"
                                    placeholder="Header"
                                    value={row.key}
                                    onChange={(e) => {
                                      const next = [...flowLoginHeaderRows];
                                      next[idx] = { ...next[idx], key: e.target.value };
                                      setFlowLoginHeaderRows(next);
                                    }}
                                    style={{ height: '30px', fontSize: '11px', fontFamily: 'monospace' }}
                                  />
                                  <input
                                    type="text"
                                    className="form-input-styled"
                                    placeholder="Value"
                                    value={row.value}
                                    onChange={(e) => {
                                      const next = [...flowLoginHeaderRows];
                                      next[idx] = { ...next[idx], value: e.target.value };
                                      setFlowLoginHeaderRows(next);
                                    }}
                                    style={{ height: '30px', fontSize: '11px' }}
                                  />
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => setFlowLoginHeaderRows((prev) => prev.filter((_, i) => i !== idx))}
                                    style={{ color: 'var(--color-error)' }}
                                  >
                                    <Icon name="trash" size={12} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Per-Screen Operations Builder */}
                      <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                          <span style={{ fontSize: '12.5px', fontWeight: 700 }}>
                            🔌 Per-Screen Operation (<code>INIT</code> / Screen IDs)
                          </span>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                            <select
                              className="form-select"
                              value={activeOperationKey}
                              onChange={(e) => {
                                const k = e.target.value;
                                setActiveOperationKey(k);
                                if (!operationsMap[k]) {
                                  setOperationsMap((prev) => ({ ...prev, [k]: createEmptyOperationDraft() }));
                                }
                              }}
                              style={{ height: '34px', minHeight: '34px', padding: '4px 10px', fontSize: '12px', fontFamily: 'monospace', width: 'auto' }}
                            >
                              {availableOperationKeys.map((k) => (
                                <option key={k} value={k}>
                                  {k === 'INIT' ? 'INIT (On Flow Open)' : `Screen: ${k}`}
                                  {operationsMap[k]?.url ? ' ✓' : ''}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              className="form-input-styled"
                              placeholder="Custom screen ID..."
                              value={newOperationKeyInput}
                              onChange={(e) => setNewOperationKeyInput(e.target.value)}
                              style={{ height: '32px', fontSize: '11.5px', width: '130px', fontFamily: 'monospace' }}
                            />
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                const k = newOperationKeyInput.trim();
                                if (!k) return;
                                setOperationsMap((prev) => ({
                                  ...prev,
                                  [k]: prev[k] || createEmptyOperationDraft(),
                                }));
                                setActiveOperationKey(k);
                                setNewOperationKeyInput('');
                              }}
                            >
                              + Add Key
                            </button>
                          </div>
                        </div>

                        {/* Method + URL + Timeout */}
                        <div style={{ display: 'grid', gridTemplateColumns: '100px minmax(0, 1fr) 90px', gap: '8px' }}>
                          <select
                            className="form-select"
                            value={activeOp.method}
                            onChange={(e) => updateActiveOperation({ method: e.target.value as any })}
                            style={{ height: '34px', minHeight: '34px', padding: '4px 8px', fontSize: '12px' }}
                          >
                            <option value="GET">GET</option>
                            <option value="POST">POST</option>
                            <option value="PUT">PUT</option>
                            <option value="PATCH">PATCH</option>
                          </select>
                          <input
                            type="text"
                            className="form-input-styled"
                            placeholder="https://api.yourstore.com/orders/{{data.order_id}}"
                            value={activeOp.url}
                            onChange={(e) => updateActiveOperation({ url: e.target.value })}
                            style={{ fontSize: '12px', fontFamily: 'monospace' }}
                          />
                          <input
                            type="number"
                            className="form-input-styled"
                            min={500}
                            max={30000}
                            value={activeOp.timeoutMs}
                            onChange={(e) => updateActiveOperation({ timeoutMs: Number(e.target.value) || 10000 })}
                            title="Timeout (ms)"
                            style={{ fontSize: '12px' }}
                          />
                        </div>

                        {/* Variable Chips for URL */}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', alignItems: 'center' }}>
                          <span style={{ fontSize: '10.5px', color: 'var(--color-foreground-muted)' }}>Insert into URL:</span>
                          {['{{data.order_id}}', '{{data.category}}', '{{context.storeId}}', '{{contact.phone}}', '{{contact.name}}'].map((chip) => (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => insertOpToken('url', chip)}
                              style={{
                                fontSize: '10.5px',
                                fontFamily: 'monospace',
                                padding: '2px 7px',
                                borderRadius: '999px',
                                backgroundColor: 'var(--color-surface-secondary)',
                                color: 'var(--color-primary)',
                                border: '1px solid var(--color-border)',
                                cursor: 'pointer',
                              }}
                            >
                              + {chip}
                            </button>
                          ))}
                        </div>

                        {/* Next Screen & Error Screen & Per-Operation Auth Override */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)', gap: '8px' }}>
                          <div style={{ minWidth: 0 }}>
                            <label style={{ fontSize: '10.5px', fontWeight: 600 }}>Next Screen on Success</label>
                            <select
                              className="form-select"
                              value={activeOp.nextScreen}
                              onChange={(e) => updateActiveOperation({ nextScreen: e.target.value })}
                              style={{ height: '34px', minHeight: '34px', padding: '4px 10px', fontSize: '11.5px', fontFamily: 'monospace' }}
                            >
                              <option value="">Auto / nextScreenMap</option>
                              {parsedFlowScreens.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.id}
                                </option>
                              ))}
                              <option value="COMPLETE">COMPLETE</option>
                            </select>
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <label style={{ fontSize: '10.5px', fontWeight: 600 }}>Error Screen (Optional)</label>
                            <input
                              type="text"
                              className="form-input-styled"
                              placeholder="Same screen if empty"
                              value={activeOp.errorScreen}
                              onChange={(e) => updateActiveOperation({ errorScreen: e.target.value })}
                              style={{ height: '34px', fontSize: '11.5px', fontFamily: 'monospace' }}
                            />
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <label style={{ fontSize: '10.5px', fontWeight: 600 }}>Auth Override</label>
                            <select
                              className="form-select"
                              value={activeOp.authOverride}
                              onChange={(e) => updateActiveOperation({ authOverride: e.target.value as any })}
                              style={{ height: '34px', minHeight: '34px', padding: '4px 10px', fontSize: '11.5px' }}
                            >
                              <option value="inherit">Inherit Flow Auth ({flowAuthType})</option>
                              <option value="none">None</option>
                              <option value="bearer">Bearer</option>
                              <option value="api_key">API Key</option>
                              <option value="basic">Basic Auth</option>
                              <option value="login_token">2-Step Login Token</option>
                            </select>
                          </div>
                        </div>

                        {/* Key-Value Headers & Query Params */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '10px' }}>
                          <div style={{ padding: '8px', borderRadius: '6px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                              <span style={{ fontSize: '11px', fontWeight: 700 }}>Headers ({activeOp.headerRows.length})</span>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => updateActiveOperation({ headerRows: [...activeOp.headerRows, { key: '', value: '' }] })}
                                style={{ fontSize: '10.5px', padding: '1px 6px' }}
                              >
                                + Add
                              </button>
                            </div>
                            {activeOp.headerRows.map((r, rIdx) => (
                              <div key={rIdx} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '4px', marginBottom: '4px' }}>
                                <input
                                  type="text"
                                  className="form-input-styled"
                                  placeholder="Key"
                                  value={r.key}
                                  onChange={(e) => {
                                    const next = [...activeOp.headerRows];
                                    next[rIdx] = { ...next[rIdx], key: e.target.value };
                                    updateActiveOperation({ headerRows: next });
                                  }}
                                  style={{ height: '28px', fontSize: '11px', fontFamily: 'monospace' }}
                                />
                                <input
                                  type="text"
                                  className="form-input-styled"
                                  placeholder="Value"
                                  value={r.value}
                                  onChange={(e) => {
                                    const next = [...activeOp.headerRows];
                                    next[rIdx] = { ...next[rIdx], value: e.target.value };
                                    updateActiveOperation({ headerRows: next });
                                  }}
                                  style={{ height: '28px', fontSize: '11px' }}
                                />
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => updateActiveOperation({ headerRows: activeOp.headerRows.filter((_, i) => i !== rIdx) })}
                                  style={{ color: 'var(--color-error)', padding: '2px' }}
                                >
                                  <Icon name="trash" size={12} />
                                </button>
                              </div>
                            ))}
                          </div>

                          <div style={{ padding: '8px', borderRadius: '6px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                              <span style={{ fontSize: '11px', fontWeight: 700 }}>Query Params ({activeOp.queryParamRows.length})</span>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => updateActiveOperation({ queryParamRows: [...activeOp.queryParamRows, { key: '', value: '' }] })}
                                style={{ fontSize: '10.5px', padding: '1px 6px' }}
                              >
                                + Add
                              </button>
                            </div>
                            {activeOp.queryParamRows.map((r, rIdx) => (
                              <div key={rIdx} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '4px', marginBottom: '4px' }}>
                                <input
                                  type="text"
                                  className="form-input-styled"
                                  placeholder="Param"
                                  value={r.key}
                                  onChange={(e) => {
                                    const next = [...activeOp.queryParamRows];
                                    next[rIdx] = { ...next[rIdx], key: e.target.value };
                                    updateActiveOperation({ queryParamRows: next });
                                  }}
                                  style={{ height: '28px', fontSize: '11px', fontFamily: 'monospace' }}
                                />
                                <input
                                  type="text"
                                  className="form-input-styled"
                                  placeholder="{{data.category}}"
                                  value={r.value}
                                  onChange={(e) => {
                                    const next = [...activeOp.queryParamRows];
                                    next[rIdx] = { ...next[rIdx], value: e.target.value };
                                    updateActiveOperation({ queryParamRows: next });
                                  }}
                                  style={{ height: '28px', fontSize: '11px' }}
                                />
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => updateActiveOperation({ queryParamRows: activeOp.queryParamRows.filter((_, i) => i !== rIdx) })}
                                  style={{ color: 'var(--color-error)', padding: '2px' }}
                                >
                                  <Icon name="trash" size={12} />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>

                        {['POST', 'PUT', 'PATCH'].includes(activeOp.method) && (
                          <div>
                            <label style={{ fontSize: '10.5px', fontWeight: 600 }}>Request Body (JSON, supports <code>&#123;&#123;data.*&#125;&#125;</code> &amp; <code>&#123;&#123;context.*&#125;&#125;</code>)</label>
                            <textarea
                              rows={2}
                              className="form-textarea"
                              value={activeOp.bodyText}
                              onChange={(e) => updateActiveOperation({ bodyText: e.target.value })}
                              placeholder='{"orderId": "{{data.order_id}}", "phone": "{{contact.phone}}"}'
                              style={{ fontSize: '11.5px', fontFamily: 'monospace' }}
                            />
                          </div>
                        )}

                        {/* Response Field Mapping -> Screen Data */}
                        <div style={{ padding: '10px', borderRadius: '6px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '6px' }}>
                            <span style={{ fontSize: '11.5px', fontWeight: 700 }}>
                              Response Field Mapping → Screen <code>data</code> (supports Dropdown <code>items[].&#123;id:sku,title:name&#125;</code>)
                            </span>
                            <div style={{ display: 'flex', gap: '6px' }}>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() =>
                                  updateActiveOperation({
                                    responseMappingRows: [
                                      ...activeOp.responseMappingRows,
                                      { key: 'product_options', value: 'items[].{id:sku,title:name,description:price_label}' },
                                    ],
                                  })
                                }
                                style={{ fontSize: '10.5px', padding: '2px 7px' }}
                              >
                                + Array Data-Source
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() =>
                                  updateActiveOperation({
                                    responseMappingRows: [...activeOp.responseMappingRows, { key: '', value: '' }],
                                  })
                                }
                                style={{ fontSize: '10.5px', padding: '2px 7px' }}
                              >
                                + Add Mapping
                              </button>
                            </div>
                          </div>
                          {activeOp.responseMappingRows.length === 0 ? (
                            <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                              No field mappings yet. Click &quot;Test Auth &amp; Operation Live&quot; below to auto-discover clickable JSON paths!
                            </div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              {activeOp.responseMappingRows.map((row, mIdx) => (
                                <div key={mIdx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.6fr auto', gap: '6px' }}>
                                  <input
                                    type="text"
                                    className="form-input-styled"
                                    placeholder="Screen data key (e.g. order_status)"
                                    value={row.key}
                                    onChange={(e) => {
                                      const next = [...activeOp.responseMappingRows];
                                      next[mIdx] = { ...next[mIdx], key: e.target.value };
                                      updateActiveOperation({ responseMappingRows: next });
                                    }}
                                    style={{ height: '30px', fontSize: '11px', fontFamily: 'monospace' }}
                                  />
                                  <input
                                    type="text"
                                    className="form-input-styled"
                                    placeholder="JSON path or items[].{id:sku,title:name}"
                                    value={row.value}
                                    onChange={(e) => {
                                      const next = [...activeOp.responseMappingRows];
                                      next[mIdx] = { ...next[mIdx], value: e.target.value };
                                      updateActiveOperation({ responseMappingRows: next });
                                    }}
                                    style={{ height: '30px', fontSize: '11px', fontFamily: 'monospace' }}
                                  />
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() =>
                                      updateActiveOperation({
                                        responseMappingRows: activeOp.responseMappingRows.filter((_, i) => i !== mIdx),
                                      })
                                    }
                                    style={{ color: 'var(--color-error)' }}
                                  >
                                    <Icon name="trash" size={12} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Live Operation Tester */}
                        <div style={{ padding: '10px', borderRadius: '6px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                            <div>
                              <label style={{ fontSize: '10.5px', fontWeight: 600 }}>Sample <code>&#123;&#123;data.*&#125;&#125;</code> JSON</label>
                              <textarea
                                rows={2}
                                className="form-textarea"
                                value={sampleDataJson}
                                onChange={(e) => setSampleDataJson(e.target.value)}
                                style={{ fontSize: '11px', fontFamily: 'monospace' }}
                              />
                            </div>
                            <div>
                              <label style={{ fontSize: '10.5px', fontWeight: 600 }}>Sample <code>&#123;&#123;context.*&#125;&#125;</code> JSON</label>
                              <textarea
                                rows={2}
                                className="form-textarea"
                                value={sampleContextJson}
                                onChange={(e) => setSampleContextJson(e.target.value)}
                                style={{ fontSize: '11px', fontFamily: 'monospace' }}
                              />
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={handleTestOperationLive}
                              disabled={testingOperation || !activeOp.url.trim()}
                            >
                              <Icon name="zap" size={13} />
                              <span>{testingOperation ? 'Testing Auth & API...' : 'Test Auth & Operation Live'}</span>
                            </button>
                            <span style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                              Calls <code>POST /api/whatsapp-flows/:id/test-operation</code> (SSRF-protected)
                            </span>
                          </div>

                          {testOperationResult && (
                            <div
                              style={{
                                padding: '10px',
                                borderRadius: '6px',
                                backgroundColor: 'var(--color-surface)',
                                border: `1px solid ${testOperationResult.ok ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.4)'}`,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '8px',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                  <span
                                    style={{
                                      fontSize: '11px',
                                      fontWeight: 800,
                                      padding: '2px 8px',
                                      borderRadius: '999px',
                                      backgroundColor: testOperationResult.ok ? 'var(--color-success-muted)' : 'var(--color-error-muted)',
                                      color: testOperationResult.ok ? 'var(--color-success)' : 'var(--color-error)',
                                    }}
                                  >
                                    {testOperationResult.ok ? `${testOperationResult.statusCode || 200} OK` : `ERROR${testOperationResult.statusCode ? ` (${testOperationResult.statusCode})` : ''}`}
                                  </span>
                                  <span style={{ fontSize: '11px', fontFamily: 'monospace', color: 'var(--color-foreground-muted)' }}>
                                    {testOperationResult.latencyMs}ms • {testOperationResult.method}
                                  </span>
                                  {testOperationResult.authStep && (
                                    <span
                                      style={{
                                        fontSize: '10.5px',
                                        fontWeight: 700,
                                        padding: '2px 7px',
                                        borderRadius: '6px',
                                        backgroundColor: testOperationResult.authStep.ok ? 'var(--color-success-muted)' : 'var(--color-error-muted)',
                                        color: testOperationResult.authStep.ok ? 'var(--color-success)' : 'var(--color-error)',
                                      }}
                                    >
                                      Login Auth: {testOperationResult.authStep.tokenExtracted ? 'Token Extracted ✓' : 'Failed'}
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => setShowRawOperationJson((prev) => !prev)}
                                  style={{ fontSize: '11px' }}
                                >
                                  {showRawOperationJson ? 'Hide Raw JSON' : 'Show Raw JSON'}
                                </button>
                              </div>

                              {testOperationResult.error && (
                                <div style={{ fontSize: '11.5px', color: 'var(--color-error)' }}>
                                  {testOperationResult.error}
                                </div>
                              )}

                              {testOperationResult.extractedPaths && testOperationResult.extractedPaths.length > 0 && (
                                <div>
                                  <div style={{ fontSize: '11px', fontWeight: 700, marginBottom: '4px' }}>
                                    1-Click Map JSON Field into Screen <code>data</code>:
                                  </div>
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', maxHeight: '130px', overflowY: 'auto' }}>
                                    {testOperationResult.extractedPaths.map((item) => (
                                      <button
                                        key={item.path}
                                        type="button"
                                        onClick={() => handleMapOperationField(item)}
                                        style={{
                                          fontSize: '11px',
                                          padding: '2px 8px',
                                          borderRadius: '6px',
                                          backgroundColor: 'var(--color-surface-secondary)',
                                          border: '1px solid var(--color-border)',
                                          color: 'var(--color-foreground)',
                                          cursor: 'pointer',
                                        }}
                                      >
                                        <span style={{ color: 'var(--color-primary)', fontWeight: 700 }}>+ </span>
                                        <code>{item.path}</code>
                                        <span style={{ color: 'var(--color-foreground-muted)', fontSize: '10px' }}> ({item.preview})</span>
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {Object.keys(testOperationResult.mappedScreenData || {}).length > 0 && (
                                <div>
                                  <div style={{ fontSize: '11px', fontWeight: 700, marginBottom: '4px' }}>Mapped Screen Data Preview:</div>
                                  <pre style={{ margin: 0, padding: '8px', borderRadius: '6px', backgroundColor: '#090d16', color: '#f8fafc', fontSize: '11px', overflowX: 'auto' }}>
                                    {JSON.stringify(testOperationResult.mappedScreenData, null, 2)}
                                  </pre>
                                </div>
                              )}

                              {showRawOperationJson && (
                                <pre style={{ margin: 0, padding: '8px', borderRadius: '6px', backgroundColor: '#090d16', color: '#f8fafc', fontSize: '11px', maxHeight: '180px', overflow: 'auto' }}>
                                  {typeof testOperationResult.rawResponse === 'string'
                                    ? testOperationResult.rawResponse
                                    : JSON.stringify(testOperationResult.rawResponse, null, 2)}
                                </pre>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div>
                        <label style={{ fontSize: '11px', fontWeight: 600 }}>Fallback Static <code>screenData</code> &amp; <code>nextScreenMap</code> JSON</label>
                        <textarea
                          rows={4}
                          className="form-textarea"
                          value={editDynamicConfigText}
                          onChange={(e) => setEditDynamicConfigText(e.target.value)}
                          style={{ fontSize: '11px', fontFamily: 'monospace' }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* CRM Post-Submission Actions + Multi-App Webhook Target Picker */}
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '16px' }}>
                  <div style={{ minWidth: 0, padding: '14px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 700 }}>🎯 On <code>nfm_reply</code> CRM &amp; Automation Actions</span>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 600 }}>Auto Confirmation WhatsApp Reply (supports <code>&#123;&#123;field&#125;&#125;</code>)</label>
                      <input
                        type="text"
                        className="form-input-styled"
                        value={confirmationMessage}
                        onChange={(e) => setConfirmationMessage(e.target.value)}
                        placeholder="Thanks {{full_name}}, we received your request!"
                        style={{ fontSize: '12px' }}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <div>
                        <label style={{ fontSize: '11px', fontWeight: 600 }}>CRM Lead Status</label>
                        <select
                          className="form-select"
                          value={leadStatusOnSubmit}
                          onChange={(e) => setLeadStatusOnSubmit(e.target.value)}
                          style={{ fontSize: '12px' }}
                        >
                          <option value="new">New</option>
                          <option value="contacted">Contacted</option>
                          <option value="qualified">Qualified</option>
                          <option value="converted">Converted</option>
                        </select>
                      </div>
                      <div>
                        <label style={{ fontSize: '11px', fontWeight: 600 }}>Lead Category</label>
                        <input
                          type="text"
                          className="form-input-styled"
                          value={leadCategory}
                          onChange={(e) => setLeadCategory(e.target.value)}
                          placeholder="e.g. Wholesale"
                          style={{ fontSize: '12px' }}
                        />
                      </div>
                    </div>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 600 }}>Contact Tags (comma-separated)</label>
                      <input
                        type="text"
                        className="form-input-styled"
                        value={tagsToAddText}
                        onChange={(e) => setTagsToAddText(e.target.value)}
                        placeholder="flow_lead, vip"
                        style={{ fontSize: '12px' }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 600 }}>Trigger Visual Automation Flow</label>
                      <select
                        className="form-select"
                        value={triggerAutomationFlowId}
                        onChange={(e) => setTriggerAutomationFlowId(e.target.value)}
                        style={{ fontSize: '12px' }}
                      >
                        <option value="">Auto-match active whatsapp_flow_submitted triggers</option>
                        {automationFlows.map((af) => (
                          <option key={af._id} value={af._id}>
                            {af.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Multi-App Webhook Target Picker */}
                  <div style={{ minWidth: 0, padding: '14px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 700 }}>
                        📡 Multi-App Webhook Targets ({targetWebhookIds.length + namedWebhookTargets.length})
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setShowAddWebhookTarget((prev) => !prev)}
                        style={{ fontSize: '11px' }}
                      >
                        + Add Custom App
                      </button>
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                      Select multiple Workspace Apps to receive HMAC-signed <code>whatsapp_flow.submitted</code> &amp; <code>whatsapp_flow.dispatched</code> events. Editable even when PUBLISHED.
                    </div>

                    {registeredWebhooks.length === 0 ? (
                      <div style={{ fontSize: '11.5px', color: 'var(--color-foreground-muted)' }}>
                        No registered webhooks yet. <Link to="/settings/webhooks" style={{ color: 'var(--color-primary)', fontWeight: 600 }}>Configure Webhooks →</Link>
                      </div>
                    ) : (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', maxHeight: '150px', overflowY: 'auto' }}>
                        {registeredWebhooks.map((wh) => {
                          const whId = wh._id || wh.id || '';
                          const checked = targetWebhookIds.includes(whId);
                          return (
                            <label
                              key={whId}
                              style={{
                                padding: '8px',
                                borderRadius: '6px',
                                border: checked ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                                backgroundColor: checked ? 'var(--color-primary-muted)' : 'var(--color-surface)',
                                cursor: 'pointer',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '3px',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setTargetWebhookIds((prev) =>
                                      prev.includes(whId) ? prev.filter((x) => x !== whId) : [...prev, whId],
                                    )
                                  }
                                />
                                <span style={{ fontSize: '11.5px', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {wh.description}
                                </span>
                              </div>
                              <div style={{ fontSize: '10px', fontFamily: 'monospace', color: 'var(--color-foreground-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {wh.url}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}

                    {showAddWebhookTarget && (
                      <div style={{ padding: '8px', borderRadius: '6px', backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: '6px' }}>
                          <input
                            type="text"
                            className="form-input-styled"
                            placeholder="App Name (e.g. ERP)"
                            value={newTargetAppName}
                            onChange={(e) => setNewTargetAppName(e.target.value)}
                            style={{ height: '30px', fontSize: '11px' }}
                          />
                          <input
                            type="url"
                            className="form-input-styled"
                            placeholder="https://erp.example.com/webhooks"
                            value={newTargetAppUrl}
                            onChange={(e) => setNewTargetAppUrl(e.target.value)}
                            style={{ height: '30px', fontSize: '11px', fontFamily: 'monospace' }}
                          />
                        </div>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <input
                            type="password"
                            className="form-input-styled"
                            placeholder="Optional HMAC Secret"
                            value={newTargetAppSecret}
                            onChange={(e) => setNewTargetAppSecret(e.target.value)}
                            style={{ height: '30px', fontSize: '11px', flex: 1 }}
                          />
                          <button type="button" className="btn btn-primary btn-sm" onClick={handleAddNamedWebhookTarget}>
                            Attach
                          </button>
                        </div>
                      </div>
                    )}

                    {namedWebhookTargets.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {namedWebhookTargets.map((nt) => (
                          <span
                            key={nt.url}
                            style={{
                              fontSize: '11px',
                              padding: '3px 8px',
                              borderRadius: '6px',
                              backgroundColor: 'var(--color-success-muted)',
                              color: 'var(--color-success)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              fontWeight: 700,
                            }}
                          >
                            <span>{nt.name}</span>
                            <button
                              type="button"
                              onClick={() => setNamedWebhookTargets((prev) => prev.filter((x) => x.url !== nt.url))}
                              style={{ border: 'none', background: 'transparent', color: 'var(--color-error)', cursor: 'pointer', padding: 0 }}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 600 }}>Extra External Webhook URLs (one per line)</label>
                      <textarea
                        rows={2}
                        className="form-textarea"
                        value={externalWebhookUrlsText}
                        onChange={(e) => setExternalWebhookUrlsText(e.target.value)}
                        placeholder="https://crm.example.com/notifyiq-flow"
                        style={{ fontSize: '11px', fontFamily: 'monospace' }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal 1: Create Flow */}
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="modal-card" style={{ maxWidth: '520px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 className="modal-title" style={{ margin: 0 }}>Create Meta WhatsApp Flow</h3>
              <button className="btn-close" onClick={() => setShowCreateModal(false)}>
                <Icon name="close" size={14} />
              </button>
            </div>

            <form onSubmit={handleCreateFlow} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group">
                <label className="form-label-styled">Flow Name *</label>
                <input
                  type="text"
                  className="form-input-styled"
                  placeholder="e.g. Order Status & Live Tracking"
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label-styled">Starter Flow Blueprint / Preset</label>
                <select
                  className="form-select"
                  value={createPresetKey}
                  onChange={(e) => {
                    const key = e.target.value;
                    setCreatePresetKey(key);
                    const preset = PRESET_FLOW_TEMPLATES[key];
                    if (preset) {
                      setCreateCategory(preset.category);
                      setCreateIsDynamic(preset.isDynamic);
                    }
                  }}
                >
                  {Object.entries(PRESET_FLOW_TEMPLATES).map(([k, p]) => (
                    <option key={k} value={k}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label-styled">Meta Flow Category</label>
                <select
                  className="form-select"
                  value={createCategory}
                  onChange={(e) => setCreateCategory(e.target.value)}
                >
                  {FLOW_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={createIsDynamic}
                  onChange={(e) => setCreateIsDynamic(e.target.checked)}
                />
                <span>Dynamic Flow (uses RSA-2048 encrypted <code>data_exchange</code> endpoint)</span>
              </label>

              {createIsDynamic && (
                <div className="form-group">
                  <label className="form-label-styled">
                    HTTPS Data Exchange Endpoint URL (Optional in Local Dev)
                  </label>
                  <input
                    type="url"
                    className="form-input-styled"
                    placeholder={
                      encryptionStatus?.endpointUrl?.startsWith('https://')
                        ? encryptionStatus.endpointUrl
                        : 'https://your-public-domain.com/api/whatsapp-flows/data-exchange/...'
                    }
                    value={createEndpointUri}
                    onChange={(e) => setCreateEndpointUri(e.target.value)}
                    style={{ fontSize: '12px', fontFamily: 'monospace' }}
                  />
                  <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '4px' }}>
                    Meta Cloud API requires a public <code>https://</code> endpoint before live processing. Leave blank in localhost dev to save the Flow draft + operations locally.
                  </div>
                </div>
              )}

              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowCreateModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={creating}>
                  {creating ? 'Creating on Meta...' : 'Create Flow & Upload JSON'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Dispatch Flow */}
      {showSendModal && selectedFlow && (
        <div className="modal-overlay">
          <div className="modal-card" style={{ maxWidth: '520px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 className="modal-title" style={{ margin: 0 }}>Dispatch WhatsApp Flow</h3>
              <button className="btn-close" onClick={() => setShowSendModal(false)}>
                <Icon name="close" size={14} />
              </button>
            </div>

            <form onSubmit={handleDispatchTestFlow} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="form-group">
                <label className="form-label-styled">Recipient Phone Number (E.164) *</label>
                <input
                  type="text"
                  className="form-input-styled"
                  value={sendToPhone}
                  onChange={(e) => setSendToPhone(e.target.value)}
                  placeholder="+919876543210"
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label-styled">Conversation Dispatch Mode</label>
                <select
                  className="form-select"
                  value={sendDispatchType}
                  onChange={(e) => setSendDispatchType(e.target.value as any)}
                >
                  <option value="interactive">Inside 24h Window (Interactive Flow Message)</option>
                  <option value="template">Outside 24h Window (Approved FLOW Template)</option>
                </select>
              </div>

              {sendDispatchType === 'template' ? (
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '8px' }}>
                  <div className="form-group">
                    <label className="form-label-styled">FLOW Template Name *</label>
                    <select
                      className="form-select"
                      value={sendTemplateName}
                      onChange={(e) => {
                        setSendTemplateName(e.target.value);
                        const tpl = templates.find((t) => t.name === e.target.value);
                        if (tpl?.language) setSendLanguageCode(tpl.language);
                      }}
                      required
                    >
                      <option value="">Select approved template...</option>
                      {templates.map((t) => (
                        <option key={t.name} value={t.name}>
                          {t.name} ({t.language || 'en_US'})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label-styled">Language</label>
                    <input
                      type="text"
                      className="form-input-styled"
                      value={sendLanguageCode}
                      onChange={(e) => setSendLanguageCode(e.target.value)}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div className="form-group">
                    <label className="form-label-styled">CTA Button Label *</label>
                    <input
                      type="text"
                      className="form-input-styled"
                      value={sendCtaText}
                      onChange={(e) => setSendCtaText(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label-styled">Message Body *</label>
                    <textarea
                      rows={2}
                      className="form-textarea"
                      value={sendBodyText}
                      onChange={(e) => setSendBodyText(e.target.value)}
                      required
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <input
                      type="text"
                      className="form-input-styled"
                      placeholder="Header (optional)"
                      value={sendHeaderText}
                      onChange={(e) => setSendHeaderText(e.target.value)}
                    />
                    <input
                      type="text"
                      className="form-input-styled"
                      placeholder="Footer (optional)"
                      value={sendFooterText}
                      onChange={(e) => setSendFooterText(e.target.value)}
                    />
                  </div>
                </>
              )}

              {/* Optional Initial Data */}
              <div style={{ padding: '8px', borderRadius: '6px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontSize: '11px', fontWeight: 700 }}>Optional Initial Screen Data (<code>initialData</code>)</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setSendInitialDataRows((prev) => [...prev, { key: '', value: '' }])}
                    style={{ fontSize: '10.5px', padding: '1px 6px' }}
                  >
                    + Field
                  </button>
                </div>
                {sendInitialDataRows.map((row, rIdx) => (
                  <div key={rIdx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr auto', gap: '6px', marginBottom: '4px' }}>
                    <input
                      type="text"
                      className="form-input-styled"
                      placeholder="order_id"
                      value={row.key}
                      onChange={(e) => {
                        const next = [...sendInitialDataRows];
                        next[rIdx] = { ...next[rIdx], key: e.target.value };
                        setSendInitialDataRows(next);
                      }}
                      style={{ height: '28px', fontSize: '11px', fontFamily: 'monospace' }}
                    />
                    <input
                      type="text"
                      className="form-input-styled"
                      placeholder="ORD-9042"
                      value={row.value}
                      onChange={(e) => {
                        const next = [...sendInitialDataRows];
                        next[rIdx] = { ...next[rIdx], value: e.target.value };
                        setSendInitialDataRows(next);
                      }}
                      style={{ height: '28px', fontSize: '11px' }}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setSendInitialDataRows((prev) => prev.filter((_, i) => i !== rIdx))}
                      style={{ color: 'var(--color-error)' }}
                    >
                      <Icon name="trash" size={12} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowSendModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={sendingFlow}>
                  {sendingFlow ? 'Sending...' : 'Send Flow'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Integrate & Batch Send via API */}
      {showApiModal && selectedFlow && (() => {
        const hostUrl = window.location.origin.includes('localhost') ? 'http://localhost:3001' : window.location.origin;
        const apiKeyPlaceholder = apiKeys[0]?.keyPrefix ? `${apiKeys[0].keyPrefix}...YOUR_SECRET` : 'nq_live_YOUR_API_KEY';
        const webhookIdSample = targetWebhookIds[0] || registeredWebhooks[0]?._id || registeredWebhooks[0]?.id || 'YOUR_WEBHOOK_ID';

        const curlCode = `# 1. Single WhatsApp Flow Form Dispatch (scope: flows or send)
curl -X POST "${hostUrl}/api/whatsapp-flows/${selectedFlow._id}/send" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: ${apiKeyPlaceholder}" \\
  -d '{
    "to": "+15551622494",
    "dispatchType": "interactive",
    "ctaText": "Track Order",
    "bodyText": "Tap below to view live order details",
    "initialData": { "order_id": "ORD-9042" },
    "externalContext": { "source": "shopify" },
    "targetWebhookIds": ["${webhookIdSample}"]
  }'

# 2. Batch Send WhatsApp Flow Form to Multiple Recipients (scope: flows or send)
curl -X POST "${hostUrl}/api/whatsapp-flows/${selectedFlow._id}/send-batch" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: ${apiKeyPlaceholder}" \\
  -d '{
    "dispatchType": "interactive",
    "ctaText": "Open Form",
    "bodyText": "Complete your quick update in WhatsApp",
    "recipients": [
      { "phone": "+15551622494", "name": "Priya", "initialData": { "order_id": "ORD-9042" } },
      { "phone": "+15559876543", "name": "Alex", "initialData": { "order_id": "ORD-9043" } }
    ],
    "targetWebhookIds": ["${webhookIdSample}"]
  }'

# 3. Fetch Parsed Submissions & Multi-App Webhook Deliveries (scope: flows or read)
curl -X GET "${hostUrl}/api/whatsapp-flows/${selectedFlow._id}/submissions" \\
  -H "x-api-key: ${apiKeyPlaceholder}"`;

        const nodeCode = `const BASE_URL = '${hostUrl}';
const API_KEY = '${apiKeyPlaceholder}';

// 1. Single Send
await fetch(\`\${BASE_URL}/api/whatsapp-flows/${selectedFlow._id}/send\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY },
  body: JSON.stringify({
    to: '+15551622494',
    dispatchType: 'interactive',
    ctaText: 'Open Form',
    bodyText: 'Tap below to complete your form',
    initialData: { order_id: 'ORD-9042' },
    targetWebhookIds: ['${webhookIdSample}'],
  }),
});

// 2. Batch Send
const batchRes = await fetch(\`\${BASE_URL}/api/whatsapp-flows/${selectedFlow._id}/send-batch\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY },
  body: JSON.stringify({
    dispatchType: 'interactive',
    recipients: [
      { phone: '+15551622494', name: 'Priya', initialData: { order_id: 'ORD-9042' } },
      { phone: '+15559876543', name: 'Alex', initialData: { order_id: 'ORD-9043' } },
    ],
    targetWebhookIds: ['${webhookIdSample}'],
  }),
});
console.log(await batchRes.json());

// 3. List Submissions
const subs = await fetch(\`\${BASE_URL}/api/whatsapp-flows/${selectedFlow._id}/submissions\`, {
  headers: { 'x-api-key': API_KEY },
}).then((r) => r.json());
console.log(subs.data);`;

        const pythonCode = `import requests

BASE_URL = "${hostUrl}"
HEADERS = {"Content-Type": "application/json", "x-api-key": "${apiKeyPlaceholder}"}

# 1. Single Dispatch
requests.post(
    f"{BASE_URL}/api/whatsapp-flows/${selectedFlow._id}/send",
    headers=HEADERS,
    json={
        "to": "+15551622494",
        "dispatchType": "interactive",
        "ctaText": "Open Form",
        "bodyText": "Tap below to complete your form",
        "initialData": {"order_id": "ORD-9042"},
        "targetWebhookIds": ["${webhookIdSample}"],
    },
)

# 2. Batch Dispatch
batch = requests.post(
    f"{BASE_URL}/api/whatsapp-flows/${selectedFlow._id}/send-batch",
    headers=HEADERS,
    json={
        "dispatchType": "interactive",
        "recipients": [
            {"phone": "+15551622494", "name": "Priya", "initialData": {"order_id": "ORD-9042"}},
            {"phone": "+15559876543", "name": "Alex", "initialData": {"order_id": "ORD-9043"}},
        ],
        "targetWebhookIds": ["${webhookIdSample}"],
    },
).json()
print("Batch:", batch)

# 3. Fetch Submissions
subs = requests.get(f"{BASE_URL}/api/whatsapp-flows/${selectedFlow._id}/submissions", headers=HEADERS).json()
print("Submissions:", subs)`;

        const snippetText = apiSnippetTab === 'curl' ? curlCode : apiSnippetTab === 'node' ? nodeCode : pythonCode;

        return (
          <div className="modal-overlay" onClick={() => setShowApiModal(false)}>
            <div className="modal-card" style={{ maxWidth: '720px', width: '100%' }} onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <div>
                  <h3 className="modal-title" style={{ margin: 0 }}>Integrate &amp; Batch Send via API</h3>
                  <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', marginTop: '2px', fontFamily: 'monospace' }}>
                    Flow: {selectedFlow.name} • ID: {selectedFlow._id}
                  </div>
                </div>
                <button type="button" className="btn-close" onClick={() => setShowApiModal(false)}>
                  <Icon name="close" size={14} />
                </button>
              </div>

              <div style={{ display: 'flex', gap: '6px', borderBottom: '1px solid var(--color-border)', marginBottom: '12px' }}>
                {(['curl', 'node', 'python'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setApiSnippetTab(tab)}
                    style={{
                      padding: '8px 14px',
                      background: 'none',
                      border: 'none',
                      borderBottom: apiSnippetTab === tab ? '2px solid var(--color-primary)' : '2px solid transparent',
                      color: apiSnippetTab === tab ? 'var(--color-primary)' : 'var(--color-foreground-muted)',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {tab === 'curl' ? 'cURL' : tab === 'node' ? 'Node.js' : 'Python'}
                  </button>
                ))}
              </div>

              <div style={{ position: 'relative' }}>
                <pre style={{ background: '#090d16', color: '#f8fafc', padding: '14px', borderRadius: '8px', fontSize: '12px', lineHeight: 1.5, maxHeight: '380px', overflow: 'auto', margin: 0 }}>
                  {snippetText}
                </pre>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(snippetText);
                    setCopiedSnippet(true);
                    toast.success('Copied API snippet');
                    setTimeout(() => setCopiedSnippet(false), 2000);
                  }}
                  style={{
                    position: 'absolute',
                    top: '10px',
                    right: '10px',
                    background: 'rgba(255,255,255,0.14)',
                    border: '1px solid rgba(255,255,255,0.25)',
                    color: '#fff',
                    padding: '4px 10px',
                    borderRadius: '4px',
                    fontSize: '11px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {copiedSnippet ? 'Copied!' : 'Copy'}
                </button>
              </div>

              <div className="modal-actions" style={{ marginTop: '14px' }}>
                <Link to="/settings" className="btn btn-secondary btn-sm">
                  Manage API Keys (Settings)
                </Link>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowApiModal(false)}>
                  Done
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
