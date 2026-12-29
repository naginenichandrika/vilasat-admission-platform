import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  BookOpen,
  Building2,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Globe,
  GraduationCap,
  History,
  Mail,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  Phone,
  PhoneCall,
  Plus,
  RefreshCw,
  Save,
  Send,
  Star,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react'
import { apiRequest } from '../apiClient'
import { resolveCollegeImage } from './collegesLocalStore'
import { ErrorNotice, Notice, errorMessage, formatDateTime } from './common'
import { StudentEngagementPanel } from './featureCompletion/StudentEngagementPanel'
import {
  COURSE_LEVEL_OPTIONS,
  EDUCATION_STATUS_OPTIONS,
  PRIORITY_CHOICES,
  QUALIFICATION_OPTIONS,
  STREAM_OPTIONS,
  STUDY_DESTINATION_OPTIONS,
  buildActivityTimeline,
  calculateProfileCompletion,
  extractCoursePreferences,
  extractEducationDetails,
  priorityLabel,
  resolveStudentName,
  validateCoursePreferences,
  validateEducationDetails,
  validatePersonalContact,
  type ActivityTimelineEntry,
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
  localSendWhatsAppMock,
  localUpdateCollegePreferencePriority,
  localUpdateFollowUp,
  localUpdateStudentProfile,
  localWithdrawPreference,
  type LocalCollege,
  type LocalCommunicationMessage,
  type LocalCoursePreferences,
  type LocalEducationDetails,
  type LocalStudentNote,
  type MessageChannel,
} from './studentsLocalStore'

export type ProfileTabKey = 'overview' | 'education' | 'courses' | 'colleges' | 'activity' | 'messages'

export interface StudentDetailModel {
  student: StudentShape
  preferences: ProfilePreferenceShape[]
  assignment: { counsellorId: string; counsellorName: string; assignmentType: string; assignedAt?: string } | null
  interactions: ProfileInteractionShape[]
  followUps: ProfileFollowUpShape[]
  summaries: Array<{
    id: string
    summary: string
    interestLevel: string | null
    rejectionReason: string | null
    source: string
    createdAt: string
    budgetConcern?: boolean | null
    admissionTimeline?: string | null
    followUpRecommendation?: string | null
    reviewStatus?: 'draft' | 'reviewed' | 'rejected'
    reviewNote?: string | null
    editCount?: number
    model?: string | null
    updatedAt?: string
  }>
  messages: ProfileMessageShape[]
  recordings?: import('./featureCompletion/featureCompletionModel').RecordingRow[]
  transcripts?: import('./featureCompletion/featureCompletionModel').TranscriptRow[]
  organizationId?: string
  communicationMessages?: LocalCommunicationMessage[]
  notes?: LocalStudentNote[]
  campaigns: Array<{ id: string; name: string; status: string }>
  consents?: Array<{ channel: string; status: 'opted_in' | 'opted_out'; source: string | null; recordedAt: string }>
  nextFollowUpAt?: string | null
}

export interface CounsellorItem {
  id: string
  fullName: string
  email: string
  role: string
  activeLeads: number
}

const CHANNELS = ['call', 'whatsapp', 'email', 'sms'] as const

function studentDisplayName(student: StudentShape): string {
  return resolveStudentName(student)
}

function studentCodeText(student: StudentShape): string {
  return student.studentCode ?? student.student_code ?? `STU-${student.id.slice(0, 6).toUpperCase()}`
}

function studentStatusLabel(student: StudentShape): string {
  if (student.status === 'Callback requested' || student.status === 'Follow-up') return 'Follow-up'
  if (student.status === 'Not interested') return 'Not Interested'
  return student.status
}

