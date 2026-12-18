// Frontend-only persistence adapter used in Local Demo Mode
// (when VITE_API_BASE_URL is unset or ?mock=1 is active).

import {
  localAssignCounsellor,
  localCreateStudent,
  localListCounsellors,
  localListStudents,
  type LocalCounsellor,
} from './studentsLocalStore'
import {
  localGetScheduleSettings,
  localListScheduleExceptions,
  localListTeamSchedules,
  type LocalOrganizationSettings,
} from './scheduleLocalStore'

const SESSION_KEY = 'vilasat-local-session-v1'
const TEAM_KEY = 'vilasat-local-team-v1'
const INTEGRATIONS_KEY_PREFIX = 'vilasat-local-integrations-v1-'
const WEBHOOK_EVENTS_KEY_PREFIX = 'vilasat-local-webhook-events-v1-'
const ACTIVITIES_KEY_PREFIX = 'vilasat-local-integration-activities-v1-'
const ASSIGNMENTS_KEY_PREFIX = 'vilasat-local-assignments-v1-'
const ASSIGN_RR_KEY_PREFIX = 'vilasat-local-assign-rr-v1-'
const PENDING_QUEUE_KEY_PREFIX = 'vilasat-local-pending-queue-v1-'

export interface LocalAdapterStatus {
  provider: string
  configured: boolean
  live: boolean
  detail: string
}

export interface LocalIntegration {
  id: string
  provider: string
  name: string
  status: string
  config: Record<string, unknown>
  lastSyncedAt: string | null
  lastCheckedAt?: string | null
  lastError: string | null
  createdAt: string
  updatedAt: string
}

export type WebhookEventStatus = 'Received' | 'Processed' | 'Failed'

export interface LocalWebhookEvent {
  id: string
  eventName: string
  source: string
  status: WebhookEventStatus
  detail: string
  receivedAt: string
  retriedAt?: string | null
}

export type IntegrationActivityType =
  | 'lead_created'
  | 'webhook_received'
  | 'event_processed'
  | 'message_queued'
  | 'health_checked'
  | 'counsellor_assigned'

export interface LocalIntegrationActivity {
  id: string
  type: IntegrationActivityType
  title: string
  description: string
  source: string
  occurredAt: string
}

export interface LocalAssignmentRecord {
  id: string
  studentId: string
  studentName: string
  counsellorId: string
  counsellorName: string
  activeLeadsAtAssignment: number
  source: string
  assignedAt: string
}

export type AvailabilityReasonCode =
  | 'available'
  | 'manual_mode'
  | 'inactive'
  | 'holiday'
  | 'on_leave'
  | 'non_working_day'
  | 'outside_working_hours'
  | 'on_break'

export interface CounsellorAvailabilityEvaluation {
  counsellorId: string
  counsellorName: string
  eligible: boolean
  activeLeads: number
  reasonCode: AvailabilityReasonCode
  reason: string
  scheduleSource: 'organization_default' | 'team_override' | 'custom_hours_exception'
  timezone: string
  localDate: string
  localTime: string
}

