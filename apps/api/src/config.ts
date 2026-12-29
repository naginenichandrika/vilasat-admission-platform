import 'dotenv/config'
import { z } from 'zod'

const booleanFromEnv = z.string().default('false').transform((value) => value === 'true')

const optionalCredential = z.string().trim().optional().or(z.literal('')).transform((value) => value || undefined)

const integrationProvider = (allowed: [string, ...string[]], fallback: string) =>
  z.enum(allowed).default(fallback as never)

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  APP_ORIGIN: z.string().url().default('http://localhost:5173'),
  GMAIL_USER: z.string().email().optional().or(z.literal('')),
  GMAIL_APP_PASSWORD: z.string().optional().transform((value) => value?.replace(/\s/g, '')),
  EMAIL_FROM_NAME: z.string().trim().min(1).default('Vilasat'),
  EMAIL_CODE_SECRET: z.string().min(32).default('local-development-email-code-secret-change-me'),
  DATABASE_URL: z.string().min(1),
  DATABASE_SSL: booleanFromEnv,
  REDIS_URL: z.string().min(1),
  SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(43_200),
  COOKIE_SECURE: booleanFromEnv,
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  RAZORPAY_PLAN_PILOT: z.string().optional(),
  RAZORPAY_PLAN_STANDARD: z.string().optional(),
  RAZORPAY_PLAN_PROFESSIONAL: z.string().optional(),

  // New integrations. All are optional so the API can start without provider
  // accounts; status is surfaced through /v1/integrations/status.
  // Single-organization deployments: 'bootstrap' permits creating the first
  // organization only, 'false' closes public registration, 'true' keeps the
  // previous open multi-organization flow.
  ALLOW_ORG_REGISTRATION: z.enum(['true', 'false', 'bootstrap']).default('bootstrap'),
  // Operational notification emails (reports, reassignments). No-op without
  // Gmail credentials so local/CI runs never attempt delivery.
  EMAIL_NOTIFICATIONS_ENABLED: z.string().default('true').transform((value) => value === 'true'),

  DEFAULT_ORG_TIMEZONE: z.string().trim().min(1).default('Asia/Kolkata'),
  JOBS_ENABLED: z.string().default('true').transform((value) => value === 'true'),
  JOBS_POLL_SECONDS: z.coerce.number().int().positive().default(60),

  WHATSAPP_PROVIDER: integrationProvider(['mock', 'meta_cloud', 'disabled'], 'mock'),
  WHATSAPP_ACCESS_TOKEN: optionalCredential,
  WHATSAPP_PHONE_NUMBER_ID: optionalCredential,
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: optionalCredential,
  WHATSAPP_API_VERSION: z.string().trim().default('v21.0'),

  TELEPHONY_PROVIDER: integrationProvider(['mock', 'exotel', 'disabled'], 'mock'),
  TELEPHONY_API_KEY: optionalCredential,
  TELEPHONY_API_SECRET: optionalCredential,
  TELEPHONY_ACCOUNT_SID: optionalCredential,
  TELEPHONY_SUBDOMAIN: optionalCredential,
  TELEPHONY_WEBHOOK_SECRET: optionalCredential,

  SPEECH_AI_PROVIDER: integrationProvider(['mock', 'sarvam', 'disabled'], 'mock'),
  SPEECH_AI_API_KEY: optionalCredential,
  SPEECH_AI_BASE_URL: z.string().url().default('https://api.sarvam.ai'),

  META_APP_ID: optionalCredential,
  META_APP_SECRET: optionalCredential,
  META_VERIFY_TOKEN: optionalCredential,
  META_PAGE_ACCESS_TOKEN: optionalCredential,

  OBJECT_STORAGE_PROVIDER: integrationProvider(['mock', 's3'], 'mock'),
  OBJECT_STORAGE_BUCKET: optionalCredential,
  OBJECT_STORAGE_REGION: optionalCredential,
  OBJECT_STORAGE_ENDPOINT: optionalCredential,
  OBJECT_STORAGE_ACCESS_KEY: optionalCredential,
  OBJECT_STORAGE_SECRET_KEY: optionalCredential,

  // Optional CRM lead sync. Mock mode records payloads locally; live webhook
  // sync requires both CRM_PROVIDER=webhook and an HTTPS endpoint.
  CRM_PROVIDER: integrationProvider(['mock', 'webhook', 'disabled'], 'mock'),
  CRM_WEBHOOK_URL: optionalCredential,
  CRM_API_KEY: optionalCredential,
}).superRefine((env, context) => {
  if (env.NODE_ENV === 'production'
    && ['local-development-email-code-secret-change-me', 'replace-with-a-random-secret-at-least-32-characters'].includes(env.EMAIL_CODE_SECRET)) {
    context.addIssue({
      code: 'custom',
      path: ['EMAIL_CODE_SECRET'],
      message: 'Set a unique EMAIL_CODE_SECRET of at least 32 characters in production.',
    })
  }
})

