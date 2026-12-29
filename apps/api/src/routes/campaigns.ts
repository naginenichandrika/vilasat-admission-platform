import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { pool } from '../lib/clients.js'
import { ADMIN_ROLES, CONFIG_ROLES, parsePagination, requireOrganizationRole, requireSession, resolveOrganizationId } from '../lib/authz.js'
import { writeAudit } from '../lib/audit.js'
import { tryGetStorageProvider } from '../adapters/index.js'
import { config } from '../config.js'
import { getCampaignInterestSummary, setCampaignInterest } from '../services/campaignInterest.js'

const campaignInput = z.object({
  collegeId: z.string().uuid(),
  name: z.string().trim().min(2).max(200),
  description: z.string().trim().max(4000).optional(),
  status: z.enum(['draft', 'active', 'paused', 'archived']).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})

const mediaInput = z.object({
  kind: z.enum(['image', 'video', 'brochure', 'pdf']),
  title: z.string().trim().min(1).max(200),
  fileName: z.string().trim().min(1).max(300),
  mimeType: z.string().trim().min(3).max(200),
  sizeBytes: z.number().int().nonnegative().max(2_000_000_000).optional(),
  url: z.string().url().max(4000).optional(),
})

const templateInput = z.object({
  name: z.string().trim().min(2).max(200),
  language: z.string().trim().min(2).max(20).default('en'),
  category: z.enum(['marketing', 'utility', 'authentication']).default('utility'),
  providerTemplateName: z.string().trim().max(200).optional(),
  body: z.string().trim().min(1).max(4000),
  mediaId: z.string().uuid().optional(),
  variables: z.array(z.string().max(200)).max(50).optional(),
})

const bulkInput = z.object({
  templateId: z.string().uuid(),
  studentIds: z.array(z.string().uuid()).min(1).max(5000).optional(),
})

function parseId(value: unknown): string | null {
  const parsed = z.string().uuid().safeParse(value)
  return parsed.success ? parsed.data : null
}

