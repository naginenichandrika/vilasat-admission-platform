// Frontend-only persistence adapter used when VITE_API_BASE_URL is unset
// (Local Demo Mode). When VITE_API_BASE_URL is configured, StudentsPage uses
// the Fastify/PostgreSQL API exclusively.

import { localListCollegesCatalogue } from './collegesLocalStore'
import { resolveStudentName } from './studentProfileHelpers'

export interface LocalEducationDetails {
  qualification: string
  stream: string
  institutionName: string
  score: string
  passingYear: string
  status: string
}

export interface LocalCoursePreferences {
  interestedCourse: string
  preferredCountry: string
  preferredCity?: string
  courseLevel: string
  preferredLanguage: string
  studyDestination: string
  additionalInterests: string
}

export interface LocalStudentNote {
  id: string
  text: string
  createdAt: string
  authorName: string
}

export type MessageChannel = 'WhatsApp' | 'SMS' | 'Email'
export type MessageSenderRole = 'Counsellor' | 'Student'
export type MessageDeliveryStatus = 'Sent' | 'Received' | 'Failed'

export interface LocalCommunicationMessage {
  id: string
  content: string
  sentAt: string
  sender: MessageSenderRole
  senderName: string
  channel: MessageChannel
  status: MessageDeliveryStatus
}

export interface LocalStudentRecord {
  id: string
  studentCode: string
  fullName: string
  full_name?: string
  firstName?: string | null
  first_name?: string | null
  lastName?: string | null
  last_name?: string | null
  phone: string
  email: string | null
  parentName?: string | null
  website?: string | null
  city: string | null
  preferredCity?: string | null
  qualification: string | null
  intermediateGroup: string | null
  educationDetails?: LocalEducationDetails
  coursePreferences?: LocalCoursePreferences
  interests?: string | null
  status: string
  followUpStatus: string
  callStatus: string
  consent: boolean
  source: string
  priority: number
  preferredCourse: string | null
  preferredCountry: string | null
  preferredCollege: string | null
  preferredLanguage: string | null
  createdAt: string
  updatedAt: string
  assignedCounselorId: string | null
  counsellorName: string | null
  callAttemptCount: number
  rejectionReason: string | null
  rejectionNotes: string | null
  nextRetryAt: string | null
  whatsappConsent: 'opted_in' | 'opted_out' | null
  preferences: Array<{
    id: string
    collegeId: string
    collegeName: string
    courseId: string | null
    courseName: string | null
    priority: number
    interestLevel: string
    status: string
    notes: string | null
  }>
  interactions: Array<{
    id: string
    kind: string
    direction: string | null
    outcome: string | null
    notes: string | null
    durationSeconds: number | null
    occurredAt: string
    counsellorName: string | null
  }>
  followUps: Array<{
    id: string
    kind: string
    sequence: number
    dueAt: string
    status: string
    notes: string | null
    completedAt: string | null
    createdAt: string
    counsellorName: string | null
  }>
  messages: Array<{
    id: string
    status: string
    provider: string
    direction?: 'inbound' | 'outbound'
    senderName?: string
    toPhone: string
    payload: { body: string | null }
    error: string | null
    sentAt: string | null
    createdAt: string
  }>
  studentNotes?: LocalStudentNote[]
  communicationMessages?: LocalCommunicationMessage[]
  consents: Array<{
    channel: string
    status: 'opted_in' | 'opted_out'
    source: string | null
    recordedAt: string
  }>
  deletedAt: string | null
}

export interface LocalCounsellor {
  id: string
  fullName: string
  email: string
  role: string
  activeLeads: number
}

export interface LocalCollege {
  id: string
  name: string
  shortName?: string
  city: string | null
  location?: string
  country?: string
  logoUrl?: string
}

const SESSION_KEY = 'vilasat-local-session-v1'
const TEAM_KEY = 'vilasat-local-team-v1'
const STUDENTS_KEY_PREFIX = 'vilasat-local-students-v2-'

