/**
 * Built-in platform feature keys used across backend services and routes.
 * New platform features can be created dynamically in the database via the
 * Admin Platform Features API (/api/admin/billing/features) without editing
 * SubscriptionLockService or any backend code.
 */
export const PlatformFeature = {
  BROADCASTING: 'broadcasting',
  AUTO_REPLY: 'auto_reply',
  LEADS_TRACKER: 'leads_tracker',
  OUTBOUND_WEBHOOKS: 'outbound_webhooks',
  API_KEYS: 'api_keys',
  AI_FEATURES: 'ai_features',
  CUSTOM_BRANDING: 'custom_branding',
} as const;

/**
 * Accepts any built-in PlatformFeature key or any dynamically registered
 * database feature slug.
 */
export type PlatformFeature = string;

export interface PlatformFeatureSeed {
  key: string;
  name: string;
  description: string;
  category: string;
  isActive: boolean;
}

export const DEFAULT_PLATFORM_FEATURES: readonly PlatformFeatureSeed[] = [
  {
    key: PlatformFeature.BROADCASTING,
    name: 'High-throughput broadcast campaigns',
    description: 'Send bulk WhatsApp template campaigns to segmented contact lists.',
    category: 'messaging',
    isActive: true,
  },
  {
    key: PlatformFeature.AUTO_REPLY,
    name: 'AI Auto-reply and visual flow automation',
    description: 'Automated inbound message responses and interactive visual workflow builder.',
    category: 'automation',
    isActive: true,
  },
  {
    key: PlatformFeature.LEADS_TRACKER,
    name: 'AI Lead intelligence and pipeline tracker',
    description: 'Automatic AI lead extraction, scoring, and CRM pipeline management.',
    category: 'crm',
    isActive: true,
  },
  {
    key: PlatformFeature.OUTBOUND_WEBHOOKS,
    name: 'Outbound real-time webhooks',
    description: 'Real-time signed webhook event delivery to external systems.',
    category: 'developer',
    isActive: true,
  },
  {
    key: PlatformFeature.API_KEYS,
    name: 'Developer REST API keys',
    description: 'Programmatic workspace REST API keys for custom integrations.',
    category: 'developer',
    isActive: true,
  },
  {
    key: PlatformFeature.AI_FEATURES,
    name: 'Advanced AI features and vector knowledge base',
    description: 'RAG knowledge base, AI reply suggestions, sentiment analysis, and transcription.',
    category: 'ai',
    isActive: true,
  },
  {
    key: PlatformFeature.CUSTOM_BRANDING,
    name: 'White-label custom branding',
    description: 'Remove platform branding and apply custom organization identity.',
    category: 'enterprise',
    isActive: true,
  },
] as const;

/**
 * Converts a lowercase snake_case feature key (e.g. 'auto_reply') to camelCase
 * ('autoReply') for legacy PlanFeatures document compatibility.
 */
export function featureKeyToLegacyCamel(key: string): string {
  return key.replace(/_([a-z0-9])/g, (_, char: string) => char.toUpperCase());
}
