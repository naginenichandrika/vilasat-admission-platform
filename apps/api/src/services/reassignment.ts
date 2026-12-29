import type { Pool, PoolClient } from 'pg'
import { writeAudit } from '../lib/audit.js'
import { pickBestCounsellor } from './assignment.js'
import { assignCounsellor } from './studentAssignment.js'
import { notifyOrganizationRoles, notifyUsers } from './notifications.js'

export type AutoReassignmentMode = 'off' | 'approval_required' | 'automatic'

export interface ReassignmentSettings {
  mode: AutoReassignmentMode
  afterFollowUps: number
}

export interface ReassignmentRequestRow {
  id: string
  organizationId: string
  studentId: string
  studentName?: string
  fromCounsellorId: string | null
  fromCounsellorName?: string | null
  toCounsellorId: string
  toCounsellorName?: string | null
  status: 'pending' | 'approved' | 'rejected' | 'applied' | 'cancelled'
  triggerReason: string
  selectionReason: string | null
  followUpCount: number
  requestedBy: string | null
  decidedBy: string | null
  decidedAt: string | null
  decisionNote: string | null
  appliedAt: string | null
  createdAt: string
  updatedAt: string
}

/**
 * Students in these statuses are still open leads that never converted to an
 * interested/callback/admitted outcome. Completed follow-ups are counted since
 * the current assignment started.
 */
const REASSIGNABLE_STATUSES = ['New', 'Eligible', 'Contacted', 'Unresolved']

const REQUEST_COLUMNS = `r.id, r.organization_id, r.student_id, s.full_name AS student_name,
  r.from_counsellor_id, fu.full_name AS from_counsellor_name, r.to_counsellor_id, tu.full_name AS to_counsellor_name,
  r.status, r.trigger_reason, r.selection_reason, r.follow_up_count, r.requested_by, r.decided_by,
  r.decided_at, r.decision_note, r.applied_at, r.created_at, r.updated_at`

interface ReassignmentDbRow {
  id: string
  organization_id: string
  student_id: string
  student_name?: string
  from_counsellor_id: string | null
  from_counsellor_name?: string | null
  to_counsellor_id: string
  to_counsellor_name?: string | null
  status: ReassignmentRequestRow['status']
  trigger_reason: string
  selection_reason: string | null
  follow_up_count: number
  requested_by: string | null
  decided_by: string | null
  decided_at: string | null
  decision_note: string | null
  applied_at: string | null
  created_at: string
  updated_at: string
}