function currentLocalSession(): { organizationId: string; name: string; role: string } {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { organizationId?: string; name?: string; role?: string }
      if (parsed && typeof parsed === 'object') {
        return {
          organizationId: parsed.organizationId || 'org-demo',
          name: parsed.name || 'Ananya Sharma',
          role: parsed.role || 'Admin',
        }
      }
    }
  } catch {
    // ignore invalid local session
  }
  return { organizationId: 'org-demo', name: 'Ananya Sharma', role: 'Admin' }
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `loc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, '').slice(-10)
}

function readTeamMembers(organizationId: string): Array<{ id: string; fullName: string; email: string }> {
  const defaults = [
    { id: 'team-priya', fullName: 'Priya Nair', email: 'counselor@vilasat.ai' },
    { id: 'team-kiran', fullName: 'Kiran Rao', email: 'kiran@vilasat.ai' },
  ]
  try {
    const raw = localStorage.getItem(TEAM_KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Array<{ id: string; organizationId: string; name: string; email: string; active: boolean }>
    if (!Array.isArray(parsed)) return defaults
    const active = parsed
      .filter((m) => m.organizationId === organizationId && m.active)
      .map((m) => ({ id: m.id, fullName: m.name, email: m.email }))
    return active.length > 0 ? active : defaults
  } catch {
    return defaults
  }
}

function seedInitialStudents(organizationId: string): LocalStudentRecord[] {
  const team = readTeamMembers(organizationId)
  const priya = team.find((t) => t.fullName === 'Priya Nair') ?? team[0]
  const kiran = team.find((t) => t.fullName === 'Kiran Rao') ?? team[0]

  const seeds: Array<{
    code: string
    name: string
    phone: string
    email: string
    edu: string
    course: string
    country: string
    college: string
    language: string
    city: string
    status: string
    callStatus: string
    consent: boolean
    source: string
    counsellor: { id: string; fullName: string }
    notes?: string
  }> = [
    {
      code: 'STU001', name: 'Ananya Sharma', phone: '+91 98765 43210', email: 'ananya.sharma@email.com',
      edu: '12th Grade', course: 'B.Tech', country: 'USA', college: 'Top Universities',
      language: 'English', city: 'Hyderabad', status: 'Interested', callStatus: 'answered',
      consent: true, source: 'Website form', counsellor: priya,
      notes: 'Interested in B.Tech Computer Science abroad; requested fee structure.',
    },
    {
      code: 'STU002', name: 'Rohan Deshmukh', phone: '+91 98765 43211', email: 'rohan.deshmukh@email.com',
      edu: 'Degree', course: 'MBA', country: 'India', college: 'Apex School of Management',
      language: 'English', city: 'Pune', status: 'Follow-up', callStatus: 'answered',
      consent: true, source: 'Meta Ads', counsellor: kiran,
      notes: 'Requested callback tomorrow afternoon regarding MBA specializations.',
    },
    {
      code: 'STU003', name: 'Divya Srinivas', phone: '+91 98765 43212', email: 'divya.srinivas@email.com',
      edu: 'Intermediate (BiPC)', course: 'MBBS', country: 'India', college: 'Deccan Medical & Health Sciences',
      language: 'Telugu', city: 'Bangalore', status: 'Interested', callStatus: 'answered',
      consent: true, source: 'Google Ads', counsellor: kiran,
      notes: 'Parent and student ready for campus counselling.',
    },
    {
      code: 'STU004', name: 'Manoj Gupta', phone: '+91 98765 43213', email: 'manoj.gupta@email.com',
      edu: '12th Grade', course: 'B.Tech ECE', country: 'India', college: 'Vilasat Institute of Technology',
      language: 'Hindi', city: 'Kurnool', status: 'Not Answered', callStatus: 'no_answer',
      consent: true, source: 'Website form', counsellor: priya,
    },
    {
      code: 'STU005', name: 'Harini Varma', phone: '+91 98765 43214', email: 'harini.varma@email.com',
      edu: '12th Grade', course: 'B.Sc Nursing', country: 'India', college: 'Deccan Medical & Health Sciences',
      language: 'English', city: 'Bangalore', status: 'Not interested', callStatus: 'answered',
      consent: true, source: 'College referral', counsellor: kiran,
      notes: 'Already admitted elsewhere.',
    },
    {
      code: 'STU006', name: 'Sanjay Kumar', phone: '+91 98765 43215', email: 'sanjay.kumar@email.com',
      edu: 'Degree', course: 'MCA', country: 'UK', college: 'Global Overseas University Partner',
      language: 'Telugu', city: 'Hyderabad', status: 'New', callStatus: 'pending',
      consent: true, source: 'Meta Ads', counsellor: priya,
    },
    {
      code: 'STU007', name: 'Kavya Rao', phone: '+91 98765 43216', email: 'kavya.rao@email.com',
      edu: 'B.Tech / B.E.', course: 'MS', country: 'Canada', college: 'Top Universities',
      language: 'English', city: 'Bangalore', status: 'Follow-up', callStatus: 'answered',
      consent: true, source: 'Website form', counsellor: priya,
      notes: 'Asked for IELTS waiver details.',
    },
    {
      code: 'STU008', name: 'Arjun Reddy', phone: '+91 98765 43217', email: 'arjun.reddy@email.com',
      edu: '12th Grade', course: 'B.Tech Mechanical', country: 'Germany', college: 'Top Universities',
      language: 'Telugu', city: 'Vijayawada', status: 'Not Answered', callStatus: 'no_answer',
      consent: false, source: 'Intermediate college', counsellor: kiran,
    },
  ]

  return seeds.map((s, idx) => {
    const id = `stu-local-${idx + 1}`
    const due = new Date(Date.now() + (idx + 1) * 86_400_000).toISOString()
    const daysAgo1 = new Date(Date.now() - (idx + 1) * 86_400_000).toISOString()
    const daysAgo2 = new Date(Date.now() - (idx + 3) * 86_400_000).toISOString()
    const firstName = s.name.split(/\s+/)[0] || s.name

    const interactions: LocalStudentRecord['interactions'] = []
    if (s.notes) {
      interactions.push({
        id: `int-${idx + 1}-a`,
        kind: 'call',
        direction: 'outbound',
        outcome: s.status === 'Not interested' ? 'Not Interested' : s.status,
        notes: s.notes,
        durationSeconds: 185 + idx * 25,
        occurredAt: daysAgo1,
        counsellorName: s.counsellor.fullName,
      })
    }
    if (s.status !== 'New') {
      interactions.push({
        id: `int-${idx + 1}-b`,
        kind: 'call',
        direction: 'outbound',
        outcome: s.callStatus === 'no_answer' ? 'Not Answered' : 'Contacted',
        notes: s.callStatus === 'no_answer'
          ? 'Attempted initial outreach; phone rang without answer.'
          : `Initial qualification call completed for ${s.course}.`,
        durationSeconds: s.callStatus === 'no_answer' ? 28 : 140,
        occurredAt: daysAgo2,
        counsellorName: s.counsellor.fullName,
      })
    }

    const followUps: LocalStudentRecord['followUps'] = []
    if (s.status === 'Follow-up' || s.status === 'Interested') {
      followUps.push({
        id: `fu-${idx + 1}-pending`,
        kind: 'call',
        sequence: 2,
        dueAt: due,
        status: 'pending',
        notes: s.notes ?? 'Follow-up call scheduled to review admission checklist.',
        completedAt: null,
        createdAt: daysAgo1,
        counsellorName: s.counsellor.fullName,
      })
      followUps.push({
        id: `fu-${idx + 1}-done`,
        kind: 'call',
        sequence: 1,
        dueAt: daysAgo2,
        status: 'completed',
        notes: 'Shared brochure and confirmed preferred intake.',
        completedAt: daysAgo1,
        createdAt: daysAgo2,
        counsellorName: s.counsellor.fullName,
      })
    }

    const messages: LocalStudentRecord['messages'] = s.consent
      ? [
        {
          id: `msg-${idx + 1}-out`,
          status: 'sent',
          provider: 'mock',
          direction: 'outbound',
          senderName: s.counsellor.fullName,
          toPhone: s.phone,
          payload: { body: `Hi ${firstName}, thanks for enquiring about ${s.course} at ${s.college}. Would you like the fee structure and scholarship details?` },
          error: null,
          sentAt: daysAgo2,
          createdAt: daysAgo2,
        },
        {
          id: `msg-${idx + 1}-in`,
          status: 'received',
          provider: 'mock',
          direction: 'inbound',
          senderName: s.name,
          toPhone: s.phone,
          payload: { body: `Yes please, share the ${s.course} details and next counselling slot.` },
          error: null,
          sentAt: daysAgo1,
          createdAt: daysAgo1,
        },
      ]
      : []

    const studentNotes: LocalStudentNote[] = s.notes
      ? [{
        id: `note-${idx + 1}`,
        text: s.notes,
        createdAt: daysAgo1,
        authorName: s.counsellor.fullName,
      }]
      : []

    const communicationMessages: LocalCommunicationMessage[] = s.consent
      ? [
        {
          id: `comm-${idx + 1}-email`,
          content: `Welcome ${firstName}! Here is the admission overview and eligibility guide for ${s.course} at ${s.college}.`,
          sentAt: daysAgo2,
          sender: 'Counsellor',
          senderName: s.counsellor.fullName,
          channel: 'Email',
          status: 'Sent',
        },
        {
          id: `comm-${idx + 1}-wa-in`,
          content: `Thanks! Could you share the ${s.course} scholarship criteria and next counselling slot?`,
          sentAt: new Date(new Date(daysAgo2).getTime() + 3_600_000).toISOString(),
          sender: 'Student',
          senderName: s.name,
          channel: 'WhatsApp',
          status: 'Received',
        },
        {
          id: `comm-${idx + 1}-sms`,
          content: `Reminder: Counselling callback for ${s.course} is scheduled. Reply if you prefer another time.`,
          sentAt: daysAgo1,
          sender: 'Counsellor',
          senderName: s.counsellor.fullName,
          channel: 'SMS',
          status: idx % 3 === 2 ? 'Failed' : 'Sent',
        },
      ]
      : []

    return {
      id,
      studentCode: s.code,
      fullName: s.name,
      phone: s.phone,
      email: s.email,
      city: s.city,
      preferredCity: s.city,
      qualification: s.edu,
      intermediateGroup: null,
      status: s.status,
      followUpStatus: s.status === 'Follow-up' || s.status === 'Interested' ? 'scheduled' : 'none',
      callStatus: s.callStatus,
      consent: s.consent,
      source: s.source,
      priority: 0,
      preferredCourse: s.course,
      preferredCountry: s.country,
      preferredCollege: s.college,
      preferredLanguage: s.language,
      createdAt: daysAgo2,
      updatedAt: daysAgo1,
      assignedCounselorId: s.counsellor.id,
      counsellorName: s.counsellor.fullName,
      callAttemptCount: interactions.filter((i) => i.kind === 'call').length,
      rejectionReason: s.status === 'Not interested' ? 'Already admitted elsewhere' : null,
      rejectionNotes: s.status === 'Not interested' ? (s.notes ?? null) : null,
      nextRetryAt: s.status === 'Not Answered' ? due : null,
      whatsappConsent: s.consent ? 'opted_in' : null,
      preferences: [],
      interactions,
      followUps,
      messages,
      studentNotes,
      communicationMessages,
      consents: s.consent
        ? [
          { channel: 'whatsapp', status: 'opted_in', source: 'registration', recordedAt: daysAgo2 },
          { channel: 'call', status: 'opted_in', source: 'registration', recordedAt: daysAgo2 },
        ]
        : [],
      deletedAt: null,
    }
  })
}

function normalizeStudentRecord(row: LocalStudentRecord): LocalStudentRecord {
  const resolvedName = resolveStudentName(row)
  return {
    ...row,
    fullName: resolvedName,
    preferredCity: row.preferredCity ?? row.city ?? null,
    studentNotes: Array.isArray(row.studentNotes) ? row.studentNotes : [],
    communicationMessages: Array.isArray(row.communicationMessages) ? row.communicationMessages : [],
    interactions: Array.isArray(row.interactions) ? row.interactions : [],
    followUps: Array.isArray(row.followUps) ? row.followUps : [],
    messages: Array.isArray(row.messages) ? row.messages : [],
    preferences: Array.isArray(row.preferences) ? row.preferences : [],
    consents: Array.isArray(row.consents) ? row.consents : [],
  }
}

function readAllStudents(organizationId: string): LocalStudentRecord[] {
  const key = `${STUDENTS_KEY_PREFIX}${organizationId}`
  try {
    const raw = localStorage.getItem(key)
    if (!raw) {
      const seeded = seedInitialStudents(organizationId)
      localStorage.setItem(key, JSON.stringify(seeded))
      return seeded
    }
    const parsed = JSON.parse(raw) as LocalStudentRecord[]
    return Array.isArray(parsed) ? parsed.map(normalizeStudentRecord) : []
  } catch {
    return []
  }
}

function saveAllStudents(organizationId: string, rows: LocalStudentRecord[]): void {
  localStorage.setItem(`${STUDENTS_KEY_PREFIX}${organizationId}`, JSON.stringify(rows))
}

function scopedActiveStudents(): { session: ReturnType<typeof currentLocalSession>; all: LocalStudentRecord[]; visible: LocalStudentRecord[] } {
  const session = currentLocalSession()
  const all = readAllStudents(session.organizationId)
  const active = all.filter((s) => !s.deletedAt)
  const visible = session.role === 'Counselor'
    ? active.filter((s) => s.counsellorName === session.name)
    : active
  return { session, all, visible }
}

function matchesStatus(student: LocalStudentRecord, filterStatus: string): boolean {
  if (filterStatus === 'all') return true
  if (filterStatus === 'Follow-up') {
    return student.status === 'Follow-up' || student.status === 'Callback requested'
  }
  if (filterStatus === 'Not Interested') {
    return student.status.toLowerCase() === 'not interested'
  }
  if (filterStatus === 'Not Answered') {
    return student.status === 'Not Answered' || (
      student.callStatus === 'no_answer'
      && !['Interested', 'Follow-up', 'Callback requested', 'Not interested', 'Opted out', 'Admitted'].includes(student.status)
    )
  }
  return student.status === filterStatus
}

export function localListColleges(): LocalCollege[] {
  return localListCollegesCatalogue()
    .filter((college) => college.status === 'active')
    .map((college) => ({
      id: college.id,
      name: college.name,
      shortName: college.shortName,
      city: college.city || college.location,
      location: college.location,
      country: college.country,
      logoUrl: college.logoUrl,
    }))
}

export function localListCounsellors(): LocalCounsellor[] {
  const { session, visible } = scopedActiveStudents()
  const members = readTeamMembers(session.organizationId)
  return members.map((m) => ({
    id: m.id,
    fullName: m.fullName,
    email: m.email,
    role: 'counselor',
    activeLeads: visible.filter(
      (s) => s.assignedCounselorId === m.id && !['Admitted', 'Not interested', 'Opted out'].includes(s.status),
    ).length,
  }))
}

export function localListStudents(params: {
  q: string
  status: string
  course?: string
  city?: string
  counsellorId?: string
  limit: number
  offset: number
}) {
  const { session, visible } = scopedActiveStudents()
  const teamMap = new Map(readTeamMembers(session.organizationId).map((m) => [m.id, m.fullName]))
  const search = params.q.trim().toLowerCase()
  const digitsQuery = search.replace(/\D/g, '')
  const courseFilter = (params.course ?? 'all').trim().toLowerCase()
  const cityFilter = (params.city ?? 'all').trim().toLowerCase()
  const counsellorFilter = (params.counsellorId ?? 'all').trim()

  const filtered = visible.filter((s) => {
    const resolvedName = resolveStudentName(s).toLowerCase()
    const resolvedCounsellor = (
      s.counsellorName
      ?? (s.assignedCounselorId ? teamMap.get(s.assignedCounselorId) : undefined)
      ?? ''
    ).toLowerCase()
    const resolvedCity = (s.city ?? '').toLowerCase()
    const resolvedPreferredCity = (s.preferredCity ?? '').toLowerCase()
    const resolvedCourse = (s.preferredCourse ?? '').toLowerCase()

    const matchesSearch = !search
      || resolvedName.includes(search)
      || s.phone.toLowerCase().includes(search)
      || (digitsQuery.length > 0 && normalizePhone(s.phone).includes(digitsQuery))
      || (s.email ?? '').toLowerCase().includes(search)
      || s.studentCode.toLowerCase().includes(search)
      || resolvedCounsellor.includes(search)
      || resolvedCity.includes(search)
      || resolvedPreferredCity.includes(search)
      || resolvedCourse.includes(search)

    const matchesCourse = courseFilter === 'all' || resolvedCourse === courseFilter
    const matchesCity = cityFilter === 'all' || resolvedCity === cityFilter || resolvedPreferredCity === cityFilter
    const matchesCounsellor = counsellorFilter === 'all'
      || (counsellorFilter === 'unassigned'
        ? !s.assignedCounselorId && !s.counsellorName
        : s.assignedCounselorId === counsellorFilter || resolvedCounsellor === counsellorFilter.toLowerCase())

    return matchesSearch && matchesStatus(s, params.status) && matchesCourse && matchesCity && matchesCounsellor
  })

  const summary = {
    total: visible.length,
    interested: visible.filter((s) => s.status === 'Interested').length,
    followUp: visible.filter((s) => s.status === 'Follow-up' || s.status === 'Callback requested').length,
    notAnswered: visible.filter((s) => matchesStatus(s, 'Not Answered')).length,
  }

  const filterOptions = {
    courses: Array.from(new Set(visible.map((s) => (s.preferredCourse ?? '').trim()).filter(Boolean))).sort(),
    cities: Array.from(new Set(visible.flatMap((s) => [s.city, s.preferredCity]).map((c) => (c ?? '').trim()).filter(Boolean))).sort(),
  }

  const paged = filtered.slice(params.offset, params.offset + params.limit).map((s) => ({
    ...s,
    counsellorName: s.counsellorName ?? (s.assignedCounselorId ? teamMap.get(s.assignedCounselorId) ?? null : null),
    collegeCount: s.preferences.filter((p) => p.status === 'active').length,
    nextFollowUpAt: s.followUps.find((f) => f.status === 'pending')?.dueAt ?? s.nextRetryAt,
  }))

  return { students: paged, total: filtered.length, summary, filterOptions }
}

export function localGetStudentDetail(studentId: string) {
  const { visible } = scopedActiveStudents()
  const student = visible.find((s) => s.id === studentId)
  if (!student) throw new Error('Student not found.')
  const nextPending = student.followUps.find((f) => f.status === 'pending')
  return {
    student,
    preferences: student.preferences
      .filter((p) => p.status === 'active')
      .slice()
      .sort((a, b) => a.priority - b.priority),
    assignment: student.assignedCounselorId && student.counsellorName
      ? { counsellorId: student.assignedCounselorId, counsellorName: student.counsellorName, assignmentType: 'manual' }
      : null,
    interactions: student.interactions,
    followUps: student.followUps,
    summaries: [],
    messages: student.messages,
    communicationMessages: student.communicationMessages ?? [],
    notes: student.studentNotes ?? [],
    campaigns: [],
    consents: student.consents,
    nextFollowUpAt: nextPending?.dueAt ?? student.nextRetryAt ?? null,
  }
}

export function localCreateStudent(input: {
  fullName: string
  phone: string
  email?: string
  qualification?: string
  city?: string
  preferredCourse?: string
  preferredCountry?: string
  preferredCollege?: string
  preferredLanguage?: string
  source?: string
  consent?: boolean
  assignedCounselorId?: string
}) {
  const { session, all } = scopedActiveStudents()
  const norm = normalizePhone(input.phone)
  if (all.some((s) => !s.deletedAt && normalizePhone(s.phone) === norm)) {
    throw new Error('A student with this phone number already exists.')
  }
  const team = readTeamMembers(session.organizationId)
  const counsellor = team.find((t) => t.id === input.assignedCounselorId) ?? null
  const nextNum = all.reduce((max, row) => {
    const n = Number(row.studentCode.replace(/\D/g, '')) || 0
    return Math.max(max, n)
  }, 0) + 1
  const now = new Date().toISOString()
  const record: LocalStudentRecord = {
    id: makeUuid(),
    studentCode: `STU${String(nextNum).padStart(3, '0')}`,
    fullName: input.fullName,
    phone: input.phone,
    email: input.email || null,
    city: input.city || null,
    preferredCity: input.city || null,
    qualification: input.qualification || null,
    intermediateGroup: null,
    status: 'New',
    followUpStatus: 'none',
    callStatus: 'pending',
    consent: Boolean(input.consent),
    source: input.source || 'manual',
    priority: 0,
    preferredCourse: input.preferredCourse || null,
    preferredCountry: input.preferredCountry || null,
    preferredCollege: input.preferredCollege || null,
    preferredLanguage: input.preferredLanguage || null,
    createdAt: now,
    updatedAt: now,
    assignedCounselorId: counsellor?.id ?? null,
    counsellorName: counsellor?.fullName ?? null,
    callAttemptCount: 0,
    rejectionReason: null,
    rejectionNotes: null,
    nextRetryAt: null,
    whatsappConsent: input.consent ? 'opted_in' : null,
    preferences: [],
    interactions: [],
    followUps: [],
    messages: [],
    studentNotes: [],
    communicationMessages: [],
    consents: input.consent
      ? [
        { channel: 'whatsapp', status: 'opted_in', source: 'registration', recordedAt: now },
        { channel: 'call', status: 'opted_in', source: 'registration', recordedAt: now },
      ]
      : [],
    deletedAt: null,
  }
  saveAllStudents(session.organizationId, [record, ...all])
  return { student: record }
}

function mutateStudent(studentId: string, updater: (student: LocalStudentRecord, session: ReturnType<typeof currentLocalSession>) => LocalStudentRecord): LocalStudentRecord {
  const { session, all } = scopedActiveStudents()
  const idx = all.findIndex((s) => s.id === studentId && !s.deletedAt)
  if (idx < 0) throw new Error('Student not found.')
  const updated = updater(all[idx], session)
  const next = [...all]
  next[idx] = { ...updated, updatedAt: new Date().toISOString() }
  saveAllStudents(session.organizationId, next)
  return next[idx]
}

export function localRecordCallOutcome(studentId: string, input: {
  outcome: string
  followUpDate?: string
  notes?: string
  rejectionReason?: string
}) {
  const now = new Date()
  const lower = input.outcome.trim().toLowerCase()
  const answered = !['no_answer', 'no answer', 'not answered', 'missed', 'no conversation', 'busy', 'failed'].includes(lower)
  let nextStatus = 'Contacted'
  if (answered) {
    if (lower.includes('not interested')) nextStatus = 'Not interested'
    else if (lower.includes('interested')) nextStatus = 'Interested'
    else if (lower.includes('follow-up') || lower.includes('follow up') || lower.includes('callback')) nextStatus = 'Follow-up'
  } else {
    nextStatus = 'Not Answered'
  }
  const student = mutateStudent(studentId, (current, session) => {
    const dueAt = input.followUpDate
      ? new Date(`${input.followUpDate}T10:00:00`).toISOString()
      : nextStatus === 'Follow-up'
        ? new Date(now.getTime() + 86_400_000).toISOString()
        : null
    const shouldSchedule = nextStatus !== 'Not interested' && (Boolean(dueAt) || nextStatus === 'Follow-up')
    const followUps = [...current.followUps]
    if (shouldSchedule && dueAt) {
      followUps.unshift({
        id: makeUuid(),
        kind: 'call',
        sequence: followUps.length + 1,
        dueAt,
        status: 'pending',
        notes: input.notes ?? `Scheduled from call outcome (${input.outcome})`,
        completedAt: null,
        createdAt: now.toISOString(),
        counsellorName: session.name,
      })
    }
    return {
      ...current,
      status: nextStatus,
      callStatus: answered ? 'answered' : 'no_answer',
      followUpStatus: shouldSchedule ? 'scheduled' : current.followUpStatus,
      callAttemptCount: current.callAttemptCount + 1,
      rejectionReason: nextStatus === 'Not interested' ? (input.rejectionReason ?? 'No longer interested') : null,
      rejectionNotes: nextStatus === 'Not interested' ? (input.notes ?? null) : null,
      nextRetryAt: !answered ? new Date(now.getTime() + 3_600_000).toISOString() : null,
      followUps,
      interactions: [
        {
          id: makeUuid(),
          kind: 'call',
          direction: 'outbound',
          outcome: input.outcome,
          notes: input.notes ?? null,
          durationSeconds: null,
          occurredAt: now.toISOString(),
          counsellorName: session.name,
        },
        ...current.interactions,
      ],
    }
  })
  return { student, retry: null }
}

export function localSavePreferences(studentId: string, input: {
  preferredCourse?: string
  preferredCountry?: string
  preferredCollege?: string
  preferredCity?: string
  preferredLanguage?: string
  collegeId?: string
}) {
  const colleges = localListColleges()
  const matched = input.collegeId ? colleges.find((c) => c.id === input.collegeId) : undefined
  const collegeName = input.preferredCollege?.trim() || matched?.name || null
  const cityName = input.preferredCity?.trim() || null
  const student = mutateStudent(studentId, (current, session) => {
    const prefs = [...current.preferences]
    if (matched) {
      const exists = prefs.find((p) => p.collegeId === matched.id && p.status === 'active')
      if (!exists) {
        prefs.push({
          id: makeUuid(),
          collegeId: matched.id,
          collegeName: matched.name,
          courseId: null,
          courseName: input.preferredCourse ?? null,
          priority: prefs.length + 1,
          interestLevel: 'medium',
          status: 'active',
          notes: cityName ? `Preferred city: ${cityName}` : null,
        })
      }
    }
    const summaryParts = [
      input.preferredCourse ? `Course: ${input.preferredCourse}` : null,
      input.preferredCountry ? `Country: ${input.preferredCountry}` : null,
      cityName ? `City: ${cityName}` : null,
      collegeName ? `College: ${collegeName}` : null,
      input.preferredLanguage ? `Language: ${input.preferredLanguage}` : null,
    ].filter(Boolean)
    return {
      ...current,
      preferredCourse: input.preferredCourse?.trim() || current.preferredCourse,
      preferredCountry: input.preferredCountry?.trim() || current.preferredCountry,
      preferredCollege: collegeName || current.preferredCollege,
      preferredCity: cityName || current.preferredCity || current.city,
      preferredLanguage: input.preferredLanguage?.trim() || current.preferredLanguage,
      coursePreferences: current.coursePreferences
        ? {
          ...current.coursePreferences,
          interestedCourse: input.preferredCourse?.trim() || current.coursePreferences.interestedCourse,
          preferredCountry: input.preferredCountry?.trim() || current.coursePreferences.preferredCountry,
          preferredCity: cityName || current.coursePreferences.preferredCity,
          preferredLanguage: input.preferredLanguage?.trim() || current.coursePreferences.preferredLanguage,
        }
        : current.coursePreferences,
      preferences: prefs,
      interactions: [
        {
          id: makeUuid(),
          kind: 'status_change',
          direction: null,
          outcome: 'Preferences updated',
          notes: summaryParts.join(' · ') || null,
          durationSeconds: null,
          occurredAt: new Date().toISOString(),
          counsellorName: session.name,
        },
        ...current.interactions,
      ],
    }
  })
  return { student }
}

export function localWithdrawPreference(studentId: string, preferenceId: string) {
  const student = mutateStudent(studentId, (current, session) => {
    const target = current.preferences.find((p) => p.id === preferenceId && p.status === 'active')
    const updatedPrefs = current.preferences.map((p) =>
      p.id === preferenceId ? { ...p, status: 'withdrawn' } : p,
    )
    const activeRemaining = updatedPrefs
      .filter((p) => p.status === 'active')
      .sort((a, b) => a.priority - b.priority)
    return {
      ...current,
      preferredCollege: activeRemaining[0]?.collegeName ?? current.preferredCollege,
      preferences: updatedPrefs,
      interactions: target
        ? [
          {
            id: makeUuid(),
            kind: 'status_change',
            direction: null,
            outcome: 'College Preference Removed',
            notes: `Removed ${target.collegeName}`,
            durationSeconds: null,
            occurredAt: new Date().toISOString(),
            counsellorName: session.name,
          },
          ...current.interactions,
        ]
        : current.interactions,
    }
  })
  return { student }
}

export function localAddCollegePreference(
  studentId: string,
  input: {
    collegeId: string
    priority: number
    courseName?: string
    interestLevel?: 'low' | 'medium' | 'high'
    notes?: string
  },
) {
  const colleges = localListColleges()
  const college = colleges.find((c) => c.id === input.collegeId)
  if (!college) throw new Error('Selected college was not found in the Colleges Catalogue.')

  const student = mutateStudent(studentId, (current, session) => {
    const activePrefs = current.preferences.filter((p) => p.status === 'active')
    if (activePrefs.some((p) => p.collegeId === college.id || p.collegeName.toLowerCase() === college.name.toLowerCase())) {
      throw new Error(`${college.name} is already added to this student's preferences.`)
    }
    const nextPrefs = [
      ...current.preferences,
      {
        id: makeUuid(),
        collegeId: college.id,
        collegeName: college.name,
        courseId: null,
        courseName: input.courseName?.trim() || current.preferredCourse || null,
        priority: input.priority,
        interestLevel: input.interestLevel ?? 'high',
        status: 'active',
        notes: input.notes?.trim() || null,
      },
    ]
    const sortedActive = nextPrefs
      .filter((p) => p.status === 'active')
      .sort((a, b) => a.priority - b.priority)
    const choiceLabel = input.priority === 1 ? 'First Choice' : input.priority === 2 ? 'Second Choice' : input.priority === 3 ? 'Third Choice' : `Priority ${input.priority}`
    return {
      ...current,
      preferredCollege: sortedActive[0]?.collegeName ?? college.name,
      preferences: nextPrefs,
      interactions: [
        {
          id: makeUuid(),
          kind: 'status_change',
          direction: null,
          outcome: 'College Preference Added',
          notes: `${college.name} (${choiceLabel})`,
          durationSeconds: null,
          occurredAt: new Date().toISOString(),
          counsellorName: session.name,
        },
        ...current.interactions,
      ],
    }
  })
  return { student }
}

