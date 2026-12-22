/**
 * Usage: npm run fixtures:verify
 *
 * Requires the seeded QA fixtures (`npm run fixtures:seed`) and a running API
 * (`npm run dev`). Logs in as every fixture role and checks tenant isolation,
 * role restrictions and authentication through real HTTP requests. Exits with
 * code 1 if any check fails.
 */
import { defaultQaFixturePassword, qaFixtures, type QaOrganizationFixture, type QaRole, type QaUserFixture } from './fixtures.js'

const baseUrl = (process.env.QA_API_URL ?? 'http://localhost:8080').replace(/\/$/, '')
const password = process.env.QA_FIXTURE_PASSWORD ?? defaultQaFixturePassword

interface ApiResponse {
  status: number
  body: Record<string, unknown>
  setCookie: string | null
}

const results: Array<{ name: string; pass: boolean; detail: string }> = []

function record(name: string, pass: boolean, detail = ''): void {
  results.push({ name, pass, detail })
  console.info(`${pass ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`)
}

function expectStatus(name: string, response: ApiResponse, expected: number): ApiResponse {
  record(name, response.status === expected, `HTTP ${response.status}${response.status === expected ? '' : ` (expected ${expected})`}`)
  return response
}

function expect(name: string, condition: boolean, detail = ''): void {
  record(name, condition, detail)
}

async function api(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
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
  const text = await response.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? JSON.parse(text) as Record<string, unknown> : {}
  } catch {
    parsed = { raw: text }
  }
  const headersWithCookies = response.headers as Headers & { getSetCookie?: () => string[] }
  const setCookies = headersWithCookies.getSetCookie?.() ?? (response.headers.get('set-cookie') ? [response.headers.get('set-cookie') as string] : [])
  const first = setCookies[0]
  return {
    status: response.status,
    body: parsed,
    setCookie: first ? first.split(';')[0].trim() : null,
  }
}

function user(org: QaOrganizationFixture, role: QaRole): QaUserFixture {
  const found = org.users.find((item) => item.role === role)
  if (!found) throw new Error(`Missing ${role} fixture for ${org.name}.`)
  return found
}

function studentIds(response: ApiResponse): string[] {
  const rows = response.body.students
  if (!Array.isArray(rows)) return []
  return rows.map((row) => String((row as { id?: unknown }).id ?? ''))
}

function sameIds(actual: string[], expected: string[]): boolean {
  return actual.length === expected.length && [...actual].sort().join(',') === [...expected].sort().join(',')
}

async function login(fixtureUser: QaUserFixture): Promise<{ cookie: string | null; body: Record<string, unknown> }> {
  const response = await api('POST', '/v1/auth/login', undefined, { email: fixtureUser.email, password })
  return { cookie: response.setCookie, body: response.body }
}

