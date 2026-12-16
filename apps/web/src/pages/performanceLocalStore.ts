import { apiRequest } from '../apiClient'
import { initialCampaigns, normalizeCampaign, type Campaign } from './campaignsModel'

function isoDateToday(): string {
  return new Date().toISOString().slice(0, 10)
}

function isoDateDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
}

const SESSION_KEY = 'vilasat-local-session-v1'
const WORKSPACE_KEY = 'vilasat-local-workspace-v1'
const WORKSPACES_KEY = 'vilasat-local-tenant-workspaces-v1'
const TEAM_KEY = 'vilasat-local-team-v1'
const PERF_STORAGE_PREFIX = 'vilasat-local-performance-v1-'
const STUDENTS_KEY_PREFIX = 'vilasat-local-students-v2-'

export interface PerformanceFilterParams {
  startDate: string
  endDate: string
  counsellorId: string
  campaignId: string
}

export interface PerformanceOption {
  id: string
  label: string
}

export interface PerformanceKpis {
  totalLeads: number
  totalCalls: number
  connectedCalls: number
  interestedStudents: number
  conversions: number
  totalLeadsDeltaPct: number | null
  totalCallsDeltaPct: number | null
  connectedCallsDeltaPct: number | null
  interestedDeltaPct: number | null
  conversionsDeltaPct: number | null
}

export interface DailyCallTrendPoint {
  date: string
  label: string
  calls: number
  connected: number
}

export interface LeadStatusSlice {
  key: 'connected' | 'interested' | 'pending' | 'not_interested' | 'converted'
  label: 'Connected' | 'Interested' | 'Pending' | 'Not Interested' | 'Converted'
  count: number
  percentage: number
  color: string
}

export interface CampaignPerformanceRow {
  campaignId: string
  campaignName: string
  leads: number
  conversions: number
  calls: number
}

export interface CounsellorPerformanceRow {
  counsellorId: string
  counsellorName: string
  callsCompleted: number
  interestedLeads: number
  followUps: number
  conversionRate: number
  admissions: number
  callMinutes: number
}

export interface PerformanceDashboardData {
  source: 'mock' | 'api'
  filtersApplied: PerformanceFilterParams
  kpis: PerformanceKpis
  dailyCallsTrend: DailyCallTrendPoint[]
  leadStatusBreakdown: LeadStatusSlice[]
  campaignPerformance: CampaignPerformanceRow[]
  counsellorPerformance: CounsellorPerformanceRow[]
  counsellors: PerformanceOption[]
  campaigns: PerformanceOption[]
  insights: string[]
  lastUpdated: string
  isDemoData: boolean
}

export interface MockPerformanceEvent {
  id: string
  date: string // YYYY-MM-DD
  counsellorId: string
  counsellorName: string
  campaignId: string
  campaignName: string
  totalLeads: number
  callsCompleted: number
  connectedCalls: number
  interestedLeads: number
  followUps: number
  pendingLeads: number
  notInterestedLeads: number
  admissions: number
  callMinutes: number
}

export function defaultPerformanceFilters(): PerformanceFilterParams {
  return {
    startDate: isoDateDaysAgo(30),
    endDate: isoDateToday(),
    counsellorId: 'all',
    campaignId: 'all',
  }
}

export function calculateConversionRate(admissions: number, callsCompleted: number): number {
  if (!Number.isFinite(admissions) || !Number.isFinite(callsCompleted) || callsCompleted <= 0) {
    return 0
  }
  return Number(((admissions / callsCompleted) * 100).toFixed(1))
}

function getLocalSessionOrg(): { organizationId: string; name: string } {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { organizationId?: string; name?: string }
      if (parsed && typeof parsed === 'object') {
        return {
          organizationId: parsed.organizationId || 'org-demo',
          name: parsed.name || 'Ananya Sharma',
        }
      }
    }
  } catch {
    // ignore invalid local session
  }
  return { organizationId: 'org-demo', name: 'Ananya Sharma' }
}

function readLocalCampaigns(organizationId: string): Campaign[] {
  try {
    const tenantRaw = localStorage.getItem(WORKSPACES_KEY)
    if (tenantRaw) {
      const tenantMap = JSON.parse(tenantRaw) as Record<string, { campaigns?: Campaign[] }>
      const rows = tenantMap?.[organizationId]?.campaigns
      if (Array.isArray(rows) && rows.length > 0) {
        return rows.map((c) => normalizeCampaign(c))
      }
    }
    const raw = localStorage.getItem(WORKSPACE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { campaigns?: Campaign[] }
      if (Array.isArray(parsed?.campaigns) && parsed.campaigns.length > 0) {
        return parsed.campaigns.map((c) => normalizeCampaign(c))
      }
    }
  } catch {
    // ignore malformed storage
  }
  return initialCampaigns
}

