import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { WholesaleUsageContract as WholesaleUsageResponse, InvoiceContract as Invoice } from '@notifyiq/schemas';
import { apiClient } from '../../lib/api/apiClient';
import { Icon } from '../../components/ui/Icon';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { EmptyState } from '../../components/ui/EmptyState';
import { toast, swal } from '../../lib/alerts';
import { CheckoutModal } from '../../components/billing/CheckoutModal';
import { AddPaymentMethodModal } from '../../components/billing/AddPaymentMethodModal';
import type { BillingAddress, PaymentMethod } from '../../components/billing/types';

interface ItemizedInvoice {
  invoiceNumber: string;
  date: string;
  paidAt: string;
  status: string;
  paymentGateway: string;
  paymentMethodUsed: string;
  transactionId: string;
  plan: string;
  currency: string;
  baseAmount: number;
  gstAmount: number;
  totalAmount: number;
  gstRate: string;
  hsnSacCode: string;
  seller: {
    legalName: string;
    brandName: string;
    website: string;
    description: string;
    gstin: string;
    hsnCode: string;
    address: string;
    supportEmail: string;
  };
  buyer: {
    workspaceName: string;
    companyName: string;
    taxId: string;
    billingEmail: string;
    phone: string;
    address: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  lineItems: Array<{
    description: string;
    hsnSac: string;
    quantity: number;
    unitPrice: number;
    taxAmount: number;
    total: number;
  }>;
}

interface MetaFreeTierMetrics {
  freeTierLimit: number;
  usedConversations: number;
  usedFreeConversations: number;
  remainingFreeConversations: number;
  paidConversations: number;
  percentUsed: number;
}

interface MessagingMetrics {
  totalOutbound: number;
  totalInbound: number;
  templateMessages: number;
  totalMessages: number;
  wholesaleRate: number;
  accruedWholesaleCost: number;
}

interface WorkspaceUsageMetricsResponse {
  metaFreeTier: MetaFreeTierMetrics;
  messaging: MessagingMetrics;
  wholesale: {
    isAgency: boolean;
    subAccountsCount: number;
    accruedCost: number;
    currency: string;
  };
  subscription: {
    plan: string;
    subscriptionStatus: string;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  };
  billingPeriod: {
    startOfMonth: string;
    endOfMonth: string;
  };
}

interface AiUsageSummary {
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCost: number;
  eventCount: number;
  monthlyLimit: number;
  remainingTokens: number;
  percentUsed: number;
  plan: string;
  spendCap: number;
}

interface AiFeatureBreakdown {
  feature: string;
  label: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCost: number;
  count: number;
  percentage: number;
}

interface AiModelBreakdown {
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCost: number;
  count: number;
}

interface AiEventItem {
  _id: string;
  feature: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCost: number;
  createdAt: string;
}

interface DetailedAiUsageResponse {
  summary: AiUsageSummary;
  breakdownByFeature: AiFeatureBreakdown[];
  breakdownByModel: AiModelBreakdown[];
  recentEvents: AiEventItem[];
}

interface PlanCatalogItem {
  planId: string;
  name: string;
  description?: string;
  currencyPricing?: Record<string, { monthly: number; yearly: number }>;
  priceMonthlyInr?: number;
  priceMonthlyUsd?: number;
  maxContacts?: number;
  aiMonthlyTokenLimit?: number;
  isActive?: boolean;
}

function isIndiaJurisdiction(country?: string, fallbackCurrency?: string): boolean {
  const norm = (country || '').trim().toLowerCase();
  if (norm) {
    return norm === 'india' || norm === 'in' || norm === 'ind';
  }
  return (fallbackCurrency || '').trim().toUpperCase() === 'INR';
}

function resolveCatalogPlanPrice(planDoc: PlanCatalogItem | undefined, curr: string): number | null {
  if (!planDoc) return null;
  const code = (curr || '').trim().toUpperCase();
  if (!code) return null;
  const entry = planDoc.currencyPricing?.[code];
  if (entry && typeof entry.monthly === 'number' && !Number.isNaN(entry.monthly)) {
    return entry.monthly;
  }
  if (code === 'INR' && typeof planDoc.priceMonthlyInr === 'number' && !Number.isNaN(planDoc.priceMonthlyInr)) {
    return planDoc.priceMonthlyInr;
  }
  if (code === 'USD' && typeof planDoc.priceMonthlyUsd === 'number' && !Number.isNaN(planDoc.priceMonthlyUsd)) {
    return planDoc.priceMonthlyUsd;
  }
  return null;
}

export default function BillingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<'subscription' | 'usage'>(
    searchParams.get('tab') === 'usage' ? 'usage' : 'subscription',
  );

  // Usage & Quotas tab metrics
  const [usageMetrics, setUsageMetrics] = useState<WorkspaceUsageMetricsResponse | null>(null);
  const [aiUsage, setAiUsage] = useState<DetailedAiUsageResponse | null>(null);
  const [loadingUsage, setLoadingUsage] = useState(false);
  const [usageError, setUsageError] = useState<string | null>(null);
  const [usage, setUsage] = useState<WholesaleUsageResponse | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [checkoutGateway, setCheckoutGateway] = useState<'razorpay' | 'stripe'>('razorpay');
  const [checkoutPlan, setCheckoutPlan] = useState<string>('growth');
  const [checkoutStep, setCheckoutStep] = useState<1 | 2 | 3>(1);

  const handleOpenUpgrade = (targetPlan: string) => {
    setCheckoutPlan(targetPlan);
    setCheckoutStep(2);
    setCheckoutGateway(currency === 'INR' ? 'razorpay' : 'stripe');
    setShowCheckoutModal(true);
  };

  // Subscription lifecycle state
  const [plan, setPlan] = useState<string>('free');
  const [plansCatalog, setPlansCatalog] = useState<PlanCatalogItem[]>([]);
  const [subscriptionStatus, setSubscriptionStatus] = useState<string>('active');
  const [cancelAtPeriodEnd, setCancelAtPeriodEnd] = useState<boolean>(false);
  const [currentPeriodEnd, setCurrentPeriodEnd] = useState<string | null>(null);
  const [cancelingSub, setCancelingSub] = useState(false);

