import type { FastifyReply, FastifyRequest } from 'fastify'
import { pool } from '../lib/clients.js'
import { getSession } from '../lib/authz.js'
import { isAccessAllowed } from './workingHours.js'
import { accessState, getEffectiveSchedule } from './schedule.js'

const SKIP_PREFIXES = [
  '/healthz',
  '/v1/auth/',
  '/v1/webhooks/',
  '/v1/me/access',
  '/v1/me/heartbeat',
]

/**
 * Server-side working-hours gate. Applies to counsellors only; admins and
 * platform admins are exempt. The organization policy decides whether access
 * outside hours is blocked, read-only, or unrestricted.
 */
export async function enforceWorkingHours(request: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  const session = getSession(request)
  if (!session || session.role !== 'counselor' || !session.organizationId) return true
  const url = request.url.split('?')[0]
  if (SKIP_PREFIXES.some((prefix) => url.startsWith(prefix))) return true
  if (request.method === 'OPTIONS') return true

  try {
    const schedule = await getEffectiveSchedule(pool, session.organizationId, session.userId, new Date())
    if (!schedule) return true
    const state = accessState(schedule, new Date())
    const decision = isAccessAllowed(state, schedule.policy, request.method)
    if (decision.allowed) return true
    void reply.code(403).send({
      error: decision.message,
      code: 'OUTSIDE_WORKING_HOURS',
      localTime: state.localTime,
      reason: state.reason,
    })
    return false
  } catch (error) {
    request.log.error({ err: error }, 'Working-hours check failed; allowing the request.')
    return true
  }
}
