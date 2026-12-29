import { inflateRawSync } from 'node:zlib'
import type { Pool } from 'pg'
import { normalizePhone } from './consent.js'
import { enqueueCrmSync } from './crmSync.js'

export class StudentImportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StudentImportError'
  }
}

// ---------- CSV parsing (RFC 4180 style) ----------

function detectDelimiter(text: string): string {
  const counts: Record<string, number> = { ',': 0, '\t': 0, ';': 0 }
  let inQuotes = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '"') {
      if (inQuotes && text[index + 1] === '"') index += 1
      else inQuotes = !inQuotes
      continue
    }
    if (!inQuotes && (char === '\n' || char === '\r')) break
    if (!inQuotes && char in counts) counts[char] += 1
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
}

export function parseDelimited(text: string, delimiter?: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '')
  const sep = delimiter ?? detectDelimiter(clean)
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false
  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index]
    if (inQuotes) {
      if (char === '"') {
        if (clean[index + 1] === '"') {
          cell += '"'
          index += 1
        } else {
          inQuotes = false
        }
      } else {
        cell += char
      }
      continue
    }
    if (char === '"' && cell.length === 0) {
      inQuotes = true
      continue
    }
    if (char === sep) {
      row.push(cell)
      cell = ''
      continue
    }
    if (char === '\r' || char === '\n') {
      if (char === '\r' && clean[index + 1] === '\n') index += 1
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      continue
    }
    cell += char
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((item) => item.some((value) => value.trim() !== ''))
}

// ---------- XLSX parsing (ZIP + SpreadsheetML) ----------

function decodeXml(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (match, code: string) => {
    switch (code) {
      case 'amp': return '&'
      case 'lt': return '<'
      case 'gt': return '>'
      case 'quot': return '"'
      case 'apos': return "'"
      default: {
        const point = code.startsWith('#x') ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10)
        return Number.isFinite(point) ? String.fromCodePoint(point) : match
      }
    }
  })
}

function readZipEntries(buffer: Buffer): Map<string, Buffer> {
  if (buffer.length < 22) throw new StudentImportError('The Excel file is empty or not a valid .xlsx archive.')
  const minEocd = Math.max(0, buffer.length - 65_557)
  let eocd = -1
  for (let index = buffer.length - 22; index >= minEocd; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      eocd = index
      break
    }
  }
  if (eocd < 0) throw new StudentImportError('The Excel file is not a valid .xlsx archive.')
  const totalEntries = buffer.readUInt16LE(eocd + 10)
  const centralSize = buffer.readUInt32LE(eocd + 12)
  const centralOffset = buffer.readUInt32LE(eocd + 16)
  if (totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new StudentImportError('ZIP64 Excel files are not supported. Re-save the workbook as a standard .xlsx file.')
  }
  if (totalEntries > 2000) throw new StudentImportError('The Excel workbook has too many internal parts.')
  const entries = new Map<string, Buffer>()
  let cursor = centralOffset
  let totalBytes = 0
  for (let count = 0; count < totalEntries; count += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new StudentImportError('The Excel file has a corrupt central directory.')
    }
    const flags = buffer.readUInt16LE(cursor + 8)
    const method = buffer.readUInt16LE(cursor + 10)
    const compressedSize = buffer.readUInt32LE(cursor + 20)
    const uncompressedSize = buffer.readUInt32LE(cursor + 24)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const extraLength = buffer.readUInt16LE(cursor + 30)
    const commentLength = buffer.readUInt16LE(cursor + 32)
    const localOffset = buffer.readUInt32LE(cursor + 42)
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8')
    cursor += 46 + nameLength + extraLength + commentLength
    if (flags & 0x1) throw new StudentImportError('Password-protected Excel files are not supported.')
    if (uncompressedSize > 30_000_000) throw new StudentImportError('A workbook part is too large to import.')
    totalBytes += uncompressedSize
    if (totalBytes > 60_000_000) throw new StudentImportError('The Excel workbook is too large to import.')
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new StudentImportError('The Excel file has a corrupt local header.')
    }
    const localName = buffer.readUInt16LE(localOffset + 26)
    const localExtra = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localName + localExtra
    const data = buffer.subarray(dataStart, dataStart + compressedSize)
    if (method === 0) entries.set(name, Buffer.from(data))
    else if (method === 8) {
      try {
        entries.set(name, inflateRawSync(data))
      } catch {
        throw new StudentImportError('The Excel file contains an unreadable compressed part.')
      }
    } else {
      throw new StudentImportError(`Unsupported Excel compression method (${method}).`)
    }
  }
  return entries
}

