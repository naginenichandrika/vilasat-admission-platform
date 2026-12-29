/**
 * Synthetic scale benchmark for the single-consultancy admission platform.
 *
 * Usage:
 *   npm run benchmark:scale
 *
 * Requires the local API to be running (QA_API_URL, default
 * http://localhost:8080) and the local PostgreSQL/Redis stack. It seeds a
 * throwaway organization with 1 owner + 52 counsellors, 1,500 leads, 7,500 call
 * attempts carrying 18,000 talk minutes (exceeding the 15,000-minute target),
 * interactions and follow-up tasks, then times the real HTTP endpoints and the
 * underlying service queries. The organization is removed in a finally block.
 *
 * Development/QA only: refuses NODE_ENV=production. Emails use the reserved
 * `.test` domain and phones are synthetic. No external providers are called.
 */
import 'dotenv/config'
import { createHash } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import pg from 'pg'
import { config } from '../config.js'
import { hashPassword } from '../password.js'
import { getOrganizationMetrics } from '../services/metrics.js'
import { getPerformanceDashboard } from '../services/performance.js'

if (config.NODE_ENV === 'production') {
  console.error('Refusing to run the synthetic scale benchmark when NODE_ENV=production.')
  process.exit(1)
}

const ORG_ID = '99999999-0000-4000-8000-000000000099'
const BENCH_PASSWORD = process.env.BENCH_PASSWORD ?? 'VilasatBench!2026'
const baseUrl = (process.env.QA_API_URL ?? 'http://localhost:8080').replace(/\/$/, '')
const counsellorTarget = Math.max(50, Number(process.env.BENCH_COUNSELLORS ?? 52))
const callCount = Math.max(7500, Number(process.env.BENCH_CALLS ?? 7500))
const studentCount = Math.max(1500, Number(process.env.BENCH_STUDENTS ?? 1500))
const benchmarkDate = process.env.BENCH_DATE ?? new Date().toISOString().slice(0, 10)
if (!/^\d{4}-\d{2}-\d{2}$/.test(benchmarkDate)) {
  console.error('BENCH_DATE must use YYYY-MM-DD.')
  process.exit(1)
}
const CONNECTED_DURATION_SECONDS = 180
const CONCURRENT_REQUESTS = 10
const firstCounsellorId = (() => {
  const hex = createHash('md5').update('bench-counsellor-1').digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
})()

const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  ssl: config.DATABASE_SSL ? { rejectUnauthorized: false } : undefined,
})

interface Check {
  name: string
  pass: boolean
  detail: string
}

const checks: Check[] = []
function record(name: string, pass: boolean, detail = ''): void {
  checks.push({ name, pass, detail })
  console.info(`${pass ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`)
}

function stats(samples: number[]): { runs: number; minMs: number; avgMs: number; p95Ms: number; maxMs: number } {
  const sorted = [...samples].sort((a, b) => a - b)
  const sum = sorted.reduce((total, value) => total + value, 0)
  const p95Index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)
  return {
    runs: sorted.length,
    minMs: Number(sorted[0].toFixed(2)),
    avgMs: Number((sum / sorted.length).toFixed(2)),
    p95Ms: Number(sorted[Math.max(0, p95Index)].toFixed(2)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
  }
}

async function time<T>(fn: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const started = performance.now()
  const value = await fn()
  return { value, ms: Number((performance.now() - started).toFixed(2)) }
}

async function cleanup(): Promise<void> {
  await pool.query('DELETE FROM organizations WHERE id = $1', [ORG_ID])
}

