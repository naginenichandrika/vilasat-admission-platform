import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  BookOpen,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  History,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  PhoneCall,
  Plus,
  Send,
  Star,
  StickyNote,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react'
import { ErrorNotice, Notice, errorMessage, formatDateTime } from './common'
import {
  extractCoursePreferences,
  extractEducationDetails,
  priorityLabel,
  resolveStudentName,
  type ProfileFollowUpShape,
  type ProfileInteractionShape,
  type ProfileMessageShape,
  type ProfilePreferenceShape,
  type StudentShape,
} from './studentProfileHelpers'
import {
  localAddCollegePreference,
  localAddCommunicationMessage,
  localAddStudentNote,
  localChangeStudentStatus,
  localCreateFollowUp,
  localSavePreferences,
  localSendWhatsAppMock,
  localUpdateFollowUp,
  localWithdrawPreference,
  type LocalCollege,
  type LocalCommunicationMessage,
  type LocalStudentNote,
  type MessageChannel,
} from './studentsLocalStore'
import { apiRequest } from '../apiClient'

export type DrawerTabKey = 'overview' | 'calls' | 'followups' | 'preferences' | 'notes' | 'messages' | 'whatsapp'

export interface DrawerDetailModel {
  student: StudentShape
  preferences: ProfilePreferenceShape[]
  assignment: { counsellorId: string; counsellorName: string; assignmentType: string; assignedAt?: string } | null
  interactions: ProfileInteractionShape[]
  followUps: ProfileFollowUpShape[]
  messages: ProfileMessageShape[]
  communicationMessages?: LocalCommunicationMessage[]
  notes?: LocalStudentNote[]
  consents?: Array<{ channel: string; status: 'opted_in' | 'opted_out'; source: string | null; recordedAt: string }>
  nextFollowUpAt?: string | null
}

interface CounsellorOption {
  id: string
  fullName: string
  email: string
  role: string
  activeLeads: number
}

const STATUS_OPTIONS = [
  'New',
  'Contacted',
  'Interested',
  'Follow-up',
  'Not Answered',
  'Admitted',
  'Not interested',
]

function studentDisplayName(student: StudentShape): string {
  return resolveStudentName(student)
}

function studentCodeText(student: StudentShape): string {
  return student.studentCode ?? student.student_code ?? `STU-${student.id.slice(0, 6).toUpperCase()}`
}

function statusDisplay(status: string): string {
  if (status === 'Callback requested' || status === 'Follow-up') return 'Follow-up'
  if (status === 'Not interested') return 'Not Interested'
  return status
}

function statusPillClass(label: string): string {
  const lower = label.toLowerCase()
  if (lower === 'interested' || lower === 'admitted' || lower === 'eligible') return 'sm-pill-green'
  if (lower === 'follow-up' || lower === 'callback requested') return 'sm-pill-amber'
  if (lower === 'not answered' || lower === 'unresolved') return 'sm-pill-purple'
  if (lower === 'not interested' || lower === 'opted out') return 'sm-pill-red'
  if (lower === 'new' || lower === 'contacted') return 'sm-pill-blue'
  return 'sm-pill-gray'
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0] ?? '')
    .join('')
    .toUpperCase() || 'ST'
}

function avatarToneClass(name: string): string {
  const tones = ['sm-avatar-indigo', 'sm-avatar-amber', 'sm-avatar-teal', 'sm-avatar-blue', 'sm-avatar-rose']
  let hash = 0
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) | 0
  return tones[Math.abs(hash) % tones.length]
}

function hasWhatsAppOptIn(
  student: StudentShape,
  consents?: Array<{ channel: string; status: 'opted_in' | 'opted_out' }>,
): boolean {
  const row = consents?.find((c) => c.channel === 'whatsapp')
  if (row) return row.status === 'opted_in'
  if (student.whatsappConsent === 'opted_in') return true
  if (student.whatsappConsent === 'opted_out') return false
  return Boolean(student.consent)
}

