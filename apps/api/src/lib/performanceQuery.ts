import { z } from 'zod'

export interface PerformanceQuery {
  startDate: string
  endDate: string
  counsellorId?: string
  campaignId?: string
}

const isoDate = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates must use YYYY-MM-DD.')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`)
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  }, 'Dates must be valid calendar dates.')

const performanceQuerySchema = z.object({
  startDate: isoDate,
  endDate: isoDate,
  counsellorId: z.string().uuid().optional(),
  campaignId: z.string().uuid().optional(),
})

export type PerformanceQueryResult =
  | { ok: true; value: PerformanceQuery }
  | { ok: false; error: string }

/**
 * Validates the GET /api/performance query string. Extracted so the route and
 * unit tests share one contract without needing a live database.
 */
export function parsePerformanceQuery(query: unknown): PerformanceQueryResult {
  const parsed = performanceQuerySchema.safeParse(query)
  if (!parsed.success) return { ok: false, error: 'Invalid performance filters.' }
  if (parsed.data.startDate > parsed.data.endDate) {
    return { ok: false, error: 'Start date must be on or before end date.' }
  }
  return { ok: true, value: parsed.data }
}

/**
 * Counsellors only ever see their own metrics; admins and managers may filter
 * by any counsellor (or see the whole organization).
 */
export function performanceCounsellorScope(isAdmin: boolean, userId: string): string | undefined {
  return isAdmin ? undefined : userId
}
