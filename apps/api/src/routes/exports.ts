import type { FastifyInstance, FastifyReply } from 'fastify'
import type { Pool } from 'pg'
import { z } from 'zod'
import { pool } from '../lib/clients.js'
import { ADMIN_ROLES, requireOrganizationRole, requireSession, resolveOrganizationId } from '../lib/authz.js'
import { writeAudit } from '../lib/audit.js'
import { toCsv } from '../lib/csv.js'
import { getOrganizationMetrics } from '../services/metrics.js'
import { normalizeStudentStatusFilter } from './students.js'

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

function parseCalendarDate(value: unknown): string | null {
  if (typeof value !== 'string' || !DATE_ONLY.test(value)) return null
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null
}

function csvAttachment(reply: FastifyReply, filename: string): void {
  reply
    .type('text/csv; charset=utf-8')
    .header('Content-Disposition', `attachment; filename="${filename}"`)
    .header('Cache-Control', 'no-store')
}

export interface ExportRouteDependencies {
  db?: Pool
  audit?: typeof writeAudit
  metrics?: typeof getOrganizationMetrics
}

export async function registerExportRoutes(
  app: FastifyInstance,
  dependencies: ExportRouteDependencies = {},
): Promise<void> {
  const db = dependencies.db ?? pool
  const audit = dependencies.audit ?? writeAudit
  const metrics = dependencies.metrics ?? getOrganizationMetrics
  /**
   * Server-side student export. Mirrors GET /v1/students filters, keeps
   * counsellors scoped to their own assigned students and caps at 50,000 rows.
   */
  app.get('/v1/students/export', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return

    const query = request.query as Record<string, unknown>
    const search = typeof query.q === 'string' ? query.q.trim() : ''
    const status = normalizeStudentStatusFilter(typeof query.status === 'string' ? query.status : 'all')
    const counsellorFilter = session.role === 'counselor'
      ? session.userId
      : (typeof query.counselorId === 'string' && query.counselorId ? query.counselorId : null)
    if (counsellorFilter && !z.string().uuid().safeParse(counsellorFilter).success) {
      return reply.code(400).send({ error: 'Counsellor filter must be a valid id.' })
    }
    const collegeId = typeof query.collegeId === 'string' && query.collegeId ? query.collegeId : null
    if (collegeId && !z.string().uuid().safeParse(collegeId).success) {
      return reply.code(400).send({ error: 'College filter must be a valid id.' })
    }
    const course = typeof query.course === 'string' && query.course.trim() && query.course !== 'all' ? query.course.trim() : null
    const city = typeof query.city === 'string' && query.city.trim() && query.city !== 'all' ? query.city.trim() : null
    let ids: string[] | null = null
    if (typeof query.ids === 'string' && query.ids.trim()) {
      const parsedIds = query.ids.split(',').map((value) => value.trim()).filter(Boolean)
      if (parsedIds.length === 0 || parsedIds.length > 500 || parsedIds.some((id) => !z.string().uuid().safeParse(id).success)) {
        return reply.code(400).send({ error: 'Selected student ids are invalid or exceed 500.' })
      }
      ids = parsedIds
    }

    const statusClause = `($3 = 'all'
      OR ($3 = '__not_answered__' AND s.call_status = 'no_answer'
          AND s.status NOT IN ('Interested', 'Callback requested', 'Not interested', 'Opted out', 'Admitted'))
      OR ($3 <> '__not_answered__' AND s.status = $3))`
    const result = await db.query<{
      id: string
      full_name: string
      phone: string
      email: string | null
      city: string | null
      status: string
      follow_up_status: string | null
      call_status: string | null
      preferred_course: string | null
      preferred_language: string | null
      source: string | null
      consent: boolean
      counsellor_name: string | null
      created_at: Date
      updated_at: Date
    }>(
      `SELECT s.id, s.full_name, s.phone, s.email, s.city, s.status,
              s.follow_up_status, s.call_status, s.preferred_course, s.preferred_language,
              s.source, s.consent, u.full_name AS counsellor_name, s.created_at, s.updated_at
         FROM students s
         LEFT JOIN users u ON u.id = s.assigned_counselor_id
        WHERE s.organization_id = $1 AND s.deleted_at IS NULL
          AND ($2 = '' OR s.full_name ILIKE '%' || $2 || '%' OR s.phone ILIKE '%' || $2 || '%')
          AND ${statusClause}
          AND ($4::uuid IS NULL OR s.assigned_counselor_id = $4::uuid)
          AND ($5::uuid IS NULL OR EXISTS (
                SELECT 1 FROM student_college_preferences p
                 WHERE p.student_id = s.id AND p.college_id = $5::uuid AND p.status = 'active'))
          AND ($6::uuid[] IS NULL OR s.id = ANY($6::uuid[]))
          AND ($7::text IS NULL OR s.preferred_course ILIKE $7)
          AND ($8::text IS NULL OR COALESCE(s.city, '') ILIKE $8)
        ORDER BY s.priority DESC, s.updated_at DESC
        LIMIT 50000`,
      [organizationId, search, status, counsellorFilter, collegeId, ids, course, city],
    )

    const csv = toCsv(
      [
        'Student ID', 'Full Name', 'Phone', 'Email', 'City', 'Status', 'Follow Up Status',
        'Call Status', 'Preferred Course', 'Preferred Language', 'Source', 'Consent',
        'Assigned Counsellor', 'Created At', 'Updated At',
      ],
      result.rows.map((row) => [
        row.id,
        row.full_name,
        row.phone,
        row.email,
        row.city,
        row.status,
        row.follow_up_status,
        row.call_status,
        row.preferred_course,
        row.preferred_language,
        row.source,
        row.consent ? 'yes' : 'no',
        row.counsellor_name,
        row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
        row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
      ]),
    )

    await audit(db, {
      organizationId,
      actorId: session.userId,
      action: 'students.exported',
      entityType: 'student',
      after: { rowCount: result.rows.length, filters: { q: search || null, status, counsellorId: counsellorFilter, collegeId, course, city, selectedIds: ids?.length ?? 0 } },
      ip: request.ip,
    })
    reply.header('X-Export-Row-Count', String(result.rows.length))
    csvAttachment(reply, `vilasat-students-${new Date().toISOString().slice(0, 10)}.csv`)
    return reply.send(csv)
  })

  /**
   * Server-side counsellor performance/report export for admins and managers.
   * Date bounds are inclusive calendar dates in UTC and default to the last
   * seven days (today and the previous six days).
   */
  app.get('/v1/reports/export', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const query = request.query as Record<string, unknown>
    if (query.format !== undefined && query.format !== 'csv') {
      return reply.code(400).send({ error: 'Only CSV export is supported.' })
    }
    const today = new Date().toISOString().slice(0, 10)
    const defaultFrom = new Date(Date.now() - 6 * 24 * 3_600_000).toISOString().slice(0, 10)
    const to = query.to === undefined ? today : parseCalendarDate(query.to)
    const from = query.from === undefined ? defaultFrom : parseCalendarDate(query.from)
    if (!from || !to) {
      return reply.code(400).send({ error: 'Report dates must be valid YYYY-MM-DD values.' })
    }
    const fromDate = new Date(`${from}T00:00:00.000Z`)
    const toExclusive = new Date(`${to}T00:00:00.000Z`)
    if (toExclusive < fromDate) {
      return reply.code(400).send({ error: 'The end date must be on or after the start date.' })
    }
    const toBoundary = new Date(toExclusive.getTime() + 24 * 3_600_000)
    if (!Number.isFinite(toBoundary.getTime())) {
      return reply.code(400).send({ error: 'Report dates are out of range.' })
    }

    const reportMetrics = await metrics(db, access.organizationId, fromDate, toBoundary)
    const rows = reportMetrics.counsellors.map((row) => [
      row.name,
      row.email,
      row.active ? 'yes' : 'no',
      row.callsAttempted,
      row.callsConnected,
      row.missedCalls,
      row.interestedStudents,
      row.notInterestedStudents,
      row.followUpsCompleted,
      row.followUpsPending,
      row.appointments,
      row.admissions,
      row.minutesUsed,
    ])
    rows.push([
      'TOTAL',
      '',
      '',
      reportMetrics.totals.callsAttempted,
      reportMetrics.totals.callsConnected,
      reportMetrics.totals.missedCalls,
      reportMetrics.totals.interestedStudents,
      reportMetrics.totals.notInterestedStudents,
      reportMetrics.totals.followUpsCompleted,
      reportMetrics.totals.followUpsPending,
      reportMetrics.totals.appointments,
      reportMetrics.totals.admissions,
      reportMetrics.totals.minutesUsed,
    ])
    const csv = toCsv(
      [
        'Counsellor', 'Email', 'Active', 'Calls Attempted', 'Calls Connected', 'Missed Calls',
        'Interested Students', 'Not Interested Students', 'Follow Ups Completed',
        'Follow Ups Pending', 'Appointments', 'Admissions', 'Minutes Used',
      ],
      rows,
    )

    await audit(db, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'reports.exported',
      entityType: 'report',
      after: { from, to, rowCount: reportMetrics.counsellors.length },
      ip: request.ip,
    })
    reply.header('X-Export-Row-Count', String(reportMetrics.counsellors.length))
    csvAttachment(reply, `vilasat-performance-${from}_to_${to}.csv`)
    return reply.send(csv)
  })
}