function statusBadgeClass(label: string): string {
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

function choicePillClass(priority: number): string {
  if (priority === 1) return 'sp-choice-first'
  if (priority === 2) return 'sp-choice-second'
  return 'sp-choice-third'
}

function timelineToneClass(tone: ActivityTimelineEntry['tone']): string {
  if (tone === 'green') return 'sm-pill-green'
  if (tone === 'amber') return 'sm-pill-amber'
  if (tone === 'purple') return 'sm-pill-purple'
  if (tone === 'red') return 'sm-pill-red'
  if (tone === 'blue') return 'sm-pill-blue'
  return 'sm-pill-gray'
}

export function StudentProfileView({
  detail,
  apiMode,
  canManage,
  colleges,
  counsellors,
  courseOptions,
  countryOptions,
  languageOptions,
  whatsappLive,
  initialTab,
  onTabChange,
  noticeMessage,
  onBack,
  onRefreshDetail,
  onRefreshList,
  onRetryMetadata,
  metadataError,
  onOpenOutcome,
  onOpenWhatsApp,
  onOpenAssign,
  onOpenReject,
  onReactivate,
  onArchive,
  onRecordConsent,
  onCompleteFollowUp,
  onNotify,
  onError,
}: {
  detail: StudentDetailModel
  apiMode: boolean
  canManage: boolean
  colleges: LocalCollege[]
  counsellors: CounsellorItem[]
  courseOptions: string[]
  countryOptions: string[]
  languageOptions: string[]
  whatsappLive: boolean
  initialTab?: ProfileTabKey
  onTabChange?: (tab: ProfileTabKey) => void
  noticeMessage?: string | null
  onBack: () => void
  onRefreshDetail: () => Promise<boolean>
  onRefreshList: () => Promise<boolean>
  onRetryMetadata?: () => Promise<boolean>
  metadataError?: string | null
  onOpenOutcome: () => void
  onOpenWhatsApp: () => void
  onOpenAssign: () => void
  onOpenReject: () => void
  onReactivate: () => void
  onArchive: () => void
  onRecordConsent: (channel: string, decision: 'opted_in' | 'opted_out') => void
  onCompleteFollowUp: (followUpId: string, nextStatus: 'completed' | 'cancelled') => void
  onNotify: (message: string) => void
  onError: (message: string) => void
}) {
  const { student } = detail
  const name = studentDisplayName(student)
  const code = studentCodeText(student)
  const statusLabel = studentStatusLabel(student)
  const callAttempts = student.call_attempt_count ?? student.callAttemptCount ?? 0
  const waConsented = hasWhatsAppOptIn(student, detail.consents)
  const counsellorName = detail.assignment?.counsellorName
    ?? student.counsellorName
    ?? 'Unassigned'

  const [activeTab, setActiveTab] = useState<ProfileTabKey>(initialTab ?? 'overview')
  const [editMode, setEditMode] = useState(false)
  const [editingEducationTab, setEditingEducationTab] = useState(false)
  const [editingCoursesTab, setEditingCoursesTab] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})
  const [sectionFeedback, setSectionFeedback] = useState<string | null>(null)

  // Draft states synced from current student when entering edit or switching students
  const [personalDraft, setPersonalDraft] = useState({
    fullName: name,
    phone: student.phone,
    email: student.email ?? '',
    city: student.city ?? '',
    parentName: student.parentName ?? student.parent_name ?? '',
    website: student.website ?? '',
  })
  const [eduDraft, setEduDraft] = useState<LocalEducationDetails>(() => extractEducationDetails(student))
  const [courseDraft, setCourseDraft] = useState<LocalCoursePreferences>(() => extractCoursePreferences(student))

  // College preference add bar state
  const [selectedCollegeId, setSelectedCollegeId] = useState('')
  const [selectedPriority, setSelectedPriority] = useState<number>(1)
  const [collegeNote, setCollegeNote] = useState('')
  const [collegeError, setCollegeError] = useState<string | null>(null)
  const [collegeBusy, setCollegeBusy] = useState(false)

  // Activity filter & Follow-up input ref
  const [activityFilter, setActivityFilter] = useState<'all' | 'calls' | 'followups' | 'preferences' | 'communication'>('all')
  const followUpInputRef = useRef<HTMLInputElement>(null)
  const [editingFuId, setEditingFuId] = useState<string | null>(null)
  const [editFuDueAt, setEditFuDueAt] = useState('')
  const [editFuNotes, setEditFuNotes] = useState('')
  const [noteText, setNoteText] = useState('')
  const [noteError, setNoteError] = useState<string | null>(null)
  const [waQuickBody, setWaQuickBody] = useState('')
  const [waQuickError, setWaQuickError] = useState<string | null>(null)
  const [commMsgBody, setCommMsgBody] = useState('')
  const [commMsgChannel, setCommMsgChannel] = useState<MessageChannel>('SMS')
  const [commMsgError, setCommMsgError] = useState<string | null>(null)
  const [commMsgBusy, setCommMsgBusy] = useState(false)

  const chronologicalCommMessages = useMemo(() => {
    const raw = detail.communicationMessages
      ?? (student as { communicationMessages?: LocalCommunicationMessage[] }).communicationMessages
      ?? []
    return raw
      .slice()
      .sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime())
  }, [detail.communicationMessages, student])

  const syncDraftsFromStudent = () => {
    setPersonalDraft({
      fullName: studentDisplayName(student),
      phone: student.phone,
      email: student.email ?? '',
      city: student.city ?? '',
      parentName: student.parentName ?? student.parent_name ?? '',
      website: student.website ?? '',
    })
    setEduDraft(extractEducationDetails(student))
    setCourseDraft(extractCoursePreferences(student))
    setFormErrors({})
  }

  const previousStudentIdRef = useRef(student.id)

  useEffect(() => {
    const switchedStudent = previousStudentIdRef.current !== student.id
    previousStudentIdRef.current = student.id
    if (switchedStudent) {
      syncDraftsFromStudent()
      setEditMode(false)
      setEditingEducationTab(false)
      setEditingCoursesTab(false)
      setCollegeError(null)
      return
    }
    if (!editMode && !editingEducationTab && !editingCoursesTab) {
      syncDraftsFromStudent()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student.id, student.email, student.phone, student.fullName, student.full_name, student.city, student.qualification, student.preferredCourse, student.preferredCountry])

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab)
    }
  }, [student.id, initialTab])

  function selectTab(nextTab: ProfileTabKey) {
    setActiveTab(nextTab)
    onTabChange?.(nextTab)
  }

  useEffect(() => {
    const usedPriorities = new Set(detail.preferences.map((p) => p.priority))
    const nextDefault = [1, 2, 3].find((p) => !usedPriorities.has(p)) ?? 3
    setSelectedPriority(nextDefault)
  }, [detail.preferences])

  useEffect(() => {
    if (!menuOpen) return
    const close = () => setMenuOpen(false)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [menuOpen])

  const savedEdu = useMemo(() => extractEducationDetails(student), [student])
  const savedCourse = useMemo(() => extractCoursePreferences(student), [student])

  const completion = useMemo(
    () => calculateProfileCompletion(student, detail.preferences),
    [student, detail.preferences],
  )

  const timeline = useMemo(
    () => buildActivityTimeline({
      student,
      interactions: detail.interactions,
      followUps: detail.followUps,
      messages: detail.messages,
      assignment: detail.assignment,
    }),
    [student, detail.interactions, detail.followUps, detail.messages, detail.assignment],
  )

  const filteredTimeline = useMemo(() => {
    if (activityFilter === 'all') return timeline
    if (activityFilter === 'preferences') {
      return timeline.filter((e) => e.category === 'preferences' || e.category === 'profile' || e.category === 'created')
    }
    return timeline.filter((e) => e.category === activityFilter)
  }, [timeline, activityFilter])

  const collegeLookup = useMemo(() => {
    const map = new Map<string, LocalCollege>()
    for (const c of colleges) {
      map.set(c.id, c)
      map.set(c.name.toLowerCase(), c)
    }
    return map
  }, [colleges])

  const activePreferences = useMemo(
    () => detail.preferences.filter((p) => p.status === 'active').slice().sort((a, b) => a.priority - b.priority),
    [detail.preferences],
  )

  function showLocalFeedback(msg: string) {
    onNotify(msg)
    if (noticeMessage === undefined) {
      setSectionFeedback(msg)
      window.setTimeout(() => {
        setSectionFeedback((curr) => (curr === msg ? null : curr))
      }, 4500)
    }
  }

  async function refreshBoth(): Promise<boolean> {
    const [detailOk, listOk] = await Promise.all([onRefreshDetail(), onRefreshList()])
    return detailOk && listOk
  }

  async function saveEducationOnly() {
    const errs = validateEducationDetails(eduDraft)
    if (Object.keys(errs).length > 0) {
      setFormErrors(errs)
      return
    }
    setSaving(true)
    setFormErrors({})
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            qualification: eduDraft.qualification.trim(),
            intermediateGroup: eduDraft.stream.trim(),
          }),
        })
      } else {
        localUpdateStudentProfile(student.id, {
          educationDetails: eduDraft,
          updatedSections: ['Education Details'],
        })
      }
      const refreshed = await refreshBoth()
      setEditingEducationTab(false)
      if (refreshed) showLocalFeedback('Education details saved successfully.')
    } catch (err) {
      setFormErrors({ summary: errorMessage(err) })
    } finally {
      setSaving(false)
    }
  }

  async function saveCoursesOnly() {
    const errs = validateCoursePreferences(courseDraft)
    if (Object.keys(errs).length > 0) {
      setFormErrors(errs)
      return
    }
    setSaving(true)
    setFormErrors({})
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            preferredCourse: courseDraft.interestedCourse.trim(),
            preferredCountry: courseDraft.preferredCountry.trim(),
            preferredLanguage: courseDraft.preferredLanguage.trim(),
            interests: courseDraft.additionalInterests.trim() || undefined,
          }),
        })
      } else {
        localUpdateStudentProfile(student.id, {
          coursePreferences: courseDraft,
          updatedSections: ['Course Preferences'],
        })
      }
      const refreshed = await refreshBoth()
      setEditingCoursesTab(false)
      if (refreshed) showLocalFeedback('Course preferences saved successfully.')
    } catch (err) {
      setFormErrors({ summary: errorMessage(err) })
    } finally {
      setSaving(false)
    }
  }

  async function saveUnifiedProfile() {
    const personalErrs = validatePersonalContact(personalDraft)
    const eduTouchedOrFilled = Boolean(
      eduDraft.institutionName.trim()
      || eduDraft.score.trim()
      || eduDraft.passingYear.trim()
      || eduDraft.status.trim()
      || (savedEdu.institutionName && savedEdu.score),
    )
    const eduErrs = eduTouchedOrFilled ? validateEducationDetails(eduDraft) : {}

    const courseTouchedOrFilled = Boolean(
      courseDraft.courseLevel.trim()
      || courseDraft.studyDestination.trim()
      || (savedCourse.interestedCourse && savedCourse.courseLevel),
    )
    const courseErrs = courseTouchedOrFilled ? validateCoursePreferences(courseDraft) : {}

    const allErrs = { ...personalErrs, ...eduErrs, ...courseErrs }
    if (Object.keys(allErrs).length > 0) {
      setFormErrors({
        ...allErrs,
        summary: 'Please fix the highlighted validation errors before saving.',
      })
      if (allErrs.fullName) {
        document.getElementById('sp-edit-name')?.focus()
      }
      return
    }

    setSaving(true)
    setFormErrors({})
    try {
      const updatedSections = ['Personal & Contact']
      if (eduTouchedOrFilled) updatedSections.push('Education Details')
      if (courseTouchedOrFilled) updatedSections.push('Course Preferences')

      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            fullName: personalDraft.fullName.trim(),
            phone: personalDraft.phone.trim(),
            email: personalDraft.email.trim(),
            city: personalDraft.city.trim() || undefined,
            parentName: personalDraft.parentName.trim() || undefined,
            qualification: eduDraft.qualification.trim() || undefined,
            intermediateGroup: eduDraft.stream.trim() || undefined,
            preferredCourse: courseDraft.interestedCourse.trim() || undefined,
            preferredCountry: courseDraft.preferredCountry.trim() || undefined,
            preferredLanguage: courseDraft.preferredLanguage.trim() || undefined,
            interests: courseDraft.additionalInterests.trim() || undefined,
          }),
        })
      } else {
        localUpdateStudentProfile(student.id, {
          fullName: personalDraft.fullName,
          phone: personalDraft.phone,
          email: personalDraft.email,
          parentName: personalDraft.parentName,
          website: personalDraft.website,
          city: personalDraft.city,
          educationDetails: eduTouchedOrFilled || eduDraft.qualification || eduDraft.stream ? eduDraft : undefined,
          coursePreferences: courseTouchedOrFilled || courseDraft.interestedCourse ? courseDraft : undefined,
          updatedSections,
        })
      }
      const refreshed = await refreshBoth()
      setEditMode(false)
      setEditingEducationTab(false)
      setEditingCoursesTab(false)
      if (refreshed) showLocalFeedback('Student profile changes saved successfully.')
    } catch (err) {
      setFormErrors({ summary: errorMessage(err) })
    } finally {
      setSaving(false)
    }
  }

  function cancelEdits() {
    syncDraftsFromStudent()
    setEditMode(false)
    setEditingEducationTab(false)
    setEditingCoursesTab(false)
  }

  async function handleAddCollegePreference() {
    if (!selectedCollegeId) {
      setCollegeError('Select a college from the list first.')
      return
    }
    const matched = colleges.find((c) => c.id === selectedCollegeId)
    if (!matched) {
      setCollegeError('Selected college is not available in the catalogue.')
      return
    }
    const alreadyExists = activePreferences.some(
      (p) => p.collegeId === matched.id || p.collegeName.toLowerCase() === matched.name.toLowerCase(),
    )
    if (alreadyExists) {
      setCollegeError(`${matched.name} is already added. Choose a different college or update its priority below.`)
      return
    }

    setCollegeBusy(true)
    setCollegeError(null)
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}/college-preferences`, {
          method: 'POST',
          body: JSON.stringify({
            collegeId: matched.id,
            priority: selectedPriority,
            interestLevel: 'high',
            notes: collegeNote.trim() || undefined,
          }),
        })
      } else {
        localAddCollegePreference(student.id, {
          collegeId: matched.id,
          priority: selectedPriority,
          courseName: savedCourse.interestedCourse || undefined,
          notes: collegeNote.trim() || undefined,
        })
      }
      setSelectedCollegeId('')
      setCollegeNote('')
      const refreshed = await refreshBoth()
      if (refreshed) showLocalFeedback(`Added ${matched.name} (${priorityLabel(selectedPriority)}).`)
    } catch (err) {
      setCollegeError(errorMessage(err))
    } finally {
      setCollegeBusy(false)
    }
  }

  async function handlePriorityChange(pref: ProfilePreferenceShape, nextPriority: number) {
    setCollegeError(null)
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}/college-preferences`, {
          method: 'POST',
          body: JSON.stringify({
            collegeId: pref.collegeId,
            courseId: pref.courseId ?? undefined,
            priority: nextPriority,
            interestLevel: (pref.interestLevel as 'low' | 'medium' | 'high') || 'medium',
            notes: pref.notes ?? undefined,
          }),
        })
      } else {
        localUpdateCollegePreferencePriority(student.id, pref.id, nextPriority)
      }
      const refreshed = await refreshBoth()
      if (refreshed) showLocalFeedback(`Updated ${pref.collegeName} to ${priorityLabel(nextPriority)}.`)
    } catch (err) {
      setCollegeError(errorMessage(err))
    }
  }

  async function handleRemovePreference(pref: ProfilePreferenceShape) {
    setCollegeError(null)
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}/college-preferences/${pref.id}`, { method: 'DELETE' })
      } else {
        localWithdrawPreference(student.id, pref.id)
      }
      const refreshed = await refreshBoth()
      if (refreshed) showLocalFeedback(`Removed ${pref.collegeName} from college preferences.`)
    } catch (err) {
      setCollegeError(errorMessage(err))
    }
  }

  const ringRadius = 38
  const ringCircumference = 2 * Math.PI * ringRadius
  const ringOffset = ringCircumference * (1 - completion.percentage / 100)

  const extraQualOptions = useMemo(() => {
    const base = [...QUALIFICATION_OPTIONS] as string[]
    if (eduDraft.qualification && !base.includes(eduDraft.qualification)) base.push(eduDraft.qualification)
    return base
  }, [eduDraft.qualification])

  const extraCourseOptions = useMemo(() => {
    const set = new Set(courseOptions)
    if (courseDraft.interestedCourse) set.add(courseDraft.interestedCourse)
    return Array.from(set)
  }, [courseOptions, courseDraft.interestedCourse])

  const extraCountryOptions = useMemo(() => {
    const set = new Set(countryOptions)
    if (courseDraft.preferredCountry) set.add(courseDraft.preferredCountry)
    return Array.from(set)
  }, [countryOptions, courseDraft.preferredCountry])

  const extraLanguageOptions = useMemo(() => {
    const set = new Set(languageOptions)
    if (courseDraft.preferredLanguage) set.add(courseDraft.preferredLanguage)
    return Array.from(set)
  }, [languageOptions, courseDraft.preferredLanguage])

  return (
    <div className="sp-shell" data-testid="student-profile-view">
      {/* Top Bar with Back Arrow + Edit Profile */}
      <header className="sp-topbar">
        <div className="sp-topbar-left">
          <button
            type="button"
            className="sp-back-btn"
            aria-label="Back to students list"
            onClick={onBack}
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <h1 className="sp-page-title">Student Profile</h1>
            <p className="sp-page-subtitle">
              View and manage student information, preferences and activity details.
            </p>
          </div>
        </div>

        <div className="sp-topbar-actions">
          {editMode ? (
            <>
              <button
                type="button"
                className="sm-btn sm-btn-outline"
                disabled={saving}
                onClick={cancelEdits}
              >
                <X size={15} />
                <span>Cancel</span>
              </button>
              <button
                type="button"
                className="sm-btn sm-btn-primary"
                disabled={saving}
                onClick={() => void saveUnifiedProfile()}
              >
                <Save size={15} />
                <span>{saving ? 'Saving…' : 'Save Changes'}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="sm-btn sm-btn-outline"
                onClick={() => {
                  syncDraftsFromStudent()
                  selectTab('overview')
                  setEditMode(true)
                }}
              >
                <Edit3 size={15} />
                <span>Edit Profile</span>
              </button>
              <div className="sm-menu-anchor">
                <button
                  type="button"
                  className="sm-dots-btn sp-dots-bordered"
                  aria-label="More student actions"
                  aria-expanded={menuOpen}
                  onClick={(e) => {
                    e.stopPropagation()
                    setMenuOpen((prev) => !prev)
                  }}
                >
                  <MoreHorizontal size={16} />
                </button>
                {menuOpen && (
                  <div className="sm-dropdown" role="menu" onClick={(e) => e.stopPropagation()}>
                    <button type="button" role="menuitem" className="sm-dropdown-item" onClick={() => { setMenuOpen(false); onOpenOutcome() }}>
                      <PhoneCall size={14} /> Record Call Outcome
                    </button>
                    <button type="button" role="menuitem" className="sm-dropdown-item" onClick={() => { setMenuOpen(false); onOpenWhatsApp() }}>
                      <MessageCircle size={14} /> Send WhatsApp
                    </button>
                    {canManage && counsellors.length > 0 && (
                      <button type="button" role="menuitem" className="sm-dropdown-item" onClick={() => { setMenuOpen(false); onOpenAssign() }}>
                        <UserCheck size={14} /> Assign Counsellor
                      </button>
                    )}
                    {canManage && ['Not interested', 'Not Answered', 'Unresolved'].includes(student.status) && (
                      <button type="button" role="menuitem" className="sm-dropdown-item" onClick={() => { setMenuOpen(false); onReactivate() }}>
                        <RefreshCw size={14} /> Reactivate Student
                      </button>
                    )}
                    <div className="sm-dropdown-divider" />
                    {student.status !== 'Not interested' && (
                      <button type="button" role="menuitem" className="sm-dropdown-item sm-dropdown-danger" onClick={() => { setMenuOpen(false); onOpenReject() }}>
                        <XCircle size={14} /> Reject Student
                      </button>
                    )}
                    {canManage && (
                      <button type="button" role="menuitem" className="sm-dropdown-item sm-dropdown-danger" onClick={() => { setMenuOpen(false); onArchive() }}>
                        <Archive size={14} /> Archive Student
                      </button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </header>

      {(sectionFeedback || noticeMessage) && <Notice kind="success">{sectionFeedback ?? noticeMessage}</Notice>}
      {metadataError && (
        <ErrorNotice
          message={metadataError}
          onRetry={onRetryMetadata ? () => void onRetryMetadata() : undefined}
        />
      )}
      {formErrors.summary && <ErrorNotice message={formErrors.summary} />}

      {/* Profile Hero Banner Card */}
      <section className="sp-hero-card">
        <div className="sp-hero-identity">
          <div className={`sp-hero-avatar ${avatarToneClass(name)}`}>
            <span>{initialsOf(name)}</span>
            <span className="sp-avatar-badge" title={code} />
          </div>
          <div className="sp-hero-info">
            <div className="sp-hero-name-row">
              <h2>{name}</h2>
              <span className={`sm-pill ${statusBadgeClass(statusLabel)}`}>{statusLabel}</span>
              <span className="sp-code-chip">{code}</span>
            </div>
            <div className="sp-hero-contact">
              <span><Mail size={13} /> {student.email || 'Email not provided'}</span>
              <span><Phone size={13} /> {student.phone}</span>
            </div>
          </div>
        </div>

        {/* Dynamic Profile Completion Indicator */}
        <div className="sp-completion-box" data-testid="profile-completion-card">
          <div className="sp-ring-wrap">
            <svg className="sp-ring-svg" viewBox="0 0 92 92" aria-label={`Profile completion ${completion.percentage}%`}>
              <circle className="sp-ring-bg" cx="46" cy="46" r={ringRadius} />
              <circle
                className="sp-ring-fill"
                cx="46"
                cy="46"
                r={ringRadius}
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
              />
            </svg>
            <strong className="sp-ring-value" data-testid="profile-completion-pct">{completion.percentage}%</strong>
          </div>
          <div className="sp-completion-copy">
            <div className="sp-completion-head">
              <strong>Profile Completion</strong>
              <span data-testid="profile-completion-bar-pct">{completion.percentage}%</span>
            </div>
            <div className="sp-progress-track">
              <div className="sp-progress-fill" style={{ width: `${completion.percentage}%` }} />
            </div>
            <p className="sp-completion-msg">{completion.statusMessage}</p>
            <div className="sp-completion-meta">
              {completion.completedSections.length > 0 && (
                <span className="sp-completed-tag">
                  Done: {completion.completedSections.join(', ')}
                </span>
              )}
              {completion.missingItems.length > 0 && (
                <span className="sp-missing-tag" data-testid="profile-missing-items">
                  Missing: {completion.missingItems.slice(0, 3).join(', ')}
                  {completion.missingItems.length > 3 ? ` +${completion.missingItems.length - 3} more` : ''}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* 3 Mini Stat Boxes */}
        <div className="sp-hero-stats">
          <div className="sp-mini-stat sp-mini-blue">
            <span className="sp-mini-stat-icon"><GraduationCap size={17} /></span>
            <div>
              <strong>{callAttempts}</strong>
              <span>Call Attempts</span>
            </div>
          </div>
          <div className="sp-mini-stat sp-mini-purple">
            <span className="sp-mini-stat-icon"><Calendar size={17} /></span>
            <div>
              <strong>{detail.followUps.length}</strong>
              <span>Follow-ups</span>
            </div>
          </div>
          <div className="sp-mini-stat sp-mini-green">
            <span className="sp-mini-stat-icon"><Building2 size={17} /></span>
            <div>
              <strong data-testid="hero-college-pref-count">{activePreferences.length}</strong>
              <span>College Prefs</span>
            </div>
          </div>
        </div>
      </section>

      {/* 5 Section Tabs */}
      <nav className="sp-tabs" role="tablist" aria-label="Student profile sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'overview'}
          className={`sp-tab ${activeTab === 'overview' ? 'active' : ''}`}
          onClick={() => selectTab('overview')}
        >
          <Building2 size={15} /> Overview
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'education'}
          className={`sp-tab ${activeTab === 'education' ? 'active' : ''}`}
          onClick={() => selectTab('education')}
        >
          <BookOpen size={15} /> Education Details
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'courses'}
          className={`sp-tab ${activeTab === 'courses' ? 'active' : ''}`}
          onClick={() => selectTab('courses')}
        >
          <Star size={15} /> Course Preferences
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'colleges'}
          className={`sp-tab ${activeTab === 'colleges' ? 'active' : ''}`}
          onClick={() => selectTab('colleges')}
        >
          <GraduationCap size={15} /> College Preferences ({activePreferences.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'activity'}
          className={`sp-tab ${activeTab === 'activity' ? 'active' : ''}`}
          onClick={() => selectTab('activity')}
        >
          <History size={15} /> Activity History ({timeline.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'messages'}
          className={`sp-tab ${activeTab === 'messages' ? 'active' : ''}`}
          onClick={() => selectTab('messages')}
        >
          <MessageSquare size={15} /> Messages ({chronologicalCommMessages.length})
        </button>
      </nav>

      {/* Main Layout: Content Area + Right Summary & Quick Actions Sidebar */}
      <div className="sp-main-grid">
        <div className="sp-content-col">
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && !editMode && (
            <div className="sp-overview-stack">
              <div className="sp-cards-two-col">
                {/* Education Summary Card */}
                <section className="sp-card">
                  <div className="sp-card-head">
                    <h3><BookOpen size={16} /> Education Details</h3>
                    <button
                      type="button"
                      className="sm-btn sm-btn-outline sm-btn-sm"
                      onClick={() => {
                        syncDraftsFromStudent()
                        selectTab('education')
                        setEditingEducationTab(true)
                      }}
                    >
                      Edit
                    </button>
                  </div>
                  <dl className="sp-kv-grid">
                    <dt>Qualification</dt><dd>{savedEdu.qualification || '—'}</dd>
                    <dt>Stream</dt><dd>{savedEdu.stream || '—'}</dd>
                    <dt>Percentage / CGPA</dt><dd>{savedEdu.score || '—'}</dd>
                    <dt>Passing Year</dt><dd>{savedEdu.passingYear || '—'}</dd>
                    <dt>School / College</dt><dd>{savedEdu.institutionName || '—'}</dd>
                    <dt>Status</dt><dd>{savedEdu.status || '—'}</dd>
                  </dl>
                </section>

                {/* Course Preferences Summary Card */}
                <section className="sp-card">
                  <div className="sp-card-head">
                    <h3><Star size={16} /> Course Preferences</h3>
                    <button
                      type="button"
                      className="sm-btn sm-btn-outline sm-btn-sm"
                      onClick={() => {
                        syncDraftsFromStudent()
                        selectTab('courses')
                        setEditingCoursesTab(true)
                      }}
                    >
                      Edit
                    </button>
                  </div>
                  <dl className="sp-kv-grid">
                    <dt>Interested Course</dt><dd>{savedCourse.interestedCourse || '—'}</dd>
                    <dt>Preferred Country</dt><dd>{savedCourse.preferredCountry || '—'}</dd>
                    <dt>Preferred City</dt><dd>{savedCourse.preferredCity || student.city || '—'}</dd>
                    <dt>Course Level</dt><dd>{savedCourse.courseLevel || '—'}</dd>
                    <dt>Preferred Language</dt><dd>{savedCourse.preferredLanguage || '—'}</dd>
                    <dt>Study Destination</dt><dd>{savedCourse.studyDestination || '—'}</dd>
                    <dt>Additional Interests</dt><dd>{savedCourse.additionalInterests || '—'}</dd>
                  </dl>
                </section>
              </div>

              <div className="sp-cards-two-col">
                {/* College Preferences Preview Card */}
                <section className="sp-card">
                  <div className="sp-card-head">
                    <h3><Building2 size={16} /> College Preferences</h3>
                    <button
                      type="button"
                      className="sm-btn sm-btn-outline sm-btn-sm"
                      onClick={() => selectTab('colleges')}
                    >
                      <Plus size={13} /> Add College
                    </button>
                  </div>
                  {activePreferences.length === 0 ? (
                    <div className="sp-empty-mini">
                      <p>No college preferences selected yet.</p>
                      <button type="button" className="sm-link-btn" onClick={() => selectTab('colleges')}>
                        Select colleges from catalogue →
                      </button>
                    </div>
                  ) : (
                    <div className="sp-pref-mini-list">
                      {activePreferences.map((pref, idx) => {
                        const matched = collegeLookup.get(pref.collegeId) ?? collegeLookup.get(pref.collegeName.toLowerCase())
                        return (
                          <div key={pref.id} className="sp-pref-mini-row">
                            <span className="sp-rank-badge">{idx + 1}</span>
                            <img
                              src={resolveCollegeImage(matched?.logoUrl)}
                              alt={pref.collegeName}
                              className="sp-pref-thumb"
                            />
                            <div className="sp-pref-copy">
                              <strong>
                                {pref.collegeName}
                                {matched?.shortName ? ` (${matched.shortName})` : ''}
                              </strong>
                              <span>{matched?.location || matched?.city || 'College Catalogue'}</span>
                            </div>
                            <span className={`sp-choice-pill ${choicePillClass(pref.priority)}`}>
                              {priorityLabel(pref.priority)}
                            </span>
                            <button
                              type="button"
                              className="sp-icon-trash"
                              aria-label={`Remove ${pref.collegeName}`}
                              onClick={() => void handleRemovePreference(pref)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>

                {/* Contact Information Card */}
                <section className="sp-card">
                  <div className="sp-card-head">
                    <h3><Phone size={16} /> Contact Information</h3>
                    <button
                      type="button"
                      className="sm-btn sm-btn-outline sm-btn-sm"
                      onClick={() => {
                        syncDraftsFromStudent()
                        setEditMode(true)
                      }}
                    >
                      Edit
                    </button>
                  </div>
                  <dl className="sp-kv-grid">
                    <dt>Full Name</dt><dd>{name}</dd>
                    <dt>Phone Number</dt><dd>{student.phone}</dd>
                    <dt>Email</dt><dd>{student.email || '—'}</dd>
                    <dt>City</dt><dd>{student.city || '—'}</dd>
                    <dt>Parent / Guardian</dt><dd>{student.parentName || student.parent_name || '—'}</dd>
                    <dt>Website / Link</dt><dd>{student.website || '—'}</dd>
                  </dl>
                </section>
              </div>

              {/* Activity Timeline Preview Card */}
              <section className="sp-card">
                <div className="sp-card-head">
                  <h3><History size={16} /> Student Activity Timeline</h3>
                  <button type="button" className="sm-link-btn" onClick={() => selectTab('activity')}>
                    View All
                  </button>
                </div>
                {timeline.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: 13 }}>No activity recorded yet.</p>
                ) : (
                  <div className="sp-timeline-preview">
                    {timeline.slice(0, 4).map((entry) => (
                      <div key={entry.id} className="sp-timeline-preview-row">
                        <span className="sp-timeline-dot" />
                        <span className="sp-timeline-date">{formatDateTime(entry.timestamp)}</span>
                        <span className="sp-timeline-title">
                          <strong>{entry.title}</strong>
                          {entry.description ? ` — ${entry.description}` : ''}
                        </span>
                        <span className={`sm-pill ${timelineToneClass(entry.tone)}`}>{entry.badge}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* UNIFIED EDIT PROFILE FORM (when Edit Profile active on Overview) */}
          {activeTab === 'overview' && editMode && (
            <div className="sp-card sp-edit-panel" data-testid="edit-profile-panel">
              <div className="sp-card-head">
                <h3><Edit3 size={16} /> Edit Student Profile</h3>
                <span className="muted" style={{ fontSize: 12 }}>Update personal, contact, education, or course details</span>
              </div>

              <div className="sp-form-section">
                <h4>Personal &amp; Contact Information</h4>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="sp-edit-name">Full Name *</label>
                    <input
                      id="sp-edit-name"
                      aria-invalid={Boolean(formErrors.fullName)}
                      aria-describedby={formErrors.fullName ? 'sp-edit-name-err' : undefined}
                      value={personalDraft.fullName}
                      onChange={(e) => {
                        const value = e.target.value
                        setPersonalDraft((p) => ({ ...p, fullName: value }))
                        if (formErrors.fullName && value.trim().length >= 2) {
                          setFormErrors((prev) => {
                            const next = { ...prev }
                            delete next.fullName
                            const remainingKeys = Object.keys(next).filter((k) => k !== 'summary')
                            if (remainingKeys.length === 0) delete next.summary
                            return next
                          })
                        }
                      }}
                    />
                    {formErrors.fullName && <span id="sp-edit-name-err" role="alert" className="cm-field-error">{formErrors.fullName}</span>}
                  </div>
                  <div className="field">
                    <label htmlFor="sp-edit-phone">Phone Number *</label>
                    <input
                      id="sp-edit-phone"
                      aria-invalid={Boolean(formErrors.phone)}
                      aria-describedby={formErrors.phone ? 'sp-edit-phone-err' : undefined}
                      value={personalDraft.phone}
                      onChange={(e) => setPersonalDraft((p) => ({ ...p, phone: e.target.value }))}
                    />
                    {formErrors.phone && <span id="sp-edit-phone-err" role="alert" className="cm-field-error">{formErrors.phone}</span>}
                  </div>
                  <div className="field">
                    <label htmlFor="sp-edit-email">Email</label>
                    <input
                      id="sp-edit-email"
                      type="email"
                      aria-invalid={Boolean(formErrors.email)}
                      aria-describedby={formErrors.email ? 'sp-edit-email-err' : undefined}
                      value={personalDraft.email}
                      onChange={(e) => setPersonalDraft((p) => ({ ...p, email: e.target.value }))}
                      placeholder="student@email.com"
                    />
                    {formErrors.email && <span id="sp-edit-email-err" role="alert" className="cm-field-error">{formErrors.email}</span>}
                  </div>
                  <div className="field">
                    <label htmlFor="sp-edit-city">City</label>
                    <input
                      id="sp-edit-city"
                      value={personalDraft.city}
                      onChange={(e) => setPersonalDraft((p) => ({ ...p, city: e.target.value }))}
                      placeholder="Hyderabad"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="sp-edit-parent">Parent / Guardian Name</label>
                    <input
                      id="sp-edit-parent"
                      value={personalDraft.parentName}
                      onChange={(e) => setPersonalDraft((p) => ({ ...p, parentName: e.target.value }))}
                      placeholder="Optional"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="sp-edit-website">Website / Portfolio</label>
                    <input
                      id="sp-edit-website"
                      aria-invalid={Boolean(formErrors.website)}
                      aria-describedby={formErrors.website ? 'sp-edit-website-err' : undefined}
                      value={personalDraft.website}
                      onChange={(e) => setPersonalDraft((p) => ({ ...p, website: e.target.value }))}
                      placeholder="https://"
                    />
                    {formErrors.website && <span id="sp-edit-website-err" role="alert" className="cm-field-error">{formErrors.website}</span>}
                  </div>
                </div>
              </div>

              <div className="sp-form-section">
                <h4>Education Details</h4>
                <EducationFieldsGrid
                  draft={eduDraft}
                  errors={formErrors}
                  qualOptions={extraQualOptions}
                  onChange={setEduDraft}
                  idPrefix="sp-unified-edu"
                />
              </div>

              <div className="sp-form-section">
                <h4>Course Preferences</h4>
                <CourseFieldsGrid
                  draft={courseDraft}
                  errors={formErrors}
                  courseOptions={extraCourseOptions}
                  countryOptions={extraCountryOptions}
                  languageOptions={extraLanguageOptions}
                  onChange={setCourseDraft}
                  idPrefix="sp-unified-course"
                />
              </div>

              <div className="sp-form-actions">
                <button type="button" className="sm-btn sm-btn-outline" disabled={saving} onClick={cancelEdits}>
                  Cancel
                </button>
                <button type="button" className="sm-btn sm-btn-primary" disabled={saving} onClick={() => void saveUnifiedProfile()}>
                  <Save size={15} /> {saving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: EDUCATION DETAILS */}
          {activeTab === 'education' && (
            <section className="sp-card" data-testid="education-tab-panel">
              <div className="sp-card-head">
                <h3><BookOpen size={17} /> Education Details</h3>
                {!editingEducationTab && (
                  <button
                    type="button"
                    className="sm-btn sm-btn-primary sm-btn-sm"
                    onClick={() => {
                      syncDraftsFromStudent()
                      setEditingEducationTab(true)
                    }}
                  >
                    <Edit3 size={14} /> Edit Education Details
                  </button>
                )}
              </div>

              {!editingEducationTab ? (
                <div className="sp-detail-view">
                  <dl className="sp-detail-kv-wide">
                    <dt>Qualification</dt><dd>{savedEdu.qualification || 'Not recorded'}</dd>
                    <dt>Stream</dt><dd>{savedEdu.stream || 'Not recorded'}</dd>
                    <dt>School or College Name</dt><dd>{savedEdu.institutionName || 'Not recorded'}</dd>
                    <dt>Percentage or CGPA</dt><dd>{savedEdu.score || 'Not recorded'}</dd>
                    <dt>Passing Year</dt><dd>{savedEdu.passingYear || 'Not recorded'}</dd>
                    <dt>Education Status</dt><dd>{savedEdu.status || 'Not recorded'}</dd>
                  </dl>
                  {(!savedEdu.institutionName || !savedEdu.score || !savedEdu.passingYear) && (
                    <div className="sp-hint-banner">
                      <AlertCircle size={15} />
                      <span>Complete all 6 Education Details fields to reach full Education completion.</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="sp-form-section" style={{ borderTop: 0, paddingTop: 0 }}>
                  <EducationFieldsGrid
                    draft={eduDraft}
                    errors={formErrors}
                    qualOptions={extraQualOptions}
                    onChange={setEduDraft}
                    idPrefix="sp-tab-edu"
                  />
                  <div className="sp-form-actions">
                    <button type="button" className="sm-btn sm-btn-outline" disabled={saving} onClick={cancelEdits}>
                      Cancel
                    </button>
                    <button type="button" className="sm-btn sm-btn-primary" disabled={saving} onClick={() => void saveEducationOnly()}>
                      <Save size={15} /> {saving ? 'Saving…' : 'Save Changes'}
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* TAB 3: COURSE PREFERENCES */}
          {activeTab === 'courses' && (
            <section className="sp-card" data-testid="courses-tab-panel">
              <div className="sp-card-head">
                <h3><Star size={17} /> Course Preferences</h3>
                {!editingCoursesTab && (
                  <button
                    type="button"
                    className="sm-btn sm-btn-primary sm-btn-sm"
                    onClick={() => {
                      syncDraftsFromStudent()
                      setEditingCoursesTab(true)
                    }}
                  >
                    <Edit3 size={14} /> Edit Course Preferences
                  </button>
                )}
              </div>

              {!editingCoursesTab ? (
                <div className="sp-detail-view">
                  <dl className="sp-detail-kv-wide">
                    <dt>Interested Course</dt><dd>{savedCourse.interestedCourse || 'Not recorded'}</dd>
                    <dt>Preferred Country</dt><dd>{savedCourse.preferredCountry || 'Not recorded'}</dd>
                    <dt>Preferred City / Location</dt><dd>{savedCourse.preferredCity || student.city || 'Not recorded'}</dd>
                    <dt>Course Level</dt><dd>{savedCourse.courseLevel || 'Not recorded'}</dd>
                    <dt>Preferred Language</dt><dd>{savedCourse.preferredLanguage || 'Not recorded'}</dd>
                    <dt>Study Destination</dt><dd>{savedCourse.studyDestination || 'Not recorded'}</dd>
                    <dt>Additional Interests</dt><dd>{savedCourse.additionalInterests || 'None recorded'}</dd>
                  </dl>
                </div>
              ) : (
                <div className="sp-form-section" style={{ borderTop: 0, paddingTop: 0 }}>
                  <CourseFieldsGrid
                    draft={courseDraft}
                    errors={formErrors}
                    courseOptions={extraCourseOptions}
                    countryOptions={extraCountryOptions}
                    languageOptions={extraLanguageOptions}
                    onChange={setCourseDraft}
                    idPrefix="sp-tab-course"
                  />
                  <div className="sp-form-actions">
                    <button type="button" className="sm-btn sm-btn-outline" disabled={saving} onClick={cancelEdits}>
                      Cancel
                    </button>
                    <button type="button" className="sm-btn sm-btn-primary" disabled={saving} onClick={() => void saveCoursesOnly()}>
                      <Save size={15} /> {saving ? 'Saving…' : 'Save Changes'}
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* TAB 4: COLLEGE PREFERENCES */}
          {activeTab === 'colleges' && (
            <section className="sp-card" data-testid="colleges-tab-panel">
              <div className="sp-card-head">
                <div>
                  <h3><Building2 size={17} /> College Preferences</h3>
                  <p className="sp-card-sub">
                    Select multiple colleges from the Colleges Catalogue and rank priority choices.
                  </p>
                </div>
                <span className="sp-count-pill">{activePreferences.length} Selected</span>
              </div>

              {collegeError && (
                <ErrorNotice
                  message={collegeError}
                  onRetry={() => {
                    setCollegeError(null)
                    if (onRetryMetadata) void onRetryMetadata()
                  }}
                />
              )}

              <div className="sp-add-college-bar">
                <div className="field">
                  <label htmlFor="sp-college-select">College from Catalogue</label>
                  <select
                    id="sp-college-select"
                    value={selectedCollegeId}
                    onChange={(e) => {
                      setSelectedCollegeId(e.target.value)
                      setCollegeError(null)
                    }}
                  >
                    <option value="">Choose a college...</option>
                    {colleges.map((c) => {
                      const alreadyAdded = activePreferences.some(
                        (p) => p.collegeId === c.id || p.collegeName.toLowerCase() === c.name.toLowerCase(),
                      )
                      return (
                        <option key={c.id} value={c.id}>
                          {c.name}{c.shortName ? ` (${c.shortName})` : ''}{c.location || c.city ? ` — ${c.location || c.city}` : ''}{alreadyAdded ? ' [Added]' : ''}
                        </option>
                      )
                    })}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="sp-priority-select">Preference Priority</label>
                  <select
                    id="sp-priority-select"
                    value={selectedPriority}
                    onChange={(e) => setSelectedPriority(Number(e.target.value))}
                  >
                    {PRIORITY_CHOICES.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="sp-college-note">Note (Optional)</label>
                  <input
                    id="sp-college-note"
                    value={collegeNote}
                    onChange={(e) => setCollegeNote(e.target.value)}
                    placeholder="e.g. Hostel required"
                  />
                </div>

                <button
                  type="button"
                  className="sm-btn sm-btn-primary sp-add-college-btn"
                  disabled={collegeBusy}
                  onClick={() => void handleAddCollegePreference()}
                >
                  <Plus size={15} /> {collegeBusy ? 'Adding…' : 'Add College'}
                </button>
              </div>

              {activePreferences.length === 0 ? (
                <div className="sp-empty-box">
                  <Building2 size={24} />
                  <strong>No colleges selected yet</strong>
                  <span>Choose a college above and assign First, Second, or Third Choice priority.</span>
                </div>
              ) : (
                <div className="sp-pref-cards">
                  {activePreferences.map((pref, index) => {
                    const matched = collegeLookup.get(pref.collegeId) ?? collegeLookup.get(pref.collegeName.toLowerCase())
                    return (
                      <div key={pref.id} className="sp-pref-card" data-testid={`college-pref-row-${pref.collegeId}`}>
                        <span className="sp-rank-badge sp-rank-lg">{index + 1}</span>
                        <img
                          src={resolveCollegeImage(matched?.logoUrl)}
                          alt={pref.collegeName}
                          className="sp-pref-card-thumb"
                        />
                        <div className="sp-pref-card-body">
                          <div className="sp-pref-card-title">
                            <strong>{pref.collegeName}</strong>
                            {matched?.shortName && <span className="sp-short-tag">{matched.shortName}</span>}
                            <span className={`sp-choice-pill ${choicePillClass(pref.priority)}`}>
                              {priorityLabel(pref.priority)}
                            </span>
                          </div>
                          <div className="sp-pref-card-meta">
                            <span><Globe size={12} /> {matched?.location || matched?.city || 'College Catalogue'}</span>
                            {pref.courseName && <span>· {pref.courseName}</span>}
                            {pref.notes && <span>· {pref.notes}</span>}
                          </div>
                        </div>

                        <div className="sp-pref-card-actions">
                          <select
                            aria-label={`Priority for ${pref.collegeName}`}
                            className="sp-priority-inline-select"
                            value={pref.priority}
                            onChange={(e) => void handlePriorityChange(pref, Number(e.target.value))}
                          >
                            {PRIORITY_CHOICES.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="sm-btn sm-btn-danger-outline sm-btn-sm"
                            aria-label={`Remove ${pref.collegeName}`}
                            onClick={() => void handleRemovePreference(pref)}
                          >
                            <Trash2 size={14} /> Remove
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          )}

          {/* TAB 5: ACTIVITY HISTORY */}
          {activeTab === 'activity' && (
            <div className="sp-overview-stack" data-testid="activity-tab-panel">
              <section className="sp-card">
                <div className="sp-card-head">
                  <h3><History size={17} /> Student Activity Timeline</h3>
                  <div className="sp-activity-filters">
                    {([
                      ['all', 'All'],
                      ['calls', 'Calls'],
                      ['followups', 'Follow-ups'],
                      ['preferences', 'Profile & Prefs'],
                      ['communication', 'WhatsApp'],
                    ] as const).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        className={`sm-filter-pill ${activityFilter === key ? 'active' : ''}`}
                        onClick={() => setActivityFilter(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredTimeline.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: 13 }}>No matching activity records found.</p>
                ) : (
                  <div className="sm-timeline">
                    {filteredTimeline.map((entry) => (
                      <div key={entry.id} className="sm-timeline-item">
                        <div className="sm-timeline-dot" />
                        <div className="sm-timeline-body">
                          <div className="sm-timeline-head">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <strong>{entry.title}</strong>
                              <span className={`sm-pill ${timelineToneClass(entry.tone)}`}>{entry.badge}</span>
                            </div>
                            <span className="muted">{formatDateTime(entry.timestamp)}</span>
                          </div>
                          <p className="sm-note-text">{entry.description}</p>
                          {entry.counsellorName && (
                            <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
                              Counsellor: {entry.counsellorName}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Preserved Follow-up Scheduler & List */}
              <section className="sp-card">
                <div className="sp-card-head">
                  <h3><Clock size={16} /> Scheduled Follow-ups</h3>
                  <span className="muted" style={{ fontSize: 12 }}>
                    Next: {detail.nextFollowUpAt ? formatDateTime(detail.nextFollowUpAt) : 'None'}
                  </span>
                </div>
                <ProfileFollowUpForm
                  apiMode={apiMode}
                  studentId={student.id}
                  inputRef={followUpInputRef}
                  onCreated={() => {
                    void (async () => {
                      const refreshed = await refreshBoth()
                      if (refreshed) showLocalFeedback('Follow-up scheduled.')
                    })()
                  }}
                  onError={onError}
                />
                {detail.followUps.length === 0 ? (
                  <p className="muted" style={{ margin: '8px 0 0', fontSize: 13 }}>No follow-ups scheduled yet.</p>
                ) : (
                  <div className="sm-list-rows">
                    {detail.followUps.map((task) => {
                      const isEditing = editingFuId === task.id
                      return (
                        <div key={task.id} className="sm-list-row">
                          <div style={{ flex: 1 }}>
                            <strong>{task.kind.toUpperCase()} Follow-up #{task.sequence}</strong>
                            {!isEditing ? (
                              <>
                                <span className="muted">
                                  Due {formatDateTime(task.dueAt)} · <span className={`sm-pill ${statusBadgeClass(task.status)}`}>{task.status}</span>
                                  {task.counsellorName ? ` · ${task.counsellorName}` : ''}
                                </span>
                                {task.notes && <p className="sm-note-text">{task.notes}</p>}
                              </>
                            ) : (
                              <div className="sd-reschedule-box" style={{ marginTop: 8 }}>
                                <input
                                  type="datetime-local"
                                  aria-label="Reschedule follow-up date and time"
                                  value={editFuDueAt}
                                  onChange={(e) => setEditFuDueAt(e.target.value)}
                                />
                                <input
                                  aria-label="Follow-up note"
                                  value={editFuNotes}
                                  onChange={(e) => setEditFuNotes(e.target.value)}
                                  placeholder="Updated follow-up notes..."
                                />
                                <div className="sm-row-actions">
                                  <button
                                    type="button"
                                    className="sm-btn sm-btn-primary sm-btn-sm"
                                    onClick={() => {
                                      if (!editFuDueAt) return
                                      void (async () => {
                                        try {
                                          if (apiMode) {
                                            await apiRequest(`/v1/follow-ups/${task.id}`, {
                                              method: 'PATCH',
                                              body: JSON.stringify({ dueAt: new Date(editFuDueAt).toISOString(), notes: editFuNotes.trim() || undefined }),
                                            })
                                          } else {
                                            localUpdateFollowUp(student.id, task.id, {
                                              dueAt: new Date(editFuDueAt).toISOString(),
                                              notes: editFuNotes,
                                            })
                                          }
                                          setEditingFuId(null)
                                          const refreshed = await refreshBoth()
                                          if (refreshed) showLocalFeedback('Follow-up rescheduled.')
                                        } catch (err) {
                                          onError(errorMessage(err))
                                        }
                                      })()
                                    }}
                                  >
                                    Save
                                  </button>
                                  <button type="button" className="sm-btn sm-btn-outline sm-btn-sm" onClick={() => setEditingFuId(null)}>
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                          {task.status === 'pending' && !isEditing && (
                            <div className="sm-row-actions">
                              <button type="button" className="sm-btn sm-btn-outline sm-btn-sm" onClick={() => onCompleteFollowUp(task.id, 'completed')}>
                                Complete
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
                                Reschedule
                              </button>
                              <button
                                type="button"
                                className="sm-btn sm-btn-danger-outline sm-btn-sm"
                                onClick={() => {
                                  if (window.confirm('Cancel this pending follow-up?')) {
                                    onCompleteFollowUp(task.id, 'cancelled')
                                  }
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              {/* Student Notes Card */}
              <section className="sp-card">
                <div className="sp-card-head">
                  <h3><Edit3 size={16} /> Student Notes</h3>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {(detail.notes ?? student.studentNotes ?? []).length} saved
                  </span>
                </div>
                <div className="inline-form">
                  <input
                    aria-label="Add student note"
                    aria-invalid={Boolean(noteError)}
                    aria-describedby={noteError ? 'sp-note-err' : undefined}
                    placeholder="Write a counselling note..."
                    value={noteText}
                    onChange={(e) => { setNoteText(e.target.value); setNoteError(null) }}
                  />
                  <button
                    type="button"
                    className="sm-btn sm-btn-primary sm-btn-sm"
                    onClick={() => {
                      if (!noteText.trim()) {
                        setNoteError('Please enter a note before saving.')
                        return
                      }
                      void (async () => {
                        try {
                          if (apiMode) {
                            await apiRequest(`/v1/students/${student.id}/interactions`, {
                              method: 'POST',
                              body: JSON.stringify({ kind: 'note', outcome: 'Note Added', notes: noteText.trim() }),
                            })
                          } else {
                            localAddStudentNote(student.id, noteText.trim())
                          }
                          setNoteText('')
                          const refreshed = await refreshBoth()
                          if (refreshed) showLocalFeedback('Student note saved.')
                        } catch (err) {
                          onError(errorMessage(err))
                        }
                      })()
                    }}
                  >
                    <Plus size={14} /> Add Note
                  </button>
                </div>
                {noteError && <span id="sp-note-err" role="alert" className="cm-field-error">{noteError}</span>}
                {(detail.notes ?? student.studentNotes ?? []).length === 0 ? (
                  <p className="muted" style={{ margin: '8px 0 0', fontSize: 13 }}>No notes added yet.</p>
                ) : (
                  <div className="sm-list-rows">
                    {(detail.notes ?? student.studentNotes ?? []).map((note) => (
                      <div key={note.id} className="sm-list-row">
                        <div>
                          <strong>{note.authorName}</strong>
                          <span className="muted"> · {formatDateTime(note.createdAt)}</span>
                          <p className="sm-note-text">{note.text}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Preserved Channel Consent & WhatsApp History */}
              <section className="sp-card">
                <div className="sp-card-head">
                  <h3><MessageCircle size={16} /> Channel Consent &amp; WhatsApp Demo</h3>
                  <span className={`sm-pill ${whatsappLive ? 'sm-pill-green' : 'sm-pill-amber'}`}>
                    {whatsappLive ? 'Live API' : 'Demo Mode · localStorage'}
                  </span>
                </div>
                <div className="consent-table">
                  {CHANNELS.map((channel) => {
                    const row = detail.consents?.find((c) => c.channel === channel)
                    const isOptedIn = row ? row.status === 'opted_in' : channel === 'whatsapp' && waConsented
                    return (
                      <div key={channel} className="consent-row">
                        <span style={{ fontWeight: 600 }}>{channel}</span>
                        <span className={`sm-pill ${isOptedIn ? 'sm-pill-green' : 'sm-pill-gray'}`} style={{ marginRight: 'auto' }}>
                          {row ? row.status.replace('_', ' ') : isOptedIn ? 'opted in' : 'not set'}
                        </span>
                        <button type="button" className="sm-btn sm-btn-outline sm-btn-sm" onClick={() => onRecordConsent(channel, 'opted_in')}>
                          Opt in
                        </button>
                        <button type="button" className="sm-btn sm-btn-danger-outline sm-btn-sm" onClick={() => onRecordConsent(channel, 'opted_out')}>
                          Opt out
                        </button>
                      </div>
                    )
                  })}
                </div>
                <div className="sd-chat-thread" style={{ marginTop: 12 }}>
                  {detail.messages.length === 0 ? (
                    <p className="muted" style={{ margin: 0, fontSize: 13 }}>No demo WhatsApp messages yet.</p>
                  ) : (
                    detail.messages
                      .slice()
                      .sort((a, b) => new Date(a.sentAt || a.createdAt).getTime() - new Date(b.sentAt || b.createdAt).getTime())
                      .map((msg) => {
                        const isInbound = msg.direction === 'inbound'
                        return (
                          <div key={msg.id} className={`sd-chat-bubble ${isInbound ? 'inbound' : 'outbound'}`}>
                            <div className="sd-chat-sender">
                              <span>{isInbound ? (msg.senderName || name) : (msg.senderName || counsellorName)}</span>
                              <span>{formatDateTime(msg.sentAt || msg.createdAt)}</span>
                            </div>
                            <p>{msg.payload?.body || 'Message'}</p>
                          </div>
                        )
                      })
                  )}
                </div>
                <div className="inline-form" style={{ marginTop: 10 }}>
                  <input
                    aria-label="Quick WhatsApp demo message"
                    aria-invalid={Boolean(waQuickError)}
                    aria-describedby={waQuickError ? 'sp-wa-quick-err' : undefined}
                    placeholder={`Send demo WhatsApp to ${name}…`}
                    value={waQuickBody}
                    onChange={(e) => { setWaQuickBody(e.target.value); setWaQuickError(null) }}
                  />
                  <button
                    type="button"
                    className="sm-btn sm-btn-primary sm-btn-sm"
                    onClick={() => {
                      if (!waQuickBody.trim()) {
                        setWaQuickError('Enter a message before sending.')
                        return
                      }
                      void (async () => {
                        try {
                          if (apiMode) {
                            await apiRequest(`/v1/students/${student.id}/messages`, {
                              method: 'POST',
                              body: JSON.stringify({ body: waQuickBody.trim() }),
                            })
                          } else {
                            localSendWhatsAppMock(student.id, waQuickBody.trim())
                          }
                          setWaQuickBody('')
                          const refreshed = await refreshBoth()
                          if (refreshed) showLocalFeedback('Demo WhatsApp message saved.')
                        } catch (err) {
                          setWaQuickError(errorMessage(err))
                        }
                      })()
                    }}
                  >
                    Send (Demo)
                  </button>
                </div>
                {waQuickError && <span id="sp-wa-quick-err" role="alert" className="cm-field-error">{waQuickError}</span>}
              </section>
            </div>
          )}

          {/* TAB 6: MESSAGES */}
          {activeTab === 'messages' && (
            <section className="sp-card" data-testid="messages-tab-panel">
              <div className="sp-card-head">
                <h3><MessageSquare size={17} /> Student Messages</h3>
                <span className="sm-pill sm-pill-blue">Chronological · Demo Mode</span>
              </div>

              {chronologicalCommMessages.length === 0 ? (
                <div className="sd-empty">
                  <MessageSquare size={22} />
                  <strong>No messages yet</strong>
                  <span>Send a WhatsApp, SMS, or Email message below to record communication history.</span>
                </div>
              ) : (
                <div className="sd-card-list" style={{ marginBottom: 14 }} aria-label="Student messages history">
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

              <div className="inline-form">
                <select
                  aria-label="Message channel"
                  className="sm-filter-select"
                  value={commMsgChannel}
                  onChange={(e) => setCommMsgChannel(e.target.value as MessageChannel)}
                >
                  <option value="WhatsApp">WhatsApp</option>
                  <option value="SMS">SMS</option>
                  <option value="Email">Email</option>
                </select>
                <input
                  aria-label="Message content"
                  aria-invalid={Boolean(commMsgError)}
                  aria-describedby={commMsgError ? 'sp-comm-msg-err' : undefined}
                  placeholder={`Write ${commMsgChannel} message to ${name}…`}
                  value={commMsgBody}
                  onChange={(e) => { setCommMsgBody(e.target.value); setCommMsgError(null) }}
                />
                <button
                  type="button"
                  className="sm-btn sm-btn-primary sm-btn-sm"
                  disabled={commMsgBusy}
                  onClick={() => {
                    if (!commMsgBody.trim()) {
                      setCommMsgError('Please enter a message before sending.')
                      return
                    }
                    setCommMsgBusy(true)
                    setCommMsgError(null)
                    void (async () => {
                      try {
                        if (apiMode) {
                          await apiRequest(`/v1/students/${student.id}/messages`, {
                            method: 'POST',
                            body: JSON.stringify({ body: commMsgBody.trim(), channel: commMsgChannel }),
                          })
                        } else {
                          localAddCommunicationMessage(student.id, {
                            content: commMsgBody.trim(),
                            channel: commMsgChannel,
                            sender: 'Counsellor',
                            status: 'Sent',
                          })
                        }
                        setCommMsgBody('')
                        const refreshed = await refreshBoth()
                        if (refreshed) showLocalFeedback(`${commMsgChannel} message saved.`)
                      } catch (err) {
                        setCommMsgError(errorMessage(err))
                      } finally {
                        setCommMsgBusy(false)
                      }
                    })()
                  }}
                >
                  <Send size={14} /> {commMsgBusy ? 'Sending…' : 'Send'}
                </button>
              </div>
              {commMsgError && <span id="sp-comm-msg-err" role="alert" className="cm-field-error">{commMsgError}</span>}
            </section>
          )}

          {apiMode && (
            <StudentEngagementPanel
              apiMode={apiMode}
              studentId={student.id}
              studentName={name}
              recordings={detail.recordings ?? []}
              transcripts={detail.transcripts ?? []}
              summaries={detail.summaries}
              onRefresh={async () => { await refreshBoth(); return true }}
              onNotify={onNotify}
              onError={onError}
            />
          )}
        </div>

        {/* Right Sidebar: Student Summary, Quick Actions, Profile Actions */}
        <aside className="sp-sidebar-col">
          <section className="sp-card">
            <h3>Student Summary</h3>
            <dl className="sp-summary-list">
              <dt><PhoneCall size={14} /> Total Calls</dt><dd>{callAttempts}</dd>
              <dt><CheckCircle2 size={14} /> Status</dt>
              <dd>
                <select
                  aria-label="Change student status"
                  className="sd-inline-select"
                  value={student.status}
                  onChange={(e) => {
                    const next = e.target.value
                    if (next === 'Not interested') {
                      onOpenReject()
                      return
                    }
                    void (async () => {
                      try {
                        if (apiMode) {
                          await apiRequest(`/v1/students/${student.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: next }),
                          })
                        } else {
                          localChangeStudentStatus(student.id, next)
                        }
                        const refreshed = await refreshBoth()
                        if (refreshed) showLocalFeedback(`Status updated to ${next}.`)
                      } catch (err) {
                        onError(errorMessage(err))
                      }
                    })()
                  }}
                >
                  {['New', 'Contacted', 'Interested', 'Follow-up', 'Not Answered', 'Admitted', 'Not interested'].map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
              </dd>
              <dt><Calendar size={14} /> Follow-ups</dt><dd>{detail.followUps.length}</dd>
              <dt><UserCheck size={14} /> Counsellor</dt>
              <dd>
                <span>{counsellorName}</span>
                {canManage && counsellors.length > 0 && (
                  <button type="button" className="sm-link-btn" style={{ marginLeft: 6 }} onClick={onOpenAssign}>
                    Change
                  </button>
                )}
              </dd>
              <dt><MessageCircle size={14} /> WhatsApp</dt>
              <dd>
                <span className={`sm-consent-pill ${waConsented ? 'yes' : 'no'}`}>
                  {waConsented ? <><Check size={11} /> Opted in</> : <><X size={11} /> No</>}
                </span>
              </dd>
            </dl>
          </section>

          <section className="sp-card">
            <h3>Quick Actions</h3>
            <div className="sp-quick-actions">
              <button type="button" className="sm-btn sm-btn-primary sp-qa-btn" onClick={onOpenOutcome}>
                <PhoneCall size={15} /> Record Call Outcome
              </button>
              <button type="button" className="sp-qa-purple sp-qa-btn" onClick={onOpenWhatsApp}>
                <MessageCircle size={15} /> Send WhatsApp
              </button>
              <button
                type="button"
                className="sp-qa-mint sp-qa-btn"
                onClick={() => {
                  selectTab('activity')
                  window.setTimeout(() => followUpInputRef.current?.focus(), 60)
                }}
              >
                <CalendarPlus size={15} /> Schedule Follow-up
              </button>
              {student.status !== 'Not interested' ? (
                <button type="button" className="sm-btn sm-btn-danger-outline sp-qa-btn" onClick={onOpenReject}>
                  <XCircle size={15} /> Reject Student
                </button>
              ) : (
                canManage && (
                  <button type="button" className="sm-btn sm-btn-outline sp-qa-btn" onClick={onReactivate}>
                    <RefreshCw size={15} /> Reactivate Student
                  </button>
                )
              )}
              {canManage && (
                <button type="button" className="sm-btn sm-btn-outline sp-qa-btn" onClick={onArchive}>
                  <Archive size={15} /> Archive Student
                </button>
              )}
            </div>
          </section>

          <section className="sp-card">
            <h3>Profile Actions</h3>
            {editMode || editingEducationTab || editingCoursesTab ? (
              <div className="sp-profile-actions-row">
                <button
                  type="button"
                  className="sm-btn sm-btn-primary"
                  disabled={saving}
                  onClick={() => {
                    if (editMode) void saveUnifiedProfile()
                    else if (editingEducationTab) void saveEducationOnly()
                    else if (editingCoursesTab) void saveCoursesOnly()
                  }}
                >
                  <Save size={14} /> {saving ? 'Saving…' : 'Save Changes'}
                </button>
                <button type="button" className="sm-btn sm-btn-outline" disabled={saving} onClick={cancelEdits}>
                  <X size={14} /> Cancel
                </button>
              </div>
            ) : (
              <div className="sp-profile-actions-row">
                <button
                  type="button"
                  className="sm-btn sm-btn-primary"
                  onClick={() => {
                    syncDraftsFromStudent()
                    selectTab('overview')
                    setEditMode(true)
                  }}
                >
                  <Edit3 size={14} /> Edit Profile
                </button>
                <button type="button" className="sm-btn sm-btn-outline" onClick={onBack}>
                  Back
                </button>
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}

function EducationFieldsGrid({
  draft,
  errors,
  qualOptions,
  onChange,
  idPrefix,
}: {
  draft: LocalEducationDetails
  errors: Record<string, string>
  qualOptions: string[]
  onChange: (next: LocalEducationDetails) => void
  idPrefix: string
}) {
  return (
    <div className="form-grid">
      <div className="field">
        <label htmlFor={`${idPrefix}-qual`}>Qualification *</label>
        <select
          id={`${idPrefix}-qual`}
          aria-invalid={Boolean(errors.qualification)}
          aria-describedby={errors.qualification ? `${idPrefix}-qual-err` : undefined}
          value={draft.qualification}
          onChange={(e) => onChange({ ...draft, qualification: e.target.value })}
        >
          <option value="">Select qualification</option>
          {qualOptions.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
        </select>
        {errors.qualification && <span id={`${idPrefix}-qual-err`} role="alert" className="cm-field-error">{errors.qualification}</span>}
      </div>

      <div className="field">
        <label htmlFor={`${idPrefix}-stream`}>Stream *</label>
        <select
          id={`${idPrefix}-stream`}
          aria-invalid={Boolean(errors.stream)}
          aria-describedby={errors.stream ? `${idPrefix}-stream-err` : undefined}
          value={draft.stream}
          onChange={(e) => onChange({ ...draft, stream: e.target.value })}
        >
          <option value="">Select stream</option>
          {STREAM_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
        </select>
        {errors.stream && <span id={`${idPrefix}-stream-err`} role="alert" className="cm-field-error">{errors.stream}</span>}
      </div>

      <div className="field full">
        <label htmlFor={`${idPrefix}-inst`}>School or College Name *</label>
        <input
          id={`${idPrefix}-inst`}
          aria-invalid={Boolean(errors.institutionName)}
          aria-describedby={errors.institutionName ? `${idPrefix}-inst-err` : undefined}
          value={draft.institutionName}
          onChange={(e) => onChange({ ...draft, institutionName: e.target.value })}
          placeholder="e.g. Sri Chaitanya Junior College"
        />
        {errors.institutionName && <span id={`${idPrefix}-inst-err`} role="alert" className="cm-field-error">{errors.institutionName}</span>}
      </div>

      <div className="field">
        <label htmlFor={`${idPrefix}-score`}>Percentage or CGPA *</label>
        <input
          id={`${idPrefix}-score`}
          aria-invalid={Boolean(errors.score)}
          aria-describedby={errors.score ? `${idPrefix}-score-err` : undefined}
          value={draft.score}
          onChange={(e) => onChange({ ...draft, score: e.target.value })}
          placeholder="e.g. 88.5% or 8.9 CGPA"
        />
        {errors.score && <span id={`${idPrefix}-score-err`} role="alert" className="cm-field-error">{errors.score}</span>}
      </div>

      <div className="field">
        <label htmlFor={`${idPrefix}-year`}>Passing Year *</label>
        <input
          id={`${idPrefix}-year`}
          aria-invalid={Boolean(errors.passingYear)}
          aria-describedby={errors.passingYear ? `${idPrefix}-year-err` : undefined}
          value={draft.passingYear}
          onChange={(e) => onChange({ ...draft, passingYear: e.target.value })}
          placeholder="e.g. 2025"
          maxLength={4}
        />
        {errors.passingYear && <span id={`${idPrefix}-year-err`} role="alert" className="cm-field-error">{errors.passingYear}</span>}
      </div>

      <div className="field full">
        <label htmlFor={`${idPrefix}-status`}>Education Status *</label>
        <select
          id={`${idPrefix}-status`}
          aria-invalid={Boolean(errors.status)}
          aria-describedby={errors.status ? `${idPrefix}-status-err` : undefined}
          value={draft.status}
          onChange={(e) => onChange({ ...draft, status: e.target.value })}
        >
          <option value="">Select status</option>
          {EDUCATION_STATUS_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
        </select>
        {errors.status && <span id={`${idPrefix}-status-err`} role="alert" className="cm-field-error">{errors.status}</span>}
      </div>
    </div>
  )
}

function CourseFieldsGrid({
  draft,
  errors,
  courseOptions,
  countryOptions,
  languageOptions,
  onChange,
  idPrefix,
}: {
  draft: LocalCoursePreferences
  errors: Record<string, string>
  courseOptions: string[]
  countryOptions: string[]
  languageOptions: string[]
  onChange: (next: LocalCoursePreferences) => void
  idPrefix: string
}) {
  return (
    <div className="form-grid">
      <div className="field">
        <label htmlFor={`${idPrefix}-course`}>Interested Course *</label>
        <input
          id={`${idPrefix}-course`}
          list={`${idPrefix}-course-list`}
          aria-invalid={Boolean(errors.interestedCourse)}
          aria-describedby={errors.interestedCourse ? `${idPrefix}-course-err` : undefined}
          value={draft.interestedCourse}
          onChange={(e) => onChange({ ...draft, interestedCourse: e.target.value })}
          placeholder="e.g. B.Tech Computer Science"
        />
        <datalist id={`${idPrefix}-course-list`}>
          {courseOptions.map((c) => <option key={c} value={c} />)}
        </datalist>
        {errors.interestedCourse && <span id={`${idPrefix}-course-err`} role="alert" className="cm-field-error">{errors.interestedCourse}</span>}
      </div>

      <div className="field">
        <label htmlFor={`${idPrefix}-level`}>Course Level *</label>
        <select
          id={`${idPrefix}-level`}
          aria-invalid={Boolean(errors.courseLevel)}
          aria-describedby={errors.courseLevel ? `${idPrefix}-level-err` : undefined}
          value={draft.courseLevel}
          onChange={(e) => onChange({ ...draft, courseLevel: e.target.value })}
        >
          <option value="">Select level</option>
          {COURSE_LEVEL_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
        </select>
        {errors.courseLevel && <span id={`${idPrefix}-level-err`} role="alert" className="cm-field-error">{errors.courseLevel}</span>}
      </div>

      <div className="field">
        <label htmlFor={`${idPrefix}-dest`}>Study Destination *</label>
        <select
          id={`${idPrefix}-dest`}
          aria-invalid={Boolean(errors.studyDestination)}
          aria-describedby={errors.studyDestination ? `${idPrefix}-dest-err` : undefined}
          value={draft.studyDestination}
          onChange={(e) => {
            const nextDest = e.target.value
            onChange({
              ...draft,
              studyDestination: nextDest,
              preferredCountry: nextDest === 'India' && !draft.preferredCountry ? 'India' : draft.preferredCountry,
            })
          }}
        >
          <option value="">Select destination</option>
          {STUDY_DESTINATION_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
        </select>
        {errors.studyDestination && <span id={`${idPrefix}-dest-err`} role="alert" className="cm-field-error">{errors.studyDestination}</span>}
      </div>

      <div className="field">
        <label htmlFor={`${idPrefix}-country`}>Preferred Country *</label>
        <select
          id={`${idPrefix}-country`}
          aria-invalid={Boolean(errors.preferredCountry)}
          aria-describedby={errors.preferredCountry ? `${idPrefix}-country-err` : undefined}
          value={draft.preferredCountry}
          onChange={(e) => onChange({ ...draft, preferredCountry: e.target.value })}
        >
          <option value="">Select country</option>
          {countryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        {errors.preferredCountry && <span id={`${idPrefix}-country-err`} role="alert" className="cm-field-error">{errors.preferredCountry}</span>}
      </div>

      <div className="field">
        <label htmlFor={`${idPrefix}-lang`}>Preferred Language *</label>
        <select
          id={`${idPrefix}-lang`}
          aria-invalid={Boolean(errors.preferredLanguage)}
          aria-describedby={errors.preferredLanguage ? `${idPrefix}-lang-err` : undefined}
          value={draft.preferredLanguage}
          onChange={(e) => onChange({ ...draft, preferredLanguage: e.target.value })}
        >
          <option value="">Select language</option>
          {languageOptions.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        {errors.preferredLanguage && <span id={`${idPrefix}-lang-err`} role="alert" className="cm-field-error">{errors.preferredLanguage}</span>}
      </div>

      <div className="field">
        <label htmlFor={`${idPrefix}-city`}>Preferred City / Location</label>
        <input
          id={`${idPrefix}-city`}
          value={draft.preferredCity ?? ''}
          onChange={(e) => onChange({ ...draft, preferredCity: e.target.value })}
          placeholder="e.g. Hyderabad, Tirupati, Bangalore"
        />
      </div>

      <div className="field full">
        <label htmlFor={`${idPrefix}-interests`}>Additional Interests</label>
        <textarea
          id={`${idPrefix}-interests`}
          rows={2}
          value={draft.additionalInterests}
          onChange={(e) => onChange({ ...draft, additionalInterests: e.target.value })}
          placeholder="Specializations, hostel needs, scholarship queries..."
        />
      </div>
    </div>
  )
}

function ProfileFollowUpForm({
  apiMode,
  studentId,
  inputRef,
  onCreated,
  onError,
}: {
  apiMode: boolean
  studentId: string
  inputRef: React.RefObject<HTMLInputElement>
  onCreated: () => void
  onError: (message: string) => void
}) {
  const [dueAt, setDueAt] = useState(() => new Date(Date.now() + 86_400_000).toISOString().slice(0, 16))
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit() {
    setSaving(true)
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${studentId}/follow-ups`, {
          method: 'POST',
          body: JSON.stringify({ kind: 'call', dueAt: new Date(dueAt).toISOString(), notes: notes || undefined }),
        })
      } else {
        localCreateFollowUp(studentId, new Date(dueAt).toISOString(), notes || undefined)
      }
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
      <input
        ref={inputRef}
        type="datetime-local"
        aria-label="Follow-up due date and time"
        value={dueAt}
        onChange={(event) => setDueAt(event.target.value)}
      />
      <input
        aria-label="Follow-up note"
        placeholder="Add follow-up note (optional)"
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
      />
      <button
        type="button"
        className="sm-btn sm-btn-outline sm-btn-sm"
        disabled={saving || !dueAt}
        onClick={() => void submit()}
      >
        <Clock size={14} /> {saving ? 'Scheduling…' : 'Schedule Follow-up'}
      </button>
    </div>
  )
}
