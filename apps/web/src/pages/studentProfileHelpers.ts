import type { LocalCoursePreferences, LocalEducationDetails, LocalStudentNote } from './studentsLocalStore'

export const QUALIFICATION_OPTIONS = ['10th', 'Intermediate', 'Diploma', 'Degree'] as const
export const STREAM_OPTIONS = ['MPC', 'BiPC', 'CEC', 'MEC', 'Other'] as const
export const EDUCATION_STATUS_OPTIONS = ['Completed', 'Pursuing', 'Appearing', 'Awaiting Results'] as const
export const COURSE_LEVEL_OPTIONS = ['Diploma', "Bachelor's", "Master's"] as const
export const STUDY_DESTINATION_OPTIONS = ['India', 'Abroad'] as const
export const PRIORITY_CHOICES = [
  { value: 1, label: 'First Choice' },
  { value: 2, label: 'Second Choice' },
  { value: 3, label: 'Third Choice' },
] as const

export interface StudentShape {
  id: string
  studentCode?: string | null
  student_code?: string | null
  fullName?: string
  full_name?: string
  firstName?: string | null
  first_name?: string | null
  lastName?: string | null
  last_name?: string | null
  phone: string
  email?: string | null
  parentName?: string | null
  parent_name?: string | null
  website?: string | null
  city?: string | null
  preferredCity?: string | null
  qualification?: string | null
  intermediateGroup?: string | null
  intermediate_group?: string | null
  educationDetails?: LocalEducationDetails
  preferredCourse?: string | null
  preferred_course?: string | null
  preferredCountry?: string | null
  preferred_country?: string | null
  preferredCollege?: string | null
  preferred_college?: string | null
  preferredLanguage?: string | null
  preferred_language?: string | null
  interests?: string | null
  coursePreferences?: LocalCoursePreferences
  studentNotes?: LocalStudentNote[]
  status: string
  source?: string
  createdAt?: string
  created_at?: string
  counsellorName?: string | null
  callAttemptCount?: number
  call_attempt_count?: number
  consent?: boolean
  whatsappConsent?: string | null
  rejectionReason?: string | null
  rejection_reason?: string | null
  next_retry_at?: string | null
}

