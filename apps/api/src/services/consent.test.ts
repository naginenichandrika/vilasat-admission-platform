import assert from 'node:assert/strict'
import test from 'node:test'
import { canContact, normalizePhone, summarizeRejection } from './consent.js'

test('an explicit opt-out always wins', () => {
  assert.equal(canContact('whatsapp', { consent: true, optedOut: true }).reason, 'opted_out')
  assert.equal(canContact('call', { consent: true, channelConsent: 'opted_out' }).allowed, false)
})

test('per-channel preferences and consent rows are respected', () => {
  assert.equal(canContact('call', { consent: true }).allowed, true)
  assert.equal(canContact('whatsapp', { consent: true, preferences: { whatsapp: false } }).reason, 'channel_disabled')
  assert.equal(canContact('whatsapp', { consent: false, channelConsent: 'opted_in' }).allowed, true)
  assert.equal(canContact('email', { consent: false }).reason, 'no_consent')
})

test('normalizes phone numbers to the last ten digits', () => {
  assert.equal(normalizePhone('+91 98765-43210'), '9876543210')
  assert.equal(normalizePhone('9876543210'), '9876543210')
})

test('derives rejection reasons only from explicit transcript evidence', () => {
  const fees = summarizeRejection('The fees are too expensive for our family budget.')
  assert.equal(fees?.reason, 'High fees')
  const elsewhere = summarizeRejection('He is already admitted to another college.')
  assert.equal(elsewhere?.reason, 'Already admitted elsewhere')
  assert.equal(summarizeRejection('We talked about the syllabus and the semester schedule.'), null)
  assert.equal(summarizeRejection('   '), null)
})