function readLocalCounsellors(organizationId: string): Array<{ id: string; name: string }> {
  const defaults = [
    { id: 'coun-asha', name: 'Asha Nair' },
    { id: 'coun-vikram', name: 'Vikram Rao' },
    { id: 'coun-meera', name: 'Meera Kulkarni' },
    { id: 'team-priya', name: 'Priya Nair' },
    { id: 'team-kiran', name: 'Kiran Rao' },
  ]
  try {
    const raw = localStorage.getItem(TEAM_KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Array<{ id: string; organizationId: string; name: string; active?: boolean }>
    if (!Array.isArray(parsed)) return defaults
    const fromTeam = parsed
      .filter((m) => m.organizationId === organizationId && m.active !== false)
      .map((m) => ({ id: m.id, name: m.name }))
    if (fromTeam.length === 0) return defaults
    const merged = [...fromTeam]
    for (const d of defaults) {
      if (!merged.some((item) => item.name.toLowerCase() === d.name.toLowerCase())) {
        merged.push(d)
      }
    }
    return merged
  } catch {
    return defaults
  }
}

function shiftDateFromToday(daysAgo: number): string {
  return isoDateDaysAgo(daysAgo)
}

function seedMockPerformanceEvents(organizationId: string): MockPerformanceEvent[] {
  const campaigns = readLocalCampaigns(organizationId)
  const october = campaigns.find((c) => c.name.toLowerCase().includes('october')) ?? campaigns[0]
  const engineering = campaigns.find((c) => c.name.toLowerCase().includes('engineering')) ?? campaigns[1] ?? october

  const rows: Array<Omit<MockPerformanceEvent, 'id' | 'date'> & { daysAgo: number }> = [
    // Current 14-day window (0..13 days ago): Connected (~42%), Interested (~33%), Pending (~12%), Not Interested (~8%), Converted (~5%)
    { daysAgo: 0, counsellorId: 'coun-asha', counsellorName: 'Asha Nair', campaignId: october.id, campaignName: october.name, totalLeads: 34, callsCompleted: 34, connectedCalls: 29, interestedLeads: 11, followUps: 7, pendingLeads: 4, notInterestedLeads: 3, admissions: 6, callMinutes: 192 },
    { daysAgo: 0, counsellorId: 'coun-vikram', counsellorName: 'Vikram Rao', campaignId: engineering.id, campaignName: engineering.name, totalLeads: 26, callsCompleted: 26, connectedCalls: 21, interestedLeads: 8, followUps: 5, pendingLeads: 3, notInterestedLeads: 2, admissions: 4, callMinutes: 146 },
    { daysAgo: 1, counsellorId: 'coun-meera', counsellorName: 'Meera Kulkarni', campaignId: october.id, campaignName: october.name, totalLeads: 30, callsCompleted: 30, connectedCalls: 24, interestedLeads: 10, followUps: 6, pendingLeads: 3, notInterestedLeads: 2, admissions: 5, callMinutes: 168 },
    { daysAgo: 1, counsellorId: 'team-priya', counsellorName: 'Priya Nair', campaignId: engineering.id, campaignName: engineering.name, totalLeads: 22, callsCompleted: 22, connectedCalls: 18, interestedLeads: 7, followUps: 4, pendingLeads: 3, notInterestedLeads: 2, admissions: 3, callMinutes: 124 },
    { daysAgo: 2, counsellorId: 'coun-asha', counsellorName: 'Asha Nair', campaignId: october.id, campaignName: october.name, totalLeads: 36, callsCompleted: 36, connectedCalls: 30, interestedLeads: 12, followUps: 8, pendingLeads: 4, notInterestedLeads: 3, admissions: 7, callMinutes: 215 },
    { daysAgo: 2, counsellorId: 'team-kiran', counsellorName: 'Kiran Rao', campaignId: engineering.id, campaignName: engineering.name, totalLeads: 19, callsCompleted: 19, connectedCalls: 15, interestedLeads: 6, followUps: 4, pendingLeads: 2, notInterestedLeads: 2, admissions: 2, callMinutes: 102 },
    { daysAgo: 3, counsellorId: 'coun-vikram', counsellorName: 'Vikram Rao', campaignId: october.id, campaignName: october.name, totalLeads: 31, callsCompleted: 31, connectedCalls: 26, interestedLeads: 10, followUps: 6, pendingLeads: 4, notInterestedLeads: 2, admissions: 5, callMinutes: 180 },
    { daysAgo: 4, counsellorId: 'coun-meera', counsellorName: 'Meera Kulkarni', campaignId: engineering.id, campaignName: engineering.name, totalLeads: 28, callsCompleted: 28, connectedCalls: 23, interestedLeads: 9, followUps: 5, pendingLeads: 3, notInterestedLeads: 2, admissions: 4, callMinutes: 155 },
    { daysAgo: 5, counsellorId: 'coun-asha', counsellorName: 'Asha Nair', campaignId: engineering.id, campaignName: engineering.name, totalLeads: 35, callsCompleted: 35, connectedCalls: 29, interestedLeads: 12, followUps: 7, pendingLeads: 4, notInterestedLeads: 3, admissions: 6, callMinutes: 204 },
    { daysAgo: 6, counsellorId: 'team-priya', counsellorName: 'Priya Nair', campaignId: october.id, campaignName: october.name, totalLeads: 24, callsCompleted: 24, connectedCalls: 19, interestedLeads: 8, followUps: 5, pendingLeads: 3, notInterestedLeads: 2, admissions: 3, callMinutes: 132 },
    { daysAgo: 8, counsellorId: 'coun-vikram', counsellorName: 'Vikram Rao', campaignId: engineering.id, campaignName: engineering.name, totalLeads: 29, callsCompleted: 29, connectedCalls: 24, interestedLeads: 10, followUps: 6, pendingLeads: 3, notInterestedLeads: 2, admissions: 5, callMinutes: 174 },
    { daysAgo: 10, counsellorId: 'coun-meera', counsellorName: 'Meera Kulkarni', campaignId: october.id, campaignName: october.name, totalLeads: 27, callsCompleted: 27, connectedCalls: 22, interestedLeads: 9, followUps: 5, pendingLeads: 3, notInterestedLeads: 2, admissions: 4, callMinutes: 162 },
    { daysAgo: 12, counsellorId: 'team-kiran', counsellorName: 'Kiran Rao', campaignId: october.id, campaignName: october.name, totalLeads: 21, callsCompleted: 21, connectedCalls: 17, interestedLeads: 7, followUps: 4, pendingLeads: 2, notInterestedLeads: 2, admissions: 3, callMinutes: 118 },
    { daysAgo: 13, counsellorId: 'coun-asha', counsellorName: 'Asha Nair', campaignId: october.id, campaignName: october.name, totalLeads: 33, callsCompleted: 33, connectedCalls: 27, interestedLeads: 11, followUps: 6, pendingLeads: 4, notInterestedLeads: 3, admissions: 6, callMinutes: 196 },
    // Earlier in 30-day window (17..26 days ago)
    { daysAgo: 17, counsellorId: 'coun-vikram', counsellorName: 'Vikram Rao', campaignId: october.id, campaignName: october.name, totalLeads: 28, callsCompleted: 28, connectedCalls: 22, interestedLeads: 9, followUps: 5, pendingLeads: 3, notInterestedLeads: 2, admissions: 4, callMinutes: 158 },
    { daysAgo: 20, counsellorId: 'coun-meera', counsellorName: 'Meera Kulkarni', campaignId: engineering.id, campaignName: engineering.name, totalLeads: 24, callsCompleted: 24, connectedCalls: 19, interestedLeads: 7, followUps: 4, pendingLeads: 3, notInterestedLeads: 2, admissions: 3, callMinutes: 138 },
    { daysAgo: 23, counsellorId: 'team-priya', counsellorName: 'Priya Nair', campaignId: october.id, campaignName: october.name, totalLeads: 20, callsCompleted: 20, connectedCalls: 16, interestedLeads: 6, followUps: 3, pendingLeads: 3, notInterestedLeads: 2, admissions: 2, callMinutes: 112 },
    { daysAgo: 26, counsellorId: 'coun-asha', counsellorName: 'Asha Nair', campaignId: october.id, campaignName: october.name, totalLeads: 31, callsCompleted: 31, connectedCalls: 25, interestedLeads: 10, followUps: 5, pendingLeads: 3, notInterestedLeads: 3, admissions: 5, callMinutes: 184 },
    // Prior comparison window (32..56 days ago for realistic period deltas)
    { daysAgo: 32, counsellorId: 'coun-asha', counsellorName: 'Asha Nair', campaignId: october.id, campaignName: october.name, totalLeads: 105, callsCompleted: 105, connectedCalls: 84, interestedLeads: 34, followUps: 20, pendingLeads: 14, notInterestedLeads: 9, admissions: 16, callMinutes: 610 },
    { daysAgo: 38, counsellorId: 'coun-vikram', counsellorName: 'Vikram Rao', campaignId: engineering.id, campaignName: engineering.name, totalLeads: 94, callsCompleted: 94, connectedCalls: 75, interestedLeads: 30, followUps: 17, pendingLeads: 12, notInterestedLeads: 8, admissions: 13, callMinutes: 540 },
    { daysAgo: 44, counsellorId: 'coun-meera', counsellorName: 'Meera Kulkarni', campaignId: october.id, campaignName: october.name, totalLeads: 88, callsCompleted: 88, connectedCalls: 70, interestedLeads: 28, followUps: 16, pendingLeads: 11, notInterestedLeads: 8, admissions: 12, callMinutes: 505 },
    { daysAgo: 50, counsellorId: 'team-priya', counsellorName: 'Priya Nair', campaignId: engineering.id, campaignName: engineering.name, totalLeads: 76, callsCompleted: 76, connectedCalls: 60, interestedLeads: 24, followUps: 14, pendingLeads: 10, notInterestedLeads: 7, admissions: 9, callMinutes: 430 },
    { daysAgo: 55, counsellorId: 'team-kiran', counsellorName: 'Kiran Rao', campaignId: october.id, campaignName: october.name, totalLeads: 64, callsCompleted: 64, connectedCalls: 50, interestedLeads: 20, followUps: 12, pendingLeads: 9, notInterestedLeads: 6, admissions: 7, callMinutes: 365 },
  ]

  return rows.map((row, idx) => ({
    id: `perf-${idx + 1}`,
    date: shiftDateFromToday(row.daysAgo),
    counsellorId: row.counsellorId,
    counsellorName: row.counsellorName,
    campaignId: row.campaignId,
    campaignName: row.campaignName,
    totalLeads: row.totalLeads,
    callsCompleted: row.callsCompleted,
    connectedCalls: row.connectedCalls,
    interestedLeads: row.interestedLeads,
    followUps: row.followUps,
    pendingLeads: row.pendingLeads,
    notInterestedLeads: row.notInterestedLeads,
    admissions: row.admissions,
    callMinutes: row.callMinutes,
  }))
}

function loadOrSeedMockEvents(organizationId: string): MockPerformanceEvent[] {
  const key = `${PERF_STORAGE_PREFIX}${organizationId}`
  try {
    const raw = localStorage.getItem(key)
    if (raw) {
      const parsed = JSON.parse(raw) as MockPerformanceEvent[]
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
      }
    }
  } catch {
    // re-seed on corrupted cache
  }
  const seeded = seedMockPerformanceEvents(organizationId)
  try {
    localStorage.setItem(key, JSON.stringify(seeded))
  } catch {
    // ignore storage quota errors
  }
  return seeded
}