export function localUpdateCollegePreferencePriority(
  studentId: string,
  preferenceId: string,
  priority: number,
) {
  const student = mutateStudent(studentId, (current, session) => {
    const target = current.preferences.find((p) => p.id === preferenceId && p.status === 'active')
    if (!target) throw new Error('College preference not found.')
    const nextPrefs = current.preferences.map((p) =>
      p.id === preferenceId ? { ...p, priority } : p,
    )
    const sortedActive = nextPrefs
      .filter((p) => p.status === 'active')
      .sort((a, b) => a.priority - b.priority)
    const choiceLabel = priority === 1 ? 'First Choice' : priority === 2 ? 'Second Choice' : priority === 3 ? 'Third Choice' : `Priority ${priority}`
    return {
      ...current,
      preferredCollege: sortedActive[0]?.collegeName ?? current.preferredCollege,
      preferences: nextPrefs,
      interactions: [
        {
          id: makeUuid(),
          kind: 'status_change',
          direction: null,
          outcome: 'College Preference Updated',
          notes: `${target.collegeName} set to ${choiceLabel}`,
          durationSeconds: null,
          occurredAt: new Date().toISOString(),
          counsellorName: session.name,
        },
        ...current.interactions,
      ],
    }
  })
  return { student }
}

export function localUpdateStudentProfile(
  studentId: string,
  input: {
    fullName?: string
    phone?: string
    email?: string | null
    parentName?: string | null
    website?: string | null
    city?: string | null
    preferredCity?: string | null
    preferredCollege?: string | null
    educationDetails?: LocalEducationDetails
    coursePreferences?: LocalCoursePreferences
    updatedSections?: string[]
  },
) {
  const { all } = scopedActiveStudents()
  if (input.fullName !== undefined) {
    const trimmedName = input.fullName.trim()
    if (trimmedName.length === 0) {
      throw new Error('Full Name is required.')
    }
    if (trimmedName.length < 2) {
      throw new Error('Full Name is required (at least 2 characters).')
    }
  }
  if (input.phone !== undefined) {
    const norm = normalizePhone(input.phone)
    if (norm.length < 10) {
      throw new Error('Enter a valid phone number with at least 10 digits.')
    }
    if (all.some((s) => s.id !== studentId && !s.deletedAt && normalizePhone(s.phone) === norm)) {
      throw new Error('Another student already uses this phone number.')
    }
  }

  const student = mutateStudent(studentId, (current, session) => {
    const nextEducation = input.educationDetails
      ? { ...input.educationDetails }
      : current.educationDetails
    const nextCourse = input.coursePreferences
      ? { ...input.coursePreferences }
      : current.coursePreferences
    const sectionsNote = input.updatedSections?.length
      ? `Updated: ${input.updatedSections.join(', ')}`
      : 'Student profile details saved'

    return {
      ...current,
      fullName: input.fullName !== undefined ? input.fullName.trim() : current.fullName,
      phone: input.phone !== undefined ? input.phone.trim() : current.phone,
      email: input.email !== undefined ? (input.email?.trim() || null) : current.email,
      parentName: input.parentName !== undefined ? (input.parentName?.trim() || null) : current.parentName,
      website: input.website !== undefined ? (input.website?.trim() || null) : current.website,
      city: input.city !== undefined ? (input.city?.trim() || null) : current.city,
      preferredCity: input.preferredCity !== undefined
        ? (input.preferredCity?.trim() || null)
        : nextCourse?.preferredCity?.trim() || current.preferredCity || (input.city !== undefined ? (input.city?.trim() || null) : current.city),
      preferredCollege: input.preferredCollege !== undefined ? (input.preferredCollege?.trim() || null) : current.preferredCollege,
      qualification: nextEducation?.qualification || current.qualification,
      intermediateGroup: nextEducation?.stream || current.intermediateGroup,
      educationDetails: nextEducation,
      preferredCourse: nextCourse?.interestedCourse || current.preferredCourse,
      preferredCountry: nextCourse?.preferredCountry || current.preferredCountry,
      preferredLanguage: nextCourse?.preferredLanguage || current.preferredLanguage,
      interests: nextCourse?.additionalInterests ?? current.interests,
      coursePreferences: nextCourse,
      interactions: [
        {
          id: makeUuid(),
          kind: 'status_change',
          direction: null,
          outcome: 'Student Profile Updated',
          notes: sectionsNote,
          durationSeconds: null,
          occurredAt: new Date().toISOString(),
          counsellorName: session.name,
        },
        ...current.interactions,
      ],
    }
  })
  return { student }
}