export async function registerCampaignRoutes(app: FastifyInstance): Promise<void> {
  app.get('/v1/campaigns', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const collegeId = typeof query.collegeId === 'string' ? query.collegeId : null
    const status = typeof query.status === 'string' ? query.status : 'all'
    const result = await pool.query(
      `SELECT c.id, c.name, c.description, c.status, c.start_date AS "startDate", c.end_date AS "endDate",
              c.college_id AS "collegeId", col.name AS "collegeName", col.logo_url AS "collegeLogoUrl",
              c.created_at AS "createdAt",
              (SELECT count(*)::int FROM campaign_students cs WHERE cs.campaign_id = c.id) AS "studentCount",
              (SELECT count(*)::int FROM campaign_media m WHERE m.campaign_id = c.id) AS "mediaCount"
         FROM campaigns c JOIN colleges col ON col.id = c.college_id
        WHERE c.organization_id = $1 AND ($2::uuid IS NULL OR c.college_id = $2::uuid)
          AND ($3 = 'all' OR c.status = $3)
        ORDER BY c.created_at DESC LIMIT $4 OFFSET $5`,
      [organizationId, collegeId, status, limit, offset],
    )
    return reply.send({ campaigns: result.rows, limit, offset })
  })

  app.post('/v1/campaigns', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const parsed = campaignInput.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the campaign details.', details: parsed.error.flatten() })
    const input = parsed.data
    const college = await pool.query('SELECT 1 FROM colleges WHERE id = $1 AND organization_id = $2', [input.collegeId, access.organizationId])
    if (!college.rowCount) return reply.code(404).send({ error: 'College not found.' })
    try {
      const result = await pool.query(
        `INSERT INTO campaigns (organization_id, college_id, name, description, status, start_date, end_date, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id, name, status, college_id AS "collegeId", created_at AS "createdAt"`,
        [
          access.organizationId, input.collegeId, input.name, input.description ?? null,
          input.status ?? 'draft', input.startDate ?? null, input.endDate ?? null, access.session.userId,
        ],
      )
      await writeAudit(pool, {
        organizationId: access.organizationId,
        actorId: access.session.userId,
        action: 'campaign.created',
        entityType: 'campaign',
        entityId: result.rows[0].id,
        after: result.rows[0],
        ip: request.ip,
      })
      return reply.code(201).send({ campaign: result.rows[0] })
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        return reply.code(409).send({ error: 'This college already has a campaign with that name.' })
      }
      throw error
    }
  })

  app.get('/v1/campaigns/:campaignId', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const campaignId = parseId((request.params as { campaignId?: unknown }).campaignId)
    if (!campaignId) return reply.code(400).send({ error: 'Invalid campaign id.' })
    const campaign = await pool.query(
      `SELECT c.*, col.name AS "collegeName", col.logo_url AS "collegeLogoUrl", col.website AS "collegeWebsite",
              col.address AS "collegeAddress", col.city AS "collegeCity", col.contact_phone AS "collegeContactPhone",
              col.caller_identity AS "collegeCallerIdentity", col.placements AS "collegePlacements",
              col.hostel_details AS "collegeHostelDetails"
         FROM campaigns c JOIN colleges col ON col.id = c.college_id
        WHERE c.id = $1 AND c.organization_id = $2`,
      [campaignId, organizationId],
    )
    if (!campaign.rowCount) return reply.code(404).send({ error: 'Campaign not found.' })
    const media = await pool.query(
      `SELECT id, kind, title, url, mime_type AS "mimeType", size_bytes AS "sizeBytes", created_at AS "createdAt"
         FROM campaign_media WHERE campaign_id = $1 ORDER BY created_at DESC`,
      [campaignId],
    )
    const templates = await pool.query(
      `SELECT id, name, channel, language, category, provider_template_name AS "providerTemplateName",
              body, variables, status, updated_at AS "updatedAt"
         FROM campaign_message_templates WHERE campaign_id = $1 ORDER BY name`,
      [campaignId],
    )
    const courses = await pool.query(
      `SELECT id, name, specialization, tuition_fee_paise::double precision AS "tuitionFeePaise",
              hostel_fee_paise::double precision AS "hostelFeePaise", scholarship_details AS "scholarshipDetails"
         FROM college_courses WHERE college_id = $1 AND status = 'active' ORDER BY name`,
      [campaign.rowCount ? (campaign.rows[0] as { college_id: string }).college_id : null],
    )
    const interestSummary = await getCampaignInterestSummary(pool, organizationId, campaignId)
    return reply.send({
      campaign: campaign.rows[0],
      media: media.rows,
      templates: templates.rows,
      courses: courses.rows,
      interestSummary,
    })
  })

  app.patch('/v1/campaigns/:campaignId', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const campaignId = parseId((request.params as { campaignId?: unknown }).campaignId)
    if (!campaignId) return reply.code(400).send({ error: 'Invalid campaign id.' })
    const parsed = campaignInput.partial().safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the campaign details.' })
    const input = parsed.data
    const before = await pool.query('SELECT * FROM campaigns WHERE id = $1 AND organization_id = $2', [campaignId, access.organizationId])
    if (!before.rowCount) return reply.code(404).send({ error: 'Campaign not found.' })
    const result = await pool.query(
      `UPDATE campaigns SET
         name = COALESCE($3, name), description = COALESCE($4, description),
         status = COALESCE($5, status), start_date = COALESCE($6, start_date),
         end_date = COALESCE($7, end_date), updated_at = now()
       WHERE id = $1 AND organization_id = $2
       RETURNING id, name, status, updated_at AS "updatedAt"`,
      [campaignId, access.organizationId, input.name ?? null, input.description ?? null,
        input.status ?? null, input.startDate ?? null, input.endDate ?? null],
    )
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'campaign.updated',
      entityType: 'campaign',
      entityId: campaignId,
      before: before.rows[0],
      after: result.rows[0],
      ip: request.ip,
    })
    return reply.send({ campaign: result.rows[0] })
  })

  app.delete('/v1/campaigns/:campaignId', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const campaignId = parseId((request.params as { campaignId?: unknown }).campaignId)
    if (!campaignId) return reply.code(400).send({ error: 'Invalid campaign id.' })
    const result = await pool.query(
      `UPDATE campaigns SET status = 'archived', updated_at = now()
        WHERE id = $1 AND organization_id = $2 RETURNING id`,
      [campaignId, access.organizationId],
    )
    if (!result.rowCount) return reply.code(404).send({ error: 'Campaign not found.' })
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'campaign.archived',
      entityType: 'campaign',
      entityId: campaignId,
      ip: request.ip,
    })
    return reply.send({ archived: true })
  })

  app.post('/v1/campaigns/:campaignId/media', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const campaignId = parseId((request.params as { campaignId?: unknown }).campaignId)
    if (!campaignId) return reply.code(400).send({ error: 'Invalid campaign id.' })
    const parsed = mediaInput.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the media details.' })
    const campaign = await pool.query('SELECT 1 FROM campaigns WHERE id = $1 AND organization_id = $2', [campaignId, access.organizationId])
    if (!campaign.rowCount) return reply.code(404).send({ error: 'Campaign not found.' })
    const storage = tryGetStorageProvider()
    if (!storage.provider) return reply.code(503).send({ error: storage.error })
    const target = await storage.provider.createUploadTarget({
      organizationId: access.organizationId,
      fileName: parsed.data.fileName,
      mimeType: parsed.data.mimeType,
    })
    const result = await pool.query(
      `INSERT INTO campaign_media (organization_id, campaign_id, kind, title, storage_provider,
         storage_key, url, mime_type, size_bytes, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id, kind, title, url, storage_key AS "storageKey", mime_type AS "mimeType"`,
      [
        access.organizationId, campaignId, parsed.data.kind, parsed.data.title, target.provider,
        target.key, parsed.data.url ?? target.publicUrl, parsed.data.mimeType,
        parsed.data.sizeBytes ?? null, access.session.userId,
      ],
    )
    return reply.code(201).send({
      media: result.rows[0],
      upload: target,
      note: target.mock ? 'Mock storage: metadata saved; no bytes were uploaded.' : undefined,
    })
  })

  app.post('/v1/campaigns/:campaignId/templates', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const campaignId = parseId((request.params as { campaignId?: unknown }).campaignId)
    if (!campaignId) return reply.code(400).send({ error: 'Invalid campaign id.' })
    const parsed = templateInput.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the template details.' })
    const campaign = await pool.query('SELECT 1 FROM campaigns WHERE id = $1 AND organization_id = $2', [campaignId, access.organizationId])
    if (!campaign.rowCount) return reply.code(404).send({ error: 'Campaign not found.' })
    const result = await pool.query(
      `INSERT INTO campaign_message_templates (organization_id, campaign_id, name, language, category,
         provider_template_name, body, media_id, variables, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id, name, status, created_at AS "createdAt"`,
      [
        access.organizationId, campaignId, parsed.data.name, parsed.data.language, parsed.data.category,
        parsed.data.providerTemplateName ?? null, parsed.data.body, parsed.data.mediaId ?? null,
        JSON.stringify(parsed.data.variables ?? []), access.session.userId,
      ],
    )
    return reply.code(201).send({ template: result.rows[0] })
  })

  app.post('/v1/campaigns/:campaignId/students', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const campaignId = parseId((request.params as { campaignId?: unknown }).campaignId)
    if (!campaignId) return reply.code(400).send({ error: 'Invalid campaign id.' })
    const parsed = z.object({ studentIds: z.array(z.string().uuid()).min(1).max(5000) }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Select at least one student.' })
    const campaign = await pool.query('SELECT 1 FROM campaigns WHERE id = $1 AND organization_id = $2', [campaignId, access.organizationId])
    if (!campaign.rowCount) return reply.code(404).send({ error: 'Campaign not found.' })
    const result = await pool.query(
      `INSERT INTO campaign_students (organization_id, campaign_id, student_id, added_by)
       SELECT $1, $2, s.id, $3 FROM students s
        WHERE s.organization_id = $1 AND s.deleted_at IS NULL AND s.id = ANY($4::uuid[])
       ON CONFLICT (campaign_id, student_id) DO NOTHING
       RETURNING student_id AS "studentId"`,
      [access.organizationId, campaignId, access.session.userId, parsed.data.studentIds],
    )
    return reply.code(201).send({ added: result.rowCount })
  })

  app.get('/v1/campaigns/:campaignId/students', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const campaignId = parseId((request.params as { campaignId?: unknown }).campaignId)
    if (!campaignId) return reply.code(400).send({ error: 'Invalid campaign id.' })
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const interestStatus = ['unknown', 'interested', 'not_interested', 'callback_requested'].includes(String(query.interestStatus))
      ? String(query.interestStatus)
      : null
    const interestLevel = ['unknown', 'low', 'medium', 'high'].includes(String(query.interestLevel))
      ? String(query.interestLevel)
      : null
    const campaign = await pool.query('SELECT 1 FROM campaigns WHERE id = $1 AND organization_id = $2', [campaignId, organizationId])
    if (!campaign.rowCount) return reply.code(404).send({ error: 'Campaign not found.' })
    const result = await pool.query(
      `SELECT s.id, s.full_name AS "fullName", s.phone, s.city, s.status,
              s.assigned_counselor_id AS "assignedCounselorId", u.full_name AS "counsellorName",
              cs.added_at AS "addedAt",
              cs.interest_status AS "interestStatus", cs.interest_level AS "interestLevel",
              cs.interest_notes AS "interestNotes", cs.interest_updated_at AS "interestUpdatedAt",
              cs.interest_updated_by AS "interestUpdatedBy"
         FROM campaign_students cs
         JOIN students s ON s.id = cs.student_id
         LEFT JOIN users u ON u.id = s.assigned_counselor_id
        WHERE cs.campaign_id = $1 AND cs.organization_id = $2 AND s.deleted_at IS NULL
          AND ($5::text IS NULL OR cs.interest_status = $5)
          AND ($6::text IS NULL OR cs.interest_level = $6)
        ORDER BY cs.added_at DESC LIMIT $3 OFFSET $4`,
      [campaignId, organizationId, limit, offset, interestStatus, interestLevel],
    )
    const interestSummary = await getCampaignInterestSummary(pool, organizationId, campaignId)
    return reply.send({ students: result.rows, interestSummary, limit, offset })
  })

  /**
   * Updates a student's interest for one campaign. Admins/managers can update
   * any student in the organization; counsellors only students assigned to
   * them. The campaign must belong to the caller's organization.
   */
  app.patch('/v1/campaigns/:campaignId/students/:studentId/interest', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const campaignId = parseId((request.params as { campaignId?: unknown }).campaignId)
    const studentId = parseId((request.params as { studentId?: unknown }).studentId)
    if (!campaignId || !studentId) return reply.code(400).send({ error: 'Invalid campaign or student id.' })
    const parsed = z.object({
      status: z.enum(['unknown', 'interested', 'not_interested', 'callback_requested']),
      level: z.enum(['unknown', 'low', 'medium', 'high']).optional(),
      notes: z.string().trim().max(2000).nullable().optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Choose a valid interest status.' })
    const student = await pool.query<{ assigned_counselor_id: string | null }>(
      `SELECT assigned_counselor_id FROM students
        WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL`,
      [studentId, organizationId],
    )
    if (!student.rowCount) return reply.code(404).send({ error: 'Student not found.' })
    if (!ADMIN_ROLES.includes(session.role as (typeof ADMIN_ROLES)[number])
      && student.rows[0].assigned_counselor_id !== session.userId) {
      return reply.code(403).send({ error: 'This student is not assigned to you.' })
    }
    const interest = await setCampaignInterest(pool, {
      organizationId,
      campaignId,
      studentId,
      status: parsed.data.status,
      level: parsed.data.level,
      notes: parsed.data.notes ?? null,
      actorId: session.userId,
    })
    if (!interest) return reply.code(404).send({ error: 'Campaign not found.' })
    await writeAudit(pool, {
      organizationId,
      actorId: session.userId,
      action: 'campaign.interest_updated',
      entityType: 'student',
      entityId: studentId,
      after: { campaignId, status: interest.interestStatus, level: interest.interestLevel, notes: interest.notes },
      ip: request.ip,
    })
    return reply.send({ interest })
  })

  app.get('/v1/campaigns/:campaignId/interest-summary', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const campaignId = parseId((request.params as { campaignId?: unknown }).campaignId)
    if (!campaignId) return reply.code(400).send({ error: 'Invalid campaign id.' })
    const campaign = await pool.query('SELECT 1 FROM campaigns WHERE id = $1 AND organization_id = $2', [campaignId, organizationId])
    if (!campaign.rowCount) return reply.code(404).send({ error: 'Campaign not found.' })
    return reply.send({ interestSummary: await getCampaignInterestSummary(pool, organizationId, campaignId) })
  })

  /**
   * Enqueues approved template messages. Actual delivery is handled by the
   * background worker, never inline. Students without explicit consent are
   * written as `suppressed` so the audit trail is complete.
   */
  app.post('/v1/campaigns/:campaignId/messages/bulk', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const campaignId = parseId((request.params as { campaignId?: unknown }).campaignId)
    if (!campaignId) return reply.code(400).send({ error: 'Invalid campaign id.' })
    const parsed = bulkInput.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Select an approved template.' })
    const template = await pool.query(
      `SELECT id, body, provider_template_name AS "providerTemplateName", language, status
         FROM campaign_message_templates WHERE id = $1 AND campaign_id = $2 AND organization_id = $3`,
      [parsed.data.templateId, campaignId, access.organizationId],
    )
    if (!template.rowCount) return reply.code(404).send({ error: 'Template not found.' })
    if (template.rows[0].status !== 'approved') {
      return reply.code(409).send({ error: 'Only approved templates can be sent.' })
    }
    const ids = parsed.data.studentIds ?? []
    const result = await pool.query<{ status: string; count: string }>(
      `INSERT INTO whatsapp_messages (organization_id, student_id, campaign_id, template_id, to_phone,
         provider, status, payload)
       SELECT $1, s.id, $2, $3, s.phone, $4,
              CASE WHEN s.consent
                    AND COALESCE((s.communication_preferences->>'whatsapp')::boolean, true)
                    AND NOT EXISTS (
                      SELECT 1 FROM communication_consents cc
                       WHERE cc.student_id = s.id AND cc.channel = 'whatsapp' AND cc.status = 'opted_out'
                    )
                   THEN 'queued' ELSE 'suppressed' END,
              jsonb_build_object('templateName', $5, 'language', $6, 'body', $7)
         FROM campaign_students cs
         JOIN students s ON s.id = cs.student_id
        WHERE cs.campaign_id = $2 AND cs.organization_id = $1 AND s.deleted_at IS NULL
          AND ($8::uuid[] IS NULL OR s.id = ANY($8::uuid[]))
       RETURNING status, 1 AS count`,
      [
        access.organizationId, campaignId, parsed.data.templateId, config.WHATSAPP_PROVIDER,
        template.rows[0].providerTemplateName, template.rows[0].language, template.rows[0].body,
        ids.length ? ids : null,
      ],
    )
    const counts = result.rows.reduce<Record<string, number>>((accumulator, row) => {
      accumulator[row.status] = (accumulator[row.status] ?? 0) + 1
      return accumulator
    }, {})
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'campaign.messages_enqueued',
      entityType: 'campaign',
      entityId: campaignId,
      after: counts,
      ip: request.ip,
    })
    return reply.code(202).send({
      queued: counts.queued ?? 0,
      suppressed: counts.suppressed ?? 0,
      provider: config.WHATSAPP_PROVIDER,
      note: config.WHATSAPP_PROVIDER === 'mock'
        ? 'Mock provider: queued messages are recorded and marked sent by the worker without real delivery.'
        : 'Messages will be delivered by the background worker subject to provider rate limits.',
    })
  })

  app.get('/v1/campaigns/:campaignId/messages', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const campaignId = parseId((request.params as { campaignId?: unknown }).campaignId)
    if (!campaignId) return reply.code(400).send({ error: 'Invalid campaign id.' })
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const result = await pool.query(
      `SELECT m.id, m.student_id AS "studentId", s.full_name AS "studentName", m.to_phone AS "toPhone",
              m.status, m.provider, m.provider_message_id AS "providerMessageId", m.error,
              m.sent_at AS "sentAt", m.delivered_at AS "deliveredAt", m.created_at AS "createdAt"
         FROM whatsapp_messages m LEFT JOIN students s ON s.id = m.student_id
        WHERE m.campaign_id = $1 AND m.organization_id = $2
        ORDER BY m.created_at DESC LIMIT $3 OFFSET $4`,
      [campaignId, organizationId, limit, offset],
    )
    return reply.send({ messages: result.rows, limit, offset })
  })
}