function readAdditionalStudentEvents(organizationId: string, campaigns: Campaign[]): MockPerformanceEvent[] {
  const events: MockPerformanceEvent[] = []
  try {
    const raw = localStorage.getItem(`${STUDENTS_KEY_PREFIX}${organizationId}`)
    if (!raw) return events
    const parsed = JSON.parse(raw) as Array<{
      id: string
      deletedAt?: string | null
      createdAt?: string
      assignedCounselorId?: string | null
      counsellorName?: string | null
      status: string
      callAttemptCount?: number
      callStatus?: string
      interactions?: Array<{ outcome?: string | null; durationSeconds?: number | null; occurredAt?: string }>
      followUps?: Array<{ status: string }>
    }>
    if (!Array.isArray(parsed)) return events
    const fallbackCampaign = campaigns[0]
    for (const s of parsed) {
      // Skip initial 8 seed students to avoid double counting, include user-created students live
      if (s.deletedAt || /^stu-local-[1-8]$/.test(s.id)) continue
      const dateStr = (s.createdAt || new Date().toISOString()).slice(0, 10)
      const callsCompleted = Math.max(s.callAttemptCount ?? 0, s.interactions?.length ?? 0)
      const connectedCalls = s.callStatus === 'answered' || s.status === 'Interested' || s.status === 'Follow-up' || s.status === 'Admitted'
        ? Math.max(1, callsCompleted)
        : 0
      const admissions = s.status === 'Admitted' ? 1 : 0
      const interestedLeads = s.status === 'Interested' ? 1 : 0
      const pendingLeads = s.status === 'New' || s.status === 'Follow-up' || s.status === 'Not Answered' ? 1 : 0
      const notInterestedLeads = s.status === 'Not interested' ? 1 : 0
      const totalSeconds = (s.interactions ?? []).reduce((sum, item) => sum + (item.durationSeconds ?? 120), 0)
      events.push({
        id: `stu-evt-${s.id}`,
        date: dateStr,
        counsellorId: s.assignedCounselorId || 'team-priya',
        counsellorName: s.counsellorName || 'Priya Nair',
        campaignId: fallbackCampaign?.id ?? 'ca-1',
        campaignName: fallbackCampaign?.name ?? 'October admissions follow-up',
        totalLeads: 1,
        callsCompleted,
        connectedCalls,
        interestedLeads,
        followUps: s.followUps?.length ?? 0,
        pendingLeads,
        notInterestedLeads,
        admissions,
        callMinutes: Math.max(1, Math.round(totalSeconds / 60)),
      })
    }
  } catch {
    // ignore malformed student store
  }
  return events
}

