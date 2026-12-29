import type { Pool, PoolClient } from 'pg'

export interface CallerIdentityResolution {
  callerIdentity: string | null
  source: 'campaign_college' | 'student_preference_college' | 'request' | 'none'
  collegeId: string | null
  collegeName: string | null
}

export interface ResolveCallerIdentityInput {
  organizationId: string
  studentId: string
  campaignId?: string | null
  requestedIdentity?: string | null
}

/**
 * Resolves the outbound caller ID for an operational call. A campaign always
 * uses the approved calling number configured on its college. Manual calls
 * use the top preference college's number when one is configured, otherwise
 * the explicitly requested provider-verified identity.
 */
export async function resolveCallerIdentity(
  db: Pool | PoolClient,
  input: ResolveCallerIdentityInput,
): Promise<CallerIdentityResolution> {
  const requested = input.requestedIdentity?.trim() || null
  if (input.campaignId) {
    const campaign = await db.query<{ college_id: string; name: string; caller_identity: string | null }>(
      `SELECT c.college_id, col.name, col.caller_identity
         FROM campaigns c JOIN colleges col ON col.id = c.college_id
        WHERE c.id = $1 AND c.organization_id = $2`,
      [input.campaignId, input.organizationId],
    )
    const row = campaign.rows[0]
    if (!row) {
      return { callerIdentity: null, source: 'none', collegeId: null, collegeName: null }
    }
    const configured = row.caller_identity?.trim() || null
    if (configured) {
      return { callerIdentity: configured, source: 'campaign_college', collegeId: row.college_id, collegeName: row.name }
    }
    if (requested) {
      return { callerIdentity: requested, source: 'request', collegeId: row.college_id, collegeName: row.name }
    }
    return { callerIdentity: null, source: 'none', collegeId: row.college_id, collegeName: row.name }
  }

  const preference = await db.query<{ college_id: string; name: string; caller_identity: string | null }>(
    `SELECT p.college_id, col.name, col.caller_identity
       FROM student_college_preferences p JOIN colleges col ON col.id = p.college_id
      WHERE p.student_id = $1 AND p.organization_id = $2 AND p.status = 'active'
      ORDER BY p.priority, p.created_at
      LIMIT 1`,
    [input.studentId, input.organizationId],
  )
  const college = preference.rows[0]
  const configured = college?.caller_identity?.trim() || null
  if (configured) {
    return {
      callerIdentity: configured,
      source: 'student_preference_college',
      collegeId: college.college_id,
      collegeName: college.name,
    }
  }
  if (requested) {
    return {
      callerIdentity: requested,
      source: 'request',
      collegeId: college?.college_id ?? null,
      collegeName: college?.name ?? null,
    }
  }
  return {
    callerIdentity: null,
    source: 'none',
    collegeId: college?.college_id ?? null,
    collegeName: college?.name ?? null,
  }
}
