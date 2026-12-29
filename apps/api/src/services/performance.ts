import type { Pool } from 'pg'

export interface PerformanceFilters {
  startDate: string
  endDate: string
  counsellorId?: string
  campaignId?: string
}

const MISSED_OUTCOMES = ['no_answer', 'missed', 'no conversation', 'busy', 'failed', 'in_progress']

export async function getPerformanceDashboard(
  db: Pool,
  organizationId: string,
  filters: PerformanceFilters,
  personalCounsellorId?: string,
) {
  const start = new Date(`${filters.startDate}T00:00:00.000Z`)
  const end = new Date(`${filters.endDate}T00:00:00.000Z`)
  end.setUTCDate(end.getUTCDate() + 1)

  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end) {
    throw new Error('Invalid performance date range.')
  }

  const counsellorId = personalCounsellorId ?? filters.counsellorId ?? null
  const campaignId = filters.campaignId && filters.campaignId !== 'all'
    ? filters.campaignId
    : null

  const values = [organizationId, start, end, counsellorId, campaignId]

  const leadsResult = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count
       FROM students s
      WHERE s.organization_id = $1
        AND s.created_at >= $2 AND s.created_at < $3
        AND s.deleted_at IS NULL
        AND ($4::uuid IS NULL OR s.assigned_counselor_id = $4)
        AND ($5::uuid IS NULL OR EXISTS (
          SELECT 1 FROM campaign_students cs
           WHERE cs.organization_id = s.organization_id
             AND cs.student_id = s.id AND cs.campaign_id = $5
        ))`,
    values,
  )

  const callsResult = await db.query<{
    calls: number
    connected: number
  }>(
    `SELECT count(*)::int AS calls,
            count(*) FILTER (
              WHERE NOT (lower(COALESCE(c.outcome, '')) = ANY($6::text[]))
            )::int AS connected
       FROM voice_call_attempts c
      WHERE c.organization_id = $1
        AND c.created_at >= $2 AND c.created_at < $3
        AND ($4::uuid IS NULL OR c.counsellor_id = $4)
        AND ($5::text IS NULL OR c.campaign_id = $5)`,
    [...values, MISSED_OUTCOMES],
  )

  const interactionsResult = await db.query<{
    interested: number
    conversions: number
  }>(
    `SELECT
       count(*) FILTER (
         WHERE lower(COALESCE(i.outcome, '')) IN ('interested', 'callback requested')
       )::int AS interested,
       count(*) FILTER (
         WHERE lower(COALESCE(i.outcome, '')) IN ('admitted', 'converted')
       )::int AS conversions
       FROM lead_interactions i
       JOIN students s ON s.id = i.student_id
      WHERE i.organization_id = $1
        AND i.occurred_at >= $2 AND i.occurred_at < $3
        AND s.deleted_at IS NULL
        AND ($4::uuid IS NULL OR i.counsellor_id = $4)
        AND ($5::uuid IS NULL OR EXISTS (
          SELECT 1 FROM campaign_students cs
           WHERE cs.organization_id = i.organization_id
             AND cs.student_id = i.student_id AND cs.campaign_id = $5
        ))`,
    values,
  )

  const statusResult = await db.query<{ status: string; count: number }>(
    `SELECT s.status, count(*)::int AS count
       FROM students s
      WHERE s.organization_id = $1
        AND s.created_at >= $2 AND s.created_at < $3
        AND s.deleted_at IS NULL
        AND ($4::uuid IS NULL OR s.assigned_counselor_id = $4)
        AND ($5::uuid IS NULL OR EXISTS (
          SELECT 1 FROM campaign_students cs
           WHERE cs.organization_id = s.organization_id
             AND cs.student_id = s.id AND cs.campaign_id = $5
        ))
      GROUP BY s.status`,
    values,
  )

  const dailyResult = await db.query<{
    date: string
    calls: number
    connected: number
  }>(
    `SELECT to_char(date_trunc('day', c.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS date,
            count(*)::int AS calls,
            count(*) FILTER (
              WHERE NOT (lower(COALESCE(c.outcome, '')) = ANY($6::text[]))
            )::int AS connected
       FROM voice_call_attempts c
      WHERE c.organization_id = $1
        AND c.created_at >= $2 AND c.created_at < $3
        AND ($4::uuid IS NULL OR c.counsellor_id = $4)
        AND ($5::text IS NULL OR c.campaign_id = $5)
      GROUP BY 1 ORDER BY 1`,
    [...values, MISSED_OUTCOMES],
  )

  const counsellorResult = await db.query<{
    counsellorId: string
    counsellorName: string
    callsCompleted: number
    interestedLeads: number
    followUps: number
    admissions: number
    callMinutes: number
  }>(
    `SELECT u.id AS "counsellorId",
            u.full_name AS "counsellorName",
            COALESCE(c.calls, 0)::int AS "callsCompleted",
            COALESCE(i.interested, 0)::int AS "interestedLeads",
            COALESCE(f.followups, 0)::int AS "followUps",
            COALESCE(i.admissions, 0)::int AS admissions,
            COALESCE(c.minutes, 0)::int AS "callMinutes"
       FROM users u
       LEFT JOIN LATERAL (
         SELECT count(*) FILTER (WHERE ended_at IS NOT NULL) AS calls,
                 ceil(COALESCE(sum(duration_seconds) FILTER (WHERE ended_at IS NOT NULL), 0) / 60.0) AS minutes
           FROM voice_call_attempts
          WHERE organization_id = $1 AND counsellor_id = u.id
            AND created_at >= $2 AND created_at < $3
            AND ($5::uuid IS NULL OR campaign_id = $5::uuid::text)
       ) c ON true
       LEFT JOIN LATERAL (
         SELECT count(*) FILTER (
                  WHERE lower(COALESCE(outcome, '')) IN ('interested', 'callback requested')
                ) AS interested,
                count(*) FILTER (
                  WHERE lower(COALESCE(outcome, '')) IN ('admitted', 'converted')
                ) AS admissions
           FROM lead_interactions i
          WHERE i.organization_id = $1 AND i.counsellor_id = u.id
            AND i.occurred_at >= $2 AND i.occurred_at < $3
            AND ($5::uuid IS NULL OR EXISTS (
              SELECT 1 FROM campaign_students cs
               WHERE cs.organization_id = i.organization_id
                 AND cs.student_id = i.student_id AND cs.campaign_id = $5
            ))
       ) i ON true
       LEFT JOIN LATERAL (
         SELECT count(*) AS followups
           FROM follow_up_tasks
          WHERE organization_id = $1 AND counsellor_id = u.id
            AND due_at >= $2 AND due_at < $3
            AND status = 'completed'
            AND ($5::uuid IS NULL OR campaign_id = $5)
       ) f ON true
      WHERE u.organization_id = $1
        AND u.role IN ('counselor', 'admission_manager')
        AND ($4::uuid IS NULL OR u.id = $4)
      ORDER BY u.full_name`,
    values,
  )

  const campaignResult = await db.query<{
    campaignId: string
    campaignName: string
    leads: number
    conversions: number
    calls: number
  }>(
    `SELECT c.id AS "campaignId", c.name AS "campaignName",
            count(DISTINCT s.id)::int AS leads,
            count(DISTINCT s.id) FILTER (WHERE s.status = 'Admitted')::int AS conversions,
            (SELECT count(*)::int FROM voice_call_attempts v
              WHERE v.organization_id = c.organization_id
                AND v.campaign_id = c.id::text
                AND v.created_at >= $2 AND v.created_at < $3
                AND ($4::uuid IS NULL OR v.counsellor_id = $4)) AS calls
       FROM campaigns c
       LEFT JOIN campaign_students cs
         ON cs.campaign_id = c.id AND cs.organization_id = c.organization_id
       LEFT JOIN students s
         ON s.id = cs.student_id AND s.deleted_at IS NULL
        AND s.created_at >= $2 AND s.created_at < $3
        AND ($4::uuid IS NULL OR s.assigned_counselor_id = $4)
      WHERE c.organization_id = $1
        AND ($5::uuid IS NULL OR c.id = $5)
      GROUP BY c.id, c.name, c.organization_id
      ORDER BY c.name`,
    values,
  )

  const totalLeads = leadsResult.rows[0]?.count ?? 0
  const totalCalls = callsResult.rows[0]?.calls ?? 0
  const connectedCalls = callsResult.rows[0]?.connected ?? 0
  const interestedStudents = interactionsResult.rows[0]?.interested ?? 0
  const conversions = interactionsResult.rows[0]?.conversions ?? 0

  const statusCounts = new Map(statusResult.rows.map((row) => [row.status, row.count]))
  const statusDefinitions = [
    { key: 'connected', label: 'Connected', statuses: ['Contacted'] , color: '#22c55e' },
    { key: 'interested', label: 'Interested', statuses: ['Interested', 'Callback requested'], color: '#2563eb' },
    { key: 'pending', label: 'Pending', statuses: ['New', 'Eligible', 'Unresolved'], color: '#f59e0b' },
    { key: 'not_interested', label: 'Not Interested', statuses: ['Not interested', 'Opted out'], color: '#f97316' },
    { key: 'converted', label: 'Converted', statuses: ['Admitted'], color: '#8b5cf6' },
  ] as const

  const leadStatusBreakdown = statusDefinitions.map((item) => {
    const count = item.statuses.reduce((sum, status) => sum + (statusCounts.get(status) ?? 0), 0)
    return {
      key: item.key,
      label: item.label,
      count,
      percentage: totalLeads > 0 ? Math.round((count / totalLeads) * 100) : 0,
      color: item.color,
    }
  })

  const counsellorPerformance = counsellorResult.rows.map((row) => ({
    ...row,
    conversionRate: row.callsCompleted > 0
      ? Number(((row.admissions / row.callsCompleted) * 100).toFixed(1))
      : 0,
  }))

  const dailyCallsTrend = dailyResult.rows.map((row) => ({
    ...row,
    label: new Date(`${row.date}T00:00:00Z`).toLocaleDateString('en-US', {
      month: 'short', day: '2-digit', timeZone: 'UTC',
    }),
  }))

  const counsellors = await db.query<{ id: string; label: string }>(
    `SELECT id, full_name AS label FROM users
      WHERE organization_id = $1
        AND role IN ('counselor', 'admission_manager')
        AND ($2::uuid IS NULL OR id = $2)
      ORDER BY full_name`,
    [organizationId, counsellorId],
  )

  const campaigns = await db.query<{ id: string; label: string }>(
    `SELECT id, name AS label FROM campaigns
      WHERE organization_id = $1
        AND ($2::uuid IS NULL OR id = $2)
      ORDER BY name`,
    [organizationId, campaignId],
  )

  return {
    kpis: {
      totalLeads,
      totalCalls,
      connectedCalls,
      interestedStudents,
      conversions,
      totalLeadsDeltaPct: null,
      totalCallsDeltaPct: null,
      connectedCallsDeltaPct: null,
      interestedDeltaPct: null,
      conversionsDeltaPct: null,
    },
    dailyCallsTrend,
    leadStatusBreakdown,
    campaignPerformance: campaignResult.rows,
    counsellorPerformance,
    counsellors: counsellors.rows,
    campaigns: campaigns.rows,
    insights: [],
    lastUpdated: new Date().toISOString(),
  }
}