function filterEvents(events: MockPerformanceEvent[], filters: PerformanceFilterParams): MockPerformanceEvent[] {
  return events.filter((evt) => {
    if (filters.startDate && evt.date < filters.startDate) return false
    if (filters.endDate && evt.date > filters.endDate) return false
    if (filters.counsellorId && filters.counsellorId !== 'all' && evt.counsellorId !== filters.counsellorId) {
      return false
    }
    if (filters.campaignId && filters.campaignId !== 'all' && evt.campaignId !== filters.campaignId) {
      return false
    }
    return true
  })
}

function pctDelta(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return Math.round(((current - previous) / previous) * 100)
}

function shortDayLabel(dateStr: string): string {
  const parts = dateStr.split('-')
  if (parts.length !== 3) return dateStr
  const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
  if (Number.isNaN(dt.getTime())) return dateStr
  return dt.toLocaleDateString('en-US', { month: 'short', day: '2-digit' })
}

function buildLeadStatusSlices(events: MockPerformanceEvent[], totalLeads: number): LeadStatusSlice[] {
  let converted = 0
  let interested = 0
  let pending = 0
  let notInterested = 0

  for (const evt of events) {
    converted += evt.admissions
    interested += evt.interestedLeads
    pending += evt.pendingLeads
    notInterested += evt.notInterestedLeads
  }

  const assigned = converted + interested + pending + notInterested
  const connectedOnly = Math.max(0, totalLeads - assigned)
  const grandTotal = Math.max(totalLeads, assigned + connectedOnly)

  const raw: Array<{
    key: LeadStatusSlice['key']
    label: LeadStatusSlice['label']
    count: number
    color: string
  }> = [
    { key: 'connected', label: 'Connected', count: connectedOnly, color: '#22c55e' },
    { key: 'interested', label: 'Interested', count: interested, color: '#2563eb' },
    { key: 'pending', label: 'Pending', count: pending, color: '#f59e0b' },
    { key: 'not_interested', label: 'Not Interested', count: notInterested, color: '#f97316' },
    { key: 'converted', label: 'Converted', count: converted, color: '#8b5cf6' },
  ]

  return raw.map((item) => ({
    ...item,
    percentage: grandTotal > 0 ? Math.round((item.count / grandTotal) * 100) : 0,
  }))
}

