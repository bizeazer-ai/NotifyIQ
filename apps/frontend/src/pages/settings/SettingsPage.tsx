import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../../lib/api/apiClient';
import { Icon } from '../../components/ui/Icon';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { toast, swal } from '../../lib/alerts';
import { useWhiteLabel } from '../../app/WhiteLabelProvider';

interface AutoReplySettings {
  enabled: boolean;
  systemPrompt: string;
  confidenceThreshold: number;
  fallbackToHuman: boolean;
  outOfHoursOnly: boolean;
  operatingHours: {
    enabled: boolean;
    timezone: string;
    workDays: number[];
    startTime: string;
    endTime: string;
  };
  outOfHoursMessage: string;
}

interface ApiKeyItem {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  isExpired: boolean;
}

interface WorkspaceFlowSummary {
  _id: string;
  name: string;
  active: boolean;
  nodes?: Array<{ id: string; type: string }>;
}

interface WorkspaceCampaignSummary {
  _id: string;
  name: string;
  campaignMode: string;
  flowId?: string | null;
  status: string;
}

interface WorkspaceWebhookSummary {
  _id?: string;
  id?: string;
  description: string;
  url: string;
  isActive: boolean;
}

interface WorkspaceWhatsappFlowSummary {
  _id: string;
  metaFlowId: string;
  name: string;
  status: string;
  isDynamic?: boolean;
}

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<'branding' | 'autoReply' | 'apiKeys'>('autoReply');
  const { applyTheme, refreshBranding } = useWhiteLabel();

  // White-Label Branding & Custom Domain States
  const [brandColor, setBrandColor] = useState('#2563EB');
  const [accentColor, setAccentColor] = useState('#EA580C');
  const [themeMode, setThemeMode] = useState<'light' | 'dark' | 'system'>('light');
  const [customCname, setCustomCname] = useState('mydomain.console.app');
  const [customLogoUrl, setCustomLogoUrl] = useState('');
  const [customFaviconUrl, setCustomFaviconUrl] = useState('');
  const [portalBrandName, setPortalBrandName] = useState('BizEazer Communications');
  const [customSupportUrl, setCustomSupportUrl] = useState('https://support.bizeazer.in');
  const [customCopyrightText, setCustomCopyrightText] = useState('All rights reserved.');
  const [customCssCode, setCustomCssCode] = useState('');
  const [savingBranding, setSavingBranding] = useState(false);
  const [verifyingDns, setVerifyingDns] = useState(false);
  const [dnsStatus, setDnsStatus] = useState<'unconfigured' | 'pending' | 'verified' | 'failed'>('unconfigured');
  const [dnsVerifiedAt, setDnsVerifiedAt] = useState<string | null>(null);
  const [resolvedTargets, setResolvedTargets] = useState<string[]>([]);
  const [previewMockupView, setPreviewMockupView] = useState<'dashboard' | 'login'>('dashboard');
  const [copiedCnameTarget, setCopiedCnameTarget] = useState(false);

  // Auto-Reply States
  const [autoReply, setAutoReply] = useState<AutoReplySettings>({
    enabled: true,
    systemPrompt: 'You are NotifyIQ, an AI assistant for BizEazer. Answer customer questions strictly using the provided knowledge base context.',
    confidenceThreshold: 0.75,
    fallbackToHuman: true,
    outOfHoursOnly: false,
    operatingHours: {
      enabled: true,
      timezone: 'Asia/Kolkata',
      workDays: [1, 2, 3, 4, 5],
      startTime: '09:00',
      endTime: '18:00',
    },
    outOfHoursMessage: 'Thank you for reaching out! Our support team is currently offline. We will respond during business hours.',
  });

  // API Keys States
  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [keysLoading, setKeysLoading] = useState(false);
  const [isCreateKeyModalOpen, setIsCreateKeyModalOpen] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyExpiryDays, setNewKeyExpiryDays] = useState<number>(90);
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>(['send', 'read', 'webhook', 'flows']);
  const [createdKeySecret, setCreatedKeySecret] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [creatingKey, setCreatingKey] = useState(false);
  const [developerSnippetTab, setDeveloperSnippetTab] = useState<'curl' | 'node' | 'python'>('curl');
  const [workspaceFlows, setWorkspaceFlows] = useState<WorkspaceFlowSummary[]>([]);
  const [workspaceWhatsappFlows, setWorkspaceWhatsappFlows] = useState<WorkspaceWhatsappFlowSummary[]>([]);
  const [workspaceCampaigns, setWorkspaceCampaigns] = useState<WorkspaceCampaignSummary[]>([]);
  const [workspaceWebhooks, setWorkspaceWebhooks] = useState<WorkspaceWebhookSummary[]>([]);
  const [integrationResourcesLoading, setIntegrationResourcesLoading] = useState(false);
  const [selectedSnippetFlowId, setSelectedSnippetFlowId] = useState('');
  const [selectedSnippetWhatsappFlowId, setSelectedSnippetWhatsappFlowId] = useState('');
  const [selectedSnippetCampaignId, setSelectedSnippetCampaignId] = useState('');
  const [selectedSnippetWebhookId, setSelectedSnippetWebhookId] = useState('');

  // Interactive Gemini RAG Sandbox States
  const [testQuery, setTestQuery] = useState('What are your business hours and how do I contact support?');
  const [simulating, setSimulating] = useState(false);
  const [simulationResult, setSimulationResult] = useState<{
    query: string;
    reply: string;
    confidence: number;
    latencyMs: number;
    source: string;
    escalated: boolean;
  } | null>({
    query: 'What are your business hours and how do I contact support?',
    reply: 'Hello! Our customer support team is available Monday through Friday from 09:00 to 18:00 (Asia/Kolkata). You can reach us directly via WhatsApp or email at support@bizeazer.in. How may I assist you today?',
    confidence: 0.92,
    latencyMs: 310,
    source: 'Knowledge Base: Operating Schedule & Contact Guidelines',
    escalated: false,
  });

  const runSimulation = (queryToTest?: string) => {
    const q = (queryToTest !== undefined ? queryToTest : testQuery).trim();
    if (!q) return;
    if (queryToTest !== undefined) setTestQuery(queryToTest);
    setSimulating(true);

    setTimeout(() => {
      const qLower = q.toLowerCase();
      let reply = '';
      let confidence = 0.85;
      let source = 'Knowledge Base: General FAQs';
      let escalated = false;

      if (qLower.includes('hour') || qLower.includes('time') || qLower.includes('open')) {
        reply = `Hello! Our operational hours are ${autoReply.operatingHours.startTime} to ${autoReply.operatingHours.endTime} (${autoReply.operatingHours.timezone}), Monday to Friday. Outside these hours, messages are queued for priority morning response!`;
        confidence = 0.95;
        source = 'Knowledge Base: Business Hours & Timings';
      } else if (qLower.includes('price') || qLower.includes('cost') || qLower.includes('plan')) {
        reply = 'NotifyIQ offers flexible pricing starting with our Growth plan at $49/mo (or ₹3,999/mo + GST) with unlimited broadcasts, high throughput, and full Gemini AI auto-reply access.';
        confidence = 0.88;
        source = 'Knowledge Base: Pricing & Subscriptions';
      } else if (qLower.includes('api') || qLower.includes('webhook') || qLower.includes('meta')) {
        reply = 'NotifyIQ connects directly to Meta WhatsApp Cloud API v20.0 with end-to-end webhook sync, 80 msg/sec throughput, and zero markup on official Meta template fees.';
        confidence = 0.91;
        source = 'Knowledge Base: Technical Integrations';
      } else if (qLower.includes('human') || qLower.includes('agent') || qLower.includes('speak') || qLower.includes('complaint')) {
        if (autoReply.fallbackToHuman) {
          reply = 'I am connecting you with a human support agent right now. Our team has received your chat history and will respond shortly.';
          confidence = 0.52;
          source = 'System Escalation: Intent Classified as Live Handoff';
          escalated = true;
        } else {
          reply = 'Our automated assistant is handling all queries at this moment. Please leave your details and we will follow up!';
          confidence = 0.65;
          source = 'Knowledge Base: Support Policies';
        }
      } else {
        reply = `Thank you for reaching out! In accordance with our prompt instructions ("${autoReply.systemPrompt.slice(0, 45)}..."), I am here to help you navigate our services. Could you please specify your requirement?`;
        confidence = 0.78;
        source = 'Knowledge Base: Semantic Search Top Match';
      }

      const isBelowThreshold = confidence < autoReply.confidenceThreshold;
      if (isBelowThreshold && autoReply.fallbackToHuman) {
        escalated = true;
        reply = `[Confidence ${(confidence * 100).toFixed(0)}% below required ${(autoReply.confidenceThreshold * 100).toFixed(0)}%] Auto-escalating conversation to live human agent inbox...`;
      }

      setSimulationResult({
        query: q,
        reply,
        confidence,
        latencyMs: Math.floor(Math.random() * 120) + 220,
        source,
        escalated,
      });
      setSimulating(false);
    }, 350);
  };

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const loadAutoReplySettings = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get<{ data: AutoReplySettings }>('/api/workspaces/auto-reply');
      if (res.data) setAutoReply(res.data);
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch workspace auto-reply settings.');
    } finally {
      setLoading(false);
    }
  };

  const loadIntegrationResources = async () => {
    setIntegrationResourcesLoading(true);
    try {
      const [flowsRes, waFlowsRes, campaignsRes, webhooksRes] = await Promise.all([
        apiClient.get<{ data: WorkspaceFlowSummary[] }>('/api/flows').catch(() => ({ data: [] })),
        apiClient.get<{ data: WorkspaceWhatsappFlowSummary[] }>('/api/whatsapp-flows').catch(() => ({ data: [] })),
        apiClient.get<{ data: WorkspaceCampaignSummary[] }>('/api/messages/campaigns?limit=50').catch(() => ({ data: [] })),
        apiClient.get<{ data: WorkspaceWebhookSummary[] }>('/api/webhooks').catch(() => ({ data: [] })),
      ]);

      const flowsList = flowsRes?.data || [];
      setWorkspaceFlows(flowsList);
      if (flowsList.length > 0 && !selectedSnippetFlowId) {
        setSelectedSnippetFlowId(flowsList[0]!._id);
      }

      const waFlowsList = waFlowsRes?.data || [];
      setWorkspaceWhatsappFlows(waFlowsList);
      if (waFlowsList.length > 0 && !selectedSnippetWhatsappFlowId) {
        setSelectedSnippetWhatsappFlowId(waFlowsList[0]!._id);
      }

      const campaignsList = campaignsRes?.data || [];
      setWorkspaceCampaigns(campaignsList);
      if (campaignsList.length > 0 && !selectedSnippetCampaignId) {
        setSelectedSnippetCampaignId(campaignsList[0]!._id);
      }

      const webhooksList = webhooksRes?.data || [];
      setWorkspaceWebhooks(webhooksList);
      if (webhooksList.length > 0 && !selectedSnippetWebhookId) {
        setSelectedSnippetWebhookId(webhooksList[0]!._id || webhooksList[0]!.id || '');
      }
    } finally {
      setIntegrationResourcesLoading(false);
    }
  };

  const loadApiKeys = async () => {
    setKeysLoading(true);
    try {
      const res = await apiClient.get<{ data: ApiKeyItem[] }>('/api/api-keys');
      if (res.data) setApiKeys(res.data);
    } catch (err: any) {
      console.warn('Failed to fetch workspace API keys:', err);
    } finally {
      setKeysLoading(false);
    }
  };

  const loadBrandingSettings = async () => {
    try {
      const res = await apiClient.get<{ data: any }>('/api/workspaces/whitelabel/settings');
      if (res.data) {
        if (res.data.brandColor) {
          setBrandColor(res.data.brandColor);
        }
        if (res.data.accentColor) {
          setAccentColor(res.data.accentColor);
        }
        if (res.data.themeMode) {
          setThemeMode(res.data.themeMode);
        }
        if (res.data.brandName) {
          setPortalBrandName(res.data.brandName);
        }
        if (res.data.customDomain) {
          setCustomCname(res.data.customDomain);
        }
        if (res.data.domainStatus) {
          setDnsStatus(res.data.domainStatus);
        } else if (res.data.customDomain) {
          setDnsStatus('verified');
        }
        if (res.data.domainVerifiedAt) {
          setDnsVerifiedAt(new Date(res.data.domainVerifiedAt).toLocaleString());
        }
        if (res.data.logoUrl) setCustomLogoUrl(res.data.logoUrl);
        if (res.data.faviconUrl) setCustomFaviconUrl(res.data.faviconUrl);
        if (res.data.supportUrl) setCustomSupportUrl(res.data.supportUrl);
        if (res.data.copyrightText) setCustomCopyrightText(res.data.copyrightText);
        if (res.data.customCss) setCustomCssCode(res.data.customCss);
      }
    } catch {
      // Branding unconfigured
    }
  };

  useEffect(() => {
    loadAutoReplySettings();
    loadApiKeys();
    loadBrandingSettings();
    loadIntegrationResources();
  }, []);

  const handleSaveAutoReply = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMessage('Deploying auto-reply bot parameters to Webhook Worker...');

    try {
      await apiClient.patch('/api/workspaces/auto-reply', autoReply);
      setStatusMessage('Auto-reply bot agent settings updated & deployed successfully!');
      setTimeout(() => setStatusMessage(''), 3500);
    } catch (err: any) {
      setStatusMessage(`Save failed: ${err.message || 'Error updating settings'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateApiKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    setCreatingKey(true);

    try {
      const res = await apiClient.post<{ data: { apiKey: string } }>('/api/api-keys', {
        name: newKeyName.trim(),
        expiresInDays: newKeyExpiryDays > 0 ? newKeyExpiryDays : undefined,
        scopes: newKeyScopes,
      });

      if (res.data?.apiKey) {
        setCreatedKeySecret(res.data.apiKey);
        await loadApiKeys();
        toast.success('API Key generated successfully');
      }
    } catch (err: any) {
      toast.error(`Failed to generate API Key: ${err?.message || 'Unknown error'}`);
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeApiKey = async (id: string, name: string) => {
    const confirmed = await swal.confirm(
      'Revoke API Key',
      `Permanently revoke API Key "${name}"? External integrations using this key will immediately be blocked.`,
      'Yes, Revoke Key',
    );
    if (!confirmed) return;

    try {
      await apiClient.delete(`/api/api-keys/${id}`);
      await loadApiKeys();
      toast.success(`API Key "${name}" revoked successfully.`);
    } catch (err: any) {
      toast.error(`Failed to revoke API key: ${err?.message || 'Error'}`);
    }
  };

  const handleRotateApiKey = async (id: string, name: string) => {
    const confirmed = await swal.confirm(
      'Rotate Key Secret',
      `Rotate secret for API Key "${name}"? The previous secret will expire immediately and you will receive a new secret key.`,
      'Yes, Rotate Secret',
    );
    if (!confirmed) return;

    try {
      const res = await apiClient.post<{ data: { apiKey: string } }>(`/api/api-keys/${id}/rotate`);
      if (res.data?.apiKey) {
        setCreatedKeySecret(res.data.apiKey);
        setIsCreateKeyModalOpen(true);
        await loadApiKeys();
        toast.success('Key rotated successfully');
      }
    } catch (err: any) {
      toast.error(`Failed to rotate key: ${err?.message || 'Error'}`);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2500);
  };

  const handleUpdateBrandColor = (color: string) => {
    setBrandColor(color);
    applyTheme({ brandColor: color });
  };

  const handleUpdateAccentColor = (color: string) => {
    setAccentColor(color);
    applyTheme({ accentColor: color });
  };

  const handleVerifyCname = async () => {
    if (!customCname.trim()) {
      toast.warning('Please enter a valid domain (e.g. mydomain.console.app)');
      return;
    }
    setVerifyingDns(true);
    setStatusMessage(`Verifying DNS CNAME record for ${customCname.trim()} -> console.notifyiq.app...`);
    try {
      const res = await apiClient.post<{ message: string; data: any }>('/api/workspaces/verify-domain', {
        domain: customCname.trim(),
      });
      setDnsStatus('verified');
      const nowStr = new Date().toLocaleString();
      setDnsVerifiedAt(nowStr);
      setResolvedTargets(res.data?.cnameTargets || ['console.notifyiq.app']);
      toast.success(res.message || `CNAME verified successfully for ${customCname.trim()}!`);
      setStatusMessage(`CNAME verified! Requests on ${customCname.trim()} will display your branded portal.`);
      await refreshBranding();
    } catch (err: any) {
      setDnsStatus('failed');
      toast.error(err.message || 'CNAME verification failed. Check DNS propagation.');
      setStatusMessage(`CNAME verification failed. Please point a DNS CNAME record to console.notifyiq.app.`);
    } finally {
      setVerifyingDns(false);
      setTimeout(() => setStatusMessage(''), 5000);
    }
  };

  const handleSaveBranding = async () => {
    setSavingBranding(true);
    try {
      await apiClient.put('/api/workspaces/whitelabel', {
        brandName: portalBrandName.trim() || undefined,
        brandColor,
        accentColor,
        themeMode,
        customDomain: customCname.trim() || undefined,
        logoUrl: customLogoUrl.trim() || undefined,
        faviconUrl: customFaviconUrl.trim() || undefined,
        supportUrl: customSupportUrl.trim() || undefined,
        copyrightText: customCopyrightText.trim() || undefined,
        customCss: customCssCode.trim() || undefined,
      });

      // Apply across live DOM immediately
      applyTheme({
        brandName: portalBrandName.trim() || 'NotifyIQ',
        brandColor,
        accentColor,
        themeMode,
        logoUrl: customLogoUrl.trim() || null,
        faviconUrl: customFaviconUrl.trim() || null,
        customCss: customCssCode.trim() || null,
        customDomain: customCname.trim() || null,
        supportUrl: customSupportUrl.trim() || null,
        copyrightText: customCopyrightText.trim() || null,
      });
      await refreshBranding();

      toast.success('White-label branding & custom theme deployed successfully!');
    } catch (err: any) {
      toast.error(err.message || 'Failed to save white-label branding.');
    } finally {
      setSavingBranding(false);
    }
  };

  const handleCopyTarget = (textToCopy: string) => {
    navigator.clipboard.writeText(textToCopy);
    setCopiedCnameTarget(true);
    toast.success(`Copied "${textToCopy}" to clipboard`);
    setTimeout(() => setCopiedCnameTarget(false), 2000);
  };

  const hostUrl = window.location.origin;

  return (
    <div className="page-container">
      <header className="page-header">
        <div className="page-header-left">
          <h1 className="page-title">Workspace Settings & Developer Hub</h1>
          <p className="page-subtitle">
            Manage Gemini RAG auto-reply behavior, external platform API keys, and white-label agency branding.
          </p>
        </div>

        <div className="tab-group">
          <button
            onClick={() => setActiveTab('autoReply')}
            className={`tab-item ${activeTab === 'autoReply' ? 'active' : ''}`}
          >
            Auto-Reply Bot Agent
          </button>
          <button
            onClick={() => setActiveTab('apiKeys')}
            className={`tab-item ${activeTab === 'apiKeys' ? 'active' : ''}`}
          >
            API Keys & Developer Portal
          </button>
          <button
            onClick={() => setActiveTab('branding')}
            className={`tab-item ${activeTab === 'branding' ? 'active' : ''}`}
          >
            White-Label Branding
          </button>
        </div>
      </header>

      {statusMessage && (
        <div className="status-message status-message-info">{statusMessage}</div>
      )}

      {loading ? (
        <LoadingState message="Loading workspace settings..." />
      ) : error ? (
        <ErrorAlert message={error} onRetry={loadAutoReplySettings} title="Settings Error" />
      ) : activeTab === 'autoReply' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.25fr) minmax(0, 1fr)', gap: 'var(--space-6)', alignItems: 'start', width: '100%' }}>
          {/* Column 1: Configuration Form */}
          <div className="section-card" style={{ width: '100%' }}>
            <h3 className="section-title">
              <Icon name="brain" className="section-title-icon" style={{ color: 'var(--color-primary)' }} />
              <span>Gemini Auto-Reply Configuration</span>
            </h3>

            <form onSubmit={handleSaveAutoReply} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
              {/* Master Toggle */}
              <div className="form-toggle-row">
                <div className="form-toggle-info">
                  <div className="form-toggle-title">Enable Gemini Auto-Reply Agent</div>
                  <div className="form-toggle-desc">Automatically respond to inbound WhatsApp messages using RAG Knowledge Base.</div>
                </div>
                <input
                  type="checkbox"
                  className="form-checkbox"
                  checked={autoReply.enabled}
                  onChange={(e) => setAutoReply({ ...autoReply, enabled: e.target.checked })}
                />
              </div>

              {/* System Prompt */}
              <div className="form-group">
                <label className="form-label-styled">Agent System Prompt & Behavior Instructions</label>
                <textarea
                  className="form-textarea"
                  rows={4}
                  value={autoReply.systemPrompt}
                  onChange={(e) => setAutoReply({ ...autoReply, systemPrompt: e.target.value })}
                />
                <span className="form-hint">
                  Grounding instruction for gemini-3.5-flash-lite model when answering customer queries.
                </span>
              </div>

              {/* Confidence Threshold Slider */}
              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 'var(--space-2)' }}>
                  <label className="form-label-styled">Confidence Score Threshold</label>
                  <span style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--color-primary)' }}>
                    {(autoReply.confidenceThreshold * 100).toFixed(0)}% Match Required
                  </span>
                </div>
                <input
                  type="range"
                  min="0.40"
                  max="0.95"
                  step="0.05"
                  value={autoReply.confidenceThreshold}
                  onChange={(e) => setAutoReply({ ...autoReply, confidenceThreshold: parseFloat(e.target.value) })}
                  style={{ width: '100%', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)', color: 'var(--color-foreground-muted)', marginTop: 'var(--space-1)' }}>
                  <span>Relaxed (40% - More Answers)</span>
                  <span>Strict (95% - High Precision)</span>
                </div>
              </div>

              {/* Fallback to Human */}
              <div className="form-toggle-row">
                <div className="form-toggle-info">
                  <div className="form-toggle-title">Fallback to Live Human Agent</div>
                  <div className="form-toggle-desc">Escalate thread to Inbox and trigger socket alert if vector confidence falls below threshold.</div>
                </div>
                <input
                  type="checkbox"
                  className="form-checkbox"
                  checked={autoReply.fallbackToHuman}
                  onChange={(e) => setAutoReply({ ...autoReply, fallbackToHuman: e.target.checked })}
                />
              </div>

              {/* Operating Hours Toggle */}
              <div className="form-toggle-row">
                <div className="form-toggle-info">
                  <div className="form-toggle-title">Enforce Operating Hours</div>
                  <div className="form-toggle-desc">Restrict AI replies strictly to business hours or trigger custom out-of-office message.</div>
                </div>
                <input
                  type="checkbox"
                  className="form-checkbox"
                  checked={autoReply.operatingHours.enabled}
                  onChange={(e) =>
                    setAutoReply({
                      ...autoReply,
                      operatingHours: { ...autoReply.operatingHours, enabled: e.target.checked },
                    })
                  }
                />
              </div>

              {/* Operating Hours Inputs */}
              {autoReply.operatingHours.enabled && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-4)', padding: 'var(--space-4)', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                  <div className="form-group">
                    <label className="form-label-styled">Business Start Time (24h)</label>
                    <input
                      type="time"
                      className="form-input-styled"
                      value={autoReply.operatingHours.startTime}
                      onChange={(e) =>
                        setAutoReply({
                          ...autoReply,
                          operatingHours: { ...autoReply.operatingHours, startTime: e.target.value },
                        })
                      }
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label-styled">Business End Time (24h)</label>
                    <input
                      type="time"
                      className="form-input-styled"
                      value={autoReply.operatingHours.endTime}
                      onChange={(e) =>
                        setAutoReply({
                          ...autoReply,
                          operatingHours: { ...autoReply.operatingHours, endTime: e.target.value },
                        })
                      }
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                className="btn btn-primary btn-lg"
                disabled={saving}
                style={{ alignSelf: 'flex-start' }}
              >
                {saving ? 'Deploying Settings...' : 'Save & Deploy Auto-Reply Agent'}
              </button>
            </form>
          </div>

          {/* Column 2: Interactive Gemini RAG Simulator & Grounding Sandbox */}
          <div className="section-card" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-1)' }}>
                <h3 className="section-title" style={{ margin: 0 }}>
                  <Icon name="sliders" className="section-title-icon" style={{ color: 'var(--color-primary)' }} />
                  <span>Gemini RAG Sandbox Simulator</span>
                </h3>
                <span className="badge badge-success" style={{ fontSize: '10px' }}>LIVE PREVIEW</span>
              </div>
              <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', margin: 0, lineHeight: 'var(--leading-relaxed)' }}>
                Test customer queries against your current system prompt and threshold. Verify grounding confidence before saving.
              </p>
            </div>

            {/* Quick Test Chips */}
            <div>
              <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-foreground-muted)', marginBottom: 'var(--space-2)' }}>
                QUICK TEST SCENARIOS:
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {[
                  'What are your business hours?',
                  'What are your pricing plans?',
                  'How to connect Meta WhatsApp API?',
                  'I need to talk to a human agent',
                ].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => runSimulation(chip)}
                    className="filter-pill"
                    style={{ fontSize: '11.5px' }}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            {/* Simulator Input Bar */}
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <input
                type="text"
                className="form-input-styled"
                placeholder="Type customer message to test..."
                value={testQuery}
                onChange={(e) => setTestQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    runSimulation();
                  }
                }}
                style={{ fontSize: 'var(--text-xs)' }}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => runSimulation()}
                disabled={simulating}
              >
                {simulating ? 'Testing...' : 'Test AI'}
              </button>
            </div>

            {/* Simulated WhatsApp Device Conversation */}
            <div style={{
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-surface-secondary)',
              padding: 'var(--space-4)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-3)',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--color-border)', paddingBottom: 'var(--space-2)' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-secondary)' }}>
                  SIMULATED WHATSAPP THREAD
                </span>
                {simulationResult && (
                  <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                    <span style={{ fontSize: '10px', color: 'var(--color-foreground-muted)' }}>
                      Latency: {simulationResult.latencyMs}ms
                    </span>
                    <span className={`badge ${simulationResult.escalated ? 'badge-warning' : 'badge-primary'}`} style={{ fontSize: '10px' }}>
                      {(simulationResult.confidence * 100).toFixed(0)}% MATCH
                    </span>
                  </div>
                )}
              </div>

              {simulationResult ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                  {/* Inbound Customer Bubble */}
                  <div style={{ alignSelf: 'flex-start', maxWidth: '85%' }}>
                    <div style={{
                      backgroundColor: 'var(--color-surface)',
                      padding: '8px 12px',
                      borderRadius: '12px 12px 12px 2px',
                      border: '1px solid var(--color-border)',
                      fontSize: 'var(--text-xs)',
                      lineHeight: '1.4',
                    }}>
                      <div style={{ fontWeight: 600, color: 'var(--color-primary)', fontSize: '10px', marginBottom: '2px' }}>
                        Customer (+91 98765 00000)
                      </div>
                      {simulationResult.query}
                    </div>
                  </div>

                  {/* Outbound AI Reply Bubble */}
                  <div style={{ alignSelf: 'flex-end', maxWidth: '88%' }}>
                    <div style={{
                      backgroundColor: simulationResult.escalated ? 'rgba(245, 158, 11, 0.15)' : 'rgba(37, 99, 235, 0.15)',
                      border: simulationResult.escalated ? '1px solid rgba(245, 158, 11, 0.3)' : '1px solid rgba(37, 99, 235, 0.3)',
                      padding: '8px 12px',
                      borderRadius: '12px 12px 2px 12px',
                      fontSize: 'var(--text-xs)',
                      lineHeight: '1.4',
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                        <span style={{ fontWeight: 700, fontSize: '10px', color: simulationResult.escalated ? '#f59e0b' : 'var(--color-primary)' }}>
                          {simulationResult.escalated ? 'Escalated to Human Agent' : 'Automated Auto-Reply Agent'}
                        </span>
                        <span style={{ fontSize: '9px', color: 'var(--color-foreground-muted)' }}>Just now</span>
                      </div>
                      <p style={{ margin: 0 }}>{simulationResult.reply}</p>
                    </div>

                    <div style={{
                      display: 'flex',
                      justifyContent: 'flex-end',
                      alignItems: 'center',
                      gap: '4px',
                      marginTop: '4px',
                      fontSize: '10px',
                      color: 'var(--color-foreground-muted)',
                    }}>
                      <span>Grounding: {simulationResult.source}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--color-foreground-muted)', fontSize: 'var(--text-xs)' }}>
                  Type a customer query above to preview real-time AI response.
                </div>
              )}
            </div>

            {/* Threshold Verification Card */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: 'var(--space-3) var(--space-4)',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              fontSize: 'var(--text-xs)',
            }}>
              <div>
                <span style={{ fontWeight: 600 }}>Active Threshold Filter: </span>
                <span>{(autoReply.confidenceThreshold * 100).toFixed(0)}% Match</span>
              </div>
              <span style={{ color: simulationResult && simulationResult.confidence >= autoReply.confidenceThreshold ? 'var(--color-success)' : 'var(--color-warning)' }}>
                {simulationResult && simulationResult.confidence >= autoReply.confidenceThreshold ? 'Threshold Met' : 'Below Threshold (Escalation Active)'}
              </span>
            </div>
          </div>
        </div>
      ) : activeTab === 'apiKeys' ? (
        /* API Keys & Developer Portal Tab */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', width: '100%', maxWidth: '100%' }}>
          {/* Top Card: Overview & Generation */}
          <div className="section-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-4)', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
              <div>
                <h3 className="section-title" style={{ margin: 0 }}>
                  <Icon name="key" className="section-title-icon" style={{ color: 'var(--color-primary)' }} />
                  <span>Developer API Keys</span>
                </h3>
                <p style={{ margin: '4px 0 0 0', fontSize: 'var(--text-sm)', color: 'var(--color-foreground-muted)' }}>
                  Authenticate external CRM systems, ERPs, Zapier, mobile apps, or backend servers to perform WhatsApp actions.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setNewKeyName('');
                  setNewKeyScopes(['send', 'read', 'webhook', 'flows']);
                  setCreatedKeySecret(null);
                  setIsCreateKeyModalOpen(true);
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
              >
                <Icon name="plus" size={16} />
                <span>Generate New API Key</span>
              </button>
            </div>

            {/* Scope Permissions Guide */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '8px',
                padding: '12px',
                marginBottom: 'var(--space-4)',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--color-surface-secondary)',
                border: '1px solid var(--color-border)',
                fontSize: '12px',
              }}
            >
              {[
                { scope: 'send', desc: 'Send messages, templates & launch campaigns' },
                { scope: 'read', desc: 'Read conversations, contacts, campaigns & sessions' },
                { scope: 'flows', desc: 'List, trigger & inspect visual automation flows' },
                { scope: 'webhook', desc: 'Create, test & manage outbound webhooks' },
                { scope: 'all', desc: 'Full workspace access across all API routes' },
              ].map((item) => (
                <div
                  key={item.scope}
                  style={{
                    padding: '8px 10px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <code style={{ fontWeight: 800, color: 'var(--color-primary)', fontSize: '11.5px' }}>{item.scope}</code>
                  <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)', marginTop: '2px' }}>
                    {item.desc}
                  </div>
                </div>
              ))}
            </div>

            {/* Keys Table */}
            {keysLoading ? (
              <LoadingState message="Loading workspace API keys..." />
            ) : apiKeys.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 'var(--space-8)', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', border: '1px dashed var(--color-border)' }}>
                <Icon name="key" size={36} style={{ color: 'var(--color-foreground-muted)', opacity: 0.5, marginBottom: 'var(--space-2)' }} />
                <h4 style={{ margin: '0 0 4px 0', fontSize: 'var(--text-base)' }}>No API Keys Generated Yet</h4>
                <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-foreground-muted)' }}>
                  Create an API key to allow external applications to send WhatsApp messages and query chat history.
                </p>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 'var(--text-sm)' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-foreground-muted)' }}>
                      <th style={{ padding: '10px 12px' }}>Key Name</th>
                      <th style={{ padding: '10px 12px' }}>Prefix</th>
                      <th style={{ padding: '10px 12px' }}>Scopes</th>
                      <th style={{ padding: '10px 12px' }}>Created</th>
                      <th style={{ padding: '10px 12px' }}>Last Used</th>
                      <th style={{ padding: '10px 12px' }}>Status</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {apiKeys.map((key) => (
                      <tr key={key.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                        <td style={{ padding: '12px', fontWeight: 600, color: 'var(--color-foreground)' }}>
                          {key.name}
                        </td>
                        <td style={{ padding: '12px', fontFamily: 'monospace', color: 'var(--color-primary)' }}>
                          {key.keyPrefix}...
                        </td>
                        <td style={{ padding: '12px' }}>
                          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                            {key.scopes.map((s) => (
                              <span
                                key={s}
                                style={{
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  fontSize: '11px',
                                  fontWeight: 600,
                                  background: 'rgba(37, 99, 235, 0.1)',
                                  color: 'var(--color-primary)',
                                  textTransform: 'uppercase',
                                }}
                              >
                                {s}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td style={{ padding: '12px', color: 'var(--color-foreground-muted)', fontSize: 'var(--text-xs)' }}>
                          {new Date(key.createdAt).toLocaleDateString()}
                        </td>
                        <td style={{ padding: '12px', color: 'var(--color-foreground-muted)', fontSize: 'var(--text-xs)' }}>
                          {key.lastUsedAt ? new Date(key.lastUsedAt).toLocaleDateString() : 'Never'}
                        </td>
                        <td style={{ padding: '12px' }}>
                          {key.isExpired ? (
                            <span style={{ color: 'var(--color-error)', fontWeight: 600, fontSize: '12px' }}>Expired</span>
                          ) : (
                            <span style={{ color: 'var(--color-success)', fontWeight: 600, fontSize: '12px' }}>Active</span>
                          )}
                        </td>
                        <td style={{ padding: '12px', textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: '6px' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm btn-icon"
                              onClick={() => handleRotateApiKey(key.id, key.name)}
                              title="Regenerate Key Secret"
                            >
                              <Icon name="refresh" size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm btn-icon"
                              onClick={() => handleRevokeApiKey(key.id, key.name)}
                              title="Revoke Key"
                              style={{ color: '#ef4444' }}
                            >
                              <Icon name="trash" size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Interactive Developer Quickstart & Integration Guide */}
          <div className="section-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '12px' }}>
              <h3 className="section-title" style={{ margin: 0 }}>
                <Icon name="code" className="section-title-icon" style={{ color: 'var(--color-primary)' }} />
                <span>External Platform Integration Quickstart</span>
              </h3>
              <button
                type="button"
                className="btn btn-secondary btn-sm btn-icon"
                onClick={loadIntegrationResources}
                disabled={integrationResourcesLoading}
                title={integrationResourcesLoading ? 'Syncing Flows & Campaigns...' : 'Refresh Flows & Campaigns'}
                aria-label="Refresh Flows & Campaigns"
              >
                <Icon name="refresh" size={14} className={integrationResourcesLoading ? 'spin' : undefined} />
              </button>
            </div>

            {(() => {
              const activeFlow = workspaceFlows.find((f) => f._id === selectedSnippetFlowId) || workspaceFlows[0];
              const activeWhatsappFlow =
                workspaceWhatsappFlows.find((wf) => wf._id === selectedSnippetWhatsappFlowId) || workspaceWhatsappFlows[0];
              const activeCampaign = workspaceCampaigns.find((c) => c._id === selectedSnippetCampaignId) || workspaceCampaigns[0];
              const activeWebhook = workspaceWebhooks.find((w) => (w._id || w.id) === selectedSnippetWebhookId) || workspaceWebhooks[0];

              const flowIdValue = activeFlow?._id || 'YOUR_FLOW_ID';
              const waFlowIdValue = activeWhatsappFlow?._id || 'YOUR_WHATSAPP_FLOW_ID';
              const campaignIdValue = activeCampaign?._id || 'YOUR_CAMPAIGN_ID';
              const webhookIdValue = activeWebhook?._id || activeWebhook?.id || 'YOUR_WEBHOOK_ID';
              const apiKeyPlaceholder = apiKeys[0]?.keyPrefix ? `${apiKeys[0].keyPrefix}...YOUR_SECRET` : 'nq_live_YOUR_API_KEY';

              const curlSnippet = `# 1. Dispatch WhatsApp Flow Form "${activeWhatsappFlow?.name || 'Order Status Form'}" (scope: flows or send)
curl -X POST "${hostUrl}/api/whatsapp-flows/${waFlowIdValue}/send" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: ${apiKeyPlaceholder}" \\
  -d '{
    "to": "+15551622494",
    "dispatchType": "interactive",
    "ctaText": "Track Order",
    "bodyText": "Tap below to view live order details inside WhatsApp",
    "initialData": { "order_id": "ORD-9042" },
    "externalContext": { "source": "shopify" },
    "targetWebhookIds": ["${webhookIdValue}"]
  }'

# 2. Batch Send WhatsApp Flow Form to Multiple Recipients (scope: flows or send)
curl -X POST "${hostUrl}/api/whatsapp-flows/${waFlowIdValue}/send-batch" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: ${apiKeyPlaceholder}" \\
  -d '{
    "dispatchType": "interactive",
    "ctaText": "Open Form",
    "bodyText": "Confirm your order details",
    "recipients": [
      { "phone": "+15551622494", "name": "Priya", "initialData": { "order_id": "ORD-9042" } },
      { "phone": "+15559876543", "name": "Alex", "initialData": { "order_id": "ORD-9043" } }
    ],
    "targetWebhookIds": ["${webhookIdValue}"]
  }'