function mapRequest(row: ReassignmentDbRow): ReassignmentRequestRow {
  return {
    id: row.id,
    organizationId: row.organization_id,
    studentId: row.student_id,
    studentName: row.student_name,
    fromCounsellorId: row.from_counsellor_id,
    fromCounsellorName: row.from_counsellor_name ?? null,
    toCounsellorId: row.to_counsellor_id,
    toCounsellorName: row.to_counsellor_name ?? null,
    status: row.status,
    triggerReason: row.trigger_reason,
    selectionReason: row.selection_reason,
    followUpCount: row.follow_up_count,
    requestedBy: row.requested_by,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
    decisionNote: row.decision_note,
    appliedAt: row.applied_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function getReassignmentSettings(
  db: Pool | PoolClient,
  organizationId: string,
): Promise<ReassignmentSettings> {
  const result = await db.query<{ auto_reassignment_mode: AutoReassignmentMode; auto_reassignment_after_followups: number }>(
    `SELECT auto_reassignment_mode, auto_reassignment_after_followups
       FROM organization_settings WHERE organization_id = $1`,
    [organizationId],
  )
  const row = result.rows[0]
  return {
    mode: row?.auto_reassignment_mode ?? 'off',
    afterFollowUps: row?.auto_reassignment_after_followups ?? 2,
  }
}

async function completedFollowUpsSinceAssignment(
  db: Pool | PoolClient,
  organizationId: string,
  studentId: string,
): Promise<{ activeCounsellorId: string | null; followUps: number }> {
  const assignment = await db.query<{ counsellor_id: string; assigned_at: string }>(
    `SELECT counsellor_id, assigned_at FROM counsellor_assignments
      WHERE organization_id = $1 AND student_id = $2 AND active = true
      ORDER BY assigned_at DESC LIMIT 1`,
    [organizationId, studentId],
  )
  const active = assignment.rows[0]
  if (!active) return { activeCounsellorId: null, followUps: 0 }
  const completed = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM follow_up_tasks
      WHERE organization_id = $1 AND student_id = $2 AND status = 'completed'
        AND completed_at IS NOT NULL AND completed_at >= $3::timestamptz`,
    [organizationId, studentId, active.assigned_at],
  )
  return { activeCounsellorId: active.counsellor_id, followUps: Number(completed.rows[0]?.count ?? 0) }
}

/**
 * Evaluates one student for automatic reassignment if their counsellor has
 * completed the configured number of follow-ups without the lead converting.
 *
 * - `approval_required`: creates one pending request (unique per student) and
 *   notifies admins/owners, who can approve or reject it.
 * - `automatic`: reassigns immediately to the next best counsellor (excluding
 *   the current one) and stores an applied request record for history.
 */
export async function evaluateAutoReassignment(
  db: Pool,
  input: { organizationId: string; studentId: string; actorId?: string | null },
): Promise<{ action: 'none' | 'assigned' | 'pending' | 'skipped'; requestId?: string; toCounsellorId?: string }> {
  const settings = await getReassignmentSettings(db, input.organizationId)
  if (settings.mode === 'off') return { action: 'none' }

  const student = await db.query<{
    id: string
    status: string
    assigned_counselor_id: string | null
    preferred_language: string | null
  }>(
    `SELECT id, status, assigned_counselor_id, preferred_language FROM students
      WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL`,
    [input.studentId, input.organizationId],
  )
  const row = student.rows[0]
  if (!row || !REASSIGNABLE_STATUSES.includes(row.status)) return { action: 'none' }

  const current = await completedFollowUpsSinceAssignment(db, input.organizationId, input.studentId)
  if (!current.activeCounsellorId || current.followUps < settings.afterFollowUps) {
    return { action: 'none' }
  }
  const existingPending = await db.query<{ id: string }>(
    `SELECT id FROM reassignment_requests WHERE student_id = $1 AND status = 'pending' LIMIT 1`,
    [input.studentId],
  )
  if (existingPending.rowCount) {
    return { action: 'pending', requestId: existingPending.rows[0].id }
  }

  const preference = await db.query<{ college_id: string }>(
    `SELECT college_id FROM student_college_preferences
      WHERE student_id = $1 AND status = 'active' ORDER BY priority, created_at LIMIT 1`,
    [input.studentId],
  )
  const choice = await pickBestCounsellor(db, input.organizationId, {
    language: row.preferred_language,
    collegeId: preference.rows[0]?.college_id ?? null,
    excludeCounsellorId: current.activeCounsellorId,
  })
  if (!choice || choice.counsellorId === current.activeCounsellorId) {
    return { action: 'none' }
  }

  const triggerReason = `No conversion after ${current.followUps} completed follow-ups.`
  if (settings.mode === 'approval_required') {
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO reassignment_requests (organization_id, student_id, from_counsellor_id, to_counsellor_id,
         status, trigger_reason, selection_reason, follow_up_count, requested_by)
       VALUES ($1,$2,$3,$4,'pending',$5,$6,$7,$8)
       ON CONFLICT (student_id) WHERE status = 'pending' DO NOTHING
       RETURNING id`,
      [
        input.organizationId, input.studentId, current.activeCounsellorId, choice.counsellorId,
        triggerReason, choice.reason, current.followUps, input.actorId ?? null,
      ],
    )
    if (!inserted.rowCount) {
      return { action: 'pending' }
    }
    await notifyOrganizationRoles(db, {
      organizationId: input.organizationId,
      roles: ['owner', 'admin', 'admission_manager'],
      type: 'assignment',
      title: 'Reassignment approval requested',
      body: `${row.status} lead needs reassignment after ${current.followUps} completed follow-ups.`,
      data: {
        requestId: inserted.rows[0].id,
        studentId: input.studentId,
        fromCounsellorId: current.activeCounsellorId,
        toCounsellorId: choice.counsellorId,
      },
    })
    return { action: 'pending', requestId: inserted.rows[0].id, toCounsellorId: choice.counsellorId }
  }

  // automatic
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const assigned = await assignCounsellor({
      organizationId: input.organizationId,
      studentId: input.studentId,
      counsellorId: choice.counsellorId,
      actorId: input.actorId ?? null,
      reason: `Auto-reassignment: ${triggerReason} ${choice.reason}`,
      type: 'reassignment',
    }, client)
    if (!assigned) {
      await client.query('ROLLBACK')
      return { action: 'skipped' }
    }
    await client.query(
      `INSERT INTO reassignment_requests (organization_id, student_id, from_counsellor_id, to_counsellor_id,
         status, trigger_reason, selection_reason, follow_up_count, requested_by, decided_by, decided_at, applied_at)
       VALUES ($1,$2,$3,$4,'applied',$5,$6,$7,$8,$8,now(),now())`,
      [
        input.organizationId, input.studentId, current.activeCounsellorId, choice.counsellorId,
        triggerReason, choice.reason, current.followUps, input.actorId ?? null,
      ],
    )
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
  await notifyUsers(db, input.organizationId, [current.activeCounsellorId, choice.counsellorId], {
    type: 'assignment',
    title: 'Student reassigned automatically',
    body: choice.reason,
    data: { studentId: input.studentId, fromCounsellorId: current.activeCounsellorId, toCounsellorId: choice.counsellorId },
  })
  return { action: 'assigned', toCounsellorId: choice.counsellorId }
}

