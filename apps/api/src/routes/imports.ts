import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { pool } from '../lib/clients.js'
import { CONFIG_ROLES, parsePagination, requireOrganizationRole } from '../lib/authz.js'
import { writeAudit } from '../lib/audit.js'
import {
  importStudentsFromFile,
  listImportJobs,
  StudentImportError,
} from '../services/studentImport.js'

const importInput = z.object({
  format: z.enum(['csv', 'xlsx']),
  fileName: z.string().trim().min(1).max(300).optional(),
  /** CSV: raw text. XLSX: base64-encoded workbook bytes. */
  content: z.string().min(1).max(8_000_000),
})

export async function registerImportRoutes(app: FastifyInstance): Promise<void> {
  /**
   * Server-side CSV/XLSX student import. Duplicate phones (against existing
   * organization students or earlier rows in the same file) are skipped and
   * reported per row; valid rows are created and queued for CRM sync.
   */
  app.post('/v1/students/import', { bodyLimit: 10 * 1024 * 1024 }, async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const parsed = importInput.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Provide a csv or xlsx file with fileName and content.' })
    }
    try {
      const job = await importStudentsFromFile(pool, {
        organizationId: access.organizationId,
        actorId: access.session.userId,
        fileName: parsed.data.fileName ?? null,
        format: parsed.data.format,
        content: parsed.data.content,
      })
      await writeAudit(pool, {
        organizationId: access.organizationId,
        actorId: access.session.userId,
        action: 'student.imported',
        entityType: 'student_import_job',
        entityId: job.id,
        after: {
          fileName: job.fileName,
          format: job.format,
          totalRows: job.totalRows,
          createdRows: job.createdRows,
          duplicateRows: job.duplicateRows,
          errorRows: job.errorRows,
        },
        ip: request.ip,
      })
      return reply.code(201).send({
        job,
        message: job.createdRows > 0
          ? `Imported ${job.createdRows} student(s).`
          : 'No new students were imported. Review the duplicate and error details.',
      })
    } catch (error) {
      if (error instanceof StudentImportError) {
        return reply.code(400).send({ error: error.message })
      }
      throw error
    }
  })

  app.get('/v1/students/import/jobs', async (request, reply) => {
    const access = requireOrganizationRole(request, reply, CONFIG_ROLES)
    if (!access) return
    const query = request.query as Record<string, unknown>
    const { limit, offset } = parsePagination(query)
    const jobs = await listImportJobs(pool, { organizationId: access.organizationId, limit, offset })
    return reply.send({ jobs, limit, offset })
  })
}
