import assert from 'node:assert/strict'
import test from 'node:test'
import { parseCapturedSubscriptionPayment } from './billing.js'

test('parses a captured Razorpay subscription payment', () => {
  assert.deepEqual(parseCapturedSubscriptionPayment({
    id: 'pay_123',
    amount: 499900,
    currency: 'INR',
    status: 'captured',
    created_at: 1_798_000_000,
  }), {
    id: 'pay_123',
    amountPaise: 499900,
    currency: 'INR',
    capturedAtSeconds: 1_798_000_000,
  })
})

test('rejects payments that are incomplete, not captured, or unsafe to total', () => {
  const payment = {
    id: 'pay_123',
    amount: 499900,
    currency: 'INR',
    status: 'captured',
    created_at: 1_798_000_000,
  }
  assert.equal(parseCapturedSubscriptionPayment({ ...payment, status: 'authorized' }), null)
  assert.equal(parseCapturedSubscriptionPayment({ ...payment, amount: Number.MAX_SAFE_INTEGER + 1 }), null)
  assert.equal(parseCapturedSubscriptionPayment({ ...payment, currency: 'USD' }), null)
  assert.equal(parseCapturedSubscriptionPayment({ ...payment, created_at: undefined }), null)
  assert.equal(parseCapturedSubscriptionPayment(null), null)
})