export interface PendingAssignmentRecord {
  id: string
  studentId: string
  studentCode: string
  studentName: string
  phone: string
  city: string | null
  externalId: string
  source: string
  status: 'Pending' | 'Assigned'
  reason: string
  reasonCode: string
  attempts: number
  createdAt: string
  lastCheckedAt: string
  assignedCounsellorId: string | null
  assignedCounsellorName: string | null
  assignedAt: string | null
  counsellorSnapshot: Array<{
    counsellorId: string
    counsellorName: string
    eligible: boolean
    reasonCode: AvailabilityReasonCode
    reason: string
  }>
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

function makeId(prefix = 'int'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function seedIntegrations(): LocalIntegration[] {
  const now = new Date().toISOString()
  return [
    {
      id: 'int-local-meta',
      provider: 'meta_ads',
      name: 'Meta Lead Ads (Demo)',
      status: 'connected',
      config: { pageId: 'demo-page-1042', formName: 'Admissions 2026' },
      lastSyncedAt: now,
      lastCheckedAt: now,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'int-local-whatsapp',
      provider: 'whatsapp',
      name: 'WhatsApp Cloud API (Mock)',
      status: 'disconnected',
      config: { phoneNumberId: 'demo-wa-9001', templateNamespace: 'admissions_demo' },
      lastSyncedAt: null,
      lastCheckedAt: now,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'int-local-telephony',
      provider: 'telephony',
      name: 'Cloud Telephony (Mock)',
      status: 'error',
      config: { accountSid: 'demo-tel-301', callerId: 'mock' },
      lastSyncedAt: null,
      lastCheckedAt: now,
      lastError: 'Mock credentials only — real provider webhook not connected.',
      createdAt: now,
      updatedAt: now,
    },
  ]
}

function seedWebhookEvents(): LocalWebhookEvent[] {
  const now = Date.now()
  return [
    {
      id: 'evt-demo-5',
      eventName: 'crm.lead.synced',
      source: 'CRM',
      status: 'Processed',
      detail: 'Synced demo enquiry metadata to local workspace.',
      receivedAt: new Date(now - 15 * 60_000).toISOString(),
      retriedAt: null,
    },
    {
      id: 'evt-demo-4',
      eventName: 'meta.leadgen',
      source: 'Meta Lead Ads',
      status: 'Failed',
      detail: 'Simulated lead deduplication check interrupted; click Retry to reprocess.',
      receivedAt: new Date(now - 35 * 60_000).toISOString(),
      retriedAt: null,
    },
    {
      id: 'evt-demo-3',
      eventName: 'telephony.call.completed',
      source: 'Telephony',
      status: 'Failed',
      detail: 'Simulated webhook payload timeout in mock pipeline; ready for retry.',
      receivedAt: new Date(now - 90 * 60_000).toISOString(),
      retriedAt: null,
    },
    {
      id: 'evt-demo-2',
      eventName: 'whatsapp.message.queued',
      source: 'WhatsApp Cloud API',
      status: 'Received',
      detail: 'Mock message queued in local browser history (not sent externally).',
      receivedAt: new Date(now - 2 * 3_600_000).toISOString(),
      retriedAt: null,
    },
    {
      id: 'evt-demo-1',
      eventName: 'meta.leadgen',
      source: 'Meta Lead Ads',
      status: 'Processed',
      detail: 'Imported demo lead Rohan Deshmukh and auto-assigned counsellor.',
      receivedAt: new Date(now - 3 * 3_600_000).toISOString(),
      retriedAt: null,
    },
  ]
}

function seedActivities(): LocalIntegrationActivity[] {
  const now = Date.now()
  return [
    {
      id: 'act-demo-4',
      type: 'message_queued',
      title: 'Message Queued',
      description: 'Queued demo WhatsApp welcome message in local storage.',
      source: 'WhatsApp Cloud API',
      occurredAt: new Date(now - 45 * 60_000).toISOString(),
    },
    {
      id: 'act-demo-3',
      type: 'event_processed',
      title: 'Event Processed',
      description: 'Completed simulated CRM lead sync without external network calls.',
      source: 'CRM',
      occurredAt: new Date(now - 1.5 * 3_600_000).toISOString(),
    },
    {
      id: 'act-demo-2',
      type: 'lead_created',
      title: 'Lead Created',
      description: 'Created demo student record STU002 (Rohan Deshmukh).',
      source: 'Meta Lead Ads',
      occurredAt: new Date(now - 2.9 * 3_600_000).toISOString(),
    },
    {
      id: 'act-demo-1',
      type: 'webhook_received',
      title: 'Webhook Received',
      description: 'Received mock meta.leadgen payload from Meta Lead Ads.',
      source: 'Meta Lead Ads',
      occurredAt: new Date(now - 3 * 3_600_000).toISOString(),
    },
  ]
}

export function localGetAdapterStatus(): {
  adapters: Record<string, LocalAdapterStatus>
  providers: Record<string, string | null>
} {
  return {
    adapters: {
      meta_ads: {
        provider: 'meta-mock',
        configured: false,
        live: false,
        detail: 'Local demo mode: Meta lead simulator creates leads in browser storage.',
      },
      whatsapp: {
        provider: 'whatsapp-mock',
        configured: false,
        live: false,
        detail: 'Local demo mode: WhatsApp messages are queued in browser storage only.',
      },
      telephony: {
        provider: 'telephony-mock',
        configured: false,
        live: false,
        detail: 'Local demo mode: test calls are simulated locally and never dial external numbers.',
      },
      speech_ai: {
        provider: 'speech-mock',
        configured: false,
        live: false,
        detail: 'Local demo mode: deterministic sample transcripts and summaries are used.',
      },
      object_storage: {
        provider: 'storage-mock',
        configured: false,
        live: false,
        detail: 'Local demo mode: media/CSV records remain inside this browser.',
      },
    },
    providers: {
      meta_ads: null,
      whatsapp: null,
      telephony: null,
      speech_ai: null,
      object_storage: null,
    },
  }
}

export function localListIntegrations(): LocalIntegration[] {
  const organizationId = currentOrgId()
  const key = `${INTEGRATIONS_KEY_PREFIX}${organizationId}`
  try {
    const raw = localStorage.getItem(key)
    if (raw) {
      const parsed = JSON.parse(raw) as LocalIntegration[]
      if (Array.isArray(parsed)) {
        return parsed.map((item) => ({
          ...item,
          lastCheckedAt: item.lastCheckedAt ?? item.lastSyncedAt ?? item.updatedAt,
        }))
      }
    }
  } catch {
    // ignore invalid local integrations
  }
  const seeded = seedIntegrations()
  localStorage.setItem(key, JSON.stringify(seeded))
  return seeded
}

function saveIntegrations(items: LocalIntegration[]): void {
  const organizationId = currentOrgId()
  localStorage.setItem(`${INTEGRATIONS_KEY_PREFIX}${organizationId}`, JSON.stringify(items))
}

export function localListWebhookEvents(): LocalWebhookEvent[] {
  const organizationId = currentOrgId()
  const key = `${WEBHOOK_EVENTS_KEY_PREFIX}${organizationId}`
  try {
    const raw = localStorage.getItem(key)
    if (raw) {
      const parsed = JSON.parse(raw) as LocalWebhookEvent[]
      if (Array.isArray(parsed)) {
        return parsed.slice().sort((a, b) => Date.parse(b.retriedAt || b.receivedAt) - Date.parse(a.retriedAt || a.receivedAt))
      }
    }
  } catch {
    // ignore invalid webhook events
  }
  const seeded = seedWebhookEvents()
  localStorage.setItem(key, JSON.stringify(seeded))
  return seeded
}

function saveWebhookEvents(events: LocalWebhookEvent[]): void {
  const organizationId = currentOrgId()
  localStorage.setItem(`${WEBHOOK_EVENTS_KEY_PREFIX}${organizationId}`, JSON.stringify(events))
}

function appendWebhookEvent(event: Omit<LocalWebhookEvent, 'id'>): LocalWebhookEvent {
  const record: LocalWebhookEvent = { id: makeId('evt'), ...event }
  const current = localListWebhookEvents()
  saveWebhookEvents([record, ...current].slice(0, 100))
  return record
}

export function localListIntegrationActivities(): LocalIntegrationActivity[] {
  const organizationId = currentOrgId()
  const key = `${ACTIVITIES_KEY_PREFIX}${organizationId}`
  try {
    const raw = localStorage.getItem(key)
    if (raw) {
      const parsed = JSON.parse(raw) as LocalIntegrationActivity[]
      if (Array.isArray(parsed)) {
        return parsed.slice().sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
      }
    }
  } catch {
    // ignore invalid activity log
  }
  const seeded = seedActivities()
  localStorage.setItem(key, JSON.stringify(seeded))
  return seeded
}

function appendActivity(activity: Omit<LocalIntegrationActivity, 'id'>): LocalIntegrationActivity {
  const record: LocalIntegrationActivity = { id: makeId('act'), ...activity }
  const organizationId = currentOrgId()
  const current = localListIntegrationActivities()
  localStorage.setItem(`${ACTIVITIES_KEY_PREFIX}${organizationId}`, JSON.stringify([record, ...current].slice(0, 100)))
  return record
}

export function localUpdateIntegrationStatus(integrationId: string, status: string): LocalIntegration {
  const list = localListIntegrations()
  const now = new Date().toISOString()
  let updated: LocalIntegration | null = null
  const next = list.map((item) => {
    if (item.id !== integrationId) return item
    updated = {
      ...item,
      status,
      lastSyncedAt: status === 'connected' ? now : item.lastSyncedAt,
      lastCheckedAt: now,
      lastError: status === 'error' ? 'Simulated provider error in demo mode.' : null,
      updatedAt: now,
    }
    return updated
  })
  if (!updated) throw new Error('Integration not found.')
  saveIntegrations(next)
  const savedItem: LocalIntegration = updated
  appendActivity({
    type: 'health_checked',
    title: `Integration Status Updated (${status})`,
    description: `${savedItem.name} marked ${status} in local demo storage (no external connection).`,
    source: savedItem.name,
    occurredAt: now,
  })
  return savedItem
}

export function localCheckIntegrationHealth(integrationId?: string): {
  integrations: LocalIntegration[]
  summary: string
} {
  const list = localListIntegrations()
  const now = new Date().toISOString()
  let checkedName = 'All demo integrations'
  let checkedStatus = ''
  const next = list.map((item) => {
    if (integrationId && item.id !== integrationId) return item
    if (integrationId) {
      checkedName = item.name
      checkedStatus = item.status
    }
    return {
      ...item,
      lastCheckedAt: now,
      updatedAt: now,
    }
  })
  saveIntegrations(next)
  const summary = integrationId
    ? `Simulated health check for ${checkedName}: status is ${checkedStatus || 'unknown'} (local mock only — no live provider connection).`
    : `Simulated health check completed for ${next.length} demo integrations (local mock only — no live provider connection).`

  appendActivity({
    type: 'health_checked',
    title: 'Health Check Simulated',
    description: summary,
    source: checkedName,
    occurredAt: now,
  })
  return { integrations: next, summary }
}

export function localRetryWebhookEvent(eventId: string): {
  event: LocalWebhookEvent
  events: LocalWebhookEvent[]
} {
  const events = localListWebhookEvents()
  const target = events.find((item) => item.id === eventId)
  if (!target) throw new Error('Webhook event not found.')
  if (target.status !== 'Failed') {
    throw new Error('Only Failed webhook events can be retried.')
  }
  const now = new Date().toISOString()
  const updatedEvent: LocalWebhookEvent = {
    ...target,
    status: 'Processed',
    retriedAt: now,
    detail: `${target.detail} → Simulated demo retry processed locally.`,
  }
  const next = events.map((item) => (item.id === eventId ? updatedEvent : item))
  saveWebhookEvents(next)
  appendActivity({
    type: 'event_processed',
    title: 'Failed Event Retried',
    description: `Simulated retry processed ${target.eventName} (${target.source}) in demo mode.`,
    source: target.source,
    occurredAt: now,
  })
  return { event: updatedEvent, events: localListWebhookEvents() }
}

export function localCreateIntegration(input: {
  provider: string
  name: string
  config: Record<string, unknown>
}): LocalIntegration {
  const list = localListIntegrations()
  const now = new Date().toISOString()
  const record: LocalIntegration = {
    id: makeId('int'),
    provider: input.provider,
    name: input.name.trim(),
    status: 'disconnected',
    config: input.config,
    lastSyncedAt: null,
    lastCheckedAt: now,
    lastError: null,
    createdAt: now,
    updatedAt: now,
  }
  saveIntegrations([record, ...list])
  appendActivity({
    type: 'health_checked',
    title: 'Integration Added',
    description: `Added ${record.name} (${record.provider}) in local demo mode.`,
    source: record.name,
    occurredAt: now,
  })
  return record
}

function hhmm5(value: string | null | undefined): string {
  return value ? value.trim().slice(0, 5) : ''
}

function toMinutes(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim())
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

const WEEKDAY_TO_ISO: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
}

function getZonedDateParts(date: Date, timeZone: string): { dateStr: string; hhmm: string; isoDay: number } {
  const safeZone = (() => {
    for (const candidate of [timeZone, 'Asia/Kolkata', 'UTC']) {
      if (!candidate) continue
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(date)
        return candidate
      } catch {
        // try next fallback timezone
      }
    }
    return 'UTC'
  })()

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  })
  const parts = formatter.formatToParts(date)
  const map = new Map(parts.map((p) => [p.type, p.value]))
  const year = map.get('year') ?? String(date.getUTCFullYear())
  const month = map.get('month') ?? String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = map.get('day') ?? String(date.getUTCDate()).padStart(2, '0')
  const rawHour = map.get('hour') ?? '00'
  const hour = rawHour === '24' ? '00' : rawHour.padStart(2, '0')
  const minute = (map.get('minute') ?? '00').padStart(2, '0')
  const weekday = (map.get('weekday') ?? '').slice(0, 3)
  const isoDay = WEEKDAY_TO_ISO[weekday] ?? (date.getDay() === 0 ? 7 : date.getDay())

  return {
    dateStr: `${year}-${month}-${day}`,
    hhmm: `${hour}:${minute}`,
    isoDay,
  }
}