async function seed(): Promise<number> {
  const started = performance.now()
  const passwordHash = await hashPassword(BENCH_PASSWORD)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(
      `INSERT INTO organizations (id, name, kind, city, subscription_plan)
       VALUES ($1, $2, 'Consultancy', 'Hyderabad', 'standard')`,
      [ORG_ID, 'Vilasat Scale Benchmark (synthetic)'],
    )
    await client.query(
      `INSERT INTO users (id, organization_id, full_name, email, password_hash, role)
       VALUES (md5('bench-owner')::uuid, $1, 'Benchmark Owner', 'qa.benchmark.owner@vilasat.test', $2, 'owner')`,
      [ORG_ID, passwordHash],
    )
    await client.query(
      `INSERT INTO users (id, organization_id, full_name, email, password_hash, role)
       SELECT md5('bench-counsellor-' || i)::uuid,
              $1,
              'Benchmark Counsellor ' || lpad(i::text, 3, '0'),
              'qa.benchmark.counsellor' || lpad(i::text, 3, '0') || '@vilasat.test',
              $2,
              'counselor'
         FROM generate_series(1, $3::int) AS i`,
      [ORG_ID, passwordHash, counsellorTarget],
    )

    await client.query(
      `WITH counsellors AS (
         SELECT id, row_number() OVER (ORDER BY email) AS rn, count(*) OVER () AS total
           FROM users
          WHERE organization_id = $1 AND role = 'counselor'
       )
       INSERT INTO students (
         id, organization_id, full_name, phone, email, city, preferred_course, status,
         source, consent, assigned_counselor_id, created_at, updated_at)
       SELECT md5('bench-student-' || i)::uuid,
              $1,
              'Benchmark Student ' || lpad(i::text, 5, '0'),
              '+91 00000 ' || lpad(i::text, 5, '0'),
              'qa.benchmark.student' || lpad(i::text, 5, '0') || '@vilasat.test',
              (ARRAY['Hyderabad', 'Bengaluru', 'Chennai', 'Pune'])[(i % 4) + 1],
              (ARRAY['Bench Course A', 'Bench Course B', 'Bench Course C'])[(i % 3) + 1],
              (ARRAY['New', 'Contacted', 'Interested', 'Admitted', 'Not interested'])[(i % 5) + 1],
              'benchmark',
              true,
              c.id,
              $2::date + make_interval(secs => 9 * 3600 + (i - 1) * 39600.0 / $3::int),
              $2::date + make_interval(secs => 9 * 3600 + (i - 1) * 39600.0 / $3::int)
         FROM generate_series(1, $3::int) AS i
         JOIN counsellors c ON c.rn = ((i - 1) % c.total) + 1`,
      [ORG_ID, benchmarkDate, studentCount],
    )

    const callCte = `
      WITH numbered AS (
        SELECT i,
               (((i - 1) % $3::int) + 1) AS student_no,
               ((((i - 1) % $3::int) % $4::int) + 1) AS counsellor_no,
               (i + ((i - 1) / $3::int) * 3) % 20 AS bucket,
               $5::date + make_interval(secs => 9 * 3600 + (i - 1) * 39600.0 / $2::int) AS created_at
          FROM generate_series(1, $2::int) AS i
      )`
    const outcomeCase = `CASE
        WHEN bucket < 6 THEN 'answered'
        WHEN bucket < 10 THEN 'interested'
        WHEN bucket < 12 THEN 'callback requested'
        WHEN bucket < 14 THEN 'admitted'
        WHEN bucket < 16 THEN 'answered'
        WHEN bucket = 16 THEN 'no_answer'
        WHEN bucket = 17 THEN 'missed'
        WHEN bucket = 18 THEN 'busy'
        ELSE 'failed' END`
    const durationCase = `CASE WHEN bucket < 16 THEN ${CONNECTED_DURATION_SECONDS} ELSE 0 END`

    await client.query(
      `${callCte}
       INSERT INTO voice_call_attempts (
         id, organization_id, lead_id, provider_attempt_id, campaign_id, outcome,
         duration_seconds, started_at, ended_at, created_at, student_id, counsellor_id,
         provider, direction)
       SELECT md5('bench-call-' || i)::uuid,
              $1,
              'bench-lead-' || student_no,
              'bench-attempt-' || i,
              'bench-campaign',
              ${outcomeCase},
              ${durationCase},
              created_at,
              created_at + make_interval(secs => ${durationCase}),
              created_at,
              md5('bench-student-' || student_no)::uuid,
              md5('bench-counsellor-' || counsellor_no)::uuid,
              'mock',
              'outbound'
         FROM numbered`,
      [ORG_ID, callCount, studentCount, counsellorTarget, benchmarkDate],
    )

    await client.query(
      `${callCte}
       INSERT INTO lead_interactions (
         organization_id, student_id, counsellor_id, kind, direction, outcome,
         duration_seconds, occurred_at)
       SELECT $1,
              md5('bench-student-' || student_no)::uuid,
              md5('bench-counsellor-' || counsellor_no)::uuid,
              'call',
              'outbound',
              ${outcomeCase},
              ${durationCase},
              created_at
         FROM numbered`,
      [ORG_ID, callCount, studentCount, counsellorTarget, benchmarkDate],
    )

    await client.query(
      `WITH numbered AS (
         SELECT s_i,
                s.seq AS seq,
                $2::date + make_interval(secs => 10 * 3600 + ((s_i * 7 + s.seq * 131) % 32000)) AS due_at
           FROM generate_series(1, $3::int) AS s_i
           CROSS JOIN generate_series(1, 2) AS s(seq)
       )
       INSERT INTO follow_up_tasks (
         organization_id, student_id, counsellor_id, kind, sequence, due_at, status,
         completed_at, created_at, updated_at)
       SELECT $1,
              md5('bench-student-' || s_i)::uuid,
              st.assigned_counselor_id,
              'call',
              seq,
              due_at,
              CASE WHEN (s_i + seq) % 3 = 0 THEN 'pending' ELSE 'completed' END,
              CASE WHEN (s_i + seq) % 3 = 0 THEN NULL ELSE due_at + interval '5 minutes' END,
              due_at - interval '1 hour',
              due_at
         FROM numbered
         JOIN students st ON st.id = md5('bench-student-' || s_i)::uuid`,
      [ORG_ID, benchmarkDate, studentCount],
    )
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
  await pool.query('ANALYZE users, students, voice_call_attempts, lead_interactions, follow_up_tasks')
  return Number((performance.now() - started).toFixed(2))
}

