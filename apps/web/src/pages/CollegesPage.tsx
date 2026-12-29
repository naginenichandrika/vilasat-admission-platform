import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  BookOpen,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  ExternalLink,
  Globe,
  GraduationCap,
  Landmark,
  Mail,
  MapPin,
  MoreHorizontal,
  PauseCircle,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react'
import { apiRequest } from '../apiClient'
import {
  Badge,
  Dialog,
  EmptyPanel,
  ErrorNotice,
  Loading,
  Notice,
  errorMessage,
  formatMoney,
} from './common'
import {
  CAMPUS_IMAGE_PRESETS,
  DEFAULT_CAMPUS_IMAGE,
  formatCollegeLocation,
  localAddCourse,
  localCreateCollege,
  localDeleteCollege,
  localDeleteCourse,
  localFindDuplicateCollege,
  localGetCollegeDetail,
  localListCollegesCatalogue,
  localResetColleges,
  localSetCollegeStatus,
  localUpdateCollege,
  localUpdateCourse,
  resolveCollegeImage,
  type CollegeInputPayload,
  type CollegeStatus,
  type LocalCollegeRecord,
} from './collegesLocalStore'
import {
  formatPlacementValue,
  parsePlacementsText,
  parseRupeeAmountToPaise,
  paiseToRupeeInput,
  stringifyPlacements,
} from './featureCompletion/featureCompletionModel'

interface ApiCollegeRow {
  id: string
  name: string
  shortName: string | null
  logoUrl: string | null
  website: string | null
  city: string | null
  state: string | null
  status: string
  createdAt: string
  courseCount?: number
  address?: string | null
  description?: string | null
  contactEmail?: string | null
  contactPhone?: string | null
  callerIdentity?: string | null
  placements?: Record<string, unknown> | null
  hostelDetails?: string | null
}

interface ApiCourseRow {
  id: string
  name: string
  specialization: string | null
  degreeLevel: string | null
  durationYears: number | null
  eligibility: string | null
  entranceExam: string | null
  admissionProcess: string | null
  tuitionFeePaise: number | null
  hostelFeePaise: number | null
  transportFeePaise?: number | null
  otherFeePaise?: number | null
  scholarshipDetails?: string | null
  status: string
}

interface ApiCampaignRow {
  id: string
  name: string
  status: string
  startDate: string | null
  endDate: string | null
}

interface CollegeView {
  id: string
  name: string
  shortName: string
  description: string
  logoUrl: string
  galleryImages: string[]
  country: string
  state: string
  city: string
  location: string
  address: string
  contactPerson: string
  contactPhone: string
  contactEmail: string
  website: string
  callerIdentity: string
  placements: Record<string, unknown>
  hostelDetails: string
  status: CollegeStatus
  courseCount: number
  courses: Array<{
    id: string
    name: string
    specialization?: string
    degree: string
    duration: string
    eligibility: string
    fees: string
    hostelFeePaise?: number | null
    transportFeePaise?: number | null
    otherFeePaise?: number | null
    scholarshipDetails?: string
    entranceExam?: string
    admissionRequirements?: string
    status: string
  }>
  eligibilityQualification: string
  eligibilityMinMarks: string
  eligibilityEntranceExam: string
  admissionProcess: string
  applicationInstructions: string
  admissionContact: string
  campaigns: ApiCampaignRow[]
  isDemo: boolean
  createdAt: string
  updatedAt: string
}

interface CourseDraft {
  id?: string
  name: string
  specialization: string
  degree: string
  duration: string
  eligibility: string
  fees: string
  hostelFees: string
  transportFees: string
  otherFees: string
  scholarshipDetails: string
  entranceExam: string
  admissionRequirements: string
}

const EMPTY_COURSE_DRAFT: CourseDraft = {
  name: '',
  specialization: '',
  degree: '',
  duration: '',
  eligibility: '',
  fees: '',
  hostelFees: '',
  transportFees: '',
  otherFees: '',
  scholarshipDetails: '',
  entranceExam: '',
  admissionRequirements: '',
}

interface FormErrors {
  summary?: string
  name?: string
  shortName?: string
  logoUrl?: string
  contactPhone?: string
  contactEmail?: string
  website?: string
  placements?: string
  courses?: string
}

const PAGE_SIZE = 8
const COUNTRY_SUGGESTIONS = [
  'India',
  'USA',
  'UK',
  'Canada',
  'USA / UK / Canada',
  'Australia',
  'Germany',
  'Ireland',
  'Singapore',
]

function mapLocalToView(record: LocalCollegeRecord): CollegeView {
  const activeCourses = record.courses.filter((c) => c.status !== 'archived')
  const primary = resolveCollegeImage(record.logoUrl)
  const gallery = Array.isArray(record.galleryImages) && record.galleryImages.length > 0
    ? Array.from(new Set([primary, ...record.galleryImages]))
    : [primary]
  return {
    id: record.id,
    name: record.name,
    shortName: record.shortName,
    description: record.description,
    logoUrl: record.logoUrl,
    galleryImages: gallery,
    country: record.country,
    state: record.state,
    city: record.city,
    location: record.location,
    address: record.address,
    contactPerson: record.contactPerson,
    contactPhone: record.contactPhone,
    contactEmail: record.contactEmail,
    website: record.website,
    callerIdentity: record.callerIdentity ?? '',
    placements: record.placements ?? {},
    hostelDetails: record.hostelDetails ?? '',
    status: record.status,
    courseCount: activeCourses.length,
    courses: activeCourses,
    eligibilityQualification: record.eligibilityQualification,
    eligibilityMinMarks: record.eligibilityMinMarks,
    eligibilityEntranceExam: record.eligibilityEntranceExam,
    admissionProcess: record.admissionProcess,
    applicationInstructions: record.applicationInstructions,
    admissionContact: record.admissionContact,
    campaigns: [],
    isDemo: record.isDemo,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

function mapApiToView(
  row: ApiCollegeRow,
  courses: ApiCourseRow[] = [],
  campaigns: ApiCampaignRow[] = [],
): CollegeView {
  const activeCourses = courses.filter((c) => c.status !== 'archived')
  const city = row.city ?? ''
  const state = row.state ?? ''
  const mappedCourses = activeCourses.map((c) => ({
    id: c.id,
    name: c.specialization ? `${c.name} · ${c.specialization}` : c.name,
    specialization: c.specialization ?? undefined,
    degree: c.degreeLevel ?? '—',
    duration: c.durationYears ? `${c.durationYears} Years` : '—',
    eligibility: c.eligibility ?? 'Not recorded',
    fees: c.tuitionFeePaise != null ? `${formatMoney(c.tuitionFeePaise)} tuition` : 'Not recorded',
    hostelFeePaise: c.hostelFeePaise ?? null,
    transportFeePaise: c.transportFeePaise ?? null,
    otherFeePaise: c.otherFeePaise ?? null,
    scholarshipDetails: c.scholarshipDetails ?? undefined,
    entranceExam: c.entranceExam ?? undefined,
    admissionRequirements: c.admissionProcess ?? undefined,
    status: c.status,
  }))
  return {
    id: row.id,
    name: row.name,
    shortName: row.shortName ?? '—',
    description: row.description ?? '',
    logoUrl: row.logoUrl ?? '',
    galleryImages: [resolveCollegeImage(row.logoUrl ?? '')],
    country: 'Not specified',
    state,
    city,
    location: formatCollegeLocation(city, state),
    address: row.address ?? '',
    contactPerson: 'Admissions Desk',
    contactPhone: row.contactPhone ?? '',
    contactEmail: row.contactEmail ?? '',
    website: row.website ?? '',
    callerIdentity: row.callerIdentity ?? '',
    placements: row.placements ?? {},
    hostelDetails: row.hostelDetails ?? '',
    status: row.status === 'archived' ? 'inactive' : 'active',
    courseCount: courses.length > 0 ? activeCourses.length : (row.courseCount ?? 0),
    courses: mappedCourses,
    eligibilityQualification: mappedCourses.find((c) => c.eligibility !== 'Not recorded')?.eligibility ?? 'Not recorded',
    eligibilityMinMarks: 'Check course eligibility',
    eligibilityEntranceExam: mappedCourses.find((c) => c.entranceExam)?.entranceExam ?? 'Not recorded',
    admissionProcess: courses.find((c) => c.admissionProcess)?.admissionProcess ?? 'Not recorded',
    applicationInstructions: 'Follow verified institution admission guidelines.',
    admissionContact: row.contactEmail || row.contactPhone || 'Not recorded',
    campaigns,
    isDemo: false,
    createdAt: row.createdAt,
    updatedAt: row.createdAt,
  }
}

function CountryIcon({ country }: { country: string }) {
  const lower = country.trim().toLowerCase()
  if (lower === 'india') {
    return (
      <svg className="cm-flag-svg" viewBox="0 0 24 16" aria-hidden="true">
        <rect width="24" height="5.33" fill="#FF9933" rx="1" />
        <rect y="5.33" width="24" height="5.34" fill="#FFFFFF" />
        <rect y="10.67" width="24" height="5.33" fill="#138808" rx="1" />
        <circle cx="12" cy="8" r="1.9" fill="none" stroke="#000080" strokeWidth="0.9" />
      </svg>
    )
  }
  return <Globe size={15} className="cm-globe-icon" aria-hidden="true" />
}

function CollegeThumbnail({ src, alt, className }: { src: string; alt: string; className: string }) {
  const [imgSrc, setImgSrc] = useState(() => resolveCollegeImage(src))

  useEffect(() => {
    setImgSrc(resolveCollegeImage(src))
  }, [src])

  return (
    <img
      src={imgSrc}
      alt={alt}
      className={className}
      onError={() => {
        if (imgSrc !== DEFAULT_CAMPUS_IMAGE) setImgSrc(DEFAULT_CAMPUS_IMAGE)
      }}
    />
  )
}

function safeExternalUrl(url: string): string | null {
  const trimmed = url.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString()
    }
  } catch {
    // invalid URL
  }
  return null
}

