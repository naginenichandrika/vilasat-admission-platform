import type { Pool } from 'pg'
import { getOrganizationMetrics } from './metrics.js'

export interface HourlyReport {
  id: string
  periodStart: string
  periodEnd: string
  metrics: Record<string, number>
}

function summary(metrics: Record<string, number>): { title: string; body: string } {
  return {
    title: 'Hourly performance update',
    body: `Calls attempted: ${metrics.callsAttempted}. Connected: ${metrics.callsConnected}. `
      + `Interested students: ${metrics.interestedStudents}. `
      + `Follow-ups completed: ${metrics.followUpsCompleted}. Pending: ${metrics.followUpsPending}.`,
  }
}

/**
 * Generates one report per aligned interval. The unique constraint on
 * (organization_id, period_start, period_end) makes repeated scheduler runs
 * idempotent, so two workers cannot create duplicate hourly reports.
 */
export async function generateHourlyReport(
  pool: Pool,
  organizationId: string,
  periodStart: Date,
  periodEnd: Date,
): Promise<HourlyReport | null> {
  const metrics = await getOrganizationMetrics(pool, organizationId, periodStart, periodEnd)
  const numeric = metrics.totals as unknown as Record<string, number>
  const inserted = await pool.query<{ id: string; generated_at: Date }>(
    `INSERT INTO hourly_performance_reports (organization_id, period_start, period_end, metrics)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (organization_id, period_start, period_end) DO NOTHING
     RETURNING id, generated_at`,
    [organizationId, periodStart, periodEnd, JSON.stringify(metrics.totals)],
  )
  if (!inserted.rowCount) return null
  const { title, body } = summary(numeric)
  await pool.query(
    `INSERT INTO notifications (organization_id, user_id, type, title, body, data)
     SELECT $1, u.id, 'hourly_report', $2, $3, $4
       FROM users u
      WHERE u.organization_id = $1 AND u.role IN ('owner', 'admin', 'admission_manager') AND u.active`,
    [
      organizationId,
      title,
      body,
      JSON.stringify({ reportId: inserted.rows[0].id, periodStart, periodEnd, metrics: metrics.totals }),
    ],
  )
  return {
    id: inserted.rows[0].id,
    periodStart: periodStart.toISOString(),
    periodEnd: periodEnd.toISOString(),
    metrics: numeric,
  }
}

export function alignedInterval(now: Date, intervalMinutes: number, lookBack = 1): { start: Date; end: Date } {
  const intervalMs = intervalMinutes * 60_000
  const end = new Date(Math.floor(now.getTime() / intervalMs) * intervalMs - (lookBack - 1) * intervalMs)
  const start = new Date(end.getTime() - intervalMs)
  return { start, end }
}
