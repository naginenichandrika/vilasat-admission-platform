import assert from 'node:assert/strict'
import test from 'node:test'
import { decideRetry, isAttemptAnswered, moveIntoCallingWindow, type RetryPolicy } from './retry.js'
import { getZonedParts } from './workingHours.js'

const policy: RetryPolicy = {
  maxAttempts: 3,
  intervalsMinutes: [60, 240, 1440],
  callingWindowStart: '09:00',
  callingWindowEnd: '20:00',
  timezone: 'Asia/Kolkata',
}

test('schedules the next retry inside the calling window', () => {
  const decision = decideRetry(1, new Date('2026-01-05T04:30:00Z'), policy)
  assert.equal(decision.done, false)
  assert.equal(decision.status, 'retry_scheduled')
  const local = getZonedParts(decision.nextAttemptAt!, policy.timezone)
  assert.equal(local.hour, 11)
  assert.equal(local.minute, 0)
})

test('moves a late retry into the next allowed window', () => {
  // 23:00 IST plus 60 minutes is outside 09:00-20:00.
  const decision = decideRetry(1, new Date('2026-01-05T17:30:00Z'), policy)
  assert.equal(decision.done, false)
  const local = getZonedParts(decision.nextAttemptAt!, policy.timezone)
  assert.equal(local.hour, 9)
  assert.equal(local.minute, 0)
  assert.equal(local.date, '2026-01-06')
})

test('stops retrying at the maximum attempt count', () => {
  const decision = decideRetry(3, new Date('2026-01-05T04:30:00Z'), policy)
  assert.equal(decision.done, true)
  assert.equal(decision.status, 'unresolved')
  assert.equal(decision.nextAttemptAt, undefined)
})

test('rejects invalid input and impossible windows', () => {
  assert.throws(() => decideRetry(-1, new Date(), policy))
  assert.throws(() => decideRetry(1.5, new Date(), policy))
  assert.throws(() => decideRetry(1, new Date(), { ...policy, maxAttempts: 0 }))
  assert.throws(() => moveIntoCallingWindow(new Date(), {
    callingWindowStart: '04:00',
    callingWindowEnd: '04:00',
    timezone: 'Asia/Kolkata',
  }))
})

test('classifies answered and unanswered outcomes', () => {
  assert.equal(isAttemptAnswered('Interested'), true)
  assert.equal(isAttemptAnswered('no_answer'), false)
  assert.equal(isAttemptAnswered(' NO CONVERSATION '), false)
})