export function localAssignCounsellor(studentId: string, counsellorId: string) {
  const { session } = scopedActiveStudents()
  const member = readTeamMembers(session.organizationId).find((m) => m.id === counsellorId)
  if (!member) throw new Error('Counsellor not found.')
  mutateStudent(studentId, (current, actor) => ({
    ...current,
    assignedCounselorId: member.id,
    counsellorName: member.fullName,
    interactions: [
      {
        id: makeUuid(),
        kind: 'status_change',
        direction: null,
        outcome: 'Counsellor Assigned',
        notes: `Assigned to ${member.fullName}`,
        durationSeconds: null,
        occurredAt: new Date().toISOString(),
        counsellorName: actor.name,
      },
      ...current.interactions,
    ],
  }))
}

export function localRejectStudent(studentId: string, reason: string, notes?: string) {
  mutateStudent(studentId, (current, session) => ({
    ...current,
    status: 'Not interested',
    rejectionReason: reason,
    rejectionNotes: notes ?? null,
    followUpStatus: 'none',
    nextRetryAt: null,
    interactions: [
      {
        id: makeUuid(),
        kind: 'call',
        direction: 'outbound',
        outcome: 'Not interested',
        notes: notes ?? reason,
        durationSeconds: null,
        occurredAt: new Date().toISOString(),
        counsellorName: session.name,
      },
      ...current.interactions,
    ],
  }))
}

