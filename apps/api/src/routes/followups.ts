import { z } from 'zod'
import type { FastifyInstance } from 'fastify'
import { pool } from '../lib/clients.js'
import {
  ADMIN_ROLES,
  hasRole,
  parsePagination,
  requireOrganizationRole,
  requireSession,
  resolveOrganizationId,
} from '../lib/authz.js'
import { evaluateAutoReassignment } from '../services/reassignment.js'

function parseId(value: unknown): string | null {
  const parsed = z.string().uuid().safeParse(value)
  return parsed.success ? parsed.data : null
}

export async function registerFollowUpRoutes(app: FastifyInstance): Promise<void> {
  app.get('/v1/follow-ups', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const status = typeof query.status === 'string' ? query.status : 'all'
    const counsellorFilter = hasRole(session, ADMIN_ROLES)
      ? (typeof query.counsellorId === 'string' ? query.counsellorId : null)
      : session.userId
    const result = await pool.query(
      `SELECT f.id, f.student_id AS "studentId", s.full_name AS "studentName", s.phone,
              f.counsellor_id AS "counsellorId", u.full_name AS "counsellorName",
              f.kind, f.sequence, f.due_at AS "dueAt", f.status, f.notes,
              f.completed_at AS "completedAt", f.created_at AS "createdAt"
         FROM follow_up_tasks f
         JOIN students s ON s.id = f.student_id
         LEFT JOIN users u ON u.id = f.counsellor_id
        WHERE f.organization_id = $1 AND ($2 = 'all' OR f.status = $2)
          AND ($3::uuid IS NULL OR f.counsellor_id = $3::uuid)
          AND s.deleted_at IS NULL
        ORDER BY f.due_at ASC LIMIT $4 OFFSET $5`,
      [organizationId, status, counsellorFilter, limit, offset],
    )
    const counts = await pool.query<{ status: string; count: string }>(
      `SELECT status, count(*)::text AS count FROM follow_up_tasks
        WHERE organization_id = $1 AND ($2::uuid IS NULL OR counsellor_id = $2::uuid)
        GROUP BY status`,
      [organizationId, counsellorFilter],
    )
    return reply.send({
      followUps: result.rows,
      counts: Object.fromEntries(counts.rows.map((row) => [row.status, Number(row.count)])),
      limit,
      offset,
    })
  })

  app.patch('/v1/follow-ups/:followUpId', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const followUpId = parseId((request.params as { followUpId?: unknown }).followUpId)
    if (!followUpId) return reply.code(400).send({ error: 'Invalid follow-up id.' })
    const parsed = z.object({
      status: z.enum(['completed', 'cancelled']),
      notes: z.string().trim().max(2000).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Choose completed or cancelled.' })
    const task = await pool.query<{ id: string; student_id: string; counsellor_id: string | null }>(
      `SELECT id, student_id, counsellor_id FROM follow_up_tasks
        WHERE id = $1 AND organization_id = $2`,
      [followUpId, organizationId],
    )
    if (!task.rowCount) return reply.code(404).send({ error: 'Follow-up not found.' })
    if (!hasRole(session, ADMIN_ROLES) && task.rows[0].counsellor_id !== session.userId) {
      return reply.code(403).send({ error: 'This follow-up is assigned to another counsellor.' })
    }
    await pool.query(
      `UPDATE follow_up_tasks SET status = $2, notes = COALESCE($3, notes),
         completed_at = CASE WHEN $2 = 'completed' THEN now() ELSE completed_at END, updated_at = now()
       WHERE id = $1`,
      [followUpId, parsed.data.status, parsed.data.notes ?? null],
    )
    await pool.query(
      `INSERT INTO follow_up_history (organization_id, task_id, action, actor_id, notes)
       VALUES ($1,$2,$3,$4,$5)`,
      [organizationId, followUpId, parsed.data.status, session.userId, parsed.data.notes ?? null],
    )
    const remaining = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM follow_up_tasks
        WHERE student_id = $1 AND status = 'pending'`,
      [task.rows[0].student_id],
    )
    await pool.query(
      `UPDATE students SET follow_up_status = $2, updated_at = now() WHERE id = $1`,
      [task.rows[0].student_id, Number(remaining.rows[0].count) > 0 ? 'pending' : 'completed'],
    )
    let reassignment: Awaited<ReturnType<typeof evaluateAutoReassignment>> | null = null
    if (parsed.data.status === 'completed') {
      try {
        reassignment = await evaluateAutoReassignment(pool, {
          organizationId,
          studentId: task.rows[0].student_id,
          actorId: session.userId,
        })
      } catch (error) {
        request.log.error({ error, followUpId }, 'Auto-reassignment evaluation failed after follow-up completion.')
      }
    }
    return reply.send({ updated: true, reassignment })
  })

  app.get('/v1/retries/due', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const result = await pool.query(
      `SELECT s.id, s.full_name AS "fullName", s.phone, s.call_attempt_count AS "callAttemptCount",
              s.next_retry_at AS "nextRetryAt", s.assigned_counselor_id AS "assignedCounselorId",
              u.full_name AS "counsellorName"
         FROM students s LEFT JOIN users u ON u.id = s.assigned_counselor_id
        WHERE s.organization_id = $1 AND s.deleted_at IS NULL
          AND s.next_retry_at IS NOT NULL AND s.next_retry_at <= now() + interval '1 hour'
        ORDER BY s.next_retry_at LIMIT 200`,
      [access.organizationId],
    )
    return reply.send({ retries: result.rows })
  })
}
