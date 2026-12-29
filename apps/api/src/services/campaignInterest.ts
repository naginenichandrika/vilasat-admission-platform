import type { Pool, PoolClient } from 'pg'

export type CampaignInterestStatus = 'unknown' | 'interested' | 'not_interested' | 'callback_requested'
export type CampaignInterestLevel = 'unknown' | 'low' | 'medium' | 'high'

export interface CampaignInterestRecord {
  campaignId: string
  studentId: string
  interestStatus: CampaignInterestStatus
  interestLevel: CampaignInterestLevel
  notes: string | null
  updatedAt: string
  updatedBy: string | null
}

export interface CampaignInterestSummary {
  campaignId: string
  total: number
  interested: number
  notInterested: number
  callbackRequested: number
  unknown: number
  byStatus: Record<CampaignInterestStatus, number>
  byLevel: Record<CampaignInterestLevel, number>
}

const STATUS_OUTCOME: Record<CampaignInterestStatus, string> = {
  interested: 'Interested',
  not_interested: 'Not interested',
  callback_requested: 'Callback requested',
  unknown: 'Interest updated',
}

/**
 * Maps a free-form call outcome to the campaign-wise interest dimension.
 * Unanswered outcomes leave the campaign interest untouched (`unknown`).
 */
export function interestFromOutcome(outcome: string): {
  status: CampaignInterestStatus
  level: CampaignInterestLevel
} {
  const lower = outcome.trim().toLowerCase()
  if (['no_answer', 'no answer', 'missed', 'no conversation', 'busy', 'failed'].includes(lower)) {
    return { status: 'unknown', level: 'unknown' }
  }
  if (lower.includes('not interested')) return { status: 'not_interested', level: 'low' }
  if (lower.includes('callback')) return { status: 'callback_requested', level: 'medium' }
  if (lower.includes('interested')) return { status: 'interested', level: 'high' }
  return { status: 'unknown', level: 'unknown' }
}

export function defaultInterestLevel(status: CampaignInterestStatus): CampaignInterestLevel {
  switch (status) {
    case 'interested': return 'high'
    case 'callback_requested': return 'medium'
    case 'not_interested': return 'low'
    default: return 'unknown'
  }
}

export interface SetCampaignInterestInput {
  organizationId: string
  campaignId: string
  studentId: string
  status: CampaignInterestStatus
  level?: CampaignInterestLevel
  notes?: string | null
  actorId: string
  outcomeLabel?: string
  recordInteraction?: boolean
  occurredAt?: Date | null
}

/**
 * Upserts the student's interest for one campaign and (optionally) appends a
 * campaign-linked status interaction. Returns null when the campaign or the
 * student does not belong to the organization.
 */
