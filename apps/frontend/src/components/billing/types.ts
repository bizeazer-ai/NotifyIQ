export interface PaymentMethod {
  id: string;
  gateway?: 'stripe' | 'razorpay' | 'local';
  type: 'card' | 'upi' | 'bank_transfer';
  brand?: string;
  last4?: string;
  expiryMonth?: string;
  expiryYear?: string;
  upiId?: string;
  holderName?: string;
  isDefault?: boolean;
  stripePaymentMethodId?: string;
  stripeSetupIntentId?: string;
  razorpayTokenId?: string;
  razorpayCustomerId?: string;
  tokenStatus?: 'active' | 'initiated' | 'failed' | 'prefill_fallback';
  hasPrefillCard?: boolean;
  createdAt?: string;
}

export interface BillingAddress {
  companyName: string;
  taxId: string;
  billingEmail: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface PrepareRazorpayResponse {
  orderId: string;
  amount: number;
  baseAmount: number;
  gstAmount: number;
  currency: string;
  keyId: string;
  customerId: string;
  plan: string;
  selectedMethod: PaymentMethod | null;
  razorpayTokenId: string | null;
  prefillCard?: {
    number: string;
    expiryMonth: string;
    expiryYear: string;
    holderName: string;
    brand: string;
  } | null;
  prefill: {
    name: string;
    email?: string;
    contact?: string;
    method?: 'card' | 'upi';
    vpa?: string;
  };
}

