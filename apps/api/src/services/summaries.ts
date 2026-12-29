import type { Pool, PoolClient } from 'pg'
import { ADMIN_ROLES, hasRole, type AuthSession } from '../lib/authz.js'

export interface SummaryRecord {
  id: string
  organizationId: string
  studentId: string | null
  transcriptId: string | null
  callAttemptId: string | null
  summary: string
  interestLevel: 'low' | 'medium' | 'high' | null
  detectedCollegeIds: string[]
  detectedCourseIds: string[]
  budgetConcern: boolean | null
  admissionTimeline: string | null
  followUpRecommendation: string | null
  rejectionReason: string | null
  source: 'ai' | 'manual'
  reviewStatus: 'draft' | 'reviewed' | 'rejected'
  reviewedBy: string | null
  reviewedAt: string | null
  reviewNote: string | null
  editCount: number
  updatedBy: string | null
  model: string | null
  createdAt: string
  updatedAt: string
}

export interface SummaryPatch {
  summary?: string
  interestLevel?: 'low' | 'medium' | 'high' | null
  budgetConcern?: boolean | null
  admissionTimeline?: string | null
  followUpRecommendation?: string | null
  rejectionReason?: string | null
  reviewStatus?: 'draft' | 'reviewed' | 'rejected'
  reviewNote?: string | null
}

export type SummaryUpdateResult =
  | { ok: true; summary: SummaryRecord }
  | { ok: false; status: 404 | 403; error: string }

interface SummaryDbRow {
  id: string
  organization_id: string
  student_id: string | null
  transcript_id: string | null
  call_attempt_id: string | null
  summary: string
  interest_level: 'low' | 'medium' | 'high' | null
  detected_college_ids: string[] | null
  detected_course_ids: string[] | null
  budget_concern: boolean | null
  admission_timeline: string | null
  follow_up_recommendation: string | null
  rejection_reason: string | null
  source: 'ai' | 'manual'
  review_status: 'draft' | 'reviewed' | 'rejected'
  reviewed_by: string | null
  reviewed_at: string | null
  review_note: string | null
  edit_count: number
  updated_by: string | null
  model: string | null
  created_at: string
  updated_at: string
  assigned_counselor_id?: string | null
}

function mapSummary(row: SummaryDbRow): SummaryRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    studentId: row.student_id,
    transcriptId: row.transcript_id,
    callAttemptId: row.call_attempt_id,
    summary: row.summary,
    interestLevel: row.interest_level,
    detectedCollegeIds: row.detected_college_ids ?? [],
    detectedCourseIds: row.detected_course_ids ?? [],
    budgetConcern: row.budget_concern,
    admissionTimeline: row.admission_timeline,
    followUpRecommendation: row.follow_up_recommendation,
    rejectionReason: row.rejection_reason,
    source: row.source,
    reviewStatus: row.review_status,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    reviewNote: row.review_note,
    editCount: row.edit_count ?? 0,
    updatedBy: row.updated_by,
    model: row.model,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/**
 * Applies a counsellor edit or review decision to an existing AI/manual call
 * summary. Admins and admission managers can edit any summary in the tenant;
 * counsellors can edit only summaries of students currently assigned to them.
 */
export async function updateCallSummary(
  db: Pool | PoolClient,
  input: {
    organizationId: string
    summaryId: string
    session: AuthSession
    patch: SummaryPatch
  },
): Promise<SummaryUpdateResult> {
  const found = await db.query<SummaryDbRow>(
    `SELECT cs.*, s.assigned_counselor_id
       FROM call_summaries cs
       LEFT JOIN students s ON s.id = cs.student_id
      WHERE cs.id = $1 AND cs.organization_id = $2`,
    [input.summaryId, input.organizationId],
  )
  const row = found.rows[0]
  if (!row) return { ok: false, status: 404, error: 'Summary not found.' }
  if (!hasRole(input.session, ADMIN_ROLES) && row.assigned_counselor_id !== input.session.userId) {
    return { ok: false, status: 403, error: 'This summary belongs to a student not assigned to you.' }
  }
  const patch = input.patch
  const next = {
    summary: patch.summary !== undefined ? patch.summary.trim() : row.summary,
    interestLevel: patch.interestLevel !== undefined ? patch.interestLevel : row.interest_level,
    budgetConcern: patch.budgetConcern !== undefined ? patch.budgetConcern : row.budget_concern,
    admissionTimeline: patch.admissionTimeline !== undefined ? patch.admissionTimeline : row.admission_timeline,
    followUpRecommendation: patch.followUpRecommendation !== undefined ? patch.followUpRecommendation : row.follow_up_recommendation,
    rejectionReason: patch.rejectionReason !== undefined ? patch.rejectionReason : row.rejection_reason,
    reviewStatus: patch.reviewStatus ?? row.review_status,
    reviewNote: patch.reviewNote !== undefined ? patch.reviewNote : row.review_note,
  }
  let reviewedBy = row.reviewed_by
  let reviewedAt = row.reviewed_at
  if (patch.reviewStatus !== undefined && patch.reviewStatus !== row.review_status) {
    if (patch.reviewStatus === 'reviewed' || patch.reviewStatus === 'rejected') {
      reviewedBy = input.session.userId
      reviewedAt = new Date().toISOString()
    } else {
      reviewedBy = null
      reviewedAt = null
    }
  }
  const updated = await db.query<SummaryDbRow>(
    `UPDATE call_summaries SET
       summary = $3, interest_level = $4, budget_concern = $5, admission_timeline = $6,
       follow_up_recommendation = $7, rejection_reason = $8, review_status = $9, review_note = $10,
       reviewed_by = $11, reviewed_at = $12, updated_by = $2, edit_count = edit_count + 1,
       updated_at = now()
     WHERE id = $1 AND organization_id = $13
     RETURNING *`,
    [
      input.summaryId, input.session.userId, next.summary, next.interestLevel, next.budgetConcern,
      next.admissionTimeline, next.followUpRecommendation, next.rejectionReason, next.reviewStatus,
      next.reviewNote, reviewedBy, reviewedAt, input.organizationId,
    ],
  )
  return { ok: true, summary: mapSummary(updated.rows[0]) }
}