/** Scheduler sweep across organizations with automatic/approval modes. */
export async function processAutoReassignments(db: Pool): Promise<{ evaluated: number; assigned: number; pending: number }> {
  const organizations = await db.query<{ organization_id: string }>(
    `SELECT organization_id FROM organization_settings WHERE auto_reassignment_mode <> 'off'`,
  )
  let evaluated = 0
  let assigned = 0
  let pending = 0
  for (const org of organizations.rows) {
    const candidates = await db.query<{ student_id: string }>(
      `SELECT s.id AS student_id
         FROM students s
        WHERE s.organization_id = $1 AND s.deleted_at IS NULL
          AND s.status = ANY($2::text[])
          AND s.assigned_counselor_id IS NOT NULL
        ORDER BY s.updated_at ASC
        LIMIT 200`,
      [org.organization_id, REASSIGNABLE_STATUSES],
    )
    for (const candidate of candidates.rows) {
      evaluated += 1
      try {
        const outcome = await evaluateAutoReassignment(db, {
          organizationId: org.organization_id,
          studentId: candidate.student_id,
          actorId: null,
        })
        if (outcome.action === 'assigned') assigned += 1
        else if (outcome.action === 'pending') pending += 1
      } catch {
        // A single candidate failing must not stop the sweep.
      }
    }
  }
  return { evaluated, assigned, pending }
}

export async function listReassignmentRequests(
  db: Pool,
  input: { organizationId: string; status?: string | null; limit: number; offset: number },
): Promise<ReassignmentRequestRow[]> {
  const status = input.status && input.status !== 'all' ? input.status : null
  const result = await db.query<ReassignmentDbRow>(
    `SELECT ${REQUEST_COLUMNS}
       FROM reassignment_requests r
       JOIN students s ON s.id = r.student_id
       LEFT JOIN users fu ON fu.id = r.from_counsellor_id
       JOIN users tu ON tu.id = r.to_counsellor_id
      WHERE r.organization_id = $1 AND ($2::text IS NULL OR r.status = $2)
      ORDER BY r.created_at DESC LIMIT $3 OFFSET $4`,
    [input.organizationId, status, input.limit, input.offset],
  )
  return result.rows.map(mapRequest)
}

type DecisionResult =
  | { ok: true; request: ReassignmentRequestRow }
  | { ok: false; status: 404 | 409; error: string }

async function loadRequest(db: Pool | PoolClient, organizationId: string, requestId: string): Promise<ReassignmentRequestRow | null> {
  const result = await db.query<ReassignmentDbRow>(
    `SELECT ${REQUEST_COLUMNS}
       FROM reassignment_requests r
       JOIN students s ON s.id = r.student_id
       LEFT JOIN users fu ON fu.id = r.from_counsellor_id
       JOIN users tu ON tu.id = r.to_counsellor_id
      WHERE r.id = $1 AND r.organization_id = $2`,
    [requestId, organizationId],
  )
  return result.rows[0] ? mapRequest(result.rows[0]) : null
}