function parseSharedStrings(xml: string): string[] {
  const values: string[] = []
  const itemPattern = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g
  let item: RegExpExecArray | null
  while ((item = itemPattern.exec(xml)) !== null) {
    const body = item[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '')
    let text = ''
    const textPattern = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g
    let part: RegExpExecArray | null
    while ((part = textPattern.exec(body)) !== null) text += decodeXml(part[1])
    values.push(text)
  }
  return values
}

function columnIndexFromRef(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0]?.toUpperCase() ?? ''
  let index = 0
  for (const char of letters) index = index * 26 + (char.charCodeAt(0) - 64)
  return index - 1
}

function formatNumericCell(raw: string): string {
  const trimmed = raw.trim()
  if (/^-?\d+$/.test(trimmed)) return trimmed
  if (/^-?\d+\.0+$/.test(trimmed)) return trimmed.replace(/\.0+$/, '')
  if (/^-?\d+(\.\d+)?[eE][+-]?\d+$/.test(trimmed)) {
    const value = Number(trimmed)
    if (Number.isFinite(value) && Number.isInteger(value) && Math.abs(value) < 1e15) return String(value)
  }
  return trimmed
}

function parseSheetRows(xml: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = []
  const rowPattern = /<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g
  let rowMatch: RegExpExecArray | null
  while ((rowMatch = rowPattern.exec(xml)) !== null) {
    const cells: string[] = []
    const cellPattern = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
    let cellMatch: RegExpExecArray | null
    let fallbackColumn = 0
    while ((cellMatch = cellPattern.exec(rowMatch[1])) !== null) {
      const attrs = cellMatch[1]
      const body = cellMatch[2] ?? ''
      const ref = /\br="([A-Z]+\d+)"/i.exec(attrs)?.[1]
      const column = ref ? columnIndexFromRef(ref) : fallbackColumn
      fallbackColumn = column + 1
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? 'n'
      let value = ''
      if (type === 'inlineStr') {
        const textPattern = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g
        let part: RegExpExecArray | null
        while ((part = textPattern.exec(body)) !== null) value += decodeXml(part[1])
      } else {
        const raw = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? ''
        if (type === 's') value = sharedStrings[Number(raw)] ?? ''
        else if (type === 'b') value = raw === '1' ? 'TRUE' : raw === '0' ? 'FALSE' : ''
        else if (type === 'str' || type === 'e') value = decodeXml(raw)
        else value = formatNumericCell(raw)
      }
      while (cells.length < column) cells.push('')
      cells[column] = value
    }
    if (cells.some((value) => value.trim() !== '')) rows.push(cells)
  }
  return rows
}