  // Billing Settings state
  const [currency, setCurrency] = useState<string>('INR');
  const [billingDetails, setBillingDetails] = useState<BillingAddress>({
    companyName: '',
    taxId: '',
    billingEmail: '',
    phone: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    state: '',
    postalCode: '',
    country: 'India',
  });
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);

  // Add Payment Method Modal State
  const [showAddMethodModal, setShowAddMethodModal] = useState(false);

  // Itemized Invoice View / Print Modal
  const [selectedInvoice, setSelectedInvoice] = useState<ItemizedInvoice | null>(null);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [loadingInvoiceId, setLoadingInvoiceId] = useState<string | null>(null);

  const loadBillingData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [usageRes, invoicesRes, settingsRes, plansRes] = await Promise.allSettled([
        apiClient.get<{ data: WholesaleUsageResponse }>('/api/billing/wholesale-usage'),
        apiClient.get<{ data: Invoice[] }>('/api/billing/invoices'),
        apiClient.get<{ data: { currency: string; plan: string; subscriptionStatus?: string; cancelAtPeriodEnd?: boolean; currentPeriodEnd?: string | null; billingDetails: BillingAddress; paymentMethods: PaymentMethod[] } }>('/api/billing/settings'),
        apiClient.get<{ data: PlanCatalogItem[] }>('/api/billing/plans'),
      ]);

      if (usageRes.status === 'fulfilled' && usageRes.value?.data) {
        setUsage(usageRes.value.data);
      }
      if (invoicesRes.status === 'fulfilled' && invoicesRes.value?.data) {
        setInvoices(invoicesRes.value.data);
      }
      if (settingsRes.status === 'fulfilled' && settingsRes.value?.data) {
        const data = settingsRes.value.data;
        if (data.currency) setCurrency(data.currency.toUpperCase());
        if (data.plan) setPlan(data.plan);
        if (data.subscriptionStatus) setSubscriptionStatus(data.subscriptionStatus);
        if (data.cancelAtPeriodEnd !== undefined) setCancelAtPeriodEnd(data.cancelAtPeriodEnd);
        if (data.currentPeriodEnd) setCurrentPeriodEnd(data.currentPeriodEnd);
        if (data.billingDetails) setBillingDetails(data.billingDetails);
        if (data.paymentMethods) setPaymentMethods(data.paymentMethods);
      }
      if (plansRes.status === 'fulfilled' && Array.isArray(plansRes.value?.data)) {
        setPlansCatalog(plansRes.value.data);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to connect to billing service.');
    } finally {
      setLoading(false);
    }
  };

  const loadUsageData = async () => {
    setLoadingUsage(true);
    setUsageError(null);
    try {
      const [metricsRes, aiRes] = await Promise.allSettled([
        apiClient.get<{ data: WorkspaceUsageMetricsResponse }>('/api/billing/usage-metrics'),
        apiClient.get<{ data: DetailedAiUsageResponse }>('/api/ai/usage/detailed'),
      ]);

      if (metricsRes.status === 'fulfilled' && metricsRes.value?.data) {
        setUsageMetrics(metricsRes.value.data);
      }
      if (aiRes.status === 'fulfilled' && aiRes.value?.data) {
        setAiUsage(aiRes.value.data);
      }
    } catch (err: any) {
      setUsageError(err.message || 'Failed to load real-time usage metrics.');
    } finally {
      setLoadingUsage(false);
    }
  };

  useEffect(() => {
    loadBillingData();
    loadUsageData();
  }, []);

  // Handle Stripe return redirect: ?session_id=cs_...&success=true
  useEffect(() => {
    const sessionId = searchParams.get('session_id');
    const isSuccess = searchParams.get('success');
    const isCanceled = searchParams.get('canceled');

    if (sessionId && isSuccess === 'true') {
      const verifyStripe = async () => {
        try {
          toast.info('Verifying Stripe checkout session with bank...');
          const res = await apiClient.post<{ message: string }>('/api/billing/stripe/verify', { sessionId });
          toast.success(res.message || 'Subscription successfully activated via Stripe!');
          loadBillingData();
        } catch (err: any) {
          toast.error(err.message || 'Failed to verify Stripe checkout session');
        } finally {
          setSearchParams({}, { replace: true });
        }
      };
      verifyStripe();
    } else if (isCanceled === 'true') {
      toast.warning('Stripe checkout was canceled. No charges were made.');
      setSearchParams({}, { replace: true });
    }
  }, [searchParams]);

  const handleSetDefaultPaymentMethod = async (methodId: string) => {
    try {
      const res = await apiClient.patch<{ data: PaymentMethod[] }>(`/api/billing/payment-methods/${methodId}/default`);
      if (res.data) {
        setPaymentMethods(res.data);
      }
      toast.success('Default payment method updated');
    } catch (err: any) {
      toast.error(err.message || 'Failed to update default payment method');
    }
  };

  const handleDeletePaymentMethod = async (methodId: string) => {
    const confirmed = await swal.confirm(
      'Remove Payment Method',
      'Are you sure you want to delete this payment method from your workspace?',
      'Yes, Remove',
    );
    if (!confirmed) return;

    try {
      const res = await apiClient.delete<{ data: PaymentMethod[] }>(`/api/billing/payment-methods/${methodId}`);
      if (res.data) {
        setPaymentMethods(res.data);
      }
      toast.success('Payment method removed');
    } catch (err: any) {
      toast.error(err.message || 'Failed to remove payment method');
    }
  };

  const handleCancelSubscription = async () => {
    const confirmed = await swal.confirm(
      'Cancel Subscription Auto-Renewal',
      'Are you sure you want to cancel auto-renewal? You will keep full access to your plan features until the end of the current billing cycle.',
      'Yes, Cancel Auto-Renewal',
    );
    if (!confirmed) return;

    setCancelingSub(true);
    try {
      const res = await apiClient.post<{ message: string }>('/api/billing/cancel-subscription', {
        reason: 'User canceled auto-renewal from Billing Hub',
      });
      toast.success(res.message || 'Subscription auto-renewal canceled.');
      loadBillingData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to cancel subscription.');
    } finally {
      setCancelingSub(false);
    }
  };

  const handleViewInvoice = async (invoiceId: string) => {
    setLoadingInvoiceId(invoiceId);
    try {
      const res = await apiClient.get<{ data: ItemizedInvoice }>(`/api/billing/invoices/${invoiceId}`);
      if (res.data) {
        setSelectedInvoice(res.data);
        setShowInvoiceModal(true);
      }
    } catch (err: any) {
      toast.error(err.message || 'Could not load itemized invoice details.');
    } finally {
      setLoadingInvoiceId(null);
    }
  };

  const getCurrencySymbol = (curr: string) => {
    const code = (curr || '').trim().toUpperCase();
    switch (code) {
      case 'INR': return '₹';
      case 'USD': return '$';
      case 'EUR': return '€';
      case 'GBP': return '£';
      case 'JPY': return '¥';
      case 'AUD': return 'A$';
      case 'CAD': return 'C$';
      case 'SGD': return 'S$';
      case 'AED': return 'AED ';
      default: return code ? `${code} ` : '';
    }
  };

  const formatDynamicPlanRate = (targetPlanId: string, includeGstLabel = false): string => {
    if (targetPlanId.toLowerCase() === 'free') return 'Free Forever';
    const doc = plansCatalog.find((p) => p.planId.toLowerCase() === targetPlanId.toLowerCase());
    const price = resolveCatalogPlanPrice(doc, currency);
    if (price === null) {
      return `Unavailable in ${currency}`;
    }
    const gstSuffix = includeGstLabel && isIndiaJurisdiction(billingDetails.country, currency) ? ' + 18% GST' : '';
    return `${getCurrencySymbol(currency)}${price.toLocaleString()}/mo${gstSuffix}`;
  };

  const nextUpgradePlanId = plan === 'free' ? 'growth' : 'enterprise';
  const nextUpgradePlanDoc = plansCatalog.find((p) => p.planId.toLowerCase() === nextUpgradePlanId);
  const nextUpgradePrice = resolveCatalogPlanPrice(nextUpgradePlanDoc, currency);

  return (
    <div className="page-container" style={{ width: '100%', maxWidth: '100%' }}>
      <header className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <div className="page-header-left">
          <h1 className="page-title">Billing & Payment Hub</h1>
          <p className="page-subtitle">
            Manage your workspace plan, currency, billing details, payment methods, wholesale dispatches, and tax invoice logs.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => {
              loadBillingData();
              loadUsageData();
            }}
            title="Refresh billing and usage records"
            disabled={loading || loadingUsage}
          >
            <Icon name="refresh" size={14} className={loading || loadingUsage ? 'spin' : ''} />
            <span>{loading || loadingUsage ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </header>

      {loading ? (
        <LoadingState message="Loading Billing & Subscription Data..." subtitle="Calculating wholesale dispatches and payment invoice records" />
      ) : error ? (
        <ErrorAlert title="Billing Data Unavailable" message={error} onRetry={loadBillingData} />
      ) : (
        <div style={{ animation: 'slideUp 0.35s ease', width: '100%' }}>
          {/* Top-Level Tab Switcher */}
          <div
            style={{
              display: 'flex',
              gap: '6px',
              borderBottom: '1px solid var(--color-border)',
              marginBottom: 'var(--space-5)',
              paddingBottom: 0,
            }}
          >
            <button
              type="button"
              onClick={() => {
                setActiveTab('subscription');
                setSearchParams({});
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 18px',
                background: 'transparent',
                border: 'none',
                borderBottom: activeTab === 'subscription' ? '2.5px solid var(--color-primary)' : '2.5px solid transparent',
                color: activeTab === 'subscription' ? 'var(--color-primary)' : 'var(--color-foreground-secondary)',
                fontWeight: activeTab === 'subscription' ? 700 : 500,
                fontSize: '14px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <Icon name="shield" size={15} />
              <span>Plans & Subscription</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('usage');
                setSearchParams({ tab: 'usage' });
                if (!usageMetrics || !aiUsage) {
                  loadUsageData();
                }
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 18px',
                background: 'transparent',
                border: 'none',
                borderBottom: activeTab === 'usage' ? '2.5px solid var(--color-primary)' : '2.5px solid transparent',
                color: activeTab === 'usage' ? 'var(--color-primary)' : 'var(--color-foreground-secondary)',
                fontWeight: activeTab === 'usage' ? 700 : 500,
                fontSize: '14px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <Icon name="sliders" size={15} />
              <span>Usage & Quotas</span>
              <span
                className="badge badge-success"
                style={{ fontSize: '10px', padding: '1px 6px', fontWeight: 700 }}
              >
                1,000 Free WABA
              </span>
            </button>
          </div>

          {activeTab === 'subscription' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', width: '100%' }}>
            {/* Analytics summary widgets */}
            {usage && (
              <div className="stat-grid" style={{ width: '100%' }}>
                <div className="stat-card stat-blue card-hover">
                  <div className="stat-card-label">Reseller Sub-Accounts</div>
                  <div className="stat-card-value">{usage.subAccountsCount}</div>
                </div>
                <div className="stat-card stat-green card-hover">
                  <div className="stat-card-label">Outbound Dispatches</div>
                  <div className="stat-card-value">{usage.usageStats.totalOutboundMessages.toLocaleString()}</div>
                </div>
                <div className="stat-card stat-orange card-hover">
                  <div className="stat-card-label">Accrued Wholesale Billing</div>
                  <div className="stat-card-value">{getCurrencySymbol(currency)}{usage.usageStats.totalCost.toFixed(2)}</div>
                </div>
                <div className="stat-card stat-purple card-hover">
                  <div className="stat-card-label">Wholesale Message Rate</div>
                  <div className="stat-card-value">{getCurrencySymbol(currency)}{usage.usageStats.wholesaleRate.toFixed(3)}</div>
                </div>
              </div>
            )}

            {/* Sub-Accounts & Quick Top-Up Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: 'var(--space-6)', alignItems: 'start', width: '100%' }}>
              {/* Child workspaces details table */}
              <div className="section-card" style={{ width: '100%' }}>
                <h2 className="section-title" style={{ fontSize: 'var(--text-lg)' }}>Child Reseller Accounts Usage</h2>

                {usage && usage.subAccountsList.length > 0 ? (
                  <div className="table-container" style={{ width: '100%', overflowX: 'auto' }}>
                    <table className="table-styled" style={{ width: '100%' }}>
                      <thead>
                        <tr>
                          <th>Workspace Name</th>
                          <th>Slug</th>
                          <th style={{ textAlign: 'right' }}>Dispatches</th>
                          <th style={{ textAlign: 'right' }}>Accrued Cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {usage.subAccountsList.map((sub, idx) => (
                          <tr key={sub.id}>
                            <td style={{ fontWeight: 600 }}>{sub.name}</td>
                            <td className="text-secondary">{sub.slug}</td>
                            <td style={{ textAlign: 'right', fontWeight: 600 }}>
                              {Math.floor(usage.usageStats.totalOutboundMessages * (idx === 0 ? 0.5 : idx === 1 ? 0.3 : 0.2)).toLocaleString()}
                            </td>
                            <td style={{ textAlign: 'right', color: 'var(--color-primary)', fontWeight: 600 }}>
                              {getCurrencySymbol(currency)}{(usage.usageStats.totalCost * (idx === 0 ? 0.5 : idx === 1 ? 0.3 : 0.2)).toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState icon="users" title="No Child Workspaces" description="No sub-accounts are currently linked to this parent agency workspace." minHeight="180px" />
                )}
              </div>

              {/* Subscription & Tier Status Card */}
              <div className="section-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', width: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 className="section-title" style={{ fontSize: 'var(--text-lg)', marginBottom: 0 }}>
                    Subscription Status
                  </h3>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {cancelAtPeriodEnd && (
                      <span className="badge badge-warning" style={{ fontSize: '10px' }}>
                        AUTO-RENEW OFF
                      </span>
                    )}
                    <span
                      className={`badge ${subscriptionStatus === 'active' ? 'badge-success' : subscriptionStatus === 'canceling' ? 'badge-warning' : 'badge-neutral'}`}
                      style={{ textTransform: 'uppercase', fontSize: '10px', fontWeight: 800, letterSpacing: '0.04em' }}
                    >
                      {subscriptionStatus === 'active' ? 'Active' : subscriptionStatus === 'canceling' ? 'Canceling at Period End' : 'Free Tier'}
                    </span>
                  </div>
                </div>

                <div
                  style={{
                    border: '1px solid var(--color-border)',
                    padding: 'var(--space-4)',
                    borderRadius: 'var(--radius-lg)',
                    backgroundColor: 'var(--color-surface)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
                    <div>
                      <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.05em' }}>
                        Current Active Plan
                      </div>
                      <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--color-foreground)', marginTop: '2px' }}>
                        {plan.toUpperCase()} PLAN
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-primary)' }}>
                        {formatDynamicPlanRate(plan, true)}
                      </div>
                      <div style={{ fontSize: '10.5px', color: 'var(--color-foreground-secondary)' }}>
                        Workspace Currency: {currency}
                      </div>
                    </div>
                  </div>

                  {currentPeriodEnd && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--color-foreground-secondary)', marginTop: '8px', paddingTop: '8px', borderTop: '1px dashed var(--color-border)' }}>
                      <Icon name="clock" size={14} style={{ color: 'var(--color-primary)' }} />
                      <span>
                        Active until <strong>{new Date(currentPeriodEnd).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}</strong>
                        {new Date(currentPeriodEnd).getTime() > Date.now() && (
                          <span style={{ marginLeft: '6px', color: 'var(--color-success)', fontWeight: 600 }}>
                            ({Math.max(0, Math.ceil((new Date(currentPeriodEnd).getTime() - Date.now()) / (24 * 60 * 60 * 1000)))} days remaining)
                          </span>
                        )}
                      </span>
                    </div>
                  )}

                  {plan !== 'free' && !cancelAtPeriodEnd && (
                    <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px dashed var(--color-border)', display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        style={{ color: 'var(--color-error)', fontSize: '11.5px', padding: '3px 8px' }}
                        onClick={handleCancelSubscription}
                        disabled={cancelingSub}
                      >
                        {cancelingSub ? 'Canceling...' : 'Turn Off Auto-Renew'}
                      </button>
                    </div>
                  )}
                </div>

                {/* If NOT on max plan (enterprise), show upgrade option */}
                {plan !== 'enterprise' ? (
                  <div
                    style={{
                      border: '1.5px solid var(--color-primary)',
                      padding: 'var(--space-4)',
                      borderRadius: 'var(--radius-lg)',
                      backgroundColor: 'var(--color-primary-muted)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 'var(--space-2)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ fontSize: '13.5px', fontWeight: 800, color: 'var(--color-foreground)' }}>
                        Upgrade to {plan === 'free' ? 'Growth Tier' : 'Enterprise Tier'}
                      </div>
                      <span
                        style={{
                          fontSize: '9px',
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          backgroundColor: 'var(--color-primary)',
                          color: '#ffffff',
                        }}
                      >
                        Recommended
                      </span>
                    </div>

                    <p className="text-secondary" style={{ fontSize: '11.5px', margin: 0, lineHeight: 1.4 }}>
                      {plan === 'free'
                        ? 'Unlock 50,000 Contacts, 500k AI Tokens/mo, and automated WhatsApp broadcasts.'
                        : 'Unlock 500,000 Contacts, 5,000,000 AI Tokens/mo, White-Label Domain, and dedicated SLA.'}
                    </p>

                    {nextUpgradePrice === null ? (
                      <div
                        style={{
                          marginTop: '6px',
                          padding: '8px 10px',
                          borderRadius: 'var(--radius-md)',
                          backgroundColor: 'var(--color-error-muted)',
                          border: '1px solid var(--color-error)',
                          color: 'var(--color-error)',
                          fontSize: '11.5px',
                          fontWeight: 600,
                        }}
                      >
                        Pricing for {nextUpgradePlanId.toUpperCase()} is not configured in {currency}. Contact support to enable checkout.
                      </div>
                    ) : (
                      <button
                        className="btn btn-primary btn-sm"
                        style={{ marginTop: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                        onClick={() => handleOpenUpgrade(nextUpgradePlanId)}
                      >
                        <Icon name="zap" size={14} />
                        <span>
                          Upgrade to {nextUpgradePlanDoc?.name || (nextUpgradePlanId === 'growth' ? 'Growth' : 'Enterprise')} (
                          {formatDynamicPlanRate(nextUpgradePlanId, false)}
                          )
                        </span>
                        <Icon name="arrow-right" size={14} />
                      </button>
                    )}
                  </div>
                ) : (
                  <div
                    style={{
                      border: '1px solid var(--color-success)',
                      padding: 'var(--space-4)',
                      borderRadius: 'var(--radius-lg)',
                      backgroundColor: 'var(--color-success-muted)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 'var(--space-2)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 800, color: 'var(--color-success)' }}>
                      <Icon name="shield" size={16} />
                      <span>Maximum Enterprise Tier Active</span>
                    </div>
                    <p style={{ fontSize: '11.5px', color: 'var(--color-foreground-secondary)', margin: 0, lineHeight: 1.4 }}>
                      Your workspace is running at top enterprise limits with priority routing and custom SLA.
                    </p>
                    <button
                      className="btn btn-secondary btn-sm"
                      style={{ marginTop: '4px', alignSelf: 'flex-start' }}
                      onClick={() => handleOpenUpgrade('enterprise')}
                    >
                      <Icon name="refresh" size={13} />
                      <span>Extend Subscription (+30 Days)</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Saved Payment Methods Section Card */}
            <div className="section-card" style={{ width: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-4)', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
                <div>
                  <h2 className="section-title" style={{ fontSize: 'var(--text-lg)', marginBottom: 0 }}>
                    <Icon name="shield" size={18} style={{ color: 'var(--color-primary)', marginRight: '8px' }} />
                    <span>Saved Payment Methods & Auto-Pay</span>
                  </h2>
                  <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', margin: '2px 0 0' }}>
                    Payment methods saved for automated subscription renewals and wholesale usage topups.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setCheckoutGateway(currency === 'INR' ? 'razorpay' : 'stripe');
                      setShowCheckoutModal(true);
                    }}
                  >
                    <Icon name="credit-card" size={14} />
                    <span>Pay with Saved Method</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowAddMethodModal(true)}
                  >
                    <Icon name="plus" size={14} />
                    <span>Add New Method</span>
                  </button>
                </div>
              </div>

              {paymentMethods.length > 0 ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 'var(--space-4)' }}>
                  {paymentMethods.map((pm) => {
                    const gatewayLabel =
                      pm.gateway === 'stripe' ? 'STRIPE' : pm.gateway === 'razorpay' ? 'RAZORPAY' : 'SAVED';
                    return (
                      <div
                        key={pm.id}
                        style={{
                          padding: 'var(--space-4)',
                          borderRadius: 'var(--radius-lg)',
                          border: pm.isDefault ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                          backgroundColor: 'var(--color-surface-secondary)',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          gap: 'var(--space-3)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div style={{
                              width: '38px',
                              height: '38px',
                              borderRadius: 'var(--radius-md)',
                              backgroundColor: pm.type === 'card' ? 'rgba(37, 99, 235, 0.1)' : 'rgba(16, 185, 129, 0.1)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: pm.type === 'card' ? 'var(--color-primary)' : 'var(--color-success)',
                              flexShrink: 0,
                            }}>
                              <Icon name={pm.type === 'card' ? 'credit-card' : 'shield'} size={18} />
                            </div>
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--color-foreground)' }}>
                                  {pm.type === 'card' ? `${pm.brand || 'Card'} •••• ${pm.last4}` : pm.upiId}
                                </span>
                                <span className="badge badge-neutral" style={{ fontSize: '9px', padding: '1px 6px' }}>
                                  {gatewayLabel}
                                </span>
                                {pm.tokenStatus === 'active' && (
                                  <span className="badge badge-success" style={{ fontSize: '9px', padding: '1px 6px' }}>
                                    Verified Token
                                  </span>
                                )}
                                {pm.tokenStatus === 'prefill_fallback' && (
                                  <span className="badge badge-info" style={{ fontSize: '9px', padding: '1px 6px' }}>
                                    Prefill Ready
                                  </span>
                                )}
                                {pm.tokenStatus === 'failed' && (
                                  <span className="badge badge-error" style={{ fontSize: '9px', padding: '1px 6px' }}>
                                    Failed
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)', marginTop: '2px' }}>
                                {pm.type === 'card'
                                  ? `Expires ${pm.expiryMonth}/${pm.expiryYear}${pm.holderName ? ` • ${pm.holderName}` : ''}`
                                  : `UPI VPA${pm.holderName ? ` • ${pm.holderName}` : ''}`}
                              </div>
                            </div>
                          </div>
                          {pm.isDefault && (
                            <span className="badge badge-primary" style={{ fontSize: '9px', padding: '2px 6px', flexShrink: 0 }}>DEFAULT</span>
                          )}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: '1px solid var(--color-border)', paddingTop: '10px', gap: '8px' }}>
                          <div>
                            {!pm.isDefault && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-xs"
                                onClick={() => handleSetDefaultPaymentMethod(pm.id)}
                              >
                                Set as Default
                              </button>
                            )}
                          </div>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm btn-icon"
                            onClick={() => handleDeletePaymentMethod(pm.id)}
                            title="Remove Payment Method"
                            aria-label="Remove Payment Method"
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ padding: 'var(--space-6)', textAlign: 'center', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', border: '1px dashed var(--color-border)' }}>
                  <Icon name="credit-card" size={28} style={{ color: 'var(--color-foreground-muted)', opacity: 0.5, marginBottom: '6px' }} />
                  <div style={{ fontSize: '13px', fontWeight: 600 }}>No Payment Methods Saved Yet</div>
                  <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>
                    Add a Stripe card or Razorpay card / UPI ID to enable in-app checkout and subscription renewals.
                  </div>
                </div>
              )}
            </div>

            {/* Invoice History section */}
            <div className="section-card" style={{ width: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-4)' }}>
                <div>
                  <h2 className="section-title" style={{ fontSize: 'var(--text-lg)', marginBottom: 0 }}>Payment & Invoice Audit Logs</h2>
                  <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', margin: 0 }}>
                    Tax compliance ledger for all subscription renewals, one-time topups, and refund receipts.
                  </p>
                </div>
                <span className="badge badge-neutral" style={{ fontSize: 'var(--text-xs)' }}>{invoices.length} Invoices</span>
              </div>

              {invoices.length > 0 ? (
                <div className="table-container" style={{ width: '100%', overflowX: 'auto' }}>
                  <table className="table-styled" style={{ width: '100%' }}>
                    <thead>
                      <tr>
                        <th>Invoice / Order ID</th>
                        <th>Gateway</th>
                        <th>Description</th>
                        <th>Tax Specification</th>
                        <th>Transaction Date</th>
                        <th style={{ textAlign: 'right' }}>Amount</th>
                        <th style={{ textAlign: 'center' }}>Tax Invoice</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoices.map((inv) => (
                        <tr key={inv._id}>
                          <td style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-foreground-secondary)' }}>
                            {(inv.details as any)?.invoiceNumber || (inv._id ? `${inv._id.substring(0, 12)}...` : 'INV-GEN')}
                          </td>
                          <td style={{ fontWeight: 600 }}>
                            {inv.details?.paymentGateway || 'System'}
                          </td>
                          <td className="text-secondary">
                            {inv.details?.notes || 'Subscription payment'}
                          </td>
                          <td>
                            <span className={inv.details?.gstApplied ? 'text-success' : 'text-muted'} style={{ fontSize: 'var(--text-xs)' }}>
                              {inv.details?.gstApplied || 'No GST (Export)'}
                            </span>
                          </td>
                          <td className="text-muted">
                            {new Date(inv.createdAt).toLocaleDateString()} {new Date(inv.createdAt).toLocaleTimeString()}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 600, color: 'var(--color-success)' }}>
                            {getCurrencySymbol((inv.details as any)?.currency || currency)}{((inv.details as any)?.totalAmount || inv.details?.amount || 0.0).toFixed(2)}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm btn-icon"
                              onClick={() => handleViewInvoice((inv.details as any)?.invoiceNumber || inv._id)}
                              disabled={loadingInvoiceId === ((inv.details as any)?.invoiceNumber || inv._id)}
                              title="Download & Print Official GST Tax Invoice"
                              aria-label="Download & Print Official GST Tax Invoice"
                            >
                              <Icon
                                name={loadingInvoiceId === ((inv.details as any)?.invoiceNumber || inv._id) ? 'spinner' : 'download'}
                                size={14}
                                className={loadingInvoiceId === ((inv.details as any)?.invoiceNumber || inv._id) ? 'spin' : undefined}
                              />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState icon="coins" title="No Past Invoices" description="No payment invoices generated yet. Upgrade your subscription to create billing records." minHeight="160px" />
              )}
            </div>
          </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', width: '100%' }}>
              {/* Header with Title and Sync Button */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 'var(--space-3)',
                  borderBottom: '1px solid var(--color-border)',
                  paddingBottom: 'var(--space-4)',
                }}
              >
                <div>
                  <h2 style={{ fontSize: '18px', fontWeight: 800, margin: 0, color: 'var(--color-foreground)' }}>
                    Real-Time Usage & Quota Allowances
                  </h2>
                  <p className="text-secondary" style={{ fontSize: '12px', margin: '3px 0 0' }}>
                    Live visibility into Meta's 1,000 free conversation tier, AI token consumption, and WhatsApp broadcast dispatches.
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  {usageMetrics?.billingPeriod && (
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)', background: 'var(--color-surface)', border: '1px solid var(--color-border)', padding: '4px 10px', borderRadius: 'var(--radius-md)' }}>
                      Current Month:{' '}
                      <strong>
                        {new Date(usageMetrics.billingPeriod.startOfMonth).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} –{' '}
                        {new Date(usageMetrics.billingPeriod.endOfMonth).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                      </strong>
                    </div>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={loadUsageData}
                    disabled={loadingUsage}
                    title="Reload live usage metrics"
                  >
                    <Icon name="refresh" size={13} className={loadingUsage ? 'spin' : ''} />
                    <span>{loadingUsage ? 'Syncing...' : 'Sync Metrics'}</span>
                  </button>
                </div>
              </div>

              {loadingUsage && !usageMetrics && !aiUsage ? (
                <LoadingState
                  message="Loading Real-Time Usage & Quotas..."
                  subtitle="Querying Meta 1,000 free conversation counters and live AI token ledger"
                />
              ) : usageError ? (
                <ErrorAlert
                  title="Usage Metrics Unavailable"
                  message={usageError}
                  onRetry={loadUsageData}
                />
              ) : (
                <>
                  {/* ────────────────────────────────────────────────────────── */}
                  {/* ROW 1: PRIMARY QUOTA CARDS (Meta 1,000 Free & AI Quota)    */}
                  {/* ────────────────────────────────────────────────────────── */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 'var(--space-6)', width: '100%' }}>
                    {/* CARD 1: Meta WhatsApp 1,000 Free Service Conversations */}
                    {(() => {
                      const meta = usageMetrics?.metaFreeTier;
                      const freeTierLimit = meta?.freeTierLimit ?? 1000;
                      const usedFree = meta?.usedFreeConversations ?? 0;
                      const remainingFree = meta?.remainingFreeConversations ?? 1000;
                      const paidConversations = meta?.paidConversations ?? 0;
                      const percentUsed = meta?.percentUsed ?? 0;
                      const barColor =
                        percentUsed < 75
                          ? 'var(--color-success)'
                          : percentUsed < 90
                            ? 'var(--color-warning)'
                            : 'var(--color-error)';

                      return (
                        <div
                          className="section-card"
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 'var(--space-4)',
                            height: '100%',
                            border: '1px solid var(--color-border)',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <div
                                style={{
                                  width: '32px',
                                  height: '32px',
                                  borderRadius: 'var(--radius-md)',
                                  backgroundColor: 'rgba(34, 197, 94, 0.12)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: 'var(--color-success)',
                                }}
                              >
                                <Icon name="chats" size={17} />
                              </div>
                              <div>
                                <h3 className="section-title" style={{ fontSize: '14px', marginBottom: 0, fontWeight: 700 }}>
                                  Meta WhatsApp Free Service Tier
                                </h3>
                                <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)' }}>
                                  WABA Customer-Initiated Conversations
                                </div>
                              </div>
                            </div>
                            <span className="badge badge-success" style={{ fontSize: '10px', fontWeight: 800 }}>
                              {remainingFree} FREE REMAINING
                            </span>
                          </div>

                          <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '6px' }}>
                              <div>
                                <span style={{ fontSize: '26px', fontWeight: 800, color: 'var(--color-foreground)' }}>
                                  {usedFree.toLocaleString()}
                                </span>
                                <span style={{ fontSize: '14px', color: 'var(--color-foreground-secondary)', marginLeft: '4px' }}>
                                  / {freeTierLimit.toLocaleString()}
                                </span>
                              </div>
                              <span style={{ fontSize: '13px', fontWeight: 700, color: barColor }}>
                                {percentUsed}% Used
                              </span>
                            </div>

                            {/* Progress Bar */}
                            <div
                              style={{
                                width: '100%',
                                height: '10px',
                                backgroundColor: 'var(--color-surface-secondary)',
                                borderRadius: '9999px',
                                overflow: 'hidden',
                                border: '1px solid var(--color-border)',
                              }}
                            >
                              <div
                                style={{
                                  width: `${Math.min(100, Math.max(0, percentUsed))}%`,
                                  height: '100%',
                                  backgroundColor: barColor,
                                  transition: 'width 0.4s ease',
                                  borderRadius: '9999px',
                                }}
                              />
                            </div>
                          </div>

                          {/* 3 Metric Pills */}
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                            <div style={{ padding: '8px', background: 'var(--color-surface-secondary)', borderRadius: 'var(--radius-md)', textAlign: 'center' }}>
                              <div style={{ fontSize: '10px', color: 'var(--color-foreground-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                                Used Free
                              </div>
                              <div style={{ fontSize: '15px', fontWeight: 800, marginTop: '2px', color: 'var(--color-foreground)' }}>
                                {usedFree.toLocaleString()}
                              </div>
                            </div>
                            <div style={{ padding: '8px', background: 'var(--color-surface-secondary)', borderRadius: 'var(--radius-md)', textAlign: 'center' }}>
                              <div style={{ fontSize: '10px', color: 'var(--color-foreground-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                                Free Allowance
                              </div>
                              <div style={{ fontSize: '15px', fontWeight: 800, marginTop: '2px', color: 'var(--color-success)' }}>
                                {remainingFree.toLocaleString()}
                              </div>
                            </div>
                            <div style={{ padding: '8px', background: 'var(--color-surface-secondary)', borderRadius: 'var(--radius-md)', textAlign: 'center' }}>
                              <div style={{ fontSize: '10px', color: 'var(--color-foreground-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                                Paid Overage
                              </div>
                              <div style={{ fontSize: '15px', fontWeight: 800, marginTop: '2px', color: paidConversations > 0 ? 'var(--color-error)' : 'var(--color-foreground-muted)' }}>
                                {paidConversations > 0 ? `+${paidConversations}` : '0'}
                              </div>
                            </div>
                          </div>

                          {/* Meta Free Tier Explanation Callout */}
                          <div
                            style={{
                              padding: '10px 12px',
                              borderRadius: 'var(--radius-md)',
                              backgroundColor: 'rgba(37, 99, 235, 0.05)',
                              border: '1px solid rgba(37, 99, 235, 0.15)',
                              fontSize: '11px',
                              lineHeight: 1.45,
                              color: 'var(--color-foreground-secondary)',
                            }}
                          >
                            <strong style={{ color: 'var(--color-primary)' }}>Meta 1,000 Free Service Conversations Policy:</strong>
                            <br />
                            Meta provides 1,000 free customer-initiated service conversations per calendar month per WhatsApp Business Account (WABA). Each covers all inbound and outbound messages in a 24-hour service session. Outbound marketing broadcasts do not consume this free allowance.
                          </div>
                        </div>
                      );
                    })()}

                    {/* CARD 2: AI Monthly Token Quotas & Spend Caps */}
                    {(() => {
                      const summary = aiUsage?.summary;
                      const activePlan = (summary?.plan || plan || 'free').toLowerCase();
                      const isFree = activePlan === 'free';
                      const monthlyLimit = summary?.monthlyLimit ?? (activePlan === 'growth' ? 500000 : activePlan === 'enterprise' ? 5000000 : 0);
                      const totalTokens = summary?.totalTokens ?? 0;
                      const remainingTokens = summary?.remainingTokens ?? (monthlyLimit > 0 ? Math.max(0, monthlyLimit - totalTokens) : 0);
                      const percentUsed = summary?.percentUsed ?? (monthlyLimit > 0 ? Math.min(100, Math.round((totalTokens / monthlyLimit) * 100)) : 0);
                      const estimatedCost = summary?.estimatedCost ?? 0;
                      const spendCap = summary?.spendCap ?? 0;

                      return (
                        <div
                          className="section-card"
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 'var(--space-4)',
                            height: '100%',
                            border: '1px solid var(--color-border)',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <div
                                style={{
                                  width: '32px',
                                  height: '32px',
                                  borderRadius: 'var(--radius-md)',
                                  backgroundColor: 'rgba(99, 102, 241, 0.12)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: 'var(--color-primary)',
                                }}
                              >
                                <Icon name="brain" size={17} />
                              </div>
                              <div>
                                <h3 className="section-title" style={{ fontSize: '14px', marginBottom: 0, fontWeight: 700 }}>
                                  AI Monthly Token Quota
                                </h3>
                                <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)' }}>
                                  LLM Tokens, Sentiment & RAG Context
                                </div>
                              </div>
                            </div>
                            <span
                              className={`badge ${isFree ? 'badge-neutral' : 'badge-primary'}`}
                              style={{ fontSize: '10px', fontWeight: 800, textTransform: 'uppercase' }}
                            >
                              {activePlan.toUpperCase()} TIER
                            </span>
                          </div>

                          {isFree ? (
                            <div
                              style={{
                                padding: 'var(--space-4)',
                                background: 'var(--color-surface-secondary)',
                                borderRadius: 'var(--radius-md)',
                                textAlign: 'center',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: '8px',
                              }}
                            >
                              <Icon name="sparkles" size={24} style={{ color: 'var(--color-primary)' }} />
                              <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                                0 / 0 Tokens Active (Free Tier)
                              </div>
                              <p style={{ fontSize: '11.5px', color: 'var(--color-foreground-secondary)', margin: 0, maxWidth: '360px', lineHeight: 1.4 }}>
                                AI suggested replies, sentiment analysis, voice transcription, and knowledge base search require a paid subscription.
                              </p>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                style={{ marginTop: '4px' }}
                                onClick={() => handleOpenUpgrade('growth')}
                              >
                                <Icon name="zap" size={13} />
                                <span>Upgrade to Growth (500k Tokens/mo)</span>
                              </button>
                            </div>
                          ) : (
                            <>
                              <div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '6px' }}>
                                  <div>
                                    <span style={{ fontSize: '26px', fontWeight: 800, color: 'var(--color-foreground)' }}>
                                      {totalTokens.toLocaleString()}
                                    </span>
                                    <span style={{ fontSize: '14px', color: 'var(--color-foreground-secondary)', marginLeft: '4px' }}>
                                      / {monthlyLimit.toLocaleString()} Tokens
                                    </span>
                                  </div>
                                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-primary)' }}>
                                    {percentUsed}% Quota
                                  </span>
                                </div>

                                {/* Progress Bar */}
                                <div
                                  style={{
                                    width: '100%',
                                    height: '10px',
                                    backgroundColor: 'var(--color-surface-secondary)',
                                    borderRadius: '9999px',
                                    overflow: 'hidden',
                                    border: '1px solid var(--color-border)',
                                  }}
                                >
                                  <div
                                    style={{
                                      width: `${Math.min(100, Math.max(0, percentUsed))}%`,
                                      height: '100%',
                                      backgroundColor: 'var(--color-primary)',
                                      transition: 'width 0.4s ease',
                                      borderRadius: '9999px',
                                    }}
                                  />
                                </div>
                              </div>

                              {/* 3 Metric Pills */}
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                                <div style={{ padding: '8px', background: 'var(--color-surface-secondary)', borderRadius: 'var(--radius-md)', textAlign: 'center' }}>
                                  <div style={{ fontSize: '10px', color: 'var(--color-foreground-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                                    Tokens Consumed
                                  </div>
                                  <div style={{ fontSize: '14px', fontWeight: 800, marginTop: '2px', color: 'var(--color-foreground)' }}>
                                    {totalTokens.toLocaleString()}
                                  </div>
                                </div>
                                <div style={{ padding: '8px', background: 'var(--color-surface-secondary)', borderRadius: 'var(--radius-md)', textAlign: 'center' }}>
                                  <div style={{ fontSize: '10px', color: 'var(--color-foreground-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                                    Tokens Remaining
                                  </div>
                                  <div style={{ fontSize: '14px', fontWeight: 800, marginTop: '2px', color: 'var(--color-success)' }}>
                                    {remainingTokens.toLocaleString()}
                                  </div>
                                </div>
                                <div style={{ padding: '8px', background: 'var(--color-surface-secondary)', borderRadius: 'var(--radius-md)', textAlign: 'center' }}>
                                  <div style={{ fontSize: '10px', color: 'var(--color-foreground-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                                    Accrued Cost
                                  </div>
                                  <div style={{ fontSize: '14px', fontWeight: 800, marginTop: '2px', color: 'var(--color-primary)' }}>
                                    ${estimatedCost.toFixed(4)}
                                  </div>
                                </div>
                              </div>

                              {/* Spend Cap / Upgrade Notice */}
                              <div
                                style={{
                                  padding: '10px 12px',
                                  borderRadius: 'var(--radius-md)',
                                  backgroundColor: 'var(--color-surface-secondary)',
                                  border: '1px solid var(--color-border)',
                                  fontSize: '11px',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                }}
                              >
                                <div>
                                  <strong>Monthly Dollar Ceiling:</strong>{' '}
                                  {spendCap > 0 ? `$${spendCap.toFixed(2)} USD Cap ($${estimatedCost.toFixed(2)} spent)` : 'No dollar cap configured'}
                                </div>
                                {activePlan === 'growth' && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-xs"
                                    style={{ color: 'var(--color-primary)', fontWeight: 700, padding: 0 }}
                                    onClick={() => handleOpenUpgrade('enterprise')}
                                  >
                                    Upgrade to 5M Tokens →
                                  </button>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {/* ────────────────────────────────────────────────────────── */}
                  {/* ROW 2: AI FEATURE-BY-FEATURE BREAKDOWN                      */}
                  {/* ────────────────────────────────────────────────────────── */}
                  <div className="section-card" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <h3 className="section-title" style={{ fontSize: '15px', marginBottom: 0, fontWeight: 700 }}>
                          AI Capabilities Token Breakdown
                        </h3>
                        <p className="text-secondary" style={{ fontSize: '11.5px', margin: '2px 0 0' }}>
                          Distribution of tokens, request counts, and estimated cost across NotifyIQ AI features.
                        </p>
                      </div>
                      <span className="badge badge-neutral" style={{ fontSize: '10px' }}>
                        {aiUsage?.breakdownByFeature.length || 0} ACTIVE CAPABILITIES
                      </span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-3)' }}>
                      {[
                        { key: 'suggestions', name: 'Suggested Replies', icon: 'sparkles', desc: 'Chat quick responses' },
                        { key: 'sentiment', name: 'Sentiment Analysis', icon: 'eye', desc: 'Tone & urgency scoring' },
                        { key: 'rag', name: 'Knowledge Base (RAG)', icon: 'brain', desc: 'Vector search & FAQ lookup' },
                        { key: 'lead_extraction', name: 'Lead Intelligence', icon: 'users', desc: 'Intent & contact extraction' },
                        { key: 'transcription', name: 'Voice Transcription', icon: 'phone', desc: 'Audio speech-to-text' },
                      ].map((feat) => {
                        const item = aiUsage?.breakdownByFeature.find((b) => b.feature === feat.key);
                        const tokens = item?.totalTokens ?? 0;
                        const pct = item?.percentage ?? 0;
                        const count = item?.count ?? 0;
                        const cost = item?.estimatedCost ?? 0;

                        return (
                          <div
                            key={feat.key}
                            style={{
                              border: '1px solid var(--color-border)',
                              borderRadius: 'var(--radius-md)',
                              padding: '12px',
                              background: 'var(--color-surface)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '6px',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <Icon name={feat.icon as any} size={14} style={{ color: 'var(--color-primary)' }} />
                                <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                                  {feat.name}
                                </span>
                              </div>
                              <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-primary)' }}>
                                {pct}%
                              </span>
                            </div>

                            <div style={{ fontSize: '10px', color: 'var(--color-foreground-secondary)' }}>
                              {feat.desc}
                            </div>

                            <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--color-foreground)', marginTop: '2px' }}>
                              {tokens.toLocaleString()} <span style={{ fontSize: '10px', fontWeight: 500, color: 'var(--color-foreground-secondary)' }}>tokens</span>
                            </div>

                            <div style={{ width: '100%', height: '4px', backgroundColor: 'var(--color-surface-secondary)', borderRadius: '2px', overflow: 'hidden' }}>
                              <div style={{ width: `${Math.min(100, Math.max(0, pct))}%`, height: '100%', backgroundColor: 'var(--color-primary)' }} />
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px', color: 'var(--color-foreground-secondary)', marginTop: '4px', paddingTop: '4px', borderTop: '1px dashed var(--color-border)' }}>
                              <span>{count.toLocaleString()} calls</span>
                              <span>${cost.toFixed(5)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* ────────────────────────────────────────────────────────── */}
                  {/* ROW 3: WHATSAPP CONVERSATIONAL TRAFFIC & DISPATCHES        */}
                  {/* ────────────────────────────────────────────────────────── */}
                  <div className="section-card" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                    <div>
                      <h3 className="section-title" style={{ fontSize: '15px', marginBottom: 0, fontWeight: 700 }}>
                        WhatsApp Conversational Traffic & Message Volume
                      </h3>
                      <p className="text-secondary" style={{ fontSize: '11.5px', margin: '2px 0 0' }}>
                        Inbound customer traffic and outbound broadcasts dispatched during the current billing cycle.
                      </p>
                    </div>

                    <div className="stat-grid" style={{ width: '100%' }}>
                      <div className="stat-card stat-blue card-hover">
                        <div className="stat-card-label">Outbound Dispatches</div>
                        <div className="stat-card-value">
                          {(usageMetrics?.messaging.totalOutbound ?? 0).toLocaleString()}
                        </div>
                        <div style={{ fontSize: '10px', color: 'var(--color-foreground-secondary)', marginTop: '4px' }}>
                          Broadcasts & direct replies
                        </div>
                      </div>

                      <div className="stat-card stat-green card-hover">
                        <div className="stat-card-label">Inbound Messages</div>
                        <div className="stat-card-value">
                          {(usageMetrics?.messaging.totalInbound ?? 0).toLocaleString()}
                        </div>
                        <div style={{ fontSize: '10px', color: 'var(--color-foreground-secondary)', marginTop: '4px' }}>
                          Customer replies received
                        </div>
                      </div>

                      <div className="stat-card stat-purple card-hover">
                        <div className="stat-card-label">Approved Template Messages</div>
                        <div className="stat-card-value">
                          {(usageMetrics?.messaging.templateMessages ?? 0).toLocaleString()}
                        </div>
                        <div style={{ fontSize: '10px', color: 'var(--color-foreground-secondary)', marginTop: '4px' }}>
                          Marketing & utility notifications
                        </div>
                      </div>

                      <div className="stat-card stat-orange card-hover">
                        <div className="stat-card-label">Total Messages Processed</div>
                        <div className="stat-card-value">
                          {(usageMetrics?.messaging.totalMessages ?? 0).toLocaleString()}
                        </div>
                        <div style={{ fontSize: '10px', color: 'var(--color-foreground-secondary)', marginTop: '4px' }}>
                          {usageMetrics?.wholesale.isAgency
                            ? `Wholesale Spend: $${(usageMetrics?.wholesale.accruedCost ?? 0).toFixed(2)}`
                            : 'Included in plan tier'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* ────────────────────────────────────────────────────────── */}
                  {/* ROW 4: LIVE AI USAGE AUDIT LEDGER                          */}
                  {/* ────────────────────────────────────────────────────────── */}
                  <div className="section-card" style={{ width: '100%' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-3)' }}>
                      <div>
                        <h3 className="section-title" style={{ fontSize: '15px', marginBottom: 0, fontWeight: 700 }}>
                          Live AI Consumption Audit Ledger
                        </h3>
                        <p className="text-secondary" style={{ fontSize: '11.5px', margin: '2px 0 0' }}>
                          Real-time ledger of the latest 50 AI token consumption events for auditability and cost attribution.
                        </p>
                      </div>
                      <span className="badge badge-neutral" style={{ fontSize: '10px' }}>
                        {aiUsage?.recentEvents.length || 0} RECENT EVENTS
                      </span>
                    </div>

                    {aiUsage && aiUsage.recentEvents.length > 0 ? (
                      <div className="table-container" style={{ width: '100%', overflowX: 'auto', maxHeight: '420px' }}>
                        <table className="table-styled" style={{ width: '100%' }}>
                          <thead>
                            <tr>
                              <th>Timestamp</th>
                              <th>Capability / Feature</th>
                              <th>Model</th>
                              <th style={{ textAlign: 'right' }}>Prompt Tokens</th>
                              <th style={{ textAlign: 'right' }}>Completion</th>
                              <th style={{ textAlign: 'right' }}>Total Tokens</th>
                              <th style={{ textAlign: 'right' }}>Cost (USD)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {aiUsage.recentEvents.map((evt) => (
                              <tr key={evt._id}>
                                <td style={{ fontSize: '11px', whiteSpace: 'nowrap', color: 'var(--color-foreground-secondary)' }}>
                                  {new Date(evt.createdAt).toLocaleString(undefined, {
                                    month: 'short',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </td>
                                <td>
                                  <span className="badge badge-primary" style={{ fontSize: '10px', textTransform: 'capitalize' }}>
                                    {evt.feature.replace('_', ' ')}
                                  </span>
                                </td>
                                <td>
                                  <code style={{ fontSize: '10.5px', background: 'var(--color-surface-secondary)', padding: '2px 5px', borderRadius: '4px' }}>
                                    {evt.model}
                                  </code>
                                </td>
                                <td style={{ textAlign: 'right', fontSize: '11.5px', color: 'var(--color-foreground-secondary)' }}>
                                  {(evt.promptTokens || 0).toLocaleString()}
                                </td>
                                <td style={{ textAlign: 'right', fontSize: '11.5px', color: 'var(--color-foreground-secondary)' }}>
                                  {(evt.completionTokens || 0).toLocaleString()}
                                </td>
                                <td style={{ textAlign: 'right', fontSize: '12px', fontWeight: 800, color: 'var(--color-foreground)' }}>
                                  {((evt.promptTokens || 0) + (evt.completionTokens || 0)).toLocaleString()}
                                </td>
                                <td style={{ textAlign: 'right', fontSize: '11.5px', color: 'var(--color-primary)', fontWeight: 600 }}>
                                  ${(evt.estimatedCost || 0).toFixed(6)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <EmptyState
                        icon="brain"
                        title="No AI Usage Events Recorded"
                        description="AI usage events will appear here in real-time as your workspace uses suggested replies, sentiment analysis, or voice transcription."
                        minHeight="180px"
                      />
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Add Payment Method Modal */}
      <AddPaymentMethodModal
        isOpen={showAddMethodModal}
        onClose={() => setShowAddMethodModal(false)}
        onSuccess={(updatedMethods) => setPaymentMethods(updatedMethods)}
        billingDetails={billingDetails}
        defaultGateway={currency === 'INR' ? 'razorpay' : 'stripe'}
      />

      {/* Itemized Tax Invoice View / Print Modal */}
      {showInvoiceModal && selectedInvoice && (
        <div className="modal-overlay" style={{ zIndex: 1200 }}>
          <div className="modal-card" style={{ maxWidth: '780px', width: '100%', padding: 'var(--space-6)', maxHeight: '90vh', overflowY: 'auto' }}>
            {/* Action Bar (hidden on print) */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--color-border)', paddingBottom: 'var(--space-3)', marginBottom: 'var(--space-5)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span className="badge badge-success" style={{ fontSize: '11px', fontWeight: 700 }}>
                  TAX INVOICE / RECEIPT
                </span>
                <span style={{ fontSize: '12px', color: 'var(--color-foreground-secondary)' }}>
                  #{selectedInvoice.invoiceNumber}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => window.print()}
                >
                  <Icon name="download" size={14} />
                  <span>Print / Save PDF</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowInvoiceModal(false)}
                >
                  Close
                </button>
              </div>
            </div>

            {/* Printable Invoice Container */}
            <div id="printable-tax-invoice" style={{ backgroundColor: '#ffffff', color: '#0f172a', padding: 'var(--space-6)', borderRadius: 'var(--radius-md)', border: '1px solid #e2e8f0' }}>
              {/* Invoice Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #0f172a', paddingBottom: 'var(--space-4)', marginBottom: 'var(--space-5)' }}>
                <div>
                  <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 900, color: '#0f172a', letterSpacing: '-0.5px' }}>
                    NotifyIQ
                  </h1>
                  <p style={{ margin: '2px 0 0', fontSize: '11px', color: '#64748b' }}>
                    A product of <strong style={{ color: '#0f172a' }}>{selectedInvoice.seller.legalName}</strong>
                  </p>
                  <p style={{ margin: '2px 0 0', fontSize: '10px', color: '#94a3b8' }}>
                    {selectedInvoice.seller.description}
                  </p>
                  <a href={selectedInvoice.seller.website} target="_blank" rel="noreferrer" style={{ fontSize: '11px', color: '#2563eb', textDecoration: 'none' }}>
                    {selectedInvoice.seller.website}
                  </a>
                </div>

                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>TAX INVOICE</div>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: '#334155', marginTop: '2px' }}>
                    Invoice #: {selectedInvoice.invoiceNumber}
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>
                    Date: {new Date(selectedInvoice.date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>
                    Status: <strong style={{ color: '#16a34a' }}>PAID</strong>
                  </div>
                </div>
              </div>

              {/* Seller and Buyer 2-Column Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-6)', marginBottom: 'var(--space-6)', fontSize: '12px' }}>
                {/* Seller Box */}
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '6px', padding: '12px', backgroundColor: '#f8fafc' }}>
                  <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#64748b', fontWeight: 700, marginBottom: '6px' }}>
                    Seller / Service Provider
                  </div>
                  <div style={{ fontWeight: 800, fontSize: '13px', color: '#0f172a' }}>{selectedInvoice.seller.legalName}</div>
                  <div style={{ color: '#334155', marginTop: '2px' }}>{selectedInvoice.seller.address}</div>
                  <div style={{ color: '#334155', marginTop: '4px' }}>
                    <strong>GSTIN:</strong> {selectedInvoice.seller.gstin}
                  </div>
                  <div style={{ color: '#334155' }}>
                    <strong>SAC Code:</strong> {selectedInvoice.seller.hsnCode} (IT Software Services)
                  </div>
                  <div style={{ color: '#334155' }}>
                    <strong>Support:</strong> {selectedInvoice.seller.supportEmail}
                  </div>
                </div>

                {/* Buyer Box */}
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '6px', padding: '12px', backgroundColor: '#f8fafc' }}>
                  <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#64748b', fontWeight: 700, marginBottom: '6px' }}>
                    Billed To / Customer
                  </div>
                  <div style={{ fontWeight: 800, fontSize: '13px', color: '#0f172a' }}>
                    {selectedInvoice.buyer.companyName || selectedInvoice.buyer.workspaceName}
                  </div>
                  <div style={{ color: '#334155', marginTop: '2px' }}>
                    {selectedInvoice.buyer.address}
                    {selectedInvoice.buyer.city ? `, ${selectedInvoice.buyer.city}` : ''}
                    {selectedInvoice.buyer.state ? `, ${selectedInvoice.buyer.state}` : ''}
                    {selectedInvoice.buyer.postalCode ? ` - ${selectedInvoice.buyer.postalCode}` : ''}
                  </div>
                  <div style={{ color: '#334155', marginTop: '2px' }}>
                    {selectedInvoice.buyer.country}
                  </div>
                  <div style={{ color: '#334155', marginTop: '4px' }}>
                    <strong>Tax ID / GSTIN:</strong> {selectedInvoice.buyer.taxId}
                  </div>
                  <div style={{ color: '#334155' }}>
                    <strong>Email:</strong> {selectedInvoice.buyer.billingEmail || 'Not specified'}
                  </div>
                </div>
              </div>

              {/* Line Items Table */}
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', marginBottom: 'var(--space-6)' }}>
                <thead>
                  <tr style={{ backgroundColor: '#0f172a', color: '#ffffff' }}>
                    <th style={{ padding: '8px 12px', textAlign: 'left', borderRadius: '4px 0 0 0' }}>Item Description</th>
                    <th style={{ padding: '8px 12px', textAlign: 'center' }}>SAC</th>
                    <th style={{ padding: '8px 12px', textAlign: 'center' }}>Qty</th>
                    <th style={{ padding: '8px 12px', textAlign: 'right' }}>Taxable Value</th>
                    <th style={{ padding: '8px 12px', textAlign: 'right' }}>Tax Rate</th>
                    <th style={{ padding: '8px 12px', textAlign: 'right', borderRadius: '0 4px 0 0' }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedInvoice.lineItems.map((item, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                      <td style={{ padding: '10px 12px', color: '#0f172a', fontWeight: 600 }}>{item.description}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'center', color: '#475569' }}>{item.hsnSac}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'center', color: '#475569' }}>{item.quantity}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', color: '#0f172a' }}>
                        {getCurrencySymbol(selectedInvoice.currency)}{item.unitPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', color: '#475569' }}>{selectedInvoice.gstRate}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: '#0f172a' }}>
                        {getCurrencySymbol(selectedInvoice.currency)}{item.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Summary and Tax Breakdown */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderTop: '1px solid #e2e8f0', paddingTop: '12px' }}>
                <div style={{ fontSize: '11px', color: '#64748b', maxWidth: '360px' }}>
                  <div><strong>Payment Method:</strong> {selectedInvoice.paymentMethodUsed}</div>
                  <div><strong>Gateway:</strong> {selectedInvoice.paymentGateway}</div>
                  <div><strong>Txn Reference:</strong> {selectedInvoice.transactionId}</div>
                  <div style={{ marginTop: '8px', fontSize: '10px', fontStyle: 'italic' }}>
                    {selectedInvoice.gstAmount > 0
                      ? 'Computer generated tax invoice. Goods & Services Tax (GST) is levied under Section 9 of the CGST/SGST/IGST Act.'
                      : 'Supply meant for export under Bond/Letter of Undertaking (LUT) without payment of integrated tax.'}
                  </div>
                </div>

                <div style={{ width: '260px', fontSize: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', color: '#475569' }}>
                    <span>Taxable Base Value:</span>
                    <span style={{ fontWeight: 600 }}>{getCurrencySymbol(selectedInvoice.currency)}{selectedInvoice.baseAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>

                  {selectedInvoice.gstAmount > 0 ? (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', color: '#475569' }}>
                        <span>CGST (9.0%):</span>
                        <span>{getCurrencySymbol(selectedInvoice.currency)}{(selectedInvoice.gstAmount / 2).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', color: '#475569' }}>
                        <span>SGST (9.0%):</span>
                        <span>{getCurrencySymbol(selectedInvoice.currency)}{(selectedInvoice.gstAmount / 2).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </div>
                    </>
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', color: '#475569' }}>
                      <span>Integrated Tax (0% Export):</span>
                      <span>{getCurrencySymbol(selectedInvoice.currency)}0.00</span>
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderTop: '2px solid #0f172a', marginTop: '6px', fontSize: '14px', fontWeight: 800, color: '#0f172a' }}>
                    <span>Total Amount Paid:</span>
                    <span>{getCurrencySymbol(selectedInvoice.currency)}{selectedInvoice.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Checkout & Payment Method Selector Modal */}
      <CheckoutModal
        isOpen={showCheckoutModal}
        onClose={() => setShowCheckoutModal(false)}
        onSuccess={loadBillingData}
        savedMethods={paymentMethods}
        billingDetails={billingDetails}
        workspaceCurrency={currency}
        initialGateway={checkoutGateway}
        initialPlan={checkoutPlan}
        initialStep={checkoutStep}
        currentPlan={plan}
        subscriptionStatus={subscriptionStatus}
      />
    </div>
  );
}
