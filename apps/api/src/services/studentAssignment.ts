import type { Pool, PoolClient } from 'pg'
import { pool as defaultPool } from '../lib/clients.js'
import { writeAudit } from '../lib/audit.js'

export interface AssignCounsellorInput {
  organizationId: string
  studentId: string
  counsellorId: string
  actorId: string | null
  reason?: string
  type?: 'manual' | 'automatic' | 'reassignment'
}

/**
 * Reassigns a student and records the full assignment history. When an open
 * transaction is supplied the caller owns BEGIN/COMMIT so reassignment and
 * its approval record commit atomically.
 */
export async function assignCounsellor(input: AssignCounsellorInput, db?: Pool | PoolClient): Promise<boolean> {
  const ownsClient = !db
  const client = db ?? await defaultPool.connect()
  const run = async (): Promise<boolean> => {
    const counsellor = await client.query(
      `SELECT 1 FROM users WHERE id = $1 AND organization_id = $2 AND active = true
        AND role IN ('counselor', 'admission_manager', 'admin', 'owner')`,
      [input.counsellorId, input.organizationId],
    )
    if (!counsellor.rowCount) return false
    await client.query(
      `UPDATE counsellor_assignments SET active = false, unassigned_at = now()
        WHERE student_id = $1 AND active`,
      [input.studentId],
    )
    await client.query(
      `INSERT INTO counsellor_assignments (organization_id, student_id, counsellor_id, assigned_by,
         assignment_type, reason)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [input.organizationId, input.studentId, input.counsellorId, input.actorId, input.type ?? 'manual', input.reason ?? null],
    )
    await client.query('UPDATE students SET assigned_counselor_id = $2, updated_at = now() WHERE id = $1', [input.studentId, input.counsellorId])
    await writeAudit(client, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      action: 'student.assigned',
      entityType: 'student',
      entityId: input.studentId,
      after: { counsellorId: input.counsellorId, type: input.type ?? 'manual', reason: input.reason ?? null },
    })
    return true
  }

  try {
    if (ownsClient) {
      await client.query('BEGIN')
      const ok = await run()
      await client.query(ok ? 'COMMIT' : 'ROLLBACK')
      return ok
    }
    return await run()
  } catch (error) {
    if (ownsClient) await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    if (ownsClient) (client as PoolClient).release()
  }
}

/** Re-exported for services that only need the pool type. */
export type AssignmentDb = Pool
