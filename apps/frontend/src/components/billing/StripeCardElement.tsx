import { useMemo, useState, type ReactNode } from 'react';
import { loadStripe, type Stripe, type StripeCardElementOptions } from '@stripe/stripe-js';
import { Elements, CardElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { Icon } from '../ui/Icon';

const stripePromiseCache = new Map<string, Promise<Stripe | null>>();

export function getStripePromise(publishableKey: string): Promise<Stripe | null> | null {
  if (!publishableKey || publishableKey.startsWith('pk_test_mock')) {
    return null;
  }
  if (!stripePromiseCache.has(publishableKey)) {
    stripePromiseCache.set(publishableKey, loadStripe(publishableKey));
  }
  return stripePromiseCache.get(publishableKey) || null;
}

export function StripeElementsProvider({
  publishableKey,
  children,
}: {
  publishableKey: string;
  children: ReactNode;
}) {
  const stripePromise = useMemo(() => getStripePromise(publishableKey), [publishableKey]);

  if (!stripePromise) {
    return <>{children}</>;
  }

  return <Elements stripe={stripePromise}>{children}</Elements>;
}

function getCardElementOptions(): StripeCardElementOptions {
  let fgColor = '#1E293B';
  let placeholderColor = '#94A3B8';
  let errorColor = '#DC2626';

  if (typeof window !== 'undefined') {
    const styles = getComputedStyle(document.documentElement);
    fgColor = styles.getPropertyValue('--color-foreground').trim() || fgColor;
    placeholderColor = styles.getPropertyValue('--color-foreground-muted').trim() || placeholderColor;
    errorColor = styles.getPropertyValue('--color-error').trim() || errorColor;
  }

  return {
    hidePostalCode: true,
    style: {
      base: {
        fontSize: '14px',
        color: fgColor,
        fontFamily: "'Source Sans 3', 'Plus Jakarta Sans', 'Inter', system-ui, sans-serif",
        fontSmoothing: 'antialiased',
        '::placeholder': {
          color: placeholderColor,
        },
      },
      invalid: {
        color: errorColor,
        iconColor: errorColor,
      },
    },
  };
}

export interface StripeCardFieldProps {
  onReadyChange?: (complete: boolean) => void;
  disabled?: boolean;
}

export function StripeCardField({ onReadyChange, disabled }: StripeCardFieldProps) {
  const [cardError, setCardError] = useState<string | null>(null);
  const options = useMemo(() => getCardElementOptions(), []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div
        style={{
          border: `1px solid ${cardError ? 'var(--color-error)' : 'var(--color-border-strong)'}`,
          borderRadius: 'var(--radius-md)',
          backgroundColor: 'var(--color-surface)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 12px',
            borderBottom: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-surface-secondary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 700, color: 'var(--color-foreground-secondary)' }}>
            <Icon name="credit-card" size={13} />
            <span>Stripe Card Element</span>
          </div>
          <span style={{ fontSize: '10px', fontWeight: 600, color: 'var(--color-foreground-muted)' }}>
            Encrypted via Stripe.js
          </span>
        </div>

        <div style={{ padding: '13px 14px', opacity: disabled ? 0.6 : 1, pointerEvents: disabled ? 'none' : 'auto' }}>
          <CardElement
            options={options}
            onChange={(event) => {
              setCardError(event.error ? event.error.message : null);
              onReadyChange?.(event.complete && !event.error);
            }}
          />
        </div>
      </div>

      {cardError && (
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-error)', fontWeight: 600 }}>
          {cardError}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
        <Icon name="lock" size={12} />
        <span>Card details are tokenized directly inside Stripe&apos;s PCI-DSS iframe.</span>
      </div>
    </div>
  );
}

export { useStripe, useElements, CardElement };