export function localReactivateStudent(studentId: string) {
  mutateStudent(studentId, (current) => ({
    ...current,
    status: 'New',
    callStatus: 'reactivated',
    followUpStatus: 'none',
    rejectionReason: null,
    rejectionNotes: null,
    nextRetryAt: null,
  }))
}

export function localArchiveStudent(studentId: string) {
  mutateStudent(studentId, (current) => ({
    ...current,
    deletedAt: new Date().toISOString(),
  }))
}

export function localRecordConsent(studentId: string, channel: string, decision: 'opted_in' | 'opted_out') {
  const now = new Date().toISOString()
  mutateStudent(studentId, (current) => {
    const consents = current.consents.filter((c) => c.channel !== channel)
    consents.push({ channel, status: decision, source: 'counselor_portal', recordedAt: now })
    return {
      ...current,
      consent: channel === 'whatsapp' || channel === 'call' ? decision === 'opted_in' : current.consent,
      whatsappConsent: channel === 'whatsapp' ? decision : current.whatsappConsent,
      consents,
    }
  })
}

export function localCreateFollowUp(studentId: string, dueAt: string, notes?: string) {
  const now = new Date().toISOString()
  mutateStudent(studentId, (current, session) => ({
    ...current,
    followUpStatus: 'scheduled',
    followUps: [
      {
        id: makeUuid(),
        kind: 'call',
        sequence: current.followUps.length + 1,
        dueAt,
        status: 'pending',
        notes: notes ?? null,
        completedAt: null,
        createdAt: now,
        counsellorName: session.name,
      },
      ...current.followUps,
    ],
  }))
}

