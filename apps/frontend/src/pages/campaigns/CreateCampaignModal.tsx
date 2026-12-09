import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../lib/api/apiClient';
import { Icon } from '../../components/ui/Icon';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { toast } from '../../lib/alerts';

export interface CreateCampaignModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  templates: any[];
  contacts: any[];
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

export default function CreateCampaignModal({
  isOpen,
  onClose,
  onSuccess,
  templates,
  contacts,
}: CreateCampaignModalProps) {
  const navigate = useNavigate();
  const [campaignName, setCampaignName] = useState('');
  const [campaignMode, setCampaignMode] = useState<'broadcast' | 'conversational_flow'>('conversational_flow');
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [timeoutHours, setTimeoutHours] = useState<number>(24);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const defaultTemplateName = templates[0]?.name || '';
  const defaultLanguage = templates[0]?.language || 'en_US';

  // Standard broadcast state
  const [broadcastTemplate, setBroadcastTemplate] = useState(defaultTemplateName);

  // Conversational Flow Multi-Step Drafts
  const [steps, setSteps] = useState<FlowStepDraft[]>([
    {
      id: 'step_1_welcome',
      title: 'Step 1: Introduction & Interest Check',
      templateName: defaultTemplateName,
      languageCode: defaultLanguage,
      conditionType: 'button_click',
      matchValue: 'Wholesale',
      actionTag: 'Wholesale Lead',
    },
    {
      id: 'step_2_details',
      title: 'Step 2: Budget & Requirements',
      templateName: defaultTemplateName,
      languageCode: defaultLanguage,
      conditionType: 'any_reply',
      matchValue: '',
      actionTag: 'Qualified',
    },
  ]);

  useEffect(() => {
    if (templates.length > 0) {
      const first = templates[0];
      setBroadcastTemplate((prev: string) => prev || first.name);
      setSteps((prev) =>
        prev.map((s) =>
          s.templateName
            ? s
            : { ...s, templateName: first.name, languageCode: first.language || 'en_US' },
        ),
      );
    }
  }, [templates]);

  if (!isOpen) return null;

  const handleAddStep = () => {
    const nextIndex = steps.length + 1;
    setSteps([
      ...steps,
      {
        id: `step_${nextIndex}_question`,
        title: `Step ${nextIndex}: Follow-up Question`,
        templateName: defaultTemplateName,
        languageCode: defaultLanguage,
        conditionType: 'any_reply',
        matchValue: '',
        actionTag: '',
      },
    ]);
  };

  const handleRemoveStep = (index: number) => {
    if (steps.length <= 1) {
      toast.warning('A conversational flow requires at least 1 questionnaire step.');
      return;
    }
    setSteps(steps.filter((_, i) => i !== index));
  };

  const handleStepChange = (index: number, field: keyof FlowStepDraft, value: string) => {
    const updated = [...steps];
    if (field === 'templateName') {
      const matched = templates.find((t) => t.name === value);
      updated[index] = {
        ...updated[index],
        templateName: value,
        languageCode: matched?.language || updated[index].languageCode || 'en_US',
      };
    } else {
      (updated[index] as any)[field] = value;
    }
    setSteps(updated);
  };

  const handleSelectAllContacts = () => {
    if (selectedContactIds.length === contacts.length) {
      setSelectedContactIds([]);
    } else {
      setSelectedContactIds(contacts.map((c) => c._id));
    }
  };

  const handleOpenFullStudio = () => {
    onClose();
    navigate('/campaigns/create');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!campaignName.trim()) {
      setError('Please provide a campaign title.');
      return;
    }

    if (selectedContactIds.length === 0) {
      setError('Please select at least one contact.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      if (campaignMode === 'conversational_flow') {
        const flowSteps = steps.map((s, idx) => ({
          id: s.id,
          title: s.title,
          messageType: 'template',
          templateName: s.templateName || defaultTemplateName || 'welcome_and_qualification',
          languageCode: s.languageCode || 'en_US',
          transitions: [
            {
              id: `trans_${s.id}`,
              conditionType: s.conditionType,
              ...(s.matchValue?.trim() ? { matchValue: s.matchValue.trim() } : {}),
              nextStepId: idx + 1 < steps.length ? steps[idx + 1]!.id : null,
              ...(s.actionTag?.trim() ? { actionTag: s.actionTag.trim() } : {}),
            },
          ],
        }));

        await apiClient.post('/api/messages/campaigns/launch', {
          name: campaignName.trim(),
          campaignMode: 'conversational_flow',
          templateName: flowSteps[0]?.templateName || defaultTemplateName || 'welcome_and_qualification',
          languageCode: flowSteps[0]?.languageCode || 'en_US',
          contactIds: selectedContactIds,
          flow: {
            startStepId: steps[0]?.id || 'step_1_welcome',
            timeoutHours: timeoutHours || 24,
            steps: flowSteps,
          },
        });

        toast.success(`Conversational flow "${campaignName}" launched for ${selectedContactIds.length} recipients!`);
      } else {
        const selectedTpl = templates.find((t) => t.name === broadcastTemplate);
        if (!broadcastTemplate) {
          setError('Please select a WhatsApp broadcast template.');
          setSubmitting(false);
          return;
        }
        await apiClient.post('/api/messages/campaigns/launch', {
          name: campaignName.trim(),
          campaignMode: 'broadcast',
          templateName: broadcastTemplate,
          languageCode: selectedTpl?.language || 'en_US',
          contactIds: selectedContactIds,
        });

        toast.success(`Broadcast campaign "${campaignName}" launched!`);
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to launch campaign. Please check inputs.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={() => !submitting && onClose()}>
      <div
        className="modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: '720px',
          width: '100%',
          borderRadius: '16px',
          padding: '28px',
          maxHeight: '90vh',
          overflowY: 'auto',
          backgroundColor: 'var(--color-surface)',
          color: 'var(--color-foreground)',
          border: '1px solid var(--color-border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: 'var(--color-foreground)' }}>
              Quick Launch WhatsApp Campaign
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--color-foreground-muted)' }}>
              Launch an interactive questionnaire or template broadcast, or open the Full Campaign Studio for API lookups &amp; multi-app webhooks.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={submitting} aria-label="Close modal">
            <Icon name="close" size={18} />
          </button>
        </div>

        {/* Handoff Banner to Full Campaign Studio */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
            padding: '10px 14px',
            borderRadius: '10px',
            marginBottom: '18px',
            backgroundColor: 'var(--color-primary-muted)',
            border: '1px solid var(--color-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: 'var(--color-foreground-secondary)' }}>
            <Icon name="sparkles" size={15} style={{ color: 'var(--color-primary)' }} />
            <span>Need Starter Recipes, Visual Flow import, live API testing, or Multi-App Webhooks?</span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleOpenFullStudio}
            style={{ fontSize: '12px', fontWeight: 700, whiteSpace: 'nowrap' }}
          >
            <span>Open Full Studio</span>
            <Icon name="arrow-right" size={13} />
          </button>
        </div>

        {error && <ErrorAlert message={error} style={{ marginBottom: '16px' }} />}

        <form onSubmit={handleSubmit}>
          {/* Campaign Name */}
          <div style={{ marginBottom: '18px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px', color: 'var(--color-foreground)' }}>
              Campaign Name *
            </label>
            <input
              type="text"
              className="input"
              required
              placeholder="e.g. Q4 Wholesale Product Questionnaire"
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              style={{ width: '100%', height: '40px' }}
              disabled={submitting}
            />
          </div>

          {/* Mode Selector */}
          <div style={{ marginBottom: '22px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '8px', color: 'var(--color-foreground)' }}>
              Select Campaign Mode
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <button
                type="button"
                onClick={() => setCampaignMode('conversational_flow')}
                style={{
                  padding: '14px 16px',
                  borderRadius: '10px',
                  border: `2px solid ${campaignMode === 'conversational_flow' ? 'var(--color-primary)' : 'var(--color-border)'}`,
                  backgroundColor: campaignMode === 'conversational_flow' ? 'var(--color-primary-muted)' : 'var(--color-surface-secondary)',
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.15s ease',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '14px', color: campaignMode === 'conversational_flow' ? 'var(--color-primary)' : 'var(--color-foreground)' }}>
                  <Icon name="fork" size={16} />
                  <span>Conversational Flow</span>
                </div>
                <div style={{ fontSize: '12px', color: 'var(--color-foreground-secondary)', marginTop: '4px' }}>
                  Multi-step questionnaire with dynamic reply transitions and CRM lead categorization.
                </div>
              </button>

              <button
                type="button"
                onClick={() => setCampaignMode('broadcast')}
                style={{
                  padding: '14px 16px',
                  borderRadius: '10px',
                  border: `2px solid ${campaignMode === 'broadcast' ? 'var(--color-primary)' : 'var(--color-border)'}`,
                  backgroundColor: campaignMode === 'broadcast' ? 'var(--color-primary-muted)' : 'var(--color-surface-secondary)',
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.15s ease',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '14px', color: campaignMode === 'broadcast' ? 'var(--color-primary)' : 'var(--color-foreground)' }}>
                  <Icon name="plane" size={16} />
                  <span>Standard Broadcast</span>
                </div>
                <div style={{ fontSize: '12px', color: 'var(--color-foreground-secondary)', marginTop: '4px' }}>
                  One-time HSM template message dispatched to an audience list.
                </div>
              </button>
            </div>
          </div>

          {/* Mode Specific Configuration */}
          {campaignMode === 'conversational_flow' ? (
            <div style={{ marginBottom: '22px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                  Questionnaire Steps Sequence ({steps.length})
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleAddStep}
                  style={{ fontSize: '12px', padding: '4px 10px' }}
                >
                  <Icon name="plus" size={13} />
                  <span>Add Step</span>
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {steps.map((step, idx) => (
                  <div
                    key={step.id}
                    style={{
                      padding: '14px 16px',
                      borderRadius: '10px',
                      backgroundColor: 'var(--color-surface-secondary)',
                      border: '1px solid var(--color-border)',
                      position: 'relative',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--color-primary)' }}>
                        {step.title}
                      </span>
                      {steps.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveStep(idx)}
                          style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--color-foreground-muted)' }}
                          title="Remove Step"
                        >
                          <Icon name="close" size={14} />
                        </button>
                      )}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '8px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-foreground-muted)', marginBottom: '4px' }}>
                          Step Template
                        </label>
                        <select
                          className="input"
                          value={step.templateName}
                          onChange={(e) => handleStepChange(idx, 'templateName', e.target.value)}
                          style={{ height: '34px', fontSize: '12px', width: '100%' }}
                        >
                          {templates.length === 0 ? (
                            <option value="">Default starter template</option>
                          ) : (
                            templates.map((t) => (
                              <option key={t.name} value={t.name}>
                                {t.name} ({t.language || 'en'})
                              </option>
                            ))
                          )}
                        </select>
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-foreground-muted)', marginBottom: '4px' }}>
                          Transition Trigger
                        </label>
                        <select
                          className="input"
                          value={step.conditionType}
                          onChange={(e) => handleStepChange(idx, 'conditionType', e.target.value)}
                          style={{ height: '34px', fontSize: '12px', width: '100%' }}
                        >
                          <option value="button_click">Button Click (Payload Match)</option>
                          <option value="keyword_contains">Keyword Contains</option>
                          <option value="any_reply">Any Inbound Reply</option>
                          <option value="default">Default Progression</option>
                        </select>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: step.conditionType !== 'any_reply' && step.conditionType !== 'default' ? '1fr 1fr' : '1fr', gap: '10px' }}>
                      {step.conditionType !== 'any_reply' && step.conditionType !== 'default' && (
                        <div>
                          <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-foreground-muted)', marginBottom: '4px' }}>
                            Expected Match Text
                          </label>
                          <input
                            type="text"
                            className="input"
                            placeholder="e.g. Wholesale or Yes"
                            value={step.matchValue}
                            onChange={(e) => handleStepChange(idx, 'matchValue', e.target.value)}
                            style={{ height: '34px', fontSize: '12px', width: '100%' }}
                          />
                        </div>
                      )}

                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-foreground-muted)', marginBottom: '4px' }}>
                          Apply Lead Status Tag
                        </label>
                        <input
                          type="text"
                          className="input"
                          placeholder="e.g. wholesale_qualified"
                          value={step.actionTag}
                          onChange={(e) => handleStepChange(idx, 'actionTag', e.target.value)}
                          style={{ height: '34px', fontSize: '12px', width: '100%' }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ marginTop: '12px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '12px', color: 'var(--color-foreground-muted)' }}>Session Auto-Expire:</span>
                <select
                  className="input"
                  value={timeoutHours}
                  onChange={(e) => setTimeoutHours(Number(e.target.value))}
                  style={{ height: '32px', fontSize: '12px', width: '120px' }}
                >
                  <option value={12}>12 Hours</option>
                  <option value={24}>24 Hours</option>
                  <option value={48}>48 Hours</option>
                  <option value={72}>72 Hours</option>
                </select>
              </div>
            </div>
          ) : (
            <div style={{ marginBottom: '22px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px', color: 'var(--color-foreground)' }}>
                Broadcast WhatsApp Template
              </label>
              <select
                className="input"
                value={broadcastTemplate}
                onChange={(e) => setBroadcastTemplate(e.target.value)}
                style={{ width: '100%', height: '40px' }}
              >
                {templates.length === 0 ? (
                  <option value="">No templates found</option>
                ) : (
                  templates.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name} ({t.language || 'en'})
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          {/* Contact Audience Selection */}
          <div style={{ marginBottom: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <label style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                Target Recipients ({selectedContactIds.length} of {contacts.length} Selected)
              </label>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleSelectAllContacts}
                style={{ fontSize: '12px', padding: '2px 8px' }}
              >
                {selectedContactIds.length === contacts.length && contacts.length > 0 ? 'Deselect All' : 'Select All Eligible'}
              </button>
            </div>

            <div
              style={{
                maxHeight: '140px',
                overflowY: 'auto',
                border: '1px solid var(--color-border)',
                borderRadius: '8px',
                padding: '8px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                backgroundColor: 'var(--color-surface-secondary)',
              }}
            >
              {contacts.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', textAlign: 'center', padding: '10px' }}>
                  No opt-in contacts available. Please import contacts first.
                </div>
              ) : (
                contacts.map((c) => {
                  const isChecked = selectedContactIds.includes(c._id);
                  return (
                    <label
                      key={c._id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '13px',
                        cursor: 'pointer',
                        color: 'var(--color-foreground)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {
                          if (isChecked) {
                            setSelectedContactIds(selectedContactIds.filter((id) => id !== c._id));
                          } else {
                            setSelectedContactIds([...selectedContactIds, c._id]);
                          }
                        }}
                      />
                      <span style={{ fontWeight: 600 }}>{c.name || 'Unnamed'}</span>
                      <span style={{ color: 'var(--color-foreground-muted)', fontSize: '12px' }}>({c.phone})</span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* Modal Actions */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '10px' }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || selectedContactIds.length === 0}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              {submitting && <Icon name="spinner" size={14} className="spin" />}
              <span>{submitting ? 'Launching...' : 'Launch Campaign'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