function computeActiveLeadCounts(): Map<string, number> {
  const counts = new Map<string, number>()
  const students = localListStudents({ q: '', status: 'all', limit: 2000, offset: 0 }).students
  for (const student of students) {
    if (!student.assignedCounselorId) continue
    if (['Admitted', 'Not interested', 'Opted out'].includes(student.status)) continue
    counts.set(student.assignedCounselorId, (counts.get(student.assignedCounselorId) ?? 0) + 1)
  }
  return counts
}

export function localEvaluateWorkingHoursAssignment(at?: Date | string): {
  settings: LocalOrganizationSettings
  autoAssignmentEnabled: boolean
  evaluations: CounsellorAvailabilityEvaluation[]
  eligibleCounsellors: LocalCounsellor[]
  reasonCode: string
  summaryReason: string
} {
  const evalDate = at ? (typeof at === 'string' ? new Date(at) : at) : new Date()
  const settings = localGetScheduleSettings()
  const teamSchedules = localListTeamSchedules()
  const fallbackWorkload = new Map(localListCounsellors().map((c) => [c.id, c.activeLeads]))
  const computedWorkload = computeActiveLeadCounts()

  // Respect TEAM_KEY when explicitly set in localStorage with zero counselors
  let effectiveTeam = teamSchedules
  try {
    const rawTeam = localStorage.getItem(TEAM_KEY)
    if (rawTeam) {
      const parsed = JSON.parse(rawTeam) as Array<{ organizationId?: string }>
      const orgId = currentOrgId()
      if (Array.isArray(parsed) && parsed.some((m) => m.organizationId === orgId)) {
        // scheduleLocalStore.localListTeamSchedules already scopes orgId, keep as is
        effectiveTeam = teamSchedules
      }
    }
  } catch {
    // ignore invalid TEAM_KEY JSON
  }

  const evaluations: CounsellorAvailabilityEvaluation[] = []
  const eligibleCounsellors: LocalCounsellor[] = []

  for (const member of effectiveTeam) {
    const activeLeads = computedWorkload.get(member.userId) ?? fallbackWorkload.get(member.userId) ?? 0
    const baseTimezone = member.timezone || settings.timezone || 'Asia/Kolkata'
    const baseParts = getZonedDateParts(evalDate, baseTimezone)

    const hasOverride = Boolean(member.scheduleId || (member.startTime && member.endTime))
    const withinEffectiveRange = (!member.effectiveFrom || baseParts.dateStr >= member.effectiveFrom)
      && (!member.effectiveTo || baseParts.dateStr <= member.effectiveTo)
    const overrideActive = hasOverride && withinEffectiveRange

    const effectiveTimezone = overrideActive ? (member.timezone || settings.timezone) : settings.timezone
    const zoned = effectiveTimezone === baseTimezone ? baseParts : getZonedDateParts(evalDate, effectiveTimezone)

    const exceptions = localListScheduleExceptions(member.userId)
    const dayExceptions = exceptions.filter((exc) => exc.exceptionDate === zoned.dateStr)
    const holidayExc = dayExceptions.find((exc) => exc.kind.toLowerCase() === 'holiday')
    const leaveExc = dayExceptions.find((exc) => exc.kind.toLowerCase() === 'leave')
    const customHoursExc = dayExceptions.find(
      (exc) => exc.kind.toLowerCase() === 'custom_hours' && Boolean(exc.startTime && exc.endTime),
    )

    const workingDays = overrideActive && member.workingDays && member.workingDays.length > 0
      ? member.workingDays
      : settings.workingDays
    const workStart = hhmm5(
      customHoursExc?.startTime ?? (overrideActive ? member.startTime : null) ?? settings.workdayStart,
    )
    const workEnd = hhmm5(
      customHoursExc?.endTime ?? (overrideActive ? member.endTime : null) ?? settings.workdayEnd,
    )
    const breakStart = hhmm5(overrideActive ? member.breakStart : settings.breakStart)
    const breakEnd = hhmm5(overrideActive ? member.breakEnd : settings.breakEnd)
    const scheduleSource: CounsellorAvailabilityEvaluation['scheduleSource'] = customHoursExc
      ? 'custom_hours_exception'
      : overrideActive
        ? 'team_override'
        : 'organization_default'

    const pushEval = (eligible: boolean, reasonCode: AvailabilityReasonCode, reason: string) => {
      evaluations.push({
        counsellorId: member.userId,
        counsellorName: member.fullName,
        eligible,
        activeLeads,
        reasonCode,
        reason,
        scheduleSource,
        timezone: effectiveTimezone,
        localDate: zoned.dateStr,
        localTime: zoned.hhmm,
      })
    }

    if (!member.active) {
      pushEval(false, 'inactive', 'Counsellor account is inactive')
      continue
    }

    if (holidayExc) {
      pushEval(
        false,
        'holiday',
        holidayExc.note ? `Holiday (${holidayExc.note})` : `Holiday exception on ${zoned.dateStr}`,
      )
      continue
    }

    if (leaveExc) {
      pushEval(
        false,
        'on_leave',
        leaveExc.note ? `On leave (${leaveExc.note})` : `On approved leave (${zoned.dateStr})`,
      )
      continue
    }

    if (!customHoursExc && !workingDays.includes(zoned.isoDay)) {
      pushEval(false, 'non_working_day', `Non-working day (${zoned.dateStr})`)
      continue
    }

    const nowMin = toMinutes(zoned.hhmm)
    const startMin = toMinutes(workStart)
    const endMin = toMinutes(workEnd)
    if (nowMin === null || startMin === null || endMin === null || endMin <= startMin || nowMin < startMin || nowMin >= endMin) {
      pushEval(false, 'outside_working_hours', `Outside working hours (${workStart || '--:--'}–${workEnd || '--:--'})`)
      continue
    }

    if (breakStart && breakEnd) {
      const bStartMin = toMinutes(breakStart)
      const bEndMin = toMinutes(breakEnd)
      if (bStartMin !== null && bEndMin !== null && bEndMin > bStartMin && nowMin >= bStartMin && nowMin < bEndMin) {
        pushEval(false, 'on_break', `On break (${breakStart}–${breakEnd})`)
        continue
      }
    }

    pushEval(true, 'available', `Available (${workStart}–${workEnd}, ${activeLeads} active leads)`)
    eligibleCounsellors.push({
      id: member.userId,
      fullName: member.fullName,
      email: member.email,
      role: member.role,
      activeLeads,
    })
  }

  const autoAssignmentEnabled = settings.autoAssignmentMode === 'automatic'
  if (!autoAssignmentEnabled) {
    return {
      settings,
      autoAssignmentEnabled: false,
      evaluations,
      eligibleCounsellors: [],
      reasonCode: 'manual_mode',
      summaryReason: 'Auto-assignment is set to Manual in Working Hours settings.',
    }
  }

  if (eligibleCounsellors.length === 0) {
    const summaryReason = evaluations.length > 0
      ? evaluations.map((e) => `${e.counsellorName}: ${e.reason}`).join('; ')
      : 'No counsellors available in team schedules.'
    const reasonCode = evaluations[0]?.reasonCode ?? 'inactive'
    return {
      settings,
      autoAssignmentEnabled: true,
      evaluations,
      eligibleCounsellors: [],
      reasonCode,
      summaryReason,
    }
  }

  return {
    settings,
    autoAssignmentEnabled: true,
    evaluations,
    eligibleCounsellors,
    reasonCode: 'available',
    summaryReason: `${eligibleCounsellors.length} counsellor(s) available for automatic assignment.`,
  }
}

