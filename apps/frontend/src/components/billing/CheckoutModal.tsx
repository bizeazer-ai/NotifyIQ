import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { Stripe, StripeElements } from '@stripe/stripe-js';
import { Elements, CardElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { apiClient } from '../../lib/api/apiClient';
import { toast } from '../../lib/alerts';
import { Icon } from '../ui/Icon';
import { StripeCardField, getStripePromise } from './StripeCardElement';
import { launchRazorpayPayment, loadRazorpayStandard } from './razorpayClient';
import type { BillingAddress, PaymentMethod, PrepareRazorpayResponse } from './types';

export type { BillingAddress, PaymentMethod };

export interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  savedMethods: PaymentMethod[];
  billingDetails?: BillingAddress;
  workspaceCurrency?: string;
  initialGateway?: 'razorpay' | 'stripe';
  initialPlan?: string;
  initialStep?: 1 | 2 | 3;
  currentPlan?: string;
  subscriptionStatus?: string;
}

interface CurrencyPriceEntry {
  monthly: number;
  yearly: number;
}

interface PlanDefinition {
  planId: string;
  name: string;
  description: string;
  currencyPricing?: Record<string, CurrencyPriceEntry>;
  priceMonthlyUsd?: number;
  priceMonthlyInr?: number;
  maxContacts: number;
  aiMonthlyTokenLimit: number;
  popular?: boolean;
}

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

function getCurrencySymbol(code: string): string {
  const upper = (code || '').trim().toUpperCase();
  return CURRENCY_SYMBOLS[upper] || `${upper} `;
}

function isIndiaTaxJurisdiction(country?: string, fallbackCurrency?: string): boolean {
  const norm = (country || '').trim().toLowerCase();
  if (norm) {
    return norm === 'india' || norm === 'in' || norm === 'ind';
  }
  return (fallbackCurrency || '').trim().toUpperCase() === 'INR';
}

function resolvePlanMonthlyPrice(plan: PlanDefinition | undefined, currency: string): number | null {
  if (!plan) return null;
  const code = (currency || '').trim().toUpperCase();
  if (!code) return null;

  const entry = plan.currencyPricing?.[code];
  if (entry && typeof entry.monthly === 'number' && !Number.isNaN(entry.monthly)) {
    return entry.monthly;
  }

  // Fallback ONLY to matching legacy currency column if currencyPricing lacks this key
  if (code === 'INR' && typeof plan.priceMonthlyInr === 'number' && !Number.isNaN(plan.priceMonthlyInr)) {
    return plan.priceMonthlyInr;
  }
  if (code === 'USD' && typeof plan.priceMonthlyUsd === 'number' && !Number.isNaN(plan.priceMonthlyUsd)) {
    return plan.priceMonthlyUsd;
  }

  return null;
}

const PLAN_RANK: Record<string, number> = {
  free: 0,
  starter: 1,
  growth: 2,
  enterprise: 3,
};

interface InnerFormProps {
  onClose: () => void;
  onSuccess: () => void;
  savedMethods: PaymentMethod[];
  billingDetails?: BillingAddress;
  workspaceCurrency: string;
  initialGateway: 'razorpay' | 'stripe';
  initialPlan: string;
  initialStep?: 1 | 2 | 3;
  currentPlan?: string;
  subscriptionStatus?: string;
  stripe: Stripe | null;
  elements: StripeElements | null;
}

function StripeCheckoutBridge(props: Omit<InnerFormProps, 'stripe' | 'elements'>) {
  const stripe = useStripe();
  const elements = useElements();
  return <CheckoutModalForm {...props} stripe={stripe} elements={elements} />;
}

