import type { Pool, PoolClient } from 'pg'

export interface ReasonReportRow {
  reason: string
  count: number
  confirmed: number
  suggested: number
  share: number
}

export interface ReasonsReport {
  from: string
  to: string
  total: number
  confirmed: number
  suggested: number
  reasons: ReasonReportRow[]
}

/**
 * Aggregates not-interested reasons from structured summaries (AI suggestions
 * and counsellor-confirmed reviews). Students marked not interested without a
 * summary in the window are included as legacy fallback rows so no rejection
 * is dropped from the report.
 */
export async function getRejectionReasonsReport(
  db: Pool | PoolClient,
  organizationId: string,
  from: Date,
  to: Date,
): Promise<ReasonsReport> {
  const summaries = await db.query<{
    reason: string
    count: number
    confirmed: number
    suggested: number
  }>(
    `SELECT rejection_reason AS reason,
            count(*)::int AS count,
            count(*) FILTER (WHERE review_status = 'reviewed')::int AS confirmed,
            count(*) FILTER (WHERE review_status <> 'reviewed')::int AS suggested
       FROM call_summaries
      WHERE organization_id = $1 AND created_at >= $2 AND created_at < $3
        AND rejection_reason IS NOT NULL AND btrim(rejection_reason) <> ''
      GROUP BY rejection_reason`,
    [organizationId, from, to],
  )
  const legacy = await db.query<{ reason: string; count: number }>(
    `SELECT COALESCE(s.rejection_reason, 'Unspecified') AS reason, count(*)::int AS count
       FROM students s
      WHERE s.organization_id = $1 AND s.deleted_at IS NULL AND s.status = 'Not interested'
        AND s.updated_at >= $2 AND s.updated_at < $3
        AND NOT EXISTS (
          SELECT 1 FROM call_summaries cs
           WHERE cs.student_id = s.id AND cs.created_at >= $2 AND cs.created_at < $3
             AND cs.rejection_reason IS NOT NULL
        )
      GROUP BY 1`,
    [organizationId, from, to],
  )
  const merged = new Map<string, { count: number; confirmed: number; suggested: number }>()
  for (const row of summaries.rows) {
    merged.set(row.reason, {
      count: Number(row.count),
      confirmed: Number(row.confirmed),
      suggested: Number(row.suggested),
    })
  }
  for (const row of legacy.rows) {
    const current = merged.get(row.reason) ?? { count: 0, confirmed: 0, suggested: 0 }
    current.count += Number(row.count)
    merged.set(row.reason, current)
  }
  const total = Array.from(merged.values()).reduce((sum, item) => sum + item.count, 0)
  const confirmed = Array.from(merged.values()).reduce((sum, item) => sum + item.confirmed, 0)
  const suggested = Array.from(merged.values()).reduce((sum, item) => sum + item.suggested, 0)
  const reasons = Array.from(merged.entries())
    .map(([reason, item]) => ({
      reason,
      count: item.count,
      confirmed: item.confirmed,
      suggested: item.suggested,
      share: total > 0 ? Math.round((item.count / total) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason))
  return { from: from.toISOString(), to: to.toISOString(), total, confirmed, suggested, reasons }
}
