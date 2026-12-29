import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { pool } from '../lib/clients.js'
import { ADMIN_ROLES, parsePagination, requireOrganizationRole } from '../lib/authz.js'
import { writeAudit } from '../lib/audit.js'
import {
  decideReassignmentRequest,
  listReassignmentRequests,
} from '../services/reassignment.js'

function parseId(value: unknown): string | null {
  const parsed = z.string().uuid().safeParse(value)
  return parsed.success ? parsed.data : null
}

export async function registerReassignmentRoutes(app: FastifyInstance): Promise<void> {
  app.get('/v1/reassignments', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const status = ['pending', 'applied', 'rejected', 'cancelled'].includes(String(query.status))
      ? String(query.status)
      : 'all'
    const requests = await listReassignmentRequests(pool, {
      organizationId: access.organizationId,
      status,
      limit,
      offset,
    })
    const counts = await pool.query<{ status: string; count: string }>(
      `SELECT status, count(*)::text AS count FROM reassignment_requests
        WHERE organization_id = $1 GROUP BY status`,
      [access.organizationId],
    )
    return reply.send({
      requests,
      counts: Object.fromEntries(counts.rows.map((row) => [row.status, Number(row.count)])),
      limit,
      offset,
    })
  })

  app.post('/v1/reassignments/:requestId/approve', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const requestId = parseId((request.params as { requestId?: unknown }).requestId)
    if (!requestId) return reply.code(400).send({ error: 'Invalid reassignment request id.' })
    const parsed = z.object({ note: z.string().trim().max(1000).optional() }).safeParse(request.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: 'Check the approval note.' })
    const outcome = await decideReassignmentRequest(pool, {
      organizationId: access.organizationId,
      requestId,
      actorId: access.session.userId,
      approve: true,
      decisionNote: parsed.data.note ?? null,
    })
    if (!outcome.ok) return reply.code(outcome.status).send({ error: outcome.error })
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'reassignment.approved',
      entityType: 'student',
      entityId: outcome.request.studentId,
      after: { requestId, toCounsellorId: outcome.request.toCounsellorId, note: parsed.data.note ?? null },
      ip: request.ip,
    })
    return reply.send({ request: outcome.request })
  })

  app.post('/v1/reassignments/:requestId/reject', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const requestId = parseId((request.params as { requestId?: unknown }).requestId)
    if (!requestId) return reply.code(400).send({ error: 'Invalid reassignment request id.' })
    const parsed = z.object({ note: z.string().trim().max(1000).optional() }).safeParse(request.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: 'Check the rejection note.' })
    const outcome = await decideReassignmentRequest(pool, {
      organizationId: access.organizationId,
      requestId,
      actorId: access.session.userId,
      approve: false,
      decisionNote: parsed.data.note ?? null,
    })
    if (!outcome.ok) return reply.code(outcome.status).send({ error: outcome.error })
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'reassignment.rejected',
      entityType: 'student',
      entityId: outcome.request.studentId,
      after: { requestId, note: parsed.data.note ?? null },
      ip: request.ip,
    })
    return reply.send({ request: outcome.request })
  })
}
