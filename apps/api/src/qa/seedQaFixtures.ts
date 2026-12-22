/**
 * Usage: npm run fixtures:seed
 *
 * Creates/refreshes two synthetic QA organizations with owner,
 * admission_manager and counselor accounts plus sample colleges, courses and
 * students. Local/development only. Credentials are printed for local QA and
 * must never be committed to the repository.
 */
import 'dotenv/config'
import pg from 'pg'
import { config } from '../config.js'
import { defaultQaFixturePassword, qaFixtures, seedQaFixtures } from './fixtures.js'

if (config.NODE_ENV === 'production') {
  console.error('Refusing to seed QA fixtures when NODE_ENV=production.')
  process.exit(1)
}

const password = process.env.QA_FIXTURE_PASSWORD ?? defaultQaFixturePassword
const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  ssl: config.DATABASE_SSL ? { rejectUnauthorized: true } : undefined,
})

try {
  const summary = await seedQaFixtures(pool, password)
  console.info('QA fixtures seeded (local development only):')
  console.info(`  organizations=${summary.organizations} users=${summary.users} colleges=${summary.colleges} courses=${summary.courses} students=${summary.students}`)
  console.info('  Shared fixture password:', password)
  for (const org of qaFixtures) {
    console.info(`\n  ${org.name} (${org.id})`)
    for (const user of org.users) {
      console.info(`    ${user.role.padEnd(18)} ${user.email}`)
    }
  }
  console.info('\n  Emails use the reserved .test domain and phones are synthetic. Do not reuse this password anywhere else.')
} catch (error) {
  console.error('QA fixture seeding failed.', error)
  process.exitCode = 1
} finally {
  await pool.end()
}
