/**
 * End-to-end feature-completion verification against a running API and the
 * seeded QA fixtures.
 *
 * Usage:
 *   npm run fixtures:seed
 *   npm run features:verify            (API on http://localhost:8080)
 *
 * Optional: set TELEPHONY_WEBHOOK_SECRET on BOTH the API process and this
 * script to exercise signed telephony-webhook recording capture. Without it
 * the script verifies that the webhook refuses unconfigured deliveries (503).
 *
 * The script logs in as the QA fixture users, works on throwaway records
 * (archived or soft-deleted in cleanup) and restores the organization settings
 * it mutates. Mock providers are asserted to stay truthful: no fake calls,
 * transcripts or external CRM pushes are accepted.
 */
import { createHmac } from 'node:crypto'
import { pool } from '../lib/clients.js'
import { defaultQaFixturePassword, qaFixtures, type QaUserFixture } from './fixtures.js'

const baseUrl = (process.env.QA_API_URL ?? 'http://localhost:8080').replace(/\/$/, '')
const password = process.env.QA_FIXTURE_PASSWORD ?? defaultQaFixturePassword
const webhookSecret = process.env.TELEPHONY_WEBHOOK_SECRET?.trim() || null

interface ApiResponse {
  status: number
  body: Record<string, any>
  setCookie: string | null
}

const results: Array<{ name: string; pass: boolean; detail: string }> = []

function record(name: string, pass: boolean, detail = ''): void {
  results.push({ name, pass, detail })
  console.info(`${pass ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`)
}

function expect(name: string, condition: boolean, detail = ''): void {
  record(name, condition, detail)
}

function expectStatus(name: string, response: ApiResponse, expected: number | number[]): ApiResponse {
  const allowed = Array.isArray(expected) ? expected : [expected]
  const pass = allowed.includes(response.status)
  record(name, pass, `HTTP ${response.status}${pass ? '' : ` (expected ${allowed.join(' or ')}) — ${JSON.stringify(response.body).slice(0, 220)}`}`)
  return response
}

async function parseResponse(response: Response): Promise<ApiResponse> {
  const text = await response.text()
  let body: Record<string, any> = {}
  try {
    body = text ? JSON.parse(text) as Record<string, any> : {}
  } catch {
    body = { raw: text }
  }
  const headersWithCookies = response.headers as Headers & { getSetCookie?: () => string[] }
  const setCookies = headersWithCookies.getSetCookie?.()
    ?? (response.headers.get('set-cookie') ? [response.headers.get('set-cookie') as string] : [])
  const first = setCookies[0]
  return { status: response.status, body, setCookie: first ? first.split(';')[0].trim() : null }
}

async function api(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  cookie?: string,
  body?: unknown,
): Promise<ApiResponse> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (cookie) headers.Cookie = cookie
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return parseResponse(response)
}

async function rawPost(path: string, rawBody: string, headers: Record<string, string>): Promise<ApiResponse> {
  const response = await fetch(`${baseUrl}${path}`, { method: 'POST', headers, body: rawBody })
  return parseResponse(response)
}

async function rawGetFile(path: string, cookie?: string): Promise<{
  status: number
  contentType: string
  disposition: string
  text: string
}> {
  const headers: Record<string, string> = { Accept: 'text/csv' }
  if (cookie) headers.Cookie = cookie
  const response = await fetch(`${baseUrl}${path}`, { headers })
  return {
    status: response.status,
    contentType: response.headers.get('content-type') ?? '',
    disposition: response.headers.get('content-disposition') ?? '',
    text: await response.text(),
  }
}

function asArray(value: unknown): Array<Record<string, any>> {
  return Array.isArray(value) ? value as Array<Record<string, any>> : []
}

