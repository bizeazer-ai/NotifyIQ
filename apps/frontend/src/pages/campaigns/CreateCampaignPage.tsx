import { useState, useEffect, type FormEvent } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { apiClient } from '../../lib/api/apiClient';
import { Icon } from '../../components/ui/Icon';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { toast } from '../../lib/alerts';

interface Contact {
  _id: string;
  name: string;
  phone: string;
  consentGiven: boolean;
  optedOut: boolean;
  tags?: string[];
}

interface KeyValueRow {
  key: string;
  value: string;
}

interface ExtractedApiPath {
  path: string;
  suggestedKey: string;
  preview: string;
  type: 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object';
}

interface StepApiTestResult {
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  method: string;
  url: string;
  rawResponse: any;
  rawBody?: string;
  mappedVariables: Record<string, any>;
  extractedPaths: ExtractedApiPath[];
  error?: string;
}

interface StepApiCallDraft {
  enabled: boolean;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  authType: 'none' | 'bearer' | 'api_key' | 'basic';
  authToken?: string;
  apiKeyHeader?: string;
  apiKeyValue?: string;
  basicUsername?: string;
  basicPassword?: string;
  headerRows?: KeyValueRow[];
  bodyText?: string;
  responseMappingRows?: KeyValueRow[];
  rawMappingMode?: boolean;
  responseMappingsText?: string;
}

interface FlowStepDraft {
  id: string;
  title: string;
  messageType?: 'template' | 'text';
  messageText?: string;
  templateName: string;
  languageCode: string;
  conditionType: 'button_click' | 'keyword_contains' | 'any_reply' | 'default';
  matchValue: string;
  actionTag: string;
  variableMappings?: Record<string, string>;
  apiCall?: StepApiCallDraft;
}

interface SavedFlowOption {
  _id: string;
  name: string;
  description?: string;
  active: boolean;
  nodes: Array<{ id: string; type: string; data: any }>;
  edges: Array<{ id: string; source: string; target: string; label?: string }>;
  targetWebhookIds?: string[];
  externalWebhookUrls?: string[];
}

interface WhatsappFlowOption {
  _id: string;
  metaFlowId: string;
  name: string;
  categories?: string[];
  status: 'DRAFT' | 'PUBLISHED' | 'DEPRECATED' | 'BLOCKED' | 'THROTTLED';
  isDynamic?: boolean;
  flowJson?: {
    screens?: Array<{ id: string; title?: string }>;
  };
  followUpConfig?: {
    targetWebhookIds?: string[];
    externalWebhookUrls?: string[];
    webhookTargets?: NamedTargetApp[];
  };
}

interface RegisteredWebhookOption {
  _id?: string;
  id?: string;
  description: string;
  url: string;
  events: string[];
  isActive: boolean;
}

interface NamedTargetApp {
  name: string;
  url: string;
  secret?: string;
}

export const DEFAULT_STARTER_TEMPLATES = [
  {
    name: 'welcome_and_qualification',
    language: 'en_US',
    category: 'MARKETING',
    bodyText: 'Hello {{1}}, thank you for reaching out to us! How can our team help you scale your business today?',
    components: [
      {
        type: 'BODY',
        text: 'Hello {{1}}, thank you for reaching out to us! How can our team help you scale your business today?',
      },
      {
        type: 'BUTTONS',
        buttons: [
          { type: 'QUICK_REPLY', text: 'Interested' },
          { type: 'QUICK_REPLY', text: 'More Info' },
          { type: 'QUICK_REPLY', text: 'Not Now' },
        ],
      },
    ],
  },
  {
    name: 'satisfaction_survey_step1',
    language: 'en_US',
    category: 'MARKETING',
    bodyText: 'Hi {{1}}, could you please rate your recent support experience with our team?',
    components: [
      {
        type: 'BODY',
        text: 'Hi {{1}}, could you please rate your recent support experience with our team?',
      },
      {
        type: 'BUTTONS',
        buttons: [
          { type: 'QUICK_REPLY', text: '⭐⭐⭐⭐⭐ Excellent' },
          { type: 'QUICK_REPLY', text: '⭐⭐⭐ Average' },
          { type: 'QUICK_REPLY', text: '⭐ Needs Work' },
        ],
      },
    ],
  },
  {
    name: 'budget_inquiry_step2',
    language: 'en_US',
    category: 'MARKETING',
    bodyText: 'Great to hear! Based on your answer "{{1}}", what is your approximate monthly budget for this project?',
    components: [
      {
        type: 'BODY',
        text: 'Great to hear! Based on your answer "{{1}}", what is your approximate monthly budget for this project?',
      },
      {
        type: 'BUTTONS',
        buttons: [
          { type: 'QUICK_REPLY', text: '< $1,000' },
          { type: 'QUICK_REPLY', text: '$1,000 - $5,000' },
          { type: 'QUICK_REPLY', text: '$5,000+' },
        ],
      },
    ],
  },
  {
    name: 'lead_followup_question',
    language: 'en_US',
    category: 'MARKETING',
    bodyText: 'Hi {{1}}, are you ready to schedule your 15-minute onboarding walkthrough with our product specialist?',
    components: [
      {
        type: 'BODY',
        text: 'Hi {{1}}, are you ready to schedule your 15-minute onboarding walkthrough with our product specialist?',
      },
      {
        type: 'BUTTONS',
        buttons: [
          { type: 'QUICK_REPLY', text: 'Schedule Now' },
          { type: 'QUICK_REPLY', text: 'Later' },
        ],
      },
    ],
  },
  {
    name: 'vip_offer_broadcast',
    language: 'en_US',
    category: 'MARKETING',
    bodyText: 'Hello {{1}}, an exclusive 25% VIP discount has been unlocked for your account. Reply CLAIM to activate!',
    components: [
      {
        type: 'BODY',
        text: 'Hello {{1}}, an exclusive 25% VIP discount has been unlocked for your account. Reply CLAIM to activate!',
      },
    ],
  },
];

