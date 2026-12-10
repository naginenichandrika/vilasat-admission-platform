import type { FastifyReply, FastifyRequest } from 'fastify'

/**
 * Structural mirror of the authenticated session stored in Redis and attached
 * to every request by the `onRequest` hook in server.ts.
 */
export interface AuthSession {
  userId: string
  organizationId: string | null
  name: string
  email: string
  role: 'owner' | 'admin' | 'admission_manager' | 'counselor' | 'platform_admin'
}

export const ADMIN_ROLES: ReadonlyArray<AuthSession['role']> = [
  'owner',
  'admin',
  'admission_manager',
  'platform_admin',
]

/**
 * Roles that may change operational configuration: college catalogue,
 * campaigns, working hours and integrations. Admission managers are the
 * operational equivalent of admins, so they are included here; billing and
 * team ownership stay restricted to owner/admin/platform_admin elsewhere.
 */
export const CONFIG_ROLES: ReadonlyArray<AuthSession['role']> = [
  'owner',
  'admin',
  'admission_manager',
  'platform_admin',
]

export function getSession(request: FastifyRequest): AuthSession | null {
  return (request.session as AuthSession | null) ?? null
}

export function requireSession(request: FastifyRequest, reply: FastifyReply): AuthSession | null {
  const session = getSession(request)
  if (!session) {
    void reply.code(401).send({ error: 'Sign in is required.' })
    return null
  }
  return session
}

export function hasRole(session: AuthSession, roles: ReadonlyArray<AuthSession['role']>): boolean {
  return roles.includes(session.role)
}

/**
 * Resolves the organization a request is allowed to act on.
 *
 * - Organization users are always pinned to their own organization; a
 *   mismatching `organizationId` is rejected instead of silently ignored.
 * - Platform admins may target an organization explicitly via
 *   `?organizationId=` (or the `x-organization-id` header).
 */
export function resolveOrganizationId(
  request: FastifyRequest,
  reply: FastifyReply,
  session: AuthSession,
): string | null {
  const query = request.query as { organizationId?: unknown } | undefined
  const header = request.headers['x-organization-id']
  const requested = typeof query?.organizationId === 'string'
    ? query.organizationId
    : typeof header === 'string'
      ? header
      : undefined

  if (session.role === 'platform_admin') {
    if (!requested) {
      void reply.code(400).send({ error: 'Select an organization first.' })
      return null
    }
    return requested
  }

  if (!session.organizationId) {
    void reply.code(403).send({ error: 'This account is not linked to an organization.' })
    return null
  }
  if (requested && requested !== session.organizationId) {
    void reply.code(403).send({ error: 'You do not have access to this organization.' })
    return null
  }
  return session.organizationId
}

export function requireOrganizationRole(
  request: FastifyRequest,
  reply: FastifyReply,
  roles: ReadonlyArray<AuthSession['role']>,
): { session: AuthSession; organizationId: string } | null {
  const session = requireSession(request, reply)
  if (!session) return null
  if (!hasRole(session, roles)) {
    void reply.code(403).send({ error: 'You do not have permission to perform this action.' })
    return null
  }
  const organizationId = resolveOrganizationId(request, reply, session)
  if (!organizationId) return null
  return { session, organizationId }
}

export interface Pagination {
  limit: number
  offset: number
}

export function parsePagination(query: unknown): Pagination {
  const source = (query ?? {}) as Record<string, unknown>
  const limit = Math.min(Math.max(Number(source.limit) || 50, 1), 200)
  const offset = Math.max(Number(source.offset) || 0, 0)
  return { limit, offset }
}

export function isQueryString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}
