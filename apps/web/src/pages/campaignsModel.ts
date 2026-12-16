export type CampaignStatus = 'Active' | 'Paused' | 'Completed' | 'Draft'
export type CampaignType = 'Call Campaign' | 'WhatsApp Campaign' | 'Email Campaign' | 'Multi-channel'

export interface Campaign {
  id: string
  name: string
  description: string
  audience: string
  source: string
  language: string
  campaignType: CampaignType
  startDate: string
  endDate: string
  targetLeads: number
  totalLeads: number
  status: CampaignStatus
  calls: number
  connected: number
  appointments: number
  interested?: number
  admissions?: number
  createdAt?: string
  updatedAt?: string
}

export interface LeadFunnelStage {
  key: 'total_leads' | 'calls_made' | 'connected_calls' | 'interested_students' | 'admissions'
  label: string
  count: number
  conversionFromPrev: number | null
  shareOfTotal: number
  color: string
}

export type CampaignScheduleStatus = 'Scheduled' | 'Active' | 'Completed'

export interface CampaignSchedule {
  id: string
  campaignId: string
  campaignName: string
  startDate: string
  endDate: string
  callingStartTime: string
  callingEndTime: string
  status: CampaignScheduleStatus
  updatedAt: string
}

export interface CampaignScheduleInput {
  id?: string
  campaignId: string
  campaignName: string
  startDate: string
  endDate: string
  callingStartTime: string
  callingEndTime: string
  status?: CampaignScheduleStatus
}

export interface CampaignScheduleErrors {
  campaignId?: string
  startDate?: string
  endDate?: string
  callingStartTime?: string
  callingEndTime?: string
  summary?: string
}

export interface CampaignDraftInput {
  name: string
  description: string
  source: string
  startDate: string
  endDate: string
  targetLeads: string
  campaignType: CampaignType
  status: CampaignStatus
  language?: string
}

export interface CampaignFormErrors {
  summary?: string
  name?: string
  startDate?: string
  endDate?: string
  targetLeads?: string
}

export const CAMPAIGN_STATUSES: CampaignStatus[] = ['Active', 'Paused', 'Completed', 'Draft']

export const CAMPAIGN_TYPES: CampaignType[] = [
  'Call Campaign',
  'WhatsApp Campaign',
  'Email Campaign',
  'Multi-channel',
]

export const CAMPAIGN_SOURCES = [
  'Website',
  'Meta Ads',
  'Website + Meta',
  'Google Ads',
  'College Referral',
  'Walk-in / Manual',
  'CSV Import',
]

export const initialCampaigns: Campaign[] = [
  {
    id: 'ca-1',
    name: 'October admissions follow-up',
    description: 'Follow up with website and Meta enquiries',
    audience: 'Website + Meta enquiries',
    source: 'Website + Meta',
    language: 'English, Telugu',
    campaignType: 'Call Campaign',
    startDate: '2026-12-01',
    endDate: '2026-12-14',
    targetLeads: 50,
    totalLeads: 18,
    status: 'Active',
    calls: 18,
    connected: 14,
    appointments: 3,
    createdAt: '2026-11-28T09:00:00.000Z',
  },
  {
    id: 'ca-2',
    name: 'Engineering enquiries',
    description: 'Reach intermediate college referrals',
    audience: 'Intermediate college referrals',
    source: 'College Referral',
    language: 'Telugu, English',
    campaignType: 'Call Campaign',
    startDate: '2026-11-25',
    endDate: '2026-12-10',
    targetLeads: 25,
    totalLeads: 11,
    status: 'Completed',
    calls: 11,
    connected: 9,
    appointments: 2,
    createdAt: '2026-11-22T09:00:00.000Z',
  },
  {
    id: 'ca-3',
    name: 'Study abroad interest',
    description: 'Students interested in study abroad',
    audience: 'Website form',
    source: 'Website',
    language: 'English',
    campaignType: 'Call Campaign',
    startDate: '2026-12-20',
    endDate: '2026-12-31',
    targetLeads: 30,
    totalLeads: 0,
    status: 'Draft',
    calls: 0,
    connected: 0,
    appointments: 0,
    createdAt: '2026-12-01T09:00:00.000Z',
  },
]