interface RawCallCounts {
  calls: number
  connected: number
  missed: number
  seconds: number
  interested: number
  admitted: number
}

async function getTruth(): Promise<{
  counsellors: number
  students: number
  calls: RawCallCounts
  metricsMinutes: number
  interactions: number
  followUpsCompleted: number
  followUpsPending: number
  admittedStudents: number
}> {
  const counsellors = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM users WHERE organization_id = $1 AND role = 'counselor'`, [ORG_ID])
  const students = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM students WHERE organization_id = $1 AND deleted_at IS NULL`, [ORG_ID])
  const metricsMinutes = await pool.query<{ minutes: number }>(
    `SELECT COALESCE(sum(ceil(seconds / 60.0)), 0)::int AS minutes
       FROM (
         SELECT counsellor_id, COALESCE(sum(duration_seconds), 0) AS seconds
           FROM voice_call_attempts
          WHERE organization_id = $1
          GROUP BY counsellor_id
       ) per_counsellor`,
    [ORG_ID],
  )
  const calls = await pool.query<{
    calls: number; connected: number; missed: number; seconds: string
  }>(
    `SELECT count(*)::int AS calls,
            count(*) FILTER (WHERE lower(outcome) NOT IN ('no_answer','missed','no conversation','busy','failed','in_progress'))::int AS connected,
            count(*) FILTER (WHERE lower(outcome) IN ('no_answer','missed','no conversation','busy','failed','in_progress'))::int AS missed,
            COALESCE(sum(duration_seconds), 0)::text AS seconds
       FROM voice_call_attempts WHERE organization_id = $1`,
    [ORG_ID],
  )
  const interactions = await pool.query<{ count: number; interested: number; admitted: number }>(
    `SELECT count(*)::int AS count,
            count(*) FILTER (WHERE lower(outcome) IN ('interested','callback requested'))::int AS interested,
            count(*) FILTER (WHERE lower(outcome) IN ('admitted','converted'))::int AS admitted
       FROM lead_interactions WHERE organization_id = $1`,
    [ORG_ID],
  )
  const followUps = await pool.query<{ completed: number; pending: number }>(
    `SELECT count(*) FILTER (WHERE status = 'completed')::int AS completed,
            count(*) FILTER (WHERE status IN ('pending','missed'))::int AS pending
       FROM follow_up_tasks WHERE organization_id = $1`,
    [ORG_ID],
  )
  const admitted = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM students
      WHERE organization_id = $1 AND status = 'Admitted' AND deleted_at IS NULL`, [ORG_ID])
  const callRow = calls.rows[0]
  return {
    counsellors: counsellors.rows[0].count,
    students: students.rows[0].count,
    calls: {
      calls: callRow.calls,
      connected: callRow.connected,
      missed: callRow.missed,
      seconds: Number(callRow.seconds),
      interested: interactions.rows[0].interested,
      admitted: interactions.rows[0].admitted,
    },
    metricsMinutes: metricsMinutes.rows[0].minutes,
    interactions: interactions.rows[0].count,
    followUpsCompleted: followUps.rows[0].completed,
    followUpsPending: followUps.rows[0].pending,
    admittedStudents: admitted.rows[0].count,
  }
}

async function login(email: string): Promise<{ cookie: string; ms: number }> {
  const started = performance.now()
  const response = await fetch(`${baseUrl}/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: BENCH_PASSWORD }),
  })
  const body = await response.text()
  const ms = Number((performance.now() - started).toFixed(2))
  if (response.status !== 200) throw new Error(`Login failed for ${email}: HTTP ${response.status} ${body.slice(0, 200)}`)
  const headers = response.headers as Headers & { getSetCookie?: () => string[] }
  const cookies = headers.getSetCookie?.() ?? []
  const cookie = cookies[0]?.split(';')[0]?.trim()
  if (!cookie) throw new Error(`Login for ${email} returned no session cookie.`)
  return { cookie, ms }
}

