import type { PoolClient } from 'pg'
import { randomUUID } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { pool } from '../lib/clients.js'
import {
  ADMIN_ROLES,
  CONFIG_ROLES,
  hasRole,
  parsePagination,
  requireOrganizationRole,
  requireSession,
  resolveOrganizationId,
  type AuthSession,
} from '../lib/authz.js'
import { writeAudit } from '../lib/audit.js'
import { config } from '../config.js'
import { canContact, normalizePhone, summarizeRejection } from '../services/consent.js'
import { decideRetry, type RetryPolicy } from '../services/retry.js'
import { tryGetWhatsAppProvider } from '../adapters/index.js'
import { pickBestCounsellor } from '../services/assignment.js'
import { assignCounsellor } from '../services/studentAssignment.js'
import { getOrganizationSettings } from '../services/schedule.js'
import { upsertCampaignInterestFromOutcome } from '../services/campaignInterest.js'
import { queueInterestedWhatsApp } from '../services/whatsappAutomation.js'
import { queueStudentCrmSyncIfConnected } from '../services/crmSync.js'

const STATUSES = ['New', 'Eligible', 'Contacted', 'Interested', 'Callback requested', 'Not interested', 'Opted out', 'Unresolved', 'Admitted'] as const
const REJECTION_REASONS = [
  'High fees', 'Different college preference', 'Different course preference', 'Already admitted elsewhere',
  'Parent disagreement', 'Location concerns', 'Not eligible', 'Admission timing', 'No longer interested', 'Other',
] as const

// The web Students page sends UI labels; map them to stored statuses/filters.
export function normalizeStudentStatusFilter(raw: string): string {
  const value = raw.trim()
  if (!value || value.toLowerCase() === 'all') return 'all'
  const lower = value.toLowerCase()
  if (lower === 'follow-up' || lower === 'follow up' || lower === 'followup') return 'Callback requested'
  if (lower === 'not answered') return '__not_answered__'
  if (lower === 'not interested') return 'Not interested'
  return value
}

const studentInput = z.object({
  fullName: z.string().trim().min(2).max(200),
  phone: z.string().trim().min(6).max(40),
  email: z.string().email().max(254).optional().or(z.literal('')),
  parentName: z.string().trim().max(200).optional(),
  parentPhone: z.string().trim().max(40).optional(),
  city: z.string().trim().max(120).optional(),
  location: z.string().trim().max(200).optional(),
  qualification: z.string().trim().max(200).optional(),
  intermediateGroup: z.string().trim().max(200).optional(),
  preferredCourse: z.string().trim().max(200).optional(),
  preferredSpecialization: z.string().trim().max(200).optional(),
  preferredLanguage: z.string().trim().max(40).optional(),
  interests: z.string().trim().max(2000).optional(),
  admissionYear: z.number().int().min(2000).max(2100).optional(),
  source: z.string().trim().max(120).optional(),
  status: z.enum(STATUSES).optional(),
  followUpStatus: z.enum(['none', 'scheduled', 'pending', 'completed', 'missed']).optional(),
  consent: z.boolean().optional(),
  consentSource: z.string().trim().max(120).optional(),
  communicationPreferences: z.record(z.string(), z.boolean()).optional(),
  assignedCounselorId: z.string().uuid().nullable().optional(),
  priority: z.number().int().min(0).max(100).optional(),
  callStatus: z.enum(['pending', 'in_progress', 'answered', 'no_answer', 'unresolved', 'reactivated']).optional(),
  collegePreferences: z.array(z.object({
    collegeId: z.string().uuid(),
    courseId: z.string().uuid().optional(),
    priority: z.number().int().min(1).max(20).optional(),
    interestLevel: z.enum(['low', 'medium', 'high']).optional(),
    notes: z.string().trim().max(1000).optional(),
  })).max(20).optional(),
})

const counselingOnlyFields = new Set([
  'email', 'parentName', 'parentPhone', 'city', 'location', 'qualification', 'intermediateGroup',
  'preferredCourse', 'preferredSpecialization', 'preferredLanguage', 'interests', 'status', 'followUpStatus',
  'consent', 'consentSource', 'communicationPreferences', 'priority',
])

const outcomeInput = z.object({
  outcome: z.string().trim().min(2).max(80),
  notes: z.string().trim().max(2000).optional(),
  durationSeconds: z.number().int().min(0).max(36_000).optional(),
  language: z.string().trim().max(20).optional(),
  transcript: z.string().trim().max(20_000).optional(),
  campaignId: z.string().uuid().optional(),
  followUpInHours: z.number().min(1).max(720).optional(),
  collegePreferences: z.array(z.object({
    collegeId: z.string().uuid(),
    courseId: z.string().uuid().optional(),
    interestLevel: z.enum(['low', 'medium', 'high']).optional(),
    notes: z.string().trim().max(1000).optional(),
  })).max(20).optional(),
  rejectionReason: z.enum(REJECTION_REASONS).optional(),
})

function parseId(value: unknown): string | null {
  const parsed = z.string().uuid().safeParse(value)
  return parsed.success ? parsed.data : null
}

interface StudentRow {
  id: string
  organization_id: string
  full_name: string
  phone: string
  email: string | null
  status: string
  consent: boolean
  assigned_counselor_id: string | null
  call_attempt_count: number
  communication_preferences: Record<string, unknown>
  [key: string]: unknown
}

async function loadStudent(organizationId: string, studentId: string): Promise<StudentRow | null> {
  const result = await pool.query<StudentRow>(
    'SELECT * FROM students WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL',
    [studentId, organizationId],
  )
  return result.rows[0] ?? null
}

async function activeCampaignForStudent(organizationId: string, studentId: string): Promise<string | null> {
  const result = await pool.query<{ id: string }>(
    `SELECT cs.campaign_id AS id
       FROM campaign_students cs JOIN campaigns c ON c.id = cs.campaign_id
      WHERE cs.organization_id = $1 AND cs.student_id = $2 AND c.status = 'active'
      ORDER BY cs.added_at DESC LIMIT 1`,
    [organizationId, studentId],
  )
  return result.rows[0]?.id ?? null
}

function mayAccessStudent(session: AuthSession, student: StudentRow): boolean {
  if (hasRole(session, ADMIN_ROLES)) return true
  return student.assigned_counselor_id === session.userId
}

