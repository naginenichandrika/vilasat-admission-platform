import assert from 'node:assert/strict'
import test from 'node:test'
import { EmailQueue, type OutgoingEmail } from './emailQueue.js'

const message: OutgoingEmail = { to: 'counsellor@example.test', subject: 'Test', text: 'Body' }

test('EmailQueue retries transient failures and then delivers', async () => {
  const delays: number[] = []
  let attempts = 0
  const queue = new EmailQueue(async () => {
    attempts += 1
    if (attempts < 3) throw new Error('temporary provider failure')
  }, {
    maxAttempts: 3,
    retryDelayMs: 100,
    sleep: async (milliseconds) => { delays.push(milliseconds) },
  })

  const delivered = await queue.enqueue(message)
  assert.equal(delivered, true)
  assert.equal(attempts, 3)
  assert.deepEqual(delays, [100, 200])
  assert.deepEqual(queue.stats, { delivered: 1, failed: 0, pending: 0 })
})

test('EmailQueue stops after maxAttempts and reports failure without throwing', async () => {
  const failures: string[] = []
  let attempts = 0
  const queue = new EmailQueue(async () => {
    attempts += 1
    throw new Error('permanent provider failure')
  }, {
    maxAttempts: 2,
    retryDelayMs: 0,
    sleep: async () => {},
    onFailure: (failedMessage) => { failures.push(failedMessage.subject) },
  })

  const delivered = await queue.enqueue(message)
  assert.equal(delivered, false)
  assert.equal(attempts, 2)
  assert.deepEqual(failures, ['Test'])
  assert.deepEqual(queue.stats, { delivered: 0, failed: 1, pending: 0 })
})
