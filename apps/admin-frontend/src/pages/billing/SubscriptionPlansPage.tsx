import React, { useState, useEffect } from 'react';
import {
  Plus,
  RefreshCw,
  Check,
  X,
  Edit,
  Cpu,
  Globe,
  Trash2,
  Sliders,
  Layers,
} from 'lucide-react';
import { adminFetch } from '../../lib/api';

interface CurrencyPriceEntry {
  monthly: number;
  yearly: number;
}

interface CurrencyPriceRow {
  currency: string;
  monthly: string;
  yearly: string;
}

interface PlatformFeatureItem {
  _id?: string;
  key: string;
  name: string;
  description?: string;
  category?: string;
  isActive: boolean;
}

interface PlanFeatures {
  broadcasting?: boolean;
  autoReply?: boolean;
  leadsTracker?: boolean;
  outboundWebhooks?: boolean;
  apiKeys?: boolean;
  aiFeatures?: boolean;
  customBranding?: boolean;
  [key: string]: boolean | undefined;
}

interface SubscriptionPlan {
  _id?: string;
  planId: string;
  name: string;
  description: string;
  priceMonthlyInr?: number;
  priceMonthlyUsd?: number;
  priceYearlyInr?: number;
  priceYearlyUsd?: number;
  currencyPricing?: Record<string, CurrencyPriceEntry>;
  aiMonthlyTokenLimit: number;
  aiMonthlySpendCapUsd: number;
  features?: PlanFeatures;
  entitlements?: Record<string, boolean>;
  maxContacts: number;
  maxCampaignsMonthly: number;
  isActive: boolean;
  isPublic: boolean;
}

const COMMON_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AUD', 'CAD', 'SGD', 'AED', 'JPY'];

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  AUD: 'A$',
  CAD: 'C$',
  SGD: 'S$',
  AED: 'AED ',
};

const FEATURE_CATEGORIES = ['messaging', 'automation', 'crm', 'developer', 'ai', 'enterprise', 'general'];

function snakeToCamel(key: string): string {
  return key.replace(/_([a-z0-9])/g, (_, char: string) => char.toUpperCase());
}

function formatMoney(amount: number, currency: string): string {
  const code = currency.toUpperCase();
  const sym = CURRENCY_SYMBOLS[code] || `${code} `;
  return `${sym}${Number(amount || 0).toLocaleString()}`;
}

function resolvePlanCurrencyPricing(plan: SubscriptionPlan): Record<string, CurrencyPriceEntry> {
  if (plan.currencyPricing && Object.keys(plan.currencyPricing).length > 0) {
    return plan.currencyPricing;
  }
  const derived: Record<string, CurrencyPriceEntry> = {};
  if (plan.priceMonthlyInr !== undefined || plan.priceYearlyInr !== undefined) {
    derived.INR = {
      monthly: Number(plan.priceMonthlyInr ?? 0),
      yearly: Number(plan.priceYearlyInr ?? 0),
    };
  }
  if (plan.priceMonthlyUsd !== undefined || plan.priceYearlyUsd !== undefined) {
    derived.USD = {
      monthly: Number(plan.priceMonthlyUsd ?? 0),
      yearly: Number(plan.priceYearlyUsd ?? 0),
    };
  }
  return derived;
}

function resolvePlanEntitlement(plan: SubscriptionPlan, featureKey: string): boolean {
  if (plan.entitlements && Object.prototype.hasOwnProperty.call(plan.entitlements, featureKey)) {
    return Boolean(plan.entitlements[featureKey]);
  }
  const camel = snakeToCamel(featureKey);
  if (plan.features && Object.prototype.hasOwnProperty.call(plan.features, camel)) {
    return Boolean(plan.features[camel]);
  }
  return false;
}