export interface ProfilePreferenceShape {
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

export interface ProfileInteractionShape {
  id: string
  kind: string
  direction: string | null
  outcome: string | null
  notes: string | null
  durationSeconds: number | null
  occurredAt: string
  counsellorName: string | null
}

export interface ProfileFollowUpShape {
  id: string
  kind: string
  sequence: number
  dueAt: string
  status: string
  notes: string | null
  completedAt: string | null
  createdAt?: string
  counsellorName?: string | null
}

export interface ProfileMessageShape {
  id: string
  status: string
  provider: string
  direction?: 'inbound' | 'outbound'
  senderName?: string
  toPhone: string
  payload?: { body?: string | null } | null
  error: string | null
  sentAt: string | null
  createdAt: string
}

export interface ProfileCompletionResult {
  percentage: number
  completedSections: string[]
  missingItems: string[]
  statusMessage: string
}

export interface ActivityTimelineEntry {
  id: string
  category: 'calls' | 'followups' | 'preferences' | 'profile' | 'communication' | 'created'
  title: string
  description: string
  timestamp: string
  counsellorName: string | null
  badge: string
  tone: 'green' | 'blue' | 'purple' | 'amber' | 'red' | 'gray'
}

export function priorityLabel(priority: number): string {
  if (priority === 1) return 'First Choice'
  if (priority === 2) return 'Second Choice'
  if (priority === 3) return 'Third Choice'
  return `Choice #${priority}`
}

export function extractEducationDetails(student: StudentShape): LocalEducationDetails {
  if (student.educationDetails) {
    return { ...student.educationDetails }
  }
  const rawQual = (student.qualification ?? '').trim()
  let mappedQual = ''
  if (rawQual === '10th' || rawQual === '10th Grade') mappedQual = '10th'
  else if (rawQual.includes('Intermediate') || rawQual === '12th Grade') mappedQual = 'Intermediate'
  else if (rawQual === 'Diploma') mappedQual = 'Diploma'
  else if (rawQual === 'Degree' || rawQual.includes('B.Tech') || rawQual === 'Graduate' || rawQual === 'Postgraduate') mappedQual = 'Degree'
  else mappedQual = rawQual

  const rawGroup = (student.intermediateGroup ?? student.intermediate_group ?? '').trim()
  let mappedStream = ''
  if (rawQual.includes('MPC') || rawGroup === 'MPC') mappedStream = 'MPC'
  else if (rawQual.includes('BiPC') || rawGroup === 'BiPC') mappedStream = 'BiPC'
  else if (rawGroup === 'CEC') mappedStream = 'CEC'
  else if (rawGroup === 'MEC') mappedStream = 'MEC'
  else if (rawGroup) mappedStream = rawGroup

  return {
    qualification: mappedQual,
    stream: mappedStream,
    institutionName: '',
    score: '',
    passingYear: '',
    status: '',
  }
}

export function extractCoursePreferences(student: StudentShape): LocalCoursePreferences {
  if (student.coursePreferences) {
    return {
      ...student.coursePreferences,
      preferredCity: student.coursePreferences.preferredCity ?? student.preferredCity ?? student.city ?? '',
    }
  }
  const course = (student.preferredCourse ?? student.preferred_course ?? '').trim()
  const country = (student.preferredCountry ?? student.preferred_country ?? '').trim()
  const preferredCity = (student.preferredCity ?? student.city ?? '').trim()
  const language = (student.preferredLanguage ?? student.preferred_language ?? '').trim()
  const interests = (student.interests ?? '').trim()

  let courseLevel = ''
  const lowerCourse = course.toLowerCase()
  if (lowerCourse.includes('diploma')) courseLevel = 'Diploma'
  else if (lowerCourse.startsWith('mba') || lowerCourse.startsWith('mca') || lowerCourse.startsWith('ms') || lowerCourse.startsWith('m.tech')) courseLevel = "Master's"
  else if (course) courseLevel = "Bachelor's"

  const studyDestination = country
    ? (country.toLowerCase() === 'india' ? 'India' : 'Abroad')
    : ''

  return {
    interestedCourse: course,
    preferredCountry: country,
    preferredCity,
    courseLevel,
    preferredLanguage: language,
    studyDestination,
    additionalInterests: interests,
  }
}

export function resolveStudentName(student: {
  fullName?: string | null
  full_name?: string | null
  firstName?: string | null
  first_name?: string | null
  lastName?: string | null
  last_name?: string | null
} | null | undefined): string {
  if (!student) return 'Unnamed student'
  const full = (student.fullName ?? student.full_name ?? '').trim()
  if (full) return full
  const first = (student.firstName ?? student.first_name ?? '').trim()
  const last = (student.lastName ?? student.last_name ?? '').trim()
  const combined = [first, last].filter(Boolean).join(' ').trim()
  return combined || 'Unnamed student'
}

export function calculateProfileCompletion(
  student: StudentShape,
  preferences: ProfilePreferenceShape[],
): ProfileCompletionResult {
  const resolved = resolveStudentName(student)
  const fullName = resolved === 'Unnamed student' ? '' : resolved
  const phone = (student.phone ?? '').trim()
  const email = (student.email ?? '').trim()
  const city = (student.city ?? '').trim()
  const edu = extractEducationDetails(student)
  const course = extractCoursePreferences(student)
  const activePrefs = preferences.filter((p) => p.status === 'active')

  const personalChecks = [
    { ok: fullName.length >= 2, label: 'Full Name' },
    { ok: phone.replace(/\D/g, '').length >= 10, label: 'Phone Number' },
    { ok: email.length > 0, label: 'Email' },
    { ok: city.length > 0, label: 'City' },
  ]
  const eduChecks = [
    { ok: edu.qualification.trim().length > 0, label: 'Qualification' },
    { ok: edu.stream.trim().length > 0, label: 'Stream' },
    { ok: edu.institutionName.trim().length > 0, label: 'School / College Name' },
    { ok: edu.score.trim().length > 0, label: 'Percentage / CGPA' },
    { ok: edu.passingYear.trim().length > 0, label: 'Passing Year' },
    { ok: edu.status.trim().length > 0, label: 'Education Status' },
  ]
  const courseChecks = [
    { ok: course.interestedCourse.trim().length > 0, label: 'Interested Course' },
    { ok: course.preferredCountry.trim().length > 0, label: 'Preferred Country' },
    { ok: course.courseLevel.trim().length > 0, label: 'Course Level' },
    { ok: course.preferredLanguage.trim().length > 0, label: 'Preferred Language' },
    { ok: course.studyDestination.trim().length > 0, label: 'Study Destination' },
  ]
  const collegeCompleted = activePrefs.length > 0

  const personalScore = (personalChecks.filter((c) => c.ok).length / personalChecks.length) * 25
  const eduScore = (eduChecks.filter((c) => c.ok).length / eduChecks.length) * 25
  const courseScore = (courseChecks.filter((c) => c.ok).length / courseChecks.length) * 25
  const collegeScore = collegeCompleted ? 25 : 0

  const percentage = Math.round(personalScore + eduScore + courseScore + collegeScore)
  const completedSections: string[] = []
  if (personalScore === 25) completedSections.push('Personal & Contact')
  if (eduScore === 25) completedSections.push('Education Details')
  if (courseScore === 25) completedSections.push('Course Preferences')
  if (collegeCompleted) completedSections.push('College Preferences')

  const missingItems: string[] = [
    ...personalChecks.filter((c) => !c.ok).map((c) => c.label),
    ...eduChecks.filter((c) => !c.ok).map((c) => c.label),
    ...courseChecks.filter((c) => !c.ok).map((c) => c.label),
  ]
  if (!collegeCompleted) missingItems.push('College Preferences')

  const statusMessage = percentage === 100
    ? 'Excellent! Profile is complete.'
    : percentage >= 75
      ? 'Almost complete! Add remaining details.'
      : 'Fill missing profile details to improve readiness.'

  return {
    percentage,
    completedSections,
    missingItems,
    statusMessage,
  }
}

export function validateEducationDetails(input: LocalEducationDetails): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!input.qualification.trim()) errors.qualification = 'Qualification is required.'
  if (!input.stream.trim()) errors.stream = 'Stream is required.'
  if (input.institutionName.trim().length < 2) errors.institutionName = 'School or College Name is required.'
  const score = input.score.trim()
  if (!score) {
    errors.score = 'Percentage or CGPA is required.'
  } else {
    const numeric = Number.parseFloat(score.replace(/[%a-zA-Z\s]/g, ''))
    if (!Number.isFinite(numeric) || numeric <= 0 || numeric > 100) {
      errors.score = 'Enter a valid Percentage (0–100) or CGPA (0–10).'
    }
  }
  const year = input.passingYear.trim()
  if (!/^\d{4}$/.test(year)) {
    errors.passingYear = 'Enter a valid 4-digit Passing Year (e.g., 2025).'
  } else {
    const yrNum = Number(year)
    if (yrNum < 1980 || yrNum > 2035) {
      errors.passingYear = 'Passing Year must be between 1980 and 2035.'
    }
  }
  if (!input.status.trim()) errors.status = 'Education Status is required.'
  return errors
}