export function localCompleteFollowUp(studentId: string, followUpId: string, nextStatus: 'completed' | 'cancelled') {
  mutateStudent(studentId, (current, session) => {
    const target = current.followUps.find((f) => f.id === followUpId)
    const updatedFollowUps = current.followUps.map((f) => f.id === followUpId
      ? { ...f, status: nextStatus, completedAt: nextStatus === 'completed' ? new Date().toISOString() : f.completedAt }
      : f)
    const hasPending = updatedFollowUps.some((f) => f.status === 'pending')
    return {
      ...current,
      followUpStatus: hasPending ? 'scheduled' : 'none',
      followUps: updatedFollowUps,
      interactions: target
        ? [
          {
            id: makeUuid(),
            kind: 'follow_up',
            direction: null,
            outcome: nextStatus === 'completed' ? 'Follow-up Completed' : 'Follow-up Cancelled',
            notes: target.notes ?? `Follow-up #${target.sequence} marked ${nextStatus}`,
            durationSeconds: null,
            occurredAt: new Date().toISOString(),
            counsellorName: session.name,
          },
          ...current.interactions,
        ]
        : current.interactions,
    }
  })
}

export function localUpdateFollowUp(
  studentId: string,
  followUpId: string,
  input: {
    dueAt?: string
    notes?: string
    kind?: string
    status?: 'pending' | 'completed' | 'cancelled'
  },
) {
  mutateStudent(studentId, (current, session) => {
    const existing = current.followUps.find((f) => f.id === followUpId)
    if (!existing) throw new Error('Follow-up not found.')
    const nextStatus = input.status ?? existing.status
    const nextDue = input.dueAt ?? existing.dueAt
    const nextNotes = input.notes !== undefined ? (input.notes.trim() || null) : existing.notes
    const updatedFollowUps = current.followUps.map((f) => (f.id === followUpId
      ? {
        ...f,
        dueAt: nextDue,
        notes: nextNotes,
        kind: input.kind ?? f.kind,
        status: nextStatus,
        completedAt: nextStatus === 'completed' ? (f.completedAt ?? new Date().toISOString()) : null,
      }
      : f))
    const hasPending = updatedFollowUps.some((f) => f.status === 'pending')
    return {
      ...current,
      followUpStatus: hasPending ? 'scheduled' : 'none',
      followUps: updatedFollowUps,
      interactions: [
        {
          id: makeUuid(),
          kind: 'follow_up',
          direction: null,
          outcome: 'Follow-up Rescheduled',
          notes: nextNotes ?? `Updated follow-up #${existing.sequence}`,
          durationSeconds: null,
          occurredAt: new Date().toISOString(),
          counsellorName: session.name,
        },
        ...current.interactions,
      ],
    }
  })
}

