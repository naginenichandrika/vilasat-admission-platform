import { z } from 'zod'
import type { FastifyInstance } from 'fastify'
import { pool } from '../lib/clients.js'
import {
  ADMIN_ROLES,
  CONFIG_ROLES,
  hasRole,
  requireOrganizationRole,
  requireSession,
  resolveOrganizationId,
} from '../lib/authz.js'
import { writeAudit } from '../lib/audit.js'
import {
  accessState,
  getEffectiveSchedule,
  getOrganizationSettings,
  scheduleInput,
  settingsInput,
} from '../services/schedule.js'

function parseId(value: unknown): string | null {
  const parsed = z.string().uuid().safeParse(value)
  return parsed.success ? parsed.data : null
}

export async function registerScheduleRoutes(app: FastifyInstance): Promise<void> {
  app.get('/v1/settings', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    return reply.send({ settings: await getOrganizationSettings(pool, organizationId) })
  })

  app.patch('/v1/settings', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const parsed = settingsInput.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the organization settings.', details: parsed.error.flatten() })
    const input = parsed.data
    if (input.interestedWhatsappTemplateId) {
      const template = await pool.query(
        `SELECT 1 FROM whatsapp_message_templates WHERE id = $1 AND organization_id = $2`,
        [input.interestedWhatsappTemplateId, access.organizationId],
      )
      if (!template.rowCount) {
        return reply.code(400).send({ error: 'Choose a WhatsApp template from this organization.' })
      }
    }
    const before = await getOrganizationSettings(pool, access.organizationId)
    const result = await pool.query(
      `UPDATE organization_settings SET
         timezone = COALESCE($2, timezone),
         working_days = COALESCE($3::smallint[], working_days),
         workday_start = COALESCE($4::time, workday_start),
         workday_end = COALESCE($5::time, workday_end),
         break_start = COALESCE($6::time, break_start),
         break_end = COALESCE($7::time, break_end),
         outside_hours_policy = COALESCE($8, outside_hours_policy),
         report_interval_minutes = COALESCE($9, report_interval_minutes),
         auto_assignment_mode = COALESCE($10, auto_assignment_mode),
         max_call_attempts = COALESCE($11, max_call_attempts),
         retry_intervals_minutes = COALESCE($12::int[], retry_intervals_minutes),
         calling_window_start = COALESCE($13::time, calling_window_start),
         calling_window_end = COALESCE($14::time, calling_window_end),
         leaderboard_visibility = COALESCE($15, leaderboard_visibility),
         scoring_weights = COALESCE($16::jsonb, scoring_weights),
         interested_whatsapp_enabled = COALESCE($17, interested_whatsapp_enabled),
         interested_whatsapp_template_id = CASE WHEN $18::boolean THEN $19::uuid ELSE interested_whatsapp_template_id END,
         auto_reassignment_mode = COALESCE($20, auto_reassignment_mode),
         auto_reassignment_after_followups = COALESCE($21, auto_reassignment_after_followups),
         daily_report_enabled = COALESCE($22, daily_report_enabled),
         updated_at = now()
       WHERE organization_id = $1
       RETURNING organization_id AS "organizationId"`,
      [
        access.organizationId, input.timezone ?? null, input.workingDays ?? null,
        input.workdayStart ?? null, input.workdayEnd ?? null, input.breakStart ?? null,
        input.breakEnd ?? null, input.outsideHoursPolicy ?? null, input.reportIntervalMinutes ?? null,
        input.autoAssignmentMode ?? null, input.maxCallAttempts ?? null,
        input.retryIntervalsMinutes ?? null, input.callingWindowStart ?? null,
        input.callingWindowEnd ?? null, input.leaderboardVisibility ?? null,
        input.scoringWeights ? JSON.stringify(input.scoringWeights) : null,
        input.interestedWhatsappEnabled ?? null,
        input.interestedWhatsappTemplateId !== undefined,
        input.interestedWhatsappTemplateId ?? null,
        input.autoReassignmentMode ?? null,
        input.autoReassignmentAfterFollowups ?? null,
        input.dailyReportEnabled ?? null,
      ],
    )
    if (!result.rowCount) return reply.code(404).send({ error: 'Organization settings not found.' })
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'settings.updated',
      entityType: 'organization_settings',
      entityId: access.organizationId,
      before,
      after: input,
      ip: request.ip,
    })
    return reply.send({ settings: await getOrganizationSettings(pool, access.organizationId) })
  })

  app.get('/v1/me/access', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    if (hasRole(session, ADMIN_ROLES)) {
      return reply.send({
        allowed: true,
        reason: 'admin_role',
        policy: 'full_access',
        localTime: null,
        schedule: null,
      })
    }
    const schedule = await getEffectiveSchedule(pool, organizationId, session.userId, new Date())
    if (!schedule) return reply.code(404).send({ error: 'No schedule is configured for this account.' })
    const state = accessState(schedule, new Date())
    return reply.send(state)
  })

  app.post('/v1/me/heartbeat', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    if (!session.organizationId) return reply.code(400).send({ error: 'No organization is linked to this account.' })
    await pool.query(
      `INSERT INTO counsellor_activity_logs (organization_id, user_id, activity, ip_address)
       VALUES ($1,$2,'heartbeat',$3)`,
      [session.organizationId, session.userId, request.ip],
    )
    return reply.send({ recorded: true })
  })

  app.get('/v1/team/schedules', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const result = await pool.query(
      `SELECT u.id AS "userId", u.full_name AS "fullName", u.email, u.role, u.active,
              s.id AS "scheduleId", s.timezone, s.working_days AS "workingDays",
              s.start_time AS "startTime", s.end_time AS "endTime",
              s.break_start AS "breakStart", s.break_end AS "breakEnd",
              s.effective_from AS "effectiveFrom", s.effective_to AS "effectiveTo"
         FROM users u
         LEFT JOIN LATERAL (
           SELECT * FROM counsellor_work_schedules w
            WHERE w.user_id = u.id AND w.organization_id = $1
            ORDER BY effective_from DESC LIMIT 1
         ) s ON true
        WHERE u.organization_id = $1 AND u.role IN ('counselor', 'admission_manager')
        ORDER BY u.full_name`,
      [access.organizationId],
    )
    return reply.send({ schedules: result.rows })
  })

  app.get('/v1/team/:userId/schedule', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const userId = parseId((request.params as { userId?: unknown }).userId)
    if (!userId) return reply.code(400).send({ error: 'Invalid user id.' })
    if (!hasRole(session, ADMIN_ROLES) && userId !== session.userId) {
      return reply.code(403).send({ error: 'You can only view your own schedule.' })
    }
    const schedule = await getEffectiveSchedule(pool, organizationId, userId, new Date())
    if (!schedule) return reply.code(404).send({ error: 'Schedule not found.' })
    return reply.send({ schedule })
  })

  app.put('/v1/team/:userId/schedule', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const userId = parseId((request.params as { userId?: unknown }).userId)
    if (!userId) return reply.code(400).send({ error: 'Invalid user id.' })
    const parsed = scheduleInput.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the schedule details.', details: parsed.error.flatten() })
    const member = await pool.query(
      `SELECT 1 FROM users WHERE id = $1 AND organization_id = $2 AND role IN ('counselor', 'admission_manager')`,
      [userId, access.organizationId],
    )
    if (!member.rowCount) return reply.code(404).send({ error: 'Counsellor not found.' })
    const input = parsed.data
    const result = await pool.query(
      `INSERT INTO counsellor_work_schedules (organization_id, user_id, timezone, working_days,
         start_time, end_time, break_start, break_end, effective_from, effective_to, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9::date, CURRENT_DATE),$10,$11)
       ON CONFLICT (user_id, effective_from) DO UPDATE SET
         timezone = EXCLUDED.timezone, working_days = EXCLUDED.working_days,
         start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time,
         break_start = EXCLUDED.break_start, break_end = EXCLUDED.break_end,
         effective_to = EXCLUDED.effective_to, updated_at = now()
       RETURNING id, effective_from AS "effectiveFrom"`,
      [
        access.organizationId, userId, input.timezone ?? 'Asia/Kolkata', input.workingDays,
        input.startTime, input.endTime, input.breakStart ?? null, input.breakEnd ?? null,
        input.effectiveFrom ?? null, input.effectiveTo ?? null, access.session.userId,
      ],
    )
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'schedule.updated',
      entityType: 'counsellor_work_schedule',
      entityId: result.rows[0].id,
      after: input,
      ip: request.ip,
    })
    return reply.send({ scheduleId: result.rows[0].id })
  })

  app.get('/v1/team/:userId/schedule-exceptions', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const userId = parseId((request.params as { userId?: unknown }).userId)
    if (!userId) return reply.code(400).send({ error: 'Invalid user id.' })
    const result = await pool.query(
      `SELECT id, to_char(exception_date, 'YYYY-MM-DD') AS "exceptionDate", kind,
              start_time AS "startTime", end_time AS "endTime", note
         FROM counsellor_schedule_exceptions
        WHERE organization_id = $1 AND user_id = $2 ORDER BY exception_date DESC`,
      [access.organizationId, userId],
    )
    return reply.send({ exceptions: result.rows })
  })

  app.post('/v1/team/:userId/schedule-exceptions', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const userId = parseId((request.params as { userId?: unknown }).userId)
    if (!userId) return reply.code(400).send({ error: 'Invalid user id.' })
    const parsed = z.object({
      exceptionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      kind: z.enum(['holiday', 'custom_hours', 'leave']),
      startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      note: z.string().trim().max(500).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the exception details.' })
    if (parsed.data.kind === 'custom_hours' && (!parsed.data.startTime || !parsed.data.endTime)) {
      return reply.code(400).send({ error: 'Custom hours require a start and end time.' })
    }
    const member = await pool.query(
      `SELECT 1 FROM users WHERE id = $1 AND organization_id = $2`,
      [userId, access.organizationId],
    )
    if (!member.rowCount) return reply.code(404).send({ error: 'Counsellor not found.' })
    try {
      const result = await pool.query<{ id: string }>(
        `INSERT INTO counsellor_schedule_exceptions (organization_id, user_id, exception_date, kind,
           start_time, end_time, note, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [
          access.organizationId, userId, parsed.data.exceptionDate, parsed.data.kind,
          parsed.data.startTime ?? null, parsed.data.endTime ?? null,
          parsed.data.note ?? null, access.session.userId,
        ],
      )
      await writeAudit(pool, {
        organizationId: access.organizationId,
        actorId: access.session.userId,
        action: 'schedule.exception_created',
        entityType: 'counsellor_schedule_exception',
        entityId: result.rows[0].id,
        after: parsed.data,
        ip: request.ip,
      })
      return reply.code(201).send({ exceptionId: result.rows[0].id })
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        return reply.code(409).send({ error: 'An exception already exists for that date.' })
      }
      throw error
    }
  })

  app.get('/v1/team/:userId/activity', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const userId = parseId((request.params as { userId?: unknown }).userId)
    if (!userId) return reply.code(400).send({ error: 'Invalid user id.' })
    const result = await pool.query(
      `SELECT id, activity, detail, occurred_at AS "occurredAt"
         FROM counsellor_activity_logs
        WHERE organization_id = $1 AND user_id = $2
        ORDER BY occurred_at DESC LIMIT 200`,
      [access.organizationId, userId],
    )
    return reply.send({ activity: result.rows })
  })
}
