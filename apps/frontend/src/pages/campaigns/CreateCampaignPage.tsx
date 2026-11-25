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
}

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
  const [bodyParams, setBodyParams] = useState<Record<string, string>>({ '{{1}}': '{{name}}' });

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
        setTemplates(rawTemplates);

        if (rawTemplates.length > 0) {
          const first = rawTemplates[0].name;
          setBroadcastTemplate(first);
          if (rawTemplates[0].language) {
            setLanguageCode(rawTemplates[0].language);
          }
          // Seed steps with available template if empty
          setSteps((prev) =>
            prev.map((s) => ({
              ...s,
              templateName: s.templateName || first,
              languageCode: rawTemplates[0].language || 'en',
            })),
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
    setSteps([
      ...steps,
      {
        id: `step_${nextNum}_question`,
        title: `Step ${nextNum}: Follow-up Question`,
        templateName: templates[0]?.name || '',
        languageCode: templates[0]?.language || 'en',
        conditionType: 'button_click',
        matchValue: '',
        actionTag: '',
      },
    ]);
  };

  const handleRemoveStep = (index: number) => {
    if (steps.length <= 1) {
      toast.warning('A conversational flow requires at least 1 step.');
      return;
    }
    setSteps(steps.filter((_, i) => i !== index));
  };

  const handleUpdateStep = (index: number, field: keyof FlowStepDraft, value: string) => {
    const updated = [...steps];
    updated[index] = { ...updated[index], [field]: value };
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
          return {
            id: s.id,
            title: s.title,
            templateName: s.templateName,
            languageCode: s.languageCode || 'en',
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
        await apiClient.post('/api/messages/campaigns/launch', {
          name: campaignName.trim(),
          campaignMode: 'broadcast',
          templateName: broadcastTemplate,
          languageCode,
          contactIds: selectedContactIds,
          scheduledAt: dispatchType === 'scheduled' ? scheduledAt : undefined,
          templateParameters: {
            headerUrl: headerUrl || undefined,
            bodyParams: templateVariables.map((v) => bodyParams[v] || v),
          },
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
                        setBroadcastTemplate(e.target.value);
                        const match = templates.find((t) => t.name === e.target.value);
                        if (match?.language) setLanguageCode(match.language);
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
                {['IMAGE', 'DOCUMENT', 'VIDEO'].includes(headerFormat) && headerUrl ? (
                  <div style={{ width: '100%', height: '120px', borderRadius: '6px', overflow: 'hidden', backgroundColor: '#e2e8f0', marginBottom: '8px' }}>
                    <img src={headerUrl} alt="Header Preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={(e) => { (e.currentTarget as any).src = 'https://placehold.co/400x200?text=Header+Media'; }} />
                  </div>
                ) : headerFormat === 'TEXT' && (
                  <div style={{ fontWeight: 800, fontSize: '14px', marginBottom: '6px', color: '#075E54' }}>
                    {selectedTemplateObj?.headerText || 'Announcement'}
                  </div>
                )}

                {/* Body Text with Parameters */}
                <div>
                  {bodyText
                    ? bodyText.replace(/\{\{(\d+)\}\}/g, (_: any, n: string) => bodyParams[`{{${n}}}`] || `{{${n}}}`)
                    : 'Hello {{1}}, welcome to our WhatsApp channel!'}
                </div>

                {/* Footer Text */}
                {footerText && (
                  <div style={{ fontSize: '10px', color: '#6B7280', marginTop: '6px' }}>
                    {footerText}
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
                /* Flow Preview: Simulated Sequential Question Progression */
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ fontSize: '11px', color: '#4B5563', fontWeight: 700, margin: '4px 0 2px' }}>
                    Flow Steps Preview ({steps.length} Steps):
                  </div>
                  {steps.map((st, i) => (
                    <div
                      key={st.id}
                      style={{
                        backgroundColor: i === 0 ? '#DCF8C6' : '#FFFFFF',
                        borderRadius: '8px',
                        padding: '8px 10px',
                        fontSize: '11px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        border: i === 0 ? '1px solid #10B981' : '1px dashed #CBD5E1',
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
