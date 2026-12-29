import assert from 'node:assert/strict'
import test from 'node:test'
import { parsePerformanceQuery, performanceCounsellorScope } from './performanceQuery.js'

const counsellorId = '11111111-1111-4111-8111-111111111111'
const campaignId = '22222222-2222-4222-8222-222222222222'

test('parsePerformanceQuery accepts a valid inclusive date range and optional UUID filters', () => {
  const basic = parsePerformanceQuery({ startDate: '2026-12-01', endDate: '2026-12-24' })
  assert.deepEqual(basic, { ok: true, value: { startDate: '2026-12-01', endDate: '2026-12-24' } })

  const filtered = parsePerformanceQuery({
    startDate: '2026-12-01',
    endDate: '2026-12-01',
    counsellorId,
    campaignId,
  })
  assert.deepEqual(filtered, {
    ok: true,
    value: { startDate: '2026-12-01', endDate: '2026-12-01', counsellorId, campaignId },
  })
})

test('parsePerformanceQuery rejects missing, malformed and impossible dates', () => {
  assert.deepEqual(parsePerformanceQuery({}), { ok: false, error: 'Invalid performance filters.' })
  assert.deepEqual(parsePerformanceQuery({ startDate: '2026-12-01' }), { ok: false, error: 'Invalid performance filters.' })
  assert.deepEqual(parsePerformanceQuery({ startDate: '2026-13-01', endDate: '2026-12-24' }), { ok: false, error: 'Invalid performance filters.' })
  assert.deepEqual(parsePerformanceQuery({ startDate: '2026-02-30', endDate: '2026-03-01' }), { ok: false, error: 'Invalid performance filters.' })
  assert.deepEqual(parsePerformanceQuery({ startDate: '12/01/2026', endDate: '2026-12-24' }), { ok: false, error: 'Invalid performance filters.' })
})

test('parsePerformanceQuery rejects invalid UUID filters and reversed ranges', () => {
  assert.deepEqual(
    parsePerformanceQuery({ startDate: '2026-12-01', endDate: '2026-12-24', counsellorId: 'not-a-uuid' }),
    { ok: false, error: 'Invalid performance filters.' },
  )
  assert.deepEqual(
    parsePerformanceQuery({ startDate: '2026-12-24', endDate: '2026-12-01' }),
    { ok: false, error: 'Start date must be on or before end date.' },
  )
})

test('performanceCounsellorScope pins non-admin users to their own id', () => {
  assert.equal(performanceCounsellorScope(true, counsellorId), undefined)
  assert.equal(performanceCounsellorScope(false, counsellorId), counsellorId)
})