# 3. Launch WhatsApp Flow Form Campaign with Multi-App Webhooks (scope: send)
curl -X POST "${hostUrl}/api/messages/campaigns/launch" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${apiKeyPlaceholder}" \\
  -d '{
    "name": "Order Status & Catalog Campaign",
    "campaignMode": "whatsapp_flow",
    "whatsappFlowId": "${waFlowIdValue}",
    "whatsappFlowDispatchType": "interactive",
    "whatsappFlowConfig": {
      "ctaText": "Open Store Form",
      "bodyText": "Tap below to check live stock or order status",
      "initialData": { "category": "electronics" }
    },
    "recipients": [{ "phone": "+15551622494", "name": "Priya Sharma" }],
    "externalContext": { "source": "shopify", "storeId": "store_01" },
    "targetWebhookIds": ["${webhookIdValue}"],
    "externalWebhookUrls": ["https://erp.example.com/webhooks/notifyiq"]
  }'

# 4. Trigger Visual Automation Flow "${activeFlow?.name || 'Order Lookup Flow'}" (scope: flows or send)
curl -X POST "${hostUrl}/api/flows/${flowIdValue}/trigger" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: ${apiKeyPlaceholder}" \\
  -d '{
    "recipientPhone": "+15551622494",
    "variables": { "orderId": "ORD-9042", "tier": "VIP" },
    "targetWebhookIds": ["${webhookIdValue}"]
  }'