export function parseXlsxRows(buffer: Buffer): string[][] {
  if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw new StudentImportError('The uploaded file is not a valid .xlsx workbook.')
  }
  const entries = readZipEntries(buffer)
  const sharedStrings = entries.get('xl/sharedStrings.xml')
    ? parseSharedStrings(entries.get('xl/sharedStrings.xml')!.toString('utf8'))
    : []
  let sheetName = 'xl/worksheets/sheet1.xml'
  const workbook = entries.get('xl/workbook.xml')?.toString('utf8')
  const rels = entries.get('xl/_rels/workbook.xml.rels')?.toString('utf8')
  if (workbook && rels) {
    const firstSheet = /<sheet\b[^>]*>/.exec(workbook)?.[0]
    const relationId = firstSheet ? /\br:id="([^"]+)"/.exec(firstSheet)?.[1] : undefined
    if (relationId) {
      const relPattern = /<Relationship\b[^>]*>/g
      let rel: RegExpExecArray | null
      while ((rel = relPattern.exec(rels)) !== null) {
        if (new RegExp(`\\bId="${relationId}"`).test(rel[0])) {
          const target = /\bTarget="([^"]+)"/.exec(rel[0])?.[1]
          if (target) {
            const normalized = target.replace(/^\/+/, '').replace(/^(\.\.\/)+/, '')
            sheetName = normalized.startsWith('xl/') ? normalized : `xl/${normalized}`
          }
          break
        }
      }
    }
  }
  const sheet = entries.get(sheetName) ?? entries.get('xl/worksheets/sheet1.xml')
  if (!sheet) throw new StudentImportError('The Excel workbook does not contain a readable first worksheet.')
  const rows = parseSheetRows(sheet.toString('utf8'), sharedStrings)
  if (rows.length === 0) throw new StudentImportError('The worksheet has no rows to import.')
  return rows
}

// ---------- Row mapping and validation ----------

const STATUS_VALUES = ['New', 'Eligible', 'Contacted', 'Interested', 'Callback requested', 'Not interested', 'Opted out', 'Unresolved', 'Admitted'] as const
const STATUS_LOOKUP = new Map(STATUS_VALUES.map((value) => [value.toLowerCase().replace(/[^a-z]/g, ''), value]))

