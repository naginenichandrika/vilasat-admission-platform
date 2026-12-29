import type { Pool, PoolClient } from 'pg'
import type { AuthSession } from '../lib/authz.js'
import { operationalEmailEnabled, queueOperationalEmail } from '../lib/mailer.js'

export type Queryable = Pool | PoolClient

export type NotificationType =
  | 'hourly_report'
  | 'daily_report'
  | 'follow_up_due'
  | 'assignment'
  | 'system'
  | 'integration'

export interface NotificationInput {
  organizationId: string
  type: NotificationType
  title: string
  body: string
  data?: Record<string, unknown>
}

interface EmailRecipient {
  name: string
  email: string
}

function queueNotificationEmails(recipients: EmailRecipient[], input: NotificationInput): void {
  if (!operationalEmailEnabled()) return
  for (const recipient of recipients) {
    if (!recipient.email) continue
    queueOperationalEmail({
      to: recipient.email,
      subject: `[Vilasat] ${input.title}`,
      text: `Hello ${recipient.name},\n\n${input.title}\n\n${input.body}\n\nSign in to your Vilasat workspace to review this notification.\n`,
    })
  }
}

/** Inserts one notification per active user in the listed roles. */
export async function notifyOrganizationRoles(
  db: Queryable,
  input: NotificationInput & { roles: ReadonlyArray<AuthSession['role']> },
): Promise<number> {
  const result = await db.query(
    `INSERT INTO notifications (organization_id, user_id, type, title, body, data)
     SELECT $1, u.id, $2, $3, $4, $5
       FROM users u
      WHERE u.organization_id = $1 AND u.active = true AND u.role = ANY($6::text[])`,
    [
      input.organizationId,
      input.type,
      input.title,
      input.body,
      JSON.stringify(input.data ?? {}),
      input.roles,
    ],
  )
  if (result.rowCount && operationalEmailEnabled()) {
    try {
      const recipients = await db.query<EmailRecipient>(
        `SELECT full_name AS name, email
           FROM users
          WHERE organization_id = $1 AND active = true AND role = ANY($2::text[])`,
        [input.organizationId, input.roles],
      )
      queueNotificationEmails(recipients.rows, input)
    } catch (error) {
      console.error('Notification email recipient lookup failed.', error instanceof Error ? error.message : error)
    }
  }
  return result.rowCount ?? 0
}

/** Inserts one notification per active user id, pinned to the organization. */
export async function notifyUsers(
  db: Queryable,
  organizationId: string,
  userIds: Array<string | null | undefined>,
  input: Omit<NotificationInput, 'organizationId'>,
): Promise<number> {
  const unique = Array.from(new Set(userIds.filter((id): id is string => typeof id === 'string')))
  if (unique.length === 0) return 0
  const result = await db.query(
    `INSERT INTO notifications (organization_id, user_id, type, title, body, data)
     SELECT $1, u.id, $2, $3, $4, $5
       FROM users u
      WHERE u.organization_id = $1 AND u.active = true AND u.id = ANY($6::uuid[])`,
    [
      organizationId,
      input.type,
      input.title,
      input.body,
      JSON.stringify(input.data ?? {}),
      unique,
    ],
  )
  if (result.rowCount && operationalEmailEnabled()) {
    try {
      const recipients = await db.query<EmailRecipient>(
        `SELECT full_name AS name, email
           FROM users
          WHERE organization_id = $1 AND active = true AND id = ANY($2::uuid[])`,
        [organizationId, unique],
      )
      queueNotificationEmails(recipients.rows, { ...input, organizationId })
    } catch (error) {
      console.error('Notification email recipient lookup failed.', error instanceof Error ? error.message : error)
    }
  }
  return result.rowCount ?? 0
}
