import { createHmac, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { pool } from '../lib/clients.js'
import {
  ADMIN_ROLES,
  CONFIG_ROLES,
  requireOrganizationRole,
  requireSession,
  resolveOrganizationId,
} from '../lib/authz.js'
import { writeAudit } from '../lib/audit.js'
import { config, integrationStatus } from '../config.js'
import { adapterStatuses, tryGetTelephonyProvider, tryGetWhatsAppProvider } from '../adapters/index.js'
import { pickBestCounsellor } from '../services/assignment.js'
import { getOrganizationSettings } from '../services/schedule.js'

function verifySignature(raw: Buffer, signature: string, secret: string): boolean {
  const expected = createHmac('sha256', secret).update(raw).digest('hex')
  const received = signature.replace(/^sha256=/, '')
  const expectedBuffer = Buffer.from(expected, 'hex')
  const receivedBuffer = Buffer.from(received, 'hex')
  return expectedBuffer.length === receivedBuffer.length && timingSafeEqual(expectedBuffer, receivedBuffer)
}

function parseId(value: unknown): string | null {
  const parsed = z.string().uuid().safeParse(value)
  return parsed.success ? parsed.data : null
}

async function createImportedStudent(input: {
  organizationId: string
  externalId: string
  integrationId: string
  fullName: string
  phone: string
  email?: string | null
  city?: string | null
  source: string
}): Promise<{ studentId: string | null; duplicate: boolean }> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const log = await client.query(
      `INSERT INTO external_lead_sync_logs (organization_id, integration_id, direction, status, external_id, payload)
       VALUES ($1,$2,'inbound','success',$3,$4)
       ON CONFLICT (integration_id, external_id) WHERE external_id IS NOT NULL DO NOTHING
       RETURNING id`,
      [input.organizationId, input.integrationId, input.externalId, JSON.stringify({ fullName: input.fullName, phone: input.phone })],
    )
    if (!log.rowCount) {
      await client.query('ROLLBACK')
      return { studentId: null, duplicate: true }
    }
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM students WHERE organization_id = $1
        AND normalized_phone = right(regexp_replace($2, '[^0-9]', '', 'g'), 10) AND deleted_at IS NULL`,
      [input.organizationId, input.phone],
    )
    if (existing.rowCount) {
      await client.query(
        `UPDATE external_lead_sync_logs SET status = 'duplicate', error = 'Student already exists.' WHERE id = $1`,
        [log.rows[0].id],
      )
      await client.query('COMMIT')
      return { studentId: existing.rows[0].id, duplicate: true }
    }
    const student = await client.query<{ id: string }>(
      `INSERT INTO students (organization_id, full_name, phone, email, city, source, consent)
       VALUES ($1,$2,$3,$4,$5,$6,false) RETURNING id`,
      [input.organizationId, input.fullName, input.phone, input.email ?? null, input.city ?? null, input.source],
    )
    await client.query('COMMIT')
    const settings = await getOrganizationSettings(pool, input.organizationId)
    if (settings?.autoAssignmentMode === 'automatic') {
      const choice = await pickBestCounsellor(pool, input.organizationId)
      if (choice) {
        await pool.query(
          `UPDATE counsellor_assignments SET active = false, unassigned_at = now() WHERE student_id = $1 AND active`,
          [student.rows[0].id],
        )
        await pool.query(
          `INSERT INTO counsellor_assignments (organization_id, student_id, counsellor_id, assignment_type, reason)
           VALUES ($1,$2,$3,'automatic',$4)`,
          [input.organizationId, student.rows[0].id, choice.counsellorId, choice.reason],
        )
        await pool.query('UPDATE students SET assigned_counselor_id = $2 WHERE id = $1', [student.rows[0].id, choice.counsellorId])
      }
    }
    return { studentId: student.rows[0].id, duplicate: false }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function registerIntegrationRoutes(app: FastifyInstance): Promise<void> {
  app.get('/v1/integrations/status', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    return reply.send({
      adapters: adapterStatuses(),
      providers: {
        whatsapp: tryGetWhatsAppProvider().error,
        telephony: tryGetTelephonyProvider().error,
      },
    })
  })

  app.get('/v1/integrations', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const result = await pool.query(
      `SELECT id, provider, name, status, config, last_synced_at AS "lastSyncedAt",
              last_error AS "lastError", created_at AS "createdAt", updated_at AS "updatedAt"
         FROM external_integrations WHERE organization_id = $1 ORDER BY provider, name`,
      [access.organizationId],
    )
    return reply.send({ integrations: result.rows })
  })

  app.post('/v1/integrations', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const parsed = z.object({
      provider: z.enum(['meta_ads', 'crm', 'whatsapp', 'telephony', 'speech_ai', 'object_storage']),
      name: z.string().trim().min(2).max(120),
      config: z.record(z.string(), z.unknown()).default({}),
      status: z.enum(['disconnected', 'connected', 'error']).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the integration details.' })
    const result = await pool.query(
      `INSERT INTO external_integrations (organization_id, provider, name, config, status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (organization_id, provider, name) DO UPDATE SET
         config = EXCLUDED.config, status = EXCLUDED.status, updated_at = now()
       RETURNING id, provider, name, status, config`,
      [
        access.organizationId, parsed.data.provider, parsed.data.name,
        JSON.stringify(parsed.data.config), parsed.data.status ?? 'disconnected', access.session.userId,
      ],
    )
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'integration.saved',
      entityType: 'external_integration',
      entityId: result.rows[0].id,
      after: { provider: parsed.data.provider, name: parsed.data.name, status: parsed.data.status ?? 'disconnected' },
      ip: request.ip,
    })
    return reply.code(201).send({ integration: result.rows[0] })
  })

  app.patch('/v1/integrations/:integrationId', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const integrationId = parseId((request.params as { integrationId?: unknown }).integrationId)
    if (!integrationId) return reply.code(400).send({ error: 'Invalid integration id.' })
    const parsed = z.object({
      status: z.enum(['disconnected', 'connected', 'error']).optional(),
      config: z.record(z.string(), z.unknown()).optional(),
      lastError: z.string().max(2000).nullable().optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the integration details.' })
    const result = await pool.query(
      `UPDATE external_integrations SET status = COALESCE($3, status),
         config = COALESCE($4::jsonb, config), last_error = $5, updated_at = now()
       WHERE id = $1 AND organization_id = $2
       RETURNING id, provider, name, status, config, updated_at AS "updatedAt"`,
      [
        integrationId, access.organizationId, parsed.data.status ?? null,
        parsed.data.config ? JSON.stringify(parsed.data.config) : null,
        parsed.data.lastError ?? null,
      ],
    )
    if (!result.rowCount) return reply.code(404).send({ error: 'Integration not found.' })
    return reply.send({ integration: result.rows[0] })
  })

  // ---------- Meta Lead Ads webhook ----------
  app.get('/v1/webhooks/meta', async (request, reply) => {
    const query = request.query as Record<string, unknown>
    if (query['hub.mode'] === 'subscribe'
      && config.META_VERIFY_TOKEN
      && query['hub.verify_token'] === config.META_VERIFY_TOKEN) {
      return reply.type('text/plain').send(String(query['hub.challenge'] ?? ''))
    }
    return reply.code(403).send({ error: 'Meta webhook verification failed.' })
  })

  app.post('/v1/webhooks/meta', async (request, reply) => {
    if (!config.META_APP_SECRET) {
      return reply.code(503).send({ error: 'META_APP_SECRET is not configured; the webhook cannot be verified.' })
    }
    const signature = request.headers['x-hub-signature-256']
    if (typeof signature !== 'string' || !request.rawBody || !verifySignature(request.rawBody, signature, config.META_APP_SECRET)) {
      return reply.code(401).send({ error: 'Meta webhook signature is invalid.' })
    }
    const payload = request.body as {
      entry?: Array<{ id?: string; changes?: Array<{ field?: string; value?: { leadgen_id?: string; page_id?: string } }> }>
    }
    const events = (payload.entry ?? []).flatMap((entry) => (entry.changes ?? [])
      .filter((change) => change.field === 'leadgen' && change.value?.leadgen_id)
      .map((change) => ({ pageId: change.value?.page_id ?? entry.id, leadgenId: change.value!.leadgen_id! })))
    let created = 0
    let duplicates = 0
    for (const event of events) {
      const integration = await pool.query<{ id: string; organization_id: string; config: Record<string, unknown> }>(
        `SELECT id, organization_id, config FROM external_integrations
          WHERE provider = 'meta_ads' AND status = 'connected' AND config->>'pageId' = $1
          ORDER BY created_at LIMIT 1`,
        [event.pageId],
      )
      if (!integration.rowCount) continue
      const row = integration.rows[0]
      if (!config.META_PAGE_ACCESS_TOKEN) {
        await pool.query(
          `INSERT INTO external_lead_sync_logs (organization_id, integration_id, direction, status, external_id, error)
           VALUES ($1,$2,'inbound','failed',$3,'META_PAGE_ACCESS_TOKEN is not configured.')`,
          [row.organization_id, row.id, event.leadgenId],
        )
        continue
      }
      try {
        const response = await fetch(
          `https://graph.facebook.com/v21.0/${event.leadgenId}?fields=field_data&access_token=${config.META_PAGE_ACCESS_TOKEN}`,
          { signal: AbortSignal.timeout(15_000) },
        )
        const lead = await response.json() as { field_data?: Array<{ name: string; values: string[] }>; error?: { message?: string } }
        if (!response.ok || !lead.field_data) {
          throw new Error(lead.error?.message ?? `Graph API returned HTTP ${response.status}.`)
        }
        const fields = Object.fromEntries(lead.field_data.map((field) => [field.name, field.values[0]]))
        const mapping = (row.config.fieldMap ?? {}) as Record<string, string>
        const fullName = fields[mapping.fullName ?? 'full_name'] ?? fields.full_name ?? 'Meta lead'
        const phone = fields[mapping.phone ?? 'phone_number'] ?? fields.phone_number
        if (!phone) throw new Error('Meta lead payload has no phone number field.')
        const outcome = await createImportedStudent({
          organizationId: row.organization_id,
          integrationId: row.id,
          externalId: event.leadgenId,
          fullName,
          phone,
          email: fields.email ?? null,
          city: fields.city ?? null,
          source: 'meta_ads',
        })
        if (outcome.duplicate) duplicates += 1
        else created += 1
        await pool.query('UPDATE external_integrations SET last_synced_at = now() WHERE id = $1', [row.id])
      } catch (error) {
        await pool.query(
          `INSERT INTO external_lead_sync_logs (organization_id, integration_id, direction, status, external_id, error)
           VALUES ($1,$2,'inbound','failed',$3,$4)
           ON CONFLICT (integration_id, external_id) WHERE external_id IS NOT NULL DO NOTHING`,
          [row.organization_id, row.id, event.leadgenId, error instanceof Error ? error.message : 'Unknown error'],
        )
      }
    }
    return reply.send({ received: true, created, duplicates })
  })

  // Development-only simulator: exercises the same import path without Meta.
  app.post('/v1/integrations/meta/simulate', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    if (config.NODE_ENV === 'production') {
      return reply.code(404).send({ error: 'The Meta simulator is disabled in production.' })
    }
    const parsed = z.object({
      externalId: z.string().trim().min(1).max(200),
      fullName: z.string().trim().min(2).max(200),
      phone: z.string().trim().min(6).max(40),
      email: z.string().email().optional(),
      city: z.string().max(120).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the simulated lead.' })
    const integration = await pool.query<{ id: string }>(
      `SELECT id FROM external_integrations WHERE organization_id = $1 AND provider = 'meta_ads' ORDER BY created_at LIMIT 1`,
      [access.organizationId],
    )
    if (!integration.rowCount) return reply.code(400).send({ error: 'Create a Meta Ads integration first.' })
    const outcome = await createImportedStudent({
      organizationId: access.organizationId,
      integrationId: integration.rows[0].id,
      externalId: parsed.data.externalId,
      fullName: parsed.data.fullName,
      phone: parsed.data.phone,
      email: parsed.data.email ?? null,
      city: parsed.data.city ?? null,
      source: 'meta_ads',
    })
    return reply.code(outcome.duplicate ? 200 : 201).send(outcome)
  })

  // ---------- WhatsApp webhook ----------
  app.get('/v1/webhooks/whatsapp', async (request, reply) => {
    const query = request.query as Record<string, unknown>
    if (query['hub.mode'] === 'subscribe'
      && config.WHATSAPP_WEBHOOK_VERIFY_TOKEN
      && query['hub.verify_token'] === config.WHATSAPP_WEBHOOK_VERIFY_TOKEN) {
      return reply.type('text/plain').send(String(query['hub.challenge'] ?? ''))
    }
    return reply.code(403).send({ error: 'WhatsApp webhook verification failed.' })
  })

  app.post('/v1/webhooks/whatsapp', async (request, reply) => {
    if (!config.META_APP_SECRET) {
      return reply.code(503).send({ error: 'META_APP_SECRET is not configured; the webhook cannot be verified.' })
    }
    const signature = request.headers['x-hub-signature-256']
    if (typeof signature !== 'string' || !request.rawBody || !verifySignature(request.rawBody, signature, config.META_APP_SECRET)) {
      return reply.code(401).send({ error: 'WhatsApp webhook signature is invalid.' })
    }
    const payload = request.body as {
      entry?: Array<{ changes?: Array<{ value?: {
        statuses?: Array<{ id?: string; status?: string; timestamp?: string }>
        messages?: Array<{ from?: string; text?: { body?: string }; type?: string }>
      } }> }>
    }
    let updated = 0
    let optOuts = 0
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const status of change.value?.statuses ?? []) {
          if (!status.id || !status.status) continue
          const mapped = status.status === 'read' ? 'read'
            : status.status === 'delivered' ? 'delivered'
              : status.status === 'failed' ? 'failed'
                : 'sent'
          if (mapped === 'sent' && !['sent'].includes(status.status)) continue
          const result = await pool.query(
            `UPDATE whatsapp_messages SET status = $2,
               sent_at = COALESCE(sent_at, now()),
               delivered_at = CASE WHEN $2 IN ('delivered','read') THEN now() ELSE delivered_at END,
               read_at = CASE WHEN $2 = 'read' THEN now() ELSE read_at END,
               updated_at = now()
             WHERE provider_message_id = $1 RETURNING id`,
            [status.id, mapped],
          )
          updated += result.rowCount ?? 0
        }
        for (const message of change.value?.messages ?? []) {
          if (message.type !== 'text' || !message.text?.body || !message.from) continue
          const text = message.text.body.trim().toUpperCase()
          if (['STOP', 'UNSUBSCRIBE', 'OPT OUT', 'OPTOUT'].includes(text)) {
            const student = await pool.query<{ id: string; organization_id: string }>(
              `SELECT id, organization_id FROM students
                WHERE normalized_phone = right(regexp_replace($1, '[^0-9]', '', 'g'), 10) AND deleted_at IS NULL`,
              [message.from],
            )
            for (const row of student.rows) {
              await pool.query(
                `INSERT INTO communication_consents (organization_id, student_id, channel, status, source, evidence)
                 VALUES ($1,$2,'whatsapp','opted_out','inbound_message',$3)
                 ON CONFLICT (student_id, channel) DO UPDATE SET status = 'opted_out', source = 'inbound_message',
                   evidence = EXCLUDED.evidence, recorded_at = now()`,
                [row.organization_id, row.id, message.text.body.slice(0, 500)],
              )
              optOuts += 1
            }
          }
        }
      }
    }
    return reply.send({ received: true, updated, optOuts })
  })

  // ---------- Telephony webhook ----------
  app.post('/v1/webhooks/telephony', async (request, reply) => {
    if (!config.TELEPHONY_WEBHOOK_SECRET) {
      return reply.code(503).send({ error: 'TELEPHONY_WEBHOOK_SECRET is not configured.' })
    }
        const signature = request.headers['x-vilasat-webhook-signature']

    if (
      typeof signature !== 'string' ||
      !request.rawBody ||
      !verifySignature(request.rawBody, signature, config.TELEPHONY_WEBHOOK_SECRET)
    ) {
      return reply.code(401).send({ error: 'Telephony webhook signature is invalid.' })
    }

    const parsed = z.object({
      providerCallId: z.string().min(1).max(200),
      status: z.string().min(1).max(80),
      durationSeconds: z.number().int().min(0).max(36_000).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the telephony event.' })
    const result = await pool.query(
      `UPDATE voice_call_attempts SET outcome = $2,
         duration_seconds = COALESCE($3, duration_seconds), ended_at = COALESCE(ended_at, now())
       WHERE provider_attempt_id = $1 RETURNING id, student_id, organization_id`,
      [parsed.data.providerCallId, parsed.data.status, parsed.data.durationSeconds ?? null],
    )
    if (!result.rowCount) return reply.code(404).send({ error: 'Call attempt not found.' })
    return reply.send({ updated: true })
  })

  // ---------- Outbound call initiation ----------
  app.post('/v1/calls', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const parsed = z.object({
      studentId: z.string().uuid(),
      campaignId: z.string().uuid().optional(),
      callerIdentity: z.string().trim().min(3).max(40),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the call details.' })
    const student = await pool.query<{ id: string; phone: string }>(
      `SELECT id, phone FROM students WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL`,
      [parsed.data.studentId, access.organizationId],
    )
    if (!student.rowCount) return reply.code(404).send({ error: 'Student not found.' })
    const telephony = tryGetTelephonyProvider()
    if (!telephony.provider) return reply.code(503).send({ error: telephony.error })
    const call = await telephony.provider.initiateCall({
      to: student.rows[0].phone,
      callerIdentity: parsed.data.callerIdentity,
      campaignId: parsed.data.campaignId,
    })
    if (!call.live) {
      await writeAudit(pool, {
        organizationId: access.organizationId,
        actorId: access.session.userId,
        action: 'call.simulated',
        entityType: 'student',
        entityId: student.rows[0].id,
        after: { providerCallId: call.providerCallId },
        ip: request.ip,
      })
      return reply.code(202).send({
        simulated: true,
        live: false,
        providerCallId: call.providerCallId,
        message: 'Mock telephony: no call was placed. Configure a live provider and verified caller identity for real calls.',
      })
    }
    const attempt = await pool.query<{ id: string }>(
      `INSERT INTO voice_call_attempts (organization_id, lead_id, provider_attempt_id, campaign_id,
         outcome, student_id, counsellor_id, campaign_uuid, provider, direction)
       VALUES ($1,$2,$3,$4,'in_progress',$2,$5,$6,$7,'outbound') RETURNING id`,
      [
        access.organizationId, student.rows[0].id, call.providerCallId, parsed.data.campaignId ?? 'manual',
        access.session.userId, parsed.data.campaignId ?? null, telephony.provider.name,
      ],
    )
    return reply.code(201).send({ callId: attempt.rows[0].id, providerCallId: call.providerCallId, live: true })
  })

  app.get('/v1/calls/:providerCallId/status', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, ADMIN_ROLES)
    if (!access) return
    const providerCallId = z.string().min(1).max(200).safeParse((request.params as { providerCallId?: unknown }).providerCallId)
    if (!providerCallId.success) return reply.code(400).send({ error: 'Invalid provider call id.' })
    const telephony = tryGetTelephonyProvider()
    if (!telephony.provider) return reply.code(503).send({ error: telephony.error })
    return reply.send({ status: await telephony.provider.getCallStatus(providerCallId.data), live: telephony.provider.live })
  })
}
