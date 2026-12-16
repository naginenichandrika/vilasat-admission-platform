import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ADMIN_ROLES,
  CONFIG_ROLES,
  hasRole,
  parsePagination,
  isQueryString,
  resolveOrganizationId,
  type AuthSession,
} from './authz.js'
import type { FastifyReply, FastifyRequest } from 'fastify'

const session: AuthSession = {
  userId: 'user-1',
  organizationId: 'org-1',
  name: 'Test User',
  email: 'test@example.com',
  role: 'admin',
}

function mockRequest(query = {}, headers = {}) {
  return { query, headers } as unknown as FastifyRequest
}

function mockReply() {
  let statusCode = 200
  let body: unknown
  const reply = {
    code(code: number) {
      statusCode = code
      return reply
    },
    send(value: unknown) {
      body = value
      return reply
    },
  }
  return {
    reply: reply as unknown as FastifyReply,
    get statusCode() { return statusCode },
    get body() { return body },
  }
}

test('admin and configuration roles include admission managers', () => {
  assert.equal(ADMIN_ROLES.includes('admission_manager'), true)
  assert.equal(CONFIG_ROLES.includes('admission_manager'), true)
  assert.equal(ADMIN_ROLES.includes('counselor'), false)
})

test('role checks accept and reject expected roles', () => {
  assert.equal(hasRole(session, ADMIN_ROLES), true)
  assert.equal(hasRole({ ...session, role: 'counselor' }, ADMIN_ROLES), false)
})

test('organization users are restricted to their own organization', () => {
  const reply = mockReply()
  const result = resolveOrganizationId(mockRequest(), reply.reply, session)
  assert.equal(result, 'org-1')
})

test('organization users cannot request another organization', () => {
  const reply = mockReply()
  const result = resolveOrganizationId(
    mockRequest({ organizationId: 'org-2' }),
    reply.reply,
    session,
  )
  assert.equal(result, null)
  assert.equal(reply.statusCode, 403)
})

test('platform admins must explicitly select an organization', () => {
  const reply = mockReply()
  const result = resolveOrganizationId(
    mockRequest(),
    reply.reply,
    { ...session, organizationId: null, role: 'platform_admin' },
  )
  assert.equal(result, null)
  assert.equal(reply.statusCode, 400)
})

test('platform admins can select an organization using the query', () => {
  const result = resolveOrganizationId(
    mockRequest({ organizationId: 'org-2' }),
    mockReply().reply,
    { ...session, organizationId: null, role: 'platform_admin' },
  )
  assert.equal(result, 'org-2')
})

test('platform admins can select an organization using the header', () => {
  const result = resolveOrganizationId(
    mockRequest({}, { 'x-organization-id': 'org-3' }),
    mockReply().reply,
    { ...session, organizationId: null, role: 'platform_admin' },
  )
  assert.equal(result, 'org-3')
})

test('pagination applies defaults and maximum limits', () => {
  assert.deepEqual(parsePagination({}), { limit: 50, offset: 0 })
  assert.deepEqual(parsePagination({ limit: 500, offset: -5 }), { limit: 200, offset: 0 })
  assert.deepEqual(parsePagination({ limit: 10, offset: 20 }), { limit: 10, offset: 20 })
})

test('query string validation rejects empty values', () => {
  assert.equal(isQueryString('hello'), true)
  assert.equal(isQueryString('  '), false)
  assert.equal(isQueryString(123), false)
})