const HEADER_ALIASES: Record<string, string[]> = {
  fullName: ['fullname', 'name', 'studentname', 'student', 'leadname', 'candidatename'],
  phone: ['phone', 'phonenumber', 'mobile', 'mobilenumber', 'contact', 'contactnumber', 'whatsapp', 'whatsappnumber'],
  email: ['email', 'emailaddress', 'mail'],
  city: ['city', 'town'],
  parentName: ['parentname', 'parent', 'guardianname'],
  parentPhone: ['parentphone', 'parentmobile', 'guardianphone'],
  preferredCourse: ['preferredcourse', 'course', 'coursepreference', 'interestedcourse'],
  preferredSpecialization: ['preferredspecialization', 'specialization', 'branch'],
  preferredLanguage: ['preferredlanguage', 'language'],
  qualification: ['qualification', 'currentqualification'],
  intermediateGroup: ['intermediategroup', 'group'],
  interests: ['interests', 'notes'],
  admissionYear: ['admissionyear', 'year'],
  source: ['source', 'leadsource'],
  status: ['status', 'leadstatus'],
  consent: ['consent', 'consented', 'whatsappconsent'],
  priority: ['priority'],
  location: ['location'],
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

export interface ParsedStudentRow {
  rowNumber: number
  fullName: string
  phone: string
  normalizedPhone: string
  email: string | null
  city: string | null
  parentName: string | null
  parentPhone: string | null
  preferredCourse: string | null
  preferredSpecialization: string | null
  preferredLanguage: string | null
  qualification: string | null
  intermediateGroup: string | null
  interests: string | null
  admissionYear: number | null
  source: string | null
  status: (typeof STATUS_VALUES)[number]
  consent: boolean
  priority: number
  location: string | null
}

export interface ImportRowIssue {
  rowNumber: number
  fullName?: string
  phone?: string
  message: string
}

export function mapStudentRows(rows: string[][]): {
  totalRows: number
  records: ParsedStudentRow[]
  issues: ImportRowIssue[]
} {
  if (rows.length === 0) throw new StudentImportError('The import file has no rows.')
  const header = rows[0].map(normalizeHeader)
  const columnFor = new Map<string, number>()
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const index = header.findIndex((item) => aliases.includes(item))
    if (index >= 0) columnFor.set(field, index)
  }
  if (!columnFor.has('fullName') || !columnFor.has('phone')) {
    throw new StudentImportError('The file needs a header row with at least Full name and Phone columns.')
  }
  const dataRows = rows.slice(1).filter((row) => row.some((value) => value.trim() !== ''))
  const records: ParsedStudentRow[] = []
  const issues: ImportRowIssue[] = []

  dataRows.forEach((row, index) => {
    const rowNumber = index + 2
    const cell = (field: string): string => {
      const column = columnFor.get(field)
      return column === undefined ? '' : (row[column] ?? '').trim()
    }
    const fullName = cell('fullName')
    const phone = cell('phone')
    const fail = (message: string) => issues.push({ rowNumber, fullName: fullName || undefined, phone: phone || undefined, message })

    if (fullName.length < 2 || fullName.length > 200) return fail('Full name must be between 2 and 200 characters.')
    const phoneDigits = phone.replace(/[^0-9]/g, '')
    if (phone.length < 6 || phone.length > 40 || phoneDigits.length < 7) return fail('Phone number is missing or invalid.')
    const email = cell('email')
    if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return fail('Email address is invalid.')

    const rawStatus = cell('status')
    const status = rawStatus
      ? STATUS_LOOKUP.get(rawStatus.toLowerCase().replace(/[^a-z]/g, '')) ?? null
      : 'New'
    if (!status) return fail(`Unknown status "${rawStatus}".`)

    const rawConsent = cell('consent').toLowerCase()
    let consent = false
    if (rawConsent) {
      if (['yes', 'true', '1', 'y', 'consented', 'optedin', 'opted in'].includes(rawConsent)) consent = true
      else if (['no', 'false', '0', 'n', 'not consented', 'optedout', 'opted out'].includes(rawConsent)) consent = false
      else return fail('Consent must be yes/no or true/false.')
    }

    const rawYear = cell('admissionYear')
    let admissionYear: number | null = null
    if (rawYear) {
      const year = Number(rawYear)
      if (!Number.isInteger(year) || year < 2000 || year > 2100) return fail('Admission year must be between 2000 and 2100.')
      admissionYear = year
    }
    const rawPriority = cell('priority')
    let priority = 0
    if (rawPriority) {
      const value = Number(rawPriority)
      if (!Number.isInteger(value) || value < 0 || value > 100) return fail('Priority must be an integer between 0 and 100.')
      priority = value
    }
    const source = cell('source')
    if (source.length > 120) return fail('Source must be at most 120 characters.')
    const checkLength = (label: string, value: string, max: number): boolean => {
      if (value.length > max) {
        fail(`${label} must be at most ${max} characters.`)
        return false
      }
      return true
    }
    if (!checkLength('City', cell('city'), 120)
      || !checkLength('Parent name', cell('parentName'), 200)
      || !checkLength('Parent phone', cell('parentPhone'), 40)
      || !checkLength('Preferred course', cell('preferredCourse'), 200)
      || !checkLength('Preferred specialization', cell('preferredSpecialization'), 200)
      || !checkLength('Preferred language', cell('preferredLanguage'), 40)
      || !checkLength('Qualification', cell('qualification'), 200)
      || !checkLength('Intermediate group', cell('intermediateGroup'), 200)
      || !checkLength('Interests', cell('interests'), 2000)
      || !checkLength('Location', cell('location'), 200)) {
      return
    }

    const normalizedPhone = normalizePhone(phone)
    if (normalizedPhone.length < 7) return fail('Phone number is missing or invalid.')

    records.push({
      rowNumber,
      fullName,
      phone,
      normalizedPhone,
      email: email || null,
      city: cell('city') || null,
      parentName: cell('parentName') || null,
      parentPhone: cell('parentPhone') || null,
      preferredCourse: cell('preferredCourse') || null,
      preferredSpecialization: cell('preferredSpecialization') || null,
      preferredLanguage: cell('preferredLanguage') || null,
      qualification: cell('qualification') || null,
      intermediateGroup: cell('intermediateGroup') || null,
      interests: cell('interests') || null,
      admissionYear,
      source: source || null,
      status: status as (typeof STATUS_VALUES)[number],
      consent,
      priority,
      location: cell('location') || null,
    })
  })

  return { totalRows: dataRows.length, records, issues }
}

