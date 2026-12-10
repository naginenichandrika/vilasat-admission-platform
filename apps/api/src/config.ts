import 'dotenv/config'
import { z } from 'zod'

const booleanFromEnv = z.string().default('false').transform((value) => value === 'true')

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
