import type { Pool, PoolClient } from 'pg'
import { ADMIN_ROLES, hasRole, type AuthSession } from '../lib/authz.js'
import { tryGetSpeechProvider } from '../adapters/index.js'
import { buildAnalysis } from '../adapters/speech.js'
import type { ConversationAnalysis, SpeechAIProvider } from '../adapters/types.js'

export type RecordingRow = {
  id: string
  organizationId: string
  studentId: string | null
  callAttemptId: string | null
  provider: string
  storageProvider: string
  storageKey: string | null
  url: string | null
  mimeType: string | null
  sizeBytes: number | null
  durationSeconds: number | null
  status: 'pending' | 'available' | 'failed' | 'deleted'
  source: 'telephony_webhook' | 'manual' | 'storage_upload'
  transcriptId: string | null
  createdBy: string | null
  createdAt: string
  updatedAt: string
  studentName?: string | null
  counsellorName?: string | null
}

interface RecordingDbRow {
  id: string
  organization_id: string
  student_id: string | null
  call_attempt_id: string | null
  provider: string
  storage_provider: string
  storage_key: string | null
  url: string | null
  mime_type: string | null
  size_bytes: string | number | null
  duration_seconds: number | null
  status: RecordingRow['status']
  source: RecordingRow['source']
  transcript_id: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  student_name?: string | null
  counsellor_name?: string | null
}

function mapRecording(row: RecordingDbRow): RecordingRow {
  return {
    id: row.id,
    organizationId: row.organization_id,
    studentId: row.student_id,
    callAttemptId: row.call_attempt_id,
    provider: row.provider,
    storageProvider: row.storage_provider,
    storageKey: row.storage_key,
    url: row.url,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes),
    durationSeconds: row.duration_seconds,
    status: row.status,
    source: row.source,
    transcriptId: row.transcript_id,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    studentName: row.student_name ?? undefined,
    counsellorName: row.counsellor_name ?? undefined,
  }
}

const RECORDING_COLUMNS = `r.id, r.organization_id, r.student_id, r.call_attempt_id, r.provider,
  r.storage_provider, r.storage_key, r.url, r.mime_type, r.size_bytes, r.duration_seconds,
  r.status, r.source, r.transcript_id, r.created_by, r.created_at, r.updated_at`

export interface CreateRecordingInput {
  organizationId: string
  studentId?: string | null
  callAttemptId?: string | null
  provider?: string
  storageProvider?: string
  storageKey?: string | null
  url?: string | null
  mimeType?: string | null
  sizeBytes?: number | null
  durationSeconds?: number | null
  status?: RecordingRow['status']
  source?: RecordingRow['source']
  createdBy?: string | null
}

export async function createRecording(
  db: Pool | PoolClient,
  input: CreateRecordingInput,
): Promise<RecordingRow> {
  const result = await db.query<RecordingDbRow>(
    `INSERT INTO call_recordings (organization_id, student_id, call_attempt_id, provider,
       storage_provider, storage_key, url, mime_type, size_bytes, duration_seconds, status, source, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING *`,
    [
      input.organizationId,
      input.studentId ?? null,
      input.callAttemptId ?? null,
      input.provider ?? 'mock',
      input.storageProvider ?? (input.url ? 'telephony' : 'mock'),
      input.storageKey ?? null,
      input.url ?? null,
      input.mimeType ?? null,
      input.sizeBytes ?? null,
      input.durationSeconds ?? null,
      input.status ?? (input.url ? 'available' : 'pending'),
      input.source ?? 'manual',
      input.createdBy ?? null,
    ],
  )
  return mapRecording(result.rows[0])
}

/**
 * Stores a recording URL delivered by the telephony status webhook and links
 * it back to the call attempt. Repeated webhook deliveries are deduplicated.
 */
export async function captureTelephonyRecording(
  db: Pool | PoolClient,
  input: {
    organizationId: string
    studentId: string | null
    callAttemptId: string
    provider: string
    url: string
    mimeType?: string | null
    sizeBytes?: number | null
    durationSeconds?: number | null
  },
): Promise<RecordingRow> {
  const existing = await db.query<RecordingDbRow>(
    `SELECT * FROM call_recordings WHERE call_attempt_id = $1 AND url = $2 AND organization_id = $3 LIMIT 1`,
    [input.callAttemptId, input.url, input.organizationId],
  )
  if (existing.rows[0]) {
    await db.query(
      `UPDATE voice_call_attempts SET recording_url = COALESCE(recording_url, $3) WHERE id = $1 AND organization_id = $2`,
      [input.callAttemptId, input.organizationId, input.url],
    )
    return mapRecording(existing.rows[0])
  }
  const created = await createRecording(db, {
    organizationId: input.organizationId,
    studentId: input.studentId,
    callAttemptId: input.callAttemptId,
    provider: input.provider,
    storageProvider: 'telephony',
    url: input.url,
    mimeType: input.mimeType ?? null,
    sizeBytes: input.sizeBytes ?? null,
    durationSeconds: input.durationSeconds ?? null,
    status: 'available',
    source: 'telephony_webhook',
    createdBy: null,
  })
  await db.query(
    `UPDATE voice_call_attempts SET recording_url = COALESCE(recording_url, $3) WHERE id = $1 AND organization_id = $2`,
    [input.callAttemptId, input.organizationId, input.url],
  )
  return created
}