function rowsToRecord(rows?: KeyValueRow[]): Record<string, string> | undefined {
  if (!rows || rows.length === 0) return undefined;
  const out: Record<string, string> = {};
  for (const row of rows) {
    const k = row.key.trim();
    const v = row.value.trim();
    if (k && v) {
      out[k] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function recordToRows(obj?: Record<string, any>): KeyValueRow[] {
  if (!obj || typeof obj !== 'object') return [];
  return Object.entries(obj).map(([key, val]) => ({
    key,
    value: typeof val === 'string' ? val : JSON.stringify(val),
  }));
}

function parseKeyValueLines(raw?: string): Record<string, string> | undefined {
  if (!raw || !raw.trim()) return undefined;
  const result: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const idx = line.indexOf('=');
    const colonIdx = line.indexOf(':');
    const sepIdx = idx !== -1 ? idx : colonIdx;
    if (sepIdx > 0) {
      const key = line.slice(0, sepIdx).trim();
      const val = line.slice(sepIdx + 1).trim();
      if (key && val) result[key] = val;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export default function CreateCampaignPage() {
  const navigate = useNavigate();

  // Mode & Basic Settings
  const [campaignName, setCampaignName] = useState('');
  const [campaignMode, setCampaignMode] = useState<'broadcast' | 'conversational_flow' | 'whatsapp_flow'>('broadcast');
  const [dispatchType, setDispatchType] = useState<'instant' | 'scheduled'>('instant');
  const [scheduledAt, setScheduledAt] = useState('');
  const [timeoutHours, setTimeoutHours] = useState<number>(24);

  // Contacts, Templates, Saved Flows, WhatsApp Flow Forms & Outbound Webhooks
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [savedFlows, setSavedFlows] = useState<SavedFlowOption[]>([]);
  const [whatsappFlows, setWhatsappFlows] = useState<WhatsappFlowOption[]>([]);
  const [registeredWebhooks, setRegisteredWebhooks] = useState<RegisteredWebhookOption[]>([]);
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [contactSearch, setContactSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // WhatsApp Flow Form Campaign Config
  const [selectedWhatsappFlowId, setSelectedWhatsappFlowId] = useState<string>('');
  const [wfDispatchType, setWfDispatchType] = useState<'interactive' | 'template'>('interactive');
  const [wfCtaText, setWfCtaText] = useState('Open Form');
  const [wfHeaderText, setWfHeaderText] = useState('');
  const [wfBodyText, setWfBodyText] = useState('Tap below to complete this form inside WhatsApp:');
  const [wfFooterText, setWfFooterText] = useState('');
  const [wfTemplateName, setWfTemplateName] = useState('');
  const [wfLanguageCode, setWfLanguageCode] = useState('en_US');
  const [wfInitialScreen, setWfInitialScreen] = useState('');
  const [wfDraftMode, setWfDraftMode] = useState(false);
  const [wfInitialDataRows, setWfInitialDataRows] = useState<KeyValueRow[]>([
    { key: 'order_id', value: 'ORD-9042' },
  ]);

  // Flow Source & Variables Builder
  const [flowSource, setFlowSource] = useState<'custom_steps' | 'linked_flow'>('custom_steps');
  const [selectedFlowId, setSelectedFlowId] = useState<string>('');
  const [externalContextRows, setExternalContextRows] = useState<KeyValueRow[]>([
    { key: 'source', value: 'campaign' },
    { key: 'orderId', value: 'ORD-9042' },
  ]);
  const [externalContextRawMode, setExternalContextRawMode] = useState(false);
  const [externalContextJson, setExternalContextJson] = useState<string>('{\n  "source": "campaign",\n  "orderId": "ORD-9042"\n}');

  // Multi-App Webhook Transmission States
  const [targetWebhookIds, setTargetWebhookIds] = useState<string[]>([]);
  const [namedWebhookTargets, setNamedWebhookTargets] = useState<NamedTargetApp[]>([]);
  const [showAddTargetApp, setShowAddTargetApp] = useState(false);
  const [newAppName, setNewAppName] = useState('');
  const [newAppUrl, setNewAppUrl] = useState('');
  const [newAppSecret, setNewAppSecret] = useState('');

  // Standard Broadcast States
  const [broadcastTemplate, setBroadcastTemplate] = useState('');
  const [languageCode, setLanguageCode] = useState('en');
  const [headerUrl, setHeaderUrl] = useState('');
  const [bodyParams, setBodyParams] = useState<Record<string, string>>({});

  // Conversational Flow Multi-Step Steps
  const [steps, setSteps] = useState<FlowStepDraft[]>([
    {
      id: 'step_1_intro',
      title: 'Step 1: Welcome & Initial Inquiry',
      templateName: '',
      languageCode: 'en',
      conditionType: 'button_click',
      matchValue: 'Interested',
      actionTag: 'Engaged Lead',
    },
    {
      id: 'step_2_details',
      title: 'Step 2: Service Preference & Budget',
      templateName: '',
      languageCode: 'en',
      conditionType: 'any_reply',
      matchValue: '',
      actionTag: 'Qualified Lead',
    },
  ]);

  const [previewStepIndex, setPreviewStepIndex] = useState<number>(0);

  // Per-step API Live Test States
  const [testingStepId, setTestingStepId] = useState<string | null>(null);
  const [stepApiTestResults, setStepApiTestResults] = useState<Record<string, StepApiTestResult>>({});
  const [showRawApiResultStepId, setShowRawApiResultStepId] = useState<Record<string, boolean>>({});

  // Load Contacts, Templates, Flows, and Webhooks on mount
  useEffect(() => {
    async function loadData() {
      setLoading(true);
      setError(null);
      try {
        const [contactsRes, templatesRes, flowsRes, webhooksRes, waFlowsRes] = await Promise.all([
          apiClient.get<{ data: Contact[] }>('/api/contacts').catch(() => ({ data: [] })),
          apiClient.get<{ data: any[] }>('/api/waba/templates').catch(() => ({ data: [] })),
          apiClient.get<{ data: SavedFlowOption[] }>('/api/flows').catch(() => ({ data: [] })),
          apiClient.get<{ data: RegisteredWebhookOption[] }>('/api/webhooks').catch(() => ({ data: [] })),
          apiClient.get<{ data: WhatsappFlowOption[] }>('/api/whatsapp-flows').catch(() => ({ data: [] })),
        ]);

        const rawFlows = flowsRes?.data || [];
        setSavedFlows(rawFlows);
        if (rawFlows.length > 0) {
          setSelectedFlowId(rawFlows[0]._id);
        }

        const rawWaFlows = waFlowsRes?.data || [];
        setWhatsappFlows(rawWaFlows);
        if (rawWaFlows.length > 0) {
          const preferred = rawWaFlows.find((f) => f.status === 'PUBLISHED') || rawWaFlows[0];
          setSelectedWhatsappFlowId(preferred._id);
          setWfInitialScreen(preferred.flowJson?.screens?.[0]?.id || '');
          setWfDraftMode(preferred.status === 'DRAFT');
        }

        const rawWebhooks = webhooksRes?.data || [];
        setRegisteredWebhooks(rawWebhooks);

        const rawContacts = contactsRes?.data || [];
        const eligible = rawContacts.filter((c) => c.consentGiven && !c.optedOut);
        setContacts(eligible);
        setSelectedContactIds(eligible.map((c) => c._id));

        const rawTemplates = templatesRes?.data || [];
        const combinedTemplates = rawTemplates.length > 0 ? rawTemplates : DEFAULT_STARTER_TEMPLATES;
        setTemplates(combinedTemplates);

        if (combinedTemplates.length > 0) {
          const first = combinedTemplates[0].name;
          setBroadcastTemplate(first);
          setWfTemplateName(first);
          if (combinedTemplates[0].language) {
            setLanguageCode(combinedTemplates[0].language);
            setWfLanguageCode(combinedTemplates[0].language);
          }

          const firstBodyC = combinedTemplates[0].components?.find((c: any) => c?.type?.toUpperCase() === 'BODY');
          const firstTxt = firstBodyC?.text || combinedTemplates[0].bodyText || '';
          const firstMatches = firstTxt.match(/\{\{(\d+)\}\}/g) || [];
          const firstVars = Array.from(new Set(firstMatches)) as string[];
          const initialBodyParams: Record<string, string> = {};
          firstVars.forEach((v) => {
            initialBodyParams[v] = '{{name}}';
          });
          setBodyParams(initialBodyParams);

          setSteps((prev) =>
            prev.map((s, idx) => {
              const matchedTpl = combinedTemplates[idx % combinedTemplates.length] || combinedTemplates[0];
              const tplName = s.templateName || matchedTpl.name;
              return {
                ...s,
                templateName: tplName,
                languageCode: matchedTpl.language || 'en_US',
                variableMappings: buildDefaultVariableMappings(tplName, idx, s.variableMappings, combinedTemplates),
              };
            }),
          );
        }
      } catch (err: any) {
        setError(err.message || 'Failed to initialize campaign creation data.');
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  // Selected Broadcast template details
  const selectedTemplateObj = templates.find((t) => t.name === broadcastTemplate);
  const headerComp = selectedTemplateObj?.components?.find((c: any) => c.type === 'HEADER');
  const headerFormat = (headerComp?.format || (selectedTemplateObj?.headerText ? 'TEXT' : 'NONE')).toUpperCase();
  const bodyComp = selectedTemplateObj?.components?.find((c: any) => c.type === 'BODY');
  const bodyText = bodyComp?.text || selectedTemplateObj?.bodyText || '';
  const footerComp = selectedTemplateObj?.components?.find((c: any) => c.type === 'FOOTER');
  const footerText = footerComp?.text || selectedTemplateObj?.footerText || '';
  const buttonsComp = selectedTemplateObj?.components?.find((c: any) => c.type === 'BUTTONS');
  const buttonsList = buttonsComp?.buttons || [];
  const templateVariables: string[] = Array.from(new Set(bodyText.match(/\{\{(\d+)\}\}/g) || []));

  const getTemplateVariables = (tplName: string, tplsList: any[] = templates): string[] => {
    const tpl = tplsList.find((t) => t.name === tplName);
    if (!tpl) return [];
    const bodyC = tpl.components?.find((c: any) => c?.type?.toUpperCase() === 'BODY');
    const txt = bodyC?.text || tpl.bodyText || '';
    const matches = (txt.match(/\{\{(\d+)\}\}/g) || []) as string[];
    const uniqueVars: string[] = Array.from(new Set(matches));
    return uniqueVars.sort((a: string, b: string) => {
      const numA = parseInt(a.replace(/[{}]/g, ''), 10);
      const numB = parseInt(b.replace(/[{}]/g, ''), 10);
      return numA - numB;
    });
  };

  const buildDefaultVariableMappings = (
    tplName: string,
    stepIndex: number,
    existingMappings?: Record<string, string>,
    tplsList: any[] = templates,
  ): Record<string, string> | undefined => {
    const allowedVarKeys = getTemplateVariables(tplName, tplsList).map((v) => v.replace(/[{}]/g, ''));
    if (allowedVarKeys.length === 0) {
      return undefined;
    }

    const mappings: Record<string, string> = {};
    for (const varNum of allowedVarKeys) {
      if (existingMappings && existingMappings[varNum] && existingMappings[varNum].trim() !== '') {
        mappings[varNum] = existingMappings[varNum];
      } else {
        if (varNum === '1') {
          mappings[varNum] = stepIndex === 0 ? '{{name}}' : '{{last_answer}}';
        } else if (varNum === '2') {
          mappings[varNum] = stepIndex === 0 ? 'Customer' : '{{last_answer}}';
        } else {
          mappings[varNum] = 'Customer';
        }
      }
    }
    return mappings;
  };

  const handleUpdateStepVariable = (stepIndex: number, varNum: string, value: string) => {
    const updated = [...steps];
    const currentStep = updated[stepIndex];
    const allowedVars = getTemplateVariables(currentStep.templateName).map((v) => v.replace(/[{}]/g, ''));
    if (!allowedVars.includes(varNum)) return;

    const currentMappings = currentStep.variableMappings || {};
    const newMappings: Record<string, string> = {};
    for (const vKey of allowedVars) {
      if (vKey === varNum) {
        newMappings[vKey] = value;
      } else if (currentMappings[vKey]) {
        newMappings[vKey] = currentMappings[vKey];
      } else {
        newMappings[vKey] = vKey === '1' && stepIndex === 0 ? '{{name}}' : '{{last_answer}}';
      }
    }

    updated[stepIndex] = { ...currentStep, variableMappings: newMappings };
    setSteps(updated);
  };

  // External Context Builder helpers
  const getParsedExternalContext = (): { ok: boolean; value?: Record<string, any> } => {
    if (externalContextRawMode) {
      if (!externalContextJson.trim()) return { ok: true, value: undefined };
      try {
        const parsed = JSON.parse(externalContextJson);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return { ok: true, value: Object.keys(parsed).length > 0 ? parsed : undefined };
        }
        return { ok: false };
      } catch {
        return { ok: false };
      }
    }
    const rec = rowsToRecord(externalContextRows);
    return { ok: true, value: rec };
  };

  const handleToggleExternalContextMode = () => {
    if (!externalContextRawMode) {
      const rec = rowsToRecord(externalContextRows) || {};
      setExternalContextJson(JSON.stringify(rec, null, 2));
      setExternalContextRawMode(true);
    } else {
      try {
        const parsed = externalContextJson.trim() ? JSON.parse(externalContextJson) : {};
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setExternalContextRows(recordToRows(parsed));
          setExternalContextRawMode(false);
        } else {
          toast.warning('JSON must be a key-value object before switching to builder view.');
        }
      } catch {
        toast.warning('Fix invalid JSON syntax before switching back to Key-Value builder.');
      }
    }
  };

  // Starter Recipes
  const applyStarterRecipe = (recipeId: 'order_lookup' | 'product_quiz') => {
    const defaultTpl = templates[0]?.name || 'welcome_and_qualification';
    const defaultLang = templates[0]?.language || 'en_US';
    setCampaignMode('conversational_flow');
    setFlowSource('custom_steps');
    setPreviewStepIndex(0);

    if (recipeId === 'order_lookup') {
      if (!campaignName.trim()) {
        setCampaignName('Order Lookup & Delivery Confirmation');
      }
      const vars: KeyValueRow[] = [
        { key: 'orderId', value: 'ORD-9042' },
        { key: 'source', value: 'shopify' },
      ];
      setExternalContextRows(vars);
      setExternalContextJson(JSON.stringify(rowsToRecord(vars), null, 2));

      setSteps([
        {
          id: 'step_1_order_lookup',
          title: 'Step 1: Live Order Lookup & Status Check',
          messageType: 'text',
          messageText:
            'Hi {{name}}, we checked order #{{vars.orderId}}. Current status: {{api.order_status}} (ETA: {{api.eta}}). Reply YES to confirm delivery or HELP for support.',
          templateName: defaultTpl,
          languageCode: defaultLang,
          conditionType: 'keyword_contains',
          matchValue: 'yes',
          actionTag: 'Delivery_Confirmed',
          apiCall: {
            enabled: true,
            method: 'GET',
            url: 'https://jsonplaceholder.typicode.com/todos/1',
            authType: 'none',
            headerRows: [{ key: 'Accept', value: 'application/json' }],
            responseMappingRows: [
              { key: 'order_id', path: 'id' },
              { key: 'order_status', path: 'title' },
              { key: 'eta', value: '', path: 'completed' } as any,
            ].map((r) => ({ key: r.key, value: (r as any).path })),
          },
        },
        {
          id: 'step_2_delivery_feedback',
          title: 'Step 2: Delivery Experience Follow-up',
          messageType: 'text',
          messageText:
            'Thanks {{name}}! Your confirmation for order {{api.order_id}} has been synced. Rate our delivery speed 1-5 anytime!',
          templateName: defaultTpl,
          languageCode: defaultLang,
          conditionType: 'any_reply',
          matchValue: '',
          actionTag: 'Order_Feedback_Recorded',
        },
      ]);
      toast.success('Loaded "Order Lookup & Delivery Confirmation" recipe!');
    } else {
      if (!campaignName.trim()) {
        setCampaignName('Product Catalog Quiz & Multi-App CRM Sync');
      }
      const vars: KeyValueRow[] = [
        { key: 'catalogCategory', value: 'enterprise' },
        { key: 'utm_campaign', value: 'q4_launch' },
      ];
      setExternalContextRows(vars);
      setExternalContextJson(JSON.stringify(rowsToRecord(vars), null, 2));

      setSteps([
        {
          id: 'step_1_catalog_fetch',
          title: 'Step 1: Fetch Featured Product & Qualify Interest',
          messageType: 'text',
          messageText:
            'Hi {{name}}! Check out our {{vars.catalogCategory}} pick: "{{api.product_name}}" (SKU #{{api.sku}}). Reply INTERESTED to get pricing or MORE for specs.',
          templateName: defaultTpl,
          languageCode: defaultLang,
          conditionType: 'keyword_contains',
          matchValue: 'interested',
          actionTag: 'High_Intent_Catalog',
          apiCall: {
            enabled: true,
            method: 'GET',
            url: 'https://jsonplaceholder.typicode.com/posts/1',
            authType: 'none',
            headerRows: [{ key: 'Accept', value: 'application/json' }],
            responseMappingRows: [
              { key: 'sku', value: 'id' },
              { key: 'product_name', value: 'title' },
            ],
          },
        },
        {
          id: 'step_2_crm_sync',
          title: 'Step 2: Team Size & Multi-App Webhook Sync',
          messageType: 'text',
          messageText:
            'Awesome! You chose "{{last_answer}}" for {{api.product_name}}. How many seats does your team need so we can sync a quote to CRM?',
          templateName: defaultTpl,
          languageCode: defaultLang,
          conditionType: 'any_reply',
          matchValue: '',
          actionTag: 'CRM_ERP_Qualified',
        },
      ]);
      toast.success('Loaded "Product Catalog Quiz -> Multi-App CRM Sync" recipe!');
    }
  };

  // Contacts handlers
  const handleToggleContact = (id: string) => {
    setSelectedContactIds((prev) =>
      prev.includes(id) ? prev.filter((cid) => cid !== id) : [...prev, id],
    );
  };

  const handleSelectAllContacts = () => {
    if (selectedContactIds.length === contacts.length) {
      setSelectedContactIds([]);
    } else {
      setSelectedContactIds(contacts.map((c) => c._id));
    }
  };

  const filteredContacts = contacts.filter(
    (c) =>
      c.name.toLowerCase().includes(contactSearch.toLowerCase()) ||
      c.phone.includes(contactSearch),
  );

  // Step Management
  const handleAddStep = () => {
    const nextNum = steps.length + 1;
    const fallbackTpl = templates[(nextNum - 1) % templates.length] || templates[0];
    const tplName = fallbackTpl?.name || '';
    const initialMappings = buildDefaultVariableMappings(tplName, nextNum - 1);
    setSteps([
      ...steps,
      {
        id: `step_${nextNum}_question`,
        title: `Step ${nextNum}: Follow-up Question`,
        templateName: tplName,
        languageCode: fallbackTpl?.language || 'en',
        conditionType: 'button_click',
        matchValue: '',
        actionTag: '',
        variableMappings: initialMappings,
      },
    ]);
  };

  const handleRemoveStep = (index: number) => {
    if (steps.length <= 1) {
      toast.warning('A conversational flow requires at least 1 step.');
      return;
    }
    setSteps(steps.filter((_, i) => i !== index));
    if (previewStepIndex >= steps.length - 1) {
      setPreviewStepIndex(Math.max(0, steps.length - 2));
    }
  };

  const handleUpdateStep = (index: number, field: keyof FlowStepDraft, value: any) => {
    const updated = [...steps];
    if (field === 'templateName') {
      const matchedTpl = templates.find((t) => t.name === value);
      const newMappings = buildDefaultVariableMappings(value, index, updated[index].variableMappings);
      updated[index] = {
        ...updated[index],
        templateName: value,
        languageCode: matchedTpl?.language || updated[index].languageCode || 'en_US',
        variableMappings: newMappings,
      };
    } else {
      updated[index] = { ...updated[index], [field]: value };
    }
    setSteps(updated);
  };

  const handleUpdateStepApiCall = (index: number, patch: Partial<StepApiCallDraft>) => {
    const updated = [...steps];
    const current = updated[index];
    const existing: StepApiCallDraft = current.apiCall || {
      enabled: false,
      method: 'GET',
      url: '',
      authType: 'none',
      headerRows: [],
      responseMappingRows: [],
    };
    updated[index] = {
      ...current,
      apiCall: { ...existing, ...patch },
    };
    setSteps(updated);
  };

  const insertTokenIntoStepField = (stepIdx: number, field: 'messageText' | 'apiUrl' | 'apiBody', token: string) => {
    const step = steps[stepIdx];
    if (!step) return;
    if (field === 'messageText') {
      const cur = step.messageText || '';
      const spacer = cur && !cur.endsWith(' ') && !cur.endsWith('\n') ? ' ' : '';
      handleUpdateStep(stepIdx, 'messageText', `${cur}${spacer}${token}`);
    } else if (field === 'apiUrl') {
      const cur = step.apiCall?.url || '';
      handleUpdateStepApiCall(stepIdx, { url: `${cur}${token}` });
    } else if (field === 'apiBody') {
      const cur = step.apiCall?.bodyText || '';
      handleUpdateStepApiCall(stepIdx, { bodyText: `${cur}${token}` });
    }
  };

  // Live API Lookup Tester calling POST /api/flows/test-api-call
  const handleTestStepApiCall = async (stepIdx: number) => {
    const step = steps[stepIdx];
    const api = step?.apiCall;
    if (!api || !api.url?.trim()) {
      toast.warning('Enter an API Endpoint URL before testing.');
      return;
    }

    setTestingStepId(step.id);
    try {
      const headers = rowsToRecord(api.headerRows);
      const responseMapping = api.rawMappingMode
        ? parseKeyValueLines(api.responseMappingsText)
        : rowsToRecord(api.responseMappingRows);

      let parsedBody: any = undefined;
      if (api.bodyText && api.bodyText.trim() && ['POST', 'PUT', 'PATCH'].includes(api.method)) {
        const trimmed = api.bodyText.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
          try {
            parsedBody = JSON.parse(trimmed);
          } catch {
            parsedBody = trimmed;
          }
        } else {
          parsedBody = trimmed;
        }
      }

      const extCtx = getParsedExternalContext();
      const sampleVariables = extCtx.ok && extCtx.value ? extCtx.value : {};

      const payload: Record<string, any> = {
        method: api.method || 'GET',
        url: api.url.trim(),
        authType: api.authType || 'none',
        ...(api.authType === 'bearer' && api.authToken ? { authToken: api.authToken } : {}),
        ...(api.authType === 'api_key'
          ? {
              apiKeyHeader: api.apiKeyHeader || 'x-api-key',
              apiKeyValue: api.apiKeyValue || '',
            }
          : {}),
        ...(api.authType === 'basic'
          ? {
              basicUsername: api.basicUsername || '',
              basicPassword: api.basicPassword || '',
            }
          : {}),
        ...(headers ? { headers } : {}),
        ...(parsedBody !== undefined ? { body: parsedBody } : {}),
        ...(responseMapping ? { responseMapping } : {}),
        sampleVariables,
      };

      const res = await apiClient.post<{ data: StepApiTestResult }>('/api/flows/test-api-call', payload);
      if (res?.data) {
        setStepApiTestResults((prev) => ({ ...prev, [step.id]: res.data }));
        if (res.data.ok) {
          toast.success(`API responded HTTP ${res.data.statusCode || 200} in ${res.data.latencyMs}ms`);
        } else {
          toast.warning(res.data.error || `API returned HTTP ${res.data.statusCode || 'Error'}`);
        }
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to execute API test request.');
    } finally {
      setTestingStepId(null);
    }
  };

  const handleMapExtractedField = (stepIdx: number, extracted: ExtractedApiPath) => {
    const step = steps[stepIdx];
    const currentRows = step?.apiCall?.responseMappingRows || [];
    if (currentRows.some((r) => r.value === extracted.path)) {
      toast.info(`Path "${extracted.path}" is already mapped.`);
      return;
    }
    let keyName = extracted.suggestedKey || 'field';
    if (currentRows.some((r) => r.key === keyName)) {
      keyName = `${keyName}_${currentRows.length + 1}`;
    }
    handleUpdateStepApiCall(stepIdx, {
      rawMappingMode: false,
      responseMappingRows: [...currentRows, { key: keyName, value: extracted.path }],
    });
    toast.success(`Mapped {{api.${keyName}}} <- ${extracted.path}`);
  };

  // Multi-App Webhooks Handlers
  const handleToggleTargetWebhook = (whId: string) => {
    setTargetWebhookIds((prev) =>
      prev.includes(whId) ? prev.filter((id) => id !== whId) : [...prev, whId],
    );
  };

  const handleAddNamedTargetApp = () => {
    const url = newAppUrl.trim();
    const name = newAppName.trim() || 'External App';
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
      toast.warning('Please enter a valid HTTP or HTTPS webhook URL.');
      return;
    }
    if (namedWebhookTargets.some((t) => t.url === url)) {
      toast.warning('This target webhook URL is already attached.');
      return;
    }
    setNamedWebhookTargets((prev) => [
      ...prev,
      {
        name,
        url,
        ...(newAppSecret.trim() ? { secret: newAppSecret.trim() } : {}),
      },
    ]);
    setNewAppName('');
    setNewAppUrl('');
    setNewAppSecret('');
    setShowAddTargetApp(false);
    toast.success(`Attached "${name}" target webhook`);
  };

  const handleRemoveNamedTargetApp = (url: string) => {
    setNamedWebhookTargets((prev) => prev.filter((t) => t.url !== url));
  };

  // Dynamic chips collected from workspace context & steps
  const extContextKeys = externalContextRows.map((r) => r.key.trim()).filter(Boolean);
  const getStepApiChips = (step: FlowStepDraft): string[] => {
    const rows = step.apiCall?.responseMappingRows || [];
    const fromRows = rows.map((r) => r.key.trim()).filter(Boolean);
    const fromRaw = Object.keys(parseKeyValueLines(step.apiCall?.responseMappingsText) || {});
    return Array.from(new Set([...fromRows, ...fromRaw]));
  };

  // Submit Handler
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    if (!campaignName.trim()) {
      toast.warning('Please enter a campaign name.');
      return;
    }

    if (selectedContactIds.length === 0) {
      toast.warning('Please select at least one contact to receive this campaign.');
      return;
    }

    if (dispatchType === 'scheduled' && !scheduledAt) {
      toast.warning('Please select a valid scheduled dispatch date and time.');
      return;
    }

    const parsedExt = getParsedExternalContext();
    if (!parsedExt.ok) {
      toast.warning('External Context must be a valid JSON object.');
      return;
    }

    if (campaignMode === 'broadcast') {
      if (!broadcastTemplate) {
        toast.warning('Please select a WhatsApp message template.');
        return;
      }
      if (['IMAGE', 'DOCUMENT', 'VIDEO'].includes(headerFormat) && !headerUrl.trim()) {
        toast.warning(`Please provide a header media URL for format: ${headerFormat}.`);
        return;
      }
    } else if (campaignMode === 'whatsapp_flow') {
      if (!selectedWhatsappFlowId) {
        toast.warning('Please select a WhatsApp Flow Form.');
        return;
      }
      if (wfDispatchType === 'template' && !wfTemplateName.trim()) {
        toast.warning('Please select an approved FLOW template for outside-24h dispatch.');
        return;
      }
    } else if (flowSource === 'linked_flow' && !selectedFlowId) {
      toast.warning('Please select a saved flow from Flow Builder.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const externalWebhookUrls = namedWebhookTargets.map((t) => t.url);
    const webhookRoutingPayload = {
      ...(targetWebhookIds.length > 0 ? { targetWebhookIds } : {}),
      ...(externalWebhookUrls.length > 0 ? { externalWebhookUrls } : {}),
      ...(namedWebhookTargets.length > 0 ? { webhookTargets: namedWebhookTargets } : {}),
      ...(parsedExt.value ? { externalContext: parsedExt.value } : {}),
    };

    try {
      if (campaignMode === 'whatsapp_flow') {
        const parsedInitialData = rowsToRecord(wfInitialDataRows);
        await apiClient.post('/api/messages/campaigns/launch', {
          name: campaignName.trim(),
          campaignMode: 'whatsapp_flow',
          whatsappFlowId: selectedWhatsappFlowId,
          whatsappFlowDispatchType: wfDispatchType,
          whatsappFlowConfig: {
            ...(wfDispatchType === 'interactive'
              ? {
                  ctaText: wfCtaText.trim() || 'Open Form',
                  headerText: wfHeaderText.trim() || undefined,
                  bodyText: wfBodyText.trim() || 'Tap below to complete this form inside WhatsApp:',
                  footerText: wfFooterText.trim() || undefined,
                }
              : {
                  templateName: wfTemplateName.trim(),
                  languageCode: wfLanguageCode.trim() || 'en_US',
                }),
            ...(wfInitialScreen.trim() ? { initialScreen: wfInitialScreen.trim() } : {}),
            ...(parsedInitialData ? { initialData: parsedInitialData } : {}),
            ...(wfDraftMode ? { draftMode: true } : {}),
          },
          ...(wfDispatchType === 'template'
            ? {
                templateName: wfTemplateName.trim(),
                languageCode: wfLanguageCode.trim() || 'en_US',
              }
            : {}),
          contactIds: selectedContactIds,
          scheduledAt: dispatchType === 'scheduled' ? scheduledAt : undefined,
          ...webhookRoutingPayload,
        });

        toast.success(`WhatsApp Flow Form campaign "${campaignName}" launched successfully!`);
      } else if (campaignMode === 'conversational_flow') {
        if (flowSource === 'linked_flow') {
          await apiClient.post('/api/messages/campaigns/launch', {
            name: campaignName.trim(),
            campaignMode: 'conversational_flow',
            flowId: selectedFlowId,
            contactIds: selectedContactIds,
            scheduledAt: dispatchType === 'scheduled' ? scheduledAt : undefined,
            ...webhookRoutingPayload,
          });
        } else {
          const flowSteps = steps.map((s, index) => {
            const nextStep = steps[index + 1];
            const allowedVars = getTemplateVariables(s.templateName).map((v) => v.replace(/[{}]/g, ''));

            let stepVariableMappings: Record<string, string> | undefined = undefined;
            if (allowedVars.length > 0 && (s.messageType || 'template') === 'template') {
              stepVariableMappings = {};
              for (const vKey of allowedVars) {
                stepVariableMappings[vKey] =
                  s.variableMappings?.[vKey] ||
                  (vKey === '1' && index === 0 ? '{{name}}' : '{{last_answer}}');
              }
            }

            let stepApiCall: any = undefined;
            if (s.apiCall?.enabled && s.apiCall.url.trim()) {
              let parsedBody: any = s.apiCall.bodyText?.trim() || undefined;
              if (typeof parsedBody === 'string' && (parsedBody.startsWith('{') || parsedBody.startsWith('['))) {
                try {
                  parsedBody = JSON.parse(parsedBody);
                } catch {
                  // Keep raw string with {{vars}} placeholders
                }
              }
              const headers = rowsToRecord(s.apiCall.headerRows);
              const responseMappings = s.apiCall.rawMappingMode
                ? parseKeyValueLines(s.apiCall.responseMappingsText)
                : rowsToRecord(s.apiCall.responseMappingRows);

              stepApiCall = {
                enabled: true,
                method: s.apiCall.method || 'GET',
                url: s.apiCall.url.trim(),
                authType: s.apiCall.authType || 'none',
                ...(s.apiCall.authType === 'bearer' && s.apiCall.authToken ? { authToken: s.apiCall.authToken } : {}),
                ...(s.apiCall.authType === 'api_key'
                  ? {
                      apiKeyHeader: s.apiCall.apiKeyHeader || 'x-api-key',
                      apiKeyValue: s.apiCall.apiKeyValue || '',
                    }
                  : {}),
                ...(s.apiCall.authType === 'basic'
                  ? {
                      basicUsername: s.apiCall.basicUsername || '',
                      basicPassword: s.apiCall.basicPassword || '',
                    }
                  : {}),
                ...(headers ? { headers } : {}),
                ...(parsedBody !== undefined ? { body: parsedBody } : {}),
                ...(responseMappings ? { responseMappings } : {}),
              };
            }

            return {
              id: s.id,
              title: s.title,
              messageType: s.messageType || 'template',
              ...(s.messageType === 'text' && s.messageText ? { messageText: s.messageText } : {}),
              templateName: s.templateName,
              languageCode: s.languageCode || 'en',
              ...(stepVariableMappings ? { variableMappings: stepVariableMappings } : {}),
              ...(stepApiCall ? { apiCall: stepApiCall } : {}),
              transitions: [
                {
                  id: `trans_${s.id}`,
                  conditionType: s.conditionType,
                  matchValue: s.matchValue,
                  nextStepId: nextStep ? nextStep.id : null,
                  actionTag: s.actionTag || undefined,
                },
              ],
            };
          });

          await apiClient.post('/api/messages/campaigns/launch', {
            name: campaignName.trim(),
            campaignMode: 'conversational_flow',
            templateName: steps[0]?.templateName || templates[0]?.name || 'default',
            languageCode: steps[0]?.languageCode || 'en',
            contactIds: selectedContactIds,
            scheduledAt: dispatchType === 'scheduled' ? scheduledAt : undefined,
            ...webhookRoutingPayload,
            flow: {
              startStepId: steps[0]?.id || 'step_1_intro',
              timeoutHours: Number(timeoutHours) || 24,
              steps: flowSteps,
            },
          });
        }

        toast.success(`Conversational flow campaign "${campaignName}" launched successfully!`);
      } else {
        const payloadParams: any = {};
        if (['IMAGE', 'DOCUMENT', 'VIDEO'].includes(headerFormat) && headerUrl.trim()) {
          payloadParams.headerUrl = headerUrl.trim();
        }
        if (templateVariables.length > 0) {
          payloadParams.bodyParams = templateVariables.map((v) => bodyParams[v] || '{{name}}');
        }

        await apiClient.post('/api/messages/campaigns/launch', {
          name: campaignName.trim(),
          campaignMode: 'broadcast',
          templateName: broadcastTemplate,
          languageCode,
          contactIds: selectedContactIds,
          scheduledAt: dispatchType === 'scheduled' ? scheduledAt : undefined,
          ...webhookRoutingPayload,
          ...(Object.keys(payloadParams).length > 0 ? { templateParameters: payloadParams } : {}),
        });

        toast.success(`Broadcast campaign "${campaignName}" launched successfully!`);
      }

      navigate('/campaigns');
    } catch (err: any) {
      setError(err?.message || 'Failed to launch campaign. Please verify your inputs and API connection.');
    } finally {
      setSubmitting(false);
    }
  };

  const enabledApiLookupsCount =
    campaignMode === 'conversational_flow' && flowSource === 'custom_steps'
      ? steps.filter((s) => s.apiCall?.enabled && s.apiCall.url.trim()).length
      : campaignMode === 'conversational_flow' && flowSource === 'linked_flow'
      ? (savedFlows.find((f) => f._id === selectedFlowId)?.nodes || []).filter((n) => n.type === 'api_call' || n.type === 'http_request').length
      : 0;

  const totalAttachedApps = targetWebhookIds.length + namedWebhookTargets.length;
  const selectedFlowObj = savedFlows.find((f) => f._id === selectedFlowId);
  const selectedWhatsappFlowObj = whatsappFlows.find((f) => f._id === selectedWhatsappFlowId);

  return (
    <div className="page-container" style={{ padding: '24px 32px', maxWidth: '1400px', margin: '0 auto' }}>
      {/* Top Breadcrumb & Action Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--color-foreground-muted)' }}>
          <Link to="/campaigns" style={{ color: 'var(--color-primary)', textDecoration: 'none', fontWeight: 600 }}>
            ← Back to Campaigns
          </Link>
          <span>/</span>
          <span>New Campaign</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => navigate('/campaigns')}
            disabled={submitting}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSubmit}
            disabled={submitting || loading}
            style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '160px', justifyContent: 'center' }}
          >
            {submitting ? (
              <>
                <Icon name="spinner" size={16} className="spin" />
                <span>Launching...</span>
              </>
            ) : (
              <>
                <Icon name="plane" size={16} />
                <span>{dispatchType === 'scheduled' ? 'Schedule Campaign' : 'Launch Campaign'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      <header style={{ marginBottom: '24px' }}>
        <h1 style={{ margin: 0, fontSize: '26px', fontWeight: 800, color: 'var(--color-foreground)' }}>
          Create Campaign
        </h1>
        <p style={{ margin: '6px 0 0', color: 'var(--color-foreground-secondary)', fontSize: '14px' }}>
          Send targeted broadcasts with approved Meta WhatsApp templates, or build interactive multi-step flows enriched by live API lookups and synced to multiple target apps.
        </p>
      </header>

      {error && <ErrorAlert message={error} style={{ marginBottom: '24px' }} />}

      {/* 1-Click Starter Recipes Bar */}
      <div
        className="card"
        style={{
          padding: '16px 20px',
          borderRadius: '14px',
          border: '1px solid var(--color-border)',
          backgroundColor: 'var(--color-surface)',
          marginBottom: '24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '14px',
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
              1-Click Campaign Flow Starter Recipes
            </div>
            <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)' }}>
              Preload production-ready conversational steps, API lookup mappings, and trigger context variables.
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => applyStarterRecipe('order_lookup')}
            style={{ fontSize: '12.5px', fontWeight: 700 }}
          >
            <Icon name="zap" size={13} />
            <span>Order Lookup &amp; Delivery Confirmation</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => applyStarterRecipe('product_quiz')}
            style={{ fontSize: '12.5px', fontWeight: 700 }}
          >
            <Icon name="fork" size={13} />
            <span>Product Catalog Quiz → Multi-App CRM Sync</span>
          </button>
        </div>
      </div>

      {/* Main Grid: Left Configuration (65%) | Right WhatsApp Preview (35%) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.8fr) minmax(320px, 1fr)', gap: '28px', alignItems: 'start' }}>

        {/* Left Form Column */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>

          {/* Card 1: Campaign General Settings */}
          <div className="card" style={{ padding: '24px', borderRadius: '14px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <h2 style={{ margin: '0 0 16px', fontSize: '16px', fontWeight: 700, color: 'var(--color-foreground)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '24px', height: '24px', borderRadius: '50%', backgroundColor: 'var(--color-primary)', color: '#fff', fontSize: '12px' }}>1</span>
              General Information
            </h2>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '16px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px', color: 'var(--color-foreground)' }}>
                  Campaign Name *
                </label>
                <input
                  type="text"
                  className="input"
                  required
                  placeholder="e.g. Black Friday VIP Early Access or Order Confirmation Flow"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  style={{ width: '100%', height: '42px', fontSize: '14px' }}
                />
              </div>

              {/* Campaign Mode Selection */}
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '8px', color: 'var(--color-foreground)' }}>
                  Campaign Type *
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
                  <button
                    type="button"
                    onClick={() => setCampaignMode('broadcast')}
                    style={{
                      padding: '16px',
                      borderRadius: '10px',
                      border: campaignMode === 'broadcast' ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                      backgroundColor: campaignMode === 'broadcast' ? 'var(--color-primary-muted)' : 'var(--color-surface)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '14px', color: campaignMode === 'broadcast' ? 'var(--color-primary)' : 'var(--color-foreground)' }}>
                      <Icon name="plane" size={16} />
                      <span>Standard Broadcast</span>
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', marginTop: '4px' }}>
                      One-time blast to eligible contacts with customized variables &amp; media headers.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCampaignMode('conversational_flow')}
                    style={{
                      padding: '16px',
                      borderRadius: '10px',
                      border: campaignMode === 'conversational_flow' ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                      backgroundColor: campaignMode === 'conversational_flow' ? 'var(--color-primary-muted)' : 'var(--color-surface)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '14px', color: campaignMode === 'conversational_flow' ? 'var(--color-primary)' : 'var(--color-foreground)' }}>
                      <Icon name="fork" size={16} />
                      <span>Conversational Flow</span>
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', marginTop: '4px' }}>
                      Interactive questionnaire advancing step-by-step with live API lookups &amp; multi-app webhooks.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCampaignMode('whatsapp_flow')}
                    style={{
                      padding: '16px',
                      borderRadius: '10px',
                      border: campaignMode === 'whatsapp_flow' ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                      backgroundColor: campaignMode === 'whatsapp_flow' ? 'var(--color-primary-muted)' : 'var(--color-surface)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '14px', color: campaignMode === 'whatsapp_flow' ? 'var(--color-primary)' : 'var(--color-foreground)' }}>
                      <Icon name="document" size={16} />
                      <span>WhatsApp Flow Form</span>
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', marginTop: '4px' }}>
                      Native Meta in-chat forms (static or dynamic API-backed) with <code>nfm_reply</code> webhook fan-out.
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Template Selection / Multi-Step Builder / WhatsApp Flow Form */}
          <div className="card" style={{ padding: '24px', borderRadius: '14px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <h2 style={{ margin: '0 0 16px', fontSize: '16px', fontWeight: 700, color: 'var(--color-foreground)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '24px', height: '24px', borderRadius: '50%', backgroundColor: 'var(--color-primary)', color: '#fff', fontSize: '12px' }}>2</span>
              {campaignMode === 'broadcast'
                ? 'Message Template Configuration'
                : campaignMode === 'whatsapp_flow'
                ? 'Meta WhatsApp Flow Form Configuration'
                : 'Conversational Flow & API Enrichment'}
            </h2>

            {campaignMode === 'whatsapp_flow' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* Flow Form Selector */}
                <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 1fr', gap: '12px', alignItems: 'end' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                      <label style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                        Select Meta WhatsApp Flow Form *
                      </label>
                      <Link to="/flows/whatsapp" style={{ fontSize: '11.5px', color: 'var(--color-primary)', fontWeight: 700 }}>
                        Open WhatsApp Flows Studio →
                      </Link>
                    </div>
                    {whatsappFlows.length === 0 ? (
                      <div style={{ padding: '10px 12px', borderRadius: '8px', border: '1px dashed var(--color-border)', fontSize: '12.5px', color: 'var(--color-foreground-muted)' }}>
                        No WhatsApp Flow Forms found.{' '}
                        <Link to="/flows/whatsapp" style={{ color: 'var(--color-primary)', fontWeight: 700 }}>
                          Create one in WhatsApp Flows Studio →
                        </Link>
                      </div>
                    ) : (
                      <select
                        className="input"
                        value={selectedWhatsappFlowId}
                        onChange={(e) => {
                          const id = e.target.value;
                          setSelectedWhatsappFlowId(id);
                          const matched = whatsappFlows.find((f) => f._id === id);
                          if (matched) {
                            setWfInitialScreen(matched.flowJson?.screens?.[0]?.id || '');
                            setWfDraftMode(matched.status === 'DRAFT');
                            if (matched.followUpConfig?.targetWebhookIds?.length) {
                              setTargetWebhookIds((prev) => Array.from(new Set([...prev, ...(matched.followUpConfig?.targetWebhookIds || [])])));
                            }
                            if (matched.followUpConfig?.webhookTargets?.length) {
                              setNamedWebhookTargets((prev) => {
                                const existing = new Set(prev.map((x) => x.url));
                                const additions = (matched.followUpConfig?.webhookTargets || [])
                                  .filter((wt) => wt.url && !existing.has(wt.url))
                                  .map((wt) => ({ name: wt.name || 'Flow Target App', url: wt.url }));
                                return [...prev, ...additions];
                              });
                            }
                          }
                        }}
                        style={{ width: '100%', minHeight: '42px', padding: '8px 12px', lineHeight: '24px' }}
                      >
                        {whatsappFlows.map((wf) => (
                          <option key={wf._id} value={wf._id}>
                            {wf.name} ({wf.status}) {wf.isDynamic ? '[Dynamic]' : '[Static]'}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px', color: 'var(--color-foreground)' }}>
                      Initial Screen (Optional)
                    </label>
                    <input
                      type="text"
                      className="input"
                      value={wfInitialScreen}
                      onChange={(e) => setWfInitialScreen(e.target.value)}
                      placeholder={selectedWhatsappFlowObj?.flowJson?.screens?.[0]?.id || 'First screen ID'}
                      style={{ width: '100%', height: '40px', fontFamily: 'monospace', fontSize: '12.5px' }}
                    />
                  </div>
                </div>

                {/* Dispatch Mode: Interactive (24h) vs Approved FLOW Template */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <button
                    type="button"
                    onClick={() => setWfDispatchType('interactive')}
                    style={{
                      padding: '12px 14px',
                      borderRadius: '8px',
                      border: wfDispatchType === 'interactive' ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                      backgroundColor: wfDispatchType === 'interactive' ? 'var(--color-primary-muted)' : 'var(--color-surface-secondary)',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '13px', color: wfDispatchType === 'interactive' ? 'var(--color-primary)' : 'var(--color-foreground)' }}>
                      Interactive Flow Message (Inside 24h)
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>
                      Send native interactive Flow CTA button to active conversations.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setWfDispatchType('template')}
                    style={{
                      padding: '12px 14px',
                      borderRadius: '8px',
                      border: wfDispatchType === 'template' ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                      backgroundColor: wfDispatchType === 'template' ? 'var(--color-primary-muted)' : 'var(--color-surface-secondary)',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '13px', color: wfDispatchType === 'template' ? 'var(--color-primary)' : 'var(--color-foreground)' }}>
                      Approved FLOW Template (Outside 24h)
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>
                      Reach any opted-in contact via an approved Meta FLOW template.
                    </div>
                  </button>
                </div>

                {wfDispatchType === 'interactive' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '14px', borderRadius: '10px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>CTA Button Label *</label>
                        <input
                          type="text"
                          className="input"
                          value={wfCtaText}
                          onChange={(e) => setWfCtaText(e.target.value)}
                          placeholder="Open Form"
                          style={{ width: '100%', height: '36px' }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>Header Text (Optional)</label>
                        <input
                          type="text"
                          className="input"
                          value={wfHeaderText}
                          onChange={(e) => setWfHeaderText(e.target.value)}
                          placeholder="e.g. Order Update"
                          style={{ width: '100%', height: '36px' }}
                        />
                      </div>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>Message Body *</label>
                      <textarea
                        rows={2}
                        className="input"
                        value={wfBodyText}
                        onChange={(e) => setWfBodyText(e.target.value)}
                        style={{ width: '100%', padding: '8px 10px', fontSize: '13px' }}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: '10px', alignItems: 'center' }}>
                      <input
                        type="text"
                        className="input"
                        value={wfFooterText}
                        onChange={(e) => setWfFooterText(e.target.value)}
                        placeholder="Footer text (optional)"
                        style={{ width: '100%', height: '34px', fontSize: '12.5px' }}
                      />
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={wfDraftMode}
                          onChange={(e) => setWfDraftMode(e.target.checked)}
                        />
                        <span>Draft Mode (<code>flow_action_data</code> test)</span>
                      </label>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px', padding: '14px', borderRadius: '10px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>Approved FLOW Template *</label>
                      {(() => {
                        const isFlowTpl = (t: any) =>
                          Array.isArray(t?.components) &&
                          t.components.some(
                            (c: any) =>
                              c?.type === 'BUTTONS' &&
                              Array.isArray(c?.buttons) &&
                              c.buttons.some((b: any) => b?.type === 'FLOW'),
                          );
                        const flowTemplates = templates.filter(isFlowTpl);
                        const otherTemplates = templates.filter((t) => !isFlowTpl(t));
                        return (
                          <>
                            <select
                              className="input"
                              value={wfTemplateName}
                              onChange={(e) => {
                                setWfTemplateName(e.target.value);
                                const match = templates.find((t) => t.name === e.target.value);
                                if (match?.language) setWfLanguageCode(match.language);
                              }}
                              style={{ width: '100%', minHeight: '40px', padding: '6px 12px', lineHeight: '24px' }}
                            >
                              <option value="">-- Select FLOW Template --</option>
                              {flowTemplates.length > 0 && (
                                <optgroup label={`FLOW Templates (${flowTemplates.length})`}>
                                  {flowTemplates.map((t) => (
                                    <option key={t.name} value={t.name}>
                                      {t.name} ({t.language || 'en_US'}) [FLOW]
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              {otherTemplates.length > 0 && (
                                <optgroup label={`Other Workspace Templates (${otherTemplates.length})`}>
                                  {otherTemplates.map((t) => (
                                    <option key={t.name} value={t.name}>
                                      {t.name} ({t.language || 'en_US'})
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </select>
                            {flowTemplates.length === 0 && (
                              <div style={{ fontSize: '11.5px', color: '#b45309', marginTop: '6px' }}>
                                No template with a Meta <code>FLOW</code> button detected yet. Create one in{' '}
                                <Link to="/campaigns/templates" style={{ color: 'var(--color-primary)', textDecoration: 'underline' }}>
                                  Templates
                                </Link>{' '}
                                before launching an outside-24h template campaign.
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>Language Code</label>
                      <input
                        type="text"
                        className="input"
                        value={wfLanguageCode}
                        onChange={(e) => setWfLanguageCode(e.target.value)}
                        style={{ width: '100%', height: '38px' }}
                      />
                    </div>
                  </div>
                )}

                {/* Initial Screen Data (`initialData`) Key-Value Rows */}
                <div style={{ padding: '14px 16px', borderRadius: '10px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface-secondary)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                        Initial Flow Screen Data (<code>whatsappFlowConfig.initialData</code>)
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                        Pre-populates fields on the opening Meta Flow screen and passes into <code>&#123;&#123;data.*&#125;&#125;</code> for Dynamic operations.
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setWfInitialDataRows((prev) => [...prev, { key: '', value: '' }])}
                      style={{ fontSize: '11px', padding: '4px 10px' }}
                    >
                      <Icon name="plus" size={12} />
                      <span>Add Field</span>
                    </button>
                  </div>

                  {wfInitialDataRows.length === 0 ? (
                    <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)' }}>
                      No initial screen fields configured. Click &quot;+ Add Field&quot; to pass fields like <code>order_id</code> or <code>category</code>.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {wfInitialDataRows.map((row, rIdx) => (
                        <div key={rIdx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr auto', gap: '8px', alignItems: 'center' }}>
                          <input
                            type="text"
                            className="input"
                            placeholder="Field key (e.g. order_id)"
                            value={row.key}
                            onChange={(e) => {
                              const next = [...wfInitialDataRows];
                              next[rIdx] = { ...next[rIdx], key: e.target.value };
                              setWfInitialDataRows(next);
                            }}
                            style={{ height: '34px', fontSize: '12px', fontFamily: 'monospace' }}
                          />
                          <input
                            type="text"
                            className="input"
                            placeholder="Value (e.g. ORD-9042)"
                            value={row.value}
                            onChange={(e) => {
                              const next = [...wfInitialDataRows];
                              next[rIdx] = { ...next[rIdx], value: e.target.value };
                              setWfInitialDataRows(next);
                            }}
                            style={{ height: '34px', fontSize: '12px' }}
                          />
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setWfInitialDataRows((prev) => prev.filter((_, i) => i !== rIdx))}
                            style={{ color: 'var(--color-error)', padding: '6px' }}
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* External Context Key-Value Builder */}
                <div style={{ padding: '14px 16px', borderRadius: '10px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface-secondary)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                        Campaign External Context (<code>externalContext</code> / <code>&#123;&#123;context.*&#125;&#125;</code>)
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                        Forwarded into Dynamic Flow external API calls and included in every <code>whatsapp_flow.submitted</code> webhook payload.
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={handleToggleExternalContextMode}
                        style={{ fontSize: '11px', padding: '4px 8px' }}
                      >
                        {externalContextRawMode ? 'Key-Value Builder' : 'Edit Raw JSON'}
                      </button>
                      {!externalContextRawMode && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setExternalContextRows((prev) => [...prev, { key: '', value: '' }])}
                          style={{ fontSize: '11px', padding: '4px 10px' }}
                        >
                          <Icon name="plus" size={12} />
                          <span>Add Context Var</span>
                        </button>
                      )}
                    </div>
                  </div>
                  {externalContextRawMode ? (
                    <textarea
                      rows={3}
                      className="input"
                      value={externalContextJson}
                      onChange={(e) => setExternalContextJson(e.target.value)}
                      style={{ width: '100%', fontFamily: 'monospace', fontSize: '12px', padding: '8px 10px' }}
                    />
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {externalContextRows.map((row, rIdx) => (
                        <div key={rIdx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr auto', gap: '8px', alignItems: 'center' }}>
                          <input
                            type="text"
                            className="input"
                            placeholder="Key (e.g. source)"
                            value={row.key}
                            onChange={(e) => {
                              const next = [...externalContextRows];
                              next[rIdx] = { ...next[rIdx], key: e.target.value };
                              setExternalContextRows(next);
                            }}
                            style={{ height: '34px', fontSize: '12px', fontFamily: 'monospace' }}
                          />
                          <input
                            type="text"
                            className="input"
                            placeholder="Value (e.g. shopify)"
                            value={row.value}
                            onChange={(e) => {
                              const next = [...externalContextRows];
                              next[rIdx] = { ...next[rIdx], value: e.target.value };
                              setExternalContextRows(next);
                            }}
                            style={{ height: '34px', fontSize: '12px' }}
                          />
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setExternalContextRows((prev) => prev.filter((_, i) => i !== rIdx))}
                            style={{ color: 'var(--color-error)', padding: '6px' }}
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : campaignMode === 'broadcast' ? (
              /* Standard Broadcast Template Config */
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px', color: 'var(--color-foreground)' }}>
                      Select Approved Meta Template *
                    </label>
                    <select
                      className="input"
                      value={broadcastTemplate}
                      onChange={(e) => {
                        const newTplName = e.target.value;
                        setBroadcastTemplate(newTplName);
                        const match = templates.find((t) => t.name === newTplName);
                        if (match?.language) setLanguageCode(match.language);
                        const newVars = getTemplateVariables(newTplName, templates);
                        const newParams: Record<string, string> = {};
                        newVars.forEach((v) => {
                          newParams[v] = bodyParams[v] || '{{name}}';
                        });
                        setBodyParams(newParams);
                      }}
                      style={{ width: '100%', height: '40px' }}
                    >
                      {templates.map((t) => (
                        <option key={t.name} value={t.name}>
                          {t.name} ({t.language || 'en'}) - {t.category || 'UTILITY'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px', color: 'var(--color-foreground)' }}>
                      Language Code
                    </label>
                    <input
                      type="text"
                      className="input"
                      value={languageCode}
                      onChange={(e) => setLanguageCode(e.target.value)}
                      placeholder="e.g. en or en_US"
                      style={{ width: '100%', height: '40px' }}
                    />
                  </div>
                </div>

                {/* Media Header URL */}
                {['IMAGE', 'DOCUMENT', 'VIDEO'].includes(headerFormat) && (
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px', color: 'var(--color-foreground)' }}>
                      Header Media URL ({headerFormat}) *
                    </label>
                    <input
                      type="url"
                      className="input"
                      required
                      placeholder={`https://example.com/assets/media.${headerFormat.toLowerCase() === 'image' ? 'jpg' : 'pdf'}`}
                      value={headerUrl}
                      onChange={(e) => setHeaderUrl(e.target.value)}
                      style={{ width: '100%', height: '40px' }}
                    />
                    <span style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '4px', display: 'block' }}>
                      Must be a publicly accessible HTTPS link under Meta file size limits.
                    </span>
                  </div>
                )}

                {/* Dynamic Variable Mapping */}
                {templateVariables.length > 0 && (
                  <div style={{ marginTop: '8px', padding: '16px', borderRadius: '10px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                    <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '10px', color: 'var(--color-foreground)' }}>
                      Template Dynamic Parameters
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
                      {templateVariables.map((v) => (
                        <div key={v}>
                          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--color-foreground)' }}>
                            Variable {v}
                          </label>
                          <input
                            type="text"
                            className="input"
                            value={bodyParams[v] || ''}
                            onChange={(e) => setBodyParams({ ...bodyParams, [v]: e.target.value })}
                            placeholder="e.g. {{name}} or 20% OFF"
                            style={{ width: '100%', height: '36px', fontSize: '13px' }}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Conversational Flow: Choose Imported Visual Flow OR Sequential Steps Builder */
              <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <button
                    type="button"
                    onClick={() => setFlowSource('custom_steps')}
                    style={{
                      padding: '12px 14px',
                      borderRadius: '8px',
                      border: flowSource === 'custom_steps' ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                      backgroundColor: flowSource === 'custom_steps' ? 'var(--color-primary-muted)' : 'var(--color-surface-secondary)',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '13px', color: flowSource === 'custom_steps' ? 'var(--color-primary)' : 'var(--color-foreground)' }}>
                      Build Sequential Steps
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>
                      Multi-step WhatsApp templates/text with live per-step API lookups.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFlowSource('linked_flow')}
                    style={{
                      padding: '12px 14px',
                      borderRadius: '8px',
                      border: flowSource === 'linked_flow' ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                      backgroundColor: flowSource === 'linked_flow' ? 'var(--color-primary-muted)' : 'var(--color-surface-secondary)',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '13px', color: flowSource === 'linked_flow' ? 'var(--color-primary)' : 'var(--color-foreground)' }}>
                      Import from Flow Builder ({savedFlows.length})
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>
                      Attach a saved Visual Flow (including API Call &amp; Webhook Dispatch nodes).
                    </div>
                  </button>
                </div>

                {/* Key-Value Variables Builder for External Context ({{vars.*}}) */}
                <div style={{ padding: '14px 16px', borderRadius: '10px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface-secondary)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                        Campaign Context Variables (<code>&#123;&#123;vars.*&#125;&#125;</code> &amp; <code>&#123;&#123;trigger.*&#125;&#125;</code>)
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                        Available in API URLs, request bodies, and WhatsApp message steps.
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={handleToggleExternalContextMode}
                        style={{ fontSize: '11px', padding: '4px 8px' }}
                      >
                        {externalContextRawMode ? 'Key-Value Builder' : 'Edit Raw JSON'}
                      </button>
                      {!externalContextRawMode && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setExternalContextRows((prev) => [...prev, { key: '', value: '' }])}
                          style={{ fontSize: '11px', padding: '4px 10px' }}
                        >
                          <Icon name="plus" size={12} />
                          <span>Add Variable</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {externalContextRawMode ? (
                    <textarea
                      rows={4}
                      className="input"
                      value={externalContextJson}
                      onChange={(e) => setExternalContextJson(e.target.value)}
                      style={{ width: '100%', fontFamily: 'monospace', fontSize: '12px', padding: '8px 10px' }}
                    />
                  ) : externalContextRows.length === 0 ? (
                    <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)' }}>
                      No context variables set. Click &quot;+ Add Variable&quot; to inject fields like <code>orderId</code> or <code>tier</code>.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {externalContextRows.map((row, rIdx) => (
                        <div key={rIdx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr auto', gap: '8px', alignItems: 'center' }}>
                          <input
                            type="text"
                            className="input"
                            placeholder="Variable key (e.g. orderId)"
                            value={row.key}
                            onChange={(e) => {
                              const next = [...externalContextRows];
                              next[rIdx] = { ...next[rIdx], key: e.target.value };
                              setExternalContextRows(next);
                            }}
                            style={{ height: '34px', fontSize: '12px', fontFamily: 'monospace' }}
                          />
                          <input
                            type="text"
                            className="input"
                            placeholder="Value (e.g. ORD-9042)"
                            value={row.value}
                            onChange={(e) => {
                              const next = [...externalContextRows];
                              next[rIdx] = { ...next[rIdx], value: e.target.value };
                              setExternalContextRows(next);
                            }}
                            style={{ height: '34px', fontSize: '12px' }}
                          />
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setExternalContextRows((prev) => prev.filter((_, i) => i !== rIdx))}
                            style={{ color: 'var(--color-error)', padding: '6px' }}
                            title="Remove variable"
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {flowSource === 'linked_flow' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '16px', borderRadius: '10px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface-secondary)' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '6px', color: 'var(--color-foreground)' }}>
                        Select Visual Flow from Flow Builder *
                      </label>
                      {savedFlows.length === 0 ? (
                        <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)' }}>
                          No visual flows found.{' '}
                          <Link to="/flows" style={{ color: 'var(--color-primary)', fontWeight: 700 }}>
                            Create one in Flow Builder →
                          </Link>{' '}
                          or build sequential steps.
                        </div>
                      ) : (
                        <select
                          className="input"
                          value={selectedFlowId}
                          onChange={(e) => {
                            const fId = e.target.value;
                            setSelectedFlowId(fId);
                            const matched = savedFlows.find((f) => f._id === fId);
                            if (matched?.targetWebhookIds?.length) {
                              setTargetWebhookIds((prev) => Array.from(new Set([...prev, ...(matched.targetWebhookIds || [])])));
                            }
                            if (matched?.externalWebhookUrls?.length) {
                              setNamedWebhookTargets((prev) => {
                                const existingUrls = new Set(prev.map((x) => x.url));
                                const additions = (matched.externalWebhookUrls || [])
                                  .filter((u) => !existingUrls.has(u))
                                  .map((u) => ({ name: 'Flow Linked Webhook', url: u }));
                                return [...prev, ...additions];
                              });
                            }
                          }}
                          style={{ width: '100%', height: '38px', fontSize: '13px' }}
                        >
                          {savedFlows.map((f) => (
                            <option key={f._id} value={f._id}>
                              {f.name} ({f.nodes.length} nodes) {f.active ? '— ACTIVE' : '— DRAFT'}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {selectedFlowObj && (
                      <div style={{ padding: '12px', borderRadius: '8px', background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                          <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                            Linked Flow Nodes ({selectedFlowObj.nodes.length}):
                          </span>
                          <Link to="/flows" style={{ fontSize: '11.5px', color: 'var(--color-primary)', fontWeight: 600 }}>
                            Open in Flow Builder ↗
                          </Link>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                          {selectedFlowObj.nodes.map((n) => (
                            <span
                              key={n.id}
                              style={{
                                fontSize: '11px',
                                padding: '3px 8px',
                                borderRadius: '6px',
                                backgroundColor: 'var(--color-primary-muted)',
                                color: 'var(--color-primary)',
                                fontWeight: 600,
                              }}
                            >
                              [{n.type}] {n.data?.label || n.id}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                      <span style={{ fontSize: '13px', color: 'var(--color-foreground-secondary)' }}>
                        Recipients receive Step 1 initially and advance upon clicking options or replying.
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={handleAddStep}
                        style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
                      >
                        <Icon name="plus" size={14} />
                        <span>Add Question Step</span>
                      </button>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                      {steps.map((step, idx) => {
                        const stepApiChips = getStepApiChips(step);
                        const allVariableChips = [
                          '{{name}}',
                          '{{phone}}',
                          ...(idx > 0 ? ['{{last_answer}}'] : []),
                          ...extContextKeys.map((k) => `{{vars.${k}}}`),
                          ...stepApiChips.map((k) => `{{api.${k}}}`),
                        ];
                        const testRes = stepApiTestResults[step.id];
                        const isTestingThisStep = testingStepId === step.id;

                        return (
                          <div
                            key={step.id}
                            style={{
                              padding: '18px 20px',
                              borderRadius: '12px',
                              border: '1px solid var(--color-border)',
                              backgroundColor: 'var(--color-surface-secondary)',
                              position: 'relative',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span
                                  style={{
                                    width: '24px',
                                    height: '24px',
                                    borderRadius: '50%',
                                    backgroundColor: 'var(--color-primary)',
                                    color: '#fff',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    fontSize: '11px',
                                    fontWeight: 800,
                                  }}
                                >
                                  {idx + 1}
                                </span>
                                <span style={{ fontWeight: 700, fontSize: '14px', color: 'var(--color-foreground)' }}>
                                  {step.title || `Step ${idx + 1}`}
                                </span>
                              </div>

                              {steps.length > 1 && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => handleRemoveStep(idx)}
                                  style={{ color: 'var(--color-error)', padding: '4px' }}
                                  title="Remove Step"
                                >
                                  <Icon name="trash" size={14} />
                                </button>
                              )}
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
                              <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--color-foreground)' }}>
                                  Step Title / Question Name *
                                </label>
                                <input
                                  type="text"
                                  className="input"
                                  value={step.title}
                                  onChange={(e) => handleUpdateStep(idx, 'title', e.target.value)}
                                  style={{ width: '100%', height: '36px', fontSize: '13px' }}
                                />
                              </div>

                              <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--color-foreground)' }}>
                                  WhatsApp Template *
                                </label>
                                <select
                                  className="input"
                                  value={step.templateName}
                                  onChange={(e) => handleUpdateStep(idx, 'templateName', e.target.value)}
                                  style={{ width: '100%', height: '36px', fontSize: '13px' }}
                                >
                                  {templates.map((t) => (
                                    <option key={t.name} value={t.name}>
                                      {t.name} ({t.language || 'en'})
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--color-foreground)' }}>
                                  Advance Condition
                                </label>
                                <select
                                  className="input"
                                  value={step.conditionType}
                                  onChange={(e) => handleUpdateStep(idx, 'conditionType', e.target.value as any)}
                                  style={{ width: '100%', height: '36px', fontSize: '13px' }}
                                >
                                  <option value="button_click">Button Click (Payload Match)</option>
                                  <option value="keyword_contains">Keyword Contains</option>
                                  <option value="any_reply">Any Text or Button Reply</option>
                                  <option value="default">Default Auto-Advance</option>
                                </select>
                              </div>

                              <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--color-foreground)' }}>
                                  Button / Keyword Match
                                </label>
                                <input
                                  type="text"
                                  className="input"
                                  placeholder="e.g. Yes / Wholesale / Option 1"
                                  value={step.matchValue}
                                  onChange={(e) => handleUpdateStep(idx, 'matchValue', e.target.value)}
                                  style={{ width: '100%', height: '36px', fontSize: '13px' }}
                                />
                              </div>

                              <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--color-foreground)' }}>
                                  CRM Lead Action Tag
                                </label>
                                <input
                                  type="text"
                                  className="input"
                                  placeholder="e.g. Qualified_Enterprise or High_Intent"
                                  value={step.actionTag}
                                  onChange={(e) => handleUpdateStep(idx, 'actionTag', e.target.value)}
                                  style={{ width: '100%', height: '36px', fontSize: '13px' }}
                                />
                              </div>
                            </div>

                            {/* Dynamic Variable Mappings for Template Mode */}
                            {(step.messageType || 'template') === 'template' && getTemplateVariables(step.templateName).length > 0 && (
                              <div
                                style={{
                                  marginTop: '12px',
                                  padding: '12px 14px',
                                  backgroundColor: 'var(--color-surface)',
                                  borderRadius: '8px',
                                  border: '1px solid var(--color-border)',
                                }}
                              >
                                <div
                                  style={{
                                    fontSize: '12px',
                                    fontWeight: 700,
                                    color: 'var(--color-foreground)',
                                    marginBottom: '8px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                  }}
                                >
                                  <span style={{ color: 'var(--color-primary)' }}>✦</span>
                                  <span>Dynamic Template Variables for Step {idx + 1}:</span>
                                </div>
                                <div
                                  style={{
                                    display: 'grid',
                                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                                    gap: '10px',
                                  }}
                                >
                                  {getTemplateVariables(step.templateName).map((varKey) => {
                                    const varNum = varKey.replace(/[{}]/g, '');
                                    const currentVal =
                                      step.variableMappings?.[varNum] ||
                                      (varNum === '1' && idx === 0 ? '{{name}}' : idx > 0 ? '{{last_answer}}' : 'Customer');
                                    return (
                                      <div key={varKey}>
                                        <label
                                          style={{
                                            display: 'block',
                                            fontSize: '11px',
                                            fontWeight: 600,
                                            color: 'var(--color-foreground-secondary)',
                                            marginBottom: '4px',
                                          }}
                                        >
                                          Parameter {varKey}:
                                        </label>
                                        <input
                                          type="text"
                                          className="input"
                                          value={currentVal}
                                          onChange={(e) => handleUpdateStepVariable(idx, varNum, e.target.value)}
                                          placeholder="{{name}} or {{api.order_status}}"
                                          style={{ width: '100%', height: '34px', fontSize: '12px', marginBottom: '5px' }}
                                        />
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                          {allVariableChips.slice(0, 6).map((chip) => (
                                            <button
                                              key={chip}
                                              type="button"
                                              onClick={() => handleUpdateStepVariable(idx, varNum, chip)}
                                              style={{
                                                fontSize: '10px',
                                                fontFamily: 'monospace',
                                                padding: '1px 6px',
                                                borderRadius: '4px',
                                                backgroundColor: 'var(--color-primary-muted)',
                                                color: 'var(--color-primary)',
                                                border: '1px solid var(--color-border)',
                                                cursor: 'pointer',
                                              }}
                                            >
                                              {chip}
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Step Message Mode & Pre-Step API Enrichment Lookup */}
                            <div
                              style={{
                                marginTop: '12px',
                                padding: '14px',
                                backgroundColor: 'var(--color-surface)',
                                borderRadius: '10px',
                                border: '1px solid var(--color-border)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '12px',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer', color: 'var(--color-foreground)' }}>
                                  <input
                                    type="checkbox"
                                    checked={Boolean(step.apiCall?.enabled)}
                                    onChange={(e) => handleUpdateStepApiCall(idx, { enabled: e.target.checked })}
                                  />
                                  <span>Enable External API Lookup Before Step {idx + 1} (Order / Product Enrichment)</span>
                                </label>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
                                  <span style={{ color: 'var(--color-foreground-muted)' }}>Message Mode:</span>
                                  <select
                                    className="input"
                                    value={step.messageType || 'template'}
                                    onChange={(e) => handleUpdateStep(idx, 'messageType', e.target.value)}
                                    style={{ height: '28px', fontSize: '11.5px', padding: '0 8px' }}
                                  >
                                    <option value="template">WhatsApp Template</option>
                                    <option value="text">Free-form Text (supports &#123;&#123;api.*&#125;&#125;)</option>
                                  </select>
                                </div>
                              </div>

                              {step.messageType === 'text' && (
                                <div>
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '6px' }}>
                                    <label style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                                      Step Text Message
                                    </label>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center' }}>
                                      <span style={{ fontSize: '10.5px', color: 'var(--color-foreground-muted)' }}>Insert:</span>
                                      {allVariableChips.map((chip) => (
                                        <button
                                          key={chip}
                                          type="button"
                                          onClick={() => insertTokenIntoStepField(idx, 'messageText', chip)}
                                          style={{
                                            fontSize: '10.5px',
                                            fontFamily: 'monospace',
                                            padding: '2px 7px',
                                            borderRadius: '999px',
                                            backgroundColor: chip.startsWith('{{api.')
                                              ? 'var(--color-info-muted)'
                                              : 'var(--color-primary-muted)',
                                            color: chip.startsWith('{{api.')
                                              ? 'var(--color-info)'
                                              : 'var(--color-primary)',
                                            border: '1px solid var(--color-border)',
                                            cursor: 'pointer',
                                            fontWeight: 600,
                                          }}
                                        >
                                          + {chip}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                  <textarea
                                    rows={2}
                                    className="input"
                                    value={step.messageText || ''}
                                    onChange={(e) => handleUpdateStep(idx, 'messageText', e.target.value)}
                                    placeholder="Hi {{name}}, order {{api.order_id}} is currently {{api.order_status}}."
                                    style={{ width: '100%', padding: '8px 10px', fontSize: '12.5px' }}
                                  />
                                </div>
                              )}

                              {step.apiCall?.enabled && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingTop: '6px', borderTop: '1px dashed var(--color-border)' }}>
                                  {/* Method, URL, Auth Type */}
                                  <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr 145px', gap: '8px', alignItems: 'end' }}>
                                    <div>
                                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, marginBottom: '3px', color: 'var(--color-foreground)' }}>Method</label>
                                      <select
                                        className="input"
                                        value={step.apiCall.method || 'GET'}
                                        onChange={(e) => handleUpdateStepApiCall(idx, { method: e.target.value as any })}
                                        style={{ width: '100%', height: '34px', fontSize: '12px' }}
                                      >
                                        <option value="GET">GET</option>
                                        <option value="POST">POST</option>
                                        <option value="PUT">PUT</option>
                                        <option value="PATCH">PATCH</option>
                                        <option value="DELETE">DELETE</option>
                                      </select>
                                    </div>
                                    <div>
                                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, marginBottom: '3px', color: 'var(--color-foreground)' }}>API Endpoint URL</label>
                                      <input
                                        type="text"
                                        className="input"
                                        placeholder="https://api.example.com/orders/{{vars.orderId}}"
                                        value={step.apiCall.url || ''}
                                        onChange={(e) => handleUpdateStepApiCall(idx, { url: e.target.value })}
                                        style={{ width: '100%', height: '34px', fontSize: '12px', fontFamily: 'monospace' }}
                                      />
                                    </div>
                                    <div>
                                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, marginBottom: '3px', color: 'var(--color-foreground)' }}>Auth Type</label>
                                      <select
                                        className="input"
                                        value={step.apiCall.authType || 'none'}
                                        onChange={(e) => handleUpdateStepApiCall(idx, { authType: e.target.value as any })}
                                        style={{ width: '100%', height: '34px', fontSize: '12px' }}
                                      >
                                        <option value="none">None</option>
                                        <option value="bearer">Bearer Token</option>
                                        <option value="api_key">API Key Header</option>
                                        <option value="basic">Basic Auth</option>
                                      </select>
                                    </div>
                                  </div>

                                  {/* Clickable Variable Chips for URL */}
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center' }}>
                                    <span style={{ fontSize: '10.5px', color: 'var(--color-foreground-muted)' }}>Insert into URL:</span>
                                    {['{{phone}}', ...extContextKeys.map((k) => `{{vars.${k}}}`)].map((chip) => (
                                      <button
                                        key={chip}
                                        type="button"
                                        onClick={() => insertTokenIntoStepField(idx, 'apiUrl', chip)}
                                        style={{
                                          fontSize: '10.5px',
                                          fontFamily: 'monospace',
                                          padding: '1px 7px',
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

                                  {/* Auth Credentials */}
                                  {step.apiCall.authType === 'bearer' && (
                                    <input
                                      type="password"
                                      className="input"
                                      placeholder="Bearer Token (e.g. sk_live_...)"
                                      value={step.apiCall.authToken || ''}
                                      onChange={(e) => handleUpdateStepApiCall(idx, { authToken: e.target.value })}
                                      style={{ width: '100%', height: '34px', fontSize: '12px' }}
                                    />
                                  )}

                                  {step.apiCall.authType === 'api_key' && (
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                                      <input
                                        type="text"
                                        className="input"
                                        placeholder="Header Name (x-api-key)"
                                        value={step.apiCall.apiKeyHeader || 'x-api-key'}
                                        onChange={(e) => handleUpdateStepApiCall(idx, { apiKeyHeader: e.target.value })}
                                        style={{ height: '34px', fontSize: '12px' }}
                                      />
                                      <input
                                        type="password"
                                        className="input"
                                        placeholder="API Key Value"
                                        value={step.apiCall.apiKeyValue || ''}
                                        onChange={(e) => handleUpdateStepApiCall(idx, { apiKeyValue: e.target.value })}
                                        style={{ height: '34px', fontSize: '12px' }}
                                      />
                                    </div>
                                  )}

                                  {step.apiCall.authType === 'basic' && (
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                                      <input
                                        type="text"
                                        className="input"
                                        placeholder="Basic Auth Username"
                                        value={step.apiCall.basicUsername || ''}
                                        onChange={(e) => handleUpdateStepApiCall(idx, { basicUsername: e.target.value })}
                                        style={{ height: '34px', fontSize: '12px' }}
                                      />
                                      <input
                                        type="password"
                                        className="input"
                                        placeholder="Basic Auth Password"
                                        value={step.apiCall.basicPassword || ''}
                                        onChange={(e) => handleUpdateStepApiCall(idx, { basicPassword: e.target.value })}
                                        style={{ height: '34px', fontSize: '12px' }}
                                      />
                                    </div>
                                  )}

                                  {/* Structured Request Headers Builder */}
                                  <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                                      <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                                        Custom Request Headers ({step.apiCall.headerRows?.length || 0})
                                      </span>
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        onClick={() =>
                                          handleUpdateStepApiCall(idx, {
                                            headerRows: [...(step.apiCall?.headerRows || []), { key: '', value: '' }],
                                          })
                                        }
                                        style={{ fontSize: '11px', padding: '2px 8px' }}
                                      >
                                        <Icon name="plus" size={11} />
                                        <span>Add Header</span>
                                      </button>
                                    </div>
                                    {(step.apiCall.headerRows || []).length > 0 && (
                                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        {(step.apiCall.headerRows || []).map((hdr, hIdx) => (
                                          <div key={hIdx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr auto', gap: '6px', alignItems: 'center' }}>
                                            <input
                                              type="text"
                                              className="input"
                                              placeholder="Header Name"
                                              value={hdr.key}
                                              onChange={(e) => {
                                                const next = [...(step.apiCall?.headerRows || [])];
                                                next[hIdx] = { ...next[hIdx], key: e.target.value };
                                                handleUpdateStepApiCall(idx, { headerRows: next });
                                              }}
                                              style={{ height: '30px', fontSize: '11.5px', fontFamily: 'monospace' }}
                                            />
                                            <input
                                              type="text"
                                              className="input"
                                              placeholder="Value"
                                              value={hdr.value}
                                              onChange={(e) => {
                                                const next = [...(step.apiCall?.headerRows || [])];
                                                next[hIdx] = { ...next[hIdx], value: e.target.value };
                                                handleUpdateStepApiCall(idx, { headerRows: next });
                                              }}
                                              style={{ height: '30px', fontSize: '11.5px' }}
                                            />
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const next = (step.apiCall?.headerRows || []).filter((_, i) => i !== hIdx);
                                                handleUpdateStepApiCall(idx, { headerRows: next });
                                              }}
                                              style={{ border: 'none', background: 'transparent', color: 'var(--color-error)', cursor: 'pointer', padding: '4px' }}
                                              title="Delete header"
                                            >
                                              <Icon name="trash" size={13} />
                                            </button>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>

                                  {/* Request Body (for POST/PUT/PATCH) */}
                                  {['POST', 'PUT', 'PATCH'].includes(step.apiCall.method) && (
                                    <div>
                                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '4px' }}>
                                        <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                                          JSON Request Body (supports &#123;&#123;vars.*&#125;&#125;)
                                        </label>
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                          {allVariableChips.slice(0, 5).map((chip) => (
                                            <button
                                              key={chip}
                                              type="button"
                                              onClick={() => insertTokenIntoStepField(idx, 'apiBody', chip)}
                                              style={{
                                                fontSize: '10px',
                                                fontFamily: 'monospace',
                                                padding: '1px 6px',
                                                borderRadius: '4px',
                                                backgroundColor: 'var(--color-primary-muted)',
                                                color: 'var(--color-primary)',
                                                border: '1px solid var(--color-border)',
                                                cursor: 'pointer',
                                              }}
                                            >
                                              + {chip}
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                      <textarea
                                        rows={2}
                                        className="input"
                                        placeholder='{"phone": "{{phone}}", "orderId": "{{vars.orderId}}"}'
                                        value={step.apiCall.bodyText || ''}
                                        onChange={(e) => handleUpdateStepApiCall(idx, { bodyText: e.target.value })}
                                        style={{ width: '100%', padding: '6px 8px', fontSize: '11.5px', fontFamily: 'monospace' }}
                                      />
                                    </div>
                                  )}

                                  {/* Structured Response Field Mapping Builder */}
                                  <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', flexWrap: 'wrap', gap: '6px' }}>
                                      <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                                        Response Field Mappings (extract into <code>&#123;&#123;api.*&#125;&#125;</code>)
                                      </span>
                                      <div style={{ display: 'flex', gap: '6px' }}>
                                        <button
                                          type="button"
                                          className="btn btn-ghost btn-sm"
                                          onClick={() => {
                                            const currentlyRaw = Boolean(step.apiCall?.rawMappingMode);
                                            if (!currentlyRaw) {
                                              const lines = (step.apiCall?.responseMappingRows || [])
                                                .filter((r) => r.key.trim() && r.value.trim())
                                                .map((r) => `${r.key.trim()}=${r.value.trim()}`)
                                                .join('\n');
                                              handleUpdateStepApiCall(idx, { rawMappingMode: true, responseMappingsText: lines });
                                            } else {
                                              const parsed = parseKeyValueLines(step.apiCall?.responseMappingsText) || {};
                                              handleUpdateStepApiCall(idx, { rawMappingMode: false, responseMappingRows: recordToRows(parsed) });
                                            }
                                          }}
                                          style={{ fontSize: '10.5px', padding: '2px 7px' }}
                                        >
                                          {step.apiCall.rawMappingMode ? 'Row Builder' : 'Raw Mode'}
                                        </button>
                                        {!step.apiCall.rawMappingMode && (
                                          <button
                                            type="button"
                                            className="btn btn-ghost btn-sm"
                                            onClick={() =>
                                              handleUpdateStepApiCall(idx, {
                                                responseMappingRows: [...(step.apiCall?.responseMappingRows || []), { key: '', value: '' }],
                                              })
                                            }
                                            style={{ fontSize: '11px', padding: '2px 8px' }}
                                          >
                                            <Icon name="plus" size={11} />
                                            <span>Add Mapping</span>
                                          </button>
                                        )}
                                      </div>
                                    </div>

                                    {step.apiCall.rawMappingMode ? (
                                      <textarea
                                        rows={2}
                                        className="input"
                                        placeholder={'order_id=data.id\norder_status=data.status'}
                                        value={step.apiCall.responseMappingsText || ''}
                                        onChange={(e) => handleUpdateStepApiCall(idx, { responseMappingsText: e.target.value })}
                                        style={{ width: '100%', padding: '6px 8px', fontSize: '11px', fontFamily: 'monospace' }}
                                      />
                                    ) : (step.apiCall.responseMappingRows || []).length === 0 ? (
                                      <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                                        No mappings yet. Click &quot;Test Step API Lookup&quot; below to auto-discover clickable JSON fields, or add rows manually.
                                      </div>
                                    ) : (
                                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        {(step.apiCall.responseMappingRows || []).map((mapRow, mIdx) => (
                                          <div key={mIdx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr auto', gap: '6px', alignItems: 'center' }}>
                                            <input
                                              type="text"
                                              className="input"
                                              placeholder="Save as key (e.g. order_status)"
                                              value={mapRow.key}
                                              onChange={(e) => {
                                                const next = [...(step.apiCall?.responseMappingRows || [])];
                                                next[mIdx] = { ...next[mIdx], key: e.target.value };
                                                handleUpdateStepApiCall(idx, { responseMappingRows: next });
                                              }}
                                              style={{ height: '30px', fontSize: '11.5px', fontFamily: 'monospace' }}
                                            />
                                            <input
                                              type="text"
                                              className="input"
                                              placeholder="JSON path (e.g. data.status)"
                                              value={mapRow.value}
                                              onChange={(e) => {
                                                const next = [...(step.apiCall?.responseMappingRows || [])];
                                                next[mIdx] = { ...next[mIdx], value: e.target.value };
                                                handleUpdateStepApiCall(idx, { responseMappingRows: next });
                                              }}
                                              style={{ height: '30px', fontSize: '11.5px', fontFamily: 'monospace' }}
                                            />
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const next = (step.apiCall?.responseMappingRows || []).filter((_, i) => i !== mIdx);
                                                handleUpdateStepApiCall(idx, { responseMappingRows: next });
                                              }}
                                              style={{ border: 'none', background: 'transparent', color: 'var(--color-error)', cursor: 'pointer', padding: '4px' }}
                                              title="Delete mapping"
                                            >
                                              <Icon name="trash" size={13} />
                                            </button>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>

                                  {/* Live "Test Step API Lookup" Button & Extracted JSON Field Picker */}
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                                    <button
                                      type="button"
                                      className="btn btn-primary btn-sm"
                                      onClick={() => handleTestStepApiCall(idx)}
                                      disabled={isTestingThisStep || !step.apiCall.url?.trim()}
                                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
                                    >
                                      {isTestingThisStep ? (
                                        <>
                                          <Icon name="spinner" size={13} className="spin" />
                                          <span>Testing API Lookup...</span>
                                        </>
                                      ) : (
                                        <>
                                          <Icon name="zap" size={13} />
                                          <span>Test Step API Lookup</span>
                                        </>
                                      )}
                                    </button>
                                    <span style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                                      SSRF-protected live test using your Context Variables above.
                                    </span>
                                  </div>

                                  {testRes && (
                                    <div
                                      style={{
                                        padding: '12px',
                                        borderRadius: '8px',
                                        backgroundColor: 'var(--color-surface-secondary)',
                                        border: `1px solid ${testRes.ok ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '8px',
                                      }}
                                    >
                                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                          <span
                                            style={{
                                              fontSize: '11px',
                                              fontWeight: 800,
                                              padding: '2px 8px',
                                              borderRadius: '999px',
                                              backgroundColor: testRes.ok ? 'var(--color-success-muted)' : 'var(--color-error-muted)',
                                              color: testRes.ok ? 'var(--color-success)' : 'var(--color-error)',
                                            }}
                                          >
                                            {testRes.ok ? `${testRes.statusCode || 200} OK` : `ERROR${testRes.statusCode ? ` (${testRes.statusCode})` : ''}`}
                                          </span>
                                          <span style={{ fontSize: '11px', fontFamily: 'monospace', color: 'var(--color-foreground-muted)' }}>
                                            {testRes.latencyMs}ms • {testRes.method}
                                          </span>
                                        </div>
                                        <button
                                          type="button"
                                          className="btn btn-ghost btn-sm"
                                          onClick={() =>
                                            setShowRawApiResultStepId((prev) => ({ ...prev, [step.id]: !prev[step.id] }))
                                          }
                                          style={{ fontSize: '11px', padding: '2px 6px' }}
                                        >
                                          {showRawApiResultStepId[step.id] ? 'Hide Raw JSON' : 'Show Raw JSON'}
                                        </button>
                                      </div>

                                      {testRes.error && (
                                        <div style={{ fontSize: '11.5px', color: 'var(--color-error)' }}>
                                          {testRes.error}
                                        </div>
                                      )}

                                      {testRes.extractedPaths && testRes.extractedPaths.length > 0 && (
                                        <div>
                                          <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground)', marginBottom: '6px' }}>
                                            Click any discovered JSON field to map into <code>&#123;&#123;api.*&#125;&#125;</code>:
                                          </div>
                                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', maxHeight: '140px', overflowY: 'auto' }}>
                                            {testRes.extractedPaths.map((item) => (
                                              <button
                                                key={item.path}
                                                type="button"
                                                onClick={() => handleMapExtractedField(idx, item)}
                                                style={{
                                                  fontSize: '11px',
                                                  padding: '3px 8px',
                                                  borderRadius: '6px',
                                                  backgroundColor: 'var(--color-surface)',
                                                  border: '1px solid var(--color-border)',
                                                  color: 'var(--color-foreground)',
                                                  cursor: 'pointer',
                                                  display: 'inline-flex',
                                                  alignItems: 'center',
                                                  gap: '5px',
                                                }}
                                                title={`Click to map ${item.path} -> {{api.${item.suggestedKey}}}`}
                                              >
                                                <span style={{ color: 'var(--color-primary)', fontWeight: 700 }}>+</span>
                                                <code style={{ fontWeight: 700 }}>{item.path}</code>
                                                <span style={{ color: 'var(--color-foreground-muted)', fontSize: '10px' }}>
                                                  ({item.preview})
                                                </span>
                                              </button>
                                            ))}
                                          </div>
                                        </div>
                                      )}

                                      {showRawApiResultStepId[step.id] && (
                                        <pre
                                          style={{
                                            margin: 0,
                                            padding: '8px 10px',
                                            borderRadius: '6px',
                                            backgroundColor: '#090d16',
                                            color: '#f8fafc',
                                            fontSize: '11px',
                                            maxHeight: '180px',
                                            overflow: 'auto',
                                          }}
                                        >
                                          {typeof testRes.rawResponse === 'string'
                                            ? testRes.rawResponse
                                            : JSON.stringify(testRes.rawResponse, null, 2)}
                                        </pre>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginTop: '8px', flexWrap: 'wrap' }}>
                      <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-foreground)' }}>
                        Session Timeout (Hours):
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={168}
                        className="input"
                        value={timeoutHours}
                        onChange={(e) => setTimeoutHours(Number(e.target.value))}
                        style={{ width: '90px', height: '36px', fontSize: '13px' }}
                      />
                      <span style={{ fontSize: '12px', color: 'var(--color-foreground-muted)' }}>
                        Inactive contacts will expire after {timeoutHours}h and receive an expiry notification.
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Card 3: Audience & Contact Selection */}
          <div className="card" style={{ padding: '24px', borderRadius: '14px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--color-foreground)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '24px', height: '24px', borderRadius: '50%', backgroundColor: 'var(--color-primary)', color: '#fff', fontSize: '12px' }}>3</span>
                Target Audience ({selectedContactIds.length} / {contacts.length} Selected)
              </h2>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleSelectAllContacts}
                style={{ fontSize: '12px' }}
              >
                {selectedContactIds.length === contacts.length && contacts.length > 0 ? 'Deselect All' : 'Select All Eligible'}
              </button>
            </div>

            <div style={{ marginBottom: '14px' }}>
              <input
                type="text"
                className="input"
                placeholder="Search eligible contacts by name or phone..."
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                style={{ width: '100%', height: '38px', fontSize: '13px' }}
              />
            </div>

            <div
              style={{
                maxHeight: '220px',
                overflowY: 'auto',
                border: '1px solid var(--color-border)',
                borderRadius: '8px',
                padding: '4px',
              }}
            >
              {filteredContacts.length === 0 ? (
                <div style={{ padding: '20px', textAlign: 'center', color: 'var(--color-foreground-muted)', fontSize: '13px' }}>
                  {contacts.length === 0
                    ? 'No opt-in contacts found. Import contacts before launching.'
                    : `No contacts found matching "${contactSearch}".`}
                </div>
              ) : (
                filteredContacts.map((contact) => {
                  const isChecked = selectedContactIds.includes(contact._id);
                  return (
                    <label
                      key={contact._id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        backgroundColor: isChecked ? 'var(--color-primary-muted)' : 'transparent',
                        marginBottom: '2px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleContact(contact._id)}
                          style={{ cursor: 'pointer', accentColor: 'var(--color-primary)' }}
                        />
                        <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-foreground)' }}>
                          {contact.name || 'Unnamed Contact'}
                        </span>
                        <span style={{ fontSize: '12px', color: 'var(--color-foreground-muted)' }}>
                          ({contact.phone})
                        </span>
                      </div>
                      <span style={{ fontSize: '11px', color: 'var(--color-success)', fontWeight: 700 }}>
                        OPT-IN VERIFIED
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* Card 4: Multi-App Outbound Webhook Transmission */}
          <div className="card" style={{ padding: '24px', borderRadius: '14px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--color-foreground)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '24px', height: '24px', borderRadius: '50%', backgroundColor: 'var(--color-primary)', color: '#fff', fontSize: '12px' }}>4</span>
                Multi-App Outbound Webhook Transmission
              </h2>
              <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-primary)' }}>
                {totalAttachedApps} Target App(s) Attached
              </span>
            </div>

            <p style={{ margin: '0 0 14px', fontSize: '13px', color: 'var(--color-foreground-secondary)' }}>
              Transmit real-time <code>campaign.flow_started</code>, <code>campaign.flow_step</code>,{' '}
              <code>campaign.flow_completed</code>, <code>whatsapp_flow.dispatched</code>,{' '}
              <code>whatsapp_flow.submitted</code>, and <code>flow.api_completed</code> payloads (signed with HMAC-SHA256) to one or multiple applications.
            </p>

            {registeredWebhooks.length > 0 ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '10px', marginBottom: '16px' }}>
                {registeredWebhooks.map((wh) => {
                  const whId = wh._id || wh.id || '';
                  const isSelected = targetWebhookIds.includes(whId);
                  const hasAll = wh.events?.includes('*');
                  return (
                    <label
                      key={whId}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        padding: '12px 14px',
                        borderRadius: '10px',
                        border: isSelected ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                        backgroundColor: isSelected ? 'var(--color-primary-muted)' : 'var(--color-surface-secondary)',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleTargetWebhook(whId)}
                          />
                          <span style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-foreground)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {wh.description}
                          </span>
                        </div>
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: '999px',
                            backgroundColor: wh.isActive ? 'var(--color-success-muted)' : 'var(--color-warning-muted)',
                            color: wh.isActive ? 'var(--color-success)' : 'var(--color-warning)',
                            flexShrink: 0,
                          }}
                        >
                          {wh.isActive ? 'ACTIVE' : 'PAUSED'}
                        </span>
                      </div>

                      <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {wh.url}
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                        {hasAll ? (
                          <span style={{ fontSize: '10px', fontWeight: 600, padding: '1px 6px', borderRadius: '4px', backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', color: 'var(--color-primary)' }}>
                            * All Events
                          </span>
                        ) : (
                          (wh.events || []).slice(0, 3).map((ev) => (
                            <span key={ev} style={{ fontSize: '10px', fontFamily: 'monospace', padding: '1px 6px', borderRadius: '4px', backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', color: 'var(--color-foreground-secondary)' }}>
                              {ev}
                            </span>
                          ))
                        )}
                        {!hasAll && (wh.events || []).length > 3 && (
                          <span style={{ fontSize: '10px', color: 'var(--color-foreground-muted)' }}>
                            +{(wh.events || []).length - 3} more
                          </span>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', marginBottom: '14px' }}>
                No registered webhooks yet.{' '}
                <Link to="/settings/webhooks" style={{ color: 'var(--color-primary)', fontWeight: 600 }}>
                  Configure workspace webhooks
                </Link>{' '}
                or add target apps inline below.
              </div>
            )}

            {/* Inline "+ Add Target App (Named Webhook)" Builder */}
            <div style={{ paddingTop: '12px', borderTop: '1px solid var(--color-border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                  Custom Named Target Apps ({namedWebhookTargets.length})
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowAddTargetApp((prev) => !prev)}
                  style={{ fontSize: '12px' }}
                >
                  <Icon name={showAddTargetApp ? 'close' : 'plus'} size={13} />
                  <span>{showAddTargetApp ? 'Cancel' : 'Add Target App (Named Webhook)'}</span>
                </button>
              </div>

              {showAddTargetApp && (
                <div
                  style={{
                    padding: '14px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--color-surface-secondary)',
                    border: '1px solid var(--color-border)',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                    gap: '10px',
                    marginBottom: '12px',
                    alignItems: 'end',
                  }}
                >
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, marginBottom: '4px', color: 'var(--color-foreground)' }}>
                      App Name *
                    </label>
                    <input
                      type="text"
                      className="input"
                      placeholder="e.g. Shopify Fulfillment ERP"
                      value={newAppName}
                      onChange={(e) => setNewAppName(e.target.value)}
                      style={{ width: '100%', height: '34px', fontSize: '12.5px' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, marginBottom: '4px', color: 'var(--color-foreground)' }}>
                      Webhook URL *
                    </label>
                    <input
                      type="url"
                      className="input"
                      placeholder="https://erp.example.com/webhooks/notifyiq"
                      value={newAppUrl}
                      onChange={(e) => setNewAppUrl(e.target.value)}
                      style={{ width: '100%', height: '34px', fontSize: '12.5px', fontFamily: 'monospace' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, marginBottom: '4px', color: 'var(--color-foreground)' }}>
                      HMAC Secret (Optional)
                    </label>
                    <input
                      type="password"
                      className="input"
                      placeholder="whsec_..."
                      value={newAppSecret}
                      onChange={(e) => setNewAppSecret(e.target.value)}
                      style={{ width: '100%', height: '34px', fontSize: '12.5px' }}
                    />
                  </div>
                  <div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleAddNamedTargetApp}
                      style={{ height: '34px', width: '100%' }}
                    >
                      Attach Target App
                    </button>
                  </div>
                </div>
              )}

              {namedWebhookTargets.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '8px' }}>
                  {namedWebhookTargets.map((target) => (
                    <div
                      key={target.url}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        padding: '10px 12px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--color-success-muted)',
                        border: '1px solid rgba(16, 185, 129, 0.3)',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                            {target.name}
                          </span>
                          {target.secret && (
                            <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--color-success)' }}>
                              HMAC
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '11px', fontFamily: 'monospace', color: 'var(--color-foreground-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {target.url}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveNamedTargetApp(target.url)}
                        style={{ border: 'none', background: 'transparent', color: 'var(--color-error)', cursor: 'pointer', padding: '4px' }}
                        title="Remove target app"
                      >
                        <Icon name="close" size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Card 5: Scheduling & Dispatch */}
          <div className="card" style={{ padding: '24px', borderRadius: '14px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <h2 style={{ margin: '0 0 16px', fontSize: '16px', fontWeight: 700, color: 'var(--color-foreground)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '24px', height: '24px', borderRadius: '50%', backgroundColor: 'var(--color-primary)', color: '#fff', fontSize: '12px' }}>5</span>
              Scheduling &amp; Dispatch Settings
            </h2>

            <div style={{ display: 'flex', alignItems: 'center', gap: '24px', flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: 600, color: 'var(--color-foreground)' }}>
                <input
                  type="radio"
                  name="dispatch"
                  checked={dispatchType === 'instant'}
                  onChange={() => setDispatchType('instant')}
                  style={{ accentColor: 'var(--color-primary)' }}
                />
                Instant Broadcast (Enqueue Now)
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: 600, color: 'var(--color-foreground)' }}>
                <input
                  type="radio"
                  name="dispatch"
                  checked={dispatchType === 'scheduled'}
                  onChange={() => setDispatchType('scheduled')}
                  style={{ accentColor: 'var(--color-primary)' }}
                />
                Schedule for Future Date &amp; Time
              </label>
            </div>

            {dispatchType === 'scheduled' && (
              <div style={{ marginTop: '16px', maxWidth: '300px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--color-foreground)' }}>
                  Target Dispatch Date &amp; Time *
                </label>
                <input
                  type="datetime-local"
                  className="input"
                  required
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  style={{ width: '100%', height: '38px', fontSize: '13px' }}
                />
              </div>
            )}
          </div>

          {/* Live Integration & Pre-Launch Summary Card */}
          <div
            className="card"
            style={{
              padding: '20px 24px',
              borderRadius: '14px',
              border: '1px solid var(--color-primary)',
              backgroundColor: 'var(--color-surface)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Icon name="shield" size={18} style={{ color: 'var(--color-primary)' }} />
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: 'var(--color-foreground)' }}>
                  Live Integration &amp; Launch Summary
                </h3>
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting || loading}
                style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                {submitting ? (
                  <>
                    <Icon name="spinner" size={15} className="spin" />
                    <span>Launching...</span>
                  </>
                ) : (
                  <>
                    <Icon name="plane" size={15} />
                    <span>{dispatchType === 'scheduled' ? 'Schedule Campaign' : 'Launch Campaign Now'}</span>
                  </>
                )}
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
              <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>
                  Recipients
                </div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: 'var(--color-foreground)', marginTop: '2px' }}>
                  {selectedContactIds.length} Opted-In Contact{selectedContactIds.length === 1 ? '' : 's'}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                  {dispatchType === 'instant' ? 'Immediate dispatch' : scheduledAt ? `Scheduled: ${new Date(scheduledAt).toLocaleString()}` : 'Pick schedule date'}
                </div>
              </div>

              <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>
                  Flow Source
                </div>
                <div style={{ fontSize: '13.5px', fontWeight: 800, color: 'var(--color-primary)', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {campaignMode === 'broadcast'
                    ? `Broadcast: ${broadcastTemplate || 'None'}`
                    : campaignMode === 'whatsapp_flow'
                    ? `WhatsApp Flow: ${selectedWhatsappFlowObj?.name || 'None'}`
                    : flowSource === 'linked_flow'
                    ? `Visual Flow: ${selectedFlowObj?.name || 'None'}`
                    : `Sequential Flow (${steps.length} steps)`}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                  {campaignMode === 'whatsapp_flow'
                    ? `${wfDispatchType === 'template' ? 'FLOW Template' : 'Interactive 24h'} • ${wfInitialDataRows.filter((r) => r.key.trim()).length} initialData field(s)`
                    : `${extContextKeys.length} context var(s)`}
                </div>
              </div>

              <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>
                  API Lookups
                </div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: 'var(--color-info)', marginTop: '2px' }}>
                  {enabledApiLookupsCount} Active Enrichment{enabledApiLookupsCount === 1 ? '' : 's'}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                  {steps.reduce((acc, s) => acc + getStepApiChips(s).length, 0)} mapped &#123;&#123;api.*&#125;&#125; fields
                </div>
              </div>

              <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>
                  Target Applications
                </div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: totalAttachedApps > 0 ? 'var(--color-success)' : 'var(--color-foreground)', marginTop: '2px' }}>
                  {totalAttachedApps > 0 ? `${totalAttachedApps} App(s) Attached` : 'Workspace Defaults'}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                  {targetWebhookIds.length} registered • {namedWebhookTargets.length} custom
                </div>
              </div>
            </div>
          </div>
        </form>

        {/* Right Preview Column: Live WhatsApp Interactive Device Mockup */}
        <div style={{ position: 'sticky', top: '24px' }}>
          <div
            style={{
              backgroundColor: '#0F172A',
              borderRadius: '32px',
              padding: '16px 12px',
              border: '4px solid #334155',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.4)',
              maxWidth: '360px',
              margin: '0 auto',
            }}
          >
            {/* Phone Top Notch */}
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '12px' }}>
              <div style={{ width: '80px', height: '14px', backgroundColor: '#1E293B', borderRadius: '10px' }} />
            </div>

            {/* WhatsApp App Header */}
            <div style={{ backgroundColor: '#075E54', padding: '10px 14px', borderRadius: '12px 12px 0 0', display: 'flex', alignItems: 'center', gap: '10px', color: '#fff' }}>
              <div style={{ width: '32px', height: '32px', borderRadius: '50%', backgroundColor: '#25D366', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '14px' }}>
                W
              </div>
              <div>
                <div style={{ fontSize: '13px', fontWeight: 700 }}>Your Business</div>
                <div style={{ fontSize: '10px', opacity: 0.8 }}>Official WABA Account</div>
              </div>
            </div>

            {/* WhatsApp Message Body Area */}
            <div
              style={{
                backgroundColor: '#E5DDD5',
                padding: '16px 12px',
                minHeight: '400px',
                borderRadius: '0 0 12px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              {campaignMode === 'conversational_flow' && flowSource === 'custom_steps' && (
                <div style={{ display: 'flex', gap: '4px', overflowX: 'auto', paddingBottom: '4px' }}>
                  {steps.map((st, i) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setPreviewStepIndex(i)}
                      style={{
                        padding: '4px 8px',
                        fontSize: '11px',
                        fontWeight: 700,
                        borderRadius: '6px',
                        border: 'none',
                        backgroundColor: previewStepIndex === i ? '#075E54' : '#FFFFFF',
                        color: previewStepIndex === i ? '#FFFFFF' : '#334155',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Step {i + 1}
                    </button>
                  ))}
                </div>
              )}

              {campaignMode === 'whatsapp_flow' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderRadius: '10px',
                      padding: '12px',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.1)',
                      fontSize: '13px',
                      lineHeight: '1.4',
                      color: '#111827',
                    }}
                  >
                    {wfDispatchType === 'interactive' ? (
                      <>
                        {wfHeaderText && (
                          <div style={{ fontWeight: 800, fontSize: '13.5px', marginBottom: '6px', color: '#075E54' }}>
                            {wfHeaderText}
                          </div>
                        )}
                        <div>{wfBodyText || 'Tap below to complete this form inside WhatsApp:'}</div>
                        {wfFooterText && (
                          <div style={{ fontSize: '10.5px', color: '#6B7280', marginTop: '6px' }}>{wfFooterText}</div>
                        )}
                      </>
                    ) : (
                      <>
                        <div style={{ fontWeight: 800, fontSize: '12px', marginBottom: '6px', color: '#075E54' }}>
                          FLOW Template: {wfTemplateName || 'Select template'}
                        </div>
                        <div style={{ fontSize: '12.5px', color: '#374151' }}>
                          Dispatches native Meta Form outside the 24-hour window ({wfLanguageCode}).
                        </div>
                      </>
                    )}
                    <div style={{ textAlign: 'right', fontSize: '10px', color: '#9CA3AF', marginTop: '4px' }}>12:00 PM</div>
                  </div>

                  <div
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderRadius: '8px',
                      padding: '10px',
                      textAlign: 'center',
                      color: '#00A884',
                      fontWeight: 700,
                      fontSize: '13px',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.1)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                    }}
                  >
                    <span>📋</span>
                    <span>{wfDispatchType === 'interactive' ? wfCtaText || 'Open Form' : 'Open WhatsApp Form'}</span>
                  </div>

                  {selectedWhatsappFlowObj && (
                    <div style={{ backgroundColor: '#FFFFFF', borderRadius: '8px', padding: '10px', fontSize: '11px', color: '#334155', border: '1px dashed #CBD5E1' }}>
                      <div style={{ fontWeight: 800, color: '#075E54', marginBottom: '4px' }}>
                        {selectedWhatsappFlowObj.name} ({selectedWhatsappFlowObj.status})
                      </div>
                      <div>
                        Mode: {selectedWhatsappFlowObj.isDynamic ? '⚡ Dynamic Encrypted Endpoint' : '📄 Static Form'}
                      </div>
                      {wfInitialDataRows.filter((r) => r.key.trim()).length > 0 && (
                        <div style={{ marginTop: '4px', fontFamily: 'monospace', fontSize: '10px' }}>
                          initialData: {JSON.stringify(rowsToRecord(wfInitialDataRows))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : campaignMode === 'conversational_flow' && flowSource === 'linked_flow' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {!selectedFlowObj ? (
                    <div style={{ backgroundColor: '#fff', borderRadius: '10px', padding: '12px', fontSize: '12px', color: '#475569' }}>
                      Select a saved Visual Flow to preview its automated steps &amp; API lookups.
                    </div>
                  ) : (
                    <>
                      <div style={{ backgroundColor: '#FFFFFF', borderRadius: '10px', padding: '12px', boxShadow: '0 1px 2px rgba(0,0,0,0.1)', fontSize: '13px', color: '#111827' }}>
                        <div style={{ fontWeight: 800, fontSize: '12px', marginBottom: '6px', color: '#075E54' }}>
                          Linked Flow: {selectedFlowObj.name}
                        </div>
                        <div>
                          {selectedFlowObj.nodes.find((n) => n.type === 'send_message')?.data?.messageText ||
                            `Starts automated flow across ${selectedFlowObj.nodes.length} visual nodes.`}
                        </div>
                        <div style={{ textAlign: 'right', fontSize: '10px', color: '#9CA3AF', marginTop: '4px' }}>12:00 PM</div>
                      </div>

                      <div style={{ fontSize: '11px', color: '#4B5563', fontWeight: 700 }}>
                        Flow Execution Pipeline ({selectedFlowObj.nodes.length} Nodes):
                      </div>
                      {selectedFlowObj.nodes.map((n, i) => (
                        <div
                          key={n.id}
                          style={{
                            backgroundColor: '#FFFFFF',
                            borderRadius: '8px',
                            padding: '8px 10px',
                            fontSize: '11px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            border: '1px dashed #CBD5E1',
                            color: '#111827',
                          }}
                        >
                          <span style={{ fontWeight: 600 }}>
                            {i + 1}. {n.data?.label || n.id}
                          </span>
                          <span style={{ fontSize: '10px', backgroundColor: '#E0F2FE', color: '#0369A1', padding: '1px 6px', borderRadius: '4px' }}>
                            {n.type}
                          </span>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              ) : (
                <>
                  <div
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderRadius: '10px',
                      padding: '12px',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.1)',
                      position: 'relative',
                      fontSize: '13px',
                      lineHeight: '1.4',
                      color: '#111827',
                    }}
                  >
                    {/* Header Media / Text */}
                    {campaignMode === 'broadcast' ? (
                      ['IMAGE', 'DOCUMENT', 'VIDEO'].includes(headerFormat) && headerUrl ? (
                        <div style={{ width: '100%', height: '120px', borderRadius: '6px', overflow: 'hidden', backgroundColor: '#e2e8f0', marginBottom: '8px' }}>
                          <img src={headerUrl} alt="Header Preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={(e) => { (e.currentTarget as any).src = 'https://placehold.co/400x200?text=Header+Media'; }} />
                        </div>
                      ) : headerFormat === 'TEXT' && (
                        <div style={{ fontWeight: 800, fontSize: '14px', marginBottom: '6px', color: '#075E54' }}>
                          {selectedTemplateObj?.headerText || 'Announcement'}
                        </div>
                      )
                    ) : (
                      <div style={{ fontWeight: 800, fontSize: '12px', marginBottom: '6px', color: '#075E54' }}>
                        {steps[previewStepIndex]?.title || `Question Step ${previewStepIndex + 1}`}
                      </div>
                    )}

                    {/* Body Text with Parameters */}
                    <div>
                      {campaignMode === 'broadcast'
                        ? (bodyText
                            ? bodyText.replace(/\{\{(\d+)\}\}/g, (_: any, n: string) => bodyParams[`{{${n}}}`] || `{{${n}}}`)
                            : 'Hello {{1}}, welcome to our WhatsApp channel!')
                        : (() => {
                            const activeStep = steps[previewStepIndex] || steps[0];
                            if (activeStep?.messageType === 'text' && activeStep.messageText) {
                              return activeStep.messageText;
                            }
                            const stepTpl = templates.find((t) => t.name === activeStep?.templateName) || templates[0];
                            const stepBodyC = stepTpl?.components?.find((c: any) => c.type?.toUpperCase() === 'BODY');
                            const rawStepText = stepBodyC?.text || stepTpl?.bodyText || 'Welcome! How can our team help you today?';
                            return rawStepText.replace(/\{\{(\d+)\}\}/g, (_: any, n: string) => {
                              const mapped = activeStep?.variableMappings?.[n];
                              if (mapped === '{{name}}') return 'Alex Morgan';
                              if (mapped === '{{last_answer}}') return 'Enterprise Tier';
                              if (mapped?.startsWith('{{answers.')) return 'Selected Service';
                              return mapped || (n === '1' ? 'Alex Morgan' : `{{${n}}}`);
                            });
                          })()}
                    </div>

                    {/* Footer Text */}
                    {((campaignMode === 'broadcast' ? footerText : undefined) || 'Reply with an option below') && (
                      <div style={{ fontSize: '10px', color: '#6B7280', marginTop: '6px' }}>
                        {campaignMode === 'broadcast' ? footerText : 'Reply with an option below'}
                      </div>
                    )}

                    <div style={{ textAlign: 'right', fontSize: '10px', color: '#9CA3AF', marginTop: '4px' }}>
                      12:00 PM
                    </div>
                  </div>

                  {/* Action Buttons Mockup */}
                  {campaignMode === 'broadcast' ? (
                    buttonsList.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {buttonsList.map((btn: any, i: number) => (
                          <div
                            key={i}
                            style={{
                              backgroundColor: '#FFFFFF',
                              borderRadius: '8px',
                              padding: '10px',
                              textAlign: 'center',
                              color: '#00A884',
                              fontWeight: 700,
                              fontSize: '13px',
                              boxShadow: '0 1px 2px rgba(0,0,0,0.1)',
                            }}
                          >
                            {btn.text || `Option ${i + 1}`}
                          </div>
                        ))}
                      </div>
                    )
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {(() => {
                        const activeStep = steps[previewStepIndex] || steps[0];
                        const stepTpl = templates.find((t) => t.name === activeStep?.templateName) || templates[0];
                        const stepButtonsC = stepTpl?.components?.find((c: any) => c.type?.toUpperCase() === 'BUTTONS');
                        const stepButtons = stepButtonsC?.buttons || [
                          { text: activeStep?.matchValue || 'Interested' },
                          { text: 'More Information' },
                        ];

                        return (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            {stepButtons.map((btn: any, i: number) => (
                              <div
                                key={i}
                                style={{
                                  backgroundColor: '#FFFFFF',
                                  borderRadius: '8px',
                                  padding: '10px',
                                  textAlign: 'center',
                                  color: '#00A884',
                                  fontWeight: 700,
                                  fontSize: '13px',
                                  boxShadow: '0 1px 2px rgba(0,0,0,0.1)',
                                }}
                              >
                                {btn.text || `Option ${i + 1}`}
                              </div>
                            ))}
                          </div>
                        );
                      })()}

                      <div style={{ fontSize: '11px', color: '#4B5563', fontWeight: 700, margin: '8px 0 2px' }}>
                        Sequence Pipeline ({steps.length} Steps):
                      </div>
                      {steps.map((st, i) => (
                        <div
                          key={st.id}
                          onClick={() => setPreviewStepIndex(i)}
                          style={{
                            backgroundColor: previewStepIndex === i ? '#DCF8C6' : '#FFFFFF',
                            borderRadius: '8px',
                            padding: '8px 10px',
                            fontSize: '11px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            border: previewStepIndex === i ? '1px solid #10B981' : '1px dashed #CBD5E1',
                            cursor: 'pointer',
                            color: '#111827',
                          }}
                        >
                          <span style={{ fontWeight: 600 }}>
                            {i + 1}. {st.title || `Step ${i + 1}`}
                          </span>
                          {st.matchValue && (
                            <span style={{ fontSize: '10px', backgroundColor: '#E0F2FE', color: '#0369A1', padding: '1px 6px', borderRadius: '4px' }}>
                              ➜ {st.matchValue}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