export const SubscriptionPlansPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'plans' | 'features'>('plans');
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [platformFeatures, setPlatformFeatures] = useState<PlatformFeatureItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Plan Modal State (Create / Edit)
  const [showModal, setShowModal] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Plan Form Fields
  const [planId, setPlanId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [currencyRows, setCurrencyRows] = useState<CurrencyPriceRow[]>([
    { currency: 'INR', monthly: '3999', yearly: '38390' },
    { currency: 'USD', monthly: '49', yearly: '470' },
  ]);
  const [newCurrencyCode, setNewCurrencyCode] = useState('EUR');
  const [aiMonthlyTokenLimit, setAiMonthlyTokenLimit] = useState('500000');
  const [aiMonthlySpendCapUsd, setAiMonthlySpendCapUsd] = useState('25');
  const [maxContacts, setMaxContacts] = useState('10000');
  const [maxCampaignsMonthly, setMaxCampaignsMonthly] = useState('50');
  const [isActive, setIsActive] = useState(true);
  const [isPublic, setIsPublic] = useState(true);
  const [entitlementsForm, setEntitlementsForm] = useState<Record<string, boolean>>({});

  // Create Platform Feature Modal State
  const [showFeatureModal, setShowFeatureModal] = useState(false);
  const [savingFeature, setSavingFeature] = useState(false);
  const [newFeatKey, setNewFeatKey] = useState('');
  const [newFeatName, setNewFeatName] = useState('');
  const [newFeatDesc, setNewFeatDesc] = useState('');
  const [newFeatCategory, setNewFeatCategory] = useState('general');

  const fetchAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [plansRes, featuresRes] = await Promise.all([
        adminFetch('/api/admin/billing/plans'),
        adminFetch('/api/admin/billing/features'),
      ]);
      setPlans(plansRes.data || plansRes || []);
      setPlatformFeatures(featuresRes.data || featuresRes || []);
    } catch (err: any) {
      setError(err.message || 'Failed to load subscription plans and feature catalog');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, []);

  const openCreateModal = () => {
    setEditingPlanId(null);
    setPlanId('');
    setName('');
    setDescription('');
    setCurrencyRows([
      { currency: 'INR', monthly: '3999', yearly: '38390' },
      { currency: 'USD', monthly: '49', yearly: '470' },
    ]);
    setNewCurrencyCode('EUR');
    setAiMonthlyTokenLimit('500000');
    setAiMonthlySpendCapUsd('25');
    setMaxContacts('10000');
    setMaxCampaignsMonthly('50');
    setIsActive(true);
    setIsPublic(true);

    const defaults: Record<string, boolean> = {};
    for (const feat of platformFeatures) {
      defaults[feat.key] = feat.key !== 'custom_branding';
    }
    setEntitlementsForm(defaults);
    setShowModal(true);
  };

  const openEditModal = (plan: SubscriptionPlan) => {
    setEditingPlanId(plan.planId);
    setPlanId(plan.planId);
    setName(plan.name);
    setDescription(plan.description || '');

    const pricingMap = resolvePlanCurrencyPricing(plan);
    const rows: CurrencyPriceRow[] = Object.entries(pricingMap).map(([curr, entry]) => ({
      currency: curr.toUpperCase(),
      monthly: String(entry?.monthly ?? 0),
      yearly: String(entry?.yearly ?? 0),
    }));
    setCurrencyRows(
      rows.length > 0
        ? rows
        : [
            { currency: 'INR', monthly: '0', yearly: '0' },
            { currency: 'USD', monthly: '0', yearly: '0' },
          ],
    );

    setAiMonthlyTokenLimit(String(plan.aiMonthlyTokenLimit ?? 0));
    setAiMonthlySpendCapUsd(String(plan.aiMonthlySpendCapUsd ?? 0));
    setMaxContacts(String(plan.maxContacts ?? 1000));
    setMaxCampaignsMonthly(String(plan.maxCampaignsMonthly ?? 0));
    setIsActive(plan.isActive);
    setIsPublic(plan.isPublic);

    const entMap: Record<string, boolean> = {};
    for (const feat of platformFeatures) {
      entMap[feat.key] = resolvePlanEntitlement(plan, feat.key);
    }
    // Preserve any extra keys already on plan.entitlements
    if (plan.entitlements) {
      for (const [k, v] of Object.entries(plan.entitlements)) {
        if (!(k in entMap)) entMap[k] = Boolean(v);
      }
    }
    setEntitlementsForm(entMap);
    setShowModal(true);
  };

  const handleAddCurrencyRow = () => {
    const code = newCurrencyCode.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) {
      alert('Please enter a valid 3-letter ISO-4217 currency code (e.g. EUR, GBP, AUD).');
      return;
    }
    if (currencyRows.some((r) => r.currency === code)) {
      alert(`Currency '${code}' is already configured on this plan.`);
      return;
    }
    setCurrencyRows([...currencyRows, { currency: code, monthly: '0', yearly: '0' }]);
    const nextSuggested = COMMON_CURRENCIES.find(
      (c) => c !== code && !currencyRows.some((r) => r.currency === c),
    );
    setNewCurrencyCode(nextSuggested || '');
  };

  const handleUpdateCurrencyRow = (
    index: number,
    field: 'monthly' | 'yearly',
    value: string,
  ) => {
    setCurrencyRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    );
  };

  const handleRemoveCurrencyRow = (index: number) => {
    if (currencyRows.length <= 1) {
      alert('A plan must have at least one configured currency.');
      return;
    }
    setCurrencyRows((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (currencyRows.length === 0) {
      alert('Configure at least one currency rate before saving.');
      return;
    }

    setSaving(true);
    try {
      const currencyPricing: Record<string, CurrencyPriceEntry> = {};
      for (const row of currencyRows) {
        const code = row.currency.trim().toUpperCase();
        if (!/^[A-Z]{3}$/.test(code)) {
          throw new Error(`Invalid ISO-4217 currency code: ${row.currency}`);
        }
        const monthly = Number(row.monthly);
        const yearly = Number(row.yearly);
        if (Number.isNaN(monthly) || monthly < 0 || Number.isNaN(yearly) || yearly < 0) {
          throw new Error(`Invalid negative or non-numeric price for ${code}`);
        }
        currencyPricing[code] = { monthly, yearly };
      }

      const payload: Record<string, any> = {
        name,
        description,
        currencyPricing,
        ...(currencyPricing.INR
          ? {
              priceMonthlyInr: currencyPricing.INR.monthly,
              priceYearlyInr: currencyPricing.INR.yearly,
            }
          : {}),
        ...(currencyPricing.USD
          ? {
              priceMonthlyUsd: currencyPricing.USD.monthly,
              priceYearlyUsd: currencyPricing.USD.yearly,
            }
          : {}),
        aiMonthlyTokenLimit: parseInt(aiMonthlyTokenLimit, 10) || 0,
        aiMonthlySpendCapUsd: parseFloat(aiMonthlySpendCapUsd) || 0,
        maxContacts: parseInt(maxContacts, 10) || 100,
        maxCampaignsMonthly: parseInt(maxCampaignsMonthly, 10) || 0,
        isActive,
        isPublic,
        entitlements: entitlementsForm,
        features: {
          broadcasting: Boolean(entitlementsForm.broadcasting),
          autoReply: Boolean(entitlementsForm.auto_reply),
          leadsTracker: Boolean(entitlementsForm.leads_tracker),
          outboundWebhooks: Boolean(entitlementsForm.outbound_webhooks),
          apiKeys: Boolean(entitlementsForm.api_keys),
          aiFeatures: Boolean(entitlementsForm.ai_features),
          customBranding: Boolean(entitlementsForm.custom_branding),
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
      fetchAll();
    } catch (err: any) {
      alert(err.message || 'Failed to save subscription plan');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePlanActive = async (targetPlanId: string) => {
    try {
      await adminFetch(`/api/admin/billing/plans/${targetPlanId}/toggle`, {
        method: 'PATCH',
      });
      fetchAll();
    } catch (err: any) {
      alert(err.message || 'Failed to toggle plan status');
    }
  };

  const handleCreateFeature = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingFeature(true);
    try {
      await adminFetch('/api/admin/billing/features', {
        method: 'POST',
        body: JSON.stringify({
          key: newFeatKey.trim().toLowerCase(),
          name: newFeatName.trim(),
          description: newFeatDesc.trim(),
          category: newFeatCategory,
          isActive: true,
        }),
      });
      setNewFeatKey('');
      setNewFeatName('');
      setNewFeatDesc('');
      setNewFeatCategory('general');
      setShowFeatureModal(false);
      await fetchAll();
    } catch (err: any) {
      alert(err.message || 'Failed to create platform feature');
    } finally {
      setSavingFeature(false);
    }
  };

  const handleToggleFeatureActive = async (feat: PlatformFeatureItem) => {
    try {
      await adminFetch(`/api/admin/billing/features/${feat.key}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !feat.isActive }),
      });
      await fetchAll();
    } catch (err: any) {
      alert(err.message || 'Failed to update platform feature');
    }
  };

  return (
    <div style={{ padding: '24px', maxWidth: '1400px', margin: '0 auto' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          marginBottom: '20px',
        }}
      >
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: 700, margin: 0, color: 'var(--admin-text-primary)' }}>
            Subscription Master, Multi-Currency & Feature Controls
          </h1>
          <p style={{ margin: '4px 0 0', color: 'var(--admin-text-secondary)', fontSize: '14px' }}>
            Configure dynamic ISO-4217 currency pricing, manage database-driven platform features, and enforce plan entitlements without code deployments.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            onClick={() => setShowFeatureModal(true)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 16px',
              borderRadius: '8px',
              backgroundColor: 'var(--color-slate-900)',
              color: '#FFF',
              border: 'none',
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            <Sliders size={15} /> Register Feature
          </button>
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
            onClick={fetchAll}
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

      {/* View Switcher Tabs */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          borderBottom: '1px solid var(--admin-card-border)',
          marginBottom: '24px',
        }}
      >
        <button
          onClick={() => setActiveTab('plans')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '10px 16px',
            border: 'none',
            borderBottom: activeTab === 'plans' ? '2px solid var(--color-blue-600)' : '2px solid transparent',
            background: 'none',
            color: activeTab === 'plans' ? 'var(--color-blue-600)' : 'var(--admin-text-secondary)',
            fontWeight: 600,
            fontSize: '14px',
            cursor: 'pointer',
          }}
        >
          <Layers size={15} /> Subscription Plans ({plans.length})
        </button>
        <button
          onClick={() => setActiveTab('features')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '10px 16px',
            border: 'none',
            borderBottom: activeTab === 'features' ? '2px solid var(--color-blue-600)' : '2px solid transparent',
            background: 'none',
            color: activeTab === 'features' ? 'var(--color-blue-600)' : 'var(--admin-text-secondary)',
            fontWeight: 600,
            fontSize: '14px',
            cursor: 'pointer',
          }}
        >
          <Sliders size={15} /> Platform Features Catalog ({platformFeatures.length})
        </button>
      </div>

      {error && (
        <div
          style={{
            backgroundColor: 'var(--color-red-50)',
            padding: '12px 16px',
            borderRadius: '8px',
            marginBottom: '20px',
            color: 'var(--color-red-600)',
            fontSize: '14px',
          }}
        >
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ padding: '40px', textAlign: 'center', color: 'var(--admin-text-muted)' }}>
          Loading subscription plans & dynamic feature catalog...
        </div>
      ) : activeTab === 'features' ? (
        /* Platform Features Catalog Table */
        <div
          style={{
            backgroundColor: 'var(--admin-card-bg)',
            border: '1px solid var(--admin-card-border)',
            borderRadius: '12px',
            overflow: 'hidden',
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ backgroundColor: 'var(--color-slate-50)', textAlign: 'left', borderBottom: '1px solid var(--admin-card-border)' }}>
                <th style={{ padding: '12px 16px' }}>Feature Key</th>
                <th style={{ padding: '12px 16px' }}>Display Name</th>
                <th style={{ padding: '12px 16px' }}>Category</th>
                <th style={{ padding: '12px 16px' }}>Status</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {platformFeatures.map((feat) => (
                <tr key={feat.key} style={{ borderBottom: '1px solid var(--admin-card-border)' }}>
                  <td style={{ padding: '12px 16px', fontFamily: 'monospace', fontWeight: 600 }}>
                    {feat.key}
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <div style={{ fontWeight: 600, color: 'var(--admin-text-primary)' }}>{feat.name}</div>
                    {feat.description && (
                      <div style={{ fontSize: '12px', color: 'var(--admin-text-muted)', marginTop: '2px' }}>
                        {feat.description}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '12px 16px', textTransform: 'capitalize' }}>
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: '12px',
                        backgroundColor: 'var(--color-slate-100)',
                        fontSize: '11px',
                        fontWeight: 600,
                      }}
                    >
                      {feat.category || 'general'}
                    </span>
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <span
                      style={{
                        fontSize: '11px',
                        textTransform: 'uppercase',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: '12px',
                        backgroundColor: feat.isActive ? 'var(--color-emerald-50)' : 'var(--color-red-50)',
                        color: feat.isActive ? 'var(--color-emerald-700)' : 'var(--color-red-700)',
                      }}
                    >
                      {feat.isActive ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                    <button
                      onClick={() => handleToggleFeatureActive(feat)}
                      style={{
                        padding: '5px 12px',
                        borderRadius: '6px',
                        border: '1px solid var(--admin-card-border)',
                        backgroundColor: '#FFF',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {feat.isActive ? 'Disable Globally' : 'Enable Globally'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : plans.length === 0 ? (
        <div style={{ padding: '40px', textAlign: 'center', color: 'var(--admin-text-muted)' }}>
          No subscription plans found.
        </div>
      ) : (
        /* Plans Grid */
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))',
            gap: '20px',
            marginBottom: '32px',
          }}
        >
          {plans.map((p) => {
            const isFree = p.planId === 'free';
            const isEnterprise = p.planId === 'enterprise';
            const pricingMap = resolvePlanCurrencyPricing(p);
            const currencyEntries = Object.entries(pricingMap);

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
                        <span style={{ fontSize: '20px', fontWeight: 700, color: 'var(--admin-text-primary)' }}>
                          {p.name}
                        </span>
                        <span
                          style={{
                            fontSize: '11px',
                            textTransform: 'uppercase',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '12px',
                            backgroundColor: p.isActive ? 'var(--color-emerald-50)' : 'var(--color-slate-100)',
                            color: p.isActive ? 'var(--color-emerald-700)' : 'var(--color-slate-600)',
                          }}
                        >
                          {p.isActive ? 'Active' : 'Disabled'}
                        </span>
                      </div>
                      <span style={{ fontSize: '12px', color: 'var(--admin-text-muted)', fontFamily: 'monospace' }}>
                        ID: {p.planId}
                      </span>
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

                  {/* Multi-Currency Pricing Matrix */}
                  <div style={{ backgroundColor: 'var(--color-slate-50)', padding: '12px 14px', borderRadius: '8px', marginBottom: '16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', textTransform: 'uppercase', fontWeight: 700, color: 'var(--admin-text-muted)', marginBottom: '8px' }}>
                      <Globe size={13} /> Configured Currency Rates ({currencyEntries.length})
                    </div>
                    {currencyEntries.length === 0 ? (
                      <div style={{ fontSize: '12px', color: 'var(--color-red-600)' }}>
                        No currency rates configured — checkout blocked for workspaces.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {currencyEntries.map(([curr, entry]) => (
                          <div key={curr} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px' }}>
                            <span style={{ fontWeight: 700, fontFamily: 'monospace', color: 'var(--admin-text-secondary)' }}>
                              {curr}
                            </span>
                            <span style={{ color: 'var(--admin-text-primary)', fontWeight: 600 }}>
                              {formatMoney(entry.monthly, curr)}/mo{' '}
                              <span style={{ color: 'var(--admin-text-muted)', fontWeight: 400 }}>
                                ({formatMoney(entry.yearly, curr)}/yr)
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* AI Token & Spend Cap Box */}
                  <div
                    style={{
                      backgroundColor: isFree ? 'var(--color-slate-50)' : 'rgba(59, 130, 246, 0.05)',
                      border: '1px solid rgba(59, 130, 246, 0.15)',
                      padding: '12px 14px',
                      borderRadius: '8px',
                      marginBottom: '16px',
                    }}
                  >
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

                  {/* Dynamic Feature Entitlements Matrix */}
                  <div style={{ marginBottom: '16px' }}>
                    <span style={{ fontSize: '11px', textTransform: 'uppercase', fontWeight: 700, color: 'var(--admin-text-muted)', display: 'block', marginBottom: '8px' }}>
                      Dynamic Feature Entitlements
                    </span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontSize: '12px' }}>
                      {platformFeatures.map((feat) => {
                        const enabled = resolvePlanEntitlement(p, feat.key);
                        return (
                          <div
                            key={feat.key}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              color: !feat.isActive
                                ? 'var(--color-red-400)'
                                : enabled
                                  ? 'var(--color-emerald-700)'
                                  : 'var(--color-slate-400)',
                              textDecoration: !feat.isActive ? 'line-through' : 'none',
                            }}
                            title={`${feat.key}${!feat.isActive ? ' (Globally Disabled)' : ''}`}
                          >
                            {enabled && feat.isActive ? (
                              <Check size={14} color="var(--color-emerald-600)" />
                            ) : (
                              <X size={14} color="var(--color-slate-400)" />
                            )}
                            <span style={{ fontWeight: enabled ? 600 : 400 }}>{feat.name}</span>
                          </div>
                        );
                      })}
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
                    onClick={() => handleTogglePlanActive(p.planId)}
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
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: '#FFF',
              borderRadius: '12px',
              width: '100%',
              maxWidth: '720px',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '28px',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)',
            }}
          >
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

              {/* Dynamic Multi-Currency Pricing Editor */}
              <div style={{ backgroundColor: 'var(--color-slate-50)', padding: '16px', borderRadius: '8px', marginBottom: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Globe size={14} /> Multi-Currency Pricing (ISO-4217)
                  </span>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <input
                      type="text"
                      maxLength={3}
                      list="iso-currency-options"
                      value={newCurrencyCode}
                      onChange={(e) => setNewCurrencyCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
                      placeholder="EUR"
                      style={{ width: '74px', padding: '5px 8px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '12px', fontFamily: 'monospace' }}
                    />
                    <datalist id="iso-currency-options">
                      {COMMON_CURRENCIES.map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                    <button
                      type="button"
                      onClick={handleAddCurrencyRow}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '6px',
                        border: 'none',
                        backgroundColor: 'var(--color-blue-600)',
                        color: '#FFF',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      + Add Currency
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {currencyRows.map((row, idx) => (
                    <div
                      key={row.currency}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '90px 1fr 1fr 36px',
                        gap: '10px',
                        alignItems: 'center',
                      }}
                    >
                      <span
                        style={{
                          padding: '8px',
                          borderRadius: '6px',
                          backgroundColor: '#FFF',
                          border: '1px solid var(--admin-card-border)',
                          fontFamily: 'monospace',
                          fontWeight: 700,
                          fontSize: '13px',
                          textAlign: 'center',
                        }}
                      >
                        {row.currency}
                      </span>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', color: 'var(--admin-text-muted)' }}>
                          Monthly ({row.currency})
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          required
                          value={row.monthly}
                          onChange={(e) => handleUpdateCurrencyRow(idx, 'monthly', e.target.value)}
                          style={{ width: '100%', padding: '7px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', color: 'var(--admin-text-muted)' }}>
                          Yearly ({row.currency})
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          required
                          value={row.yearly}
                          onChange={(e) => handleUpdateCurrencyRow(idx, 'yearly', e.target.value)}
                          style={{ width: '100%', padding: '7px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveCurrencyRow(idx)}
                        title={`Remove ${row.currency}`}
                        style={{
                          marginTop: '14px',
                          padding: '7px',
                          borderRadius: '6px',
                          border: '1px solid var(--color-red-200)',
                          backgroundColor: 'var(--color-red-50)',
                          color: 'var(--color-red-600)',
                          cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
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

              {/* Dynamic Feature Entitlements Checkboxes */}
              <div style={{ backgroundColor: 'var(--color-slate-50)', padding: '16px', borderRadius: '8px', marginBottom: '20px' }}>
                <span style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '10px' }}>
                  Dynamic Platform Feature Entitlements ({platformFeatures.length} catalog features)
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '13px' }}>
                  {platformFeatures.map((feat) => (
                    <label
                      key={feat.key}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '8px',
                        cursor: 'pointer',
                        opacity: feat.isActive ? 1 : 0.6,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(entitlementsForm[feat.key])}
                        onChange={(e) =>
                          setEntitlementsForm((prev) => ({
                            ...prev,
                            [feat.key]: e.target.checked,
                          }))
                        }
                        style={{ marginTop: '3px' }}
                      />
                      <div>
                        <div style={{ fontWeight: 600 }}>
                          {feat.name}
                          {!feat.isActive && (
                            <span style={{ color: 'var(--color-red-600)', fontSize: '11px', marginLeft: '6px' }}>
                              (Disabled)
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '11px', fontFamily: 'monospace', color: 'var(--admin-text-muted)' }}>
                          {feat.key}
                        </div>
                      </div>
                    </label>
                  ))}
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

      {/* Register New Dynamic Platform Feature Modal */}
      {showFeatureModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: '#FFF',
              borderRadius: '12px',
              width: '100%',
              maxWidth: '480px',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--admin-card-border)', paddingBottom: '10px' }}>
              <h2 style={{ fontSize: '17px', fontWeight: 700, margin: 0 }}>
                Register Dynamic Platform Feature
              </h2>
              <button
                onClick={() => setShowFeatureModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--admin-text-muted)' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleCreateFeature}>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>
                  Feature Key (lowercase snake_case)
                </label>
                <input
                  type="text"
                  required
                  value={newFeatKey}
                  onChange={(e) =>
                    setNewFeatKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                  }
                  placeholder="e.g. whatsapp_flows"
                  style={{ width: '100%', padding: '9px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px', fontFamily: 'monospace' }}
                />
              </div>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  value={newFeatName}
                  onChange={(e) => setNewFeatName(e.target.value)}
                  placeholder="e.g. WhatsApp Interactive Flows"
                  style={{ width: '100%', padding: '9px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                />
              </div>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>
                  Category
                </label>
                <select
                  value={newFeatCategory}
                  onChange={(e) => setNewFeatCategory(e.target.value)}
                  style={{ width: '100%', padding: '9px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px', backgroundColor: '#FFF' }}
                >
                  {FEATURE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat.charAt(0).toUpperCase() + cat.slice(1)}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>
                  Description
                </label>
                <textarea
                  rows={2}
                  value={newFeatDesc}
                  onChange={(e) => setNewFeatDesc(e.target.value)}
                  placeholder="Short description shown to admins and upgrade prompts"
                  style={{ width: '100%', padding: '9px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', fontSize: '13px' }}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setShowFeatureModal(false)}
                  style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid var(--admin-card-border)', backgroundColor: '#FFF', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingFeature}
                  style={{ padding: '8px 18px', borderRadius: '6px', border: 'none', backgroundColor: 'var(--color-blue-600)', color: '#FFF', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}
                >
                  {savingFeature ? 'Creating...' : 'Create Feature'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
