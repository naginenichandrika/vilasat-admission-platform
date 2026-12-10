import assert from 'node:assert/strict'
import test from 'node:test'
import { hashPassword, verifyPassword } from './password.js'

test('password hashes verify only the original password', async () => {
  const hash = await hashPassword('a secure password used in a test')
  assert.equal(await verifyPassword('a secure password used in a test', hash), true)
  assert.equal(await verifyPassword('a different password', hash), false)
})
