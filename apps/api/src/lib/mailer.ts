import nodemailer from 'nodemailer'
import { config } from '../config.js'
import { EmailQueue, type OutgoingEmail } from './emailQueue.js'

/**
 * Shared Gmail transport used for transactional emails (verification codes,
 * password resets, invitations) and operational notifications.
 */
export const gmailTransport = config.GMAIL_USER && config.GMAIL_APP_PASSWORD
  ? nodemailer.createTransport({
    service: 'gmail',
    auth: { user: config.GMAIL_USER, pass: config.GMAIL_APP_PASSWORD },
  })
  : null

export function emailConfigured(): boolean {
  return Boolean(gmailTransport && config.GMAIL_USER)
}

export function operationalEmailEnabled(): boolean {
  return config.EMAIL_NOTIFICATIONS_ENABLED && emailConfigured()
}

/** Sends a transactional email and throws on failure (callers surface errors). */
export async function sendTransactionalEmail(input: { to: string; subject: string; text: string }): Promise<void> {
  if (!gmailTransport || !config.GMAIL_USER) {
    throw new Error('Set GMAIL_USER and GMAIL_APP_PASSWORD to send email.')
  }
  if (isSyntheticEmailAddress(input.to)) {
    throw new Error('Refusing to send email to a synthetic test or demo address.')
  }
  await gmailTransport.sendMail({
    from: { name: config.EMAIL_FROM_NAME, address: config.GMAIL_USER },
    to: input.to,
    subject: input.subject,
    text: input.text,
  })
}

const operationalQueue = new EmailQueue(
  async (message) => {
    if (!gmailTransport || !config.GMAIL_USER) throw new Error('Gmail transport is not configured.')
    await gmailTransport.sendMail({
      from: { name: config.EMAIL_FROM_NAME, address: config.GMAIL_USER },
      to: message.to,
      subject: message.subject,
      text: message.text,
    })
  },
  {
    maxAttempts: 3,
    retryDelayMs: 2_000,
    onFailure: (message, error) => {
      console.error('Operational email delivery failed after retries.', {
        subject: message.subject,
        error: error instanceof Error ? error.message : String(error),
      })
    },
  },
)

/**
 * Transactional and operational email composition. QA fixtures, demos, and any
 * non-routable address must never be sent real email, even when Gmail is
 * configured on the server.
 */
export function isSyntheticEmailAddress(address: string): boolean {
  const trimmed = address.trim().toLowerCase()
  const at = trimmed.indexOf('@')
  if (at <= 0 || at !== trimmed.lastIndexOf('@') || at === trimmed.length - 1) return true
  const domain = trimmed.slice(at + 1)
  return domain === 'localhost'
    || domain.endsWith('.test')
    || domain.endsWith('.example')
    || domain.endsWith('.invalid')
    || domain.endsWith('.localhost')
    || ['example.com', 'example.org', 'example.net'].includes(domain)
}

/**
 * Queues a best-effort operational notification email. Returns false without
 * side effects when Gmail credentials are absent, emails are disabled, or the
 * recipient is a synthetic QA/demo address.
 */
export function queueOperationalEmail(message: OutgoingEmail): boolean {
  if (!operationalEmailEnabled()) return false
  if (isSyntheticEmailAddress(message.to)) return false
  void operationalQueue.enqueue(message)
  return true
}
