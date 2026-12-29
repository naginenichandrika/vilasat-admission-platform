import assert from 'node:assert/strict'
import test from 'node:test'
import { isSyntheticEmailAddress } from './mailer.js'

test('synthetic and reserved domains are never treated as deliverable', () => {
  for (const address of [
    'qa.owner.alpha@vilasat.test',
    'qa.manager.alpha@vilasat.test',
    'demo@example.com',
    'person@mail.example',
    'nobody@host.invalid',
    'local@localhost',
    'not-an-email',
    '',
  ]) {
    assert.equal(isSyntheticEmailAddress(address), true, address)
  }
})

test('routable organization email addresses are allowed', () => {
  for (const address of ['owner@sunrise.edu.in', 'counsellor@admissions.example.org.in', 'team@vilasat.ai']) {
    assert.equal(isSyntheticEmailAddress(address), false, address)
  }
})
