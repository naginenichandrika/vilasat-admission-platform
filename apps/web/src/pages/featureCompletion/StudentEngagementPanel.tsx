import { useCallback, useEffect, useState } from 'react'
import { FileAudio, PhoneCall, PlayCircle, Plus, RefreshCw, Save, Sparkles, X } from 'lucide-react'
import { apiRequest } from '../../apiClient'
import { Badge, EmptyPanel, ErrorNotice, Loading, Notice, errorMessage, formatDateTime } from '../common'
import {
  describeCallResponse,
  formatDuration,
  formatLabel,
  summaryDraftFrom,
  summaryPatchFromDraft,
  validateSummaryDraft,
  type CallHistoryRow,
  type InitiateCallResponse,
  type RecordingRow,
  type SummaryDraft,
  type SummaryRow,
  type TranscriptRow,
} from './featureCompletionModel'

interface AttachRecordingResponse {
  recording: RecordingRow
  upload: { provider?: string; mock?: boolean; uploadUrl?: string | null } | null
  note: string
}

interface TranscribeResponse {
  transcription: { status?: string; error?: string | null; transcript?: string | null }
  ready: boolean
  note: string
}

/**
 * API-mode student engagement panel: server call history with click-to-call,
 * recordings/transcripts and editable AI call summaries. Mounted inside the
 * student profile; hidden entirely in local demo mode.
 */