export function localChangeStudentStatus(studentId: string, nextStatus: string, notes?: string) {
  mutateStudent(studentId, (current, session) => ({
    ...current,
    status: nextStatus,
    followUpStatus: nextStatus === 'Follow-up' ? 'scheduled' : nextStatus === 'Not interested' ? 'none' : current.followUpStatus,
    rejectionReason: nextStatus === 'Not interested' ? (current.rejectionReason ?? 'Marked via status update') : null,
    interactions: [
      {
        id: makeUuid(),
        kind: 'status_change',
        direction: null,
        outcome: `Status changed to ${nextStatus}`,
        notes: notes?.trim() || `Status updated from ${current.status} to ${nextStatus}`,
        durationSeconds: null,
        occurredAt: new Date().toISOString(),
        counsellorName: session.name,
      },
      ...current.interactions,
    ],
  }))
}

export function localAddStudentNote(studentId: string, text: string): LocalStudentNote {
  const clean = text.trim()
  if (!clean) throw new Error('Please enter a note before saving.')
  const now = new Date().toISOString()
  let createdNote: LocalStudentNote | null = null
  mutateStudent(studentId, (current, session) => {
    const note: LocalStudentNote = {
      id: makeUuid(),
      text: clean,
      createdAt: now,
      authorName: session.name,
    }
    createdNote = note
    return {
      ...current,
      studentNotes: [note, ...(current.studentNotes ?? [])],
      interactions: [
        {
          id: makeUuid(),
          kind: 'note',
          direction: null,
          outcome: 'Note Added',
          notes: clean,
          durationSeconds: null,
          occurredAt: now,
          counsellorName: session.name,
        },
        ...current.interactions,
      ],
    }
  })
  if (!createdNote) throw new Error('Unable to save note.')
  return createdNote
}

