import Fastify from 'fastify'
import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { Pool } from 'pg'
import { registerAnalyticsRoutes } from './analytics.js'

const owner = {
  userId: '11111111-1111-4111-8111-111111111111',
  organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Owner', email: 'owner@example.test', role: 'owner' as const,
}
const manager = { ...owner, userId: '22222222-2222-4222-8222-222222222222', role: 'admission_manager' as const }
const counsellor = { ...owner, userId: '33333333-3333-4333-8333-333333333333', role: 'counselor' as const }
const emptyDashboard = {
  kpis: { totalLeads: 0, totalCalls: 0, connectedCalls: 0, interestedStudents: 0, conversions: 0,
    totalLeadsDeltaPct: null, totalCallsDeltaPct: null, connectedCallsDeltaPct: null,
    interestedDeltaPct: null, conversionsDeltaPct: null },
  dailyCallsTrend: [], leadStatusBreakdown: [], campaignPerformance: [],
  counsellorPerformance: [], counsellors: [], campaigns: [], insights: [], lastUpdated: '2026-12-23T00:00:00.000Z',
}

describe('GET /api/performance', () => {
  let app: ReturnType<typeof Fastify>
  let getDashboard: ((...args: any[]) => Promise<typeof emptyDashboard>) & { calls: any[][] }

  beforeEach(async () => {
    app = Fastify()
    app.decorateRequest('session', null)
    app.addHook('onRequest', async (request: import('fastify').FastifyRequest) => {
      const role = request.headers['x-test-role']
      if (role === 'owner') request.session = owner
      if (role === 'admission_manager') request.session = manager
      if (role === 'counselor') request.session = counsellor
    })
    getDashboard = Object.assign(async (...args: any[]) => { getDashboard.calls.push(args); return emptyDashboard }, { calls: [] as any[][] })
    await registerAnalyticsRoutes(app, {
      db: {} as Pool,
      getDashboard: getDashboard as never,
    })
  })

  afterEach(async () => app.close())

  const query = 'startDate=2026-12-01&endDate=2026-12-23'

  it('returns 401 when unauthenticated', async () => {
    const response = await app.inject({ method: 'GET', url: `/api/performance?${query}` })
    assert.equal(response.statusCode, 401)
    assert.equal(getDashboard.calls.length, 0)
  })

  it('returns 200 for an owner', async () => {
    const response = await app.inject({ method: 'GET', url: `/api/performance?${query}`, headers: { 'x-test-role': 'owner' } })
    assert.equal(response.statusCode, 200)
   const body = response.json()
assert.deepEqual(body.kpis, emptyDashboard.kpis)
assert.deepEqual(body.leadStatusBreakdown, [])
assert.equal(typeof body.lastUpdated, 'string')
assert.ok(Number.isFinite(Date.parse(body.lastUpdated)))
assert.equal(getDashboard.calls.length, 1)
  })

  it('returns 200 for an admission manager', async () => {
    const response = await app.inject({ method: 'GET', url: `/api/performance?${query}`, headers: { 'x-test-role': 'admission_manager' } })
    assert.equal(response.statusCode, 200)
  })

  it('scopes counsellor requests to the signed-in counsellor', async () => {
    const response = await app.inject({ method: 'GET', url: `/api/performance?${query}`, headers: { 'x-test-role': 'counselor' } })
    assert.equal(response.statusCode, 200)
    assert.equal(getDashboard.calls.length, 1)
    assert.equal(getDashboard.calls[0][1], owner.organizationId)
    assert.deepEqual(getDashboard.calls[0][2], { startDate: '2026-12-01', endDate: '2026-12-23' })
    assert.equal(getDashboard.calls[0][3], counsellor.userId)
  })

  it('returns 400 for an invalid or reversed date range', async () => {
    const malformed = await app.inject({ method: 'GET', url: '/api/performance?startDate=2026-02-30&endDate=2026-12-23', headers: { 'x-test-role': 'owner' } })
    const reversed = await app.inject({ method: 'GET', url: '/api/performance?startDate=2026-12-24&endDate=2026-12-23', headers: { 'x-test-role': 'owner' } })
    assert.equal(malformed.statusCode, 400)
    assert.equal(reversed.statusCode, 400)
    assert.equal(getDashboard.calls.length, 0)
  })

  it('passes a campaign filter through to the dashboard query', async () => {
    const campaignId = '44444444-4444-4444-8444-444444444444'
    const response = await app.inject({ method: 'GET', url: `/api/performance?${query}&campaignId=${campaignId}`, headers: { 'x-test-role': 'owner' } })
    assert.equal(response.statusCode, 200)
    assert.equal(getDashboard.calls.length, 1)
    assert.equal(getDashboard.calls[0][1], owner.organizationId)
    assert.deepEqual(getDashboard.calls[0][2], { startDate: '2026-12-01', endDate: '2026-12-23', campaignId })
    assert.equal(getDashboard.calls[0][3], undefined)
  })

  it('returns a successful empty dashboard for a valid range with no data', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/performance?startDate=2020-01-01&endDate=2020-01-01', headers: { 'x-test-role': 'owner' } })
    assert.equal(response.statusCode, 200)
    assert.equal(response.json().kpis.totalCalls, 0)
    assert.deepEqual(response.json().counsellorPerformance, [])
  })
})
