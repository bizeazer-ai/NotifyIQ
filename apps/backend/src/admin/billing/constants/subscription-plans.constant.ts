import type { CreateSubscriptionPlanDto } from '../dto/create-subscription-plan.dto.js';

const MB = 1024 * 1024;
const GB = 1024 * MB;

/**
 * Default object storage quota (Cloudflare R2) in bytes per subscription plan tier.
 */
export const PLAN_STORAGE_LIMITS_BYTES: Record<string, number> = {
  free: 100 * MB, // 100 MB
  starter: 500 * MB, // 500 MB
  growth: 2 * GB, // 2 GB
  pro: 10 * GB, // 10 GB
  enterprise: 25 * GB, // 25 GB
};

export function resolveDefaultStorageLimitBytes(planId?: string | null): number {
  const normalized = (planId || 'free').trim().toLowerCase();
  return PLAN_STORAGE_LIMITS_BYTES[normalized] ?? PLAN_STORAGE_LIMITS_BYTES.free;
}

export const LEGACY_FEATURE_KEY_MAP: Record<string, string> = {
  broadcasting: 'broadcasting',
  autoReply: 'auto_reply',
  leadsTracker: 'leads_tracker',
  outboundWebhooks: 'outbound_webhooks',
  apiKeys: 'api_keys',
  aiFeatures: 'ai_features',
  customBranding: 'custom_branding',
};

export const ENTITLEMENT_TO_LEGACY_FEATURE_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(LEGACY_FEATURE_KEY_MAP).map(([camel, snake]) => [snake, camel]),
);

export const DEFAULT_SUBSCRIPTION_PLANS: CreateSubscriptionPlanDto[] = [
  {
    planId: 'free',
    name: 'Free Starter',
    description: 'Starter plan for small businesses with basic manual inbox replies',
    priceMonthlyInr: 0,
    priceMonthlyUsd: 0,
    priceYearlyInr: 0,
    priceYearlyUsd: 0,
    currencyPricing: {
      INR: { monthly: 0, yearly: 0 },
      USD: { monthly: 0, yearly: 0 },
      EUR: { monthly: 0, yearly: 0 },
      GBP: { monthly: 0, yearly: 0 },
    },
    aiMonthlyTokenLimit: 0,
    aiMonthlySpendCapUsd: 0,
    features: {
      broadcasting: false,
      autoReply: false,
      leadsTracker: false,
      outboundWebhooks: false,
      apiKeys: false,
      aiFeatures: false,
      customBranding: false,
    },
    entitlements: {
      broadcasting: false,
      auto_reply: false,
      leads_tracker: false,
      outbound_webhooks: false,
      api_keys: false,
      ai_features: false,
      custom_branding: false,
    },
    maxContacts: 100,
    maxCampaignsMonthly: 0,
    storageLimitBytes: PLAN_STORAGE_LIMITS_BYTES.free,
    isActive: true,
    isPublic: true,
  },
  {
    planId: 'growth',
    name: 'Growth',
    description: 'Ideal for growing businesses requiring AI auto-replies, lead capture, and broadcasts',
    priceMonthlyInr: 3999,
    priceMonthlyUsd: 49,
    priceYearlyInr: 38390,
    priceYearlyUsd: 470,
    currencyPricing: {
      INR: { monthly: 3999, yearly: 38390 },
      USD: { monthly: 49, yearly: 470 },
      EUR: { monthly: 45, yearly: 432 },
      GBP: { monthly: 39, yearly: 374 },
    },
    aiMonthlyTokenLimit: 500_000,
    aiMonthlySpendCapUsd: 25,
    features: {
      broadcasting: true,
      autoReply: true,
      leadsTracker: true,
      outboundWebhooks: true,
      apiKeys: true,
      aiFeatures: true,
      customBranding: false,
    },
    entitlements: {
      broadcasting: true,
      auto_reply: true,
      leads_tracker: true,
      outbound_webhooks: true,
      api_keys: true,
      ai_features: true,
      custom_branding: false,
    },
    maxContacts: 10_000,
    maxCampaignsMonthly: 50,
    storageLimitBytes: PLAN_STORAGE_LIMITS_BYTES.growth,
    isActive: true,
    isPublic: true,
  },
  {
    planId: 'enterprise',
    name: 'Enterprise',
    description: 'Complete WhatsApp powerhouse with maximum AI capacity, custom webhooks, and white-labeling',
    priceMonthlyInr: 14999,
    priceMonthlyUsd: 199,
    priceYearlyInr: 143990,
    priceYearlyUsd: 1910,
    currencyPricing: {
      INR: { monthly: 14999, yearly: 143990 },
      USD: { monthly: 199, yearly: 1910 },
      EUR: { monthly: 185, yearly: 1776 },
      GBP: { monthly: 159, yearly: 1526 },
    },
    aiMonthlyTokenLimit: 5_000_000,
    aiMonthlySpendCapUsd: 150,
    features: {
      broadcasting: true,
      autoReply: true,
      leadsTracker: true,
      outboundWebhooks: true,
      apiKeys: true,
      aiFeatures: true,
      customBranding: true,
    },
    entitlements: {
      broadcasting: true,
      auto_reply: true,
      leads_tracker: true,
      outbound_webhooks: true,
      api_keys: true,
      ai_features: true,
      custom_branding: true,
    },
    maxContacts: 100_000,
    maxCampaignsMonthly: 500,
    storageLimitBytes: PLAN_STORAGE_LIMITS_BYTES.enterprise,
    isActive: true,
    isPublic: true,
  },
];