export async function setCampaignInterest(
  db: Pool | PoolClient,
  input: SetCampaignInterestInput,
): Promise<CampaignInterestRecord | null> {
  const campaign = await db.query(
    'SELECT 1 FROM campaigns WHERE id = $1 AND organization_id = $2',
    [input.campaignId, input.organizationId],
  )
  if (!campaign.rowCount) return null
  const student = await db.query(
    'SELECT 1 FROM students WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL',
    [input.studentId, input.organizationId],
  )
  if (!student.rowCount) return null
  const level = input.level ?? defaultInterestLevel(input.status)
  const result = await db.query<{
    campaign_id: string
    student_id: string
    interest_status: CampaignInterestStatus
    interest_level: CampaignInterestLevel
    interest_notes: string | null
    interest_updated_at: string
    interest_updated_by: string | null
  }>(
    `INSERT INTO campaign_students (organization_id, campaign_id, student_id, added_by,
       interest_status, interest_level, interest_notes, interest_updated_at, interest_updated_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,now(),$4)
     ON CONFLICT (campaign_id, student_id) DO UPDATE SET
       interest_status = EXCLUDED.interest_status,
       interest_level = EXCLUDED.interest_level,
       interest_notes = COALESCE(EXCLUDED.interest_notes, campaign_students.interest_notes),
       interest_updated_at = now(),
       interest_updated_by = EXCLUDED.interest_updated_by
     RETURNING campaign_id, student_id, interest_status, interest_level, interest_notes,
               interest_updated_at, interest_updated_by`,
    [input.organizationId, input.campaignId, input.studentId, input.actorId, input.status, level, input.notes ?? null],
  )
  if (input.recordInteraction !== false) {
    await db.query(
      `INSERT INTO lead_interactions (organization_id, student_id, counsellor_id, kind, outcome, notes,
         occurred_at, campaign_id)
       VALUES ($1,$2,$3,'status_change',$4,$5,COALESCE($6::timestamptz, now()),$7)`,
      [
        input.organizationId,
        input.studentId,
        input.actorId,
        input.outcomeLabel ?? STATUS_OUTCOME[input.status],
        input.notes ?? null,
        input.occurredAt ?? null,
        input.campaignId,
      ],
    )
  }
  const row = result.rows[0]
  return {
    campaignId: row.campaign_id,
    studentId: row.student_id,
    interestStatus: row.interest_status,
    interestLevel: row.interest_level,
    notes: row.interest_notes,
    updatedAt: row.interest_updated_at,
    updatedBy: row.interest_updated_by,
  }
}

/**
 * Applies the campaign-wise interest implied by a call outcome. Only valid
 * outcomes change the stored interest; unanswered calls leave it untouched.
 */
export async function upsertCampaignInterestFromOutcome(
  db: Pool | PoolClient,
  input: {
    organizationId: string
    campaignId: string
    studentId: string
    outcome: string
    notes?: string | null
    actorId: string
    occurredAt?: Date | null
  },
): Promise<CampaignInterestRecord | null> {
  const mapped = interestFromOutcome(input.outcome)
  if (mapped.status === 'unknown') return null
  return setCampaignInterest(db, {
    organizationId: input.organizationId,
    campaignId: input.campaignId,
    studentId: input.studentId,
    status: mapped.status,
    level: mapped.level,
    notes: input.notes ?? null,
    actorId: input.actorId,
    outcomeLabel: input.outcome.trim(),
    recordInteraction: false,
    occurredAt: input.occurredAt ?? null,
  })
}

/** Aggregates campaign-wise interest for the campaign dashboard. */
export async function getCampaignInterestSummary(
  db: Pool | PoolClient,
  organizationId: string,
  campaignId: string,
): Promise<CampaignInterestSummary> {
  const result = await db.query<{
    interest_status: CampaignInterestStatus
    interest_level: CampaignInterestLevel
    count: number
  }>(
    `SELECT cs.interest_status, cs.interest_level, count(*)::int AS count
       FROM campaign_students cs
       JOIN students s ON s.id = cs.student_id AND s.deleted_at IS NULL
      WHERE cs.campaign_id = $1 AND cs.organization_id = $2
      GROUP BY cs.interest_status, cs.interest_level`,
    [campaignId, organizationId],
  )
  const byStatus: Record<CampaignInterestStatus, number> = {
    unknown: 0, interested: 0, not_interested: 0, callback_requested: 0,
  }
  const byLevel: Record<CampaignInterestLevel, number> = {
    unknown: 0, low: 0, medium: 0, high: 0,
  }
  let total = 0
  for (const row of result.rows) {
    const count = Number(row.count)
    total += count
    byStatus[row.interest_status] = (byStatus[row.interest_status] ?? 0) + count
    byLevel[row.interest_level] = (byLevel[row.interest_level] ?? 0) + count
  }
  return {
    campaignId,
    total,
    interested: byStatus.interested,
    notInterested: byStatus.not_interested,
    callbackRequested: byStatus.callback_requested,
    unknown: byStatus.unknown,
    byStatus,
    byLevel,
  }
}
