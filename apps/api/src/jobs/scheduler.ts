import type { Pool, PoolClient } from 'pg'
import { config } from '../config.js'
import { canContact } from '../services/consent.js'
import { tryGetWhatsAppProvider } from '../adapters/index.js'
import { alignedInterval, generateHourlyReport } from '../services/reports.js'
import { generateScheduledDailyReports } from '../services/dailyReports.js'
import { processAutoReassignments } from '../services/reassignment.js'
import { processCrmSyncJobs } from '../services/crmSync.js'
import { processPendingRecordings } from '../services/recordings.js'

interface Logger {
  info(payload: unknown, message?: string): void
  error(payload: unknown, message?: string): void
}

export interface SchedulerResult {
  skipped: boolean
  missedFollowUps: number
  retryTasks: number
  messagesSent: number
  messagesSuppressed: number
  messagesFailed: number
  reportsGenerated: number
  dailyReports: number
  autoReassignments: number
  autoReassignmentRequests: number
  crmSynced: number
  crmFailed: number
  crmMocked: number
  recordingsAttempted: number
  recordingsReady: number
  recordingsFailed: number
}

const emptyResult = (): SchedulerResult => ({
  skipped: false,
  missedFollowUps: 0,
  retryTasks: 0,
  messagesSent: 0,
  messagesSuppressed: 0,
  messagesFailed: 0,
  reportsGenerated: 0,
  dailyReports: 0,
  autoReassignments: 0,
  autoReassignmentRequests: 0,
  crmSynced: 0,
  crmFailed: 0,
  crmMocked: 0,
  recordingsAttempted: 0,
  recordingsReady: 0,
  recordingsFailed: 0,
})

async function markMissedFollowUps(db: Pool): Promise<number> {
  const result = await db.query(
    `WITH missed AS (
       UPDATE follow_up_tasks SET status = 'missed', updated_at = now()
        WHERE status = 'pending' AND due_at < now() - interval '15 minutes'
        RETURNING id, organization_id
     )
     INSERT INTO follow_up_history (organization_id, task_id, action, notes)
     SELECT organization_id, id, 'missed', 'Marked missed by scheduler' FROM missed
     RETURNING task_id`,
  )
  return result.rowCount ?? 0
}