// ---------- Import execution ----------

export interface StudentImportJob {
  id: string
  organizationId: string
  fileName: string | null
  format: 'csv' | 'xlsx'
  totalRows: number
  createdRows: number
  duplicateRows: number
  errorRows: number
  status: 'processing' | 'completed' | 'failed'
  result: Record<string, unknown>
  createdBy: string | null
  createdAt: string
}

interface JobDbRow {
  id: string
  organization_id: string
  file_name: string | null
  format: 'csv' | 'xlsx'
  total_rows: number
  created_rows: number
  duplicate_rows: number
  error_rows: number
  status: StudentImportJob['status']
  result: Record<string, unknown>
  created_by: string | null
  created_at: string
}

function mapJob(row: JobDbRow): StudentImportJob {
  return {
    id: row.id,
    organizationId: row.organization_id,
    fileName: row.file_name,
    format: row.format,
    totalRows: row.total_rows,
    createdRows: row.created_rows,
    duplicateRows: row.duplicate_rows,
    errorRows: row.error_rows,
    status: row.status,
    result: row.result ?? {},
    createdBy: row.created_by,
    createdAt: row.created_at,
  }
}

const MAX_IMPORT_ROWS = 5000
const MAX_ISSUES_RETURNED = 200

export function parseImportContent(format: 'csv' | 'xlsx', content: string): {
  totalRows: number
  records: ParsedStudentRow[]
  issues: ImportRowIssue[]
} {
  let rows: string[][]
  if (format === 'xlsx') {
    const base64 = content.replace(/\s+/g, '')
    if (!base64) throw new StudentImportError('The Excel file content is empty.')
    let buffer: Buffer
    try {
      buffer = Buffer.from(base64, 'base64')
    } catch {
      throw new StudentImportError('The Excel file content is not valid base64.')
    }
    rows = parseXlsxRows(buffer)
  } else {
    if (!content.trim()) throw new StudentImportError('The CSV file content is empty.')
    rows = parseDelimited(content)
  }
  const mapped = mapStudentRows(rows)
  if (mapped.totalRows > MAX_IMPORT_ROWS) {
    throw new StudentImportError(`Imports are limited to ${MAX_IMPORT_ROWS} rows per file.`)
  }
  return mapped
}

