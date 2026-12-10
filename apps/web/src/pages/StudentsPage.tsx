import { useCallback, useEffect, useMemo, useState } from 'react'
import { MessageSquareText, PhoneCall, Plus, RefreshCw, Search, UserRoundPlus } from 'lucide-react'
import { apiRequest } from '../apiClient'
import {
  ApiRequired, Badge, Dialog, EmptyPanel, ErrorNotice, Loading, Notice, PageHeader,
  errorMessage, formatDate, formatDateTime,
} from './common'

interface ApiStudent {
  id: string
  full_name?: string
  fullName?: string
  phone: string
  email?: string | null
  city?: string | null
  status: string
  follow_up_status?: string
  followUpStatus?: string
  call_status?: string
  callStatus?: string
  consent?: boolean
  source?: string
  priority?: number
  preferred_course?: string | null
  preferredCourse?: string | null
  preferred_language?: string | null
  preferredLanguage?: string | null
  created_at?: string
  createdAt?: string
  updated_at?: string
  updatedAt?: string
  assigned_counselor_id?: string | null
  assignedCounselorId?: string | null
  counsellorName?: string | null
  collegeCount?: number
  call_attempt_count?: number
  callAttemptCount?: number
  rejection_reason?: string | null
  next_retry_at?: string | null
  [key: string]: unknown
}

interface Preference {
  id: string
  collegeId: string
  collegeName: string
  courseId: string | null
  courseName: string | null
  priority: number
  interestLevel: string
  status: string
  notes: string | null
}

interface FollowUp {
  id: string
  kind: string
  sequence: number
  dueAt: string
  status: string
  notes: string | null
  completedAt: string | null
}

interface Interaction {
  id: string
  kind: string
  direction: string | null
  outcome: string | null
  notes: string | null
  durationSeconds: number | null
  occurredAt: string
  counsellorName: string | null
}

interface Message {
  id: string
  status: string
  provider: string
  toPhone: string
  error: string | null
  sentAt: string | null
  createdAt: string
}

interface Detail {
  student: ApiStudent
  preferences: Preference[]
  assignment: { counsellorId: string; counsellorName: string; assignmentType: string } | null
  interactions: Interaction[]
  followUps: FollowUp[]
  summaries: Array<{ id: string; summary: string; interestLevel: string | null; rejectionReason: string | null; source: string; createdAt: string }>
  messages: Message[]
  campaigns: Array<{ id: string; name: string; status: string }>
}

interface Counsellor {
  id: string
  fullName: string
  email: string
  role: string
  activeLeads: number
}

interface College {
  id: string
  name: string
  city: string | null
}

const STATUS_OPTIONS = ['New', 'Eligible', 'Contacted', 'Interested', 'Callback requested', 'Not interested', 'Opted out', 'Unresolved', 'Admitted']
const OUTCOMES = ['Interested', 'Callback requested', 'Contacted', 'Not interested', 'No answer', 'Busy']
const REJECTION_REASONS = [
  'High fees', 'Different college preference', 'Different course preference', 'Already admitted elsewhere',
  'Parent disagreement', 'Location concerns', 'Not eligible', 'Admission timing', 'No longer interested', 'Other',
]
const CHANNELS = ['call', 'whatsapp', 'email', 'sms'] as const

function studentName(student: ApiStudent): string {
  return student.full_name ?? student.fullName ?? 'Unnamed student'
}

function followUpStatus(student: ApiStudent): string {
  return student.follow_up_status ?? student.followUpStatus ?? 'none'
}

function callStatus(student: ApiStudent): string {
  return student.call_status ?? student.callStatus ?? 'pending'
}

function assignedId(student: ApiStudent): string | null {
  return student.assigned_counselor_id ?? student.assignedCounselorId ?? null
}

function updatedAt(student: ApiStudent): string | undefined {
  return student.updated_at ?? student.updatedAt
}