export const config = envSchema.parse(process.env)

export interface IntegrationStatus {
  provider: string
  configured: boolean
  live: boolean
  detail: string
}

const present = (...values: Array<string | undefined>) => values.every(Boolean)

/**
 * Reports whether each external provider is usable. Nothing here fakes a live
 * connection: `live` is only true when a real provider is selected AND every
 * required credential is present.
 */
export function integrationStatus(): Record<string, IntegrationStatus> {
  return {
    whatsapp: {
      provider: config.WHATSAPP_PROVIDER,
      configured: config.WHATSAPP_PROVIDER === 'mock'
        || present(config.WHATSAPP_ACCESS_TOKEN, config.WHATSAPP_PHONE_NUMBER_ID),
      live: config.WHATSAPP_PROVIDER === 'meta_cloud'
        && present(config.WHATSAPP_ACCESS_TOKEN, config.WHATSAPP_PHONE_NUMBER_ID),
      detail: config.WHATSAPP_PROVIDER === 'mock'
        ? 'Development mock: messages are recorded but never delivered.'
        : config.WHATSAPP_PROVIDER === 'disabled'
          ? 'WhatsApp delivery is disabled.'
          : 'Meta WhatsApp Cloud API credentials are required.',
    },
    telephony: {
      provider: config.TELEPHONY_PROVIDER,
      configured: config.TELEPHONY_PROVIDER === 'mock'
        || present(config.TELEPHONY_API_KEY, config.TELEPHONY_API_SECRET, config.TELEPHONY_ACCOUNT_SID),
      live: config.TELEPHONY_PROVIDER === 'exotel'
        && present(config.TELEPHONY_API_KEY, config.TELEPHONY_API_SECRET, config.TELEPHONY_ACCOUNT_SID),
      detail: config.TELEPHONY_PROVIDER === 'mock'
        ? 'Development mock: no call is placed.'
        : config.TELEPHONY_PROVIDER === 'disabled'
          ? 'Outbound telephony is disabled.'
          : 'Exotel credentials and an authorized caller identity are required.',
    },
    speech_ai: {
      provider: config.SPEECH_AI_PROVIDER,
      configured: config.SPEECH_AI_PROVIDER === 'mock' || Boolean(config.SPEECH_AI_API_KEY),
      live: config.SPEECH_AI_PROVIDER === 'sarvam' && Boolean(config.SPEECH_AI_API_KEY),
      detail: config.SPEECH_AI_PROVIDER === 'mock'
        ? 'Development mock: returns deterministic placeholder analysis.'
        : 'Sarvam AI credentials are required.',
    },
    meta_ads: {
      provider: 'meta_lead_ads',
      configured: present(config.META_APP_ID, config.META_APP_SECRET, config.META_VERIFY_TOKEN),
      live: present(config.META_APP_ID, config.META_APP_SECRET, config.META_VERIFY_TOKEN),
      detail: present(config.META_APP_ID, config.META_APP_SECRET, config.META_VERIFY_TOKEN)
        ? 'Meta Lead Ads webhook can be verified.'
        : 'Meta app ID, app secret and verify token are required.',
    },
    object_storage: {
      provider: config.OBJECT_STORAGE_PROVIDER,
      configured: config.OBJECT_STORAGE_PROVIDER === 'mock'
        || present(config.OBJECT_STORAGE_BUCKET, config.OBJECT_STORAGE_ACCESS_KEY, config.OBJECT_STORAGE_SECRET_KEY),
      live: config.OBJECT_STORAGE_PROVIDER === 's3'
        && present(config.OBJECT_STORAGE_BUCKET, config.OBJECT_STORAGE_ACCESS_KEY, config.OBJECT_STORAGE_SECRET_KEY),
      detail: config.OBJECT_STORAGE_PROVIDER === 'mock'
        ? 'Development mock: media metadata is stored, bytes are not uploaded.'
        : 'S3-compatible bucket credentials are required.',
    },
    crm: {
      provider: config.CRM_PROVIDER,
      configured: config.CRM_PROVIDER === 'mock'
        || (config.CRM_PROVIDER === 'webhook' && Boolean(config.CRM_WEBHOOK_URL)),
      live: config.CRM_PROVIDER === 'webhook' && Boolean(config.CRM_WEBHOOK_URL),
      detail: config.CRM_PROVIDER === 'mock'
        ? 'Development mock: CRM sync jobs complete locally and nothing leaves this server.'
        : config.CRM_PROVIDER === 'disabled'
          ? 'CRM lead sync is disabled.'
          : 'CRM_WEBHOOK_URL is required for live CRM sync.',
    },
  }
}