export interface RecordingWithAccess {
  recording: RecordingRow
  access: 'admin' | 'assigned_counsellor' | 'creator'
  canPlay: boolean
  playbackUrl: string | null
}

/**
 * Resolves a recording and verifies role access: admins/managers may access
 * every recording in their organization; counsellors only recordings of
 * students assigned to them (or recordings they attached themselves).
 */
export async function findRecordingForUser(
  db: Pool | PoolClient,
  input: { organizationId: string; recordingId: string; session: AuthSession },
): Promise<RecordingWithAccess | null> {
  const result = await db.query<RecordingDbRow & { assigned_counselor_id: string | null }>(
    `SELECT ${RECORDING_COLUMNS}, s.assigned_counselor_id, s.full_name AS student_name
       FROM call_recordings r
       LEFT JOIN students s ON s.id = r.student_id
      WHERE r.id = $1 AND r.organization_id = $2`,
    [input.recordingId, input.organizationId],
  )
  const row = result.rows[0]
  if (!row) return null
  let access: RecordingWithAccess['access'] | null = null
  if (hasRole(input.session, ADMIN_ROLES)) access = 'admin'
  else if (row.assigned_counselor_id === input.session.userId) access = 'assigned_counsellor'
  else if (row.created_by && row.created_by === input.session.userId) access = 'creator'
  if (!access) return null
  const recording = mapRecording(row)
  const canPlay = recording.status === 'available' && Boolean(recording.url)
  return { recording, access, canPlay, playbackUrl: canPlay ? recording.url : null }
}

export async function listRecordings(
  db: Pool | PoolClient,
  input: {
    organizationId: string
    session: AuthSession
    studentId?: string | null
    limit: number
    offset: number
  },
): Promise<RecordingRow[]> {
  const isAdmin = hasRole(input.session, ADMIN_ROLES)
  const result = await db.query<RecordingDbRow>(
    `SELECT ${RECORDING_COLUMNS}, s.full_name AS student_name, u.full_name AS counsellor_name
       FROM call_recordings r
       LEFT JOIN students s ON s.id = r.student_id
       LEFT JOIN users u ON u.id = s.assigned_counselor_id
      WHERE r.organization_id = $1
        AND ($2::uuid IS NULL OR r.student_id = $2::uuid)
        AND ($3::boolean OR s.assigned_counselor_id = $4 OR r.created_by = $4)
      ORDER BY r.created_at DESC
      LIMIT $5 OFFSET $6`,
    [input.organizationId, input.studentId ?? null, isAdmin, input.session.userId, input.limit, input.offset],
  )
  return result.rows.map(mapRecording)
}

export interface TranscriptionOutcome {
  status: 'ready' | 'failed'
  transcriptId: string
  summaryId: string | null
  provider: string
  error?: string
  model?: string
}

export function deriveSummaryFromAnalysis(analysis: ConversationAnalysis, transcript: string): {
  summary: string
  interestLevel: 'low' | 'medium' | 'high' | null
  budgetConcern: boolean | null
  admissionTimeline: string | null
  followUpRecommendation: string | null
  rejectionReason: string | null
} {
  return {
    summary: analysis.summary.trim() || transcript.trim().slice(0, 500) || 'No conversation content was detected.',
    interestLevel: analysis.interestLevel,
    budgetConcern: analysis.budgetConcern,
    admissionTimeline: analysis.admissionTimeline,
    followUpRecommendation: analysis.followUpRecommendation,
    rejectionReason: analysis.rejection?.reason ?? null,
  }
}

async function failTranscription(
  db: Pool | PoolClient,
  transcriptId: string,
  provider: string,
  error: string,
): Promise<TranscriptionOutcome> {
  await db.query(
    `UPDATE call_transcripts SET status = 'failed', provider = $2, error = $3, updated_at = now() WHERE id = $1`,
    [transcriptId, provider, error],
  )
  return { status: 'failed', transcriptId, summaryId: null, provider, error }
}

/**
 * Transcribes a recording URL and drafts an AI summary for counsellor review.
 * Mock speech providers never pretend to transcribe audio: the transcript is
 * marked failed with an explicit configuration message. When a live provider
 * implements transcription, the transcript and draft summary are persisted.
 */
