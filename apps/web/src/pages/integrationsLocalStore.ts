// Frontend-only persistence adapter used in Local Demo Mode
// (when VITE_API_BASE_URL is unset or ?mock=1 is active).

import {
  localCreateStudent,
  localListCounsellors,
  localListStudents,
  type LocalCounsellor,
} from './studentsLocalStore'

const SESSION_KEY = 'vilasat-local-session-v1'
const TEAM_KEY = 'vilasat-local-team-v1'
const INTEGRATIONS_KEY_PREFIX = 'vilasat-local-integrations-v1-'
const WEBHOOK_EVENTS_KEY_PREFIX = 'vilasat-local-webhook-events-v1-'
const ACTIVITIES_KEY_PREFIX = 'vilasat-local-integration-activities-v1-'
const ASSIGNMENTS_KEY_PREFIX = 'vilasat-local-assignments-v1-'
const ASSIGN_RR_KEY_PREFIX = 'vilasat-local-assign-rr-v1-'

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
      id: 'evt-demo-1',
      eventName: 'meta.leadgen',
      source: 'Meta Lead Ads',
      status: 'Processed',
      detail: 'Imported demo lead Rohan Deshmukh and auto-assigned counsellor.',
      receivedAt: new Date(now - 3 * 3_600_000).toISOString(),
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
      id: 'evt-demo-3',
      eventName: 'telephony.call.completed',
      source: 'Telephony',
      status: 'Failed',
      detail: 'Simulated webhook payload timeout in mock pipeline; ready for retry.',
      receivedAt: new Date(now - 90 * 60_000).toISOString(),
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
      id: 'evt-demo-5',
      eventName: 'crm.lead.synced',
      source: 'CRM',
      status: 'Processed',
      detail: 'Synced demo enquiry metadata to local workspace.',
      receivedAt: new Date(now - 15 * 60_000).toISOString(),
      retriedAt: null,
    },
  ]
}

function seedActivities(): LocalIntegrationActivity[] {
  const now = Date.now()
  return [
    {
      id: 'act-demo-1',
      type: 'webhook_received',
      title: 'Webhook Received',
      description: 'Received mock meta.leadgen payload from Meta Lead Ads.',
      source: 'Meta Lead Ads',
      occurredAt: new Date(now - 3 * 3_600_000).toISOString(),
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
      id: 'act-demo-3',
      type: 'event_processed',
      title: 'Event Processed',
      description: 'Completed simulated CRM lead sync without external network calls.',
      source: 'CRM',
      occurredAt: new Date(now - 1.5 * 3_600_000).toISOString(),
    },
    {
      id: 'act-demo-4',
      type: 'message_queued',
      title: 'Message Queued',
      description: 'Queued demo WhatsApp welcome message in local storage.',
      source: 'WhatsApp Cloud API',
      occurredAt: new Date(now - 45 * 60_000).toISOString(),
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
      if (Array.isArray(parsed)) return parsed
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
      if (Array.isArray(parsed)) return parsed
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
  return { event: updatedEvent, events: next }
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

function getAvailableCounsellorsForAutoAssign(): LocalCounsellor[] {
  const orgId = currentOrgId()
  try {
    const rawTeam = localStorage.getItem(TEAM_KEY)
    if (rawTeam) {
      const parsed = JSON.parse(rawTeam) as Array<{ organizationId?: string; active?: boolean }>
      if (Array.isArray(parsed)) {
        const orgMembers = parsed.filter((m) => m.organizationId === orgId)
        if (orgMembers.length > 0 && orgMembers.every((m) => !m.active)) {
          return []
        }
      }
    }
  } catch {
    // fall back to localListCounsellors
  }
  return localListCounsellors()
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
}): {
  studentId: string | null
  duplicate: boolean
  assignedCounsellorId: string | null
  assignedCounsellorName: string | null
  noCounsellorAvailable: boolean
} {
  const now = new Date().toISOString()
  const normalized = input.phone.replace(/\D/g, '').slice(-10)
  const existing = localListStudents({ q: normalized, status: 'all', limit: 20, offset: 0 }).students
    .find((student) => student.phone.replace(/\D/g, '').slice(-10) === normalized)
  if (existing) {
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
      description: `Lead ${input.fullName.trim()} matched existing student ${existing.fullName}.`,
      source: 'Meta Lead Ads',
      occurredAt: now,
    })
    return {
      studentId: existing.id,
      duplicate: true,
      assignedCounsellorId: existing.assignedCounselorId ?? null,
      assignedCounsellorName: existing.counsellorName ?? null,
      noCounsellorAvailable: false,
    }
  }

  const availableCounsellors = getAvailableCounsellorsForAutoAssign()
  const chosenCounsellor = selectLowestWorkloadCounsellor(availableCounsellors)

  const created = localCreateStudent({
    fullName: input.fullName.trim(),
    phone: input.phone.trim(),
    city: input.city?.trim() || undefined,
    source: `Meta Lead Ads (${input.externalId})`,
    consent: true,
    assignedCounselorId: chosenCounsellor?.id,
  })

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
  }

  appendWebhookEvent({
    eventName: 'meta.leadgen',
    source: 'Meta Lead Ads',
    status: 'Processed',
    detail: chosenCounsellor
      ? `Imported ${created.student.fullName} and auto-assigned to ${chosenCounsellor.fullName} (active leads: ${chosenCounsellor.activeLeads}).`
      : `Imported ${created.student.fullName} as Unassigned (no active counsellor available).`,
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
    title: chosenCounsellor ? 'Counsellor Auto-Assigned' : 'Event Processed (Unassigned)',
    description: chosenCounsellor
      ? `Assigned ${created.student.fullName} to ${chosenCounsellor.fullName} via lowest-workload rule.`
      : `No active counsellor available; ${created.student.fullName} left Unassigned.`,
    source: 'Meta Lead Ads',
    occurredAt: now,
  })

  return {
    studentId: created.student.id,
    duplicate: false,
    assignedCounsellorId: chosenCounsellor?.id ?? null,
    assignedCounsellorName: chosenCounsellor?.fullName ?? null,
    noCounsellorAvailable: !chosenCounsellor,
  }
}
