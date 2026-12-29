import type { Pool } from 'pg'
import { getOrganizationMetrics } from './metrics.js'
import { notifyOrganizationRoles, type Queryable } from './notifications.js'

export interface DailyReport {
  id: string
  organizationId: string
  reportDate: string
  metrics: Record<string, unknown>
  generatedAt: string
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

async function organizationLocalDate(db: Queryable, organizationId: string): Promise<{ date: string; timezone: string }> {
  const result = await db.query<{ date: string; timezone: string }>(
    `SELECT to_char((now() AT TIME ZONE COALESCE(os.timezone, 'Asia/Kolkata'))::date, 'YYYY-MM-DD') AS date,
            COALESCE(os.timezone, 'Asia/Kolkata') AS timezone
       FROM (SELECT 1) base
       LEFT JOIN organization_settings os ON os.organization_id = $1`,
    [organizationId],
  )
  return result.rows[0]
}

/**
 * Generates (idempotently) the daily performance report for an organization
 * and local calendar date (YYYY-MM-DD). Metrics are computed for the local
 * day boundaries in the organization's timezone. A single `daily_report`
 * in-app notification is sent per admin/manager when the report is new.
 */
export async function generateDailyReport(
  db: Pool,
  organizationId: string,
  reportDate?: string | null,
): Promise<{ report: DailyReport; created: boolean } | null> {
  const local = await organizationLocalDate(db, organizationId)
  const date = reportDate ?? local.date
  if (!DATE_PATTERN.test(date)) throw new Error('Report date must use YYYY-MM-DD.')
  const bounds = await db.query<{ start: Date; end: Date }>(
    `SELECT (($1::date)::timestamp AT TIME ZONE $2::text) AS start,
            ((($1::date + 1)::timestamp) AT TIME ZONE $2::text) AS "end"`,
    [date, local.timezone],
  )
  const start = bounds.rows[0].start
  const end = bounds.rows[0].end
  const metrics = await getOrganizationMetrics(db, organizationId, start, end)
  const document = {
    date,
    timezone: local.timezone,
    from: metrics.from,
    to: metrics.to,
    totals: metrics.totals,
    counsellors: metrics.counsellors.map((row) => ({
      counsellorId: row.counsellorId,
      name: row.name,
      active: row.active,
      callsAttempted: row.callsAttempted,
      callsConnected: row.callsConnected,
      interestedStudents: row.interestedStudents,
      followUpsCompleted: row.followUpsCompleted,
      followUpsPending: row.followUpsPending,
      appointments: row.appointments,
      admissions: row.admissions,
      minutesUsed: row.minutesUsed,
    })),
  }
  const inserted = await db.query<{ id: string; generated_at: string }>(
    `INSERT INTO daily_performance_reports (organization_id, report_date, metrics)
     VALUES ($1, $2::date, $3)
     ON CONFLICT (organization_id, report_date) DO NOTHING
     RETURNING id, generated_at`,
    [organizationId, date, JSON.stringify(document)],
  )
  if (inserted.rowCount) {
    const totals = metrics.totals
    await notifyOrganizationRoles(db, {
      organizationId,
      roles: ['owner', 'admin', 'admission_manager'],
      type: 'daily_report',
      title: `Daily performance report — ${date}`,
      body: `Calls attempted: ${totals.callsAttempted}. Connected: ${totals.callsConnected}. `
        + `Interested students: ${totals.interestedStudents}. Follow-ups completed: ${totals.followUpsCompleted} `
        + `(pending ${totals.followUpsPending}). Appointments: ${totals.appointments}. Admissions: ${totals.admissions}.`,
      data: { reportId: inserted.rows[0].id, reportDate: date, metrics: totals },
    })
    return {
      report: {
        id: inserted.rows[0].id,
        organizationId,
        reportDate: date,
        metrics: document as unknown as Record<string, unknown>,
        generatedAt: inserted.rows[0].generated_at,
      },
      created: true,
    }
  }
  const existing = await db.query<{ id: string; report_date: string; metrics: Record<string, unknown>; generated_at: string }>(
    `SELECT id, to_char(report_date, 'YYYY-MM-DD') AS report_date, metrics, generated_at
       FROM daily_performance_reports WHERE organization_id = $1 AND report_date = $2::date`,
    [organizationId, date],
  )
  const row = existing.rows[0]
  return {
    report: {
      id: row.id,
      organizationId,
      reportDate: row.report_date,
      metrics: row.metrics,
      generatedAt: row.generated_at,
    },
    created: false,
  }
}

/** Scheduler helper: ensures yesterday's daily report exists per organization. */
export async function generateScheduledDailyReports(db: Pool): Promise<number> {
  const organizations = await db.query<{ organization_id: string; report_date: string }>(
    `SELECT os.organization_id,
            to_char(((now() AT TIME ZONE os.timezone)::date - 1), 'YYYY-MM-DD') AS report_date
       FROM organization_settings os
       JOIN organizations o ON o.id = os.organization_id
      WHERE os.daily_report_enabled = true AND o.status = 'active'`,
  )
  let created = 0
  for (const row of organizations.rows) {
    const result = await generateDailyReport(db, row.organization_id, row.report_date)
    if (result?.created) created += 1
  }
  return created
}