async function main(): Promise<void> {
  const alpha = qaFixtures[0]
  const beta = qaFixtures[1]
  const alphaOwner = user(alpha, 'owner')
  const alphaManager = user(alpha, 'admission_manager')
  const alphaCounsellor = user(alpha, 'counselor')
  const betaOwner = user(beta, 'owner')
  const betaCounsellor = user(beta, 'counselor')
  const [alphaAssigned, alphaUnassigned] = alpha.students
  const [betaAssigned] = beta.students

  expectStatus('API health check', await api('GET', '/healthz'), 200)

  const unauth = await api('GET', '/v1/students')
  expectStatus('Unauthenticated student list is rejected', unauth, 401)

  const sessions = new Map<string, string>()
  for (const fixtureUser of [...alpha.users, ...beta.users]) {
    const { cookie, body } = await login(fixtureUser)
    const session = (body.session ?? {}) as Record<string, unknown>
    const ok = Boolean(cookie)
      && session.role === fixtureUser.role
      && session.organizationId === fixtureUser.organizationId
      && session.email === fixtureUser.email
    record(`Login as ${fixtureUser.role} (${fixtureUser.email})`, ok, ok ? 'session matches fixture' : `HTTP session mismatch: ${JSON.stringify(session)}`)
    if (cookie) sessions.set(fixtureUser.email, cookie)
  }

  const cookieFor = (fixtureUser: QaUserFixture): string => {
    const cookie = sessions.get(fixtureUser.email)
    if (!cookie) throw new Error(`No session for ${fixtureUser.email}; login failed earlier.`)
    return cookie
  }

  // --- Tenant isolation -----------------------------------------------------
  const alphaList = expectStatus('Org A owner lists only Org A students', await api('GET', '/v1/students?limit=200', cookieFor(alphaOwner)), 200)
  expect('Org A list contains both Alpha students and no Beta students',
    sameIds(studentIds(alphaList), alpha.students.map((item) => item.id)),
    `ids=${studentIds(alphaList).join(',')} total=${String(alphaList.body.total)}`)

  const betaList = expectStatus('Org B owner lists only Org B students', await api('GET', '/v1/students?limit=200', cookieFor(betaOwner)), 200)
  expect('Org B list contains both Beta students and no Alpha students',
    sameIds(studentIds(betaList), beta.students.map((item) => item.id)),
    `ids=${studentIds(betaList).join(',')} total=${String(betaList.body.total)}`)

  expectStatus('Org A owner cannot request Org B students via query',
    await api('GET', `/v1/students?organizationId=${beta.id}`, cookieFor(alphaOwner)), 403)
  const headerProbe = await fetch(`${baseUrl}/v1/students?limit=200`, {
    headers: { Cookie: cookieFor(alphaOwner), 'x-organization-id': beta.id, Accept: 'application/json' },
  })
  record('Org A owner cannot override tenant with x-organization-id header', headerProbe.status === 403, `HTTP ${headerProbe.status}`)

  expectStatus('Org A owner cannot read Org B student detail',
    await api('GET', `/v1/students/${betaAssigned.id}`, cookieFor(alphaOwner)), 404)
  expectStatus('Org A owner cannot read Org B college detail',
    await api('GET', `/v1/colleges/${beta.college.id}`, cookieFor(alphaOwner)), 404)

  const alphaColleges = expectStatus('Org A owner lists only Org A colleges', await api('GET', '/v1/colleges', cookieFor(alphaOwner)), 200)
  const collegeIds = Array.isArray(alphaColleges.body.colleges)
    ? (alphaColleges.body.colleges as Array<{ id?: string }>).map((item) => String(item.id))
    : []
  expect('Org A college list includes Alpha college only', collegeIds.length === 1 && collegeIds[0] === alpha.college.id, `ids=${collegeIds.join(',')}`)

  expectStatus('Org A owner cannot read Org B workspace',
    await api('GET', `/v1/workspaces/${beta.id}`, cookieFor(alphaOwner)), 403)
  expectStatus('Org A owner cannot change Org B settings',
    await api('PATCH', `/v1/settings?organizationId=${beta.id}`, cookieFor(alphaOwner), { workdayEnd: '18:00' }), 403)

  const betaSettings = await api('GET', '/v1/settings', cookieFor(betaOwner))
  const betaSettingsRow = (betaSettings.body.settings ?? {}) as Record<string, unknown>
  expect('Org B settings remain unchanged after blocked cross-tenant write',
    betaSettings.status === 200 && String(betaSettingsRow.workdayEnd ?? '').startsWith('17:00'),
    `workdayEnd=${String(betaSettingsRow.workdayEnd)}`)

  expectStatus('Org A manager cannot add Org B college as a student preference',
    await api('POST', `/v1/students/${alphaAssigned.id}/college-preferences`, cookieFor(alphaManager), { collegeId: beta.college.id }), 404)

  // --- Role restrictions ----------------------------------------------------
  const alphaOwnerSettings = await api('GET', '/v1/settings', cookieFor(alphaOwner))
  expect('Default workday end is 17:00', alphaOwnerSettings.status === 200
    && String(((alphaOwnerSettings.body.settings ?? {}) as Record<string, unknown>).workdayEnd ?? '').startsWith('17:00'),
    `workdayEnd=${String(((alphaOwnerSettings.body.settings ?? {}) as Record<string, unknown>).workdayEnd)}`)

  expectStatus('Admission manager can read settings',
    await api('GET', '/v1/settings', cookieFor(alphaManager)), 200)
  expectStatus('Admission manager can update settings (config role)',
    await api('PATCH', '/v1/settings', cookieFor(alphaManager), { workdayEnd: '17:00' }), 200)
  expectStatus('Admission manager can read reports overview',
    await api('GET', '/v1/reports/overview', cookieFor(alphaManager)), 200)
  expectStatus('Admission manager cannot access platform admin organizations',
    await api('GET', '/v1/platform/organizations', cookieFor(alphaManager)), 403)
  expectStatus('Org owner cannot access platform admin organizations',
    await api('GET', '/v1/platform/organizations', cookieFor(alphaOwner)), 403)

  expectStatus('Owner can manage team', await api('GET', '/v1/team', cookieFor(alphaOwner)), 200)

  const counsellorList = expectStatus('Counsellor only lists assigned students',
    await api('GET', '/v1/students?limit=200', cookieFor(alphaCounsellor)), 200)
  expect('Counsellor list contains only the assigned Alpha student',
    sameIds(studentIds(counsellorList), [alphaAssigned.id]),
    `ids=${studentIds(counsellorList).join(',')} total=${String(counsellorList.body.total)}`)

  expectStatus('Counsellor can read assigned student',
    await api('GET', `/v1/students/${alphaAssigned.id}`, cookieFor(alphaCounsellor)), 200)
  expectStatus('Counsellor cannot read unassigned student in same organization',
    await api('GET', `/v1/students/${alphaUnassigned.id}`, cookieFor(alphaCounsellor)), 403)
  expectStatus('Counsellor cannot read another organization student',
    await api('GET', `/v1/students/${betaAssigned.id}`, cookieFor(alphaCounsellor)), 404)
  expectStatus('Counsellor cannot create colleges',
    await api('POST', '/v1/colleges', cookieFor(alphaCounsellor), { name: 'Unauthorized QA College' }), 403)
  expectStatus('Counsellor cannot update settings',
    await api('PATCH', '/v1/settings', cookieFor(alphaCounsellor), { workdayEnd: '18:00' }), 403)
  expectStatus('Counsellor cannot read audit logs',
    await api('GET', '/v1/audit-logs', cookieFor(alphaCounsellor)), 403)
  expectStatus('Counsellor cannot manage team',
    await api('GET', '/v1/team', cookieFor(alphaCounsellor)), 403)

  // Org B counselor is scoped to Org B too.
  const betaCounsellorList = expectStatus('Org B counsellor only lists Org B assigned students',
    await api('GET', '/v1/students?limit=200', cookieFor(betaCounsellor)), 200)
  expect('Org B counsellor sees only Beta assigned student',
    sameIds(studentIds(betaCounsellorList), [betaAssigned.id]),
    `ids=${studentIds(betaCounsellorList).join(',')}`)

  // --- Session lifecycle ----------------------------------------------------
  expectStatus('Logout succeeds', await api('POST', '/v1/auth/logout', cookieFor(alphaOwner)), 200)
  expectStatus('Logged-out session is rejected', await api('GET', '/v1/auth/me', cookieFor(alphaOwner)), 401)

  // Best-effort cleanup of remaining Redis sessions; not part of assertions.
  for (const [email, cookie] of sessions) {
    if (email === alphaOwner.email) continue
    await api('POST', '/v1/auth/logout', cookie).catch(() => undefined)
  }
}

function printSummary(): never {
  const passed = results.filter((item) => item.pass).length
  const failed = results.length - passed
  console.info(`\nQA fixture verification: ${passed}/${results.length} passed, ${failed} failed.`)
  if (failed > 0) {
    for (const item of results.filter((entry) => !entry.pass)) {
      console.info(`  FAILED: ${item.name}${item.detail ? ` | ${item.detail}` : ''}`)
    }
  }
  process.exit(failed > 0 ? 1 : 0)
}

try {
  await main()
  printSummary()
} catch (error) {
  console.error('\nQA fixture verification aborted:', error)
  process.exit(1)
}