export function normalizeCampaignStatus(raw: string | undefined): CampaignStatus {
  const lower = (raw ?? '').trim().toLowerCase()
  if (lower === 'active' || lower === 'scheduled') return 'Active'
  if (lower === 'completed' || lower === 'demo complete') return 'Completed'
  if (lower === 'paused') return 'Paused'
  return 'Draft'
}

export function normalizeCampaignType(raw: string | undefined): CampaignType {
  if (raw && (CAMPAIGN_TYPES as string[]).includes(raw)) return raw as CampaignType
  return 'Call Campaign'
}

export function normalizeCampaign(raw: Partial<Campaign> & { id: string; name: string }): Campaign {
  const seed = initialCampaigns.find((item) => item.id === raw.id)
  const calls = typeof raw.calls === 'number' && Number.isFinite(raw.calls) ? raw.calls : (seed?.calls ?? 0)
  const totalLeads = typeof raw.totalLeads === 'number' && Number.isFinite(raw.totalLeads)
    ? raw.totalLeads
    : calls
  return {
    id: raw.id,
    name: raw.name,
    description: raw.description ?? raw.audience ?? seed?.description ?? 'Outreach campaign',
    audience: raw.audience ?? raw.description ?? seed?.audience ?? 'Consented eligible leads',
    source: raw.source ?? seed?.source ?? 'Website',
    language: raw.id === 'ca-1' && !raw.updatedAt ? 'English, Telugu' : (raw.language ?? seed?.language ?? 'English'),
    campaignType: normalizeCampaignType(raw.campaignType),
    startDate: raw.startDate ?? seed?.startDate ?? '2026-12-01',
    endDate: raw.endDate ?? seed?.endDate ?? '2026-12-31',
    targetLeads: typeof raw.targetLeads === 'number' && Number.isFinite(raw.targetLeads)
      ? raw.targetLeads
      : (seed?.targetLeads ?? Math.max(totalLeads, 50)),
    totalLeads,
    status: normalizeCampaignStatus(raw.status),
    calls,
    connected: typeof raw.connected === 'number' && Number.isFinite(raw.connected) ? raw.connected : (seed?.connected ?? 0),
    appointments: typeof raw.appointments === 'number' && Number.isFinite(raw.appointments) ? raw.appointments : (seed?.appointments ?? 0),
    createdAt: raw.createdAt ?? seed?.createdAt,
    updatedAt: raw.updatedAt,
  }
}

export function validateCampaignDraft(
  draft: CampaignDraftInput,
  existingCampaigns: Campaign[],
  editingId?: string,
): CampaignFormErrors {
  const errors: CampaignFormErrors = {}
  const trimmedName = draft.name.trim()
  if (trimmedName.length < 2) {
    errors.name = 'Campaign Name is required (at least 2 characters).'
  } else {
    const duplicate = existingCampaigns.find(
      (item) => item.id !== editingId && item.name.trim().toLowerCase() === trimmedName.toLowerCase(),
    )
    if (duplicate) {
      errors.name = `A campaign named "${duplicate.name}" already exists.`
    }
  }

  if (!draft.startDate) {
    errors.startDate = 'Start Date is required.'
  }
  if (!draft.endDate) {
    errors.endDate = 'End Date is required.'
  }
  if (draft.startDate && draft.endDate && draft.endDate < draft.startDate) {
    errors.endDate = 'End Date must be on or after Start Date.'
  }

  const rawTarget = draft.targetLeads.trim()
  if (rawTarget !== '') {
    const parsed = Number(rawTarget)
    if (!Number.isFinite(parsed) || parsed < 0 || !Number.isInteger(parsed)) {
      errors.targetLeads = 'Target Leads must be a valid whole number (0 or more).'
    }
  }

  if (Object.keys(errors).length > 0) {
    errors.summary = 'Please fix the highlighted fields before saving.'
  }
  return errors
}

