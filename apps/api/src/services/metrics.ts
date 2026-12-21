import type { Pool } from 'pg'
import type { CounsellorMetrics } from './scoring.js'

export interface CounsellorMetricsRow extends CounsellorMetrics {
  counsellorId: string
  name: string
  email: string
  active: boolean
  missedCalls: number
  interestedStudents: number
  notInterestedStudents: number
  qualifiedLeads: number
  minutesUsed: number
}

export interface MetricsTotals {
  callsAttempted: number
  callsConnected: number
  missedCalls: number
  interestedStudents: number
  notInterestedStudents: number
  followUpsCompleted: number
  followUpsPending: number
  appointments: number
  qualifiedLeads: number
  admissions: number
  minutesUsed: number
}

export interface MetricsResult {
  from: string
  to: string
  totals: MetricsTotals
  counsellors: CounsellorMetricsRow[]
}

const MISSED_OUTCOMES = "('no_answer', 'missed', 'no conversation', 'busy', 'failed')"

/**
 * Aggregates operational metrics from normalized tables. Appointments and
 * admissions are read from interactions/student status, not browser state.
 */
export async function getOrganizationMetrics(
  pool: Pool,
  organizationId: string,
  from: Date,
  to: Date,
  counsellorId?: string,
): Promise<MetricsResult> {
  const filter = counsellorId ? 'AND c.counsellor_id = $4' : ''
  const values: Array<string | Date> = [organizationId, from, to]
  if (counsellorId) values.push(counsellorId)

  const calls = await pool.query<{
    counsellorId: string | null
    attempted: string
    connected: string
    missed: string
    seconds: string
  }>(
    `SELECT c.counsellor_id AS "counsellorId",
            count(*)::text AS attempted,
            count(*) FILTER (WHERE lower(c.outcome) NOT IN ${MISSED_OUTCOMES})::text AS connected,
            count(*) FILTER (WHERE lower(c.outcome) IN ${MISSED_OUTCOMES})::text AS missed,
            COALESCE(sum(c.duration_seconds), 0)::text AS seconds
       FROM voice_call_attempts c
      WHERE c.organization_id = $1 AND c.created_at >= $2 AND c.created_at < $3 ${filter}
      GROUP BY c.counsellor_id`,
    values,
  )

  const filterInteraction = counsellorId ? 'AND i.counsellor_id = $4' : ''
  const interactions = await pool.query<{
    counsellorId: string | null
    interested: string
    notInterested: string
    appointments: string
  }>(
    `SELECT i.counsellor_id AS "counsellorId",
            count(*) FILTER (WHERE lower(i.outcome) IN ('interested', 'callback requested'))::text AS interested,
            count(*) FILTER (WHERE lower(i.outcome) = 'not interested')::text AS "notInterested",
            count(*) FILTER (WHERE i.kind = 'appointment')::text AS appointments
       FROM lead_interactions i
      WHERE i.organization_id = $1 AND i.occurred_at >= $2 AND i.occurred_at < $3 ${filterInteraction}
      GROUP BY i.counsellor_id`,
    values,
  )

  const filterFollow = counsellorId ? 'AND f.counsellor_id = $4' : ''
  const followUps = await pool.query<{
    counsellorId: string | null
    completed: string
    pending: string
  }>(
    `SELECT f.counsellor_id AS "counsellorId",
            count(*) FILTER (WHERE f.status = 'completed')::text AS completed,
            count(*) FILTER (WHERE f.status IN ('pending', 'missed'))::text AS pending
       FROM follow_up_tasks f
      WHERE f.organization_id = $1 AND f.due_at >= $2 AND f.due_at < $3 ${filterFollow}
      GROUP BY f.counsellor_id`,
    values,
  )

  const filterAdmission = counsellorId
    ? 'AND s.assigned_counselor_id = $2'
    : ''

  const admissionValues = counsellorId
    ? [organizationId, counsellorId]
    : [organizationId]

  const admissions = await pool.query<{ counsellorId: string | null; admissions: string }>(
    `SELECT s.assigned_counselor_id AS "counsellorId", count(*)::text AS admissions
       FROM students s
      WHERE s.organization_id = $1 AND s.status = 'Admitted' AND s.deleted_at IS NULL ${filterAdmission}
      GROUP BY s.assigned_counselor_id`,
    admissionValues,
  )
  const team = await pool.query<{ id: string; name: string; email: string; active: boolean }>(
    `SELECT id, full_name AS name, email, active
       FROM users
      WHERE organization_id = $1 AND role IN ('counselor', 'admission_manager')
      ORDER BY full_name`,
    [organizationId],
  )

  const byId = <T extends { counsellorId: string | null }>(rows: T[], id: string) =>
    rows.find((row) => row.counsellorId === id)

  let totals: MetricsTotals = {
    callsAttempted: 0, callsConnected: 0, missedCalls: 0, interestedStudents: 0,
    notInterestedStudents: 0, followUpsCompleted: 0, followUpsPending: 0,
    appointments: 0, qualifiedLeads: 0, admissions: 0, minutesUsed: 0,
  }

  const counsellors: CounsellorMetricsRow[] = team.rows.map((member) => {
    const call = byId(calls.rows, member.id)
    const interaction = byId(interactions.rows, member.id)
    const follow = byId(followUps.rows, member.id)
    const admission = byId(admissions.rows, member.id)
    const row: CounsellorMetricsRow = {
      counsellorId: member.id,
      name: member.name,
      email: member.email,
      active: member.active,
      qualifiedInterests: Number(interaction?.interested ?? 0),
      callsAttempted: Number(call?.attempted ?? 0),
      callsConnected: Number(call?.connected ?? 0),
      missedCalls: Number(call?.missed ?? 0),
      interestedStudents: Number(interaction?.interested ?? 0),
      notInterestedStudents: Number(interaction?.notInterested ?? 0),
      followUpsCompleted: Number(follow?.completed ?? 0),
      followUpsPending: Number(follow?.pending ?? 0),
      appointments: Number(interaction?.appointments ?? 0),
      admissions: Number(admission?.admissions ?? 0),
      qualifiedLeads: Number(interaction?.interested ?? 0),
      accurateRecords: 0,
      auditedRecords: 0,
      minutesUsed: Math.ceil(Number(call?.seconds ?? 0) / 60),
    }
    totals = {
      callsAttempted: totals.callsAttempted + row.callsAttempted,
      callsConnected: totals.callsConnected + row.callsConnected,
      missedCalls: totals.missedCalls + row.missedCalls,
      interestedStudents: totals.interestedStudents + row.interestedStudents,
      notInterestedStudents: totals.notInterestedStudents + row.notInterestedStudents,
      followUpsCompleted: totals.followUpsCompleted + row.followUpsCompleted,
      followUpsPending: totals.followUpsPending + row.followUpsPending,
      appointments: totals.appointments + row.appointments,
      qualifiedLeads: totals.qualifiedLeads + row.qualifiedLeads,
      admissions: totals.admissions + row.admissions,
      minutesUsed: totals.minutesUsed + row.minutesUsed,
    }
    return row
  })

  return { from: from.toISOString(), to: to.toISOString(), totals, counsellors }
}
