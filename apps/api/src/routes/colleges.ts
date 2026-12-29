import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import { pool } from '../lib/clients.js'
import { CONFIG_ROLES, parsePagination, requireOrganizationRole, requireSession, resolveOrganizationId } from '../lib/authz.js'
import { writeAudit } from '../lib/audit.js'

const collegeInput = z.object({
  name: z.string().trim().min(2).max(200),
  shortName: z.string().trim().max(80).optional(),
  logoUrl: z.string().url().max(2000).optional().or(z.literal('')),
  website: z.string().url().max(2000).optional().or(z.literal('')),
  address: z.string().trim().max(500).optional(),
  city: z.string().trim().max(120).optional(),
  state: z.string().trim().max(120).optional(),
  contactEmail: z.string().email().max(254).optional().or(z.literal('')),
  contactPhone: z.string().trim().max(40).optional(),
  description: z.string().trim().max(4000).optional(),
  status: z.enum(['active', 'archived']).optional(),
  /** Approved outbound caller ID (e.g. Exotel ExoPhone) for this college. */
  callerIdentity: z.string().trim().min(3).max(40).optional().or(z.literal('')),
  /** Structured placement facts shown in college/course details messages. */
  placements: z.record(z.string(), z.unknown())
    .refine((value) => Object.keys(value).length <= 100, 'At most 100 placement fields are allowed.')
    .optional(),
  hostelDetails: z.string().trim().max(4000).optional().or(z.literal('')),
})

const courseInput = z.object({
  name: z.string().trim().min(2).max(200),
  specialization: z.string().trim().max(200).optional(),
  degreeLevel: z.string().trim().max(80).optional(),
  durationYears: z.number().min(0).max(10).optional(),
  eligibility: z.string().trim().max(2000).optional(),
  entranceExam: z.string().trim().max(400).optional(),
  admissionProcess: z.string().trim().max(4000).optional(),
  tuitionFeePaise: z.number().int().nonnegative().max(1_000_000_000).optional(),
  hostelFeePaise: z.number().int().nonnegative().max(1_000_000_000).optional(),
  transportFeePaise: z.number().int().nonnegative().max(1_000_000_000).optional(),
  otherFeePaise: z.number().int().nonnegative().max(1_000_000_000).optional(),
  scholarshipDetails: z.string().trim().max(4000).optional(),
  status: z.enum(['active', 'archived']).optional(),
})

function parseId(value: unknown): string | null {
  const parsed = z.string().uuid().safeParse(value)
  return parsed.success ? parsed.data : null
}

function conflict(reply: FastifyReply, error: unknown): boolean {
  if ((error as { code?: string }).code === '23505') {
    void reply.code(409).send({ error: 'A record with these details already exists.' })
    return true
  }
  return false
}