export function validateCoursePreferences(input: LocalCoursePreferences): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!input.interestedCourse.trim()) errors.interestedCourse = 'Interested Course is required.'
  if (!input.preferredCountry.trim()) errors.preferredCountry = 'Preferred Country is required.'
  if (!input.courseLevel.trim()) errors.courseLevel = 'Course Level is required.'
  if (!input.preferredLanguage.trim()) errors.preferredLanguage = 'Preferred Language is required.'
  if (!input.studyDestination.trim()) errors.studyDestination = 'Study Destination is required.'
  return errors
}

export function validatePersonalContact(input: {
  fullName: string
  phone: string
  email: string
  website: string
}): Record<string, string> {
  const errors: Record<string, string> = {}
  const trimmedName = input.fullName.trim()
  if (trimmedName.length === 0) errors.fullName = 'Full Name is required.'
  else if (trimmedName.length < 2) errors.fullName = 'Full Name is required (at least 2 characters).'
  if (input.phone.replace(/\D/g, '').length < 10) errors.phone = 'Enter a valid phone number with at least 10 digits.'
  const email = input.email.trim()
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    errors.email = 'Enter a valid email address.'
  }
  const website = input.website.trim()
  if (website) {
    try {
      const parsed = new URL(website)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        errors.website = 'Website URL must start with https:// or http://.'
      }
    } catch {
      errors.website = 'Enter a valid website URL (e.g., https://example.com).'
    }
  }
  return errors
}