export function formatCampaignDate(isoDate: string | undefined): string {
  if (!isoDate) return '—'
  const date = new Date(`${isoDate}T12:00:00`)
  if (Number.isNaN(date.getTime())) return isoDate
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function roundPct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0
  return Math.round((numerator / denominator) * 1000) / 10
}

export function computeLeadConversionFunnel(campaigns: Campaign[]): {
  stages: LeadFunnelStage[]
  overallConversionRate: number
} {
  const totalLeads = campaigns.reduce((sum, c) => sum + Math.max(0, c.totalLeads, c.calls), 0)
  const callsMade = campaigns.reduce((sum, c) => sum + Math.max(0, c.calls), 0)
  const connectedCalls = campaigns.reduce((sum, c) => sum + Math.max(0, Math.min(c.connected, c.calls || c.connected)), 0)
  const interestedStudents = campaigns.reduce((sum, c) => {
    const fallback = Math.round(c.connected * 0.65)
    const val = typeof c.interested === 'number' ? c.interested : fallback
    return sum + Math.max(0, Math.min(val, c.connected))
  }, 0)
  const admissions = campaigns.reduce((sum, c) => {
    const val = typeof c.admissions === 'number' ? c.admissions : c.appointments
    return sum + Math.max(0, val)
  }, 0)

  const stages: LeadFunnelStage[] = [
    {
      key: 'total_leads',
      label: 'Total Leads',
      count: totalLeads,
      conversionFromPrev: null,
      shareOfTotal: totalLeads > 0 ? 100 : 0,
      color: '#4f46e5',
    },
    {
      key: 'calls_made',
      label: 'Calls Made',
      count: callsMade,
      conversionFromPrev: roundPct(callsMade, totalLeads),
      shareOfTotal: roundPct(callsMade, totalLeads),
      color: '#2563eb',
    },
    {
      key: 'connected_calls',
      label: 'Connected Calls',
      count: connectedCalls,
      conversionFromPrev: roundPct(connectedCalls, callsMade),
      shareOfTotal: roundPct(connectedCalls, totalLeads),
      color: '#10b981',
    },
    {
      key: 'interested_students',
      label: 'Interested Students',
      count: interestedStudents,
      conversionFromPrev: roundPct(interestedStudents, connectedCalls),
      shareOfTotal: roundPct(interestedStudents, totalLeads),
      color: '#f59e0b',
    },
    {
      key: 'admissions',
      label: 'Admissions / Conversions',
      count: admissions,
      conversionFromPrev: roundPct(admissions, interestedStudents),
      shareOfTotal: roundPct(admissions, totalLeads),
      color: '#7c3aed',
    },
  ]

  return {
    stages,
    overallConversionRate: roundPct(admissions, totalLeads),
  }
}

const SCHEDULES_KEY = 'vilasat-local-campaign-schedules-v1'

export function deriveScheduleStatus(
  startDate: string,
  endDate: string,
  todayIso = new Date().toISOString().slice(0, 10),
): CampaignScheduleStatus {
  if (endDate && endDate < todayIso) return 'Completed'
  if (startDate && startDate > todayIso) return 'Scheduled'
  return 'Active'
}

export function validateCampaignSchedule(input: CampaignScheduleInput): CampaignScheduleErrors {
  const errors: CampaignScheduleErrors = {}
  if (!input.campaignId.trim()) {
    errors.campaignId = 'Please select a campaign.'
  }
  if (!input.startDate) {
    errors.startDate = 'Start date is required.'
  }
  if (!input.endDate) {
    errors.endDate = 'End date is required.'
  }
  if (input.startDate && input.endDate && input.endDate < input.startDate) {
    errors.endDate = 'End date cannot be earlier than start date.'
  }
  if (!input.callingStartTime) {
    errors.callingStartTime = 'Calling start time is required.'
  }
  if (!input.callingEndTime) {
    errors.callingEndTime = 'Calling end time is required.'
  }
  if (input.callingStartTime && input.callingEndTime && input.callingEndTime <= input.callingStartTime) {
    errors.callingEndTime = 'Calling end time must be after calling start time.'
  }
  if (Object.keys(errors).length > 0) {
    errors.summary = 'Please fix the highlighted schedule validation errors.'
  }
  return errors
}