function validateCollegeDraft(
  draft: CollegeInputPayload,
  courses: CourseDraft[],
  apiMode: boolean,
  existingColleges: CollegeView[],
  editingId?: string,
): FormErrors {
  const errors: FormErrors = {}
  const name = draft.name.trim()
  if (name.length < 2) {
    errors.name = 'College Name is required (enter at least 2 characters).'
  }

  const email = draft.contactEmail.trim()
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    errors.contactEmail = 'Enter a valid email address (e.g., admissions@college.edu).'
  }

  const website = draft.website.trim()
  if (website && !safeExternalUrl(website)) {
    errors.website = 'Enter a valid website URL starting with https:// or http://.'
  }

  const logo = draft.logoUrl.trim()
  if (logo && !logo.startsWith('/') && !logo.startsWith('data:image/') && !safeExternalUrl(logo)) {
    errors.logoUrl = 'Enter a valid image URL (https://...) or choose a preset campus image.'
  }

  const phone = draft.contactPhone.trim()
  if (phone) {
    const digits = phone.replace(/\D/g, '')
    if (!/^[+\d\s().-]+$/.test(phone) || digits.length < 7 || digits.length > 15) {
      errors.contactPhone = 'Enter a valid phone number (7 to 15 digits).'
    }
  }

  const hasPartialCourse = courses.some(
    (c) => !c.name.trim() && Boolean(
      c.degree.trim() || c.duration.trim() || c.eligibility.trim() || c.fees.trim()
      || c.specialization.trim() || c.hostelFees.trim() || c.transportFees.trim()
      || c.otherFees.trim() || c.scholarshipDetails.trim() || c.entranceExam.trim()
      || c.admissionRequirements.trim(),
    ),
  )
  if (hasPartialCourse) {
    errors.courses = 'Each course row with details must include a Course Name, or remove the empty row.'
  }

  if (name.length >= 2) {
    if (!apiMode) {
      const dupMessage = localFindDuplicateCollege(name, draft.shortName, editingId)
      if (dupMessage) {
        errors.name = dupMessage
      }
    } else {
      const normName = name.toLowerCase()
      const duplicate = existingColleges.find(
        (c) => c.id !== editingId && c.name.trim().toLowerCase() === normName,
      )
      if (duplicate) {
        errors.name = `A college named "${duplicate.name}" already exists.`
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    errors.summary = 'Please fix the highlighted errors before saving.'
  }
  return errors
}

export function CollegesPage({ apiMode, canManage }: { apiMode: boolean; canManage: boolean }) {
  const [colleges, setColleges] = useState<CollegeView[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toastMsg, setToastMsg] = useState<string | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [countryFilter, setCountryFilter] = useState('all')
  const [locationFilter, setLocationFilter] = useState('all')
  const [courseFilter, setCourseFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')
  const [pageIndex, setPageIndex] = useState(0)

  const [compareIds, setCompareIds] = useState<string[]>([])
  const [showCompareModal, setShowCompareModal] = useState(false)

  const [selectedCollege, setSelectedCollege] = useState<CollegeView | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [formMode, setFormMode] = useState<'add' | 'edit' | null>(null)
  const [editingCollege, setEditingCollege] = useState<CollegeView | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<CollegeView | null>(null)
  const [showResetModal, setShowResetModal] = useState(false)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [exportingCsv, setExportingCsv] = useState(false)
  const exportLockRef = useRef(false)

  const toastTimerRef = useRef<number | null>(null)

  const showToast = useCallback((value: string) => {
    setToastMsg(value)
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null)
    }, 5500)
  }, [])

  useEffect(() => () => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
  }, [])

  const loadColleges = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (!apiMode) {
        const list = localListCollegesCatalogue().map(mapLocalToView)
        setColleges(list)
        return
      }
      const result = await apiRequest<{ colleges: ApiCollegeRow[]; total: number }>(
        '/v1/colleges?status=all&limit=100',
      )
      setColleges(result.colleges.map((row) => mapApiToView(row)))
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }, [apiMode])

  useEffect(() => {
    void loadColleges()
  }, [loadColleges])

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

  const openDetails = useCallback(async (college: CollegeView) => {
    setOpenMenuId(null)
    setError(null)
    if (!apiMode) {
      try {
        const fresh = mapLocalToView(localGetCollegeDetail(college.id))
        setSelectedCollege(fresh)
      } catch (err) {
        setError(errorMessage(err))
      }
      return
    }
    setSelectedCollege(college)
    setDetailLoading(true)
    try {
      const result = await apiRequest<{
        college: ApiCollegeRow
        courses: ApiCourseRow[]
        campaigns: ApiCampaignRow[]
      }>(`/v1/colleges/${college.id}`)
      setSelectedCollege(mapApiToView(result.college, result.courses, result.campaigns))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setDetailLoading(false)
    }
  }, [apiMode])

  const openEdit = useCallback(async (college: CollegeView) => {
    setOpenMenuId(null)
    setError(null)
    if (!apiMode) {
      try {
        const fresh = mapLocalToView(localGetCollegeDetail(college.id))
        setEditingCollege(fresh)
        setFormMode('edit')
      } catch (err) {
        setError(errorMessage(err))
      }
      return
    }
    setDetailLoading(true)
    try {
      const result = await apiRequest<{
        college: ApiCollegeRow
        courses: ApiCourseRow[]
        campaigns: ApiCampaignRow[]
      }>(`/v1/colleges/${college.id}`)
      setEditingCollege(mapApiToView(result.college, result.courses, result.campaigns))
      setFormMode('edit')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setDetailLoading(false)
    }
  }, [apiMode])

  async function toggleStatus(college: CollegeView) {
    setOpenMenuId(null)
    setError(null)
    const nextStatus: CollegeStatus = college.status === 'active' ? 'inactive' : 'active'
    try {
      if (!apiMode) {
        const updated = mapLocalToView(localSetCollegeStatus(college.id, nextStatus))
        await loadColleges()
        if (selectedCollege?.id === college.id) setSelectedCollege(updated)
      } else {
        await apiRequest(`/v1/colleges/${college.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus === 'active' ? 'active' : 'archived' }),
        })
        await loadColleges()
        if (selectedCollege?.id === college.id) {
          setSelectedCollege((prev) => (prev ? { ...prev, status: nextStatus } : null))
        }
      }
      showToast(
        nextStatus === 'active'
          ? `${college.name} is now Active.`
          : `${college.name} has been deactivated.`,
      )
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function confirmDelete(college: CollegeView) {
    if (loading) return
    setError(null)
    try {
      if (!apiMode) {
        localDeleteCollege(college.id)
      } else {
        await apiRequest(`/v1/colleges/${college.id}`, { method: 'DELETE' })
      }
      setDeleteTarget(null)
      if (selectedCollege?.id === college.id) setSelectedCollege(null)
      setCompareIds((prev) => prev.filter((id) => id !== college.id))
      await loadColleges()
      showToast(
        apiMode
          ? `${college.name} archived.`
          : `${college.name} deleted from local mock catalogue.`,
      )
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const kpis = useMemo(() => {
    const total = colleges.length
    const active = colleges.filter((c) => c.status === 'active').length
    const inactive = colleges.filter((c) => c.status !== 'active').length
    const courses = colleges.reduce((sum, c) => sum + c.courseCount, 0)
    return { total, active, inactive, courses }
  }, [colleges])

  const countryOptions = useMemo(() => {
    const unique = new Set<string>()
    for (const c of colleges) {
      if (c.country && c.country !== 'Not specified') unique.add(c.country)
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b))
  }, [colleges])

  const locationOptions = useMemo(() => {
    const unique = new Set<string>()
    for (const c of colleges) {
      if (c.location && c.location !== 'Location pending') unique.add(c.location)
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b))
  }, [colleges])

  const courseOptions = useMemo(() => {
    const unique = new Set<string>()
    for (const college of colleges) {
      for (const course of college.courses) {
        if (course.name.trim()) unique.add(course.name.trim())
      }
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b))
  }, [colleges])

  const filteredColleges = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase()
    return colleges.filter((college) => {
      const matchesSearch = !needle
        || college.name.toLowerCase().includes(needle)
        || college.shortName.toLowerCase().includes(needle)
        || college.location.toLowerCase().includes(needle)
        || college.city.toLowerCase().includes(needle)
        || college.state.toLowerCase().includes(needle)
        || college.country.toLowerCase().includes(needle)
        || college.address.toLowerCase().includes(needle)
        || college.courses.some((course) => (
          course.name.toLowerCase().includes(needle)
          || course.degree.toLowerCase().includes(needle)
          || course.eligibility.toLowerCase().includes(needle)
          || course.fees.toLowerCase().includes(needle)
        ))
      const matchesCountry = countryFilter === 'all' || college.country === countryFilter
      const matchesLocation = locationFilter === 'all' || college.location === locationFilter
      const matchesCourse = courseFilter === 'all' || college.courses.some((course) => course.name.trim() === courseFilter)
      const matchesStatus = statusFilter === 'all' || college.status === statusFilter
      return matchesSearch && matchesCountry && matchesLocation && matchesCourse && matchesStatus
    })
  }, [colleges, searchQuery, countryFilter, locationFilter, courseFilter, statusFilter])

  const hasActiveFilters = Boolean(
    searchQuery.trim()
    || countryFilter !== 'all'
    || locationFilter !== 'all'
    || courseFilter !== 'all'
    || statusFilter !== 'all',
  )

  const totalPages = Math.max(1, Math.ceil(filteredColleges.length / PAGE_SIZE))
  const safePageIndex = Math.min(pageIndex, totalPages - 1)
  const pagedColleges = useMemo(
    () => filteredColleges.slice(safePageIndex * PAGE_SIZE, (safePageIndex + 1) * PAGE_SIZE),
    [filteredColleges, safePageIndex],
  )
  const startRow = filteredColleges.length === 0 ? 0 : safePageIndex * PAGE_SIZE + 1
  const endRow = Math.min(filteredColleges.length, (safePageIndex + 1) * PAGE_SIZE)

  function resetFilters() {
    setSearchQuery('')
    setCountryFilter('all')
    setLocationFilter('all')
    setCourseFilter('all')
    setStatusFilter('all')
    setPageIndex(0)
  }

  function toggleCompare(collegeId: string) {
    setCompareIds((prev) => {
      if (prev.includes(collegeId)) return prev.filter((id) => id !== collegeId)
      if (prev.length >= 4) {
        showToast('You can compare up to 4 colleges side by side.')
        return prev
      }
      return [...prev, collegeId]
    })
  }

  const comparedColleges = useMemo(
    () => colleges.filter((c) => compareIds.includes(c.id)),
    [colleges, compareIds],
  )

  async function exportCollegesCsv() {
    if (exportLockRef.current || exportingCsv || loading) return
    if (filteredColleges.length === 0) {
      setError('No matching colleges to export. Adjust or reset your filters.')
      return
    }
    exportLockRef.current = true
    setExportingCsv(true)
    setError(null)
    try {
      const csvEscape = (value: string) => `"${value.replaceAll('"', '""')}"`
      const headers = [
        'College Name',
        'Short Name',
        'Status',
        'Country',
        'State',
        'City',
        'Location',
        'Address',
        'Contact Person',
        'Phone',
        'Email',
        'Website',
        'Course Name',
        'Degree',
        'Duration',
        'Fees',
        'Course Eligibility',
        'Entrance Exam',
        'Admission Requirements',
        'Qualification Requirements',
        'Admission Process',
      ]
      const rows: string[][] = []
      for (const college of filteredColleges) {
        if (college.courses.length === 0) {
          rows.push([
            college.name,
            college.shortName,
            college.status,
            college.country,
            college.state,
            college.city,
            college.location,
            college.address,
            college.contactPerson,
            college.contactPhone,
            college.contactEmail,
            college.website,
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            college.eligibilityQualification,
            college.admissionProcess,
          ])
        } else {
          for (const course of college.courses) {
            rows.push([
              college.name,
              college.shortName,
              college.status,
              college.country,
              college.state,
              college.city,
              college.location,
              college.address,
              college.contactPerson,
              college.contactPhone,
              college.contactEmail,
              college.website,
              course.name,
              course.degree,
              course.duration,
              course.fees,
              course.eligibility,
              course.entranceExam ?? '',
              course.admissionRequirements ?? '',
              college.eligibilityQualification,
              college.admissionProcess,
            ])
          }
        }
      }
      const csvContent = [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\r\n')
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `vilasat-colleges-courses-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
      showToast(`Exported ${filteredColleges.length} college${filteredColleges.length === 1 ? '' : 's'} (${rows.length} course row${rows.length === 1 ? '' : 's'}) to CSV.`)
    } catch (exportErr) {
      setToastMsg(null)
      setError(`Unable to export colleges CSV: ${errorMessage(exportErr)}`)
    } finally {
      exportLockRef.current = false
      setExportingCsv(false)
    }
  }

  return (
    <div className="cm-page">
      {/* Header matching reference screenshot */}
      <header className="cm-header">
        <div className="cm-title-wrap">
          <div className="cm-title-icon" aria-hidden="true">
            <Landmark size={24} />
          </div>
          <div>
            <div className="cm-title-row">
              <h1 className="cm-title">Colleges &amp; Courses Catalogue</h1>
              {!apiMode && (
                <span className="cm-demo-badge" title="Sample and locally saved browser mock data">
                  Demo Mode
                </span>
              )}
            </div>
            <p className="cm-subtitle">
              Explore and manage colleges, courses and admission details.
            </p>
          </div>
        </div>

        <div className="cm-header-actions">
          <button
            type="button"
            className="sm-btn sm-btn-outline"
            disabled={loading || exportingCsv || filteredColleges.length === 0}
            aria-busy={exportingCsv}
            onClick={() => void exportCollegesCsv()}
          >
            <Download size={15} />
            <span>{exportingCsv ? 'Exporting…' : 'Export CSV'}</span>
          </button>
          <button
            type="button"
            className="sm-btn sm-btn-outline"
            onClick={() => setShowCompareModal(true)}
          >
            <Scale size={15} />
            <span>Compare{compareIds.length > 0 ? ` (${compareIds.length})` : ''}</span>
          </button>
          {!apiMode ? (
            <button
              type="button"
              className="sm-btn sm-btn-outline"
              onClick={() => setShowResetModal(true)}
            >
              <RotateCcw size={15} />
              <span>Reset Demo Data</span>
            </button>
          ) : (
            <button
              type="button"
              className="sm-btn sm-btn-outline"
              onClick={() => void loadColleges()}
            >
              <RefreshCw size={15} />
              <span>Refresh</span>
            </button>
          )}
          {canManage && (
            <button
              type="button"
              className="sm-btn sm-btn-primary"
              onClick={() => {
                setEditingCollege(null)
                setFormMode('add')
              }}
            >
              <Plus size={16} />
              <span>Add College</span>
            </button>
          )}
        </div>
      </header>

      {toastMsg && <Notice kind="success">{toastMsg}</Notice>}
      {error && <ErrorNotice message={error} onRetry={() => void loadColleges()} />}

      {/* 4 KPI Cards */}
      <section className="cm-kpi-grid" aria-label="College catalogue metrics">
        <button
          type="button"
          className="cm-kpi-card"
          onClick={() => {
            setStatusFilter('all')
            setPageIndex(0)
          }}
        >
          <span className="cm-kpi-icon cm-kpi-icon-blue">
            <Landmark size={22} />
          </span>
          <span className="cm-kpi-body">
            <span className="cm-kpi-label">Total Colleges</span>
            <strong className="cm-kpi-value" data-testid="kpi-total-colleges">{kpis.total}</strong>
          </span>
        </button>

        <button
          type="button"
          className={`cm-kpi-card ${statusFilter === 'active' ? 'cm-kpi-card-active' : ''}`}
          onClick={() => {
            setStatusFilter((prev) => (prev === 'active' ? 'all' : 'active'))
            setPageIndex(0)
          }}
        >
          <span className="cm-kpi-icon cm-kpi-icon-green">
            <CheckCircle2 size={22} />
          </span>
          <span className="cm-kpi-body">
            <span className="cm-kpi-label">Active Colleges</span>
            <strong className="cm-kpi-value" data-testid="kpi-active-colleges">{kpis.active}</strong>
          </span>
        </button>

        <button
          type="button"
          className={`cm-kpi-card ${statusFilter === 'inactive' ? 'cm-kpi-card-active' : ''}`}
          onClick={() => {
            setStatusFilter((prev) => (prev === 'inactive' ? 'all' : 'inactive'))
            setPageIndex(0)
          }}
        >
          <span className="cm-kpi-icon cm-kpi-icon-purple">
            <BookOpen size={22} />
          </span>
          <span className="cm-kpi-body">
            <span className="cm-kpi-label">Inactive Colleges</span>
            <strong className="cm-kpi-value" data-testid="kpi-inactive-colleges">{kpis.inactive}</strong>
          </span>
        </button>

        <div className="cm-kpi-card cm-kpi-card-static">
          <span className="cm-kpi-icon cm-kpi-icon-amber">
            <BookOpen size={22} />
          </span>
          <span className="cm-kpi-body">
            <span className="cm-kpi-label">Available Courses</span>
            <strong className="cm-kpi-value" data-testid="kpi-available-courses">{kpis.courses}</strong>
          </span>
        </div>
      </section>

      {/* Search & Filters */}
      <section className="cm-toolbar-card" aria-label="Search and filter colleges">
        <div className="cm-search-wrap">
          <Search size={16} className="cm-search-icon" />
          <input
            aria-label="Search colleges"
            className="cm-search-input"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value)
              setPageIndex(0)
            }}
            placeholder="Search by college name, location, or course..."
          />
          {searchQuery && (
            <button
              type="button"
              className="cm-search-clear"
              aria-label="Clear search"
              onClick={() => {
                setSearchQuery('')
                setPageIndex(0)
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="cm-filter-controls">
          <div className="cm-select-wrap">
            <Globe size={15} className="cm-select-icon" aria-hidden="true" />
            <select
              aria-label="Filter by country"
              className="cm-filter-select"
              value={countryFilter}
              onChange={(event) => {
                setCountryFilter(event.target.value)
                setPageIndex(0)
              }}
            >
              <option value="all">All Countries</option>
              {countryOptions.map((country) => (
                <option key={country} value={country}>{country}</option>
              ))}
            </select>
          </div>

          <div className="cm-select-wrap">
            <MapPin size={15} className="cm-select-icon" aria-hidden="true" />
            <select
              aria-label="Filter by location"
              className="cm-filter-select"
              value={locationFilter}
              onChange={(event) => {
                setLocationFilter(event.target.value)
                setPageIndex(0)
              }}
            >
              <option value="all">All Locations</option>
              {locationOptions.map((loc) => (
                <option key={loc} value={loc}>{loc}</option>
              ))}
            </select>
          </div>

          <div className="cm-select-wrap">
            <BookOpen size={15} className="cm-select-icon" aria-hidden="true" />
            <select
              aria-label="Filter by course"
              className="cm-filter-select"
              value={courseFilter}
              onChange={(event) => {
                setCourseFilter(event.target.value)
                setPageIndex(0)
              }}
            >
              <option value="all">All Courses</option>
              {courseOptions.map((courseName) => (
                <option key={courseName} value={courseName}>{courseName}</option>
              ))}
            </select>
          </div>

          <div className="cm-select-wrap">
            <span
              className={`cm-status-dot ${
                statusFilter === 'inactive'
                  ? 'cm-status-dot-inactive'
                  : 'cm-status-dot-active'
              }`}
              aria-hidden="true"
            />
            <select
              aria-label="Filter by status"
              className="cm-filter-select cm-filter-select-status"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as 'all' | 'active' | 'inactive')
                setPageIndex(0)
              }}
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>

          <button
            type="button"
            className="sm-btn sm-btn-outline cm-reset-btn"
            onClick={resetFilters}
          >
            <RotateCcw size={14} />
            <span>Reset</span>
          </button>
        </div>

        <div className="cm-result-count" data-testid="filtered-result-count">
          Showing <strong>{filteredColleges.length}</strong> of <strong>{colleges.length}</strong> college{colleges.length === 1 ? '' : 's'}
        </div>
      </section>

      {loading && <Loading label="Loading colleges…" />}

      {compareIds.length > 0 && (
        <section className="cm-compare-bar" aria-label="College comparison selection">
          <div className="cm-compare-bar-info">
            <Scale size={16} />
            <span>
              <strong>{compareIds.length}</strong> college{compareIds.length === 1 ? '' : 's'} selected for comparison
              {compareIds.length < 2 ? ' (select at least 2 to compare side-by-side)' : ''}
            </span>
          </div>
          <div className="cm-compare-bar-actions">
            <button
              type="button"
              className="sm-btn sm-btn-primary sm-btn-sm"
              disabled={compareIds.length < 2}
              onClick={() => setShowCompareModal(true)}
            >
              <Scale size={14} /> Compare Now
            </button>
            <button
              type="button"
              className="sm-btn sm-btn-outline sm-btn-sm"
              onClick={() => setCompareIds([])}
            >
              Clear
            </button>
          </div>
        </section>
      )}

      {/* College Catalogue Table */}
      <section className="cm-table-card">
        <div className="cm-table-wrap">
          <table className="cm-table">
            <thead>
              <tr>
                <th className="sm-col-check">Compare</th>
                <th>College Image</th>
                <th>College Name</th>
                <th>Short Name</th>
                <th>Location</th>
                <th>Country</th>
                <th>Courses</th>
                <th>Status</th>
                <th className="cm-col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pagedColleges.map((college) => {
                const isMenuOpen = openMenuId === college.id
                const isSelected = selectedCollege?.id === college.id
                const isCompared = compareIds.includes(college.id)
                return (
                  <tr
                    key={college.id}
                    className={`cm-table-row ${isSelected ? 'cm-table-row-selected' : ''}`}
                    onClick={() => void openDetails(college)}
                  >
                    <td className="sm-col-check" onClick={(event) => event.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${college.name} for comparison`}
                        checked={isCompared}
                        onChange={() => toggleCompare(college.id)}
                      />
                    </td>
                    <td>
                      <CollegeThumbnail
                        src={college.logoUrl}
                        alt={college.name}
                        className="cm-table-thumb"
                      />
                    </td>
                    <td>
                      <div className="cm-college-name-cell">
                        <span className="cm-college-name">{college.name}</span>
                        {college.isDemo && (
                          <span className="cm-demo-chip">Demo data</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <span className="cm-short-name">{college.shortName || '—'}</span>
                    </td>
                    <td>{college.location}</td>
                    <td>
                      <span className="cm-country-cell">
                        <CountryIcon country={college.country} />
                        <span>{college.country}</span>
                      </span>
                    </td>
                    <td>
                      <span className="cm-courses-count">
                        {college.courseCount} {college.courseCount === 1 ? 'Course' : 'Courses'}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`cm-status-pill ${
                          college.status === 'active'
                            ? 'cm-status-pill-active'
                            : 'cm-status-pill-inactive'
                        }`}
                      >
                        <span className="cm-status-dot-inline" />
                        {college.status === 'active' ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="cm-col-actions" onClick={(event) => event.stopPropagation()}>
                      <div className="cm-action-group">
                        <button
                          type="button"
                          className="cm-btn-view"
                          onClick={() => void openDetails(college)}
                        >
                          View
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            className="cm-btn-edit"
                            onClick={() => void openEdit(college)}
                          >
                            Edit
                          </button>
                        )}
                        {canManage && (
                          <div className="sm-menu-anchor">
                            <button
                              type="button"
                              className="sm-dots-btn"
                              aria-label={`More actions for ${college.name}`}
                              aria-expanded={isMenuOpen}
                              onClick={(event) => {
                                event.stopPropagation()
                                setOpenMenuId(isMenuOpen ? null : college.id)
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
                                  onClick={() => void openDetails(college)}
                                >
                                  <Landmark size={14} /> View Details
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="sm-dropdown-item"
                                  onClick={() => void openEdit(college)}
                                >
                                  <Edit3 size={14} /> Edit College
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="sm-dropdown-item"
                                  onClick={() => void toggleStatus(college)}
                                >
                                  {college.status === 'active' ? (
                                    <>
                                      <PauseCircle size={14} /> Deactivate College
                                    </>
                                  ) : (
                                    <>
                                      <CheckCircle2 size={14} /> Activate College
                                    </>
                                  )}
                                </button>
                                <div className="sm-dropdown-divider" />
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="sm-dropdown-item sm-dropdown-danger"
                                  onClick={() => {
                                    setOpenMenuId(null)
                                    setDeleteTarget(college)
                                  }}
                                >
                                  <Trash2 size={14} /> Delete College
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          {!filteredColleges.length && !loading && (
            <div className="cm-empty-wrap">
              <EmptyPanel
                title={hasActiveFilters ? 'No matching colleges found' : 'No colleges in the catalogue'}
                detail={
                  hasActiveFilters
                    ? 'No colleges match your current search or filter criteria. Reset filters to view the full catalogue.'
                    : 'Your college catalogue is empty. Add a new college or restore the initial demo catalogue.'
                }
              />
              <div className="cm-empty-actions">
                {hasActiveFilters ? (
                  <button type="button" className="sm-btn sm-btn-outline" onClick={resetFilters}>
                    <RotateCcw size={14} /> Reset Filters
                  </button>
                ) : (
                  <>
                    {canManage && (
                      <button
                        type="button"
                        className="sm-btn sm-btn-primary"
                        onClick={() => {
                          setEditingCollege(null)
                          setFormMode('add')
                        }}
                      >
                        <Plus size={14} /> Add College
                      </button>
                    )}
                    {!apiMode && (
                      <button
                        type="button"
                        className="sm-btn sm-btn-outline"
                        onClick={() => setShowResetModal(true)}
                      >
                        <RotateCcw size={14} /> Restore Demo Data
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer with Result Count & Pagination */}
        <div className="cm-table-footer">
          <span className="sm-footer-meta">
            Showing {startRow}–{endRow} of {filteredColleges.length} college{filteredColleges.length === 1 ? '' : 's'}
          </span>
          <div className="cm-pagination" aria-label="Pagination">
            <button
              type="button"
              className="cm-page-btn"
              aria-label="Previous page"
              disabled={safePageIndex === 0}
              onClick={() => setPageIndex((prev) => Math.max(0, prev - 1))}
            >
              <ChevronLeft size={14} />
            </button>
            {Array.from({ length: totalPages }, (_, index) => (
              <button
                key={index}
                type="button"
                className={`cm-page-btn ${safePageIndex === index ? 'cm-page-btn-active' : ''}`}
                aria-current={safePageIndex === index ? 'page' : undefined}
                onClick={() => setPageIndex(index)}
              >
                {index + 1}
              </button>
            ))}
            <button
              type="button"
              className="cm-page-btn"
              aria-label="Next page"
              disabled={safePageIndex + 1 >= totalPages}
              onClick={() => setPageIndex((prev) => Math.min(totalPages - 1, prev + 1))}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </section>

      {/* Right-side College Details Panel */}
      {selectedCollege && (
        <CollegeDetailsPanel
          college={selectedCollege}
          loading={detailLoading}
          apiMode={apiMode}
          canManage={canManage}
          isCompared={compareIds.includes(selectedCollege.id)}
          onToggleCompare={() => toggleCompare(selectedCollege.id)}
          onClose={() => setSelectedCollege(null)}
          hasOuterModalOpen={Boolean(formMode || deleteTarget || showCompareModal)}
          onEdit={() => void openEdit(selectedCollege)}
          onDelete={() => setDeleteTarget(selectedCollege)}
          onToggleStatus={() => void toggleStatus(selectedCollege)}
          onReloadDetail={async () => {
            await loadColleges()
            await openDetails(selectedCollege)
          }}
          onCollegeUpdated={(updated) => {
            setSelectedCollege(updated)
            void loadColleges()
          }}
          onError={setError}
          onToast={showToast}
        />
      )}

      {/* Side-by-Side College Comparison Modal */}
      {showCompareModal && (
        <CompareCollegesModal
          allColleges={colleges}
          comparedColleges={comparedColleges}
          onToggleCompare={toggleCompare}
          onClose={() => setShowCompareModal(false)}
        />
      )}

      {/* Add / Edit College Modal */}
      {formMode && (
        <CollegeFormModal
          mode={formMode}
          apiMode={apiMode}
          existingColleges={colleges}
          initialCollege={formMode === 'edit' ? editingCollege : null}
          onClose={() => {
            setFormMode(null)
            setEditingCollege(null)
          }}
          onSaved={async (savedCollege) => {
            const wasEdit = formMode === 'edit'
            setFormMode(null)
            setEditingCollege(null)
            await loadColleges()
            if (selectedCollege && savedCollege && selectedCollege.id === savedCollege.id) {
              setSelectedCollege(savedCollege)
            }
            showToast(
              wasEdit
                ? 'College details updated and saved.'
                : 'New college added to the catalogue.',
            )
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <DeleteCollegeModal
          college={deleteTarget}
          apiMode={apiMode}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void confirmDelete(deleteTarget)}
        />
      )}

      {/* Reset Mock Data Confirmation Modal */}
      {showResetModal && !apiMode && (
        <Dialog
          title="Restore Sample Demo Catalogue"
          subtitle="Reset local college records back to the 5 initial demo colleges."
          onClose={() => setShowResetModal(false)}
        >
          <div className="sm-danger-banner">
            <AlertTriangle size={18} />
            <div>
              <strong>Reset local mock colleges</strong>
              <p style={{ margin: '4px 0 0' }}>
                This will replace your current <strong>{colleges.length}</strong> local college record{colleges.length === 1 ? '' : 's'} with the 5 initial sample demo colleges.
              </p>
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="sm-btn sm-btn-outline" onClick={() => setShowResetModal(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="sm-btn sm-btn-danger"
              onClick={() => {
                localResetColleges()
                setShowResetModal(false)
                setSelectedCollege(null)
                resetFilters()
                void loadColleges()
                showToast('Demo college catalogue restored to the 5 initial sample colleges.')
              }}
            >
              <RotateCcw size={14} /> Restore Demo Catalogue
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

function CollegeDetailsPanel({
  college,
  loading,
  apiMode,
  canManage,
  isCompared,
  onToggleCompare,
  onClose,
  hasOuterModalOpen = false,
  onEdit,
  onDelete,
  onToggleStatus,
  onReloadDetail,
  onCollegeUpdated,
  onError,
  onToast,
}: {
  college: CollegeView
  loading: boolean
  apiMode: boolean
  canManage: boolean
  isCompared: boolean
  onToggleCompare: () => void
  onClose: () => void
  hasOuterModalOpen?: boolean
  onEdit: () => void
  onDelete: () => void
  onToggleStatus: () => void
  onReloadDetail: () => void
  onCollegeUpdated: (updated: CollegeView) => void
  onError: (msg: string) => void
  onToast: (msg: string) => void
}) {
  const [activeImageIdx, setActiveImageIdx] = useState(0)
  const [courseModalState, setCourseModalState] = useState<
    | { mode: 'add'; course: null }
    | { mode: 'edit'; course: CollegeView['courses'][number] }
    | null
  >(null)

  const gallery = useMemo(
    () => (college.galleryImages.length > 0 ? college.galleryImages : [resolveCollegeImage(college.logoUrl)]),
    [college.galleryImages, college.logoUrl],
  )
  const activeHeroImage = gallery[Math.min(activeImageIdx, gallery.length - 1)] ?? resolveCollegeImage(college.logoUrl)

  useEffect(() => {
    setActiveImageIdx(0)
    setCourseModalState(null)
  }, [college.id])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !courseModalState && !hasOuterModalOpen) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, courseModalState, hasOuterModalOpen])

  async function handleDeleteCourse(course: CollegeView['courses'][number]) {
    if (!window.confirm(`Delete course "${course.name}" from ${college.name}?`)) return
    try {
      if (!apiMode) {
        const updated = mapLocalToView(localDeleteCourse(college.id, course.id))
        onCollegeUpdated(updated)
      } else {
        await apiRequest(`/v1/colleges/${college.id}/courses/${course.id}`, { method: 'DELETE' })
        onReloadDetail()
      }
      onToast(`Deleted course "${course.name}".`)
    } catch (err) {
      onError(errorMessage(err))
    }
  }

  const validWebsite = safeExternalUrl(college.website)

  return (
    <div
      className="cm-drawer-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <aside className="cm-drawer" role="dialog" aria-modal="true" aria-label={`College Details - ${college.name}`}>
        <div className="cm-drawer-head">
          <h2>College Details</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className={`sm-btn sm-btn-sm ${isCompared ? 'sm-btn-primary' : 'sm-btn-outline'}`}
              onClick={onToggleCompare}
            >
              <Scale size={13} /> {isCompared ? 'In Comparison' : 'Compare'}
            </button>
            <button
              type="button"
              className="cm-drawer-close"
              aria-label="Close College Details"
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="cm-drawer-body">
          {loading && <Loading label="Loading college details…" />}

          {/* A. College Overview & Campus Gallery */}
          <section className="cm-detail-hero">
            <div className="cm-hero-image-wrap">
              <CollegeThumbnail
                src={activeHeroImage}
                alt={college.name}
                className="cm-hero-image"
              />
              <span
                className={`cm-hero-status ${
                  college.status === 'active'
                    ? 'cm-status-pill-active'
                    : 'cm-status-pill-inactive'
                }`}
              >
                <span className="cm-status-dot-inline" />
                {college.status === 'active' ? 'Active' : 'Inactive'}
              </span>
              {college.isDemo && (
                <span className="cm-hero-demo-tag">Demo Data · Unverified Sample</span>
              )}
            </div>

            {gallery.length > 1 && (
              <div className="cm-gallery-strip" aria-label="Campus photo gallery">
                {gallery.map((imgUrl, idx) => (
                  <button
                    key={`${imgUrl}-${idx}`}
                    type="button"
                    className={`cm-gallery-thumb-btn ${idx === activeImageIdx ? 'active' : ''}`}
                    aria-label={`View campus photo ${idx + 1}`}
                    onClick={() => setActiveImageIdx(idx)}
                  >
                    <CollegeThumbnail src={imgUrl} alt={`${college.name} campus ${idx + 1}`} className="cm-gallery-thumb-img" />
                  </button>
                ))}
              </div>
            )}

            <div className="cm-overview-head">
              <div>
                <h3 className="cm-detail-name">{college.name}</h3>
                <div className="cm-detail-short">
                  <Building2 size={14} aria-hidden="true" />
                  <span>{college.shortName || 'No short name'}</span>
                </div>
              </div>
              {canManage && (
                <button
                  type="button"
                  className="sm-btn sm-btn-outline sm-btn-sm"
                  onClick={onToggleStatus}
                >
                  {college.status === 'active' ? 'Deactivate' : 'Activate'}
                </button>
              )}
            </div>

            <p className="cm-detail-desc">
              {college.description || 'No description provided (Demo placeholder).'}
            </p>
          </section>

          {/* B. Location Details */}
          <section className="cm-detail-section">
            <h4>Location Details</h4>
            <dl className="cm-detail-kv">
              <dt><Globe size={14} /> Country</dt>
              <dd>{college.country || 'Not specified'}</dd>
              <dt><MapPin size={14} /> State</dt>
              <dd>{college.state || 'Not specified'}</dd>
              <dt><MapPin size={14} /> City</dt>
              <dd>{college.city || 'Not specified'}</dd>
              <dt><Building2 size={14} /> Full Address</dt>
              <dd>{college.address || college.location || 'Not specified'}</dd>
            </dl>
          </section>

          {/* C. Contact Details */}
          <section className="cm-detail-section">
            <h4>Contact Details</h4>
            <dl className="cm-detail-kv">
              <dt><User size={14} /> Contact Person</dt>
              <dd>{college.contactPerson || 'Admissions Desk (Demo)'}</dd>
              <dt><Phone size={14} /> Phone</dt>
              <dd>{college.contactPhone || 'Not provided'}</dd>
              <dt><Mail size={14} /> Email</dt>
              <dd>{college.contactEmail || 'Not provided'}</dd>
              <dt><Globe size={14} /> Official Website</dt>
              <dd>
                {validWebsite ? (
                  <a
                    href={validWebsite}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cm-external-link"
                  >
                    <span>{college.website}</span>
                    <ExternalLink size={12} />
                  </a>
                ) : (
                  college.website || 'Not provided'
                )}
              </dd>
            </dl>
          </section>

          {/* C2. Counselling Automation & Campus Details */}
          <section className="cm-detail-section" data-testid="college-extended-details">
            <h4>Counselling &amp; Campus Details</h4>
            <dl className="cm-detail-kv">
              <dt><Phone size={14} /> Caller ID (outbound)</dt>
              <dd>{college.callerIdentity || 'Not configured'}</dd>
              <dt><Building2 size={14} /> Hostel Details</dt>
              <dd>{college.hostelDetails || 'Not recorded'}</dd>
            </dl>
            <div style={{ marginTop: 8 }}>
              <strong style={{ fontSize: 13 }}>Placements</strong>
              {Object.keys(college.placements ?? {}).length === 0 ? (
                <p className="cm-muted-note">No placement highlights recorded.</p>
              ) : (
                <dl className="cm-detail-kv">
                  {Object.entries(college.placements).map(([label, value]) => (
                    <Fragment key={label}>
                      <dt>{label}</dt>
                      <dd>{formatPlacementValue(value)}</dd>
                    </Fragment>
                  ))}
                </dl>
              )}
            </div>
          </section>

          {/* D. Courses Offered & Course Management */}
          <section className="cm-detail-section">
            <div className="cm-section-title-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h4>Courses Offered</h4>
                <span className="cm-count-tag">{college.courses.length}</span>
              </div>
              {canManage && (
                <button
                  type="button"
                  className="sm-btn sm-btn-outline sm-btn-sm"
                  onClick={() => setCourseModalState({ mode: 'add', course: null })}
                >
                  <Plus size={13} /> Add Course
                </button>
              )}
            </div>

            {college.courses.length === 0 ? (
              <p className="cm-muted-note">No courses recorded for this college yet.</p>
            ) : (
              <>
                <div className="cm-course-pills">
                  {college.courses.map((course) => (
                    <span key={course.id} className="cm-course-pill">{course.name}</span>
                  ))}
                </div>
                <div className="cm-course-list">
                  {college.courses.map((course) => (
                    <div key={course.id} className="cm-course-item">
                      <div className="cm-course-item-head">
                        <strong>{course.name}</strong>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          {course.fees && <span className="cm-course-fee">{course.fees}</span>}
                          {canManage && (
                            <>
                              <button
                                type="button"
                                className="sm-link-btn"
                                aria-label={`Edit ${course.name}`}
                                onClick={() => setCourseModalState({ mode: 'edit', course })}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="sm-link-btn cm-link-danger"
                                aria-label={`Delete ${course.name}`}
                                onClick={() => void handleDeleteCourse(course)}
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="cm-course-meta">
                        <span><GraduationCap size={12} /> {course.degree || 'Degree'}</span>
                        <span>· {course.duration || 'Duration pending'}</span>
                      </div>
                      <div className="cm-course-elig">
                        <strong>Eligibility:</strong> {course.eligibility || 'Check admission criteria (Demo)'}
                      </div>
                      {course.entranceExam && (
                        <div className="cm-course-elig">
                          <strong>Entrance Exam:</strong> {course.entranceExam}
                        </div>
                      )}
                      <div className="cm-course-elig">
                        <strong>Admission Requirements:</strong> {course.admissionRequirements || college.admissionProcess || 'Submit academic transcripts and ID proof.'}
                      </div>
                      {(course.hostelFeePaise != null || course.transportFeePaise != null || course.otherFeePaise != null) && (
                        <div className="cm-course-elig">
                          <strong>Additional Fees:</strong>{' '}
                          {[
                            course.hostelFeePaise != null ? `Hostel ${formatMoney(course.hostelFeePaise)}` : null,
                            course.transportFeePaise != null ? `Transport ${formatMoney(course.transportFeePaise)}` : null,
                            course.otherFeePaise != null ? `Other ${formatMoney(course.otherFeePaise)}` : null,
                          ].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      {course.scholarshipDetails && (
                        <div className="cm-course-elig">
                          <strong>Scholarship:</strong> {course.scholarshipDetails}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          {/* E. Eligibility Details */}
          <section className="cm-detail-section">
            <h4>Eligibility Details</h4>
            <ul className="cm-eligibility-list">
              <li>
                <CheckCircle2 size={15} className="cm-check-icon" />
                <div>
                  <strong>Qualification Requirements</strong>
                  <span>{college.eligibilityQualification || 'Not specified (Demo placeholder)'}</span>
                </div>
              </li>
              <li>
                <CheckCircle2 size={15} className="cm-check-icon" />
                <div>
                  <strong>Minimum Marks</strong>
                  <span>{college.eligibilityMinMarks || 'Not specified (Demo placeholder)'}</span>
                </div>
              </li>
              <li>
                <CheckCircle2 size={15} className="cm-check-icon" />
                <div>
                  <strong>Entrance Examination</strong>
                  <span>{college.eligibilityEntranceExam || 'Not specified (Demo placeholder)'}</span>
                </div>
              </li>
            </ul>
            <p className="cm-demo-disclaimer">
              {college.isDemo
                ? 'Demo content: verify official eligibility criteria with the institution before counselling.'
                : 'Verify updated eligibility requirements with the institution.'}
            </p>
          </section>

          {/* F. Admission Information */}
          <section className="cm-detail-section">
            <h4>Admission Information</h4>
            <div className="cm-admission-box">
              <div className="cm-admission-row">
                <CalendarDays size={15} className="cm-admission-icon" />
                <div>
                  <strong>Admission Process</strong>
                  <p>{college.admissionProcess || 'Apply online through official website (Demo placeholder).'}</p>
                </div>
              </div>
              <div className="cm-admission-item">
                <strong>Application Instructions</strong>
                <p>{college.applicationInstructions || 'Submit transcripts and identification documents (Demo placeholder).'}</p>
              </div>
              <div className="cm-admission-item">
                <strong>Admission Contact</strong>
                <p>{college.admissionContact || college.contactEmail || college.contactPhone || 'Admissions Desk'}</p>
              </div>
            </div>
          </section>

          {/* Preserve existing Campaigns view in Real API Mode */}
          {apiMode && (
            <section className="cm-detail-section">
              <div className="cm-section-title-row">
                <h4>Campaigns</h4>
                <span className="cm-count-tag">{college.campaigns.length}</span>
              </div>
              {canManage && (
                <ApiQuickCampaignForm
                  collegeId={college.id}
                  onSaved={() => {
                    onReloadDetail()
                    onToast('Campaign created as active.')
                  }}
                  onError={onError}
                />
              )}
              {college.campaigns.length === 0 ? (
                <p className="cm-muted-note">No campaigns linked to this college.</p>
              ) : (
                <div className="cm-course-list">
                  {college.campaigns.map((camp) => (
                    <div key={camp.id} className="cm-course-item">
                      <div className="cm-course-item-head">
                        <strong>{camp.name}</strong>
                        <Badge value={camp.status} />
                      </div>
                      <div className="cm-course-meta">
                        {[camp.startDate, camp.endDate].filter(Boolean).join(' → ') || 'No dates set'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>

        <div className="cm-drawer-footer">
          {canManage && (
            <button type="button" className="sm-btn sm-btn-primary cm-footer-edit" onClick={onEdit}>
              <Edit3 size={15} />
              <span>Edit College</span>
            </button>
          )}
          {canManage && (
            <button type="button" className="sm-btn sm-btn-danger-outline cm-footer-delete" onClick={onDelete}>
              <Trash2 size={15} />
              <span>Delete College</span>
            </button>
          )}
          <button type="button" className="sm-btn sm-btn-outline" onClick={onClose}>
            Close
          </button>
        </div>
      </aside>

      {courseModalState && (
        <CourseEditorModal
          mode={courseModalState.mode}
          collegeId={college.id}
          collegeName={college.name}
          apiMode={apiMode}
          initialCourse={courseModalState.course}
          onClose={() => setCourseModalState(null)}
          onSaved={(updatedCollege) => {
            setCourseModalState(null)
            if (updatedCollege) {
              onCollegeUpdated(updatedCollege)
            } else {
              onReloadDetail()
            }
            onToast(courseModalState.mode === 'edit' ? 'Course updated and saved.' : 'Course added to college.')
          }}
        />
      )}
    </div>
  )
}

function ApiQuickCampaignForm({
  collegeId,
  onSaved,
  onError,
}: {
  collegeId: string
  onSaved: () => void
  onError: (message: string) => void
}) {
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit() {
    setSaving(true)
    try {
      await apiRequest('/v1/campaigns', {
        method: 'POST',
        body: JSON.stringify({ collegeId, name, status: 'active' }),
      })
      setName('')
      onSaved()
    } catch (err) {
      onError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="inline-form" style={{ marginBottom: 10 }}>
      <input
        aria-label="New campaign name"
        placeholder="Campaign name"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <button
        type="button"
        className="sm-btn sm-btn-outline sm-btn-sm"
        disabled={saving || name.trim().length < 2}
        onClick={() => void submit()}
      >
        <Plus size={13} /> Create campaign
      </button>
    </div>
  )
}

function courseBaseName(course: { name: string; specialization?: string }): string {
  const spec = course.specialization?.trim()
  if (spec && course.name.endsWith(` · ${spec}`)) {
    return course.name.slice(0, -(spec.length + 3))
  }
  return course.name
}

function CollegeFormModal({
  mode,
  apiMode,
  existingColleges,
  initialCollege,
  onClose,
  onSaved,
}: {
  mode: 'add' | 'edit'
  apiMode: boolean
  existingColleges: CollegeView[]
  initialCollege: CollegeView | null
  onClose: () => void
  onSaved: (saved: CollegeView | null) => void | Promise<void>
}) {
  const [name, setName] = useState(initialCollege?.name ?? '')
  const [shortName, setShortName] = useState(initialCollege?.shortName === '—' ? '' : (initialCollege?.shortName ?? ''))
  const [description, setDescription] = useState(initialCollege?.description ?? '')
  const [logoUrl, setLogoUrl] = useState(initialCollege?.logoUrl || CAMPUS_IMAGE_PRESETS[0].url)
  const [galleryImages, setGalleryImages] = useState<string[]>(() => (
    initialCollege?.galleryImages && initialCollege.galleryImages.length > 0
      ? initialCollege.galleryImages
      : [CAMPUS_IMAGE_PRESETS[0].url, DEFAULT_CAMPUS_IMAGE]
  ))
  const [newGalleryUrl, setNewGalleryUrl] = useState('')
  const matchedPreset = CAMPUS_IMAGE_PRESETS.find((preset) => preset.url === logoUrl)
  const customImageInputValue = matchedPreset ? '' : logoUrl

  const [country, setCountry] = useState(
    initialCollege?.country && initialCollege.country !== 'Not specified'
      ? initialCollege.country
      : 'India',
  )
  const [stateValue, setStateValue] = useState(initialCollege?.state ?? '')
  const [city, setCity] = useState(initialCollege?.city ?? '')
  const [address, setAddress] = useState(initialCollege?.address ?? '')

  const [contactPerson, setContactPerson] = useState(initialCollege?.contactPerson ?? '')
  const [contactPhone, setContactPhone] = useState(initialCollege?.contactPhone ?? '')
  const [contactEmail, setContactEmail] = useState(initialCollege?.contactEmail ?? '')
  const [website, setWebsite] = useState(initialCollege?.website ?? '')
  const [callerIdentity, setCallerIdentity] = useState(initialCollege?.callerIdentity ?? '')
  const [placementsText, setPlacementsText] = useState(() => stringifyPlacements(initialCollege?.placements))
  const [hostelDetails, setHostelDetails] = useState(initialCollege?.hostelDetails ?? '')

  const [courses, setCourses] = useState<CourseDraft[]>(() => {
    if (initialCollege && initialCollege.courses.length > 0) {
      return initialCollege.courses.map((c) => ({
        id: c.id,
        name: courseBaseName(c),
        specialization: c.specialization ?? '',
        degree: c.degree === '—' ? '' : c.degree,
        duration: c.duration === '—' ? '' : c.duration,
        eligibility: c.eligibility === 'Not recorded' ? '' : c.eligibility,
        fees: c.fees === 'Not recorded' ? '' : c.fees,
        hostelFees: paiseToRupeeInput(c.hostelFeePaise),
        transportFees: paiseToRupeeInput(c.transportFeePaise),
        otherFees: paiseToRupeeInput(c.otherFeePaise),
        scholarshipDetails: c.scholarshipDetails ?? '',
        entranceExam: c.entranceExam ?? '',
        admissionRequirements: c.admissionRequirements ?? '',
      }))
    }
    return [{ ...EMPTY_COURSE_DRAFT }]
  })

  const [eligibilityQualification, setEligibilityQualification] = useState(
    initialCollege?.eligibilityQualification ?? '',
  )
  const [eligibilityMinMarks, setEligibilityMinMarks] = useState(
    initialCollege?.eligibilityMinMarks ?? '',
  )
  const [eligibilityEntranceExam, setEligibilityEntranceExam] = useState(
    initialCollege?.eligibilityEntranceExam ?? '',
  )

  const [admissionProcess, setAdmissionProcess] = useState(initialCollege?.admissionProcess ?? '')
  const [applicationInstructions, setApplicationInstructions] = useState(
    initialCollege?.applicationInstructions ?? '',
  )
  const [admissionContact, setAdmissionContact] = useState(initialCollege?.admissionContact ?? '')
  const [status, setStatus] = useState<CollegeStatus>(initialCollege?.status ?? 'active')

  const [errors, setErrors] = useState<FormErrors>({})
  const [saving, setSaving] = useState(false)

  function updateCourse(index: number, field: keyof CourseDraft, value: string) {
    setCourses((prev) => prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row)))
  }

  function addCourseRow() {
    setCourses((prev) => [...prev, { ...EMPTY_COURSE_DRAFT }])
  }

  function removeCourseRow(index: number) {
    setCourses((prev) => (prev.length <= 1 ? [{ ...EMPTY_COURSE_DRAFT }] : prev.filter((_, idx) => idx !== index)))
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (saving) return

    const placements = parsePlacementsText(placementsText)
    if (!placements.ok) {
      setErrors({ placements: placements.error, summary: 'Placements must be a valid JSON object.' })
      return
    }

    const payload: CollegeInputPayload = {
      name,
      shortName,
      description,
      logoUrl,
      galleryImages: Array.from(new Set([logoUrl, ...galleryImages].filter(Boolean))),
      country,
      state: stateValue,
      city,
      address,
      contactPerson,
      contactPhone,
      contactEmail,
      website,
      callerIdentity: callerIdentity.trim(),
      placements: placements.value,
      hostelDetails: hostelDetails.trim(),
      courses: courses.map((c) => ({
        id: c.id,
        name: c.name,
        specialization: c.specialization.trim() || undefined,
        degree: c.degree,
        duration: c.duration,
        eligibility: c.eligibility,
        fees: c.fees,
        hostelFeePaise: parseRupeeAmountToPaise(c.hostelFees),
        transportFeePaise: parseRupeeAmountToPaise(c.transportFees),
        otherFeePaise: parseRupeeAmountToPaise(c.otherFees),
        scholarshipDetails: c.scholarshipDetails.trim() || undefined,
        entranceExam: c.entranceExam,
        admissionRequirements: c.admissionRequirements,
      })),
      eligibilityQualification,
      eligibilityMinMarks,
      eligibilityEntranceExam,
      admissionProcess,
      applicationInstructions,
      admissionContact,
      status,
    }

    const validationErrors = validateCollegeDraft(
      payload,
      courses,
      apiMode,
      existingColleges,
      initialCollege?.id,
    )
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors)
      return
    }

    setSaving(true)
    setErrors({})
    try {
      if (!apiMode) {
        const record = mode === 'edit' && initialCollege
          ? localUpdateCollege(initialCollege.id, payload)
          : localCreateCollege(payload)
        await onSaved(mapLocalToView(record))
        return
      }

      if (mode === 'edit' && initialCollege) {
        await apiRequest(`/v1/colleges/${initialCollege.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            shortName: shortName.trim() || undefined,
            logoUrl: safeExternalUrl(logoUrl) ?? '',
            website: website.trim() || '',
            address: address.trim() || undefined,
            city: city.trim() || undefined,
            state: stateValue.trim() || undefined,
            contactEmail: contactEmail.trim() || '',
            contactPhone: contactPhone.trim() || undefined,
            description: description.trim() || undefined,
            status: status === 'active' ? 'active' : 'archived',
            callerIdentity: callerIdentity.trim(),
            placements: placements.value,
            hostelDetails: hostelDetails.trim(),
          }),
        })
        await onSaved(null)
      } else {
        const created = await apiRequest<{ college: ApiCollegeRow }>('/v1/colleges', {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            shortName: shortName.trim() || undefined,
            logoUrl: safeExternalUrl(logoUrl) ?? undefined,
            website: website.trim() || undefined,
            address: address.trim() || undefined,
            city: city.trim() || undefined,
            state: stateValue.trim() || undefined,
            contactEmail: contactEmail.trim() || undefined,
            contactPhone: contactPhone.trim() || undefined,
            description: description.trim() || undefined,
            status: status === 'active' ? 'active' : 'archived',
            callerIdentity: callerIdentity.trim() || undefined,
            placements: placements.value,
            hostelDetails: hostelDetails.trim() || undefined,
          }),
        })
        for (const course of courses) {
          if (!course.name.trim()) continue
          const durationNum = Number.parseFloat(course.duration)
          const numericFee = parseRupeeAmountToPaise(course.fees)
          await apiRequest(`/v1/colleges/${created.college.id}/courses`, {
            method: 'POST',
            body: JSON.stringify({
              name: course.name.trim(),
              specialization: course.specialization.trim() || undefined,
              degreeLevel: course.degree.trim() || undefined,
              durationYears: Number.isFinite(durationNum) && durationNum >= 0 && durationNum <= 10 ? durationNum : undefined,
              eligibility: course.eligibility.trim() || undefined,
              entranceExam: course.entranceExam.trim() || undefined,
              admissionProcess: admissionProcess.trim() || undefined,
              tuitionFeePaise: numericFee && numericFee > 0 ? numericFee : undefined,
              hostelFeePaise: parseRupeeAmountToPaise(course.hostelFees),
              transportFeePaise: parseRupeeAmountToPaise(course.transportFees),
              otherFeePaise: parseRupeeAmountToPaise(course.otherFees),
              scholarshipDetails: course.scholarshipDetails.trim() || undefined,
            }),
          })
        }
        await onSaved(null)
      }
    } catch (saveError) {
      setErrors({ summary: errorMessage(saveError) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      wide
      title={mode === 'edit' ? `Edit College — ${initialCollege?.name ?? ''}` : 'Add College'}
      subtitle={
        mode === 'edit'
          ? 'Update college details, courses, contact info and admission instructions.'
          : 'Enter college details, location, contacts, courses and admission info.'
      }
      onClose={onClose}
    >
      <form className="cm-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        {errors.summary && <ErrorNotice message={errors.summary} />}

        {/* 1. College Details */}
        <fieldset className="cm-fieldset">
          <legend>College Details</legend>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="college-form-name">College Name *</label>
              <input
                id="college-form-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Vilasat Institute of Technology"
                aria-invalid={Boolean(errors.name)}
              />
              {errors.name && <span className="cm-field-error">{errors.name}</span>}
            </div>
            <div className="field">
              <label htmlFor="college-form-short">Short Name</label>
              <input
                id="college-form-short"
                value={shortName}
                onChange={(e) => setShortName(e.target.value)}
                placeholder="e.g. VIT Hyd"
              />
              {errors.shortName && <span className="cm-field-error">{errors.shortName}</span>}
            </div>
            <div className="field full">
              <label htmlFor="college-form-desc">Description</label>
              <textarea
                id="college-form-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief overview of the institution and programs offered..."
              />
            </div>
            <div className="field full">
              <label htmlFor="college-form-image">College Image (URL or preset campus selection)</label>
              <div className="cm-image-picker-row">
                <CollegeThumbnail
                  src={logoUrl}
                  alt="College image preview"
                  className="cm-image-preview"
                />
                <div className="cm-image-inputs">
                  <input
                    id="college-form-image"
                    value={customImageInputValue}
                    onChange={(e) => {
                      const val = e.target.value
                      setLogoUrl(val.trim() ? val : CAMPUS_IMAGE_PRESETS[0].url)
                    }}
                    placeholder={
                      matchedPreset
                        ? `Using preset: ${matchedPreset.label} (or paste custom URL)`
                        : 'https://example.com/campus.jpg'
                    }
                    aria-invalid={Boolean(errors.logoUrl)}
                  />
                  <div className="cm-preset-row">
                    {CAMPUS_IMAGE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className={`cm-preset-chip ${logoUrl === preset.url ? 'active' : ''}`}
                        onClick={() => setLogoUrl(preset.url)}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {errors.logoUrl && <span className="cm-field-error">{errors.logoUrl}</span>}
            </div>
            <div className="field full">
              <label htmlFor="college-form-gallery-add">Campus Gallery Images (multiple photos)</label>
              <div className="cm-gallery-editor">
                <div className="cm-gallery-strip">
                  {galleryImages.map((img, idx) => (
                    <div key={`${img}-${idx}`} className="cm-gallery-edit-item">
                      <CollegeThumbnail src={img} alt={`Gallery ${idx + 1}`} className="cm-gallery-thumb-img" />
                      {galleryImages.length > 1 && (
                        <button
                          type="button"
                          className="cm-gallery-remove"
                          aria-label={`Remove gallery image ${idx + 1}`}
                          onClick={() => setGalleryImages((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="inline-form">
                  <input
                    id="college-form-gallery-add"
                    value={newGalleryUrl}
                    onChange={(e) => setNewGalleryUrl(e.target.value)}
                    placeholder="Paste campus image URL (https://...) or click preset below"
                  />
                  <button
                    type="button"
                    className="sm-btn sm-btn-outline sm-btn-sm"
                    onClick={() => {
                      const clean = newGalleryUrl.trim()
                      if (!clean) return
                      setGalleryImages((prev) => Array.from(new Set([...prev, clean])))
                      setNewGalleryUrl('')
                    }}
                  >
                    <Plus size={13} /> Add Photo
                  </button>
                </div>
                <div className="cm-preset-row">
                  {CAMPUS_IMAGE_PRESETS.map((preset) => {
                    const included = galleryImages.includes(preset.url)
                    return (
                      <button
                        key={`gal-${preset.id}`}
                        type="button"
                        className={`cm-preset-chip ${included ? 'active' : ''}`}
                        onClick={() => {
                          setGalleryImages((prev) => (
                            included
                              ? (prev.length > 1 ? prev.filter((u) => u !== preset.url) : prev)
                              : [...prev, preset.url]
                          ))
                        }}
                      >
                        {included ? '✓ ' : '+ '}{preset.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>
        </fieldset>

        {/* 2. Location */}
        <fieldset className="cm-fieldset">
          <legend>Location</legend>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="college-form-country">Country</label>
              <input
                id="college-form-country"
                list="college-country-options"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="India"
              />
              <datalist id="college-country-options">
                {COUNTRY_SUGGESTIONS.map((item) => <option key={item} value={item} />)}
              </datalist>
            </div>
            <div className="field">
              <label htmlFor="college-form-state">State</label>
              <input
                id="college-form-state"
                value={stateValue}
                onChange={(e) => setStateValue(e.target.value)}
                placeholder="e.g. Telangana"
              />
            </div>
            <div className="field">
              <label htmlFor="college-form-city">City</label>
              <input
                id="college-form-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Hyderabad"
              />
            </div>
            <div className="field">
              <label htmlFor="college-form-address">Full Address</label>
              <input
                id="college-form-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Campus street address, landmark, postal code"
              />
            </div>
          </div>
        </fieldset>

        {/* 3. Contact Information */}
        <fieldset className="cm-fieldset">
          <legend>Contact Information</legend>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="college-form-contact-person">Contact Person</label>
              <input
                id="college-form-contact-person"
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                placeholder="e.g. Admissions Officer"
              />
            </div>
            <div className="field">
              <label htmlFor="college-form-phone">Phone Number</label>
              <input
                id="college-form-phone"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+91 98765 43210"
                aria-invalid={Boolean(errors.contactPhone)}
              />
              {errors.contactPhone && <span className="cm-field-error">{errors.contactPhone}</span>}
            </div>
            <div className="field">
              <label htmlFor="college-form-email">Email</label>
              <input
                id="college-form-email"
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="admissions@college.edu"
                aria-invalid={Boolean(errors.contactEmail)}
              />
              {errors.contactEmail && <span className="cm-field-error">{errors.contactEmail}</span>}
            </div>
            <div className="field">
              <label htmlFor="college-form-website">Official Website</label>
              <input
                id="college-form-website"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://college.edu"
                aria-invalid={Boolean(errors.website)}
              />
              {errors.website && <span className="cm-field-error">{errors.website}</span>}
            </div>
          </div>
        </fieldset>

        <fieldset className="cm-fieldset" data-testid="college-automation-details-form">
          <legend>Counselling Automation &amp; Campus Details</legend>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="college-form-caller-identity">Approved Outbound Caller ID</label>
              <input
                id="college-form-caller-identity"
                value={callerIdentity}
                onChange={(e) => setCallerIdentity(e.target.value)}
                placeholder="e.g. +91 80 4000 1234 (Exotel ExoPhone)"
              />
              <span className="field-hint">Used as default caller ID for click-to-call when a campaign/college is linked.</span>
            </div>
            <div className="field full">
              <label htmlFor="college-form-placements">Placement Highlights (JSON object)</label>
              <textarea
                id="college-form-placements"
                rows={3}
                value={placementsText}
                onChange={(e) => setPlacementsText(e.target.value)}
                placeholder={'{\n  "highestPackage": "₹12 LPA",\n  "placementRate": "92%"\n}'}
                aria-invalid={Boolean(errors.placements)}
              />
              {errors.placements && <span className="cm-field-error">{errors.placements}</span>}
            </div>
            <div className="field full">
              <label htmlFor="college-form-hostel">Hostel Details</label>
              <textarea
                id="college-form-hostel"
                rows={2}
                value={hostelDetails}
                onChange={(e) => setHostelDetails(e.target.value)}
                placeholder="Hostel availability, fees, mess and room sharing details shared with students."
              />
            </div>
          </div>
        </fieldset>

        {/* 4. Academic Information */}
        <fieldset className="cm-fieldset">
          <div className="cm-fieldset-head">
            <legend>Academic Information &amp; Courses Offered</legend>
            <button type="button" className="sm-btn sm-btn-outline sm-btn-sm" onClick={addCourseRow}>
              <Plus size={13} /> Add Course
            </button>
          </div>
          {errors.courses && <span className="cm-field-error" style={{ marginBottom: 8, display: 'block' }}>{errors.courses}</span>}

          <div className="cm-courses-editor">
            {courses.map((course, idx) => (
              <div key={course.id ?? idx} className="cm-course-edit-row">
                <div className="cm-course-edit-head">
                  <strong>Course #{idx + 1}</strong>
                  <button
                    type="button"
                    className="sm-link-btn"
                    onClick={() => removeCourseRow(idx)}
                  >
                    Remove
                  </button>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor={`course-name-${idx}`}>Course Name</label>
                    <input
                      id={`course-name-${idx}`}
                      value={course.name}
                      onChange={(e) => updateCourse(idx, 'name', e.target.value)}
                      placeholder="e.g. B.Tech Computer Science"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`course-spec-${idx}`}>Specialization</label>
                    <input
                      id={`course-spec-${idx}`}
                      value={course.specialization}
                      onChange={(e) => updateCourse(idx, 'specialization', e.target.value)}
                      placeholder="e.g. AI & Machine Learning"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`course-degree-${idx}`}>Degree</label>
                    <input
                      id={`course-degree-${idx}`}
                      value={course.degree}
                      onChange={(e) => updateCourse(idx, 'degree', e.target.value)}
                      placeholder="e.g. B.Tech / MBA / MBBS"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`course-duration-${idx}`}>Duration</label>
                    <input
                      id={`course-duration-${idx}`}
                      value={course.duration}
                      onChange={(e) => updateCourse(idx, 'duration', e.target.value)}
                      placeholder="e.g. 4 Years"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`course-fees-${idx}`}>Tuition Fees (₹ per year)</label>
                    <input
                      id={`course-fees-${idx}`}
                      value={course.fees}
                      onChange={(e) => updateCourse(idx, 'fees', e.target.value)}
                      placeholder="e.g. 180000"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`course-hostel-fees-${idx}`}>Hostel Fees (₹)</label>
                    <input
                      id={`course-hostel-fees-${idx}`}
                      value={course.hostelFees}
                      onChange={(e) => updateCourse(idx, 'hostelFees', e.target.value)}
                      placeholder="e.g. 80000"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`course-transport-fees-${idx}`}>Transport Fees (₹)</label>
                    <input
                      id={`course-transport-fees-${idx}`}
                      value={course.transportFees}
                      onChange={(e) => updateCourse(idx, 'transportFees', e.target.value)}
                      placeholder="e.g. 20000"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`course-other-fees-${idx}`}>Other Fees (₹)</label>
                    <input
                      id={`course-other-fees-${idx}`}
                      value={course.otherFees}
                      onChange={(e) => updateCourse(idx, 'otherFees', e.target.value)}
                      placeholder="e.g. 5000"
                    />
                  </div>
                  <div className="field full">
                    <label htmlFor={`course-scholarship-${idx}`}>Scholarship Details</label>
                    <input
                      id={`course-scholarship-${idx}`}
                      value={course.scholarshipDetails}
                      onChange={(e) => updateCourse(idx, 'scholarshipDetails', e.target.value)}
                      placeholder="e.g. Merit scholarship up to 25% for 90%+ in 10+2"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`course-elig-${idx}`}>Eligibility</label>
                    <input
                      id={`course-elig-${idx}`}
                      value={course.eligibility}
                      onChange={(e) => updateCourse(idx, 'eligibility', e.target.value)}
                      placeholder="e.g. 10+2 with 60%+ marks in PCM"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`course-exam-${idx}`}>Entrance Exam</label>
                    <input
                      id={`course-exam-${idx}`}
                      value={course.entranceExam}
                      onChange={(e) => updateCourse(idx, 'entranceExam', e.target.value)}
                      placeholder="e.g. JEE Main / CAT / NEET"
                    />
                  </div>
                  <div className="field full">
                    <label htmlFor={`course-req-${idx}`}>Admission Requirements</label>
                    <input
                      id={`course-req-${idx}`}
                      value={course.admissionRequirements}
                      onChange={(e) => updateCourse(idx, 'admissionRequirements', e.target.value)}
                      placeholder="e.g. Transcripts, rank card, transfer certificate"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="form-grid" style={{ marginTop: 12 }}>
            <div className="field">
              <label htmlFor="college-form-qual">Qualification Requirements</label>
              <input
                id="college-form-qual"
                value={eligibilityQualification}
                onChange={(e) => setEligibilityQualification(e.target.value)}
                placeholder="e.g. 10+2 or Bachelor's degree"
              />
            </div>
            <div className="field">
              <label htmlFor="college-form-marks">Minimum Marks</label>
              <input
                id="college-form-marks"
                value={eligibilityMinMarks}
                onChange={(e) => setEligibilityMinMarks(e.target.value)}
                placeholder="e.g. 60%+ aggregate"
              />
            </div>
            <div className="field full">
              <label htmlFor="college-form-exam">Entrance Examination Requirements</label>
              <input
                id="college-form-exam"
                value={eligibilityEntranceExam}
                onChange={(e) => setEligibilityEntranceExam(e.target.value)}
                placeholder="e.g. JEE Main / CAT / NEET / Portfolio Review"
              />
            </div>
          </div>
        </fieldset>

        {/* 5. Admission Information */}
        <fieldset className="cm-fieldset">
          <legend>Admission Information</legend>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="college-form-process">Admission Process</label>
              <input
                id="college-form-process"
                value={admissionProcess}
                onChange={(e) => setAdmissionProcess(e.target.value)}
                placeholder="e.g. Apply online through official website"
              />
            </div>
            <div className="field">
              <label htmlFor="college-form-adm-contact">Admission Contact</label>
              <input
                id="college-form-adm-contact"
                value={admissionContact}
                onChange={(e) => setAdmissionContact(e.target.value)}
                placeholder="e.g. Admissions Desk · +91 98765 43210"
              />
            </div>
            <div className="field full">
              <label htmlFor="college-form-instructions">Application Instructions</label>
              <textarea
                id="college-form-instructions"
                rows={2}
                value={applicationInstructions}
                onChange={(e) => setApplicationInstructions(e.target.value)}
                placeholder="Step-by-step instructions or required documents..."
              />
            </div>
          </div>
        </fieldset>

        {/* 6. Status */}
        <fieldset className="cm-fieldset">
          <legend>Status</legend>
          <div className="cm-status-radio-row" role="radiogroup" aria-label="College Status">
            <label className={`sm-radio-option ${status === 'active' ? 'selected' : ''}`}>
              <input
                type="radio"
                name="college-status"
                value="active"
                checked={status === 'active'}
                onChange={() => setStatus('active')}
              />
              <span className="sm-outcome-dot" style={{ background: '#16a34a' }} />
              <span>Active</span>
            </label>
            <label className={`sm-radio-option ${status === 'inactive' ? 'selected' : ''}`}>
              <input
                type="radio"
                name="college-status"
                value="inactive"
                checked={status === 'inactive'}
                onChange={() => setStatus('inactive')}
              />
              <span className="sm-outcome-dot" style={{ background: '#64748b' }} />
              <span>Inactive</span>
            </label>
          </div>
        </fieldset>

        <div className="modal-actions">
          <button type="button" className="sm-btn sm-btn-outline" onClick={onClose}>
            {mode === 'edit' ? 'Cancel Changes' : 'Cancel'}
          </button>
          <button type="submit" className="sm-btn sm-btn-primary" disabled={saving}>
            {saving ? 'Saving…' : mode === 'edit' ? 'Save Changes' : 'Save College'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

function DeleteCollegeModal({
  college,
  apiMode,
  onCancel,
  onConfirm,
}: {
  college: CollegeView
  apiMode: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <Dialog
      title={apiMode ? 'Archive College' : 'Delete College'}
      subtitle={`Confirm action for ${college.name}`}
      onClose={onCancel}
    >
      <div className="sm-danger-banner">
        <AlertTriangle size={18} />
        <div>
          <strong>
            {apiMode ? `Archive "${college.name}"?` : `Delete "${college.name}"?`}
          </strong>
          <p style={{ margin: '4px 0 0' }}>
            {apiMode
              ? 'This will archive the college so it no longer appears in active campaign options.'
              : 'This will remove the college from your local mock catalogue and update KPI counts. Cancel to keep this college.'}
          </p>
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="sm-btn sm-btn-outline" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="sm-btn sm-btn-danger" onClick={onConfirm}>
          <Trash2 size={14} /> {apiMode ? 'Archive College' : 'Delete College'}
        </button>
      </div>
    </Dialog>
  )
}

function CourseEditorModal({
  mode,
  collegeId,
  collegeName,
  apiMode,
  initialCourse,
  onClose,
  onSaved,
}: {
  mode: 'add' | 'edit'
  collegeId: string
  collegeName: string
  apiMode: boolean
  initialCourse: CollegeView['courses'][number] | null
  onClose: () => void
  onSaved: (updated: CollegeView | null) => void
}) {
  const [name, setName] = useState(initialCourse ? courseBaseName(initialCourse) : '')
  const [specialization, setSpecialization] = useState(initialCourse?.specialization ?? '')
  const [degree, setDegree] = useState(initialCourse?.degree === '—' ? '' : (initialCourse?.degree ?? ''))
  const [duration, setDuration] = useState(initialCourse?.duration === '—' ? '' : (initialCourse?.duration ?? ''))
  const [fees, setFees] = useState(initialCourse?.fees === 'Not recorded' ? '' : (initialCourse?.fees ?? ''))
  const [hostelFees, setHostelFees] = useState(paiseToRupeeInput(initialCourse?.hostelFeePaise))
  const [transportFees, setTransportFees] = useState(paiseToRupeeInput(initialCourse?.transportFeePaise))
  const [otherFees, setOtherFees] = useState(paiseToRupeeInput(initialCourse?.otherFeePaise))
  const [scholarshipDetails, setScholarshipDetails] = useState(initialCourse?.scholarshipDetails ?? '')
  const [eligibility, setEligibility] = useState(initialCourse?.eligibility === 'Not recorded' ? '' : (initialCourse?.eligibility ?? ''))
  const [entranceExam, setEntranceExam] = useState(initialCourse?.entranceExam ?? '')
  const [admissionRequirements, setAdmissionRequirements] = useState(initialCourse?.admissionRequirements ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (saving) return
    if (name.trim().length < 2) {
      setError('Course Name is required (at least 2 characters).')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const extraFields = {
        specialization: specialization.trim() || undefined,
        hostelFeePaise: parseRupeeAmountToPaise(hostelFees),
        transportFeePaise: parseRupeeAmountToPaise(transportFees),
        otherFeePaise: parseRupeeAmountToPaise(otherFees),
        scholarshipDetails: scholarshipDetails.trim() || undefined,
      }
      if (!apiMode) {
        const record = mode === 'edit' && initialCourse
          ? localUpdateCourse(collegeId, initialCourse.id, {
            name,
            degree,
            duration,
            fees,
            eligibility,
            entranceExam,
            admissionRequirements,
            ...extraFields,
          })
          : localAddCourse(collegeId, {
            name,
            degree,
            duration,
            fees,
            eligibility,
            entranceExam,
            admissionRequirements,
            ...extraFields,
          })
        onSaved(mapLocalToView(record))
        return
      }
      const durationNum = Number.parseFloat(duration)
      const numericFee = parseRupeeAmountToPaise(fees)
      if (mode === 'edit' && initialCourse) {
        await apiRequest(`/v1/colleges/${collegeId}/courses/${initialCourse.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            degreeLevel: degree.trim() || undefined,
            durationYears: Number.isFinite(durationNum) ? durationNum : undefined,
            eligibility: eligibility.trim() || undefined,
            entranceExam: entranceExam.trim() || undefined,
            admissionProcess: admissionRequirements.trim() || undefined,
            tuitionFeePaise: numericFee && numericFee > 0 ? numericFee : undefined,
            ...extraFields,
          }),
        })
      } else {
        await apiRequest(`/v1/colleges/${collegeId}/courses`, {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            degreeLevel: degree.trim() || undefined,
            durationYears: Number.isFinite(durationNum) ? durationNum : undefined,
            eligibility: eligibility.trim() || undefined,
            entranceExam: entranceExam.trim() || undefined,
            admissionProcess: admissionRequirements.trim() || undefined,
            tuitionFeePaise: numericFee && numericFee > 0 ? numericFee : undefined,
            ...extraFields,
          }),
        })
      }
      onSaved(null)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      title={mode === 'edit' ? `Edit Course — ${initialCourse?.name ?? ''}` : 'Add Course'}
      subtitle={`College: ${collegeName}`}
      onClose={onClose}
    >
      <form className="cm-form" onSubmit={(e) => void submit(e)} noValidate>
        {error && <ErrorNotice message={error} />}
        <div className="form-grid">
          <div className="field">
            <label htmlFor="cm-course-edit-name">Course Name *</label>
            <input
              id="cm-course-edit-name"
              value={name}
              onChange={(e) => { setName(e.target.value); setError(null) }}
              placeholder="e.g. B.Tech Computer Science"
            />
          </div>
          <div className="field">
            <label htmlFor="cm-course-edit-spec">Specialization</label>
            <input
              id="cm-course-edit-spec"
              value={specialization}
              onChange={(e) => setSpecialization(e.target.value)}
              placeholder="e.g. Artificial Intelligence"
            />
          </div>
          <div className="field">
            <label htmlFor="cm-course-edit-degree">Degree</label>
            <input
              id="cm-course-edit-degree"
              value={degree}
              onChange={(e) => setDegree(e.target.value)}
              placeholder="e.g. Bachelor of Technology"
            />
          </div>
          <div className="field">
            <label htmlFor="cm-course-edit-duration">Duration</label>
            <input
              id="cm-course-edit-duration"
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              placeholder="e.g. 4 Years"
            />
          </div>
          <div className="field">
            <label htmlFor="cm-course-edit-fees">Course Fees (Tuition ₹)</label>
            <input
              id="cm-course-edit-fees"
              value={fees}
              onChange={(e) => setFees(e.target.value)}
              placeholder="e.g. 180000"
            />
          </div>
          <div className="field">
            <label htmlFor="cm-course-edit-hostel-fees">Hostel Fees (₹)</label>
            <input
              id="cm-course-edit-hostel-fees"
              value={hostelFees}
              onChange={(e) => setHostelFees(e.target.value)}
              placeholder="e.g. 80000"
            />
          </div>
          <div className="field">
            <label htmlFor="cm-course-edit-transport-fees">Transport Fees (₹)</label>
            <input
              id="cm-course-edit-transport-fees"
              value={transportFees}
              onChange={(e) => setTransportFees(e.target.value)}
              placeholder="e.g. 20000"
            />
          </div>
          <div className="field">
            <label htmlFor="cm-course-edit-other-fees">Other Fees (₹)</label>
            <input
              id="cm-course-edit-other-fees"
              value={otherFees}
              onChange={(e) => setOtherFees(e.target.value)}
              placeholder="e.g. 5000"
            />
          </div>
          <div className="field full">
            <label htmlFor="cm-course-edit-scholarship">Scholarship Details</label>
            <input
              id="cm-course-edit-scholarship"
              value={scholarshipDetails}
              onChange={(e) => setScholarshipDetails(e.target.value)}
              placeholder="e.g. Merit scholarship up to 25% for 90%+ in 10+2"
            />
          </div>
          <div className="field full">
            <label htmlFor="cm-course-edit-elig">Eligibility Criteria</label>
            <input
              id="cm-course-edit-elig"
              value={eligibility}
              onChange={(e) => setEligibility(e.target.value)}
              placeholder="e.g. 10+2 with 60%+ marks in PCM"
            />
          </div>
          <div className="field full">
            <label htmlFor="cm-course-edit-exam">Entrance Exam</label>
            <input
              id="cm-course-edit-exam"
              value={entranceExam}
              onChange={(e) => setEntranceExam(e.target.value)}
              placeholder="e.g. JEE Main / GATE / CAT / NEET"
            />
          </div>
          <div className="field full">
            <label htmlFor="cm-course-edit-req">Admission Requirements</label>
            <textarea
              id="cm-course-edit-req"
              rows={2}
              value={admissionRequirements}
              onChange={(e) => setAdmissionRequirements(e.target.value)}
              placeholder="Required documents, rank cards, interview or portfolio steps..."
            />
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="sm-btn sm-btn-outline" onClick={onClose}>Cancel</button>
          <button type="submit" className="sm-btn sm-btn-primary" disabled={saving}>
            {saving ? 'Saving…' : mode === 'edit' ? 'Save Course' : 'Add Course'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

function CompareCollegesModal({
  allColleges,
  comparedColleges,
  onToggleCompare,
  onClose,
}: {
  allColleges: CollegeView[]
  comparedColleges: CollegeView[]
  onToggleCompare: (collegeId: string) => void
  onClose: () => void
}) {
  const [addCollegeId, setAddCollegeId] = useState('')
  const availableToAdd = allColleges.filter((c) => !comparedColleges.some((sel) => sel.id === c.id))

  return (
    <Dialog
      wide
      title="Compare Colleges"
      subtitle="Side-by-side comparison of fees, courses, eligibility, and campus locations."
      onClose={onClose}
    >
      <div className="cm-compare-picker">
        <select
          aria-label="Add college to comparison"
          className="cm-filter-select"
          value={addCollegeId}
          onChange={(e) => setAddCollegeId(e.target.value)}
        >
          <option value="">Add a college to compare (up to 4)…</option>
          {availableToAdd.map((c) => (
            <option key={c.id} value={c.id}>{c.name} ({c.location})</option>
          ))}
        </select>
        <button
          type="button"
          className="sm-btn sm-btn-primary sm-btn-sm"
          disabled={!addCollegeId || comparedColleges.length >= 4}
          onClick={() => {
            if (addCollegeId) {
              onToggleCompare(addCollegeId)
              setAddCollegeId('')
            }
          }}
        >
          <Plus size={13} /> Add to Compare
        </button>
      </div>

      {comparedColleges.length < 2 ? (
        <EmptyPanel
          title="Select at least 2 colleges to compare"
          detail="Use the Compare checkboxes in the table or pick colleges above to view a side-by-side comparison."
        />
      ) : (
        <div className="cm-compare-table-wrap">
          <table className="cm-compare-table">
            <thead>
              <tr>
                <th>Criteria</th>
                {comparedColleges.map((c) => (
                  <th key={c.id}>
                    <div className="cm-compare-col-head">
                      <CollegeThumbnail src={c.logoUrl} alt={c.name} className="cm-table-thumb" />
                      <div>
                        <strong>{c.name}</strong>
                        <div className="muted" style={{ fontSize: 11 }}>{c.shortName} · {c.status}</div>
                      </div>
                      <button
                        type="button"
                        className="sm-link-btn"
                        onClick={() => onToggleCompare(c.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>Location</th>
                {comparedColleges.map((c) => (
                  <td key={c.id}>
                    <strong>{c.location}</strong>
                    <div className="muted" style={{ fontSize: 12 }}>{c.country}</div>
                  </td>
                ))}
              </tr>
              <tr>
                <th>Courses &amp; Fees</th>
                {comparedColleges.map((c) => (
                  <td key={c.id}>
                    {c.courses.length === 0 ? (
                      <span className="muted">No courses recorded</span>
                    ) : (
                      <ul className="cm-compare-course-list">
                        {c.courses.map((course) => (
                          <li key={course.id}>
                            <strong>{course.name}</strong> ({course.duration || '—'})
                            <div>{course.fees || 'Not specified'}</div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <th>Eligibility</th>
                {comparedColleges.map((c) => (
                  <td key={c.id}>
                    <div>{c.eligibilityQualification}</div>
                    <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{c.eligibilityMinMarks}</div>
                    <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{c.eligibilityEntranceExam}</div>
                  </td>
                ))}
              </tr>
              <tr>
                <th>Admission Process</th>
                {comparedColleges.map((c) => (
                  <td key={c.id}>{c.admissionProcess}</td>
                ))}
              </tr>
              <tr>
                <th>Contact &amp; Website</th>
                {comparedColleges.map((c) => (
                  <td key={c.id}>
                    <div>{c.contactPhone || '—'}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{c.contactEmail || '—'}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{c.website || '—'}</div>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <div className="modal-actions">
        <button type="button" className="sm-btn sm-btn-primary" onClick={onClose}>Close</button>
      </div>
    </Dialog>
  )
}