export function StudentEngagementPanel({
  apiMode,
  studentId,
  studentName,
  recordings = [],
  transcripts = [],
  summaries = [],
  onRefresh,
  onNotify,
  onError,
}: {
  apiMode: boolean
  studentId: string
  studentName: string
  recordings?: RecordingRow[]
  transcripts?: TranscriptRow[]
  summaries?: SummaryRow[]
  onRefresh: () => Promise<boolean> | void
  onNotify: (message: string) => void
  onError: (message: string) => void
}) {
  const [calls, setCalls] = useState<CallHistoryRow[]>([])
  const [callsLoading, setCallsLoading] = useState(false)
  const [callsError, setCallsError] = useState<string | null>(null)
  const [callerIdentity, setCallerIdentity] = useState('')
  const [calling, setCalling] = useState(false)
  const [callNotice, setCallNotice] = useState<string | null>(null)

  const [recordingUrl, setRecordingUrl] = useState('')
  const [recordingMime, setRecordingMime] = useState('')
  const [recordingDuration, setRecordingDuration] = useState('')
  const [recordingBusy, setRecordingBusy] = useState(false)
  const [recordingError, setRecordingError] = useState<string | null>(null)

  const [transcribingId, setTranscribingId] = useState<string | null>(null)
  const [transcribeMsg, setTranscribeMsg] = useState<string | null>(null)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<SummaryDraft | null>(null)
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [summaryBusy, setSummaryBusy] = useState(false)

  const loadCalls = useCallback(async () => {
    if (!apiMode) return
    setCallsLoading(true)
    setCallsError(null)
    try {
      const result = await apiRequest<{ calls: CallHistoryRow[] }>(
        `/v1/calls/history?studentId=${encodeURIComponent(studentId)}&limit=25`,
      )
      setCalls(result.calls ?? [])
    } catch (loadError) {
      setCallsError(errorMessage(loadError))
    } finally {
      setCallsLoading(false)
    }
  }, [apiMode, studentId])

  useEffect(() => {
    setCallNotice(null)
    setTranscribeMsg(null)
    setEditingId(null)
    setDraft(null)
    setSummaryError(null)
    setRecordingError(null)
    void loadCalls()
  }, [loadCalls])

  if (!apiMode) return null

  async function refreshAll() {
    await Promise.all([Promise.resolve(onRefresh()), loadCalls()])
  }

  async function startCall() {
    setCalling(true)
    setCallsError(null)
    setCallNotice(null)
    try {
      const result = await apiRequest<InitiateCallResponse>('/v1/calls', {
        method: 'POST',
        body: JSON.stringify({
          studentId,
          callerIdentity: callerIdentity.trim() || undefined,
        }),
      })
      setCallNotice(describeCallResponse(result))
      await refreshAll()
    } catch (callError) {
      setCallsError(errorMessage(callError))
    } finally {
      setCalling(false)
    }
  }

  async function attachRecording() {
    const url = recordingUrl.trim()
    if (!url) {
      setRecordingError('Enter a direct recording URL (https://…) to attach.')
      return
    }
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('bad protocol')
    } catch {
      setRecordingError('Recording URL must be a valid http(s) link.')
      return
    }
    const duration = Number(recordingDuration)
    setRecordingBusy(true)
    setRecordingError(null)
    try {
      const body: Record<string, unknown> = { url }
      if (recordingMime.trim()) body.mimeType = recordingMime.trim()
      if (recordingDuration.trim() && Number.isFinite(duration) && duration >= 0) body.durationSeconds = Math.round(duration)
      const result = await apiRequest<AttachRecordingResponse>(`/v1/students/${studentId}/recordings`, {
        method: 'POST',
        body: JSON.stringify(body),
      })
      setRecordingUrl('')
      setRecordingMime('')
      setRecordingDuration('')
      onNotify(result.note || 'Recording attached.')
      await refreshAll()
    } catch (attachError) {
      setRecordingError(errorMessage(attachError))
    } finally {
      setRecordingBusy(false)
    }
  }

  async function transcribe(recordingId: string) {
    setTranscribingId(recordingId)
    setTranscribeMsg(null)
    try {
      const result = await apiRequest<TranscribeResponse>(`/v1/recordings/${recordingId}/transcribe`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
      setTranscribeMsg(result.note || (result.ready ? 'Transcript ready.' : 'Transcription did not produce a transcript.'))
      await refreshAll()
    } catch (transcribeError) {
      onError(errorMessage(transcribeError))
    } finally {
      setTranscribingId(null)
    }
  }

  function beginEdit(summary: SummaryRow) {
    setEditingId(summary.id)
    setDraft(summaryDraftFrom(summary))
    setSummaryError(null)
  }

  async function saveSummary(summaryId: string) {
    if (!draft) return
    const validation = validateSummaryDraft(draft)
    if (validation) {
      setSummaryError(validation)
      return
    }
    setSummaryBusy(true)
    setSummaryError(null)
    try {
      await apiRequest(`/v1/summaries/${summaryId}`, {
        method: 'PATCH',
        body: JSON.stringify(summaryPatchFromDraft(draft)),
      })
      setEditingId(null)
      setDraft(null)
      onNotify('Call summary saved. Review status and edits were recorded.')
      await refreshAll()
    } catch (saveError) {
      setSummaryError(errorMessage(saveError))
    } finally {
      setSummaryBusy(false)
    }
  }

  return (
    <section className="sp-card" style={{ marginTop: 16 }} data-testid="student-engagement-panel">
      <div className="sp-card-head">
        <h3><PhoneCall size={17} /> Calls, Recordings &amp; AI Summary Review</h3>
        <button type="button" className="sm-btn sm-btn-outline sm-btn-sm" onClick={() => void refreshAll()}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {/* Click-to-call */}
      <div className="inline-form" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
        <input
          aria-label="Caller identity override"
          placeholder="Caller ID override (optional, e.g. +911140000000)"
          value={callerIdentity}
          onChange={(event) => setCallerIdentity(event.target.value)}
          style={{ minWidth: 240 }}
        />
        <button
          type="button"
          className="sm-btn sm-btn-primary sm-btn-sm"
          disabled={calling}
          onClick={() => void startCall()}
          data-testid="click-to-call"
        >
          <PhoneCall size={14} /> {calling ? 'Starting…' : `Call ${studentName || 'student'}`}
        </button>
      </div>
      <p className="field-hint" style={{ marginTop: 0 }}>
        Caller ID is sent only when you override it; otherwise the server picks campaign college → student preference →
        organization default. Mock telephony records a simulated attempt and never places a real call.
      </p>
      {callNotice && <Notice kind="info">{callNotice}</Notice>}
      {callsError && <ErrorNotice message={callsError} onRetry={() => void loadCalls()} />}

      {/* Call history */}
      <div className="section-head" style={{ marginTop: 12 }}>
        <h4 style={{ margin: 0 }}>Server call history</h4>
        <span className="muted">{calls.length} attempt{calls.length === 1 ? '' : 's'}</span>
      </div>
      {callsLoading && <Loading label="Loading call history…" />}
      {!callsLoading && calls.length === 0 && !callsError && (
        <p className="muted" style={{ fontSize: 13 }}>No server call attempts recorded for this student yet.</p>
      )}
      {calls.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Started</th><th>Outcome</th><th>Counsellor</th><th>Caller ID</th><th>Duration</th><th>Recording / Transcript</th>
              </tr>
            </thead>
            <tbody>
              {calls.map((call) => (
                <tr key={call.id}>
                  <td>{formatDateTime(call.startedAt ?? call.createdAt ?? null)}</td>
                  <td>{call.outcome ? <Badge value={call.outcome} /> : <span className="muted">In progress</span>}</td>
                  <td>{call.counsellorName ?? '—'}</td>
                  <td>{call.callerIdentity ?? '—'}</td>
                  <td>{call.durationSeconds != null ? formatDuration(call.durationSeconds) : '—'}</td>
                  <td>
                    {call.recordingStatus ? (
                      <span className="muted">
                        Recording: {call.recordingStatus}
                        {call.transcriptStatus ? ` · Transcript: ${call.transcriptStatus}` : ''}
                      </span>
                    ) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Recordings */}
      <div className="section-head" style={{ marginTop: 18 }}>
        <h4 style={{ margin: 0 }}><FileAudio size={15} /> Recordings ({recordings.length})</h4>
      </div>
      <div className="form-grid" style={{ alignItems: 'end' }}>
        <div className="field" style={{ gridColumn: 'span 2' }}>
          <label htmlFor="engagement-recording-url">Attach recording URL</label>
          <input
            id="engagement-recording-url"
            placeholder="https://storage.example.test/recordings/call-1.mp3"
            value={recordingUrl}
            onChange={(event) => { setRecordingUrl(event.target.value); setRecordingError(null) }}
          />
        </div>
        <div className="field">
          <label htmlFor="engagement-recording-mime">MIME type (optional)</label>
          <input id="engagement-recording-mime" placeholder="audio/mpeg" value={recordingMime} onChange={(event) => setRecordingMime(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="engagement-recording-duration">Duration seconds (optional)</label>
          <input id="engagement-recording-duration" type="number" min="0" value={recordingDuration} onChange={(event) => setRecordingDuration(event.target.value)} />
        </div>
      </div>
      <div className="in-row-actions" style={{ marginTop: 8 }}>
        <button type="button" className="sm-btn sm-btn-outline sm-btn-sm" disabled={recordingBusy} onClick={() => void attachRecording()}>
          <Plus size={14} /> {recordingBusy ? 'Attaching…' : 'Attach recording URL'}
        </button>
      </div>
      <p className="field-hint">
        Direct URLs make a recording immediately playable. Binary file uploads need a live object-storage provider and
        credentials configured on the server; mock storage stores metadata only and is never playable.
      </p>
      {recordingError && <ErrorNotice message={recordingError} />}
      {transcribeMsg && <Notice kind="warning">{transcribeMsg}</Notice>}

      {recordings.length === 0 && <p className="muted" style={{ fontSize: 13 }}>No recordings attached yet.</p>}
      {recordings.length > 0 && (
        <div className="sm-list-rows">
          {recordings.map((recording) => (
            <div key={recording.id} className="sm-list-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <strong>{recording.provider ?? 'recording'}</strong>
                  <Badge value={recording.status} />
                  <span className="muted" style={{ fontSize: 12 }}>
                    {formatDateTime(recording.createdAt)}
                    {recording.durationSeconds != null ? ` · ${formatDuration(recording.durationSeconds)}` : ''}
                    {recording.sizeBytes != null ? ` · ${Math.round(recording.sizeBytes / 1024)} KB` : ''}
                    {recording.mimeType ? ` · ${recording.mimeType}` : ''}
                  </span>
                </div>
                {recording.status === 'available' && recording.url && (
                  <button
                    type="button"
                    className="sm-btn sm-btn-outline sm-btn-sm"
                    disabled={transcribingId === recording.id}
                    onClick={() => void transcribe(recording.id)}
                  >
                    <Sparkles size={14} /> {transcribingId === recording.id ? 'Transcribing…' : 'Request transcription'}
                  </button>
                )}
              </div>
              {recording.status === 'available' && recording.url ? (
                <audio controls preload="none" src={recording.url} style={{ width: '100%' }} data-testid={`recording-audio-${recording.id}`}>
                  <track kind="captions" />
                </audio>
              ) : (
                <span className="muted" style={{ fontSize: 12 }}>
                  {recording.status === 'failed'
                    ? 'Recording failed and cannot be played.'
                    : recording.status === 'deleted'
                      ? 'Recording was deleted.'
                      : 'Recording is pending storage upload and is not playable yet.'}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Transcripts */}
      <div className="section-head" style={{ marginTop: 18 }}>
        <h4 style={{ margin: 0 }}><PlayCircle size={15} /> Transcripts ({transcripts.length})</h4>
      </div>
      {transcripts.length === 0 && (
        <p className="muted" style={{ fontSize: 13 }}>
          No transcripts recorded. Request a transcription on an available recording; mock speech providers fail
          truthfully instead of inventing a transcript.
        </p>
      )}
      {transcripts.map((transcript) => (
        <div key={transcript.id} className="sm-list-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Badge value={transcript.status} />
            <span className="muted" style={{ fontSize: 12 }}>
              {transcript.provider ?? 'speech'} · {transcript.language ?? 'language n/a'} · {formatDateTime(transcript.createdAt)}
            </span>
          </div>
          {transcript.transcript ? (
            <p className="sm-note-text" style={{ whiteSpace: 'pre-wrap' }}>{transcript.transcript}</p>
          ) : (
            <p className="sm-note-text">{transcript.error || 'No transcript text available.'}</p>
          )}
        </div>
      ))}

      {/* AI Summaries */}
      <div className="section-head" style={{ marginTop: 18 }}>
        <h4 style={{ margin: 0 }}><Sparkles size={15} /> AI call summaries ({summaries.length})</h4>
      </div>
      {summaries.length === 0 && (
        <EmptyPanel
          title="No AI summaries yet"
          detail="Summaries appear after a ready transcript is analysed. Every generated summary starts as a draft for human review."
        />
      )}
      {summaries.map((summary) => {
        const isEditing = editingId === summary.id
        return (
          <div key={summary.id} className="sm-list-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }} data-testid={`summary-card-${summary.id}`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Badge value={summary.reviewStatus ?? 'draft'} />
                <span className="muted" style={{ fontSize: 12 }}>
                  {formatLabel(summary.source)} · {formatDateTime(summary.createdAt ?? null)}
                  {typeof summary.editCount === 'number' ? ` · edits ${summary.editCount}` : ''}
                </span>
              </div>
              {!isEditing && (
                <button type="button" className="sm-btn sm-btn-outline sm-btn-sm" onClick={() => beginEdit(summary)}>
                  Edit / Review
                </button>
              )}
            </div>

            {!isEditing ? (
              <>
                <p className="sm-note-text" style={{ whiteSpace: 'pre-wrap' }}>{summary.summary}</p>
                <div className="muted" style={{ fontSize: 12, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <span>Interest: {summary.interestLevel ?? 'unknown'}</span>
                  <span>Budget concern: {summary.budgetConcern === true ? 'yes' : summary.budgetConcern === false ? 'no' : 'unknown'}</span>
                  <span>Timeline: {summary.admissionTimeline ?? '—'}</span>
                  <span>Rejection reason: {summary.rejectionReason ?? '—'}</span>
                </div>
                {summary.followUpRecommendation && (
                  <p className="sm-note-text">Recommended next step: {summary.followUpRecommendation}</p>
                )}
                {summary.reviewNote && <p className="sm-note-text">Review note: {summary.reviewNote}</p>}
              </>
            ) : draft && (
              <div className="setting-card" style={{ marginTop: 4 }}>
                {summaryError && <ErrorNotice message={summaryError} />}
                <div className="form-grid">
                  <div className="field full">
                    <label htmlFor={`summary-text-${summary.id}`}>Summary *</label>
                    <textarea
                      id={`summary-text-${summary.id}`}
                      rows={3}
                      value={draft.summary}
                      onChange={(event) => setDraft({ ...draft, summary: event.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`summary-interest-${summary.id}`}>Interest level</label>
                    <select
                      id={`summary-interest-${summary.id}`}
                      value={draft.interestLevel}
                      onChange={(event) => setDraft({ ...draft, interestLevel: event.target.value })}
                    >
                      <option value="">Unknown</option>
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor={`summary-budget-${summary.id}`}>Budget concern</label>
                    <select
                      id={`summary-budget-${summary.id}`}
                      value={draft.budgetConcern}
                      onChange={(event) => setDraft({ ...draft, budgetConcern: event.target.value as SummaryDraft['budgetConcern'] })}
                    >
                      <option value="unknown">Unknown</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor={`summary-timeline-${summary.id}`}>Admission timeline</label>
                    <input
                      id={`summary-timeline-${summary.id}`}
                      value={draft.admissionTimeline}
                      onChange={(event) => setDraft({ ...draft, admissionTimeline: event.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`summary-rejection-${summary.id}`}>Rejection reason</label>
                    <input
                      id={`summary-rejection-${summary.id}`}
                      value={draft.rejectionReason}
                      onChange={(event) => setDraft({ ...draft, rejectionReason: event.target.value })}
                    />
                  </div>
                  <div className="field full">
                    <label htmlFor={`summary-next-${summary.id}`}>Follow-up recommendation</label>
                    <input
                      id={`summary-next-${summary.id}`}
                      value={draft.followUpRecommendation}
                      onChange={(event) => setDraft({ ...draft, followUpRecommendation: event.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`summary-review-status-${summary.id}`}>Review status</label>
                    <select
                      id={`summary-review-status-${summary.id}`}
                      value={draft.reviewStatus}
                      onChange={(event) => setDraft({ ...draft, reviewStatus: event.target.value as SummaryDraft['reviewStatus'] })}
                    >
                      <option value="draft">Draft</option>
                      <option value="reviewed">Reviewed</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor={`summary-review-note-${summary.id}`}>Review note</label>
                    <input
                      id={`summary-review-note-${summary.id}`}
                      value={draft.reviewNote}
                      placeholder="Required when rejecting"
                      onChange={(event) => setDraft({ ...draft, reviewNote: event.target.value })}
                    />
                  </div>
                </div>
                <div className="in-row-actions" style={{ marginTop: 10 }}>
                  <button type="button" className="sm-btn sm-btn-primary sm-btn-sm" disabled={summaryBusy} onClick={() => void saveSummary(summary.id)}>
                    <Save size={14} /> {summaryBusy ? 'Saving…' : 'Save summary'}
                  </button>
                  <button type="button" className="sm-btn sm-btn-outline sm-btn-sm" disabled={summaryBusy} onClick={() => { setEditingId(null); setDraft(null); setSummaryError(null) }}>
                    <X size={14} /> Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )
      })}
    </section>
  )
}