export function aggregateMockPerformance(
  allEvents: MockPerformanceEvent[],
  filters: PerformanceFilterParams,
  options: {
    counsellors: PerformanceOption[]
    campaigns: PerformanceOption[]
    lastUpdated?: string
  },
): PerformanceDashboardData {
  const filtered = filterEvents(allEvents, filters)

  // Compute equal-length previous window for period comparison indicators
  const startMs = Date.parse(`${filters.startDate}T00:00:00Z`)
  const endMs = Date.parse(`${filters.endDate}T00:00:00Z`)
  const spanDays = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs
    ? Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1)
    : 30
  const prevEnd = new Date((Number.isFinite(startMs) ? startMs : Date.now()) - 86_400_000).toISOString().slice(0, 10)
  const prevStart = new Date((Number.isFinite(startMs) ? startMs : Date.now()) - spanDays * 86_400_000).toISOString().slice(0, 10)
  const prevEvents = filterEvents(allEvents, {
    ...filters,
    startDate: prevStart,
    endDate: prevEnd,
  })

  const sumTotals = (rows: MockPerformanceEvent[]) =>
    rows.reduce(
      (acc, r) => {
        acc.totalLeads += r.totalLeads
        acc.totalCalls += r.callsCompleted
        acc.connectedCalls += r.connectedCalls
        acc.interestedStudents += r.interestedLeads
        acc.conversions += r.admissions
        return acc
      },
      { totalLeads: 0, totalCalls: 0, connectedCalls: 0, interestedStudents: 0, conversions: 0 },
    )

  const cur = sumTotals(filtered)
  const prev = sumTotals(prevEvents)

  const dailyMap = new Map<string, { calls: number; connected: number }>()
  const campaignMap = new Map<string, CampaignPerformanceRow>()
  const counsellorMap = new Map<string, Omit<CounsellorPerformanceRow, 'conversionRate'>>()

  for (const evt of filtered) {
    const dayEntry = dailyMap.get(evt.date) ?? { calls: 0, connected: 0 }
    dayEntry.calls += evt.callsCompleted
    dayEntry.connected += evt.connectedCalls
    dailyMap.set(evt.date, dayEntry)

    const campEntry = campaignMap.get(evt.campaignId) ?? {
      campaignId: evt.campaignId,
      campaignName: evt.campaignName,
      leads: 0,
      conversions: 0,
      calls: 0,
    }
    campEntry.leads += evt.totalLeads
    campEntry.conversions += evt.admissions
    campEntry.calls += evt.callsCompleted
    campaignMap.set(evt.campaignId, campEntry)

    const counEntry = counsellorMap.get(evt.counsellorId) ?? {
      counsellorId: evt.counsellorId,
      counsellorName: evt.counsellorName,
      callsCompleted: 0,
      interestedLeads: 0,
      followUps: 0,
      admissions: 0,
      callMinutes: 0,
    }
    counEntry.callsCompleted += evt.callsCompleted
    counEntry.interestedLeads += evt.interestedLeads
    counEntry.followUps += evt.followUps
    counEntry.admissions += evt.admissions
    counEntry.callMinutes += evt.callMinutes
    counsellorMap.set(evt.counsellorId, counEntry)
  }

  const dailyCallsTrend: DailyCallTrendPoint[] = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-7)
    .map(([date, vals]) => ({
      date,
      label: shortDayLabel(date),
      calls: vals.calls,
      connected: vals.connected,
    }))

  const campaignPerformance = Array.from(campaignMap.values()).sort((a, b) => b.leads - a.leads)

  const counsellorPerformance: CounsellorPerformanceRow[] = Array.from(counsellorMap.values())
    .map((row) => ({
      ...row,
      conversionRate: calculateConversionRate(row.admissions, row.callsCompleted),
    }))
    .sort((a, b) => b.conversionRate - a.conversionRate || b.admissions - a.admissions)

  const leadStatusBreakdown = buildLeadStatusSlices(filtered, cur.totalLeads)

  const insights: string[] = []
  if (filtered.length > 0) {
    const overallRate = calculateConversionRate(cur.conversions, cur.totalCalls)
    const connectRate = calculateConversionRate(cur.connectedCalls, cur.totalCalls)
    insights.push(`Overall call-to-admission conversion rate is ${overallRate.toFixed(1)}% (${connectRate.toFixed(1)}% call connect rate).`)
    if (counsellorPerformance[0]) {
      const top = counsellorPerformance[0]
      insights.push(`${top.counsellorName} leads the team with ${top.conversionRate.toFixed(1)}% conversion rate (${top.admissions} admissions).`)
    }
    const topCamp = [...campaignPerformance].sort((a, b) => b.conversions - a.conversions)[0]
    if (topCamp) {
      insights.push(`${topCamp.campaignName} generated ${topCamp.conversions} conversions from ${topCamp.leads} leads.`)
    }
  }

  return {
    source: 'mock',
    filtersApplied: filters,
    kpis: {
      totalLeads: cur.totalLeads,
      totalCalls: cur.totalCalls,
      connectedCalls: cur.connectedCalls,
      interestedStudents: cur.interestedStudents,
      conversions: cur.conversions,
      totalLeadsDeltaPct: pctDelta(cur.totalLeads, prev.totalLeads),
      totalCallsDeltaPct: pctDelta(cur.totalCalls, prev.totalCalls),
      connectedCallsDeltaPct: pctDelta(cur.connectedCalls, prev.connectedCalls),
      interestedDeltaPct: pctDelta(cur.interestedStudents, prev.interestedStudents),
      conversionsDeltaPct: pctDelta(cur.conversions, prev.conversions),
    },
    dailyCallsTrend,
    leadStatusBreakdown,
    campaignPerformance,
    counsellorPerformance,
    counsellors: options.counsellors,
    campaigns: options.campaigns,
    insights,
    lastUpdated: options.lastUpdated ?? new Date().toISOString(),
    isDemoData: true,
  }
}

