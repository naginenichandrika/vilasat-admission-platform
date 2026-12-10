import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_WEIGHTS,
  scoreCounsellors,
  smoothedRate,
  validateWeights,
  type CounsellorMetrics,
} from './scoring.js'

function metrics(overrides: Partial<CounsellorMetrics> = {}): CounsellorMetrics {
  return {
    callsAttempted: 0,
    callsConnected: 0,
    qualifiedInterests: 0,
    followUpsCompleted: 0,
    followUpsPending: 0,
    appointments: 0,
    admissions: 0,
    accurateRecords: 0,
    auditedRecords: 0,
    ...overrides,
  }
}

test('smooths small samples toward the team prior', () => {
  const lowVolume = smoothedRate(2, 2, 0.4, 10)
  assert.ok(lowVolume < 1, 'a tiny perfect sample must not reach a 100% rate')
  assert.ok(lowVolume > 0.4, 'the sample still pulls above the prior')
  assert.equal(smoothedRate(0, 0, 0.4), 0.4)
  assert.throws(() => smoothedRate(-1, 2, 0.5))
})

test('rejects invalid weights', () => {
  assert.throws(() => validateWeights({ ...DEFAULT_WEIGHTS, admission: -1 }))
  assert.throws(() => validateWeights({
    connectedCall: 0, qualifiedInterest: 0, followUpCompleted: 0,
    appointment: 0, admission: 0, dataAccuracy: 0,
  }))
  assert.doesNotThrow(() => validateWeights(DEFAULT_WEIGHTS))
})

test('scores, ranks and reports rates for each counsellor', () => {
  const scored = scoreCounsellors([
    {
      counsellorId: 'c1',
      metrics: metrics({
        callsAttempted: 100, callsConnected: 70, qualifiedInterests: 35,
        followUpsCompleted: 30, followUpsPending: 5, appointments: 20,
        admissions: 8, accurateRecords: 9, auditedRecords: 10,
      }),
    },
    {
      counsellorId: 'c2',
      metrics: metrics({
        callsAttempted: 50, callsConnected: 20, qualifiedInterests: 5,
        followUpsCompleted: 8, followUpsPending: 12, appointments: 2,
        admissions: 0, accurateRecords: 4, auditedRecords: 10,
      }),
    },
  ])
  assert.equal(scored.length, 2)
  assert.equal(scored[0].counsellorId, 'c1')
  assert.equal(scored[0].rank, 1)
  assert.equal(scored[1].rank, 2)
  assert.ok(scored[0].score > scored[1].score)
  for (const entry of scored) {
    assert.ok(entry.score >= 0 && entry.score <= 100)
    assert.ok(entry.rates.connectedCall >= 0 && entry.rates.connectedCall <= 1)
  }
})

test('handles an empty team without dividing by zero', () => {
  assert.deepEqual(scoreCounsellors([]), [])
})
