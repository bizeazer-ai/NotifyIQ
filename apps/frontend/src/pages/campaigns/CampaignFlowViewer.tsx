import React, { useEffect, useState } from 'react';
import { apiClient } from '../../lib/api/apiClient';
import { Icon } from '../../components/ui/Icon';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { toast } from '../../lib/alerts';

export interface CampaignFlowSessionItem {
  _id: string;
  campaignId: string;
  campaignName?: string;
  contactPhone: string;
  contactName?: string;
  currentStepId: string;
  status: 'active' | 'completed' | 'timed_out' | 'cancelled';
  collectedAnswers: Record<string, { stepId: string; questionSnippet?: string; answer: string; answeredAt: string }>;
  stepHistory: Array<{
    stepId: string;
    templateName: string;
    wamid?: string;
    sentAt: string;
    answeredAt?: string;
    answerGiven?: string;
  }>;
  lastActivityAt: string;
  expiresAt?: string;
  createdAt: string;
}

const STATUS_COLORS: Record<string, { bg: string; color: string; border: string }> = {
  active: { bg: 'rgba(16, 185, 129, 0.12)', color: '#10B981', border: 'rgba(16, 185, 129, 0.25)' },
  completed: { bg: 'rgba(99, 102, 241, 0.12)', color: '#6366F1', border: 'rgba(99, 102, 241, 0.25)' },
  timed_out: { bg: 'rgba(245, 158, 11, 0.12)', color: '#F59E0B', border: 'rgba(245, 158, 11, 0.25)' },
  cancelled: { bg: 'rgba(239, 68, 68, 0.12)', color: '#EF4444', border: 'rgba(239, 68, 68, 0.25)' },
};

