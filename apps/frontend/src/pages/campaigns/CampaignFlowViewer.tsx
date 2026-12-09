import { useEffect, useState } from 'react';
import { apiClient } from '../../lib/api/apiClient';
import { Icon } from '../../components/ui/Icon';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorAlert } from '../../components/ui/ErrorAlert';

export interface SessionWebhookDelivery {
  event: string;
  target: string;
  webhookId?: string;
  webhookName?: string;
  status: 'success' | 'failed';
  statusCode?: number | null;
  latencyMs?: number | null;
  error?: string | null;
  at: string;
}

export interface CampaignFlowSessionItem {
  _id: string;
  campaignId: string;
  campaignName?: string;
  flowId?: string | null;
  contactPhone: string;
  contactName?: string;
  currentStepId: string;
  status: 'active' | 'completed' | 'timed_out' | 'cancelled';
  collectedAnswers: Record<string, { stepId: string; questionSnippet?: string; answer: string; answeredAt: string }>;
  externalContext?: Record<string, any>;
  apiContext?: Record<string, any>;
  stepHistory: Array<{
    stepId: string;
    templateName: string;
    wamid?: string;
    sentAt: string;
    answeredAt?: string;
    answerGiven?: string;
  }>;
  webhookDeliveries?: SessionWebhookDelivery[];
  lastActivityAt: string;
  expiresAt?: string;
  createdAt: string;
}

interface CampaignOption {
  _id: string;
  name: string;
  campaignMode: string;
  flowId?: string | null;
}

const STATUS_COLORS: Record<string, { bg: string; color: string; border: string }> = {
  active: { bg: 'var(--color-success-muted)', color: 'var(--color-success)', border: 'rgba(16, 185, 129, 0.3)' },
  completed: { bg: 'var(--color-primary-muted)', color: 'var(--color-primary)', border: 'rgba(99, 102, 241, 0.3)' },
  timed_out: { bg: 'var(--color-warning-muted)', color: 'var(--color-warning)', border: 'rgba(245, 158, 11, 0.3)' },
  cancelled: { bg: 'var(--color-error-muted)', color: 'var(--color-error)', border: 'rgba(239, 68, 68, 0.3)' },
};