export async function transcribeRecording(
  db: Pool | PoolClient,
  input: {
    organizationId: string
    recordingId: string
    providerOverride?: SpeechAIProvider
    language?: string | null
  },
): Promise<TranscriptionOutcome | null> {
  const recordingResult = await db.query<RecordingDbRow>(
    `SELECT * FROM call_recordings WHERE id = $1 AND organization_id = $2`,
    [input.recordingId, input.organizationId],
  )
  const recording = recordingResult.rows[0]
  if (!recording) return null

  const existing = await db.query<{ id: string; status: string }>(
    `SELECT id, status FROM call_transcripts WHERE recording_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [recording.id],
  )
  const resolved = input.providerOverride
    ? { provider: input.providerOverride, error: null as string | null }
    : tryGetSpeechProvider()
  const providerName = resolved.provider?.name ?? 'unavailable'

  if (existing.rows[0]?.status === 'ready') {
    const summary = await db.query<{ id: string }>(
      `SELECT id FROM call_summaries WHERE transcript_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [existing.rows[0].id],
    )
    return {
      status: 'ready',
      transcriptId: existing.rows[0].id,
      summaryId: summary.rows[0]?.id ?? null,
      provider: providerName,
    }
  }

  let transcriptId: string
  if (existing.rows[0]) {
    transcriptId = existing.rows[0].id
    await db.query(
      `UPDATE call_transcripts SET status = 'pending', provider = $2, error = NULL, updated_at = now() WHERE id = $1`,
      [transcriptId, providerName],
    )
  } else {
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO call_transcripts (organization_id, student_id, call_attempt_id, call_attempt_id_ref,
         recording_id, language, provider, status)
       VALUES ($1,$2,$3,$3,$4,$5,$6,'pending') RETURNING id`,
      [
        input.organizationId, recording.student_id, recording.call_attempt_id,
        recording.id, input.language ?? null, providerName,
      ],
    )
    transcriptId = inserted.rows[0].id
  }
  await db.query(
    `UPDATE call_recordings SET transcript_id = $2, updated_at = now() WHERE id = $1`,
    [recording.id, transcriptId],
  )

  if (!resolved.provider) {
    return failTranscription(db, transcriptId, providerName, resolved.error ?? 'Speech AI provider is unavailable.')
  }
  const speech = resolved.provider
  if (!speech.live) {
    return failTranscription(
      db,
      transcriptId,
      speech.name,
      'Automatic transcription needs a live speech-to-text provider; the configured provider is mock.',
    )
  }
  if (!recording.url) {
    return failTranscription(db, transcriptId, speech.name, 'Recording has no downloadable URL.')
  }

  try {
    const response = await fetch(recording.url, { signal: AbortSignal.timeout(60_000) })
    if (!response.ok) {
      throw new Error(`Recording download failed with HTTP ${response.status}.`)
    }
    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length === 0) throw new Error('Recording download returned an empty file.')
    const transcribed = await speech.transcribeAudio(buffer, input.language ?? undefined)
    const text = transcribed.text.trim()
    if (!text) throw new Error('Speech provider returned an empty transcript.')
    let analysis: ConversationAnalysis
    let model = speech.name
    try {
      analysis = await speech.analyzeConversation(text)
    } catch {
      // The live provider does not expose verified conversation analysis yet;
      // fall back to the transparent local deterministic extractor.
      analysis = buildAnalysis(text)
      model = 'deterministic-v1'
    }
    const derived = deriveSummaryFromAnalysis(analysis, text)
    await db.query(
      `UPDATE call_transcripts SET status = 'ready', transcript = $2, provider = $3, provider_ref = $4,
         raw = $5, error = NULL, updated_at = now() WHERE id = $1`,
      [
        transcriptId, text, speech.name, recording.storage_key ?? recording.url,
        JSON.stringify({ recordingId: recording.id, analysis, mock: transcribed.mock }),
      ],
    )
    const summaryResult = await db.query<{ id: string }>(
      `INSERT INTO call_summaries (organization_id, student_id, transcript_id, call_attempt_id, summary,
         interest_level, budget_concern, admission_timeline, follow_up_recommendation, rejection_reason,
         source, review_status, model)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ai','draft',$11) RETURNING id`,
      [
        input.organizationId, recording.student_id, transcriptId, recording.call_attempt_id,
        derived.summary, derived.interestLevel, derived.budgetConcern, derived.admissionTimeline,
        derived.followUpRecommendation, derived.rejectionReason, model,
      ],
    )
    return {
      status: 'ready',
      transcriptId,
      summaryId: summaryResult.rows[0].id,
      provider: speech.name,
      model,
    }
  } catch (error) {
    return failTranscription(
      db,
      transcriptId,
      speech.name,
      error instanceof Error ? error.message : 'Transcription failed.',
    )
  }
}

/**
 * Scheduler job: attempts transcription for available recordings that do not
 * have a transcript yet. Failures are stored on the transcript and not retried
 * in a tight loop.
 */
export async function processPendingRecordings(db: Pool): Promise<{ attempted: number; ready: number; failed: number }> {
  const pending = await db.query<{ id: string; organization_id: string }>(
    `SELECT id, organization_id FROM call_recordings
      WHERE status = 'available' AND transcript_id IS NULL AND url IS NOT NULL
      ORDER BY created_at LIMIT 20`,
  )
  let ready = 0
  let failed = 0
  for (const row of pending.rows) {
    try {
      const outcome = await transcribeRecording(db, { organizationId: row.organization_id, recordingId: row.id })
      if (outcome?.status === 'ready') ready += 1
      else failed += 1
    } catch {
      failed += 1
    }
  }
  return { attempted: pending.rowCount ?? 0, ready, failed }
}
