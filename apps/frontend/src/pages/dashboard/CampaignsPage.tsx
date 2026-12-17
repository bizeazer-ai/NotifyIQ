import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { apiClient } from '../../lib/api/apiClient';
import { Icon } from '../../components/ui/Icon';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { EmptyState } from '../../components/ui/EmptyState';
import { toast, swal } from '../../lib/alerts';
import CampaignFlowViewer from '../campaigns/CampaignFlowViewer';
import CreateCampaignModal from '../campaigns/CreateCampaignModal';

interface Contact {
  _id: string;
  name: string;
  phone: string;
  consentGiven: boolean;
  optedOut: boolean;
}

interface CampaignStats {
  totalSent: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
}

interface CampaignListItem {
  _id: string;
  name: string;
  campaignMode: 'broadcast' | 'blast' | 'template' | 'conversational_flow' | 'whatsapp_flow';
  status: string;
  flowId?: string | null;
  whatsappFlowId?: string | null;
  whatsappFlowDispatchType?: 'interactive' | 'template';
  flowSubmissionCount?: number;
  flowSubmissionSummary?: {
    dispatched: number;
    sent: number;
    submitted: number;
    expired: number;
    submissionsCount: number;
  };
  triggeredBy?: 'dashboard' | 'api_key';
  totalTargeted?: number;
  sentCount?: number;
  repliedCount?: number;
  flowCompletedCount?: number;
  targetWebhookIds?: string[];
  externalWebhookUrls?: string[];
  webhookDeliverySummary?: {
    totalDispatched: number;
    totalSuccess: number;
    totalFailed: number;
    lastEvent?: string;
    lastDispatchedAt?: string;
  };
  createdAt?: string;
}

interface WebhookItem {
  _id?: string;
  id?: string;
  description: string;
  url: string;
}

