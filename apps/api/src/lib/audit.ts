import type { Pool, PoolClient } from 'pg'

type Queryable = Pick<Pool | PoolClient, 'query'>

export interface AuditEntry {
  organizationId: string | null
  actorId: string | null
  action: string
  entityType: string
  entityId?: string | null
  before?: unknown
  after?: unknown
  ip?: string | null
}

/** Best-effort audit write; never let an audit failure hide the real response. */
export async function writeAudit(db: Queryable, entry: AuditEntry): Promise<void> {
  try {
    await db.query(
      `INSERT INTO audit_logs (organization_id, actor_id, action, entity_type, entity_id, before, after, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        entry.organizationId,
        entry.actorId,
        entry.action,
        entry.entityType,
        entry.entityId ?? null,
        entry.before === undefined ? null : JSON.stringify(entry.before),
        entry.after === undefined ? null : JSON.stringify(entry.after),
        entry.ip ?? null,
      ],
    )
  } catch (error) {
    console.error('Audit log write failed.', error)
  }
}
