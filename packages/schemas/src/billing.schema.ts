export interface WholesaleUsageStatsContract {
  totalOutboundMessages: number;
  wholesaleRate: number;
  totalCost: number;
}

export interface SubAccountContract {
  id: string;
  name: string;
  slug: string;
}

export interface WholesaleUsageContract {
  agencyWorkspaceId: string;
  agencyName: string;
  subAccountsCount: number;
  subAccountsList: SubAccountContract[];
  usageStats: WholesaleUsageStatsContract;
}

export interface InvoiceContract {
  _id: string;
  action: string;
  createdAt: string;
  details: {
    paymentGateway?: string;
    amount?: number;
    gstApplied?: string;
    notes?: string;
  };
}

export interface BillingAddress {
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
}

export interface PaymentMethodContract {
  id: string;
  gateway: 'stripe' | 'razorpay' | 'local';
  type: 'card' | 'upi' | 'bank_transfer';
  brand?: string;
  last4?: string;
  expiryMonth?: string;
  expiryYear?: string;
  upiId?: string;
  holderName?: string;
  stripePaymentMethodId?: string;
  razorpayTokenId?: string;
  tokenStatus?: 'active' | 'initiated' | 'failed' | 'prefill_fallback';
  isDefault: boolean;
  createdAt?: string | Date;
}

export interface PlanStorageLimitContract {
  storageLimitBytes: number;
}

export interface WorkspaceStorageSummaryContract {
  usedBytes: number;
  reservedBytes?: number;
  limitBytes: number;
  remainingBytes: number;
  percentage: number;
  plan: string;
  planName?: string;
  isOverridden?: boolean;
}

export interface StorageQuotaExceededDetailsContract {
  usedBytes: number;
  reservedBytes: number;
  requestedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  plan: string;
  planName: string;
  upgradeRequired: boolean;
}
