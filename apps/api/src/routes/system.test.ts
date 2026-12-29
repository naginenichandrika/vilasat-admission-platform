import Fastify, { type FastifyRequest } from 'fastify'
import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { Pool } from 'pg'
import { registerSystemRoutes } from './system.js'

const organizationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const otherOrganizationId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

const owner = {
  userId: '11111111-1111-4111-8111-111111111111',
  organizationId,
  name: 'Owner',
  email: 'owner@example.test',
  role: 'owner' as const,
}

const manager = {
  ...owner,
  userId: '22222222-2222-4222-8222-222222222222',
  role: 'admission_manager' as const,
}

const counsellor = {
  ...owner,
  userId: '33333333-3333-4333-8333-333333333333',
  role: 'counselor' as const,
}

describe('Audit log route security', () => {
  let app: ReturnType<typeof Fastify>
  let queries: Array<{ sql: string; values: unknown[] }>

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

    const db = {
      query: async (sql: string, values: unknown[] = []) => {
        queries.push({ sql, values })
        return {
          rows: [{
            id: '44444444-4444-4444-8444-444444444444',
            action: 'students.exported',
            entityType: 'student',
            entityId: '55555555-5555-4555-8555-555555555555',
            before: null,
            after: { rowCount: 1 },
            ipAddress: '127.0.0.1',
            createdAt: new Date('2026-12-28T00:00:00.000Z'),
            actorName: 'Owner',
          }],
          rowCount: 1,
        }
      },
    }

    await registerSystemRoutes(app, { db: db as unknown as Pool })
  })

  afterEach(async () => app.close())

  it('rejects audit-log access without a session', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/audit-logs',
    })

    assert.equal(response.statusCode, 401)
    assert.equal(queries.length, 0)
  })

  it('denies counsellors access to audit logs', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/audit-logs',
      headers: { 'x-test-role': 'counselor' },
    })

    assert.equal(response.statusCode, 403)
    assert.equal(queries.length, 0)
  })

  it('allows owners and scopes audit logs to their organization', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/audit-logs',
      headers: { 'x-test-role': 'owner' },
    })

    assert.equal(response.statusCode, 200)
    assert.equal(queries.length, 1)
    assert.equal(queries[0].values[0], organizationId)
    assert.match(queries[0].sql, /WHERE a\.organization_id = \$1/)
    assert.deepEqual(response.json().auditLogs[0].after, { rowCount: 1 })
  })

  it('allows admission managers to access audit logs', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/audit-logs',
      headers: { 'x-test-role': 'admission_manager' },
    })

    assert.equal(response.statusCode, 200)
    assert.equal(queries.length, 1)
    assert.equal(queries[0].values[0], organizationId)
  })

  it('applies entity-type filtering and pagination within the session organization', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/audit-logs?entityType=student&limit=10&offset=20',
      headers: { 'x-test-role': 'owner' },
    })

    assert.equal(response.statusCode, 200)
    assert.equal(queries.length, 1)
    assert.deepEqual(queries[0].values, [organizationId, 'student', 10, 20])
    assert.match(queries[0].sql, /a\.organization_id = \$1/)
    assert.match(queries[0].sql, /a\.entity_type = \$2/)
    assert.equal(response.json().limit, 10)
    assert.equal(response.json().offset, 20)
  })
})
