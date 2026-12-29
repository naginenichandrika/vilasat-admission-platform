import assert from 'node:assert/strict'
import test from 'node:test'
import { writeAudit } from './audit.js'

test('writes audit entries with organization, actor and JSON details', async () => {
  let captured: { sql: string; values: unknown[] } | undefined

  const db = {
    query: async (sql: string, values: unknown[]) => {
      captured = { sql, values }
      return { rows: [], rowCount: 1 }
    },
  } as unknown as Parameters<typeof writeAudit>[0]

  await writeAudit(db, {
    organizationId: 'org-1',
    actorId: 'user-1',
    action: 'students.exported',
    entityType: 'student',
    entityId: 'student-1',
    before: { status: 'new' },
    after: { status: 'exported' },
    ip: '127.0.0.1',
  })

  assert.ok(captured)
  assert.match(captured.sql, /INSERT INTO audit_logs/)
  assert.deepEqual(captured.values, [
    'org-1',
    'user-1',
    'students.exported',
    'student',
    'student-1',
    '{"status":"new"}',
    '{"status":"exported"}',
    '127.0.0.1',
  ])
})

test('handles audit database errors without throwing', async () => {
  const originalError = console.error
  let logged = false
  console.error = () => { logged = true }

  try {
    const db = {
      query: async () => {
        throw new Error('synthetic database failure')
      },
    } as unknown as Parameters<typeof writeAudit>[0]

    await assert.doesNotReject(() => writeAudit(db, {
      organizationId: 'org-1',
      actorId: 'user-1',
      action: 'students.exported',
      entityType: 'student',
    }))

    assert.equal(logged, true)
  } finally {
    console.error = originalError
  }
})