function readPendingQueue(): PendingAssignmentRecord[] {
  const orgId = currentOrgId()
  try {
    const raw = localStorage.getItem(`${PENDING_QUEUE_KEY_PREFIX}${orgId}`)
    if (!raw) return []
    const parsed = JSON.parse(raw) as PendingAssignmentRecord[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function savePendingQueue(items: PendingAssignmentRecord[]): void {
  const orgId = currentOrgId()
  localStorage.setItem(`${PENDING_QUEUE_KEY_PREFIX}${orgId}`, JSON.stringify(items.slice(0, 100)))
}

export function localListPendingAssignments(): PendingAssignmentRecord[] {
  return readPendingQueue().slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

function selectLowestWorkloadCounsellor(counsellors: LocalCounsellor[]): LocalCounsellor | null {
  if (counsellors.length === 0) return null
  const sorted = counsellors.slice().sort((a, b) => a.activeLeads - b.activeLeads || a.id.localeCompare(b.id))
  const minWorkload = sorted[0].activeLeads
  const tied = sorted.filter((c) => c.activeLeads === minWorkload)
  if (tied.length === 1) return tied[0]

  const orgId = currentOrgId()
  const rrKey = `${ASSIGN_RR_KEY_PREFIX}${orgId}`
  const lastId = localStorage.getItem(rrKey)
  const lastIdx = lastId ? tied.findIndex((c) => c.id === lastId) : -1
  const chosen = tied[(lastIdx + 1) % tied.length]
  localStorage.setItem(rrKey, chosen.id)
  return chosen
}

function saveAssignmentRecord(record: LocalAssignmentRecord): void {
  const orgId = currentOrgId()
  const key = `${ASSIGNMENTS_KEY_PREFIX}${orgId}`
  try {
    const raw = localStorage.getItem(key)
    const prev = raw ? (JSON.parse(raw) as LocalAssignmentRecord[]) : []
    const next = Array.isArray(prev) ? [record, ...prev].slice(0, 100) : [record]
    localStorage.setItem(key, JSON.stringify(next))
  } catch {
    localStorage.setItem(key, JSON.stringify([record]))
  }
}

export function localListRecentAssignments(): LocalAssignmentRecord[] {
  const orgId = currentOrgId()
  try {
    const raw = localStorage.getItem(`${ASSIGNMENTS_KEY_PREFIX}${orgId}`)
    if (!raw) return []
    const parsed = JSON.parse(raw) as LocalAssignmentRecord[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function localSimulateMetaLead(input: {
  externalId: string
  fullName: string
  phone: string
  city?: string
  at?: Date | string
}): {
  studentId: string | null
  duplicate: boolean
  assignedCounsellorId: string | null
  assignedCounsellorName: string | null
  noCounsellorAvailable: boolean
  queuedPending: boolean
  pendingQueueId: string | null
  assignmentReason: string
  evaluations: CounsellorAvailabilityEvaluation[]
} {
  const now = new Date().toISOString()
  const normalized = input.phone.replace(/\D/g, '').slice(-10)
  const existing = localListStudents({ q: normalized, status: 'all', limit: 20, offset: 0 }).students
    .find((student) => student.phone.replace(/\D/g, '').slice(-10) === normalized)
  if (existing) {
    const existingPending = readPendingQueue().find(
      (q) => q.studentId === existing.id && q.status === 'Pending',
    )
    appendWebhookEvent({
      eventName: 'meta.leadgen',
      source: 'Meta Lead Ads',
      status: 'Processed',
      detail: `Deduplicated lead ${input.fullName.trim()} (${input.phone.trim()}) against existing student ${existing.studentCode}.`,
      receivedAt: now,
      retriedAt: null,
    })
    appendActivity({
      type: 'webhook_received',
      title: 'Webhook Received (Deduplicated)',
      description: `Lead ${input.fullName.trim()} matched existing student ${existing.fullName}; no duplicate lead or assignment created.`,
      source: 'Meta Lead Ads',
      occurredAt: now,
    })
    return {
      studentId: existing.id,
      duplicate: true,
      assignedCounsellorId: existing.assignedCounselorId ?? null,
      assignedCounsellorName: existing.counsellorName ?? null,
      noCounsellorAvailable: !existing.assignedCounselorId,
      queuedPending: Boolean(existingPending),
      pendingQueueId: existingPending?.id ?? null,
      assignmentReason: existing.assignedCounselorId
        ? `Matched existing student already assigned to ${existing.counsellorName ?? 'counsellor'}.`
        : 'Matched existing student currently awaiting counsellor assignment.',
      evaluations: [],
    }
  }

  const availability = localEvaluateWorkingHoursAssignment(input.at)
  const chosenCounsellor = availability.autoAssignmentEnabled
    ? selectLowestWorkloadCounsellor(availability.eligibleCounsellors)
    : null

  const created = localCreateStudent({
    fullName: input.fullName.trim(),
    phone: input.phone.trim(),
    city: input.city?.trim() || undefined,
    source: `Meta Lead Ads (${input.externalId})`,
    consent: true,
    assignedCounselorId: chosenCounsellor?.id,
  })

  let pendingQueueId: string | null = null

  if (chosenCounsellor) {
    saveAssignmentRecord({
      id: makeId('asg'),
      studentId: created.student.id,
      studentName: created.student.fullName,
      counsellorId: chosenCounsellor.id,
      counsellorName: chosenCounsellor.fullName,
      activeLeadsAtAssignment: chosenCounsellor.activeLeads,
      source: `Meta Lead Ads (${input.externalId})`,
      assignedAt: now,
    })
  } else {
    const queueRecord: PendingAssignmentRecord = {
      id: makeId('que'),
      studentId: created.student.id,
      studentCode: created.student.studentCode,
      studentName: created.student.fullName,
      phone: created.student.phone,
      city: created.student.city,
      externalId: input.externalId,
      source: `Meta Lead Ads (${input.externalId})`,
      status: 'Pending',
      reason: availability.summaryReason,
      reasonCode: availability.reasonCode,
      attempts: 1,
      createdAt: now,
      lastCheckedAt: now,
      assignedCounsellorId: null,
      assignedCounsellorName: null,
      assignedAt: null,
      counsellorSnapshot: availability.evaluations.map((e) => ({
        counsellorId: e.counsellorId,
        counsellorName: e.counsellorName,
        eligible: e.eligible,
        reasonCode: e.reasonCode,
        reason: e.reason,
      })),
    }
    pendingQueueId = queueRecord.id
    savePendingQueue([queueRecord, ...readPendingQueue()])
  }

  appendWebhookEvent({
    eventName: 'meta.leadgen',
    source: 'Meta Lead Ads',
    status: 'Processed',
    detail: chosenCounsellor
      ? `Imported ${created.student.fullName} and auto-assigned to ${chosenCounsellor.fullName} (eligible via Working Hours; active leads: ${chosenCounsellor.activeLeads}).`
      : `Imported ${created.student.fullName} into Pending Assignment Queue (${availability.summaryReason}).`,
    receivedAt: now,
    retriedAt: null,
  })

  appendActivity({
    type: 'webhook_received',
    title: 'Webhook Received',
    description: `Received meta.leadgen event (${input.externalId}) for ${created.student.fullName}.`,
    source: 'Meta Lead Ads',
    occurredAt: now,
  })
  appendActivity({
    type: 'lead_created',
    title: 'Lead Created',
    description: `Created student ${created.student.studentCode} (${created.student.fullName}).`,
    source: 'Meta Lead Ads',
    occurredAt: now,
  })
  appendActivity({
    type: chosenCounsellor ? 'counsellor_assigned' : 'event_processed',
    title: chosenCounsellor ? 'Counsellor Auto-Assigned' : 'Queued for Assignment',
    description: chosenCounsellor
      ? `Assigned ${created.student.fullName} to ${chosenCounsellor.fullName} (Working Hours verified + lowest-workload rule).`
      : `Saved ${created.student.fullName} to Pending Queue: ${availability.summaryReason}`,
    source: 'Meta Lead Ads',
    occurredAt: now,
  })

  return {
    studentId: created.student.id,
    duplicate: false,
    assignedCounsellorId: chosenCounsellor?.id ?? null,
    assignedCounsellorName: chosenCounsellor?.fullName ?? null,
    noCounsellorAvailable: !chosenCounsellor,
    queuedPending: !chosenCounsellor,
    pendingQueueId,
    assignmentReason: chosenCounsellor
      ? `Auto-assigned to ${chosenCounsellor.fullName} (Working Hours eligible + lowest workload).`
      : availability.summaryReason,
    evaluations: availability.evaluations,
  }
}

export function localRetryPendingAssignment(
  queueId: string,
  at?: Date | string,
): {
  assigned: boolean
  duplicatePrevented: boolean
  queueItem: PendingAssignmentRecord
  message: string
  evaluations: CounsellorAvailabilityEvaluation[]
} {
  const queue = readPendingQueue()
  const target = queue.find((item) => item.id === queueId)
  if (!target) {
    throw new Error('Pending assignment entry not found.')
  }

  const now = new Date().toISOString()
  const students = localListStudents({ q: '', status: 'all', limit: 2000, offset: 0 }).students
  const student = students.find((s) => s.id === target.studentId)
  if (!student) {
    throw new Error(`Student record ${target.studentCode} no longer exists in local demo list.`)
  }

  // Prevent duplicate assignment if queue item or underlying student was already assigned
  if (target.status === 'Assigned' || student.assignedCounselorId) {
    const resolvedName = student.counsellorName ?? target.assignedCounsellorName ?? 'Assigned counsellor'
    const resolvedId = student.assignedCounselorId ?? target.assignedCounsellorId
    const syncedItem: PendingAssignmentRecord = {
      ...target,
      status: 'Assigned',
      assignedCounsellorId: resolvedId,
      assignedCounsellorName: resolvedName,
      assignedAt: target.assignedAt ?? now,
      lastCheckedAt: now,
      reason: `Already assigned to ${resolvedName}; duplicate assignment prevented.`,
      reasonCode: 'available',
    }
    savePendingQueue(queue.map((item) => (item.id === queueId ? syncedItem : item)))
    appendActivity({
      type: 'event_processed',
      title: 'Duplicate Retry Prevented',
      description: `Lead ${student.fullName} is already assigned to ${resolvedName}; skipped duplicate assignment.`,
      source: 'Pending Queue Retry',
      occurredAt: now,
    })
    return {
      assigned: false,
      duplicatePrevented: true,
      queueItem: syncedItem,
      message: `${student.fullName} is already assigned to ${resolvedName}. Duplicate assignment prevented.`,
      evaluations: [],
    }
  }

  const availability = localEvaluateWorkingHoursAssignment(at)
  const chosenCounsellor = availability.autoAssignmentEnabled
    ? selectLowestWorkloadCounsellor(availability.eligibleCounsellors)
    : null

  if (!chosenCounsellor) {
    const updatedItem: PendingAssignmentRecord = {
      ...target,
      attempts: target.attempts + 1,
      lastCheckedAt: now,
      reason: availability.summaryReason,
      reasonCode: availability.reasonCode,
      counsellorSnapshot: availability.evaluations.map((e) => ({
        counsellorId: e.counsellorId,
        counsellorName: e.counsellorName,
        eligible: e.eligible,
        reasonCode: e.reasonCode,
        reason: e.reason,
      })),
    }
    savePendingQueue(queue.map((item) => (item.id === queueId ? updatedItem : item)))
    appendActivity({
      type: 'event_processed',
      title: 'Assignment Retry Deferred',
      description: `Rechecked availability for ${student.fullName}: ${availability.summaryReason}`,
      source: 'Pending Queue Retry',
      occurredAt: now,
    })
    return {
      assigned: false,
      duplicatePrevented: false,
      queueItem: updatedItem,
      message: `No eligible counsellor yet for ${student.fullName}: ${availability.summaryReason}`,
      evaluations: availability.evaluations,
    }
  }

  localAssignCounsellor(student.id, chosenCounsellor.id)
  saveAssignmentRecord({
    id: makeId('asg'),
    studentId: student.id,
    studentName: student.fullName,
    counsellorId: chosenCounsellor.id,
    counsellorName: chosenCounsellor.fullName,
    activeLeadsAtAssignment: chosenCounsellor.activeLeads,
    source: `${target.source} (Retry)`,
    assignedAt: now,
  })

  const updatedItem: PendingAssignmentRecord = {
    ...target,
    status: 'Assigned',
    attempts: target.attempts + 1,
    lastCheckedAt: now,
    assignedCounsellorId: chosenCounsellor.id,
    assignedCounsellorName: chosenCounsellor.fullName,
    assignedAt: now,
    reason: `Assigned to ${chosenCounsellor.fullName} on retry`,
    reasonCode: 'available',
    counsellorSnapshot: availability.evaluations.map((e) => ({
      counsellorId: e.counsellorId,
      counsellorName: e.counsellorName,
      eligible: e.eligible,
      reasonCode: e.reasonCode,
      reason: e.reason,
    })),
  }
  savePendingQueue(queue.map((item) => (item.id === queueId ? updatedItem : item)))

  appendWebhookEvent({
    eventName: 'meta.leadgen.retry',
    source: 'Meta Lead Ads',
    status: 'Processed',
    detail: `Assigned queued lead ${student.fullName} (${student.studentCode}) to ${chosenCounsellor.fullName} after Working Hours recheck.`,
    receivedAt: now,
    retriedAt: now,
  })
  appendActivity({
    type: 'counsellor_assigned',
    title: 'Pending Lead Assigned on Retry',
    description: `Assigned queued lead ${student.fullName} to ${chosenCounsellor.fullName} after availability recheck.`,
    source: 'Pending Queue Retry',
    occurredAt: now,
  })

  return {
    assigned: true,
    duplicatePrevented: false,
    queueItem: updatedItem,
    message: `Assigned ${student.fullName} to ${chosenCounsellor.fullName} after rechecking Working Hours.`,
    evaluations: availability.evaluations,
  }
}

export function localRetryAllPendingAssignments(at?: Date | string): {
  assignedCount: number
  deferredCount: number
  skippedCount: number
  queue: PendingAssignmentRecord[]
} {
  const pendingItems = readPendingQueue().filter((item) => item.status === 'Pending')
  let assignedCount = 0
  let deferredCount = 0
  let skippedCount = 0

  for (const item of pendingItems) {
    const result = localRetryPendingAssignment(item.id, at)
    if (result.assigned) assignedCount += 1
    else if (result.duplicatePrevented) skippedCount += 1
    else deferredCount += 1
  }

  return {
    assignedCount,
    deferredCount,
    skippedCount,
    queue: localListPendingAssignments(),
  }
}
