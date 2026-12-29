// Frontend-only persistence adapter used in Local Demo Mode
// (when VITE_API_BASE_URL is unset or ?mock=1 is active).

const SESSION_KEY = 'vilasat-local-session-v1'
const TEAM_KEY = 'vilasat-local-team-v1'
const SETTINGS_KEY_PREFIX = 'vilasat-local-schedule-settings-v1-'
const TEAM_SCHEDULES_KEY_PREFIX = 'vilasat-local-team-schedules-v1-'
const EXCEPTIONS_KEY_PREFIX = 'vilasat-local-schedule-exceptions-v1-'

export interface LocalOrganizationSettings {
  organizationId: string
  timezone: string
  workingDays: number[]
  workdayStart: string
  workdayEnd: string
  breakStart: string | null
  breakEnd: string | null
  outsideHoursPolicy: 'full_access' | 'read_only' | 'restricted'
  reportIntervalMinutes: number
  autoAssignmentMode: 'manual' | 'automatic'
  maxCallAttempts: number
  retryIntervalsMinutes: number[]
  callingWindowStart: string
  callingWindowEnd: string
  leaderboardVisibility: 'admins' | 'all'
  scoringWeights: Record<string, number>
  interestedWhatsappEnabled: boolean
  interestedWhatsappTemplateId: string | null
  autoReassignmentMode: 'off' | 'approval_required' | 'automatic'
  autoReassignmentAfterFollowups: number
  dailyReportEnabled: boolean
}

export interface LocalTeamSchedule {
  userId: string
  fullName: string
  email: string
  role: string
  active: boolean
  scheduleId: string | null
  timezone: string | null
  workingDays: number[] | null
  startTime: string | null
  endTime: string | null
  breakStart: string | null
  breakEnd: string | null
  effectiveFrom: string | null
  effectiveTo: string | null
}

export interface LocalScheduleException {
  id: string
  exceptionDate: string
  kind: string
  startTime: string | null
  endTime: string | null
  note: string | null
}

export interface LocalAccessState {
  allowed: boolean
  reason: string
  policy: string
  localTime: string | null
  schedule?: { source?: string; startTime?: string; endTime?: string } | null
}

interface StoredTeamMember {
  id: string
  organizationId: string
  name: string
  email: string
  role: string
  active: boolean
}

function currentOrgId(): string {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { organizationId?: string }
      if (parsed?.organizationId) return parsed.organizationId
    }
  } catch {
    // ignore invalid local session
  }
  return 'org-demo'
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function defaultSettings(organizationId: string): LocalOrganizationSettings {
  return {
    organizationId,
    timezone: 'Asia/Kolkata',
    workingDays: [1, 2, 3, 4, 5, 6],
    workdayStart: '09:30',
    workdayEnd: '18:30',
    breakStart: '13:30',
    breakEnd: '14:15',
    outsideHoursPolicy: 'read_only',
    reportIntervalMinutes: 60,
    autoAssignmentMode: 'automatic',
    maxCallAttempts: 3,
    retryIntervalsMinutes: [30, 120, 1440],
    callingWindowStart: '09:30',
    callingWindowEnd: '18:00',
    leaderboardVisibility: 'all',
    scoringWeights: {
      callsConnected: 10,
      interestedLeads: 25,
      followUpsCompleted: 15,
      admissionsClosed: 50,
    },
    interestedWhatsappEnabled: false,
    interestedWhatsappTemplateId: null,
    autoReassignmentMode: 'off',
    autoReassignmentAfterFollowups: 2,
    dailyReportEnabled: true,
  }
}

export function localGetScheduleSettings(): LocalOrganizationSettings {
  const organizationId = currentOrgId()
  try {
    const raw = localStorage.getItem(`${SETTINGS_KEY_PREFIX}${organizationId}`)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalOrganizationSettings>
      return { ...defaultSettings(organizationId), ...parsed, organizationId }
    }
  } catch {
    // ignore invalid local settings
  }
  const initial = defaultSettings(organizationId)
  localStorage.setItem(`${SETTINGS_KEY_PREFIX}${organizationId}`, JSON.stringify(initial))
  return initial
}

export function localSaveScheduleSettings(next: Partial<LocalOrganizationSettings>): LocalOrganizationSettings {
  const organizationId = currentOrgId()
  const current = localGetScheduleSettings()
  const updated: LocalOrganizationSettings = { ...current, ...next, organizationId }
  localStorage.setItem(`${SETTINGS_KEY_PREFIX}${organizationId}`, JSON.stringify(updated))
  return updated
}