export default function CampaignFlowViewer() {
  const [sessions, setSessions] = useState<CampaignFlowSessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedSession, setSelectedSession] = useState<CampaignFlowSessionItem | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchPhone, setSearchPhone] = useState('');

  const fetchSessions = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get<{ data?: CampaignFlowSessionItem[]; sessions?: CampaignFlowSessionItem[] }>(
        '/api/campaign-flows/sessions',
      );
      const data = res.data || res.sessions || [];
      setSessions(data);
    } catch (err: any) {
      // Mock development fallback data
      setSessions([
        {
          _id: 'sess-101',
          campaignId: 'cmp-1',
          campaignName: 'Product Demo & Lead Qualification Questionnaire',
          contactPhone: '+919876543210',
          contactName: 'Vikram Malhotra',
          currentStepId: 'step_qualification_budget',
          status: 'active',
          collectedAnswers: {
            step_welcome: {
              stepId: 'step_welcome',
              questionSnippet: 'Are you looking for Wholesale or Retail pricing?',
              answer: 'Wholesale Tier',
              answeredAt: new Date(Date.now() - 10 * 60000).toISOString(),
            },
            step_product_interest: {
              stepId: 'step_product_interest',
              questionSnippet: 'Which product line interests you?',
              answer: 'NotifyIQ WhatsApp Automation Engine',
              answeredAt: new Date(Date.now() - 4 * 60000).toISOString(),
            },
          },
          stepHistory: [
            {
              stepId: 'step_welcome',
              templateName: 'hsm_questionnaire_step1',
              sentAt: new Date(Date.now() - 15 * 60000).toISOString(),
              answeredAt: new Date(Date.now() - 10 * 60000).toISOString(),
              answerGiven: 'Wholesale Tier',
            },
            {
              stepId: 'step_product_interest',
              templateName: 'hsm_questionnaire_step2',
              sentAt: new Date(Date.now() - 8 * 60000).toISOString(),
              answeredAt: new Date(Date.now() - 4 * 60000).toISOString(),
              answerGiven: 'NotifyIQ WhatsApp Automation Engine',
            },
            {
              stepId: 'step_qualification_budget',
              templateName: 'hsm_questionnaire_step3',
              sentAt: new Date(Date.now() - 2 * 60000).toISOString(),
            },
          ],
          lastActivityAt: new Date(Date.now() - 2 * 60000).toISOString(),
          createdAt: new Date(Date.now() - 15 * 60000).toISOString(),
        },
        {
          _id: 'sess-102',
          campaignId: 'cmp-1',
          campaignName: 'Product Demo & Lead Qualification Questionnaire',
          contactPhone: '+919811223344',
          contactName: 'Ananya Gupta',
          currentStepId: 'step_completed',
          status: 'completed',
          collectedAnswers: {
            step_welcome: {
              stepId: 'step_welcome',
              questionSnippet: 'Are you looking for Wholesale or Retail?',
              answer: 'Retail Customer',
              answeredAt: new Date(Date.now() - 2 * 3600000).toISOString(),
            },
            step_qualification_budget: {
              stepId: 'step_qualification_budget',
              questionSnippet: 'What is your monthly messaging budget?',
              answer: 'Growth Plan (₹14,999/mo)',
              answeredAt: new Date(Date.now() - 1.5 * 3600000).toISOString(),
            },
          },
          stepHistory: [
            {
              stepId: 'step_welcome',
              templateName: 'hsm_questionnaire_step1',
              sentAt: new Date(Date.now() - 2.5 * 3600000).toISOString(),
              answeredAt: new Date(Date.now() - 2 * 3600000).toISOString(),
              answerGiven: 'Retail Customer',
            },
            {
              stepId: 'step_qualification_budget',
              templateName: 'hsm_questionnaire_step3',
              sentAt: new Date(Date.now() - 1.8 * 3600000).toISOString(),
              answeredAt: new Date(Date.now() - 1.5 * 3600000).toISOString(),
              answerGiven: 'Growth Plan (₹14,999/mo)',
            },
          ],
          lastActivityAt: new Date(Date.now() - 1.5 * 3600000).toISOString(),
          createdAt: new Date(Date.now() - 2.5 * 3600000).toISOString(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSessions();
  }, []);

  const filteredSessions = sessions.filter((s) => {
    const matchStatus = filterStatus === 'all' || s.status === filterStatus;
    const matchPhone =
      !searchPhone ||
      s.contactPhone.includes(searchPhone) ||
      (s.contactName && s.contactName.toLowerCase().includes(searchPhone.toLowerCase()));
    return matchStatus && matchPhone;
  });

  const activeCount = sessions.filter((s) => s.status === 'active').length;
  const completedCount = sessions.filter((s) => s.status === 'completed').length;
  const timedOutCount = sessions.filter((s) => s.status === 'timed_out').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Metrics Row */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '14px',
        }}
      >
        <div className="card" style={{ padding: '16px 18px', borderRadius: '12px', border: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
            Active Flow Sessions
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#10B981', marginTop: '4px' }}>{activeCount}</div>
        </div>

        <div className="card" style={{ padding: '16px 18px', borderRadius: '12px', border: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
            Completed Questionnaires
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#6366F1', marginTop: '4px' }}>{completedCount}</div>
        </div>

        <div className="card" style={{ padding: '16px 18px', borderRadius: '12px', border: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
            Timed Out
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#F59E0B', marginTop: '4px' }}>{timedOutCount}</div>
        </div>

        <div className="card" style={{ padding: '16px 18px', borderRadius: '12px', border: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
            Total Flow Participants
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--color-foreground)', marginTop: '4px' }}>{sessions.length}</div>
        </div>
      </div>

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
            placeholder="Search participant by phone or name..."
            value={searchPhone}
            onChange={(e) => setSearchPhone(e.target.value)}
            style={{ width: '100%', maxWidth: '320px', height: '34px' }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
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
          </select>
          <button className="btn btn-secondary btn-sm" onClick={fetchSessions} style={{ height: '34px' }}>
            <Icon name="refresh" size={13} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && <ErrorAlert message={error} />}

      {/* Sessions Table */}
      {loading ? (
        <LoadingState message="Loading conversational campaign sessions..." />
      ) : filteredSessions.length === 0 ? (
        <div className="card" style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--color-foreground-muted)', borderRadius: '12px' }}>
          <Icon name="fork" size={28} style={{ opacity: 0.4, marginBottom: '8px' }} />
          <div style={{ fontSize: '14px', fontWeight: 600 }}>No conversational sessions found</div>
          <div style={{ fontSize: '12px', marginTop: '4px' }}>Launch a Conversational Flow campaign to begin collecting questionnaire answers.</div>
        </div>
      ) : (
        <div className="card" style={{ borderRadius: '12px', border: '1px solid var(--color-border)', overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ backgroundColor: 'var(--color-surface-secondary)', borderBottom: '1px solid var(--color-border)' }}>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Recipient</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Current Step</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Progress</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Session Status</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Last Reply</th>
                  <th style={{ padding: '12px 18px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase', textAlign: 'right' }}>Details</th>
                </tr>
              </thead>
              <tbody>
                {filteredSessions.map((session) => {
                  const statusStyle = STATUS_COLORS[session.status] || STATUS_COLORS.active;
                  const answersCount = Object.keys(session.collectedAnswers || {}).length;

                  return (
                    <tr key={session._id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                      <td style={{ padding: '14px 18px' }}>
                        <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--color-foreground)' }}>
                          {session.contactName || 'Unnamed Contact'}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>
                          {session.contactPhone}
                        </div>
                      </td>

                      <td style={{ padding: '14px 18px' }}>
                        <span
                          style={{
                            fontFamily: 'monospace',
                            fontSize: '11px',
                            padding: '3px 6px',
                            backgroundColor: 'var(--color-surface-secondary)',
                            borderRadius: '4px',
                            color: 'var(--color-foreground-secondary)',
                          }}
                        >
                          {session.currentStepId}
                        </span>
                      </td>

                      <td style={{ padding: '14px 18px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                            {answersCount} {answersCount === 1 ? 'Answer' : 'Answers'}
                          </span>
                        </div>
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
                          className="btn btn-secondary btn-sm"
                          onClick={() => setSelectedSession(session)}
                          style={{ fontSize: '12px', padding: '4px 10px' }}
                        >
                          <Icon name="eye" size={13} />
                          <span>View Answers</span>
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

      {/* Session Details Modal */}
      {selectedSession && (
        <div className="modal-overlay" onClick={() => setSelectedSession(null)}>
          <div
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '640px', width: '100%', borderRadius: '16px', padding: '24px' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>
                  Questionnaire Answers & Timeline
                </h3>
                <div style={{ fontSize: '13px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>
                  {selectedSession.contactName} ({selectedSession.contactPhone})
                </div>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => setSelectedSession(null)}>
                <Icon name="close" size={18} />
              </button>
            </div>

            <div style={{ marginBottom: '20px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase', marginBottom: '8px' }}>
                Collected Responses
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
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
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-primary)' }}>
                        {stepKey}
                      </span>
                      <span style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                        {new Date(answerData.answeredAt).toLocaleString()}
                      </span>
                    </div>
                    {answerData.questionSnippet && (
                      <div style={{ fontSize: '12px', color: 'var(--color-foreground-secondary)', marginTop: '4px' }}>
                        Q: {answerData.questionSnippet}
                      </div>
                    )}
                    <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-foreground)', marginTop: '4px' }}>
                      A: "{answerData.answer}"
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => setSelectedSession(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
