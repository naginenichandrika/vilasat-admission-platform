// Frontend-only persistence adapter used in Local Demo / Mock Mode
// (when VITE_API_BASE_URL is unset or ?mock=1 is active).
// When real API mode is active, CollegesPage uses /v1/colleges endpoints exclusively.

import vitHydImg from '../assets/colleges/vit-hyd.svg'
import dsmBlrImg from '../assets/colleges/dsm-blr.svg'
import svmasImg from '../assets/colleges/svmas.svg'
import scdmPuneImg from '../assets/colleges/scdm-pune.svg'
import globalDeskImg from '../assets/colleges/global-desk.svg'
import defaultCampusImg from '../assets/colleges/default-campus.svg'

export type CollegeStatus = 'active' | 'inactive'

export interface LocalCourseRecord {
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
  status: 'active' | 'archived'
}

export interface LocalCollegeRecord {
  id: string
  name: string
  shortName: string
  description: string
  logoUrl: string
  galleryImages?: string[]
  country: string
  state: string
  city: string
  location: string
  address: string
  contactPerson: string
  contactPhone: string
  contactEmail: string
  website: string
  callerIdentity?: string
  placements?: Record<string, unknown>
  hostelDetails?: string
  courses: LocalCourseRecord[]
  eligibilityQualification: string
  eligibilityMinMarks: string
  eligibilityEntranceExam: string
  admissionProcess: string
  applicationInstructions: string
  admissionContact: string
  status: CollegeStatus
  isDemo: boolean
  createdAt: string
  updatedAt: string
}

export interface CollegeInputPayload {
  name: string
  shortName: string
  description: string
  logoUrl: string
  galleryImages?: string[]
  country: string
  state: string
  city: string
  address: string
  contactPerson: string
  contactPhone: string
  contactEmail: string
  website: string
  callerIdentity?: string
  placements?: Record<string, unknown>
  hostelDetails?: string
  courses: Array<{
    id?: string
    name: string
    specialization?: string
    degree: string
    duration: string
    eligibility: string
    fees: string
    hostelFeePaise?: number
    transportFeePaise?: number
    otherFeePaise?: number
    scholarshipDetails?: string
    entranceExam?: string
    admissionRequirements?: string
  }>
  eligibilityQualification: string
  eligibilityMinMarks: string
  eligibilityEntranceExam: string
  admissionProcess: string
  applicationInstructions: string
  admissionContact: string
  status: CollegeStatus
}

export interface CampusImagePreset {
  id: string
  label: string
  url: string
}

export const CAMPUS_IMAGE_PRESETS: CampusImagePreset[] = [
  { id: 'vit-hyd', label: 'Modern Tech Campus', url: vitHydImg },
  { id: 'dsm-blr', label: 'Management Tower', url: dsmBlrImg },
  { id: 'svmas', label: 'Medical Institute', url: svmasImg },
  { id: 'scdm-pune', label: 'Design & Media Studio', url: scdmPuneImg },
  { id: 'global-desk', label: 'Global University Quad', url: globalDeskImg },
  { id: 'default', label: 'Classic Academic Hall', url: defaultCampusImg },
]

export const DEFAULT_CAMPUS_IMAGE = defaultCampusImg

export function resolveCollegeImage(url: string | null | undefined): string {
  const trimmed = (url ?? '').trim()
  return trimmed || DEFAULT_CAMPUS_IMAGE
}

const SESSION_KEY = 'vilasat-local-session-v1'
const COLLEGES_KEY_PREFIX = 'vilasat-local-colleges-v1-'