function seedInitialSchedules(campaigns: Campaign[]): CampaignSchedule[] {
  const now = new Date().toISOString()
  const source = campaigns.length > 0 ? campaigns : initialCampaigns
  const first = source[0]
  const second = source[1]
  const third = source[2]
  const seeds: CampaignSchedule[] = []

  if (first) {
    seeds.push({
      id: 'sch-ca-1',
      campaignId: first.id,
      campaignName: first.name,
      startDate: '2026-12-10',
      endDate: '2026-12-31',
      callingStartTime: '09:00',
      callingEndTime: '18:00',
      status: 'Active',
      updatedAt: now,
    })
  }
  if (second) {
    seeds.push({
      id: 'sch-ca-2',
      campaignId: second.id,
      campaignName: second.name,
      startDate: '2026-11-25',
      endDate: '2026-12-10',
      callingStartTime: '10:00',
      callingEndTime: '17:00',
      status: 'Completed',
      updatedAt: now,
    })
  }
  if (third) {
    seeds.push({
      id: 'sch-ca-3',
      campaignId: third.id,
      campaignName: third.name,
      startDate: '2026-12-20',
      endDate: '2027-01-05',
      callingStartTime: '09:30',
      callingEndTime: '18:30',
      status: 'Scheduled',
      updatedAt: now,
    })
  }
  return seeds
}

export function localListCampaignSchedules(campaigns: Campaign[]): CampaignSchedule[] {
  try {
    const raw = localStorage.getItem(SCHEDULES_KEY)
    if (!raw) {
      const seeded = seedInitialSchedules(campaigns)
      localStorage.setItem(SCHEDULES_KEY, JSON.stringify(seeded))
      return seeded
    }
    const parsed = JSON.parse(raw) as CampaignSchedule[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function localSaveCampaignSchedule(
  campaigns: Campaign[],
  input: CampaignScheduleInput,
): CampaignSchedule[] {
  const errors = validateCampaignSchedule(input)
  if (Object.keys(errors).length > 0) {
    throw new Error(errors.endDate ?? errors.callingEndTime ?? errors.summary ?? 'Invalid campaign schedule.')
  }
  const current = localListCampaignSchedules(campaigns)
  const resolvedStatus = input.status ?? deriveScheduleStatus(input.startDate, input.endDate)
  const now = new Date().toISOString()

  let next: CampaignSchedule[]
  if (input.id && current.some((item) => item.id === input.id)) {
    next = current.map((item) => (item.id === input.id
      ? {
        ...item,
        campaignId: input.campaignId,
        campaignName: input.campaignName,
        startDate: input.startDate,
        endDate: input.endDate,
        callingStartTime: input.callingStartTime,
        callingEndTime: input.callingEndTime,
        status: resolvedStatus,
        updatedAt: now,
      }
      : item))
  } else {
    const record: CampaignSchedule = {
      id: `sch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      campaignId: input.campaignId,
      campaignName: input.campaignName,
      startDate: input.startDate,
      endDate: input.endDate,
      callingStartTime: input.callingStartTime,
      callingEndTime: input.callingEndTime,
      status: resolvedStatus,
      updatedAt: now,
    }
    next = [record, ...current]
  }
  localStorage.setItem(SCHEDULES_KEY, JSON.stringify(next))
  return next
}

export function localDeleteCampaignSchedule(campaigns: Campaign[], scheduleId: string): CampaignSchedule[] {
  const current = localListCampaignSchedules(campaigns)
  const next = current.filter((item) => item.id !== scheduleId)
  localStorage.setItem(SCHEDULES_KEY, JSON.stringify(next))
  return next
}

export function formatCallingTime(hhmm: string): string {
  const [hRaw, mRaw] = hhmm.split(':')
  const h = Number(hRaw)
  const m = Number(mRaw)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm
  const period = h >= 12 ? 'PM' : 'AM'
  const hour12 = h % 12 === 0 ? 12 : h % 12
  return `${String(hour12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`
}