export default function CampaignsPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'broadcast' | 'flows' | 'whatsapp_flows'>('broadcast');
  const [focusedCampaignId, setFocusedCampaignId] = useState<string | undefined>(undefined);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignListItem[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookItem[]>([]);
  const [selectedWebhookIds, setSelectedWebhookIds] = useState<string[]>([]);
  const [stats, setStats] = useState<CampaignStats>({
    totalSent: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    failed: 0,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form states
  const [templateName, setTemplateName] = useState('');
  const [languageCode, setLanguageCode] = useState('en');
  const [wabaTemplates, setWabaTemplates] = useState<any[]>([]);
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [dispatchType, setDispatchType] = useState<'instant' | 'scheduled'>('instant');
  const [scheduledAt, setScheduledAt] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [cancellingCampaignId, setCancellingCampaignId] = useState<string | null>(null);

  // Dynamic Template Values
  const [headerUrl, setHeaderUrl] = useState('');
  const [bodyParams, setBodyParams] = useState<Record<string, string>>({ '{{1}}': '{{name}}' });

  const selectedTemplateObj = wabaTemplates.find((t) => t.name === templateName);
  const headerComp = selectedTemplateObj?.components?.find((c: any) => c.type === 'HEADER');
  const headerFormat = (headerComp?.format || (selectedTemplateObj?.headerText ? 'TEXT' : 'NONE')).toUpperCase();
  const bodyComp = selectedTemplateObj?.components?.find((c: any) => c.type === 'BODY');
  const bodyText = bodyComp?.text || selectedTemplateObj?.bodyText || '';
  const footerComp = selectedTemplateObj?.components?.find((c: any) => c.type === 'FOOTER');
  const footerText = footerComp?.text || selectedTemplateObj?.footerText || '';
  const templateVariables: string[] = Array.from(new Set(bodyText.match(/\{\{(\d+)\}\}/g) || []));

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [contactsRes, statsRes, templatesRes, campaignsRes, webhooksRes] = await Promise.all([
        apiClient.get<{ data: Contact[] }>('/api/contacts'),
        apiClient.get<{ data: CampaignStats }>('/api/messages/campaigns/stats'),
        apiClient.get<{ data: any[] }>('/api/waba/templates'),
        apiClient.get<{ data: CampaignListItem[] }>('/api/messages/campaigns?limit=15').catch(() => ({ data: [] })),
        apiClient.get<{ data: WebhookItem[] }>('/api/webhooks').catch(() => ({ data: [] })),
      ]);

      if (contactsRes.data) {
        const eligibleContacts = contactsRes.data.filter((c) => c.consentGiven && !c.optedOut);
        setContacts(eligibleContacts);
      }

      if (statsRes.data) {
        setStats(statsRes.data);
      }

      if (campaignsRes.data) {
        setCampaigns(campaignsRes.data);
      }

      if (webhooksRes.data) {
        setWebhooks(webhooksRes.data);
      }

      if (templatesRes.data) {
        setWabaTemplates(templatesRes.data);
        if (templatesRes.data.length > 0 && !templateName) {
          setTemplateName(templatesRes.data[0].name);
          if (templatesRes.data[0].language) {
            setLanguageCode(templatesRes.data[0].language);
          }
        }
      }

    } catch (err: any) {
      setError(err?.message || 'Failed to fetch campaign statistics or target contacts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSelectContact = (id: string) => {
    if (selectedContactIds.includes(id)) {
      setSelectedContactIds(selectedContactIds.filter((cid) => cid !== id));
    } else {
      setSelectedContactIds([...selectedContactIds, id]);
    }
  };

  const handleSelectAll = () => {
    if (selectedContactIds.length === contacts.length) {
      setSelectedContactIds([]);
    } else {
      setSelectedContactIds(contacts.map((c) => c._id));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (selectedContactIds.length === 0) {
      toast.warning('Please select at least one contact to target.');
      return;
    }

    if (dispatchType === 'scheduled' && !scheduledAt) {
      toast.warning('Please select a valid scheduled date & time.');
      return;
    }

    if (['IMAGE', 'DOCUMENT', 'VIDEO'].includes(headerFormat) && !headerUrl.trim()) {
      toast.warning(`Please enter a valid header ${headerFormat} URL for this template.`);
      return;
    }

    setStatusMessage(dispatchType === 'scheduled' ? `Scheduling campaign for ${new Date(scheduledAt).toLocaleString()}...` : 'Launching immediate broadcast job...');

    try {
      await apiClient.post('/api/messages/campaigns/launch', {
        templateName,
        languageCode,
        contactIds: selectedContactIds,
        scheduledAt: dispatchType === 'scheduled' ? scheduledAt : undefined,
        ...(selectedWebhookIds.length > 0 ? { targetWebhookIds: selectedWebhookIds } : {}),
        templateParameters: {
          headerUrl: headerUrl || undefined,
          bodyParams: templateVariables.map((v) => bodyParams[v] || v),
        },
      });

      setStatusMessage(dispatchType === 'scheduled' ? `Campaign scheduled successfully for ${new Date(scheduledAt).toLocaleString()}!` : 'Campaign launched successfully! Broadcaster enqueued to BullMQ Redis.');
      setSelectedContactIds([]);
      setTimeout(() => {
        setStatusMessage('');
        loadData();
      }, 3500);
    } catch (err: any) {
      setStatusMessage(`Launch failed: ${err.message || 'Error occurred'}`);
    }
  };

  const handleCancelCampaign = async (cmp: CampaignListItem) => {
    const confirmed = await swal.confirm(
      'Cancel Campaign',
      `Stop "${cmp.name}"? This cancels queued/scheduled sends and marks active recipient sessions as cancelled.`,
      'Yes, Cancel Campaign',
    );
    if (!confirmed) return;

    setCancellingCampaignId(cmp._id);
    try {
      const res = await apiClient.post<{
        data?: { cancelledSessionsCount?: number; removedQueuedJobs?: number };
      }>(`/api/messages/campaigns/${cmp._id}/cancel`, {});
      const sessionsCleared = res?.data?.cancelledSessionsCount || 0;
      const jobsRemoved = res?.data?.removedQueuedJobs || 0;
      toast.success(
        `Campaign "${cmp.name}" cancelled (${jobsRemoved} queued job(s) removed, ${sessionsCleared} active session(s) stopped).`,
      );
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to cancel campaign');
    } finally {
      setCancellingCampaignId(null);
    }
  };

  return (
    <div className="page-container">
      <header className="page-header">
        <div className="page-header-left">
          <h1 className="page-title">Broadcast Campaigns & Conversational Flows</h1>
          <p className="page-subtitle">
            Schedule broadcast notifications, launch multi-step interactive questionnaire flows, and track progression.
          </p>
        </div>
        <div className="page-actions" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={loadData}
            title="Refresh Campaigns"
            aria-label="Refresh Campaigns"
          >
            <Icon name="refresh" size={16} />
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setIsCreateModalOpen(true)}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Icon name="zap" size={14} />
            <span>Quick Launch</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate('/campaigns/create')}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Icon name="plus" size={16} />
            <span>New Campaign</span>
          </button>
        </div>
      </header>

      {/* Campaign Mode Tabs */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '24px', borderBottom: '1px solid var(--color-border)', paddingBottom: '12px', flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`btn ${activeTab === 'broadcast' ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setActiveTab('broadcast')}
          style={{ fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}
        >
          <Icon name="plane" size={14} />
          <span>Broadcast Campaigns</span>
        </button>

        <button
          type="button"
          className={`btn ${activeTab === 'flows' ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setActiveTab('flows')}
          style={{ fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}
        >
          <Icon name="fork" size={14} />
          <span>Conversational Flow Questionnaires</span>
          <span className="nav-badge" style={{ backgroundColor: 'var(--color-primary-muted)', color: 'var(--color-primary)', fontSize: '10px', padding: '1px 6px' }}>
            INTERACTIVE
          </span>
        </button>

        <button
          type="button"
          className={`btn ${activeTab === 'whatsapp_flows' ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setActiveTab('whatsapp_flows')}
          style={{ fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}
        >
          <Icon name="document" size={14} />
          <span>WhatsApp Flow Submissions</span>
          <span className="nav-badge" style={{ backgroundColor: 'var(--color-info-muted)', color: 'var(--color-info)', fontSize: '10px', padding: '1px 6px' }}>
            NFM FORMS
          </span>
        </button>
      </div>

      {activeTab === 'flows' || activeTab === 'whatsapp_flows' ? (
        <CampaignFlowViewer
          initialCampaignId={focusedCampaignId}
          initialViewMode={activeTab === 'whatsapp_flows' ? 'whatsapp_flows' : 'conversational'}
          onCampaignFilterChange={(id) => setFocusedCampaignId(id === 'all' ? undefined : id)}
        />
      ) : loading ? (
        <LoadingState message="Fetching campaign metrics and contact target lists..." />
      ) : error ? (
        <ErrorAlert message={error} onRetry={loadData} title="Campaign Service Error" />
      ) : (
        <div style={{ animation: 'slideUp 0.35s ease' }}>
          {/* Analytics Summary widgets */}
          <div className="stat-grid">
            <div className="stat-card stat-blue card-hover">
              <div className="stat-card-label">Total Transmitted</div>
              <div className="stat-card-value">{stats.totalSent}</div>
            </div>
            <div className="stat-card stat-green card-hover">
              <div className="stat-card-label">Delivered SLA</div>
              <div className="stat-card-value">{stats.delivered}</div>
            </div>
            <div className="stat-card stat-cyan card-hover">
              <div className="stat-card-label">Read (Opened)</div>
              <div className="stat-card-value">{stats.read}</div>
            </div>
            <div className="stat-card stat-orange card-hover">
              <div className="stat-card-label">Failed Dispatches</div>
              <div className="stat-card-value">{stats.failed}</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 'var(--space-8)', alignItems: 'start' }}>
            {/* Wizard Form */}
            <div className="section-card">
              <h2 className="section-title" style={{ fontSize: 'var(--text-xl)' }}>
                <Icon name="plane" className="section-title-icon" />
                <span>Launch Broadcast Campaign</span>
              </h2>

              <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-4)' }}>
                  <div className="form-group">
                    <label className="form-label-styled">Meta WABA Template</label>
                    <select
                      className="form-select"
                      value={templateName}
                      onChange={(e) => {
                        const name = e.target.value;
                        setTemplateName(name);
                        const found = wabaTemplates.find((t) => t.name === name);
                        if (found?.language) {
                          setLanguageCode(found.language);
                        }
                      }}
                      required
                    >
                      <option value="">-- Select WABA Template --</option>
                      {wabaTemplates.map((tpl) => (
                        <option key={tpl.id || tpl.name} value={tpl.name}>
                          {tpl.name} ({tpl.language || 'original'})
                        </option>
                      ))}
                    </select>
                    {wabaTemplates.length === 0 && (
                      <div style={{ fontSize: '11px', color: 'var(--color-warning)', marginTop: '4px' }}>
                        No registered Meta templates found. Please create one in WhatsApp Templates.
                      </div>
                    )}
                  </div>

                  <div className="form-group">
                    <label className="form-label-styled">Original Language</label>
                    <input
                      type="text"
                      className="form-input-styled"
                      value={languageCode || 'en_US'}
                      readOnly
                      style={{ backgroundColor: 'var(--color-surface-secondary)', cursor: 'not-allowed' }}
                    />
                  </div>
                </div>

                {/* Dynamic Template Parameters (Variables & Media) */}
                {selectedTemplateObj && (
                  <div
                    style={{
                      backgroundColor: 'var(--color-surface-secondary)',
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-lg)',
                      padding: 'var(--space-4)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 'var(--space-3)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700, color: 'var(--color-primary)' }}>
                      <Icon name="sliders" size={14} />
                      <span>Template Customization & Dynamic Variables</span>
                    </div>

                    {/* Header Media URL if required */}
                    {['IMAGE', 'DOCUMENT', 'VIDEO'].includes(headerFormat) && (
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label-styled">
                          Header {headerFormat} URL <span style={{ color: 'var(--color-error)' }}>*</span>
                        </label>
                        <input
                          type="url"
                          className="form-input-styled"
                          placeholder={`https://example.com/media.${headerFormat === 'IMAGE' ? 'jpg' : 'pdf'}`}
                          value={headerUrl}
                          onChange={(e) => setHeaderUrl(e.target.value)}
                          required
                        />
                        <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>
                          Meta Cloud API requires a publicly accessible HTTPS link for template header media.
                        </div>
                      </div>
                    )}

                    {/* Body Variables {{1}}, {{2}}, etc. */}
                    {templateVariables.length > 0 ? (
                      <div style={{ display: 'grid', gridTemplateColumns: templateVariables.length > 1 ? '1fr 1fr' : '1fr', gap: 'var(--space-3)' }}>
                        {templateVariables.map((varTag, idx) => (
                          <div className="form-group" key={varTag} style={{ marginBottom: 0 }}>
                            <label className="form-label-styled">
                              Variable {varTag} {idx === 0 ? '(Recipient Name)' : ''}
                            </label>
                            <input
                              type="text"
                              className="form-input-styled"
                              placeholder={idx === 0 ? '{{name}} (Replaced with contact name)' : `Value for ${varTag}`}
                              value={bodyParams[varTag] !== undefined ? bodyParams[varTag] : (idx === 0 ? '{{name}}' : '')}
                              onChange={(e) =>
                                setBodyParams({
                                  ...bodyParams,
                                  [varTag]: e.target.value,
                                })
                              }
                            />
                            <div style={{ fontSize: '10.5px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>
                              Tip: Use <code>&#123;&#123;name&#125;&#125;</code> for contact's name or <code>&#123;&#123;phone&#125;&#125;</code> for phone.
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      !['IMAGE', 'DOCUMENT', 'VIDEO'].includes(headerFormat) && (
                        <div style={{ fontSize: '11.5px', color: 'var(--color-foreground-muted)' }}>
                          This template does not require dynamic parameters. It will be sent with its approved text.
                        </div>
                      )
                    )}

                    {/* Live WhatsApp Preview */}
                    <div
                      style={{
                        marginTop: '4px',
                        backgroundColor: 'var(--color-surface)',
                        borderRadius: 'var(--radius-md)',
                        padding: '10px 14px',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <div style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-foreground-secondary)', marginBottom: '4px' }}>
                        Live Message Card Preview:
                      </div>
                      {headerUrl && ['IMAGE', 'DOCUMENT', 'VIDEO'].includes(headerFormat) && (
                        <img
                          src={headerUrl}
                          alt="Header media preview"
                          style={{ width: '100%', maxHeight: '140px', objectFit: 'cover', borderRadius: '4px', marginBottom: '6px' }}
                        />
                      )}
                      <div style={{ fontSize: '12.5px', whiteSpace: 'pre-wrap', color: 'var(--color-foreground)' }}>
                        {(() => {
                          let text = bodyText;
                          templateVariables.forEach((v) => {
                            const val = bodyParams[v] !== undefined ? bodyParams[v] : (v === '{{1}}' ? '{{name}}' : v);
                            text = text.replace(
                              new RegExp(v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'),
                              val ? `[${val}]` : v
                            );
                          });
                          return text;
                        })()}
                      </div>
                      {footerText && (
                        <div style={{ fontSize: '10.5px', color: 'var(--color-foreground-muted)', marginTop: '4px' }}>
                          {footerText}
                        </div>
                      )}
                    </div>
                  </div>
                )}


                {/* Dispatch Schedule Timing */}
                <div style={{
                  backgroundColor: 'var(--color-surface-secondary)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-lg)',
                  padding: 'var(--space-4)',
                }}>
                  <label className="form-label-styled" style={{ display: 'block', marginBottom: 'var(--space-3)' }}>Dispatch Schedule</label>
                  <div style={{ display: 'flex', gap: 'var(--space-5)', marginBottom: dispatchType === 'scheduled' ? 'var(--space-4)' : '0' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-sm)', cursor: 'pointer', fontWeight: 600 }}>
                      <input type="radio" name="dispatchType" checked={dispatchType === 'instant'} onChange={() => setDispatchType('instant')} />
                      <span>Send Immediately</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-sm)', cursor: 'pointer', fontWeight: 600 }}>
                      <input type="radio" name="dispatchType" checked={dispatchType === 'scheduled'} onChange={() => setDispatchType('scheduled')} />
                      <span>Schedule for Future Date</span>
                    </label>
                  </div>

                  {dispatchType === 'scheduled' && (
                    <input
                      type="datetime-local"
                      className="form-input-styled"
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      required
                    />
                  )}
                </div>

                {/* Target Contacts Selection table */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-3)' }}>
                    <label className="form-label-styled">Target Contacts ({selectedContactIds.length} selected)</label>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={handleSelectAll}>
                      {selectedContactIds.length === contacts.length ? 'Deselect All' : 'Select All Eligible'}
                    </button>
                  </div>

                  {contacts.length === 0 ? (
                    <EmptyState
                      title="No Eligible Contacts"
                      description="No contacts with active DPDP opt-in consent found in database. Add contacts to launch broadcasts."
                      icon="users"
                    />
                  ) : (
                    <div style={{
                      maxHeight: '220px',
                      overflowY: 'auto',
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-md)',
                      backgroundColor: 'var(--color-surface)',
                    }}>
                      {contacts.map((contact) => (
                        <div
                          key={contact._id}
                          onClick={() => handleSelectContact(contact._id)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 'var(--space-3)',
                            padding: 'var(--space-3) var(--space-4)',
                            borderBottom: '1px solid var(--color-border)',
                            cursor: 'pointer',
                            backgroundColor: selectedContactIds.includes(contact._id) ? 'var(--color-primary-muted)' : 'transparent',
                            transition: 'background-color var(--transition-fast)',
                          }}
                        >
                          <input
                            type="checkbox"
                            className="form-checkbox"
                            checked={selectedContactIds.includes(contact._id)}
                            onChange={() => {}}
                          />
                          <div style={{ display: 'flex', flexDirection: 'column' }}>
                            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-foreground)' }}>{contact.name}</span>
                            <span className="text-muted" style={{ fontSize: 'var(--text-xs)', fontFamily: 'var(--font-mono)' }}>{contact.phone}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  className="btn btn-primary btn-lg"
                  style={{ width: '100%', justifyContent: 'center' }}
                  disabled={selectedContactIds.length === 0}
                >
                  <Icon name="plane" size={16} />
                  <span>{dispatchType === 'scheduled' ? 'Schedule Broadcast Dispatch' : 'Queue Immediate Campaign Broadcast'}</span>
                </button>
              </form>

              {statusMessage && (
                <div className="status-message status-message-info" style={{ marginTop: 'var(--space-4)', marginBottom: 0 }}>
                  <Icon name="check" size={14} />
                  <span>{statusMessage}</span>
                </div>
              )}
            </div>

            {/* Info panel */}
            <div className="section-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <h3 className="section-title" style={{ fontSize: 'var(--text-md)', marginBottom: 0 }}>
                <Icon name="fork" className="section-title-icon" />
                <span>Rate-Limit Safe Queue</span>
              </h3>
              <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', lineHeight: 'var(--leading-relaxed)', margin: 0 }}>
                NotifyIQ uses <strong>BullMQ Redis</strong> queues to rate limit campaign broadcasts, making sure we don't exceed the Meta developer API threshold of <strong>80 messages/second</strong> per active phone sender node.
              </p>
              {webhooks.length > 0 && (
                <>
                  <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)', margin: 0 }} />
                  <div>
                    <h4 style={{ margin: '0 0 6px', fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--color-foreground)' }}>
                      Target Webhook Apps ({selectedWebhookIds.length})
                    </h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '140px', overflowY: 'auto' }}>
                      {webhooks.map((wh) => {
                        const whId = wh._id || wh.id || '';
                        return (
                          <label key={whId} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={selectedWebhookIds.includes(whId)}
                              onChange={() =>
                                setSelectedWebhookIds((prev) =>
                                  prev.includes(whId) ? prev.filter((id) => id !== whId) : [...prev, whId],
                                )
                              }
                            />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {wh.description}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
              <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)', margin: 0 }} />
              <h4 style={{ margin: 0, fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--color-foreground)' }}>Eligible Contacts Only</h4>
              <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', lineHeight: 'var(--leading-relaxed)', margin: 0 }}>
                In compliance with the <strong>DPDP Act Section 11</strong>, contacts who have explicitly opted out or requested deletion are automatically omitted from target broadcasts.
              </p>
            </div>
          </div>

          {/* Recent Campaigns: Flow Execution & Multi-App Webhook Transmission Status */}
          {campaigns.length > 0 && (
            <div className="section-card" style={{ marginTop: 'var(--space-6)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                <h2 className="section-title" style={{ fontSize: 'var(--text-lg)', margin: 0 }}>
                  <Icon name="webhook" className="section-title-icon" />
                  <span>Campaigns, Flow Executions &amp; Multi-App Webhook Status</span>
                </h2>
                <span style={{ fontSize: '12px', color: 'var(--color-foreground-muted)' }}>
                  Latest {campaigns.length} campaigns
                </span>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-foreground-muted)', fontSize: '11px', textTransform: 'uppercase' }}>
                      <th style={{ padding: '10px 12px' }}>Campaign</th>
                      <th style={{ padding: '10px 12px' }}>Mode &amp; Source</th>
                      <th style={{ padding: '10px 12px' }}>Status</th>
                      <th style={{ padding: '10px 12px' }}>Progress</th>
                      <th style={{ padding: '10px 12px' }}>Multi-App Webhooks</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>Inspect</th>
                    </tr>
                  </thead>
                  <tbody>
                    {campaigns.map((cmp) => {
                      const whSummary = cmp.webhookDeliverySummary;
                      const attachedApps = (cmp.targetWebhookIds?.length || 0) + (cmp.externalWebhookUrls?.length || 0);
                      return (
                        <tr key={cmp._id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                          <td style={{ padding: '12px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                            <div>{cmp.name}</div>
                            {cmp.flowId && (
                              <div style={{ fontSize: '11px', color: 'var(--color-info)', fontFamily: 'monospace', marginTop: '2px' }}>
                                Flow: {String(cmp.flowId).slice(0, 10)}...
                              </div>
                            )}
                            {cmp.whatsappFlowId && (
                              <div style={{ fontSize: '11px', color: 'var(--color-primary)', fontFamily: 'monospace', marginTop: '2px' }}>
                                WA Flow: {String(cmp.whatsappFlowId).slice(0, 10)}... ({cmp.whatsappFlowDispatchType || 'interactive'})
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '12px' }}>
                            <span
                              className="badge badge-neutral"
                              style={{
                                fontSize: '11px',
                                marginRight: '6px',
                                ...(cmp.campaignMode === 'whatsapp_flow'
                                  ? { backgroundColor: 'var(--color-info-muted)', color: 'var(--color-info)' }
                                  : {}),
                              }}
                            >
                              {cmp.campaignMode}
                            </span>
                            {cmp.triggeredBy === 'api_key' && (
                              <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--color-primary)', backgroundColor: 'var(--color-primary-muted)', padding: '2px 6px', borderRadius: '4px' }}>
                                API KEY
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '12px' }}>
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 700,
                                textTransform: 'uppercase',
                                color:
                                  cmp.status === 'completed'
                                    ? 'var(--color-success)'
                                    : cmp.status === 'failed' || cmp.status === 'cancelled'
                                    ? 'var(--color-error)'
                                    : 'var(--color-primary)',
                              }}
                            >
                              {cmp.status}
                            </span>
                          </td>
                          <td style={{ padding: '12px', fontSize: '12px', color: 'var(--color-foreground-secondary)' }}>
                            {cmp.sentCount || 0}/{cmp.totalTargeted || 0} sent
                            {cmp.campaignMode === 'conversational_flow' && (
                              <span> • {cmp.flowCompletedCount || 0} completed</span>
                            )}
                            {cmp.campaignMode === 'whatsapp_flow' && (
                              <span> • {cmp.flowSubmissionCount ?? cmp.flowSubmissionSummary?.submissionsCount ?? 0} submitted</span>
                            )}
                          </td>
                          <td style={{ padding: '12px', fontSize: '12px' }}>
                            {whSummary && whSummary.totalDispatched > 0 ? (
                              <div>
                                <span style={{ fontWeight: 700, color: whSummary.totalFailed > 0 ? 'var(--color-warning)' : 'var(--color-success)' }}>
                                  {whSummary.totalSuccess}/{whSummary.totalDispatched} delivered
                                </span>
                                {whSummary.lastEvent && (
                                  <div style={{ fontSize: '10.5px', fontFamily: 'monospace', color: 'var(--color-foreground-muted)' }}>
                                    Last: {whSummary.lastEvent}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span style={{ color: 'var(--color-foreground-muted)', fontSize: '11.5px' }}>
                                {attachedApps > 0 ? `${attachedApps} app(s) attached` : 'Workspace defaults'}
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '12px', textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: '6px', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                              {(['scheduled', 'processing', 'paused'].includes(cmp.status) ||
                                (cmp.campaignMode === 'conversational_flow' && cmp.status === 'completed')) && (
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm btn-icon"
                                  disabled={cancellingCampaignId === cmp._id}
                                  onClick={() => handleCancelCampaign(cmp)}
                                  title="Cancel campaign & stop active sessions"
                                  aria-label="Cancel campaign & stop active sessions"
                                >
                                  <Icon name={cancellingCampaignId === cmp._id ? 'spinner' : 'ban'} size={14} className={cancellingCampaignId === cmp._id ? 'spin' : undefined} />
                                </button>
                              )}
                              {cmp.campaignMode === 'whatsapp_flow' || cmp.whatsappFlowId ? (
                                <div style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm btn-icon"
                                    onClick={() => {
                                      setFocusedCampaignId(cmp._id);
                                      setActiveTab('whatsapp_flows');
                                      window.scrollTo({ top: 0, behavior: 'smooth' });
                                    }}
                                    title="View Form Submissions"
                                    aria-label="View Form Submissions"
                                  >
                                    <Icon name="eye" size={14} />
                                  </button>
                                  <Link
                                    to="/flows/whatsapp"
                                    className="btn btn-ghost btn-sm btn-icon"
                                    title="Open WhatsApp Flows Studio"
                                    aria-label="Open WhatsApp Flows Studio"
                                  >
                                    <Icon name="external-link" size={14} />
                                  </Link>
                                </div>
                              ) : cmp.campaignMode === 'conversational_flow' || cmp.flowId ? (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm btn-icon"
                                  onClick={() => {
                                    setFocusedCampaignId(cmp._id);
                                    setActiveTab('flows');
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                  }}
                                  title="View Flow Sessions"
                                  aria-label="View Flow Sessions"
                                >
                                  <Icon name="eye" size={14} />
                                </button>
                              ) : (
                                <span style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>Broadcast</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create Campaign Modal */}
      <CreateCampaignModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSuccess={() => {
          loadData();
          setActiveTab('flows');
        }}
        templates={wabaTemplates}
        contacts={contacts}
      />
    </div>
  );
}
