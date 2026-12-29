import type { Pool } from 'pg'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { pool } from '../lib/clients.js'
import {
  ADMIN_ROLES,
  hasRole,
  parsePagination,
  requireOrganizationRole,
  requireSession,
  resolveOrganizationId,
} from '../lib/authz.js'
import { getOrganizationMetrics } from '../services/metrics.js'
import { scoreCounsellors, type ScoringWeights } from '../services/scoring.js'
import { generateHourlyReport, alignedInterval } from '../services/reports.js'
import { generateDailyReport } from '../services/dailyReports.js'
import { getRejectionReasonsReport } from '../services/reasonsReport.js'
import { getPerformanceDashboard } from '../services/performance.js'
import { parsePerformanceQuery, performanceCounsellorScope } from '../lib/performanceQuery.js'

function parseDate(value: unknown, fallback: Date): Date {
  if (typeof value !== 'string') return fallback
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? fallback : parsed
}

function defaultRange(query: Record<string, unknown>): { from: Date; to: Date } {
  const to = parseDate(query.to, new Date())
  const from = parseDate(query.from, new Date(to.getTime() - 7 * 24 * 3_600_000))
  return { from, to }
}

export async function registerAnalyticsRoutes(
  app: FastifyInstance,
  dependencies?: {
    db: Pool
    getDashboard: typeof getPerformanceDashboard
  },
): Promise<void> {
  app.get('/api/performance', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return

    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return

    const parsed = parsePerformanceQuery(request.query)
    if (!parsed.ok) {
      return reply.code(400).send({ error: parsed.error })
    }

    const isAdmin = hasRole(session, ADMIN_ROLES)
    const personalCounsellorId = performanceCounsellorScope(isAdmin, session.userId)

    try {
      const result = await (dependencies?.getDashboard ?? getPerformanceDashboard)(
        dependencies?.db ?? pool,
        organizationId,
        parsed.value,
        personalCounsellorId,
      )
      return reply.send(result)
    } catch (error) {
      if (error instanceof Error && error.message === 'Invalid performance date range.') {
        return reply.code(400).send({ error: error.message })
      }
      throw error
    }
  })

  app.get('/v1/reports/overview', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const query = request.query as Record<string, unknown>
    const { from, to } = defaultRange(query)
    if (to <= from) return reply.code(400).send({ error: 'The end of the range must be after the start.' })
    const metrics = await getOrganizationMetrics(pool, access.organizationId, from, to)
    return reply.send(metrics)
  })

  app.get('/v1/reports/leaderboard', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const settings = await pool.query<{ leaderboardVisibility: string; scoringWeights: ScoringWeights }>(
      `SELECT leaderboard_visibility AS "leaderboardVisibility", scoring_weights AS "scoringWeights"
         FROM organization_settings WHERE organization_id = $1`,
      [organizationId],
    )
    const visibility = settings.rows[0]?.leaderboardVisibility ?? 'admins'
    if (!hasRole(session, ADMIN_ROLES) && visibility !== 'all') {
      return reply.code(403).send({ error: 'The leaderboard is visible to administrators only.' })
    }
    const query = request.query as Record<string, unknown>
    const { from, to } = defaultRange(query)
    const metrics = await getOrganizationMetrics(pool, organizationId, from, to)
    const weights = (settings.rows[0]?.scoringWeights ?? undefined) as ScoringWeights | undefined
    const scored = scoreCounsellors(
      metrics.counsellors.map((row) => ({
        counsellorId: row.counsellorId,
        metrics: {
          callsAttempted: row.callsAttempted,
          callsConnected: row.callsConnected,
          qualifiedInterests: row.qualifiedLeads,
          followUpsCompleted: row.followUpsCompleted,
          followUpsPending: row.followUpsPending,
          appointments: row.appointments,
          admissions: row.admissions,
          accurateRecords: row.accurateRecords,
          auditedRecords: row.auditedRecords,
        },
      })),
      weights,
    )
    const byId = new Map(metrics.counsellors.map((row) => [row.counsellorId, row]))
    const leaderboard = scored.map((entry) => ({
      ...entry,
      name: byId.get(entry.counsellorId)?.name ?? 'Unknown',
      email: byId.get(entry.counsellorId)?.email ?? null,
      callsAttempted: byId.get(entry.counsellorId)?.callsAttempted ?? 0,
      callsConnected: byId.get(entry.counsellorId)?.callsConnected ?? 0,
      interestedStudents: byId.get(entry.counsellorId)?.interestedStudents ?? 0,
      followUpsCompleted: byId.get(entry.counsellorId)?.followUpsCompleted ?? 0,
      appointments: byId.get(entry.counsellorId)?.appointments ?? 0,
      admissions: byId.get(entry.counsellorId)?.admissions ?? 0,
    }))
    const visible = hasRole(session, ADMIN_ROLES) ? leaderboard : leaderboard.filter((entry) => entry.counsellorId === session.userId)
    return reply.send({
      from: metrics.from,
      to: metrics.to,
      weights: weights ?? null,
      leaderboard: visible,
      totals: metrics.totals,
    })
  })

  app.get('/v1/reports/me', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const query = request.query as Record<string, unknown>
    const { from, to } = defaultRange(query)
    const metrics = await getOrganizationMetrics(pool, organizationId, from, to, session.userId)
    return reply.send(metrics)
  })

  app.get('/v1/reports/trends', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const query = request.query as Record<string, unknown>
    const { from, to } = defaultRange(query)
    const calls = await pool.query(
      `SELECT to_char(date_trunc('day', created_at AT TIME ZONE $4), 'YYYY-MM-DD') AS day,
              count(*)::int AS attempted,
              count(*) FILTER (WHERE lower(outcome) NOT IN ('no_answer','missed','no conversation','busy','failed'))::int AS connected
         FROM voice_call_attempts
        WHERE organization_id = $1 AND created_at >= $2 AND created_at < $3
        GROUP BY 1 ORDER BY 1`,
      [access.organizationId, from, to, (await organizationTimezone(access.organizationId))],
    )
    const interests = await pool.query(
      `SELECT to_char(date_trunc('day', occurred_at AT TIME ZONE $4), 'YYYY-MM-DD') AS day,
              count(*) FILTER (WHERE lower(outcome) IN ('interested','callback requested'))::int AS interested,
              count(*) FILTER (WHERE lower(outcome) = 'not interested')::int AS "notInterested"
         FROM lead_interactions
        WHERE organization_id = $1 AND occurred_at >= $2 AND occurred_at < $3
        GROUP BY 1 ORDER BY 1`,
      [access.organizationId, from, to, (await organizationTimezone(access.organizationId))],
    )
    return reply.send({ calls: calls.rows, interests: interests.rows, from, to })
  })

  app.get('/v1/reports/hourly', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const result = await pool.query(
      `SELECT id, period_start AS "periodStart", period_end AS "periodEnd", metrics,
              generated_at AS "generatedAt"
         FROM hourly_performance_reports
        WHERE organization_id = $1 ORDER BY period_start DESC LIMIT $2 OFFSET $3`,
      [access.organizationId, limit, offset],
    )
    return reply.send({ reports: result.rows, limit, offset })
  })

  app.post('/v1/reports/hourly/run', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const settings = await pool.query<{ interval: number }>(
      `SELECT report_interval_minutes AS interval FROM organization_settings WHERE organization_id = $1`,
      [access.organizationId],
    )
    const interval = settings.rows[0]?.interval ?? 60
    const parsed = z.object({ lookBack: z.number().int().min(1).max(48).optional() }).safeParse(request.body ?? {})
    const { start, end } = alignedInterval(new Date(), interval, parsed.success ? parsed.data.lookBack ?? 1 : 1)
    const report = await generateHourlyReport(pool, access.organizationId, start, end)
    if (!report) return reply.send({ generated: false, reason: 'A report for this interval already exists.' })
    return reply.code(201).send({ generated: true, report })
  })

  app.get('/v1/reports/daily', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const datePattern = /^\d{4}-\d{2}-\d{2}$/
    const from = typeof query.from === 'string' && datePattern.test(query.from) ? query.from : null
    const to = typeof query.to === 'string' && datePattern.test(query.to) ? query.to : null
    const result = await pool.query(
      `SELECT id, to_char(report_date, 'YYYY-MM-DD') AS "reportDate", metrics,
              generated_at AS "generatedAt"
         FROM daily_performance_reports
        WHERE organization_id = $1
          AND ($2::date IS NULL OR report_date >= $2::date)
          AND ($3::date IS NULL OR report_date <= $3::date)
        ORDER BY report_date DESC LIMIT $4 OFFSET $5`,
      [access.organizationId, from, to, limit, offset],
    )
    return reply.send({ reports: result.rows, limit, offset })
  })

  app.post('/v1/reports/daily/run', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const parsed = z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }).safeParse(request.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: 'Choose a report date in YYYY-MM-DD format.' })
    const outcome = await generateDailyReport(pool, access.organizationId, parsed.data.date ?? null)
    if (!outcome) return reply.code(500).send({ error: 'The daily report could not be generated.' })
    return reply.code(outcome.created ? 201 : 200).send({ generated: outcome.created, report: outcome.report })
  })

  app.get('/v1/reports/reasons', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const query = request.query as Record<string, unknown>
    const to = parseDate(query.to, new Date())
    const from = parseDate(query.from, new Date(to.getTime() - 30 * 24 * 3_600_000))
    if (to <= from) return reply.code(400).send({ error: 'The end of the range must be after the start.' })
    const report = await getRejectionReasonsReport(pool, access.organizationId, from, to)
    return reply.send(report)
  })

  app.get('/v1/reports/review-queue', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const status = ['draft', 'reviewed', 'rejected'].includes(String(query.status))
      ? String(query.status)
      : 'draft'
    const studentId = typeof query.studentId === 'string' && z.string().uuid().safeParse(query.studentId).success
      ? query.studentId
      : null
    const result = await pool.query(
      `SELECT cs.id, cs.student_id AS "studentId", s.full_name AS "studentName", s.phone,
              cs.transcript_id AS "transcriptId", ct.status AS "transcriptStatus",
              ct.transcript, cs.summary, cs.interest_level AS "interestLevel",
              cs.budget_concern AS "budgetConcern", cs.admission_timeline AS "admissionTimeline",
              cs.follow_up_recommendation AS "followUpRecommendation",
              cs.rejection_reason AS "rejectionReason", cs.source,
              cs.review_status AS "reviewStatus", cs.review_note AS "reviewNote",
              cs.reviewed_by AS "reviewedBy", cs.reviewed_at AS "reviewedAt",
              cs.edit_count AS "editCount", cs.model, cs.created_at AS "createdAt",
              cs.updated_at AS "updatedAt"
         FROM call_summaries cs
         LEFT JOIN students s ON s.id = cs.student_id
         LEFT JOIN call_transcripts ct ON ct.id = cs.transcript_id
        WHERE cs.organization_id = $1 AND cs.review_status = $2
          AND ($3::uuid IS NULL OR cs.student_id = $3::uuid)
        ORDER BY cs.created_at DESC LIMIT $4 OFFSET $5`,
      [access.organizationId, status, studentId, limit, offset],
    )
    const counts = await pool.query<{ review_status: string; count: number }>(
      `SELECT review_status, count(*)::int AS count FROM call_summaries
        WHERE organization_id = $1 GROUP BY review_status`,
      [access.organizationId],
    )
    return reply.send({
      summaries: result.rows,
      counts: Object.fromEntries(counts.rows.map((row) => [row.review_status, Number(row.count)])),
      status,
      limit,
      offset,
    })
  })

  app.get('/v1/notifications', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    if (!session.organizationId) return reply.code(400).send({ error: 'No organization is linked to this account.' })
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const unreadOnly = query.unread === 'true'
    const result = await pool.query(
      `SELECT id, type, title, body, data, read_at AS "readAt", created_at AS "createdAt"
         FROM notifications
        WHERE organization_id = $1 AND (user_id = $2 OR user_id IS NULL)
          AND ($3 = false OR read_at IS NULL)
        ORDER BY created_at DESC LIMIT $4 OFFSET $5`,
      [session.organizationId, session.userId, unreadOnly, limit, offset],
    )
    const unread = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM notifications
        WHERE organization_id = $1 AND (user_id = $2 OR user_id IS NULL) AND read_at IS NULL`,
      [session.organizationId, session.userId],
    )
    return reply.send({ notifications: result.rows, unread: Number(unread.rows[0].count), limit, offset })
  })

  app.patch('/v1/notifications/:notificationId/read', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    if (!session.organizationId) return reply.code(400).send({ error: 'No organization is linked to this account.' })
    const notificationId = z.string().uuid().safeParse((request.params as { notificationId?: unknown }).notificationId)
    if (!notificationId.success) return reply.code(400).send({ error: 'Invalid notification id.' })
    const result = await pool.query(
      `UPDATE notifications SET read_at = now()
        WHERE id = $1 AND organization_id = $2 AND (user_id = $3 OR user_id IS NULL) RETURNING id`,
      [notificationId.data, session.organizationId, session.userId],
    )
    if (!result.rowCount) return reply.code(404).send({ error: 'Notification not found.' })
    return reply.send({ read: true })
  })

  app.post('/v1/notifications/read-all', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    if (!session.organizationId) return reply.code(400).send({ error: 'No organization is linked to this account.' })
    await pool.query(
      `UPDATE notifications SET read_at = now()
        WHERE organization_id = $1 AND (user_id = $2 OR user_id IS NULL) AND read_at IS NULL`,
      [session.organizationId, session.userId],
    )
    return reply.send({ read: true })
  })
}

async function organizationTimezone(organizationId: string): Promise<string> {
  const result = await pool.query<{ timezone: string }>(
    'SELECT timezone FROM organization_settings WHERE organization_id = $1',
    [organizationId],
  )
  return result.rows[0]?.timezone ?? 'Asia/Kolkata'
}
