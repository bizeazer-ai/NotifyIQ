import { useEffect, useState, type FormEvent } from 'react';
import { apiClient } from '../../lib/api/apiClient';
import { Icon } from '../../components/ui/Icon';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { EmptyState } from '../../components/ui/EmptyState';
import { toast, swal } from '../../lib/alerts';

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
  };
  followUpConfig?: {
    confirmationMessage?: string | null;
    leadStatusOnSubmit?: string;
    leadCategory?: string | null;
    tagsToAdd?: string[];
    triggerAutomationFlowId?: string | null;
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
  submittedAt: string;
}

interface EncryptionStatus {
  configured: boolean;
  publicKey: string | null;
  uploadedAt: string | null;
  endpointUrl: string;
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
};

export default function WhatsappFlowsPage() {
  const [flows, setFlows] = useState<WhatsappFlowItem[]>([]);
  const [selectedFlow, setSelectedFlow] = useState<WhatsappFlowItem | null>(null);
  const [submissions, setSubmissions] = useState<FlowSubmissionItem[]>([]);
  const [encryptionStatus, setEncryptionStatus] = useState<EncryptionStatus | null>(null);
  const [contacts, setContacts] = useState<Array<{ _id: string; name: string; phone: string }>>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [automationFlows, setAutomationFlows] = useState<Array<{ _id: string; name: string }>>([]);

  const [activeSubTab, setActiveSubTab] = useState<'designer' | 'submissions' | 'encryption'>('designer');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [settingUpEncryption, setSettingUpEncryption] = useState(false);

  // Create Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createCategory, setCreateCategory] = useState<string>('LEAD_GENERATION');
  const [createPresetKey, setCreatePresetKey] = useState<string>('lead_generation');
  const [createIsDynamic, setCreateIsDynamic] = useState(false);
  const [creating, setCreating] = useState(false);

  // Active Flow Editor States
  const [flowJsonText, setFlowJsonText] = useState('');
  const [jsonSyntaxError, setJsonSyntaxError] = useState<string | null>(null);
  const [editIsDynamic, setEditIsDynamic] = useState(false);
  const [editEndpointUri, setEditEndpointUri] = useState('');
  const [editExternalDataUrl, setEditExternalDataUrl] = useState('');
  const [editDynamicConfigText, setEditDynamicConfigText] = useState('{}');

  // Post-Submission CRM & Automation Settings
  const [confirmationMessage, setConfirmationMessage] = useState('');
  const [leadStatusOnSubmit, setLeadStatusOnSubmit] = useState('qualified');
  const [leadCategory, setLeadCategory] = useState('');
  const [tagsToAddText, setTagsToAddText] = useState('');
  const [triggerAutomationFlowId, setTriggerAutomationFlowId] = useState('');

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
  const [sendingFlow, setSendingFlow] = useState(false);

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
    setConfirmationMessage(flow.followUpConfig?.confirmationMessage || '');
    setLeadStatusOnSubmit(flow.followUpConfig?.leadStatusOnSubmit || 'qualified');
    setLeadCategory(flow.followUpConfig?.leadCategory || '');
    setTagsToAddText((flow.followUpConfig?.tagsToAdd || []).join(', '));
    setTriggerAutomationFlowId(flow.followUpConfig?.triggerAutomationFlowId || '');
  };

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [flowsRes, encRes, contactsRes, tplRes, autoRes] = await Promise.all([
        apiClient.get<{ data: WhatsappFlowItem[] }>('/api/whatsapp-flows'),
        apiClient.get<{ data: EncryptionStatus }>('/api/whatsapp-flows/encryption/status').catch(() => ({ data: null })),
        apiClient.get<{ data: any[] }>('/api/contacts').catch(() => ({ data: [] })),
        apiClient.get<{ data: any[] }>('/api/waba/templates').catch(() => ({ data: [] })),
        apiClient.get<{ data: any[] }>('/api/flows').catch(() => ({ data: [] })),
      ]);

      const flowList = flowsRes?.data || [];
      setFlows(flowList);
      if (encRes?.data) setEncryptionStatus(encRes.data);
      setContacts(contactsRes?.data || []);
      setTemplates(tplRes?.data || []);
      setAutomationFlows(autoRes?.data || []);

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
      const endpoint = flowId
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
  }, [activeSubTab, selectedFlow?._id]);

  const handleSelectFlow = (flow: WhatsappFlowItem) => {
    setSelectedFlow(flow);
    hydrateEditorFromFlow(flow);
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
      const payload = {
        name: createName.trim(),
        categories: [createCategory],
        isDynamic: createIsDynamic || Boolean(preset?.isDynamic),
        flowJson: preset?.flowJson || PRESET_FLOW_TEMPLATES.lead_generation.flowJson,
        ...(preset?.dynamicConfig ? { dynamicConfig: preset.dynamicConfig } : {}),
      };

      const res = await apiClient.post<{ data: WhatsappFlowItem }>('/api/whatsapp-flows', payload);
      toast.success(`WhatsApp Flow "${createName}" created on Meta Cloud API!`);
      setShowCreateModal(false);
      setCreateName('');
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
          dynamicConfig: {
            externalDataUrl: editExternalDataUrl.trim() || null,
            screenData: parsedDyn.screenData || {},
            nextScreenMap: parsedDyn.nextScreenMap || {},
          },
          followUpConfig: {
            confirmationMessage: confirmationMessage.trim() || null,
            leadStatusOnSubmit,
            leadCategory: leadCategory.trim() || null,
            tagsToAdd: tagsToAddText
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean),
            triggerAutomationFlowId: triggerAutomationFlowId || null,
          },
        },
      );

      if (res?.data) {
        setSelectedFlow(res.data);
        setFlows((prev) => prev.map((f) => (f._id === res.data._id ? res.data : f)));
        hydrateEditorFromFlow(res.data);
        if (res.data.validationErrors && res.data.validationErrors.length > 0) {
          toast.warning(`Flow JSON uploaded with ${res.data.validationErrors.length} Meta validation warning(s).`);
        } else {
          toast.success('Flow JSON uploaded to Meta (/assets) with zero validation errors!');
        }
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed uploading Flow JSON to Meta');
    } finally {
      setSaving(false);
    }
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
      await apiClient.post(`/api/whatsapp-flows/${selectedFlow._id}/send`, {
        to: sendToPhone.trim(),
        dispatchType: sendDispatchType,
        headerText: sendHeaderText.trim() || undefined,
        bodyText: sendBodyText.trim(),
        footerText: sendFooterText.trim() || undefined,
        ctaText: sendCtaText.trim() || 'Open Form',
        templateName: sendDispatchType === 'template' ? sendTemplateName.trim() : undefined,
        languageCode: sendDispatchType === 'template' ? sendLanguageCode : undefined,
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
      ['Submitted At', 'Phone', 'Flow Token', 'Campaign ID', 'Responses JSON'],
      ...submissions.map((s) => [
        new Date(s.submittedAt).toISOString(),
        s.contactPhone,
        s.flowToken,
        s.campaignId || '',
        JSON.stringify(s.responses || {}).replace(/"/g, '""'),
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
          Form Submissions (`nfm_reply`)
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
                Encrypted Data Exchange Endpoint URL (HTTPS)
              </div>
              <code style={{ display: 'block', marginTop: '4px', fontSize: '12px', color: 'var(--color-primary)' }}>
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
                <span>WhatsApp Flow Submissions ({submissions.length})</span>
              </h3>
              <p className="text-secondary" style={{ fontSize: '12px', margin: '4px 0 0' }}>
                Parsed inbound <code>nfm_reply</code> payloads correlated back to tenant &amp; campaign via <code>flow_token</code>.
              </p>
            </div>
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

          {submissions.length === 0 ? (
            <EmptyState
              title="No Flow Submissions Recorded Yet"
              description="Dispatch a WhatsApp Flow inside the 24-hour window or via a FLOW template. Completed forms automatically populate here and in Contacts/Leads CRM."
            />
          ) : (
            <div className="table-container">
              <table className="table-styled">
                <thead>
                  <tr>
                    <th>Submitted At</th>
                    <th>Contact Phone</th>
                    <th>Flow Token</th>
                    <th>Parsed Form Answers (`response_json`)</th>
                  </tr>
                </thead>
                <tbody>
                  {submissions.map((sub) => (
                    <tr key={sub._id}>
                      <td style={{ whiteSpace: 'nowrap', fontSize: '12px' }}>
                        {new Date(sub.submittedAt).toLocaleString()}
                      </td>
                      <td style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                        {sub.contactPhone}
                      </td>
                      <td style={{ fontFamily: 'monospace', fontSize: '11px', color: 'var(--color-primary)' }}>
                        {sub.flowToken}
                      </td>
                      <td>
                        <pre
                          style={{
                            margin: 0,
                            padding: '8px',
                            borderRadius: '6px',
                            backgroundColor: 'var(--color-surface-secondary)',
                            fontSize: '11px',
                            maxWidth: '460px',
                            overflowX: 'auto',
                          }}
                        >
                          {JSON.stringify(sub.responses, null, 2)}
                        </pre>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* Main Designer & Publisher Split Layout */
        <div style={{ display: 'grid', gridTemplateColumns: '300px minmax(0, 1fr)', gap: '20px', alignItems: 'start' }}>
          {/* Left Sidebar: Workspace Flows List */}
          <div className="section-card" style={{ padding: '14px' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-foreground-muted)', marginBottom: '10px' }}>
              Your WABA Flows ({flows.length})
            </div>
            {flows.length === 0 ? (
              <div style={{ fontSize: '12px', color: 'var(--color-foreground-secondary)', padding: '16px 4px', textAlign: 'center' }}>
                No Flows yet. Click &quot;Create WhatsApp Flow&quot; to build your first native Meta form.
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
                        textAlign: 'left',
                        padding: '12px',
                        borderRadius: '8px',
                        border: isActive ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                        backgroundColor: isActive ? 'var(--color-primary-muted)' : 'var(--color-surface)',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--color-foreground)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
                          style={{ fontSize: '9px' }}
                        >
                          {f.status}
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '4px', fontFamily: 'monospace' }}>
                        ID: {f.metaFlowId}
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

          {/* Right Workspace: Editor, Validation & Publish */}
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
            <div className="section-card" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              {/* Header Bar */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', paddingBottom: '12px', borderBottom: '1px solid var(--color-border)' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>{selectedFlow.name}</h3>
                    <span className={`badge ${selectedFlow.status === 'PUBLISHED' ? 'badge-success' : 'badge-warning'}`}>
                      {selectedFlow.status}
                    </span>
                    <span className="badge badge-neutral">
                      {selectedFlow.isDynamic ? 'Dynamic (Endpoint)' : 'Static Form'}
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', marginTop: '4px', fontFamily: 'monospace' }}>
                    Meta Flow ID: {selectedFlow.metaFlowId} • Categories: {(selectedFlow.categories || []).join(', ')}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {selectedFlow.previewUrl && (
                    <a
                      href={selectedFlow.previewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary btn-sm"
                    >
                      <Icon name="external-link" size={13} />
                      <span>Meta Preview</span>
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setSendToPhone(contacts[0]?.phone || '');
                      setShowSendModal(true);
                    }}
                  >
                    <Icon name="send" size={13} />
                    <span>Send Flow</span>
                  </button>
                  {selectedFlow.status === 'DRAFT' ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={handleSaveAndUploadAssets}
                        disabled={saving}
                      >
                        <Icon name="check" size={13} />
                        <span>{saving ? 'Uploading...' : 'Save & Upload flow.json'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handlePublishFlow}
                        disabled={saving}
                      >
                        <Icon name="plane" size={13} />
                        <span>Publish Flow</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleCloneFlow}
                      disabled={saving}
                    >
                      <Icon name="copy" size={13} />
                      <span>Clone to Editable Draft</span>
                    </button>
                  )}
                </div>
              </div>

              {selectedFlow.status === 'PUBLISHED' && (
                <div style={{ padding: '10px 14px', borderRadius: '8px', backgroundColor: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.3)', fontSize: '12px' }}>
                  <strong>Published Flow:</strong> Once published, Flow JSON is immutable on Meta. Use <strong>Send Flow</strong>, attach it to a <code>FLOW</code> Message Template, or click <strong>Clone to Editable Draft</strong> to create a new version.
                </div>
              )}

              {selectedFlow.validationErrors && selectedFlow.validationErrors.length > 0 && (
                <div style={{ padding: '12px 14px', borderRadius: '8px', backgroundColor: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.3)', fontSize: '12px', color: 'var(--color-error)' }}>
                  <strong>Meta Flow JSON Validation Diagnostics:</strong>
                  <pre style={{ margin: '6px 0 0', fontSize: '11px', whiteSpace: 'pre-wrap' }}>
                    {JSON.stringify(selectedFlow.validationErrors, null, 2)}
                  </pre>
                </div>
              )}

              {/* Quick Field Builder (only for DRAFT flows) */}
              {selectedFlow.status === 'DRAFT' && (
                <div style={{ padding: '14px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '10px' }}>
                    Quick Add Form Field to First Screen
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr 1fr auto', gap: '8px', alignItems: 'center' }}>
                    <select
                      className="form-select"
                      value={newFieldType}
                      onChange={(e) => setNewFieldType(e.target.value as any)}
                      style={{ height: '36px', fontSize: '12px' }}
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
                    Meta Flow JSON (`flow.json` • `asset_type: FLOW_JSON`)
                  </label>
                  {jsonSyntaxError && (
                    <span style={{ fontSize: '11px', color: 'var(--color-error)' }}>
                      Syntax Error: {jsonSyntaxError}
                    </span>
                  )}
                </div>
                <textarea
                  rows={14}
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

              {/* Dynamic Flow & Post-Submission CRM Config */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                {/* Dynamic Flow Endpoint Settings */}
                <div style={{ padding: '14px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '13px', fontWeight: 700 }}>⚡ Dynamic Flow Data Endpoint</span>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={editIsDynamic}
                        disabled={selectedFlow.status !== 'DRAFT'}
                        onChange={(e) => setEditIsDynamic(e.target.checked)}
                      />
                      Enable Dynamic
                    </label>
                  </div>
                  {editIsDynamic && (
                    <>
                      <div>
                        <label style={{ fontSize: '11px', fontWeight: 600 }}>Meta `endpoint_uri`</label>
                        <input
                          type="text"
                          className="form-input-styled"
                          value={editEndpointUri}
                          readOnly={selectedFlow.status !== 'DRAFT'}
                          onChange={(e) => setEditEndpointUri(e.target.value)}
                          placeholder="https://your-api.com/api/whatsapp-flows/data-exchange/..."
                          style={{ fontSize: '11px', fontFamily: 'monospace' }}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: '11px', fontWeight: 600 }}>Optional Client External Webhook Bridge URL</label>
                        <input
                          type="url"
                          className="form-input-styled"
                          value={editExternalDataUrl}
                          readOnly={selectedFlow.status !== 'DRAFT'}
                          onChange={(e) => setEditExternalDataUrl(e.target.value)}
                          placeholder="https://api.yourcrm.com/flow-slots (Optional)"
                          style={{ fontSize: '11px' }}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: '11px', fontWeight: 600 }}>Built-in Screen Data &amp; Routing JSON</label>
                        <textarea
                          rows={4}
                          className="form-textarea"
                          value={editDynamicConfigText}
                          readOnly={selectedFlow.status !== 'DRAFT'}
                          onChange={(e) => setEditDynamicConfigText(e.target.value)}
                          style={{ fontSize: '11px', fontFamily: 'monospace' }}
                        />
                      </div>
                    </>
                  )}
                </div>

                {/* CRM & Post-Submission Follow-up */}
                <div style={{ padding: '14px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700 }}>🎯 On `nfm_reply` Submission Actions</span>
                  <div>
                    <label style={{ fontSize: '11px', fontWeight: 600 }}>Auto Confirmation WhatsApp Reply (supports `&#123;&#123;field&#125;&#125;`)</label>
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
                      <option value="">Auto-match active `whatsapp_flow_submitted` triggers</option>
                      {automationFlows.map((af) => (
                        <option key={af._id} value={af._id}>
                          {af.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal 1: Create Flow */}
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="modal-card" style={{ maxWidth: '500px' }}>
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
                  placeholder="e.g. Enterprise Lead Qualification"
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label-styled">Starter Flow Preset</label>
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
                <span>Dynamic Flow (uses RSA-2048 encrypted `data_exchange` endpoint)</span>
              </label>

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
          <div className="modal-card" style={{ maxWidth: '500px' }}>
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
    </div>
  );
}