export function localAddCommunicationMessage(
  studentId: string,
  input: {
    content: string
    channel?: MessageChannel
    sender?: MessageSenderRole
    status?: MessageDeliveryStatus
  },
): LocalCommunicationMessage {
  const clean = input.content.trim()
  if (!clean) throw new Error('Please enter a message before sending.')
  const now = new Date().toISOString()
  const channel: MessageChannel = input.channel ?? 'SMS'
  const sender: MessageSenderRole = input.sender ?? 'Counsellor'
  const status: MessageDeliveryStatus = input.status ?? (sender === 'Student' ? 'Received' : 'Sent')
  let createdMessage: LocalCommunicationMessage | null = null

  mutateStudent(studentId, (current, session) => {
    const entry: LocalCommunicationMessage = {
      id: makeUuid(),
      content: clean,
      sentAt: now,
      sender,
      senderName: sender === 'Student' ? current.fullName : session.name,
      channel,
      status,
    }
    createdMessage = entry
    return {
      ...current,
      communicationMessages: [...(current.communicationMessages ?? []), entry],
      interactions: [
        {
          id: makeUuid(),
          kind: 'message',
          direction: sender === 'Student' ? 'inbound' : 'outbound',
          outcome: `${channel} ${status}`,
          notes: clean,
          durationSeconds: null,
          occurredAt: now,
          counsellorName: session.name,
        },
        ...current.interactions,
      ],
    }
  })

  if (!createdMessage) throw new Error('Unable to save message.')
  return createdMessage
}

export function localBulkStudentAction(
  studentIds: string[],
  action:
    | { type: 'assign'; counsellorId: string }
    | { type: 'status'; status: string }
    | { type: 'reject'; reason: string; notes?: string }
    | { type: 'archive' },
): number {
  const uniqueIds = Array.from(new Set(studentIds))
  let affected = 0
  for (const id of uniqueIds) {
    if (action.type === 'assign') {
      localAssignCounsellor(id, action.counsellorId)
      affected += 1
    } else if (action.type === 'status') {
      localChangeStudentStatus(id, action.status, 'Updated via bulk action')
      affected += 1
    } else if (action.type === 'reject') {
      localRejectStudent(id, action.reason, action.notes)
      affected += 1
    } else if (action.type === 'archive') {
      localArchiveStudent(id)
      affected += 1
    }
  }
  return affected
}

export function localSendWhatsAppMock(studentId: string, body: string) {
  const now = new Date().toISOString()
  const messageId = makeUuid()
  mutateStudent(studentId, (current, session) => {
    const waRow = current.consents.find((c) => c.channel === 'whatsapp')
    const allowed = waRow ? waRow.status === 'opted_in' : current.consent
    if (!allowed) {
      throw new Error('WhatsApp message blocked: no_consent.')
    }
    return {
      ...current,
      messages: [
        ...current.messages,
        {
          id: messageId,
          status: 'sent',
          provider: 'mock',
          direction: 'outbound',
          senderName: session.name,
          toPhone: current.phone,
          payload: { body },
          error: null,
          sentAt: now,
          createdAt: now,
        },
      ],
      interactions: [
        {
          id: makeUuid(),
          kind: 'whatsapp',
          direction: 'outbound',
          outcome: 'Demo WhatsApp sent (not delivered)',
          notes: body,
          durationSeconds: null,
          occurredAt: now,
          counsellorName: session.name,
        },
        ...current.interactions,
      ],
    }
  })
  return { messageId, status: 'sent', live: false }
}

export function localResetStudents(): { reset: boolean; archivedCount: number; restoredCount: number } {
  const { session, all } = scopedActiveStudents()
  const activeCount = all.filter((s) => !s.deletedAt).length
  const fresh = seedInitialStudents(session.organizationId)
  saveAllStudents(session.organizationId, fresh)
  return { reset: true, archivedCount: activeCount, restoredCount: fresh.length }
}
