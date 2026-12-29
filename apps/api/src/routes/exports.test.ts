import Fastify, { type FastifyRequest } from 'fastify'
import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { Pool } from 'pg'
import { registerExportRoutes } from './exports.js'

const organizationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ownerId = '11111111-1111-4111-8111-111111111111'
const managerId = '22222222-2222-4222-8222-222222222222'
const counsellorId = '33333333-3333-4333-8333-333333333333'

const owner = {
  userId: ownerId, organizationId, name: 'Owner',
  email: 'owner@example.test', role: 'owner' as const,
}
const manager = {
  ...owner, userId: managerId, role: 'admission_manager' as const,
}
const counsellor = {
  ...owner, userId: counsellorId, role: 'counselor' as const,
}

const reportMetrics = {
  from: '2026-12-01T00:00:00.000Z',
  to: '2026-12-24T00:00:00.000Z',
  totals: {
    callsAttempted: 2, callsConnected: 1, missedCalls: 1,
    interestedStudents: 1, notInterestedStudents: 0,
    followUpsCompleted: 1, followUpsPending: 0,
    appointments: 0, qualifiedLeads: 1, admissions: 0, minutesUsed: 2,
  },
  counsellors: [{
    counsellorId, name: 'Test Counsellor', email: 'counsellor@example.test',
    active: true, missedCalls: 1, interestedStudents: 1,
    notInterestedStudents: 0, qualifiedLeads: 1, minutesUsed: 2,
    qualifiedInterests: 1, callsAttempted: 2, callsConnected: 1,
    followUpsCompleted: 1, followUpsPending: 0, appointments: 0,
    admissions: 0, accurateRecords: 0, auditedRecords: 0,
  }],
}

describe('Export route security', () => {
  let app: ReturnType<typeof Fastify>
  let queries: Array<{ sql: string; values: unknown[] }>
  let audits: Array<Record<string, unknown>>
  let metricCalls: unknown[][]

  beforeEach(async () => {
    app = Fastify()
    app.decorateRequest('session', null)

    app.addHook('onRequest', async (request: FastifyRequest) => {
      const role = request.headers['x-test-role']
      if (role === 'owner') request.session = owner
      if (role === 'admission_manager') request.session = manager
      if (role === 'counselor') request.session = counsellor
    })

    queries = []
    audits = []
    metricCalls = []

    const db = {
      query: async (sql: string, values: unknown[] = []) => {
        queries.push({ sql, values })
        return {
          rows: [{
            id: '44444444-4444-4444-8444-444444444444',
            full_name: 'Synthetic Student',
            phone: '+910000000000',
            email: 'student@example.test',
            city: 'Test City',
            status: 'Interested',
            follow_up_status: null,
            call_status: 'connected',
            preferred_course: 'Engineering',
            preferred_language: 'English',
            source: 'QA',
            consent: true,
            counsellor_name: 'Test Counsellor',
            created_at: new Date('2026-12-01T00:00:00.000Z'),
            updated_at: new Date('2026-12-02T00:00:00.000Z'),
          }],
          rowCount: 1,
        }
      },
    }

    await registerExportRoutes(app, {
      db: db as unknown as Pool,
      audit: async (_db, entry) => {
        audits.push(entry as unknown as Record<string, unknown>)
      },
      metrics: async (...args) => {
        metricCalls.push(args)
        return reportMetrics
      },
    })
  })

  afterEach(async () => app.close())

  it('rejects student export without a session', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/students/export' })
    assert.equal(response.statusCode, 401)
    assert.equal(queries.length, 0)
    assert.equal(audits.length, 0)
  })

  it('rejects a counsellor attempting to select another organization', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/v1/students/export?organizationId=${'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}`,
      headers: { 'x-test-role': 'counselor' },
    })
    assert.equal(response.statusCode, 403)
    assert.equal(queries.length, 0)
  })

  it('pins counsellor student exports to their own assigned students', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/students/export',
      headers: { 'x-test-role': 'counselor' },
    })

    assert.equal(response.statusCode, 200)
    assert.equal(queries.length, 1)
    assert.equal(queries[0].values[0], organizationId)
    assert.equal(queries[0].values[3], counsellorId)
    assert.match(queries[0].sql, /s\.organization_id = \$1/)
    assert.equal(response.headers['x-export-row-count'], '1')
    assert.match(response.headers['content-disposition'] ?? '', /^attachment; filename="vilasat-students-\d{4}-\d{2}-\d{2}\.csv"$/)
    assert.match(response.headers['content-type'] ?? '', /text\/csv/)
    assert.match(response.headers['cache-control'] ?? '', /no-store/)
    assert.match(response.body, /Synthetic Student/)
    assert.equal(audits.length, 1)
    assert.equal(audits[0].organizationId, organizationId)
    assert.equal(audits[0].actorId, counsellorId)
    assert.equal(audits[0].action, 'students.exported')
  })

  it('rejects invalid student export filters without querying data', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/students/export?counselorId=not-a-uuid',
      headers: { 'x-test-role': 'owner' },
    })
    assert.equal(response.statusCode, 400)
    assert.equal(queries.length, 0)
    assert.equal(audits.length, 0)
  })

  it('rejects report export without a session', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/reports/export' })
    assert.equal(response.statusCode, 401)
    assert.equal(metricCalls.length, 0)
  })

  it('denies counsellors access to report exports', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/reports/export',
      headers: { 'x-test-role': 'counselor' },
    })
    assert.equal(response.statusCode, 403)
    assert.equal(metricCalls.length, 0)
    assert.equal(audits.length, 0)
  })

  it('allows an owner to export reports with dated filename and audit entry', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/reports/export?from=2026-12-01&to=2026-12-23',
      headers: { 'x-test-role': 'owner' },
    })

    assert.equal(response.statusCode, 200)
    assert.equal(response.headers['x-export-row-count'], '1')
    assert.equal(response.headers['content-disposition'], 'attachment; filename="vilasat-performance-2026-12-01_to_2026-12-23.csv"')
    assert.match(response.body, /"Counsellor","Email","Active"/)
    assert.match(response.body, /Test Counsellor/)
    assert.equal(metricCalls.length, 1)
    assert.equal(metricCalls[0][1], organizationId)
    assert.equal(audits.length, 1)
    assert.equal(audits[0].organizationId, organizationId)
    assert.equal(audits[0].actorId, ownerId)
    assert.equal(audits[0].action, 'reports.exported')
  })

  it('allows an admission manager to export reports', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/reports/export',
      headers: { 'x-test-role': 'admission_manager' },
    })
    assert.equal(response.statusCode, 200)
    assert.equal(metricCalls.length, 1)
  })

  it('rejects invalid report format and date ranges', async () => {
    const headers = { 'x-test-role': 'owner' }

    const format = await app.inject({
      method: 'GET', url: '/v1/reports/export?format=pdf', headers,
    })
    const date = await app.inject({
      method: 'GET', url: '/v1/reports/export?from=2026-02-30&to=2026-12-23', headers,
    })
    const reversed = await app.inject({
      method: 'GET', url: '/v1/reports/export?from=2026-12-24&to=2026-12-23', headers,
    })

    assert.equal(format.statusCode, 400)
    assert.equal(date.statusCode, 400)
    assert.equal(reversed.statusCode, 400)
    assert.equal(metricCalls.length, 0)
    assert.equal(audits.length, 0)
  })
})
