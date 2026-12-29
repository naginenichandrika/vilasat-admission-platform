import assert from 'node:assert/strict'
import test from 'node:test'
import { canRegisterOrganization } from './registrationGate.js'

test('bootstrap mode permits registration before the first organization', () => {
  assert.equal(canRegisterOrganization('bootstrap', false), true)
})

test('bootstrap mode blocks registration after an organization exists', () => {
  assert.equal(canRegisterOrganization('bootstrap', true), false)
})

test('explicit open mode permits registration whether or not an organization exists', () => {
  assert.equal(canRegisterOrganization('true', false), true)
  assert.equal(canRegisterOrganization('true', true), true)
})

test('explicit closed mode blocks registration in both states', () => {
  assert.equal(canRegisterOrganization('false', false), false)
  assert.equal(canRegisterOrganization('false', true), false)
})