export function localGetPerformanceDashboard(filters: PerformanceFilterParams): PerformanceDashboardData {
  const { organizationId } = getLocalSessionOrg()
  const baseEvents = loadOrSeedMockEvents(organizationId)
  const localCampaigns = readLocalCampaigns(organizationId)
  const extraStudentEvents = readAdditionalStudentEvents(organizationId, localCampaigns)
  const allEvents = [...baseEvents, ...extraStudentEvents]

  const teamCounsellors = readLocalCounsellors(organizationId)
  const counsellorMap = new Map<string, string>()
  for (const c of teamCounsellors) counsellorMap.set(c.id, c.name)
  for (const e of allEvents) counsellorMap.set(e.counsellorId, e.counsellorName)

  const campaignMap = new Map<string, string>()
  for (const c of localCampaigns) campaignMap.set(c.id, c.name)
  for (const e of allEvents) campaignMap.set(e.campaignId, e.campaignName)

  return aggregateMockPerformance(allEvents, filters, {
    counsellors: Array.from(counsellorMap.entries()).map(([id, label]) => ({ id, label })),
    campaigns: Array.from(campaignMap.entries()).map(([id, label]) => ({ id, label })),
  })
}

export function buildPerformanceQueryUrl(filters: PerformanceFilterParams): string {
  const params = new URLSearchParams()
  if (filters.startDate) params.set('startDate', filters.startDate)
  if (filters.endDate) params.set('endDate', filters.endDate)
  if (filters.counsellorId && filters.counsellorId !== 'all') params.set('counsellorId', filters.counsellorId)
  if (filters.campaignId && filters.campaignId !== 'all') params.set('campaignId', filters.campaignId)
  const qs = params.toString()
  return qs ? `/api/performance?${qs}` : '/api/performance'
}

