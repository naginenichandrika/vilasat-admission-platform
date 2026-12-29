import type { Pool, PoolClient } from 'pg'
import { tryGetWhatsAppProvider } from '../adapters/index.js'
import { canContact } from './consent.js'

export interface CollegeDetailsForMessage {
  name: string
  city: string | null
  placements: Record<string, unknown>
  hostelDetails: string | null
}

export interface CourseDetailsForMessage {
  name: string
  specialization: string | null
  tuitionFeePaise: number | null
  hostelFeePaise: number | null
}

export interface InterestedWhatsAppOutcome {
  queued: boolean
  reason:
    | 'queued'
    | 'disabled'
    | 'missing_template'
    | 'student_not_found'
    | 'not_interested'
    | 'template_not_found'
    | 'template_not_approved'
    | 'blocked'
    | 'already_queued'
    | 'provider_unavailable'
  messageId?: string
  status?: 'queued' | 'suppressed'
  consentReason?: string
}

export function formatPaise(paise: number | null | undefined): string | null {
  if (paise === null || paise === undefined) return null
  const value = Number(paise)
  if (!Number.isFinite(value)) return null
  return `₹${Math.round(value / 100).toLocaleString('en-IN')}`
}

function humanizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
}

function formatPlacementValue(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return value.toLocaleString('en-IN')
  if (Array.isArray(value)) {
    const items = value.map(formatPlacementValue).filter((item): item is string => Boolean(item))
    return items.length ? items.join(', ') : null
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, nested]) => {
        const formatted = formatPlacementValue(nested)
        return formatted ? `${humanizeKey(key)}: ${formatted}` : null
      })
      .filter((item): item is string => Boolean(item))
    return entries.length ? entries.join(', ') : null
  }
  return String(value)
}

/**
 * Renders the approved template body followed by factual college details from
 * the database: courses/fees, hostel and placements. Missing facts are omitted
 * rather than invented.
 */
export function buildCollegeDetailsMessage(
  templateBody: string,
  college: CollegeDetailsForMessage | null,
  courses: CourseDetailsForMessage[],
): string {
  const lines: string[] = [templateBody.trim()]
  if (college) {
    lines.push('')
    lines.push(`${college.name}${college.city ? `, ${college.city}` : ''}`)
    const courseLines = courses.slice(0, 3).map((course) => {
      const label = `${course.name}${course.specialization ? ` (${course.specialization})` : ''}`
      const tuition = formatPaise(course.tuitionFeePaise)
      const hostel = formatPaise(course.hostelFeePaise)
      const parts = [
        tuition ? `Tuition ${tuition}` : null,
        hostel ? `Hostel ${hostel}` : null,
      ].filter((part): part is string => Boolean(part))
      return `- ${label}${parts.length ? `: ${parts.join(', ')}` : ': fee on request'}`
    })
    if (courseLines.length) {
      lines.push('Courses & fees:')
      lines.push(...courseLines)
    }
    if (college.hostelDetails?.trim()) {
      lines.push(`Hostel: ${college.hostelDetails.trim()}`)
    }
    const placementParts = Object.entries(college.placements ?? {})
      .map(([key, value]) => {
        const formatted = formatPlacementValue(value)
        return formatted ? `${humanizeKey(key)}: ${formatted}` : null
      })
      .filter((part): part is string => Boolean(part))
    if (placementParts.length) {
      lines.push(`Placements: ${placementParts.join(', ')}`)
    }
  }
  return lines.join('\n').trim()
}

function isInterestedStatus(status: string): boolean {
  return status.trim().toLowerCase() === 'interested'
}

/**
 * Queues the configured WhatsApp utility template after an interested call
 * outcome. Consent/opt-out rules are enforced; blocked sends are persisted as
 * `suppressed` for the audit trail. At most one automated message is queued
 * per student, campaign and template so repeated outcomes cannot spam.
 */
