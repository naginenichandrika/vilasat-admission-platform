import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { z } from 'zod'
import { pool } from '../lib/clients.js'
import {
  ADMIN_ROLES,
  parsePagination,
  requireOrganizationRole,
  requireSession,
  resolveOrganizationId,
} from '../lib/authz.js'
import { runScheduledWork } from '../jobs/scheduler.js'
import { integrationStatus } from '../config.js'

export interface SystemRouteDependencies {
  db?: Pool
}

export async function registerSystemRoutes(
  app: FastifyInstance,
  dependencies: SystemRouteDependencies = {},
): Promise<void> {
  const db = dependencies.db ?? pool
  app.get('/v1/audit-logs', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const entityType = typeof query.entityType === 'string' ? query.entityType : null
    const result = await db.query(
      `SELECT a.id, a.action, a.entity_type AS "entityType", a.entity_id AS "entityId",
              a.before, a.after, a.ip_address AS "ipAddress", a.created_at AS "createdAt",
              u.full_name AS "actorName"
         FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
        WHERE a.organization_id = $1 AND ($2::text IS NULL OR a.entity_type = $2)
        ORDER BY a.created_at DESC LIMIT $3 OFFSET $4`,
      [access.organizationId, entityType, limit, offset],
    )
    return reply.send({ auditLogs: result.rows, limit, offset })
  })

  app.post('/v1/jobs/run', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const result = await runScheduledWork(pool, request.log)
    return reply.send({ ran: true, result })
  })

  app.get('/v1/config/status', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = session.organizationId
      ?? (typeof (request.query as Record<string, unknown>).organizationId === 'string'
        ? (request.query as Record<string, string>).organizationId
        : null)
    const settings = organizationId
      ? await pool.query(
        `SELECT auto_assignment_mode AS "autoAssignmentMode",
                outside_hours_policy AS "outsideHoursPolicy",
                report_interval_minutes AS "reportIntervalMinutes",
                max_call_attempts AS "maxCallAttempts",
                retry_intervals_minutes AS "retryIntervalsMinutes",
                leaderboard_visibility AS "leaderboardVisibility"
           FROM organization_settings WHERE organization_id = $1`,
        [organizationId],
      )
      : null
    return reply.send({
      integrations: integrationStatus(),
      organization: settings?.rows[0] ?? null,
    })
  })

  app.post('/v1/integrations/webhook-test', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const parsed = z.object({ provider: z.enum(['meta', 'whatsapp', 'telephony']) }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Choose a webhook provider.' })
    const status = integrationStatus()
    const providerStatus = parsed.data.provider === 'meta'
      ? status.meta_ads
      : parsed.data.provider === 'whatsapp'
        ? status.whatsapp
        : status.telephony
    return reply.send({
      provider: parsed.data.provider,
      configured: providerStatus.configured,
      live: providerStatus.live,
      detail: providerStatus.detail,
      endpoints: {
        meta: '/v1/webhooks/meta',
        whatsapp: '/v1/webhooks/whatsapp',
        telephony: '/v1/webhooks/telephony',
      },
    })
  })
}