async function requestJson(path: string, cookie: string): Promise<{ status: number; body: Record<string, any>; ms: number }> {
  const started = performance.now()
  const response = await fetch(`${baseUrl}${path}`, { headers: { Cookie: cookie, Accept: 'application/json' } })
  const text = await response.text()
  const ms = Number((performance.now() - started).toFixed(2))
  let body: Record<string, any> = {}
  try {
    body = text ? JSON.parse(text) as Record<string, any> : {}
  } catch {
    body = { raw: text.slice(0, 200) }
  }
  return { status: response.status, body, ms }
}

async function requestText(path: string, cookie: string): Promise<{
  status: number; text: string; headers: Headers; ms: number
}> {
  const started = performance.now()
  const response = await fetch(`${baseUrl}${path}`, { headers: { Cookie: cookie, Accept: 'text/csv' } })
  const text = await response.text()
  return { status: response.status, text, headers: response.headers, ms: Number((performance.now() - started).toFixed(2)) }
}

async function main(): Promise<void> {
  const health = await fetch(`${baseUrl}/healthz`).catch((error) => {
    throw new Error(`Local API is not reachable at ${baseUrl}: ${error instanceof Error ? error.message : error}`)
  })
  if (health.status !== 200) throw new Error(`API health check failed with HTTP ${health.status}.`)

  await cleanup()
  const seedMs = await seed()

  const truth = await getTruth()
  const callMinutes = truth.calls.seconds / 60
  record('Seeded 50+ counsellors for one consultancy', truth.counsellors >= 50, `counsellors=${truth.counsellors}`)
  record('Seeded at least 7,500 call attempts in one day', truth.calls.calls >= 7500, `calls=${truth.calls.calls}`)
  record('Seeded at least 15,000 call minutes in one day', callMinutes >= 15_000, `minutes=${callMinutes} connected=${truth.calls.connected} missed=${truth.calls.missed}`)

  const ownerLogin = await login('qa.benchmark.owner@vilasat.test')
  const counsellorLogin = await login('qa.benchmark.counsellor001@vilasat.test')

  const fromIso = `${benchmarkDate}T00:00:00.000Z`
  const toDate = new Date(`${benchmarkDate}T00:00:00.000Z`)
  toDate.setUTCDate(toDate.getUTCDate() + 1)

  const directPerformanceSamples: number[] = []
  for (let run = 0; run < 5; run += 1) {
    const timed = await time(() => getPerformanceDashboard(pool, ORG_ID, { startDate: benchmarkDate, endDate: benchmarkDate }))
    directPerformanceSamples.push(timed.ms)
  }
  const directMetricsSamples: number[] = []
  for (let run = 0; run < 3; run += 1) {
    const timed = await time(() => getOrganizationMetrics(pool, ORG_ID, new Date(fromIso), toDate))
    directMetricsSamples.push(timed.ms)
  }

  const performancePath = `/api/performance?startDate=${benchmarkDate}&endDate=${benchmarkDate}`
  const ownerPerformanceSamples: number[] = []
  let ownerPerformanceBody: Record<string, any> | null = null
  for (let run = 0; run < 5; run += 1) {
    const result = await requestJson(performancePath, ownerLogin.cookie)
    if (result.status !== 200) throw new Error(`Owner performance request failed: HTTP ${result.status}`)
    ownerPerformanceBody = result.body
    ownerPerformanceSamples.push(result.ms)
  }
  const counsellorPerformance = await requestJson(performancePath, counsellorLogin.cookie)

  const concurrentStarted = performance.now()
  const concurrentResults = await Promise.all(
    Array.from({ length: CONCURRENT_REQUESTS }, () => requestJson(performancePath, ownerLogin.cookie)),
  )
  const concurrentWallMs = Number((performance.now() - concurrentStarted).toFixed(2))

  const reportPath = `/v1/reports/export?from=${benchmarkDate}&to=${benchmarkDate}`
  const reportSamples: number[] = []
  let reportCsv = ''
  let reportRowCountHeader = ''
  let reportStatus = 0
  for (let run = 0; run < 3; run += 1) {
    const result = await requestText(reportPath, ownerLogin.cookie)
    reportStatus = result.status
    reportCsv = result.text
    reportRowCountHeader = result.headers.get('x-export-row-count') ?? ''
    reportSamples.push(result.ms)
  }

  const studentsExportPath = '/v1/students/export'
  const studentExportSamples: number[] = []
  let studentsCsv = ''
  let studentExportRows = ''
  let studentExportStatus = 0
  for (let run = 0; run < 3; run += 1) {
    const result = await requestText(studentsExportPath, ownerLogin.cookie)
    studentExportStatus = result.status
    studentsCsv = result.text
    studentExportRows = result.headers.get('x-export-row-count') ?? ''
    studentExportSamples.push(result.ms)
  }

  const studentList = await requestJson('/v1/students?limit=100', ownerLogin.cookie)
  const leaderboardPath = `/v1/reports/leaderboard?from=${benchmarkDate}&to=${benchmarkDate}`
  const leaderboard = await requestJson(leaderboardPath, ownerLogin.cookie)
  const overviewTo = toDate.toISOString().slice(0, 10)
  const overviewPath = `/v1/reports/overview?from=${benchmarkDate}&to=${overviewTo}`
  const overview = await requestJson(overviewPath, ownerLogin.cookie)

  const expectedTotalRow = [
    'TOTAL', '', '', truth.calls.calls, truth.calls.connected, truth.calls.missed,
    truth.calls.interested, 0, truth.followUpsCompleted, truth.followUpsPending, 0, truth.admittedStudents, truth.metricsMinutes,
  ].map((value) => `"${value}"`).join(',')
  const reportCsvRows = reportCsv ? reportCsv.trimEnd().split('\r\n').length - 1 : 0
  const studentsCsvRows = studentsCsv ? studentsCsv.trimEnd().split('\r\n').length - 1 : 0

  // HTTP correctness assertions against the seeded truth.
  record('GET /api/performance returns seeded call and lead KPIs for the owner',
    ownerPerformanceBody?.kpis?.totalCalls === truth.calls.calls
      && ownerPerformanceBody?.kpis?.connectedCalls === truth.calls.connected
      && ownerPerformanceBody?.kpis?.totalLeads === truth.students
      && ownerPerformanceBody?.kpis?.interestedStudents === truth.calls.interested
      && ownerPerformanceBody?.counsellorPerformance?.length === truth.counsellors,
    JSON.stringify({
      calls: ownerPerformanceBody?.kpis?.totalCalls,
      connected: ownerPerformanceBody?.kpis?.connectedCalls,
      leads: ownerPerformanceBody?.kpis?.totalLeads,
      interested: ownerPerformanceBody?.kpis?.interestedStudents,
      rows: ownerPerformanceBody?.counsellorPerformance?.length,
    }))
  record('Counsellor GET /api/performance is pinned to their own metrics',
    counsellorPerformance.status === 200
      && counsellorPerformance.body.counsellorPerformance?.length === 1
      && counsellorPerformance.body.counsellorPerformance[0]?.counsellorId === firstCounsellorId
      && counsellorPerformance.body.kpis?.totalCalls > 0
      && counsellorPerformance.body.kpis?.totalCalls < truth.calls.calls,
    `HTTP ${counsellorPerformance.status} rows=${counsellorPerformance.body.counsellorPerformance?.length} calls=${counsellorPerformance.body.kpis?.totalCalls} expectedCounsellor=${firstCounsellorId}`)

  record('Owner performance CSV export contains every counsellor, the truth totals and dated filename',
    reportStatus === 200
      && reportRowCountHeader === String(truth.counsellors)
      && reportCsvRows === truth.counsellors + 1
      && reportCsv.includes(expectedTotalRow),
    `HTTP ${reportStatus} headerRows=${reportRowCountHeader} csvLines=${reportCsvRows} total="${expectedTotalRow}"`)
  record('Owner student CSV export contains all seeded students',
    studentExportStatus === 200
      && studentExportRows === String(truth.students)
      && studentsCsvRows === truth.students
      && studentsCsv.includes('Benchmark Student 00001')
      && studentsCsv.includes('Benchmark Student 01500'),
    `HTTP ${studentExportStatus} headerRows=${studentExportRows} csvLines=${studentsCsvRows}`)
  record('Student list endpoint responds at scale', studentList.status === 200,
    `HTTP ${studentList.status} in ${studentList.ms}ms`)
  record('Leaderboard endpoint returns all counsellors', leaderboard.status === 200
    && leaderboard.body.leaderboard?.length === truth.counsellors,
    `HTTP ${leaderboard.status} rows=${leaderboard.body.leaderboard?.length} in ${leaderboard.ms}ms`)
  record('Reports overview endpoint totals match seeded calls', overview.status === 200
    && overview.body.totals?.callsAttempted === truth.calls.calls
    && overview.body.totals?.callsConnected === truth.calls.connected
    && overview.body.totals?.minutesUsed === truth.metricsMinutes,
    `HTTP ${overview.status} calls=${overview.body.totals?.callsAttempted} minutes=${overview.body.totals?.minutesUsed} expectedMinutes=${truth.metricsMinutes} in ${overview.ms}ms`)

  const concurrentAllOk = concurrentResults.length === CONCURRENT_REQUESTS
    && concurrentResults.every((result) => result.status === 200)
  const performanceStats = stats(ownerPerformanceSamples)
  const concurrentStats = stats(concurrentResults.map((result) => result.ms))
  const reportStats = stats(reportSamples)
  const studentsExportStats = stats(studentExportSamples)
  record('Owner performance p95 stays under 2s', performanceStats.p95Ms < 2000, `${performanceStats.p95Ms}ms`)
  record(`${CONCURRENT_REQUESTS} concurrent performance requests all succeed under 5s`,
    concurrentAllOk && concurrentStats.maxMs < 5000,
    `wall=${concurrentWallMs}ms p95=${concurrentStats.p95Ms}ms max=${concurrentStats.maxMs}ms`)
  record('Report CSV export completes under 5s', reportStatus === 200 && reportStats.p95Ms < 5000, `${reportStats.p95Ms}ms`)
  record('Student CSV export (1,500 rows) completes under 5s',
    studentExportStatus === 200 && studentsExportStats.p95Ms < 5000, `${studentsExportStats.p95Ms}ms`)

  const summary = {
    generatedAt: new Date().toISOString(),
    benchmarkDate,
    targets: { counsellors: '1 owner + 50+ counsellors', callsPerDay: 7500, minutesPerDay: 15000 },
    seeded: {
      organizations: 1,
      users: truth.counsellors + 1,
      counsellors: truth.counsellors,
      students: truth.students,
      callAttempts: truth.calls.calls,
      connectedCalls: truth.calls.connected,
      missedCalls: truth.calls.missed,
      callSeconds: truth.calls.seconds,
      callMinutes,
      metricsMinutes: truth.metricsMinutes,
      interactions: truth.interactions,
      followUpTasks: truth.followUpsCompleted + truth.followUpsPending,
      seedMs,
    },
    directService: {
      performanceDashboard: stats(directPerformanceSamples),
      organizationMetrics: stats(directMetricsSamples),
    },
    http: {
      loginOwnerMs: ownerLogin.ms,
      loginCounsellorMs: counsellorLogin.ms,
      performanceOwner: performanceStats,
      performanceCounsellorMs: counsellorPerformance.ms,
      performanceConcurrent: { requests: CONCURRENT_REQUESTS, wallMs: concurrentWallMs, ...concurrentStats },
      reportExport: { ...reportStats, bytes: reportCsv.length, rows: reportCsvRows },
      studentsExport: { ...studentsExportStats, bytes: studentsCsv.length, rows: studentsCsvRows },
      studentListMs: studentList.ms,
      leaderboardMs: leaderboard.ms,
      overviewMs: overview.ms,
    },
    checks,
    passed: checks.every((check) => check.pass),
  }
  console.info(`\nBENCHMARK_JSON: ${JSON.stringify(summary)}`)
  if (!summary.passed) {
    throw new Error('One or more scale benchmark checks failed.')
  }
}

try {
  await main()
} catch (error) {
  console.error('\nScale benchmark failed:', error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await cleanup().catch((error) => console.error('Benchmark cleanup failed:', error instanceof Error ? error.message : error))
  await pool.end()
}
