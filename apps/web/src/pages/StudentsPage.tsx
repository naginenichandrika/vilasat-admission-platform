import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  History,
  MessageCircle,
  MoreHorizontal,
  PhoneCall,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Star,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react'
import { apiDownload, apiRequest } from '../apiClient'
import {
  DashboardErrorBoundary,
  Dialog,
  EmptyPanel,
  ErrorNotice,
  Loading,
  Notice,
  errorMessage,
} from './common'
import type { ProfileTabKey, StudentDetailModel } from './StudentProfileView'
import type { DrawerDetailModel, DrawerTabKey } from './StudentDetailsDrawer'

const StudentProfileView = lazy(() =>
  import('./StudentProfileView').then((m) => ({ default: m.StudentProfileView })),
)
const StudentDetailsDrawer = lazy(() =>
  import('./StudentDetailsDrawer').then((m) => ({ default: m.StudentDetailsDrawer })),
)
import { resolveStudentName } from './studentProfileHelpers'
import { StudentImportDialog } from './featureCompletion/StudentImportPanel'
import {
  localArchiveStudent,
  localAssignCounsellor,
  localBulkStudentAction,
  localCompleteFollowUp,
  localCreateStudent,
  localGetStudentDetail,
  localListColleges,
  localListCounsellors,
  localListStudents,
  localRecordCallOutcome,
  localRecordConsent,
  localRejectStudent,
  localReactivateStudent,
  localResetStudents,
  localSavePreferences,
  localSendWhatsAppMock,
  type LocalCollege,
  type LocalCoursePreferences,
  type LocalEducationDetails,
} from './studentsLocalStore'

interface ApiStudent {
  id: string
  studentCode?: string | null
  student_code?: string | null
  full_name?: string
  fullName?: string
  firstName?: string | null
  first_name?: string | null
  lastName?: string | null
  last_name?: string | null
  phone: string
  email?: string | null
  parent_name?: string | null
  parentName?: string | null
  website?: string | null
  city?: string | null
  qualification?: string | null
  intermediate_group?: string | null
  intermediateGroup?: string | null
  educationDetails?: LocalEducationDetails
  coursePreferences?: LocalCoursePreferences
  interests?: string | null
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
  preferred_country?: string | null
  preferredCountry?: string | null
  preferred_college?: string | null
  preferredCollege?: string | null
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
  primaryCollegeName?: string | null
  call_attempt_count?: number
  callAttemptCount?: number
  rejection_reason?: string | null
  rejectionReason?: string | null
  rejection_notes?: string | null
  rejectionNotes?: string | null
  next_retry_at?: string | null
  nextFollowUpAt?: string | null
  whatsappConsent?: string | null
  [key: string]: unknown
}

interface SummaryCounts {
  total: number
  interested: number
  followUp: number
  notAnswered: number
  newCount?: number
  notInterested?: number
}

interface ConsentRow {
  channel: string
  status: 'opted_in' | 'opted_out'
  source: string | null
  recordedAt: string
}

type Detail = StudentDetailModel & {
  student: ApiStudent
}

interface Counsellor {
  id: string
  fullName: string
  email: string
  role: string
  activeLeads: number
}

type College = LocalCollege

interface WhatsAppStatus {
  provider: string
  configured: boolean
  live: boolean
  detail: string
}

type StatusFilter = 'all' | 'New' | 'Interested' | 'Follow-up' | 'Not Interested' | 'Not Answered'
type ProfileTab = ProfileTabKey

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'New', label: 'New' },
  { value: 'Interested', label: 'Interested' },
  { value: 'Follow-up', label: 'Follow-up' },
  { value: 'Not Interested', label: 'Not Interested' },
  { value: 'Not Answered', label: 'Not Answered' },
]

const CALL_OUTCOMES = [
  { value: 'Interested', label: 'Interested', dot: '#16a34a' },
  { value: 'Not Interested', label: 'Not Interested', dot: '#ea580c' },
  { value: 'Follow-up Required', label: 'Follow-up Required', dot: '#2563eb' },
  { value: 'Not Answered', label: 'Not Answered', dot: '#7c3aed' },
] as const

const REJECTION_REASONS = [
  'High fees',
  'Different college preference',
  'Different course preference',
  'Already admitted elsewhere',
  'Parent disagreement',
  'Location concerns',
  'Not eligible',
  'Admission timing',
  'No longer interested',
  'Other',
] as const

const COURSE_OPTIONS = [
  'B.Tech',
  'B.Tech Computer Science',
  'B.Tech ECE',
  'B.Tech Mechanical',
  'MBA',
  'MBBS',
  'BBA',
  'BCA',
  'MCA',
  'M.Tech',
  'MS',
  'B.Sc Nursing',
  'B.Com',
  'Other',
]

const COUNTRY_OPTIONS = [
  'India',
  'USA',
  'UK',
  'Canada',
  'Australia',
  'Germany',
  'Ireland',
  'Singapore',
  'New Zealand',
  'Other',
]

const GENERAL_COLLEGE_TIERS = [
  'Top Universities',
  'Tier-1 Engineering Colleges',
  'Deemed Universities',
  'State Universities',
  'Private Universities',
]

const LANGUAGE_OPTIONS = ['English', 'Telugu', 'Hindi', 'Kannada', 'Tamil', 'Malayalam', 'Marathi']
const EDUCATION_OPTIONS = ['10th Grade', '12th Grade', 'Intermediate (MPC)', 'Intermediate (BiPC)', 'Diploma', 'Degree', 'B.Tech / B.E.', 'Graduate', 'Postgraduate']
const PAGE_SIZE = 20

function studentName(student: ApiStudent): string {
  return resolveStudentName(student)
}

function studentCode(student: ApiStudent): string {
  return student.studentCode ?? student.student_code ?? `STU-${student.id.slice(0, 6).toUpperCase()}`
}

function studentEducation(student: ApiStudent): string {
  return student.qualification ?? student.intermediateGroup ?? student.intermediate_group ?? '—'
}

function preferredCourse(student: ApiStudent): string {
  return student.preferredCourse ?? student.preferred_course ?? ''
}

function preferredCountry(student: ApiStudent): string {
  return student.preferredCountry ?? student.preferred_country ?? ''
}

function preferredCollege(student: ApiStudent): string {
  return student.preferredCollege ?? student.preferred_college ?? student.primaryCollegeName ?? ''
}

function preferredLanguage(student: ApiStudent): string {
  return student.preferredLanguage ?? student.preferred_language ?? ''
}

function callStatus(student: ApiStudent): string {
  return student.call_status ?? student.callStatus ?? 'pending'
}

function assignedId(student: ApiStudent): string | null {
  return student.assigned_counselor_id ?? student.assignedCounselorId ?? null
}

function displayStatusLabel(student: ApiStudent): string {
  if (student.status === 'Callback requested' || student.status === 'Follow-up') return 'Follow-up'
  if (student.status === 'Not interested') return 'Not Interested'
  if (student.status === 'Not Answered' || (callStatus(student) === 'no_answer' && student.status === 'New')) {
    return 'Not Answered'
  }
  return student.status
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

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase() || 'ST'
}

function avatarTone(name: string): string {
  const tones = ['sm-avatar-indigo', 'sm-avatar-amber', 'sm-avatar-teal', 'sm-avatar-blue', 'sm-avatar-rose']
  let hash = 0
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) | 0
  return tones[Math.abs(hash) % tones.length]
}

function hasWhatsAppConsent(student: ApiStudent, consents?: ConsentRow[]): boolean {
  const row = consents?.find((item) => item.channel === 'whatsapp')
  if (row) return row.status === 'opted_in'
  if (student.whatsappConsent === 'opted_in') return true
  if (student.whatsappConsent === 'opted_out') return false
  return Boolean(student.consent)
}

