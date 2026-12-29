import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { pool } from '../lib/clients.js'
import {
  ADMIN_ROLES,
  hasRole,
  parsePagination,
  requireSession,
  resolveOrganizationId,
} from '../lib/authz.js'
import { writeAudit } from '../lib/audit.js'
import { tryGetStorageProvider } from '../adapters/index.js'
import {
  createRecording,
  findRecordingForUser,
  listRecordings,
  transcribeRecording,
} from '../services/recordings.js'
import { updateCallSummary, type SummaryPatch } from '../services/summaries.js'

function parseId(value: unknown): string | null {
  const parsed = z.string().uuid().safeParse(value)
  return parsed.success ? parsed.data : null
}

async function resolveStudentAccess(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<{ session: NonNullable<FastifyRequest['session']>; organizationId: string; studentId: string } | null> {
  const session = requireSession(request, reply)
  if (!session) return null
  const organizationId = resolveOrganizationId(request, reply, session)
  if (!organizationId) return null
  const studentId = parseId((request.params as { studentId?: unknown }).studentId)
  if (!studentId) {
    void reply.code(400).send({ error: 'Invalid student id.' })
    return null
  }
  const student = await pool.query<{ id: string; assigned_counselor_id: string | null }>(
    `SELECT id, assigned_counselor_id FROM students
      WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL`,
    [studentId, organizationId],
  )
  if (!student.rowCount) {
    void reply.code(404).send({ error: 'Student not found.' })
    return null
  }
  if (!hasRole(session, ADMIN_ROLES) && student.rows[0].assigned_counselor_id !== session.userId) {
    void reply.code(403).send({ error: 'This student is not assigned to you.' })
    return null
  }
  return { session, organizationId, studentId }
}

export async function registerRecordingRoutes(app: FastifyInstance): Promise<void> {
  app.get('/v1/recordings', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const studentId = typeof query.studentId === 'string' && z.string().uuid().safeParse(query.studentId).success
      ? query.studentId
      : null
    const recordings = await listRecordings(pool, { organizationId, session, studentId, limit, offset })
    return reply.send({ recordings, limit, offset })
  })

  app.get('/v1/recordings/:recordingId', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const recordingId = parseId((request.params as { recordingId?: unknown }).recordingId)
    if (!recordingId) return reply.code(400).send({ error: 'Invalid recording id.' })
    const found = await findRecordingForUser(pool, { organizationId, recordingId, session })
    if (!found) return reply.code(404).send({ error: 'Recording not found.' })
    let transcript: Record<string, unknown> | null = null
    let summaries: Array<Record<string, unknown>> = []
    if (found.recording.transcriptId) {
      const transcriptResult = await pool.query(
        `SELECT id, recording_id AS "recordingId", call_attempt_id_ref AS "callAttemptId",
                language, provider, status, transcript, error, created_at AS "createdAt",
                updated_at AS "updatedAt"
           FROM call_transcripts WHERE id = $1 AND organization_id = $2`,
        [found.recording.transcriptId, organizationId],
      )
      transcript = transcriptResult.rows[0] ?? null
      const summariesResult = await pool.query(
        `SELECT id, summary, interest_level AS "interestLevel", budget_concern AS "budgetConcern",
                admission_timeline AS "admissionTimeline",
                follow_up_recommendation AS "followUpRecommendation",
                rejection_reason AS "rejectionReason", source, review_status AS "reviewStatus",
                review_note AS "reviewNote", edit_count AS "editCount", model,
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM call_summaries
          WHERE transcript_id = $1 AND organization_id = $2
          ORDER BY created_at DESC`,
        [found.recording.transcriptId, organizationId],
      )
      summaries = summariesResult.rows
    }
    return reply.send({ ...found, transcript, summaries })
  })

  /**
   * Attaches a recording to a student. A direct URL becomes immediately
   * playable (`manual` source). Without a URL, a storage upload target is
   * requested; in mock storage mode the metadata is saved as `pending`
   * because no bytes can be uploaded to a mock target.
   */
  app.post('/v1/students/:studentId/recordings', async (request, reply) => {
    const access = await resolveStudentAccess(request, reply)
    if (!access) return
    const parsed = z.object({
      url: z.string().url().max(4000).optional(),
      callAttemptId: z.string().uuid().optional(),
      durationSeconds: z.number().int().min(0).max(36_000).optional(),
      mimeType: z.string().trim().max(200).optional(),
      fileName: z.string().trim().min(1).max(300).optional(),
      sizeBytes: z.number().int().nonnegative().max(2_000_000_000).optional(),
    }).safeParse(request.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: 'Check the recording details.' })
    const input = parsed.data
    if (input.callAttemptId) {
      const attempt = await pool.query(
        `SELECT 1 FROM voice_call_attempts
          WHERE id = $1 AND organization_id = $2 AND student_id = $3`,
        [input.callAttemptId, access.organizationId, access.studentId],
      )
      if (!attempt.rowCount) return reply.code(404).send({ error: 'Call attempt not found for this student.' })
    }
    if (!input.url && (!input.fileName || !input.mimeType)) {
      return reply.code(400).send({ error: 'Provide a recording URL, or a file name and MIME type for storage upload.' })
    }
    if (input.url) {
      const recording = await createRecording(pool, {
        organizationId: access.organizationId,
        studentId: access.studentId,
        callAttemptId: input.callAttemptId ?? null,
        provider: 'manual',
        storageProvider: 'manual_url',
        url: input.url,
        mimeType: input.mimeType ?? null,
        sizeBytes: input.sizeBytes ?? null,
        durationSeconds: input.durationSeconds ?? null,
        status: 'available',
        source: 'manual',
        createdBy: access.session.userId,
      })
      await writeAudit(pool, {
        organizationId: access.organizationId,
        actorId: access.session.userId,
        action: 'recording.attached',
        entityType: 'student',
        entityId: access.studentId,
        after: { recordingId: recording.id, source: 'manual' },
        ip: request.ip,
      })
      return reply.code(201).send({
        recording,
        upload: null,
        note: 'Recording URL saved. Playback uses the attached URL.',
      })
    }
    const storage = tryGetStorageProvider()
    if (!storage.provider) return reply.code(503).send({ error: storage.error })
    const target = await storage.provider.createUploadTarget({
      organizationId: access.organizationId,
      fileName: input.fileName!,
      mimeType: input.mimeType!,
    })
    const recording = await createRecording(pool, {
      organizationId: access.organizationId,
      studentId: access.studentId,
      callAttemptId: input.callAttemptId ?? null,
      provider: 'storage',
      storageProvider: target.provider,
      storageKey: target.key,
      url: target.publicUrl,
      mimeType: input.mimeType!,
      sizeBytes: input.sizeBytes ?? null,
      durationSeconds: input.durationSeconds ?? null,
      status: target.uploadUrl ? 'pending' : 'pending',
      source: 'storage_upload',
      createdBy: access.session.userId,
    })
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'recording.upload_requested',
      entityType: 'student',
      entityId: access.studentId,
      after: { recordingId: recording.id, storageProvider: target.provider, mock: target.mock },
      ip: request.ip,
    })
    return reply.code(201).send({
      recording,
      upload: target,
      note: target.mock
        ? 'Mock storage: recording metadata saved; no audio bytes were uploaded and the recording is not playable.'
        : 'Upload the audio bytes to uploadUrl, then attach the public URL to make the recording playable.',
    })
  })

  /**
   * Requests transcription for an available recording. Mock speech providers
   * never fake a transcript: the attempt is stored as `failed` with an
   * explicit live-provider-required message.
   */
  app.post('/v1/recordings/:recordingId/transcribe', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const recordingId = parseId((request.params as { recordingId?: unknown }).recordingId)
    if (!recordingId) return reply.code(400).send({ error: 'Invalid recording id.' })
    const found = await findRecordingForUser(pool, { organizationId, recordingId, session })
    if (!found) return reply.code(404).send({ error: 'Recording not found.' })
    if (found.recording.status !== 'available' || !found.recording.url) {
      return reply.code(409).send({ error: 'Only an available recording with a playable URL can be transcribed.' })
    }
    const outcome = await transcribeRecording(pool, { organizationId, recordingId })
    if (!outcome) return reply.code(404).send({ error: 'Recording not found.' })
    return reply.send({
      transcription: outcome,
      ready: outcome.status === 'ready',
      note: outcome.status === 'failed'
        ? outcome.error ?? 'Transcription failed.'
        : 'Transcript and draft summary are ready for counsellor review.',
    })
  })

  /**
   * Edits or reviews a call summary. Admins and admission managers can update
   * any summary in their tenant; counsellors only summaries for students
   * currently assigned to them.
   */
  app.patch('/v1/summaries/:summaryId', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const summaryId = parseId((request.params as { summaryId?: unknown }).summaryId)
    if (!summaryId) return reply.code(400).send({ error: 'Invalid summary id.' })
    const parsed = z.object({
      summary: z.string().trim().min(1).max(4000).optional(),
      interestLevel: z.enum(['low', 'medium', 'high']).nullable().optional(),
      budgetConcern: z.boolean().nullable().optional(),
      admissionTimeline: z.string().trim().max(200).nullable().optional(),
      followUpRecommendation: z.string().trim().max(1000).nullable().optional(),
      rejectionReason: z.string().trim().max(200).nullable().optional(),
      reviewStatus: z.enum(['draft', 'reviewed', 'rejected']).optional(),
      reviewNote: z.string().trim().max(2000).nullable().optional(),
    }).refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update.').safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Check the summary changes.', details: parsed.error.flatten() })
    }
    const patch: SummaryPatch = parsed.data
    const result = await updateCallSummary(pool, { organizationId, summaryId, session, patch })
    if (!result.ok) return reply.code(result.status).send({ error: result.error })
    await writeAudit(pool, {
      organizationId,
      actorId: session.userId,
      action: 'summary.updated',
      entityType: 'call_summary',
      entityId: summaryId,
      after: {
        reviewStatus: result.summary.reviewStatus,
        editCount: result.summary.editCount,
        changed: Object.keys(parsed.data),
      },
      ip: request.ip,
    })
    return reply.send({ summary: result.summary })
  })
}
