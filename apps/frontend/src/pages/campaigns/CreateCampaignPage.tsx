import React, { useState, useEffect, type FormEvent } from 'react';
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

interface FlowStepDraft {
  id: string;
  title: string;
  templateName: string;
  languageCode: string;
  conditionType: 'button_click' | 'keyword_contains' | 'any_reply' | 'default';
  matchValue: string;
  actionTag: string;
  variableMappings?: Record<string, string>;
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

export default function CreateCampaignPage() {
  const navigate = useNavigate();

  // Mode & Basic Settings
  const [campaignName, setCampaignName] = useState('');
  const [campaignMode, setCampaignMode] = useState<'broadcast' | 'conversational_flow'>('broadcast');
  const [dispatchType, setDispatchType] = useState<'instant' | 'scheduled'>('instant');
  const [scheduledAt, setScheduledAt] = useState('');
  const [timeoutHours, setTimeoutHours] = useState<number>(24);

  // Contacts & Templates
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [contactSearch, setContactSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  // Load Contacts and Templates on mount
  useEffect(() => {
    async function loadData() {
      setLoading(true);
      setError(null);
      try {
        const [contactsRes, templatesRes] = await Promise.all([
          apiClient.get<{ data: Contact[] }>('/api/contacts').catch(() => ({ data: [] })),
          apiClient.get<{ data: any[] }>('/api/waba/templates').catch(() => ({ data: [] })),
        ]);

        const rawContacts = contactsRes?.data || [];
        const eligible = rawContacts.filter((c) => c.consentGiven && !c.optedOut);
        setContacts(eligible);
        // Preselect all eligible contacts by default for ease of broadcast
        setSelectedContactIds(eligible.map((c) => c._id));

        const rawTemplates = templatesRes?.data || [];
        const combinedTemplates = rawTemplates.length > 0 ? rawTemplates : DEFAULT_STARTER_TEMPLATES;
        setTemplates(combinedTemplates);

        if (combinedTemplates.length > 0) {
          const first = combinedTemplates[0].name;
          setBroadcastTemplate(first);
          if (combinedTemplates[0].language) {
            setLanguageCode(combinedTemplates[0].language);
          }

          // Initialize broadcast bodyParams strictly from first template's components
          const firstBodyC = combinedTemplates[0].components?.find((c: any) => c?.type?.toUpperCase() === 'BODY');
          const firstTxt = firstBodyC?.text || combinedTemplates[0].bodyText || '';
          const firstMatches = firstTxt.match(/\{\{(\d+)\}\}/g) || [];
          const firstVars = Array.from(new Set(firstMatches)) as string[];
          const initialBodyParams: Record<string, string> = {};
          firstVars.forEach((v) => {
            initialBodyParams[v] = '{{name}}';
          });
          setBodyParams(initialBodyParams);

          // Seed steps with available templates and sanitized variable mappings based strictly on template components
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

  // Compute selected template details for Broadcast mode preview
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

  /**
   * Extracts distinct dynamic variables defined in the template components (e.g. ['{{1}}', '{{2}}'])
   */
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

  /**
   * Sanitizes variableMappings to ONLY hold variables that actually exist in the template components.
   * If template has no variables, returns undefined.
   */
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

    // Strictly enforce: variable matching must only hold what template components have
    if (!allowedVars.includes(varNum)) {
      return;
    }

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

    updated[stepIndex] = {
      ...currentStep,
      variableMappings: newMappings,
    };
    setSteps(updated);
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

  // Step Management for Conversational Flows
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
      // Re-sanitize variableMappings to ONLY hold what the new template components have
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

    if (campaignMode === 'broadcast') {
      if (!broadcastTemplate) {
        toast.warning('Please select a WhatsApp message template.');
        return;
      }
      if (['IMAGE', 'DOCUMENT', 'VIDEO'].includes(headerFormat) && !headerUrl.trim()) {
        toast.warning(`Please provide a header media URL for format: ${headerFormat}.`);
        return;
      }
    }

    setSubmitting(true);
    setError(null);

    try {
      if (campaignMode === 'conversational_flow') {
        const flowSteps = steps.map((s, index) => {
          const nextStep = steps[index + 1];
          // Determine the EXACT variables defined in this template's components
          const allowedVars = getTemplateVariables(s.templateName).map((v) => v.replace(/[{}]/g, ''));

          let stepVariableMappings: Record<string, string> | undefined = undefined;
          // Variable matching strictly holds ONLY what template components have:
          if (allowedVars.length > 0) {
            stepVariableMappings = {};
            for (const vKey of allowedVars) {
              stepVariableMappings[vKey] =
                s.variableMappings?.[vKey] ||
                (vKey === '1' && index === 0 ? '{{name}}' : '{{last_answer}}');
            }
          }

          return {
            id: s.id,
            title: s.title,
            templateName: s.templateName,
            languageCode: s.languageCode || 'en',
            ...(stepVariableMappings ? { variableMappings: stepVariableMappings } : {}),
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
          flow: {
            startStepId: steps[0]?.id || 'step_1_intro',
            timeoutHours: Number(timeoutHours) || 24,
            steps: flowSteps,
          },
        });

        toast.success(`Conversational flow questionnaire "${campaignName}" launched successfully!`);
      } else {
        const payloadParams: any = {};
        if (['IMAGE', 'DOCUMENT', 'VIDEO'].includes(headerFormat) && headerUrl.trim()) {
          payloadParams.headerUrl = headerUrl.trim();
        }
        // ONLY hold parameters that template components actually have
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

  return (
    <div className="page-container" style={{ padding: '24px 32px', maxWidth: '1400px', margin: '0 auto' }}>
      {/* Top Breadcrumb & Action Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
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
            style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '150px', justifyContent: 'center' }}
          >
            {submitting ? (
              <>
                <Icon name="spinner" size={16} className="animate-spin" />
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

      <header style={{ marginBottom: '28px' }}>
        <h1 style={{ margin: 0, fontSize: '26px', fontWeight: 800, color: 'var(--color-foreground)' }}>
          Create Campaign
        </h1>
        <p style={{ margin: '6px 0 0', color: 'var(--color-foreground-secondary)', fontSize: '14px' }}>
          Send targeted broadcasts with approved Meta WhatsApp templates, or build interactive multi-step questionnaire surveys with automated lead qualification.
        </p>
      </header>

      {error && <ErrorAlert message={error} style={{ marginBottom: '24px' }} />}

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
                  placeholder="e.g. Black Friday VIP Early Access or Customer Feedback Survey"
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
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <button
                    type="button"
                    onClick={() => setCampaignMode('broadcast')}
                    style={{
                      padding: '16px',
                      borderRadius: '10px',
                      border: campaignMode === 'broadcast' ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                      backgroundColor: campaignMode === 'broadcast' ? 'rgba(99, 102, 241, 0.05)' : 'var(--color-surface)',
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
                      One-time blast to eligible contacts with customized variables & media headers.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCampaignMode('conversational_flow')}
                    style={{
                      padding: '16px',
                      borderRadius: '10px',
                      border: campaignMode === 'conversational_flow' ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                      backgroundColor: campaignMode === 'conversational_flow' ? 'rgba(99, 102, 241, 0.05)' : 'var(--color-surface)',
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
                      Interactive questionnaire advancing step-by-step with CRM lead responses & AI suppression.
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Template Selection / Multi-Step Builder */}
          <div className="card" style={{ padding: '24px', borderRadius: '14px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <h2 style={{ margin: '0 0 16px', fontSize: '16px', fontWeight: 700, color: 'var(--color-foreground)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '24px', height: '24px', borderRadius: '50%', backgroundColor: 'var(--color-primary)', color: '#fff', fontSize: '12px' }}>2</span>
              {campaignMode === 'broadcast' ? 'Message Template Configuration' : 'Conversational Questionnaire Steps'}
            </h2>

            {campaignMode === 'broadcast' ? (
              /* Standard Broadcast Template Config */
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px' }}>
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
                        // Re-sanitize broadcast bodyParams to ONLY contain variables declared in the template components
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
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px' }}>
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
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px' }}>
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
                          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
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
              /* Conversational Flow Steps Builder */
              <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '13px', color: 'var(--color-foreground-secondary)' }}>
                    Recipients will receive Step 1 initially and sequentially advance upon clicking options or responding.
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

                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {steps.map((step, idx) => (
                    <div
                      key={step.id}
                      style={{
                        padding: '16px 20px',
                        borderRadius: '10px',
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
                              backgroundColor: '#6366F1',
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
                            style={{ color: '#EF4444', padding: '4px' }}
                            title="Remove Step"
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        )}
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                        <div>
                          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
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
                          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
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
                          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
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
                          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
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
                          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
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

                      {/* Dynamic Variable Mappings for this Step */}
                      {getTemplateVariables(step.templateName).length > 0 && (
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
                                  <select
                                    className="input"
                                    value={currentVal}
                                    onChange={(e) => handleUpdateStepVariable(idx, varNum, e.target.value)}
                                    style={{ width: '100%', height: '34px', fontSize: '12px' }}
                                  >
                                    <option value="{{name}}">Recipient Name ({"{{name}}"})</option>
                                    {idx > 0 && (
                                      <option value="{{last_answer}}">
                                        Previous Step Answer ({"{{last_answer}}"})
                                      </option>
                                    )}
                                    {steps.slice(0, idx).map((prevStep, pIdx) => (
                                      <option key={prevStep.id} value={`{{answers.${prevStep.id}}}`}>
                                        Answer from Step {pIdx + 1} ({prevStep.title})
                                      </option>
                                    ))}
                                    <option value="Customer">Static: "Customer"</option>
                                    <option value="Valued Partner">Static: "Valued Partner"</option>
                                  </select>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginTop: '8px' }}>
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
              </div>
            )}
          </div>

          {/* Card 3: Audience & Contact Selection */}
          <div className="card" style={{ padding: '24px', borderRadius: '14px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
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
                {selectedContactIds.length === contacts.length ? 'Deselect All' : 'Select All Eligible'}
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
                  No contacts found matching "{contactSearch}".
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
                        backgroundColor: isChecked ? 'rgba(99, 102, 241, 0.05)' : 'transparent',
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
                      <span style={{ fontSize: '11px', color: '#10B981', fontWeight: 700 }}>
                        OPT-IN VERIFIED
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* Card 4: Scheduling & Dispatch */}
          <div className="card" style={{ padding: '24px', borderRadius: '14px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <h2 style={{ margin: '0 0 16px', fontSize: '16px', fontWeight: 700, color: 'var(--color-foreground)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '24px', height: '24px', borderRadius: '50%', backgroundColor: 'var(--color-primary)', color: '#fff', fontSize: '12px' }}>4</span>
              Scheduling & Dispatch Settings
            </h2>

            <div style={{ display: 'flex', alignItems: 'center', gap: '24px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: 600 }}>
                <input
                  type="radio"
                  name="dispatch"
                  checked={dispatchType === 'instant'}
                  onChange={() => setDispatchType('instant')}
                  style={{ accentColor: 'var(--color-primary)' }}
                />
                Instant Broadcast (Enqueue Now)
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: 600 }}>
                <input
                  type="radio"
                  name="dispatch"
                  checked={dispatchType === 'scheduled'}
                  onChange={() => setDispatchType('scheduled')}
                  style={{ accentColor: 'var(--color-primary)' }}
                />
                Schedule for Future Date & Time
              </label>
            </div>

            {dispatchType === 'scheduled' && (
              <div style={{ marginTop: '16px', maxWidth: '300px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
                  Target Dispatch Date & Time *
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
              {campaignMode === 'conversational_flow' && (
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
                /* Flow Preview: Quick Reply Buttons for Current Step + Simulated Progression */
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
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