function formatContextValue(val: unknown): string {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

export default function CampaignFlowViewer({
  initialCampaignId,
  onCampaignFilterChange,
}: {
  initialCampaignId?: string;
  onCampaignFilterChange?: (campaignId: string) => void;
} = {}) {
  const [sessions, setSessions] = useState<CampaignFlowSessionItem[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignOption[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(initialCampaignId || 'all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedSession, setSelectedSession] = useState<CampaignFlowSessionItem | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchPhone, setSearchPhone] = useState('');
  const [showRawContextJson, setShowRawContextJson] = useState(false);
  const [deliveryFilter, setDeliveryFilter] = useState<'all' | 'success' | 'failed'>('all');

  useEffect(() => {
    if (initialCampaignId) {
      setSelectedCampaignId(initialCampaignId);
    }
  }, [initialCampaignId]);

  const handleSelectCampaign = (campaignId: string) => {
    setSelectedCampaignId(campaignId);
    onCampaignFilterChange?.(campaignId);
  };

  const fetchSessions = async (campaignFilter = selectedCampaignId) => {
    setLoading(true);
    setError(null);
    try {
      const sessionUrl =
        campaignFilter && campaignFilter !== 'all'
          ? `/api/messages/campaigns/${campaignFilter}/sessions`
          : '/api/messages/campaigns/sessions';
      const [sessRes, cmpRes] = await Promise.all([
        apiClient.get<{ data?: CampaignFlowSessionItem[]; sessions?: CampaignFlowSessionItem[] }>(sessionUrl),
        apiClient.get<{ data?: CampaignOption[] }>('/api/messages/campaigns?limit=50').catch(() => ({ data: [] })),
      ]);
      const data = sessRes.data || sessRes.sessions || [];
      setSessions(data);
      if (cmpRes.data) {
        setCampaigns(cmpRes.data.filter((c) => c.campaignMode === 'conversational_flow' || c.flowId));
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load campaign flow sessions.');
      setSessions([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSessions(selectedCampaignId);
  }, [selectedCampaignId]);

  const filteredSessions = sessions.filter((s) => {
    const matchStatus = filterStatus === 'all' || s.status === filterStatus;
    const matchPhone =
      !searchPhone ||
      s.contactPhone.includes(searchPhone) ||
      (s.contactName && s.contactName.toLowerCase().includes(searchPhone.toLowerCase())) ||
      (s.campaignName && s.campaignName.toLowerCase().includes(searchPhone.toLowerCase()));
    return matchStatus && matchPhone;
  });

  const activeCount = sessions.filter((s) => s.status === 'active').length;
  const completedCount = sessions.filter((s) => s.status === 'completed').length;
  const timedOutCount = sessions.filter((s) => s.status === 'timed_out').length;
  const totalWebhookSuccess = sessions.reduce(
    (sum, s) => sum + (s.webhookDeliveries?.filter((d) => d.status === 'success').length || 0),
    0,
  );
  const totalWebhookFailed = sessions.reduce(
    (sum, s) => sum + (s.webhookDeliveries?.filter((d) => d.status === 'failed').length || 0),
    0,
  );

  const selectedCampaignMeta = campaigns.find((c) => c._id === selectedCampaignId);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Metrics Row */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: '14px',
        }}
      >
        <div className="card" style={{ padding: '16px 18px', borderRadius: '12px', border: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
            Active Flow Sessions
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--color-success)', marginTop: '4px' }}>{activeCount}</div>
        </div>

        <div className="card" style={{ padding: '16px 18px', borderRadius: '12px', border: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
            Completed Questionnaires
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--color-primary)', marginTop: '4px' }}>{completedCount}</div>
        </div>

        <div className="card" style={{ padding: '16px 18px', borderRadius: '12px', border: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
            Timed Out
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--color-warning)', marginTop: '4px' }}>{timedOutCount}</div>
        </div>

        <div className="card" style={{ padding: '16px 18px', borderRadius: '12px', border: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
            Total Flow Participants
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--color-foreground)', marginTop: '4px' }}>{sessions.length}</div>
        </div>

        <div className="card" style={{ padding: '16px 18px', borderRadius: '12px', border: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
            Multi-App Webhook Deliveries
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '4px' }}>
            <span style={{ fontSize: '24px', fontWeight: 800, color: 'var(--color-info)' }}>{totalWebhookSuccess}</span>
            <span style={{ fontSize: '12px', color: totalWebhookFailed > 0 ? 'var(--color-error)' : 'var(--color-foreground-muted)', fontWeight: 600 }}>
              ok {totalWebhookFailed > 0 ? `• ${totalWebhookFailed} failed` : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Active Campaign Deep-Link Banner */}
      {selectedCampaignId !== 'all' && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            padding: '10px 14px',
            borderRadius: '10px',
            backgroundColor: 'var(--color-primary-muted)',
            border: '1px solid var(--color-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--color-foreground)' }}>
            <Icon name="filter" size={14} style={{ color: 'var(--color-primary)' }} />
            <span>
              Filtered by campaign:{' '}
              <strong>{selectedCampaignMeta?.name || sessions[0]?.campaignName || selectedCampaignId}</strong>
            </span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => handleSelectCampaign('all')}
            style={{ fontSize: '12px' }}
          >
            <Icon name="close" size={12} />
            <span>Show All Campaigns</span>
          </button>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div
        className="card"
        style={{
          padding: '12px 16px',
          borderRadius: '10px',
          border: '1px solid var(--color-border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: '220px' }}>
          <Icon name="search" size={15} style={{ color: 'var(--color-foreground-muted)' }} />
          <input
            type="text"
            className="input"
            placeholder="Search participant by phone, name, or campaign..."
            value={searchPhone}
            onChange={(e) => setSearchPhone(e.target.value)}
            style={{ width: '100%', maxWidth: '320px', height: '34px' }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {campaigns.length > 0 && (
            <select
              className="input"
              value={selectedCampaignId}
              onChange={(e) => handleSelectCampaign(e.target.value)}
              style={{ height: '34px', padding: '0 10px', fontSize: '12px', maxWidth: '220px' }}
            >
              <option value="all">All Flow Campaigns</option>
              {campaigns.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          <span style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', fontWeight: 600 }}>Status:</span>
          <select
            className="input"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            style={{ height: '34px', padding: '0 10px', fontSize: '12px' }}
          >
            <option value="all">All Sessions ({sessions.length})</option>
            <option value="active">Active</option>
            <option value="completed">Completed</option>
            <option value="timed_out">Timed Out</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => fetchSessions(selectedCampaignId)} style={{ height: '34px' }}>
            <Icon name="refresh" size={13} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && <ErrorAlert message={error} onRetry={() => fetchSessions(selectedCampaignId)} />}

      {/* Sessions Table */}
      {loading ? (
        <LoadingState message="Loading conversational campaign sessions..." />
      ) : filteredSessions.length === 0 ? (
        <div className="card" style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--color-foreground-muted)', borderRadius: '12px' }}>
          <Icon name="fork" size={28} style={{ opacity: 0.4, marginBottom: '8px' }} />
          <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-foreground)' }}>No conversational sessions found</div>
          <div style={{ fontSize: '12px', marginTop: '4px' }}>
            {selectedCampaignId !== 'all'
              ? 'This campaign has no recorded flow sessions matching your filters yet.'
              : 'Launch a Conversational Flow campaign to begin collecting questionnaire answers.'}
          </div>
        </div>
      ) : (
        <div className="card" style={{ borderRadius: '12px', border: '1px solid var(--color-border)', overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ backgroundColor: 'var(--color-surface-secondary)', borderBottom: '1px solid var(--color-border)' }}>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Recipient</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Campaign / Flow</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Current Step</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Progress &amp; Context</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Webhooks</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Session Status</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Last Activity</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase', textAlign: 'right' }}>Details</th>
                </tr>
              </thead>
              <tbody>
                {filteredSessions.map((session) => {
                  const statusStyle = STATUS_COLORS[session.status] || STATUS_COLORS.active;
                  const answersCount = Object.keys(session.collectedAnswers || {}).length;
                  const stepsCount = session.stepHistory?.length || 0;
                  const hasApiContext = Boolean(session.apiContext && Object.keys(session.apiContext).length > 0);
                  const hasExtContext = Boolean(session.externalContext && Object.keys(session.externalContext).length > 0);
                  const whDeliveries = session.webhookDeliveries || [];
                  const whOk = whDeliveries.filter((d) => d.status === 'success').length;
                  const whFail = whDeliveries.filter((d) => d.status === 'failed').length;

                  return (
                    <tr key={session._id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                      <td style={{ padding: '14px 18px' }}>
                        <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--color-foreground)' }}>
                          {session.contactName || 'Unnamed Contact'}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', marginTop: '2px', fontFamily: 'monospace' }}>
                          {session.contactPhone}
                        </div>
                      </td>

                      <td style={{ padding: '14px 18px' }}>
                        <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--color-foreground)' }}>
                          {session.campaignName || 'Campaign Flow'}
                        </div>
                        {session.flowId && (
                          <div style={{ fontSize: '10.5px', color: 'var(--color-info)', fontFamily: 'monospace', marginTop: '2px' }}>
                            Flow: {session.flowId.slice(0, 10)}...
                          </div>
                        )}
                      </td>

                      <td style={{ padding: '14px 18px' }}>
                        <span
                          style={{
                            fontFamily: 'monospace',
                            fontSize: '11px',
                            padding: '3px 6px',
                            backgroundColor: 'var(--color-surface-secondary)',
                            border: '1px solid var(--color-border)',
                            borderRadius: '4px',
                            color: 'var(--color-foreground-secondary)',
                          }}
                        >
                          {session.currentStepId}
                        </span>
                      </td>

                      <td style={{ padding: '14px 18px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                            {stepsCount} {stepsCount === 1 ? 'step' : 'steps'} • {answersCount} {answersCount === 1 ? 'answer' : 'answers'}
                          </span>
                          {hasApiContext && (
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: '4px',
                                backgroundColor: 'var(--color-info-muted)',
                                color: 'var(--color-info)',
                              }}
                            >
                              API
                            </span>
                          )}
                          {hasExtContext && (
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: '4px',
                                backgroundColor: 'var(--color-primary-muted)',
                                color: 'var(--color-primary)',
                              }}
                            >
                              VARS
                            </span>
                          )}
                        </div>
                      </td>

                      <td style={{ padding: '14px 18px' }}>
                        {whDeliveries.length === 0 ? (
                          <span style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>—</span>
                        ) : (
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '2px 7px',
                              borderRadius: '6px',
                              backgroundColor: whFail > 0 ? 'var(--color-error-muted)' : 'var(--color-success-muted)',
                              color: whFail > 0 ? 'var(--color-error)' : 'var(--color-success)',
                            }}
                          >
                            {whOk}/{whDeliveries.length} delivered
                          </span>
                        )}
                      </td>

                      <td style={{ padding: '14px 18px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '3px 8px',
                            borderRadius: 'var(--radius-full)',
                            backgroundColor: statusStyle.bg,
                            color: statusStyle.color,
                            border: `1px solid ${statusStyle.border}`,
                            fontSize: '11px',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                          }}
                        >
                          {session.status}
                        </span>
                      </td>

                      <td style={{ padding: '14px 18px', fontSize: '12px', color: 'var(--color-foreground-secondary)' }}>
                        {new Date(session.lastActivityAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </td>

                      <td style={{ padding: '14px 18px', textAlign: 'right' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setShowRawContextJson(false);
                            setDeliveryFilter('all');
                            setSelectedSession(session);
                          }}
                          style={{ fontSize: '12px', padding: '4px 10px' }}
                        >
                          <Icon name="eye" size={13} />
                          <span>Inspect</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Rich Session Execution & Delivery Inspector Modal */}
      {selectedSession && (
        <div className="modal-overlay" onClick={() => setSelectedSession(null)}>
          <div
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '780px',
              maxHeight: '90vh',
              overflowY: 'auto',
              width: '100%',
              borderRadius: '16px',
              padding: '24px',
              backgroundColor: 'var(--color-surface)',
              color: 'var(--color-foreground)',
              border: '1px solid var(--color-border)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '18px', gap: '12px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: 'var(--color-foreground)' }}>
                    Flow Execution &amp; Delivery Inspector
                  </h3>
                  {(() => {
                    const st = STATUS_COLORS[selectedSession.status] || STATUS_COLORS.active;
                    return (
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: 'var(--radius-full)',
                          backgroundColor: st.bg,
                          color: st.color,
                          border: `1px solid ${st.border}`,
                          fontSize: '10.5px',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                        }}
                      >
                        {selectedSession.status}
                      </span>
                    );
                  })()}
                </div>
                <div style={{ fontSize: '13px', color: 'var(--color-foreground-muted)', marginTop: '4px' }}>
                  {selectedSession.contactName || 'Contact'} ({selectedSession.contactPhone}) • {selectedSession.campaignName || 'Campaign Flow'}
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedSession(null)} aria-label="Close modal">
                <Icon name="close" size={18} />
              </button>
            </div>

            {/* Step-by-Step Timeline */}
            {selectedSession.stepHistory && selectedSession.stepHistory.length > 0 && (
              <div style={{ marginBottom: '20px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase', marginBottom: '10px' }}>
                  Step Timeline ({selectedSession.stepHistory.length})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', borderLeft: '2px solid var(--color-border)', paddingLeft: '14px', marginLeft: '6px' }}>
                  {selectedSession.stepHistory.map((item, idx) => (
                    <div
                      key={`${item.stepId}-${idx}`}
                      style={{
                        padding: '10px 14px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--color-surface-secondary)',
                        border: '1px solid var(--color-border)',
                        position: 'relative',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--color-primary)' }}>
                            Step {idx + 1}: {item.stepId}
                          </span>
                          <span style={{ fontSize: '11px', fontFamily: 'monospace', color: 'var(--color-foreground-muted)' }}>
                            ({item.templateName})
                          </span>
                        </div>
                        <span style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                          Sent {new Date(item.sentAt).toLocaleString()}
                        </span>
                      </div>
                      {item.answerGiven && (
                        <div
                          style={{
                            marginTop: '8px',
                            padding: '6px 10px',
                            borderRadius: '6px',
                            backgroundColor: 'var(--color-success-muted)',
                            color: 'var(--color-success)',
                            fontSize: '12px',
                            fontWeight: 600,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                          }}
                        >
                          <span>Customer Reply: &quot;{item.answerGiven}&quot;</span>
                          {item.answeredAt && (
                            <span style={{ fontSize: '10.5px', opacity: 0.85 }}>
                              {new Date(item.answeredAt).toLocaleTimeString()}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Collected Responses */}
            <div style={{ marginBottom: '20px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase', marginBottom: '8px' }}>
                Collected Answers ({Object.keys(selectedSession.collectedAnswers || {}).length})
              </div>
              {Object.keys(selectedSession.collectedAnswers || {}).length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)' }}>
                  No responses collected yet.
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '8px' }}>
                  {Object.entries(selectedSession.collectedAnswers || {}).map(([stepKey, answerData]) => (
                    <div
                      key={stepKey}
                      style={{
                        padding: '12px 14px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--color-surface-secondary)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-primary)', fontFamily: 'monospace' }}>
                          {stepKey}
                        </span>
                        <span style={{ fontSize: '10.5px', color: 'var(--color-foreground-muted)' }}>
                          {new Date(answerData.answeredAt).toLocaleString()}
                        </span>
                      </div>
                      {answerData.questionSnippet && (
                        <div style={{ fontSize: '12px', color: 'var(--color-foreground-secondary)', marginTop: '4px' }}>
                          Q: {answerData.questionSnippet}
                        </div>
                      )}
                      <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-foreground)', marginTop: '4px' }}>
                        A: &quot;{answerData.answer}&quot;
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* External Trigger Context & API Context */}
            {((selectedSession.apiContext && Object.keys(selectedSession.apiContext).length > 0) ||
              (selectedSession.externalContext && Object.keys(selectedSession.externalContext).length > 0)) && (
              <div style={{ marginBottom: '20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>
                    Session Variables &amp; API Enrichment Context
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowRawContextJson((prev) => !prev)}
                    style={{ fontSize: '11px', padding: '2px 8px' }}
                  >
                    {showRawContextJson ? 'Key-Value View' : 'Raw JSON'}
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '10px' }}>
                  {selectedSession.externalContext && Object.keys(selectedSession.externalContext).length > 0 && (
                    <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-primary)', textTransform: 'uppercase', marginBottom: '8px' }}>
                        External Context (&#123;&#123;vars.*&#125;&#125;)
                      </div>
                      {showRawContextJson ? (
                        <pre style={{ margin: 0, fontSize: '11px', fontFamily: 'monospace', whiteSpace: 'pre-wrap', color: 'var(--color-foreground)' }}>
                          {JSON.stringify(selectedSession.externalContext, null, 2)}
                        </pre>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {Object.entries(selectedSession.externalContext).map(([k, v]) => (
                            <div
                              key={k}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '8px',
                                padding: '5px 8px',
                                borderRadius: '6px',
                                backgroundColor: 'var(--color-surface)',
                                border: '1px solid var(--color-border)',
                                fontSize: '11.5px',
                              }}
                            >
                              <code style={{ color: 'var(--color-primary)', fontWeight: 700 }}>{k}</code>
                              <span style={{ fontFamily: 'monospace', color: 'var(--color-foreground)', wordBreak: 'break-all', textAlign: 'right' }}>
                                {formatContextValue(v)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {selectedSession.apiContext && Object.keys(selectedSession.apiContext).length > 0 && (
                    <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-info)', textTransform: 'uppercase', marginBottom: '8px' }}>
                        API Lookup Context (&#123;&#123;api.*&#125;&#125;)
                      </div>
                      {showRawContextJson ? (
                        <pre style={{ margin: 0, fontSize: '11px', fontFamily: 'monospace', whiteSpace: 'pre-wrap', color: 'var(--color-foreground)' }}>
                          {JSON.stringify(selectedSession.apiContext, null, 2)}
                        </pre>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {Object.entries(selectedSession.apiContext)
                            .filter(([k]) => k !== 'body')
                            .map(([k, v]) => (
                              <div
                                key={k}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '8px',
                                  padding: '5px 8px',
                                  borderRadius: '6px',
                                  backgroundColor: 'var(--color-surface)',
                                  border: '1px solid var(--color-border)',
                                  fontSize: '11.5px',
                                }}
                              >
                                <code style={{ color: 'var(--color-info)', fontWeight: 700 }}>api.{k}</code>
                                <span style={{ fontFamily: 'monospace', color: 'var(--color-foreground)', wordBreak: 'break-all', textAlign: 'right' }}>
                                  {formatContextValue(v)}
                                </span>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Multi-App Webhook Transmission Log */}
            <div style={{ marginBottom: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>
                  Per-App Webhook Deliveries ({selectedSession.webhookDeliveries?.length || 0})
                </div>
                {(selectedSession.webhookDeliveries?.length || 0) > 0 && (
                  <div style={{ display: 'flex', gap: '4px' }}>
                    {(['all', 'success', 'failed'] as const).map((statusOption) => (
                      <button
                        key={statusOption}
                        type="button"
                        onClick={() => setDeliveryFilter(statusOption)}
                        className={`filter-pill ${deliveryFilter === statusOption ? 'active' : ''}`}
                        style={{
                          fontSize: '11px',
                          padding: '2px 8px',
                          backgroundColor: deliveryFilter === statusOption ? 'var(--color-primary-muted)' : 'var(--color-surface-secondary)',
                          color: deliveryFilter === statusOption ? 'var(--color-primary)' : 'var(--color-foreground-secondary)',
                          border: '1px solid var(--color-border)',
                          borderRadius: '6px',
                          cursor: 'pointer',
                        }}
                      >
                        {statusOption === 'all' ? 'All' : statusOption === 'success' ? '200 OK' : 'Failed'}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {!selectedSession.webhookDeliveries || selectedSession.webhookDeliveries.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--color-surface-secondary)' }}>
                  No outbound webhook deliveries recorded for this session yet.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {selectedSession.webhookDeliveries
                    .filter((d) => deliveryFilter === 'all' || d.status === deliveryFilter)
                    .map((del, idx) => (
                      <div
                        key={`${del.event}-${del.target}-${idx}`}
                        style={{
                          padding: '10px 12px',
                          borderRadius: '8px',
                          backgroundColor: 'var(--color-surface-secondary)',
                          border: '1px solid var(--color-border)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 700,
                                fontFamily: 'monospace',
                                color: 'var(--color-primary)',
                                backgroundColor: 'var(--color-primary-muted)',
                                padding: '2px 6px',
                                borderRadius: '4px',
                              }}
                            >
                              {del.event}
                            </span>
                            {del.webhookName && (
                              <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                                {del.webhookName}
                              </span>
                            )}
                            <span style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                              {new Date(del.at).toLocaleTimeString()}
                            </span>
                          </div>
                          <div
                            style={{
                              fontSize: '11px',
                              fontFamily: 'monospace',
                              color: 'var(--color-foreground-secondary)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              marginTop: '4px',
                            }}
                          >
                            {del.target}
                          </div>
                          {del.error && (
                            <div style={{ fontSize: '11px', color: 'var(--color-error)', marginTop: '3px' }}>
                              Error: {del.error}
                            </div>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                          {del.latencyMs !== undefined && del.latencyMs !== null && (
                            <span style={{ fontSize: '10.5px', fontFamily: 'monospace', color: 'var(--color-foreground-muted)' }}>
                              {del.latencyMs}ms
                            </span>
                          )}
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '3px 9px',
                              borderRadius: '999px',
                              backgroundColor: del.status === 'success' ? 'var(--color-success-muted)' : 'var(--color-error-muted)',
                              color: del.status === 'success' ? 'var(--color-success)' : 'var(--color-error)',
                            }}
                          >
                            {del.status === 'success'
                              ? `${del.statusCode || 200} OK`
                              : `FAILED${del.statusCode ? ` (${del.statusCode})` : ''}`}
                          </span>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setSelectedSession(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