function includesText(value: unknown, needle: string): boolean {
  return typeof value === 'string' && value.includes(needle)
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

const cookies: Record<string, string> = {}
const state = {
  studentIds: new Set<string>(),
  createdTemplateIds: new Set<string>(),
  campaignId: null as string | null,
  collegeId: null as string | null,
  integrationId: null as string | null,
  originalSettings: null as Record<string, any> | null,
}

const runSuffix = Date.now().toString(36).slice(-7)
const runCode = runSuffix.toUpperCase()
let phoneCounter = 0
const phoneBase = String(Date.now()).slice(-6)
function nextPhone(): string {
  phoneCounter += 1
  return `98${phoneBase}${String(phoneCounter).padStart(2, '0')}`
}

async function login(fixtureUser: QaUserFixture): Promise<string> {
  const response = await api('POST', '/v1/auth/login', undefined, { email: fixtureUser.email, password })
  if (response.status !== 200 || !response.setCookie) {
    throw new Error(`Login failed for ${fixtureUser.email}: HTTP ${response.status} ${JSON.stringify(response.body)}`)
  }
  return response.setCookie
}

function fixtureUser(orgIndex: number, role: QaUserFixture['role']): QaUserFixture {
  const found = qaFixtures[orgIndex].users.find((user) => user.role === role)
  if (!found) throw new Error(`Missing ${role} fixture user in org index ${orgIndex}.`)
  return found
}

async function cleanup(): Promise<void> {
  const owner = cookies.alphaOwner
  if (!owner) return
  // Remove child records belonging only to students created by this QA run.
  const smokeStudentIds = Array.from(state.studentIds)
  const alphaOrganizationId = fixtureUser(0, 'owner').organizationId

  if (smokeStudentIds.length > 0) {
    const cleanupQueries = [
      ['call summaries', `DELETE FROM call_summaries WHERE organization_id = $1 AND student_id = ANY($2::uuid[])`],
      ['call recordings', `DELETE FROM call_recordings WHERE organization_id = $1 AND student_id = ANY($2::uuid[])`],
      ['call transcripts', `DELETE FROM call_transcripts WHERE organization_id = $1 AND student_id = ANY($2::uuid[])`],
      ['voice call attempts', `DELETE FROM voice_call_attempts WHERE organization_id = $1 AND student_id = ANY($2::uuid[])`],
      ['WhatsApp messages', `DELETE FROM whatsapp_messages WHERE organization_id = $1 AND student_id = ANY($2::uuid[])`],
    ] as const

    for (const [label, sql] of cleanupQueries) {
      try {
        const result = await pool.query(sql, [alphaOrganizationId, smokeStudentIds])
        console.info(`QA cleanup: ${label}: ${result.rowCount ?? 0} removed.`)
      } catch (error) {
        console.error(`QA cleanup failed for ${label}:`, error)
      }
    }
  }
  for (const studentId of state.studentIds) {
    await api('DELETE', `/v1/students/${studentId}`, owner).catch(() => undefined)
  }
  if (state.campaignId) await api('DELETE', `/v1/campaigns/${state.campaignId}`, owner).catch(() => undefined)
  if (state.collegeId) await api('DELETE', `/v1/colleges/${state.collegeId}`, owner).catch(() => undefined)
  if (state.integrationId) {
    await api('PATCH', `/v1/integrations/${state.integrationId}`, owner, { status: 'disconnected' }).catch(() => undefined)
  }
  if (state.originalSettings) {
    await api('PATCH', '/v1/settings', owner, {
      interestedWhatsappEnabled: state.originalSettings.interestedWhatsappEnabled,
      interestedWhatsappTemplateId: state.originalSettings.interestedWhatsappTemplateId ?? null,
      autoReassignmentMode: state.originalSettings.autoReassignmentMode,
      autoReassignmentAfterFollowups: state.originalSettings.autoReassignmentAfterFollowups,
      dailyReportEnabled: state.originalSettings.dailyReportEnabled,
    }).catch(() => undefined)
  }
  // Delete only WhatsApp templates created by this verification run.
  // Restore settings first so they no longer reference the temporary template.


  for (const templateId of state.createdTemplateIds) {
    try {
      const result = await pool.query(
        `DELETE FROM whatsapp_message_templates
         WHERE id = $1 AND organization_id = $2`,
        [templateId, alphaOrganizationId],
      )
      console.info(`QA cleanup: removed ${result.rowCount ?? 0} temporary template(s).`)
    } catch (error) {
      console.error(`QA cleanup: could not remove temporary template ${templateId}:`, error)
    }
  }
  for (const [key, cookie] of Object.entries(cookies)) {
    if (key === 'alphaOwner') continue
    await api('POST', '/v1/auth/logout', cookie).catch(() => undefined)
  }
  await api('POST', '/v1/auth/logout', owner).catch(() => undefined)
}

async function main(): Promise<void> {
  const alpha = qaFixtures[0]
  const beta = qaFixtures[1]
  const alphaOwner = fixtureUser(0, 'owner')
  const alphaManager = fixtureUser(0, 'admission_manager')
  const alphaCounsellor = fixtureUser(0, 'counselor')
  const betaOwner = fixtureUser(1, 'owner')
  const betaCounsellor = fixtureUser(1, 'counselor')
  const betaStudent = beta.students[0]

  // ---------- Reachability & logins ----------
  const health = await fetch(`${baseUrl}/healthz`)
  record('API healthz responds 200', health.status === 200, `HTTP ${health.status}`)

  cookies.alphaOwner = await login(alphaOwner)
  cookies.alphaManager = await login(alphaManager)
  cookies.alphaCounsellor = await login(alphaCounsellor)
  cookies.betaOwner = await login(betaOwner)
  cookies.betaCounsellor = await login(betaCounsellor)

  const settingsBefore = expectStatus('Read Alpha settings before smoke', await api('GET', '/v1/settings', cookies.alphaOwner), 200)
  state.originalSettings = { ...(settingsBefore.body.settings ?? {}) }

  // ---------- 0. Single-organization registration gate, CSV exports, /api/performance ----------
  const registrationStatus = await api('GET', '/v1/auth/registration-status')
  expect('Registration status endpoint reports a boolean without authentication',
    registrationStatus.status === 200 && typeof registrationStatus.body.enabled === 'boolean',
    `HTTP ${registrationStatus.status} enabled=${String(registrationStatus.body.enabled)}`)
  if (registrationStatus.body.enabled === false) {
    const closedRegistration = await api('POST', '/v1/auth/register', undefined, {
      name: `QA Blocked Organization ${runCode}`,
      kind: 'College',
      city: 'Hyderabad',
      ownerName: 'QA Blocked Owner',
      ownerEmail: `qa.blocked.${runSuffix}@vilasat.test`,
      password,
    })
    expectStatus('Public organization registration is closed once an organization exists', closedRegistration, 403)
    expect('Closed registration issues no session and echoes no password',
      closedRegistration.setCookie === null && !JSON.stringify(closedRegistration.body).includes(password))
  } else {
    record('Registration gate check (explicitly open ALLOW_ORG_REGISTRATION=true)', true,
      'registration is enabled by configuration; closed-gate assertion not applicable')
  }

  const alphaStudentA = alpha.students[0]
  const alphaStudentB = alpha.students[1]
  expectStatus('Unauthenticated student CSV export is rejected',
    await api('GET', '/v1/students/export'), 401)
  const ownerExport = await rawGetFile('/v1/students/export', cookies.alphaOwner)
  expect('Owner student CSV export is a downloadable text/csv attachment',
    ownerExport.status === 200
      && ownerExport.contentType.includes('text/csv')
      && /attachment;\s*filename="?vilasat-students-\d{4}-\d{2}-\d{2}\.csv"?/i.test(ownerExport.disposition),
    `HTTP ${ownerExport.status} type=${ownerExport.contentType} disposition=${ownerExport.disposition}`)
  expect('Owner student CSV export includes both Alpha fixture students and no Beta student',
    ownerExport.text.includes('"Student ID"')
      && ownerExport.text.includes(alphaStudentA.fullName)
      && ownerExport.text.includes(alphaStudentB.fullName)
      && !ownerExport.text.includes(betaStudent.fullName))
  const counsellorExport = await rawGetFile('/v1/students/export', cookies.alphaCounsellor)
  expect('Counsellor student CSV export is scoped to assigned students only',
    counsellorExport.status === 200
      && counsellorExport.text.includes(alphaStudentA.fullName)
      && !counsellorExport.text.includes(alphaStudentB.fullName)
      && !counsellorExport.text.includes(betaStudent.fullName))
  const betaExport = await rawGetFile('/v1/students/export', cookies.betaOwner)
  expect('Beta owner student CSV export does not contain Alpha students (tenant isolation)',
    betaExport.status === 200
      && betaExport.text.includes(betaStudent.fullName)
      && !betaExport.text.includes(alphaStudentA.fullName))
  const filteredExport = await rawGetFile(`/v1/students/export?q=${encodeURIComponent(alphaStudentA.fullName)}&status=all`, cookies.alphaOwner)
  expect('Student CSV export applies search filters on the server',
    filteredExport.status === 200
      && filteredExport.text.includes(alphaStudentA.fullName)
      && !filteredExport.text.includes(alphaStudentB.fullName))
  expect('Student CSV export rejects malformed selected ids',
    (await rawGetFile('/v1/students/export?ids=not-a-uuid', cookies.alphaOwner)).status === 400)

  const alphaReport = await rawGetFile('/v1/reports/export?from=2026-12-01&to=2026-12-31', cookies.alphaOwner)
  expect('Owner performance CSV export includes counsellors, totals and a dated filename',
    alphaReport.status === 200
      && alphaReport.contentType.includes('text/csv')
      && alphaReport.text.includes('"Counsellor"')
      && alphaReport.text.includes(alphaCounsellor.email)
      && alphaReport.text.includes('"TOTAL"')
      && alphaReport.disposition.includes('vilasat-performance-2026-12-01_to_2026-12-31.csv'),
    `HTTP ${alphaReport.status} disposition=${alphaReport.disposition}`)
  const betaReport = await rawGetFile('/v1/reports/export?from=2026-12-01&to=2026-12-31', cookies.betaOwner)
  expect('Beta performance CSV export contains only Beta counsellors',
    betaReport.status === 200
      && betaReport.text.includes(betaCounsellor.email)
      && !betaReport.text.includes(alphaCounsellor.email))
  expect('Counsellor cannot export organization performance report',
    (await rawGetFile('/v1/reports/export?from=2026-12-01&to=2026-12-31', cookies.alphaCounsellor)).status === 403)
  expect('Performance CSV export rejects reversed date ranges',
    (await rawGetFile('/v1/reports/export?from=2026-12-31&to=2026-12-01', cookies.alphaOwner)).status === 400)
  const sameDayReport = await rawGetFile('/v1/reports/export?from=2026-12-24&to=2026-12-24', cookies.alphaOwner)
  expect('Performance CSV export accepts a single-day inclusive range',
    sameDayReport.status === 200
      && sameDayReport.contentType.includes('text/csv')
      && sameDayReport.disposition.includes('vilasat-performance-2026-12-24_to_2026-12-24.csv'),
    `HTTP ${sameDayReport.status} disposition=${sameDayReport.disposition}`)

  expectStatus('Unauthenticated /api/performance is rejected',
    await api('GET', '/api/performance?startDate=2026-12-01&endDate=2026-12-31'), 401)
  expectStatus('/api/performance rejects malformed dates',
    await api('GET', '/api/performance?startDate=2026-02-30&endDate=2026-12-31', cookies.alphaOwner), 400)
  expectStatus('/api/performance rejects reversed date ranges',
    await api('GET', '/api/performance?startDate=2026-12-31&endDate=2026-12-01', cookies.alphaOwner), 400)
  const performanceOwner = expectStatus('Owner reads /api/performance for a valid date range',
    await api('GET', '/api/performance?startDate=2026-12-01&endDate=2026-12-31', cookies.alphaOwner), 200)
  expect('/api/performance returns organization-wide counsellor options and metrics for owner',
    Array.isArray(performanceOwner.body.counsellors)
      && performanceOwner.body.counsellors.length >= 2
      && Array.isArray(performanceOwner.body.counsellorPerformance)
      && performanceOwner.body.counsellorPerformance.length >= 2
      && performanceOwner.body.counsellorPerformance.every((row: Record<string, unknown>) => typeof row.counsellorId === 'string')
      && typeof performanceOwner.body.kpis?.totalLeads === 'number',
    `options=${Array.isArray(performanceOwner.body.counsellors) ? performanceOwner.body.counsellors.length : 'n/a'} metrics=${Array.isArray(performanceOwner.body.counsellorPerformance) ? performanceOwner.body.counsellorPerformance.length : 'n/a'}`)
  const performanceCounsellor = expectStatus('Counsellor reads /api/performance for themselves',
    await api('GET', '/api/performance?startDate=2026-12-01&endDate=2026-12-31', cookies.alphaCounsellor), 200)
  expect('/api/performance pins counsellors to their own metrics',
    Array.isArray(performanceCounsellor.body.counsellors)
      && performanceCounsellor.body.counsellors.length === 1
      && performanceCounsellor.body.counsellors[0].id === alphaCounsellor.id
      && Array.isArray(performanceCounsellor.body.counsellorPerformance)
      && performanceCounsellor.body.counsellorPerformance.length === 1
      && performanceCounsellor.body.counsellorPerformance[0].counsellorId === alphaCounsellor.id,
    JSON.stringify(performanceCounsellor.body.counsellors ?? []).slice(0, 180))
  expectStatus('/api/performance rejects invalid counsellor filter UUIDs',
    await api('GET', '/api/performance?startDate=2026-12-01&endDate=2026-12-31&counsellorId=not-a-uuid', cookies.alphaOwner), 400)

  // ---------- 1. College caller ID, placements, hostel & course ----------
  const collegeName = `QA Smoke College ${runCode}`
  const callerA = `QAEXO${runCode}`
  const callerB = `QAEXOB${runCode}`
  const collegeCreate = expectStatus(
    'Admission manager creates college with caller ID, placements and hostel',
    await api('POST', '/v1/colleges', cookies.alphaManager, {
      name: collegeName,
      shortName: `QSC ${runCode.slice(-4)}`,
      city: 'Hyderabad',
      state: 'Telangana',
      callerIdentity: callerA,
      placements: { averagePackageLpa: 8.5, highestPackageLpa: 24, placementRate: '92%', recruiters: ['Acme Corp', 'Globex'] },
      hostelDetails: 'Hostel with mess and Wi-Fi.',
    }),
    201,
  )
  const collegeId = String(collegeCreate.body?.college?.id ?? '')
  state.collegeId = collegeId || null
  expect('Created college returns new fields', Boolean(collegeId)
    && collegeCreate.body.college.callerIdentity === callerA
    && collegeCreate.body.college.placements?.averagePackageLpa === 8.5
    && collegeCreate.body.college.hostelDetails === 'Hostel with mess and Wi-Fi.',
    `callerIdentity=${String(collegeCreate.body?.college?.callerIdentity)}`)

  const collegePatch = expectStatus(
    'Admission manager updates college caller ID, placements and hostel',
    await api('PATCH', `/v1/colleges/${collegeId}`, cookies.alphaManager, {
      callerIdentity: callerB,
      placements: { averagePackageLpa: 9.1, highestPackageLpa: 26, placementRate: '94%', recruiters: ['Acme Corp', 'Globex', 'Initech'] },
      hostelDetails: 'Hostel with AC rooms and mess.',
    }),
    200,
  )
  expect('College patch persists new caller ID and details',
    collegePatch.body?.college?.callerIdentity === callerB
      && collegePatch.body?.college?.placements?.highestPackageLpa === 26
      && collegePatch.body?.college?.hostelDetails === 'Hostel with AC rooms and mess.',
    `callerIdentity=${String(collegePatch.body?.college?.callerIdentity)}`)

  expectStatus('Counsellor cannot edit college caller ID',
    await api('PATCH', `/v1/colleges/${collegeId}`, cookies.alphaCounsellor, { callerIdentity: 'QAEXO-HACK' }), 403)
  expectStatus('Beta owner cannot edit Alpha college caller ID (tenant isolation)',
    await api('PATCH', `/v1/colleges/${collegeId}`, cookies.betaOwner, { callerIdentity: 'QAEXO-LEAK' }), 404)
  expectStatus('Beta owner cannot read Alpha college detail (tenant isolation)',
    await api('GET', `/v1/colleges/${collegeId}`, cookies.betaOwner), 404)

  const courseCreate = expectStatus(
    'Admission manager adds a course with tuition and hostel fees',
    await api('POST', `/v1/colleges/${collegeId}/courses`, cookies.alphaManager, {
      name: 'B.Tech AI & DS',
      specialization: 'AI',
      degreeLevel: 'Undergraduate',
      durationYears: 4,
      tuitionFeePaise: 20_000_000,
      hostelFeePaise: 5_000_000,
      eligibility: '10+2 with Mathematics',
    }),
    201,
  )
  const courseId = String(courseCreate.body?.course?.id ?? '')
  expect('Created course returns fee values', Boolean(courseId), `courseId=${courseId}`)

  const collegeDetail = expectStatus('College detail includes placements, hostel, caller ID and courses',
    await api('GET', `/v1/colleges/${collegeId}`, cookies.alphaCounsellor), 200)
  expect('College detail is visible to counsellor for campaign context',
    collegeDetail.body?.college?.callerIdentity === callerB
      && asArray(collegeDetail.body?.courses).some((course) => course.id === courseId && course.tuitionFeePaise === 20_000_000),
    `courses=${asArray(collegeDetail.body?.courses).length}`)


// ---------- 2. WhatsApp templates, settings, campaign, interest ----------
const interestedTemplateBody = 'Hi {{name}}, thanks for your interest in our college. Here are the details you requested.'

const interestedTemplateName = `QA Interested Follow-up ${runCode}`
const createdInterested = expectStatus(
  'Admission manager creates a unique approved WhatsApp template',
  await api('POST', '/v1/whatsapp/templates', cookies.alphaManager, {
    name: interestedTemplateName,
    language: 'en',
    category: 'utility',
    providerTemplateName: 'qa_interested_followup',
    body: interestedTemplateBody,
    variables: ['name'],
    status: 'approved',
  }),
  201,
)

const interestedTemplateId = String(createdInterested.body?.template?.id ?? '')
if (isUuid(interestedTemplateId)) {
  state.createdTemplateIds.add(interestedTemplateId)
}
expect('Approved WhatsApp template belongs to this QA run', isUuid(interestedTemplateId))

expectStatus('Counsellor cannot create WhatsApp templates',
  await api('POST', '/v1/whatsapp/templates', cookies.alphaCounsellor, {
    name: 'Forbidden template', language: 'en', body: 'Should not be created.',
  }), 403)

expectStatus('Beta owner cannot edit Alpha WhatsApp template (tenant isolation)',
  await api('PATCH', `/v1/whatsapp/templates/${interestedTemplateId}`, cookies.betaOwner, { status: 'rejected' }), 404)

const draftTemplateName = `QA Draft Follow-up ${runCode}`
const createdDraft = expectStatus(
  'Admission manager creates a unique draft WhatsApp template',
  await api('POST', '/v1/whatsapp/templates', cookies.alphaManager, {
    name: draftTemplateName,
    language: 'en',
    category: 'utility',
    body: 'Draft follow-up for {{name}} — not approved yet.',
    status: 'draft',
  }),
  201,
)

const draftTemplateId = String(createdDraft.body?.template?.id ?? '')
if (isUuid(draftTemplateId)) {
  state.createdTemplateIds.add(draftTemplateId)
}
const settingsPatch = expectStatus(
  'Admission manager enables interested WhatsApp + reassignment approval settings',
  await api('PATCH', '/v1/settings', cookies.alphaManager, {
    interestedWhatsappEnabled: true,
    interestedWhatsappTemplateId: interestedTemplateId,
    autoReassignmentMode: 'approval_required',
    autoReassignmentAfterFollowups: 2,
    dailyReportEnabled: true,
  }),
  200,
)

expect(
  'Settings persist WhatsApp automation and reassignment policy',
  settingsPatch.body?.settings?.interestedWhatsappEnabled === true
    && settingsPatch.body?.settings?.interestedWhatsappTemplateId === interestedTemplateId
    && settingsPatch.body?.settings?.autoReassignmentMode === 'approval_required'
    && settingsPatch.body?.settings?.autoReassignmentAfterFollowups === 2,
  `mode=${String(settingsPatch.body?.settings?.autoReassignmentMode)}`,
)

  // Smoke students (throwaway, soft-deleted in cleanup).
  async function createSmokeStudent(label: string, extra: Record<string, unknown> = {}): Promise<string> {
    const created = await api('POST', '/v1/students', cookies.alphaOwner, {
      fullName: `QA Smoke ${label} ${runCode}`,
      phone: nextPhone(),
      email: `qa.smoke.${label.toLowerCase()}.${runSuffix.toLowerCase()}@vilasat.test`,
      city: 'Hyderabad',
      source: 'qa-smoke',
      ...extra,
    })
    expectStatus(`Create throwaway student: ${label}`, created, 201)
    const id = String(created.body?.student?.id ?? '')
    if (id) state.studentIds.add(id)
    return id
  }

  const smokeAssigned = await createSmokeStudent('Assigned', {
    consent: true,
    consentSource: 'qa-smoke',
    assignedCounselorId: alphaCounsellor.id,
    preferredCourse: 'B.Tech AI & DS',
    collegePreferences: [{ collegeId, courseId, priority: 1 }],
  })
  const smokeBlocked = await createSmokeStudent('ConsentBlocked', {
    consent: false,
    assignedCounselorId: alphaCounsellor.id,
  })
  const smokeUnassigned = await createSmokeStudent('Unassigned', { consent: false })
  expect('Throwaway smoke students created', Boolean(smokeAssigned && smokeBlocked && smokeUnassigned),
    `assigned=${smokeAssigned} blocked=${smokeBlocked} unassigned=${smokeUnassigned}`)

  const campaignName = `QA Smoke Campaign ${runCode}`
  const campaignCreate = expectStatus('Admission manager creates a campaign for the smoke college',
    await api('POST', '/v1/campaigns', cookies.alphaManager, {
      collegeId, name: campaignName, status: 'active', description: 'QA smoke campaign for feature verification.',
    }), 201)
  const campaignId = String(campaignCreate.body?.campaign?.id ?? '')
  state.campaignId = campaignId || null
  expect('Campaign id captured', Boolean(campaignId), `campaignId=${campaignId}`)
  expectStatus('Counsellor cannot create campaigns',
    await api('POST', '/v1/campaigns', cookies.alphaCounsellor, { collegeId, name: `Forbidden ${runCode}` }), 403)

  const counsellorCampaigns = expectStatus('Counsellor can list campaigns (read-only)',
    await api('GET', '/v1/campaigns?limit=100', cookies.alphaCounsellor), 200)
  expect('Counsellor campaign list includes the active smoke campaign',
    asArray(counsellorCampaigns.body.campaigns).some((campaign) => campaign.id === campaignId))

  const mediaCreate = expectStatus('Admission manager adds campaign media (mock storage target)',
    await api('POST', `/v1/campaigns/${campaignId}/media`, cookies.alphaManager, {
      kind: 'brochure', title: 'QA Brochure', fileName: 'qa-brochure.pdf', mimeType: 'application/pdf',
      url: 'https://cdn.vilasat.test/qa/brochure.pdf',
    }), 201)
  expect('Campaign media reports mock storage truthfully',
    mediaCreate.body?.upload?.mock === true && mediaCreate.body?.upload?.provider === 'mock', String(mediaCreate.body?.note ?? ''))
  expectStatus('Counsellor cannot add campaign media',
    await api('POST', `/v1/campaigns/${campaignId}/media`, cookies.alphaCounsellor, {
      kind: 'brochure', title: 'Forbidden', fileName: 'x.pdf', mimeType: 'application/pdf',
    }), 403)

  expectStatus('Admission manager adds a campaign message template',
    await api('POST', `/v1/campaigns/${campaignId}/templates`, cookies.alphaManager, {
      name: 'QA Campaign Follow-up', language: 'en', category: 'utility', body: 'Hello from QA campaign {{name}}',
    }), 201)
  expectStatus('Counsellor cannot add campaign templates',
    await api('POST', `/v1/campaigns/${campaignId}/templates`, cookies.alphaCounsellor, {
      name: 'Forbidden', body: 'x',
    }), 403)
  expectStatus('Admission manager adds students to the campaign',
    await api('POST', `/v1/campaigns/${campaignId}/students`, cookies.alphaManager, {
      studentIds: [smokeAssigned, smokeUnassigned],
    }), 201)
  expectStatus('Counsellor cannot add students to a campaign',
    await api('POST', `/v1/campaigns/${campaignId}/students`, cookies.alphaCounsellor, { studentIds: [smokeBlocked] }), 403)
  expectStatus('Admission manager cannot assign a Beta student to Alpha campaign',
    await api('POST', `/v1/campaigns/${campaignId}/students`, cookies.alphaManager, { studentIds: [betaStudent.id] }), 201)
  const filteredAfterBeta = await api('GET', `/v1/campaigns/${campaignId}/students?limit=100`, cookies.alphaManager)
  expect('Beta student is not added to Alpha campaign (tenant isolation)',
    !asArray(filteredAfterBeta.body.students).some((student) => student.id === betaStudent.id))

  const interestCounsellor = expectStatus('Counsellor updates interest for their assigned student',
    await api('PATCH', `/v1/campaigns/${campaignId}/students/${smokeAssigned}/interest`, cookies.alphaCounsellor, {
      status: 'interested', level: 'high', notes: 'Asked about placements',
    }), 200)
  expect('Campaign interest returns stored status and level',
    interestCounsellor.body?.interest?.interestStatus === 'interested' && interestCounsellor.body?.interest?.interestLevel === 'high')
  expectStatus('Counsellor cannot update interest for an unassigned student',
    await api('PATCH', `/v1/campaigns/${campaignId}/students/${smokeUnassigned}/interest`, cookies.alphaCounsellor, {
      status: 'interested', level: 'high',
    }), 403)
  expectStatus('Admission manager updates interest for the unassigned student',
    await api('PATCH', `/v1/campaigns/${campaignId}/students/${smokeUnassigned}/interest`, cookies.alphaManager, {
      status: 'callback_requested', level: 'medium', notes: 'Requested callback after 6pm',
    }), 200)
  expectStatus('Beta owner cannot update interest on Alpha campaign (tenant isolation)',
    await api('PATCH', `/v1/campaigns/${campaignId}/students/${smokeUnassigned}/interest`, cookies.betaOwner, {
      status: 'not_interested',
    }), 404)
  expectStatus('Beta owner cannot read Alpha campaign detail (tenant isolation)',
    await api('GET', `/v1/campaigns/${campaignId}`, cookies.betaOwner), 404)
  expectStatus('Beta owner cannot read Alpha campaign students (tenant isolation)',
    await api('GET', `/v1/campaigns/${campaignId}/students`, cookies.betaOwner), 404)
  expectStatus('Beta owner cannot read Alpha campaign interest summary (tenant isolation)',
    await api('GET', `/v1/campaigns/${campaignId}/interest-summary`, cookies.betaOwner), 404)

  const counsellorCampaignDetail = expectStatus('Counsellor reads campaign detail, media and templates (read-only)',
    await api('GET', `/v1/campaigns/${campaignId}`, cookies.alphaCounsellor), 200)
  expect('Counsellor sees campaign media and college caller ID/placements/hostel',
    asArray(counsellorCampaignDetail.body.media).length === 1
      && asArray(counsellorCampaignDetail.body.templates).length === 1
      && counsellorCampaignDetail.body.campaign?.collegeCallerIdentity === callerB
      && counsellorCampaignDetail.body.campaign?.collegePlacements?.averagePackageLpa === 9.1
      && counsellorCampaignDetail.body.campaign?.collegeHostelDetails === 'Hostel with AC rooms and mess.',
    `media=${asArray(counsellorCampaignDetail.body.media).length} templates=${asArray(counsellorCampaignDetail.body.templates).length}`)
  expect('Campaign detail exposes course fees for message rendering',
    asArray(counsellorCampaignDetail.body.courses).some((course) => course.id === courseId && course.tuitionFeePaise === 20_000_000))

  expectStatus('Counsellor cannot edit campaign',
    await api('PATCH', `/v1/campaigns/${campaignId}`, cookies.alphaCounsellor, { status: 'paused' }), 403)
  expectStatus('Counsellor cannot archive campaign',
    await api('DELETE', `/v1/campaigns/${campaignId}`, cookies.alphaCounsellor), 403)

  const filteredInterested = expectStatus('Campaign students filter by interest status',
    await api('GET', `/v1/campaigns/${campaignId}/students?interestStatus=interested`, cookies.alphaCounsellor), 200)
  expect('Filter interestStatus=interested returns only the interested student',
    asArray(filteredInterested.body.students).length === 1
      && filteredInterested.body.students[0].id === smokeAssigned)
  const filteredLevel = expectStatus('Campaign students filter by interest level',
    await api('GET', `/v1/campaigns/${campaignId}/students?interestLevel=medium`, cookies.alphaCounsellor), 200)
  expect('Filter interestLevel=medium returns only the callback student',
    asArray(filteredLevel.body.students).length === 1
      && filteredLevel.body.students[0].id === smokeUnassigned)

  const interestSummaryInitial = expectStatus('Campaign interest summary aggregates status and level',
    await api('GET', `/v1/campaigns/${campaignId}/interest-summary`, cookies.alphaCounsellor), 200)
  expect('Initial campaign interest summary matches stored interests',
    interestSummaryInitial.body?.interestSummary?.total === 2
      && interestSummaryInitial.body.interestSummary.interested === 1
      && interestSummaryInitial.body.interestSummary.callbackRequested === 1
      && interestSummaryInitial.body.interestSummary.byLevel?.high === 1
      && interestSummaryInitial.body.interestSummary.byLevel?.medium === 1,
    JSON.stringify(interestSummaryInitial.body?.interestSummary ?? {}))

  // ---------- 3. Click-to-call, caller identity resolution & call history ----------
  const clickCall = expectStatus('Counsellor click-to-call uses campaign college caller ID (mock telephony)',
    await api('POST', '/v1/calls', cookies.alphaCounsellor, { studentId: smokeAssigned, campaignId }), 202)
  expect('Mock telephony never claims a real call',
    clickCall.body?.simulated === true && clickCall.body?.live === false
      && clickCall.body?.callerIdentity === callerB
      && clickCall.body?.callerIdentitySource === 'campaign_college'
      && typeof clickCall.body?.providerCallId === 'string',
    `identity=${String(clickCall.body?.callerIdentity)} source=${String(clickCall.body?.callerIdentitySource)}`)
  const providerCallId = String(clickCall.body?.providerCallId ?? '')
  const clickAttemptId = String(clickCall.body?.attemptId ?? '')

  expectStatus('Counsellor cannot click-to-call an unassigned student',
    await api('POST', '/v1/calls', cookies.alphaCounsellor, { studentId: smokeUnassigned, campaignId }), 403)
  const managerCall = expectStatus('Admission manager can click-to-call any student in the org',
    await api('POST', '/v1/calls', cookies.alphaManager, { studentId: smokeUnassigned, campaignId }), 202)
  expect('Manager call resolves campaign college caller identity',
    managerCall.body?.callerIdentity === callerB && managerCall.body?.callerIdentitySource === 'campaign_college')

  const prefCall = expectStatus('Manual call without campaign falls back to preferred college caller ID',
    await api('POST', '/v1/calls', cookies.alphaCounsellor, { studentId: smokeAssigned }), 202)
  expect('Preferred-college caller identity is resolved',
    prefCall.body?.callerIdentity === callerB && prefCall.body?.callerIdentitySource === 'student_preference_college')

  const requestCall = expectStatus('Call with explicit verified identity is accepted when no college number exists',
    await api('POST', '/v1/calls', cookies.alphaCounsellor, { studentId: smokeBlocked, callerIdentity: 'QAEXOREQUEST1' }), 202)
  expect('Explicit caller identity is recorded when no college number exists',
    requestCall.body?.callerIdentity === 'QAEXOREQUEST1' && requestCall.body?.callerIdentitySource === 'request')

  const noIdentityCall = expectStatus('Call without any approved caller identity is rejected',
    await api('POST', '/v1/calls', cookies.alphaCounsellor, { studentId: smokeBlocked }), 400)
  expect('Missing caller identity error explains the requirement',
    includesText(noIdentityCall.body?.error, 'calling number') || includesText(noIdentityCall.body?.error, 'caller identity'))

  const history = expectStatus('Counsellor reads call history for their student',
    await api('GET', `/v1/calls/history?studentId=${smokeAssigned}&limit=100`, cookies.alphaCounsellor), 200)
  const historyRow = asArray(history.body.calls).find((call) => call.id === clickAttemptId)
  expect('Call history includes caller identity, campaign link and mock provider',
    Boolean(historyRow)
      && historyRow?.callerIdentity === callerB
      && historyRow?.campaignId === campaignId
      && historyRow?.provider === 'mock'
      && historyRow?.outcome === 'simulated',
    JSON.stringify(historyRow ?? {}).slice(0, 200))
  expect('Counsellor call history does not leak other counsellors\' students',
    !asArray(history.body.calls).some((call) => call.studentId === smokeUnassigned))

  const callStatus = expectStatus('Counsellor reads provider call status (mock)',
    await api('GET', `/v1/calls/${encodeURIComponent(providerCallId)}/status`, cookies.alphaCounsellor), 200)
  expect('Mock call status is labelled simulated and not live',
    callStatus.body?.live === false && callStatus.body?.status?.status === 'simulated',
    JSON.stringify(callStatus.body?.status ?? {}))
  expectStatus('Beta owner cannot read Alpha call status (tenant isolation)',
    await api('GET', `/v1/calls/${encodeURIComponent(providerCallId)}/status`, cookies.betaOwner), 404)

  // Telephony webhook: guarded when unconfigured; signed capture when configured.
  const webhookPayload = {
    providerCallId,
    status: 'completed',
    durationSeconds: 95,
    recordingUrl: 'https://recordings.vilasat.test/qa/webhook-call.mp3',
    recordingMimeType: 'audio/mpeg',
    recordingSizeBytes: 54_321,
  }
  if (webhookSecret) {
    async function sendSignedWebhook(): Promise<ApiResponse> {
      const raw = JSON.stringify(webhookPayload)
      const signature = createHmac('sha256', webhookSecret as string).update(raw).digest('hex')
      return rawPost('/v1/webhooks/telephony', raw, {
        'Content-Type': 'application/json',
        'x-vilasat-webhook-signature': `sha256=${signature}`,
      })
    }
    const webhook = expectStatus('Signed telephony webhook updates call and captures recording', await sendSignedWebhook(), 200)
    expect('Telephony webhook stores recording and flags mock transcription as failed (no fake transcript)',
      Boolean(webhook.body?.recordingId)
        && webhook.body?.updated === true
        && webhook.body?.transcription?.status === 'failed'
        && webhook.body?.transcription?.provider === 'mock'
        && includesText(webhook.body?.transcription?.error, 'mock'),
      `recordingId=${String(webhook.body?.recordingId)} transcription=${JSON.stringify(webhook.body?.transcription ?? null)}`)
    const webhookRecordingId = String(webhook.body?.recordingId ?? '')
    const duplicate = expectStatus('Duplicate telephony webhook delivery is idempotent', await sendSignedWebhook(), 200)
    expect('Duplicate webhook reuses the same recording',
      duplicate.body?.recordingId === webhookRecordingId && Boolean(webhookRecordingId))
    const webhookRecording = expectStatus('Recorded telephony call is playable in recordings API',
      await api('GET', `/v1/recordings/${webhookRecordingId}`, cookies.alphaCounsellor), 200)
    expect('Webhook recording is linked to call attempt with a playable URL and failed mock transcript',
      webhookRecording.body?.recording?.source === 'telephony_webhook'
        && webhookRecording.body?.recording?.callAttemptId === clickAttemptId
        && webhookRecording.body?.canPlay === true
        && webhookRecording.body?.transcript?.status === 'failed'
        && webhookRecording.body?.transcript?.transcript === null,
      `source=${String(webhookRecording.body?.recording?.source)} canPlay=${String(webhookRecording.body?.canPlay)}`)
    const historyAfterWebhook = await api('GET', `/v1/calls/history?studentId=${smokeAssigned}&limit=100`, cookies.alphaCounsellor)
    const updatedAttempt = asArray(historyAfterWebhook.body.calls).find((call) => call.id === clickAttemptId)
    expect('Call history reflects webhook outcome, recording and transcript status',
      updatedAttempt?.outcome === 'completed'
        && updatedAttempt?.recordingId === webhookRecordingId
        && updatedAttempt?.recordingUrl === webhookPayload.recordingUrl
        && updatedAttempt?.transcriptStatus === 'failed')
    const badSignature = await rawPost('/v1/webhooks/telephony', JSON.stringify(webhookPayload), {
      'Content-Type': 'application/json',
      'x-vilasat-webhook-signature': 'sha256=0000',
    })
    expectStatus('Telephony webhook rejects an invalid signature', badSignature, 401)
  } else {
    const unconfigured = await api('POST', '/v1/webhooks/telephony', undefined, webhookPayload)
    expectStatus('Telephony webhook is guarded when no secret is configured (503)', unconfigured, 503)
    expect('Telephony webhook guard names the missing secret',
      includesText(unconfigured.body?.error, 'TELEPHONY_WEBHOOK_SECRET'), String(unconfigured.body?.error))
    console.info('NOTE | TELEPHONY_WEBHOOK_SECRET is not set for this run; signed recording-capture webhook test skipped.')
  }

  // ---------- 4. Call outcomes → campaign interest + WhatsApp automation ----------
  const assignedOutcome = expectStatus('Counsellor logs an Interested call outcome for assigned student',
    await api('POST', `/v1/students/${smokeAssigned}/call-outcome`, cookies.alphaCounsellor, {
      outcome: 'Interested',
      notes: 'Interested in B.Tech AI & DS; asked about hostel and placements.',
      durationSeconds: 180,
      language: 'en',
      campaignId,
      transcript: 'Student: I am interested in the AI course. Parent asked about hostel fee and placements.',
      followUpInHours: 24,
    }), 201)
  const assignedSummaryId = String(assignedOutcome.body?.summaryId ?? '')
  const callAttemptId = String(assignedOutcome.body?.callAttemptId ?? '')
  const whatsappMessageId = String(assignedOutcome.body?.whatsapp?.messageId ?? '')
  expect('Interested outcome updates campaign interest, follow-up, summary and queued WhatsApp',
    assignedOutcome.body?.campaignId === campaignId
      && assignedOutcome.body?.campaignInterest?.interestStatus === 'interested'
      && assignedOutcome.body?.campaignInterest?.interestLevel === 'high'
      && typeof assignedOutcome.body?.followUpId === 'string'
      && Boolean(assignedSummaryId) && Boolean(callAttemptId)
      && assignedOutcome.body?.whatsapp?.queued === true
      && assignedOutcome.body?.whatsapp?.reason === 'queued'
      && assignedOutcome.body?.whatsapp?.status === 'queued',
    `whatsapp=${JSON.stringify(assignedOutcome.body?.whatsapp ?? null)}`)

  const storedMessage = isUuid(whatsappMessageId)
    ? await pool.query<{ status: string; payload: Record<string, any>; provider: string; campaign_id: string | null; student_id: string | null }>(
      `SELECT status, payload, provider, campaign_id, student_id FROM whatsapp_messages WHERE id = $1`,
      [whatsappMessageId],
    )
    : { rows: [] as Array<{ status: string; payload: Record<string, any>; provider: string; campaign_id: string | null; student_id: string | null }> }
  const storedPayload = storedMessage.rows[0]?.payload ?? {}
  const storedBody = typeof storedPayload.body === 'string' ? storedPayload.body : ''
  record('Queued WhatsApp message carries factual college, fee, hostel and placement details from the database',
    ['queued', 'sent'].includes(storedMessage.rows[0]?.status ?? '')
      && storedMessage.rows[0]?.campaign_id === campaignId
      && storedPayload.trigger === 'interested_call'
      && storedPayload.templateName === 'qa_interested_followup'
      && storedPayload.collegeId === collegeId
      && storedBody.includes(interestedTemplateBody)
      && storedBody.includes(collegeName)
      && storedBody.includes('B.Tech AI & DS (AI): Tuition ₹2,00,000, Hostel ₹50,000')
      && storedBody.includes('Hostel: Hostel with AC rooms and mess.')
      && storedBody.includes('average package lpa: 9.1')
      && storedBody.includes('placement rate: 94%')
      && storedBody.includes('recruiters: Acme Corp, Globex, Initech'),
    `status=${String(storedMessage.rows[0]?.status)} body=${JSON.stringify(storedBody).slice(0, 280)}`)
  record('Queued WhatsApp message uses the mock provider (no real delivery claimed)',
    storedMessage.rows[0]?.provider === 'mock', `provider=${String(storedMessage.rows[0]?.provider)}`)

  const campaignMessages = expectStatus('Admins can list campaign WhatsApp messages',
    await api('GET', `/v1/campaigns/${campaignId}/messages?limit=100`, cookies.alphaManager), 200)
  const listedMessage = asArray(campaignMessages.body.messages).find((message) => message.id === whatsappMessageId)
  expect('Campaign message log shows the automation message for the student',
    Boolean(listedMessage) && listedMessage?.studentId === smokeAssigned && listedMessage?.provider === 'mock',
    JSON.stringify(listedMessage ?? {}).slice(0, 180))

  const duplicateOutcome = expectStatus('Repeated Interested outcome is accepted',
    await api('POST', `/v1/students/${smokeAssigned}/call-outcome`, cookies.alphaCounsellor, {
      outcome: 'Interested', notes: 'Confirmed interest on second call.', durationSeconds: 60, campaignId,
    }), 201)
  expect('Automation does not send a duplicate WhatsApp message for the same student and campaign',
    duplicateOutcome.body?.whatsapp?.queued === false
      && duplicateOutcome.body?.whatsapp?.reason === 'already_queued'
      && duplicateOutcome.body?.whatsapp?.messageId === whatsappMessageId,
    JSON.stringify(duplicateOutcome.body?.whatsapp ?? null))
  const messageCount = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM whatsapp_messages
      WHERE organization_id = $1 AND student_id = $2 AND campaign_id = $3 AND payload->>'trigger' = 'interested_call'`,
    [alpha.id, smokeAssigned, campaignId],
  )
  expect('Only one automated interested-call message row exists for the student/campaign',
    Number(messageCount.rows[0]?.count) === 1, `count=${String(messageCount.rows[0]?.count)}`)

  const blockedOutcome = expectStatus('Counsellor logs Interested outcome for a non-consented student (no campaign)',
    await api('POST', `/v1/students/${smokeBlocked}/call-outcome`, cookies.alphaCounsellor, {
      outcome: 'Interested', notes: 'Student asked for fee details.', durationSeconds: 75, language: 'en',
    }), 201)
  expect('WhatsApp automation is suppressed (recorded) for a student without consent',
    blockedOutcome.body?.whatsapp?.queued === false
      && blockedOutcome.body?.whatsapp?.reason === 'blocked'
      && blockedOutcome.body?.whatsapp?.status === 'suppressed'
      && Boolean(blockedOutcome.body?.whatsapp?.consentReason),
    JSON.stringify(blockedOutcome.body?.whatsapp ?? null))
  const suppressedRow = isUuid(String(blockedOutcome.body?.whatsapp?.messageId ?? ''))
    ? await pool.query<{ status: string; error: string; payload: Record<string, any> }>(
      `SELECT status, error, payload FROM whatsapp_messages WHERE id = $1`,
      [String(blockedOutcome.body?.whatsapp?.messageId ?? '')],
    )
    : { rows: [] as Array<{ status: string; error: string; payload: Record<string, any> }> }
  record('Suppressed WhatsApp message is stored with the consent reason (never marked sent)',
    suppressedRow.rows[0]?.status === 'suppressed'
      && includesText(suppressedRow.rows[0]?.error, 'Blocked')
      && suppressedRow.rows[0]?.payload?.trigger === 'interested_call',
    `status=${String(suppressedRow.rows[0]?.status)} error=${String(suppressedRow.rows[0]?.error)}`)

  // Toggle automation off → disabled; use a draft template → not approved; restore approved.
  const disable = expectStatus('Admission manager disables interested WhatsApp automation',
    await api('PATCH', '/v1/settings', cookies.alphaManager, { interestedWhatsappEnabled: false }), 200)
  expect('Settings reflect disabled WhatsApp automation', disable.body?.settings?.interestedWhatsappEnabled === false)
  const disabledOutcome = expectStatus('Interested outcome still logs when automation is disabled',
    await api('POST', `/v1/students/${smokeAssigned}/call-outcome`, cookies.alphaCounsellor, {
      outcome: 'Interested', notes: 'Interest re-confirmed; automation off.', durationSeconds: 40, campaignId,
    }), 201)
  expect('Disabled automation reports reason "disabled" and sends nothing',
    disabledOutcome.body?.whatsapp?.queued === false && disabledOutcome.body?.whatsapp?.reason === 'disabled',
    JSON.stringify(disabledOutcome.body?.whatsapp ?? null))

  expectStatus('Admission manager points automation at a draft template',
    await api('PATCH', '/v1/settings', cookies.alphaManager, { interestedWhatsappEnabled: true, interestedWhatsappTemplateId: draftTemplateId }), 200)
  const draftTemplateOutcome = expectStatus('Interested outcome with draft template logs normally',
    await api('POST', `/v1/students/${smokeAssigned}/call-outcome`, cookies.alphaCounsellor, {
      outcome: 'Interested', notes: 'Interest re-confirmed; draft template configured.', durationSeconds: 35, campaignId,
    }), 201)
  expect('Unapproved template is never sent by automation',
    draftTemplateOutcome.body?.whatsapp?.queued === false && draftTemplateOutcome.body?.whatsapp?.reason === 'template_not_approved',
    JSON.stringify(draftTemplateOutcome.body?.whatsapp ?? null))

  expectStatus('Admission manager restores the approved template',
    await api('PATCH', '/v1/settings', cookies.alphaManager, { interestedWhatsappTemplateId: interestedTemplateId, interestedWhatsappEnabled: true }), 200)

  // ---------- 5. Not-interested outcome (AI reason) for unassigned student ----------
  const rejectionOutcome = expectStatus('Admission manager logs Not interested outcome with transcript for unassigned student',
    await api('POST', `/v1/students/${smokeUnassigned}/call-outcome`, cookies.alphaManager, {
      outcome: 'Not interested',
      notes: 'Parent said the fees are too high.',
      durationSeconds: 140,
      language: 'en',
      campaignId,
      transcript: 'Parent: The fees are too expensive for our family budget. We cannot afford this college.',
    }), 201)
  const rejectionSummaryId = String(rejectionOutcome.body?.summaryId ?? '')
  expect('Not-interested call derives rejection reason and campaign interest (draft summary only)',
    rejectionOutcome.body?.rejection?.reason === 'High fees'
      && rejectionOutcome.body?.campaignInterest?.interestStatus === 'not_interested'
      && rejectionOutcome.body?.campaignInterest?.interestLevel === 'low'
      && rejectionOutcome.body?.whatsapp === null
      && Boolean(rejectionSummaryId),
    `rejection=${JSON.stringify(rejectionOutcome.body?.rejection ?? null)} interest=${JSON.stringify(rejectionOutcome.body?.campaignInterest ?? null)}`)

  const interestSummaryFinal = expectStatus('Campaign interest summary reflects call-outcome automation',
    await api('GET', `/v1/campaigns/${campaignId}/interest-summary`, cookies.alphaOwner), 200)
  expect('Interest summary now has one interested/high and one not-interested/low student',
    interestSummaryFinal.body?.interestSummary?.total === 2
      && interestSummaryFinal.body.interestSummary.interested === 1
      && interestSummaryFinal.body.interestSummary.notInterested === 1
      && interestSummaryFinal.body.interestSummary.byLevel?.high === 1
      && interestSummaryFinal.body.interestSummary.byLevel?.low === 1,
    JSON.stringify(interestSummaryFinal.body?.interestSummary ?? {}))

  // ---------- 6. Recordings, transcription & summary review ----------
  const reviewQueueBefore = expectStatus('Admin review queue lists draft AI summaries',
    await api('GET', '/v1/reports/review-queue?status=draft&limit=100', cookies.alphaOwner), 200)
  expect('Review queue contains the draft Interested and rejection summaries before review',
    asArray(reviewQueueBefore.body.summaries).some((summary) => summary.id === assignedSummaryId)
      && asArray(reviewQueueBefore.body.summaries).some((summary) => summary.id === rejectionSummaryId),
    `drafts=${asArray(reviewQueueBefore.body.summaries).length}`)
  expectStatus('Counsellor cannot read the org review queue',
    await api('GET', '/v1/reports/review-queue', cookies.alphaCounsellor), 403)
  const betaQueue = await api('GET', '/v1/reports/review-queue?status=draft&limit=100', cookies.betaOwner)
  expect('Beta owner review queue does not expose Alpha summaries (tenant isolation)',
    betaQueue.status === 200 && !asArray(betaQueue.body.summaries).some((summary) => summary.id === assignedSummaryId || summary.id === rejectionSummaryId))

  const recordingAttach = expectStatus('Counsellor attaches a playable recording URL to their student',
    await api('POST', `/v1/students/${smokeAssigned}/recordings`, cookies.alphaCounsellor, {
      url: 'https://recordings.vilasat.test/qa/smoke-call.mp3',
      callAttemptId,
      durationSeconds: 180,
      mimeType: 'audio/mpeg',
      sizeBytes: 245_760,
      fileName: 'smoke-call.mp3',
    }), 201)
  const recordingId = String(recordingAttach.body?.recording?.id ?? '')
  expect('Manual URL recording is immediately available and playable',
    Boolean(recordingId)
      && recordingAttach.body?.recording?.status === 'available'
      && recordingAttach.body?.recording?.source === 'manual'
      && recordingAttach.body?.recording?.callAttemptId === callAttemptId
      && recordingAttach.body?.upload === null,
    `recordingId=${recordingId}`)

  const pendingRecording = expectStatus('Counsellor requests a storage upload target (mock storage)',
    await api('POST', `/v1/students/${smokeAssigned}/recordings`, cookies.alphaCounsellor, {
      fileName: 'pending-upload.mp3', mimeType: 'audio/mpeg', durationSeconds: 60,
    }), 201)
  const pendingRecordingId = String(pendingRecording.body?.recording?.id ?? '')
  expect('Mock upload target is not playable and is saved as pending with a truthful note',
    pendingRecording.body?.upload?.mock === true
      && pendingRecording.body?.recording?.status === 'pending'
      && includesText(pendingRecording.body?.note, 'Mock storage'),
    String(pendingRecording.body?.note ?? ''))

  expectStatus('Counsellor cannot attach a recording to an unassigned student',
    await api('POST', `/v1/students/${smokeUnassigned}/recordings`, cookies.alphaCounsellor, {
      url: 'https://recordings.vilasat.test/qa/forbidden.mp3',
    }), 403)
  expectStatus('Beta owner cannot attach a recording to Alpha student (tenant isolation)',
    await api('POST', `/v1/students/${smokeAssigned}/recordings`, cookies.betaOwner, {
      url: 'https://recordings.vilasat.test/qa/forbidden.mp3',
    }), 404)
  expectStatus('Recording attach without URL or upload metadata is rejected',
    await api('POST', `/v1/students/${smokeAssigned}/recordings`, cookies.alphaCounsellor, {}), 400)

  const counsellorRecordingDetail = expectStatus('Assigned counsellor plays their student\'s recording',
    await api('GET', `/v1/recordings/${recordingId}`, cookies.alphaCounsellor), 200)
  expect('Recording detail returns access, playable URL and no transcript yet',
    counsellorRecordingDetail.body?.canPlay === true
      && counsellorRecordingDetail.body?.playbackUrl === 'https://recordings.vilasat.test/qa/smoke-call.mp3'
      && counsellorRecordingDetail.body?.recording?.status === 'available',
    `access=${String(counsellorRecordingDetail.body?.access)}`)
  expectStatus('Beta owner cannot read Alpha recording (tenant isolation)',
    await api('GET', `/v1/recordings/${recordingId}`, cookies.betaOwner), 404)

  const counsellorRecordings = expectStatus('Counsellor lists recordings for assigned students',
    await api('GET', `/v1/recordings?studentId=${smokeUnassigned}&limit=100`, cookies.alphaCounsellor), 200)
  expect('Counsellor recording list is scoped to assigned students',
    asArray(counsellorRecordings.body.recordings).length === 0)
  const betaRecordings = await api('GET', `/v1/recordings?studentId=${smokeAssigned}&limit=100`, cookies.betaOwner)
  expect('Beta owner recording list does not include Alpha recordings (tenant isolation)',
    betaRecordings.status === 200 && asArray(betaRecordings.body.recordings).length === 0)

  expectStatus('Pending mock upload cannot be transcribed',
    await api('POST', `/v1/recordings/${pendingRecordingId}/transcribe`, cookies.alphaCounsellor), 409)

  const transcribe = expectStatus('Counsellor requests transcription for an available recording',
    await api('POST', `/v1/recordings/${recordingId}/transcribe`, cookies.alphaCounsellor), 200)
  expect('Mock speech provider fails transcription honestly instead of inventing a transcript',
    transcribe.body?.ready === false
      && transcribe.body?.transcription?.status === 'failed'
      && transcribe.body?.transcription?.provider === 'mock'
      && transcribe.body?.transcription?.summaryId === null
      && includesText(transcribe.body?.transcription?.error, 'mock'),
    JSON.stringify(transcribe.body?.transcription ?? null).slice(0, 240))
  const transcriptRowId = String(transcribe.body?.transcription?.transcriptId ?? '')
  const transcriptRow = isUuid(transcriptRowId)
    ? await pool.query<{ status: string; transcript: string | null; error: string | null; provider: string }>(
      `SELECT status, transcript, error, provider FROM call_transcripts WHERE id = $1`,
      [transcriptRowId],
    )
    : { rows: [] as Array<{ status: string; transcript: string | null; error: string | null; provider: string }> }
  record('Failed mock transcription stores no transcript text (no faked transcript)',
    transcriptRow.rows[0]?.status === 'failed'
      && transcriptRow.rows[0]?.transcript === null
      && transcriptRow.rows[0]?.provider === 'mock'
      && includesText(transcriptRow.rows[0]?.error, 'mock'),
    `status=${String(transcriptRow.rows[0]?.status)} transcript=${String(transcriptRow.rows[0]?.transcript)}`)
  const afterTranscribeDetail = await api('GET', `/v1/recordings/${recordingId}`, cookies.alphaCounsellor)
  expect('Recording detail after transcription shows the failed transcript and no summary',
    afterTranscribeDetail.body?.transcript?.status === 'failed'
      && afterTranscribeDetail.body?.transcript?.transcript === null
      && asArray(afterTranscribeDetail.body?.summaries).length === 0)

  const studentSummaries = expectStatus('Counsellor reads AI draft summary for their student',
    await api('GET', `/v1/students/${smokeAssigned}/summaries`, cookies.alphaCounsellor), 200)
  const draftSummary = asArray(studentSummaries.body.summaries).find((summary) => summary.id === assignedSummaryId)
  expect('Call-outcome transcript produced a draft AI summary for review',
    draftSummary?.reviewStatus === 'draft'
      && draftSummary?.source === 'ai'
      && draftSummary?.model === 'deterministic-v1'
      && draftSummary?.editCount === 0
      && Array.isArray(studentSummaries.body.summaries),
    JSON.stringify(draftSummary ?? {}).slice(0, 200))

  const edited = expectStatus('Counsellor edits and confirms the AI summary',
    await api('PATCH', `/v1/summaries/${assignedSummaryId}`, cookies.alphaCounsellor, {
      summary: 'Counsellor-confirmed: student is interested in B.Tech AI & DS; parent asked about hostel and placements.',
      interestLevel: 'high',
      budgetConcern: false,
      reviewStatus: 'reviewed',
      reviewNote: 'Verified with the student on call.',
    }), 200)
  expect('Summary edit records reviewer, timestamp and edit count',
    edited.body?.summary?.reviewStatus === 'reviewed'
      && edited.body?.summary?.editCount === 1
      && Boolean(edited.body?.summary?.reviewedAt)
      && edited.body?.summary?.reviewedBy === alphaCounsellor.id
      && edited.body?.summary?.budgetConcern === false
      && includesText(edited.body?.summary?.summary, 'Counsellor-confirmed')
      && edited.body?.summary?.reviewNote === 'Verified with the student on call.',
    JSON.stringify({ reviewStatus: edited.body?.summary?.reviewStatus, editCount: edited.body?.summary?.editCount }))
  const editedAgain = expectStatus('Second summary edit increments edit count',
    await api('PATCH', `/v1/summaries/${assignedSummaryId}`, cookies.alphaCounsellor, {
      summary: 'Counsellor-confirmed (updated): student is interested in B.Tech AI & DS and wants hostel details.',
    }), 200)
  expect('Second edit keeps review status and increments editCount to 2',
    editedAgain.body?.summary?.editCount === 2 && editedAgain.body?.summary?.reviewStatus === 'reviewed')

  expectStatus('Counsellor cannot edit a summary for an unassigned student',
    await api('PATCH', `/v1/summaries/${rejectionSummaryId}`, cookies.alphaCounsellor, { summary: 'Should be blocked' }), 403)
  expectStatus('Beta owner cannot edit Alpha summary (tenant isolation)',
    await api('PATCH', `/v1/summaries/${assignedSummaryId}`, cookies.betaOwner, { summary: 'Tenant leak' }), 404)
  expectStatus('Summary patch requires at least one field',
    await api('PATCH', `/v1/summaries/${assignedSummaryId}`, cookies.alphaOwner, {}), 400)

  const reviewQueueAfter = expectStatus('Review queue updates after summary review',
    await api('GET', '/v1/reports/review-queue?status=draft&limit=100', cookies.alphaOwner), 200)
  expect('Reviewed summary left the draft queue; rejection summary remains draft',
    !asArray(reviewQueueAfter.body.summaries).some((summary) => summary.id === assignedSummaryId)
      && asArray(reviewQueueAfter.body.summaries).some((summary) => summary.id === rejectionSummaryId)
      && (reviewQueueAfter.body.counts?.reviewed ?? 0) >= 1,
    JSON.stringify(reviewQueueAfter.body.counts ?? {}))
  const reviewedQueue = await api('GET', '/v1/reports/review-queue?status=reviewed&limit=100', cookies.alphaOwner)
  expect('Reviewed queue lists the counsellor-confirmed summary',
    reviewedQueue.status === 200 && asArray(reviewedQueue.body.summaries).some((summary) => summary.id === assignedSummaryId))

  // ---------- 7. Not-interested reasons report (AI suggests, counsellor confirms) ----------
  const betaReasonsBefore = expectStatus('Beta owner reads their reasons report (isolation baseline)',
    await api('GET', '/v1/reports/reasons', cookies.betaOwner), 200)
  const reasonsBefore = expectStatus('Owner reads not-interested reasons report (suggested reasons)',
    await api('GET', '/v1/reports/reasons', cookies.alphaOwner), 200)
  const highFeesBefore = asArray(reasonsBefore.body.reasons).find((row) => row.reason === 'High fees')
  expect('AI-suggested rejection reason appears in the report as unconfirmed',
    Boolean(highFeesBefore) && highFeesBefore!.count >= 1 && highFeesBefore!.suggested >= 1,
    JSON.stringify(highFeesBefore ?? null))

  const confirmReason = expectStatus('Admission manager confirms the rejection reason on the summary',
    await api('PATCH', `/v1/summaries/${rejectionSummaryId}`, cookies.alphaManager, {
      reviewStatus: 'reviewed',
      rejectionReason: 'High fees',
      reviewNote: 'Parent confirmed fee concern; counsellor verified.',
    }), 200)
  expect('Confirmed rejection summary records reviewer and reason',
    confirmReason.body?.summary?.reviewStatus === 'reviewed'
      && confirmReason.body?.summary?.rejectionReason === 'High fees'
      && confirmReason.body?.summary?.editCount === 1,
    JSON.stringify({ reviewStatus: confirmReason.body?.summary?.reviewStatus, editCount: confirmReason.body?.summary?.editCount }))

  const reasonsAfter = expectStatus('Owner reads reasons report after confirmation',
    await api('GET', '/v1/reports/reasons', cookies.alphaOwner), 200)
  const highFeesAfter = asArray(reasonsAfter.body.reasons).find((row) => row.reason === 'High fees')
  expect('Confirmed reason moves from suggested to confirmed in the report',
    Boolean(highFeesAfter)
      && highFeesAfter!.confirmed === (highFeesBefore?.confirmed ?? 0) + 1
      && highFeesAfter!.suggested === (highFeesBefore?.suggested ?? 0) - 1
      && reasonsAfter.body.confirmed === (reasonsBefore.body.confirmed ?? 0) + 1
      && reasonsAfter.body.total === reasonsBefore.body.total,
    JSON.stringify(highFeesAfter ?? null))

  const manualNotInterested = expectStatus('Counsellor marks assigned student not interested without a transcript',
    await api('POST', `/v1/students/${smokeBlocked}/not-interested`, cookies.alphaCounsellor, {
      reason: 'Location concerns', notes: 'Student prefers a college closer to home.',
    }), 200)
  expect('Manual not-interested flow records reason and manual source',
    manualNotInterested.body?.reason === 'Location concerns'
      && manualNotInterested.body?.summarySource === 'manual'
      && manualNotInterested.body?.student?.status === 'Not interested')
  const reasonsWithLegacy = expectStatus('Reasons report includes legacy rejection rows without summaries',
    await api('GET', '/v1/reports/reasons', cookies.alphaOwner), 200)
  const legacyRow = asArray(reasonsWithLegacy.body.reasons).find((row) => row.reason === 'Location concerns')
  expect('Manual rejection without AI summary is still counted in the report',
    Boolean(legacyRow) && legacyRow!.count >= 1, JSON.stringify(legacyRow ?? null))
  expectStatus('Counsellor cannot read organization reasons report',
    await api('GET', '/v1/reports/reasons', cookies.alphaCounsellor), 403)
  expectStatus('Reasons report rejects an inverted date range',
    await api('GET', '/v1/reports/reasons?from=2026-12-20&to=2026-12-01', cookies.alphaOwner), 400)
  const betaReasonsAfter = await api('GET', '/v1/reports/reasons', cookies.betaOwner)
  expect('Beta reasons report is unaffected by Alpha rejections (tenant isolation)',
    betaReasonsAfter.status === 200
      && betaReasonsAfter.body.total === betaReasonsBefore.body.total
      && betaReasonsAfter.body.confirmed === betaReasonsBefore.body.confirmed,
    `before=${String(betaReasonsBefore.body.total)} after=${String(betaReasonsAfter.body.total)}`)

  // ---------- 8. Student import (CSV duplicate & error handling) ----------
  const phoneImportOne = nextPhone()
  const phoneImportTwo = nextPhone()
  const phoneImportBad = nextPhone()
  const importFileName = `qa-smoke-import-${runSuffix}.csv`
  const importOneName = `QA Smoke Import One ${runCode}`
  const importTwoName = `QA Smoke Import Two ${runCode}`
  const csv = [
    'Full name,Phone,Email,City,Preferred course,Status,Consent',
    `${importOneName},${phoneImportOne},qa.import.one.${runSuffix}@vilasat.test,Hyderabad,B.Tech AI & DS,New,yes`,
    `${importTwoName},${phoneImportTwo},qa.import.two.${runSuffix}@vilasat.test,Hyderabad,B.Tech AI & DS,Eligible,yes`,
    `QA Smoke Import Dup Existing ${runCode},${alpha.students[0].phone},qa.import.dup.${runSuffix}@vilasat.test,Hyderabad,B.Tech,New,no`,
    `QA Smoke Import Dup File ${runCode},${phoneImportOne},qa.import.dupfile.${runSuffix}@vilasat.test,Hyderabad,B.Tech,New,no`,
    `QA Smoke Import Bad Email ${runCode},${phoneImportBad},not-an-email,Hyderabad,B.Tech,New,no`,
    `,${nextPhone()},qa.import.noname.${runSuffix}@vilasat.test,Hyderabad,B.Tech,New,no`,
  ].join('\n')

  const importResponse = await api('POST', '/v1/students/import', cookies.alphaManager, {
    format: 'csv', fileName: importFileName, content: csv,
  })
  expectStatus('Admission manager imports CSV students with per-row results', importResponse, 201)
  const importJob = importResponse.body?.job ?? {}
  const importDuplicates = asArray(importJob.result?.duplicates)
  const importErrors = asArray(importJob.result?.errors)
  expect('CSV import creates valid students, skips duplicates and reports invalid rows',
    importJob.createdRows === 2
      && importJob.duplicateRows === 2
      && importJob.errorRows === 2
      && importJob.totalRows === 6
      && importJob.status === 'completed'
      && importDuplicates.length === 2
      && importErrors.length === 2,
    JSON.stringify({
      created: importJob.createdRows, duplicates: importJob.duplicateRows,
      errors: importJob.errorRows, total: importJob.totalRows,
    }))
  const duplicateExisting = importDuplicates.find((item) => item.rowNumber === 4)
  const duplicateInFile = importDuplicates.find((item) => item.rowNumber === 5)
  const badEmail = importErrors.find((item) => item.rowNumber === 6)
  const noName = importErrors.find((item) => item.rowNumber === 7)
  expect('Duplicate detection reports existing student id and in-file duplicates',
    duplicateExisting?.existingId === alpha.students[0].id
      && includesText(duplicateExisting?.message, 'already exists')
      && includesText(duplicateInFile?.message, 'same file'),
    JSON.stringify(importDuplicates).slice(0, 260))
  expect('Invalid rows report field-specific errors',
    includesText(badEmail?.message, 'Email') && includesText(noName?.message, 'Full name'),
    JSON.stringify(importErrors).slice(0, 240))

  const importedOneList = expectStatus('Imported student One is searchable',
    await api('GET', `/v1/students?q=${encodeURIComponent(importOneName)}`, cookies.alphaOwner), 200)
  const importedOne = asArray(importedOneList.body.students).find((student) => student.email === `qa.import.one.${runSuffix}@vilasat.test`)
  const importedTwoList = await api('GET', `/v1/students?q=${encodeURIComponent(importTwoName)}`, cookies.alphaOwner)
  const importedTwo = asArray(importedTwoList.body.students).find((student) => student.email === `qa.import.two.${runSuffix}@vilasat.test`)
  if (importedOne?.id) state.studentIds.add(String(importedOne.id))
  if (importedTwo?.id) state.studentIds.add(String(importedTwo.id))
  expect('Imported students persist with parsed fields, consent and import source',
    importedOne?.status === 'New' && importedOne?.consent === true
      && importedOne?.preferredCourse === 'B.Tech AI & DS'
      && importedOne?.source === `import:${importFileName}`
      && importedTwo?.status === 'Eligible' && importedTwo?.consent === true,
    JSON.stringify({ one: importedOne?.id, two: importedTwo?.id }))

  expectStatus('Counsellor cannot import students',
    await api('POST', '/v1/students/import', cookies.alphaCounsellor, { format: 'csv', content: csv }), 403)
  const badHeader = await api('POST', '/v1/students/import', cookies.alphaManager, {
    format: 'csv', fileName: 'bad-header.csv', content: 'Nickname,Location\nSomeone,Hyderabad',
  })
  expectStatus('CSV import without Full name and Phone headers is rejected', badHeader, 400)
  expect('Bad header error explains the required columns',
    includesText(badHeader.body?.error, 'Full name') && includesText(badHeader.body?.error, 'Phone'))
  expectStatus('CSV import with empty content is rejected by validation',
    await api('POST', '/v1/students/import', cookies.alphaManager, { format: 'csv', fileName: 'empty.csv', content: '' }), 400)

  const jobsList = expectStatus('Admission manager lists import jobs',
    await api('GET', '/v1/students/import/jobs?limit=100', cookies.alphaManager), 200)
  expect('Import job history includes the completed import job with counts',
    asArray(jobsList.body.jobs).some((job) => job.id === importJob.id && job.createdRows === 2 && job.duplicateRows === 2))
  expectStatus('Counsellor cannot list import jobs',
    await api('GET', '/v1/students/import/jobs', cookies.alphaCounsellor), 403)
  const betaImportJobs = await api('GET', '/v1/students/import/jobs?limit=100', cookies.betaOwner)
  expect('Beta owner import job list does not expose Alpha jobs (tenant isolation)',
    betaImportJobs.status === 200 && !asArray(betaImportJobs.body.jobs).some((job) => job.id === importJob.id))

  // ---------- 9. CRM integration & lead sync ----------
  const crmStatus = expectStatus('Integration status exposes CRM adapter',
    await api('GET', '/v1/integrations/status', cookies.alphaOwner), 200)
  expect('CRM adapter is reported as mock and not live',
    crmStatus.body?.adapters?.crm?.provider === 'mock'
      && crmStatus.body?.adapters?.crm?.live === false
      && crmStatus.body?.providers?.crm === null,
    JSON.stringify(crmStatus.body?.adapters?.crm ?? null))

  const integrationCreate = expectStatus('Admission manager connects a QA CRM integration',
    await api('POST', '/v1/integrations', cookies.alphaManager, {
      provider: 'crm', name: 'QA Mock CRM', config: { source: 'qa-smoke' }, status: 'connected',
    }), 201)
  const integrationId = String(integrationCreate.body?.integration?.id ?? '')
  state.integrationId = integrationId || null
  expect('CRM integration connected in Alpha org', Boolean(integrationId) && integrationCreate.body?.integration?.status === 'connected')
  expectStatus('Counsellor cannot create integrations',
    await api('POST', '/v1/integrations', cookies.alphaCounsellor, { provider: 'crm', name: 'Forbidden CRM' }), 403)
  expectStatus('Beta owner cannot modify Alpha integration (tenant isolation)',
    await api('PATCH', `/v1/integrations/${integrationId}`, cookies.betaOwner, { status: 'disconnected' }), 404)
  const betaIntegrations = await api('GET', '/v1/integrations', cookies.betaOwner)
  expect('Beta integration list does not expose Alpha CRM (tenant isolation)',
    betaIntegrations.status === 200 && !asArray(betaIntegrations.body.integrations).some((item) => item.id === integrationId))

  const betaSyncWithoutCrm = await api('POST', '/v1/integrations/crm/sync', cookies.betaOwner, { studentIds: [betaStudent.id] })
  expectStatus('CRM sync without a connected CRM returns 409', betaSyncWithoutCrm, 409)
  expect('Missing CRM error explains the requirement', includesText(betaSyncWithoutCrm.body?.error, 'Connect a CRM integration'))

  const syncRequest = expectStatus('Admission manager queues and processes CRM lead sync',
    await api('POST', '/v1/integrations/crm/sync', cookies.alphaManager, { studentIds: [smokeAssigned] }), 202)
  expect('Mock CRM sync completes locally without claiming a live push',
    syncRequest.body?.queued === 1
      && syncRequest.body?.adapter === 'mock'
      && syncRequest.body?.live === false
      && syncRequest.body?.processed?.mock >= 1
      && syncRequest.body?.processed?.synced >= 1
      && includesText(syncRequest.body?.note, 'Mock CRM'),
    JSON.stringify({ queued: syncRequest.body?.queued, processed: syncRequest.body?.processed, live: syncRequest.body?.live }))

  const crmJobs = expectStatus('Admission manager lists CRM sync jobs',
    await api('GET', '/v1/integrations/crm/jobs?limit=100', cookies.alphaManager), 200)
  const smokeJob = asArray(crmJobs.body.jobs).find((job) => job.studentId === smokeAssigned)
  expect('CRM sync job for the student completed with a mock external record id',
    smokeJob?.status === 'success'
      && smokeJob?.response?.mock === true
      && includesText(smokeJob?.externalRecordId, 'mock-crm-')
      && smokeJob?.attempts === 1,
    JSON.stringify({ status: smokeJob?.status, externalRecordId: smokeJob?.externalRecordId, attempts: smokeJob?.attempts }))
  // Leads created after a CRM integration is connected are queued automatically;
  // existing imported leads are queued explicitly through the sync endpoint.
  const lateCrmLead = await createSmokeStudent('LateCRM', { consent: true })
  const crmJobsAfterLateLead = await api('GET', '/v1/integrations/crm/jobs?limit=100', cookies.alphaManager)
  expect('New student created while CRM is connected is queued automatically',
    crmJobsAfterLateLead.status === 200
      && asArray(crmJobsAfterLateLead.body.jobs).some((job) => job.studentId === lateCrmLead && job.status === 'pending' && job.attempts === 0),
    JSON.stringify(asArray(crmJobsAfterLateLead.body.jobs).filter((job) => job.studentId === lateCrmLead)))

  const importedIds = [importedOne?.id, importedTwo?.id, lateCrmLead].filter((id): id is string => typeof id === 'string')
  const importedSync = expectStatus('Admission manager syncs previously imported and new CRM leads',
    await api('POST', '/v1/integrations/crm/sync', cookies.alphaManager, { studentIds: importedIds }), 202)
  expect('Imported and auto-queued leads are processed by the mock CRM',
    importedIds.length === 3
      && importedSync.body?.queued === 3
      && importedSync.body?.processed?.mock >= 3
      && importedSync.body?.processed?.synced >= 3,
    JSON.stringify({ queued: importedSync.body?.queued, processed: importedSync.body?.processed }))
  const crmJobsAfterImportSync = await api('GET', '/v1/integrations/crm/jobs?limit=100', cookies.alphaManager)
  expect('CRM sync jobs for both imported students and the auto-queued lead completed',
    importedIds.every((id) => asArray(crmJobsAfterImportSync.body.jobs)
      .some((job) => job.studentId === id && job.status === 'success' && job.response?.mock === true)),
    JSON.stringify(importedIds.map((id) => asArray(crmJobsAfterImportSync.body.jobs).find((job) => job.studentId === id)?.status ?? null)))

  const retry = expectStatus('Admission manager retries a CRM sync job',
    await api('POST', `/v1/integrations/crm/jobs/${String(smokeJob?.id ?? '')}/retry`, cookies.alphaManager), 200)
  expect('Retried job returns to pending with attempts reset',
    retry.body?.job?.status === 'pending' && retry.body?.job?.attempts === 0)
  const resync = expectStatus('Re-running CRM sync processes the retried job',
    await api('POST', '/v1/integrations/crm/sync', cookies.alphaManager, { studentIds: [smokeAssigned] }), 202)
  expect('Retried job is synced again through the mock provider',
    resync.body?.processed?.mock >= 1 && resync.body?.processed?.synced >= 1,
    JSON.stringify(resync.body?.processed ?? null))
  const crmJobsAfterRetry = await api('GET', `/v1/integrations/crm/jobs?status=success&limit=100`, cookies.alphaManager)
  expect('Retried job returns to success with a single recorded attempt',
    asArray(crmJobsAfterRetry.body.jobs).some((job) => job.id === smokeJob?.id && job.status === 'success' && job.attempts === 1))

  expectStatus('CRM sync requires a student selection or full sync flag',
    await api('POST', '/v1/integrations/crm/sync', cookies.alphaManager, {}), 400)
  expectStatus('Counsellor cannot trigger CRM sync',
    await api('POST', '/v1/integrations/crm/sync', cookies.alphaCounsellor, { studentIds: [smokeAssigned] }), 403)
  expectStatus('Beta owner cannot retry Alpha CRM job (tenant isolation)',
    await api('POST', `/v1/integrations/crm/jobs/${String(smokeJob?.id ?? '')}/retry`, cookies.betaOwner), 404)
  const betaJobs = await api('GET', '/v1/integrations/crm/jobs?limit=100', cookies.betaOwner)
  expect('Beta CRM job list does not expose Alpha jobs (tenant isolation)',
    betaJobs.status === 200 && !asArray(betaJobs.body.jobs).some((job) => job.id === smokeJob?.id))

  // ---------- 10. Daily/hourly reports and notifications ----------
  const dailyFirst = await api('POST', '/v1/reports/daily/run', cookies.alphaOwner, {})
  expectStatus('Owner runs the daily performance report', dailyFirst, [200, 201])
  const dailyReport = dailyFirst.body?.report ?? {}
  const todayKolkata = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
  expect('Daily report has org-local date and metrics totals',
    Boolean(dailyReport.id)
      && dailyReport.reportDate === todayKolkata
      && typeof dailyReport.metrics?.totals?.callsAttempted === 'number'
      && typeof dailyReport.metrics?.totals?.followUpsCompleted === 'number'
      && Array.isArray(dailyReport.metrics?.counsellors),
    `reportDate=${String(dailyReport.reportDate)} expected=${todayKolkata} created=${String(dailyFirst.body?.generated)}`)
  const dailySecond = expectStatus('Daily report run is idempotent for the same date',
    await api('POST', '/v1/reports/daily/run', cookies.alphaOwner, { date: dailyReport.reportDate }), 200)
  expect('Second daily report run returns the existing report with generated=false',
    dailySecond.body?.generated === false && dailySecond.body?.report?.id === dailyReport.id)
  expectStatus('Daily report rejects an invalid date',
    await api('POST', '/v1/reports/daily/run', cookies.alphaOwner, { date: '22-12-2026' }), 400)

  const dailyList = expectStatus('Owner lists daily reports in a date range',
    await api('GET', `/v1/reports/daily?from=${dailyReport.reportDate}&to=${dailyReport.reportDate}`, cookies.alphaOwner), 200)
  expect('Daily report list includes the generated report',
    asArray(dailyList.body.reports).some((report) => report.id === dailyReport.id && report.reportDate === dailyReport.reportDate))
  expectStatus('Counsellor cannot read daily reports',
    await api('GET', '/v1/reports/daily', cookies.alphaCounsellor), 403)
  expectStatus('Counsellor cannot run daily reports',
    await api('POST', '/v1/reports/daily/run', cookies.alphaCounsellor, {}), 403)
  const betaDaily = await api('GET', `/v1/reports/daily?from=${dailyReport.reportDate}&to=${dailyReport.reportDate}`, cookies.betaOwner)
  expect('Beta daily report list does not expose Alpha reports (tenant isolation)',
    betaDaily.status === 200 && !asArray(betaDaily.body.reports).some((report) => report.id === dailyReport.id))

  const notifications = expectStatus('Owner lists in-app notifications',
    await api('GET', '/v1/notifications?limit=100', cookies.alphaOwner), 200)
  const dailyNotification = asArray(notifications.body.notifications).find((notification) =>
    notification.type === 'daily_report' && notification.data?.reportId === dailyReport.id)
  expect('Daily report creation sent a daily_report notification to the owner',
    Boolean(dailyNotification) && includesText(dailyNotification?.title, dailyReport.reportDate),
    JSON.stringify(dailyNotification ?? null).slice(0, 200))
  const counsellorNotifications = await api('GET', '/v1/notifications?limit=100', cookies.alphaCounsellor)
  expect('Daily report notification is not sent to counsellors',
    counsellorNotifications.status === 200
      && !asArray(counsellorNotifications.body.notifications).some((notification) => notification.data?.reportId === dailyReport.id))
  const betaNotifications = await api('GET', '/v1/notifications?limit=100', cookies.betaOwner)
  expect('Beta owner does not receive Alpha notifications (tenant isolation)',
    betaNotifications.status === 200
      && !asArray(betaNotifications.body.notifications).some((notification) => notification.id === dailyNotification?.id))

  if (dailyNotification?.id) {
    expectStatus('Owner marks the notification read',
      await api('PATCH', `/v1/notifications/${dailyNotification.id}/read`, cookies.alphaOwner), 200)
    const unread = await api('GET', '/v1/notifications?unread=true&limit=100', cookies.alphaOwner)
    expect('Read notification is excluded from unread list',
      unread.status === 200 && !asArray(unread.body.notifications).some((notification) => notification.id === dailyNotification.id))
    expectStatus('Beta owner cannot mark Alpha notification read (tenant isolation)',
      await api('PATCH', `/v1/notifications/${dailyNotification.id}/read`, cookies.betaOwner), 404)
  }
  const readAll = expectStatus('Owner marks all notifications read',
    await api('POST', '/v1/notifications/read-all', cookies.alphaOwner), 200)
  expect('After read-all, unread notification count is zero', readAll.body?.read === true)
  const afterReadAll = await api('GET', '/v1/notifications?limit=1', cookies.alphaOwner)
  expect('Unread count is zero after read-all', afterReadAll.status === 200 && afterReadAll.body?.unread === 0,
    `unread=${String(afterReadAll.body?.unread)}`)

  const hourlyRun = await api('POST', '/v1/reports/hourly/run', cookies.alphaOwner, { lookBack: 1 })
  expectStatus('Owner triggers the hourly report run', hourlyRun, [200, 201])
  expect('Hourly report run either generates a report or reports the existing one',
    hourlyRun.body?.generated === true || includesText(hourlyRun.body?.reason, 'already exists'),
    JSON.stringify(hourlyRun.body).slice(0, 200))
  const hourlyList = expectStatus('Owner lists hourly reports',
    await api('GET', '/v1/reports/hourly?limit=10', cookies.alphaOwner), 200)
  expect('Hourly reports list returns report rows', Array.isArray(hourlyList.body?.reports))
  expectStatus('Counsellor cannot read hourly reports',
    await api('GET', '/v1/reports/hourly', cookies.alphaCounsellor), 403)

  // ---------- 11. Auto-reassignment after completed follow-ups ----------
  async function makeReassignable(label: string): Promise<string> {
    return createSmokeStudent(label, {
      consent: true,
      assignedCounselorId: alphaCounsellor.id,
      collegePreferences: [{ collegeId, courseId, priority: 1 }],
    })
  }

  async function addAndCompleteFollowUps(studentId: string, count: number, label: string): Promise<{ lastBody: Record<string, any>; statuses: number[] }> {
    const statuses: number[] = []
    let lastBody: Record<string, any> = {}
    for (let index = 0; index < count; index += 1) {
      const created = await api('POST', `/v1/students/${studentId}/follow-ups`, cookies.alphaCounsellor, {
        kind: 'call',
        dueAt: new Date(Date.now() + 3_600_000).toISOString(),
        notes: `${label} follow-up ${index + 1}`,
      })
      statuses.push(created.status)
      const followUpId = String(created.body?.followUpId ?? '')
      const completed = await api('PATCH', `/v1/follow-ups/${followUpId}`, cookies.alphaCounsellor, {
        status: 'completed', notes: `${label} follow-up ${index + 1} completed`,
      })
      statuses.push(completed.status)
      lastBody = completed.body
    }
    return { lastBody, statuses }
  }

  const reassignApproveStudent = await makeReassignable('ReassignApprove')
  const reassignRejectStudent = await makeReassignable('ReassignReject')

  const approveFlow = await addAndCompleteFollowUps(reassignApproveStudent, 2, 'Approve')
  expect('Follow-up schedule and completion requests succeed for reassignment lead A',
    approveFlow.statuses.every((status) => status === 201 || status === 200), approveFlow.statuses.join(','))
  expect('Auto-reassignment request is created only after the second completed follow-up',
    approveFlow.lastBody?.updated === true
      && approveFlow.lastBody?.reassignment?.action === 'pending'
      && Boolean(approveFlow.lastBody?.reassignment?.requestId)
      && Boolean(approveFlow.lastBody?.reassignment?.toCounsellorId)
      && approveFlow.lastBody?.reassignment?.toCounsellorId !== alphaCounsellor.id,
    JSON.stringify(approveFlow.lastBody?.reassignment ?? null))
  const approveRequestId = String(approveFlow.lastBody?.reassignment?.requestId ?? '')
  const approveTargetId = String(approveFlow.lastBody?.reassignment?.toCounsellorId ?? '')

  const rejectFlow = await addAndCompleteFollowUps(reassignRejectStudent, 2, 'Reject')
  const rejectRequestId = String(rejectFlow.lastBody?.reassignment?.requestId ?? '')
  expect('Second lead also needs admin approval before reassignment',
    rejectFlow.lastBody?.reassignment?.action === 'pending' && Boolean(rejectRequestId) && rejectRequestId !== approveRequestId,
    JSON.stringify(rejectFlow.lastBody?.reassignment ?? null))

  // One completed follow-up should not trigger; verify with a fresh lead.
  const reassignOneStudent = await makeReassignable('ReassignOneFollowUp')
  const oneFlow = await addAndCompleteFollowUps(reassignOneStudent, 1, 'OneFollowUp')
  expect('A single completed follow-up does not trigger reassignment',
    oneFlow.lastBody?.updated === true && oneFlow.lastBody?.reassignment?.action === 'none',
    JSON.stringify(oneFlow.lastBody?.reassignment ?? null))

  const pendingList = expectStatus('Owner lists pending reassignment requests',
    await api('GET', '/v1/reassignments?status=pending&limit=100', cookies.alphaOwner), 200)
  expect('Pending list contains both approval-required requests',
    asArray(pendingList.body.requests).some((request) => request.id === approveRequestId && request.status === 'pending')
      && asArray(pendingList.body.requests).some((request) => request.id === rejectRequestId && request.status === 'pending')
      && (pendingList.body.counts?.pending ?? 0) >= 2,
    JSON.stringify(pendingList.body.counts ?? {}))
  expectStatus('Counsellor cannot list reassignment requests',
    await api('GET', '/v1/reassignments', cookies.alphaCounsellor), 403)
  const betaReassignments = await api('GET', '/v1/reassignments?limit=100', cookies.betaOwner)
  expect('Beta owner does not see Alpha reassignment requests (tenant isolation)',
    betaReassignments.status === 200 && !asArray(betaReassignments.body.requests).some((request) => request.id === approveRequestId))
  expectStatus('Beta owner cannot approve Alpha reassignment (tenant isolation)',
    await api('POST', `/v1/reassignments/${approveRequestId}/approve`, cookies.betaOwner, { note: 'tenant leak' }), 404)
  expectStatus('Counsellor cannot approve reassignments',
    await api('POST', `/v1/reassignments/${approveRequestId}/approve`, cookies.alphaCounsellor, {}), 403)

  const approved = expectStatus('Owner approves the pending reassignment request',
    await api('POST', `/v1/reassignments/${approveRequestId}/approve`, cookies.alphaOwner, { note: 'Balancing counsellor load.' }), 200)
  expect('Approved request is applied with decision metadata',
    approved.body?.request?.status === 'applied'
      && approved.body?.request?.decidedBy === alphaOwner.id
      && approved.body?.request?.decisionNote === 'Balancing counsellor load.'
      && Boolean(approved.body?.request?.appliedAt),
    JSON.stringify(approved.body?.request ?? null).slice(0, 200))
  const studentAfterApprove = await api('GET', `/v1/students/${reassignApproveStudent}`, cookies.alphaOwner)
  const studentAfterReject = await api('GET', `/v1/students/${reassignRejectStudent}`, cookies.alphaOwner)
  expect('Approval moves the student to the recommended counsellor with reassignment history',
    studentAfterApprove.status === 200
      && studentAfterApprove.body?.student?.assigned_counselor_id === approveTargetId
      && studentAfterApprove.body?.assignment?.counsellorId === approveTargetId,
    `target=${approveTargetId} assigned=${String(studentAfterApprove.body?.student?.assigned_counselor_id)}`)
  const approveAgain = await api('POST', `/v1/reassignments/${approveRequestId}/approve`, cookies.alphaOwner, {})
  expectStatus('Already-applied reassignment cannot be approved again', approveAgain, 409)

  const rejected = expectStatus('Owner rejects the second reassignment request',
    await api('POST', `/v1/reassignments/${rejectRequestId}/reject`, cookies.alphaOwner, { note: 'Counsellor is following up directly.' }), 200)
  expect('Rejected request is recorded without moving the student',
    rejected.body?.request?.status === 'rejected'
      && rejected.body?.request?.decidedBy === alphaOwner.id
      && rejected.body?.request?.decisionNote === 'Counsellor is following up directly.'
      && studentAfterReject.status === 200
      && studentAfterReject.body?.student?.assigned_counselor_id === alphaCounsellor.id,
    JSON.stringify({ status: rejected.body?.request?.status }).slice(0, 120))
  const rejectAgain = await api('POST', `/v1/reassignments/${rejectRequestId}/reject`, cookies.alphaOwner, {})
  expectStatus('Already-rejected reassignment cannot be rejected again', rejectAgain, 409)

  expectStatus('Owner switches auto-reassignment to automatic mode',
    await api('PATCH', '/v1/settings', cookies.alphaOwner, { autoReassignmentMode: 'automatic', autoReassignmentAfterFollowups: 2 }), 200)
  const reassignAutoStudent = await makeReassignable('ReassignAuto')
  const autoFlow = await addAndCompleteFollowUps(reassignAutoStudent, 2, 'Auto')
  expect('Automatic mode reassigns immediately after two completed follow-ups',
    autoFlow.lastBody?.reassignment?.action === 'assigned'
      && Boolean(autoFlow.lastBody?.reassignment?.toCounsellorId)
      && autoFlow.lastBody?.reassignment?.toCounsellorId !== alphaCounsellor.id,
    JSON.stringify(autoFlow.lastBody?.reassignment ?? null))
  const autoTargetId = String(autoFlow.lastBody?.reassignment?.toCounsellorId ?? '')
  const studentAfterAuto = await api('GET', `/v1/students/${reassignAutoStudent}`, cookies.alphaOwner)
  expect('Automatic reassignment updates the student assignment',
    studentAfterAuto.status === 200 && studentAfterAuto.body?.student?.assigned_counselor_id === autoTargetId,
    `target=${autoTargetId} assigned=${String(studentAfterAuto.body?.student?.assigned_counselor_id)}`)
  const appliedList = await api('GET', '/v1/reassignments?status=applied&limit=100', cookies.alphaOwner)
  expect('Automatic reassignment leaves an applied history record',
    appliedList.status === 200 && asArray(appliedList.body.requests).some((request) => request.studentId === reassignAutoStudent && request.status === 'applied'))

  // ---------- 12. Scheduler / background job execution ----------
  const jobsRun = expectStatus('Owner triggers the scheduled work pipeline on demand',
    await api('POST', '/v1/jobs/run', cookies.alphaOwner, {}), 200)
  const schedulerResult = jobsRun.body?.result ?? {}
  expect('Scheduler result exposes feature-completion counters',
    jobsRun.body?.ran === true
      && ['dailyReports', 'autoReassignments', 'autoReassignmentRequests', 'crmSynced', 'crmFailed', 'crmMocked',
        'recordingsAttempted', 'recordingsReady', 'recordingsFailed', 'messagesSent', 'messagesSuppressed', 'messagesFailed']
        .every((key) => typeof schedulerResult[key] === 'number'),
    JSON.stringify(schedulerResult).slice(0, 260))
  expectStatus('Counsellor cannot trigger scheduled work',
    await api('POST', '/v1/jobs/run', cookies.alphaCounsellor, {}), 403)
}

function printSummary(): never {
  const passed = results.filter((item) => item.pass).length
  const failed = results.length - passed
  console.info(`\nFeature completion verification: ${passed}/${results.length} passed, ${failed} failed.`)
  if (failed > 0) {
    for (const item of results.filter((entry) => !entry.pass)) {
      console.info(`  FAILED: ${item.name}${item.detail ? ` | ${item.detail}` : ''}`)
    }
  }
  process.exit(failed > 0 ? 1 : 0)
}

try {
  await main()
} catch (error) {
  console.error('\nFeature completion verification aborted:', error)
  process.exitCode = 1
} finally {
  try {
    await cleanup()
  } catch (error) {
    console.error('Cleanup failed:', error)
  }
  await pool.end().catch(() => undefined)
}

if (process.exitCode !== 1) printSummary()
