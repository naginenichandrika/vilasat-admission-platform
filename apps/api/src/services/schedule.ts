import { z } from 'zod'
import type { Pool } from 'pg'
import { pool } from '../lib/clients.js'
import { config } from '../config.js'
import { evaluateWorkingHours, type ScheduleException, type WorkSchedule } from '../services/workingHours.js'

export interface EffectiveSchedule extends WorkSchedule {
  scheduleId: string | null
  source: 'counsellor' | 'organization'
  exceptions: ScheduleException[]
  policy: 'full_access' | 'read_only' | 'restricted'
  organizationId: string
}

export async function getOrganizationSettings(db: Pool, organizationId: string) {
  const result = await db.query(
    `SELECT os.organization_id AS "organizationId", os.timezone, os.working_days AS "workingDays",
            os.workday_start AS "workdayStart", os.workday_end AS "workdayEnd",
            os.break_start AS "breakStart", os.break_end AS "breakEnd",
            os.outside_hours_policy AS "outsideHoursPolicy",
            os.report_interval_minutes AS "reportIntervalMinutes",
            os.auto_assignment_mode AS "autoAssignmentMode",
            os.max_call_attempts AS "maxCallAttempts",
            os.retry_intervals_minutes AS "retryIntervalsMinutes",
            os.calling_window_start AS "callingWindowStart", os.calling_window_end AS "callingWindowEnd",
            os.leaderboard_visibility AS "leaderboardVisibility", os.scoring_weights AS "scoringWeights",
            os.interested_whatsapp_enabled AS "interestedWhatsappEnabled",
            os.interested_whatsapp_template_id AS "interestedWhatsappTemplateId",
            (SELECT t.name FROM whatsapp_message_templates t
              WHERE t.id = os.interested_whatsapp_template_id) AS "interestedWhatsappTemplateName",
            os.auto_reassignment_mode AS "autoReassignmentMode",
            os.auto_reassignment_after_followups AS "autoReassignmentAfterFollowups",
            os.daily_report_enabled AS "dailyReportEnabled"
       FROM organization_settings os WHERE os.organization_id = $1`,
    [organizationId],
  )
  return result.rows[0] ?? null
}

export async function getEffectiveSchedule(
  db: Pool,
  organizationId: string,
  userId: string,
  at: Date,
): Promise<EffectiveSchedule | null> {
  const settings = await getOrganizationSettings(db, organizationId)
  const schedule = await db.query(
    `SELECT id, timezone, working_days AS "workingDays", start_time AS "startTime",
            end_time AS "endTime", break_start AS "breakStart", break_end AS "breakEnd",
            effective_from AS "effectiveFrom", effective_to AS "effectiveTo"
       FROM counsellor_work_schedules
      WHERE organization_id = $1 AND user_id = $2
        AND effective_from <= $3::date AND (effective_to IS NULL OR effective_to >= $3::date)
      ORDER BY effective_from DESC LIMIT 1`,
    [organizationId, userId, at.toISOString().slice(0, 10)],
  )
  const exceptions = await db.query<{ exceptionDate: string; kind: ScheduleException['kind']; startTime: string | null; endTime: string | null }>(
    `SELECT to_char(exception_date, 'YYYY-MM-DD') AS "exceptionDate", kind,
            start_time AS "startTime", end_time AS "endTime"
       FROM counsellor_schedule_exceptions
      WHERE organization_id = $1 AND user_id = $2
        AND exception_date BETWEEN ($3::date - 1) AND ($3::date + 1)`,
    [organizationId, userId, at.toISOString().slice(0, 10)],
  )
  if (!schedule.rowCount && !settings) return null
  const base = schedule.rows[0]
  return {
    scheduleId: base?.id ?? null,
    source: base ? 'counsellor' : 'organization',
    organizationId,
    timezone: base?.timezone ?? settings?.timezone ?? config.DEFAULT_ORG_TIMEZONE,
    workingDays: base?.workingDays ?? settings?.workingDays ?? [1, 2, 3, 4, 5, 6],
    startTime: (base?.startTime ?? settings?.workdayStart ?? '09:00').slice(0, 5),
    endTime: (base?.endTime ?? settings?.workdayEnd ?? '17:00').slice(0, 5),
    breakStart: (base?.breakStart ?? settings?.breakStart ?? null)?.slice(0, 5) ?? null,
    breakEnd: (base?.breakEnd ?? settings?.breakEnd ?? null)?.slice(0, 5) ?? null,
    exceptions: exceptions.rows.map((row) => ({
      date: row.exceptionDate,
      kind: row.kind,
      startTime: row.startTime?.slice(0, 5) ?? null,
      endTime: row.endTime?.slice(0, 5) ?? null,
    })),
    policy: settings?.outsideHoursPolicy ?? 'restricted',
  }
}

export function accessState(schedule: EffectiveSchedule, at: Date) {
  const result = evaluateWorkingHours(at, schedule, schedule.exceptions)
  return { ...result, schedule, policy: schedule.policy }
}

export const scheduleInput = z.object({
  timezone: z.string().trim().min(3).max(80).optional(),
  workingDays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  breakStart: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  breakEnd: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
})

export const settingsInput = z.object({
  timezone: z.string().trim().min(3).max(80).optional(),
  workingDays: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
  workdayStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  workdayEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  breakStart: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  breakEnd: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  outsideHoursPolicy: z.enum(['full_access', 'read_only', 'restricted']).optional(),
  reportIntervalMinutes: z.number().int().min(15).max(1440).optional(),
  autoAssignmentMode: z.enum(['manual', 'automatic']).optional(),
  maxCallAttempts: z.number().int().min(1).max(10).optional(),
  retryIntervalsMinutes: z.array(z.number().int().min(5).max(10_080)).min(1).max(10).optional(),
  callingWindowStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  callingWindowEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  leaderboardVisibility: z.enum(['admins', 'all']).optional(),
  scoringWeights: z.object({
    connectedCall: z.number().nonnegative(),
    qualifiedInterest: z.number().nonnegative(),
    followUpCompleted: z.number().nonnegative(),
    appointment: z.number().nonnegative(),
    admission: z.number().nonnegative(),
    dataAccuracy: z.number().nonnegative(),
  }).optional(),
  interestedWhatsappEnabled: z.boolean().optional(),
  interestedWhatsappTemplateId: z.string().uuid().nullable().optional(),
  autoReassignmentMode: z.enum(['off', 'approval_required', 'automatic']).optional(),
  autoReassignmentAfterFollowups: z.number().int().min(1).max(10).optional(),
  dailyReportEnabled: z.boolean().optional(),
})
