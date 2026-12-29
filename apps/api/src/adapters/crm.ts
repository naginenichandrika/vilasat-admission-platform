import { randomUUID } from 'node:crypto'
import { config } from '../config.js'
import {
  IntegrationUnavailableError,
  type CrmLeadPayload,
  type CrmProvider,
  type CrmPushResult,
} from './types.js'

/**
 * Mock CRM adapter. It never claims a live push: jobs complete with a mock
 * external record id so the queue and audit trail can be exercised locally.
 */
class MockCrmProvider implements CrmProvider {
  name = 'mock'
  live = false

  async pushLead(payload: CrmLeadPayload): Promise<CrmPushResult> {
    return {
      externalRecordId: `mock-crm-${randomUUID()}`,
      mock: true,
      response: {
        accepted: true,
        mock: true,
        receivedStudentId: payload.studentId,
        receivedStatus: payload.status,
      },
    }
  }
}

/**
 * Generic outbound CRM webhook adapter. The endpoint and bearer token are
 * server-side configuration; per-integration config can only add a CRM
 * record source label. It sends the lead as JSON and expects a 2xx response
 * with an optional `id`, `recordId` or `externalId`.
 */
class WebhookCrmProvider implements CrmProvider {
  name = 'webhook'
  live = true

  constructor(private readonly url: string, private readonly apiKey?: string) {}

  async pushLead(payload: CrmLeadPayload): Promise<CrmPushResult> {
    let response: Response
    try {
      response = await fetch(this.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify({
          event: 'student.synced',
          occurredAt: new Date().toISOString(),
          student: {
            id: payload.studentId,
            fullName: payload.fullName,
            phone: payload.phone,
            email: payload.email,
            city: payload.city,
            status: payload.status,
            source: payload.source,
            preferredCourse: payload.preferredCourse,
            rejectionReason: payload.rejectionReason,
            updatedAt: payload.updatedAt,
          },
        }),
        signal: AbortSignal.timeout(15_000),
      })
    } catch (error) {
      throw new IntegrationUnavailableError(
        `CRM webhook request failed: ${error instanceof Error ? error.message : 'network error'}`,
      )
    }
    const text = await response.text()
    let parsed: Record<string, unknown> = {}
    if (text.trim()) {
      try {
        const body = JSON.parse(text) as unknown
        if (body && typeof body === 'object' && !Array.isArray(body)) parsed = body as Record<string, unknown>
      } catch {
        parsed = { raw: text.slice(0, 500) }
      }
    }
    if (!response.ok) {
      const message = typeof parsed.error === 'string'
        ? parsed.error
        : typeof parsed.message === 'string'
          ? parsed.message
          : `HTTP ${response.status}`
      throw new IntegrationUnavailableError(`CRM webhook rejected the lead: ${message}`)
    }
    const candidate = parsed.recordId ?? parsed.externalId ?? parsed.id
    const externalRecordId = typeof candidate === 'string' || typeof candidate === 'number'
      ? String(candidate)
      : null
    return { externalRecordId, mock: false, response: parsed }
  }
}

export function getCrmProvider(): CrmProvider {
  if (config.CRM_PROVIDER === 'mock') return new MockCrmProvider()
  if (config.CRM_PROVIDER === 'disabled') {
    throw new IntegrationUnavailableError('CRM lead sync is disabled by configuration.')
  }
  if (!config.CRM_WEBHOOK_URL) {
    throw new IntegrationUnavailableError('CRM_WEBHOOK_URL is required for live CRM sync.')
  }
  return new WebhookCrmProvider(config.CRM_WEBHOOK_URL, config.CRM_API_KEY)
}

export { MockCrmProvider, WebhookCrmProvider }
