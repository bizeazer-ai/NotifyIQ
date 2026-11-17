import React, { useState, useEffect } from 'react';
import { Layers, Plus, RefreshCw, Check, X, Edit, Zap, Shield, Cpu, Sparkles } from 'lucide-react';
import { adminFetch } from '../../lib/api';

interface PlanFeatures {
  broadcasting?: boolean;
  autoReply?: boolean;
  leadsTracker?: boolean;
  outboundWebhooks?: boolean;
  apiKeys?: boolean;
  aiFeatures?: boolean;
  customBranding?: boolean;
}

interface SubscriptionPlan {
  _id?: string;
  planId: string;
  name: string;
  description: string;
  priceMonthlyInr: number;
  priceMonthlyUsd: number;
  priceYearlyInr: number;
  priceYearlyUsd: number;
  aiMonthlyTokenLimit: number;
  aiMonthlySpendCapUsd: number;
  features: PlanFeatures;
  maxContacts: number;
  maxCampaignsMonthly: number;
  isActive: boolean;
  isPublic: boolean;
}

export const SubscriptionPlansPage: React.FC = () => {
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Modal State (Create / Edit)
  const [showModal, setShowModal] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Form Fields
  const [planId, setPlanId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priceMonthlyInr, setPriceMonthlyInr] = useState('3999');
  const [priceMonthlyUsd, setPriceMonthlyUsd] = useState('49');
  const [priceYearlyInr, setPriceYearlyInr] = useState('38390');
  const [priceYearlyUsd, setPriceYearlyUsd] = useState('470');
  const [aiMonthlyTokenLimit, setAiMonthlyTokenLimit] = useState('500000');
  const [aiMonthlySpendCapUsd, setAiMonthlySpendCapUsd] = useState('25');
  const [maxContacts, setMaxContacts] = useState('10000');
  const [maxCampaignsMonthly, setMaxCampaignsMonthly] = useState('50');
  const [isActive, setIsActive] = useState(true);
  const [isPublic, setIsPublic] = useState(true);

  // Feature Flags
  const [broadcasting, setBroadcasting] = useState(true);
  const [autoReply, setAutoReply] = useState(true);
  const [leadsTracker, setLeadsTracker] = useState(true);
  const [outboundWebhooks, setOutboundWebhooks] = useState(true);
  const [apiKeys, setApiKeys] = useState(true);
  const [aiFeatures, setAiFeatures] = useState(true);
  const [customBranding, setCustomBranding] = useState(false);

  const fetchPlans = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminFetch('/api/admin/billing/plans');
      setPlans(res.data || res || []);
    } catch (err: any) {
      setError(err.message || 'Failed to load subscription plans');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPlans();
  }, []);

  const openCreateModal = () => {
    setEditingPlanId(null);
    setPlanId('');
    setName('');
    setDescription('');
    setPriceMonthlyInr('3999');
    setPriceMonthlyUsd('49');
    setPriceYearlyInr('38390');
    setPriceYearlyUsd('470');
    setAiMonthlyTokenLimit('500000');
    setAiMonthlySpendCapUsd('25');
    setMaxContacts('10000');
    setMaxCampaignsMonthly('50');
    setIsActive(true);
    setIsPublic(true);
    setBroadcasting(true);
    setAutoReply(true);
    setLeadsTracker(true);
    setOutboundWebhooks(true);
    setApiKeys(true);
    setAiFeatures(true);
    setCustomBranding(false);
    setShowModal(true);
  };

  const openEditModal = (plan: SubscriptionPlan) => {
    setEditingPlanId(plan.planId);
    setPlanId(plan.planId);
    setName(plan.name);
    setDescription(plan.description || '');
    setPriceMonthlyInr(String(plan.priceMonthlyInr ?? 0));
    setPriceMonthlyUsd(String(plan.priceMonthlyUsd ?? 0));
    setPriceYearlyInr(String(plan.priceYearlyInr ?? 0));
    setPriceYearlyUsd(String(plan.priceYearlyUsd ?? 0));
    setAiMonthlyTokenLimit(String(plan.aiMonthlyTokenLimit ?? 0));
    setAiMonthlySpendCapUsd(String(plan.aiMonthlySpendCapUsd ?? 0));
    setMaxContacts(String(plan.maxContacts ?? 1000));
    setMaxCampaignsMonthly(String(plan.maxCampaignsMonthly ?? 0));
    setIsActive(plan.isActive);
    setIsPublic(plan.isPublic);
    setBroadcasting(Boolean(plan.features?.broadcasting));
    setAutoReply(Boolean(plan.features?.autoReply));
    setLeadsTracker(Boolean(plan.features?.leadsTracker));
    setOutboundWebhooks(Boolean(plan.features?.outboundWebhooks));
    setApiKeys(Boolean(plan.features?.apiKeys));
    setAiFeatures(Boolean(plan.features?.aiFeatures));
    setCustomBranding(Boolean(plan.features?.customBranding));
    setShowModal(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name,
        description,
        priceMonthlyInr: parseFloat(priceMonthlyInr) || 0,
        priceMonthlyUsd: parseFloat(priceMonthlyUsd) || 0,
        priceYearlyInr: parseFloat(priceYearlyInr) || 0,
        priceYearlyUsd: parseFloat(priceYearlyUsd) || 0,
        aiMonthlyTokenLimit: parseInt(aiMonthlyTokenLimit, 10) || 0,
        aiMonthlySpendCapUsd: parseFloat(aiMonthlySpendCapUsd) || 0,
        maxContacts: parseInt(maxContacts, 10) || 100,
        maxCampaignsMonthly: parseInt(maxCampaignsMonthly, 10) || 0,
        isActive,
        isPublic,
        features: {
          broadcasting,
          autoReply,
          leadsTracker,
          outboundWebhooks,
          apiKeys,
          aiFeatures,
          customBranding,
        },
      };

      if (editingPlanId) {
        await adminFetch(`/api/admin/billing/plans/${editingPlanId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        alert(`Plan '${editingPlanId}' updated successfully!`);
      } else {
        await adminFetch('/api/admin/billing/plans', {
          method: 'POST',
          body: JSON.stringify({
            ...payload,
            planId: planId.toLowerCase().trim(),
          }),
        });
        alert(`New Plan '${planId}' created successfully!`);
      }

      setShowModal(false);
      fetchPlans();
    } catch (err: any) {
      alert(err.message || 'Failed to save subscription plan');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (targetPlanId: string) => {
    try {
      await adminFetch(`/api/admin/billing/plans/${targetPlanId}/toggle`, {
        method: 'PATCH',
      });
      fetchPlans();
    } catch (err: any) {
      alert(err.message || 'Failed to toggle plan status');
    }
  };

  return (
    <div style={{ padding: '24px', maxWidth: '1400px', margin: '0 auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: 700, margin: 0, color: 'var(--admin-text-primary)' }}>
            Subscription Master & AI Limit Controls
          </h1>
          <p style={{ margin: '4px 0 0', color: 'var(--admin-text-secondary)', fontSize: '14px' }}>
            Manage SaaS tier pricing, service-level feature locks, monthly AI token quotas, and spend ceilings dynamically.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '12px' }}>
          <button
            onClick={openCreateModal}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 18px',
              borderRadius: '8px',
              backgroundColor: 'var(--color-blue-600)',
              color: '#FFF',
              border: 'none',
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            <Plus size={16} /> Create Plan Tier
          </button>
          <button
            onClick={fetchPlans}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 16px',
              borderRadius: '8px',
              backgroundColor: '#FFF',
              border: '1px solid var(--admin-card-border)',
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div style={{ backgroundColor: 'var(--color-red-50)', padding: '12px 16px', borderRadius: '8px', marginBottom: '20px', color: 'var(--color-red-600)', fontSize: '14px' }}>
          {error}
        </div>
      )}

      {/* Plans Grid */}
      {loading ? (
        <div style={{ padding: '40px', textAlign: 'center', color: 'var(--admin-text-muted)' }}>Loading subscription plans...</div>
      ) : plans.length === 0 ? (
        <div style={{ padding: '40px', textAlign: 'center', color: 'var(--admin-text-muted)' }}>No subscription plans found.</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: '20px', marginBottom: '32px' }}>
          {plans.map((p) => {
            const isFree = p.planId === 'free';
            const isEnterprise = p.planId === 'enterprise';

            return (
              <div
                key={p.planId}
                style={{
                  backgroundColor: 'var(--admin-card-bg)',
                  border: isEnterprise ? '2px solid var(--color-blue-600)' : '1px solid var(--admin-card-border)',
                  borderRadius: '12px',
                  padding: '24px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
                }}
              >
                <div>
                  {/* Plan Top Header */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '20px', fontWeight: 700, color: 'var(--admin-text-primary)' }}>{p.name}</span>
                        <span style={{
                          fontSize: '11px',
                          textTransform: 'uppercase',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '12px',
                          backgroundColor: p.isActive ? 'var(--color-emerald-50)' : 'var(--color-slate-100)',
                          color: p.isActive ? 'var(--color-emerald-700)' : 'var(--color-slate-600)',
                        }}>
                          {p.isActive ? 'Active' : 'Disabled'}
                        </span>
                      </div>
                      <span style={{ fontSize: '12px', color: 'var(--admin-text-muted)', fontFamily: 'monospace' }}>ID: {p.planId}</span>
                    </div>

                    <button
                      onClick={() => openEditModal(p)}
                      title="Edit Plan"
                      style={{
                        padding: '6px 10px',
                        borderRadius: '6px',
                        border: '1px solid var(--admin-card-border)',
                        backgroundColor: '#FFF',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '12px',
                        fontWeight: 600,
                      }}
                    >
                      <Edit size={13} /> Edit
                    </button>
                  </div>

                  <p style={{ fontSize: '13px', color: 'var(--admin-text-secondary)', marginBottom: '16px', minHeight: '36px' }}>
                    {p.description || 'Standard plan tier for platform workspaces.'}
                  </p>

                  {/* Pricing Overview */}
                  <div style={{ backgroundColor: 'var(--color-slate-50)', padding: '12px 14px', borderRadius: '8px', marginBottom: '16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '4px' }}>
                      <span style={{ color: 'var(--admin-text-secondary)' }}>Monthly Rate:</span>
                      <span style={{ fontWeight: 700, color: 'var(--admin-text-primary)' }}>
                        ₹{p.priceMonthlyInr?.toLocaleString() || 0} / ${p.priceMonthlyUsd || 0} USD
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--admin-text-muted)' }}>
                      <span>Annual Billed:</span>
                      <span>₹{p.priceYearlyInr?.toLocaleString() || 0} / ${p.priceYearlyUsd || 0} USD</span>
                    </div>
                  </div>

                  {/* AI Token & Spend Cap Box */}
                  <div style={{
                    backgroundColor: isFree ? 'var(--color-slate-50)' : 'rgba(59, 130, 246, 0.05)',
                    border: '1px solid rgba(59, 130, 246, 0.15)',
                    padding: '12px 14px',
                    borderRadius: '8px',
                    marginBottom: '16px',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: 'var(--color-blue-700)', marginBottom: '6px' }}>
                      <Cpu size={14} /> AI Intelligence Allocation
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '2px' }}>
                      <span style={{ color: 'var(--admin-text-secondary)' }}>Monthly Token Quota:</span>
                      <span style={{ fontWeight: 700, color: isFree ? 'var(--color-red-600)' : 'var(--admin-text-primary)' }}>
                        {p.aiMonthlyTokenLimit ? `${(p.aiMonthlyTokenLimit / 1000).toLocaleString()}k tokens` : '0 tokens (Locked)'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--admin-text-muted)' }}>
                      <span>Monthly Spend Cap:</span>
                      <span>${p.aiMonthlySpendCapUsd || 0} USD</span>
                    </div>
                  </div>

                  {/* Feature Locks Matrix */}
                  <div style={{ marginBottom: '16px' }}>
                    <span style={{ fontSize: '11px', textTransform: 'uppercase', fontWeight: 700, color: 'var(--admin-text-muted)', display: 'block', marginBottom: '8px' }}>
                      Feature Entitlements
                    </span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontSize: '12px' }}>
                      {[
                        { label: 'Broadcasting', active: p.features?.broadcasting },
                        { label: 'AI Auto-Reply', active: p.features?.autoReply },
                        { label: 'Leads Tracker', active: p.features?.leadsTracker },
                        { label: 'Outbound Webhooks', active: p.features?.outboundWebhooks },
                        { label: 'REST API Keys', active: p.features?.apiKeys },
                        { label: 'AI Knowledge / RAG', active: p.features?.aiFeatures },
                        { label: 'White-Label Branding', active: p.features?.customBranding },
                      ].map((f) => (
                        <div key={f.label} style={{ display: 'flex', alignItems: 'center', gap: '6px', color: f.active ? 'var(--color-emerald-700)' : 'var(--color-slate-400)' }}>
                          {f.active ? <Check size={14} color="var(--color-emerald-600)" /> : <X size={14} color="var(--color-slate-400)" />}
                          <span style={{ fontWeight: f.active ? 600 : 400 }}>{f.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Limits */}
                  <div style={{ borderTop: '1px solid var(--admin-card-border)', paddingTop: '12px', display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--admin-text-secondary)' }}>
                    <span>Max Contacts: <strong>{p.maxContacts?.toLocaleString() || 'Unlimited'}</strong></span>
                    <span>Monthly Campaigns: <strong>{p.maxCampaignsMonthly || 'Unlimited'}</strong></span>
                  </div>
                </div>

                {/* Card Actions */}
                <div style={{ marginTop: '20px', borderTop: '1px solid var(--admin-card-border)', paddingTop: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '11px', color: 'var(--admin-text-muted)' }}>
                    {p.isPublic ? 'Publicly Listed on Checkout' : 'Private / Custom Tier'}
                  </span>
                  <button
                    onClick={() => handleToggleActive(p.planId)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: '1px solid var(--admin-card-border)',
                      backgroundColor: p.isActive ? 'var(--color-red-50)' : 'var(--color-emerald-50)',
                      color: p.isActive ? 'var(--color-red-700)' : 'var(--color-emerald-700)',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {p.isActive ? 'Disable Tier' : 'Enable Tier'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Plan Modal */}
      {showModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '20px',
        }}>
          <div style={{
            backgroundColor: '#FFF',
            borderRadius: '12px',
            width: '100%',
            maxWidth: '680px',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: '28px',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid var(--admin-card-border)', paddingBottom: '12px' }}>
              <h2 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>
                {editingPlanId ? `Edit Plan Tier: ${editingPlanId}` : 'Create New Subscription Plan'}
              </h2>
              <button
                onClick={() => setShowModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--admin-text-muted)' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSavePlan}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Plan ID (Unique)</label>
                  <input
                    type="text"
                    disabled={!!editingPlanId}
                    required
                    value={planId}
                    onChange={(e) => setPlanId(e.target.value.toLowerCase().replace(/[^a-z0-9-_]/g, ''))}
                    placeholder="e.g. enterprise-pro"
                    style={{ width: '100%', padding: '9px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Display Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Enterprise Plus"
                    style={{ width: '100%', padding: '9px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                  />
                </div>
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Marketing description of what this tier offers"
                  style={{ width: '100%', padding: '9px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                />
              </div>

              {/* Pricing row */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', marginBottom: '16px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>Monthly INR</label>
                  <input
                    type="number"
                    required
                    value={priceMonthlyInr}
                    onChange={(e) => setPriceMonthlyInr(e.target.value)}
                    style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>Monthly USD</label>
                  <input
                    type="number"
                    required
                    value={priceMonthlyUsd}
                    onChange={(e) => setPriceMonthlyUsd(e.target.value)}
                    style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>Yearly INR</label>
                  <input
                    type="number"
                    required
                    value={priceYearlyInr}
                    onChange={(e) => setPriceYearlyInr(e.target.value)}
                    style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>Yearly USD</label>
                  <input
                    type="number"
                    required
                    value={priceYearlyUsd}
                    onChange={(e) => setPriceYearlyUsd(e.target.value)}
                    style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                  />
                </div>
              </div>

              {/* AI Token & Spend Cap row */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>AI Monthly Tokens Limit</label>
                  <input
                    type="number"
                    required
                    value={aiMonthlyTokenLimit}
                    onChange={(e) => setAiMonthlyTokenLimit(e.target.value)}
                    placeholder="e.g. 500000"
                    style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                  />
                  <span style={{ fontSize: '11px', color: 'var(--admin-text-muted)' }}>0 tokens strictly enforces Free tier block.</span>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Monthly Spend Cap (USD)</label>
                  <input
                    type="number"
                    required
                    value={aiMonthlySpendCapUsd}
                    onChange={(e) => setAiMonthlySpendCapUsd(e.target.value)}
                    placeholder="e.g. 25"
                    style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                  />
                  <span style={{ fontSize: '11px', color: 'var(--admin-text-muted)' }}>Ceiling before AI calls are halted.</span>
                </div>
              </div>

              {/* Feature checkboxes */}
              <div style={{ backgroundColor: 'var(--color-slate-50)', padding: '16px', borderRadius: '8px', marginBottom: '20px' }}>
                <span style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '10px' }}>
                  Service-Level Feature Entitlements
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '13px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={broadcasting} onChange={(e) => setBroadcasting(e.target.checked)} />
                    Broadcasting (Bulk Campaigns)
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={autoReply} onChange={(e) => setAutoReply(e.target.checked)} />
                    AI Auto-Reply & Flows
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={leadsTracker} onChange={(e) => setLeadsTracker(e.target.checked)} />
                    AI Leads Tracker
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={outboundWebhooks} onChange={(e) => setOutboundWebhooks(e.target.checked)} />
                    Outbound Webhooks
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={apiKeys} onChange={(e) => setApiKeys(e.target.checked)} />
                    Developer REST API Keys
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={aiFeatures} onChange={(e) => setAiFeatures(e.target.checked)} />
                    AI Vector Knowledge Base
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={customBranding} onChange={(e) => setCustomBranding(e.target.checked)} />
                    White-Label Branding
                  </label>
                </div>
              </div>

              {/* Contacts & Limits */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '20px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Max Contacts</label>
                  <input
                    type="number"
                    value={maxContacts}
                    onChange={(e) => setMaxContacts(e.target.value)}
                    style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Monthly Campaigns Limit</label>
                  <input
                    type="number"
                    value={maxCampaignsMonthly}
                    onChange={(e) => setMaxCampaignsMonthly(e.target.value)}
                    style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                  />
                </div>
              </div>

              {/* Toggles */}
              <div style={{ display: 'flex', gap: '24px', marginBottom: '24px', fontSize: '13px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
                  Active Tier
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
                  Public on Pricing Table
                </label>
              </div>

              {/* Submit Buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  style={{
                    padding: '9px 16px',
                    borderRadius: '6px',
                    border: '1px solid var(--admin-card-border)',
                    backgroundColor: '#FFF',
                    fontWeight: 600,
                    fontSize: '13px',
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  style={{
                    padding: '9px 20px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--color-blue-600)',
                    color: '#FFF',
                    border: 'none',
                    fontWeight: 600,
                    fontSize: '13px',
                    cursor: 'pointer',
                  }}
                >
                  {saving ? 'Saving...' : editingPlanId ? 'Update Plan' : 'Create Plan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