export async function decideReassignmentRequest(
  db: Pool,
  input: {
    organizationId: string
    requestId: string
    actorId: string
    approve: boolean
    decisionNote?: string | null
  },
): Promise<DecisionResult> {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const locked = await client.query<{
      id: string
      student_id: string
      from_counsellor_id: string | null
      to_counsellor_id: string
      status: string
      trigger_reason: string
      selection_reason: string | null
      follow_up_count: number
    }>(
      `SELECT id, student_id, from_counsellor_id, to_counsellor_id, status, trigger_reason,
              selection_reason, follow_up_count
         FROM reassignment_requests
        WHERE id = $1 AND organization_id = $2
        FOR UPDATE`,
      [input.requestId, input.organizationId],
    )
    const request = locked.rows[0]
    if (!request) {
      await client.query('ROLLBACK')
      return { ok: false, status: 404, error: 'Reassignment request not found.' }
    }
    if (request.status !== 'pending') {
      await client.query('ROLLBACK')
      return { ok: false, status: 409, error: `Request is already ${request.status}.` }
    }
    const student = await client.query<{ assigned_counselor_id: string | null; status: string; deleted_at: string | null }>(
      `SELECT assigned_counselor_id, status, deleted_at FROM students WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
      [request.student_id, input.organizationId],
    )
    const current = student.rows[0]
    if (!current || current.deleted_at) {
      await client.query('ROLLBACK')
      return { ok: false, status: 409, error: 'Student no longer exists.' }
    }
    if (!input.approve) {
      await client.query(
        `UPDATE reassignment_requests SET status = 'rejected', decided_by = $2, decided_at = now(),
           decision_note = $3, updated_at = now() WHERE id = $1`,
        [request.id, input.actorId, input.decisionNote ?? null],
      )
      await client.query('COMMIT')
      const mapped = await loadRequest(db, input.organizationId, request.id)
      return { ok: true, request: mapped! }
    }
    if (current.assigned_counselor_id !== request.from_counsellor_id) {
      await client.query('ROLLBACK')
      return { ok: false, status: 409, error: 'The student has been reassigned since this request was created.' }
    }
    const assigned = await assignCounsellor({
      organizationId: input.organizationId,
      studentId: request.student_id,
      counsellorId: request.to_counsellor_id,
      actorId: input.actorId,
      reason: `Approved reassignment: ${request.trigger_reason} ${request.selection_reason ?? ''}`.trim(),
      type: 'reassignment',
    }, client)
    if (!assigned) {
      await client.query('ROLLBACK')
      return { ok: false, status: 409, error: 'The proposed counsellor is no longer active.' }
    }
    await client.query(
      `UPDATE reassignment_requests SET status = 'applied', decided_by = $2, decided_at = now(),
         decision_note = $3, applied_at = now(), updated_at = now() WHERE id = $1`,
      [request.id, input.actorId, input.decisionNote ?? null],
    )
    await client.query(
      `INSERT INTO follow_up_history (organization_id, task_id, action, actor_id, notes)
       SELECT $1, f.id, 'reassigned', $2, $3
         FROM follow_up_tasks f
        WHERE f.student_id = $4 AND f.organization_id = $1 AND f.status = 'pending'`,
      [input.organizationId, input.actorId, input.decisionNote ?? 'Student reassigned', request.student_id],
    )
    await client.query(
      `UPDATE follow_up_tasks SET counsellor_id = $2, updated_at = now()
        WHERE student_id = $1 AND organization_id = $3 AND status = 'pending'`,
      [request.student_id, request.to_counsellor_id, input.organizationId],
    )
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
  const mapped = await loadRequest(db, input.organizationId, input.requestId)
  if (mapped) {
    await notifyUsers(db, input.organizationId, [mapped.fromCounsellorId, mapped.toCounsellorId], {
      type: 'assignment',
      title: 'Student reassigned',
      body: mapped.selectionReason ?? mapped.triggerReason,
      data: { studentId: mapped.studentId, requestId: mapped.id, toCounsellorId: mapped.toCounsellorId },
    })
    await writeAudit(db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      action: 'student.reassignment_applied',
      entityType: 'student',
      entityId: mapped.studentId,
      after: { requestId: mapped.id, toCounsellorId: mapped.toCounsellorId, decisionNote: input.decisionNote ?? null },
    })
  }
  return { ok: true, request: mapped! }
}
