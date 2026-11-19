import { BadRequestException } from '@nestjs/common';

/**
 * ISO-4217 Zero-Decimal Currencies supported by Stripe & standard payment rails.
 * Minor units equal major units (multiplier = 1).
 */
export const ZERO_DECIMAL_CURRENCIES = new Set<string>([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'JPY',
  'KMF',
  'KRW',
  'MGA',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);

/**
 * Currencies supported by Razorpay International Payments.
 */
export const RAZORPAY_SUPPORTED_CURRENCIES = new Set<string>([
  'INR',
  'USD',
  'EUR',
  'GBP',
  'SGD',
  'AED',
  'AUD',
  'CAD',
  'MYR',
  'SAR',
  'QAR',
  'KWD',
  'BHD',
  'OMR',
  'JPY',
  'HKD',
  'CHF',
  'NZD',
  'SEK',
  'NOK',
  'DKK',
  'ZAR',
]);

export const ISO_4217_CURRENCY_REGEX = /^[A-Z]{3}$/;

/**
 * Validates and normalizes an ISO-4217 currency code to 3 uppercase letters.
 */
export function normalizeCurrency(currency?: string | null): string {
  const normalized = (currency || '').trim().toUpperCase();
  if (!ISO_4217_CURRENCY_REGEX.test(normalized)) {
    throw new BadRequestException(
      `Invalid or unsupported ISO-4217 currency code '${currency || ''}'. Expected 3-letter code (e.g. INR, USD, EUR, GBP).`,
    );
  }
  return normalized;
}

export function isZeroDecimalCurrency(currency: string): boolean {
  return ZERO_DECIMAL_CURRENCIES.has(currency.trim().toUpperCase());
}

/**
 * Converts a major-unit monetary amount to minor units (e.g., USD 49 -> 4900, JPY 5000 -> 5000).
 */
export function toMinorUnits(amount: number, currency: string): number {
  const code = normalizeCurrency(currency);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new BadRequestException(`Invalid monetary amount '${amount}' for currency ${code}.`);
  }
  return isZeroDecimalCurrency(code) ? Math.round(amount) : Math.round(amount * 100);
}

/**
 * Converts minor-unit monetary amount back to major units (e.g., USD 4900 -> 49, JPY 5000 -> 5000).
 */
export function fromMinorUnits(minorAmount: number, currency: string): number {
  const code = normalizeCurrency(currency);
  return isZeroDecimalCurrency(code) ? Math.round(minorAmount) : Math.round(minorAmount) / 100;
}

/**
 * Checks whether a buyer's billing jurisdiction falls under Indian Domestic GST (CGST+SGST / IGST)
 * vs. Export of Services (0% GST). Driven strictly by billing country, never by payment gateway.
 */
export function isIndianTaxJurisdiction(country?: string | null, fallbackCurrency?: string | null): boolean {
  const normalizedCountry = (country || '').trim().toLowerCase();
  if (normalizedCountry) {
    return normalizedCountry === 'india' || normalizedCountry === 'in' || normalizedCountry === 'ind';
  }
  // If billing address country has not been populated yet, infer domestic only for INR workspaces
  return (fallbackCurrency || '').trim().toUpperCase() === 'INR';
}

export function isRazorpayCurrencySupported(currency: string): boolean {
  return RAZORPAY_SUPPORTED_CURRENCIES.has(currency.trim().toUpperCase());
}

/**
 * Formats a major-unit currency amount for user-facing messages.
 */
export function formatCurrencyAmount(amount: number, currency: string): string {
  const code = (currency || 'USD').trim().toUpperCase();
  const symbols: Record<string, string> = {
    INR: '₹',
    USD: '$',
    EUR: '€',
    GBP: '£',
    JPY: '¥',
  };
  const sym = symbols[code] || `${code} `;
  return `${sym}${amount.toLocaleString()}`;
}