export function buildActivityTimeline(params: {
  student: StudentShape
  interactions: ProfileInteractionShape[]
  followUps: ProfileFollowUpShape[]
  messages: ProfileMessageShape[]
  assignment: { counsellorName: string; assignedAt?: string } | null
}): ActivityTimelineEntry[] {
  const entries: ActivityTimelineEntry[] = []
  const { student, interactions, followUps, messages, assignment } = params

  for (const item of interactions) {
    const lowerOutcome = (item.outcome ?? '').toLowerCase()
    if (item.kind === 'call') {
      const isNoAnswer = lowerOutcome.includes('not answered') || lowerOutcome.includes('no answer') || lowerOutcome === 'no_answer'
      const isRejected = lowerOutcome.includes('not interested')
      const isInterested = lowerOutcome === 'interested'
      const isFollowUp = lowerOutcome.includes('follow-up') || lowerOutcome.includes('follow up') || lowerOutcome.includes('callback')
      entries.push({
        id: `int-${item.id}`,
        category: 'calls',
        title: isNoAnswer
          ? 'Call Attempted (Not Answered)'
          : `Call Outcome: ${item.outcome || 'Call Connected'}`,
        description: item.notes || (isNoAnswer ? 'Student did not answer the call.' : 'Call interaction logged.'),
        timestamp: item.occurredAt,
        counsellorName: item.counsellorName,
        badge: item.outcome || 'Call',
        tone: isNoAnswer ? 'purple' : isRejected ? 'red' : isInterested ? 'green' : isFollowUp ? 'amber' : 'blue',
      })
    } else if (item.kind === 'whatsapp') {
      entries.push({
        id: `int-${item.id}`,
        category: 'communication',
        title: 'WhatsApp Message',
        description: item.notes || item.outcome || 'WhatsApp communication recorded.',
        timestamp: item.occurredAt,
        counsellorName: item.counsellorName,
        badge: item.outcome?.includes('mock') ? 'Mock' : 'WhatsApp',
        tone: 'green',
      })
    } else {
      const isPref = lowerOutcome.includes('college') || lowerOutcome.includes('preference')
      const isAssign = lowerOutcome.includes('counsellor') || lowerOutcome.includes('assigned')
      entries.push({
        id: `int-${item.id}`,
        category: isPref ? 'preferences' : 'profile',
        title: item.outcome || 'Profile Updated',
        description: item.notes || 'Student record updated.',
        timestamp: item.occurredAt,
        counsellorName: item.counsellorName,
        badge: isPref ? 'Preference' : isAssign ? 'Assigned' : 'Updated',
        tone: isPref ? 'purple' : 'blue',
      })
    }
  }

  for (const fu of followUps) {
    const isCompleted = fu.status === 'completed'
    const isCancelled = fu.status === 'cancelled'
    entries.push({
      id: `fu-${fu.id}`,
      category: 'followups',
      title: isCompleted
        ? `Follow-up Completed (#${fu.sequence})`
        : isCancelled
          ? `Follow-up Cancelled (#${fu.sequence})`
          : `Follow-up Scheduled (#${fu.sequence})`,
      description: fu.notes || `Scheduled for ${new Date(fu.dueAt).toLocaleString('en-IN')}`,
      timestamp: isCompleted && fu.completedAt ? fu.completedAt : (fu.createdAt || fu.dueAt),
      counsellorName: fu.counsellorName ?? null,
      badge: isCompleted ? 'Completed' : isCancelled ? 'Cancelled' : 'Scheduled',
      tone: isCompleted ? 'green' : isCancelled ? 'gray' : 'purple',
    })
  }

  for (const msg of messages) {
    const body = msg.payload?.body ?? ''
    const hasMatchingInteraction = interactions.some(
      (item) => item.kind === 'whatsapp' && (item.notes ?? '') === body,
    )
    if (!hasMatchingInteraction) {
      entries.push({
        id: `msg-${msg.id}`,
        category: 'communication',
        title: `WhatsApp Message (${msg.status})`,
        description: body || `Message to ${msg.toPhone}`,
        timestamp: msg.sentAt || msg.createdAt,
        counsellorName: null,
        badge: msg.provider === 'mock' ? 'Mock' : msg.status,
        tone: msg.status === 'failed' || msg.status === 'suppressed' ? 'red' : 'green',
      })
    }
  }

  if (assignment?.assignedAt && !interactions.some((item) => (item.outcome ?? '').toLowerCase().includes('counsellor assigned'))) {
    entries.push({
      id: `assign-${student.id}`,
      category: 'profile',
      title: 'Counsellor Assigned',
      description: `Assigned to ${assignment.counsellorName}`,
      timestamp: assignment.assignedAt,
      counsellorName: assignment.counsellorName,
      badge: 'Assigned',
      tone: 'blue',
    })
  }

  const createdTs = student.createdAt ?? student.created_at
  if (createdTs) {
    entries.push({
      id: `created-${student.id}`,
      category: 'created',
      title: 'Student Created',
      description: `Registered via ${student.source || 'manual entry'}${student.studentCode ? ` (${student.studentCode})` : ''}`,
      timestamp: createdTs,
      counsellorName: student.counsellorName ?? null,
      badge: 'Created',
      tone: 'blue',
    })
  }

  return entries.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
}
