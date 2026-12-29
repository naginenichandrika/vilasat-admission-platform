import { createHmac, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { pool } from '../lib/clients.js'
import {
  ADMIN_ROLES,
  CONFIG_ROLES,
  parsePagination,
  requireOrganizationRole,
  requireSession,
  resolveOrganizationId,
} from '../lib/authz.js'
import { writeAudit } from '../lib/audit.js'
import { config, integrationStatus } from '../config.js'
import { adapterStatuses, tryGetCrmProvider, tryGetTelephonyProvider, tryGetWhatsAppProvider } from '../adapters/index.js'
import { pickBestCounsellor } from '../services/assignment.js'
import { getOrganizationSettings } from '../services/schedule.js'
import { resolveCallerIdentity } from '../services/callerIdentity.js'
import { captureTelephonyRecording, transcribeRecording } from '../services/recordings.js'
import {
  enqueueCrmSync,
  listCrmSyncJobs,
  processCrmSyncJobs,
  retryCrmSyncJob,
} from '../services/crmSync.js'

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
        crm: tryGetCrmProvider().error,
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
      recordingUrl: z.string().url().max(4000).optional(),
      recordingMimeType: z.string().trim().max(200).optional(),
      recordingSizeBytes: z.number().int().nonnegative().max(2_000_000_000).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the telephony event.' })
    const result = await pool.query<{
      id: string
      student_id: string | null
      organization_id: string
      provider: string
    }>(
      `UPDATE voice_call_attempts SET outcome = $2,
         duration_seconds = COALESCE($3, duration_seconds), ended_at = COALESCE(ended_at, now()),
         recording_url = COALESCE($4, recording_url)
       WHERE provider_attempt_id = $1
       RETURNING id, student_id, organization_id, provider`,
      [
        parsed.data.providerCallId,
        parsed.data.status,
        parsed.data.durationSeconds ?? null,
        parsed.data.recordingUrl ?? null,
      ],
    )
    if (!result.rowCount) return reply.code(404).send({ error: 'Call attempt not found.' })
    const attempt = result.rows[0]
    let recordingId: string | null = null
    let transcription: { status: string; provider: string; error: string | null; transcriptId: string } | null = null
    if (parsed.data.recordingUrl) {
      const recording = await captureTelephonyRecording(pool, {
        organizationId: attempt.organization_id,
        studentId: attempt.student_id,
        callAttemptId: attempt.id,
        provider: attempt.provider ?? 'telephony',
        url: parsed.data.recordingUrl,
        mimeType: parsed.data.recordingMimeType ?? null,
        sizeBytes: parsed.data.recordingSizeBytes ?? null,
        durationSeconds: parsed.data.durationSeconds ?? null,
      })
      recordingId = recording.id
      const outcome = await transcribeRecording(pool, {
        organizationId: attempt.organization_id,
        recordingId: recording.id,
      })
      if (outcome) {
        transcription = {
          status: outcome.status,
          provider: outcome.provider,
          error: outcome.error ?? null,
          transcriptId: outcome.transcriptId,
        }
      }
    }
    return reply.send({ updated: true, recordingId, transcription })
  })

  // ---------- Outbound call initiation ----------
  /**
   * Starts an outbound call for a student. Admins/managers may call any
   * student in their organization; counsellors only students assigned to
   * them. The caller ID is resolved from the campaign's college, then the
   * student's first-choice college, then the explicitly requested identity.
   * Mock telephony never places a call: it records a clearly-labelled
   * `simulated` attempt so history remains truthful.
   */
  app.post('/v1/calls', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const parsed = z.object({
      studentId: z.string().uuid(),
      campaignId: z.string().uuid().optional(),
      callerIdentity: z.string().trim().min(3).max(40).optional(),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Check the call details.' })
    const student = await pool.query<{
      id: string
      full_name: string
      phone: string
      assigned_counselor_id: string | null
    }>(
      `SELECT id, full_name, phone, assigned_counselor_id FROM students
        WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL`,
      [parsed.data.studentId, organizationId],
    )
    if (!student.rowCount) return reply.code(404).send({ error: 'Student not found.' })
    const isAdmin = ADMIN_ROLES.includes(session.role)
    if (!isAdmin && student.rows[0].assigned_counselor_id !== session.userId) {
      return reply.code(403).send({ error: 'This student is not assigned to you.' })
    }
    if (parsed.data.campaignId) {
      const campaign = await pool.query(
        'SELECT 1 FROM campaigns WHERE id = $1 AND organization_id = $2',
        [parsed.data.campaignId, organizationId],
      )
      if (!campaign.rowCount) return reply.code(404).send({ error: 'Campaign not found.' })
    }
    const identity = await resolveCallerIdentity(pool, {
      organizationId,
      studentId: parsed.data.studentId,
      campaignId: parsed.data.campaignId ?? null,
      requestedIdentity: parsed.data.callerIdentity ?? null,
    })
    if (!identity.callerIdentity) {
      return reply.code(400).send({
        error: 'No approved calling number is configured. Add a caller ID to the college or provide a verified caller identity.',
        callerIdentitySource: identity.source,
      })
    }
    const telephony = tryGetTelephonyProvider()
    if (!telephony.provider) return reply.code(503).send({ error: telephony.error })
    let call
    try {
      call = await telephony.provider.initiateCall({
        to: student.rows[0].phone,
        callerIdentity: identity.callerIdentity,
        campaignId: parsed.data.campaignId,
      })
    } catch (error) {
      request.log.error({ error }, 'Telephony provider failed to initiate call.')
      return reply.code(502).send({
        error: 'The telephony provider could not start the call.',
        detail: error instanceof Error ? error.message : undefined,
      })
    }
    if (!call.live) {
      const attempt = await pool.query<{ id: string }>(
        `INSERT INTO voice_call_attempts (organization_id, lead_id, provider_attempt_id, campaign_id,
           outcome, duration_seconds, started_at, student_id, counsellor_id, campaign_uuid, provider,
           direction, caller_identity)
         VALUES ($1,$2::text,$3,$4,'simulated',0,now(),$2::uuid,$5,$6::uuid,$7,'outbound',$8) RETURNING id`,
        [
          organizationId, student.rows[0].id, call.providerCallId, parsed.data.campaignId ?? 'manual',
          session.userId, parsed.data.campaignId ?? null, telephony.provider.name, identity.callerIdentity,
        ],
      )
      await writeAudit(pool, {
        organizationId,
        actorId: session.userId,
        action: 'call.simulated',
        entityType: 'student',
        entityId: student.rows[0].id,
        after: {
          providerCallId: call.providerCallId,
          attemptId: attempt.rows[0].id,
          callerIdentity: identity.callerIdentity,
          callerIdentitySource: identity.source,
          campaignId: parsed.data.campaignId ?? null,
        },
        ip: request.ip,
      })
      return reply.code(202).send({
        simulated: true,
        live: false,
        providerCallId: call.providerCallId,
        attemptId: attempt.rows[0].id,
        callId: attempt.rows[0].id,
        callerIdentity: identity.callerIdentity,
        callerIdentitySource: identity.source,
        campaignId: parsed.data.campaignId ?? null,
        status: call.status,
        message: 'Mock telephony: no call was placed. Configure a live provider and verified caller identity for real calls.',
      })
    }
    const attempt = await pool.query<{ id: string }>(
      `INSERT INTO voice_call_attempts (organization_id, lead_id, provider_attempt_id, campaign_id,
         outcome, started_at, student_id, counsellor_id, campaign_uuid, provider, direction, caller_identity)
       VALUES ($1,$2::text,$3,$4,'in_progress',now(),$2::uuid,$5,$6::uuid,$7,'outbound',$8) RETURNING id`,
      [
        organizationId, student.rows[0].id, call.providerCallId, parsed.data.campaignId ?? 'manual',
        session.userId, parsed.data.campaignId ?? null, telephony.provider.name, identity.callerIdentity,
      ],
    )
    await writeAudit(pool, {
      organizationId,
      actorId: session.userId,
      action: 'call.initiated',
      entityType: 'student',
      entityId: student.rows[0].id,
      after: {
        providerCallId: call.providerCallId,
        attemptId: attempt.rows[0].id,
        callerIdentity: identity.callerIdentity,
        callerIdentitySource: identity.source,
        campaignId: parsed.data.campaignId ?? null,
      },
      ip: request.ip,
    })
    return reply.code(201).send({
      callId: attempt.rows[0].id,
      attemptId: attempt.rows[0].id,
      providerCallId: call.providerCallId,
      live: true,
      callerIdentity: identity.callerIdentity,
      callerIdentitySource: identity.source,
      campaignId: parsed.data.campaignId ?? null,
    })
  })

  app.get('/v1/calls/history', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const studentId = parseId(query.studentId)
    const campaignId = parseId(query.campaignId)
    const isAdmin = ADMIN_ROLES.includes(session.role)
    const result = await pool.query(
      `SELECT a.id, a.provider_attempt_id AS "providerCallId", a.student_id AS "studentId",
              s.full_name AS "studentName", s.phone,
              a.counsellor_id AS "counsellorId", u.full_name AS "counsellorName",
              a.campaign_uuid AS "campaignId", c.name AS "campaignName",
              a.outcome, a.duration_seconds AS "durationSeconds", a.language, a.provider,
              a.direction, a.caller_identity AS "callerIdentity",
              a.started_at AS "startedAt", a.ended_at AS "endedAt", a.created_at AS "createdAt",
              r.id AS "recordingId", r.url AS "recordingUrl", r.status AS "recordingStatus",
              t.id AS "transcriptId", t.status AS "transcriptStatus"
         FROM voice_call_attempts a
         LEFT JOIN students s ON s.id = a.student_id
         LEFT JOIN users u ON u.id = a.counsellor_id
         LEFT JOIN campaigns c ON c.id = a.campaign_uuid
         LEFT JOIN LATERAL (
           SELECT rr.id, rr.url, rr.status FROM call_recordings rr
            WHERE rr.call_attempt_id = a.id AND rr.organization_id = a.organization_id
            ORDER BY rr.created_at DESC LIMIT 1
         ) r ON true
         LEFT JOIN LATERAL (
           SELECT tt.id, tt.status FROM call_transcripts tt
            WHERE tt.call_attempt_id_ref = a.id AND tt.organization_id = a.organization_id
            ORDER BY tt.created_at DESC LIMIT 1
         ) t ON true
        WHERE a.organization_id = $1
          AND ($2::boolean OR a.counsellor_id = $3)
          AND ($4::uuid IS NULL OR a.student_id = $4)
          AND ($5::uuid IS NULL OR a.campaign_uuid = $5)
        ORDER BY a.created_at DESC LIMIT $6 OFFSET $7`,
      [organizationId, isAdmin, session.userId, studentId, campaignId, limit, offset],
    )
    return reply.send({ calls: result.rows, limit, offset })
  })

  app.get('/v1/calls/:providerCallId/status', async (request, reply) => {
    const session = requireSession(request, reply)
    if (!session) return
    const organizationId = resolveOrganizationId(request, reply, session)
    if (!organizationId) return
    const providerCallId = z.string().min(1).max(200).safeParse((request.params as { providerCallId?: unknown }).providerCallId)
    if (!providerCallId.success) return reply.code(400).send({ error: 'Invalid provider call id.' })
    const attempt = await pool.query<{ id: string; counsellor_id: string | null }>(
      `SELECT id, counsellor_id FROM voice_call_attempts
        WHERE provider_attempt_id = $1 AND organization_id = $2`,
      [providerCallId.data, organizationId],
    )
    if (!attempt.rowCount) return reply.code(404).send({ error: 'Call attempt not found.' })
    if (!ADMIN_ROLES.includes(session.role) && attempt.rows[0].counsellor_id !== session.userId) {
      return reply.code(403).send({ error: 'This call belongs to another counsellor.' })
    }
    const telephony = tryGetTelephonyProvider()
    if (!telephony.provider) return reply.code(503).send({ error: telephony.error })
    return reply.send({
      status: await telephony.provider.getCallStatus(providerCallId.data),
      live: telephony.provider.live,
      attemptId: attempt.rows[0].id,
      providerCallId: providerCallId.data,
    })
  })

  // ---------- CRM lead sync ----------
  app.post('/v1/integrations/crm/sync', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const parsed = z.object({
      all: z.boolean().optional(),
      studentIds: z.array(z.string().uuid()).min(1).max(5000).optional(),
      process: z.boolean().optional(),
    }).safeParse(request.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: 'Choose students or request a full sync.' })
    if (!parsed.data.all && !parsed.data.studentIds?.length) {
      return reply.code(400).send({ error: 'Choose at least one student or request a full sync.' })
    }
    const queued = await enqueueCrmSync(pool, access.organizationId, parsed.data.studentIds ?? [], {
      all: parsed.data.all === true,
    })
    if (!queued.integrationId) {
      return reply.code(409).send({ error: 'Connect a CRM integration before syncing leads.' })
    }
    const resolved = tryGetCrmProvider()
    const provider = resolved.provider
    let processed: Awaited<ReturnType<typeof processCrmSyncJobs>> | null = null
    if (parsed.data.process !== false && provider) {
      processed = await processCrmSyncJobs(pool, request.log, { organizationId: access.organizationId })
    }
    const live = provider?.live ?? false
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'integration.crm_sync_requested',
      entityType: 'external_integration',
      entityId: queued.integrationId,
      after: { queued: queued.queued, all: parsed.data.all === true, provider: provider?.name ?? null, live, processed },
      ip: request.ip,
    })
    return reply.code(202).send({
      queued: queued.queued,
      integrationId: queued.integrationId,
      adapter: provider?.name ?? config.CRM_PROVIDER,
      live,
      processed,
      note: live
        ? 'Leads were pushed to the configured CRM webhook.'
        : resolved.error ?? 'Mock CRM provider: jobs complete locally; nothing is sent to an external CRM.',
    })
  })

  app.get('/v1/integrations/crm/jobs', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const status = typeof query.status === 'string' ? query.status : 'all'
    const jobs = await listCrmSyncJobs(pool, { organizationId: access.organizationId, status, limit, offset })
    return reply.send({ jobs, limit, offset })
  })

  app.post('/v1/integrations/crm/jobs/:jobId/retry', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const jobId = parseId((request.params as { jobId?: unknown }).jobId)
    if (!jobId) return reply.code(400).send({ error: 'Invalid CRM sync job id.' })
    const job = await retryCrmSyncJob(pool, access.organizationId, jobId)
    if (!job) return reply.code(404).send({ error: 'CRM sync job not found.' })
    await writeAudit(pool, {
      organizationId: access.organizationId,
      actorId: access.session.userId,
      action: 'integration.crm_sync_retried',
      entityType: 'crm_sync_job',
      entityId: job.id,
      ip: request.ip,
    })
    return reply.send({ job })
  })
}
