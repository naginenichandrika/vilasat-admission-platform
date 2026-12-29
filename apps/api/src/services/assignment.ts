import type { Pool } from 'pg'

export interface AssignmentCandidate {
  counsellorId: string
  name: string
  activeLeads: number
  languages: string[]
  lastScore: number | null
  collegeLeads: number
}

export interface AssignmentChoice {
  counsellorId: string
  name: string
  reason: string
  candidate: AssignmentCandidate
}

const MAX_ACTIVE_LEADS = 250

/**
 * Picks a counsellor by workload, availability and expertise rather than raw
 * rank. Language overlaps and college experience are bonuses; overloaded
 * counsellors are excluded. Returns null when nobody has capacity.
 */
export async function pickBestCounsellor(
  db: Pool,
  organizationId: string,
  options: { language?: string | null; collegeId?: string | null; excludeCounsellorId?: string | null } = {},
): Promise<AssignmentChoice | null> {
  const result = await db.query<AssignmentCandidate>(
    `SELECT u.id AS "counsellorId",
            u.full_name AS name,
            COALESCE(u.languages, '{}') AS languages,
            (SELECT count(*)::int FROM students s
              WHERE s.assigned_counselor_id = u.id AND s.deleted_at IS NULL
                AND s.status NOT IN ('Admitted', 'Not interested', 'Opted out')) AS "activeLeads",
            (SELECT snap.score::float FROM counsellor_performance_snapshots snap
              WHERE snap.counsellor_id = u.id AND snap.organization_id = $1
              ORDER BY snap.period_start DESC, snap.created_at DESC LIMIT 1) AS "lastScore",
            (SELECT count(*)::int FROM students s
              JOIN student_college_preferences p ON p.student_id = s.id
              WHERE s.assigned_counselor_id = u.id AND p.college_id = $2
                AND p.status = 'active' AND s.deleted_at IS NULL) AS "collegeLeads"
       FROM users u
      WHERE u.organization_id = $1 AND u.active = true AND u.role IN ('counselor', 'admission_manager')`,
    [organizationId, options.collegeId ?? null],
  )
  const language = options.language?.trim().toLowerCase()
  const eligible = result.rows.filter((candidate) => candidate.activeLeads < MAX_ACTIVE_LEADS
    && candidate.counsellorId !== options.excludeCounsellorId)
  const languageMatches = language
    ? eligible.filter((candidate) => candidate.languages.some((item) => item.toLowerCase() === language))
    : []
  const pool = languageMatches.length > 0 ? languageMatches : eligible
  if (pool.length === 0) return null
  const scored = pool.map((candidate) => {
    const score = (candidate.lastScore ?? 50)
      - candidate.activeLeads * 2
      + candidate.collegeLeads * 3
      + (language && candidate.languages.some((item) => item.toLowerCase() === language) ? 15 : 0)
    return { candidate, score }
  })
  scored.sort((a, b) => b.score - a.score || a.candidate.activeLeads - b.candidate.activeLeads)
  const winner = scored[0].candidate
  const reasons = [
    `${winner.activeLeads} active leads`,
    options.collegeId ? `${winner.collegeLeads} leads for this college` : null,
    language && winner.languages.some((item) => item.toLowerCase() === language) ? `speaks ${options.language}` : null,
    winner.lastScore !== null ? `recent score ${winner.lastScore}` : null,
  ].filter(Boolean)
  return {
    counsellorId: winner.counsellorId,
    name: winner.name,
    reason: `Selected by availability and expertise: ${reasons.join(', ')}.`,
    candidate: winner,
  }
}
