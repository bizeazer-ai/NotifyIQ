import { Icon } from '../ui/Icon';

export function formatCardInput(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 19);
  return digits.replace(/(\d{4})/g, '$1 ').trim();
}

export function formatExpiryInput(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  if (digits.length >= 3) {
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  return digits;
}

export function isValidLuhn(cardNumber: string): boolean {
  const digits = cardNumber.replace(/\D/g, '');
  if (digits.length < 12 || digits.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = parseInt(digits[i], 10);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export function detectCardBrand(cardNumber: string): string {
  const digits = cardNumber.replace(/\D/g, '');
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'Amex';
  if (/^(60|6521|6522|508)/.test(digits)) return 'RuPay';
  if (/^6(?:011|5)/.test(digits)) return 'Discover';
  return 'Card';
}

export function parseExpiry(expiryStr: string): { month: string; year: string; valid: boolean } {
  const parts = expiryStr.split('/');
  if (parts.length !== 2) return { month: '', year: '', valid: false };
  const monthNum = parseInt(parts[0], 10);
  const yearDigits = parts[1].replace(/\D/g, '');
  if (isNaN(monthNum) || monthNum < 1 || monthNum > 12 || (yearDigits.length !== 2 && yearDigits.length !== 4)) {
    return { month: parts[0], year: parts[1], valid: false };
  }
  const fullYear = yearDigits.length === 2 ? 2000 + parseInt(yearDigits, 10) : parseInt(yearDigits, 10);
  const now = new Date();
  const notExpired = fullYear > now.getFullYear() || (fullYear === now.getFullYear() && monthNum >= now.getMonth() + 1);
  return {
    month: String(monthNum).padStart(2, '0'),
    year: String(fullYear).slice(-2),
    valid: notExpired,
  };
}

export interface RazorpayElementProps {
  mode: 'card' | 'upi';
  onModeChange?: (mode: 'card' | 'upi') => void;
  allowUpi?: boolean;
  holderName: string;
  onHolderNameChange: (val: string) => void;
  cardNumber: string;
  onCardNumberChange: (val: string) => void;
  expiry: string;
  onExpiryChange: (val: string) => void;
  cvv: string;
  onCvvChange: (val: string) => void;
  upiId: string;
  onUpiIdChange: (val: string) => void;
  disabled?: boolean;
}

/**
 * Custom enterprise Razorpay Card / UPI Element designed to parallel Stripe CardElement ergonomics.
 */
export function RazorpayElement({
  mode,
  onModeChange,
  allowUpi = true,
  holderName,
  onHolderNameChange,
  cardNumber,
  onCardNumberChange,
  expiry,
  onExpiryChange,
  cvv,
  onCvvChange,
  upiId,
  onUpiIdChange,
  disabled = false,
}: RazorpayElementProps) {
  const cardDigits = cardNumber.replace(/\D/g, '');
  const detectedBrand = cardDigits.length > 0 ? detectCardBrand(cardDigits) : null;
  const showLuhnWarning = cardDigits.length >= 13 && !isValidLuhn(cardDigits);
  const expiryInfo = expiry.length === 5 ? parseExpiry(expiry) : null;
  const showExpiryWarning = Boolean(expiryInfo && !expiryInfo.valid);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      {allowUpi && onModeChange && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-2)' }} role="radiogroup" aria-label="Razorpay instrument type">
          <label className={`radio-card ${mode === 'card' ? 'selected' : ''}`} style={{ padding: '10px 12px' }}>
            <input
              type="radio"
              name="rzpInstrumentMode"
              value="card"
              checked={mode === 'card'}
              onChange={() => onModeChange('card')}
              disabled={disabled}
              className="sr-only"
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="radio-indicator">
                <span className="radio-indicator-dot" />
              </span>
              <Icon name="credit-card" size={14} />
              <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--color-foreground)' }}>
                Credit / Debit Card
              </span>
            </div>
          </label>

          <label className={`radio-card ${mode === 'upi' ? 'selected' : ''}`} style={{ padding: '10px 12px' }}>
            <input
              type="radio"
              name="rzpInstrumentMode"
              value="upi"
              checked={mode === 'upi'}
              onChange={() => onModeChange('upi')}
              disabled={disabled}
              className="sr-only"
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="radio-indicator">
                <span className="radio-indicator-dot" />
              </span>
              <Icon name="shield" size={14} />
              <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--color-foreground)' }}>
                UPI ID (VPA)
              </span>
            </div>
          </label>
        </div>
      )}

      {mode === 'card' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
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
              disabled={disabled}
              required
              autoComplete="cc-name"
            />
          </div>

          <div
            style={{
              border: `1px solid ${showLuhnWarning || showExpiryWarning ? 'var(--color-error)' : 'var(--color-border-strong)'}`,
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-surface)',
              overflow: 'hidden',
            }}
          >
            {/* Unified Card Frame Header */}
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
                <span>Razorpay Card Input</span>
              </div>
              {detectedBrand ? (
                <span className="badge badge-primary" style={{ fontSize: '10px', padding: '2px 8px' }}>
                  {detectedBrand.toUpperCase()}
                </span>
              ) : (
                <span style={{ fontSize: '10px', color: 'var(--color-foreground-muted)', fontWeight: 600 }}>
                  Visa / Mastercard / RuPay
                </span>
              )}
            </div>

            {/* Card Number Input */}
            <div style={{ borderBottom: '1px solid var(--color-border)' }}>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="cc-number"
                placeholder="1234 5678 9012 3456"
                value={cardNumber}
                onChange={(e) => onCardNumberChange(formatCardInput(e.target.value))}
                maxLength={23}
                disabled={disabled}
                required
                aria-label="Card number"
                style={{
                  width: '100%',
                  padding: '11px 14px',
                  border: 'none',
                  outline: 'none',
                  backgroundColor: 'transparent',
                  color: 'var(--color-foreground)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '14px',
                  letterSpacing: '0.5px',
                }}
              />
            </div>

            {/* Expiry + CVV Split Row */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
              <div style={{ borderRight: '1px solid var(--color-border)' }}>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="cc-exp"
                  placeholder="MM / YY"
                  value={expiry}
                  onChange={(e) => onExpiryChange(formatExpiryInput(e.target.value))}
                  maxLength={5}
                  disabled={disabled}
                  required
                  aria-label="Expiration date"
                  style={{
                    width: '100%',
                    padding: '11px 14px',
                    border: 'none',
                    outline: 'none',
                    backgroundColor: 'transparent',
                    color: 'var(--color-foreground)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '13.5px',
                  }}
                />
              </div>
              <div>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="cc-csc"
                  placeholder="CVV / CVC"
                  value={cvv}
                  onChange={(e) => onCvvChange(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  maxLength={4}
                  disabled={disabled}
                  required
                  aria-label="Security code CVV"
                  style={{
                    width: '100%',
                    padding: '11px 14px',
                    border: 'none',
                    outline: 'none',
                    backgroundColor: 'transparent',
                    color: 'var(--color-foreground)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '13.5px',
                  }}
                />
              </div>
            </div>
          </div>

          {(showLuhnWarning || showExpiryWarning) && (
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-error)', fontWeight: 600 }}>
              {showLuhnWarning
                ? 'Card number failed Luhn check. Verify the digits.'
                : 'Expiration date is invalid or card is expired.'}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
            <Icon name="lock" size={12} />
            <span>CVV is never persisted in storage; used solely for live gateway authorization.</span>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label-styled" style={{ fontSize: 'var(--text-xs)' }}>
              Account Holder / Business Name
            </label>
            <input
              type="text"
              className="form-input-styled"
              placeholder="e.g. Aadi IT Services LLP"
              value={holderName}
              onChange={(e) => onHolderNameChange(e.target.value)}
              disabled={disabled}
              required
            />
          </div>

          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label-styled" style={{ fontSize: 'var(--text-xs)' }}>
              Virtual Payment Address (UPI ID)
            </label>
            <input
              type="text"
              className="form-input-styled"
              placeholder="e.g. accounts@okhdfcbank or business@upi"
              value={upiId}
              onChange={(e) => onUpiIdChange(e.target.value)}
              disabled={disabled}
              required
              style={{ fontFamily: 'var(--font-mono)', fontSize: '13.5px' }}
            />
            <span className="form-hint" style={{ margin: 0 }}>
              Supports GPay, PhonePe, Paytm, BHIM, and corporate NPCI VPA handles.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

