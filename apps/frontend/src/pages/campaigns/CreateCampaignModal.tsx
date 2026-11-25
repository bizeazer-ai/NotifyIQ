import React, { useState, type FormEvent } from 'react';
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
  const [campaignName, setCampaignName] = useState('');
  const [campaignMode, setCampaignMode] = useState<'broadcast' | 'conversational_flow'>('conversational_flow');
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [timeoutHours, setTimeoutHours] = useState<number>(24);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Standard broadcast state
  const [broadcastTemplate, setBroadcastTemplate] = useState(templates[0]?.name || '');

  // Conversational Flow Multi-Step Drafts
  const [steps, setSteps] = useState<FlowStepDraft[]>([
    {
      id: 'step_1_welcome',
      title: 'Step 1: Introduction & Interest Check',
      templateName: templates[0]?.name || '',
      languageCode: 'en',
      conditionType: 'button_click',
      matchValue: 'Wholesale',
      actionTag: 'Wholesale Lead',
    },
    {
      id: 'step_2_details',
      title: 'Step 2: Budget & Requirements',
      templateName: templates[0]?.name || '',
      languageCode: 'en',
      conditionType: 'any_reply',
      matchValue: '',
      actionTag: 'Qualified',
    },
  ]);

  if (!isOpen) return null;

  const handleAddStep = () => {
    const nextIndex = steps.length + 1;
    setSteps([
      ...steps,
      {
        id: `step_${nextIndex}_question`,
        title: `Step ${nextIndex}: Follow-up Question`,
        templateName: templates[0]?.name || '',
        languageCode: 'en',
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
    (updated[index] as any)[field] = value;
    setSteps(updated);
  };

  const handleSelectAllContacts = () => {
    if (selectedContactIds.length === contacts.length) {
      setSelectedContactIds([]);
    } else {
      setSelectedContactIds(contacts.map((c) => c._id));
    }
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
        // Construct flow payload
        const flowSteps = steps.map((s, idx) => ({
          id: s.id,
          title: s.title,
          templateName: s.templateName,
          languageCode: s.languageCode,
          transitions: [
            {
              conditionType: s.conditionType,
              matchValue: s.matchValue || undefined,
              nextStepId: idx + 1 < steps.length ? steps[idx + 1]!.id : undefined,
              actionTag: s.actionTag || undefined,
            },
          ],
        }));

        await apiClient.post('/api/campaign-flows/create', {
          name: campaignName.trim(),
          campaignMode: 'conversational_flow',
          contactIds: selectedContactIds,
          flow: {
            startStepId: steps[0]?.id || 'step_1_welcome',
            timeoutHours: timeoutHours || 24,
            steps: flowSteps,
          },
        });

        toast.success(`Conversational flow "${campaignName}" launched for ${selectedContactIds.length} recipients!`);
      } else {
        // Standard broadcast
        await apiClient.post('/api/messages/campaigns/launch', {
          name: campaignName.trim(),
          templateName: broadcastTemplate,
          contactIds: selectedContactIds,
        });

        toast.success(`Broadcast campaign "${campaignName}" launched!`);
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to create campaign. Please check inputs.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={() => !submitting && onClose()}>
      <div
        className="modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '720px', width: '100%', borderRadius: '16px', padding: '28px', maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>Create WhatsApp Campaign</h2>
            <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--color-foreground-muted)' }}>
              Choose between an interactive multi-step questionnaire flow or a standard template broadcast.
            </p>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} disabled={submitting}>
            <Icon name="close" size={18} />
          </button>
        </div>

        {error && <ErrorAlert message={error} style={{ marginBottom: '16px' }} />}

        <form onSubmit={handleSubmit}>
          {/* Campaign Name */}
          <div style={{ marginBottom: '18px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px' }}>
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
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '8px' }}>
              Select Campaign Mode
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div
                onClick={() => setCampaignMode('conversational_flow')}
                style={{
                  padding: '14px 16px',
                  borderRadius: '10px',
                  border: `2px solid ${campaignMode === 'conversational_flow' ? 'var(--color-primary)' : 'var(--color-border)'}`,
                  backgroundColor: campaignMode === 'conversational_flow' ? 'rgba(37, 99, 235, 0.05)' : 'transparent',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '14px', color: 'var(--color-primary)' }}>
                  <Icon name="fork" size={16} />
                  <span>Conversational Flow</span>
                </div>
                <div style={{ fontSize: '12px', color: 'var(--color-foreground-secondary)', marginTop: '4px' }}>
                  Multi-step questionnaire with dynamic reply transitions and CRM lead categorization.
                </div>
              </div>

              <div
                onClick={() => setCampaignMode('broadcast')}
                style={{
                  padding: '14px 16px',
                  borderRadius: '10px',
                  border: `2px solid ${campaignMode === 'broadcast' ? 'var(--color-primary)' : 'var(--color-border)'}`,
                  backgroundColor: campaignMode === 'broadcast' ? 'rgba(37, 99, 235, 0.05)' : 'transparent',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '14px', color: 'var(--color-foreground)' }}>
                  <Icon name="plane" size={16} />
                  <span>Standard Broadcast</span>
                </div>
                <div style={{ fontSize: '12px', color: 'var(--color-foreground-secondary)', marginTop: '4px' }}>
                  One-time HSM template message dispatched to an audience list.
                </div>
              </div>
            </div>
          </div>

          {/* Mode Specific Configuration */}
          {campaignMode === 'conversational_flow' ? (
            <div style={{ marginBottom: '22px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <span style={{ fontSize: '13px', fontWeight: 700 }}>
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
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-foreground-muted)' }}>
                          Step Template
                        </label>
                        <select
                          className="input"
                          value={step.templateName}
                          onChange={(e) => handleStepChange(idx, 'templateName', e.target.value)}
                          style={{ height: '34px', fontSize: '12px', width: '100%' }}
                        >
                          {templates.map((t) => (
                            <option key={t.name} value={t.name}>
                              {t.name} ({t.language || 'en'})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-foreground-muted)' }}>
                          Transition Trigger
                        </label>
                        <select
                          className="input"
                          value={step.conditionType}
                          onChange={(e) => handleStepChange(idx, 'conditionType', e.target.value as any)}
                          style={{ height: '34px', fontSize: '12px', width: '100%' }}
                        >
                          <option value="button_click">Button Click (Payload Match)</option>
                          <option value="keyword_contains">Keyword Contains</option>
                          <option value="any_reply">Any Inbound Reply</option>
                          <option value="default">Default Progression</option>
                        </select>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                      {step.conditionType !== 'any_reply' && step.conditionType !== 'default' && (
                        <div>
                          <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-foreground-muted)' }}>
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
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-foreground-muted)' }}>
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
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px' }}>
                Broadcast WhatsApp Template
              </label>
              <select
                className="input"
                value={broadcastTemplate}
                onChange={(e) => setBroadcastTemplate(e.target.value)}
                style={{ width: '100%', height: '40px' }}
              >
                {templates.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} ({t.language || 'en'})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Contact Audience Selection */}
          <div style={{ marginBottom: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <label style={{ fontSize: '13px', fontWeight: 700 }}>
                Target Recipients ({selectedContactIds.length} of {contacts.length} Selected)
              </label>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleSelectAllContacts}
                style={{ fontSize: '12px', padding: '2px 8px' }}
              >
                {selectedContactIds.length === contacts.length ? 'Deselect All' : 'Select All Eligible'}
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
              {submitting && <Icon name="spinner" size={14} className="animate-spin" />}
              <span>{submitting ? 'Launching...' : 'Launch Campaign'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