export function StudentsPage({ apiMode, canManage }: { apiMode: boolean; canManage: boolean }) {
  const [students, setStudents] = useState<ApiStudent[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [colleges, setColleges] = useState<College[]>([])
  const [counsellors, setCounsellors] = useState<Counsellor[]>([])
  const [detail, setDetail] = useState<Detail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [modal, setModal] = useState<'create' | 'outcome' | 'reject' | 'preference' | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!apiMode) return
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ q: query, status })
      const result = await apiRequest<{ students: ApiStudent[]; total: number }>(`/v1/students?${params.toString()}`)
      setStudents(result.students)
      setTotal(result.total)
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }, [apiMode, query, status])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    if (!apiMode) return
    void apiRequest<{ colleges: College[] }>('/v1/colleges?status=active&limit=100')
      .then((result) => setColleges(result.colleges))
      .catch(() => setColleges([]))
    void apiRequest<{ counsellors: Counsellor[] }>('/v1/assignable-counsellors')
      .then((result) => setCounsellors(result.counsellors))
      .catch(() => setCounsellors([]))
  }, [apiMode])

  const openDetail = useCallback(async (studentId: string) => {
    setDetailLoading(true)
    setError(null)
    try {
      const result = await apiRequest<Detail>(`/v1/students/${studentId}`)
      setDetail(result)
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setDetailLoading(false)
    }
  }, [])

  const refreshDetail = useCallback(async () => {
    if (detail) await openDetail(detail.student.id)
  }, [detail, openDetail])

  const toast = useCallback((value: string) => {
    setMessage(value)
    window.setTimeout(() => setMessage(null), 6000)
  }, [])

  async function assignCounsellor(counsellorId: string) {
    if (!detail) return
    try {
      await apiRequest(`/v1/students/${detail.student.id}/assignments`, {
        method: 'POST',
        body: JSON.stringify({ counsellorId, reason: 'Assigned from student profile' }),
      })
      await Promise.all([refreshDetail(), load()])
      toast('Counsellor assigned and recorded in the assignment history.')
    } catch (assignError) {
      setError(errorMessage(assignError))
    }
  }

  async function reactivate() {
    if (!detail) return
    try {
      await apiRequest(`/v1/students/${detail.student.id}/reactivate`, { method: 'POST', body: JSON.stringify({}) })
      await Promise.all([refreshDetail(), load()])
      toast('Student reactivated. Retry scheduling is reset.')
    } catch (reactivateError) {
      setError(errorMessage(reactivateError))
    }
  }

  async function softDelete() {
    if (!detail) return
    if (!window.confirm('Archive this student? The record is soft-deleted and can be restored by an administrator.')) return
    try {
      await apiRequest(`/v1/students/${detail.student.id}`, { method: 'DELETE' })
      setDetail(null)
      await load()
      toast('Student archived.')
    } catch (deleteError) {
      setError(errorMessage(deleteError))
    }
  }

  async function recordConsent(channel: string, decision: 'opted_in' | 'opted_out') {
    if (!detail) return
    try {
      await apiRequest(`/v1/students/${detail.student.id}/consent`, {
        method: 'POST',
        body: JSON.stringify({ channel, status: decision, source: 'counselor_portal' }),
      })
      await refreshDetail()
      toast(`Recorded ${decision.replace('_', ' ')} for ${channel}.`)
    } catch (consentError) {
      setError(errorMessage(consentError))
    }
  }

  async function completeFollowUp(followUpId: string, nextStatus: 'completed' | 'cancelled') {
    try {
      await apiRequest(`/v1/follow-ups/${followUpId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      })
      await Promise.all([refreshDetail(), load()])
      toast(`Follow-up marked ${nextStatus}.`)
    } catch (followUpError) {
      setError(errorMessage(followUpError))
    }
  }

  async function sendWhatsApp(body: string) {
    if (!detail || !body.trim()) return
    try {
      const result = await apiRequest<{ messageId: string; status: string }>(`/v1/students/${detail.student.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: body.trim() }),
      })
      await refreshDetail()
      toast(`WhatsApp message ${result.status} (${result.messageId.slice(0, 8)}…). Consent and provider policy were applied server-side.`)
    } catch (messageError) {
      setError(errorMessage(messageError))
    }
  }

  if (!apiMode) return <><PageHeader eyebrow="Student operations" title="Students" description="Server-backed student records, college preferences and call outcomes." /><ApiRequired /></>

  const counsellorMap = useMemo(() => new Map(counsellors.map((item) => [item.id, item])), [counsellors])

  return (
    <>
      <PageHeader
        eyebrow="Student operations"
        title="Students"
        description={canManage
          ? 'Manage student records, college preferences, consent, assignments, call outcomes and follow-ups. Authorisation is enforced by the API.'
          : 'Work the students assigned to you. Record call outcomes, update preferences, capture consent and complete follow-ups.'}
        actions={<>
          <button type="button" className="button button-secondary" onClick={() => void load()}><RefreshCw size={15} />Refresh</button>
          {canManage && <button type="button" className="button button-primary" onClick={() => setModal('create')}><Plus size={15} />Add student</button>}
        </>}
      />

      {message && <Notice kind="success">{message}</Notice>}
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}

      <div className="table-toolbar">
        <div className="toolbar-group">
          <div className="searchbox">
            <Search size={15} />
            <input aria-label="Search students" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name or phone" />
          </div>
          <select className="filter-select" aria-label="Filter students by status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="all">All statuses</option>
            {STATUS_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </div>
        <span className="muted" style={{ fontSize: 11 }}>Showing {students.length} of {total}</span>
      </div>

      {loading && <Loading label="Loading students…" />}
      <div className="table-panel"><div className="table-wrap">
        <table>
          <thead><tr><th>Student</th><th>Status</th><th>Call</th><th>Preferences</th><th>Consent</th><th>Counsellor</th><th>Updated</th></tr></thead>
          <tbody>
            {students.map((student) => (
              <tr key={student.id} onClick={() => void openDetail(student.id)} style={{ cursor: 'pointer' }}>
                <td>
                  <span className="lead-name">{studentName(student)}</span>
                  <span className="lead-phone">{student.phone}{student.city ? ` · ${student.city}` : ''}</span>
                </td>
                <td><Badge value={student.status} /></td>
                <td><Badge value={callStatus(student)} /></td>
                <td>{student.collegeCount ?? 0}</td>
                <td><span className={student.consent ? 'consent-yes' : 'consent-no'}>{student.consent ? '✓ Recorded' : '○ Missing'}</span></td>
                <td>{student.counsellorName ?? counsellorMap.get(assignedId(student) ?? '')?.fullName ?? 'Unassigned'}</td>
                <td>{formatDate(updatedAt(student))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!students.length && !loading && <EmptyPanel title="No students found" detail="Change the filters, add a student, or import leads from a Meta Ads/Campaign integration." />}
      </div></div>

      {detailLoading && <Loading label="Loading student profile…" />}

      {detail && (
        <Dialog wide title={studentName(detail.student)} subtitle={`${detail.student.phone}${detail.student.email ? ` · ${detail.student.email}` : ''}`} onClose={() => setDetail(null)}>
          <div className="student-actions">
            <button type="button" className="button button-primary button-small" onClick={() => setModal('outcome')}><PhoneCall size={14} />Record call outcome</button>
            <button type="button" className="button button-secondary button-small" onClick={() => setModal('preference')}><Plus size={14} />College preference</button>
            <button type="button" className="button button-secondary button-small" onClick={() => setModal('reject')}>Mark not interested</button>
            {canManage && <button type="button" className="button button-secondary button-small" onClick={() => void reactivate()}>Reactivate</button>}
            {canManage && <button type="button" className="button button-danger button-small" onClick={() => void softDelete()}>Archive</button>}
          </div>

          <div className="detail-grid">
            <section className="setting-card">
              <h3>Profile</h3>
              <dl className="detail-list">
                <dt>Status</dt><dd><Badge value={detail.student.status} /></dd>
                <dt>Call status</dt><dd><Badge value={callStatus(detail.student)} /></dd>
                <dt>Follow-up</dt><dd><Badge value={followUpStatus(detail.student)} /></dd>
                <dt>Attempts</dt><dd>{detail.student.call_attempt_count ?? detail.student.callAttemptCount ?? 0}</dd>
                <dt>Preferred course</dt><dd>{detail.student.preferred_course ?? detail.student.preferredCourse ?? '—'}</dd>
                <dt>Preferred language</dt><dd>{detail.student.preferred_language ?? detail.student.preferredLanguage ?? '—'}</dd>
                <dt>Source</dt><dd>{detail.student.source ?? '—'}</dd>
                <dt>Rejection reason</dt><dd>{detail.student.rejection_reason ?? '—'}</dd>
                <dt>Next retry</dt><dd>{formatDateTime(detail.student.next_retry_at ?? null)}</dd>
              </dl>
              {canManage && (
                <div className="field">
                  <label htmlFor="assign-counsellor">Assigned counsellor</label>
                  <select
                    id="assign-counsellor"
                    value={assignedId(detail.student) ?? ''}
                    onChange={(event) => { if (event.target.value) void assignCounsellor(event.target.value) }}
                  >
                    <option value="">Unassigned</option>
                    {counsellors.map((counsellor) => <option key={counsellor.id} value={counsellor.id}>{counsellor.fullName} ({counsellor.activeLeads} active)</option>)}
                  </select>
                </div>
              )}
            </section>

            <section className="setting-card">
              <h3>Consent</h3>
              <p className="field-hint">Server-side consent blocks calls and WhatsApp even when a counsellor tries to send.</p>
              <div className="consent-table">
                {CHANNELS.map((channel) => (
                  <div key={channel} className="consent-row">
                    <span>{channel}</span>
                    <button type="button" className="button button-secondary button-small" onClick={() => void recordConsent(channel, 'opted_in')}>Opt in</button>
                    <button type="button" className="button button-danger button-small" onClick={() => void recordConsent(channel, 'opted_out')}>Opt out</button>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="setting-card">
            <h3>College preferences</h3>
            {detail.preferences.length === 0 && <p className="muted">No active preferences.</p>}
            {detail.preferences.map((preference) => (
              <div key={preference.id} className="preference-row">
                <div>
                  <strong>{preference.collegeName}</strong>
                  <span className="muted">{preference.courseName ?? 'Any course'} · priority {preference.priority} · {preference.interestLevel}</span>
                </div>
                <button
                  type="button"
                  className="button button-secondary button-small"
                  onClick={() => void apiRequest(`/v1/students/${detail.student.id}/college-preferences/${preference.id}`, { method: 'DELETE' })
                    .then(() => refreshDetail()).catch((withdrawError) => setError(errorMessage(withdrawError)))}
                >Withdraw</button>
              </div>
            ))}
            {detail.campaigns.length > 0 && (
              <p className="field-hint">Associated campaigns: {detail.campaigns.map((campaign) => campaign.name).join(', ')}</p>
            )}
          </section>

          <div className="detail-grid">
            <section className="setting-card">
              <h3>Follow-ups</h3>
              <FollowUpForm studentId={detail.student.id} onCreated={() => void refreshDetail()} onError={setError} />
              {detail.followUps.length === 0 && <p className="muted">No follow-ups yet.</p>}
              {detail.followUps.map((followUp) => (
                <div key={followUp.id} className="preference-row">
                  <div>
                    <strong>{followUp.kind} #{followUp.sequence}</strong>
                    <span className="muted">{formatDateTime(followUp.dueAt)} · {followUp.status}</span>
                  </div>
                  {followUp.status === 'pending' && (
                    <div className="toolbar-group">
                      <button type="button" className="button button-secondary button-small" onClick={() => void completeFollowUp(followUp.id, 'completed')}>Complete</button>
                      <button type="button" className="button button-secondary button-small" onClick={() => void completeFollowUp(followUp.id, 'cancelled')}>Cancel</button>
                    </div>
                  )}
                </div>
              ))}
            </section>

            <section className="setting-card">
              <h3>WhatsApp</h3>
              <p className="field-hint">Messages are queued by the server and sent only when consent and a provider are available. The mock provider never delivers.</p>
              <WhatsAppForm onSend={sendWhatsApp} />
              {detail.messages.map((item) => (
                <div key={item.id} className="preference-row">
                  <div><strong><Badge value={item.status} /></strong><span className="muted">{formatDateTime(item.createdAt)} · {item.provider}</span></div>
                  <span className="muted">{item.error ?? ''}</span>
                </div>
              ))}
            </section>
          </div>

          <div className="detail-grid">
            <section className="setting-card">
              <h3>Recent interactions</h3>
              {detail.interactions.length === 0 && <p className="muted">No interactions recorded.</p>}
              {detail.interactions.slice(0, 10).map((interaction) => (
                <div key={interaction.id} className="preference-row">
                  <div><strong>{interaction.kind} · {interaction.outcome ?? 'logged'}</strong><span className="muted">{formatDateTime(interaction.occurredAt)} · {interaction.counsellorName ?? 'system'}</span></div>
                  <span className="muted">{interaction.notes ?? ''}</span>
                </div>
              ))}
            </section>
            <section className="setting-card">
              <h3>Call summaries</h3>
              {detail.summaries.length === 0 && <p className="muted">No summaries yet. Call outcomes and transcripts create reviewable drafts.</p>}
              {detail.summaries.map((summary) => (
                <div key={summary.id} className="preference-row">
                  <div><strong>{summary.interestLevel ?? 'unknown'} interest</strong><span className="muted">{formatDateTime(summary.createdAt)} · {summary.source}</span></div>
                  <span className="muted">{summary.summary}</span>
                </div>
              ))}
            </section>
          </div>
        </Dialog>
      )}

      {modal === 'create' && <StudentForm onClose={() => setModal(null)} colleges={colleges} counsellors={counsellors} onSaved={(id) => { setModal(null); void load(); void openDetail(id); toast('Student created.') }} />}
      {modal === 'outcome' && detail && <OutcomeForm student={detail.student} colleges={colleges} onClose={() => setModal(null)} onSaved={(resultText) => { setModal(null); void Promise.all([refreshDetail(), load()]); toast(resultText) }} onError={setError} />}
      {modal === 'reject' && detail && <RejectForm studentId={detail.student.id} onClose={() => setModal(null)} onSaved={() => { setModal(null); void Promise.all([refreshDetail(), load()]); toast('Marked not interested with a recorded reason.') }} onError={setError} />}
      {modal === 'preference' && detail && <PreferenceForm studentId={detail.student.id} colleges={colleges} onClose={() => setModal(null)} onSaved={() => { setModal(null); void refreshDetail(); toast('College preference saved and linked to active campaigns.') }} onError={setError} />}
    </>
  )
}

function StudentForm({ colleges, counsellors, onClose, onSaved }: {
  colleges: College[]
  counsellors: Counsellor[]
  onClose: () => void
  onSaved: (studentId: string) => void
}) {
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [city, setCity] = useState('')
  const [course, setCourse] = useState('')
  const [language, setLanguage] = useState('')
  const [source, setSource] = useState('manual')
  const [consent, setConsent] = useState(false)
  const [counsellorId, setCounsellorId] = useState('')
  const [collegeId, setCollegeId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setSaving(true)
    setError(null)
    try {
      const result = await apiRequest<{ student: ApiStudent }>('/v1/students', {
        method: 'POST',
        body: JSON.stringify({
          fullName, phone, email: email || undefined, city: city || undefined,
          preferredCourse: course || undefined, preferredLanguage: language || undefined,
          source, consent, consentSource: consent ? 'manual_entry' : undefined,
          assignedCounselorId: counsellorId || undefined,
          collegePreferences: collegeId ? [{ collegeId }] : undefined,
        }),
      })
      onSaved(result.student.id)
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog title="Add student" subtitle="Automatic assignment and campaign association follow the organization settings." onClose={onClose}>
      {error && <ErrorNotice message={error} />}
      <div className="form-grid">
        <div className="field"><label htmlFor="student-name">Full name</label><input id="student-name" value={fullName} onChange={(event) => setFullName(event.target.value)} /></div>
        <div className="field"><label htmlFor="student-phone">Phone</label><input id="student-phone" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+91 98765 43210" /></div>
        <div className="field"><label htmlFor="student-email">Email</label><input id="student-email" value={email} onChange={(event) => setEmail(event.target.value)} /></div>
        <div className="field"><label htmlFor="student-city">City</label><input id="student-city" value={city} onChange={(event) => setCity(event.target.value)} /></div>
        <div className="field"><label htmlFor="student-course">Preferred course</label><input id="student-course" value={course} onChange={(event) => setCourse(event.target.value)} /></div>
        <div className="field"><label htmlFor="student-language">Preferred language</label><input id="student-language" value={language} onChange={(event) => setLanguage(event.target.value)} placeholder="Telugu" /></div>
        <div className="field"><label htmlFor="student-source">Source</label><input id="student-source" value={source} onChange={(event) => setSource(event.target.value)} /></div>
        <div className="field"><label htmlFor="student-college">College preference</label>
          <select id="student-college" value={collegeId} onChange={(event) => setCollegeId(event.target.value)}>
            <option value="">None</option>
            {colleges.map((college) => <option key={college.id} value={college.id}>{college.name}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor="student-counsellor">Assign counsellor</label>
          <select id="student-counsellor" value={counsellorId} onChange={(event) => setCounsellorId(event.target.value)}>
            <option value="">Automatic / unassigned</option>
            {counsellors.map((counsellor) => <option key={counsellor.id} value={counsellor.id}>{counsellor.fullName}</option>)}
          </select>
        </div>
        <label className="check-field"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />Consent recorded for contact</label>
      </div>
      <div className="modal-actions">
        <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button button-primary" disabled={saving || fullName.trim().length < 2 || phone.trim().length < 6} onClick={() => void submit()}>{saving ? 'Saving…' : 'Create student'}</button>
      </div>
    </Dialog>
  )
}

function OutcomeForm({ student, colleges, onClose, onSaved, onError }: {
  student: ApiStudent
  colleges: College[]
  onClose: () => void
  onSaved: (message: string) => void
  onError: (message: string) => void
}) {
  const [outcome, setOutcome] = useState('Interested')
  const [notes, setNotes] = useState('')
  const [transcript, setTranscript] = useState('')
  const [followUpInHours, setFollowUpInHours] = useState('24')
  const [rejectionReason, setRejectionReason] = useState('')
  const [collegeId, setCollegeId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [retryText, setRetryText] = useState<string | null>(null)

  async function submit() {
    setSaving(true)
    setError(null)
    try {
      const result = await apiRequest<{ retry: { done: boolean; reason: string } | null }>(`/v1/students/${student.id}/call-outcome`, {
        method: 'POST',
        body: JSON.stringify({
          outcome,
          notes: notes || undefined,
          transcript: transcript || undefined,
          followUpInHours: Number(followUpInHours) || undefined,
          rejectionReason: outcome === 'Not interested' && rejectionReason ? rejectionReason : undefined,
          collegePreferences: collegeId ? [{ collegeId, interestLevel: outcome === 'Interested' ? 'high' : 'medium' }] : undefined,
        }),
      })
      if (result.retry && !result.retry.done && result.retry.reason) {
        setRetryText(result.retry.reason)
        setSaving(false)
        return
      }
      onSaved(result.retry?.done ? 'Call recorded. Maximum attempts reached; student preserved as unresolved.' : 'Call outcome recorded, follow-up scheduled and college interest captured.')
    } catch (saveError) {
      const message = errorMessage(saveError)
      setError(message)
      onError(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog title="Record call outcome" subtitle="Retry policy, follow-up and college interest are applied atomically by the API." onClose={onClose}>
      {error && <ErrorNotice message={error} />}
      {retryText && <Notice kind="info">{retryText} Close this dialog to schedule a follow-up, or record the retry when due.</Notice>}
      <div className="form-grid">
        <div className="field"><label htmlFor="outcome">Outcome</label>
          <select id="outcome" value={outcome} onChange={(event) => setOutcome(event.target.value)}>
            {OUTCOMES.map((option) => <option key={option}>{option}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor="outcome-followup">Follow-up in hours</label><input id="outcome-followup" type="number" min="1" max="720" value={followUpInHours} onChange={(event) => setFollowUpInHours(event.target.value)} /></div>
        {outcome === 'Not interested' && (
          <div className="field"><label htmlFor="outcome-reason">Rejection reason</label>
            <select id="outcome-reason" value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)}>
              <option value="">Infer from notes/transcript</option>
              {REJECTION_REASONS.map((reason) => <option key={reason}>{reason}</option>)}
            </select>
          </div>
        )}
        <div className="field"><label htmlFor="outcome-college">College interest</label>
          <select id="outcome-college" value={collegeId} onChange={(event) => setCollegeId(event.target.value)}>
            <option value="">No preference change</option>
            {colleges.map((college) => <option key={college.id} value={college.id}>{college.name}</option>)}
          </select>
        </div>
        <div className="field full"><label htmlFor="outcome-notes">Notes</label><textarea id="outcome-notes" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} /></div>
        <div className="field full"><label htmlFor="outcome-transcript">Transcript (optional)</label><textarea id="outcome-transcript" rows={4} value={transcript} onChange={(event) => setTranscript(event.target.value)} placeholder="Paste the conversation. Deterministic summaries only state reasons present in the text." /></div>
      </div>
      <div className="modal-actions">
        <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button button-primary" disabled={saving} onClick={() => void submit()}>{saving ? 'Saving…' : 'Save outcome'}</button>
      </div>
    </Dialog>
  )
}

function RejectForm({ studentId, onClose, onSaved, onError }: {
  studentId: string
  onClose: () => void
  onSaved: () => void
  onError: (message: string) => void
}) {
  const [reason, setReason] = useState(REJECTION_REASONS[0])
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setSaving(true)
    setError(null)
    try {
      await apiRequest(`/v1/students/${studentId}/not-interested`, {
        method: 'POST',
        body: JSON.stringify({ reason, notes: notes || undefined }),
      })
      onSaved()
    } catch (saveError) {
      const message = errorMessage(saveError)
      setError(message)
      onError(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog title="Mark not interested" subtitle="The reason is stored for admission reporting and future campaign suppression." onClose={onClose}>
      {error && <ErrorNotice message={error} />}
      <div className="field"><label htmlFor="reject-reason">Reason</label>
        <select id="reject-reason" value={reason} onChange={(event) => setReason(event.target.value)}>
          {REJECTION_REASONS.map((option) => <option key={option}>{option}</option>)}
        </select>
      </div>
      <div className="field"><label htmlFor="reject-notes">Notes</label><textarea id="reject-notes" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} /></div>
      <div className="modal-actions">
        <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button button-primary" disabled={saving} onClick={() => void submit()}>{saving ? 'Saving…' : 'Confirm'}</button>
      </div>
    </Dialog>
  )
}

function PreferenceForm({ studentId, colleges, onClose, onSaved, onError }: {
  studentId: string
  colleges: College[]
  onClose: () => void
  onSaved: () => void
  onError: (message: string) => void
}) {
  const [collegeId, setCollegeId] = useState(colleges[0]?.id ?? '')
  const [interestLevel, setInterestLevel] = useState('medium')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setSaving(true)
    setError(null)
    try {
      await apiRequest(`/v1/students/${studentId}/college-preferences`, {
        method: 'POST',
        body: JSON.stringify({ collegeId, interestLevel, notes: notes || undefined }),
      })
      onSaved()
    } catch (saveError) {
      const message = errorMessage(saveError)
      setError(message)
      onError(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog title="Add college preference" subtitle="Active campaigns for this college are associated automatically." onClose={onClose}>
      {error && <ErrorNotice message={error} />}
      <div className="field"><label htmlFor="pref-college">College</label>
        <select id="pref-college" value={collegeId} onChange={(event) => setCollegeId(event.target.value)}>
          {colleges.map((college) => <option key={college.id} value={college.id}>{college.name}</option>)}
        </select>
      </div>
      <div className="field"><label htmlFor="pref-interest">Interest level</label>
        <select id="pref-interest" value={interestLevel} onChange={(event) => setInterestLevel(event.target.value)}>
          <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
        </select>
      </div>
      <div className="field"><label htmlFor="pref-notes">Notes</label><textarea id="pref-notes" rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} /></div>
      <div className="modal-actions">
        <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button button-primary" disabled={saving || !collegeId} onClick={() => void submit()}>{saving ? 'Saving…' : 'Save preference'}</button>
      </div>
    </Dialog>
  )
}

function FollowUpForm({ studentId, onCreated, onError }: {
  studentId: string
  onCreated: () => void
  onError: (message: string) => void
}) {
  const [dueAt, setDueAt] = useState(() => new Date(Date.now() + 86_400_000).toISOString().slice(0, 16))
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit() {
    setSaving(true)
    try {
      await apiRequest(`/v1/students/${studentId}/follow-ups`, {
        method: 'POST',
        body: JSON.stringify({ kind: 'call', dueAt: new Date(dueAt).toISOString(), notes: notes || undefined }),
      })
      setNotes('')
      onCreated()
    } catch (saveError) {
      onError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="inline-form">
      <input type="datetime-local" aria-label="Follow-up due" value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
      <input aria-label="Follow-up note" placeholder="Note (optional)" value={notes} onChange={(event) => setNotes(event.target.value)} />
      <button type="button" className="button button-secondary button-small" disabled={saving || !dueAt} onClick={() => void submit()}><UserRoundPlus size={14} />Schedule</button>
    </div>
  )
}

function WhatsAppForm({ onSend }: { onSend: (body: string) => Promise<void> }) {
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)

  return (
    <div className="inline-form">
      <input aria-label="WhatsApp message" placeholder="Message body" value={body} onChange={(event) => setBody(event.target.value)} />
      <button type="button" className="button button-secondary button-small" disabled={sending || !body.trim()} onClick={() => { setSending(true); void onSend(body).finally(() => { setSending(false); setBody('') }) }}><MessageSquareText size={14} />Queue</button>
    </div>
  )
}
