import { useEffect, useState, type FormEvent } from 'react';
import { apiClient } from '../../lib/api/apiClient';
import { toast } from '../../lib/alerts';
import { Icon } from '../ui/Icon';
import {
  StripeElementsProvider,
  StripeCardField,
  useStripe,
  useElements,
  CardElement,
} from './StripeCardElement';
import {
  RazorpayElement,
  isValidLuhn,
  parseExpiry,
} from './RazorpayElement';
import { launchRazorpayPayment } from './razorpayClient';
import type { BillingAddress, PaymentMethod } from './types';

export interface AddPaymentMethodModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (updatedMethods: PaymentMethod[]) => void;
  billingDetails?: BillingAddress;
  defaultGateway?: 'stripe' | 'razorpay';
}

interface SetupIntentState {
  setupIntentId: string;
  clientSecret: string;
  publishableKey: string;
  customerId: string;
}

function StripeLiveSetupForm({
  setupData,
  billingDetails,
  holderName,
  onHolderNameChange,
  isDefault,
  onIsDefaultChange,
  submitting,
  onSubmittingChange,
  onSuccess,
  onClose,
}: {
  setupData: SetupIntentState;
  billingDetails?: BillingAddress;
  holderName: string;
  onHolderNameChange: (val: string) => void;
  isDefault: boolean;
  onIsDefaultChange: (val: boolean) => void;
  submitting: boolean;
  onSubmittingChange: (val: boolean) => void;
  onSuccess: (methods: PaymentMethod[]) => void;
  onClose: () => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [cardComplete, setCardComplete] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) {
      toast.error('Stripe SDK is still initializing. Please try again.');
      return;
    }
    const cardElement = elements.getElement(CardElement);
    if (!cardElement) {
      toast.error('Stripe Card Element is not mounted.');
      return;
    }

    onSubmittingChange(true);
    try {
      const { error, setupIntent } = await stripe.confirmCardSetup(setupData.clientSecret, {
        payment_method: {
          card: cardElement,
          billing_details: {
            name: holderName.trim() || billingDetails?.companyName || 'Workspace Admin',
            email: billingDetails?.billingEmail || undefined,
            phone: billingDetails?.phone || undefined,
          },
        },
      });

      if (error) {
        throw new Error(error.message || 'Stripe could not verify this card.');
      }

      if (!setupIntent || setupIntent.status !== 'succeeded') {
        throw new Error(`Unexpected SetupIntent status: ${setupIntent?.status || 'unknown'}`);
      }

      const confirmRes = await apiClient.post<{
        message: string;
        data: { paymentMethods: PaymentMethod[] };
      }>('/api/billing/stripe/confirm-setup-intent', {
        setupIntentId: setupIntent.id,
        isDefault,
      });

      toast.success(confirmRes.message || 'Card verified & saved in Stripe.');
      onSuccess(confirmRes.data?.paymentMethods || []);
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to save Stripe payment method.');
    } finally {
      onSubmittingChange(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <div className="form-group" style={{ margin: 0 }}>
        <label className="form-label-styled" style={{ fontSize: 'var(--text-xs)' }}>
          Cardholder Name
        </label>
        <input
          type="text"
          className="form-input-styled"
          placeholder="Name printed on card"
          value={holderName}
          onChange={(e) => onHolderNameChange(e.target.value)}
          disabled={submitting}
          required
          autoComplete="cc-name"
        />
      </div>

      <StripeCardField onReadyChange={setCardComplete} disabled={submitting} />

      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
        <input
          type="checkbox"
          id="stripeDefaultPmCheckbox"
          className="form-checkbox"
          checked={isDefault}
          onChange={(e) => onIsDefaultChange(e.target.checked)}
          disabled={submitting}
        />
        <label htmlFor="stripeDefaultPmCheckbox" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-foreground-secondary)', cursor: 'pointer' }}>
          Set as default payment method for this workspace
        </label>
      </div>

      <div className="modal-actions" style={{ marginTop: 'var(--space-2)' }}>
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={submitting || !stripe || !cardComplete}
        >
          {submitting ? (
            <>
              <Icon name="spinner" size={14} className="spin" />
              <span>Authorizing with Stripe...</span>
            </>
          ) : (
            <>
              <Icon name="check" size={14} />
              <span>Verify & Save Stripe Card</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}

export function AddPaymentMethodModal({
  isOpen,
  onClose,
  onSuccess,
  billingDetails,
  defaultGateway = 'razorpay',
}: AddPaymentMethodModalProps) {
  const [gateway, setGateway] = useState<'stripe' | 'razorpay'>(defaultGateway);

  // Stripe SetupIntent state
  const [setupData, setSetupData] = useState<SetupIntentState | null>(null);
  const [loadingSetupIntent, setLoadingSetupIntent] = useState(false);
  const [setupIntentError, setSetupIntentError] = useState<string | null>(null);

  // Shared / Razorpay form state
  const [holderName, setHolderName] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Razorpay Element state
  const [rzpMode, setRzpMode] = useState<'card' | 'upi'>('card');
  const [rzpCardNumber, setRzpCardNumber] = useState('');
  const [rzpExpiry, setRzpExpiry] = useState('');
  const [rzpCvv, setRzpCvv] = useState('');
  const [rzpUpiId, setRzpUpiId] = useState('');
  const [verifyViaRupeeAuth, setVerifyViaRupeeAuth] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setGateway(defaultGateway);
      setHolderName(billingDetails?.companyName || '');
      setIsDefault(false);
      setSetupData(null);
      setSetupIntentError(null);
      setRzpMode('card');
      setRzpCardNumber('');
      setRzpExpiry('');
      setRzpCvv('');
      setRzpUpiId('');
      setVerifyViaRupeeAuth(false);
    }
  }, [isOpen, defaultGateway, billingDetails?.companyName]);

  const initStripeSetupIntent = async () => {
    setLoadingSetupIntent(true);
    setSetupIntentError(null);
    try {
      const res = await apiClient.post<{ data: SetupIntentState }>('/api/billing/stripe/setup-intent', {
        isDefault,
      });
      setSetupData(res.data);
    } catch (err: any) {
      setSetupIntentError(err.message || 'Could not initialize Stripe SetupIntent.');
    } finally {
      setLoadingSetupIntent(false);
    }
  };

  useEffect(() => {
    if (isOpen && gateway === 'stripe' && !setupData && !loadingSetupIntent && !setupIntentError) {
      initStripeSetupIntent();
    }
  }, [isOpen, gateway, setupData, loadingSetupIntent, setupIntentError]);

  if (!isOpen) return null;

  const handleConfirmMockStripeSetup = async (e: FormEvent) => {
    e.preventDefault();
    if (!setupData) return;
    setSubmitting(true);
    try {
      const res = await apiClient.post<{
        message: string;
        data: { paymentMethods: PaymentMethod[] };
      }>('/api/billing/stripe/confirm-setup-intent', {
        setupIntentId: setupData.setupIntentId,
        isDefault,
      });
      toast.success(res.message || 'Test Stripe card saved.');
      onSuccess(res.data?.paymentMethods || []);
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to confirm Stripe SetupIntent.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRazorpaySubmit = async (e: FormEvent) => {
    e.preventDefault();

    if (rzpMode === 'upi') {
      const cleanUpi = rzpUpiId.trim();
      if (!/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/.test(cleanUpi)) {
        toast.warning('Please enter a valid UPI ID (e.g. name@okhdfcbank).');
        return;
      }

      setSubmitting(true);
      try {
        const res = await apiClient.post<{
          message: string;
          data: { paymentMethods: PaymentMethod[] };
        }>('/api/billing/razorpay/tokenize', {
          method: 'upi',
          holderName: holderName.trim() || billingDetails?.companyName || 'UPI Account',
          upiId: cleanUpi,
          isDefault,
        });
        toast.success(res.message || 'UPI VPA saved and linked to Razorpay.');
        onSuccess(res.data?.paymentMethods || []);
        onClose();
      } catch (err: any) {
        toast.error(err.message || 'Failed to save UPI method.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Razorpay Card mode
    const digits = rzpCardNumber.replace(/\D/g, '');
    if (!isValidLuhn(digits)) {
      toast.warning('Invalid card number. Please check the digits.');
      return;
    }

    const parsedExp = parseExpiry(rzpExpiry);
    if (!parsedExp.valid) {
      toast.warning('Please enter a valid future expiry date (MM/YY).');
      return;
    }

    if (rzpCvv.replace(/\D/g, '').length < 3) {
      toast.warning('Please enter a valid 3 or 4 digit CVV.');
      return;
    }

    setSubmitting(true);
    try {
      const tokenRes = await apiClient.post<{
        message: string;
        data: {
          status: 'active' | 'requires_authorization';
          orderId?: string;
          amount?: number;
          currency?: string;
          keyId?: string;
          customerId?: string;
          explicitTokenSupported?: boolean;
          paymentMethods?: PaymentMethod[];
        };
      }>('/api/billing/razorpay/tokenize', {
        method: 'card',
        holderName: holderName.trim() || billingDetails?.companyName || 'Cardholder',
        isDefault,
        authorizeViaOrder: true,
      });

      const data = tokenRes.data;

      if (data.status === 'requires_authorization' && data.orderId && data.keyId) {
        if (data.orderId.startsWith('order_tok_mock_')) {
          const verifyRes = await apiClient.post<{
            message: string;
            data: { paymentMethods: PaymentMethod[] };
          }>('/api/billing/razorpay/tokenize-verify', {
            razorpay_order_id: data.orderId,
            razorpay_payment_id: `pay_tok_mock_${Date.now()}`,
            razorpay_signature: 'mock_sig',
            isDefault,
            holderName: holderName.trim(),
          });
          toast.success(verifyRes.message || 'Card tokenized via ₹1 verification.');
          onSuccess(verifyRes.data?.paymentMethods || []);
          onClose();
          return;
        }

        await launchRazorpayPayment({
          keyId: data.keyId,
          amount: data.amount || 100,
          currency: data.currency || 'INR',
          orderId: data.orderId,
          customerId: data.customerId,
          saveCard: true,
          description: 'NotifyIQ ₹1 Refundable Card Verification',
          prefill: {
            name: holderName.trim() || billingDetails?.companyName || 'Workspace Admin',
            email: billingDetails?.billingEmail || undefined,
            contact: billingDetails?.phone || undefined,
            method: 'card',
          },
          onSuccess: async (rzpResp) => {
            setSubmitting(true);
            try {
              const verifyRes = await apiClient.post<{
                message: string;
                data: { paymentMethods: PaymentMethod[] };
              }>('/api/billing/razorpay/tokenize-verify', {
                razorpay_order_id: rzpResp.razorpay_order_id,
                razorpay_payment_id: rzpResp.razorpay_payment_id,
                razorpay_signature: rzpResp.razorpay_signature,
                isDefault,
                holderName: holderName.trim(),
              });
              toast.success(verifyRes.message || 'Card tokenized with Razorpay and ₹1 refunded.');
              onSuccess(verifyRes.data?.paymentMethods || []);
              onClose();
            } catch (verifyErr: any) {
              toast.error(verifyErr.message || 'Could not verify Razorpay card tokenization.');
            } finally {
              setSubmitting(false);
            }
          },
          onError: (msg) => {
            toast.error(msg);
          },
        });
        return;
      }

      toast.success(tokenRes.message || 'Payment method saved with Razorpay.');
      onSuccess(data.paymentMethods || []);
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to add Razorpay payment method.');
    } finally {
      setSubmitting(false);
    }
  };

  const isStripeMockMode = Boolean(
    setupData && (setupData.clientSecret.startsWith('seti_mock_') || !setupData.publishableKey),
  );

  return (
    <div className="modal-overlay" style={{ zIndex: 1150 }}>
      <div className="modal-card" style={{ maxWidth: '560px', width: '100%', padding: 'var(--space-6)' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 'var(--space-4)',
            paddingBottom: 'var(--space-3)',
            borderBottom: '1px solid var(--color-border)',
          }}
        >
          <div>
            <h3 className="modal-title" style={{ margin: 0, fontSize: 'var(--text-lg)' }}>
              Add Payment Method
            </h3>
            <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', margin: '2px 0 0' }}>
              Choose a payment gateway to tokenize and store your payment instrument.
            </p>
          </div>
          <button
            type="button"
            className="btn-close"
            onClick={onClose}
            disabled={submitting}
            title="Close"
          >
            <Icon name="close" size={14} />
          </button>
        </div>

        {/* Gateway Selector: Radio inputs styled as executive buttons */}
        <div style={{ marginBottom: 'var(--space-5)' }}>
          <label className="form-label-styled" style={{ display: 'block', marginBottom: '8px', fontSize: 'var(--text-xs)' }}>
            Select Payment Gateway
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }} role="radiogroup" aria-label="Payment Gateway">
            <label className={`radio-card ${gateway === 'stripe' ? 'selected' : ''}`}>
              <input
                type="radio"
                name="addMethodGateway"
                value="stripe"
                checked={gateway === 'stripe'}
                onChange={() => setGateway('stripe')}
                disabled={submitting}
                className="sr-only"
              />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="radio-indicator">
                    <span className="radio-indicator-dot" />
                  </span>
                  <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--color-foreground)' }}>
                    Stripe
                  </span>
                </div>
                <Icon name="credit-card" size={14} style={{ color: 'var(--color-primary)' }} />
              </div>
              <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)', paddingLeft: '24px' }}>
                SetupIntent card vaulting for USD international billing
              </div>
            </label>

            <label className={`radio-card ${gateway === 'razorpay' ? 'selected' : ''}`}>
              <input
                type="radio"
                name="addMethodGateway"
                value="razorpay"
                checked={gateway === 'razorpay'}
                onChange={() => setGateway('razorpay')}
                disabled={submitting}
                className="sr-only"
              />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="radio-indicator">
                    <span className="radio-indicator-dot" />
                  </span>
                  <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--color-foreground)' }}>
                    Razorpay
                  </span>
                </div>
                <Icon name="shield" size={14} style={{ color: 'var(--color-success)' }} />
              </div>
              <div style={{ fontSize: '11px', color: 'var(--color-foreground-secondary)', paddingLeft: '24px' }}>
                Card tokenization, prefill fallback &amp; UPI VPA for INR
              </div>
            </label>
          </div>
        </div>

        {/* STRIPE FLOW */}
        {gateway === 'stripe' && (
          <div>
            {loadingSetupIntent ? (
              <div
                style={{
                  padding: 'var(--space-6)',
                  textAlign: 'center',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-surface-secondary)',
                }}
              >
                <Icon name="spinner" size={20} className="spin" style={{ color: 'var(--color-primary)', marginBottom: '8px' }} />
                <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>
                  Initializing Stripe SetupIntent...
                </div>
                <div className="text-secondary" style={{ fontSize: 'var(--text-xs)' }}>
                  Preparing encrypted Card Element session with Stripe.
                </div>
              </div>
            ) : setupIntentError ? (
              <div className="status-message status-message-error" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '10px', marginBottom: 0 }}>
                <div>{setupIntentError}</div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={initStripeSetupIntent}>
                  <Icon name="refresh" size={13} />
                  <span>Retry Initialization</span>
                </button>
              </div>
            ) : setupData && !isStripeMockMode ? (
              <StripeElementsProvider publishableKey={setupData.publishableKey}>
                <StripeLiveSetupForm
                  setupData={setupData}
                  billingDetails={billingDetails}
                  holderName={holderName}
                  onHolderNameChange={setHolderName}
                  isDefault={isDefault}
                  onIsDefaultChange={setIsDefault}
                  submitting={submitting}
                  onSubmittingChange={setSubmitting}
                  onSuccess={onSuccess}
                  onClose={onClose}
                />
              </StripeElementsProvider>
            ) : setupData ? (
              <form onSubmit={handleConfirmMockStripeSetup} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                <div className="status-message status-message-info" style={{ marginBottom: 0 }}>
                  <Icon name="lock" size={14} />
                  <span>Stripe mock test mode active (`{setupData.setupIntentId}`). Confirm to save a test Visa card.</span>
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label-styled" style={{ fontSize: 'var(--text-xs)' }}>Cardholder Name</label>
                  <input
                    type="text"
                    className="form-input-styled"
                    value={holderName}
                    onChange={(e) => setHolderName(e.target.value)}
                    disabled={submitting}
                    required
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                  <input
                    type="checkbox"
                    id="stripeMockDefaultPm"
                    className="form-checkbox"
                    checked={isDefault}
                    onChange={(e) => setIsDefault(e.target.checked)}
                    disabled={submitting}
                  />
                  <label htmlFor="stripeMockDefaultPm" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-foreground-secondary)', cursor: 'pointer' }}>
                    Set as default payment method for this workspace
                  </label>
                </div>

                <div className="modal-actions" style={{ marginTop: 'var(--space-2)' }}>
                  <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={submitting}>
                    {submitting ? 'Confirming SetupIntent...' : 'Save Stripe Test Card'}
                  </button>
                </div>
              </form>
            ) : null}
          </div>
        )}

        {/* RAZORPAY FLOW */}
        {gateway === 'razorpay' && (
          <form onSubmit={handleRazorpaySubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <RazorpayElement
              mode={rzpMode}
              onModeChange={setRzpMode}
              holderName={holderName}
              onHolderNameChange={setHolderName}
              cardNumber={rzpCardNumber}
              onCardNumberChange={setRzpCardNumber}
              expiry={rzpExpiry}
              onExpiryChange={setRzpExpiry}
              cvv={rzpCvv}
              onCvvChange={setRzpCvv}
              upiId={rzpUpiId}
              onUpiIdChange={setRzpUpiId}
              disabled={submitting}
            />

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '4px' }}>
              {rzpMode === 'card' && (
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-2)' }}>
                  <input
                    type="checkbox"
                    id="rzpVerifyRupeeCheck"
                    className="form-checkbox"
                    checked={verifyViaRupeeAuth}
                    onChange={(e) => setVerifyViaRupeeAuth(e.target.checked)}
                    disabled={submitting}
                  />
                  <label htmlFor="rzpVerifyRupeeCheck" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-foreground-secondary)', cursor: 'pointer', lineHeight: 1.4 }}>
                    Authorize immediately with refundable ₹1 check (recommended if explicit S2S tokenization is restricted; otherwise saves encrypted card prefill fallback)
                  </label>
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <input
                  type="checkbox"
                  id="rzpDefaultPmCheckbox"
                  className="form-checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                  disabled={submitting}
                />
                <label htmlFor="rzpDefaultPmCheckbox" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-foreground-secondary)', cursor: 'pointer' }}>
                  Set as default payment method for this workspace
                </label>
              </div>
            </div>

            <div className="modal-actions" style={{ marginTop: 'var(--space-2)' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? (
                  <>
                    <Icon name="spinner" size={14} className="spin" />
                    <span>Saving with Razorpay...</span>
                  </>
                ) : (
                  <>
                    <Icon name="check" size={14} />
                    <span>
                      {rzpMode === 'upi'
                        ? 'Save UPI VPA'
                        : verifyViaRupeeAuth
                          ? 'Verify ₹1 & Tokenize Card'
                          : 'Tokenize / Save Card'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