export async function queueInterestedWhatsApp(
  db: Pool | PoolClient,
  input: {
    organizationId: string
    studentId: string
    campaignId?: string | null
    actorId?: string | null
  },
): Promise<InterestedWhatsAppOutcome> {
  const settings = await db.query<{
    interested_whatsapp_enabled: boolean
    interested_whatsapp_template_id: string | null
  }>(
    `SELECT interested_whatsapp_enabled, interested_whatsapp_template_id
       FROM organization_settings WHERE organization_id = $1`,
    [input.organizationId],
  )
  const config = settings.rows[0]
  if (!config?.interested_whatsapp_enabled) return { queued: false, reason: 'disabled' }
  if (!config.interested_whatsapp_template_id) return { queued: false, reason: 'missing_template' }

  const studentResult = await db.query<{
    id: string
    full_name: string
    phone: string
    status: string
    consent: boolean
    communication_preferences: Record<string, unknown>
    preferred_course: string | null
  }>(
    `SELECT id, full_name, phone, status, consent, communication_preferences, preferred_course
       FROM students WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL`,
    [input.studentId, input.organizationId],
  )
  const student = studentResult.rows[0]
  if (!student) return { queued: false, reason: 'student_not_found' }
  if (!isInterestedStatus(student.status)) return { queued: false, reason: 'not_interested' }

  const templateResult = await db.query<{
    id: string
    name: string
    language: string
    provider_template_name: string | null
    body: string
    media_url: string | null
    status: string
  }>(
    `SELECT id, name, language, provider_template_name, body, media_url, status
       FROM whatsapp_message_templates WHERE id = $1 AND organization_id = $2`,
    [config.interested_whatsapp_template_id, input.organizationId],
  )
  const template = templateResult.rows[0]
  if (!template) return { queued: false, reason: 'template_not_found' }
  if (template.status !== 'approved') return { queued: false, reason: 'template_not_approved' }

  const duplicate = await db.query<{ id: string }>(
    `SELECT id FROM whatsapp_messages
      WHERE organization_id = $1 AND student_id = $2 AND template_id = $3
        AND payload->>'trigger' = 'interested_call'
        AND campaign_id IS NOT DISTINCT FROM $4::uuid
      LIMIT 1`,
    [input.organizationId, input.studentId, template.id, input.campaignId ?? null],
  )
  if (duplicate.rowCount) {
    return { queued: false, reason: 'already_queued', messageId: duplicate.rows[0].id }
  }

  const collegeResult = input.campaignId
    ? await db.query<{ id: string; name: string; city: string | null; placements: Record<string, unknown>; hostel_details: string | null }>(
      `SELECT col.id, col.name, col.city, col.placements, col.hostel_details
         FROM campaigns c JOIN colleges col ON col.id = c.college_id
        WHERE c.id = $1 AND c.organization_id = $2`,
      [input.campaignId, input.organizationId],
    )
    : await db.query<{ id: string; name: string; city: string | null; placements: Record<string, unknown>; hostel_details: string | null; course_id: string | null }>(
      `SELECT col.id, col.name, col.city, col.placements, col.hostel_details, p.course_id
         FROM student_college_preferences p JOIN colleges col ON col.id = p.college_id
        WHERE p.student_id = $1 AND p.organization_id = $2 AND p.status = 'active'
        ORDER BY p.priority, p.created_at
        LIMIT 1`,
      [student.id, input.organizationId],
    )
  const college = collegeResult.rows[0] ?? null
  const courses: CourseDetailsForMessage[] = []
  if (college) {
    const preferredCourseId = 'course_id' in college ? (college as { course_id?: string | null }).course_id ?? null : null
    const courseResult = preferredCourseId
      ? await db.query<{ name: string; specialization: string | null; tuition_fee_paise: string | null; hostel_fee_paise: string | null }>(
        `SELECT name, specialization, tuition_fee_paise, hostel_fee_paise
           FROM college_courses WHERE id = $1 AND college_id = $2 AND organization_id = $3`,
        [preferredCourseId, college.id, input.organizationId],
      )
      : await db.query<{ name: string; specialization: string | null; tuition_fee_paise: string | null; hostel_fee_paise: string | null }>(
        `SELECT name, specialization, tuition_fee_paise, hostel_fee_paise
           FROM college_courses WHERE college_id = $1 AND organization_id = $2 AND status = 'active'
          ORDER BY name, specialization LIMIT 3`,
        [college.id, input.organizationId],
      )
    for (const course of courseResult.rows) {
      courses.push({
        name: course.name,
        specialization: course.specialization,
        tuitionFeePaise: course.tuition_fee_paise === null ? null : Number(course.tuition_fee_paise),
        hostelFeePaise: course.hostel_fee_paise === null ? null : Number(course.hostel_fee_paise),
      })
    }
  }
  const body = buildCollegeDetailsMessage(
    template.body,
    college
      ? {
        name: college.name,
        city: college.city,
        placements: college.placements ?? {},
        hostelDetails: college.hostel_details,
      }
      : null,
    courses,
  )

  const consentRow = await db.query<{ status: string }>(
    `SELECT status FROM communication_consents WHERE student_id = $1 AND channel = 'whatsapp'`,
    [student.id],
  )
  const decision = canContact('whatsapp', {
    consent: student.consent,
    channelConsent: consentRow.rows[0]?.status as 'opted_in' | 'opted_out' | undefined,
    preferences: student.communication_preferences ?? {},
  })
  const payload = {
    templateName: template.provider_template_name ?? template.name,
    language: template.language,
    body,
    mediaUrl: template.media_url ?? undefined,
    trigger: 'interested_call',
    collegeId: college?.id ?? null,
  }
  if (!decision.allowed) {
    const suppressed = await db.query<{ id: string }>(
      `INSERT INTO whatsapp_messages (organization_id, student_id, campaign_id, template_id, to_phone,
         provider, status, error, payload)
       VALUES ($1,$2,$3,$4,$5,$6,'suppressed',$7,$8) RETURNING id`,
      [
        input.organizationId, student.id, input.campaignId ?? null, template.id, student.phone,
        'unavailable', `Blocked: ${decision.reason}`, JSON.stringify(payload),
      ],
    )
    return {
      queued: false,
      reason: 'blocked',
      consentReason: decision.reason,
      messageId: suppressed.rows[0].id,
      status: 'suppressed',
    }
  }
  const provider = tryGetWhatsAppProvider()
  if (!provider.provider) return { queued: false, reason: 'provider_unavailable' }
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO whatsapp_messages (organization_id, student_id, campaign_id, template_id, to_phone,
       provider, status, payload)
     VALUES ($1,$2,$3,$4,$5,$6,'queued',$7) RETURNING id`,
    [
      input.organizationId, student.id, input.campaignId ?? null, template.id, student.phone,
      provider.provider.name, JSON.stringify(payload),
    ],
  )
  return { queued: true, reason: 'queued', messageId: inserted.rows[0].id, status: 'queued' }
}