async function resolveStudentAccess(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<{ session: AuthSession; organizationId: string; student: StudentRow } | null> {
  const session = requireSession(request, reply)
  if (!session) return null
  const organizationId = resolveOrganizationId(request, reply, session)
  if (!organizationId) return null
  const studentId = parseId((request.params as { studentId?: unknown }).studentId)
  if (!studentId) {
    void reply.code(400).send({ error: 'Invalid student id.' })
    return null
  }
  const student = await loadStudent(organizationId, studentId)
  if (!student) {
    void reply.code(404).send({ error: 'Student not found.' })
    return null
  }
  if (!mayAccessStudent(session, student)) {
    void reply.code(403).send({ error: 'This student is not assigned to you.' })
    return null
  }
  return { session, organizationId, student }
}

async function organizationPolicy(organizationId: string): Promise<{
  maxCallAttempts: number
  retryIntervalsMinutes: number[]
  callingWindowStart: string
  callingWindowEnd: string
  timezone: string
}> {
  const result = await pool.query<{
    max_call_attempts: number
    retry_intervals_minutes: number[]
    calling_window_start: string
    calling_window_end: string
    timezone: string
  }>(
    `SELECT max_call_attempts, retry_intervals_minutes, calling_window_start, calling_window_end, timezone
       FROM organization_settings WHERE organization_id = $1`,
    [organizationId],
  )
  const row = result.rows[0]
  return {
    maxCallAttempts: row?.max_call_attempts ?? 3,
    retryIntervalsMinutes: row?.retry_intervals_minutes ?? [60, 240, 1440],
    callingWindowStart: row?.calling_window_start ?? '09:00',
    callingWindowEnd: row?.calling_window_end ?? '20:00',
    timezone: row?.timezone ?? config.DEFAULT_ORG_TIMEZONE,
  }
}

async function addCollegePreference(input: {
  organizationId: string
  studentId: string
  collegeId: string
  courseId?: string
  priority?: number
  interestLevel?: 'low' | 'medium' | 'high'
  notes?: string
  actorId: string
  db?: PoolClient
}): Promise<{ preferenceId: string | null; campaignIds: string[] }> {
  const query = input.db ? input.db.query.bind(input.db) : pool.query.bind(pool)
  const college = await query('SELECT 1 FROM colleges WHERE id = $1 AND organization_id = $2', [input.collegeId, input.organizationId])
  if (!college.rowCount) return { preferenceId: null, campaignIds: [] }
  if (input.courseId) {
    const course = await query(
      'SELECT 1 FROM college_courses WHERE id = $1 AND college_id = $2 AND organization_id = $3',
      [input.courseId, input.collegeId, input.organizationId],
    )
    if (!course.rowCount) return { preferenceId: null, campaignIds: [] }
  }
  const existing = await query<{ id: string }>(
    `SELECT id FROM student_college_preferences
      WHERE student_id = $1 AND college_id = $2 AND course_id IS NOT DISTINCT FROM $3`,
    [input.studentId, input.collegeId, input.courseId ?? null],
  )
  const preferenceId = existing.rows[0]?.id ?? (await query<{ id: string }>(
    `INSERT INTO student_college_preferences (organization_id, student_id, college_id, course_id, priority,
       interest_level, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [
      input.organizationId, input.studentId, input.collegeId, input.courseId ?? null,
      input.priority ?? 1, input.interestLevel ?? 'medium', input.notes ?? null, input.actorId,
    ],
  )).rows[0].id
  if (existing.rows[0]) {
    await query(
      `UPDATE student_college_preferences SET priority = $2, interest_level = $3,
         notes = COALESCE($4, notes), status = 'active', updated_at = now() WHERE id = $1`,
      [preferenceId, input.priority ?? 1, input.interestLevel ?? 'medium', input.notes ?? null],
    )
  }
  const campaigns = await query<{ id: string }>(
    `SELECT id FROM campaigns WHERE organization_id = $1 AND college_id = $2 AND status = 'active'`,
    [input.organizationId, input.collegeId],
  )
  for (const campaign of campaigns.rows) {
    await query(
      `INSERT INTO campaign_students (organization_id, campaign_id, student_id, added_by)
       VALUES ($1,$2,$3,$4) ON CONFLICT (campaign_id, student_id) DO NOTHING`,
      [input.organizationId, campaign.id, input.studentId, input.actorId],
    )
  }
  return { preferenceId, campaignIds: campaigns.rows.map((row) => row.id) }
}

export async function registerStudentRoutes(app: FastifyInstance): Promise<void> {
  // Lightweight directory used by assignment forms.
  app.get('/v1/assignable-counsellors', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const result = await pool.query(
      `SELECT u.id, u.full_name AS "fullName", u.email, u.role,
              COALESCE((SELECT count(*) FROM students s
                         WHERE s.assigned_counselor_id = u.id AND s.deleted_at IS NULL
                           AND s.status NOT IN ('Admitted', 'Not interested', 'Opted out')), 0)::int AS "activeLeads"
         FROM users u
        WHERE u.organization_id = $1 AND u.active = true AND u.role IN ('counselor', 'admission_manager')
        ORDER BY u.full_name`,
      [organizationId],
    )
    return reply.send({ counsellors: result.rows })
  })

  app.get('/v1/students', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const search = typeof query.q === 'string' ? query.q.trim() : ''
    const status = normalizeStudentStatusFilter(typeof query.status === 'string' ? query.status : 'all')
    const counsellorFilter = session.role === 'counselor' ? session.userId : (typeof query.counselorId === 'string' ? query.counselorId : null)
    const collegeId = typeof query.collegeId === 'string' ? query.collegeId : null
    const statusClause = `($3 = 'all'
      OR ($3 = '__not_answered__' AND s.call_status = 'no_answer'
          AND s.status NOT IN ('Interested', 'Callback requested', 'Not interested', 'Opted out', 'Admitted'))
      OR ($3 <> '__not_answered__' AND s.status = $3))`
    const result = await pool.query(
      `SELECT s.id, s.full_name AS "fullName", s.phone, s.email, s.city, s.status,
              s.follow_up_status AS "followUpStatus", s.call_status AS "callStatus",
              s.consent, s.source, s.priority, s.preferred_course AS "preferredCourse",
              s.preferred_language AS "preferredLanguage",
              s.created_at AS "createdAt", s.updated_at AS "updatedAt",
              s.assigned_counselor_id AS "assignedCounselorId", u.full_name AS "counsellorName",
              (SELECT count(*)::int FROM student_college_preferences p
                WHERE p.student_id = s.id AND p.status = 'active') AS "collegeCount"
         FROM students s LEFT JOIN users u ON u.id = s.assigned_counselor_id
        WHERE s.organization_id = $1 AND s.deleted_at IS NULL
          AND ($2 = '' OR s.full_name ILIKE '%' || $2 || '%' OR s.phone ILIKE '%' || $2 || '%')
          AND ${statusClause}
          AND ($4::uuid IS NULL OR s.assigned_counselor_id = $4::uuid)
          AND ($5::uuid IS NULL OR EXISTS (
                SELECT 1 FROM student_college_preferences p
                 WHERE p.student_id = s.id AND p.college_id = $5::uuid AND p.status = 'active'))
        ORDER BY s.priority DESC, s.updated_at DESC
        LIMIT $6 OFFSET $7`,
      [organizationId, search, status, counsellorFilter, collegeId, limit, offset],
    )
    const total = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM students s
        WHERE s.organization_id = $1 AND s.deleted_at IS NULL
          AND ($2 = '' OR s.full_name ILIKE '%' || $2 || '%' OR s.phone ILIKE '%' || $2 || '%')
          AND ${statusClause}
          AND ($4::uuid IS NULL OR s.assigned_counselor_id = $4::uuid)`,
      [organizationId, search, status, counsellorFilter],
    )
    const summary = await pool.query<{
  total: string
  interested: string
  followUp: string
  notAnswered: string
}>(
  `SELECT
     count(*)::text AS total,
     count(*) FILTER (WHERE status = 'Interested')::text AS interested,
     count(*) FILTER (WHERE status = 'Callback requested')::text AS "followUp",
     count(*) FILTER (
       WHERE call_status = 'no_answer'
         AND status NOT IN ('Interested', 'Callback requested', 'Not interested', 'Opted out', 'Admitted')
     )::text AS "notAnswered"
   FROM students
   WHERE organization_id = $1
     AND deleted_at IS NULL
     AND ($2::uuid IS NULL OR assigned_counselor_id = $2::uuid)`,
  [organizationId, counsellorFilter],
)

return reply.send({
  students: result.rows,
  total: Number(total.rows[0].count),
  summary: {
    total: Number(summary.rows[0].total),
    interested: Number(summary.rows[0].interested),
    followUp: Number(summary.rows[0].followUp),
    notAnswered: Number(summary.rows[0].notAnswered),
  },
  limit,
  offset,
})
  })

  app.post('/v1/students/bulk-assign', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const parsed = z.object({
      studentIds: z.array(z.string().uuid()).min(1).max(5000),
      mode: z.enum(['manual', 'automatic']).default('manual'),
      counsellorId: z.string().uuid().optional(),
      reason: z.string().trim().max(500).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the assignment details.' })
    if (parsed.data.mode === 'manual' && !parsed.data.counsellorId) {
      return reply.code(400).send({ error: 'Choose a counsellor for manual assignment.' })
    }
    let assigned = 0
    let skipped = 0
    const choices: Array<{ studentId: string; counsellorId: string | null; reason: string }> = []
    for (const studentId of parsed.data.studentIds) {
      const student = await loadStudent(access.organizationId, studentId)
      if (!student) {
        skipped += 1
        continue
      }
      const target = parsed.data.mode === 'manual'
        ? { counsellorId: parsed.data.counsellorId!, reason: parsed.data.reason ?? 'Manual bulk assignment' }
        : await pickBestCounsellor(pool, access.organizationId, { language: null, collegeId: null })
      if (!target) {
        skipped += 1
        continue
      }
      const ok = await assignCounsellor({
        organizationId: access.organizationId,
        studentId,
        counsellorId: target.counsellorId,
        actorId: access.session.userId,
        type: parsed.data.mode === 'manual' ? 'manual' : 'automatic',
        reason: 'reason' in target ? target.reason : undefined,
      })
      if (ok) assigned += 1
      else skipped += 1
      choices.push({ studentId, counsellorId: target.counsellorId, reason: 'reason' in target ? target.reason : '' })
    }
    return reply.send({ assigned, skipped, choices })
  })

  app.post('/v1/students', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const parsed = studentInput.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the student details.', details: parsed.error.flatten() })
    const input = parsed.data
    try {
      const result = await pool.query<{ id: string }>(
        `INSERT INTO students (organization_id, full_name, phone, email, parent_name, parent_phone, city,
           location, qualification, intermediate_group, preferred_course, preferred_specialization,
           interests, admission_year, source, status, follow_up_status, consent, consent_source,
           consent_recorded_at, communication_preferences, assigned_counselor_id, priority, preferred_language, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)
         RETURNING id`,
        [
          access.organizationId, input.fullName, input.phone, input.email || null, input.parentName ?? null,
          input.parentPhone ?? null, input.city ?? null, input.location ?? null, input.qualification ?? null,
          input.intermediateGroup ?? null, input.preferredCourse ?? null, input.preferredSpecialization ?? null,
          input.interests ?? null, input.admissionYear ?? null, input.source ?? 'manual', input.status ?? 'New',
          input.followUpStatus ?? 'none', input.consent ?? false, input.consentSource ?? null,
          input.consent ? new Date() : null, JSON.stringify(input.communicationPreferences ?? {}),
          input.assignedCounselorId ?? null, input.priority ?? 0, input.preferredLanguage ?? null, access.session.userId,
        ],
      )
      const studentId = result.rows[0].id
      if (input.assignedCounselorId) {
        await assignCounsellor({
          organizationId: access.organizationId,
          studentId,
          counsellorId: input.assignedCounselorId,
          actorId: access.session.userId,
        })
      } else {
        const settings = await getOrganizationSettings(pool, access.organizationId)
        if (settings?.autoAssignmentMode === 'automatic') {
          const choice = await pickBestCounsellor(pool, access.organizationId, {
            language: input.preferredLanguage,
            collegeId: input.collegePreferences?.[0]?.collegeId,
          })
          if (choice) {
            await assignCounsellor({
              organizationId: access.organizationId,
              studentId,
              counsellorId: choice.counsellorId,
              actorId: access.session.userId,
              type: 'automatic',
              reason: choice.reason,
            })
          }
        }
      }
      for (const preference of input.collegePreferences ?? []) {
        await addCollegePreference({
          organizationId: access.organizationId,
          studentId,
          collegeId: preference.collegeId,
          courseId: preference.courseId,
          priority: preference.priority,
          interestLevel: preference.interestLevel,
          notes: preference.notes,
          actorId: access.session.userId,
        })
      }
      await writeAudit(pool, {
        organizationId: access.organizationId,
        actorId: access.session.userId,
        action: 'student.created',
        entityType: 'student',
        entityId: studentId,
        after: { fullName: input.fullName, source: input.source ?? 'manual' },
        ip: request.ip,
      })
      await queueStudentCrmSyncIfConnected(pool, access.organizationId, studentId)
      return reply.code(201).send({ student: (await loadStudent(access.organizationId, studentId)) })
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        const existing = await pool.query<{ id: string }>(
          `SELECT id FROM students WHERE organization_id = $1 AND normalized_phone = $2 AND deleted_at IS NULL`,
          [access.organizationId, normalizePhone(input.phone)],
        )
        return reply.code(409).send({ error: 'A student with this phone number already exists.', existingId: existing.rows[0]?.id })
      }
      throw error
    }
  })

  app.get('/v1/students/:studentId', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const { organizationId, student } = access
    const studentId = student.id
    const [preferences, assignment, interactions, followUps, summaries, messages, campaigns, recordings, transcripts] = await Promise.all([
      pool.query(
        `SELECT p.id, p.college_id AS "collegeId", c.name AS "collegeName", c.logo_url AS "collegeLogoUrl",
                p.course_id AS "courseId", co.name AS "courseName", co.specialization,
                p.priority, p.interest_level AS "interestLevel", p.status, p.notes
           FROM student_college_preferences p
           JOIN colleges c ON c.id = p.college_id
           LEFT JOIN college_courses co ON co.id = p.course_id
          WHERE p.student_id = $1 AND p.status = 'active'
          ORDER BY p.priority, c.name`,
        [studentId],
      ),
      pool.query(
        `SELECT a.id, a.counsellor_id AS "counsellorId", u.full_name AS "counsellorName",
                a.assignment_type AS "assignmentType", a.reason, a.assigned_at AS "assignedAt"
           FROM counsellor_assignments a JOIN users u ON u.id = a.counsellor_id
          WHERE a.student_id = $1 AND a.active LIMIT 1`,
        [studentId],
      ),
      pool.query(
        `SELECT i.id, i.kind, i.direction, i.outcome, i.notes, i.duration_seconds AS "durationSeconds",
                i.occurred_at AS "occurredAt", i.counsellor_id AS "counsellorId", u.full_name AS "counsellorName"
           FROM lead_interactions i LEFT JOIN users u ON u.id = i.counsellor_id
          WHERE i.student_id = $1 ORDER BY i.occurred_at DESC LIMIT 50`,
        [studentId],
      ),
      pool.query(
        `SELECT id, kind, sequence, due_at AS "dueAt", status, notes, completed_at AS "completedAt"
           FROM follow_up_tasks WHERE student_id = $1 ORDER BY due_at DESC LIMIT 50`,
        [studentId],
      ),
      pool.query(
        `SELECT id, summary, interest_level AS "interestLevel", budget_concern AS "budgetConcern",
                admission_timeline AS "admissionTimeline", follow_up_recommendation AS "followUpRecommendation",
                rejection_reason AS "rejectionReason",
                source, review_status AS "reviewStatus", review_note AS "reviewNote",
                edit_count AS "editCount", updated_by AS "updatedBy", updated_at AS "updatedAt",
                reviewed_at AS "reviewedAt", model, created_at AS "createdAt"
           FROM call_summaries WHERE student_id = $1 ORDER BY created_at DESC LIMIT 10`,
        [studentId],
      ),
      pool.query(
        `SELECT id, campaign_id AS "campaignId", status, provider, to_phone AS "toPhone", error,
                sent_at AS "sentAt", created_at AS "createdAt"
           FROM whatsapp_messages WHERE student_id = $1 ORDER BY created_at DESC LIMIT 10`,
        [studentId],
      ),
      pool.query(
        `SELECT c.id, c.name, c.status, c.college_id AS "collegeId",
                cs.interest_status AS "interestStatus", cs.interest_level AS "interestLevel",
                cs.interest_notes AS "interestNotes", cs.interest_updated_at AS "interestUpdatedAt"
           FROM campaign_students cs JOIN campaigns c ON c.id = cs.campaign_id
          WHERE cs.student_id = $1 ORDER BY cs.added_at DESC`,
        [studentId],
      ),
      pool.query(
        `SELECT r.id, r.call_attempt_id AS "callAttemptId", r.provider, r.storage_provider AS "storageProvider",
                r.url, r.mime_type AS "mimeType", r.size_bytes AS "sizeBytes",
                r.duration_seconds AS "durationSeconds", r.status, r.source,
                r.transcript_id AS "transcriptId", r.created_at AS "createdAt"
           FROM call_recordings r
          WHERE r.student_id = $1 AND r.organization_id = $2
          ORDER BY r.created_at DESC LIMIT 20`,
        [studentId, organizationId],
      ),
      pool.query(
        `SELECT t.id, t.call_attempt_id AS "callAttemptId", t.recording_id AS "recordingId",
                t.language, t.provider, t.status, t.transcript, t.error, t.created_at AS "createdAt"
           FROM call_transcripts t
          WHERE t.student_id = $1 AND t.organization_id = $2
          ORDER BY t.created_at DESC LIMIT 20`,
        [studentId, organizationId],
      ),
    ])
    return reply.send({
      student,
      preferences: preferences.rows,
      assignment: assignment.rows[0] ?? null,
      interactions: interactions.rows,
      followUps: followUps.rows,
      summaries: summaries.rows,
      messages: messages.rows,
      campaigns: campaigns.rows,
      recordings: recordings.rows,
      transcripts: transcripts.rows,
      organizationId,
    })
  })

  app.patch('/v1/students/:studentId', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const { session, organizationId, student } = access
    const parsed = studentInput.partial().safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the student details.', details: parsed.error.flatten() })
    const input = parsed.data
    const isAdmin = hasRole(session, ADMIN_ROLES)
    if (!isAdmin) {
      const attempted = Object.keys(input).filter((key) => !counselingOnlyFields.has(key) && key !== 'collegePreferences')
      if (attempted.length > 0) {
        return reply.code(403).send({ error: `Counsellors cannot change: ${attempted.join(', ')}.` })
      }
    }
    const merged = {
      full_name: input.fullName ?? student.full_name,
      phone: input.phone ?? student.phone,
      email: input.email === '' ? null : input.email ?? student.email,
      parent_name: input.parentName ?? student.parent_name,
      parent_phone: input.parentPhone ?? student.parent_phone,
      city: input.city ?? student.city,
      location: input.location ?? student.location,
      qualification: input.qualification ?? student.qualification,
      intermediate_group: input.intermediateGroup ?? student.intermediate_group,
      preferred_course: input.preferredCourse ?? student.preferred_course,
      preferred_specialization: input.preferredSpecialization ?? student.preferred_specialization,
      preferred_language: input.preferredLanguage ?? student.preferred_language,
      interests: input.interests ?? student.interests,
      admission_year: input.admissionYear ?? student.admission_year,
      source: input.source ?? student.source,
      status: input.status ?? student.status,
      follow_up_status: input.followUpStatus ?? student.follow_up_status,
      consent: input.consent ?? student.consent,
      consent_source: input.consentSource ?? student.consent_source,
      communication_preferences: input.communicationPreferences
        ? JSON.stringify(input.communicationPreferences)
        : JSON.stringify(student.communication_preferences),
      priority: input.priority ?? student.priority,
      call_status: input.callStatus ?? student.call_status,
      assigned_counselor_id: input.assignedCounselorId === undefined
        ? student.assigned_counselor_id
        : input.assignedCounselorId,
    }
    if (!isAdmin && input.assignedCounselorId !== undefined && input.assignedCounselorId !== student.assigned_counselor_id) {
      return reply.code(403).send({ error: 'Counsellors cannot reassign students.' })
    }
    try {
      await pool.query(
        `UPDATE students SET full_name=$2, phone=$3, email=$4, parent_name=$5, parent_phone=$6,
           city=$7, location=$8, qualification=$9, intermediate_group=$10, preferred_course=$11,
           preferred_specialization=$12, preferred_language = COALESCE($25, preferred_language),
           interests=$13, admission_year=$14, source=$15, status=$16,
           follow_up_status=$17, consent=$18, consent_source=$19, communication_preferences=$20,
           priority=$21, call_status=$22, assigned_counselor_id=$23, updated_at=now()
         WHERE id = $1 AND organization_id = $24`,
        [
          student.id, merged.full_name, merged.phone, merged.email, merged.parent_name, merged.parent_phone,
          merged.city, merged.location, merged.qualification, merged.intermediate_group,
          merged.preferred_course, merged.preferred_specialization, merged.interests, merged.admission_year,
          merged.source, merged.status, merged.follow_up_status, merged.consent, merged.consent_source,
          merged.communication_preferences, merged.priority, merged.call_status,
          merged.assigned_counselor_id, organizationId, input.preferredLanguage ?? null,
        ],
      )
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        return reply.code(409).send({ error: 'Another student already uses this phone number.' })
      }
      throw error
    }
    if (isAdmin && input.assignedCounselorId !== undefined
      && input.assignedCounselorId !== student.assigned_counselor_id && input.assignedCounselorId) {
      await assignCounsellor({
        organizationId,
        studentId: student.id,
        counsellorId: input.assignedCounselorId,
        actorId: session.userId,
        reason: 'Updated from student profile',
      })
    }
    await writeAudit(pool, {
      organizationId,
      actorId: session.userId,
      action: 'student.updated',
      entityType: 'student',
      entityId: student.id,
      before: student,
      after: merged,
      ip: request.ip,
    })
    await queueStudentCrmSyncIfConnected(pool, organizationId, student.id)
    return reply.send({ student: await loadStudent(organizationId, student.id) })
  })

  app.delete('/v1/students/:studentId', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const studentId = parseId((request.params as { studentId?: unknown }).studentId)
    if (!studentId) return reply.code(400).send({ error: 'Invalid student id.' })
       const result = await pool.query(
      `UPDATE students SET deleted_at = now(), updated_at = now()
        WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL RETURNING id`,
      [studentId, access.organizationId],
    )
    if (!result.rowCount) return reply.code(404).send({ error: 'Student not found.' })
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'student.soft_deleted',
      entityType: 'student',
      entityId: studentId,
      ip: request.ip,
    })
    return reply.send({ deleted: true })
  })

  app.post('/v1/students/:studentId/college-preferences', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const parsed = z.object({
      collegeId: z.string().uuid(),
      courseId: z.string().uuid().optional(),
      priority: z.number().int().min(1).max(20).optional(),
      interestLevel: z.enum(['low', 'medium', 'high']).optional(),
      notes: z.string().trim().max(1000).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Choose a valid college.' })
    const outcome = await addCollegePreference({
      organizationId: access.organizationId,
      studentId: access.student.id,
      collegeId: parsed.data.collegeId,
      courseId: parsed.data.courseId,
      priority: parsed.data.priority,
      interestLevel: parsed.data.interestLevel,
      notes: parsed.data.notes,
      actorId: access.session.userId,
    })
    if (!outcome.preferenceId) return reply.code(404).send({ error: 'College or course not found in this organization.' })
    await pool.query(
      `INSERT INTO lead_interactions (organization_id, student_id, counsellor_id, kind, outcome, notes)
       VALUES ($1,$2,$3,'status_change','College preference recorded',$4)`,
      [access.organizationId, access.student.id, access.session.userId, parsed.data.notes ?? null],
    )
    return reply.code(201).send({
      preferenceId: outcome.preferenceId,
      campaignIds: outcome.campaignIds,
      associatedCampaigns: outcome.campaignIds.length,
    })
  })

  app.delete('/v1/students/:studentId/college-preferences/:preferenceId', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const preferenceId = parseId((request.params as { preferenceId?: unknown }).preferenceId)
    if (!preferenceId) return reply.code(400).send({ error: 'Invalid preference id.' })
    const result = await pool.query(
      `UPDATE student_college_preferences SET status = 'withdrawn', updated_at = now()
        WHERE id = $1 AND student_id = $2 AND organization_id = $3 RETURNING id`,
      [preferenceId, access.student.id, access.organizationId],
    )
    if (!result.rowCount) return reply.code(404).send({ error: 'Preference not found.' })
    return reply.send({ withdrawn: true })
  })

  app.post('/v1/students/:studentId/assignments', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const studentId = parseId((request.params as { studentId?: unknown }).studentId)
    if (!studentId) return reply.code(400).send({ error: 'Invalid student id.' })
    const student = await loadStudent(access.organizationId, studentId)
    if (!student) return reply.code(404).send({ error: 'Student not found.' })
    const parsed = z.object({
      counsellorId: z.string().uuid(),
      reason: z.string().trim().max(500).optional(),
      type: z.enum(['manual', 'automatic', 'reassignment']).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Choose a valid counsellor.' })
    const assigned = await assignCounsellor({
      organizationId: access.organizationId,
      studentId,
      counsellorId: parsed.data.counsellorId,
      actorId: access.session.userId,
      reason: parsed.data.reason,
      type: parsed.data.type,
    })
    if (!assigned) return reply.code(400).send({ error: 'The counsellor is not active in this organization.' })
    return reply.code(201).send({ assigned: true, student: await loadStudent(access.organizationId, studentId) })
  })

  app.get('/v1/students/:studentId/assignments', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const result = await pool.query(
      `SELECT a.id, a.counsellor_id AS "counsellorId", u.full_name AS "counsellorName",
              a.assignment_type AS "assignmentType", a.reason, a.assigned_at AS "assignedAt",
              a.unassigned_at AS "unassignedAt", a.active
         FROM counsellor_assignments a JOIN users u ON u.id = a.counsellor_id
        WHERE a.student_id = $1 ORDER BY a.assigned_at DESC`,
      [access.student.id],
    )
    return reply.send({ assignments: result.rows })
  })

  app.post('/v1/students/:studentId/interactions', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const parsed = z.object({
      kind: z.enum(['call', 'whatsapp', 'email', 'note', 'appointment', 'status_change']),
      direction: z.enum(['inbound', 'outbound']).optional(),
      outcome: z.string().trim().max(120).optional(),
      notes: z.string().trim().max(4000).optional(),
      durationSeconds: z.number().int().min(0).max(36_000).optional(),
      occurredAt: z.string().datetime().optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the interaction details.' })
    const result = await pool.query<{ id: string }>(
      `INSERT INTO lead_interactions (organization_id, student_id, counsellor_id, kind, direction,
         outcome, notes, duration_seconds, occurred_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9::timestamptz, now())) RETURNING id`,
      [
        access.organizationId, access.student.id, access.session.userId, parsed.data.kind,
        parsed.data.direction ?? null, parsed.data.outcome ?? null, parsed.data.notes ?? null,
        parsed.data.durationSeconds ?? null, parsed.data.occurredAt ?? null,
      ],
    )
    await pool.query('UPDATE students SET last_interaction_at = now(), updated_at = now() WHERE id = $1', [access.student.id])
    return reply.code(201).send({ interactionId: result.rows[0].id })
  })

  /**
   * Core call-outcome workflow: records the attempt, updates the lead, applies
   * retry policy for unanswered calls, captures college interest, associates
   * the student with that college's active campaign and schedules a follow-up.
   */
  app.post('/v1/students/:studentId/call-outcome', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const parsed = outcomeInput.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the call outcome.' })
    const input = parsed.data
    const normalizedOutcome = input.outcome.trim()
    const answered = !['no_answer', 'missed', 'no conversation', 'busy', 'failed'].includes(normalizedOutcome.toLowerCase())
    const policy = await organizationPolicy(access.organizationId)
    const retryPolicy: RetryPolicy = {
      maxAttempts: policy.maxCallAttempts,
      intervalsMinutes: policy.retryIntervalsMinutes,
      callingWindowStart: policy.callingWindowStart,
      callingWindowEnd: policy.callingWindowEnd,
      timezone: policy.timezone,
    }
    const now = new Date()
    const nextAttempts = access.student.call_attempt_count + 1
    const retry = answered ? null : decideRetry(nextAttempts, now, retryPolicy)
    const transcript = input.transcript?.trim() || null
    const normalizedLower = normalizedOutcome.toLowerCase()
    const negativeOutcome = normalizedLower.includes('not interested') || normalizedLower.includes('not_interested')
    const rejection = !answered
      ? null
      : input.rejectionReason
        ? { reason: input.rejectionReason, summary: input.notes ?? input.rejectionReason }
        : negativeOutcome && transcript
          ? summarizeRejection(transcript)
          : null

    const linkedCampaignId = input.campaignId
      ?? await activeCampaignForStudent(access.organizationId, access.student.id)
    const client = await pool.connect()
    let summaryId: string | null = null
    let transcriptId: string | null = null
    let followUpId: string | null = null
    let callAttemptId: string | null = null
    let nextStatus = access.student.status
    let followUpStatus = access.student.follow_up_status
    let callStatus: 'answered' | 'no_answer' | 'unresolved' = answered ? 'answered' : 'no_answer'
    try {
      await client.query('BEGIN')
      const attempt = await client.query<{ id: string }>(
        `INSERT INTO voice_call_attempts (organization_id, lead_id, provider_attempt_id, campaign_id,
           outcome, duration_seconds, language, started_at, ended_at, student_id, counsellor_id,
           campaign_uuid, provider)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [
          access.organizationId, access.student.id, `manual-${randomUUID()}`,
          linkedCampaignId ?? 'manual', normalizedOutcome, input.durationSeconds ?? null,
          input.language ?? null,
          new Date(now.getTime() - (input.durationSeconds ?? 0) * 1000), now,
          access.student.id, access.session.userId, linkedCampaignId ?? null, 'manual',
        ],
      )
      callAttemptId = attempt.rows[0].id
      await client.query(
        `INSERT INTO lead_interactions (organization_id, student_id, counsellor_id, kind, direction,
           outcome, notes, duration_seconds, occurred_at, campaign_id)
         VALUES ($1,$2,$3,'call','outbound',$4,$5,$6,$7,$8)`,
        [
          access.organizationId, access.student.id, access.session.userId, normalizedOutcome,
          input.notes ?? null, input.durationSeconds ?? null, now, linkedCampaignId ?? null,
        ],
      )

      let nextRetryAt: Date | null = null
      if (answered) {
        const lower = normalizedOutcome.toLowerCase()
        if (lower.includes('interested')) nextStatus = 'Interested'
        else if (lower.includes('callback')) nextStatus = 'Callback requested'
        else if (lower.includes('not interested')) nextStatus = 'Not interested'
        else if (lower.includes('contacted')) nextStatus = 'Contacted'
        if (nextStatus === 'Interested' || nextStatus === 'Callback requested') {
          followUpStatus = 'scheduled'
          const dueAt = new Date(now.getTime() + (input.followUpInHours ?? 24) * 3_600_000)
          const sequence = await client.query<{ next: string }>(
            `SELECT COALESCE(max(sequence), 0) + 1 AS next FROM follow_up_tasks
              WHERE student_id = $1 AND kind = 'call'`,
            [access.student.id],
          )
          const followUp = await client.query<{ id: string }>(
            `INSERT INTO follow_up_tasks (organization_id, student_id, counsellor_id, campaign_id, kind,
               sequence, due_at, notes, created_by)
             VALUES ($1,$2,$3,$4,'call',$5,$6,$7,$3) RETURNING id`,
            [
              access.organizationId, access.student.id, access.session.userId,
              input.campaignId ?? linkedCampaignId ?? null, Number(sequence.rows[0].next), dueAt,
              'Scheduled from call outcome', 
            ],
          )
          followUpId = followUp.rows[0].id
          await client.query(
            `INSERT INTO follow_up_history (organization_id, task_id, action, actor_id, notes)
             VALUES ($1,$2,'scheduled',$3,'Created by call outcome workflow')`,
            [access.organizationId, followUpId, access.session.userId],
          )
        }
      } else if (retry?.done) {
        nextStatus = 'Unresolved'
        callStatus = 'unresolved'
        followUpStatus = 'missed'
      } else if (retry?.nextAttemptAt) {
        nextRetryAt = retry.nextAttemptAt
        followUpStatus = 'scheduled'
      }

      if (rejection) nextStatus = 'Not interested'

      await client.query(
        `UPDATE students SET status = $2, follow_up_status = $3, call_status = $4,
           call_attempt_count = call_attempt_count + 1, last_attempt_at = $5,
           last_interaction_at = $5, next_retry_at = $6,
           rejection_reason = COALESCE($7, rejection_reason),
           rejection_notes = COALESCE($8, rejection_notes), updated_at = now()
         WHERE id = $1`,
        [
          access.student.id, nextStatus, followUpStatus, callStatus, now, nextRetryAt,
          rejection?.reason ?? null, rejection?.summary ?? null,
        ],
      )

      if (transcript) {
        const transcriptRow = await client.query<{ id: string }>(
          `INSERT INTO call_transcripts (organization_id, student_id, call_attempt_id, call_attempt_id_ref,
             language, provider, status, transcript)
           VALUES ($1,$2,$3,$3,$4,'manual','ready',$5) RETURNING id`,
          [access.organizationId, access.student.id, callAttemptId, input.language ?? null, transcript],
        )
        transcriptId = transcriptRow.rows[0].id
        if (rejection || input.notes) {
          const summaryRow = await client.query<{ id: string }>(
            `INSERT INTO call_summaries (organization_id, student_id, transcript_id, call_attempt_id, summary,
               interest_level, rejection_reason, source, review_status, model)
             VALUES ($1,$2,$3,$4,$5,$6,$7,'ai','draft','deterministic-v1') RETURNING id`,
            [
              access.organizationId, access.student.id, transcriptId, callAttemptId,
              rejection?.summary ?? input.notes ?? transcript.slice(0, 500),
              nextStatus === 'Interested' ? 'high' : nextStatus === 'Not interested' ? 'low' : 'medium',
              rejection?.reason ?? null,
            ],
          )
          summaryId = summaryRow.rows[0].id
        }
      }

      for (const preference of input.collegePreferences ?? []) {
        await addCollegePreference({
          organizationId: access.organizationId,
          studentId: access.student.id,
          collegeId: preference.collegeId,
          courseId: preference.courseId,
          interestLevel: preference.interestLevel ?? (nextStatus === 'Interested' ? 'high' : 'medium'),
          notes: preference.notes,
          actorId: access.session.userId,
          db: client,
        })
      }

      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }

    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'student.call_outcome',
      entityType: 'student',
      entityId: access.student.id,
      after: {
        outcome: normalizedOutcome,
        retry,
        rejectionReason: rejection?.reason ?? null,
        campaignId: linkedCampaignId,
      },
      ip: request.ip,
    })

    const campaignInterest = linkedCampaignId
      ? await upsertCampaignInterestFromOutcome(pool, {
        organizationId: access.organizationId,
        campaignId: linkedCampaignId,
        studentId: access.student.id,
        outcome: normalizedOutcome,
        notes: input.notes ?? rejection?.reason ?? null,
        actorId: access.session.userId,
        occurredAt: now,
      })
      : null
    const whatsapp = nextStatus === 'Interested'
      ? await queueInterestedWhatsApp(pool, {
        organizationId: access.organizationId,
        studentId: access.student.id,
        campaignId: linkedCampaignId,
        actorId: access.session.userId,
      })
      : null
    await queueStudentCrmSyncIfConnected(pool, access.organizationId, access.student.id)

    return reply.code(201).send({
      student: await loadStudent(access.organizationId, access.student.id),
      retry,
      followUpId,
      summaryId,
      transcriptId,
      callAttemptId,
      rejection,
      campaignId: linkedCampaignId,
      campaignInterest,
      whatsapp,
    })
  })

  app.post('/v1/students/:studentId/reactivate', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const studentId = parseId((request.params as { studentId?: unknown }).studentId)
    if (!studentId) return reply.code(400).send({ error: 'Invalid student id.' })
    const result = await pool.query(
      `UPDATE students SET status = 'New', call_status = 'reactivated', next_retry_at = NULL,
         follow_up_status = 'none', updated_at = now()
       WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL RETURNING id`,
      [studentId, access.organizationId],
    )
    if (!result.rowCount) return reply.code(404).send({ error: 'Student not found.' })
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'student.reactivated',
      entityType: 'student',
      entityId: studentId,
      ip: request.ip,
    })
    return reply.send({ student: await loadStudent(access.organizationId, studentId) })
  })

  app.post('/v1/students/:studentId/not-interested', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const parsed = z.object({
      reason: z.enum(REJECTION_REASONS),
      notes: z.string().trim().max(2000).optional(),
      transcript: z.string().trim().max(20_000).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Choose a valid rejection reason.' })
    const ai = parsed.data.transcript ? summarizeRejection(parsed.data.transcript) : null
    const reason = ai?.reason ?? parsed.data.reason
    const summary = ai?.summary ?? parsed.data.notes ?? null
    await pool.query(
      `UPDATE students SET status = 'Not interested', rejection_reason = $2,
         rejection_notes = COALESCE($3, rejection_notes), follow_up_status = 'none',
         next_retry_at = NULL, updated_at = now()
       WHERE id = $1`,
      [access.student.id, reason, summary],
    )
    const campaigns = await pool.query<{ campaign_id: string }>(
      `SELECT campaign_id FROM campaign_students WHERE organization_id = $1 AND student_id = $2`,
      [access.organizationId, access.student.id],
    )
    await pool.query(
      `UPDATE campaign_students SET interest_status = 'not_interested', interest_level = 'low',
         interest_notes = COALESCE($4, interest_notes), interest_updated_at = now(),
         interest_updated_by = $3
       WHERE organization_id = $1 AND student_id = $2`,
      [access.organizationId, access.student.id, access.session.userId, summary],
    )
    await pool.query(
      `INSERT INTO lead_interactions (organization_id, student_id, counsellor_id, kind, outcome, notes, campaign_id)
       VALUES ($1,$2,$3,'call','Not interested',$4,$5)`,
      [access.organizationId, access.student.id, access.session.userId, summary, campaigns.rows[0]?.campaign_id ?? null],
    )
    await queueStudentCrmSyncIfConnected(pool, access.organizationId, access.student.id)
    return reply.send({
      student: await loadStudent(access.organizationId, access.student.id),
      summarySource: ai ? 'ai' : 'manual',
      reason,
      campaignsUpdated: campaigns.rowCount ?? 0,
    })
  })

  app.get('/v1/students/:studentId/summaries', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const result = await pool.query(
      `SELECT id, summary, interest_level AS "interestLevel", budget_concern AS "budgetConcern",
              admission_timeline AS "admissionTimeline", follow_up_recommendation AS "followUpRecommendation",
              rejection_reason AS "rejectionReason",
              source, review_status AS "reviewStatus", review_note AS "reviewNote",
              edit_count AS "editCount", updated_by AS "updatedBy", updated_at AS "updatedAt",
              reviewed_by AS "reviewedBy", reviewed_at AS "reviewedAt", model, created_at AS "createdAt"
         FROM call_summaries WHERE student_id = $1 ORDER BY created_at DESC`,
      [access.student.id],
    )
    return reply.send({ summaries: result.rows })
  })

  app.post('/v1/students/:studentId/summaries', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const parsed = z.object({
      summary: z.string().trim().min(1).max(4000),
      interestLevel: z.enum(['low', 'medium', 'high']).optional(),
      budgetConcern: z.boolean().optional(),
      admissionTimeline: z.string().trim().max(200).optional(),
      rejectionReason: z.enum(REJECTION_REASONS).optional(),
      transcriptId: z.string().uuid().optional(),
      reviewStatus: z.enum(['draft', 'reviewed', 'rejected']).optional(),
      source: z.enum(['ai', 'manual']).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the summary.' })
    const result = await pool.query<{ id: string }>(
      `INSERT INTO call_summaries (organization_id, student_id, transcript_id, summary, interest_level,
         budget_concern, admission_timeline, rejection_reason, source, review_status, reviewed_by,
         reviewed_at, model)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [
        access.organizationId, access.student.id, parsed.data.transcriptId ?? null,
        parsed.data.summary, parsed.data.interestLevel ?? null, parsed.data.budgetConcern ?? null,
        parsed.data.admissionTimeline ?? null, parsed.data.rejectionReason ?? null,
        parsed.data.source ?? 'manual', parsed.data.reviewStatus ?? 'reviewed',
        access.session.userId, parsed.data.reviewStatus === 'reviewed' ? new Date() : null,
        parsed.data.source === 'ai' ? 'deterministic-v1' : null,
      ],
    )
    return reply.code(201).send({ summaryId: result.rows[0].id })
  })

  app.post('/v1/students/:studentId/consent', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const parsed = z.object({
      channel: z.enum(['call', 'whatsapp', 'email', 'sms']),
      status: z.enum(['opted_in', 'opted_out']),
      source: z.string().trim().max(200).optional(),
      evidence: z.string().trim().max(2000).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the consent details.' })
    await pool.query(
      `INSERT INTO communication_consents (organization_id, student_id, channel, status, source, evidence, recorded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (student_id, channel) DO UPDATE SET status = EXCLUDED.status, source = EXCLUDED.source,
         evidence = EXCLUDED.evidence, recorded_by = EXCLUDED.recorded_by, recorded_at = now()`,
      [
        access.organizationId, access.student.id, parsed.data.channel, parsed.data.status,
        parsed.data.source ?? null, parsed.data.evidence ?? null, access.session.userId,
      ],
    )
    const preferenceValue = parsed.data.status === 'opted_in'
    await pool.query(
      `UPDATE students SET communication_preferences = jsonb_set(communication_preferences, $2, $3::jsonb, true),
         updated_at = now() WHERE id = $1`,
      [access.student.id, `{${parsed.data.channel}}`, JSON.stringify(preferenceValue)],
    )
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'student.consent_recorded',
      entityType: 'student',
      entityId: access.student.id,
      after: parsed.data,
      ip: request.ip,
    })
    return reply.send({ recorded: true })
  })

  app.get('/v1/students/:studentId/messages', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const result = await pool.query(
      `SELECT id, status, provider, to_phone AS "toPhone", error, sent_at AS "sentAt",
              delivered_at AS "deliveredAt", created_at AS "createdAt"
         FROM whatsapp_messages WHERE student_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [access.student.id],
    )
    return reply.send({ messages: result.rows })
  })

  app.post('/v1/students/:studentId/messages', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const parsed = z.object({
      templateId: z.string().uuid().optional(),
      body: z.string().trim().min(1).max(4000).optional(),
      mediaUrl: z.string().url().max(4000).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the message details.' })
    const consentRow = await pool.query<{ status: string }>(
      `SELECT status FROM communication_consents WHERE student_id = $1 AND channel = 'whatsapp'`,
      [access.student.id],
    )
    const decision = canContact('whatsapp', {
      consent: access.student.consent,
      channelConsent: consentRow.rows[0]?.status as 'opted_in' | 'opted_out' | undefined,
      preferences: access.student.communication_preferences,
    })
    if (!decision.allowed) {
      return reply.code(409).send({ error: `WhatsApp message blocked: ${decision.reason}.`, reason: decision.reason })
    }
    const provider = tryGetWhatsAppProvider()
    if (!provider.provider) return reply.code(503).send({ error: provider.error })
    const result = await pool.query<{ id: string }>(
      `INSERT INTO whatsapp_messages (organization_id, student_id, to_phone, provider, status, payload)
       VALUES ($1,$2,$3,$4,'queued',$5) RETURNING id`,
      [
        access.organizationId, access.student.id, access.student.phone, provider.provider.name,
        JSON.stringify({ templateId: parsed.data.templateId ?? null, body: parsed.data.body ?? null, mediaUrl: parsed.data.mediaUrl ?? null }),
      ],
    )
    return reply.code(202).send({ messageId: result.rows[0].id, status: 'queued' })
  })

  app.post('/v1/students/:studentId/follow-ups', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const parsed = z.object({
      kind: z.enum(['call', 'whatsapp', 'email']).default('call'),
      dueAt: z.string().datetime(),
      notes: z.string().trim().max(2000).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Choose a valid follow-up date.' })
    const sequence = await pool.query<{ next: string }>(
      `SELECT COALESCE(max(sequence), 0) + 1 AS next FROM follow_up_tasks
        WHERE student_id = $1 AND kind = $2`,
      [access.student.id, parsed.data.kind],
    )
    const result = await pool.query<{ id: string }>(
      `INSERT INTO follow_up_tasks (organization_id, student_id, counsellor_id, kind, sequence, due_at, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$3) RETURNING id`,
      [
        access.organizationId, access.student.id, access.session.userId, parsed.data.kind,
        Number(sequence.rows[0].next), parsed.data.dueAt, parsed.data.notes ?? null,
      ],
    )
    await pool.query(
      `INSERT INTO follow_up_history (organization_id, task_id, action, actor_id) VALUES ($1,$2,'scheduled',$3)`,
      [access.organizationId, result.rows[0].id, access.session.userId],
    )
    await pool.query(`UPDATE students SET follow_up_status = 'scheduled', updated_at = now() WHERE id = $1`, [access.student.id])
    return reply.code(201).send({ followUpId: result.rows[0].id })
  })

  app.get('/v1/students/:studentId/follow-ups', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const result = await pool.query(
      `SELECT id, kind, sequence, due_at AS "dueAt", status, notes, completed_at AS "completedAt"
         FROM follow_up_tasks WHERE student_id = $1 ORDER BY due_at DESC`,
      [access.student.id],
    )
    return reply.send({ followUps: result.rows })
  })
}