export async function importStudentsFromFile(
  db: Pool,
  input: {
    organizationId: string
    actorId: string
    fileName?: string | null
    format: 'csv' | 'xlsx'
    content: string
  },
): Promise<StudentImportJob> {
  const fileName = input.fileName?.trim().slice(0, 300) || null
  let parsed: ReturnType<typeof parseImportContent>
  try {
    parsed = parseImportContent(input.format, input.content)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The import file could not be read.'
    try {
      await db.query(
        `INSERT INTO student_import_jobs (organization_id, file_name, format, status, result, created_by)
         VALUES ($1,$2,$3,'failed',$4,$5)`,
        [input.organizationId, fileName, input.format, JSON.stringify({ error: message }), input.actorId],
      )
    } catch {
      // Returning the parse error is still useful if the audit insert fails.
    }
    throw new StudentImportError(message)
  }

  const inserted = await db.query<JobDbRow>(
    `INSERT INTO student_import_jobs (organization_id, file_name, format, total_rows, status, created_by)
     VALUES ($1,$2,$3,$4,'processing',$5)
     RETURNING *`,
    [input.organizationId, fileName, input.format, parsed.totalRows, input.actorId],
  )
  const jobId = inserted.rows[0].id
  const duplicates: Array<{ rowNumber: number; fullName?: string; phone?: string; existingId?: string; message: string }> = []
  const errors: ImportRowIssue[] = [...parsed.issues]
  let created = 0
  let duplicateCount = 0
  const createdIds: string[] = []

  const phones = Array.from(new Set(parsed.records.map((record) => record.normalizedPhone)))
  const existingByPhone = new Map<string, string>()
  if (phones.length > 0) {
    const existing = await db.query<{ id: string; normalized_phone: string }>(
      `SELECT id, normalized_phone FROM students
        WHERE organization_id = $1 AND deleted_at IS NULL AND normalized_phone = ANY($2::text[])`,
      [input.organizationId, phones],
    )
    for (const row of existing.rows) existingByPhone.set(row.normalized_phone, row.id)
  }
  const seenInFile = new Set<string>()
  const defaultSource = fileName ? `import:${fileName}`.slice(0, 120) : 'import'

  for (const record of parsed.records) {
    if (seenInFile.has(record.normalizedPhone)) {
      duplicateCount += 1
      duplicates.push({
        rowNumber: record.rowNumber, fullName: record.fullName, phone: record.phone,
        message: 'Duplicate phone number in the same file.',
      })
      continue
    }
    seenInFile.add(record.normalizedPhone)
    const existingId = existingByPhone.get(record.normalizedPhone)
    if (existingId) {
      duplicateCount += 1
      duplicates.push({
        rowNumber: record.rowNumber, fullName: record.fullName, phone: record.phone,
        existingId, message: 'A student with this phone number already exists.',
      })
      continue
    }
    try {
      const row = await db.query<{ id: string }>(
        `INSERT INTO students (organization_id, full_name, phone, email, city, location, qualification,
           intermediate_group, preferred_course, preferred_specialization, preferred_language, interests,
           admission_year, source, status, consent, consent_source, priority, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
         RETURNING id`,
        [
          input.organizationId, record.fullName, record.phone, record.email, record.city, record.location,
          record.qualification, record.intermediateGroup, record.preferredCourse, record.preferredSpecialization,
          record.preferredLanguage, record.interests, record.admissionYear, record.source ?? defaultSource,
          record.status, record.consent, record.consent ? 'import' : null, record.priority, input.actorId,
        ],
      )
      createdIds.push(row.rows[0].id)
      existingByPhone.set(record.normalizedPhone, row.rows[0].id)
      created += 1
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        duplicateCount += 1
        duplicates.push({
          rowNumber: record.rowNumber, fullName: record.fullName, phone: record.phone,
          message: 'A student with this phone number already exists.',
        })
      } else {
        errors.push({
          rowNumber: record.rowNumber, fullName: record.fullName, phone: record.phone,
          message: 'The row could not be saved. Check the values and try again.',
        })
      }
    }
  }

  const result = {
    duplicates: duplicates.slice(0, MAX_ISSUES_RETURNED),
    errors: errors.slice(0, MAX_ISSUES_RETURNED),
    duplicatesTruncated: duplicates.length > MAX_ISSUES_RETURNED,
    errorsTruncated: errors.length > MAX_ISSUES_RETURNED,
  }
  const updated = await db.query<JobDbRow>(
    `UPDATE student_import_jobs SET created_rows = $2, duplicate_rows = $3, error_rows = $4,
       status = 'completed', result = $5 WHERE id = $1 RETURNING *`,
    [jobId, created, duplicateCount, errors.length, JSON.stringify(result)],
  )
  if (createdIds.length > 0) {
    try {
      await enqueueCrmSync(db, input.organizationId, createdIds)
    } catch {
      // Import succeeds even when CRM queueing is unavailable.
    }
  }
  return mapJob(updated.rows[0])
}

export async function listImportJobs(
  db: Pool,
  input: { organizationId: string; limit: number; offset: number },
): Promise<StudentImportJob[]> {
  const result = await db.query<JobDbRow>(
    `SELECT id, organization_id, file_name, format, total_rows, created_rows, duplicate_rows,
            error_rows, status, result, created_by, created_at
       FROM student_import_jobs
      WHERE organization_id = $1
      ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
    [input.organizationId, input.limit, input.offset],
  )
  return result.rows.map(mapJob)
}