export async function registerCollegeRoutes(app: FastifyInstance): Promise<void> {
  app.get('/v1/colleges', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const search = typeof query.q === 'string' ? query.q.trim() : ''
    const status = typeof query.status === 'string' ? query.status : 'active'
    const result = await pool.query(
      `SELECT c.id, c.name, c.short_name AS "shortName", c.logo_url AS "logoUrl",
              c.website, c.city, c.state, c.status, c.caller_identity AS "callerIdentity",
              c.placements, c.hostel_details AS "hostelDetails", c.created_at AS "createdAt",
              count(co.id)::int AS "courseCount"
         FROM colleges c
         LEFT JOIN college_courses co ON co.college_id = c.id AND co.status = 'active'
        WHERE c.organization_id = $1
          AND ($2 = '' OR c.name ILIKE '%' || $2 || '%' OR c.city ILIKE '%' || $2 || '%')
          AND ($3 = 'all' OR c.status = $3)
        GROUP BY c.id
        ORDER BY c.name
        LIMIT $4 OFFSET $5`,
      [organizationId, search, status, limit, offset],
    )
    const total = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM colleges
        WHERE organization_id = $1 AND ($2 = '' OR name ILIKE '%' || $2 || '%')
          AND ($3 = 'all' OR status = $3)`,
      [organizationId, search, status],
    )
    return reply.send({ colleges: result.rows, total: Number(total.rows[0].count), limit, offset })
  })

  app.post('/v1/colleges', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const parsed = collegeInput.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the college details.', details: parsed.error.flatten() })
    const input = parsed.data
    try {
      const result = await pool.query(
        `INSERT INTO colleges (organization_id, name, short_name, logo_url, website, address, city, state,
                               contact_email, contact_phone, description, created_by,
                               caller_identity, placements, hostel_details)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15)
         RETURNING id, name, short_name AS "shortName", logo_url AS "logoUrl", website, address,
                   city, state, contact_email AS "contactEmail", contact_phone AS "contactPhone",
                   description, status, caller_identity AS "callerIdentity", placements,
                   hostel_details AS "hostelDetails", created_at AS "createdAt"`,
        [
          access.organizationId, input.name, input.shortName ?? null, input.logoUrl || null,
          input.website || null, input.address ?? null, input.city ?? null, input.state ?? null,
          input.contactEmail || null, input.contactPhone ?? null, input.description ?? null,
          access.session.userId,
          input.callerIdentity || null,
          JSON.stringify(input.placements ?? {}),
          input.hostelDetails || null,
        ],
      )
      await writeAudit(pool, {
        organizationId: access.organizationId,
        actorId: access.session.userId,
        action: 'college.created',
        entityType: 'college',
        entityId: result.rows[0].id,
        after: result.rows[0],
        ip: request.ip,
      })
      return reply.code(201).send({ college: result.rows[0] })
    } catch (error) {
      if (conflict(reply, error)) return
      throw error
    }
  })

  app.get('/v1/colleges/:collegeId', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const collegeId = parseId((request.params as { collegeId?: unknown }).collegeId)
    if (!collegeId) return reply.code(400).send({ error: 'Invalid college id.' })
    const college = await pool.query(
      `SELECT id, name, short_name AS "shortName", logo_url AS "logoUrl", website, address, city, state,
              contact_email AS "contactEmail", contact_phone AS "contactPhone", description, status,
              caller_identity AS "callerIdentity", placements, hostel_details AS "hostelDetails",
              created_at AS "createdAt", updated_at AS "updatedAt"
         FROM colleges WHERE id = $1 AND organization_id = $2`,
      [collegeId, organizationId],
    )
    if (!college.rowCount) return reply.code(404).send({ error: 'College not found.' })
    const courses = await pool.query(
      `SELECT id, name, specialization, degree_level AS "degreeLevel", duration_years AS "durationYears",
              eligibility, entrance_exam AS "entranceExam", admission_process AS "admissionProcess",
              tuition_fee_paise::double precision AS "tuitionFeePaise",
              hostel_fee_paise::double precision AS "hostelFeePaise",
              transport_fee_paise::double precision AS "transportFeePaise",
              other_fee_paise::double precision AS "otherFeePaise",
              scholarship_details AS "scholarshipDetails", status
         FROM college_courses WHERE college_id = $1 AND organization_id = $2
        ORDER BY name, specialization`,
      [collegeId, organizationId],
    )
    const campaigns = await pool.query(
      `SELECT id, name, status, start_date AS "startDate", end_date AS "endDate"
         FROM campaigns WHERE college_id = $1 AND organization_id = $2 AND status <> 'archived'
        ORDER BY created_at DESC`,
      [collegeId, organizationId],
    )
    return reply.send({ college: college.rows[0], courses: courses.rows, campaigns: campaigns.rows })
  })

  app.patch('/v1/colleges/:collegeId', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const collegeId = parseId((request.params as { collegeId?: unknown }).collegeId)
    if (!collegeId) return reply.code(400).send({ error: 'Invalid college id.' })
    const parsed = collegeInput.partial().safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the college details.' })
    const before = await pool.query('SELECT * FROM colleges WHERE id = $1 AND organization_id = $2', [collegeId, access.organizationId])
    if (!before.rowCount) return reply.code(404).send({ error: 'College not found.' })
    const input = parsed.data
    try {
      const result = await pool.query(
        `UPDATE colleges SET
           name = COALESCE($3, name),
           short_name = COALESCE($4, short_name),
           logo_url = COALESCE($5, logo_url),
           website = COALESCE($6, website),
           address = COALESCE($7, address),
           city = COALESCE($8, city),
           state = COALESCE($9, state),
           contact_email = COALESCE($10, contact_email),
           contact_phone = COALESCE($11, contact_phone),
           description = COALESCE($12, description),
           status = COALESCE($13, status),
           caller_identity = CASE WHEN $14::boolean THEN NULLIF($15, '') ELSE caller_identity END,
           placements = COALESCE($16::jsonb, placements),
           hostel_details = CASE WHEN $17::boolean THEN NULLIF($18, '') ELSE hostel_details END,
           updated_at = now()
         WHERE id = $1 AND organization_id = $2
         RETURNING id, name, status, caller_identity AS "callerIdentity", placements,
                   hostel_details AS "hostelDetails", updated_at AS "updatedAt"`,
        [
          collegeId, access.organizationId, input.name ?? null, input.shortName ?? null,
          input.logoUrl === '' ? null : input.logoUrl ?? null, input.website === '' ? null : input.website ?? null,
          input.address ?? null, input.city ?? null, input.state ?? null,
          input.contactEmail === '' ? null : input.contactEmail ?? null, input.contactPhone ?? null,
          input.description ?? null, input.status ?? null,
          input.callerIdentity !== undefined, input.callerIdentity ?? null,
          input.placements ? JSON.stringify(input.placements) : null,
          input.hostelDetails !== undefined, input.hostelDetails ?? null,
        ],
      )
      await writeAudit(pool, {
        organizationId: access.organizationId,
        actorId: access.session.userId,
        action: 'college.updated',
        entityType: 'college',
        entityId: collegeId,
        before: before.rows[0],
        after: result.rows[0],
        ip: request.ip,
      })
      return reply.send({ college: result.rows[0] })
    } catch (error) {
      if (conflict(reply, error)) return
      throw error
    }
  })

  app.delete('/v1/colleges/:collegeId', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const collegeId = parseId((request.params as { collegeId?: unknown }).collegeId)
    if (!collegeId) return reply.code(400).send({ error: 'Invalid college id.' })
    const result = await pool.query(
      `UPDATE colleges SET status = 'archived', updated_at = now()
        WHERE id = $1 AND organization_id = $2 RETURNING id`,
      [collegeId, access.organizationId],
    )
    if (!result.rowCount) return reply.code(404).send({ error: 'College not found.' })
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'college.archived',
      entityType: 'college',
      entityId: collegeId,
      ip: request.ip,
    })
    return reply.send({ archived: true })
  })

  app.post('/v1/colleges/:collegeId/courses', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const collegeId = parseId((request.params as { collegeId?: unknown }).collegeId)
    if (!collegeId) return reply.code(400).send({ error: 'Invalid college id.' })
    const parsed = courseInput.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the course details.', details: parsed.error.flatten() })
    const college = await pool.query('SELECT 1 FROM colleges WHERE id = $1 AND organization_id = $2', [collegeId, access.organizationId])
    if (!college.rowCount) return reply.code(404).send({ error: 'College not found.' })
    const input = parsed.data
    try {
      const result = await pool.query(
        `INSERT INTO college_courses (organization_id, college_id, name, specialization, degree_level,
           duration_years, eligibility, entrance_exam, admission_process, tuition_fee_paise,
           hostel_fee_paise, transport_fee_paise, other_fee_paise, scholarship_details)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         RETURNING id, name, specialization,
                   tuition_fee_paise::double precision AS "tuitionFeePaise",
                   hostel_fee_paise::double precision AS "hostelFeePaise"`,
        [
          access.organizationId, collegeId, input.name, input.specialization ?? null,
          input.degreeLevel ?? null, input.durationYears ?? null, input.eligibility ?? null,
          input.entranceExam ?? null, input.admissionProcess ?? null, input.tuitionFeePaise ?? null,
          input.hostelFeePaise ?? null, input.transportFeePaise ?? null, input.otherFeePaise ?? null,
          input.scholarshipDetails ?? null,
        ],
      )
      await writeAudit(pool, {
        organizationId: access.organizationId,
        actorId: access.session.userId,
        action: 'course.created',
        entityType: 'college_course',
        entityId: result.rows[0].id,
        after: result.rows[0],
        ip: request.ip,
      })
      return reply.code(201).send({ course: result.rows[0] })
    } catch (error) {
      if (conflict(reply, error)) return
      throw error
    }
  })

  app.patch('/v1/colleges/:collegeId/courses/:courseId', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const params = request.params as { collegeId?: unknown; courseId?: unknown }
    const collegeId = parseId(params.collegeId)
    const courseId = parseId(params.courseId)
    if (!collegeId || !courseId) return reply.code(400).send({ error: 'Invalid college or course id.' })
    const parsed = courseInput.partial().safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the course details.' })
    const before = await pool.query(
      'SELECT * FROM college_courses WHERE id = $1 AND college_id = $2 AND organization_id = $3',
      [courseId, collegeId, access.organizationId],
    )
    if (!before.rowCount) return reply.code(404).send({ error: 'Course not found.' })
    const input = parsed.data
    const result = await pool.query(
      `UPDATE college_courses SET
         name = COALESCE($4, name), specialization = COALESCE($5, specialization),
         degree_level = COALESCE($6, degree_level), duration_years = COALESCE($7, duration_years),
         eligibility = COALESCE($8, eligibility), entrance_exam = COALESCE($9, entrance_exam),
         admission_process = COALESCE($10, admission_process),
         tuition_fee_paise = COALESCE($11, tuition_fee_paise),
         hostel_fee_paise = COALESCE($12, hostel_fee_paise),
         transport_fee_paise = COALESCE($13, transport_fee_paise),
         other_fee_paise = COALESCE($14, other_fee_paise),
         scholarship_details = COALESCE($15, scholarship_details),
         status = COALESCE($16, status), updated_at = now()
       WHERE id = $1 AND college_id = $2 AND organization_id = $3
       RETURNING id, name, specialization, status, updated_at AS "updatedAt"`,
      [
        courseId, collegeId, access.organizationId, input.name ?? null, input.specialization ?? null,
        input.degreeLevel ?? null, input.durationYears ?? null, input.eligibility ?? null,
        input.entranceExam ?? null, input.admissionProcess ?? null, input.tuitionFeePaise ?? null,
        input.hostelFeePaise ?? null, input.transportFeePaise ?? null, input.otherFeePaise ?? null,
        input.scholarshipDetails ?? null, input.status ?? null,
      ],
    )
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'course.updated',
      entityType: 'college_course',
      entityId: courseId,
      before: before.rows[0],
      after: result.rows[0],
      ip: request.ip,
    })
    return reply.send({ course: result.rows[0] })
  })

  app.delete('/v1/colleges/:collegeId/courses/:courseId', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const params = request.params as { collegeId?: unknown; courseId?: unknown }
    const collegeId = parseId(params.collegeId)
    const courseId = parseId(params.courseId)
    if (!collegeId || !courseId) return reply.code(400).send({ error: 'Invalid college or course id.' })
    const result = await pool.query(
      `UPDATE college_courses SET status = 'archived', updated_at = now()
        WHERE id = $1 AND college_id = $2 AND organization_id = $3 RETURNING id`,
      [courseId, collegeId, access.organizationId],
    )
    if (!result.rowCount) return reply.code(404).send({ error: 'Course not found.' })
    return reply.send({ archived: true })
  })
}
