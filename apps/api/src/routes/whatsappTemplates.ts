import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { pool } from '../lib/clients.js'
import { CONFIG_ROLES, parsePagination, requireOrganizationRole, requireSession, resolveOrganizationId } from '../lib/authz.js'
import { writeAudit } from '../lib/audit.js'

const templateInput = z.object({
  name: z.string().trim().min(2).max(120),
  language: z.string().trim().min(2).max(20).default('en'),
  category: z.enum(['marketing', 'utility', 'authentication']).default('utility'),
  providerTemplateName: z.string().trim().max(200).optional(),
  body: z.string().trim().min(2).max(4000),
  mediaUrl: z.string().url().max(2000).optional().or(z.literal('')),
  variables: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  /**
   * `approved` records an owner/admin confirmation that the template already
   * has provider approval (required before automated WhatsApp sends).
   */
  status: z.enum(['draft', 'approved', 'rejected']).optional(),
})

function parseId(value: unknown): string | null {
  const parsed = z.string().uuid().safeParse(value)
  return parsed.success ? parsed.data : null
}

const columns = `id, name, language, category, provider_template_name AS "providerTemplateName",
  body, media_url AS "mediaUrl", variables, status, created_by AS "createdBy",
  created_at AS "createdAt", updated_at AS "updatedAt"`

export async function registerWhatsAppTemplateRoutes(app: FastifyInstance): Promise<void> {
  app.get('/v1/whatsapp/templates', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const status = ['draft', 'approved', 'rejected'].includes(String(query.status)) ? String(query.status) : null
    const result = await pool.query(
      `SELECT ${columns} FROM whatsapp_message_templates
        WHERE organization_id = $1 AND ($2::text IS NULL OR status = $2)
        ORDER BY updated_at DESC LIMIT $3 OFFSET $4`,
      [organizationId, status, limit, offset],
    )
    return reply.send({ templates: result.rows, limit, offset })
  })

  app.post('/v1/whatsapp/templates', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const parsed = templateInput.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the WhatsApp template details.', details: parsed.error.flatten() })
    const input = parsed.data
    try {
      const result = await pool.query(
        `INSERT INTO whatsapp_message_templates (organization_id, name, language, category,
           provider_template_name, body, media_url, variables, status, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)
         RETURNING ${columns}`,
        [
          access.organizationId, input.name, input.language, input.category,
          input.providerTemplateName ?? null, input.body, input.mediaUrl || null,
          JSON.stringify(input.variables ?? []), input.status ?? 'draft', access.session.userId,
        ],
      )
      await writeAudit(pool, {
        organizationId: access.organizationId,
        actorId: access.session.userId,
        action: 'whatsapp_template.created',
        entityType: 'whatsapp_message_template',
        entityId: result.rows[0].id,
        after: { name: input.name, language: input.language, status: result.rows[0].status },
        ip: request.ip,
      })
      return reply.code(201).send({ template: result.rows[0] })
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        return reply.code(409).send({ error: 'A WhatsApp template with this name and language already exists.' })
      }
      throw error
    }
  })

  app.patch('/v1/whatsapp/templates/:templateId', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const templateId = parseId((request.params as { templateId?: unknown }).templateId)
    if (!templateId) return reply.code(400).send({ error: 'Invalid WhatsApp template id.' })
    const parsed = templateInput.partial().safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the WhatsApp template details.' })
    const input = parsed.data
    const before = await pool.query('SELECT * FROM whatsapp_message_templates WHERE id = $1 AND organization_id = $2', [templateId, access.organizationId])
    if (!before.rowCount) return reply.code(404).send({ error: 'WhatsApp template not found.' })
    try {
      const result = await pool.query(
        `UPDATE whatsapp_message_templates SET
           name = COALESCE($3, name), language = COALESCE($4, language),
           category = COALESCE($5, category), provider_template_name = COALESCE($6, provider_template_name),
           body = COALESCE($7, body),
           media_url = CASE WHEN $8::boolean THEN NULLIF($9, '') ELSE media_url END,
           variables = COALESCE($10::jsonb, variables), status = COALESCE($11, status),
           updated_at = now()
         WHERE id = $1 AND organization_id = $2
         RETURNING ${columns}`,
        [
          templateId, access.organizationId, input.name ?? null, input.language ?? null,
          input.category ?? null, input.providerTemplateName ?? null, input.body ?? null,
          input.mediaUrl !== undefined, input.mediaUrl ?? null,
          input.variables ? JSON.stringify(input.variables) : null, input.status ?? null,
        ],
      )
      await writeAudit(pool, {
        organizationId: access.organizationId,
        actorId: access.session.userId,
        action: 'whatsapp_template.updated',
        entityType: 'whatsapp_message_template',
        entityId: templateId,
        before: { status: before.rows[0].status, name: before.rows[0].name },
        after: { status: result.rows[0].status, name: result.rows[0].name },
        ip: request.ip,
      })
      return reply.send({ template: result.rows[0] })
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        return reply.code(409).send({ error: 'A WhatsApp template with this name and language already exists.' })
      }
      throw error
    }
  })
}