function currentOrganizationId(): string {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { organizationId?: string }
      if (parsed && typeof parsed === 'object' && parsed.organizationId) {
        return parsed.organizationId
      }
    }
  } catch {
    // ignore invalid local session
  }
  return 'org-demo'
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `col-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function formatCollegeLocation(city: string, state: string, country?: string): string {
  const cleanCity = city.trim()
  const cleanState = state.trim()
  if (cleanCity.toLowerCase() === 'international') return 'International'
  if (cleanCity && cleanState) return `${cleanCity}, ${cleanState}`
  if (cleanCity) return cleanCity
  if (cleanState) return cleanState
  return (country ?? '').trim() || 'Location pending'
}

function seedInitialColleges(): LocalCollegeRecord[] {
  const now = new Date().toISOString()
  return [
    {
      id: 'col-vit-hyd',
      name: 'Vilasat Institute of Technology',
      shortName: 'VIT Hyd',
      description: 'Sample demo engineering and technology institute offering undergraduate and postgraduate programs in computer science and emerging technologies.',
      logoUrl: vitHydImg,
      galleryImages: [vitHydImg, defaultCampusImg, globalDeskImg],
      country: 'India',
      state: 'Telangana',
      city: 'Hyderabad',
      location: 'Hyderabad, Telangana',
      address: 'Knowledge Park Campus, Madhapur, Hyderabad, Telangana 500081 (Demo)',
      contactPerson: 'Admissions Office (Demo)',
      contactPhone: '+91 98765 43210',
      contactEmail: 'admissions@vit.ac.in',
      website: 'https://vit.ac.in',
      courses: [
        {
          id: 'crs-vit-btech',
          name: 'B.Tech',
          degree: 'Bachelor of Technology',
          duration: '4 Years',
          eligibility: '10+2 with 60%+ marks (PCM)',
          fees: '₹1,80,000 / year (Demo)',
          entranceExam: 'Valid entrance exam score (JEE / EAMCET — Demo)',
          admissionRequirements: '10+2 marks memo, JEE/EAMCET rank card, transfer certificate, and ID proof.',
          status: 'active',
        },
        {
          id: 'crs-vit-mtech',
          name: 'M.Tech',
          degree: 'Master of Technology',
          duration: '2 Years',
          eligibility: 'B.Tech / B.E. with 60%+ marks',
          fees: '₹1,40,000 / year (Demo)',
          entranceExam: 'GATE / Institutional Entrance (Demo)',
          admissionRequirements: 'B.Tech provisional/degree certificate, GATE scorecard, and statement of purpose.',
          status: 'active',
        },
      ],
      eligibilityQualification: '10+2 with PCM for B.Tech; B.Tech / B.E. for M.Tech (Demo data)',
      eligibilityMinMarks: '10+2 with 60%+ marks (Demo data)',
      eligibilityEntranceExam: 'Valid entrance exam score (Demo data)',
      admissionProcess: 'Apply online through official website (Demo data)',
      applicationInstructions: 'Demo instructions: Submit academic transcripts, valid entrance scorecard, and ID proof via the official admissions portal.',
      admissionContact: 'VIT Hyd Admissions Desk · +91 98765 43210 (Demo)',
      status: 'active',
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'col-dsm-blr',
      name: 'Deccan School of Management',
      shortName: 'DSM Blr',
      description: 'Sample demo management school focused on postgraduate business administration, analytics, and leadership.',
      logoUrl: dsmBlrImg,
      galleryImages: [dsmBlrImg, defaultCampusImg, vitHydImg],
      country: 'India',
      state: 'Karnataka',
      city: 'Bengaluru',
      location: 'Bengaluru, Karnataka',
      address: '14th Cross, Outer Ring Road, Bellandur, Bengaluru, Karnataka 560103 (Demo)',
      contactPerson: 'PG Admissions Desk (Demo)',
      contactPhone: '+91 80 4123 7890',
      contactEmail: 'admissions@deccanschool.edu.in',
      website: 'https://deccanschool.edu.in',
      courses: [
        {
          id: 'crs-dsm-mba',
          name: 'MBA',
          degree: 'Master of Business Administration',
          duration: '2 Years',
          eligibility: "Bachelor's degree with 55%+ marks",
          fees: '₹2,60,000 / year (Demo)',
          entranceExam: 'CAT / MAT / CMAT / KMAT (Demo)',
          admissionRequirements: 'Graduation marksheets, CAT/MAT/CMAT scorecard, SOP, and personal interview.',
          status: 'active',
        },
        {
          id: 'crs-dsm-pgdm',
          name: 'PGDM Business Analytics',
          degree: 'Post Graduate Diploma in Management',
          duration: '2 Years',
          eligibility: "Bachelor's degree with 50%+ marks & Mathematics/Statistics",
          fees: '₹2,35,000 / year (Demo)',
          entranceExam: 'CAT / XAT / CMAT / Institutional Test (Demo)',
          admissionRequirements: 'Online application, aptitude score, and analytical case interview.',
          status: 'active',
        },
      ],
      eligibilityQualification: "Recognized Bachelor's degree in any discipline (Demo data)",
      eligibilityMinMarks: '55%+ aggregate marks in graduation (Demo data)',
      eligibilityEntranceExam: 'Valid CAT / MAT / CMAT score & interview (Demo data)',
      admissionProcess: 'Online application followed by shortlist and personal interview (Demo data)',
      applicationInstructions: 'Demo instructions: Upload graduation marksheets, valid entrance scorecard, and statement of purpose.',
      admissionContact: 'DSM Blr Admissions · admissions@deccanschool.edu.in (Demo)',
      status: 'active',
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'col-svmas',
      name: 'Sri Venkateswara Medical & Allied Sciences',
      shortName: 'SVMAS',
      description: 'Sample demo medical and allied health sciences institution offering clinical and nursing degree programs.',
      logoUrl: svmasImg,
      galleryImages: [svmasImg, defaultCampusImg, scdmPuneImg],
      country: 'India',
      state: 'Andhra Pradesh',
      city: 'Tirupati',
      location: 'Tirupati, Andhra Pradesh',
      address: 'Alipiri Bypass Road, Tirupati, Andhra Pradesh 517507 (Demo)',
      contactPerson: 'Health Sciences Cell (Demo)',
      contactPhone: '+91 877 224 5678',
      contactEmail: 'admissions@svmas.edu.in',
      website: 'https://svmas.edu.in',
      courses: [
        {
          id: 'crs-svmas-nursing',
          name: 'B.Sc Nursing',
          degree: 'Bachelor of Science in Nursing',
          duration: '4 Years',
          eligibility: '10+2 BiPC with 50%+ marks',
          fees: '₹1,15,000 / year (Demo)',
          entranceExam: 'NEET / State Allied Health Entrance (Demo)',
          admissionRequirements: '10+2 BiPC marks memo, NEET/State rank card, medical fitness certificate.',
          status: 'active',
        },
        {
          id: 'crs-svmas-bpt',
          name: 'BPT Physiotherapy',
          degree: 'Bachelor of Physiotherapy',
          duration: '4.5 Years',
          eligibility: '10+2 BiPC with 50%+ marks',
          fees: '₹1,05,000 / year (Demo)',
          entranceExam: 'State Allied Health Counselling (Demo)',
          admissionRequirements: '10+2 BiPC transcripts, transfer certificate, and counselling allotment order.',
          status: 'active',
        },
      ],
      eligibilityQualification: '10+2 / Intermediate with Physics, Chemistry & Biology (Demo data)',
      eligibilityMinMarks: '50%+ marks in PCB subjects (Demo data)',
      eligibilityEntranceExam: 'Valid NEET UG or State Nursing Entrance rank (Demo data)',
      admissionProcess: 'State counselling and institutional document verification (Demo data)',
      applicationInstructions: 'Demo instructions: Keep BiPC marks memo, entrance rank card, and transfer certificate ready for verification.',
      admissionContact: 'SVMAS Admissions Cell · +91 877 224 5678 (Demo)',
      status: 'active',
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'col-scdm-pune',
      name: 'Sahyadri College of Design & Media',
      shortName: 'SCDM Pune',
      description: 'Sample demo creative arts, communication design, and media production institute.',
      logoUrl: scdmPuneImg,
      galleryImages: [scdmPuneImg, defaultCampusImg, dsmBlrImg],
      country: 'India',
      state: 'Maharashtra',
      city: 'Pune',
      location: 'Pune, Maharashtra',
      address: 'Law College Road, Erandwane, Pune, Maharashtra 411004 (Demo)',
      contactPerson: 'Portfolio & Design Desk (Demo)',
      contactPhone: '+91 20 2543 8910',
      contactEmail: 'hello@sahyadridesign.edu.in',
      website: 'https://sahyadridesign.edu.in',
      courses: [
        {
          id: 'crs-scdm-bdes',
          name: 'B.Des Communication Design',
          degree: 'Bachelor of Design',
          duration: '4 Years',
          eligibility: '10+2 in any stream with 50%+ marks',
          fees: '₹1,95,000 / year (Demo)',
          entranceExam: 'Design Aptitude Test & Portfolio Review (Demo)',
          admissionRequirements: '10+2 marksheet, 6–10 original design works portfolio, and studio interview.',
          status: 'active',
        },
        {
          id: 'crs-scdm-mdes',
          name: 'M.Des UX Design',
          degree: 'Master of Design',
          duration: '2 Years',
          eligibility: "Bachelor's degree in Design/Engineering/Arts with 55%+ marks",
          fees: '₹2,10,000 / year (Demo)',
          entranceExam: 'CEED / SCDM Design Interview (Demo)',
          admissionRequirements: 'UG degree transcripts, UX case study portfolio, and faculty review.',
          status: 'active',
        },
      ],
      eligibilityQualification: '10+2 in any stream from a recognized board (Demo data)',
      eligibilityMinMarks: '50%+ aggregate marks in 10+2 (Demo data)',
      eligibilityEntranceExam: 'Design Aptitude Test & creative portfolio review (Demo data)',
      admissionProcess: 'Online application with portfolio link and studio interview (Demo data)',
      applicationInstructions: 'Demo instructions: Submit 6–10 original design works along with 10+2 academic records.',
      admissionContact: 'SCDM Pune Desk · hello@sahyadridesign.edu.in (Demo)',
      status: 'active',
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'col-global-desk',
      name: 'Top Global Partner Universities',
      shortName: 'Global Desk',
      description: 'Sample demo international university partner network covering undergraduate and graduate admissions across USA, UK, and Canada.',
      logoUrl: globalDeskImg,
      galleryImages: [globalDeskImg, defaultCampusImg, vitHydImg],
      country: 'USA / UK / Canada',
      state: 'Global Network',
      city: 'International',
      location: 'International',
      address: 'Global Admissions Advisory Desk, Partner Network (Demo)',
      contactPerson: 'Overseas Advisory Team (Demo)',
      contactPhone: '+91 40 4890 1122',
      contactEmail: 'globaldesk@vilasat.ai',
      website: 'https://vilasat.ai',
      courses: [
        {
          id: 'crs-global-ms',
          name: 'MS Computer Science',
          degree: 'Master of Science',
          duration: '2 Years',
          eligibility: "Bachelor's degree (65%+) & English proficiency test",
          fees: 'Varies by partner university (Demo)',
          entranceExam: 'IELTS / TOEFL / GRE as applicable (Demo)',
          admissionRequirements: 'Official UG transcripts, 2 LORs, SOP, resume, and IELTS/TOEFL score.',
          status: 'active',
        },
        {
          id: 'crs-global-bs',
          name: 'B.S. Data Science',
          degree: 'Bachelor of Science',
          duration: '3–4 Years',
          eligibility: '10+2 with Mathematics (70%+) & English proficiency',
          fees: '₹18,00,000 / year approx. (Demo)',
          entranceExam: 'SAT (optional) & IELTS / TOEFL (Demo)',
          admissionRequirements: 'High school transcripts, personal essay, counsellor recommendation, and IELTS/TOEFL.',
          status: 'active',
        },
      ],
      eligibilityQualification: "4-year Bachelor's degree or equivalent in relevant stream (Demo data)",
      eligibilityMinMarks: '65%+ / 3.0 GPA equivalent depending on university (Demo data)',
      eligibilityEntranceExam: 'IELTS (6.5+) or TOEFL; GRE where required (Demo data)',
      admissionProcess: 'Profile review, university shortlisting, SOP prep, and online submission (Demo data)',
      applicationInstructions: 'Demo instructions: Share transcripts, resume, SOP draft, and English test scores with the Global Desk counsellor.',
      admissionContact: 'Global Desk Advisory · globaldesk@vilasat.ai (Demo)',
      status: 'active',
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
  ]
}

function deduplicateById(rows: LocalCollegeRecord[]): LocalCollegeRecord[] {
  const seen = new Set<string>()
  const unique: LocalCollegeRecord[] = []
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || seen.has(row.id)) continue
    seen.add(row.id)
    unique.push(row)
  }
  return unique
}

function normalizeGallery(logoUrl: string, galleryImages?: string[]): string[] {
  const primary = resolveCollegeImage(logoUrl)
  const list = Array.isArray(galleryImages)
    ? galleryImages.map((u) => u.trim()).filter(Boolean)
    : []
  const deduped = Array.from(new Set([primary, ...list]))
  return deduped.length > 0 ? deduped : [primary]
}

function normalizeCollegeRecord(row: LocalCollegeRecord): LocalCollegeRecord {
  return {
    ...row,
    galleryImages: normalizeGallery(row.logoUrl, row.galleryImages),
    courses: Array.isArray(row.courses) ? row.courses : [],
  }
}

export function readAllLocalColleges(): LocalCollegeRecord[] {
  const orgId = currentOrganizationId()
  const key = `${COLLEGES_KEY_PREFIX}${orgId}`
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) {
      const seeded = seedInitialColleges()
      localStorage.setItem(key, JSON.stringify(seeded))
      return seeded
    }
    const parsed = JSON.parse(raw) as LocalCollegeRecord[]
    if (!Array.isArray(parsed)) return []
    return deduplicateById(parsed).map(normalizeCollegeRecord)
  } catch {
    return []
  }
}

function saveAllLocalColleges(rows: LocalCollegeRecord[]): void {
  const orgId = currentOrganizationId()
  localStorage.setItem(`${COLLEGES_KEY_PREFIX}${orgId}`, JSON.stringify(deduplicateById(rows)))
}

export function localListCollegesCatalogue(): LocalCollegeRecord[] {
  return readAllLocalColleges()
}

export function localGetCollegeDetail(collegeId: string): LocalCollegeRecord {
  const colleges = readAllLocalColleges()
  const found = colleges.find((c) => c.id === collegeId)
  if (!found) throw new Error('College not found.')
  return found
}

export function localFindDuplicateCollege(
  name: string,
  shortName: string,
  excludeCollegeId?: string,
): string | null {
  const colleges = readAllLocalColleges()
  const normName = name.trim().toLowerCase()
  const normShort = shortName.trim().toLowerCase()
  for (const existing of colleges) {
    if (excludeCollegeId && existing.id === excludeCollegeId) continue
    if (existing.name.trim().toLowerCase() === normName) {
      return `A college named "${existing.name}" already exists in the catalogue.`
    }
    if (normShort && existing.shortName.trim().toLowerCase() === normShort) {
      return `Short name "${existing.shortName}" is already used by "${existing.name}".`
    }
  }
  return null
}

function buildCourses(inputCourses: CollegeInputPayload['courses']): LocalCourseRecord[] {
  return inputCourses
    .filter((c) => c.name.trim().length > 0)
    .map((c) => ({
      id: c.id || makeUuid(),
      name: c.name.trim(),
      specialization: c.specialization?.trim() || undefined,
      degree: c.degree.trim() || 'Degree',
      duration: c.duration.trim() || 'Not specified',
      eligibility: c.eligibility.trim() || 'Details pending (Demo)',
      fees: c.fees.trim() || 'Not specified',
      hostelFeePaise: c.hostelFeePaise,
      transportFeePaise: c.transportFeePaise,
      otherFeePaise: c.otherFeePaise,
      scholarshipDetails: c.scholarshipDetails?.trim() || undefined,
      entranceExam: c.entranceExam?.trim() || undefined,
      admissionRequirements: c.admissionRequirements?.trim() || undefined,
      status: 'active',
    }))
}

export function localCreateCollege(input: CollegeInputPayload): LocalCollegeRecord {
  const duplicate = localFindDuplicateCollege(input.name, input.shortName)
  if (duplicate) throw new Error(duplicate)

  const now = new Date().toISOString()
  const all = readAllLocalColleges()
  const location = formatCollegeLocation(input.city, input.state, input.country)
  const resolvedLogo = resolveCollegeImage(input.logoUrl)
  const record: LocalCollegeRecord = {
    id: makeUuid(),
    name: input.name.trim(),
    shortName: input.shortName.trim() || input.name.trim().slice(0, 12),
    description: input.description.trim() || 'Local mock college record (unverified demo entry).',
    logoUrl: resolvedLogo,
    galleryImages: normalizeGallery(resolvedLogo, input.galleryImages),
    country: input.country.trim() || 'India',
    state: input.state.trim(),
    city: input.city.trim(),
    location,
    address: input.address.trim() || location,
    contactPerson: input.contactPerson.trim() || 'Admissions Office',
    contactPhone: input.contactPhone.trim(),
    contactEmail: input.contactEmail.trim(),
    website: input.website.trim(),
    callerIdentity: input.callerIdentity?.trim() || '',
    placements: input.placements ?? {},
    hostelDetails: input.hostelDetails?.trim() || '',
    courses: buildCourses(input.courses),
    eligibilityQualification: input.eligibilityQualification.trim() || 'Not specified (Demo placeholder)',
    eligibilityMinMarks: input.eligibilityMinMarks.trim() || 'Not specified (Demo placeholder)',
    eligibilityEntranceExam: input.eligibilityEntranceExam.trim() || 'Not specified (Demo placeholder)',
    admissionProcess: input.admissionProcess.trim() || 'Contact admissions office or apply online (Demo placeholder)',
    applicationInstructions: input.applicationInstructions.trim() || 'Submit academic transcripts and required documents.',
    admissionContact: input.admissionContact.trim() || input.contactEmail.trim() || input.contactPhone.trim() || 'Admissions Desk',
    status: input.status,
    isDemo: false,
    createdAt: now,
    updatedAt: now,
  }
  saveAllLocalColleges([...all, record])
  return record
}

export function localUpdateCollege(collegeId: string, input: CollegeInputPayload): LocalCollegeRecord {
  const duplicate = localFindDuplicateCollege(input.name, input.shortName, collegeId)
  if (duplicate) throw new Error(duplicate)

  const all = readAllLocalColleges()
  const index = all.findIndex((c) => c.id === collegeId)
  if (index < 0) throw new Error('College not found.')
  const existing = all[index]
  const now = new Date().toISOString()
  const location = formatCollegeLocation(input.city, input.state, input.country)

  const resolvedLogo = resolveCollegeImage(input.logoUrl)
  const updated: LocalCollegeRecord = {
    ...existing,
    name: input.name.trim(),
    shortName: input.shortName.trim() || input.name.trim().slice(0, 12),
    description: input.description.trim() || existing.description,
    logoUrl: resolvedLogo,
    galleryImages: normalizeGallery(resolvedLogo, input.galleryImages ?? existing.galleryImages),
    country: input.country.trim() || 'India',
    state: input.state.trim(),
    city: input.city.trim(),
    location,
    address: input.address.trim(),
    contactPerson: input.contactPerson.trim(),
    contactPhone: input.contactPhone.trim(),
    contactEmail: input.contactEmail.trim(),
    website: input.website.trim(),
    callerIdentity: input.callerIdentity?.trim() || '',
    placements: input.placements ?? {},
    hostelDetails: input.hostelDetails?.trim() || '',
    courses: buildCourses(input.courses),
    eligibilityQualification: input.eligibilityQualification.trim() || 'Not specified (Demo placeholder)',
    eligibilityMinMarks: input.eligibilityMinMarks.trim() || 'Not specified (Demo placeholder)',
    eligibilityEntranceExam: input.eligibilityEntranceExam.trim() || 'Not specified (Demo placeholder)',
    admissionProcess: input.admissionProcess.trim() || 'Not specified (Demo placeholder)',
    applicationInstructions: input.applicationInstructions.trim() || 'Not specified (Demo placeholder)',
    admissionContact: input.admissionContact.trim() || 'Admissions Desk',
    status: input.status,
    updatedAt: now,
  }

  const next = [...all]
  next[index] = updated
  saveAllLocalColleges(next)
  return updated
}

export function localSetCollegeStatus(collegeId: string, status: CollegeStatus): LocalCollegeRecord {
  const all = readAllLocalColleges()
  const index = all.findIndex((c) => c.id === collegeId)
  if (index < 0) throw new Error('College not found.')
  const next = [...all]
  next[index] = {
    ...next[index],
    status,
    updatedAt: new Date().toISOString(),
  }
  saveAllLocalColleges(next)
  return next[index]
}

export function localDeleteCollege(collegeId: string): void {
  const all = readAllLocalColleges()
  const next = all.filter((c) => c.id !== collegeId)
  if (next.length === all.length) throw new Error('College not found.')
  saveAllLocalColleges(next)
}

export function localAddCourse(
  collegeId: string,
  courseInput: {
    name: string
    specialization?: string
    degree: string
    duration: string
    eligibility: string
    fees: string
    hostelFeePaise?: number
    transportFeePaise?: number
    otherFeePaise?: number
    scholarshipDetails?: string
    entranceExam?: string
    admissionRequirements?: string
  },
): LocalCollegeRecord {
  const cleanName = courseInput.name.trim()
  if (cleanName.length < 2) throw new Error('Course Name is required (at least 2 characters).')
  const all = readAllLocalColleges()
  const index = all.findIndex((c) => c.id === collegeId)
  if (index < 0) throw new Error('College not found.')
  const existing = all[index]
  const newCourse: LocalCourseRecord = {
    id: makeUuid(),
    name: cleanName,
    specialization: courseInput.specialization?.trim() || undefined,
    degree: courseInput.degree.trim() || 'Degree',
    duration: courseInput.duration.trim() || 'Not specified',
    eligibility: courseInput.eligibility.trim() || 'Details pending (Demo)',
    fees: courseInput.fees.trim() || 'Not specified',
    hostelFeePaise: courseInput.hostelFeePaise,
    transportFeePaise: courseInput.transportFeePaise,
    otherFeePaise: courseInput.otherFeePaise,
    scholarshipDetails: courseInput.scholarshipDetails?.trim() || undefined,
    entranceExam: courseInput.entranceExam?.trim() || undefined,
    admissionRequirements: courseInput.admissionRequirements?.trim() || undefined,
    status: 'active',
  }
  const updated: LocalCollegeRecord = {
    ...existing,
    courses: [...existing.courses, newCourse],
    updatedAt: new Date().toISOString(),
  }
  const next = [...all]
  next[index] = updated
  saveAllLocalColleges(next)
  return updated
}

export function localUpdateCourse(
  collegeId: string,
  courseId: string,
  courseInput: {
    name: string
    specialization?: string
    degree: string
    duration: string
    eligibility: string
    fees: string
    hostelFeePaise?: number
    transportFeePaise?: number
    otherFeePaise?: number
    scholarshipDetails?: string
    entranceExam?: string
    admissionRequirements?: string
  },
): LocalCollegeRecord {
  const cleanName = courseInput.name.trim()
  if (cleanName.length < 2) throw new Error('Course Name is required (at least 2 characters).')
  const all = readAllLocalColleges()
  const index = all.findIndex((c) => c.id === collegeId)
  if (index < 0) throw new Error('College not found.')
  const existing = all[index]
  const courseIdx = existing.courses.findIndex((c) => c.id === courseId)
  if (courseIdx < 0) throw new Error('Course not found.')
  const updatedCourses = existing.courses.map((c) => (c.id === courseId
    ? {
      ...c,
      name: cleanName,
      specialization: courseInput.specialization?.trim() || undefined,
      degree: courseInput.degree.trim() || 'Degree',
      duration: courseInput.duration.trim() || 'Not specified',
      eligibility: courseInput.eligibility.trim() || 'Details pending (Demo)',
      fees: courseInput.fees.trim() || 'Not specified',
      hostelFeePaise: courseInput.hostelFeePaise,
      transportFeePaise: courseInput.transportFeePaise,
      otherFeePaise: courseInput.otherFeePaise,
      scholarshipDetails: courseInput.scholarshipDetails?.trim() || undefined,
      entranceExam: courseInput.entranceExam?.trim() || undefined,
      admissionRequirements: courseInput.admissionRequirements?.trim() || undefined,
    }
    : c))
  const updated: LocalCollegeRecord = {
    ...existing,
    courses: updatedCourses,
    updatedAt: new Date().toISOString(),
  }
  const next = [...all]
  next[index] = updated
  saveAllLocalColleges(next)
  return updated
}

export function localDeleteCourse(collegeId: string, courseId: string): LocalCollegeRecord {
  const all = readAllLocalColleges()
  const index = all.findIndex((c) => c.id === collegeId)
  if (index < 0) throw new Error('College not found.')
  const existing = all[index]
  const nextCourses = existing.courses.filter((c) => c.id !== courseId)
  if (nextCourses.length === existing.courses.length) throw new Error('Course not found.')
  const updated: LocalCollegeRecord = {
    ...existing,
    courses: nextCourses,
    updatedAt: new Date().toISOString(),
  }
  const next = [...all]
  next[index] = updated
  saveAllLocalColleges(next)
  return updated
}

export function localResetColleges(): LocalCollegeRecord[] {
  const fresh = seedInitialColleges()
  saveAllLocalColleges(fresh)
  return fresh
}