async function materializeRetryTasks(db: Pool): Promise<number> {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const due = await client.query<{
      id: string
      organization_id: string
      assigned_counselor_id: string | null
    }>(
      `SELECT id, organization_id, assigned_counselor_id
         FROM students
        WHERE next_retry_at IS NOT NULL AND next_retry_at <= now()
          AND call_status = 'no_answer' AND deleted_at IS NULL
        ORDER BY next_retry_at
        FOR UPDATE SKIP LOCKED
        LIMIT 200`,
    )
    for (const student of due.rows) {
      const sequence = await client.query<{ next: string }>(
        `SELECT COALESCE(max(sequence), 0) + 1 AS next FROM follow_up_tasks
          WHERE student_id = $1 AND kind = 'call'`,
        [student.id],
      )
      const task = await client.query<{ id: string }>(
        `INSERT INTO follow_up_tasks (organization_id, student_id, counsellor_id, kind, sequence, due_at, notes)
         VALUES ($1,$2,$3,'call',$4, now(), 'Automatic retry due') RETURNING id`,
        [student.organization_id, student.id, student.assigned_counselor_id, Number(sequence.rows[0].next)],
      )
      await client.query(
        `INSERT INTO follow_up_history (organization_id, task_id, action, notes)
         VALUES ($1,$2,'scheduled','Automatic retry materialized by scheduler')`,
        [student.organization_id, task.rows[0].id],
      )
      await client.query(
        `UPDATE students SET next_retry_at = NULL, follow_up_status = 'pending', updated_at = now() WHERE id = $1`,
        [student.id],
      )
      if (student.assigned_counselor_id) {
        await client.query(
          `INSERT INTO notifications (organization_id, user_id, type, title, body, data)
           VALUES ($1,$2,'follow_up_due','Retry due','An unanswered call is ready for retry.',$3)`,
          [student.organization_id, student.assigned_counselor_id, JSON.stringify({ studentId: student.id, taskId: task.rows[0].id })],
        )
      }
    }
    await client.query('COMMIT')
    return due.rowCount ?? 0
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

interface QueuedMessage {
  id: string
  organization_id: string
  student_id: string | null
  to_phone: string
  provider: string
  payload: Record<string, unknown>
  attempt_count: number
  consent: boolean | null
  communication_preferences: Record<string, unknown> | null
  consent_status: string | null
}

async function processQueuedMessages(db: Pool, logger?: Logger): Promise<Pick<SchedulerResult, 'messagesSent' | 'messagesSuppressed' | 'messagesFailed'>> {
  await db.query(
    `UPDATE whatsapp_messages SET status = 'failed', error = 'Stuck in sending; recovered by scheduler.', updated_at = now()
      WHERE status = 'sending' AND updated_at < now() - interval '15 minutes'`,
  )
  const available = tryGetWhatsAppProvider()
  if (!available.provider) {
    logger?.error({ error: available.error }, 'WhatsApp provider unavailable; queued messages left untouched.')
    return { messagesSent: 0, messagesSuppressed: 0, messagesFailed: 0 }
  }
  const queued = await db.query<QueuedMessage>(
    `SELECT m.id, m.organization_id, m.student_id, m.to_phone, m.provider, m.payload, m.attempt_count,
            s.consent, s.communication_preferences,
            (SELECT cc.status FROM communication_consents cc
              WHERE cc.student_id = m.student_id AND cc.channel = 'whatsapp' LIMIT 1) AS consent_status
       FROM whatsapp_messages m
       LEFT JOIN students s ON s.id = m.student_id
      WHERE m.status = 'queued' AND (m.next_attempt_at IS NULL OR m.next_attempt_at <= now())
      ORDER BY m.created_at
      LIMIT 100`,
  )
  let sent = 0
  let suppressed = 0
  let failed = 0
  for (const message of queued.rows) {
    const decision = canContact('whatsapp', {
      consent: message.consent ?? false,
      channelConsent: (message.consent_status as 'opted_in' | 'opted_out' | null) ?? undefined,
      preferences: message.communication_preferences ?? undefined,
    })
    if (!decision.allowed) {
      await db.query(
        `UPDATE whatsapp_messages SET status = 'suppressed', error = $2, updated_at = now() WHERE id = $1`,
        [message.id, `Blocked: ${decision.reason}`],
      )
      suppressed += 1
      continue
    }
    try {
      const payload = message.payload
      const templateName = typeof payload.templateName === 'string' ? payload.templateName : undefined
      const body = typeof payload.body === 'string' ? payload.body : undefined
      const mediaUrl = typeof payload.mediaUrl === 'string' ? payload.mediaUrl : undefined
      const result = templateName
        ? await available.provider.sendTemplate({ to: message.to_phone, templateName, body, language: 'en' })
        : mediaUrl
          ? await available.provider.sendMedia({ to: message.to_phone, body, mediaUrl })
          : await available.provider.sendText({ to: message.to_phone, body })
      await db.query(
        `UPDATE whatsapp_messages SET status = 'sent', provider = $2, provider_message_id = $3,
           sent_at = now(), attempt_count = attempt_count + 1, error = NULL, updated_at = now()
         WHERE id = $1`,
        [message.id, available.provider.name, result.providerMessageId],
      )
      sent += 1
    } catch (error) {
      const attempts = message.attempt_count + 1
      const final = attempts >= 3
      await db.query(
        `UPDATE whatsapp_messages SET status = $2, attempt_count = $3, error = $4,
           next_attempt_at = CASE WHEN $2 = 'queued' THEN now() + interval '15 minutes' ELSE NULL END,
           updated_at = now()
         WHERE id = $1`,
        [message.id, final ? 'failed' : 'queued', attempts, error instanceof Error ? error.message : 'Unknown provider error'],
      )
      failed += 1
      logger?.error({ error, messageId: message.id }, 'WhatsApp send failed.')
    }
  }
  return { messagesSent: sent, messagesSuppressed: suppressed, messagesFailed: failed }
}

async function generateScheduledReports(db: Pool): Promise<number> {
  const organizations = await db.query<{ organization_id: string; report_interval_minutes: number }>(
    'SELECT organization_id, report_interval_minutes FROM organization_settings',
  )
  let generated = 0
  for (const organization of organizations.rows) {
    const { start, end } = alignedInterval(new Date(), organization.report_interval_minutes)
    const report = await generateHourlyReport(db, organization.organization_id, start, end)
    if (report) generated += 1
  }
  return generated
}

export async function runScheduledWork(db: Pool, logger?: Logger): Promise<SchedulerResult> {
  const client = await db.connect()
  let locked = false

  try {
    const lock = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock(918273646) AS locked',
    )

    locked = Boolean(lock.rows[0]?.locked)

    if (!locked) {
      return { ...emptyResult(), skipped: true }
    }

    const result = emptyResult()
    result.missedFollowUps = await markMissedFollowUps(db)
    result.retryTasks = await materializeRetryTasks(db)

    const messages = await processQueuedMessages(db, logger)
    result.messagesSent = messages.messagesSent
    result.messagesSuppressed = messages.messagesSuppressed
    result.messagesFailed = messages.messagesFailed

    result.reportsGenerated = await generateScheduledReports(db)

    try {
      const rec = await processPendingRecordings(db)
      result.recordingsAttempted = rec.attempted
      result.recordingsReady = rec.ready
      result.recordingsFailed = rec.failed
    } catch (error) {
      logger?.error({ error }, 'Recording/transcript job failed.')
    }

    try {
      const daily = await generateScheduledDailyReports(db)
      result.dailyReports = daily
    } catch (error) {
      logger?.error({ error }, 'Daily report job failed.')
    }

    try {
      const crm = await processCrmSyncJobs(db, logger)
      result.crmSynced = crm.synced
      result.crmFailed = crm.failed
      result.crmMocked = crm.mock
    } catch (error) {
      logger?.error({ error }, 'CRM sync job failed.')
    }

    try {
      const reassignment = await processAutoReassignments(db)
      result.autoReassignments = reassignment.assigned
      result.autoReassignmentRequests = reassignment.pending
    } catch (error) {
      logger?.error({ error }, 'Auto-reassignment job failed.')
    }

    return result
  } finally {
    if (locked) {
      await client.query('SELECT pg_advisory_unlock(918273646)').catch(() => undefined)
    }
    client.release()
  }
}

export function startScheduler(db: Pool, logger: Logger): void {
  if (!config.JOBS_ENABLED) {
    logger.info({}, 'Background scheduler disabled by JOBS_ENABLED=false.')
    return
  }
  let running = false
  const tick = () => {
    if (running) return
    running = true
    void runScheduledWork(db, logger)
      .then((result) => {
        if (!result.skipped) logger.info(result, 'Background scheduler tick completed.')
      })
      .catch((error) => logger.error({ error }, 'Background scheduler tick failed.'))
      .finally(() => { running = false })
  }
  const boot = setTimeout(tick, 5_000)
  boot.unref()
  const timer = setInterval(tick, config.JOBS_POLL_SECONDS * 1_000)
  timer.unref()
  logger.info({ pollSeconds: config.JOBS_POLL_SECONDS }, 'Background scheduler started.')
}
