import type { Pool, PoolClient } from 'pg'
import { tryGetCrmProvider } from '../adapters/index.js'
import type { CrmLeadPayload } from '../adapters/types.js'

interface Logger {
  error(payload: unknown, message?: string): void
}

const MAX_ATTEMPTS = 5
const BATCH_SIZE = 25

export interface CrmSyncJob {
  id: string
  organizationId: string
  integrationId: string
  studentId: string
  studentName?: string
  status: 'pending' | 'processing' | 'success' | 'failed'
  attempts: number
  nextAttemptAt: string
  lastError: string | null
  externalRecordId: string | null
  response: Record<string, unknown> | null
  createdAt: string
  updatedAt: string
}

interface JobDbRow {
  id: string
  organization_id: string
  integration_id: string
  student_id: string
  student_name?: string
  status: CrmSyncJob['status']
  attempts: number
  next_attempt_at: string
  last_error: string | null
  external_record_id: string | null
  response: Record<string, unknown> | null
  created_at: string
  updated_at: string
}

function mapJob(row: JobDbRow): CrmSyncJob {
  return {
    id: row.id,
    organizationId: row.organization_id,
    integrationId: row.integration_id,
    studentId: row.student_id,
    studentName: row.student_name,
    status: row.status,
    attempts: row.attempts,
    nextAttemptAt: row.next_attempt_at,
    lastError: row.last_error,
    externalRecordId: row.external_record_id,
    response: row.response,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/**
 * Queues sync jobs for the organization's connected CRM integration. When no
 * CRM integration is connected this is a no-op (returns 0). Re-queuing resets
 * attempts so a changed lead is retried promptly.
 */
export async function enqueueCrmSync(
  db: Pool | PoolClient,
  organizationId: string,
  studentIds: string[] = [],
  options: { all?: boolean } = {},
): Promise<{ queued: number; integrationId: string | null; provider: string | null }> {
  const integration = await db.query<{ id: string; config: Record<string, unknown> }>(
    `SELECT id, config FROM external_integrations
      WHERE organization_id = $1 AND provider = 'crm' AND status = 'connected'
      ORDER BY updated_at DESC LIMIT 1`,
    [organizationId],
  )
  const row = integration.rows[0]
  if (!row) return { queued: 0, integrationId: null, provider: null }
  const sourceLabel = typeof row.config?.source === 'string' ? row.config.source : null

  let result
  if (options.all) {
    result = await db.query(
      `INSERT INTO crm_sync_jobs (organization_id, integration_id, student_id)
       SELECT $1, $2, s.id FROM students s
        WHERE s.organization_id = $1 AND s.deleted_at IS NULL
       ON CONFLICT (integration_id, student_id) DO UPDATE SET
         status = 'pending', attempts = 0, next_attempt_at = now(),
         last_error = NULL, updated_at = now()`,
      [organizationId, row.id],
    )
  } else {
    const unique = Array.from(new Set(studentIds))
    if (unique.length === 0) return { queued: 0, integrationId: row.id, provider: null }
    result = await db.query(
      `INSERT INTO crm_sync_jobs (organization_id, integration_id, student_id)
       SELECT $1, $2, s.id FROM students s
        WHERE s.organization_id = $1 AND s.deleted_at IS NULL AND s.id = ANY($3::uuid[])
       ON CONFLICT (integration_id, student_id) DO UPDATE SET
         status = 'pending', attempts = 0, next_attempt_at = now(),
         last_error = NULL, updated_at = now()`,
      [organizationId, row.id, unique],
    )
  }
  return {
    queued: result.rowCount ?? 0,
    integrationId: row.id,
    provider: sourceLabel,
  }
}

/** Convenience hook for lead creation/update flows; never throws. */
export async function queueStudentCrmSyncIfConnected(
  db: Pool | PoolClient,
  organizationId: string,
  studentId: string,
): Promise<void> {
  try {
    await enqueueCrmSync(db, organizationId, [studentId])
  } catch {
    // CRM sync is best-effort at the write path; the scheduler retries jobs.
  }
}

export async function listCrmSyncJobs(
  db: Pool,
  input: { organizationId: string; status?: string | null; limit: number; offset: number },
): Promise<CrmSyncJob[]> {
  const status = input.status && input.status !== 'all' ? input.status : null
  const result = await db.query<JobDbRow>(
    `SELECT j.id, j.organization_id, j.integration_id, j.student_id, s.full_name AS student_name,
            j.status, j.attempts, j.next_attempt_at, j.last_error, j.external_record_id, j.response,
            j.created_at, j.updated_at
       FROM crm_sync_jobs j
       LEFT JOIN students s ON s.id = j.student_id
      WHERE j.organization_id = $1 AND ($2::text IS NULL OR j.status = $2)
      ORDER BY j.created_at DESC LIMIT $3 OFFSET $4`,
    [input.organizationId, status, input.limit, input.offset],
  )
  return result.rows.map(mapJob)
}

export async function retryCrmSyncJob(
  db: Pool,
  organizationId: string,
  jobId: string,
): Promise<CrmSyncJob | null> {
  const result = await db.query<JobDbRow>(
    `UPDATE crm_sync_jobs SET status = 'pending', attempts = 0, next_attempt_at = now(),
       last_error = NULL, updated_at = now()
      WHERE id = $1 AND organization_id = $2
      RETURNING id, organization_id, integration_id, student_id, status, attempts,
                next_attempt_at, last_error, external_record_id, response, created_at, updated_at`,
    [jobId, organizationId],
  )
  const row = result.rows[0]
  if (!row) return null
  const withName = await db.query<{ full_name: string }>('SELECT full_name FROM students WHERE id = $1', [row.student_id])
  return mapJob({ ...row, student_name: withName.rows[0]?.full_name })
}

interface ClaimedJob {
  id: string
  organization_id: string
  integration_id: string
  student_id: string
  attempts: number
  full_name: string | null
  phone: string | null
  email: string | null
  city: string | null
  status: string | null
  source: string | null
  preferred_course: string | null
  rejection_reason: string | null
  updated_at: string | null
}

/**
 * Processes due CRM sync jobs. Claimed rows move to `processing` under
 * FOR UPDATE SKIP LOCKED, then the configured provider pushes the lead payload.
 * Mock mode completes jobs with `mock: true` in the stored response; live
 * webhook mode performs the real HTTP push. Failures retry with backoff up to
 * five attempts and surface the error on the integration record.
 */
export async function processCrmSyncJobs(
  db: Pool,
  logger?: Logger,
  options: { organizationId?: string | null } = {},
): Promise<{ synced: number; failed: number; mock: number }> {
  const organizationId = options.organizationId ?? null
  // Recover jobs left in processing by a crashed worker.
  await db.query(
    `UPDATE crm_sync_jobs SET status = 'pending', next_attempt_at = now(), updated_at = now()
      WHERE status = 'processing' AND updated_at < now() - interval '10 minutes'
        AND ($1::uuid IS NULL OR organization_id = $1::uuid)`,
    [organizationId],
  )
  const claimed = await db.query<ClaimedJob>(
    `WITH due AS (
       SELECT id FROM crm_sync_jobs
        WHERE status IN ('pending', 'failed') AND attempts < $1 AND next_attempt_at <= now()
          AND ($3::uuid IS NULL OR organization_id = $3::uuid)
        ORDER BY next_attempt_at
        FOR UPDATE SKIP LOCKED
        LIMIT $2
     )
     UPDATE crm_sync_jobs j SET status = 'processing', updated_at = now()
       FROM due, students s
      WHERE j.id = due.id AND s.id = j.student_id AND s.organization_id = j.organization_id
     RETURNING j.id, j.organization_id, j.integration_id, j.student_id, j.attempts,
               s.full_name, s.phone, s.email, s.city, s.status, s.source,
               s.preferred_course, s.rejection_reason, s.updated_at`,
    [MAX_ATTEMPTS, BATCH_SIZE, organizationId],
  )
  const jobs = claimed.rows
  if (jobs.length === 0) return { synced: 0, failed: 0, mock: 0 }

  const resolved = tryGetCrmProvider()
  let synced = 0
  let failed = 0
  let mock = 0
  for (const job of jobs) {
    if (!resolved.provider) {
      const error = resolved.error ?? 'CRM provider is unavailable.'
      await db.query(
        `UPDATE crm_sync_jobs SET status = 'pending', attempts = attempts + 1,
           next_attempt_at = now() + interval '15 minutes', last_error = $2, updated_at = now()
         WHERE id = $1`,
        [job.id, error],
      )
      await db.query(
        `UPDATE external_integrations SET last_error = $2, updated_at = now() WHERE id = $1`,
        [job.integration_id, error],
      )
      failed += 1
      logger?.error({ error, jobId: job.id }, 'CRM sync provider unavailable; job deferred.')
      continue
    }
    const payload: CrmLeadPayload = {
      organizationId: job.organization_id,
      studentId: job.student_id,
      fullName: job.full_name ?? 'Student',
      phone: job.phone ?? '',
      email: job.email,
      city: job.city,
      status: job.status ?? 'New',
      source: job.source ?? 'manual',
      preferredCourse: job.preferred_course,
      rejectionReason: job.rejection_reason,
      updatedAt: job.updated_at ? new Date(job.updated_at).toISOString() : new Date().toISOString(),
    }
    try {
      const result = await resolved.provider.pushLead(payload)
      await db.query(
        `UPDATE crm_sync_jobs SET status = 'success', attempts = attempts + 1,
           external_record_id = $2, response = $3, last_error = NULL, updated_at = now()
         WHERE id = $1`,
        [job.id, result.externalRecordId, JSON.stringify({ ...result.response, mock: result.mock })],
      )
      await db.query(
        `UPDATE external_integrations SET last_synced_at = now(), last_error = NULL, updated_at = now()
          WHERE id = $1`,
        [job.integration_id],
      )
      synced += 1
      if (result.mock) mock += 1
    } catch (error) {
      const attempts = Number(job.attempts) + 1
      const message = error instanceof Error ? error.message : 'CRM sync failed.'
      const delayMinutes = attempts >= MAX_ATTEMPTS ? 0 : Math.min(attempts * attempts * 5, 720)
      await db.query(
        `UPDATE crm_sync_jobs SET status = $2, attempts = $3, last_error = $4,
           next_attempt_at = CASE WHEN $5 = 0 THEN next_attempt_at ELSE now() + ($5::int * interval '1 minute') END,
           updated_at = now()
         WHERE id = $1`,
        [job.id, attempts >= MAX_ATTEMPTS ? 'failed' : 'pending', attempts, message, delayMinutes],
      )
      await db.query(
        `UPDATE external_integrations SET last_error = $2, updated_at = now() WHERE id = $1`,
        [job.integration_id, message],
      )
      failed += 1
      logger?.error({ error, jobId: job.id }, 'CRM sync job failed.')
    }
  }
  return { synced, failed, mock }
}