export function StudentsPage({ apiMode, canManage }: { apiMode: boolean; canManage: boolean }) {
  const [students, setStudents] = useState<ApiStudent[]>([])
  const [total, setTotal] = useState(0)
  const [serverPageCount, setServerPageCount] = useState(0)
  const [summary, setSummary] = useState<SummaryCounts>({ total: 0, interested: 0, followUp: 0, notAnswered: 0 })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [metadataError, setMetadataError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [courseFilter, setCourseFilter] = useState('all')
  const [cityFilter, setCityFilter] = useState('all')
  const [counsellorFilter, setCounsellorFilter] = useState('all')
  const [availableCourses, setAvailableCourses] = useState<string[]>([])
  const [availableCities, setAvailableCities] = useState<string[]>([])
  const [pageIndex, setPageIndex] = useState(0)

  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [bulkCounsellorId, setBulkCounsellorId] = useState('')
  const [bulkStatus, setBulkStatus] = useState('Interested')
  const [bulkBusy, setBulkBusy] = useState(false)

  const [colleges, setColleges] = useState<College[]>([])
  const [counsellors, setCounsellors] = useState<Counsellor[]>([])
  const [whatsappStatus, setWhatsappStatus] = useState<WhatsAppStatus>({
    provider: 'mock',
    configured: true,
    live: false,
    detail: 'Checking WhatsApp integration status…',
  })

  const [detail, setDetail] = useState<Detail | null>(null)
  const [detailTab, setDetailTab] = useState<ProfileTab>('overview')
  const [detailLoading, setDetailLoading] = useState(false)

  const [drawerDetail, setDrawerDetail] = useState<DrawerDetailModel | null>(null)
  const [drawerTab, setDrawerTab] = useState<DrawerTabKey>('overview')

  const [activeStudent, setActiveStudent] = useState<ApiStudent | null>(null)
  const [modal, setModal] = useState<
    'create' | 'outcome' | 'reject' | 'preference' | 'whatsapp' | 'assign' | 'reset' | null
  >(null)
  const [showImport, setShowImport] = useState(false)

  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [exportingCsv, setExportingCsv] = useState<'all' | 'selected' | null>(null)
  const exportLockRef = useRef(false)
  const requestSeqRef = useRef(0)
  const drawerTriggerRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query)
      setPageIndex(0)
    }, 220)
    return () => window.clearTimeout(timer)
  }, [query])

  const toast = useCallback((value: string) => {
    setMessage(value)
    window.setTimeout(() => {
      setMessage((current) => (current === value ? null : current))
    }, 6000)
  }, [])

  const loadMetadata = useCallback(async (): Promise<boolean> => {
    setMetadataError(null)
    if (!apiMode) {
      setColleges(localListColleges())
      setCounsellors(localListCounsellors())
      setWhatsappStatus({
        provider: 'mock',
        configured: true,
        live: false,
        detail: 'Frontend local demo mode: WhatsApp messages are recorded in browser storage and never delivered.',
      })
      return true
    }

    const [collegesRes, counsellorsRes] = await Promise.allSettled([
      apiRequest<{ colleges: College[] }>('/v1/colleges?status=active&limit=100'),
      apiRequest<{ counsellors: Counsellor[] }>('/v1/assignable-counsellors'),
      apiRequest<{ adapters: Record<string, WhatsAppStatus> }>('/v1/integrations/status')
        .then((result) => {
          if (result.adapters?.whatsapp) setWhatsappStatus(result.adapters.whatsapp)
        })
        .catch(() => undefined),
    ])

    const issues: string[] = []
    if (collegesRes.status === 'fulfilled') {
      setColleges(collegesRes.value.colleges)
    } else {
      issues.push(`colleges (${errorMessage(collegesRes.reason)})`)
    }

    if (counsellorsRes.status === 'fulfilled') {
      setCounsellors(counsellorsRes.value.counsellors)
    } else {
      issues.push(`counsellors (${errorMessage(counsellorsRes.reason)})`)
    }

    if (issues.length > 0) {
      setMetadataError(`Could not load ${issues.join(' or ')}. Some dropdown filters may be incomplete.`)
      return false
    }
    return true
  }, [apiMode])

  const load = useCallback(async (): Promise<boolean> => {
    const seq = ++requestSeqRef.current
    setLoading(true)
    setError(null)
    try {
      if (!apiMode) {
        const result = localListStudents({
          q: debouncedQuery,
          status,
          course: courseFilter,
          city: cityFilter,
          counsellorId: counsellorFilter,
          limit: PAGE_SIZE,
          offset: pageIndex * PAGE_SIZE,
        })
        if (seq !== requestSeqRef.current) return true
        setStudents(result.students as ApiStudent[])
        setTotal(result.total)
        setServerPageCount(result.students.length)
        setSummary(result.summary)
        setAvailableCourses(result.filterOptions.courses)
        setAvailableCities(result.filterOptions.cities)
        return true
      }
      const params = new URLSearchParams({
        q: debouncedQuery,
        status,
        limit: String(PAGE_SIZE),
        offset: String(pageIndex * PAGE_SIZE),
      })
      const result = await apiRequest<{
        students: ApiStudent[]
        total: number
        summary?: SummaryCounts
      }>(`/v1/students?${params.toString()}`)
      if (seq !== requestSeqRef.current) return true
      const filteredApi = result.students.filter((s) => {
        const cMatch = courseFilter === 'all' || preferredCourse(s).toLowerCase() === courseFilter.toLowerCase()
        const cityMatch = cityFilter === 'all' || (s.city ?? '').toLowerCase() === cityFilter.toLowerCase()
        const crMatch = counsellorFilter === 'all' || assignedId(s) === counsellorFilter
        return cMatch && cityMatch && crMatch
      })
      setStudents(filteredApi)
      setTotal(result.total)
      setServerPageCount(result.students.length)
      setAvailableCourses(Array.from(new Set(result.students.map((s) => preferredCourse(s)).filter(Boolean))).sort())
      setAvailableCities(Array.from(new Set(result.students.map((s) => (s.city ?? '').trim()).filter(Boolean))).sort())
      if (result.summary) {
        setSummary(result.summary)
      }
      return true
    } catch (loadError) {
      if (seq !== requestSeqRef.current) return false
      setMessage(null)
      setError(errorMessage(loadError))
      return false
    } finally {
      if (seq === requestSeqRef.current) setLoading(false)
    }
  }, [apiMode, debouncedQuery, status, courseFilter, cityFilter, counsellorFilter, pageIndex])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    void loadMetadata()
  }, [loadMetadata])

  useEffect(() => {
    if (!openMenuId) return
    const closeMenu = () => setOpenMenuId(null)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenuId(null)
    }
    window.addEventListener('click', closeMenu)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('click', closeMenu)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [openMenuId])

  const openDetail = useCallback(async (studentId: string, initialTab: ProfileTab = 'overview'): Promise<boolean> => {
    setDetailLoading(true)
    setError(null)
    setDetailTab(initialTab)
    try {
      if (!apiMode) {
        setColleges(localListColleges())
      }
      const result = apiMode
        ? await apiRequest<Detail>(`/v1/students/${studentId}`)
        : (localGetStudentDetail(studentId) as unknown as Detail)
      setDetail(result)
      setDrawerDetail(null)
      return true
    } catch (loadError) {
      setMessage(null)
      setError(errorMessage(loadError))
      return false
    } finally {
      setDetailLoading(false)
    }
  }, [apiMode])

  const openDrawer = useCallback(async (
    studentId: string,
    initialTab: DrawerTabKey = 'overview',
    triggerEl?: HTMLElement | null,
  ): Promise<boolean> => {
    if (triggerEl) {
      drawerTriggerRef.current = triggerEl
    } else if (!drawerDetail && typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      drawerTriggerRef.current = document.activeElement
    }
    setDetailLoading(true)
    setError(null)
    setDrawerTab(initialTab)
    try {
      if (!apiMode) {
        setColleges(localListColleges())
      }
      const result = apiMode
        ? await apiRequest<DrawerDetailModel>(`/v1/students/${studentId}`)
        : (localGetStudentDetail(studentId) as unknown as DrawerDetailModel)
      setDrawerDetail(result)
      return true
    } catch (loadError) {
      setMessage(null)
      setError(errorMessage(loadError))
      return false
    } finally {
      setDetailLoading(false)
    }
  }, [apiMode, drawerDetail])

  const closeDrawer = useCallback(() => {
    setDrawerDetail(null)
    const trigger = drawerTriggerRef.current
    if (trigger && trigger.isConnected) {
      window.requestAnimationFrame(() => {
        if (trigger.isConnected) trigger.focus()
      })
    }
  }, [])

  const refreshAll = useCallback(async (): Promise<boolean> => {
    setMessage(null)
    const tasks: Array<Promise<boolean>> = [load(), loadMetadata()]
    if (detail) tasks.push(openDetail(detail.student.id, detailTab))
    if (drawerDetail) tasks.push(openDrawer(drawerDetail.student.id, drawerTab))
    const results = await Promise.all(tasks)
    if (results.every(Boolean)) {
      toast('Student records and summary counts refreshed.')
      return true
    }
    return false
  }, [load, loadMetadata, detail, openDetail, detailTab, drawerDetail, openDrawer, drawerTab, toast])

  const refreshDetailIfOpen = useCallback(async (studentId: string): Promise<boolean> => {
    const tasks: Array<Promise<boolean>> = []
    if (detail && detail.student.id === studentId) {
      tasks.push(openDetail(studentId, detailTab))
    }
    if (drawerDetail && drawerDetail.student.id === studentId) {
      tasks.push(openDrawer(studentId, drawerTab))
    }
    if (tasks.length === 0) return true
    const results = await Promise.all(tasks)
    return results.every(Boolean)
  }, [detail, openDetail, detailTab, drawerDetail, openDrawer, drawerTab])

  async function assignCounsellor(studentId: string, counsellorId: string, reason = 'Assigned from student management') {
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${studentId}/assignments`, {
          method: 'POST',
          body: JSON.stringify({ counsellorId, reason }),
        })
      } else {
        localAssignCounsellor(studentId, counsellorId)
      }
      const results = await Promise.all([load(), loadMetadata(), refreshDetailIfOpen(studentId)])
      if (results.every(Boolean)) {
        toast('Counsellor assigned and recorded in assignment history.')
      }
    } catch (assignError) {
      setMessage(null)
      setError(errorMessage(assignError))
    }
  }

  async function reactivateStudent(studentId: string) {
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${studentId}/reactivate`, { method: 'POST', body: JSON.stringify({}) })
      } else {
        localReactivateStudent(studentId)
      }
      const results = await Promise.all([load(), refreshDetailIfOpen(studentId)])
      if (results.every(Boolean)) {
        toast('Student reactivated. Status reset to New.')
      }
    } catch (reactivateError) {
      setMessage(null)
      setError(errorMessage(reactivateError))
    }
  }

  async function archiveStudent(studentId: string, name: string) {
    if (!window.confirm(`Archive ${name}? The record is soft-deleted and removed from active lists.`)) return
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${studentId}`, { method: 'DELETE' })
      } else {
        localArchiveStudent(studentId)
      }
      if (detail?.student.id === studentId) setDetail(null)
      if (drawerDetail?.student.id === studentId) closeDrawer()
      setSelectedIds((prev) => prev.filter((id) => id !== studentId))
      const refreshed = await load()
      if (refreshed) {
        toast(`${name} archived.`)
      }
    } catch (deleteError) {
      setMessage(null)
      setError(errorMessage(deleteError))
    }
  }

  async function recordConsent(studentId: string, channel: string, decision: 'opted_in' | 'opted_out') {
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${studentId}/consent`, {
          method: 'POST',
          body: JSON.stringify({ channel, status: decision, source: 'counselor_portal' }),
        })
      } else {
        localRecordConsent(studentId, channel, decision)
      }
      const results = await Promise.all([refreshDetailIfOpen(studentId), load()])
      if (results.every(Boolean)) {
        toast(`Recorded ${decision.replace('_', ' ')} for ${channel}.`)
      }
    } catch (consentError) {
      setMessage(null)
      setError(errorMessage(consentError))
    }
  }

  async function completeFollowUp(followUpId: string, nextStatus: 'completed' | 'cancelled', targetStudentId?: string) {
    const sid = targetStudentId ?? detail?.student.id ?? drawerDetail?.student.id
    if (!sid) return
    try {
      if (apiMode) {
        await apiRequest(`/v1/follow-ups/${followUpId}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        })
      } else {
        localCompleteFollowUp(sid, followUpId, nextStatus)
      }
      const results = await Promise.all([refreshDetailIfOpen(sid), load()])
      if (results.every(Boolean)) {
        toast(`Follow-up marked ${nextStatus}.`)
      }
    } catch (followUpError) {
      setMessage(null)
      setError(errorMessage(followUpError))
    }
  }

  async function exportStudentsCsv(onlySelected = false) {
    if (exportLockRef.current || exportingCsv) return
    const exportSelected = onlySelected && selectedIds.length > 0
    exportLockRef.current = true
    setExportingCsv(onlySelected ? 'selected' : 'all')
    setError(null)
    try {
      if (apiMode) {
        const params = new URLSearchParams({ q: debouncedQuery, status })
        if (counsellorFilter !== 'all') params.set('counselorId', counsellorFilter)
        if (courseFilter !== 'all') params.set('course', courseFilter)
        if (cityFilter !== 'all') params.set('city', cityFilter)
        if (exportSelected) params.set('ids', selectedIds.join(','))
        const { blob, filename } = await apiDownload(`/v1/students/export?${params.toString()}`)
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = filename
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        URL.revokeObjectURL(url)
        toast(exportSelected ? `Exported ${selectedIds.length} selected student${selectedIds.length === 1 ? '' : 's'} to CSV.` : 'Student CSV exported from the server.')
        return
      }
      const sourceRows = exportSelected
        ? students.filter((s) => selectedIds.includes(s.id))
        : localListStudents({
          q: debouncedQuery,
          status,
          course: courseFilter,
          city: cityFilter,
          counsellorId: counsellorFilter,
          limit: 5000,
          offset: 0,
        }).students as ApiStudent[]

      if (sourceRows.length === 0) {
        setError('No student records match the current selection to export.')
        return
      }

      const csvEscape = (value: string) => `"${value.replaceAll('"', '""')}"`
      const headers = [
        'Student Code',
        'Full Name',
        'Phone',
        'Email',
        'City',
        'Qualification',
        'Preferred Course',
        'Preferred College',
        'Preferred City',
        'Status',
        'Counsellor',
        'Consent',
        'Created At',
      ]
      const lines = [
        headers.map(csvEscape).join(','),
        ...sourceRows.map((s) => {
          const cName = s.counsellorName ?? counsellorMap.get(assignedId(s) ?? '')?.fullName ?? 'Unassigned'
          return [
            studentCode(s),
            studentName(s),
            s.phone,
            s.email ?? '',
            s.city ?? '',
            studentEducation(s),
            preferredCourse(s),
            preferredCollege(s),
            String((s as { preferredCity?: string | null }).preferredCity ?? s.city ?? ''),
            displayStatusLabel(s),
            cName,
            s.consent ? 'Yes' : 'No',
            String(s.createdAt ?? s.created_at ?? ''),
          ].map(csvEscape).join(',')
        }),
      ]
      const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      const dateStamp = new Date().toISOString().slice(0, 10)
      link.href = url
      link.download = onlySelected ? `vilasat-students-selected-${dateStamp}.csv` : `vilasat-students-${dateStamp}.csv`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
      toast(`Exported ${sourceRows.length} student${sourceRows.length === 1 ? '' : 's'} to CSV.`)
    } catch (exportError) {
      setMessage(null)
      setError(`Unable to export students CSV: ${errorMessage(exportError)}`)
    } finally {
      exportLockRef.current = false
      setExportingCsv(null)
    }
  }

  async function runBulkAssign(overrideCounsellorId?: string) {
    const targetCounsellorId = overrideCounsellorId ?? bulkCounsellorId
    if (!targetCounsellorId || selectedIds.length === 0) return
    setBulkBusy(true)
    setError(null)
    try {
      if (apiMode) {
        for (const id of selectedIds) {
          await apiRequest(`/v1/students/${id}/assignments`, {
            method: 'POST',
            body: JSON.stringify({ counsellorId: targetCounsellorId, reason: 'Bulk assigned from Students Management' }),
          })
        }
      } else {
        localBulkStudentAction(selectedIds, { type: 'assign', counsellorId: targetCounsellorId })
      }
      const count = selectedIds.length
      setSelectedIds([])
      const results = await Promise.all([load(), loadMetadata()])
      if (results.every(Boolean)) {
        toast(`Assigned counsellor to ${count} selected student${count === 1 ? '' : 's'}.`)
      }
    } catch (err) {
      setMessage(null)
      setError(errorMessage(err))
    } finally {
      setBulkBusy(false)
    }
  }

  async function runBulkStatus() {
    if (!bulkStatus || selectedIds.length === 0) return
    if (bulkStatus === 'Not interested' && !window.confirm(`Mark ${selectedIds.length} selected student(s) as Not Interested?`)) {
      return
    }
    setBulkBusy(true)
    setError(null)
    try {
      if (apiMode) {
        for (const id of selectedIds) {
          await apiRequest(`/v1/students/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: bulkStatus }),
          })
        }
      } else {
        localBulkStudentAction(selectedIds, { type: 'status', status: bulkStatus })
      }
      const count = selectedIds.length
      setSelectedIds([])
      const refreshed = await load()
      if (refreshed) {
        toast(`Updated status to ${bulkStatus} for ${count} student${count === 1 ? '' : 's'}.`)
      }
    } catch (err) {
      setMessage(null)
      setError(errorMessage(err))
    } finally {
      setBulkBusy(false)
    }
  }

  async function runBulkArchive() {
    if (selectedIds.length === 0) return
    if (!window.confirm(`Archive ${selectedIds.length} selected student record(s)? Archived students are removed from active lists.`)) {
      return
    }
    setBulkBusy(true)
    setError(null)
    try {
      if (apiMode) {
        for (const id of selectedIds) {
          await apiRequest(`/v1/students/${id}`, { method: 'DELETE' })
        }
      } else {
        localBulkStudentAction(selectedIds, { type: 'archive' })
      }
      if (drawerDetail && selectedIds.includes(drawerDetail.student.id)) closeDrawer()
      const count = selectedIds.length
      setSelectedIds([])
      const refreshed = await load()
      if (refreshed) {
        toast(`Archived ${count} selected student${count === 1 ? '' : 's'}.`)
      }
    } catch (err) {
      setMessage(null)
      setError(errorMessage(err))
    } finally {
      setBulkBusy(false)
    }
  }

  const allVisibleSelected = students.length > 0 && students.every((s) => selectedIds.includes(s.id))
  const hasActiveFilters = Boolean(debouncedQuery || status !== 'all' || courseFilter !== 'all' || cityFilter !== 'all' || counsellorFilter !== 'all')

  function clearAllFilters() {
    setQuery('')
    setDebouncedQuery('')
    setStatus('all')
    setCourseFilter('all')
    setCityFilter('all')
    setCounsellorFilter('all')
    setPageIndex(0)
  }

  const counsellorMap = useMemo(() => new Map(counsellors.map((item) => [item.id, item])), [counsellors])

  const hasPageScopedApiFilter = apiMode && (courseFilter !== 'all' || cityFilter !== 'all' || counsellorFilter !== 'all')
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const startRow = total === 0 ? 0 : pageIndex * PAGE_SIZE + 1
  const endRow = Math.min(total, (pageIndex + 1) * PAGE_SIZE)

  function openActionModal(
    kind: 'outcome' | 'reject' | 'preference' | 'whatsapp' | 'assign',
    student: ApiStudent,
  ) {
    setOpenMenuId(null)
    setActiveStudent(student)
    setModal(kind)
  }

  return (
    <div className="sm-page">
      {detail ? (
        <>
          {error && <ErrorNotice message={error} onRetry={() => void refreshAll()} />}
          <DashboardErrorBoundary resetKey={detail.student.id} title="Student profile failed to render.">
            <Suspense fallback={<Loading label="Loading student profile…" />}>
              <StudentProfileView
            detail={detail}
            apiMode={apiMode}
            canManage={canManage}
            colleges={colleges}
            counsellors={counsellors}
            courseOptions={COURSE_OPTIONS}
            countryOptions={COUNTRY_OPTIONS}
            languageOptions={LANGUAGE_OPTIONS}
            whatsappLive={whatsappStatus.live}
            initialTab={detailTab}
            onTabChange={setDetailTab}
            noticeMessage={message}
            metadataError={metadataError}
            onRetryMetadata={loadMetadata}
            onBack={() => {
              setDetail(null)
              setDetailTab('overview')
              void Promise.all([load(), loadMetadata()])
            }}
            onRefreshDetail={() => openDetail(detail.student.id, detailTab)}
            onRefreshList={load}
            onOpenOutcome={() => { setActiveStudent(detail.student); setModal('outcome') }}
            onOpenWhatsApp={() => { setActiveStudent(detail.student); setModal('whatsapp') }}
            onOpenAssign={() => { setActiveStudent(detail.student); setModal('assign') }}
            onOpenReject={() => { setActiveStudent(detail.student); setModal('reject') }}
            onReactivate={() => void reactivateStudent(detail.student.id)}
            onArchive={() => void archiveStudent(detail.student.id, studentName(detail.student))}
            onRecordConsent={(channel, decision) => void recordConsent(detail.student.id, channel, decision)}
            onCompleteFollowUp={(followUpId, nextStatus) => void completeFollowUp(followUpId, nextStatus)}
            onNotify={toast}
            onError={setError}
          />
            </Suspense>
          </DashboardErrorBoundary>
        </>
      ) : (
        <>
      {/* Header matching reference screenshot */}
      <header className="sm-header">
        <div>
          <h1 className="sm-title">Students Management</h1>
          <p className="sm-subtitle">
            {canManage
              ? 'Manage and track your student leads'
              : 'Manage and track your assigned student leads'}
          </p>
        </div>
        <div className="sm-header-actions">
          <button
            type="button"
            className="sm-btn sm-btn-outline"
            disabled={loading || exportingCsv !== null}
            aria-busy={exportingCsv === 'all'}
            onClick={() => void exportStudentsCsv(false)}
          >
            <Download size={15} />
            <span>{exportingCsv === 'all' ? 'Exporting…' : 'Export CSV'}</span>
          </button>
          <button type="button" className="sm-btn sm-btn-outline" onClick={() => void refreshAll()}>
            <RefreshCw size={15} />
            <span>Refresh</span>
          </button>
          {canManage && apiMode && (
            <button
              type="button"
              className="sm-btn sm-btn-outline"
              onClick={() => setShowImport(true)}
              data-testid="open-student-import"
            >
              <Upload size={15} />
              <span>Import CSV/XLSX</span>
            </button>
          )}
          {canManage && (
            <button type="button" className="sm-btn sm-btn-primary" onClick={() => setModal('create')}>
              <Plus size={15} />
              <span>Add Student</span>
            </button>
          )}
          {canManage && (
            <button type="button" className="sm-btn sm-btn-outline" onClick={() => setModal('reset')}>
              <RotateCcw size={15} />
              <span>Reset Data</span>
            </button>
          )}
        </div>
      </header>

      {message && <Notice kind="success">{message}</Notice>}
      {error && <ErrorNotice message={error} onRetry={() => void refreshAll()} />}
      {metadataError && <ErrorNotice message={metadataError} onRetry={() => void loadMetadata()} />}

      {/* 4 Summary Cards */}
      <section className="sm-summary-grid" aria-label="Student summary statistics">
        <button
          type="button"
          className={`sm-stat-card ${status === 'all' ? 'sm-stat-card-active' : ''}`}
          onClick={() => { setStatus('all'); setPageIndex(0) }}
        >
          <span className="sm-stat-icon sm-stat-icon-blue"><Users size={22} /></span>
          <span className="sm-stat-body">
            <span className="sm-stat-label">Total Students</span>
            <strong className="sm-stat-value">{summary.total}</strong>
          </span>
        </button>

        <button
          type="button"
          className={`sm-stat-card ${status === 'Interested' ? 'sm-stat-card-active' : ''}`}
          onClick={() => { setStatus('Interested'); setPageIndex(0) }}
        >
          <span className="sm-stat-icon sm-stat-icon-green"><Star size={22} /></span>
          <span className="sm-stat-body">
            <span className="sm-stat-label">Interested</span>
            <strong className="sm-stat-value">{summary.interested}</strong>
          </span>
        </button>

        <button
          type="button"
          className={`sm-stat-card ${status === 'Follow-up' ? 'sm-stat-card-active' : ''}`}
          onClick={() => { setStatus('Follow-up'); setPageIndex(0) }}
        >
          <span className="sm-stat-icon sm-stat-icon-amber"><CalendarClock size={22} /></span>
          <span className="sm-stat-body">
            <span className="sm-stat-label">Follow-up</span>
            <strong className="sm-stat-value">{summary.followUp}</strong>
          </span>
        </button>

        <button
          type="button"
          className={`sm-stat-card ${status === 'Not Answered' ? 'sm-stat-card-active' : ''}`}
          onClick={() => { setStatus('Not Answered'); setPageIndex(0) }}
        >
          <span className="sm-stat-icon sm-stat-icon-purple"><XCircle size={22} /></span>
          <span className="sm-stat-body">
            <span className="sm-stat-label">Not Answered</span>
            <strong className="sm-stat-value">{summary.notAnswered}</strong>
          </span>
        </button>
      </section>

      {/* Search + Advanced Filters + Status Filter Pills */}
      <section className="sm-toolbar-card">
        <div className="sm-toolbar-row">
          <div className="sm-search-wrap">
            <Search size={16} className="sm-search-icon" />
            <input
              aria-label="Search students by name, phone, email, or counsellor"
              className="sm-search-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by name, phone, email, or counsellor..."
            />
            {query && (
              <button
                type="button"
                className="sm-search-clear"
                aria-label="Clear search"
                onClick={() => setQuery('')}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="sm-adv-filters">
            <select
              aria-label="Filter by course"
              className="sm-filter-select"
              value={courseFilter}
              onChange={(e) => { setCourseFilter(e.target.value); setPageIndex(0) }}
            >
              <option value="all">All Courses</option>
              {availableCourses.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>

            <select
              aria-label="Filter by city"
              className="sm-filter-select"
              value={cityFilter}
              onChange={(e) => { setCityFilter(e.target.value); setPageIndex(0) }}
            >
              <option value="all">All Cities</option>
              {availableCities.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>

            <select
              aria-label="Filter by counsellor"
              className="sm-filter-select"
              value={counsellorFilter}
              onChange={(e) => { setCounsellorFilter(e.target.value); setPageIndex(0) }}
            >
              <option value="all">All Counsellors</option>
              <option value="unassigned">Unassigned</option>
              {counsellors.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
            </select>

            {hasActiveFilters && (
              <button type="button" className="sm-btn sm-btn-outline sm-btn-sm" onClick={clearAllFilters}>
                <X size={13} /> Clear
              </button>
            )}
          </div>
        </div>

        <div className="sm-filter-pills" role="tablist" aria-label="Filter students by status">
          {STATUS_FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={status === item.value}
              className={`sm-filter-pill ${status === item.value ? 'active' : ''}`}
              onClick={() => {
                setStatus(item.value)
                setPageIndex(0)
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {/* Bulk Actions Bar */}
      {selectedIds.length > 0 && (
        <section className="sm-bulk-bar" aria-label="Bulk student actions">
          <div className="sm-bulk-count">
            <strong>{selectedIds.length}</strong> student{selectedIds.length === 1 ? '' : 's'} selected
          </div>
          <div className="sm-bulk-controls">
            {canManage && counsellors.length > 0 && (
              <div className="sm-bulk-group">
                <select
                  aria-label="Bulk assign counsellor"
                  className="sm-filter-select"
                  value={bulkCounsellorId || counsellors[0]?.id || ''}
                  onChange={(e) => setBulkCounsellorId(e.target.value)}
                >
                  {counsellors.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
                </select>
                <button
                  type="button"
                  className="sm-btn sm-btn-outline sm-btn-sm"
                  disabled={bulkBusy}
                  onClick={() => {
                    const targetId = bulkCounsellorId || counsellors[0]?.id || ''
                    if (targetId) {
                      setBulkCounsellorId(targetId)
                      void runBulkAssign(targetId)
                    }
                  }}
                >
                  <UserCheck size={13} /> Assign
                </button>
              </div>
            )}
            <div className="sm-bulk-group">
              <select
                aria-label="Bulk change status"
                className="sm-filter-select"
                value={bulkStatus}
                onChange={(e) => setBulkStatus(e.target.value)}
              >
                {['New', 'Contacted', 'Interested', 'Follow-up', 'Not Answered', 'Not interested'].map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
              <button type="button" className="sm-btn sm-btn-outline sm-btn-sm" disabled={bulkBusy} onClick={() => void runBulkStatus()}>
                Update Status
              </button>
            </div>
            <button
              type="button"
              className="sm-btn sm-btn-outline sm-btn-sm"
              disabled={bulkBusy || exportingCsv !== null}
              aria-busy={exportingCsv === 'selected'}
              onClick={() => void exportStudentsCsv(true)}
            >
              <Download size={13} /> {exportingCsv === 'selected' ? 'Exporting…' : 'Export Selected'}
            </button>
            {canManage && (
              <button type="button" className="sm-btn sm-btn-danger-outline sm-btn-sm" disabled={bulkBusy} onClick={() => void runBulkArchive()}>
                <Trash2 size={13} /> Archive
              </button>
            )}
            <button type="button" className="sm-link-btn" onClick={() => setSelectedIds([])}>
              Clear selection
            </button>
          </div>
        </section>
      )}

      {loading && <Loading label="Loading student records…" />}

      {/* Students Table + Optional Side Details Drawer */}
      <div className={`sm-workspace-split ${drawerDetail ? 'has-drawer' : ''}`}>
      <section className="sm-table-card">
        <div className="sm-table-wrap">
          <table className="sm-table">
            <thead>
              <tr>
                <th className="sm-col-check">
                  <input
                    type="checkbox"
                    aria-label="Select all visible students"
                    checked={allVisibleSelected}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds(students.map((s) => s.id))
                      } else {
                        setSelectedIds([])
                      }
                    }}
                  />
                </th>
                <th>Student Name</th>
                <th>Phone</th>
                <th>Education</th>
                <th>Course &amp; City</th>
                <th>Status</th>
                <th>Counsellor</th>
                <th className="sm-col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {students.map((student) => {
                const name = studentName(student)
                const label = displayStatusLabel(student)
                const counsellorDisplay = student.counsellorName
                  ?? counsellorMap.get(assignedId(student) ?? '')?.fullName
                  ?? 'Unassigned'
                const isMenuOpen = openMenuId === student.id
                const isSelected = selectedIds.includes(student.id)
                const isDrawerOpen = drawerDetail?.student.id === student.id

                return (
                  <tr
                    key={student.id}
                    tabIndex={0}
                    aria-label={`Open details for ${name}`}
                    className={`sm-table-row ${isDrawerOpen ? 'sm-table-row-active' : ''}`}
                    onClick={(e) => void openDrawer(student.id, 'overview', e.currentTarget)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' && e.key !== ' ') return
                      const target = e.target as HTMLElement | null
                      if (target && target !== e.currentTarget && target.closest('button, a, input, select, textarea')) return
                      e.preventDefault()
                      void openDrawer(student.id, 'overview', e.currentTarget)
                    }}
                  >
                    <td className="sm-col-check" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${name}`}
                        checked={isSelected}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds((prev) => Array.from(new Set([...prev, student.id])))
                          } else {
                            setSelectedIds((prev) => prev.filter((id) => id !== student.id))
                          }
                        }}
                      />
                    </td>
                    <td>
                      <div className="sm-student-cell">
                        <span className={`sm-avatar ${avatarTone(name)}`}>{initials(name)}</span>
                        <div>
                          <div className="sm-student-name">{name}</div>
                          <div className="sm-student-sub">
                            {studentCode(student)}
                            {student.email ? ` · ${student.email}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="sm-cell-nowrap">{student.phone}</td>
                    <td>{studentEducation(student)}</td>
                    <td>
                      <div>{preferredCourse(student) || '—'}</div>
                      {(student.city || (student as { preferredCity?: string | null }).preferredCity) && (
                        <div className="sm-student-sub">
                          {(student as { preferredCity?: string | null }).preferredCity || student.city}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className={`sm-pill ${statusPillClass(label)}`}>{label}</span>
                    </td>
                    <td>{counsellorDisplay}</td>
                    <td className="sm-col-actions" onClick={(event) => event.stopPropagation()}>
                      <div className="sm-action-group">
                        <button
                          type="button"
                          className="sm-view-btn"
                          onClick={() => void openDetail(student.id, 'overview')}
                        >
                          <span>View</span>
                          <ChevronDown size={13} />
                        </button>
                        <div className="sm-menu-anchor">
                          <button
                            type="button"
                            className="sm-dots-btn"
                            aria-label={`Actions for ${name}`}
                            aria-expanded={isMenuOpen}
                            onClick={(event) => {
                              event.stopPropagation()
                              setOpenMenuId(isMenuOpen ? null : student.id)
                            }}
                          >
                            <MoreHorizontal size={16} />
                          </button>
                          {isMenuOpen && (
                            <div className="sm-dropdown" role="menu" onClick={(event) => event.stopPropagation()}>
                              <button
                                type="button"
                                role="menuitem"
                                className="sm-dropdown-item"
                                onClick={() => { setOpenMenuId(null); void openDrawer(student.id, 'overview') }}
                              >
                                <Users size={14} /> Quick Details Drawer
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="sm-dropdown-item"
                                onClick={() => { setOpenMenuId(null); void openDetail(student.id, 'overview') }}
                              >
                                <Users size={14} /> Full Profile
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="sm-dropdown-item"
                                onClick={() => openActionModal('outcome', student)}
                              >
                                <PhoneCall size={14} /> Record Call Outcome
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="sm-dropdown-item"
                                onClick={() => openActionModal('preference', student)}
                              >
                                <Star size={14} /> Add Preference
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="sm-dropdown-item"
                                onClick={() => openActionModal('whatsapp', student)}
                              >
                                <MessageCircle size={14} /> WhatsApp Message
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="sm-dropdown-item"
                                onClick={() => { setOpenMenuId(null); void openDrawer(student.id, 'followups') }}
                              >
                                <History size={14} /> Follow-ups &amp; History
                              </button>
                              {canManage && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="sm-dropdown-item"
                                  onClick={() => openActionModal('assign', student)}
                                >
                                  <UserCheck size={14} /> Assign Counsellor
                                </button>
                              )}
                              {canManage && ['Not interested', 'Not Answered', 'Unresolved'].includes(student.status) && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="sm-dropdown-item"
                                  onClick={() => { setOpenMenuId(null); void reactivateStudent(student.id) }}
                                >
                                  <RefreshCw size={14} /> Reactivate Student
                                </button>
                              )}
                              <div className="sm-dropdown-divider" />
                              <button
                                type="button"
                                role="menuitem"
                                className="sm-dropdown-item sm-dropdown-danger"
                                onClick={() => openActionModal('reject', student)}
                              >
                                <XCircle size={14} /> Reject Student
                              </button>
                              {canManage && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="sm-dropdown-item sm-dropdown-danger"
                                  onClick={() => { setOpenMenuId(null); void archiveStudent(student.id, name) }}
                                >
                                  <AlertTriangle size={14} /> Archive Record
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          {!students.length && !loading && (
            <div className="sm-empty-wrap">
              <EmptyPanel
                title="No matching students found"
                detail={
                  hasActiveFilters
                    ? 'Try clearing your search or selecting different filters.'
                    : 'No student records yet. Click "+ Add Student" to register your first student.'
                }
              />
              {hasActiveFilters ? (
                <button
                  type="button"
                  className="sm-btn sm-btn-outline"
                  onClick={clearAllFilters}
                >
                  Clear filters
                </button>
              ) : (
                canManage && (
                  <button
                    type="button"
                    className="sm-btn sm-btn-primary"
                    onClick={() => setModal('create')}
                  >
                    <Plus size={14} /> Add Student
                  </button>
                )
              )}
            </div>
          )}
        </div>

        {/* Pagination Footer */}
        <div className="sm-table-footer">
          <span className="sm-footer-meta">
            {hasPageScopedApiFilter
              ? `Showing ${students.length} matching on page ${pageIndex + 1} (${serverPageCount} loaded · ${total} total; course/city/counsellor filters apply to current page)`
              : `Showing ${startRow}–${endRow} of ${total} student${total === 1 ? '' : 's'}`}
          </span>
          {total > PAGE_SIZE && (
            <div className="sm-pagination">
              <button
                type="button"
                className="sm-page-btn"
                disabled={pageIndex === 0 || loading}
                onClick={() => setPageIndex((current) => Math.max(0, current - 1))}
              >
                <ChevronLeft size={14} /> Previous
              </button>
              <span className="sm-page-info">Page {pageIndex + 1} of {totalPages}</span>
              <button
                type="button"
                className="sm-page-btn"
                disabled={pageIndex + 1 >= totalPages || loading}
                onClick={() => setPageIndex((current) => Math.min(totalPages - 1, current + 1))}
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>
      </section>

      {drawerDetail && (
        <DashboardErrorBoundary resetKey={drawerDetail.student.id} title="Student details drawer failed to render.">
          <Suspense fallback={<Loading label="Loading student details…" />}>
            <StudentDetailsDrawer
          detail={drawerDetail}
          apiMode={apiMode}
          canManage={canManage}
          colleges={colleges}
          counsellors={counsellors}
          courseOptions={COURSE_OPTIONS}
          countryOptions={COUNTRY_OPTIONS}
          languageOptions={LANGUAGE_OPTIONS}
          initialTab={drawerTab}
          disableEscape={Boolean(modal)}
          onClose={closeDrawer}
          onOpenFullProfile={() => void openDetail(drawerDetail.student.id, 'overview')}
          onOpenOutcome={() => { setActiveStudent(drawerDetail.student as ApiStudent); setModal('outcome') }}
          onOpenAssign={() => { setActiveStudent(drawerDetail.student as ApiStudent); setModal('assign') }}
          onOpenReject={() => { setActiveStudent(drawerDetail.student as ApiStudent); setModal('reject') }}
          onReactivate={() => void reactivateStudent(drawerDetail.student.id)}
          onRecordConsent={(channel, decision) => recordConsent(drawerDetail.student.id, channel, decision)}
          onCompleteFollowUp={(followUpId, nextStatus) => completeFollowUp(followUpId, nextStatus, drawerDetail.student.id)}
          onRefresh={async () => {
            const results = await Promise.all([openDrawer(drawerDetail.student.id, drawerTab), load(), loadMetadata()])
            return results.every(Boolean)
          }}
          onNotify={toast}
          onError={setError}
        />
          </Suspense>
        </DashboardErrorBoundary>
      )}
      </div>

      {detailLoading && <Loading label="Loading student profile…" />}
        </>
      )}

      {/* Add Student Modal */}
      {modal === 'create' && (
        <AddStudentModal
          apiMode={apiMode}
          colleges={colleges}
          counsellors={counsellors}
          onClose={() => setModal(null)}
          onSaved={(createdId) => {
            setModal(null)
            void (async () => {
              const results = await Promise.all([load(), openDetail(createdId, 'overview')])
              if (results.every(Boolean)) {
                toast('Student registered successfully.')
              }
            })()
          }}
        />
      )}

      {/* Record Call Outcome Modal */}
      {modal === 'outcome' && activeStudent && (
        <CallOutcomeModal
          apiMode={apiMode}
          student={activeStudent}
          onClose={() => setModal(null)}
          onSaved={(resultText) => {
            setModal(null)
            void (async () => {
              const results = await Promise.all([load(), refreshDetailIfOpen(activeStudent.id)])
              if (results.every(Boolean)) {
                toast(resultText)
              }
            })()
          }}
        />
      )}

      {/* Add Preference Modal */}
      {modal === 'preference' && activeStudent && (
        <AddPreferenceModal
          apiMode={apiMode}
          student={activeStudent}
          colleges={colleges}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null)
            void (async () => {
              const results = await Promise.all([load(), refreshDetailIfOpen(activeStudent.id)])
              if (results.every(Boolean)) {
                toast('Student preferences saved.')
              }
            })()
          }}
        />
      )}

      {/* WhatsApp Message Modal */}
      {modal === 'whatsapp' && activeStudent && (
        <WhatsAppModal
          apiMode={apiMode}
          student={activeStudent}
          consents={detail?.student.id === activeStudent.id ? detail.consents : undefined}
          whatsappStatus={whatsappStatus}
          onRecordConsent={() => recordConsent(activeStudent.id, 'whatsapp', 'opted_in')}
          onClose={() => setModal(null)}
          onSent={(live) => {
            setModal(null)
            void (async () => {
              const results = await Promise.all([load(), refreshDetailIfOpen(activeStudent.id)])
              if (results.every(Boolean)) {
                toast(
                  live
                    ? 'WhatsApp message queued for delivery.'
                    : 'WhatsApp message recorded in mock mode (not delivered to phone).',
                )
              }
            })()
          }}
        />
      )}

      {/* Assign Counsellor Modal */}
      {modal === 'assign' && activeStudent && (
        <AssignCounsellorModal
          student={activeStudent}
          counsellors={counsellors}
          onClose={() => setModal(null)}
          onAssign={async (counsellorId, reason) => {
            await assignCounsellor(activeStudent.id, counsellorId, reason)
            setModal(null)
          }}
        />
      )}

      {/* Reject Student Modal */}
      {modal === 'reject' && activeStudent && (
        <RejectStudentModal
          apiMode={apiMode}
          student={activeStudent}
          onClose={() => setModal(null)}
          onRejected={() => {
            setModal(null)
            void (async () => {
              const results = await Promise.all([load(), refreshDetailIfOpen(activeStudent.id)])
              if (results.every(Boolean)) {
                toast(`${studentName(activeStudent)} marked as Not Interested.`)
              }
            })()
          }}
        />
      )}

      {showImport && apiMode && canManage && (
        <StudentImportDialog
          onClose={() => setShowImport(false)}
          onImported={async () => {
            await Promise.all([load(), loadMetadata()])
            toast('Import completed. Student list refreshed.')
          }}
        />
      )}

      {/* Reset Data Confirmation Modal */}
      {modal === 'reset' && (
        <ResetDataModal
          apiMode={apiMode}
          totalStudents={summary.total}
          onClose={() => setModal(null)}
          onReset={(archivedCount) => {
            setModal(null)
            setDetail(null)
            closeDrawer()
            setPageIndex(0)
            void (async () => {
              const refreshed = await load()
              if (refreshed) {
                toast(
                  apiMode
                    ? `Reset complete. ${archivedCount} student record${archivedCount === 1 ? '' : 's'} archived.`
                    : 'Mock student data restored to initial sample records.',
                )
              }
            })()
          }}
        />
      )}
    </div>
  )
}

function AddStudentModal({
  apiMode,
  colleges,
  counsellors,
  onClose,
  onSaved,
}: {
  apiMode: boolean
  colleges: College[]
  counsellors: Counsellor[]
  onClose: () => void
  onSaved: (studentId: string) => void
}) {
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [qualification, setQualification] = useState('12th Grade')
  const [city, setCity] = useState('')
  const [course, setCourse] = useState('B.Tech')
  const [country, setCountry] = useState('India')
  const [collegeSelection, setCollegeSelection] = useState('')
  const [language, setLanguage] = useState('English')
  const [source, setSource] = useState('manual')
  const [consent, setConsent] = useState(true)
  const [counsellorId, setCounsellorId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      const matchedCollege = colleges.find((c) => c.id === collegeSelection)
      const payload = {
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        qualification: qualification || undefined,
        city: city.trim() || undefined,
        preferredCourse: course || undefined,
        preferredCountry: country || undefined,
        preferredCollege: matchedCollege ? matchedCollege.name : (collegeSelection || undefined),
        preferredLanguage: language || undefined,
        source: source.trim() || 'manual',
        consent,
        consentSource: consent ? 'manual_entry' : undefined,
        assignedCounselorId: counsellorId || undefined,
        collegePreferences: matchedCollege ? [{ collegeId: matchedCollege.id }] : undefined,
      }
      const result = apiMode
        ? await apiRequest<{ student: ApiStudent }>('/v1/students', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        : localCreateStudent(payload)
      onSaved(result.student.id)
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      title="Add Student"
      subtitle="Register a new student lead in the database."
      onClose={onClose}
    >
      {error && <ErrorNotice message={error} />}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="add-student-name">Full Name *</label>
          <input
            id="add-student-name"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            placeholder="e.g. Ananya Sharma"
          />
        </div>
        <div className="field">
          <label htmlFor="add-student-phone">Phone Number *</label>
          <input
            id="add-student-phone"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="+91 98765 43210"
          />
        </div>
        <div className="field">
          <label htmlFor="add-student-email">Email Address</label>
          <input
            id="add-student-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="student@email.com"
          />
        </div>
        <div className="field">
          <label htmlFor="add-student-edu">Education</label>
          <select id="add-student-edu" value={qualification} onChange={(event) => setQualification(event.target.value)}>
            {EDUCATION_OPTIONS.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="add-student-course">Course Interest</label>
          <select id="add-student-course" value={course} onChange={(event) => setCourse(event.target.value)}>
            {COURSE_OPTIONS.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="add-student-country">Preferred Country</label>
          <select id="add-student-country" value={country} onChange={(event) => setCountry(event.target.value)}>
            {COUNTRY_OPTIONS.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="add-student-college">Preferred College</label>
          <select id="add-student-college" value={collegeSelection} onChange={(event) => setCollegeSelection(event.target.value)}>
            <option value="">Select college / tier</option>
            {colleges.map((college) => (
              <option key={college.id} value={college.id}>{college.name}</option>
            ))}
            {GENERAL_COLLEGE_TIERS.map((tier) => (
              <option key={tier} value={tier}>{tier}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="add-student-language">Preferred Language</label>
          <select id="add-student-language" value={language} onChange={(event) => setLanguage(event.target.value)}>
            {LANGUAGE_OPTIONS.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="add-student-city">City</label>
          <input id="add-student-city" value={city} onChange={(event) => setCity(event.target.value)} placeholder="Hyderabad" />
        </div>
        <div className="field">
          <label htmlFor="add-student-counsellor">Assign Counsellor</label>
          <select id="add-student-counsellor" value={counsellorId} onChange={(event) => setCounsellorId(event.target.value)}>
            <option value="">Automatic / Unassigned</option>
            {counsellors.map((c) => <option key={c.id} value={c.id}>{c.fullName} ({c.activeLeads} active)</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="add-student-source">Source</label>
          <input id="add-student-source" value={source} onChange={(event) => setSource(event.target.value)} />
        </div>
        <div className="field" style={{ justifyContent: 'end' }}>
          <label className="check-field" style={{ marginTop: 18 }}>
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            <span>WhatsApp &amp; call consent recorded</span>
          </label>
        </div>
      </div>
      <div className="modal-actions">
        <button type="button" className="sm-btn sm-btn-outline" onClick={onClose}>Cancel</button>
        <button
          type="button"
          className="sm-btn sm-btn-primary"
          disabled={saving || fullName.trim().length < 2 || phone.trim().length < 6}
          onClick={() => void submit()}
        >
          <UserPlus size={15} /> {saving ? 'Saving…' : 'Save Student'}
        </button>
      </div>
    </Dialog>
  )
}

function CallOutcomeModal({
  apiMode,
  student,
  onClose,
  onSaved,
}: {
  apiMode: boolean
  student: ApiStudent
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const [outcome, setOutcome] = useState<string>('Follow-up Required')
  const [followUpDate, setFollowUpDate] = useState(() => {
    const tomorrow = new Date(Date.now() + 86_400_000)
    return tomorrow.toISOString().slice(0, 10)
  })
  const [notes, setNotes] = useState('')
  const [rejectionReason, setRejectionReason] = useState<string>(REJECTION_REASONS[0])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [retryNote, setRetryNote] = useState<string | null>(null)

  async function submit() {
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      const payload = {
        outcome,
        followUpDate: outcome !== 'Not Interested' && followUpDate ? followUpDate : undefined,
        notes: notes.trim() || undefined,
        rejectionReason: outcome === 'Not Interested' ? rejectionReason : undefined,
      }
      const result = apiMode
        ? await apiRequest<{ retry: { done: boolean; reason: string; nextAttemptAt?: string } | null }>(
          `/v1/students/${student.id}/call-outcome`,
          { method: 'POST', body: JSON.stringify(payload) },
        )
        : localRecordCallOutcome(student.id, payload)
      if (result.retry && !result.retry.done && result.retry.reason && outcome === 'Not Answered') {
        setRetryNote(result.retry.reason)
      }
      onSaved(
        result.retry?.done
          ? 'Call outcome saved. Maximum retry attempts reached.'
          : `Call outcome "${outcome}" saved and student status updated.`,
      )
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      title="Record Call Outcome"
      subtitle={`Student: ${studentName(student)} (${student.phone})`}
      onClose={onClose}
    >
      {error && <ErrorNotice message={error} />}
      {retryNote && <Notice kind="info">{retryNote}</Notice>}

      <div className="sm-modal-stack">
        <div className="field">
          <label>Select Outcome:</label>
          <div className="sm-radio-list" role="radiogroup" aria-label="Call outcome">
            {CALL_OUTCOMES.map((option) => {
              const selected = outcome === option.value
              return (
                <label key={option.value} className={`sm-radio-option ${selected ? 'selected' : ''}`}>
                  <input
                    type="radio"
                    name="call-outcome"
                    value={option.value}
                    checked={selected}
                    onChange={() => setOutcome(option.value)}
                  />
                  <span className="sm-outcome-dot" style={{ background: option.dot }} />
                  <span>{option.label}</span>
                </label>
              )
            })}
          </div>
        </div>

        {outcome === 'Not Interested' && (
          <div className="field">
            <label htmlFor="call-rejection-reason">Rejection Reason</label>
            <select
              id="call-rejection-reason"
              value={rejectionReason}
              onChange={(event) => setRejectionReason(event.target.value)}
            >
              {REJECTION_REASONS.map((reason) => (
                <option key={reason} value={reason}>{reason}</option>
              ))}
            </select>
          </div>
        )}

        {outcome !== 'Not Interested' && (
          <div className="field">
            <label htmlFor="call-followup-date">Follow-up Date:</label>
            <input
              id="call-followup-date"
              type="date"
              value={followUpDate}
              onChange={(event) => setFollowUpDate(event.target.value)}
            />
          </div>
        )}

        <div className="field">
          <label htmlFor="call-notes">Notes (Optional):</label>
          <textarea
            id="call-notes"
            rows={3}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Add notes..."
          />
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="sm-btn sm-btn-outline" onClick={onClose}>Cancel</button>
        <button type="button" className="sm-btn sm-btn-primary" disabled={saving} onClick={() => void submit()}>
          {saving ? 'Saving…' : 'Save Outcome'}
        </button>
      </div>
    </Dialog>
  )
}

function AddPreferenceModal({
  apiMode,
  student,
  colleges,
  onClose,
  onSaved,
}: {
  apiMode: boolean
  student: ApiStudent
  colleges: College[]
  onClose: () => void
  onSaved: () => void
}) {
  const existingCourse = preferredCourse(student)
  const existingCountry = preferredCountry(student)
  const existingCollege = preferredCollege(student)
  const existingLanguage = preferredLanguage(student)

  const courseOptions = useMemo(() => {
    const set = new Set(COURSE_OPTIONS)
    if (existingCourse) set.add(existingCourse)
    return Array.from(set)
  }, [existingCourse])

  const countryOptions = useMemo(() => {
    const set = new Set(COUNTRY_OPTIONS)
    if (existingCountry) set.add(existingCountry)
    return Array.from(set)
  }, [existingCountry])

  const languageOptions = useMemo(() => {
    const set = new Set(LANGUAGE_OPTIONS)
    if (existingLanguage) set.add(existingLanguage)
    return Array.from(set)
  }, [existingLanguage])

  const [course, setCourse] = useState(existingCourse || 'B.Tech')
  const [country, setCountry] = useState(existingCountry || 'USA')
  const [preferredCity, setPreferredCity] = useState(String((student as { preferredCity?: string | null }).preferredCity ?? student.city ?? ''))
  const [collegeValue, setCollegeValue] = useState(() => {
    const matched = colleges.find((c) => c.name === existingCollege)
    if (matched) return matched.id
    return existingCollege || 'Top Universities'
  })
  const [language, setLanguage] = useState(existingLanguage || 'English')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      const matchedCollege = colleges.find((c) => c.id === collegeValue)
      const payload = {
        preferredCourse: course,
        preferredCountry: country,
        preferredCity: preferredCity.trim() || undefined,
        preferredCollege: matchedCollege ? matchedCollege.name : collegeValue,
        preferredLanguage: language,
        collegeId: matchedCollege?.id,
      }
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}/preferences`, {
          method: 'POST',
          body: JSON.stringify(payload),
        })
      } else {
        localSavePreferences(student.id, payload)
      }
      onSaved()
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      title="Add Preference"
      subtitle={`Student: ${studentName(student)}`}
      onClose={onClose}
    >
      {error && <ErrorNotice message={error} />}
      <div className="sm-modal-stack">
        <div className="field">
          <label htmlFor="pref-course-select">Course Interest</label>
          <select id="pref-course-select" value={course} onChange={(event) => setCourse(event.target.value)}>
            {courseOptions.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>

        <div className="field">
          <label htmlFor="pref-country-select">Preferred Country</label>
          <select id="pref-country-select" value={country} onChange={(event) => setCountry(event.target.value)}>
            {countryOptions.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>

        <div className="field">
          <label htmlFor="pref-college-select">Preferred College</label>
          <select id="pref-college-select" value={collegeValue} onChange={(event) => setCollegeValue(event.target.value)}>
            {colleges.length > 0 && (
              <optgroup label="Organization Colleges">
                {colleges.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </optgroup>
            )}
            <optgroup label="College Tiers">
              {GENERAL_COLLEGE_TIERS.map((tier) => <option key={tier} value={tier}>{tier}</option>)}
              {existingCollege && !colleges.some((c) => c.name === existingCollege) && !GENERAL_COLLEGE_TIERS.includes(existingCollege) && (
                <option value={existingCollege}>{existingCollege}</option>
              )}
            </optgroup>
          </select>
        </div>

        <div className="field">
          <label htmlFor="pref-city-input">Preferred City / Location</label>
          <input
            id="pref-city-input"
            value={preferredCity}
            onChange={(event) => setPreferredCity(event.target.value)}
            placeholder="e.g. Hyderabad, Tirupati, Bangalore"
          />
        </div>

        <div className="field">
          <label htmlFor="pref-language-select">Preferred Language</label>
          <select id="pref-language-select" value={language} onChange={(event) => setLanguage(event.target.value)}>
            {languageOptions.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="sm-btn sm-btn-outline" onClick={onClose}>Cancel</button>
        <button type="button" className="sm-btn sm-btn-primary" disabled={saving} onClick={() => void submit()}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </Dialog>
  )
}

function WhatsAppModal({
  apiMode,
  student,
  consents,
  whatsappStatus,
  onRecordConsent,
  onClose,
  onSent,
}: {
  apiMode: boolean
  student: ApiStudent
  consents?: ConsentRow[]
  whatsappStatus: WhatsAppStatus
  onRecordConsent: () => Promise<void>
  onClose: () => void
  onSent: (live: boolean) => void
}) {
  const fullName = studentName(student)
  const firstName = fullName.split(/\s+/)[0] || fullName
  const course = preferredCourse(student) || 'admissions'
  const [body, setBody] = useState(
    `Hi ${firstName},\nThank you for your interest in Vilasat. Here are more details about ${course}...`,
  )
  const [sending, setSending] = useState(false)
  const [consentBusy, setConsentBusy] = useState(false)
  const [consentGranted, setConsentGranted] = useState(() => hasWhatsAppConsent(student, consents))
  const [error, setError] = useState<string | null>(null)

  const maxChars = 1000
  const personalizedPreview = useMemo(
    () => body
      .replaceAll('{name}', firstName)
      .replaceAll('{fullName}', fullName)
      .replaceAll('{course}', course),
    [body, firstName, fullName, course],
  )

  async function grantConsent() {
    setConsentBusy(true)
    setError(null)
    try {
      await onRecordConsent()
      setConsentGranted(true)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setConsentBusy(false)
    }
  }

  async function submit() {
    if (!personalizedPreview.trim()) return
    setSending(true)
    setError(null)
    try {
      const result = apiMode
        ? await apiRequest<{ messageId: string; status: string; live?: boolean }>(
          `/v1/students/${student.id}/messages`,
          {
            method: 'POST',
            body: JSON.stringify({ body: personalizedPreview.trim() }),
          },
        )
        : localSendWhatsAppMock(student.id, personalizedPreview.trim())
      onSent(Boolean(result.live))
    } catch (sendError) {
      setError(errorMessage(sendError))
    } finally {
      setSending(false)
    }
  }

  return (
    <Dialog
      title="WhatsApp Message"
      subtitle={`To: ${fullName} (${student.phone})`}
      onClose={onClose}
    >
      {!whatsappStatus.live && (
        <div className="sm-wa-mode-banner">
          <AlertTriangle size={16} />
          <div>
            <strong>Mock / Demo Interface</strong>
            <span>
              WhatsApp Cloud API is not configured (provider: <code>{whatsappStatus.provider}</code>).
              Messages are saved to communication history as mock records and are <strong>not delivered</strong> to the student&apos;s phone.
            </span>
          </div>
        </div>
      )}

      {!consentGranted && (
        <div className="sm-wa-consent-warn">
          <div>
            <strong>WhatsApp consent missing</strong>
            <span>Backend policy blocks messages until WhatsApp opt-in is recorded.</span>
          </div>
          <button
            type="button"
            className="sm-btn sm-btn-outline sm-btn-sm"
            disabled={consentBusy}
            onClick={() => void grantConsent()}
          >
            {consentBusy ? 'Recording…' : 'Record Opt-in'}
          </button>
        </div>
      )}

      {error && <ErrorNotice message={error} />}

      <div className="sm-modal-stack">
        <div className="field">
          <div className="sm-wa-label-row">
            <label htmlFor="wa-message-input">Message</label>
            <div className="sm-wa-chips">
              <button
                type="button"
                className="sm-chip-btn"
                onClick={() => setBody((prev) => `${prev}${prev.endsWith(' ') || prev.length === 0 ? '' : ' '}{name}`.slice(0, maxChars))}
              >
                + Name
              </button>
              <button
                type="button"
                className="sm-chip-btn"
                onClick={() => setBody((prev) => `${prev}${prev.endsWith(' ') || prev.length === 0 ? '' : ' '}{course}`.slice(0, maxChars))}
              >
                + Course
              </button>
            </div>
          </div>
          <textarea
            id="wa-message-input"
            rows={4}
            maxLength={maxChars}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder={`Hi ${firstName},\nType your message...`}
          />
          <div className="sm-char-counter">{body.length}/{maxChars}</div>
        </div>

        <div className="sm-wa-preview-section">
          <span className="sm-wa-preview-label">Preview:</span>
          <div className="sm-wa-bubble">
            {personalizedPreview.trim() ? personalizedPreview : <span className="muted">Your personalized message preview will appear here…</span>}
            <div className="sm-wa-bubble-meta">
              <span>{whatsappStatus.live ? 'Queued for live delivery' : 'Mock preview · not delivered'}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="sm-btn sm-btn-outline" onClick={onClose}>Cancel</button>
        <button
          type="button"
          className="sm-btn sm-btn-primary"
          disabled={sending || !personalizedPreview.trim()}
          onClick={() => void submit()}
        >
          <Send size={14} />
          {sending
            ? 'Recording…'
            : whatsappStatus.live
              ? 'Send Message'
              : 'Send (Mock)'}
        </button>
      </div>
    </Dialog>
  )
}

function AssignCounsellorModal({
  student,
  counsellors,
  onClose,
  onAssign,
}: {
  student: ApiStudent
  counsellors: Counsellor[]
  onClose: () => void
  onAssign: (counsellorId: string, reason: string) => Promise<void>
}) {
  const [counsellorId, setCounsellorId] = useState(assignedId(student) ?? counsellors[0]?.id ?? '')
  const [reason, setReason] = useState('Assigned from Students Management')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (!counsellorId) return
    setSaving(true)
    setError(null)
    try {
      await onAssign(counsellorId, reason.trim() || 'Assigned from Students Management')
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }

  return (
    <Dialog
      title="Assign Counsellor"
      subtitle={`Assign ${studentName(student)} to an active counsellor`}
      onClose={onClose}
    >
      {error && <ErrorNotice message={error} />}
      <div className="sm-modal-stack">
        <div className="field">
          <label htmlFor="modal-assign-counsellor">Counsellor</label>
          <select
            id="modal-assign-counsellor"
            value={counsellorId}
            onChange={(event) => setCounsellorId(event.target.value)}
          >
            {counsellors.length === 0 && <option value="">No active counsellors found</option>}
            {counsellors.map((c) => (
              <option key={c.id} value={c.id}>
                {c.fullName} ({c.activeLeads} active leads)
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="modal-assign-reason">Assignment Note</label>
          <input
            id="modal-assign-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
      </div>
      <div className="modal-actions">
        <button type="button" className="sm-btn sm-btn-outline" onClick={onClose}>Cancel</button>
        <button
          type="button"
          className="sm-btn sm-btn-primary"
          disabled={saving || !counsellorId}
          onClick={() => void submit()}
        >
          {saving ? 'Assigning…' : 'Assign Counsellor'}
        </button>
      </div>
    </Dialog>
  )
}

function RejectStudentModal({
  apiMode,
  student,
  onClose,
  onRejected,
}: {
  apiMode: boolean
  student: ApiStudent
  onClose: () => void
  onRejected: () => void
}) {
  const [reason, setReason] = useState<string>(REJECTION_REASONS[0])
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      if (apiMode) {
        await apiRequest(`/v1/students/${student.id}/not-interested`, {
          method: 'POST',
          body: JSON.stringify({ reason, notes: notes.trim() || undefined }),
        })
      } else {
        localRejectStudent(student.id, reason, notes.trim() || undefined)
      }
      onRejected()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      title="Reject Student"
      subtitle={`Confirm marking ${studentName(student)} as Not Interested`}
      onClose={onClose}
    >
      <div className="sm-danger-banner">
        <AlertTriangle size={16} />
        <span>
          This marks <strong>{studentName(student)}</strong> as <strong>Not Interested</strong>, clears pending retry schedules, and records the rejection reason in history.
        </span>
      </div>
      {error && <ErrorNotice message={error} />}
      <div className="sm-modal-stack">
        <div className="field">
          <label htmlFor="reject-reason-select">Rejection Reason</label>
          <select id="reject-reason-select" value={reason} onChange={(event) => setReason(event.target.value)}>
            {REJECTION_REASONS.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="reject-notes-input">Notes (Optional)</label>
          <textarea
            id="reject-notes-input"
            rows={3}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Record context for admission reporting..."
          />
        </div>
      </div>
      <div className="modal-actions">
        <button type="button" className="sm-btn sm-btn-outline" onClick={onClose}>Cancel</button>
        <button type="button" className="sm-btn sm-btn-danger" disabled={saving} onClick={() => void submit()}>
          {saving ? 'Confirming…' : 'Confirm Reject Student'}
        </button>
      </div>
    </Dialog>
  )
}

function ResetDataModal({
  apiMode,
  totalStudents,
  onClose,
  onReset,
}: {
  apiMode: boolean
  totalStudents: number
  onClose: () => void
  onReset: (archivedCount: number) => void
}) {
  const [acknowledged, setAcknowledged] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const canConfirm = acknowledged && confirmText.trim() === 'RESET'

  async function submit() {
    if (!canConfirm) return
    setSaving(true)
    setError(null)
    try {
      const result = apiMode
        ? await apiRequest<{ reset: boolean; archivedCount: number }>('/v1/students/reset', {
          method: 'POST',
          body: JSON.stringify({ confirm: 'RESET' }),
        })
        : localResetStudents()
      onReset(result.archivedCount)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      title={apiMode ? 'Reset Student Data' : 'Reset Mock Data'}
      subtitle={
        apiMode
          ? 'Explicit confirmation is required before resetting organization student records.'
          : 'Restore the original sample student records in browser storage.'
      }
      onClose={onClose}
    >
      <div className="sm-danger-banner">
        <AlertTriangle size={18} />
        <div>
          <strong>{apiMode ? 'Destructive workspace action' : 'Reset local mock data'}</strong>
          <p style={{ margin: '4px 0 0' }}>
            {apiMode
              ? <>This will archive all <strong>{totalStudents}</strong> active student record{totalStudents === 1 ? '' : 's'} in your organization and cancel pending follow-up tasks. Audit logs are preserved.</>
              : <>This will replace your current <strong>{totalStudents}</strong> local student record{totalStudents === 1 ? '' : 's'} and restore the initial mock students.</>}
          </p>
        </div>
      </div>

      {error && <ErrorNotice message={error} />}

      <div className="sm-modal-stack">
        <label className="check-field">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(event) => setAcknowledged(event.target.checked)}
          />
          <span>
            {apiMode
              ? 'I understand that all active student records will be archived from the Students Management dashboard.'
              : 'I understand that my local changes will be replaced with the original mock student data.'}
          </span>
        </label>

        <div className="field">
          <label htmlFor="reset-confirm-input">Type <code>RESET</code> to confirm</label>
          <input
            id="reset-confirm-input"
            value={confirmText}
            onChange={(event) => setConfirmText(event.target.value)}
            placeholder="RESET"
            autoComplete="off"
          />
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="sm-btn sm-btn-outline" onClick={onClose}>Cancel</button>
        <button
          type="button"
          className="sm-btn sm-btn-danger"
          disabled={saving || !canConfirm}
          onClick={() => void submit()}
        >
          <RotateCcw size={14} /> {saving ? 'Resetting…' : apiMode ? 'Reset Student Data' : 'Reset Mock Data'}
        </button>
      </div>
    </Dialog>
  )
}