function readTeamMembers(organizationId: string): StoredTeamMember[] {
  const defaults: StoredTeamMember[] = [
    { id: 'team-priya', organizationId, name: 'Priya Nair', email: 'counselor@vilasat.ai', role: 'counselor', active: true },
    { id: 'team-kiran', organizationId, name: 'Kiran Rao', email: 'kiran@vilasat.ai', role: 'counselor', active: true },
  ]
  try {
    const raw = localStorage.getItem(TEAM_KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as StoredTeamMember[]
    if (!Array.isArray(parsed)) return defaults
    const scoped = parsed.filter((m) => m.organizationId === organizationId && m.role.toLowerCase() === 'counselor')
    return scoped.length > 0 ? scoped : defaults
  } catch {
    return defaults
  }
}

function readScheduleOverrides(organizationId: string): Record<string, Partial<LocalTeamSchedule>> {
  try {
    const raw = localStorage.getItem(`${TEAM_SCHEDULES_KEY_PREFIX}${organizationId}`)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, Partial<LocalTeamSchedule>>
      if (parsed && typeof parsed === 'object') return parsed
    }
  } catch {
    // ignore invalid local schedules
  }
  return {}
}

export function localListTeamSchedules(): LocalTeamSchedule[] {
  const organizationId = currentOrgId()
  const members = readTeamMembers(organizationId)
  const overrides = readScheduleOverrides(organizationId)
  return members.map((member) => {
    const override = overrides[member.id] ?? {}
    return {
      userId: member.id,
      fullName: member.name,
      email: member.email,
      role: member.role,
      active: member.active,
      scheduleId: override.scheduleId ?? null,
      timezone: override.timezone ?? null,
      workingDays: override.workingDays ?? null,
      startTime: override.startTime ?? null,
      endTime: override.endTime ?? null,
      breakStart: override.breakStart ?? null,
      breakEnd: override.breakEnd ?? null,
      effectiveFrom: override.effectiveFrom ?? null,
      effectiveTo: override.effectiveTo ?? null,
    }
  })
}

export function localSaveTeamSchedule(
  userId: string,
  input: {
    timezone: string
    workingDays: number[]
    startTime: string
    endTime: string
    breakStart: string | null
    breakEnd: string | null
    effectiveFrom: string
  },
): void {
  const organizationId = currentOrgId()
  const overrides = readScheduleOverrides(organizationId)
  overrides[userId] = {
    scheduleId: overrides[userId]?.scheduleId ?? makeId('sched'),
    timezone: input.timezone,
    workingDays: input.workingDays,
    startTime: input.startTime,
    endTime: input.endTime,
    breakStart: input.breakStart,
    breakEnd: input.breakEnd,
    effectiveFrom: input.effectiveFrom,
    effectiveTo: null,
  }
  localStorage.setItem(`${TEAM_SCHEDULES_KEY_PREFIX}${organizationId}`, JSON.stringify(overrides))
}

export function localDeleteTeamSchedule(userId: string): void {
  const organizationId = currentOrgId()
  const overrides = readScheduleOverrides(organizationId)
  if (Object.prototype.hasOwnProperty.call(overrides, userId)) {
    delete overrides[userId]
    localStorage.setItem(`${TEAM_SCHEDULES_KEY_PREFIX}${organizationId}`, JSON.stringify(overrides))
  }
}

function readAllExceptions(organizationId: string): Record<string, LocalScheduleException[]> {
  try {
    const raw = localStorage.getItem(`${EXCEPTIONS_KEY_PREFIX}${organizationId}`)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, LocalScheduleException[]>
      if (parsed && typeof parsed === 'object') return parsed
    }
  } catch {
    // ignore invalid local exceptions
  }
  return {}
}

export function localListScheduleExceptions(userId: string): LocalScheduleException[] {
  const organizationId = currentOrgId()
  const all = readAllExceptions(organizationId)
  return all[userId] ?? []
}

export function localAddScheduleException(
  userId: string,
  input: {
    exceptionDate: string
    kind: string
    startTime?: string
    endTime?: string
    note?: string
  },
): LocalScheduleException {
  const organizationId = currentOrgId()
  const all = readAllExceptions(organizationId)
  const record: LocalScheduleException = {
    id: makeId('exc'),
    exceptionDate: input.exceptionDate,
    kind: input.kind,
    startTime: input.startTime ?? null,
    endTime: input.endTime ?? null,
    note: input.note ?? null,
  }
  all[userId] = [record, ...(all[userId] ?? [])]
  localStorage.setItem(`${EXCEPTIONS_KEY_PREFIX}${organizationId}`, JSON.stringify(all))
  return record
}

export function localGetAccessState(): LocalAccessState {
  const settings = localGetScheduleSettings()
  const now = new Date()
  const isoDay = now.getDay() === 0 ? 7 : now.getDay()
  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  const localTime = `${hh}:${mm}`
  const inDay = settings.workingDays.includes(isoDay)
  const inHours = localTime >= settings.workdayStart.slice(0, 5) && localTime <= settings.workdayEnd.slice(0, 5)
  const allowed = inDay && inHours || settings.outsideHoursPolicy === 'full_access'
  const reason = !inDay ? 'non_working_day' : !inHours ? 'outside_working_hours' : 'within_working_hours'
  return {
    allowed,
    reason,
    policy: settings.outsideHoursPolicy,
    localTime,
    schedule: {
      source: 'organization_default',
      startTime: settings.workdayStart,
      endTime: settings.workdayEnd,
    },
  }
}