/**
 * Expected backend response contract for GET /api/performance:
 * {
 *   kpis: { totalLeads, totalCalls, connectedCalls, interestedStudents, conversions, ...optional deltas },
 *   dailyCallsTrend: Array<{ date, label, calls, connected }>,
 *   leadStatusBreakdown: Array<{ key, label, count, percentage?, color? }>,
 *   campaignPerformance: Array<{ campaignId, campaignName, leads, conversions, calls? }>,
 *   counsellorPerformance: Array<{ counsellorId, counsellorName, callsCompleted, interestedLeads, followUps, admissions, callMinutes, conversionRate? }>,
 *   counsellors?: Array<{ id, label }>,
 *   campaigns?: Array<{ id, label }>,
 *   insights?: string[],
 *   lastUpdated?: string
 * }
 */
export function parsePerformanceApiResponse(
  payload: unknown,
  filters: PerformanceFilterParams,
): PerformanceDashboardData {
  if (!payload || typeof payload !== 'object') {
    throw new Error('The /api/performance response did not return a valid JSON object.')
  }
  const obj = payload as Record<string, unknown>
  if (!obj.kpis || typeof obj.kpis !== 'object' || !Array.isArray(obj.counsellorPerformance)) {
    throw new Error('The /api/performance response is missing required kpis or counsellorPerformance fields.')
  }
  const rawKpis = obj.kpis as Record<string, unknown>
  const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
  const optNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

  const counsellorPerformance: CounsellorPerformanceRow[] = obj.counsellorPerformance.map((row) => {
    const r = (row ?? {}) as Record<string, unknown>
    const callsCompleted = num(r.callsCompleted)
    const admissions = num(r.admissions)
    return {
      counsellorId: String(r.counsellorId ?? ''),
      counsellorName: String(r.counsellorName ?? 'Unknown'),
      callsCompleted,
      interestedLeads: num(r.interestedLeads),
      followUps: num(r.followUps),
      admissions,
      callMinutes: num(r.callMinutes),
      conversionRate: typeof r.conversionRate === 'number' && Number.isFinite(r.conversionRate)
        ? Number(r.conversionRate.toFixed(1))
        : calculateConversionRate(admissions, callsCompleted),
    }
  })

  const rawDaily = Array.isArray(obj.dailyCallsTrend) ? obj.dailyCallsTrend : []
  const dailyCallsTrend: DailyCallTrendPoint[] = rawDaily.map((d) => {
    const item = (d ?? {}) as Record<string, unknown>
    const date = String(item.date ?? '')
    return {
      date,
      label: typeof item.label === 'string' && item.label ? item.label : shortDayLabel(date),
      calls: num(item.calls),
      connected: num(item.connected),
    }
  })

  const defaultColors: Record<string, string> = {
    connected: '#22c55e',
    interested: '#2563eb',
    pending: '#f59e0b',
    not_interested: '#f97316',
    converted: '#8b5cf6',
  }
  const rawStatus = Array.isArray(obj.leadStatusBreakdown) ? obj.leadStatusBreakdown : []
  const totalStatusCount = rawStatus.reduce((acc, s) => acc + num((s as Record<string, unknown>)?.count), 0)
  const leadStatusBreakdown: LeadStatusSlice[] = rawStatus.map((s) => {
    const item = (s ?? {}) as Record<string, unknown>
    const key = String(item.key ?? 'connected') as LeadStatusSlice['key']
    const count = num(item.count)
    return {
      key,
      label: String(item.label ?? 'Connected') as LeadStatusSlice['label'],
      count,
      percentage: typeof item.percentage === 'number'
        ? Math.round(item.percentage)
        : totalStatusCount > 0 ? Math.round((count / totalStatusCount) * 100) : 0,
      color: typeof item.color === 'string' && item.color ? item.color : (defaultColors[key] ?? '#64748b'),
    }
  })

  const rawCamp = Array.isArray(obj.campaignPerformance) ? obj.campaignPerformance : []
  const campaignPerformance: CampaignPerformanceRow[] = rawCamp.map((c) => {
    const item = (c ?? {}) as Record<string, unknown>
    return {
      campaignId: String(item.campaignId ?? ''),
      campaignName: String(item.campaignName ?? 'Campaign'),
      leads: num(item.leads),
      conversions: num(item.conversions),
      calls: num(item.calls),
    }
  })

  const rawCounsellorOpts = Array.isArray(obj.counsellors) ? obj.counsellors : []
  const rawCampOpts = Array.isArray(obj.campaigns) ? obj.campaigns : []

  return {
    source: 'api',
    filtersApplied: filters,
    kpis: {
      totalLeads: num(rawKpis.totalLeads),
      totalCalls: num(rawKpis.totalCalls),
      connectedCalls: num(rawKpis.connectedCalls),
      interestedStudents: num(rawKpis.interestedStudents),
      conversions: num(rawKpis.conversions),
      totalLeadsDeltaPct: optNum(rawKpis.totalLeadsDeltaPct),
      totalCallsDeltaPct: optNum(rawKpis.totalCallsDeltaPct),
      connectedCallsDeltaPct: optNum(rawKpis.connectedCallsDeltaPct),
      interestedDeltaPct: optNum(rawKpis.interestedDeltaPct),
      conversionsDeltaPct: optNum(rawKpis.conversionsDeltaPct),
    },
    dailyCallsTrend,
    leadStatusBreakdown,
    campaignPerformance,
    counsellorPerformance,
    counsellors: rawCounsellorOpts.map((o) => {
      const item = o as Record<string, unknown>
      return { id: String(item.id ?? ''), label: String(item.label ?? item.name ?? '') }
    }),
    campaigns: rawCampOpts.map((o) => {
      const item = o as Record<string, unknown>
      return { id: String(item.id ?? ''), label: String(item.label ?? item.name ?? '') }
    }),
    insights: Array.isArray(obj.insights) ? obj.insights.filter((x): x is string => typeof x === 'string') : [],
    lastUpdated: typeof obj.lastUpdated === 'string' ? obj.lastUpdated : new Date().toISOString(),
    isDemoData: false,
  }
}

export async function fetchPerformanceFromApi(
  filters: PerformanceFilterParams,
  signal?: AbortSignal,
): Promise<PerformanceDashboardData> {
  const endpoint = buildPerformanceQueryUrl(filters)
  const payload = await apiRequest<unknown>(endpoint, { signal })
  return parsePerformanceApiResponse(payload, filters)
}
