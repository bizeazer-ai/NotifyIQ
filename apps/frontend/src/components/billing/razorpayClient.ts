declare global {
  interface Window {
    Razorpay?: any;
    __notifyiqRzpStandard?: any;
    __notifyiqRzpCustom?: any;
  }
}

const STANDARD_SCRIPT_ID = 'notifyiq-razorpay-checkout-js';
const CUSTOM_SCRIPT_ID = 'notifyiq-razorpay-custom-js';

function removeScript(id: string) {
  const existing = document.getElementById(id);
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }
}

function injectScript(id: string, src: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.id = id;
    script.src = src;
    script.async = true;
    script.onload = () => resolve(window.Razorpay);
    script.onerror = () => reject(new Error(`Failed to load Razorpay SDK from ${src}`));
    document.body.appendChild(script);
  });
}

export async function loadRazorpayStandard(): Promise<any> {
  if (window.__notifyiqRzpStandard) {
    window.Razorpay = window.__notifyiqRzpStandard;
    return window.__notifyiqRzpStandard;
  }
  removeScript(STANDARD_SCRIPT_ID);
  const ctor = await injectScript(STANDARD_SCRIPT_ID, 'https://checkout.razorpay.com/v1/checkout.js');
  window.__notifyiqRzpStandard = ctor;
  return ctor;
}

export async function loadRazorpayCustom(): Promise<any> {
  if (window.__notifyiqRzpCustom) {
    window.Razorpay = window.__notifyiqRzpCustom;
    return window.__notifyiqRzpCustom;
  }
  // Preserve standard constructor if previously loaded on window.Razorpay
  if (window.Razorpay && !window.__notifyiqRzpStandard) {
    window.__notifyiqRzpStandard = window.Razorpay;
  }
  removeScript(CUSTOM_SCRIPT_ID);
  const ctor = await injectScript(CUSTOM_SCRIPT_ID, 'https://checkout.razorpay.com/v1/razorpay.js');
  window.__notifyiqRzpCustom = ctor;
  return ctor;
}

export interface CustomCheckoutLaunchInput {
  keyId: string;
  amount: number;
  currency?: string;
  orderId: string;
  customerId?: string;
  saveCard?: boolean;
  prefill: {
    name?: string;
    email?: string;
    contact?: string;
    method?: 'card' | 'upi';
    vpa?: string;
  };
  tokenId?: string | null;
  card?: {
    number: string;
    expiryMonth: string;
    expiryYear: string;
    cvv: string;
    holderName: string;
  } | null;
  description: string;
  onSuccess: (response: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }) => Promise<void> | void;
  onError: (message: string) => void;
}

function isCustomCheckoutUnsupportedError(errPayload: any): boolean {
  const err = errPayload?.error || errPayload || {};
  const msg = String(err.description || err.message || err.reason || '').toLowerCase();
  const code = String(err.code || '').toUpperCase();
  return (
    msg.includes('custom checkout') ||
    msg.includes('not enabled') ||
    msg.includes('not activated') ||
    msg.includes('feature is not enabled') ||
    msg.includes('permission') ||
    msg.includes('createpayment') ||
    msg.includes('not allowed') ||
    code === 'FEATURE_NOT_ENABLED'
  );
}

/**
 * Attempts Razorpay Custom Checkout with prefilled card/token/UPI when card data+CVV or VPA is available.
 * If Custom Checkout is unsupported on the merchant account or unavailable, falls back seamlessly to Standard Checkout.
 */
export async function launchRazorpayPayment(input: CustomCheckoutLaunchInput): Promise<void> {
  const openStandardPopup = async () => {
    const StandardRazorpay = await loadRazorpayStandard();
    const options: any = {
      key: input.keyId,
      amount: input.amount,
      currency: input.currency || 'INR',
      name: 'NotifyIQ Platform',
      description: input.description,
      order_id: input.orderId,
      customer_id: input.customerId || undefined,
      save: input.saveCard ? 1 : 0,
      prefill: {
        name: input.prefill.name || 'Workspace Admin',
        email: input.prefill.email || undefined,
        contact: input.prefill.contact || undefined,
        method: input.prefill.method || undefined,
        vpa: input.prefill.method === 'upi' ? input.prefill.vpa || undefined : undefined,
      },
      handler: async (response: any) => {
        await input.onSuccess(response);
      },
      modal: {
        ondismiss: () => {
          input.onError('Razorpay payment window closed before completion.');
        },
      },
      theme: {
        color: '#2563eb',
      },
    };

    const rzp = new StandardRazorpay(options);
    rzp.on('payment.failed', (failure: any) => {
      const desc = failure?.error?.description || 'Payment failed during bank authorization.';
      input.onError(desc);
    });
    rzp.open();
  };

  const canTryCustomCard = Boolean(
    input.prefill.method !== 'upi' &&
      ((input.card && input.card.number && input.card.cvv) || (input.tokenId && input.card?.cvv)),
  );
  const canTryCustomUpi = Boolean(input.prefill.method === 'upi' && input.prefill.vpa);

  if (!canTryCustomCard && !canTryCustomUpi) {
    await openStandardPopup();
    return;
  }

  try {
    const CustomRazorpay = await loadRazorpayCustom();
    const rzpCustom = new CustomRazorpay({
      key: input.keyId,
      image: '',
    });

    if (typeof rzpCustom?.createPayment !== 'function') {
      await openStandardPopup();
      return;
    }

    const basePayload: any = {
      amount: input.amount,
      currency: input.currency || 'INR',
      order_id: input.orderId,
      email: input.prefill.email || 'billing@notifyiq.app',
      contact: input.prefill.contact || '9999999999',
      customer_id: input.customerId || undefined,
      save: input.saveCard ? 1 : 0,
    };

    if (canTryCustomUpi) {
      basePayload.method = 'upi';
      basePayload.vpa = input.prefill.vpa;
    } else if (input.tokenId && input.card?.cvv) {
      basePayload.method = 'card';
      basePayload.token = input.tokenId;
      basePayload['card[cvv]'] = input.card.cvv;
    } else if (input.card) {
      basePayload.method = 'card';
      basePayload['card[number]'] = input.card.number.replace(/\D/g, '');
      basePayload['card[expiry_month]'] = input.card.expiryMonth;
      basePayload['card[expiry_year]'] = input.card.expiryYear.slice(-2);
      basePayload['card[cvv]'] = input.card.cvv;
      basePayload['card[name]'] = input.card.holderName || input.prefill.name || 'Cardholder';
    }

    let settled = false;

    const handleSuccess = async (response: any) => {
      if (settled) return;
      settled = true;
      await input.onSuccess(response);
    };

    const handleError = async (errPayload: any) => {
      if (settled) return;
      settled = true;
      if (isCustomCheckoutUnsupportedError(errPayload)) {
        try {
          await openStandardPopup();
        } catch (fallbackErr: any) {
          input.onError(fallbackErr.message || 'Could not open Razorpay checkout.');
        }
      } else {
        const msg =
          errPayload?.error?.description ||
          errPayload?.description ||
          errPayload?.message ||
          'Razorpay payment authorization failed.';
        input.onError(msg);
      }
    };

    rzpCustom.on('payment.success', handleSuccess);
    rzpCustom.on('payment.error', handleError);

    try {
      const paymentPromise = rzpCustom.createPayment(basePayload);
      if (paymentPromise && typeof paymentPromise.then === 'function') {
        paymentPromise.then(handleSuccess).catch(handleError);
      }
    } catch (invokeErr: any) {
      await handleError(invokeErr);
    }
  } catch {
    await openStandardPopup();
  }
}