function CheckoutModalForm({
  onClose,
  onSuccess,
  savedMethods = [],
  billingDetails,
  workspaceCurrency,
  initialGateway,
  initialPlan,
  initialStep = 1,
  currentPlan,
  subscriptionStatus,
  stripe,
  elements,
}: InnerFormProps) {
  // Stepper state: 1: Plan, 2: Gateway, 3: Payment Option & Confirmation
  const [step, setStep] = useState<1 | 2 | 3>(initialStep || 1);

  // Form selections
  const [selectedPlanId, setSelectedPlanId] = useState<string>(initialPlan || 'growth');

  useEffect(() => {
    if (initialStep) setStep(initialStep);
    if (initialPlan) setSelectedPlanId(initialPlan);
  }, [initialStep, initialPlan]);
  const [gateway, setGateway] = useState<'razorpay' | 'stripe'>(initialGateway);
  const [paymentOption, setPaymentOption] = useState<'saved' | 'gateway'>('saved');
  const [selectedMethodId, setSelectedMethodId] = useState<string>('');
  const [savedCardCvv, setSavedCardCvv] = useState<string>('');
  const [useInlineStripeCard, setUseInlineStripeCard] = useState(false);

  // Workspace Billing Details (synchronized and attached to checkout session / intent)
  // Country drives Indian GST jurisdiction — NEVER mutated by toggling Stripe vs Razorpay.
  const [billingForm, setBillingForm] = useState<BillingAddress>({
    companyName: billingDetails?.companyName || '',
    taxId: billingDetails?.taxId || '',
    billingEmail: billingDetails?.billingEmail || '',
    phone: billingDetails?.phone || '',
    addressLine1: billingDetails?.addressLine1 || '',
    addressLine2: billingDetails?.addressLine2 || '',
    city: billingDetails?.city || '',
    state: billingDetails?.state || '',
    postalCode: billingDetails?.postalCode || '',
    country: billingDetails?.country || '',
  });
  const [isEditingBilling, setIsEditingBilling] = useState<boolean>(false);

  // Dynamic Plans state (zero hardcoded price fallbacks)
  const [availablePlans, setAvailablePlans] = useState<PlanDefinition[]>([]);
  const [loadingPlans, setLoadingPlans] = useState<boolean>(true);
  const [plansError, setPlansError] = useState<string | null>(null);

  // Execution states & explicit error feedback
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Coupon Engine State
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountType: 'percentage' | 'fixed';
    discountAmount: number;
    currency: string;
  } | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);

  // Load live plans strictly from database
  useEffect(() => {
    let active = true;
    setLoadingPlans(true);
    setPlansError(null);
    apiClient
      .get<{ data: any[] }>('/api/billing/plans')
      .then((res) => {
        if (!active) return;
        const rawList = Array.isArray(res.data) ? res.data : [];
        const paidPlans: PlanDefinition[] = rawList
          .filter((p) => p.planId !== 'free' && p.isActive !== false)
          .map((p) => ({
            planId: p.planId,
            name: p.name || `${p.planId.toUpperCase()} Plan`,
            description: p.description || '',
            currencyPricing: p.currencyPricing,
            priceMonthlyUsd: p.priceMonthlyUsd,
            priceMonthlyInr: p.priceMonthlyInr,
            maxContacts: p.maxContacts ?? 0,
            aiMonthlyTokenLimit: p.aiMonthlyTokenLimit ?? 0,
            popular: p.planId === 'growth',
          }));
        setAvailablePlans(paidPlans);
        if (paidPlans.length === 0) {
          setPlansError('No active subscription plans are currently available.');
        }
      })
      .catch((err) => {
        if (!active) return;
        setAvailablePlans([]);
        setPlansError(err?.message || 'Unable to load subscription plans from the billing server.');
      })
      .finally(() => {
        if (active) setLoadingPlans(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Update billing form when billingDetails prop updates (never tie country to gateway toggle)
  useEffect(() => {
    if (billingDetails) {
      setBillingForm({
        companyName: billingDetails.companyName || '',
        taxId: billingDetails.taxId || '',
        billingEmail: billingDetails.billingEmail || '',
        phone: billingDetails.phone || '',
        addressLine1: billingDetails.addressLine1 || '',
        addressLine2: billingDetails.addressLine2 || '',
        city: billingDetails.city || '',
        state: billingDetails.state || '',
        postalCode: billingDetails.postalCode || '',
        country: billingDetails.country || '',
      });
    }
  }, [billingDetails]);

  // Filter compatible saved payment methods for selected gateway
  const compatibleSavedMethods = useMemo(() => {
    return savedMethods.filter((m) =>
      gateway === 'stripe' ? Boolean(m.stripePaymentMethodId) : m.gateway !== 'stripe',
    );
  }, [savedMethods, gateway]);

  // Adjust default payment option when gateway changes
  useEffect(() => {
    if (compatibleSavedMethods.length > 0) {
      setPaymentOption('saved');
      const def = compatibleSavedMethods.find((m) => m.isDefault) || compatibleSavedMethods[0];
      setSelectedMethodId(def.id);
    } else {
      setPaymentOption('gateway');
      setSelectedMethodId('');
    }
    setSavedCardCvv('');
    setErrorMessage(null);
  }, [gateway, compatibleSavedMethods]);

  // Authoritative workspace currency — NEVER flips when toggling Stripe vs Razorpay
  const currencyCode = (workspaceCurrency || '').trim().toUpperCase();
  const currencySymbol = getCurrencySymbol(currencyCode);
  const isRazorpay = gateway === 'razorpay';

  // Selected plan calculation (strictly from admin-configured currencyPricing)
  const selectedPlanData =
    availablePlans.find((p) => p.planId === selectedPlanId) || availablePlans[0];
  const resolvedBasePrice = resolvePlanMonthlyPrice(selectedPlanData, currencyCode);
  const isPriceConfigured = resolvedBasePrice !== null && currencyCode.length === 3;
  const basePrice = resolvedBasePrice ?? 0;

  let discountAmount = 0;
  if (appliedCoupon && isPriceConfigured) {
    if (appliedCoupon.discountType === 'percentage') {
      discountAmount = Math.round(((basePrice * appliedCoupon.discountAmount) / 100) * 100) / 100;
    } else {
      discountAmount = Math.round(appliedCoupon.discountAmount * 100) / 100;
    }
    discountAmount = Math.min(basePrice, discountAmount);
  }

  // Indian GST (18%) driven strictly by buyer tax jurisdiction (country, with empty-country INR parity), NOT gateway selection.
  // Section 170 CGST Act: INR GST rounded to nearest whole rupee; 2-decimal precision for other currencies.
  const isGstApplicable = isIndiaTaxJurisdiction(billingForm.country, currencyCode);
  const taxableBase = Math.max(0, Math.round((basePrice - discountAmount) * 100) / 100);
  const gstAmount =
    isPriceConfigured && isGstApplicable
      ? currencyCode === 'INR'
        ? Math.round(taxableBase * 0.18)
        : Math.round(taxableBase * 0.18 * 100) / 100
      : 0;
  const totalPrice = Math.round((taxableBase + gstAmount) * 100) / 100;

  const handleApplyCoupon = async () => {
    if (!couponInput.trim()) return;
    setCouponError(null);
    setValidatingCoupon(true);
    try {
      const res = await apiClient.post<{
        data: {
          valid: boolean;
          code: string;
          discountType: 'percentage' | 'fixed';
          discountAmount: number;
          currency: string;
        };
      }>('/api/billing/coupons/validate', {
        code: couponInput.trim().toUpperCase(),
        plan: selectedPlanId,
        currency: currencyCode,
      });

      if (res.data?.valid) {
        setAppliedCoupon(res.data);
        toast.success(`Coupon "${res.data.code}" applied!`);
      }
    } catch (err: any) {
      setAppliedCoupon(null);
      const msg = err.response?.data?.message || err.message || 'Invalid coupon code';
      setCouponError(msg);
      toast.error(msg);
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponError(null);
  };

  const selectedSavedMethod = compatibleSavedMethods.find((m) => m.id === selectedMethodId);

  // =========================================================================
  // EXECUTION: PROCESS PAYMENT
  // =========================================================================
  const handleExecutePayment = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    try {
      if (!selectedPlanData || !isPriceConfigured) {
        throw new Error(
          `Pricing for ${selectedPlanData?.name || selectedPlanId} is not configured in ${currencyCode || 'your workspace currency'}. Please contact support.`,
        );
      }
      // Validate billing details existence
      if (!billingForm.billingEmail || !billingForm.billingEmail.includes('@')) {
        throw new Error('A valid workspace billing email is required to generate the invoice.');
      }
      if (!billingForm.companyName.trim()) {
        throw new Error('Company or workspace legal name is required for billing invoices.');
      }

      // ─────────────────────────────────────────────────────────────────────
      // GATEWAY 1: STRIPE
      // ─────────────────────────────────────────────────────────────────────
      if (gateway === 'stripe') {
        if (paymentOption === 'gateway' && !useInlineStripeCard) {
          // OPTION B: Open Hosted Stripe Checkout Session
          toast.info('Initializing hosted Stripe Checkout session...');
          const sessionRes = await apiClient.post<{
            data: { checkoutUrl: string; sessionId: string };
          }>('/api/billing/stripe/checkout', {
            plan: selectedPlanId,
            billingDetails: billingForm,
          });

          if (!sessionRes?.data?.checkoutUrl) {
            throw new Error('Failed to generate official Stripe Checkout session URL.');
          }

          if (sessionRes.data.sessionId.startsWith('cs_mock_')) {
            const verifyRes = await apiClient.post<{ message: string }>('/api/billing/stripe/verify', {
              sessionId: sessionRes.data.sessionId,
            });
            toast.success(verifyRes.message || 'Mock Stripe Checkout verified successfully!');
            onSuccess();
            onClose();
            return;
          }

          window.location.assign(sessionRes.data.checkoutUrl);
          return;
        }

        // OPTION A: Saved Stripe Method or Inline CardElement PaymentIntent
        if (paymentOption === 'saved' && (!selectedSavedMethod || !selectedSavedMethod.stripePaymentMethodId)) {
          throw new Error('No valid saved Stripe payment method selected. Please use Open Gateway Checkout.');
        }

        toast.info('Creating Stripe PaymentIntent with attached billing details...');
        const intentRes = await apiClient.post<{
          data: {
            clientSecret: string;
            paymentIntentId: string;
            publishableKey: string;
            status?: string;
          };
        }>('/api/billing/stripe/payment-intent', {
          plan: selectedPlanId,
          paymentMethodId: paymentOption === 'saved' ? selectedSavedMethod?.stripePaymentMethodId : undefined,
          billingDetails: billingForm,
          couponCode: appliedCoupon?.code,
        });

        const { clientSecret, paymentIntentId, status: intentStatus } = intentRes.data;
        if (!clientSecret || !paymentIntentId) {
          throw new Error('Invalid response from Stripe PaymentIntent initialization.');
        }

        // Mock mode shortcut (ONLY for mock client secrets)
        if (clientSecret.startsWith('pi_mock_')) {
          const confirmRes = await apiClient.post<{ message: string; data?: any }>(
            '/api/billing/stripe/confirm-payment',
            {
              paymentIntentId,
              plan: selectedPlanId,
              savePaymentMethod: true,
              billingDetails: billingForm,
            },
          );
          toast.success(confirmRes.message || 'Payment confirmed via Stripe!');
          onSuccess();
          onClose();
          return;
        }

        // Live Stripe flow strictly requires loaded Stripe.js instance
        if (!stripe) {
          throw new Error('Stripe payment processor is still loading. Please wait a moment and retry.');
        }

        // Frictionless off-session completion for saved card
        if (intentStatus === 'succeeded') {
          toast.info('Saved card charged successfully. Activating workspace subscription...');
          const confirmRes = await apiClient.post<{ message: string; data?: any }>(
            '/api/billing/stripe/confirm-payment',
            {
              paymentIntentId,
              plan: selectedPlanId,
              savePaymentMethod: true,
              billingDetails: billingForm,
            },
          );
          toast.success(confirmRes.message || 'Subscription successfully activated!');
          onSuccess();
          onClose();
          return;
        }

        let confirmResult: any;
        if (paymentOption === 'saved' && selectedSavedMethod?.stripePaymentMethodId) {
          if (intentStatus === 'requires_action') {
            toast.info('Authorizing 3D Secure bank challenge with Stripe...');
            confirmResult = await stripe.handleNextAction({
              clientSecret,
            });
          } else {
            toast.info(`Authorizing saved card (${selectedSavedMethod.brand || 'Card'} •••• ${selectedSavedMethod.last4}) with Stripe...`);
            confirmResult = await stripe.confirmCardPayment(clientSecret, {
              payment_method: selectedSavedMethod.stripePaymentMethodId,
            });
          }
        } else {
          if (!elements) throw new Error('Stripe card elements context is not loaded.');
          const cardEl = elements.getElement(CardElement);
          if (!cardEl) throw new Error('Stripe Card element is not mounted.');

          toast.info('Authorizing card with Stripe 3D Secure...');
          confirmResult = await stripe.confirmCardPayment(clientSecret, {
            payment_method: {
              card: cardEl,
              billing_details: {
                name: billingForm.companyName.trim() || 'Workspace Admin',
                email: billingForm.billingEmail || undefined,
                phone: billingForm.phone || undefined,
                address: {
                  line1: billingForm.addressLine1 || undefined,
                  line2: billingForm.addressLine2 || undefined,
                  city: billingForm.city || undefined,
                  state: billingForm.state || undefined,
                  postal_code: billingForm.postalCode || undefined,
                  country: billingForm.country === 'India' ? 'IN' : 'US',
                },
              },
            },
          });
        }

        if (confirmResult?.error) {
          throw new Error(confirmResult.error.message || 'Stripe payment authorization failed.');
        }

        // Handle 3DS Action if status is requires_action
        if (confirmResult?.paymentIntent?.status === 'requires_action') {
          toast.info('Additional authentication required (3D Secure). Please complete verification...');
          const nextActionResult = await stripe.handleNextAction({
            clientSecret,
          });
          if (nextActionResult.error) {
            throw new Error(nextActionResult.error.message || '3D Secure authentication failed.');
          }
          confirmResult = nextActionResult;
        }

        if (confirmResult?.paymentIntent?.status === 'succeeded') {
          toast.info('Payment captured. Activating workspace subscription...');
          const confirmRes = await apiClient.post<{
            message: string;
            data?: {
              success: boolean;
              requiresAction?: boolean;
              clientSecret?: string;
              message?: string;
            };
            requiresAction?: boolean;
            clientSecret?: string;
          }>(
            '/api/billing/stripe/confirm-payment',
            {
              paymentIntentId: confirmResult.paymentIntent.id,
              plan: selectedPlanId,
              savePaymentMethod: true,
              billingDetails: billingForm,
            },
          );

          const resData = confirmRes.data || confirmRes;
          if (resData.requiresAction && resData.clientSecret) {
            toast.info('Additional 3D Secure bank authentication required...');
            const finalAction = await stripe.handleNextAction({ clientSecret: resData.clientSecret });
            if (finalAction.error) {
              throw new Error(finalAction.error.message || '3D Secure verification failed.');
            }
            const secondConfirm = await apiClient.post<{ message: string; data?: any }>(
              '/api/billing/stripe/confirm-payment',
              {
                paymentIntentId: confirmResult.paymentIntent.id,
                plan: selectedPlanId,
                savePaymentMethod: true,
                billingDetails: billingForm,
              },
            );
            toast.success(secondConfirm.message || 'Subscription successfully activated!');
            onSuccess();
            onClose();
            return;
          }

          toast.success(confirmRes.message || 'Subscription successfully activated!');
          onSuccess();
          onClose();
        } else {
          throw new Error(
            `Payment did not finalize (Stripe status: ${confirmResult?.paymentIntent?.status || 'unknown'}).`,
          );
        }
        return;
      }

      // ─────────────────────────────────────────────────────────────────────
      // GATEWAY 2: RAZORPAY
      // ─────────────────────────────────────────────────────────────────────
      toast.info(`Preparing Razorpay order in ${currencyCode} with workspace billing details...`);
      const prepRes = await apiClient.post<{ data: PrepareRazorpayResponse }>(
        '/api/billing/razorpay/prepare-payment',
        {
          plan: selectedPlanId,
          paymentMethodId: paymentOption === 'saved' ? selectedMethodId : undefined,
          billingDetails: billingForm,
          couponCode: appliedCoupon?.code,
        },
      );

      const prep = prepRes.data;
      if (!prep || !prep.orderId) {
        throw new Error('Failed to prepare official Razorpay order.');
      }

      // Mock mode shortcut
      if (prep.orderId.startsWith('order_mock_')) {
        const verifyRes = await apiClient.post<{ message: string }>('/api/billing/razorpay/verify', {
          razorpay_order_id: prep.orderId,
          razorpay_payment_id: `pay_mock_${Date.now()}`,
          razorpay_signature: 'mock_sig',
          plan: selectedPlanId,
          savePaymentMethod: true,
          paymentMethodId: paymentOption === 'saved' ? selectedMethodId : undefined,
        });
        toast.success(verifyRes.message || 'Razorpay payment verified successfully!');
        onSuccess();
        onClose();
        return;
      }

      if (paymentOption === 'gateway') {
        // OPTION B: Open Official Standard Razorpay Modal
        toast.info('Launching Razorpay checkout modal...');
        const StandardRazorpay = await loadRazorpayStandard();
        if (!StandardRazorpay) {
          throw new Error('Razorpay SDK failed to load. Please disable ad-blockers and try again.');
        }

        const rzp = new StandardRazorpay({
          key: prep.keyId,
          amount: prep.amount,
          currency: prep.currency || currencyCode,
          name: billingForm.companyName || 'NotifyIQ Platform',
          description: `NotifyIQ ${selectedPlanId.toUpperCase()} Subscription${isGstApplicable ? ' + 18% GST (HSN 998314)' : ''}`,
          order_id: prep.orderId,
          customer_id: prep.customerId,
          save: 1,
          prefill: {
            name: billingForm.companyName || prep.prefill.name,
            email: billingForm.billingEmail || prep.prefill.email,
            contact: billingForm.phone || prep.prefill.contact,
          },
          handler: async (response: any) => {
            setSubmitting(true);
            try {
              toast.info('Verifying signature & activating subscription...');
              const verifyRes = await apiClient.post<{ message: string }>('/api/billing/razorpay/verify', {
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                plan: selectedPlanId,
                savePaymentMethod: true,
              });
              toast.success(verifyRes.message || 'Razorpay payment captured & verified!');
              onSuccess();
              onClose();
            } catch (err: any) {
              const msg = err.message || 'Payment verification failed.';
              console.error('[CheckoutModal] Razorpay verification error:', err);
              setErrorMessage(msg);
              toast.error(msg);
            } finally {
              setSubmitting(false);
            }
          },
          modal: {
            ondismiss: () => {
              setSubmitting(false);
            },
          },
          theme: { color: '#2563eb' },
        });

        rzp.open();
        return;
      }

      // OPTION A: Saved Razorpay Token Checkout
      if (!prep.razorpayTokenId && !selectedSavedMethod) {
        throw new Error('No valid tokenized payment method available. Please use Open Gateway Checkout.');
      }

      const savedCardForCustom =
        selectedSavedMethod?.type === 'card' &&
        prep.razorpayTokenId &&
        savedCardCvv.replace(/\D/g, '').length >= 3
          ? {
              number: '',
              expiryMonth: selectedSavedMethod.expiryMonth || '12',
              expiryYear: selectedSavedMethod.expiryYear || '28',
              holderName: selectedSavedMethod.holderName || billingForm.companyName,
              cvv: savedCardCvv.replace(/\D/g, ''),
            }
          : null;

      await launchRazorpayPayment({
        keyId: prep.keyId,
        amount: prep.amount,
        currency: prep.currency || currencyCode,
        orderId: prep.orderId,
        customerId: prep.customerId,
        saveCard: true,
        description: `NotifyIQ ${selectedPlanId.toUpperCase()} Subscription${isGstApplicable ? ' + 18% GST' : ''}`,
        prefill: {
          name: billingForm.companyName || prep.prefill.name,
          email: billingForm.billingEmail || prep.prefill.email,
          contact: billingForm.phone || prep.prefill.contact,
          method: prep.prefill.method,
        },
        tokenId: prep.razorpayTokenId || null,
        card: savedCardForCustom,
        onSuccess: async (response) => {
          setSubmitting(true);
          try {
            toast.info('Verifying signature & activating subscription on Razorpay API...');
            const verifyRes = await apiClient.post<{ message: string }>('/api/billing/razorpay/verify', {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              plan: selectedPlanId,
              savePaymentMethod: true,
              paymentMethodId: selectedMethodId || undefined,
            });
            toast.success(verifyRes.message || `Payment verified! ID: ${response.razorpay_payment_id}`);
            onSuccess();
            onClose();
          } catch (verifyErr: any) {
            const msg = verifyErr.message || 'Signature verification failed';
            console.error('[CheckoutModal] Razorpay custom verification error:', verifyErr);
            setErrorMessage(msg);
            toast.error(msg);
          } finally {
            setSubmitting(false);
          }
        },
        onError: (msg) => {
          console.error('[CheckoutModal] Razorpay launch error:', msg);
          setErrorMessage(msg);
          toast.error(msg);
          setSubmitting(false);
        },
      });
    } catch (err: any) {
      const msg = err.message || 'Payment transaction encountered an error. Please retry.';
      console.error('[CheckoutModal] Critical payment error:', err);
      setSavedCardCvv('');
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      {/* ── Stepper Navigation ──────────────────────────────────── */}
      <nav className="checkout-stepper" aria-label="Checkout Progress">
        <button
          type="button"
          className={`checkout-step-item ${step === 1 ? 'active' : step > 1 ? 'completed' : ''}`}
          onClick={() => {
            if (!submitting) {
              setStep(1);
              setErrorMessage(null);
            }
          }}
          disabled={submitting}
        >
          <span className="checkout-step-badge">
            {step > 1 ? <Icon name="check" size={13} style={{ strokeWidth: 3 }} /> : '1'}
          </span>
          <span className="checkout-step-title">Choose Plan</span>
        </button>

        <div className={`checkout-step-connector ${step > 1 ? 'completed' : ''}`} />

        <button
          type="button"
          className={`checkout-step-item ${step === 2 ? 'active' : step > 2 ? 'completed' : ''}`}
          onClick={() => {
            if (!submitting) {
              setStep(2);
              setErrorMessage(null);
            }
          }}
          disabled={submitting}
        >
          <span className="checkout-step-badge">
            {step > 2 ? <Icon name="check" size={13} style={{ strokeWidth: 3 }} /> : '2'}
          </span>
          <span className="checkout-step-title">Select Gateway</span>
        </button>

        <div className={`checkout-step-connector ${step > 2 ? 'completed' : ''}`} />

        <button
          type="button"
          className={`checkout-step-item ${step === 3 ? 'active' : ''}`}
          onClick={() => {
            if (!submitting) {
              setStep(3);
              setErrorMessage(null);
            }
          }}
          disabled={submitting}
        >
          <span className="checkout-step-badge">3</span>
          <span className="checkout-step-title">Confirm &amp; Pay</span>
        </button>
      </nav>

      {/* ── Strict Error Alert Banner ────────────────────────────── */}
      {errorMessage && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '10px',
            padding: '10px 14px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-error-muted)',
            border: '1px solid var(--color-error)',
            color: 'var(--color-foreground)',
            fontSize: 'var(--text-xs)',
          }}
        >
          <Icon name="alert" size={16} style={{ color: 'var(--color-error)', marginTop: '2px' }} />
          <div style={{ flex: 1 }}>
            <span style={{ fontWeight: 700, color: 'var(--color-error)' }}>Payment Failed: </span>
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--color-foreground-secondary)',
              padding: '2px',
            }}
            title="Dismiss error"
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      )}

      {/* ── Horizontal Sliding Track Viewport ───────────────────── */}
      <div className="checkout-slider-viewport">
        <div
          className="checkout-slider-track"
          style={{ transform: `translateX(-${(step - 1) * 33.333333}%)` }}
        >
          {/* ═══════════════════════════════════════════════════════
              STEP 1: PLAN SELECTION
             ═══════════════════════════════════════════════════════ */}
          <div className="checkout-slider-pane">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <div>
                <label className="form-label-styled" style={{ display: 'block', fontSize: 'var(--text-xs)', marginBottom: '4px' }}>
                  Select Subscription Plan
                </label>
                <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', margin: 0 }}>
                  Choose your team scale and conversational quota. You can upgrade anytime.
                </p>
              </div>

              {loadingPlans ? (
                <div style={{ padding: '24px', textAlign: 'center' }}>
                  <Icon name="spinner" size={20} className="spin" style={{ color: 'var(--color-primary)' }} />
                  <div style={{ marginTop: '6px', fontSize: '11px', color: 'var(--color-foreground-secondary)' }}>
                    Fetching available plans...
                  </div>
                </div>
              ) : plansError ? (
                <div
                  role="alert"
                  style={{
                    padding: '16px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-error-muted)',
                    border: '1px solid var(--color-error)',
                    fontSize: '12px',
                    color: 'var(--color-foreground)',
                  }}
                >
                  <strong style={{ color: 'var(--color-error)' }}>Plan Catalog Unavailable: </strong>
                  {plansError}
                </div>
              ) : (
                <div
                  style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}
                  role="radiogroup"
                  aria-label="Subscription Plans"
                >
                  {availablePlans.map((p) => {
                    const isSelected = selectedPlanId === p.planId;
                    const currentRank = PLAN_RANK[(currentPlan || 'free').toLowerCase()] ?? 0;
                    const targetRank = PLAN_RANK[p.planId.toLowerCase()] ?? 1;
                    const isCurrentTier = (currentPlan || '').toLowerCase() === p.planId.toLowerCase();
                    const isDowngrade = subscriptionStatus === 'active' && targetRank < currentRank;
                    const planPrice = resolvePlanMonthlyPrice(p, currencyCode);
                    const isPriceMissing = planPrice === null;
                    const isDisabledCard = isDowngrade || isPriceMissing;

                    return (
                      <label
                        key={p.planId}
                        className={`radio-card ${isSelected ? 'selected' : ''} ${isDisabledCard ? 'disabled' : ''}`}
                        style={{
                          padding: '12px 14px',
                          position: 'relative',
                          opacity: isDisabledCard ? 0.55 : 1,
                          cursor: isDisabledCard ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <input
                          type="radio"
                          name="checkoutPlan"
                          value={p.planId}
                          checked={isSelected}
                          onChange={() => {
                            if (!isDisabledCard) {
                              setSelectedPlanId(p.planId);
                              setErrorMessage(null);
                            }
                          }}
                          disabled={submitting || isDisabledCard}
                          className="sr-only"
                        />

                        {isPriceMissing ? (
                          <span
                            style={{
                              position: 'absolute',
                              top: '8px',
                              right: '10px',
                              fontSize: '9px',
                              fontWeight: 800,
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              backgroundColor: 'var(--color-error-muted)',
                              color: 'var(--color-error)',
                              border: '1px solid var(--color-error)',
                            }}
                          >
                            No {currencyCode || 'Currency'} Rate
                          </span>
                        ) : isDowngrade ? (
                          <span
                            style={{
                              position: 'absolute',
                              top: '8px',
                              right: '10px',
                              fontSize: '9px',
                              fontWeight: 800,
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              backgroundColor: 'rgba(148, 163, 184, 0.15)',
                              color: 'var(--color-foreground-secondary)',
                              border: '1px solid var(--color-border)',
                            }}
                          >
                            Downgrade locked
                          </span>
                        ) : isCurrentTier ? (
                          <span
                            style={{
                              position: 'absolute',
                              top: '8px',
                              right: '10px',
                              fontSize: '9px',
                              fontWeight: 800,
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              backgroundColor: 'rgba(16, 185, 129, 0.15)',
                              color: 'var(--color-success)',
                              border: '1px solid var(--color-success)',
                            }}
                          >
                            Current Tier
                          </span>
                        ) : p.popular ? (
                          <span
                            style={{
                              position: 'absolute',
                              top: '8px',
                              right: '10px',
                              fontSize: '9px',
                              fontWeight: 800,
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              backgroundColor: 'var(--color-primary-muted)',
                              color: 'var(--color-primary)',
                              border: '1px solid var(--color-primary-light)',
                            }}
                          >
                            Popular
                          </span>
                        ) : null}

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                          <span className="radio-checkbox-indicator" aria-hidden="true">
                            {isSelected && <Icon name="check" size={13} style={{ strokeWidth: 3 }} />}
                          </span>
                          <span style={{ fontWeight: 800, fontSize: '13.5px', color: 'var(--color-foreground)' }}>
                            {p.name}
                          </span>
                        </div>

                        <div style={{ fontSize: '16px', fontWeight: 800, color: isPriceMissing ? 'var(--color-error)' : 'var(--color-primary)', marginBottom: '4px', paddingLeft: '26px' }}>
                          {isPriceMissing ? (
                            <span style={{ fontSize: '12px', fontWeight: 700 }}>
                              Unavailable in {currencyCode || 'workspace currency'}
                            </span>
                          ) : (
                            <>
                              {currencySymbol}
                              {planPrice.toLocaleString()}
                              <span style={{ fontSize: '11px', fontWeight: 500, color: 'var(--color-foreground-secondary)' }}>
                                {isGstApplicable ? ` ${currencyCode}/mo + 18% GST` : ` ${currencyCode}/mo`}
                              </span>
                            </>
                          )}
                        </div>

                        <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)', paddingLeft: '26px', lineHeight: 1.4 }}>
                          <div>• {p.maxContacts.toLocaleString()} Contacts</div>
                          <div>• {(p.aiMonthlyTokenLimit / 1000).toLocaleString()}k AI Tokens / mo</div>
                          <div>• Unlimited Broadcasts</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}

              {/* Step 1 Actions */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'var(--space-2)' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setStep(2);
                    setErrorMessage(null);
                  }}
                  disabled={submitting || loadingPlans || !isPriceConfigured}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <span>Next: Select Gateway</span>
                  <Icon name="chevron-right" size={14} />
                </button>
              </div>
            </div>
          </div>

          {/* ═══════════════════════════════════════════════════════
              STEP 2: GATEWAY SELECTION
             ═══════════════════════════════════════════════════════ */}
          <div className="checkout-slider-pane">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <div>
                <label className="form-label-styled" style={{ display: 'block', fontSize: 'var(--text-xs)', marginBottom: '4px' }}>
                  Select Payment Gateway (Workspace Currency: {currencyCode || 'Unconfigured'})
                </label>
                <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', margin: 0 }}>
                  Your workspace is billed strictly in <strong>{currencyCode || 'your configured currency'}</strong> across both payment processors.
                </p>
              </div>

              <div
                style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}
                role="radiogroup"
                aria-label="Payment Gateways"
              >
                {/* GATEWAY 1: STRIPE */}
                <label className={`radio-card ${gateway === 'stripe' ? 'selected' : ''}`}>
                  <input
                    type="radio"
                    name="checkoutGateway"
                    value="stripe"
                    checked={gateway === 'stripe'}
                    onChange={() => {
                      setGateway('stripe');
                      setErrorMessage(null);
                    }}
                    disabled={submitting}
                    className="sr-only"
                  />
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span className="radio-checkbox-indicator" aria-hidden="true">
                        {gateway === 'stripe' && <Icon name="check" size={13} style={{ strokeWidth: 3 }} />}
                      </span>
                      <span style={{ fontWeight: 800, fontSize: '13.5px', color: 'var(--color-foreground)' }}>
                        Stripe ({currencyCode})
                      </span>
                    </div>
                    <Icon name="credit-card" size={16} style={{ color: 'var(--color-primary)' }} />
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)', paddingLeft: '26px', lineHeight: 1.4 }}>
                    <div style={{ fontWeight: 600, color: 'var(--color-foreground)' }}>Global &amp; Multi-Currency Cards</div>
                    <div>Visa, Mastercard, AMEX, Apple Pay, Google Pay with 3D Secure 2 in {currencyCode}.</div>
                  </div>
                </label>

                {/* GATEWAY 2: RAZORPAY */}
                <label className={`radio-card ${gateway === 'razorpay' ? 'selected' : ''}`}>
                  <input
                    type="radio"
                    name="checkoutGateway"
                    value="razorpay"
                    checked={gateway === 'razorpay'}
                    onChange={() => {
                      setGateway('razorpay');
                      setErrorMessage(null);
                    }}
                    disabled={submitting}
                    className="sr-only"
                  />
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span className="radio-checkbox-indicator" aria-hidden="true">
                        {gateway === 'razorpay' && <Icon name="check" size={13} style={{ strokeWidth: 3 }} />}
                      </span>
                      <span style={{ fontWeight: 800, fontSize: '13.5px', color: 'var(--color-foreground)' }}>
                        Razorpay ({currencyCode})
                      </span>
                    </div>
                    <Icon name="shield" size={16} style={{ color: 'var(--color-success)' }} />
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)', paddingLeft: '26px', lineHeight: 1.4 }}>
                    <div style={{ fontWeight: 600, color: 'var(--color-foreground)' }}>UPI, Cards &amp; Netbanking</div>
                    <div>Instant UPI QR, RuPay, Netbanking, and international cards in {currencyCode}.</div>
                  </div>
                </label>
              </div>

              {/* Step 2 Actions */}
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 'var(--space-2)' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setStep(1);
                    setErrorMessage(null);
                  }}
                  disabled={submitting}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Icon name="chevron-left" size={14} />
                  <span>Back to Plans</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setStep(3);
                    setErrorMessage(null);
                  }}
                  disabled={submitting}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <span>Next: Payment Method</span>
                  <Icon name="chevron-right" size={14} />
                </button>
              </div>
            </div>
          </div>

          {/* ═══════════════════════════════════════════════════════
              STEP 3: PAYMENT OPTION & COMPLETION
             ═══════════════════════════════════════════════════════ */}
          <div className="checkout-slider-pane">
            <form onSubmit={handleExecutePayment} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <div>
                <label className="form-label-styled" style={{ display: 'block', fontSize: 'var(--text-xs)', marginBottom: '4px' }}>
                  Select Payment Option
                </label>
                <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', margin: 0 }}>
                  Pay instantly using saved methods or open the official gateway portal.
                </p>
              </div>

              {/* Two clear options */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }} role="radiogroup" aria-label="Payment Options">
                {/* OPTION 1: PAY USING SAVED PAYMENT METHODS */}
                <label className={`radio-card ${paymentOption === 'saved' ? 'selected' : ''}`}>
                  <input
                    type="radio"
                    name="paymentOption"
                    value="saved"
                    checked={paymentOption === 'saved'}
                    onChange={() => {
                      setPaymentOption('saved');
                      setErrorMessage(null);
                    }}
                    disabled={submitting}
                    className="sr-only"
                  />
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                    <span className="radio-checkbox-indicator" aria-hidden="true">
                      {paymentOption === 'saved' && <Icon name="check" size={13} style={{ strokeWidth: 3 }} />}
                    </span>
                    <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--color-foreground)' }}>
                      Saved Methods ({compatibleSavedMethods.length})
                    </span>
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)', paddingLeft: '26px' }}>
                    Charge your stored card or token on file.
                  </div>
                </label>

                {/* OPTION 2: OPEN GATEWAY CHECKOUT SESSION */}
                <label className={`radio-card ${paymentOption === 'gateway' ? 'selected' : ''}`}>
                  <input
                    type="radio"
                    name="paymentOption"
                    value="gateway"
                    checked={paymentOption === 'gateway'}
                    onChange={() => {
                      setPaymentOption('gateway');
                      setErrorMessage(null);
                    }}
                    disabled={submitting}
                    className="sr-only"
                  />
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                    <span className="radio-checkbox-indicator" aria-hidden="true">
                      {paymentOption === 'gateway' && <Icon name="check" size={13} style={{ strokeWidth: 3 }} />}
                    </span>
                    <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--color-foreground)' }}>
                      Open Gateway
                    </span>
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)', paddingLeft: '26px' }}>
                    Official {gateway === 'stripe' ? 'Stripe Checkout' : 'Razorpay Gateway'} session.
                  </div>
                </label>
              </div>

              {/* ── Sub-panel for Option 1: Saved Payment Methods ── */}
              {paymentOption === 'saved' && (
                <div
                  style={{
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-md)',
                    padding: 'var(--space-3)',
                    backgroundColor: 'var(--color-surface-secondary)',
                  }}
                >
                  {compatibleSavedMethods.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                      <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-foreground-secondary)' }}>
                        Select Saved Instrument:
                      </div>
                      {compatibleSavedMethods.map((m) => {
                        const isChosen = selectedMethodId === m.id;
                        return (
                          <label
                            key={m.id}
                            className={`radio-card ${isChosen ? 'selected' : ''}`}
                            style={{ padding: '8px 12px' }}
                          >
                            <input
                              type="radio"
                              name="selectedSavedMethod"
                              value={m.id}
                              checked={isChosen}
                              onChange={() => setSelectedMethodId(m.id)}
                              disabled={submitting}
                              className="sr-only"
                            />
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span className="radio-checkbox-indicator" aria-hidden="true">
                                  {isChosen && <Icon name="check" size={13} style={{ strokeWidth: 3 }} />}
                                </span>
                                <Icon name="credit-card" size={14} style={{ color: 'var(--color-primary)' }} />
                                <span style={{ fontWeight: 700, fontSize: '12.5px' }}>
                                  {m.brand || 'Card'} •••• {m.last4 || '4242'}
                                </span>
                                {m.isDefault && (
                                  <span
                                    style={{
                                      fontSize: '9px',
                                      fontWeight: 800,
                                      padding: '1px 5px',
                                      borderRadius: '4px',
                                      backgroundColor: 'var(--color-primary-muted)',
                                      color: 'var(--color-primary)',
                                    }}
                                  >
                                    Default
                                  </span>
                                )}
                              </div>
                              <span style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)' }}>
                                Exp: {m.expiryMonth}/{m.expiryYear}
                              </span>
                            </div>
                          </label>
                        );
                      })}

                      {isRazorpay && selectedSavedMethod?.type === 'card' && (
                        <div style={{ marginTop: '4px' }}>
                          <label className="form-label-styled" style={{ display: 'block', fontSize: '11px', marginBottom: '2px' }}>
                            Card CVV (3-4 digits for 3DS verification)
                          </label>
                          <input
                            type="password"
                            maxLength={4}
                            value={savedCardCvv}
                            onChange={(e) => setSavedCardCvv(e.target.value.replace(/\D/g, ''))}
                            placeholder="•••"
                            className="input-styled"
                            style={{ width: '100px', fontSize: '12px', padding: '6px 10px' }}
                            disabled={submitting}
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div style={{ textAlign: 'center', padding: '12px 6px' }}>
                      <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-foreground)', marginBottom: '4px' }}>
                        No saved {gateway === 'stripe' ? 'Stripe' : 'Razorpay'} payment methods found.
                      </div>
                      <p className="text-secondary" style={{ fontSize: '11px', margin: '0 0 10px 0' }}>
                        Please use 'Open Gateway' to complete this payment and securely store your card for automated renewals.
                      </p>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => setPaymentOption('gateway')}
                      >
                        Switch to Open Gateway Checkout
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* ── Sub-panel for Option 2: Open Gateway Checkout ── */}
              {paymentOption === 'gateway' && (
                <div
                  style={{
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-md)',
                    padding: 'var(--space-3)',
                    backgroundColor: 'var(--color-surface-secondary)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                    <Icon name="lock" size={15} style={{ color: 'var(--color-primary)' }} />
                    <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                      Official {gateway === 'stripe' ? 'Stripe Checkout Portal' : 'Razorpay Checkout Modal'}
                    </span>
                  </div>
                  <p className="text-secondary" style={{ fontSize: '11px', margin: '0 0 8px 0', lineHeight: 1.4 }}>
                    Your transaction is encrypted with 256-bit TLS. Workspace billing details below are automatically pre-filled.
                  </p>

                  {gateway === 'stripe' && (
                    <div style={{ marginTop: '6px', paddingTop: '6px', borderTop: '1px dashed var(--color-border)' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '11px' }}>
                        <input
                          type="checkbox"
                          checked={useInlineStripeCard}
                          onChange={(e) => setUseInlineStripeCard(e.target.checked)}
                          disabled={submitting}
                        />
                        <span>Enter card directly inside modal via Stripe Elements</span>
                      </label>

                      {useInlineStripeCard && (
                        <div style={{ marginTop: '10px' }}>
                          <StripeCardField />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ── Workspace Billing Details Card ───────────────── */}
              <div
                style={{
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  padding: '10px 12px',
                  backgroundColor: 'var(--color-surface)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Icon name="document" size={13} style={{ color: 'var(--color-primary)' }} />
                    <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                      Invoice Billing Details (Attached to Payment)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsEditingBilling(!isEditingBilling)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      fontSize: '11px',
                      color: 'var(--color-primary)',
                      cursor: 'pointer',
                      fontWeight: 600,
                      padding: 0,
                    }}
                  >
                    {isEditingBilling ? 'Done Editing' : 'Edit Details'}
                  </button>
                </div>

                {!isEditingBilling ? (
                  <div style={{ marginTop: '6px', fontSize: '11px', color: 'var(--color-foreground-secondary)', lineHeight: 1.4 }}>
                    <div>
                      <strong>Company:</strong> {billingForm.companyName || 'Not Set'} • <strong>Email:</strong> {billingForm.billingEmail || 'Not Set'}
                    </div>
                    <div>
                      <strong>Tax ID / GSTIN:</strong> {billingForm.taxId || 'None'} • <strong>Phone:</strong> {billingForm.phone || 'None'}
                    </div>
                    {(billingForm.addressLine1 || billingForm.city) && (
                      <div>
                        <strong>Address:</strong> {[billingForm.addressLine1, billingForm.city, billingForm.country].filter(Boolean).join(', ')}
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '10px' }}>
                    <div>
                      <label className="form-label-styled" style={{ fontSize: '10px', display: 'block', marginBottom: '2px' }}>
                        Company / Legal Name *
                      </label>
                      <input
                        type="text"
                        value={billingForm.companyName}
                        onChange={(e) => setBillingForm({ ...billingForm, companyName: e.target.value })}
                        className="input-styled"
                        style={{ fontSize: '11px', padding: '5px 8px' }}
                        required
                        disabled={submitting}
                      />
                    </div>
                    <div>
                      <label className="form-label-styled" style={{ fontSize: '10px', display: 'block', marginBottom: '2px' }}>
                        Billing Email *
                      </label>
                      <input
                        type="email"
                        value={billingForm.billingEmail}
                        onChange={(e) => setBillingForm({ ...billingForm, billingEmail: e.target.value })}
                        className="input-styled"
                        style={{ fontSize: '11px', padding: '5px 8px' }}
                        required
                        disabled={submitting}
                      />
                    </div>
                    <div>
                      <label className="form-label-styled" style={{ fontSize: '10px', display: 'block', marginBottom: '2px' }}>
                        Tax ID / GSTIN
                      </label>
                      <input
                        type="text"
                        value={billingForm.taxId}
                        onChange={(e) => setBillingForm({ ...billingForm, taxId: e.target.value })}
                        className="input-styled"
                        style={{ fontSize: '11px', padding: '5px 8px' }}
                        disabled={submitting}
                      />
                    </div>
                    <div>
                      <label className="form-label-styled" style={{ fontSize: '10px', display: 'block', marginBottom: '2px' }}>
                        Phone
                      </label>
                      <input
                        type="tel"
                        value={billingForm.phone}
                        onChange={(e) => setBillingForm({ ...billingForm, phone: e.target.value })}
                        className="input-styled"
                        style={{ fontSize: '11px', padding: '5px 8px' }}
                        disabled={submitting}
                      />
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label className="form-label-styled" style={{ fontSize: '10px', display: 'block', marginBottom: '2px' }}>
                        Country (Determines GST Tax Jurisdiction)
                      </label>
                      <input
                        type="text"
                        value={billingForm.country}
                        onChange={(e) => setBillingForm({ ...billingForm, country: e.target.value })}
                        placeholder="e.g. India, United States, Germany"
                        className="input-styled"
                        style={{ fontSize: '11px', padding: '5px 8px' }}
                        disabled={submitting}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* ── Coupon & Promo Code Section ──────────────────────── */}
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-surface-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-foreground-secondary)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>🏷️ Have a promo coupon?</span>
                </div>
                {appliedCoupon ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '6px 10px',
                      backgroundColor: 'rgba(34, 197, 94, 0.1)',
                      border: '1px solid rgba(34, 197, 94, 0.3)',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontWeight: 700, color: '#16a34a', fontSize: '12px', fontFamily: 'monospace' }}>
                        {appliedCoupon.code}
                      </span>
                      <span style={{ fontSize: '11px', color: '#16a34a' }}>
                        ({appliedCoupon.discountType === 'percentage' ? `${appliedCoupon.discountAmount}% off` : `${currencySymbol}${appliedCoupon.discountAmount} off`})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRemoveCoupon}
                      style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '11px', fontWeight: 600 }}
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      placeholder="e.g. SAVE10"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      className="input-styled"
                      style={{ flex: 1, fontSize: '11px', padding: '5px 8px', textTransform: 'uppercase', fontFamily: 'monospace' }}
                      disabled={validatingCoupon || submitting}
                    />
                    <button
                      type="button"
                      onClick={handleApplyCoupon}
                      disabled={validatingCoupon || submitting || !couponInput.trim()}
                      className="btn btn-secondary btn-sm"
                      style={{ fontSize: '11px', padding: '4px 12px' }}
                    >
                      {validatingCoupon ? 'Checking...' : 'Apply'}
                    </button>
                  </div>
                )}
                {couponError && (
                  <div style={{ fontSize: '11px', color: '#ef4444', marginTop: '6px' }}>{couponError}</div>
                )}
              </div>

              {/* ── Unconfigured Currency Warning Banner ─────────── */}
              {!isPriceConfigured && (
                <div
                  role="alert"
                  style={{
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-error-muted)',
                    border: '1px solid var(--color-error)',
                    color: 'var(--color-foreground)',
                    fontSize: '11.5px',
                  }}
                >
                  <strong style={{ color: 'var(--color-error)' }}>Pricing Unavailable: </strong>
                  Admin has not configured pricing for{' '}
                  <strong>{selectedPlanData?.name || selectedPlanId}</strong> in{' '}
                  <strong>{currencyCode || 'your workspace currency'}</strong>. Checkout is disabled
                  until pricing is configured.
                </div>
              )}

              {/* ── Summary & Total Bar ──────────────────────────── */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '10px 14px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-surface-secondary)',
                  border: '1px solid var(--color-border)',
                }}
              >
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)' }}>
                    Total Payable ({selectedPlanData?.name || selectedPlanId} •{' '}
                    {gateway === 'stripe' ? 'Stripe' : 'Razorpay'} • {currencyCode}):
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)' }}>
                    {isPriceConfigured ? (
                      <>
                        Base: {currencySymbol}{basePrice.toLocaleString()}
                        {discountAmount > 0 &&
                          ` - Coupon (${appliedCoupon?.code}): ${currencySymbol}${discountAmount.toLocaleString()}`}
                        {isGstApplicable
                          ? ` + 18% GST (${currencySymbol}${gstAmount.toLocaleString()})`
                          : ' • 0% Tax (Export of Services)'}
                      </>
                    ) : (
                      <span>Pricing not configured for {currencyCode}</span>
                    )}
                  </div>
                </div>
                <div style={{ fontSize: '18px', fontWeight: 800, color: isPriceConfigured ? 'var(--color-primary)' : 'var(--color-error)' }}>
                  {isPriceConfigured ? `${currencySymbol}${totalPrice.toLocaleString()} ${currencyCode}` : 'Unavailable'}
                </div>
              </div>

              {/* Step 3 Actions */}
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 'var(--space-2)' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setStep(2);
                    setErrorMessage(null);
                  }}
                  disabled={submitting}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Icon name="chevron-left" size={14} />
                  <span>Back to Gateway</span>
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={submitting || !isPriceConfigured}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '180px', justifyContent: 'center' }}
                >
                  {submitting ? (
                    <>
                      <Icon name="spinner" size={14} className="spin" />
                      <span>Processing Payment...</span>
                    </>
                  ) : !isPriceConfigured ? (
                    <span>Pricing Unavailable</span>
                  ) : paymentOption === 'saved' ? (
                    <>
                      <Icon name="credit-card" size={14} />
                      <span>Pay {currencySymbol}{totalPrice.toLocaleString()} with Saved Method</span>
                    </>
                  ) : (
                    <>
                      <Icon name="external-link" size={14} />
                      <span>Open {gateway === 'stripe' ? 'Stripe' : 'Razorpay'} Checkout ({currencySymbol}{totalPrice.toLocaleString()})</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CheckoutModal({
  isOpen,
  onClose,
  onSuccess,
  savedMethods = [],
  billingDetails,
  workspaceCurrency,
  initialGateway = 'razorpay',
  initialPlan = 'growth',
  initialStep = 1,
  currentPlan,
  subscriptionStatus,
}: CheckoutModalProps) {
  const [stripePublishableKey, setStripePublishableKey] = useState<string>('');
  const [resolvedCurrency, setResolvedCurrency] = useState<string>(
    (workspaceCurrency || '').trim().toUpperCase(),
  );
  const [loadingKeys, setLoadingKeys] = useState(false);

  useEffect(() => {
    if (workspaceCurrency) {
      setResolvedCurrency(workspaceCurrency.trim().toUpperCase());
    }
  }, [workspaceCurrency]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoadingKeys(true);
    const promises: Promise<any>[] = [
      apiClient
        .get<{ data: { stripePublishableKey: string; razorpayKeyId: string } }>('/api/billing/public-keys')
        .then((res) => {
          if (active && res.data?.stripePublishableKey) {
            setStripePublishableKey(res.data.stripePublishableKey);
          }
        })
        .catch((err) => {
          console.warn('[CheckoutModal] Gateway public keys query notice:', err);
        }),
    ];

    if (!workspaceCurrency) {
      promises.push(
        apiClient
          .get<{ data: { currency?: string } }>('/api/billing/settings')
          .then((res) => {
            if (active && res.data?.currency) {
              setResolvedCurrency(res.data.currency.trim().toUpperCase());
            }
          })
          .catch(() => {}),
      );
    }

    Promise.all(promises).finally(() => {
      if (active) setLoadingKeys(false);
    });
    return () => {
      active = false;
    };
  }, [isOpen, workspaceCurrency]);

  const stripePromise = useMemo(
    () => getStripePromise(stripePublishableKey),
    [stripePublishableKey],
  );

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }}>
      <div className="modal-card" style={{ maxWidth: '640px', width: '100%', padding: 'var(--space-6)' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 'var(--space-4)',
            borderBottom: '1px solid var(--color-border)',
            paddingBottom: 'var(--space-3)',
          }}
        >
          <div>
            <h3 className="modal-title" style={{ margin: 0, fontSize: 'var(--text-lg)', fontWeight: 800 }}>
              Subscription Checkout
            </h3>
            <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', margin: '2px 0 0' }}>
              Choose plan, select gateway, and complete payment in your workspace currency ({resolvedCurrency || 'Loading...'}).
            </p>
          </div>
          <button
            type="button"
            className="btn-close"
            onClick={onClose}
            title="Close"
          >
            <Icon name="close" size={14} />
          </button>
        </div>

        {loadingKeys && !stripePublishableKey ? (
          <div style={{ padding: 'var(--space-6)', textAlign: 'center' }}>
            <Icon name="spinner" size={20} className="spin" style={{ color: 'var(--color-primary)' }} />
            <div style={{ marginTop: '8px', fontSize: 'var(--text-xs)', color: 'var(--color-foreground-secondary)' }}>
              Loading gateway configuration...
            </div>
          </div>
        ) : stripePromise ? (
          <Elements stripe={stripePromise}>
            <StripeCheckoutBridge
              onClose={onClose}
              onSuccess={onSuccess}
              savedMethods={savedMethods}
              billingDetails={billingDetails}
              workspaceCurrency={resolvedCurrency}
              initialGateway={initialGateway}
              initialPlan={initialPlan}
              initialStep={initialStep}
              currentPlan={currentPlan}
              subscriptionStatus={subscriptionStatus}
            />
          </Elements>
        ) : (
          <CheckoutModalForm
            onClose={onClose}
            onSuccess={onSuccess}
            savedMethods={savedMethods}
            billingDetails={billingDetails}
            workspaceCurrency={resolvedCurrency}
            initialGateway={initialGateway}
            initialPlan={initialPlan}
            initialStep={initialStep}
            currentPlan={currentPlan}
            subscriptionStatus={subscriptionStatus}
            stripe={null}
            elements={null}
          />
        )}
      </div>
    </div>
  );
}