function formatDuration(seconds: number | null): string {
  if (!seconds || seconds <= 0) return ''
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`
}

export function StudentDetailsDrawer({
  detail,
  apiMode,
  canManage,
  colleges,
  counsellors,
  courseOptions,
  countryOptions,
  languageOptions,
  initialTab = 'overview',
  disableEscape = false,
  onClose,
  onOpenFullProfile,
  onOpenOutcome,
  onOpenAssign,
  onOpenReject,
  onReactivate,
  onRecordConsent,
  onCompleteFollowUp,
  onRefresh,
  onNotify,
  onError,
}: {
  detail: DrawerDetailModel
  apiMode: boolean
  canManage: boolean
  colleges: LocalCollege[]
  counsellors: CounsellorOption[]
  courseOptions: string[]
  countryOptions: string[]
  languageOptions: string[]
  initialTab?: DrawerTabKey
  disableEscape?: boolean
  onClose: () => void
  onOpenFullProfile: () => void
  onOpenOutcome: () => void
  onOpenAssign: () => void
  onOpenReject: () => void
  onReactivate: () => void
  onRecordConsent: (channel: string, decision: 'opted_in' | 'opted_out') => Promise<void>
  onCompleteFollowUp: (followUpId: string, nextStatus: 'completed' | 'cancelled') => Promise<void>
  onRefresh: () => Promise<boolean>
  onNotify: (message: string) => void
  onError: (message: string) => void
}) {
  const drawerRef = useRef<HTMLElement>(null)
  const closeBtnRef = useRef<HTMLButtonElement>(null)
  const [isOverlayModal, setIsOverlayModal] = useState(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 1180px)').matches
      : false
  ))

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(max-width: 1180px)')
    const sync = () => setIsOverlayModal(mq.matches)
    sync()
    mq.addEventListener?.('change', sync)
    return () => mq.removeEventListener?.('change', sync)
  }, [])

  useEffect(() => {
    closeBtnRef.current?.focus()
  }, [detail.student.id])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !disableEscape) {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key === 'Tab' && isOverlayModal && drawerRef.current) {
        const focusable = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        )
        if (focusable.length === 0) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, disableEscape, isOverlayModal])
  const { student } = detail
  const name = studentDisplayName(student)
  const code = studentCodeText(student)
  const statusLabel = statusDisplay(student.status)
  const edu = useMemo(() => extractEducationDetails(student), [student])
  const coursePref = useMemo(() => extractCoursePreferences(student), [student])
  const counsellorName = detail.assignment?.counsellorName ?? student.counsellorName ?? 'Unassigned'
  const waConsented = hasWhatsAppOptIn(student, detail.consents)
  const callConsented = useMemo(() => {
    const row = detail.consents?.find((c) => c.channel === 'call')
    return row ? row.status === 'opted_in' : Boolean(student.consent)
  }, [detail.consents, student.consent])

  const [activeTab, setActiveTab] = useState<DrawerTabKey>(initialTab)
  const [drawerNotice, setDrawerNotice] = useState<string | null>(null)
  const [drawerError, setDrawerError] = useState<string | null>(null)

  // Follow-up create & edit state
  const [fuDueAt, setFuDueAt] = useState(() => new Date(Date.now() + 86_400_000).toISOString().slice(0, 16))
  const [fuNotes, setFuNotes] = useState('')
  const [fuValidation, setFuValidation] = useState<string | null>(null)
  const [fuSaving, setFuSaving] = useState(false)
  const [editingFuId, setEditingFuId] = useState<string | null>(null)
  const [editFuDueAt, setEditFuDueAt] = useState('')
  const [editFuNotes, setEditFuNotes] = useState('')

  // Preferences edit state
  const [prefCourse, setPrefCourse] = useState(coursePref.interestedCourse || '')
  const [prefCollege, setPrefCollege] = useState(student.preferredCollege ?? student.preferred_college ?? '')
  const [prefCity, setPrefCity] = useState(coursePref.preferredCity || student.city || '')
  const [prefCountry, setPrefCountry] = useState(coursePref.preferredCountry || 'India')
  const [prefLanguage, setPrefLanguage] = useState(coursePref.preferredLanguage || 'English')
  const [prefCollegeId, setPrefCollegeId] = useState('')
  const [prefValidation, setPrefValidation] = useState<string | null>(null)
  const [prefSaving, setPrefSaving] = useState(false)

  // Notes state
  const [noteInput, setNoteInput] = useState('')
  const [noteValidation, setNoteValidation] = useState<string | null>(null)
  const [noteSaving, setNoteSaving] = useState(false)

  // WhatsApp panel state
  const [waInput, setWaInput] = useState('')
  const [waValidation, setWaValidation] = useState<string | null>(null)
  const [waSending, setWaSending] = useState(false)

  // General Messages tab state
  const [msgInput, setMsgInput] = useState('')
  const [msgChannel, setMsgChannel] = useState<MessageChannel>('SMS')
  const [msgValidation, setMsgValidation] = useState<string | null>(null)
  const [msgSending, setMsgSending] = useState(false)

  // Status selector state
  const [statusSaving, setStatusSaving] = useState(false)

  useEffect(() => {
    setActiveTab(initialTab)
  }, [student.id, initialTab])

  useEffect(() => {
    setPrefCourse(coursePref.interestedCourse || '')
    setPrefCollege(student.preferredCollege ?? student.preferred_college ?? '')
    setPrefCity(coursePref.preferredCity || student.city || '')
    setPrefCountry(coursePref.preferredCountry || 'India')
    setPrefLanguage(coursePref.preferredLanguage || 'English')
    setEditingFuId(null)
    setDrawerError(null)
    setDrawerNotice(null)
    setFuValidation(null)
    setPrefValidation(null)
    setNoteValidation(null)
    setWaValidation(null)
    setMsgValidation(null)
  }, [student.id, coursePref, student.preferredCollege, student.preferred_college, student.city])

  function flashSuccess(msg: string) {
    setDrawerNotice(msg)
    onNotify(msg)
    window.setTimeout(() => {
      setDrawerNotice((current) => (current === msg ? null : current))
    }, 5000)
  }

  const callRecords = useMemo(
    () => detail.interactions
      .filter((item) => item.kind === 'call')
      .slice()
      .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()),
    [detail.interactions],
  )

  const pendingFollowUps = useMemo(
    () => detail.followUps.filter((f) => f.status === 'pending'),
    [detail.followUps],
  )
  const pastFollowUps = useMemo(
    () => detail.followUps.filter((f) => f.status !== 'pending'),
    [detail.followUps],
  )

  const followUpTimeline = useMemo(() => {
    const fromFollowUps = detail.followUps.map((f) => ({
      id: `fu-${f.id}`,
      title: f.status === 'completed'
        ? `Follow-up #${f.sequence} Completed`
        : f.status === 'cancelled'
          ? `Follow-up #${f.sequence} Cancelled`
          : `Follow-up #${f.sequence} Pending`,
      notes: f.notes || `Scheduled for ${formatDateTime(f.dueAt)}`,
      timestamp: f.completedAt || f.dueAt,
      status: f.status,
      counsellorName: f.counsellorName ?? null,
    }))
    return fromFollowUps.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
  }, [detail.followUps])

  const notesList = useMemo(() => {
    if (detail.notes && detail.notes.length > 0) return detail.notes
    if (student.studentNotes && student.studentNotes.length > 0) return student.studentNotes
    return detail.interactions
      .filter((item) => item.kind === 'note' && item.notes)
      .map((item) => ({
        id: item.id,
        text: item.notes ?? '',
        createdAt: item.occurredAt,
        authorName: item.counsellorName ?? 'Counsellor',
      }))
  }, [detail.notes, student.studentNotes, detail.interactions])

  const sortedMessages = useMemo(
    () => detail.messages
      .slice()
      .sort((a, b) => new Date(a.sentAt || a.createdAt).getTime() - new Date(b.sentAt || b.createdAt).getTime()),
    [detail.messages],
  )

  const chronologicalCommMessages = useMemo(() => {
    const raw = detail.communicationMessages
      ?? (student as { communicationMessages?: LocalCommunicationMessage[] }).communicationMessages
      ?? []
    return raw
      .slice()
      .sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime())
  }, [detail.communicationMessages, student])

  async function handleStatusChange(nextStatus: string) {
    if (nextStatus === student.status) return
    if (nextStatus === 'Not interested') {
      onOpenReject()
      return
    }
    setStatusSaving(true)
    setDrawerError(null)
    setDrawerNotice(null)
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        })
      } else {
        localChangeStudentStatus(student.id, nextStatus)
      }
      const refreshed = await onRefresh()
      if (refreshed) flashSuccess(`Student status updated to ${statusDisplay(nextStatus)}.`)
    } catch (err) {
      const msg = errorMessage(err)
      setDrawerError(msg)
      onError(msg)
    } finally {
      setStatusSaving(false)
    }
  }

  async function handleAddFollowUp(event: FormEvent) {
    event.preventDefault()
    if (!fuDueAt) {
      setFuValidation('Please choose a date and time for the follow-up.')
      return
    }
    setFuValidation(null)
    setFuSaving(true)
    setDrawerError(null)
    setDrawerNotice(null)
    try {
      const isoDue = new Date(fuDueAt).toISOString()
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}/follow-ups`, {
          method: 'POST',
          body: JSON.stringify({ kind: 'call', dueAt: isoDue, notes: fuNotes.trim() || undefined }),
        })
      } else {
        localCreateFollowUp(student.id, isoDue, fuNotes.trim() || undefined)
      }
      setFuNotes('')
      const refreshed = await onRefresh()
      if (refreshed) flashSuccess('Follow-up scheduled.')
    } catch (err) {
      setDrawerError(errorMessage(err))
    } finally {
      setFuSaving(false)
    }
  }

  async function handleSaveReschedule(followUpId: string) {
    if (!editFuDueAt) {
      setFuValidation('Please select a valid reschedule date and time.')
      return
    }
    setFuValidation(null)
    setFuSaving(true)
    setDrawerError(null)
    setDrawerNotice(null)
    try {
      const isoDue = new Date(editFuDueAt).toISOString()
      if (apiMode) {
        await apiRequest(`/v1/follow-ups/${followUpId}`, {
          method: 'PATCH',
          body: JSON.stringify({ dueAt: isoDue, notes: editFuNotes.trim() || undefined }),
        })
      } else {
        localUpdateFollowUp(student.id, followUpId, { dueAt: isoDue, notes: editFuNotes })
      }
      setEditingFuId(null)
      const refreshed = await onRefresh()
      if (refreshed) flashSuccess('Follow-up rescheduled.')
    } catch (err) {
      setDrawerError(errorMessage(err))
    } finally {
      setFuSaving(false)
    }
  }

  async function handleSavePreferences(event: FormEvent) {
    event.preventDefault()
    if (!prefCourse.trim() && !prefCollege.trim() && !prefCity.trim()) {
      setPrefValidation('Enter at least a preferred course, college, or city.')
      return
    }
    setPrefValidation(null)
    setPrefSaving(true)
    setDrawerError(null)
    setDrawerNotice(null)
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}/preferences`, {
          method: 'POST',
          body: JSON.stringify({
            preferredCourse: prefCourse.trim() || undefined,
            preferredCollege: prefCollege.trim() || undefined,
            preferredCountry: prefCountry.trim() || undefined,
            preferredLanguage: prefLanguage.trim() || undefined,
          }),
        })
      } else {
        localSavePreferences(student.id, {
          preferredCourse: prefCourse.trim() || undefined,
          preferredCollege: prefCollege.trim() || undefined,
          preferredCity: prefCity.trim() || undefined,
          preferredCountry: prefCountry.trim() || undefined,
          preferredLanguage: prefLanguage.trim() || undefined,
        })
      }
      const refreshed = await onRefresh()
      if (refreshed) flashSuccess('Student preferences saved.')
    } catch (err) {
      setDrawerError(errorMessage(err))
    } finally {
      setPrefSaving(false)
    }
  }

  async function handleAddCatalogueCollege() {
    if (!prefCollegeId) {
      setPrefValidation('Select a college from the catalogue to add.')
      return
    }
    setPrefValidation(null)
    setPrefSaving(true)
    setDrawerError(null)
    setDrawerNotice(null)
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}/preferences`, {
          method: 'POST',
          body: JSON.stringify({
            collegeId: prefCollegeId,
            priority: detail.preferences.length + 1,
            courseName: prefCourse.trim() || undefined,
          }),
        })
      } else {
        localAddCollegePreference(student.id, {
          collegeId: prefCollegeId,
          priority: detail.preferences.length + 1,
          courseName: prefCourse.trim() || undefined,
        })
      }
      setPrefCollegeId('')
      const refreshed = await onRefresh()
      if (refreshed) flashSuccess('College preference added.')
    } catch (err) {
      setDrawerError(errorMessage(err))
    } finally {
      setPrefSaving(false)
    }
  }

  async function handleRemoveCollegePref(pref: ProfilePreferenceShape) {
    if (!window.confirm(`Remove ${pref.collegeName} from ${name}'s preferences?`)) return
    setDrawerError(null)
    setDrawerNotice(null)
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}/preferences/${pref.id}`, { method: 'DELETE' })
      } else {
        localWithdrawPreference(student.id, pref.id)
      }
      const refreshed = await onRefresh()
      if (refreshed) flashSuccess(`Removed ${pref.collegeName}.`)
    } catch (err) {
      setDrawerError(errorMessage(err))
    }
  }

  async function handleAddNote(event: FormEvent) {
    event.preventDefault()
    if (!noteInput.trim()) {
      setNoteValidation('Please enter a note before saving.')
      return
    }
    setNoteValidation(null)
    setNoteSaving(true)
    setDrawerError(null)
    setDrawerNotice(null)
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}/interactions`, {
          method: 'POST',
          body: JSON.stringify({ kind: 'note', outcome: 'Note Added', notes: noteInput.trim() }),
        })
      } else {
        localAddStudentNote(student.id, noteInput.trim())
      }
      setNoteInput('')
      const refreshed = await onRefresh()
      if (refreshed) flashSuccess('Student note saved.')
    } catch (err) {
      setDrawerError(errorMessage(err))
    } finally {
      setNoteSaving(false)
    }
  }

  async function handleSendWhatsApp(event: FormEvent) {
    event.preventDefault()
    if (!waInput.trim()) {
      setWaValidation('Enter a message before sending.')
      return
    }
    if (!waConsented) {
      setWaValidation('WhatsApp opt-in is required before sending demo messages. Click "Grant Opt-in" above.')
      return
    }
    setWaValidation(null)
    setWaSending(true)
    setDrawerError(null)
    setDrawerNotice(null)
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}/messages`, {
          method: 'POST',
          body: JSON.stringify({ body: waInput.trim() }),
        })
      } else {
        localSendWhatsAppMock(student.id, waInput.trim())
      }
      setWaInput('')
      const refreshed = await onRefresh()
      if (refreshed) flashSuccess('Demo WhatsApp message saved to browser storage.')
    } catch (err) {
      setDrawerError(errorMessage(err))
    } finally {
      setWaSending(false)
    }
  }

  async function handleSendCommunicationMessage(event: FormEvent) {
    event.preventDefault()
    if (!msgInput.trim()) {
      setMsgValidation('Please enter a message before sending.')
      return
    }
    setMsgValidation(null)
    setMsgSending(true)
    setDrawerError(null)
    setDrawerNotice(null)
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}/messages`, {
          method: 'POST',
          body: JSON.stringify({ body: msgInput.trim(), channel: msgChannel }),
        })
      } else {
        localAddCommunicationMessage(student.id, {
          content: msgInput.trim(),
          channel: msgChannel,
          sender: 'Counsellor',
          status: 'Sent',
        })
      }
      setMsgInput('')
      const refreshed = await onRefresh()
      if (refreshed) flashSuccess(`${msgChannel} message saved to Messages history.`)
    } catch (err) {
      setDrawerError(errorMessage(err))
    } finally {
      setMsgSending(false)
    }
  }

  const firstName = name.split(/\s+/)[0] || name

  return (
    <aside
      ref={drawerRef}
      className="sd-drawer"
      role={isOverlayModal ? 'dialog' : 'complementary'}
      aria-modal={isOverlayModal ? 'true' : undefined}
      aria-label={`Student details for ${name}`}
      data-testid="student-details-drawer"
    >
      {/* Drawer Top Bar */}
      <div className="sd-drawer-top">
        <div className="sd-drawer-title-group">
          <h2>Student Details</h2>
          <span className="sp-code-chip">{code}</span>
        </div>
        <div className="sd-drawer-top-actions">
          <button
            type="button"
            className="sm-btn sm-btn-outline sm-btn-sm"
            onClick={onOpenFullProfile}
            title="Open full page student profile"
          >
            <ExternalLink size={13} /> Full Profile
          </button>
          <button
            ref={closeBtnRef}
            type="button"
            className="icon-button"
            aria-label="Close student details"
            onClick={onClose}
          >
            <X size={17} />
          </button>
        </div>
      </div>

      {/* Hero Summary */}
      <div className="sd-hero">
        <div className={`sm-avatar sd-avatar-lg ${avatarToneClass(name)}`}>{initialsOf(name)}</div>
        <div className="sd-hero-body">
          <div className="sd-hero-row">
            <h3>{name}</h3>
            <span className={`sm-pill ${statusPillClass(statusLabel)}`}>{statusLabel}</span>
          </div>
          <div className="sd-hero-meta">
            <span><Phone size={12} /> {student.phone}</span>
            <span><MapPin size={12} /> {student.city || coursePref.preferredCity || 'City not set'}</span>
            <span><Star size={12} /> {coursePref.interestedCourse || 'Course not set'}</span>
          </div>
        </div>
      </div>

      {drawerNotice && <div className="sd-alert-pad"><Notice kind="success">{drawerNotice}</Notice></div>}
      {drawerError && <div className="sd-alert-pad"><ErrorNotice message={drawerError} onRetry={() => void onRefresh()} /></div>}

      {/* Drawer Tabs */}
      <nav className="sd-tabs" role="tablist" aria-label="Student detail tabs">
        {([
          ['overview', 'Overview'],
          ['calls', `Calls (${callRecords.length})`],
          ['followups', `Follow-ups (${pendingFollowUps.length})`],
          ['preferences', 'Preferences'],
          ['notes', `Notes (${notesList.length})`],
          ['messages', `Messages (${chronologicalCommMessages.length})`],
          ['whatsapp', 'WhatsApp'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={activeTab === key}
            className={`sd-tab ${activeTab === key ? 'active' : ''}`}
            onClick={() => setActiveTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* Scrollable Body */}
      <div className="sd-body">
        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="sd-stack">
            <section className="sd-section">
              <div className="sd-section-head">
                <h4>Personal Information</h4>
                <select
                  aria-label="Change student status"
                  className="sd-inline-select"
                  disabled={statusSaving}
                  value={student.status}
                  onChange={(e) => void handleStatusChange(e.target.value)}
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>{statusDisplay(opt)}</option>
                  ))}
                </select>
              </div>
              <dl className="sd-kv">
                <dt>Full Name</dt><dd>{name}</dd>
                <dt>Phone</dt><dd>{student.phone}</dd>
                <dt>Email</dt><dd>{student.email || '—'}</dd>
                <dt>City</dt><dd>{student.city || '—'}</dd>
                <dt>Counsellor</dt>
                <dd>
                  <span>{counsellorName}</span>
                  {canManage && counsellors.length > 0 && (
                    <button type="button" className="sm-link-btn" style={{ marginLeft: 8 }} onClick={onOpenAssign}>
                      Change
                    </button>
                  )}
                </dd>
                <dt>Consent</dt>
                <dd className="sd-consent-inline">
                  <span className={`sm-consent-pill ${callConsented ? 'yes' : 'no'}`}>
                    {callConsented ? <><Check size={11} /> Call Yes</> : <><X size={11} /> Call No</>}
                  </span>
                  <span className={`sm-consent-pill ${waConsented ? 'yes' : 'no'}`}>
                    {waConsented ? <><Check size={11} /> WA Yes</> : <><X size={11} /> WA No</>}
                  </span>
                  <button
                    type="button"
                    className="sm-link-btn"
                    onClick={() => void onRecordConsent('whatsapp', waConsented ? 'opted_out' : 'opted_in')}
                  >
                    {waConsented ? 'Opt out WA' : 'Opt in WA'}
                  </button>
                </dd>
              </dl>
            </section>

            <section className="sd-section">
              <div className="sd-section-head">
                <h4><BookOpen size={14} /> Education Details</h4>
                <button type="button" className="sm-link-btn" onClick={onOpenFullProfile}>Edit</button>
              </div>
              <dl className="sd-kv">
                <dt>Qualification</dt><dd>{edu.qualification || '—'}</dd>
                <dt>Stream</dt><dd>{edu.stream || '—'}</dd>
                <dt>Institution</dt><dd>{edu.institutionName || '—'}</dd>
                <dt>Score</dt><dd>{edu.score || '—'}</dd>
                <dt>Passing Year</dt><dd>{edu.passingYear || '—'}</dd>
              </dl>
            </section>

            <section className="sd-section">
              <div className="sd-section-head">
                <h4><Star size={14} /> Course &amp; Location Preferences</h4>
                <button type="button" className="sm-link-btn" onClick={() => setActiveTab('preferences')}>Manage</button>
              </div>
              <div className="sd-chip-row">
                {coursePref.interestedCourse && <span className="sd-tag">{coursePref.interestedCourse}</span>}
                {coursePref.courseLevel && <span className="sd-tag">{coursePref.courseLevel}</span>}
                {(student.preferredCollege || student.preferred_college) && (
                  <span className="sd-tag">{student.preferredCollege ?? student.preferred_college}</span>
                )}
                {(coursePref.preferredCity || student.city) && (
                  <span className="sd-tag">{coursePref.preferredCity || student.city}</span>
                )}
                {coursePref.preferredCountry && <span className="sd-tag">{coursePref.preferredCountry}</span>}
              </div>
              {detail.preferences.length > 0 && (
                <div className="sd-mini-colleges">
                  {detail.preferences.map((pref, i) => (
                    <div key={pref.id} className="sd-mini-college-item">
                      <span>{i + 1}. {pref.collegeName}</span>
                      <span className="muted">{priorityLabel(pref.priority)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="sd-section">
              <div className="sd-section-head">
                <h4><History size={14} /> Recent Activity</h4>
                <button type="button" className="sm-link-btn" onClick={() => setActiveTab('calls')}>All calls</button>
              </div>
              {detail.interactions.length === 0 ? (
                <p className="muted" style={{ fontSize: 12, margin: 0 }}>No interactions recorded yet.</p>
              ) : (
                <div className="sd-recent-list">
                  {detail.interactions.slice(0, 4).map((item) => (
                    <div key={item.id} className="sd-recent-item">
                      <div>
                        <strong>{item.outcome || item.kind}</strong>
                        {item.notes && <p>{item.notes}</p>}
                      </div>
                      <span className="muted">{formatDateTime(item.occurredAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: CALL HISTORY */}
        {activeTab === 'calls' && (
          <div className="sd-stack">
            <div className="sd-section-head">
              <h4><PhoneCall size={14} /> Previous Call Records</h4>
              <button type="button" className="sm-btn sm-btn-primary sm-btn-sm" onClick={onOpenOutcome}>
                <Plus size={13} /> Record Call
              </button>
            </div>
            {callRecords.length === 0 ? (
              <div className="sd-empty">
                <PhoneCall size={22} />
                <strong>No call history yet</strong>
                <span>Click &ldquo;Record Call&rdquo; above to log the first call outcome and counsellor notes.</span>
              </div>
            ) : (
              <div className="sd-card-list">
                {callRecords.map((call) => (
                  <article key={call.id} className="sd-record-card">
                    <div className="sd-record-head">
                      <span className={`sm-pill ${statusPillClass(call.outcome || 'Call')}`}>
                        {call.outcome || 'Call Logged'}
                      </span>
                      <span className="muted">{formatDateTime(call.occurredAt)}</span>
                    </div>
                    <p className="sd-record-notes">{call.notes || 'No call notes recorded.'}</p>
                    <div className="sd-record-meta">
                      <span><UserCheck size={12} /> {call.counsellorName || counsellorName}</span>
                      {call.durationSeconds ? <span><Clock size={12} /> {formatDuration(call.durationSeconds)}</span> : null}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: FOLLOW-UPS */}
        {activeTab === 'followups' && (
          <div className="sd-stack">
            <form className="sd-form-card" onSubmit={(e) => void handleAddFollowUp(e)} noValidate>
              <h4><Calendar size={14} /> Schedule Follow-up</h4>
              <div className="field">
                <label htmlFor="sd-fu-date">Date &amp; Time *</label>
                <input
                  id="sd-fu-date"
                  type="datetime-local"
                  value={fuDueAt}
                  aria-invalid={Boolean(fuValidation)}
                  aria-describedby={fuValidation ? 'sd-fu-error' : undefined}
                  onChange={(e) => { setFuDueAt(e.target.value); setFuValidation(null) }}
                />
              </div>
              <div className="field">
                <label htmlFor="sd-fu-notes">Notes</label>
                <input
                  id="sd-fu-notes"
                  value={fuNotes}
                  onChange={(e) => setFuNotes(e.target.value)}
                  placeholder="Call back about fee waiver or documents..."
                />
              </div>
              {fuValidation && <span id="sd-fu-error" role="alert" className="cm-field-error">{fuValidation}</span>}
              <button type="submit" className="sm-btn sm-btn-primary sm-btn-sm" disabled={fuSaving}>
                <Plus size={13} /> {fuSaving ? 'Scheduling…' : 'Add Follow-up'}
              </button>
            </form>

            <div className="sd-section">
              <h4>Pending Follow-ups ({pendingFollowUps.length})</h4>
              {pendingFollowUps.length === 0 ? (
                <p className="muted" style={{ fontSize: 12, margin: 0 }}>No pending follow-ups.</p>
              ) : (
                <div className="sd-card-list">
                  {pendingFollowUps.map((task) => {
                    const isEditing = editingFuId === task.id
                    return (
                      <div key={task.id} className="sd-record-card">
                        <div className="sd-record-head">
                          <strong>{task.kind.toUpperCase()} #{task.sequence}</strong>
                          <span className="sm-pill sm-pill-amber">Pending</span>
                        </div>
                        {!isEditing ? (
                          <>
                            <div className="muted" style={{ fontSize: 12 }}>Due: {formatDateTime(task.dueAt)}</div>
                            {task.notes && <p className="sd-record-notes">{task.notes}</p>}
                            <div className="sd-inline-actions">
                              <button
                                type="button"
                                className="sm-btn sm-btn-outline sm-btn-sm"
                                onClick={() => void onCompleteFollowUp(task.id, 'completed')}
                              >
                                <CheckCircle2 size={13} /> Complete
                              </button>
                              <button
                                type="button"
                                className="sm-btn sm-btn-outline sm-btn-sm"
                                onClick={() => {
                                  setEditingFuId(task.id)
                                  setEditFuDueAt(new Date(task.dueAt).toISOString().slice(0, 16))
                                  setEditFuNotes(task.notes ?? '')
                                }}
                              >
                                <Edit3 size={13} /> Reschedule
                              </button>
                              <button
                                type="button"
                                className="sm-btn sm-btn-danger-outline sm-btn-sm"
                                onClick={() => {
                                  if (window.confirm('Cancel this pending follow-up?')) {
                                    void onCompleteFollowUp(task.id, 'cancelled')
                                  }
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="sd-reschedule-box">
                            <input
                              type="datetime-local"
                              aria-label="Reschedule date and time"
                              value={editFuDueAt}
                              onChange={(e) => setEditFuDueAt(e.target.value)}
                            />
                            <input
                              aria-label="Follow-up note"
                              value={editFuNotes}
                              onChange={(e) => setEditFuNotes(e.target.value)}
                              placeholder="Updated follow-up notes..."
                            />
                            <div className="sd-inline-actions">
                              <button
                                type="button"
                                className="sm-btn sm-btn-primary sm-btn-sm"
                                disabled={fuSaving}
                                onClick={() => void handleSaveReschedule(task.id)}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                className="sm-btn sm-btn-outline sm-btn-sm"
                                onClick={() => setEditingFuId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="sd-section">
              <h4>Completed &amp; Past Follow-ups ({pastFollowUps.length})</h4>
              {pastFollowUps.length === 0 ? (
                <p className="muted" style={{ fontSize: 12, margin: 0 }}>No completed follow-ups yet.</p>
              ) : (
                <div className="sd-card-list">
                  {pastFollowUps.map((task) => (
                    <div key={task.id} className="sd-record-card">
                      <div className="sd-record-head">
                        <strong>{task.kind.toUpperCase()} #{task.sequence}</strong>
                        <span className={`sm-pill ${statusPillClass(task.status)}`}>{task.status}</span>
                      </div>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {task.completedAt ? `Completed ${formatDateTime(task.completedAt)}` : `Due ${formatDateTime(task.dueAt)}`}
                      </div>
                      {task.notes && <p className="sd-record-notes">{task.notes}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="sd-section">
              <h4><History size={14} /> Follow-up Timeline</h4>
              {followUpTimeline.length === 0 ? (
                <p className="muted" style={{ fontSize: 12, margin: 0 }}>No follow-up timeline events yet.</p>
              ) : (
                <div className="sm-timeline">
                  {followUpTimeline.map((item) => (
                    <div key={item.id} className="sm-timeline-item">
                      <div className="sm-timeline-dot" />
                      <div className="sm-timeline-body">
                        <div className="sm-timeline-head">
                          <strong>{item.title}</strong>
                          <span className="muted">{formatDateTime(item.timestamp)}</span>
                        </div>
                        <p className="sm-note-text">{item.notes}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: PREFERENCES */}
        {activeTab === 'preferences' && (
          <div className="sd-stack">
            <form className="sd-form-card" onSubmit={(e) => void handleSavePreferences(e)} noValidate>
              <h4><Star size={14} /> Course, College &amp; City Preferences</h4>
              <div className="field">
                <label htmlFor="sd-pref-course">Preferred Course</label>
                <input
                  id="sd-pref-course"
                  list="sd-course-list"
                  value={prefCourse}
                  onChange={(e) => { setPrefCourse(e.target.value); setPrefValidation(null) }}
                  placeholder="e.g. B.Tech Computer Science"
                />
                <datalist id="sd-course-list">
                  {courseOptions.map((c) => <option key={c} value={c} />)}
                </datalist>
              </div>
              <div className="field">
                <label htmlFor="sd-pref-college">Preferred College</label>
                <input
                  id="sd-pref-college"
                  list="sd-college-list"
                  value={prefCollege}
                  onChange={(e) => { setPrefCollege(e.target.value); setPrefValidation(null) }}
                  placeholder="e.g. Vilasat Institute of Technology"
                />
                <datalist id="sd-college-list">
                  {colleges.map((c) => <option key={c.id} value={c.name} />)}
                </datalist>
              </div>
              <div className="field">
                <label htmlFor="sd-pref-city">Preferred City / Location</label>
                <input
                  id="sd-pref-city"
                  value={prefCity}
                  onChange={(e) => { setPrefCity(e.target.value); setPrefValidation(null) }}
                  placeholder="e.g. Hyderabad, Tirupati, Bangalore"
                />
              </div>
              <div className="sd-two-col">
                <div className="field">
                  <label htmlFor="sd-pref-country">Country</label>
                  <select id="sd-pref-country" value={prefCountry} onChange={(e) => setPrefCountry(e.target.value)}>
                    {countryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="sd-pref-lang">Language</label>
                  <select id="sd-pref-lang" value={prefLanguage} onChange={(e) => setPrefLanguage(e.target.value)}>
                    {languageOptions.map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                </div>
              </div>
              {prefValidation && <span id="sd-pref-error" role="alert" className="cm-field-error">{prefValidation}</span>}
              <button type="submit" className="sm-btn sm-btn-primary sm-btn-sm" disabled={prefSaving}>
                {prefSaving ? 'Saving…' : 'Save Preferences'}
              </button>
            </form>

            <section className="sd-section">
              <h4><Building2 size={14} /> Ranked Colleges ({detail.preferences.length})</h4>
              <div className="sd-inline-actions" style={{ marginBottom: 10 }}>
                <select
                  aria-label="Add college from catalogue"
                  className="sd-select-grow"
                  value={prefCollegeId}
                  onChange={(e) => setPrefCollegeId(e.target.value)}
                >
                  <option value="">Select college from catalogue…</option>
                  {colleges.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="sm-btn sm-btn-outline sm-btn-sm"
                  disabled={prefSaving}
                  onClick={() => void handleAddCatalogueCollege()}
                >
                  <Plus size={13} /> Add
                </button>
              </div>
              {detail.preferences.length === 0 ? (
                <p className="muted" style={{ fontSize: 12, margin: 0 }}>No ranked colleges added yet.</p>
              ) : (
                <div className="sd-card-list">
                  {detail.preferences.map((pref, idx) => (
                    <div key={pref.id} className="sd-record-card sd-pref-row">
                      <div>
                        <strong>{idx + 1}. {pref.collegeName}</strong>
                        <div className="muted" style={{ fontSize: 12 }}>
                          {priorityLabel(pref.priority)}{pref.courseName ? ` · ${pref.courseName}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="sm-btn sm-btn-danger-outline sm-btn-sm"
                        onClick={() => void handleRemoveCollegePref(pref)}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 5: NOTES */}
        {activeTab === 'notes' && (
          <div className="sd-stack">
            <form className="sd-form-card" onSubmit={(e) => void handleAddNote(e)} noValidate>
              <h4><StickyNote size={14} /> Add Student Note</h4>
              <div className="field">
                <label htmlFor="sd-note-input">Counsellor Note *</label>
                <textarea
                  id="sd-note-input"
                  rows={3}
                  value={noteInput}
                  aria-invalid={Boolean(noteValidation)}
                  aria-describedby={noteValidation ? 'sd-note-error' : undefined}
                  onChange={(e) => { setNoteInput(e.target.value); setNoteValidation(null) }}
                  placeholder="Write counselling observations, parent feedback, or next steps..."
                />
              </div>
              {noteValidation && <span id="sd-note-error" role="alert" className="cm-field-error">{noteValidation}</span>}
              <button type="submit" className="sm-btn sm-btn-primary sm-btn-sm" disabled={noteSaving}>
                <Plus size={13} /> {noteSaving ? 'Saving…' : 'Save Note'}
              </button>
            </form>

            {notesList.length === 0 ? (
              <div className="sd-empty">
                <StickyNote size={22} />
                <strong>No notes yet</strong>
                <span>Add counsellor notes above to keep context across calls and follow-ups.</span>
              </div>
            ) : (
              <div className="sd-card-list">
                {notesList.map((note) => (
                  <article key={note.id} className="sd-record-card">
                    <div className="sd-record-head">
                      <strong>{note.authorName}</strong>
                      <span className="muted">{formatDateTime(note.createdAt)}</span>
                    </div>
                    <p className="sd-record-notes">{note.text}</p>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 6: MESSAGES */}
        {activeTab === 'messages' && (
          <div className="sd-stack" data-testid="drawer-messages-tab">
            <div className="sd-section-head">
              <h4><MessageSquare size={14} /> Communication Messages</h4>
              <span className="sm-pill sm-pill-blue">Chronological</span>
            </div>

            {chronologicalCommMessages.length === 0 ? (
              <div className="sd-empty">
                <MessageSquare size={22} />
                <strong>No messages yet</strong>
                <span>Send a WhatsApp, SMS, or Email message below to start the communication log.</span>
              </div>
            ) : (
              <div className="sd-card-list" aria-label="Student communication messages">
                {chronologicalCommMessages.map((msg) => {
                  const statusTone = msg.status === 'Failed'
                    ? 'sm-pill-red'
                    : msg.status === 'Received'
                      ? 'sm-pill-blue'
                      : 'sm-pill-green'
                  return (
                    <article key={msg.id} className="sd-record-card">
                      <div className="sd-record-head">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span className="sd-channel-badge">
                            {msg.channel === 'Email' ? <Mail size={11} /> : <MessageSquare size={11} />}
                            {msg.channel}
                          </span>
                          <span className={`sm-pill ${statusTone}`}>{msg.status}</span>
                        </div>
                        <span className="muted">{formatDateTime(msg.sentAt)}</span>
                      </div>
                      <p className="sd-record-notes">{msg.content}</p>
                      <div className="sd-record-meta">
                        <span>
                          <UserCheck size={12} /> {msg.sender}{msg.senderName ? ` · ${msg.senderName}` : ''}
                        </span>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}

            <form className="sd-form-card" onSubmit={(e) => void handleSendCommunicationMessage(e)} noValidate>
              <h4><Send size={13} /> Send Message (Demo Mode)</h4>
              <div className="field">
                <label htmlFor="sd-msg-channel">Channel</label>
                <select
                  id="sd-msg-channel"
                  value={msgChannel}
                  onChange={(e) => setMsgChannel(e.target.value as MessageChannel)}
                >
                  <option value="WhatsApp">WhatsApp</option>
                  <option value="SMS">SMS</option>
                  <option value="Email">Email</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="sd-msg-input">Message</label>
                <div className="sd-chat-input-row">
                  <input
                    id="sd-msg-input"
                    aria-label="Student communication message"
                    aria-invalid={Boolean(msgValidation)}
                    aria-describedby={msgValidation ? 'sd-msg-error' : undefined}
                    value={msgInput}
                    onChange={(e) => { setMsgInput(e.target.value); setMsgValidation(null) }}
                    placeholder={`Write ${msgChannel} message to ${firstName}…`}
                  />
                  <button type="submit" className="sm-btn sm-btn-primary sm-btn-sm" disabled={msgSending}>
                    <Send size={13} /> {msgSending ? 'Sending…' : 'Send'}
                  </button>
                </div>
              </div>
              {msgValidation && <span id="sd-msg-error" role="alert" className="cm-field-error">{msgValidation}</span>}
            </form>
          </div>
        )}

        {/* TAB 7: WHATSAPP DEMO */}
        {activeTab === 'whatsapp' && (
          <div className="sd-stack">
            <div className="sm-wa-mode-banner">
              <AlertTriangle size={15} />
              <div>
                <strong>Demo Mode · Local Conversation Only</strong>
                <span>Messages are stored in browser localStorage and are never sent to the WhatsApp API.</span>
              </div>
            </div>

            {!waConsented && (
              <div className="sm-wa-consent-warn">
                <div>
                  <strong>WhatsApp opt-in required</strong>
                  <span>Enable demo WhatsApp consent for {firstName} to send messages.</span>
                </div>
                <button
                  type="button"
                  className="sm-btn sm-btn-outline sm-btn-sm"
                  onClick={() => void onRecordConsent('whatsapp', 'opted_in')}
                >
                  Grant Opt-in
                </button>
              </div>
            )}

            <div className="sd-chat-thread" aria-label="WhatsApp demo conversation history">
              {sortedMessages.length === 0 ? (
                <div className="sd-empty">
                  <MessageCircle size={22} />
                  <strong>No messages yet</strong>
                  <span>Send a demo WhatsApp message below to start the conversation log.</span>
                </div>
              ) : (
                sortedMessages.map((msg) => {
                  const isInbound = msg.direction === 'inbound'
                  return (
                    <div key={msg.id} className={`sd-chat-bubble ${isInbound ? 'inbound' : 'outbound'}`}>
                      <div className="sd-chat-sender">
                        <span>{isInbound ? (msg.senderName || name) : (msg.senderName || counsellorName)}</span>
                        <span>{formatDateTime(msg.sentAt || msg.createdAt)}</span>
                      </div>
                      <p>{msg.payload?.body || 'Message'}</p>
                      <span className="sd-chat-status">{isInbound ? 'Received (Demo)' : 'Saved in Demo Mode'}</span>
                    </div>
                  )
                })
              )}
            </div>

            <form className="sd-chat-composer" onSubmit={(e) => void handleSendWhatsApp(e)} noValidate>
              <div className="sm-wa-chips">
                <button
                  type="button"
                  className="sm-chip-btn"
                  onClick={() => setWaInput((prev) => `${prev}${prev ? ' ' : ''}Hi ${firstName}, `)}
                >
                  + Name
                </button>
                <button
                  type="button"
                  className="sm-chip-btn"
                  onClick={() => setWaInput((prev) => `${prev}${prev ? ' ' : ''}sharing details for ${coursePref.interestedCourse || 'your preferred course'}.`)}
                >
                  + Course
                </button>
              </div>
              <div className="sd-chat-input-row">
                <input
                  aria-label="WhatsApp demo message"
                  aria-invalid={Boolean(waValidation)}
                  aria-describedby={waValidation ? 'sd-wa-error' : undefined}
                  value={waInput}
                  onChange={(e) => { setWaInput(e.target.value); setWaValidation(null) }}
                  placeholder={`Message ${firstName} in Demo Mode…`}
                />
                <button type="submit" className="sm-btn sm-btn-primary sm-btn-sm" disabled={waSending}>
                  <Send size={13} /> Send
                </button>
              </div>
              {waValidation && <span id="sd-wa-error" role="alert" className="cm-field-error">{waValidation}</span>}
            </form>
          </div>
        )}
      </div>

      {/* Drawer Sticky Footer Quick Actions */}
      <footer className="sd-footer">
        <button type="button" className="sm-btn sm-btn-primary sm-btn-sm" onClick={onOpenOutcome}>
          <PhoneCall size={13} /> Record Call
        </button>
        {canManage && counsellors.length > 0 && (
          <button type="button" className="sm-btn sm-btn-outline sm-btn-sm" onClick={onOpenAssign}>
            <UserCheck size={13} /> Counsellor
          </button>
        )}
        {student.status !== 'Not interested' ? (
          <button type="button" className="sm-btn sm-btn-danger-outline sm-btn-sm" onClick={onOpenReject}>
            <XCircle size={13} /> Reject
          </button>
        ) : (
          canManage && (
            <button type="button" className="sm-btn sm-btn-outline sm-btn-sm" onClick={onReactivate}>
              Reactivate
            </button>
          )
        )}
      </footer>
    </aside>
  )
}