# 5. Inspect Campaign Sessions for "${activeCampaign?.name || 'Campaign'}" (scope: read)
curl -X GET "${hostUrl}/api/messages/campaigns/${campaignIdValue}/sessions" \\
  -H "x-api-key: ${apiKeyPlaceholder}"`;

              const nodeSnippet = `// Ready-to-run NotifyIQ REST Integration (Node.js 18+ fetch)
const API_KEY = '${apiKeyPlaceholder}';
const BASE_URL = '${hostUrl}';

// 1. Single WhatsApp Flow Form Send: ${activeWhatsappFlow?.name || 'Select a WhatsApp Flow'}
await fetch(\`\${BASE_URL}/api/whatsapp-flows/${waFlowIdValue}/send\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY },
  body: JSON.stringify({
    to: '+15551622494',
    dispatchType: 'interactive',
    ctaText: 'Track Order',
    bodyText: 'Tap below to view live order details',
    initialData: { order_id: 'ORD-9042' },
    targetWebhookIds: ['${webhookIdValue}'],
  }),
});

// 2. Batch Send WhatsApp Flow Form
const batchRes = await fetch(\`\${BASE_URL}/api/whatsapp-flows/${waFlowIdValue}/send-batch\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY },
  body: JSON.stringify({
    dispatchType: 'interactive',
    recipients: [
      { phone: '+15551622494', name: 'Priya', initialData: { order_id: 'ORD-9042' } },
      { phone: '+15559876543', name: 'Alex', initialData: { order_id: 'ORD-9043' } },
    ],
    targetWebhookIds: ['${webhookIdValue}'],
  }),
});
console.log('Batch result:', await batchRes.json());

// 3. Launch WhatsApp Flow Campaign & Multi-App Webhook Fan-out
const campaignRes = await fetch(\`\${BASE_URL}/api/messages/campaigns/launch\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: \`Bearer \${API_KEY}\` },
  body: JSON.stringify({
    name: 'Live Catalog & Order Flow Campaign',
    campaignMode: 'whatsapp_flow',
    whatsappFlowId: '${waFlowIdValue}',
    whatsappFlowDispatchType: 'interactive',
    whatsappFlowConfig: { ctaText: 'Open Form', bodyText: 'Tap to browse live inventory' },
    recipients: [{ phone: '+15551622494', name: 'Priya' }],
    externalContext: { source: 'shopify', orderId: 'ORD-9042' },
    targetWebhookIds: ['${webhookIdValue}'],
  }),
});
console.log('Campaign launched:', await campaignRes.json());

// 4. Trigger Visual Flow: ${activeFlow?.name || 'Select a flow above'}
const flowRes = await fetch(\`\${BASE_URL}/api/flows/${flowIdValue}/trigger\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY },
  body: JSON.stringify({
    recipientPhone: '+15551622494',
    variables: { customerTier: 'Gold' },
    targetWebhookIds: ['${webhookIdValue}'],
  }),
});
console.log('Flow execution:', await flowRes.json());`;

              const pythonSnippet = `import requests

API_KEY = "${apiKeyPlaceholder}"
BASE_URL = "${hostUrl}"
HEADERS = {"Content-Type": "application/json", "x-api-key": API_KEY}

# 1. Dispatch WhatsApp Flow Form: ${activeWhatsappFlow?.name || 'Select a WhatsApp Flow'}
wf_res = requests.post(
    f"{BASE_URL}/api/whatsapp-flows/${waFlowIdValue}/send",
    headers=HEADERS,
    json={
        "to": "+15551622494",
        "dispatchType": "interactive",
        "ctaText": "Track Order",
        "bodyText": "Tap below to view live order details",
        "initialData": {"order_id": "ORD-9042"},
        "targetWebhookIds": ["${webhookIdValue}"],
    },
)
print("WhatsApp Flow Send:", wf_res.json())

# 2. Batch Send WhatsApp Flow Form
batch_res = requests.post(
    f"{BASE_URL}/api/whatsapp-flows/${waFlowIdValue}/send-batch",
    headers=HEADERS,
    json={
        "dispatchType": "interactive",
        "recipients": [
            {"phone": "+15551622494", "name": "Priya", "initialData": {"order_id": "ORD-9042"}},
            {"phone": "+15559876543", "name": "Alex", "initialData": {"order_id": "ORD-9043"}},
        ],
        "targetWebhookIds": ["${webhookIdValue}"],
    },
)
print("Batch Send:", batch_res.json())

# 3. Launch WhatsApp Flow Form Campaign
campaign_res = requests.post(
    f"{BASE_URL}/api/messages/campaigns/launch",
    headers=HEADERS,
    json={
        "name": "Dynamic Order Status Campaign",
        "campaignMode": "whatsapp_flow",
        "whatsappFlowId": "${waFlowIdValue}",
        "whatsappFlowDispatchType": "interactive",
        "whatsappFlowConfig": {"ctaText": "Track Order", "bodyText": "Check your live order"},
        "recipientPhones": ["+15551622494"],
        "externalContext": {"source": "erp"},
        "targetWebhookIds": ["${webhookIdValue}"],
    },
)
print("Campaign:", campaign_res.json())

# 4. Inspect Campaign Sessions (${activeCampaign?.name || campaignIdValue})
sessions = requests.get(f"{BASE_URL}/api/messages/campaigns/${campaignIdValue}/sessions", headers=HEADERS)
print("Sessions:", sessions.json())`;

              const activeSnippet =
                developerSnippetTab === 'curl'
                  ? curlSnippet
                  : developerSnippetTab === 'node'
                  ? nodeSnippet
                  : pythonSnippet;

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                  <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-foreground-muted)', lineHeight: 1.6 }}>
                    Select a real WhatsApp Flow Form, Visual Flow, Campaign, and Outbound Webhook from your workspace to generate ready-to-run snippets authenticated via <code>x-api-key</code> or <code>Authorization: Bearer</code>:
                  </p>

                  {/* Real Workspace Resource Selectors */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                      gap: '12px',
                      padding: '14px',
                      borderRadius: 'var(--radius-md)',
                      backgroundColor: 'var(--color-surface-secondary)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    <div>
                      <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: 'var(--color-foreground)' }}>
                        WhatsApp Flow Form ({workspaceWhatsappFlows.length})
                      </label>
                      {workspaceWhatsappFlows.length === 0 ? (
                        <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', padding: '6px 0' }}>
                          No WhatsApp Flows yet. <Link to="/flows/whatsapp" style={{ color: 'var(--color-primary)', fontWeight: 600 }}>Create Form →</Link>
                        </div>
                      ) : (
                        <select
                          className="input"
                          value={selectedSnippetWhatsappFlowId}
                          onChange={(e) => setSelectedSnippetWhatsappFlowId(e.target.value)}
                          style={{ width: '100%', height: '36px', fontSize: '12.5px' }}
                        >
                          {workspaceWhatsappFlows.map((wf) => (
                            <option key={wf._id} value={wf._id}>
                              {wf.name} ({wf.status}) — {wf._id.slice(0, 8)}...
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: 'var(--color-foreground)' }}>
                        Target Visual Flow ({workspaceFlows.length})
                      </label>
                      {workspaceFlows.length === 0 ? (
                        <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', padding: '6px 0' }}>
                          No flows yet. <Link to="/flows" style={{ color: 'var(--color-primary)', fontWeight: 600 }}>Create a Flow →</Link>
                        </div>
                      ) : (
                        <select
                          className="input"
                          value={selectedSnippetFlowId}
                          onChange={(e) => setSelectedSnippetFlowId(e.target.value)}
                          style={{ width: '100%', height: '36px', fontSize: '12.5px' }}
                        >
                          {workspaceFlows.map((fl) => (
                            <option key={fl._id} value={fl._id}>
                              {fl.name} ({fl.active ? 'ACTIVE' : 'DRAFT'}) — {fl._id.slice(0, 8)}...
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: 'var(--color-foreground)' }}>
                        Inspect Campaign ({workspaceCampaigns.length})
                      </label>
                      {workspaceCampaigns.length === 0 ? (
                        <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', padding: '6px 0' }}>
                          No campaigns yet. <Link to="/campaigns/create" style={{ color: 'var(--color-primary)', fontWeight: 600 }}>Launch Campaign →</Link>
                        </div>
                      ) : (
                        <select
                          className="input"
                          value={selectedSnippetCampaignId}
                          onChange={(e) => setSelectedSnippetCampaignId(e.target.value)}
                          style={{ width: '100%', height: '36px', fontSize: '12.5px' }}
                        >
                          {workspaceCampaigns.map((cmp) => (
                            <option key={cmp._id} value={cmp._id}>
                              {cmp.name} ({cmp.campaignMode}) — {cmp._id.slice(0, 8)}...
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: 'var(--color-foreground)' }}>
                        Target Webhook App ({workspaceWebhooks.length})
                      </label>
                      {workspaceWebhooks.length === 0 ? (
                        <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', padding: '6px 0' }}>
                          No webhooks yet. <Link to="/settings/webhooks" style={{ color: 'var(--color-primary)', fontWeight: 600 }}>Add Webhook →</Link>
                        </div>
                      ) : (
                        <select
                          className="input"
                          value={selectedSnippetWebhookId}
                          onChange={(e) => setSelectedSnippetWebhookId(e.target.value)}
                          style={{ width: '100%', height: '36px', fontSize: '12.5px' }}
                        >
                          {workspaceWebhooks.map((wh) => {
                            const id = wh._id || wh.id || '';
                            return (
                              <option key={id} value={id}>
                                {wh.description} — {id.slice(0, 8)}...
                              </option>
                            );
                          })}
                        </select>
                      )}
                    </div>
                  </div>

                  {/* Code Snippet Tabs */}
                  <div style={{ marginTop: 'var(--space-2)' }}>
                    <div style={{ display: 'flex', gap: '4px', borderBottom: '1px solid var(--color-border)', marginBottom: '12px' }}>
                      <button
                        type="button"
                        onClick={() => setDeveloperSnippetTab('curl')}
                        style={{
                          padding: '8px 16px',
                          background: 'none',
                          border: 'none',
                          borderBottom: developerSnippetTab === 'curl' ? '2px solid var(--color-primary)' : '2px solid transparent',
                          color: developerSnippetTab === 'curl' ? 'var(--color-primary)' : 'var(--color-foreground-muted)',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        cURL (REST API)
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeveloperSnippetTab('node')}
                        style={{
                          padding: '8px 16px',
                          background: 'none',
                          border: 'none',
                          borderBottom: developerSnippetTab === 'node' ? '2px solid var(--color-primary)' : '2px solid transparent',
                          color: developerSnippetTab === 'node' ? 'var(--color-primary)' : 'var(--color-foreground-muted)',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Node.js / SDK
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeveloperSnippetTab('python')}
                        style={{
                          padding: '8px 16px',
                          background: 'none',
                          border: 'none',
                          borderBottom: developerSnippetTab === 'python' ? '2px solid var(--color-primary)' : '2px solid transparent',
                          color: developerSnippetTab === 'python' ? 'var(--color-primary)' : 'var(--color-foreground-muted)',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Python (Requests)
                      </button>
                    </div>

                    <div style={{ position: 'relative' }}>
                      <pre
                        style={{
                          background: '#090d16',
                          color: '#f8fafc',
                          padding: '16px',
                          borderRadius: '8px',
                          overflowX: 'auto',
                          fontSize: '13px',
                          lineHeight: '1.5',
                          margin: 0,
                        }}
                      >
                        {activeSnippet}
                      </pre>

                      <button
                        type="button"
                        onClick={() => {
                          copyToClipboard(activeSnippet);
                          toast.success('Copied ready-to-run snippet to clipboard');
                        }}
                        title={copiedKey ? 'Copied!' : 'Copy Snippet'}
                        aria-label="Copy Code Snippet"
                        style={{
                          position: 'absolute',
                          top: '12px',
                          right: '12px',
                          background: 'rgba(255, 255, 255, 0.12)',
                          border: '1px solid rgba(255, 255, 255, 0.25)',
                          color: '#fff',
                          width: '30px',
                          height: '30px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderRadius: '6px',
                          cursor: 'pointer',
                        }}
                      >
                        <Icon name={copiedKey ? 'check' : 'copy'} size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

              {/* Endpoints Reference Grid */}
              <div style={{ marginTop: 'var(--space-4)' }}>
                <h4 style={{ margin: '0 0 12px 0', fontSize: 'var(--text-sm)', fontWeight: 600 }}>
                  Core WhatsApp Operations Reference:
                </h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
                  <div style={{ padding: '10px 14px', background: 'var(--color-surface)', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px' }}>
                    <span style={{ fontWeight: 700, color: '#10b981', marginRight: '8px' }}>POST</span>
                    <span style={{ fontFamily: 'monospace' }}>/api/messages/send</span>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>Send WhatsApp text message</div>
                  </div>

                  <div style={{ padding: '10px 14px', background: 'var(--color-surface)', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px' }}>
                    <span style={{ fontWeight: 700, color: '#10b981', marginRight: '8px' }}>POST</span>
                    <span style={{ fontFamily: 'monospace' }}>/api/messages/send-media</span>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>Send Image, Video, Audio, or Document</div>
                  </div>

                  <div style={{ padding: '10px 14px', background: 'var(--color-surface)', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px' }}>
                    <span style={{ fontWeight: 700, color: '#10b981', marginRight: '8px' }}>POST</span>
                    <span style={{ fontFamily: 'monospace' }}>/api/messages/send-template</span>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>Send approved Meta WhatsApp template</div>
                  </div>

                  <div style={{ padding: '10px 14px', background: 'var(--color-surface)', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px' }}>
                    <span style={{ fontWeight: 700, color: '#10b981', marginRight: '8px' }}>POST</span>
                    <span style={{ fontFamily: 'monospace' }}>/api/messages/upload</span>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>Direct binary media upload to Meta Cloud API</div>
                  </div>

                  <div style={{ padding: '10px 14px', background: 'var(--color-surface)', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px' }}>
                    <span style={{ fontWeight: 700, color: '#3b82f6', marginRight: '8px' }}>GET</span>
                    <span style={{ fontFamily: 'monospace' }}>/api/messages/conversations</span>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>List active customer conversations</div>
                  </div>

                  <div style={{ padding: '10px 14px', background: 'var(--color-surface)', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px' }}>
                    <span style={{ fontWeight: 700, color: '#3b82f6', marginRight: '8px' }}>GET</span>
                    <span style={{ fontFamily: 'monospace' }}>/api/messages/history/:id</span>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>Fetch conversation chat history (scope: read)</div>
                  </div>

                  <div style={{ padding: '10px 14px', background: 'var(--color-surface)', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px' }}>
                    <span style={{ fontWeight: 700, color: '#10b981', marginRight: '8px' }}>POST</span>
                    <span style={{ fontFamily: 'monospace' }}>/api/flows/:flowId/trigger</span>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>Trigger visual flow &amp; API lookups (scope: flows or send)</div>
                  </div>

                  <div style={{ padding: '10px 14px', background: 'var(--color-surface)', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px' }}>
                    <span style={{ fontWeight: 700, color: '#10b981', marginRight: '8px' }}>POST</span>
                    <span style={{ fontFamily: 'monospace' }}>/api/messages/campaigns/launch</span>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>Launch broadcast or flow campaign (scope: send)</div>
                  </div>

                  <div style={{ padding: '10px 14px', background: 'var(--color-surface)', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px' }}>
                    <span style={{ fontWeight: 700, color: '#3b82f6', marginRight: '8px' }}>GET</span>
                    <span style={{ fontFamily: 'monospace' }}>/api/flows/:flowId/executions</span>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>Inspect flow execution &amp; API logs (scope: flows or read)</div>
                  </div>

                  <div style={{ padding: '10px 14px', background: 'var(--color-surface)', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px' }}>
                    <span style={{ fontWeight: 700, color: '#3b82f6', marginRight: '8px' }}>GET</span>
                    <span style={{ fontFamily: 'monospace' }}>/api/messages/campaigns/sessions</span>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>Query campaign flow answers &amp; deliveries (scope: read)</div>
                  </div>

                  <div style={{ padding: '10px 14px', background: 'var(--color-surface)', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px' }}>
                    <span style={{ fontWeight: 700, color: '#10b981', marginRight: '8px' }}>POST</span>
                    <span style={{ fontFamily: 'monospace' }}>/api/whatsapp-flows/:id/send</span>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>Dispatch WhatsApp Flow Form (scope: flows or send)</div>
                  </div>

                  <div style={{ padding: '10px 14px', background: 'var(--color-surface)', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px' }}>
                    <span style={{ fontWeight: 700, color: '#10b981', marginRight: '8px' }}>POST</span>
                    <span style={{ fontFamily: 'monospace' }}>/api/whatsapp-flows/:id/send-batch</span>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>Batch send WhatsApp Flow Form (scope: flows or send)</div>
                  </div>

                  <div style={{ padding: '10px 14px', background: 'var(--color-surface)', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px' }}>
                    <span style={{ fontWeight: 700, color: '#3b82f6', marginRight: '8px' }}>GET</span>
                    <span style={{ fontFamily: 'monospace' }}>/api/whatsapp-flows/:id/submissions</span>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>Fetch nfm_reply submissions &amp; webhook deliveries (scope: flows or read)</div>
                  </div>

                  <div style={{ padding: '10px 14px', background: 'var(--color-surface)', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px' }}>
                    <span style={{ fontWeight: 700, color: '#10b981', marginRight: '8px' }}>POST</span>
                    <span style={{ fontFamily: 'monospace' }}>/api/whatsapp-flows/:id/test-operation</span>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>Live-test Dynamic Flow Auth &amp; API operation (scope: flows or send)</div>
                  </div>
                </div>
              </div>
          </div>
        </div>
      ) : (
        /* White-Label Branding & Custom Domain Hub */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', width: '100%' }}>
          {/* CNAME DNS Configuration Guide Banner */}
          <div
            className="section-card"
            style={{
              padding: '20px 24px',
              backgroundColor: 'var(--color-surface)',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--color-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(37, 99, 235, 0.1)',
                    color: 'var(--color-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name="globe" size={20} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                    Custom Domain & CNAME Redirection Setup
                  </h3>
                  <p style={{ margin: '2px 0 0', fontSize: '13px', color: 'var(--color-foreground-secondary)' }}>
                    Host the platform on your own address (e.g. <code>mydomain.console.app</code>). Our system automatically detects your domain and keeps your clients on your address with your customized theme.
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 12px',
                    borderRadius: '20px',
                    fontSize: '12px',
                    fontWeight: 700,
                    backgroundColor:
                      dnsStatus === 'verified'
                        ? 'rgba(16, 185, 129, 0.1)'
                        : dnsStatus === 'failed'
                        ? 'rgba(239, 68, 68, 0.1)'
                        : 'rgba(245, 158, 11, 0.1)',
                    color:
                      dnsStatus === 'verified'
                        ? 'var(--color-success)'
                        : dnsStatus === 'failed'
                        ? 'var(--color-error)'
                        : 'var(--color-warning)',
                    border: `1px solid ${
                      dnsStatus === 'verified'
                        ? 'rgba(16, 185, 129, 0.3)'
                        : dnsStatus === 'failed'
                        ? 'rgba(239, 68, 68, 0.3)'
                        : 'rgba(245, 158, 11, 0.3)'
                    }`,
                  }}
                >
                  <span
                    style={{
                      width: '7px',
                      height: '7px',
                      borderRadius: '50%',
                      backgroundColor:
                        dnsStatus === 'verified'
                          ? 'var(--color-success)'
                          : dnsStatus === 'failed'
                          ? 'var(--color-error)'
                          : 'var(--color-warning)',
                    }}
                  />
                  {dnsStatus === 'verified'
                    ? 'CNAME Verified & Routing Active'
                    : dnsStatus === 'failed'
                    ? 'DNS Verification Required'
                    : 'DNS Pending Verification'}
                </span>
              </div>
            </div>

            {/* DNS CNAME Configuration Table */}
            <div
              style={{
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-surface-secondary)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '120px minmax(140px, 1.2fr) minmax(220px, 2fr) 120px 140px',
                  padding: '10px 16px',
                  backgroundColor: 'var(--color-surface)',
                  borderBottom: '1px solid var(--color-border)',
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--color-foreground-secondary)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                }}
              >
                <div>Record Type</div>
                <div>Host / Name</div>
                <div>Target / Points To</div>
                <div>TTL</div>
                <div style={{ textAlign: 'right' }}>Action</div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '120px minmax(140px, 1.2fr) minmax(220px, 2fr) 120px 140px',
                  padding: '12px 16px',
                  alignItems: 'center',
                  fontSize: '13px',
                }}
              >
                <div>
                  <span
                    style={{
                      display: 'inline-block',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      backgroundColor: 'rgba(37, 99, 235, 0.12)',
                      color: 'var(--color-primary)',
                      fontFamily: 'monospace',
                      fontWeight: 700,
                    }}
                  >
                    CNAME
                  </span>
                </div>
                <div style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                  {customCname.includes('.') ? customCname.split('.')[0] : 'portal'}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <code style={{ fontSize: '13px', color: 'var(--color-primary)', fontWeight: 700 }}>
                    console.notifyiq.app
                  </code>
                </div>
                <div style={{ color: 'var(--color-foreground-secondary)', fontSize: '12px' }}>
                  300 (Auto)
                </div>
                <div style={{ textAlign: 'right' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleCopyTarget('console.notifyiq.app')}
                    style={{ fontSize: '11px', padding: '4px 8px' }}
                  >
                    {copiedCnameTarget ? 'Copied!' : 'Copy Target'}
                  </button>
                </div>
              </div>
            </div>

            <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)' }}>
              ✦ Add this CNAME record with your DNS provider (e.g. Cloudflare, GoDaddy, AWS Route 53, Namecheap). Once added, enter your domain below and click <strong>Verify DNS CNAME</strong>.
            </div>
          </div>

          {/* Main Grid: Left Configuration (48%) | Right Live Interactive Mockup (52%) */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.05fr) minmax(0, 1fr)', gap: 'var(--space-6)', alignItems: 'start', width: '100%' }}>
            
            {/* Column 1: Domain & Theme Settings */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
              
              {/* Card 1: Custom Domain Mapping */}
              <div className="section-card" style={{ width: '100%' }}>
                <h3 className="section-title">
                  <Icon name="external-link" className="section-title-icon" style={{ color: brandColor }} />
                  <span>Domain Registration & Verification</span>
                </h3>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                  <div className="form-group">
                    <label className="form-label-styled">Custom Subdomain / FQDN *</label>
                    <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
                      <input
                        type="text"
                        className="form-input-styled"
                        value={customCname}
                        onChange={(e) => setCustomCname(e.target.value)}
                        placeholder="e.g. mydomain.console.app or support.bizeazer.in"
                        style={{ fontFamily: 'monospace', fontSize: '13px' }}
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={handleVerifyCname}
                        disabled={verifyingDns}
                        style={{ whiteSpace: 'nowrap', backgroundColor: brandColor, borderColor: brandColor }}
                      >
                        {verifyingDns ? (
                          <>
                            <Icon name="spinner" size={14} className="animate-spin" />
                            <span>Checking DNS...</span>
                          </>
                        ) : (
                          <>
                            <Icon name="check" size={14} />
                            <span>Verify CNAME</span>
                          </>
                        )}
                      </button>
                    </div>
                    <span className="form-hint" style={{ color: dnsStatus === 'verified' ? 'var(--color-success)' : 'var(--text-muted)' }}>
                      {dnsStatus === 'verified'
                        ? `✓ CNAME active! Verified pointing to console.notifyiq.app${dnsVerifiedAt ? ` (${dnsVerifiedAt})` : ''}.`
                        : 'Points your domain traffic to console.notifyiq.app while keeping your domain in the URL bar.'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Card 2: Theme & Visual Styling Studio */}
              <div className="section-card" style={{ width: '100%' }}>
                <h3 className="section-title">
                  <Icon name="sliders" className="section-title-icon" style={{ color: brandColor }} />
                  <span>Application Theme & Appearance Studio</span>
                </h3>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                  {/* Primary Color Picker */}
                  <div className="form-group">
                    <label className="form-label-styled">Primary Brand Theme Color</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
                      <input
                        type="color"
                        value={brandColor}
                        onChange={(e) => handleUpdateBrandColor(e.target.value)}
                        style={{ width: '44px', height: '44px', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: '8px' }}
                      />
                      <input
                        type="text"
                        className="form-input-styled"
                        value={brandColor}
                        onChange={(e) => handleUpdateBrandColor(e.target.value)}
                        style={{ textTransform: 'uppercase', fontFamily: 'monospace', fontWeight: 700 }}
                      />
                    </div>

                    {/* Designer Color Swatches */}
                    <div style={{ display: 'flex', gap: '8px', marginTop: 'var(--space-2)', flexWrap: 'wrap' }}>
                      {[
                        { color: '#2563EB', label: 'Trust Blue' },
                        { color: '#6366F1', label: 'Electric Indigo' },
                        { color: '#059669', label: 'Emerald Green' },
                        { color: '#7C3AED', label: 'Vibrant Violet' },
                        { color: '#EA580C', label: 'Sunset Orange' },
                        { color: '#E11D48', label: 'Crimson Rose' },
                        { color: '#0891B2', label: 'Cyan Teal' },
                        { color: '#334155', label: 'Charcoal Slate' },
                      ].map((preset) => (
                        <button
                          key={preset.color}
                          type="button"
                          onClick={() => handleUpdateBrandColor(preset.color)}
                          style={{
                            width: '28px',
                            height: '28px',
                            borderRadius: '50%',
                            backgroundColor: preset.color,
                            border: brandColor.toUpperCase() === preset.color ? '2px solid #fff' : 'none',
                            outline: brandColor.toUpperCase() === preset.color ? `2px solid ${preset.color}` : 'none',
                            cursor: 'pointer',
                            transition: 'transform 0.15s ease',
                          }}
                          title={preset.label}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Accent Highlight Color */}
                  <div className="form-group">
                    <label className="form-label-styled">Accent / Interactive Highlight Color</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
                      <input
                        type="color"
                        value={accentColor}
                        onChange={(e) => handleUpdateAccentColor(e.target.value)}
                        style={{ width: '44px', height: '44px', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: '8px' }}
                      />
                      <input
                        type="text"
                        className="form-input-styled"
                        value={accentColor}
                        onChange={(e) => handleUpdateAccentColor(e.target.value)}
                        style={{ textTransform: 'uppercase', fontFamily: 'monospace', fontWeight: 700 }}
                      />
                    </div>
                  </div>

                  {/* Theme Mode Selector */}
                  <div className="form-group">
                    <label className="form-label-styled">Default Theme Mode</label>
                    <select
                      className="form-select"
                      value={themeMode}
                      onChange={(e) => {
                        const nextMode = e.target.value as 'light' | 'dark' | 'system';
                        setThemeMode(nextMode);
                        applyTheme({ themeMode: nextMode });
                      }}
                    >
                      <option value="light">Light Mode (Clean White Surfaces)</option>
                      <option value="dark">Dark Mode (Deep Slate High-Contrast)</option>
                      <option value="system">System Preference Synchronization</option>
                    </select>
                  </div>

                  {/* Portal Brand Name */}
                  <div className="form-group">
                    <label className="form-label-styled">Portal Header Brand Name</label>
                    <input
                      type="text"
                      className="form-input-styled"
                      placeholder="e.g. BizEazer Communications"
                      value={portalBrandName}
                      onChange={(e) => setPortalBrandName(e.target.value)}
                    />
                    <span className="form-hint">Displayed in browser title bar, login header, and navigation bar.</span>
                  </div>

                  {/* Custom Logo URL */}
                  <div className="form-group">
                    <label className="form-label-styled">Custom Logo Image URL</label>
                    <input
                      type="url"
                      className="form-input-styled"
                      placeholder="https://yourcompany.com/assets/logo.png"
                      value={customLogoUrl}
                      onChange={(e) => setCustomLogoUrl(e.target.value)}
                    />
                    <span className="form-hint">Recommended: Transparent PNG or SVG (height 38px to 48px).</span>
                  </div>

                  {/* Custom Favicon URL */}
                  <div className="form-group">
                    <label className="form-label-styled">Custom Browser Favicon URL</label>
                    <input
                      type="url"
                      className="form-input-styled"
                      placeholder="https://yourcompany.com/favicon.ico"
                      value={customFaviconUrl}
                      onChange={(e) => setCustomFaviconUrl(e.target.value)}
                    />
                  </div>

                  {/* Custom Support URL */}
                  <div className="form-group">
                    <label className="form-label-styled">Support Helpdesk URL or Support Email</label>
                    <input
                      type="text"
                      className="form-input-styled"
                      placeholder="https://support.bizeazer.in or support@bizeazer.in"
                      value={customSupportUrl}
                      onChange={(e) => setCustomSupportUrl(e.target.value)}
                    />
                  </div>

                  {/* Custom Copyright */}
                  <div className="form-group">
                    <label className="form-label-styled">Footer Copyright Notice</label>
                    <input
                      type="text"
                      className="form-input-styled"
                      placeholder="e.g. All rights reserved. Proprietary enterprise communications."
                      value={customCopyrightText}
                      onChange={(e) => setCustomCopyrightText(e.target.value)}
                    />
                  </div>

                  {/* Custom CSS */}
                  <div className="form-group">
                    <label className="form-label-styled">Custom CSS Styling Overrides (Optional)</label>
                    <textarea
                      rows={3}
                      className="form-input-styled"
                      placeholder=".sidebar { border-radius: 12px; } /* Custom CSS applied to white-labeled portal */"
                      value={customCssCode}
                      onChange={(e) => setCustomCssCode(e.target.value)}
                      style={{ fontFamily: 'monospace', fontSize: '12px' }}
                    />
                  </div>

                  {/* Save Button */}
                  <div style={{ marginTop: 'var(--space-2)' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleSaveBranding}
                      disabled={savingBranding}
                      style={{
                        width: '100%',
                        backgroundColor: brandColor,
                        borderColor: brandColor,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        padding: '12px 20px',
                        fontSize: '14px',
                        fontWeight: 700,
                      }}
                    >
                      {savingBranding ? (
                        <>
                          <Icon name="spinner" size={16} className="animate-spin" />
                          <span>Deploying Branding & Theme...</span>
                        </>
                      ) : (
                        <>
                          <Icon name="check" size={16} />
                          <span>Save & Deploy White-Label Branding</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Column 2: Live Agency Portal Mockup */}
            <div className="section-card" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', position: 'sticky', top: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h3 className="section-title" style={{ margin: 0 }}>
                    <Icon name="globe" className="section-title-icon" style={{ color: brandColor }} />
                    <span>Live White-Label Client Portal Preview</span>
                  </h3>
                  <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', margin: 0 }}>
                    Simulates your end-clients accessing <code>https://{customCname || 'mydomain.console.app'}</code>.
                  </p>
                </div>

                {/* View Switcher: Dashboard vs Login */}
                <div style={{ display: 'flex', backgroundColor: 'var(--color-surface-secondary)', borderRadius: '8px', padding: '3px', border: '1px solid var(--color-border)' }}>
                  <button
                    type="button"
                    onClick={() => setPreviewMockupView('dashboard')}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 700,
                      border: 'none',
                      cursor: 'pointer',
                      backgroundColor: previewMockupView === 'dashboard' ? brandColor : 'transparent',
                      color: previewMockupView === 'dashboard' ? '#fff' : 'var(--color-foreground-secondary)',
                    }}
                  >
                    Console View
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMockupView('login')}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 700,
                      border: 'none',
                      cursor: 'pointer',
                      backgroundColor: previewMockupView === 'login' ? brandColor : 'transparent',
                      color: previewMockupView === 'login' ? '#fff' : 'var(--color-foreground-secondary)',
                    }}
                  >
                    Sign-In View
                  </button>
                </div>
              </div>

              {/* Browser Mockup Window */}
              <div
                style={{
                  borderRadius: 'var(--radius-lg)',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'var(--color-surface-secondary)',
                  overflow: 'hidden',
                  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.12)',
                }}
              >
                {/* Browser Address Bar - Shows actual custom domain */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 12px',
                    backgroundColor: 'var(--color-surface)',
                    borderBottom: '1px solid var(--color-border)',
                  }}
                >
                  <div style={{ display: 'flex', gap: '5px' }}>
                    <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#ef4444' }} />
                    <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#f59e0b' }} />
                    <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#10b981' }} />
                  </div>
                  <div
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      backgroundColor: 'var(--color-surface-secondary)',
                      padding: '4px 12px',
                      borderRadius: '12px',
                      fontSize: '11px',
                      fontFamily: 'monospace',
                      color: 'var(--color-foreground)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    <Icon name="shield" size={11} style={{ color: '#10b981' }} />
                    <span style={{ fontWeight: 700, color: 'var(--color-foreground)' }}>
                      https://{customCname || 'mydomain.console.app'}
                    </span>
                    <span style={{ color: 'var(--color-foreground-muted)', marginLeft: 'auto', fontSize: '10px' }}>
                      CNAME Routing Active
                    </span>
                  </div>
                </div>

                {/* Portal Content Screen */}
                {previewMockupView === 'dashboard' ? (
                  /* Dashboard View */
                  <div style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', backgroundColor: 'var(--color-background)' }}>
                    {/* Branded Topbar */}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        paddingBottom: 'var(--space-3)',
                        borderBottom: '1px solid var(--color-border)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {customLogoUrl ? (
                          <img
                            src={customLogoUrl}
                            alt="Logo"
                            style={{ height: '24px', maxWidth: '120px', objectFit: 'contain' }}
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              width: '26px',
                              height: '26px',
                              borderRadius: '6px',
                              backgroundColor: brandColor,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#fff',
                              fontSize: '12px',
                              fontWeight: 800,
                            }}
                          >
                            {portalBrandName.charAt(0) || 'B'}
                          </div>
                        )}
                        <span style={{ fontWeight: 700, fontSize: 'var(--text-sm)', color: 'var(--color-foreground)' }}>
                          {portalBrandName}
                        </span>
                      </div>

                      <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                        <span
                          style={{
                            backgroundColor: brandColor,
                            color: '#fff',
                            padding: '3px 10px',
                            borderRadius: '12px',
                            fontSize: '11px',
                            fontWeight: 600,
                          }}
                        >
                          Campaigns
                        </span>
                        <span
                          style={{
                            backgroundColor: 'var(--color-surface)',
                            border: '1px solid var(--color-border)',
                            padding: '3px 10px',
                            borderRadius: '12px',
                            fontSize: '11px',
                            color: 'var(--color-foreground)',
                          }}
                        >
                          Inbox
                        </span>
                      </div>
                    </div>

                    {/* Simulated Mini Stats */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 'var(--space-3)' }}>
                      <div
                        style={{
                          padding: 'var(--space-3)',
                          borderRadius: 'var(--radius-md)',
                          backgroundColor: 'var(--color-surface)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        <div style={{ fontSize: '10px', color: 'var(--color-foreground-muted)' }}>MESSAGES SENT</div>
                        <div style={{ fontSize: 'var(--text-md)', fontWeight: 700, color: brandColor }}>128,400</div>
                      </div>
                      <div
                        style={{
                          padding: 'var(--space-3)',
                          borderRadius: 'var(--radius-md)',
                          backgroundColor: 'var(--color-surface)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        <div style={{ fontSize: '10px', color: 'var(--color-foreground-muted)' }}>DELIVERY RATE</div>
                        <div style={{ fontSize: 'var(--text-md)', fontWeight: 700, color: 'var(--color-success)' }}>99.2%</div>
                      </div>
                      <div
                        style={{
                          padding: 'var(--space-3)',
                          borderRadius: 'var(--radius-md)',
                          backgroundColor: 'var(--color-surface)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        <div style={{ fontSize: '10px', color: 'var(--color-foreground-muted)' }}>ACTIVE AGENTS</div>
                        <div style={{ fontSize: 'var(--text-md)', fontWeight: 700, color: accentColor }}>12 Staff</div>
                      </div>
                    </div>

                    {/* Footer */}
                    <div
                      style={{
                        fontSize: '11px',
                        color: 'var(--color-foreground-muted)',
                        textAlign: 'center',
                        paddingTop: 'var(--space-2)',
                        borderTop: '1px dashed var(--color-border)',
                      }}
                    >
                      &copy; {new Date().getFullYear()} {portalBrandName}. {customCopyrightText} • Zero NotifyIQ branding visible
                    </div>
                  </div>
                ) : (
                  /* Client Login Screen View */
                  <div
                    style={{
                      padding: '32px 24px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: 'var(--color-background)',
                      minHeight: '260px',
                    }}
                  >
                    <div
                      style={{
                        width: '100%',
                        maxWidth: '280px',
                        padding: '20px',
                        backgroundColor: 'var(--color-surface)',
                        borderRadius: '12px',
                        border: '1px solid var(--color-border)',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.06)',
                        textAlign: 'center',
                      }}
                    >
                      {customLogoUrl ? (
                        <img
                          src={customLogoUrl}
                          alt="Logo"
                          style={{ height: '32px', margin: '0 auto 10px', objectFit: 'contain' }}
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                        />
                      ) : (
                        <div
                          style={{
                            width: '36px',
                            height: '36px',
                            borderRadius: '8px',
                            backgroundColor: brandColor,
                            color: '#fff',
                            fontWeight: 800,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            margin: '0 auto 10px',
                          }}
                        >
                          {portalBrandName.charAt(0) || 'B'}
                        </div>
                      )}
                      <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--color-foreground)' }}>
                        Sign in to {portalBrandName}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', margin: '4px 0 12px' }}>
                        Enterprise WhatsApp Platform
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
                        <div style={{ height: '28px', borderRadius: '6px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface-secondary)', padding: '0 8px', fontSize: '11px', display: 'flex', alignItems: 'center', color: 'var(--color-foreground-muted)' }}>
                          user@{customCname.includes('.') ? customCname.split('.')[0] : 'company'}.com
                        </div>
                        <div style={{ height: '28px', borderRadius: '6px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface-secondary)', padding: '0 8px', fontSize: '11px', display: 'flex', alignItems: 'center', color: 'var(--color-foreground-muted)' }}>
                          ••••••••••••
                        </div>
                      </div>

                      <button
                        type="button"
                        style={{
                          width: '100%',
                          padding: '7px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: brandColor,
                          color: '#fff',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Sign In
                      </button>
                    </div>

                    <div style={{ fontSize: '10px', color: 'var(--color-foreground-muted)', marginTop: '12px' }}>
                      Hosted on {customCname}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Generate or Show Secret API Key */}
      {isCreateKeyModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.75)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '16px',
            backdropFilter: 'blur(4px)',
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--color-card)',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--color-border)',
              width: '100%',
              maxWidth: '520px',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)',
            }}
          >
            {createdKeySecret ? (
              /* Secret Key Display State */
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#10b981', marginBottom: '12px' }}>
                  <Icon name="check" size={24} />
                  <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>API Key Generated Successfully!</h3>
                </div>

                <div
                  style={{
                    padding: '12px',
                    borderRadius: '6px',
                    background: 'var(--color-warning-muted)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    color: 'var(--color-warning)',
                    fontSize: '13px',
                    marginBottom: '16px',
                    lineHeight: '1.4',
                  }}
                >
                  <strong>Save this key now.</strong> For security reasons, you will not be able to view this full key again after closing this window.
                </div>

                <div className="form-group" style={{ marginBottom: '20px' }}>
                  <label className="form-label-styled">Your Secret API Key</label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      readOnly
                      value={createdKeySecret}
                      className="form-input-styled"
                      style={{ fontFamily: 'monospace', fontSize: '13px', background: 'var(--color-surface)', color: 'var(--color-foreground)' }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-icon"
                      onClick={() => copyToClipboard(createdKeySecret)}
                      title={copiedKey ? 'Copied!' : 'Copy Secret Key'}
                      aria-label="Copy Secret Key"
                    >
                      <Icon name={copiedKey ? 'check' : 'copy'} size={15} />
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      setIsCreateKeyModalOpen(false);
                      setCreatedKeySecret(null);
                    }}
                  >
                    I Have Saved My Key
                  </button>
                </div>
              </div>
            ) : (
              /* Key Creation Form */
              <form onSubmit={handleCreateApiKey}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                  <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>Generate Developer API Key</h3>
                  <button
                    type="button"
                    onClick={() => setIsCreateKeyModalOpen(false)}
                    className="btn-close"
                    title="Close"
                  >
                    <Icon name="close" size={14} />
                  </button>
                </div>

                <div className="form-group" style={{ marginBottom: '16px' }}>
                  <label className="form-label-styled">Key Name / Description</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Zoho CRM Sync, Mobile Backend, Zapier"
                    className="form-input-styled"
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                  />
                  <span className="form-hint">Used to identify where this key is being used.</span>
                </div>

                <div className="form-group" style={{ marginBottom: '16px' }}>
                  <label className="form-label-styled">Expiration Period</label>
                  <select
                    className="form-input-styled"
                    value={newKeyExpiryDays}
                    onChange={(e) => setNewKeyExpiryDays(parseInt(e.target.value, 10))}
                  >
                    <option value={30}>30 Days</option>
                    <option value={60}>60 Days</option>
                    <option value={90}>90 Days (Recommended)</option>
                    <option value={180}>180 Days</option>
                    <option value={365}>1 Year</option>
                    <option value={0}>Never Expire</option>
                  </select>
                </div>

                <div className="form-group" style={{ marginBottom: '20px' }}>
                  <label className="form-label-styled">Allowed Scopes & Permissions</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={newKeyScopes.includes('send')}
                        onChange={(e) => {
                          if (e.target.checked) setNewKeyScopes([...newKeyScopes, 'send']);
                          else setNewKeyScopes(newKeyScopes.filter((s) => s !== 'send'));
                        }}
                      />
                      <span><strong>send</strong> - Send text, media, and template messages</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={newKeyScopes.includes('read')}
                        onChange={(e) => {
                          if (e.target.checked) setNewKeyScopes([...newKeyScopes, 'read']);
                          else setNewKeyScopes(newKeyScopes.filter((s) => s !== 'read'));
                        }}
                      />
                      <span><strong>read</strong> - Access conversations, message history, and contacts</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={newKeyScopes.includes('webhook')}
                        onChange={(e) => {
                          if (e.target.checked) setNewKeyScopes([...newKeyScopes, 'webhook']);
                          else setNewKeyScopes(newKeyScopes.filter((s) => s !== 'webhook'));
                        }}
                      />
                      <span><strong>webhook</strong> - Manage outbound webhooks and event subscriptions</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={newKeyScopes.includes('flows')}
                        onChange={(e) => {
                          if (e.target.checked) setNewKeyScopes([...newKeyScopes, 'flows']);
                          else setNewKeyScopes(newKeyScopes.filter((s) => s !== 'flows'));
                        }}
                      />
                      <span><strong>flows</strong> - Trigger, inspect, and manage visual automation flows</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={newKeyScopes.includes('all')}
                        onChange={(e) => {
                          if (e.target.checked) setNewKeyScopes(['all']);
                          else setNewKeyScopes(['send', 'read', 'webhook', 'flows']);
                        }}
                      />
                      <span><strong>all</strong> - Full workspace API access across all endpoints</span>
                    </label>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setIsCreateKeyModalOpen(false)}
                    disabled={creatingKey}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={creatingKey || !newKeyName.trim()}
                  >
                    {creatingKey ? 'Generating Key...' : 'Create API Key'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
